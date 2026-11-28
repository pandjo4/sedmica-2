const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const crypto = require('crypto');
const G = require('./game');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });
app.use(express.static('public'));
app.get('/health', (_, res) => res.json({ ok: true }));

const rooms = new Map();            // code -> room
const keyIndex = new Map();         // player key -> code
const EMOJIS = ['😂', '😮', '🔥', '👏', '😡', '😭', '🤝', '💀', '🍀', '🤡'];
const LOBBY_GRACE = 45 * 1000;      // refresh u čekaonici ne izbacuje igrača
const GAME_GRACE = 90 * 1000;       // nakon ovoga odspojeni igrač se mijenja botom
const ROOM_TTL = 15 * 60 * 1000;    // prazne sobe se brišu
const DEFAULT_SETTINGS = { visibility: 'own', negativeGoals: true };

const uid = () => crypto.randomBytes(4).toString('hex');
const cleanName = (v, fallback = 'Igrač') => String(v || fallback).replace(/[<>]/g, '').trim().slice(0, 18) || fallback;
const humans = room => room.players.filter(p => !p.bot);
const connectedHumans = room => humans(room).filter(p => p.connected);

function uniqueName(room, name) {
  let n = name, i = 2;
  while (room.players.some(p => p.name.toLowerCase() === n.toLowerCase())) n = `${name.slice(0, 15)} ${i++}`;
  return n;
}
function findBySocket(socket) {
  const code = keyIndex.get(socket.data.key);
  const room = code && rooms.get(code);
  const player = room && room.players.find(p => p.key === socket.data.key);
  return room && player ? { room, player } : {};
}

// ---------- STANJE ZA KLIJENTA ----------
function visibleWon(room, p, viewerPid, finished) {
  if (finished || room.settings.visibility === 'all') return p.won;
  if (room.settings.visibility === 'own' && p.id === viewerPid) return p.won;
  return null;
}
function seriesSummary(room) {
  return { games: room.series.games, players: Object.entries(room.series.players).map(([pid, s]) => ({ pid, ...s })) };
}
function publicState(room, viewerPid) {
  const base = {
    code: room.code, me: viewerPid, host: room.host, settings: room.settings, solo: room.solo,
    roster: room.players.map(p => ({ pid: p.pid, name: p.name, bot: p.bot, connected: p.bot ? true : p.connected, host: p.pid === room.host })),
    series: seriesSummary(room), now: Date.now()
  };
  const g = room.game;
  if (!g) return { ...base, phase: 'lobby' };
  const finished = g.phase === 'finished';
  const me = g.players.find(p => p.id === viewerPid);
  const hideProgress = room.settings.visibility === 'hidden' && !finished;
  const pausedPlayer = g.phase === 'paused' ? room.players.find(p => !p.bot && !p.connected) : null;
  return {
    ...base, phase: g.phase, pausedFrom: g.pausedFrom, gameId: g.id, spectator: !me,
    pause: pausedPlayer ? { pid: pausedPlayer.pid, name: pausedPlayer.name, deadline: pausedPlayer.discDeadline || null } : null,
    players: g.players.map(p => {
      const rp = room.players.find(x => x.pid === p.id);
      return { pid: p.id, name: p.name, bot: p.bot, connected: p.bot ? true : !!(rp && rp.connected), handCount: p.hand.length, score: p.score, won: p.won.length, wonCards: visibleWon(room, p, viewerPid, finished), streak: p.streak, stats: p.stats };
    }),
    turn: g.turn, starter: g.starter, round: g.round, bidRound: g.bidRound, leader: g.leader, leadSuit: g.leadSuit, currentBest: g.currentBest,
    plays: g.plays, deckCount: g.deck.length, tasks: g.tasks,
    myProgress: me && !hideProgress ? Object.fromEntries(g.tasks.map(t => [t.id, G.taskProgress(t, me)]).filter(([, v]) => v)) : null,
    hand: me ? me.hand : [], canExtend: g.phase === 'decision' && g.players[g.starter]?.id === viewerPid && G.hasExtensionCard(g.players[g.starter], g),
    winners: g.winners, history: g.history.slice(-12), message: g.message, trickSeq: g.trickSeq, lastTrick: g.lastTrick, events: g.events.slice(-12), evSeq: g.evSeq
  };
}
function emitRoom(room) {
  for (const p of room.players) if (!p.bot && p.socketId) io.to(p.socketId).emit('state', publicState(room, p.pid));
}
function sendError(p, msg) { if (msg && p?.socketId) io.to(p.socketId).emit('errorMsg', msg); }

// ---------- SERIJA / STATISTIKA ----------
function recordSeries(room) {
  const g = room.game; if (!g || g.recorded) return; g.recorded = true;
  room.series.games++;
  for (const p of g.players) {
    const s = room.series.players[p.id] || (room.series.players[p.id] = { name: p.name, wins: 0, games: 0, totalScore: 0, stats: G.newStats() });
    s.name = p.name; s.games++; s.totalScore += p.score; if (g.winners.includes(p.id)) s.wins++;
    for (const k of Object.keys(p.stats)) if (k !== 'bestStreak' && k !== 'score') s.stats[k] += p.stats[k];
    s.stats.bestStreak = Math.max(s.stats.bestStreak, p.stats.bestStreak);
    s.stats.score += p.score;
  }
}

// ---------- BOTOVI ----------
function scheduleBot(room) {
  const g = room.game;
  clearTimeout(room.botTimer);
  if (!g || ['finished', 'paused'].includes(g.phase)) return;
  const a = G.actor(g);
  if (!a || !a.bot) return;
  const delay = 750 + Math.random() * 700 + (g.cooldown || 0);
  g.cooldown = 0;
  room.botTimer = setTimeout(() => {
    if (!room.game || room.game !== g || g.phase === 'paused' || g.phase === 'finished') return;
    G.botMove(g);
    afterChange(room);
  }, delay);
}
function afterChange(room) {
  const g = room.game;
  if (g && g.phase === 'finished') recordSeries(room);
  emitRoom(room);
  scheduleBot(room);
}

// ---------- IGRA ----------
function startGame(room) {
  clearTimeout(room.botTimer);
  room.rematchCount = (room.rematchCount || 0) + 1;
  const list = room.players.map(p => ({ id: p.pid, name: p.name, bot: p.bot }));
  room.game = G.createGame(list, room.settings, (room.rematchCount - 1) % list.length);
  room.game.recorded = false;
  afterChange(room);
}
function pauseGame(room) {
  const g = room.game;
  if (!g || ['finished', 'paused'].includes(g.phase)) return;
  g.pausedFrom = g.phase; g.phase = 'paused'; clearTimeout(room.botTimer);
}
function maybeResume(room) {
  const g = room.game;
  if (!g || g.phase !== 'paused') return;
  if (humans(room).every(p => p.connected)) {
    g.phase = g.pausedFrom || 'playing'; g.pausedFrom = null;
    g.message = 'Svi igrači su ponovo povezani. Partija se nastavlja.';
    G.pushEvent(g, { type: 'resume' });
    scheduleBot(room);
  }
}
function transferHost(room) {
  if (room.players.some(p => p.pid === room.host && !p.bot)) return;
  const next = connectedHumans(room)[0] || humans(room)[0];
  room.host = next ? next.pid : null;
}
function dropRoomIfEmpty(room) {
  if (humans(room).length === 0) { clearTimeout(room.botTimer); room.players.forEach(p => keyIndex.delete(p.key)); rooms.delete(room.code); return true; }
  return false;
}
// igrač definitivno napušta (ili ga mijenja bot ako partija traje)
function removePlayer(room, pid, reason = 'left') {
  const p = room.players.find(x => x.pid === pid); if (!p) return;
  clearTimeout(p.discTimer);
  const g = room.game, inGame = g && g.phase !== 'finished' && g.players.some(x => x.id === pid);
  keyIndex.delete(p.key);
  if (inGame && humans(room).filter(x => x.pid !== pid && x.connected).length > 0) {
    // zamijeni botom, partija ide dalje
    const gp = g.players.find(x => x.id === pid);
    const botName = `${p.name} (bot)`;
    p.bot = 'easy'; p.name = botName; p.key = 'bot-' + uid(); p.socketId = null; p.connected = true;
    gp.bot = 'easy'; gp.name = botName;
    g.message = `${botName} preuzima mjesto igrača koji je ${reason === 'left' ? 'napustio partiju' : 'izgubio vezu'}.`;
    G.pushEvent(g, { type: 'replaced', pid });
    transferHost(room); maybeResume(room); afterChange(room);
    return;
  }
  room.players = room.players.filter(x => x.pid !== pid);
  if (dropRoomIfEmpty(room)) return;
  transferHost(room); emitRoom(room);
}

function newRoom(socket, key, name) {
  let code; do { code = crypto.randomBytes(3).toString('hex').toUpperCase(); } while (rooms.has(code));
  const pid = uid();
  const room = { code, host: pid, players: [], game: null, settings: { ...DEFAULT_SETTINGS }, series: { games: 0, players: {} }, solo: false, rematchCount: 0, lastActive: Date.now(), botTimer: null };
  room.players.push({ pid, key, name: cleanName(name), bot: false, socketId: socket.id, connected: true });
  rooms.set(code, room); keyIndex.set(key, code); socket.join(code);
  return room;
}
function addBot(room, difficulty) {
  const diff = difficulty === 'hard' ? 'hard' : 'easy';
  const base = diff === 'hard' ? 'Bot Teški' : 'Bot Lahki';
  room.players.push({ pid: 'b' + uid(), key: 'bot-' + uid(), name: uniqueName(room, base), bot: diff, socketId: null, connected: true });
}
const isHost = (room, player) => room.host === player.pid;
const inLobbyLike = room => !room.game || room.game.phase === 'finished';

io.on('connection', socket => {
  const guard = fn => (...args) => { try { fn(...args); } catch (e) { console.error(e); } };
  const touch = room => { room.lastActive = Date.now(); };
  const setKey = key => { socket.data.key = String(key || socket.data.key || '').slice(0, 64); return socket.data.key.length >= 8; };

  socket.on('hello', guard(({ key } = {}) => {
    if (!setKey(key)) return;
    const { room, player } = findBySocket(socket);
    if (!room) return socket.emit('noSession');
    clearTimeout(player.discTimer); player.discDeadline = null;
    player.socketId = socket.id; player.connected = true; socket.join(room.code); touch(room);
    maybeResume(room); emitRoom(room);
  }));

  socket.on('createRoom', guard(({ key, name } = {}) => {
    if (!setKey(key)) return;
    const old = findBySocket(socket); if (old.room) removePlayer(old.room, old.player.pid);
    emitRoom(newRoom(socket, socket.data.key, name));
  }));

  socket.on('soloStart', guard(({ key, name, difficulty } = {}) => {
    if (!setKey(key)) return;
    const old = findBySocket(socket); if (old.room) removePlayer(old.room, old.player.pid);
    const room = newRoom(socket, socket.data.key, name); room.solo = true; addBot(room, difficulty); startGame(room);
  }));

  socket.on('joinRoom', guard(({ key, code, name } = {}) => {
    if (!setKey(key)) return;
    const room = rooms.get(String(code || '').trim().toUpperCase());
    if (!room) return socket.emit('errorMsg', 'Soba ne postoji. Provjeri kod.');
    const existing = room.players.find(p => p.key === socket.data.key);
    if (existing) { existing.socketId = socket.id; existing.connected = true; socket.join(room.code); maybeResume(room); return emitRoom(room); }
    if (!inLobbyLike(room)) return socket.emit('errorMsg', 'Partija je već u toku.');
    if (room.players.length >= 4) return socket.emit('errorMsg', 'Soba je puna (maksimalno 4 igrača).');
    const old = findBySocket(socket); if (old.room) removePlayer(old.room, old.player.pid);
    room.players.push({ pid: uid(), key: socket.data.key, name: uniqueName(room, cleanName(name)), bot: false, socketId: socket.id, connected: true });
    keyIndex.set(socket.data.key, room.code); socket.join(room.code); touch(room); emitRoom(room);
  }));

  socket.on('leaveRoom', guard(() => {
    const { room, player } = findBySocket(socket); if (!room) return socket.emit('left');
    socket.leave(room.code); removePlayer(room, player.pid, 'left');
    socket.emit('left');
  }));

  // --- čekaonica / post-game (domaćin) ---
  socket.on('setSettings', guard(s => {
    const { room, player } = findBySocket(socket); if (!room || !isHost(room, player) || !inLobbyLike(room)) return;
    if (['all', 'own', 'hidden'].includes(s?.visibility)) room.settings.visibility = s.visibility;
    if (typeof s?.negativeGoals === 'boolean') room.settings.negativeGoals = s.negativeGoals;
    emitRoom(room);
  }));
  socket.on('addBot', guard(d => {
    const { room, player } = findBySocket(socket); if (!room || !isHost(room, player) || !inLobbyLike(room)) return;
    if (room.players.length >= 4) return sendError(player, 'Soba je puna (maksimalno 4 igrača).');
    addBot(room, d); emitRoom(room);
  }));
  socket.on('removePlayer', guard(pid => {
    const { room, player } = findBySocket(socket); if (!room || !isHost(room, player) || !inLobbyLike(room) || pid === player.pid) return;
    const target = room.players.find(p => p.pid === pid); if (!target) return;
    if (target.bot) { room.players = room.players.filter(p => p.pid !== pid); emitRoom(room); }
    else { if (target.socketId) io.to(target.socketId).emit('kicked'); removePlayer(room, pid, 'left'); }
  }));
  socket.on('startGame', guard(() => {
    const { room, player } = findBySocket(socket); if (!room || !isHost(room, player) || !inLobbyLike(room)) return;
    if (room.players.length < 2) return sendError(player, 'Potrebna su najmanje 2 igrača (možeš dodati bota).');
    if (!humans(room).every(p => p.connected)) return sendError(player, 'Čeka se ponovno povezivanje igrača.');
    room.game = null; startGame(room);
  }));
  socket.on('rematch', guard(() => {
    const { room, player } = findBySocket(socket); if (!room || !isHost(room, player) || room.game?.phase !== 'finished') return;
    room.players = room.players.filter(p => p.bot || p.connected);
    if (room.players.length < 2) return sendError(player, 'Za revanš su potrebna najmanje 2 igrača.');
    startGame(room);
  }));
  socket.on('toLobby', guard(() => {
    const { room, player } = findBySocket(socket); if (!room || !isHost(room, player) || room.game?.phase !== 'finished') return;
    room.players = room.players.filter(p => p.bot || p.connected); room.game = null; emitRoom(room);
  }));

  // --- tok partije ---
  socket.on('playCard', guard(id => {
    const { room, player } = findBySocket(socket); if (!room?.game) return;
    const r = G.playCard(room.game, player.pid, String(id)); touch(room);
    if (r.error) return sendError(player, r.error);
    afterChange(room);
  }));
  socket.on('decision', guard(choice => {
    const { room, player } = findBySocket(socket); if (!room?.game) return;
    const r = G.decide(room.game, player.pid, choice); touch(room);
    if (r.error) return sendError(player, r.error);
    afterChange(room);
  }));
  socket.on('react', guard(({ emoji, cardId } = {}) => {
    const { room, player } = findBySocket(socket); const g = room?.game; if (!g || !EMOJIS.includes(emoji)) return;
    const now = Date.now(); if (now - (player.lastReact || 0) < 450) return; player.lastReact = now;
    G.pushEvent(g, { type: 'react', pid: player.pid, emoji, cardId: cardId ? String(cardId).slice(0, 20) : null });
    emitRoom(room);
  }));

  socket.on('disconnect', guard(() => {
    const { room, player } = findBySocket(socket);
    if (!room || player.socketId !== socket.id) return; // preuzela je druga veza (isti ključ)
    player.connected = false; player.socketId = null; touch(room);
    const g = room.game, live = g && g.phase !== 'finished';
    const grace = live ? GAME_GRACE : LOBBY_GRACE;
    player.discDeadline = Date.now() + grace;
    if (live) { pauseGame(room); g.message = `${player.name} je izgubio vezu. Partija je pauzirana.`; }
    clearTimeout(player.discTimer);
    player.discTimer = setTimeout(() => {
      if (!rooms.has(room.code) || player.connected) return;
      removePlayer(room, player.pid, 'timeout');
    }, grace);
    transferHost(room); emitRoom(room);
  }));
});

// čišćenje starih soba
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) if (connectedHumans(room).length === 0 && now - room.lastActive > ROOM_TTL) { clearTimeout(room.botTimer); room.players.forEach(p => keyIndex.delete(p.key)); rooms.delete(code); }
}, 60 * 1000).unref();

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => console.log(`Sedmice Arena running on ${PORT}`));
