const socket = io();
let state = null, solo = false, soloState = null, myId = null, aiDifficulty = 'easy';
let audioCtx = null;
function sound(type='play') {
  try { audioCtx ||= new (window.AudioContext || window.webkitAudioContext)(); if(audioCtx.state==='suspended') audioCtx.resume();
    const now=audioCtx.currentTime, osc=audioCtx.createOscillator(), gain=audioCtx.createGain();
    const tones={play:[520,.09,'triangle'],deal:[390,.06,'sine'],win:[660,.22,'sine'],extend:[780,.12,'triangle'],joker:[180,.25,'sawtooth'],task:[880,.3,'triangle'],click:[300,.04,'sine']};
    const [freq,dur,wave]=tones[type]||tones.play;osc.type=wave;osc.frequency.setValueAtTime(freq,now);osc.frequency.exponentialRampToValueAtTime(Math.max(70,freq*.72),now+dur);gain.gain.setValueAtTime(.0001,now);gain.gain.exponentialRampToValueAtTime(.12,now+.012);gain.gain.exponentialRampToValueAtTime(.0001,now+dur);osc.connect(gain);gain.connect(audioCtx.destination);osc.start(now);osc.stop(now+dur+.02);
  }catch(e){}
}
function playReaction(emoji){socket.emit('reaction',{emoji});sound('click');}
const SUIT_SYMBOLS={terracotta:'◆',sage:'♣',oat:'●',lavender:'✦',joker:'★'};
const sessionKey='sedmice-session';

const $ = id => document.getElementById(id);
const screens = ['home', 'lobby', 'game', 'result'];
function show(id) { screens.forEach(screen => $(screen).classList.toggle('active', screen === id)); }
function playerName() { return $('playerName').value.trim().slice(0, 18) || 'Igrač'; }
function toast(message) { const el = $('toast'); el.textContent = message; el.classList.add('show'); setTimeout(() => el.classList.remove('show'), 2600); }
function esc(value) { return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char])); }
function cardName(card) { return card.joker ? `DŽOKER ${card.value}` : `${card.value} · ${card.suit.toUpperCase()}`; }
function cardMarkup(card, small = false) { const sym=SUIT_SYMBOLS[card.suit]||'★';return `<div class="playing-card ${card.suit} ${card.joker ? 'joker-card' : ''} ${small ? 'collection-card' : ''}"><small>${card.joker ? '✧ DŽOKER' : sym+' '+card.suit.toUpperCase()}</small><b>${card.value}</b><small>${card.joker ? `SNAGA ${card.value}/4` : sym+' '+card.suit.toUpperCase()}</small></div>`; }
$('createBtn').onclick = () => socket.emit('createRoom', playerName());
$('joinBtn').onclick = () => socket.emit('joinRoom', { code: $('roomCode').value.trim().toUpperCase(), name: playerName() });
$('backHome').onclick = () => {socket.emit('leaveRoom');localStorage.removeItem(sessionKey);state=null;show('home');};
$('copyCode').onclick = () => { navigator.clipboard?.writeText(state?.code || ''); toast('Kod sobe je kopiran.'); };
$('startBtn').onclick = () => socket.emit('startGame');
$('exitGame').onclick = () => { if (confirm('Napustiti partiju?')) { if(!solo) socket.emit('leaveRoom'); localStorage.removeItem(sessionKey); state=null; solo=false; show('home'); } };
socket.on('connect', () => { myId = socket.id; const saved=JSON.parse(localStorage.getItem(sessionKey)||'null'); if(saved) socket.emit('reconnectRoom',saved); });
socket.on('session',data=>localStorage.setItem(sessionKey,JSON.stringify(data)));
socket.on('reaction',data=>{const feed=$('reactionFeed');if(!feed)return;const el=document.createElement('span');el.className='reaction-pop';el.textContent=data.emoji;feed.appendChild(el);setTimeout(()=>el.remove(),1500);});
$('visibilitySelect').onchange=e=>socket.emit('setSettings',{visibility:e.target.value});
document.querySelectorAll('[data-emoji]').forEach(b=>b.onclick=()=>playReaction(b.dataset.emoji));
socket.on('errorMsg', toast);
socket.on('state', next => { const prev=state; if(next.phase==='playing'&&prev?.phase==='lobby')sound('deal'); if(prev&&next.round>prev.round){const table=$('game').querySelector('.table-area');table?.classList.add('trick-won');setTimeout(()=>table?.classList.remove('trick-won'),850);} if(next.message!==prev?.message&&/cilj|zadatak|ispunio/i.test(next.message||''))sound('task'); if(next.phase==='finished'&&prev?.phase!=='finished')sound('win'); else if(prev&&next.plays?.length>(prev.plays?.length||0)){const c=next.plays[next.plays.length-1]?.card;sound(c?.joker?'joker':'play');} else if(prev&&next.round>prev.round)sound('win'); state = next; solo = false; if (next.phase === 'lobby') { show('lobby'); renderLobby(); } else if (['playing', 'decision', 'extension', 'paused'].includes(next.phase)) { show('game'); renderGame(); } else if (next.phase === 'finished') { show('result'); renderResult(); } });
function renderLobby() {
  $('displayCode').textContent = state.code; $('visibilitySelect').value=state.settings?.visibility||'opponents'; $('visibilitySelect').disabled=state.host!==myId;
  $('playerList').innerHTML = state.players.map((player, index) => `<div class="player-row"><span class="avatar">${esc(player.name.slice(0, 1).toUpperCase())}</span><span>${esc(player.name)} ${player.host ? '<small>DOMAĆIN</small>' : ''}</span><b>${index === 0 ? '●' : '✓'}</b></div>`).join('');
  $('startBtn').disabled = state.host !== myId || state.players.length < 2;
  $('startBtn').textContent = state.players.length < 2 ? 'ČEKA SE IGRAČ...' : 'ZAPOČNI PARTIJU ↗';
}
function renderTasks(players, tasks, viewerId) {
  const me = players.find(player => player.id === viewerId);
  const myCards = me?.wonCards || me?.won || [];
  $('tasksList').innerHTML = tasks.map(task => {
    const owner = players.find(player => player.id === task.claimedBy);
    let progress = null, target = null;
    if (task.kind === 'rank') { progress = myCards.filter(card => !card.joker && card.value === task.value).length; target = 3; }
    if (task.kind === 'suit') { progress = myCards.filter(card => card.suit === task.value).length; target = 6; }
    if (task.kind === 'all_values' || task.kind === 'all') { progress = new Set(myCards.filter(card => !card.joker).map(card => card.value)).size; target = 9; }
    if (task.kind === 'streak') { progress = me?.streak || 0; target = 3; }
    if (task.kind === 'jokers') { progress = myCards.filter(card => card.joker).length; target = 3; }
    if (task.kind === 'four_jokers') { progress = myCards.filter(card => card.joker).length; target = 4; }
    const progressText = progress === null ? '' : `<small class="task-progress">Tvoj napredak: ${Math.min(progress, target)}/${target}</small>`;
    return `<div class="task ${task.claimedBy ? 'done' : ''}"><span class="task-check">${task.claimedBy ? '✓' : '○'}</span><span>${esc(task.title)}${progressText}${owner ? `<small>Osvojio: ${esc(owner.name)}</small>` : ''}</span><b class="reward ${task.reward < 0 ? 'negative' : ''}">${task.reward > 0 ? '+' : ''}${task.reward}</b></div>`;
  }).join('');
  $('taskCount').textContent = `${tasks.filter(task => task.claimedBy).length} / ${tasks.length}`;
}
function renderGame() {
  const me = state.players.find(player => player.id === myId);
  $('roundLabel').textContent = `• ŠTIH ${state.round}`;
  $('scoreboard').innerHTML = state.players.map(player => `<div class="score-chip ${player.id === myId ? 'you' : ''} ${player.id === state.players[state.turn]?.id ? 'active-turn' : ''} ${player.connected===false?'disconnected':''}"><span class="score-avatar">${esc(player.name[0].toUpperCase())}</span><span class="score-name">${esc(player.name)}${player.id === myId ? ' (TI)' : ''}</span><b>${player.score}</b><small>${player.handCount} u ruci · ${player.won} osvojeno</small>${player.connected===false?'<small>PREKINUTA VEZA</small>':''}</div>`).join('');
  $('tableSeats').innerHTML=state.players.map((p,i)=>`<div class="table-seat seat-${i} ${p.id===state.players[state.turn]?.id?'seat-active':''}"><b>${esc(p.name)}</b><span>${p.handCount} karte · ${p.score} bod.</span></div>`).join('');
  $('playerStats').innerHTML=state.players.map(p=>`<div><b>${esc(p.name)}</b><span>${p.stats?.cardsPlayed||0} odigranih · ${p.stats?.tricksWon||0} štiha · ${p.stats?.extensions||0} produženja</span></div>`).join('');
  $('statusText').textContent = state.message || 'Odaberi kartu';
  $('playedCards').innerHTML = state.plays.map((play,i) => `<div class="played-wrap card-arrive" style="--card-index:${i}">${cardMarkup(play.card)}<span>${esc(play.name)}</span></div>`).join('');
  const myTurn = state.players[state.turn]?.id === myId;
  const decision = state.phase === 'decision' && myTurn;
  const extensionPick = state.phase === 'extension' && myTurn;
  $('decisionActions').classList.toggle('hidden', !decision);
  $('finishBtn').disabled = !decision;
  $('extendBtn').disabled = !decision || !state.canExtend;
  $('extendBtn').textContent = state.canExtend ? 'PRODUŽI ŠTIH ↗' : 'NEMAŠ JAČU KARTU';
  $('turnHint').textContent = extensionPick ? 'Odaberi označenu jaču kartu ili džokera.' : decision ? 'Ti si započeo štih. Odluči šta dalje.' : myTurn ? 'Tvoj potez. Moraš odigrati kartu.' : state.phase === 'decision' ? `Čeka se odluka igrača ${state.players[state.starter]?.name}.` : state.phase === 'extension' ? `Čeka se da ${state.players[state.starter]?.name} odabere kartu za produženje.` : 'Čeka se protivnik...';
  $('handCount').textContent = `${state.hand.length} KARTE`;
  $('hand').innerHTML = state.hand.map(card => {
    const legalExtension = extensionPick && (card.joker || (state.leadSuit && card.suit === state.leadSuit)) && cardPower(card, state.leadSuit) > cardPower(state.currentBest, state.leadSuit);
    const enabled = (myTurn && state.phase === 'playing') || legalExtension;
    return `<button class="playing-card hand-card deal-in ${card.suit} ${card.joker ? 'joker-card' : ''} ${legalExtension ? 'extension-legal' : ''}" data-card="${card.id}" ${!enabled ? 'disabled' : ''}><small>${card.joker ? '★ DŽOKER' : card.suit[0].toUpperCase()}</small><b>${card.value}</b><small>${card.joker ? `SNAGA ${card.value}/4` : card.suit.toUpperCase()}</small></button>`;
  }).join('');
  document.querySelectorAll('[data-card]').forEach(button => button.onclick = () => {sound(button.classList.contains('joker-card')?'joker':'play');socket.emit('playCard', button.dataset.card);});
  $('collectionCount').textContent = me?.won || 0;
  renderTasks(state.players, state.tasks, myId);
}
function renderResult() {
  const sorted = [...state.players].sort((a, b) => b.score - a.score);
  $('winnerTitle').textContent = `${sorted[0].name} pobjeđuje!`;
  $('winnerSub').textContent = 'Konačni rezultat partije';
  $('finalScores').innerHTML = sorted.map((player, index) => `<div class="final-row"><span>${index + 1}. ${esc(player.name)}</span><b>${player.score} bodova</b><small>${player.stats?.cardsPlayed||0} karata · ${player.stats?.tricksWon||0} štiha · ${player.stats?.extensions||0} produženja</small></div>`).join(''); $('rematchBtn').style.display=state.host===myId?'':'none';
}
$('finishBtn').onclick = () => solo ? soloDecision('finish') : socket.emit('decision', 'finish');
$('extendBtn').onclick = () => solo ? soloDecision('extend') : socket.emit('decision', 'extend');
$('newGame').onclick = () => { if(!solo)socket.emit('leaveRoom');localStorage.removeItem(sessionKey);state=null;solo=false;show('home'); }; $('rematchBtn').onclick=()=>socket.emit('rematch');

// Shared deck and public objectives are also used by the local solo mode.
function shuffle(cards) { for (let i = cards.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [cards[i], cards[j]] = [cards[j], cards[i]]; } return cards; }
function makeDeck() {
  const cards = [];
  for (const suit of ['terracotta', 'sage', 'oat', 'lavender']) for (let value = 1; value <= 9; value++) cards.push({ id: `${suit}_${value}`, suit, value, joker: false });
  for (let value = 1; value <= 4; value++) cards.push({ id: `joker_${value}`, suit: 'joker', value, joker: true });
  return cards;
}
function makeTasks() {
  return [...Array.from({ length: 9 }, (_, i) => ({ id: `rank${i + 1}`, title: `Sakupi 3 karte vrijednosti ${i + 1}`, reward: 3, kind: 'rank', value: i + 1 })),
    ...['terracotta', 'sage', 'oat', 'lavender'].map(suit => ({ id: `suit_${suit}`, title: `Sakupi 6 ${suit[0].toUpperCase() + suit.slice(1)} karata`, reward: 3, kind: 'suit', value: suit })),
    { id: 'all_values', title: 'Sakupi sve vrijednosti od 1 do 9', reward: 5, kind: 'all' },
    { id: 'three_tricks', title: 'Osvoji 3 štiha zaredom', reward: 3, kind: 'streak' },
    { id: 'joker_last', title: 'Osvoji štih u kojem je džoker posljednja odigrana karta', reward: 5, kind: 'jokerLast' },
    { id: 'three_jokers', title: 'Sakupi najmanje 3 džokera', reward: -10, kind: 'jokers' },
    { id: 'four_jokers', title: 'Sakupi sva 4 džokera', reward: -20, kind: 'fourJokers' }, { id:'low_cards',title:'Osvoji štih bez karte veće od 3',reward:4,kind:'lowCards' }, { id:'joker_trouble',title:'Sakupi najmanje 2 džokera',reward:-7,kind:'jokerTrouble' }];
}
function cardPower(card, leadSuit) { return card ? (card.joker ? 100 + card.value : card.suit === leadSuit ? card.value : 0) : -1; }
function canSoloExtend(card, game) { return !!game.best && game.bidRound < 4 && (card.joker || (!!game.leadSuit && card.suit === game.leadSuit)) && cardPower(card, game.leadSuit) > cardPower(game.best, game.leadSuit); }
function claimSoloTasks(player) {
  const cards = player.won, jokers = cards.filter(card => card.joker).length;
  for (const task of soloState.tasks) {
    if (task.claimedBy) continue;
    let done = false;
    if (task.kind === 'rank') done = cards.filter(card => !card.joker && card.value === task.value).length >= 3;
    if (task.kind === 'suit') done = cards.filter(card => card.suit === task.value).length >= 6;
    if (task.kind === 'all') done = Array.from({ length: 9 }, (_, i) => i + 1).every(value => cards.some(card => !card.joker && card.value === value));
    if (task.kind === 'streak') done = player.streak >= 3;
    if (task.kind === 'jokerLast') done = !!player.lastJokerTrick;
    if (task.kind === 'jokers') done = jokers >= 3;
    if (task.kind === 'fourJokers') done = jokers === 4;
    if (task.kind === 'lowCards') done = !!player.lastTrickCards?.length && player.lastTrickCards.every(c => c.joker || c.value <= 3);
    if (task.kind === 'jokerTrouble') done = jokers >= 2;
    if (done) { sound('task'); task.claimedBy = player.id; player.score += task.reward; soloState.message = `${player.name} je osvojio zadatak: ${task.title} (${task.reward > 0 ? '+' : ''}${task.reward})`; }
  }
  player.lastJokerTrick = false;
}
$('soloBtn').onclick = () => {
  aiDifficulty=$('aiDifficulty').value; solo = true;
  const deck = shuffle(makeDeck());
  soloState = { players: [{ id: 'you', name: playerName(), hand: deck.splice(0, 4), won: [], score: 0, streak: 0, stats:{cardsPlayed:0,tricksWon:0,extensions:0} }, { id: 'bot', name: 'AI Bot', hand: deck.splice(0, 4), won: [], score: 0, streak: 0, stats:{cardsPlayed:0,tricksWon:0,extensions:0} }], deck, turn: 0, starter: 0, leader: 0, round: 1, bidRound: 1, roundActions: 0, plays: [], best: null, leadSuit: null, phase: 'playing', tasks: makeTasks(), message: 'Tvoj potez. Započni prvi štih.' };
  show('game'); renderSolo();
};
function renderSolo() {
  const game = soloState, me = game.players[0];
  $('roundLabel').textContent = `• ŠTIH ${game.round}`;
  $('scoreboard').innerHTML = game.players.map((player, index) => `<div class="score-chip ${index === 0 ? 'you' : ''} ${game.turn === index || (game.phase === 'decision' && game.starter === index) ? 'active-turn' : ''}"><span class="score-avatar">${esc(player.name[0])}</span><span class="score-name">${esc(player.name)}</span><b>${player.score}</b><small>${player.hand.length} u ruci</small></div>`).join('');
  $('statusText').textContent = game.message;
  $('playedCards').innerHTML = game.plays.map((play,i) => `<div class="played-wrap card-arrive" style="--card-index:${i}">${cardMarkup(play.card)}<span>${esc(play.name)}</span></div>`).join(''); $('tableSeats').innerHTML=game.players.map((p,i)=>`<div class="table-seat seat-${i} ${(game.turn===i)?'seat-active':''}"><b>${esc(p.name)}</b><span>${p.hand.length} karte · ${p.score} bod.</span></div>`).join(''); $('playerStats').innerHTML=game.players.map(p=>`<div><b>${esc(p.name)}</b><span>${p.won.length+p.hand.length} ukupno · ${p.won.length} osvojeno</span></div>`).join('');
  const myTurn = game.turn === 0 && game.phase === 'playing';
  const decision = game.phase === 'decision' && game.starter === 0;
  const extensionPick = game.phase === 'extension' && game.turn === 0;
  $('decisionActions').classList.toggle('hidden', !decision);
  $('finishBtn').disabled = !decision;
  $('extendBtn').disabled = !decision || !game.players[0].hand.some(card => canSoloExtend(card, game));
  $('extendBtn').textContent = $('extendBtn').disabled ? 'NEMAŠ JAČU KARTU' : 'PRODUŽI ŠTIH ↗';
  $('turnHint').textContent = extensionPick ? 'Odaberi označenu jaču kartu ili džokera.' : decision ? 'Ti si započeo štih. Odluči šta dalje.' : myTurn ? 'Moraš odigrati kartu.' : game.phase === 'decision' ? 'AI Bot odlučuje o nastavku...' : 'AI Bot razmišlja...';
  $('handCount').textContent = `${me.hand.length} KARTE`;
  $('hand').innerHTML = me.hand.map(card => {
    const legalExtension = extensionPick && canSoloExtend(card, game);
    const enabled = (myTurn && game.phase === 'playing') || legalExtension;
    return `<button class="playing-card hand-card deal-in ${card.suit} ${card.joker ? 'joker-card' : ''} ${legalExtension ? 'extension-legal' : ''}" data-card="${card.id}" ${!enabled ? 'disabled' : ''}><small>${card.joker ? '★ DŽOKER' : card.suit[0].toUpperCase()}</small><b>${card.value}</b><small>${card.joker ? `SNAGA ${card.value}/4` : card.suit.toUpperCase()}</small></button>`;
  }).join('');
  document.querySelectorAll('[data-card]').forEach(button => button.onclick = () => soloPlay(0, button.dataset.card));
  if (game.phase === 'extension' && game.starter === 1) setTimeout(soloBotExtension, 450);
  $('collectionCount').textContent = me.won.length;
  renderTasks(game.players, game.tasks, 'you');
}
function soloPlay(playerIndex, cardId) { sound('play');
  const game = soloState, player = game.players[playerIndex];
  if (!['playing', 'extension'].includes(game.phase) || game.turn !== playerIndex) return;
  const index = player.hand.findIndex(card => card.id === cardId);
  if (index < 0) return;
  const extending = game.phase === 'extension', card = player.hand[index];
  if (extending && (playerIndex !== game.starter || !canSoloExtend(card, game))) return;
  player.hand.splice(index, 1); player.stats ||= {cardsPlayed:0,tricksWon:0,extensions:0}; player.stats.cardsPlayed++; if(extending)player.stats.extensions++;
  if (!extending && game.roundActions === 0) game.leadSuit = card.joker ? null : card.suit;
  game.plays.push({ name: player.name, card });
  if (!game.best || cardPower(card, game.leadSuit) > cardPower(game.best, game.leadSuit)) { game.best = card; game.leader = playerIndex; }
  if (extending) {
    game.bidRound++; game.roundActions = 1; game.phase = 'playing'; game.turn = (game.starter + 1) % 2;
    game.message = `${player.name} je produžio štih kartom ${cardName(card)}.`;
  } else {
    game.roundActions++;
    game.message = `${player.name} je odigrao ${cardName(card)}.`;
    if (game.roundActions === 2) { game.phase = 'decision'; game.turn = game.starter; }
    else game.turn = (game.starter + game.roundActions) % 2;
  }
  renderSolo();
  if (game.phase === 'playing' && game.turn === 1) setTimeout(soloBotPlay, 550);
  if (game.phase === 'decision' && game.starter === 1) setTimeout(soloBotDecision, 650);
}
function soloBotPlay() {
  const game = soloState;
  if (!game || game.phase !== 'playing' || game.turn !== 1) return;
  const hand = game.players[1].hand;
  const winning = hand.filter(card => !game.best || cardPower(card, game.leadSuit) > cardPower(game.best, game.leadSuit)).sort((a, b) => cardPower(a, game.leadSuit) - cardPower(b, game.leadSuit));
  const card = aiDifficulty==='hard' ? (winning[0] || [...hand].sort((a,b)=>cardPower(a,game.leadSuit)-cardPower(b,game.leadSuit))[0]) : (winning.length && Math.random() > 0.35 ? winning[0] : hand[Math.floor(Math.random() * hand.length)]);
  if (card) soloPlay(1, card.id);
}
function soloBotExtension() {
  const game = soloState;
  if (!game || game.phase !== 'extension' || game.turn !== 1) return;
  const choices = game.players[1].hand.filter(card => canSoloExtend(card, game)).sort((a, b) => cardPower(a, game.leadSuit) - cardPower(b, game.leadSuit));
  if (choices[0]) soloPlay(1, choices[0].id);
}
function soloBotDecision() {
  const game = soloState;
  if (!game || game.phase !== 'decision' || game.starter !== 1) return;
  const canBeat = game.players[1].hand.some(card => canSoloExtend(card, game));
  soloDecision(game.bidRound < 4 && canBeat && (aiDifficulty==='hard' ? Math.random()>.12 : Math.random()>.35) ? 'extend' : 'finish');
}
function soloDecision(choice) {
  const game = soloState;
  if (!game || game.phase !== 'decision' || game.starter !== 0 && game.starter !== 1) return;
  if (choice === 'extend' && game.bidRound < 4 && game.players[game.starter].hand.some(card => canSoloExtend(card, game))) {
    game.phase = 'extension'; game.turn = game.starter;
    game.message = 'Odaberi jaču kartu iste boje ili džokera da produžiš štih.';
    renderSolo(); return;
  }
  finishSoloTrick();
}
function finishSoloTrick() {
  sound('win'); const game = soloState, winner = game.players[game.leader], cards = game.plays.map(play => play.card);
  winner.won.push(...cards); winner.score += cards.length; winner.streak++; winner.stats ||= {cardsPlayed:0,tricksWon:0,extensions:0}; winner.stats.tricksWon++; winner.lastTrickCards=cards;
  game.players.forEach(player => { if (player !== winner) player.streak = 0; });
  winner.lastJokerTrick = !!cards[cards.length - 1]?.joker;
  claimSoloTasks(winner);
  let drew = true;
  while (drew) { drew = false; for (let offset = 0; offset < 2; offset++) { const player = game.players[(game.starter + offset) % 2]; if (player.hand.length < 4 && game.deck.length) { player.hand.push(game.deck.pop()); drew = true; } } }
  if (!game.deck.length && game.players.every(player => !player.hand.length)) {
    show('result'); const sorted = [...game.players].sort((a, b) => b.score - a.score);
    $('winnerTitle').textContent = `${sorted[0].name} pobjeđuje!`; $('winnerSub').textContent = 'Solo partija je završena.';
    $('finalScores').innerHTML = sorted.map((player, index) => `<div class="final-row"><span>${index + 1}. ${esc(player.name)}</span><b>${player.score} bodova</b><small>${player.stats?.cardsPlayed||0} odigranih · ${player.stats?.tricksWon||0} štiha · ${player.stats?.extensions||0} produženja</small></div>`).join(''); $('rematchBtn').style.display='none'; return;
  }
  game.starter = (game.starter + 1) % 2; game.leader = game.starter; game.turn = game.starter;
  game.round++; game.bidRound = 1; game.roundActions = 0; game.plays = []; game.best = null; game.leadSuit = null; game.phase = 'playing';
  game.message = `${winner.name} osvaja štih i ${cards.length} bodova. ${game.players[game.starter].name} započinje sljedeći štih.`;
  renderSolo(); if (game.turn === 1) setTimeout(soloBotPlay, 550);
}

function openCollection() {
  const players = solo ? soloState.players : state?.players || [];
  $('collectionBody').innerHTML = players.map(player => {
    const cards = player.wonCards || player.won || [];
    return `<section class="collection-player"><div class="collection-player-head"><h3>${esc(player.name)}</h3><span>${cards.length} osvojenih karata</span></div>${cards.length ? `<div class="collection-grid">${cards.map(card => cardMarkup(card, true)).join('')}</div>` : '<p class="empty-collection">Još nema osvojenih karata.</p>'}</section>`;
  }).join('');
  $('collectionModal').classList.remove('hidden');
}
$('collectionBtn').onclick = openCollection;
$('closeCollection').onclick = () => $('collectionModal').classList.add('hidden');
$('collectionModal').onclick = event => { if (event.target === $('collectionModal')) $('collectionModal').classList.add('hidden'); };
document.addEventListener('keydown', event => { if (event.key === 'Escape') $('collectionModal').classList.add('hidden'); });
