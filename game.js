// Sedmice Arena - zajednički engine (solo i multiplayer koriste ISTU logiku).
const SUITS = ['terracotta', 'sage', 'oat', 'lavender'];
const SUIT_NAMES = { terracotta: 'Terracotta', sage: 'Sage', oat: 'Oat', lavender: 'Lavender' };

// ---------- ZADACI ----------
function buildTasks(settings = {}) {
  const t = [
    ...Array.from({ length: 9 }, (_, i) => ({ id: `rank${i + 1}`, title: `Sakupi 3 karte vrijednosti ${i + 1}`, reward: 3, kind: 'rank', value: i + 1, target: 3 })),
    ...SUITS.map(s => ({ id: `suit_${s}`, title: `Sakupi 6 ${SUIT_NAMES[s]} karata`, reward: 3, kind: 'suit', value: s, target: 6 })),
    { id: 'all_values', title: 'Sakupi sve vrijednosti od 1 do 9', reward: 5, kind: 'all_values', target: 9 },
    { id: 'three_tricks', title: 'Osvoji 3 štiha zaredom', reward: 3, kind: 'streak', target: 3 },
    { id: 'joker_last', title: 'Osvoji štih u kojem je džoker posljednja odigrana karta', reward: 5, kind: 'joker_last' },
    { id: 'first_trick', title: 'Osvoji prvi štih partije', reward: 2, kind: 'first_trick' },
    { id: 'last_trick', title: 'Osvoji posljednji štih partije', reward: 3, kind: 'last_trick' },
    { id: 'big_trick', title: 'Osvoji štih od najmanje 6 karata', reward: 4, kind: 'big_trick', target: 6 },
    { id: 'max_ext', title: 'Osvoji štih produžen do kraja (4 kruga)', reward: 4, kind: 'max_ext' },
    { id: 'ace_win', title: 'Osvoji štih kartom vrijednosti 1', reward: 4, kind: 'ace_win' },
    // negativni ciljevi
    { id: 'three_jokers', title: 'Sakupi najmanje 3 džokera', reward: -10, kind: 'jokers', target: 3 },
    { id: 'four_jokers', title: 'Sakupi sva 4 džokera', reward: -20, kind: 'four_jokers', target: 4 },
    { id: 'joker_lost', title: 'Izgubi štih u kojem si odigrao džokera', reward: -4, kind: 'joker_lost' },
    { id: 'extend_lost', title: 'Produži štih, a zatim ga izgubi', reward: -4, kind: 'extend_lost' },
    { id: 'lose_streak', title: 'Izgubi 5 štihova zaredom', reward: -3, kind: 'lose_streak', target: 5 }
  ];
  return t.filter(x => settings.negativeGoals !== false || x.reward > 0).map(x => ({ ...x, claimedBy: null }));
}

// Zadaci koje igrač ispunjava osvajanjem štiha. ctx = {streak, jokerLast, n, bidRound, first, last, bestCard}
function evalWinTask(task, cards, ctx) {
  const jokers = cards.filter(c => c.joker).length;
  switch (task.kind) {
    case 'rank': return cards.filter(c => !c.joker && c.value === task.value).length >= task.target;
    case 'suit': return cards.filter(c => c.suit === task.value).length >= task.target;
    case 'all_values': return Array.from({ length: 9 }, (_, i) => i + 1).every(v => cards.some(c => !c.joker && c.value === v));
    case 'streak': return ctx.streak >= task.target;
    case 'joker_last': return !!ctx.jokerLast;
    case 'first_trick': return !!ctx.first;
    case 'last_trick': return !!ctx.last;
    case 'big_trick': return ctx.n >= task.target;
    case 'max_ext': return ctx.bidRound >= 4;
    case 'ace_win': return !!ctx.bestCard && !ctx.bestCard.joker && ctx.bestCard.value === 1;
    case 'jokers': return jokers >= task.target;
    case 'four_jokers': return jokers >= task.target;
    default: return false;
  }
}

function taskProgress(task, player) {
  const cards = player.won;
  switch (task.kind) {
    case 'rank': return { cur: cards.filter(c => !c.joker && c.value === task.value).length, max: task.target };
    case 'suit': return { cur: cards.filter(c => c.suit === task.value).length, max: task.target };
    case 'all_values': return { cur: new Set(cards.filter(c => !c.joker).map(c => c.value)).size, max: 9 };
    case 'streak': return { cur: player.streak, max: task.target };
    case 'jokers': case 'four_jokers': return { cur: cards.filter(c => c.joker).length, max: task.target };
    case 'lose_streak': return { cur: player.loseStreak, max: task.target };
    default: return null;
  }
}

// ---------- KARTE ----------
function shuffled(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function makeDeck() {
  const d = [];
  for (const suit of SUITS) for (let value = 1; value <= 9; value++) d.push({ id: `${suit}_${value}`, suit, value, joker: false });
  for (let value = 1; value <= 4; value++) d.push({ id: `joker_${value}`, suit: 'joker', value, joker: true });
  return shuffled(d);
}
function strength(card, leadSuit) { return card ? (card.joker ? 100 + card.value : (card.suit === leadSuit ? card.value : 0)) : -1; }
function canExtendWith(card, g) {
  if (!card || !g.currentBest || g.bidRound >= 4) return false;
  const sameSuit = !card.joker && !!g.leadSuit && card.suit === g.leadSuit;
  return (card.joker || sameSuit) && strength(card, g.leadSuit) > strength(g.currentBest, g.leadSuit);
}
function hasExtensionCard(player, g) { return player.hand.some(c => canExtendWith(c, g)); }
const cardLabel = c => c.joker ? `Džoker ${c.value}` : `${c.value} ${SUIT_NAMES[c.suit]}`;

// ---------- STATISTIKA ----------
function newStats() { return { played: 0, tricks: 0, extended: 0, jokersPlayed: 0, tasks: 0, taskPoints: 0, negTasks: 0, cardsWon: 0, bestStreak: 0, score: 0 }; }

// ---------- IGRA ----------
// players: [{id,name,bot:false|'easy'|'hard'}]
function createGame(players, settings = {}, starter = 0) {
  let deck = makeDeck();
  if (players.length === 3) {
    const aces = deck.filter(c => !c.joker && c.value === 1);
    const rem = aces[Math.floor(Math.random() * aces.length)];
    deck = deck.filter(c => c.id !== rem.id);
  }
  const ps = players.map(p => ({ id: p.id, name: p.name, bot: p.bot || false, hand: [], won: [], score: 0, streak: 0, loseStreak: 0, lastJokerTrick: false, stats: newStats() }));
  ps.forEach(p => { for (let i = 0; i < 4; i++) p.hand.push(deck.pop()); });
  const s = starter % ps.length;
  return {
    id: Math.random().toString(36).slice(2, 9), players: ps, deck, phase: 'playing', pausedFrom: null,
    turn: s, starter: s, leader: s, round: 1, bidRound: 1, roundActions: 0, leadSuit: null, currentBest: null, plays: [],
    extendedBy: null, tasks: buildTasks(settings), history: [], settings, seen: new Set(), events: [], evSeq: 0, trickSeq: 0, lastTrick: null,
    cooldown: 0, winners: [], message: `Partija je počela! ${ps[s].name} započinje prvi štih.`
  };
}
function pushEvent(g, ev) { g.events.push({ seq: ++g.evSeq, t: Date.now(), ...ev }); if (g.events.length > 30) g.events.shift(); }
function actor(g) {
  if (g.phase === 'playing' || g.phase === 'extension') return g.players[g.turn];
  if (g.phase === 'decision') return g.players[g.starter];
  return null;
}

function claimTask(g, task, player) {
  task.claimedBy = player.id; player.score += task.reward;
  player.stats.tasks++; player.stats.taskPoints += task.reward; if (task.reward < 0) player.stats.negTasks++;
  g.message = `${player.name} ${task.reward > 0 ? 'ispunjava zadatak' : 'je nagrađen negativnim ciljem'}: ${task.title} (${task.reward > 0 ? '+' : ''}${task.reward})`;
  pushEvent(g, { type: 'task', pid: player.id, taskId: task.id, title: task.title, reward: task.reward });
}

function finishTrick(g) {
  const winner = g.players[g.leader], cards = g.plays.map(p => p.card), n = cards.length;
  const bestCard = g.currentBest, bidRound = g.bidRound, extendedBy = g.extendedBy;
  winner.won.push(...cards); winner.score += n; winner.streak++; winner.loseStreak = 0;
  winner.stats.tricks++; winner.stats.cardsWon += n; winner.stats.bestStreak = Math.max(winner.stats.bestStreak, winner.streak);
  winner.lastJokerTrick = !!cards[cards.length - 1]?.joker;
  g.players.forEach(p => { if (p !== winner) { p.streak = 0; p.loseStreak++; } });
  cards.forEach(c => g.seen.add(c.id));
  // naknadno: da li je ovo posljednji štih
  const deckEmpty = g.deck.length === 0, handsLeft = g.players.reduce((s, p) => s + p.hand.length, 0);
  const last = deckEmpty && handsLeft === 0;
  const ctx = { streak: winner.streak, jokerLast: winner.lastJokerTrick, n, bidRound, first: g.round === 1, last, bestCard };
  const order = []; for (let i = 0; i < g.players.length; i++) order.push(g.players[(g.starter + i) % g.players.length]);
  // zadaci pobjednika
  for (const task of g.tasks) {
    if (task.claimedBy || ['joker_lost', 'extend_lost', 'lose_streak'].includes(task.kind)) continue;
    if (evalWinTask(task, winner.won, ctx)) claimTask(g, task, winner);
  }
  // negativni zadaci gubitnika
  for (const task of g.tasks) {
    if (task.claimedBy) continue;
    for (const p of order) {
      if (p === winner) continue;
      let hit = false;
      if (task.kind === 'joker_lost') hit = g.plays.some(pl => pl.pid === p.id && pl.card.joker);
      if (task.kind === 'extend_lost') hit = extendedBy === p.id;
      if (task.kind === 'lose_streak') hit = p.loseStreak >= task.target;
      if (hit) { claimTask(g, task, p); break; }
    }
  }
  const taskMsg = g.message.includes('zadatak') || g.message.includes('cilj') ? g.message : null;
  g.trickSeq++;
  g.lastTrick = { seq: g.trickSeq, winner: winner.id, count: n, cardIds: cards.map(c => c.id) };
  pushEvent(g, { type: 'trick', pid: winner.id, n, seq: g.trickSeq });
  g.history.push({ winner: winner.name, cards: n, round: g.round });
  // dijeljenje karata
  let drew = true;
  while (drew) { drew = false; for (let o = 0; o < g.players.length; o++) { const p = g.players[(g.starter + o) % g.players.length]; if (p.hand.length < 4 && g.deck.length) { p.hand.push(g.deck.pop()); drew = true; } } }
  g.cooldown = 1900;
  if (g.deck.length === 0 && g.players.every(p => p.hand.length === 0)) {
    g.phase = 'finished'; g.plays = []; g.currentBest = null; g.leadSuit = null; g.extendedBy = null;
    const top = Math.max(...g.players.map(p => p.score));
    g.winners = g.players.filter(p => p.score === top).map(p => p.id);
    g.players.forEach(p => { p.stats.score = p.score; });
    g.message = g.winners.length > 1 ? 'Partija završena — neriješeno!' : `Partija završena! Pobjednik je ${g.players.find(p => p.id === g.winners[0]).name}.`;
    pushEvent(g, { type: 'finish', winners: g.winners });
    return;
  }
  g.starter = (g.starter + 1) % g.players.length; g.leader = g.starter; g.turn = g.starter;
  g.round++; g.bidRound = 1; g.roundActions = 0; g.plays = []; g.leadSuit = null; g.currentBest = null; g.extendedBy = null; g.phase = 'playing';
  g.message = `${winner.name} osvaja štih i ${n} bodova.${taskMsg ? ' ' + taskMsg : ''} Sljedeći štih započinje ${g.players[g.starter].name}.`;
}

function playCard(g, pid, cardId) {
  if (!g || !['playing', 'extension'].includes(g.phase)) return { error: null };
  const index = g.players.findIndex(p => p.id === pid);
  if (index < 0 || index !== g.turn) return { error: null };
  const player = g.players[index], ci = player.hand.findIndex(c => c.id === cardId);
  if (ci < 0) return { error: null };
  const card = player.hand[ci], extending = g.phase === 'extension';
  if (extending && (index !== g.starter || !canExtendWith(card, g))) return { error: 'Za produženje moraš baciti jaču kartu iste boje ili džokera.' };
  player.hand.splice(ci, 1);
  if (!extending && g.roundActions === 0) g.leadSuit = card.joker ? null : card.suit;
  const old = g.currentBest ? strength(g.currentBest, g.leadSuit) : -1;
  g.plays.push({ pid, name: player.name, card, ext: extending });
  g.seen.add(card.id);
  player.stats.played++; if (card.joker) player.stats.jokersPlayed++;
  if (strength(card, g.leadSuit) > old) { g.currentBest = card; g.leader = index; }
  pushEvent(g, { type: 'play', pid, cardId: card.id, joker: card.joker, ext: extending });
  if (extending) {
    player.stats.extended++; g.extendedBy = pid;
    g.bidRound++; g.roundActions = 1; g.phase = 'playing'; g.turn = (g.starter + 1) % g.players.length;
    g.message = `${player.name} je produžio štih kartom ${cardLabel(card)}. Ostali igrači igraju ponovo.`;
  } else {
    g.roundActions++;
    g.message = `${player.name} je odigrao ${cardLabel(card)}.`;
    if (g.roundActions >= g.players.length) { g.phase = 'decision'; g.turn = g.starter; }
    else g.turn = (g.starter + g.roundActions) % g.players.length;
  }
  return { ok: true };
}

function decide(g, pid, choice) {
  if (!g || g.phase !== 'decision' || g.players[g.starter].id !== pid) return { error: null };
  if (choice === 'finish') { finishTrick(g); return { ok: true }; }
  if (choice !== 'extend') return { error: null };
  if (g.bidRound >= 4) return { error: 'Dostignut je maksimalan broj produženja u ovom štihu.' };
  if (!hasExtensionCard(g.players[g.starter], g)) return { error: 'Nemaš jaču kartu iste boje ni džokera kojim možeš produžiti štih.' };
  g.phase = 'extension'; g.turn = g.starter;
  g.message = 'Odaberi jaču kartu iste boje ili džokera da produžiš štih.';
  return { ok: true };
}

// ---------- AI ----------
function unseenCards(g, me) {
  const mine = new Set(me.hand.map(c => c.id)), out = [];
  for (const s of SUITS) for (let v = 1; v <= 9; v++) { const id = `${s}_${v}`; if (!mine.has(id) && !g.seen.has(id)) out.push({ id, suit: s, value: v, joker: false }); }
  for (let v = 1; v <= 4; v++) { const id = `joker_${v}`; if (!mine.has(id) && !g.seen.has(id)) out.push({ id, suit: 'joker', value: v, joker: true }); }
  return out;
}
// vjerovatnoća da NIJEDAN od `opps` (broj karata u ruci svakog) nema kartu koja pobjeđuje `power`
function pSafe(g, me, power, leadSuit, oppHandSizes) {
  const un = unseenCards(g, me), U = un.length || 1;
  const B = un.filter(c => strength(c, leadSuit) > power).length;
  let p = 1;
  for (const h of oppHandSizes) p *= Math.pow(Math.max(0, (U - B) / U), h);
  return p;
}
function cardCost(g, me, c) {
  if (c.joker) {
    const heldJokers = me.hand.filter(x => x.joker).length + me.won.filter(x => x.joker).length;
    return 2.2 + c.value * 0.2 - (heldJokers >= 3 ? 1 : 0);
  }
  return (c.value / 9) * 0.9;
}
function hypotheticalGain(g, me, extraCards, extra = {}) {
  const cards = [...me.won, ...extraCards];
  const ctx = { streak: me.streak + 1, jokerLast: !!extraCards[extraCards.length - 1]?.joker, n: extraCards.length, bidRound: g.bidRound, first: g.round === 1, last: false, bestCard: extra.bestCard || null };
  let gain = 0;
  for (const t of g.tasks) {
    if (t.claimedBy || ['joker_lost', 'extend_lost', 'lose_streak', 'last_trick'].includes(t.kind)) continue;
    if (evalWinTask(t, cards, ctx) && !evalWinTask(t, me.won, { ...ctx, streak: me.streak })) gain += t.reward;
  }
  return gain;
}
function opponentsHandSizes(g, me) { return g.players.filter(p => p !== me).map(p => p.hand.length); }

function easyChoose(g, me) {
  const hand = me.hand;
  if (g.phase === 'extension') {
    const opts = hand.filter(c => canExtendWith(c, g)).sort((a, b) => strength(a, g.leadSuit) - strength(b, g.leadSuit));
    return opts[0] || null;
  }
  const winning = hand.filter(c => !g.currentBest || strength(c, g.leadSuit) > strength(g.currentBest, g.leadSuit)).sort((a, b) => strength(a, g.leadSuit) - strength(b, g.leadSuit));
  return winning.length && Math.random() > 0.45 ? winning[0] : hand[Math.floor(Math.random() * hand.length)];
}
function easyDecide(g, me) { return g.bidRound < 4 && hasExtensionCard(me, g) && Math.random() > 0.6 ? 'extend' : 'finish'; }

function hardChoose(g, me) {
  const hand = me.hand, opps = opponentsHandSizes(g, me);
  if (g.phase === 'extension') {
    // biramo produžetak sa najvećom šansom da ostane pobjednički, uz najmanju cijenu
    const opts = hand.filter(c => canExtendWith(c, g));
    let best = null, bestScore = -Infinity;
    for (const c of opts) {
      const p = pSafe(g, me, strength(c, g.leadSuit), g.leadSuit, opps);
      const sc = p * 3 - cardCost(g, me, c);
      if (sc > bestScore) { bestScore = sc; best = c; }
    }
    return best;
  }
  const leading = g.roundActions === 0;
  if (leading) {
    let best = null, bestScore = -Infinity;
    for (const c of hand) {
      const leadSuit = c.joker ? null : c.suit;
      const p = pSafe(g, me, strength(c, leadSuit), leadSuit, opps);
      // sposobnost produženja: više jačih karata iste boje u ruci = bolji lider
      const backup = hand.filter(x => x !== c && !x.joker && x.suit === c.suit && x.value > c.value).length * 0.15;
      const pts = 2 + g.players.length - 1;
      const gain = hypotheticalGain(g, me, [c], { bestCard: c });
      const sc = p * (pts + gain * 0.6) + backup - cardCost(g, me, c) * (c.joker ? 1.2 : 1);
      if (sc > bestScore) { bestScore = sc; best = c; }
    }
    return best;
  }
  // odgovaranje
  const remaining = []; // igrači koji još nisu odigrali u ovom krugu
  for (let o = g.roundActions + 1; o < g.players.length; o++) remaining.push(g.players[(g.starter + o) % g.players.length]);
  const remSizes = remaining.map(p => p.hand.length);
  const tableCards = g.plays.map(p => p.card);
  const bestPower = strength(g.currentBest, g.leadSuit);
  const iAmStarter = false;
  let best = null, bestScore = -Infinity;
  const starterThreat = 0.85; // starter može produžiti
  for (const c of hand) {
    const wins = strength(c, g.leadSuit) > bestPower;
    let sc;
    if (wins) {
      const p = pSafe(g, me, strength(c, g.leadSuit), g.leadSuit, remSizes) * starterThreat;
      const gain = hypotheticalGain(g, me, [...tableCards, c], { bestCard: c });
      sc = p * (tableCards.length + 1 + gain) - (1 - p) * 0.3 - cardCost(g, me, c) * (c.joker ? 1.3 : 1);
    } else {
      // odbacujemo najmanje vrijednu kartu; izbjegavamo džokera (rizik joker_lost) i visoke karte
      const jlRisk = c.joker && g.tasks.some(t => t.kind === 'joker_lost' && !t.claimedBy) ? 1.5 : 0;
      sc = -cardCost(g, me, c) * 1.1 - jlRisk + (c.joker ? -0.5 : 0);
    }
    if (sc > bestScore) { bestScore = sc; best = c; }
  }
  return best;
}
function hardDecide(g, me) {
  if (g.bidRound >= 4 || !hasExtensionCard(me, g)) return 'finish';
  const opps = opponentsHandSizes(g, me);
  const iWin = g.leader === g.players.indexOf(me);
  const ext = me.hand.filter(c => canExtendWith(c, g));
  let pBest = 0;
  for (const c of ext) pBest = Math.max(pBest, pSafe(g, me, strength(c, g.leadSuit), g.leadSuit, opps));
  const table = g.plays.length, n = g.players.length;
  if (!iWin) return pBest > 0.3 || table >= 4 ? 'extend' : 'finish'; // jedini način da povratim štih
  // trenutno vodim: produžujem samo ako je velika šansa da zadržim vodstvo i trik raste
  const jokerRisk = ext.every(c => c.joker) ? 0.15 : 0;
  return pBest - jokerRisk > 0.7 ? 'extend' : 'finish';
}

function botChoose(g, me) { return me.bot === 'hard' ? hardChoose(g, me) : easyChoose(g, me); }
function botDecide(g, me) { return me.bot === 'hard' ? hardDecide(g, me) : easyDecide(g, me); }

// izvrši jedan potez trenutnog bota; vraća true ako je nešto odigrano
function botMove(g) {
  const a = actor(g);
  if (!a || !a.bot) return false;
  if (g.phase === 'decision') { decide(g, a.id, botDecide(g, a)); return true; }
  const c = botChoose(g, a);
  if (!c) { // nema legalne karte za produženje -> završi štih (ne bi se trebalo desiti)
    if (g.phase === 'extension') { g.phase = 'decision'; decide(g, a.id, 'finish'); return true; }
    return false;
  }
  playCard(g, a.id, c.id); return true;
}

module.exports = { SUITS, createGame, playCard, decide, botMove, actor, hasExtensionCard, canExtendWith, taskProgress, pushEvent, newStats, strength };
