const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const crypto = require('crypto');
const app = express(), server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });
app.use(express.static('public'));
app.get('/health', (_, res) => res.json({ ok: true }));
const rooms = new Map();
const SUITS = ['terracotta','sage','oat','lavender'];
const TASKS = [
 ...Array.from({length:9},(_,i)=>({id:`rank${i+1}`,title:`Sakupi 3 karte vrijednosti ${i+1}`,reward:3,kind:'rank',value:i+1,target:3})),
 ...SUITS.map(s=>({id:`suit_${s}`,title:`Sakupi 6 ${s} karata`,reward:3,kind:'suit',value:s,target:6})),
 {id:'all_values',title:'Sakupi sve vrijednosti od 1 do 9',reward:5,kind:'all_values'},
 {id:'three_tricks',title:'Osvoji 3 štiha zaredom',reward:3,kind:'streak'},
 {id:'joker_last',title:'Osvoji štih u kojem je džoker posljednja odigrana karta',reward:5,kind:'joker_last'},
 {id:'three_jokers',title:'Sakupi najmanje 3 džokera',reward:-10,kind:'jokers',target:3},
 {id:'four_jokers',title:'Sakupi sva 4 džokera',reward:-20,kind:'four_jokers',target:4},
 {id:'low_cards',title:'Osvoji štih bez ijedne karte vrijednosti veće od 3',reward:4,kind:'low_cards'},
 {id:'joker_trouble',title:'Završi štih s najmanje 2 džokera u kolekciji',reward:-7,kind:'joker_trouble'}
];
function shuffled(a){for(let i=a.length-1;i>0;i--){let j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;}
function makeDeck(){const d=[];for(const suit of SUITS)for(let value=1;value<=9;value++)d.push({id:`${suit}_${value}`,suit,value,joker:false});for(let value=1;value<=4;value++)d.push({id:`joker_${value}`,suit:'joker',value,joker:true});return shuffled(d);}
function strength(c,s){return c.joker?100+c.value:(c.suit===s?c.value:0);}
function canExtend(c,g){return !!c&&!!g.currentBest&&g.bidRound<4&&(c.joker||(g.leadSuit&&c.suit===g.leadSuit))&&strength(c,g.leadSuit)>strength(g.currentBest,g.leadSuit);}
function hasExtension(p,g){return p.hand.some(c=>canExtend(c,g));}
function roomPlayer(room,id){return room.players.find(p=>p.id===id);}
function publicState(room,viewer){
 const g=room.game, visible=(p)=>room.settings.visibility==='all'||(room.settings.visibility==='opponents'&&p.id===viewer)||(room.settings.visibility==='all_hidden'&&false);
 const players=(g?g.players:room.players).map(p=>({id:p.id,name:p.name,ready:p.ready!==false,connected:p.connected!==false,host:p.id===room.host,handCount:p.hand?.length||0,score:p.score||0,won:p.won?.length||0,wonCards:visible(p)?(p.won||[]):[],streak:p.streak||0,stats:p.stats||{cardsPlayed:0,tricksWon:0,extensions:0},roundStats:p.roundStats||{cardsPlayed:0,tricksWon:0,extensions:0}}));
 if(!g)return {code:room.code,players,host:room.host,phase:'lobby',viewer,settings:room.settings,rematches:room.rematches};
 return {code:room.code,players,host:room.host,phase:g.phase,turn:g.turn,starter:g.starter,round:g.round,leader:g.leader,leadSuit:g.leadSuit,currentBest:g.currentBest,plays:g.plays,roundActions:g.roundActions,deckCount:g.deck.length,tasks:g.tasks,viewer,canExtend:g.phase==='decision'&&g.players[g.starter]?.id===viewer&&hasExtension(g.players[g.starter],g),hand:g.players.find(p=>p.id===viewer)?.hand||[],winner:g.winner,history:g.history.slice(-12),message:g.message,gameMode:g.mode,settings:room.settings,rematches:room.rematches,pausedFrom:g.pausedFrom};
}
function emitRoom(room){for(const p of room.players)if(p.connected)io.to(p.id).emit('state',publicState(room,p.id));}
function error(id,msg){io.to(id).emit('errorMsg',msg);}
function startGame(room,mode='multi'){
 let deck=makeDeck();if(room.players.length===3){const aces=deck.filter(c=>!c.joker&&c.value===1);const remove=aces[Math.floor(Math.random()*aces.length)];deck=deck.filter(c=>c.id!==remove.id);}
 const players=room.players.map(p=>({...p,hand:[],won:[],score:0,streak:0,lastJokerTrick:false,stats:p.stats||{cardsPlayed:0,tricksWon:0,extensions:0},roundStats:{cardsPlayed:0,tricksWon:0,extensions:0}}));
 players.forEach(p=>{for(let i=0;i<4;i++)p.hand.push(deck.pop());});
 room.game={players,deck,phase:'playing',turn:0,starter:0,leader:0,round:1,bidRound:1,roundActions:0,leadSuit:null,currentBest:null,plays:[],tasks:TASKS.map(t=>({...t,claimedBy:null})),history:[],message:'Partija je počela! Igrač na potezu započinje štih.',mode,winner:null,pausedFrom:null};
 room.rematches++;emitRoom(room);
}
function checkTasks(g,p){
 const cards=p.won,j=cards.filter(c=>c.joker).length;
 for(const t of g.tasks){if(t.claimedBy)continue;let done=false;
 if(t.kind==='rank')done=cards.filter(c=>!c.joker&&c.value===t.value).length>=t.target;
 if(t.kind==='suit')done=cards.filter(c=>c.suit===t.value).length>=t.target;
 if(t.kind==='all_values')done=Array.from({length:9},(_,i)=>i+1).every(v=>cards.some(c=>!c.joker&&c.value===v));
 if(t.kind==='streak')done=p.streak>=3;if(t.kind==='joker_last')done=!!p.lastJokerTrick;
 if(t.kind==='jokers')done=j>=3;if(t.kind==='four_jokers')done=j===4;
 if(t.kind==='low_cards')done=p.lastTrickCards?.length>0&&p.lastTrickCards.every(c=>c.joker||c.value<=3);
 if(t.kind==='joker_trouble')done=j>=2;
 if(done){t.claimedBy=p.id;p.score+=t.reward;g.message=`${p.name} je ispunio cilj: ${t.title} (${t.reward>0?'+':''}${t.reward})`;}
 }p.lastJokerTrick=false;
}
function finishTrick(room){
 const g=room.game,w=g.players[g.leader],cards=g.plays.map(x=>x.card);w.won.push(...cards);w.score+=cards.length;w.streak++;w.stats.tricksWon++;w.roundStats.tricksWon++;g.players.forEach(p=>{if(p!==w)p.streak=0;});
 w.lastJokerTrick=!!cards[cards.length-1]?.joker;w.lastTrickCards=cards;checkTasks(g,w);
 g.history.push({winner:w.name,cards:cards.length,round:g.round});
 let drew=true;while(drew){drew=false;for(let o=0;o<g.players.length;o++){const p=g.players[(g.starter+o)%g.players.length];if(p.hand.length<4&&g.deck.length){p.hand.push(g.deck.pop());drew=true;}}}
 if(!g.deck.length&&g.players.every(p=>!p.hand.length)){g.phase='finished';g.winner=[...g.players].sort((a,b)=>b.score-a.score)[0].id;g.message=`Partija završena! Pobjednik je ${g.players.find(p=>p.id===g.winner).name}.`;}
 else{g.starter=(g.starter+1)%g.players.length;g.leader=g.starter;g.turn=g.starter;g.round++;g.bidRound=1;g.roundActions=0;g.plays=[];g.leadSuit=null;g.currentBest=null;g.phase='playing';g.message=`${w.name} osvaja štih i ${cards.length} bodova. Sljedeći štih započinje ${g.players[g.starter].name}.`;}
 emitRoom(room);
}
function playCard(room,id,cardId){
 const g=room.game;if(!g||!['playing','extension'].includes(g.phase))return;const i=g.players.findIndex(p=>p.id===id);if(i!==g.turn)return;
 const p=g.players[i],ci=p.hand.findIndex(c=>c.id===cardId);if(ci<0)return;const c=p.hand[ci],ext=g.phase==='extension';
 if(ext&&(i!==g.starter||!canExtend(c,g)))return error(id,'Za produženje moraš baciti jaču kartu iste boje ili džokera.');
 p.hand.splice(ci,1);p.stats.cardsPlayed++;p.roundStats.cardsPlayed++;
 if(!ext&&g.roundActions===0)g.leadSuit=c.joker?null:c.suit;
 const old=g.currentBest?strength(g.currentBest,g.leadSuit):-1;g.plays.push({playerId:id,name:p.name,card:c});
 if(strength(c,g.leadSuit)>old){g.currentBest=c;g.leader=i;}
 if(ext){g.bidRound++;g.roundActions=1;p.stats.extensions++;p.roundStats.extensions++;g.phase='playing';g.turn=(g.starter+1)%g.players.length;g.message=`${p.name} je produžio štih!`;}
 else{g.roundActions++;g.message=`${p.name} je odigrao ${c.joker?'Džokera '+c.value:c.value+' '+c.suit}.`;if(g.roundActions>=g.players.length){g.phase='decision';g.turn=g.starter;}else g.turn=(g.starter+g.roundActions)%g.players.length;}
 emitRoom(room);
}
function decision(room,id,choice){const g=room.game;if(!g||g.phase!=='decision'||g.players[g.starter].id!==id)return;if(choice==='finish')return finishTrick(room);if(choice!=='extend')return;const p=g.players[g.starter];if(!hasExtension(p,g))return error(id,'Nemaš jaču kartu iste boje ni džokera.');g.phase='extension';g.turn=g.starter;g.message='Odaberi jaču kartu ili džokera da produžiš štih.';emitRoom(room);}
function findRoom(id){return [...rooms.values()].find(r=>r.players.some(p=>p.id===id&&p.connected));}
function safeName(n){return String(n||'Igrač').trim().slice(0,18)||'Igrač';}
function attach(socket,room,p){const oldId=p.id;p.id=socket.id;p.connected=true;if(room.host===oldId)room.host=socket.id;socket.data.room=room.code;socket.data.token=p.token;socket.join(room.code);if(room.game){const gp=room.game.players.find(x=>x.token===p.token);if(gp){gp.id=socket.id;gp.connected=true;if(room.game.phase==='paused'&&room.game.players.every(x=>x.connected!==false)){room.game.phase=room.game.pausedFrom||'playing';room.game.pausedFrom=null;room.game.message='Svi igrači su ponovo povezani. Nastavljamo!';}}}emitRoom(room);}
io.on('connection',socket=>{
 socket.on('createRoom',value=>{let code;do{code=crypto.randomBytes(3).toString('hex').toUpperCase();}while(rooms.has(code));const p={id:socket.id,name:safeName(value),token:crypto.randomBytes(18).toString('hex'),connected:true,stats:{cardsPlayed:0,tricksWon:0,extensions:0}};const room={code,host:socket.id,players:[p],game:null,settings:{visibility:'opponents'},rematches:0};rooms.set(code,room);socket.data.room=code;socket.data.token=p.token;socket.join(code);socket.emit('session',{code,token:p.token});emitRoom(room);});
 socket.on('joinRoom',({code,name,token}={})=>{const room=rooms.get(String(code||'').toUpperCase());if(!room)return error(socket.id,'Soba ne postoji. Provjeri kod.');
 let p=token&&room.players.find(x=>x.token===token);if(p){if(p.connected&&p.id!==socket.id)return error(socket.id,'Ovaj igrač je već povezan.');return attach(socket,room,p);}
 if(room.game&&room.game.phase!=='finished')return error(socket.id,'Partija je već u toku. Ako si izgubio vezu, koristi ponovno povezivanje.');
 if(room.game?.phase==='finished')room.game=null;
 if(room.players.length>=4)return error(socket.id,'Soba je puna (maksimalno 4 igrača).');
 p={id:socket.id,name:safeName(name),token:crypto.randomBytes(18).toString('hex'),connected:true,stats:{cardsPlayed:0,tricksWon:0,extensions:0}};room.players.push(p);socket.data.room=room.code;socket.data.token=p.token;socket.join(room.code);socket.emit('session',{code:room.code,token:p.token});emitRoom(room);
 });
 socket.on('reconnectRoom',({code,token}={})=>{const room=rooms.get(String(code||'').toUpperCase()),p=room?.players.find(x=>x.token===token);if(!room||!p)return error(socket.id,'Nije pronađena sačuvana sesija.');if(p.connected&&p.id!==socket.id)return error(socket.id,'Igrač je već povezan.');attach(socket,room,p);});
 socket.on('setSettings',settings=>{const room=findRoom(socket.id);if(!room||room.host!==socket.id||room.game&&room.game.phase!=='finished')return;const v=settings?.visibility;if(['all','opponents','all_hidden'].includes(v))room.settings.visibility=v;emitRoom(room);});
 socket.on('startGame',()=>{const room=findRoom(socket.id);if(!room||room.host!==socket.id)return;if(room.players.length<2)return error(socket.id,'Potrebna su najmanje 2 igrača.');if(room.players.some(p=>!p.connected))return error(socket.id,'Svi igrači moraju biti povezani.');startGame(room);});
 socket.on('rematch',()=>{const room=findRoom(socket.id);if(!room||room.host!==socket.id)return;if(!room.game||room.game.phase!=='finished')return;startGame(room);});
 socket.on('playCard',id=>{const r=findRoom(socket.id);if(r)playCard(r,socket.id,id);});
 socket.on('decision',c=>{const r=findRoom(socket.id);if(r)decision(r,socket.id,c);});
 socket.on('reaction',({emoji,cardId}={})=>{const r=findRoom(socket.id);if(!r||!['👏','😂','😈','🔥','😮','💀','❤️','😎'].includes(emoji))return;io.to(r.code).emit('reaction',{playerId:socket.id,name:roomPlayer(r,socket.id)?.name,emoji,cardId});});
 socket.on('leaveRoom',()=>{const code=socket.data.room,r=rooms.get(code);if(!r)return;const p=r.players.find(x=>x.token===socket.data.token);if(!p)return;
 if(r.game&&r.game.phase!=='finished'){const idx=r.game.players.findIndex(x=>x.token===p.token);if(idx>=0)r.game.players.splice(idx,1);r.game.phase='finished';r.game.winner=[...r.game.players].sort((a,b)=>b.score-a.score)[0]?.id||null;r.game.message=`${p.name} je napustio partiju. Partija je završena.`;}
 r.players=r.players.filter(x=>x!==p);if(r.host===socket.id)r.host=r.players.find(x=>x.connected)?.id||null;socket.leave(code);socket.data.room=null;emitRoom(r);if(!r.players.length)rooms.delete(code);});
 socket.on('disconnect',()=>{const r=rooms.get(socket.data.room);if(!r)return;const p=r.players.find(x=>x.token===socket.data.token);if(!p)return;p.connected=false;if(r.game){const gp=r.game.players.find(x=>x.token===p.token);if(gp)gp.connected=false;}if(r.host===socket.id)r.host=r.players.find(x=>x.connected&&x.id!==socket.id)?.id||null;if(r.game&&r.game.phase!=='finished'){r.game.pausedFrom=r.game.phase;r.game.phase='paused';r.game.message=`${p.name} je izgubio vezu. Čekamo ponovno povezivanje.`;}else{r.players=r.players.filter(x=>x!==p);if(r.host===socket.id)r.host=r.players.find(x=>x.connected)?.id||null;}emitRoom(r);if(!r.players.length)rooms.delete(r.code);});
});
const PORT=process.env.PORT||3000;server.listen(PORT,'0.0.0.0',()=>console.log(`Sedmice Arena running on ${PORT}`));
