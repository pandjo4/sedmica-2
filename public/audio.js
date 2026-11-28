// Sedmice Arena - zvukovi sintetizovani WebAudio-om (nema audio fajlova).
const SFX = (() => {
  let ctx = null, master = null, sfxGain = null, musicGain = null, noiseBuf = null, musicTimer = null, musicStep = 0;
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v === '1'; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, v ? '1' : '0'); } catch {} }
  };
  const state = { sfx: store.get('sfx', true), music: store.get('music', false) };

  function init() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
    master.connect(comp); comp.connect(ctx.destination);
    sfxGain = ctx.createGain(); sfxGain.gain.value = state.sfx ? 1 : 0; sfxGain.connect(master);
    musicGain = ctx.createGain(); musicGain.gain.value = 0; musicGain.connect(master);
    const len = ctx.sampleRate * 1.5; noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    if (state.music) startMusic();
  }

  const T = () => ctx.currentTime;
  function panner(pan) { if (!pan || !ctx.createStereoPanner) return null; const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); return p; }
  function route(node, pan, dest) { const p = panner(pan); if (p) { node.connect(p); p.connect(dest || sfxGain); } else node.connect(dest || sfxGain); }

  // ton: oscilator sa envelope-om
  function tone({ f = 440, type = 'sine', dur = 0.2, gain = 0.2, attack = 0.005, delay = 0, slide = 0, pan = 0, detune = 0, dest }) {
    const t0 = T() + delay, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t0); o.detune.value = detune;
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, f * slide), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(gain, t0 + attack); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); route(g, pan, dest); o.start(t0); o.stop(t0 + dur + 0.05);
  }
  // šum kroz filter (karte, papir, whoosh)
  function noise({ dur = 0.1, gain = 0.2, f = 2000, q = 1, type = 'bandpass', sweep = 0, attack = 0.003, delay = 0, pan = 0 }) {
    const t0 = T() + delay, s = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noiseBuf; s.loop = true; fl.type = type; fl.frequency.setValueAtTime(f, t0); fl.Q.value = q;
    if (sweep) fl.frequency.exponentialRampToValueAtTime(Math.max(40, f * sweep), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(gain, t0 + attack); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(fl); fl.connect(g); route(g, pan); s.start(t0, Math.random()); s.stop(t0 + dur + 0.05);
  }
  const note = n => 440 * Math.pow(2, (n - 69) / 12); // MIDI -> Hz

  const sounds = {
    click: () => { tone({ f: 620, type: 'triangle', dur: 0.06, gain: 0.08 }); },
    hover: () => { noise({ dur: 0.04, gain: 0.025, f: 5200, q: 2, type: 'highpass' }); },
    select: () => { tone({ f: 520, type: 'triangle', dur: 0.1, gain: 0.1 }); tone({ f: 780, type: 'triangle', dur: 0.12, gain: 0.08, delay: 0.05 }); },
    error: () => { tone({ f: 170, type: 'sawtooth', dur: 0.22, gain: 0.1, slide: 0.75 }); tone({ f: 130, type: 'square', dur: 0.2, gain: 0.05, delay: 0.06 }); },
    toast: () => { tone({ f: 740, type: 'sine', dur: 0.12, gain: 0.07 }); },
    shuffle: () => { for (let i = 0; i < 9; i++) noise({ dur: 0.07, gain: 0.07, f: 2500 + Math.random() * 2500, q: 0.8, delay: i * 0.055 + Math.random() * 0.02, pan: (Math.random() - 0.5) * 0.6 }); },
    deal: (pan = 0) => { noise({ dur: 0.09, gain: 0.14, f: 3400, q: 0.9, sweep: 0.45, pan }); tone({ f: 190, type: 'sine', dur: 0.07, gain: 0.05, pan }); },
    draw: (pan = 0) => { noise({ dur: 0.1, gain: 0.1, f: 2600, q: 0.8, sweep: 0.6, pan }); },
    lift: () => { noise({ dur: 0.07, gain: 0.07, f: 3000, q: 1, sweep: 1.8 }); },
    play: (pan = 0) => { noise({ dur: 0.12, gain: 0.3, f: 1500, q: 0.7, sweep: 0.35, pan }); tone({ f: 120, type: 'sine', dur: 0.14, gain: 0.22, slide: 0.55, pan }); noise({ dur: 0.04, gain: 0.12, f: 7000, q: 1, type: 'highpass', pan }); },
    playOpp: (pan = 0) => { noise({ dur: 0.1, gain: 0.2, f: 1700, q: 0.7, sweep: 0.4, pan }); tone({ f: 140, type: 'sine', dur: 0.12, gain: 0.14, slide: 0.55, pan }); },
    extend: () => { [72, 76, 79, 84].forEach((n, i) => tone({ f: note(n), type: 'triangle', dur: 0.45, gain: 0.13, delay: i * 0.07 })); [91, 96].forEach((n, i) => tone({ f: note(n), type: 'sine', dur: 0.6, gain: 0.05, delay: 0.25 + i * 0.09 })); noise({ dur: 0.5, gain: 0.04, f: 6500, q: 3, type: 'highpass', delay: 0.1 }); },
    joker: () => {
      // mistični šimer: lagani detune zvona + silazni glissando
      [76, 83, 88, 95].forEach((n, i) => { tone({ f: note(n), type: 'sine', dur: 1.1, gain: 0.1, delay: i * 0.06, detune: -8 }); tone({ f: note(n), type: 'sine', dur: 1.1, gain: 0.07, delay: i * 0.06, detune: 9 }); });
      tone({ f: 1800, type: 'triangle', dur: 0.8, gain: 0.04, slide: 0.3, delay: 0.1 });
      noise({ dur: 0.9, gain: 0.05, f: 7000, q: 4, type: 'bandpass', sweep: 0.4 });
    },
    sweep: (pan = 0) => { noise({ dur: 0.5, gain: 0.16, f: 400, q: 0.9, sweep: 7, pan }); noise({ dur: 0.35, gain: 0.08, f: 3500, q: 0.6, sweep: 0.3, delay: 0.2, pan }); },
    pile: (pan = 0) => { tone({ f: 95, type: 'sine', dur: 0.22, gain: 0.26, slide: 0.6, pan }); noise({ dur: 0.08, gain: 0.1, f: 900, q: 1, pan }); },
    trickWin: () => { [64, 68, 71, 76].forEach((n, i) => { tone({ f: note(n), type: 'triangle', dur: 0.3, gain: 0.13, delay: i * 0.08 }); tone({ f: note(n + 12), type: 'sine', dur: 0.3, gain: 0.04, delay: i * 0.08 }); }); },
    trickLose: () => { tone({ f: note(60), type: 'triangle', dur: 0.25, gain: 0.1 }); tone({ f: note(57), type: 'triangle', dur: 0.35, gain: 0.1, delay: 0.14 }); },
    taskGood: () => {
      [72, 76, 79, 84, 88].forEach((n, i) => { tone({ f: note(n), type: 'triangle', dur: 0.5, gain: 0.14, delay: i * 0.09 }); tone({ f: note(n - 12), type: 'sine', dur: 0.5, gain: 0.06, delay: i * 0.09 }); });
      [96, 100, 103].forEach((n, i) => tone({ f: note(n), type: 'sine', dur: 0.7, gain: 0.05, delay: 0.45 + i * 0.07 }));
      noise({ dur: 0.7, gain: 0.04, f: 7500, q: 2, type: 'highpass', delay: 0.4 });
    },
    taskBad: () => {
      tone({ f: note(48), type: 'sawtooth', dur: 0.9, gain: 0.11, slide: 0.6 }); tone({ f: note(51), type: 'sawtooth', dur: 0.9, gain: 0.07, slide: 0.6, delay: 0.02 });
      tone({ f: note(36), type: 'sine', dur: 1.1, gain: 0.2, slide: 0.7, delay: 0.1 }); noise({ dur: 0.6, gain: 0.07, f: 300, q: 1, type: 'lowpass', delay: 0.05 });
    },
    yourTurn: () => { tone({ f: note(79), type: 'sine', dur: 0.2, gain: 0.1 }); tone({ f: note(84), type: 'sine', dur: 0.3, gain: 0.1, delay: 0.1 }); },
    decision: () => { tone({ f: note(76), type: 'triangle', dur: 0.15, gain: 0.09 }); tone({ f: note(76), type: 'triangle', dur: 0.15, gain: 0.09, delay: 0.14 }); tone({ f: note(83), type: 'triangle', dur: 0.3, gain: 0.1, delay: 0.28 }); },
    react: () => { const b = 600 + Math.random() * 500; tone({ f: b, type: 'sine', dur: 0.12, gain: 0.12, slide: 1.8 }); tone({ f: b * 1.5, type: 'sine', dur: 0.1, gain: 0.05, delay: 0.05 }); },
    join: () => { tone({ f: note(72), type: 'sine', dur: 0.12, gain: 0.09 }); tone({ f: note(79), type: 'sine', dur: 0.18, gain: 0.09, delay: 0.09 }); },
    leave: () => { tone({ f: note(79), type: 'sine', dur: 0.12, gain: 0.08 }); tone({ f: note(72), type: 'sine', dur: 0.2, gain: 0.08, delay: 0.09 }); },
    pause: () => { tone({ f: note(64), type: 'triangle', dur: 0.4, gain: 0.1, slide: 0.7 }); },
    resume: () => { tone({ f: note(60), type: 'triangle', dur: 0.15, gain: 0.1 }); tone({ f: note(67), type: 'triangle', dur: 0.15, gain: 0.1, delay: 0.1 }); tone({ f: note(72), type: 'triangle', dur: 0.3, gain: 0.1, delay: 0.2 }); },
    start: () => { [60, 64, 67, 72].forEach((n, i) => tone({ f: note(n), type: 'triangle', dur: 0.35, gain: 0.1, delay: i * 0.1 })); },
    win: () => {
      const mel = [67, 67, 67, 72, 76, 74, 76, 79]; const dur = [.12, .12, .12, .3, .3, .12, .12, .7];
      let t = 0; mel.forEach((n, i) => { tone({ f: note(n), type: 'triangle', dur: dur[i] + 0.3, gain: 0.15, delay: t }); tone({ f: note(n - 12), type: 'sine', dur: dur[i] + 0.3, gain: 0.07, delay: t }); t += dur[i] + 0.04; });
      [96, 100, 103, 108].forEach((n, i) => tone({ f: note(n), type: 'sine', dur: 0.9, gain: 0.05, delay: t + i * 0.06 }));
    },
    lose: () => { [67, 64, 60, 55].forEach((n, i) => tone({ f: note(n), type: 'triangle', dur: 0.5, gain: 0.11, delay: i * 0.2 })); },
    draw_game: () => { [64, 67, 64].forEach((n, i) => tone({ f: note(n), type: 'triangle', dur: 0.4, gain: 0.1, delay: i * 0.18 })); }
  };

  function play(name, ...args) {
    if (!state.sfx) return;
    init(); if (!ctx || !sounds[name]) return;
    try { sounds[name](...args); } catch (e) { /* zvuk nikad ne smije srušiti igru */ }
  }

  // ----- ambijentalna muzika: generativni, topli pad + nježne note -----
  const CHORDS = [[57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 65], [52, 55, 59, 62]]; // Am7 Fmaj7 G6 Em7
  const SCALE = [69, 72, 74, 76, 79, 81, 84];
  function musicTick() {
    if (!ctx || !state.music) return;
    const chord = CHORDS[Math.floor(musicStep / 4) % CHORDS.length];
    if (musicStep % 4 === 0) chord.forEach((n, i) => tone({ f: note(n - 12), type: 'sine', dur: 5.4, gain: 0.05, attack: 1.4, delay: i * 0.05, dest: musicGain, detune: (i - 1.5) * 4 }));
    if (Math.random() > 0.35) { const n = SCALE[Math.floor(Math.random() * SCALE.length)]; tone({ f: note(n), type: 'triangle', dur: 1.8, gain: 0.04, attack: 0.02, delay: Math.random() * 0.8, dest: musicGain }); }
    musicStep++;
  }
  function startMusic() {
    if (!ctx) return; state.music = true;
    musicGain.gain.cancelScheduledValues(T()); musicGain.gain.linearRampToValueAtTime(0.55, T() + 2);
    clearInterval(musicTimer); musicTick(); musicTimer = setInterval(musicTick, 1350);
  }
  function stopMusic() {
    state.music = false; if (!ctx) return;
    musicGain.gain.cancelScheduledValues(T()); musicGain.gain.linearRampToValueAtTime(0, T() + 0.8);
    clearInterval(musicTimer);
  }

  return {
    state, play, init,
    toggleSfx() { state.sfx = !state.sfx; store.set('sfx', state.sfx); init(); if (sfxGain) sfxGain.gain.value = state.sfx ? 1 : 0; if (state.sfx) play('click'); return state.sfx; },
    toggleMusic() { init(); store.set('music', !state.music); if (state.music) stopMusic(); else startMusic(); store.set('music', state.music); return state.music; }
  };
})();
// iOS/Chrome zahtijevaju korisnički gest za audio
['pointerdown', 'keydown', 'touchstart'].forEach(ev => window.addEventListener(ev, () => SFX.init(), { once: true, passive: true }));
