/* Sedmice Arena - klijent. Solo i multiplayer rade preko istog servera (zajednička logika). */
const socket = io();
const $ = id => document.getElementById(id);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const EMOJIS = ['😂', '😮', '🔥', '👏', '😡', '😭', '🤝', '💀', '🍀', '🤡'];
const TASK_TOTAL = 26;

// ---------- identitet (omogućava reconnect) ----------
function getKey() {
  try {
    let k = localStorage.getItem('sedmice_key');
    if (!k || k.length < 8) { k = (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36)).replace(/-/g, ''); localStorage.setItem('sedmice_key', k); }
    return k;
  } catch { return window.__k || (window.__k = Math.random().toString(36).slice(2) + Date.now().toString(36)); }
}
const KEY = getKey();
try { const n = localStorage.getItem('sedmice_name'); if (n) $('playerName').value = n; } catch {}
const playerName = () => { const n = $('playerName').value.trim().slice(0, 18) || 'Igrač'; try { localStorage.setItem('sedmice_name', n); } catch {} return n; };

// ---------- opšte ----------
const screens = ['home', 'lobby', 'game', 'result'];
function show(id) { screens.forEach(s => $(s).classList.toggle('active', s === id)); }
function toast(msg) { const el = $('toast'); el.textContent = msg; el.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), 2600); }
document.addEventListener('click', e => { if (e.target.closest('button.primary,button.secondary,.small-btn,.copy,.tab,.back,#musicBtn')) SFX.play('click'); });

// ---------- karte ----------
const SUIT_LABEL = { terracotta: 'Terracotta', sage: 'Sage', oat: 'Oat', lavender: 'Lavender' };
function cardHTML(card, { tag = 'div', cls = '', attrs = '' } = {}) {
  const sym = `#s-${card.suit}`;
  if (card.joker) {
    const stars = Array.from({ length: card.value }, () => `<svg><use href="#s-joker"/></svg>`).join('');
    return `<${tag} class="playing-card joker-card ${cls}" data-card="${card.id}" ${attrs} aria-label="Džoker ${card.value}"><i class="cp"></i><i class="cf"></i><svg class="bgsym"><use href="#s-joker"/></svg><div class="jl">DŽOKER</div><div class="cn">${card.value}</div><div class="pips">${stars}</div><i class="holo"></i></${tag}>`;
  }
  const corner = c => `<div class="ci ${c}"><b>${card.value}</b><svg><use href="${sym}"/></svg></div>`;
  return `<${tag} class="playing-card ${card.suit} ${cls}" data-card="${card.id}" ${attrs} aria-label="${card.value} ${SUIT_LABEL[card.suit]}"><i class="cp"></i><i class="cf"></i><svg class="bgsym"><use href="${sym}"/></svg>${corner('')}<div class="cn">${card.value}</div>${corner('br')}</${tag}>`;
}
const backHTML = (cls = '') => `<div class="card-back ${cls}"></div>`;
$('heroCards').innerHTML = [{ id: 'h1', suit: 'terracotta', value: 7 }, { id: 'h2', suit: 'sage', value: 3 }, { id: 'h3', suit: 'oat', value: 9 }, { id: 'h4', suit: 'lavender', value: 5 }, { id: 'h5', suit: 'joker', value: 4, joker: true }]
  .map((c, i) => cardHTML(c, { attrs: `style="transform:rotate(${(i - 2) * 9}deg) translateY(${Math.abs(i - 2) * 6}px)"` })).join('');
$('taskTotal').textContent = TASK_TOTAL;
const hashStr = s => { let h = 0; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) | 0; return h; };

// ---------- veza ----------
let state = null, myId = null, chain = Promise.resolve();
const dot = document.querySelector('.online-dot');
socket.on('connect', () => { socket.emit('hello', { key: KEY }); $('connText').textContent = 'ONLINE'; dot.classList.remove('off'); });
socket.on('disconnect', () => { dot.classList.add('off'); $('connText').textContent = 'OFFLINE'; toast('Veza prekinuta. Pokušavam se ponovo povezati...'); });
socket.on('noSession', () => { if (state) { state = null; resetGameView(); show('home'); toast('Soba više ne postoji.'); } });
socket.on('left', () => { state = null; resetGameView(); show('home'); });
socket.on('kicked', () => { toast('Domaćin te je uklonio iz sobe.'); });
socket.on('errorMsg', msg => { toast(msg); SFX.play('error'); handSig = ''; if (state && state.gameId) renderHand(false); });
socket.on('state', s => { chain = chain.then(() => applyState(s)).catch(e => console.error(e)); });

// ---------- HOME ----------
$('createBtn').onclick = () => socket.emit('createRoom', { key: KEY, name: playerName() });
$('joinBtn').onclick = () => socket.emit('joinRoom', { key: KEY, code: $('roomCode').value.trim().toUpperCase(), name: playerName() });
$('roomCode').addEventListener('keydown', e => { if (e.key === 'Enter') $('joinBtn').click(); });
document.querySelectorAll('.solo-btn').forEach(b => b.onclick = () => socket.emit('soloStart', { key: KEY, name: playerName(), difficulty: b.dataset.diff }));
$('backHome').onclick = () => socket.emit('leaveRoom');
$('copyCode').onclick = () => { navigator.clipboard?.writeText(state?.code || ''); toast('Kod sobe je kopiran.'); };
$('startBtn').onclick = () => socket.emit('startGame');
document.querySelectorAll('[data-addbot]').forEach(b => b.onclick = () => socket.emit('addBot', b.dataset.addbot));
document.querySelectorAll('input[name=vis]').forEach(r => r.onchange = () => socket.emit('setSettings', { visibility: r.value }));
$('negGoals').onchange = e => socket.emit('setSettings', { negativeGoals: e.target.checked });
$('exitGame').onclick = () => {
  const msg = state?.solo ? 'Napustiti partiju?' : 'Napustiti partiju? Umjesto tebe će igrati bot.';
  if (confirm(msg)) socket.emit('leaveRoom');
};
$('sfxBtn').onclick = () => { const on = SFX.toggleSfx(); $('sfxBtn').classList.toggle('off', !on); };
$('musicBtn').onclick = () => { const on = SFX.toggleMusic(); $('musicBtn').classList.toggle('off', !on); };
$('sfxBtn').classList.toggle('off', !SFX.state.sfx); $('musicBtn').classList.toggle('off', !SFX.state.music);

// ---------- LOBBY ----------
let prevRosterLen = null;
function renderLobby() {
  const s = state, isHost = s.host === myId;
  $('displayCode').textContent = s.code;
  $('playerList').innerHTML = s.roster.map(p => `<div class="player-row"><span class="avatar ${p.bot ? 'bot' : ''}">${p.bot ? '🤖' : esc(p.name[0].toUpperCase())}</span><span>${esc(p.name)}${p.pid === myId ? ' <small>TI</small>' : ''}${p.host ? ' <small>DOMAĆIN</small>' : ''}${p.bot ? `<small>${p.bot === 'hard' ? 'TEŽAK' : 'LAK'}</small>` : ''}</span><span class="state ${p.connected ? '' : 'off'}">${p.connected ? '✓' : 'veza prekinuta'}</span>${isHost && p.pid !== myId ? `<button class="x" data-rm="${p.pid}" title="Ukloni">✕</button>` : ''}</div>`).join('');
  document.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => socket.emit('removePlayer', b.dataset.rm));
  $('botRow').classList.toggle('hidden', !isHost);
  $('startBtn').disabled = !isHost || s.roster.length < 2;
  $('startBtn').firstChild.textContent = !isHost ? 'ČEKA SE DOMAĆIN... ' : s.roster.length < 2 ? 'DODAJ IGRAČA ILI BOTA... ' : 'ZAPOČNI PARTIJU ';
  document.querySelectorAll('input[name=vis]').forEach(r => { r.checked = r.value === s.settings.visibility; r.disabled = !isHost; });
  $('negGoals').checked = s.settings.negativeGoals; $('negGoals').disabled = !isHost;
  document.querySelector('.settings-panel').classList.toggle('locked', !isHost);
  $('settingsHint').textContent = isHost ? 'Postavke vrijede za sljedeću partiju i sve revanše.' : 'Postavke može mijenjati samo domaćin.';
  const ser = s.series;
  $('lobbySeries').classList.toggle('hidden', !ser.games);
  if (ser.games) $('lobbySeries').innerHTML = `Serija traje: <b>${ser.games}</b> partija · ` + ser.players.map(p => `${esc(p.name)} ${p.wins}W`).join(' · ');
  if (prevRosterLen !== null && s.roster.length > prevRosterLen) SFX.play('join'); else if (prevRosterLen !== null && s.roster.length < prevRosterLen) SFX.play('leave');
  prevRosterLen = s.roster.length;
}

// ---------- IGRA: stanje prikaza ----------
let tableEls = new Map(), seatKey = '', handSig = '', lastClickRect = null, targetCard = null;
let lastEvSeq = 0, prevMine = false, resultFor = null, prevHandCounts = {}, prevHandIds = new Set(), prevScores = {}, lastPhase = null;
function resetGameView() {
  tableEls.forEach(el => el.remove()); tableEls.clear(); $('seats').innerHTML = ''; seatKey = ''; handSig = ''; $('hand').innerHTML = '';
  lastEvSeq = 0; prevMine = false; prevHandCounts = {}; prevHandIds = new Set(); prevScores = {}; targetCard = null; $('fxLayer').innerHTML = ''; lastPhase = null;
}
const LAYOUT = { 1: [0], 2: [0, 2], 3: [0, 4, 5], 4: [0, 1, 2, 3] };
const PAN = { 0: 0, 1: -0.65, 2: 0, 3: 0.65, 4: -0.4, 5: 0.4 };
function orderedPlayers() {
  const ps = state.players, i = ps.findIndex(p => p.pid === myId);
  return i < 0 ? ps : [...ps.slice(i), ...ps.slice(0, i)];
}
function seatIndexOf(pid) { const ord = orderedPlayers(), k = ord.findIndex(p => p.pid === pid); return k < 0 ? 0 : (LAYOUT[ord.length] || LAYOUT[4])[k]; }
const seatEl = pid => document.querySelector(`.seat[data-pid="${pid}"]`);
const rectCenter = r => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
const wrapRect = () => $('tableWrap').getBoundingClientRect();
function relPos(r) { const w = wrapRect(), c = rectCenter(r); return { x: c.x - w.left, y: c.y - w.top }; }
const panOf = pid => PAN[seatIndexOf(pid)] || 0;

function ensureSeats() {
  const ord = orderedPlayers(), key = state.gameId + '|' + ord.map(p => p.pid).join(',');
  if (key === seatKey) return; seatKey = key;
  $('seats').innerHTML = ord.map(p => `<div class="seat pos-${seatIndexOf(p.pid)}" data-pid="${p.pid}"><div class="seat-card"><span class="seat-badge hidden">ZAPOČINJE</span><div class="seat-top"><span class="score-avatar"></span><span class="seat-name"></span><i class="conn-dot"></i></div><div class="seat-meta"><span class="seat-hand"><span class="hand-fan"></span><span class="hc"></span></span><span class="seat-score">0</span></div><div class="seat-pile" title="Uzete karte"><div class="pile-stack"></div><span class="pile-count">0</span></div></div></div>`).join('');
  document.querySelectorAll('.seat-pile').forEach(p => p.onclick = openCollection);
}
function activePid() {
  if (state.phase === 'decision') return state.players[state.starter]?.pid;
  if (['playing', 'extension'].includes(state.phase)) return state.players[state.turn]?.pid;
  return null;
}
function updateSeats() {
  const act = activePid();
  state.players.forEach((p, idx) => {
    const el = seatEl(p.pid); if (!el) return;
    el.classList.toggle('you', p.pid === myId); el.classList.toggle('active', p.pid === act); el.classList.toggle('offline', !p.connected);
    const av = el.querySelector('.score-avatar'); av.textContent = p.bot ? '🤖' : p.name[0].toUpperCase();
    el.querySelector('.seat-name').textContent = p.name + (p.pid === myId ? ' (TI)' : '');
    el.querySelector('.hc').textContent = `${p.handCount} ${p.handCount === 1 ? 'karta' : 'karte'}`;
    const fan = el.querySelector('.hand-fan'); if (fan.childElementCount !== p.handCount) fan.innerHTML = backHTML().repeat(p.handCount);
    const sc = el.querySelector('.seat-score'); if (prevScores[p.pid] !== undefined && prevScores[p.pid] !== p.score) { sc.classList.remove('bump'); void sc.offsetWidth; sc.classList.add('bump'); }
    sc.textContent = p.score; prevScores[p.pid] = p.score;
    const stackN = Math.min(3, Math.ceil(p.won / 8)); const st = el.querySelector('.pile-stack');
    if (st.childElementCount !== stackN) st.innerHTML = Array.from({ length: stackN }, (_, i) => `<div class="card-back" style="left:${i * 2}px;top:${-i * 2}px"></div>`).join('');
    el.querySelector('.pile-count').textContent = p.won; el.querySelector('.seat-pile').style.opacity = p.won ? 1 : .35;
    el.querySelector('.seat-badge').classList.toggle('hidden', !(idx === state.starter && ['playing', 'decision', 'extension'].includes(state.phase)));
  });
}

// ---------- animacije (WAAPI) ----------
function flyFrom(el, fromRect, { duration = 460, delay = 0, rotate = -14, scale = 0.6, easing = 'cubic-bezier(.2,.85,.25,1)' } = {}) {
  const to = rectCenter(el.getBoundingClientRect()), from = rectCenter(fromRect);
  return el.animate([{ translate: `${from.x - to.x}px ${from.y - to.y}px`, rotate: `${rotate}deg`, scale, opacity: 0.2 }, { translate: '0 0', rotate: '0deg', scale: 1, opacity: 1 }], { duration, delay, easing, fill: 'backwards' });
}
function flyBack(fromRect, toRect, delay = 0) {
  const f = document.createElement('div'); f.className = 'flyer'; f.innerHTML = backHTML(); f.firstChild.style.fontSize = '6px';
  document.body.appendChild(f);
  const a = rectCenter(fromRect), b = rectCenter(toRect), w = 18, h = 26;
  const an = f.animate([{ transform: `translate(${a.x - w}px,${a.y - h}px) rotate(-10deg) scale(1)`, opacity: .9 }, { transform: `translate(${b.x - w}px,${b.y - h}px) rotate(12deg) scale(.8)`, opacity: .2 }], { duration: 420, delay, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'both' });
  an.onfinish = () => f.remove();
}
function burst(x, y, n = 18) {
  const b = document.createElement('div'); b.className = 'burst'; b.style.left = x + 'px'; b.style.top = y + 'px';
  b.innerHTML = Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2 + Math.random() * .4, d = 50 + Math.random() * 70; return `<i style="--dx:${Math.cos(a) * d}px;--dy:${Math.sin(a) * d}px;animation-delay:${Math.random() * .08}s"></i>`; }).join('');
  $('fxLayer').appendChild(b); setTimeout(() => b.remove(), 1200);
}
function goldFlash(x, y) {
  const w = wrapRect(), f = document.createElement('div'); f.className = 'gold-flash'; f.style.setProperty('--fx', (x / w.width * 100) + '%'); f.style.setProperty('--fy', (y / w.height * 100) + '%');
  $('fxLayer').appendChild(f); setTimeout(() => f.remove(), 900);
}
function floatText(cls, text, x, y) { const e = document.createElement('div'); e.className = cls; e.style.left = x + 'px'; e.style.top = y + 'px'; e.innerHTML = text; $('fxLayer').appendChild(e); setTimeout(() => e.remove(), 2400); }

async function animateSweep(next) {
  const winPid = next.lastTrick.winner, seat = seatEl(winPid), pile = seat?.querySelector('.seat-pile');
  const target = rectCenter((pile || seat || $('deckPile')).getBoundingClientRect());
  SFX.play('sweep', panOf(winPid));
  const els = [...tableEls.values()];
  await Promise.all(els.map((el, i) => {
    const c = rectCenter(el.getBoundingClientRect());
    return el.animate([{ translate: '0 0', scale: 1, rotate: '0deg', opacity: 1 }, { translate: `${target.x - c.x}px ${target.y - c.y}px`, scale: .35, rotate: `${(i % 2 ? 1 : -1) * 40}deg`, opacity: .15 }], { duration: 600, delay: i * 70, easing: 'cubic-bezier(.55,0,.75,.35)', fill: 'forwards' }).finished.catch(() => {});
  }));
  els.forEach(el => el.remove()); tableEls.clear();
  SFX.play('pile', panOf(winPid));
  const wp = pile ? relPos(pile.getBoundingClientRect()) : { x: 100, y: 100 };
  floatText('float-score', `+${next.lastTrick.count}`, wp.x, wp.y);
  if (pile) { pile.classList.remove('pile-bump'); void pile.offsetWidth; pile.classList.add('pile-bump'); }
  if (next.players.some(p => p.pid === myId)) SFX.play(winPid === myId ? 'trickWin' : 'trickLose');
}

// ---------- karte na stolu ----------
function renderTable(quiet) {
  const plays = state.plays, ids = new Set(plays.map(p => p.card.id));
  for (const [id, el] of tableEls) if (!ids.has(id)) { el.remove(); tableEls.delete(id); }
  const totals = {}, seen = {}; plays.forEach(p => totals[p.pid] = (totals[p.pid] || 0) + 1);
  plays.forEach((p, order) => {
    const k = totals[p.pid], i = seen[p.pid] = (seen[p.pid] ?? -1) + 1, slot = seatIndexOf(p.pid), vertical = slot === 1 || slot === 3;
    const ox = vertical ? (i - (k - 1) / 2) * 8 : (i - (k - 1) / 2) * 30, oy = vertical ? (i - (k - 1) / 2) * 26 : i * 2;
    const rot = ((hashStr(p.card.id) % 15) - 7) + (i - (k - 1) / 2) * 3;
    let el = tableEls.get(p.card.id), fresh = false;
    if (!el) {
      const tmp = document.createElement('div'); tmp.innerHTML = cardHTML(p.card, { cls: 'tcard' }); el = tmp.firstElementChild;
      el.onclick = () => { targetCard = targetCard === p.card.id ? null : p.card.id; tableEls.forEach((e, id) => e.classList.toggle('targeted', id === targetCard)); updateReactionHint(); };
      $('tableCards').appendChild(el); tableEls.set(p.card.id, el); fresh = true;
    }
    el.className = el.className.replace(/\bslot-\d\b/g, '').trim() + ` slot-${slot}`;
    el.style.transform = `translate(calc(-50% + ${ox}px), calc(-50% + ${oy}px)) rotate(${rot}deg)`;
    el.style.zIndex = 10 + order;
    el.classList.toggle('leader', state.currentBest?.id === p.card.id);
    el.classList.toggle('targeted', targetCard === p.card.id);
    if (i === 0) { let who = el.querySelector('.who'); if (!who) { who = document.createElement('span'); who.className = 'who'; el.appendChild(who); } who.textContent = p.name; }
    if (fresh && !quiet) {
      const from = p.pid === myId && lastClickRect ? lastClickRect : (seatEl(p.pid)?.querySelector('.seat-card')?.getBoundingClientRect() || $('deckPile').getBoundingClientRect());
      if (p.pid === myId) lastClickRect = null;
      flyFrom(el, from, { duration: p.pid === myId ? 380 : 520, rotate: p.pid === myId ? 8 : -18, scale: p.pid === myId ? 1.25 : .7 });
      SFX.play(p.pid === myId ? 'play' : 'playOpp', panOf(p.pid));
      setTimeout(() => {
        if (!el.isConnected) return;
        const pos = relPos(el.getBoundingClientRect());
        if (p.card.joker) { SFX.play('joker'); burst(pos.x, pos.y, 22); goldFlash(pos.x, pos.y); floatText('float-label', 'DŽOKER!', pos.x, pos.y - 30); }
        if (p.ext) { SFX.play('extend'); el.classList.add('ext-glow'); floatText('float-label', 'PRODUŽENO ↗', pos.x, pos.y - (p.card.joker ? 62 : 30)); setTimeout(() => el.classList.remove('ext-glow'), 1200); }
      }, 330);
    }
  });
}

// ---------- ruka ----------
function myAction(s) {
  if (s.phase === 'decision') return s.players[s.starter]?.pid === myId;
  if (['playing', 'extension'].includes(s.phase)) return s.players[s.turn]?.pid === myId;
  return false;
}
const power = (c, lead) => c ? (c.joker ? 100 + c.value : c.suit === lead ? c.value : 0) : -1;
function renderHand(newGame) {
  const s = state, myTurn = s.players[s.turn]?.pid === myId, ext = s.phase === 'extension' && myTurn;
  const hand = [...s.hand].sort((a, b) => (a.joker - b.joker) || a.suit.localeCompare(b.suit) || a.value - b.value);
  const flags = hand.map(c => {
    const legalExt = ext && (c.joker || (s.leadSuit && c.suit === s.leadSuit)) && power(c, s.leadSuit) > power(s.currentBest, s.leadSuit);
    return { c, legalExt, enabled: (myTurn && s.phase === 'playing') || legalExt };
  });
  const sig = flags.map(f => f.c.id + (f.enabled ? 1 : 0) + (f.legalExt ? 'e' : '')).join('|');
  $('handCount').textContent = `${hand.length} ${hand.length === 1 ? 'KARTA' : 'KARTE'}`;
  if (sig === handSig) return; handSig = sig;
  const n = flags.length;
  $('hand').innerHTML = flags.map(({ c, legalExt, enabled }, i) => cardHTML(c, { tag: 'button', cls: `hand-card ${legalExt ? 'extension-legal' : ''} ${enabled && !ext ? 'myturn' : ''}`, attrs: `${enabled ? '' : 'disabled'} style="--rot:${((i - (n - 1) / 2) * 3.2).toFixed(1)}deg;--dy:${(Math.abs(i - (n - 1) / 2) * 3).toFixed(1)}px"` })).join('');
  const els = [...document.querySelectorAll('#hand .hand-card')], deck = $('deckPile').getBoundingClientRect();
  // nove karte u ruci (dizanje) lete iz špila
  const fresh = els.filter(el => !prevHandIds.has(el.dataset.card));
  if (!newGame) fresh.forEach((el, i) => { flyFrom(el, deck, { duration: 480, delay: i * 130 }); SFX.play('draw', 0); });
  else els.forEach(el => el.style.opacity = 0);
  prevHandIds = new Set(hand.map(c => c.id));
}
let lastHover = 0;
$('hand').addEventListener('mouseover', e => { const b = e.target.closest('.hand-card'); if (b && !b.disabled && Date.now() - lastHover > 90) { lastHover = Date.now(); SFX.play('hover'); } });
$('hand').addEventListener('click', e => {
  const b = e.target.closest('.hand-card'); if (!b || b.disabled) return;
  lastClickRect = b.getBoundingClientRect(); b.disabled = true; b.classList.add('lifting'); SFX.play('lift');
  setTimeout(() => socket.emit('playCard', b.dataset.card), 140);
});
$('finishBtn').onclick = () => socket.emit('decision', 'finish');
$('extendBtn').onclick = () => socket.emit('decision', 'extend');

// ---------- reakcije ----------
$('reactionBar').innerHTML = `<div class="reaction-hint" id="reactionHint"></div>` + EMOJIS.map(e => `<button data-emoji="${e}" title="Reakcija">${e}</button>`).join('');
$('reactionBar').addEventListener('click', e => {
  const b = e.target.closest('[data-emoji]'); if (!b) return;
  socket.emit('react', { emoji: b.dataset.emoji, cardId: targetCard && tableEls.has(targetCard) ? targetCard : null });
});
function updateReactionHint() { $('reactionHint').textContent = targetCard && tableEls.has(targetCard) ? 'Reakcija ide na označenu kartu na stolu (klikni je ponovo da poništiš).' : 'Klikni kartu na stolu da reaguješ na nju, ili samo pošalji emoji.'; }
updateReactionHint();
function showReaction(ev) {
  const p = state.players.find(x => x.pid === ev.pid), name = p ? p.name : '';
  const cardEl = ev.cardId && tableEls.get(ev.cardId);
  let pos;
  if (cardEl) {
    pos = relPos(cardEl.getBoundingClientRect());
    cardEl.querySelector('.tcard-react')?.remove(); const bub = document.createElement('span'); bub.className = 'tcard-react'; bub.textContent = ev.emoji; cardEl.appendChild(bub); setTimeout(() => bub.remove(), 2600);
  } else { const s = seatEl(ev.pid); pos = s ? relPos(s.querySelector('.seat-card').getBoundingClientRect()) : { x: 100, y: 100 }; pos.y -= 40; }
  floatText('float-emoji', `${ev.emoji}<small>${esc(name)}</small>`, pos.x, pos.y);
  if (ev.pid !== myId) SFX.play('react');
}
// reaguj i bez klika: lokalni zvuk pošiljaoca
$('reactionBar').addEventListener('click', e => { if (e.target.closest('[data-emoji]')) SFX.play('react'); });

// ---------- zadaci ----------
function renderTasks() {
  const s = state, prog = s.myProgress || {};
  $('tasksList').innerHTML = s.tasks.map(t => {
    const owner = s.players.find(p => p.pid === t.claimedBy), pr = prog[t.id], neg = t.reward < 0;
    const bar = pr && !t.claimedBy ? `<span class="task-bar"><i style="width:${Math.min(100, pr.cur / pr.max * 100)}%"></i></span><small>Tvoj napredak: ${Math.min(pr.cur, pr.max)}/${pr.max}</small>` : '';
    return `<div class="task ${t.claimedBy ? 'done' : ''} ${neg ? 'neg' : ''}" data-task="${t.id}"><span class="task-check">${neg ? '☠' : t.claimedBy ? '✓' : '○'}</span><span><b>${esc(t.title)}</b>${bar}${owner ? `<small class="owner">${neg ? 'Dobio' : 'Osvojio'}: ${esc(owner.name)}</small>` : ''}</span><b class="reward ${neg ? 'negative' : ''}">${t.reward > 0 ? '+' : ''}${t.reward}</b></div>`;
  }).join('');
  $('taskCount').textContent = `${s.tasks.filter(t => t.claimedBy).length} / ${s.tasks.length}`;
}
let bannerT;
function showBanner(ev) {
  const p = state.players.find(x => x.pid === ev.pid), good = ev.reward > 0, b = $('banner');
  b.className = `task-banner ${good ? 'good' : 'bad'}`;
  b.innerHTML = `<span class="ic">${good ? '🏆' : '☠️'}</span><div><b>${esc(p ? p.name : '')} ${good ? 'ispunjava zadatak!' : 'je pogođen negativnim ciljem!'}</b><small>${esc(ev.title)}</small></div><span class="pts">${good ? '+' : ''}${ev.reward}</span>`;
  void b.offsetWidth; b.classList.add('show'); clearTimeout(bannerT); bannerT = setTimeout(() => b.classList.remove('show'), 3600);
  SFX.play(good ? 'taskGood' : 'taskBad');
  const s = seatEl(ev.pid); if (s) { const pos = relPos(s.querySelector('.seat-card').getBoundingClientRect()); if (good) burst(pos.x, pos.y, 20); floatText('float-score', `${good ? '+' : ''}${ev.reward}`, pos.x, pos.y - 20); }
  const row = document.querySelector(`[data-task="${ev.taskId}"]`); if (row) row.classList.add('flash');
}
function handleEvents(quiet) {
  const evs = state.events.filter(e => e.seq > lastEvSeq);
  lastEvSeq = state.evSeq;
  if (quiet) return;
  for (const ev of evs) {
    if (ev.type === 'react') showReaction(ev);
    else if (ev.type === 'task') showBanner(ev);
    else if (ev.type === 'replaced') toast('Igrač je napustio partiju — bot preuzima njegovo mjesto.');
    else if (ev.type === 'resume') SFX.play('resume');
  }
}

// ---------- pauza ----------
let pauseTimer = null;
function renderPause() {
  const s = state, on = s.phase === 'paused'; $('pauseOverlay').classList.toggle('hidden', !on);
  clearInterval(pauseTimer);
  if (!on) return;
  const who = s.pause?.name || 'Igrač', skew = Date.now() - s.now;
  $('pauseTitle').textContent = `${who} se ponovo povezuje...`;
  const upd = () => { const left = s.pause?.deadline ? Math.max(0, Math.round((s.pause.deadline + skew - Date.now()) / 1000)) : null; $('pauseSub').textContent = left === null ? 'Partija je pauzirana.' : `Partija je pauzirana. Ako se ne vrati za ${left} s, mijenja ga bot.`; };
  upd(); pauseTimer = setInterval(upd, 1000);
}

// ---------- podjela ----------
function dealAnimation() {
  SFX.play('shuffle');
  const ord = orderedPlayers(), cards = [...document.querySelectorAll('#hand .hand-card')]; let t = 650;
  for (let r = 0; r < 4; r++) for (const p of ord) {
    const when = t; t += 120;
    setTimeout(() => {
      const deck = $('deckPile').getBoundingClientRect();
      SFX.play('deal', panOf(p.pid));
      if (p.pid === myId) { const el = cards[r]; if (el && el.isConnected) { el.style.opacity = ''; flyFrom(el, deck, { duration: 420 }); } }
      else { const s = seatEl(p.pid); if (s) flyBack(deck, s.querySelector('.seat-card').getBoundingClientRect()); }
    }, when);
  }
  setTimeout(() => cards.forEach(el => { if (el.isConnected) el.style.opacity = ''; }), t + 450);
}

// ---------- glavni render ----------
function renderGame({ newGame, quiet }) {
  const s = state;
  $('roundLabel').textContent = `• ŠTIH ${s.round}`;
  ensureSeats(); updateSeats();
  if (!newGame && !quiet) s.players.forEach(p => { if (p.pid !== myId && prevHandCounts[p.pid] !== undefined && p.handCount > prevHandCounts[p.pid]) { const el = seatEl(p.pid); if (el) for (let i = 0; i < p.handCount - prevHandCounts[p.pid]; i++) flyBack($('deckPile').getBoundingClientRect(), el.querySelector('.seat-card').getBoundingClientRect(), i * 120); } });
  s.players.forEach(p => prevHandCounts[p.pid] = p.handCount);
  $('deckCount').textContent = s.deckCount; $('deckPile').classList.toggle('empty', s.deckCount === 0);
  renderTable(quiet || newGame);
  renderHand(newGame);
  renderTasks();
  const myTurn = s.players[s.turn]?.pid === myId, decision = s.phase === 'decision' && s.players[s.starter]?.pid === myId, extPick = s.phase === 'extension' && myTurn;
  $('statusText').textContent = s.message || 'Odaberi kartu';
  $('decisionActions').classList.toggle('hidden', !decision);
  $('extendBtn').disabled = !decision || !s.canExtend; $('extendBtn').textContent = s.canExtend ? 'PRODUŽI ŠTIH ↗' : (s.bidRound >= 4 ? 'MAKSIMUM PRODUŽENJA' : 'NEMAŠ JAČU KARTU');
  $('finishBtn').disabled = !decision;
  const starter = s.players[s.starter]?.name;
  $('turnHint').textContent = s.spectator ? 'Gledaš partiju.' : s.phase === 'paused' ? 'Partija je pauzirana.' : extPick ? 'Odaberi označenu jaču kartu ili džokera.' : decision ? 'Ti si započeo štih. Odluči šta dalje.' : myTurn && s.phase === 'playing' ? 'Tvoj potez. Moraš odigrati kartu.' : s.phase === 'decision' ? `Čeka se odluka igrača ${starter}.` : s.phase === 'extension' ? `${starter} bira kartu za produženje.` : 'Čeka se protivnik...';
  const me = s.players.find(p => p.pid === myId);
  $('collectionCount').textContent = me ? me.won : 0;
  renderPause();
  handleEvents(quiet);
  const mine = myAction(s);
  if (mine && !prevMine && !quiet && !newGame) SFX.play(s.phase === 'decision' ? 'decision' : 'yourTurn');
  prevMine = mine;
  if (newGame) dealAnimation();
  if (s.phase === 'paused' && lastPhase !== 'paused') SFX.play('pause');
  lastPhase = s.phase;
}

async function applyState(next) {
  const old = state, newGame = !!next.gameId && (!old || old.gameId !== next.gameId), quiet = !old;
  if (old && next.gameId && old.gameId === next.gameId && next.trickSeq > old.trickSeq && next.lastTrick && tableEls.size) await animateSweep(next);
  state = next; myId = next.me;
  if (next.phase === 'lobby') { if (old?.phase !== 'lobby') resetGameView(); show('lobby'); renderLobby(); return; }
  if (newGame) resetGameView();
  if (next.phase === 'finished') {
    if (old && old.gameId === next.gameId && old.phase !== 'finished' && !next.spectator) { show('game'); renderGame({ newGame: false, quiet: false }); await sleep(1500); }
    show('result'); renderResult(); return;
  }
  show('game'); renderGame({ newGame, quiet });
}

// ---------- uzete karte ----------
function sortCards(cards) { return [...cards].sort((a, b) => (a.joker - b.joker) || a.suit.localeCompare(b.suit) || a.value - b.value); }
function openCollection() {
  if (!state?.players) return;
  $('collectionBody').innerHTML = state.players.map(p => {
    const cards = p.wonCards;
    const body = cards === null ? `<div class="hidden-pile">${backHTML()}<span>Karte su skrivene (${state.settings.visibility === 'hidden' ? 'domaćin je sakrio sve uzete karte' : 'protivničke uzete karte su skrivene'}).</span></div>` : cards.length ? `<div class="collection-grid">${sortCards(cards).map(c => cardHTML(c)).join('')}</div>` : '<p class="empty-collection">Još nema uzetih karata.</p>';
    return `<section class="collection-player"><div class="collection-player-head"><h3>${esc(p.name)}${p.pid === myId ? ' (TI)' : ''}</h3><span>${p.won} uzetih karata</span></div>${body}</section>`;
  }).join('');
  $('collectionModal').classList.remove('hidden');
}
$('collectionBtn').onclick = openCollection;
$('closeCollection').onclick = () => $('collectionModal').classList.add('hidden');
$('collectionModal').onclick = e => { if (e.target === $('collectionModal')) $('collectionModal').classList.add('hidden'); };

// ---------- statistika ----------
const STAT_ROWS = [['played', 'Odigrano karata'], ['tricks', 'Osvojeno štihova'], ['extended', 'Produženja'], ['jokersPlayed', 'Odigranih džokera'], ['cardsWon', 'Uzeto karata'], ['tasks', 'Ispunjenih zadataka'], ['taskPoints', 'Bodovi od zadataka'], ['negTasks', 'Negativnih ciljeva'], ['bestStreak', 'Najduži niz štihova'], ['score', 'Bodovi']];
function statsTable(cols, series) {
  const rows = [...(series ? [['games', 'Partija'], ['wins', 'Pobjeda']] : []), ...STAT_ROWS];
  const get = (c, k) => ['games', 'wins'].includes(k) ? c[k] : c.stats[k];
  return `<div class="stats-wrap"><table class="stats-table"><thead><tr><th></th>${cols.map(c => `<th>${esc(c.name)}</th>`).join('')}</tr></thead><tbody>${rows.map(([k, name]) => {
    const vals = cols.map(c => get(c, k) || 0), max = Math.max(...vals);
    return `<tr><td>${series && k === 'score' ? 'Ukupno bodova' : name}</td>${vals.map(v => `<td class="${v === max && max > 0 && k !== 'negTasks' ? 'best' : ''} ${k === 'negTasks' && v > 0 ? 'neg' : ''}">${v}</td>`).join('')}</tr>`;
  }).join('')}</tbody></table></div>`;
}
let statsTab = 'game';
function renderStats() {
  if (!state?.players) return;
  const ser = state.series, cols = state.players.map(p => ({ name: p.name, stats: p.stats }));
  const serCols = ser.players.map(p => ({ name: p.name, stats: p.stats, games: p.games, wins: p.wins }));
  $('statsBody').innerHTML = `<div class="tabs"><button class="tab ${statsTab === 'game' ? 'on' : ''}" data-tab="game">OVA PARTIJA</button><button class="tab ${statsTab === 'series' ? 'on' : ''}" data-tab="series">SERIJA (${ser.games})</button></div>` +
    (statsTab === 'game' ? statsTable(cols, false) + '<p class="stats-note">Statistika se prati tokom partije i nakon kraja se pribraja seriji kroz revanše.</p>' : serCols.length ? statsTable(serCols, true) + `<p class="stats-note">Serija traje dok se igraju revanši u istoj sobi. Odigrano partija: ${ser.games}.</p>` : '<p class="stats-note">Serija počinje kada se završi prva partija.</p>');
  document.querySelectorAll('#statsBody [data-tab]').forEach(b => b.onclick = () => { statsTab = b.dataset.tab; renderStats(); });
}
$('statsBtn').onclick = () => { statsTab = 'game'; renderStats(); $('statsModal').classList.remove('hidden'); };
$('closeStats').onclick = () => $('statsModal').classList.add('hidden');
$('statsModal').onclick = e => { if (e.target === $('statsModal')) $('statsModal').classList.add('hidden'); };
document.addEventListener('keydown', e => { if (e.key === 'Escape') { $('collectionModal').classList.add('hidden'); $('statsModal').classList.add('hidden'); } });

// ---------- rezultat ----------
function renderResult() {
  const s = state, isHost = s.host === myId;
  $('collectionModal').classList.add('hidden'); $('statsModal').classList.add('hidden');
  const sorted = [...s.players].sort((a, b) => b.score - a.score), winners = s.players.filter(p => s.winners.includes(p.pid));
  $('winnerTitle').textContent = winners.length > 1 ? 'Neriješeno!' : `${winners[0]?.name || ''} pobjeđuje!`;
  $('winnerSub').textContent = s.series.games > 1 ? `Partija ${s.series.games} u seriji` : 'Konačni rezultat partije';
  const medals = ['🥇', '🥈', '🥉', ''];
  $('finalScores').innerHTML = sorted.map((p, i) => `<div class="final-row ${s.winners.includes(p.pid) ? 'win' : ''}"><span>${medals[i] || ''} ${i + 1}. ${esc(p.name)}${p.pid === myId ? ' (TI)' : ''}</span><b>${p.score}</b></div>`).join('');
  const cols = s.players.map(p => ({ name: p.name, stats: p.stats }));
  const serCols = s.series.players.map(p => ({ name: p.name, stats: p.stats, games: p.games, wins: p.wins }));
  $('resultStats').innerHTML = `<div class="eyebrow" style="margin-top:8px">STATISTIKA PARTIJE</div>${statsTable(cols, false)}${s.series.games > 1 ? `<div class="eyebrow" style="margin-top:18px">SERIJA · ${s.series.games} PARTIJA</div>${statsTable(serCols, true)}` : ''}`;
  $('resultActions').innerHTML = isHost ? `<button class="primary" id="rematchBtn">REVANŠ ↗</button><button class="secondary" id="lobbyBtn">ČEKAONICA</button><button class="secondary" id="leaveBtn">IZLAZ</button>` : `<button class="secondary" id="leaveBtn">IZLAZ</button>`;
  if (isHost) { $('rematchBtn').onclick = () => socket.emit('rematch'); $('lobbyBtn').onclick = () => socket.emit('toLobby'); }
  $('leaveBtn').onclick = () => socket.emit('leaveRoom');
  $('resultWait').innerHTML = (isHost ? 'Revanš pokreće novu partiju s istim igračima, a statistika serije se nastavlja.' : 'Čeka se da domaćin pokrene revanš...') + `<br>U sobi: ${s.roster.map(p => esc(p.name) + (p.connected ? '' : ' (offline)')).join(', ')}`;
  if (resultFor !== s.gameId) {
    resultFor = s.gameId;
    if (s.spectator) return;
    setTimeout(() => SFX.play(s.winners.length > 1 ? 'draw_game' : s.winners.includes(myId) ? 'win' : 'lose'), 250);
  }
}
