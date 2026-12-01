/*
 * Age of Atenas — camada de melhorias (v1.2)
 * Carregado antes do código das cenas. Adiciona: som e música sintetizados (com reverb e
 * ambiente), caixa de diálogo com retratos, cutscenes, tela de morte, mapa e minimapa,
 * o arco entregue pelo guerreiro, menu de pausa, transições, objetivos, save/continuar,
 * inimigos espartanos, nova IA do Ares, efeitos de impacto, câmera limitada, gamepad e final.
 */
(function () {
  'use strict';
  const AGE = (gdjs.__age = gdjs.__age || {});

  // ---------------------------------------------------------------- utils
  const now = () => performance.now() / 1000;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const ease = (k) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // Persistência: no Windows (Electron) grava um arquivo em %APPDATA%\<jogo>\age-save.json
  // escrito na hora (atômico), com cópia no localStorage. No navegador usa só o localStorage.
  const Store = (() => {
    let fs = null, path = null, file = null, data = {};
    try {
      fs = require('fs'); path = require('path');
      let dir = null;
      try { dir = require('@electron/remote').app.getPath('userData'); } catch (e) {}
      if (!dir && process.env.APPDATA) dir = path.join(process.env.APPDATA, 'Age of Atenas');
      if (dir) { fs.mkdirSync(dir, { recursive: true }); file = path.join(dir, 'age-save.json'); }
    } catch (e) { fs = null; file = null; }
    // load: file first, then anything still in localStorage
    try { if (file && fs.existsSync(file)) data = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch (e) {
      try { if (fs.existsSync(file + '.bak')) data = JSON.parse(fs.readFileSync(file + '.bak', 'utf8')) || {}; } catch (e2) { data = {}; }
    }
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.indexOf('age_') === 0 && data[k.slice(4)] === undefined) data[k.slice(4)] = JSON.parse(localStorage.getItem(k));
      }
    } catch (e) {}
    function flush() {
      if (!file) return true;
      try {
        const txt = JSON.stringify(data, null, 1);
        if (fs.existsSync(file)) { try { fs.copyFileSync(file, file + '.bak'); } catch (e) {} }
        fs.writeFileSync(file + '.tmp', txt, 'utf8'); fs.renameSync(file + '.tmp', file);
        return true;
      } catch (e) { console.warn('[AGE] falha ao salvar', e); return false; }
    }
    return {
      file,
      get(k, d) { return data[k] === undefined ? d : data[k]; },
      set(k, v) {
        data[k] = v; let ok = true; try { localStorage.setItem('age_' + k, JSON.stringify(v)); } catch (e) { ok = false; }
        return file ? flush() : ok;
      },
      del(k) { delete data[k]; try { localStorage.removeItem('age_' + k); } catch (e) {} return flush(); },
    };
  })();
  const LS = Store;
  AGE.store = Store;
  const settings = Object.assign({ musicVol: 0.7, sfxVol: 0.8 }, LS.get('settings', {}));
  if (settings.music === false) settings.musicVol = 0;
  if (settings.sfx === false) settings.sfxVol = 0;
  delete settings.music; delete settings.sfx;
  const saveSettings = () => LS.set('settings', settings);

  const GAMEPLAY = ['jogo_Mara', 'Casa', 'Porão', 'dentro_do_templo', 'boss_figth', 'Sala_info'];
  const isGameplay = (n) => GAMEPLAY.indexOf(n) !== -1;
  const PLACE = { jogo_Mara: 'Vila de Atenas', Casa: 'Casa', 'Porão': 'Porão', dentro_do_templo: 'Templo de Atena', boss_figth: 'Arena de Ares', Sala_info: 'Salão da Memória' };
  const STAGE = { jogo_Mara: 0, Casa: 0, 'Porão': 0, dentro_do_templo: 1, boss_figth: 2, Sala_info: 3 };
  const gv = (rs, i) => rs.getGame().getVariables().getFromIndex(i); // 0 = capa (capacete), 1 = quest
  const capa = (rs) => gv(rs, 0).getAsBoolean();
  const quest = (rs) => gv(rs, 1).getAsBoolean();
  const hasBow = (rs) => quest(rs);
  const player = (rs) => rs.getObjects('Gladiador')[0] || null;
  const alive = (rs, name, o) => rs.getObjects(name).indexOf(o) !== -1;
  const overlap = (a, b) => a.max[0] > b.min[0] && a.min[0] < b.max[0] && a.max[1] > b.min[1] && a.min[1] < b.max[1];
  const cx = (o) => o.getDrawableX() + o.getWidth() / 2;
  AGE.flags = { talked: false, intro: false };
  AGE.maxStage = 0; AGE.deaths = 0; AGE.killed = []; AGE.restoreX = null;

  // ================================================================ AUDIO
  const Audio = {
    ctx: null, master: null, music: null, sfx: null, amb: null, noiseBuf: null, musicSend: null, sfxSend: null, pw: null,
    init() {
      if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const c = (this.ctx = new AC());
      const comp = c.createDynamicsCompressor();
      comp.threshold.value = -16; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.2;
      this.master = c.createGain(); this.master.gain.value = 0.9;
      this.music = c.createGain(); this.sfx = c.createGain(); this.amb = c.createGain();
      // reverb (generated impulse response)
      const len = Math.floor(c.sampleRate * 2.6), ir = c.createBuffer(2, len, c.sampleRate);
      for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.4); }
      const conv = c.createConvolver(); conv.buffer = ir;
      const wet = c.createGain(); wet.gain.value = 0.9; conv.connect(wet); wet.connect(this.master);
      this.musicSend = c.createGain(); this.sfxSend = c.createGain();
      this.music.connect(this.musicSend); this.sfx.connect(this.sfxSend); this.amb.connect(this.sfxSend);
      this.musicSend.connect(conv); this.sfxSend.connect(conv);
      this.music.connect(this.master); this.sfx.connect(this.master); this.amb.connect(this.master);
      this.master.connect(comp); comp.connect(c.destination);
      const nlen = c.sampleRate * 2;
      this.noiseBuf = c.createBuffer(1, nlen, c.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < nlen; i++) d[i] = Math.random() * 2 - 1;
      const real = new Float32Array([0, 1, 0.55, 0.32, 0.22, 0.12, 0.08, 0.05, 0.03]);
      this.pw = c.createPeriodicWave(real, new Float32Array(real.length));
      this.applySettings();
      this.setSpace(curScene ? curScene.getName() : 'tela_inicio');
      if (curScene) setTimeout(() => { Music.play(SCENE_TRACK[curScene.getName()] || null); Amb.play(curScene.getName()); }, 0);
    },
    applySettings() {
      if (!this.ctx) return;
      const t = this.ctx.currentTime, duck = AGE._paused ? 0.35 : 1;
      this.music.gain.setTargetAtTime(settings.musicVol * 0.5 * duck, t, 0.08);
      this.sfx.gain.setTargetAtTime(settings.sfxVol * 0.85, t, 0.05);
      this.amb.gain.setTargetAtTime(settings.sfxVol * 0.8 * duck, t, 0.1);
    },
    setSpace(name) {
      if (!this.ctx) return;
      const SP = { tela_inicio: 0.25, jogo_Mara: 0.16, Casa: 0.12, 'Porão': 0.24, dentro_do_templo: 0.5, boss_figth: 0.36, Sala_info: 0.45, morte: 0.4 };
      const v = SP[name] !== undefined ? SP[name] : 0.2, t = this.ctx.currentTime;
      this.musicSend.gain.setTargetAtTime(v, t, 0.3); this.sfxSend.gain.setTargetAtTime(v * 0.6, t, 0.3);
    },
    tone(o) { // {type,f,f2,t,dur,vol,attack,out,filter,ff,q,detune}
      const c = this.ctx; if (!c) return;
      const t = o.t || c.currentTime, dur = o.dur || 0.2;
      const osc = c.createOscillator(); osc.type = o.type || 'square';
      osc.frequency.setValueAtTime(o.f, t);
      if (o.f2) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.f2), t + dur);
      if (o.detune) osc.detune.value = o.detune;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(o.vol || 0.2, t + (o.attack || 0.005));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      let node = osc;
      if (o.filter) { const f = c.createBiquadFilter(); f.type = o.filter; f.frequency.value = o.ff || 2000; f.Q.value = o.q || 1; node.connect(f); node = f; }
      node.connect(g); g.connect(o.out || this.sfx);
      osc.start(t); osc.stop(t + dur + 0.05);
    },
    pluck(o) { // lyre-like plucked string
      const c = this.ctx; if (!c) return;
      const t = o.t || c.currentTime, dur = o.dur || 1.2;
      const osc = c.createOscillator(); osc.setPeriodicWave(this.pw); osc.frequency.value = o.f;
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 0.9;
      f.frequency.setValueAtTime(o.bright || 4200, t); f.frequency.exponentialRampToValueAtTime(650, t + Math.min(0.7, dur));
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(o.vol || 0.15, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(f); f.connect(g); g.connect(o.out || this.sfx); osc.start(t); osc.stop(t + dur + 0.05);
    },
    noise(o) { // {t,dur,vol,filter,f,f2,q,attack,out}
      const c = this.ctx; if (!c) return;
      const t = o.t || c.currentTime, dur = o.dur || 0.1;
      const src = c.createBufferSource(); src.buffer = this.noiseBuf;
      const f = c.createBiquadFilter(); f.type = o.filter || 'bandpass'; f.Q.value = o.q || 1;
      f.frequency.setValueAtTime(o.f || 1500, t);
      if (o.f2) f.frequency.exponentialRampToValueAtTime(o.f2, t + dur);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(o.vol || 0.2, t + (o.attack || 0.004));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f); f.connect(g); g.connect(o.out || this.sfx);
      src.start(t, Math.random() * 1.5); src.stop(t + dur + 0.05);
    },
  };
  const N = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const T = () => (Audio.ctx ? Audio.ctx.currentTime : 0);
  let stepFlip = false;
  const SFX = {
    jump() { Audio.tone({ type: 'square', f: 230, f2: 520, dur: 0.12, vol: 0.05, filter: 'lowpass', ff: 1800 }); Audio.noise({ dur: 0.1, vol: 0.05, filter: 'highpass', f: 2500 }); },
    land() { Audio.noise({ dur: 0.09, vol: 0.14, filter: 'lowpass', f: 500 }); Audio.tone({ type: 'sine', f: 90, f2: 50, dur: 0.1, vol: 0.12 }); },
    step(stone) {
      stepFlip = !stepFlip;
      Audio.noise({ dur: 0.045, vol: stone ? 0.05 : 0.04, filter: 'bandpass', f: (stone ? 1400 : 800) * (stepFlip ? 1 : 1.25), q: stone ? 3 : 2 });
      Audio.tone({ type: 'sine', f: stepFlip ? 110 : 95, f2: 60, dur: 0.05, vol: 0.04 });
    },
    swing() { Audio.noise({ dur: 0.18, vol: 0.18, filter: 'bandpass', f: 3000, f2: 450, q: 2.5 }); },
    hit() {
      Audio.tone({ type: 'sine', f: 170, f2: 45, dur: 0.16, vol: 0.45 });
      Audio.noise({ dur: 0.07, vol: 0.28, filter: 'highpass', f: 2200 });
      Audio.tone({ type: 'triangle', f: 1180, dur: 0.22, vol: 0.06 });
      Audio.tone({ type: 'triangle', f: 1730, dur: 0.16, vol: 0.035 });
    },
    bigHit() {
      Audio.tone({ type: 'sine', f: 120, f2: 32, dur: 0.3, vol: 0.55 });
      Audio.noise({ dur: 0.16, vol: 0.32, filter: 'lowpass', f: 1600 });
      Audio.tone({ type: 'triangle', f: 880, dur: 0.45, vol: 0.07 });
      Audio.tone({ type: 'triangle', f: 1320, dur: 0.35, vol: 0.05 });
    },
    clang() {
      [1850, 2470, 3320].forEach((f, i) => Audio.tone({ type: 'triangle', f, dur: 0.5 - i * 0.1, vol: 0.06 }));
      Audio.noise({ dur: 0.06, vol: 0.2, filter: 'highpass', f: 4000 });
    },
    hurt() {
      Audio.tone({ type: 'sawtooth', f: 330, f2: 100, dur: 0.3, vol: 0.15, filter: 'lowpass', ff: 1400 });
      Audio.noise({ dur: 0.12, vol: 0.22, filter: 'lowpass', f: 900 });
      Audio.tone({ type: 'sine', f: 70, f2: 40, dur: 0.25, vol: 0.3 });
    },
    enemyDie() {
      const t = T(); if (!t) return;
      [67, 63, 58, 51].forEach((m, i) => Audio.tone({ type: 'square', f: N(m), t: t + i * 0.07, dur: 0.14, vol: 0.05, filter: 'lowpass', ff: 1600 }));
      Audio.noise({ t: t + 0.05, dur: 0.3, vol: 0.12, filter: 'lowpass', f: 600 });
    },
    pickup() { const t = T(); if (!t) return; [72, 76, 79, 84].forEach((m, i) => Audio.pluck({ f: N(m), t: t + i * 0.06, dur: 0.6, vol: 0.16 })); },
    heal() { const t = T(); if (!t) return; [69, 73, 76, 81, 85].forEach((m, i) => Audio.tone({ type: 'sine', f: N(m), t: t + i * 0.05, dur: 0.4, vol: 0.09 })); },
    itemGet() {
      const t = T(); if (!t) return;
      [[67, 0], [71, 0.1], [74, 0.2], [79, 0.3], [83, 0.45], [86, 0.6]].forEach(([m, d], i) => {
        Audio.pluck({ f: N(m), t: t + d, dur: i === 5 ? 1.8 : 0.6, vol: 0.16 });
        Audio.tone({ type: 'sine', f: N(m + 12), t: t + d, dur: 0.5, vol: 0.03 });
      });
      Audio.tone({ type: 'sawtooth', f: N(55), t, dur: 2.2, vol: 0.04, filter: 'lowpass', ff: 900, attack: 0.3 });
    },
    fanfare() {
      const t = T(); if (!t) return;
      [[67, 0, 0.14], [72, 0.15, 0.14], [76, 0.3, 0.14], [79, 0.45, 0.8]].forEach(([m, d, l]) => {
        Audio.tone({ type: 'square', f: N(m), t: t + d, dur: l + 0.1, vol: 0.06, filter: 'lowpass', ff: 2300 });
        Audio.tone({ type: 'sawtooth', f: N(m), t: t + d, dur: l + 0.1, vol: 0.03, filter: 'lowpass', ff: 1500, detune: 8 });
        Audio.tone({ type: 'triangle', f: N(m - 12), t: t + d, dur: l + 0.1, vol: 0.1 });
      });
    },
    victory() {
      const t = T(); if (!t) return;
      [[72, 0], [72, 0.12], [72, 0.24], [72, 0.36], [68, 0.6], [70, 0.84], [72, 1.08], [70, 1.26], [72, 1.38]].forEach(([m, d], i) => {
        const l = i === 8 ? 1.4 : 0.16;
        Audio.tone({ type: 'square', f: N(m), t: t + d, dur: l, vol: 0.06, filter: 'lowpass', ff: 2600 });
        Audio.tone({ type: 'sawtooth', f: N(m), t: t + d, dur: l, vol: 0.03, filter: 'lowpass', ff: 1600, detune: 9 });
        Audio.tone({ type: 'triangle', f: N(m - 24), t: t + d, dur: l, vol: 0.12 });
      });
    },
    blip(npc) { Audio.tone({ type: 'square', f: npc ? rand(300, 360) : rand(480, 560), dur: 0.035, vol: 0.025, filter: 'lowpass', ff: 2400 }); },
    door() { Audio.noise({ dur: 0.4, vol: 0.12, filter: 'bandpass', f: 350, f2: 1400, q: 1.5 }); Audio.tone({ type: 'sine', f: 70, f2: 50, dur: 0.3, vol: 0.12 }); },
    paper() { Audio.noise({ dur: 0.28, vol: 0.1, filter: 'bandpass', f: 2500, f2: 5000, q: 0.8 }); },
    menu() { Audio.tone({ type: 'square', f: 880, dur: 0.05, vol: 0.04, filter: 'lowpass', ff: 3000 }); },
    select() { Audio.pluck({ f: 660, dur: 0.3, vol: 0.12 }); Audio.pluck({ f: 990, t: T() + 0.06, dur: 0.4, vol: 0.1 }); },
    deny() { Audio.tone({ type: 'square', f: 200, f2: 150, dur: 0.18, vol: 0.06, filter: 'lowpass', ff: 1200 }); },
    warn() {
      const t = T(); if (!t) return;
      Audio.tone({ type: 'sawtooth', f: 330, t, dur: 0.2, vol: 0.06, filter: 'lowpass', ff: 1400 });
      Audio.tone({ type: 'sawtooth', f: 247, t: t + 0.22, dur: 0.25, vol: 0.06, filter: 'lowpass', ff: 1400 });
    },
    arrows() { Audio.noise({ dur: 0.55, vol: 0.12, filter: 'bandpass', f: 4200, f2: 1100, q: 6 }); },
    shoot() {
      Audio.pluck({ f: 196, dur: 0.35, vol: 0.2, bright: 2500 });
      Audio.noise({ dur: 0.22, vol: 0.12, filter: 'bandpass', f: 5000, f2: 2000, q: 4 });
    },
    arrowHit() { Audio.noise({ dur: 0.08, vol: 0.2, filter: 'lowpass', f: 1200 }); Audio.tone({ type: 'sine', f: 240, f2: 90, dur: 0.1, vol: 0.25 }); },
    roar() {
      Audio.tone({ type: 'sawtooth', f: 90, f2: 55, dur: 1.4, vol: 0.18, filter: 'lowpass', ff: 700, attack: 0.08 });
      Audio.tone({ type: 'sawtooth', f: 94, f2: 52, dur: 1.4, vol: 0.14, filter: 'lowpass', ff: 600, attack: 0.1 });
      Audio.tone({ type: 'square', f: 46, f2: 38, dur: 1.4, vol: 0.12, filter: 'lowpass', ff: 300, attack: 0.1 });
      Audio.noise({ dur: 1.2, vol: 0.14, filter: 'lowpass', f: 500, attack: 0.1 });
    },
    horn() { // war horn for the invasion
      const t = T(); if (!t) return;
      [[50, 0, 0.9], [50, 1.0, 0.4], [53, 1.45, 1.4]].forEach(([m, d, l]) => {
        Audio.tone({ type: 'sawtooth', f: N(m), t: t + d, dur: l, vol: 0.09, filter: 'lowpass', ff: 900, attack: 0.08 });
        Audio.tone({ type: 'sawtooth', f: N(m), t: t + d, dur: l, vol: 0.06, filter: 'lowpass', ff: 700, attack: 0.1, detune: 12 });
      });
    },
    bowDraw() {
      Audio.noise({ dur: 0.32, vol: 0.05, filter: 'bandpass', f: 500, f2: 1500, q: 4, attack: 0.15 });
      Audio.tone({ type: 'sawtooth', f: 90, f2: 140, dur: 0.3, vol: 0.025, filter: 'lowpass', ff: 600, attack: 0.1 });
    },
    shieldUp() { Audio.noise({ dur: 0.12, vol: 0.09, filter: 'lowpass', f: 900 }); Audio.tone({ type: 'triangle', f: 330, dur: 0.12, vol: 0.04 }); },
    block() {
      Audio.tone({ type: 'triangle', f: 620, dur: 0.45, vol: 0.12 }); Audio.tone({ type: 'triangle', f: 935, dur: 0.35, vol: 0.08 });
      Audio.tone({ type: 'sine', f: 140, f2: 60, dur: 0.15, vol: 0.3 }); Audio.noise({ dur: 0.08, vol: 0.2, filter: 'highpass', f: 3000 });
    },
    guardBreak() { Audio.tone({ type: 'sawtooth', f: 400, f2: 90, dur: 0.5, vol: 0.12, filter: 'lowpass', ff: 1400 }); Audio.noise({ dur: 0.3, vol: 0.2, filter: 'lowpass', f: 1200 }); },
    whoosh() { Audio.noise({ dur: 0.7, vol: 0.08, filter: 'bandpass', f: 300, f2: 2200, q: 0.8, attack: 0.2 }); },
    death() { const t = T(); if (!t) return; [64, 63, 62, 57].forEach((m, i) => Audio.pluck({ f: N(m), t: t + i * 0.24, dur: 1.2, vol: 0.14 })); },
    heartbeat() { const t = T(); if (!t) return; Audio.tone({ type: 'sine', f: 62, f2: 40, t, dur: 0.14, vol: 0.32 }); Audio.tone({ type: 'sine', f: 58, f2: 38, t: t + 0.2, dur: 0.16, vol: 0.24 }); },
  };
  AGE.sfx = SFX;

  // ---------------------------------------------------------------- ambience
  const AMB = {
    tela_inicio: { wind: [420, 0.02], birds: 0.035 },
    jogo_Mara: { wind: [380, 0.018], birds: 0.03, crowd: 0.012 },
    Casa: { tone: 0.015, crackle: 0.25 },
    'Porão': { tone: 0.02, drips: 0.025 },
    dentro_do_templo: { wind: [650, 0.03], crackle: 0.18 },
    boss_figth: { wind: [500, 0.02], crackle: 0.35, rumble: 0.03 },
    Sala_info: { wind: [700, 0.025], drips: 0.02 },
    morte: { wind: [250, 0.03] },
  };
  const Amb = {
    kind: null, nodes: [], out: null, timer: null,
    play(kind) {
      if (!Audio.ctx || this.kind === kind) return;
      this.stop(); this.kind = kind;
      const cfg = AMB[kind]; if (!cfg) return;
      const c = Audio.ctx, out = (this.out = c.createGain());
      out.gain.value = 0.0001; out.gain.setTargetAtTime(1, c.currentTime, 0.8); out.connect(Audio.amb);
      const loopNoise = (type, f, q, vol, lfoAmt) => {
        const src = c.createBufferSource(); src.buffer = Audio.noiseBuf; src.loop = true;
        const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
        const g = c.createGain(); g.gain.value = vol;
        src.connect(fl); fl.connect(g); g.connect(out); src.start();
        this.nodes.push(src);
        if (lfoAmt) { const l = c.createOscillator(); l.frequency.value = 0.07 + Math.random() * 0.05; const lg = c.createGain(); lg.gain.value = lfoAmt; l.connect(lg); lg.connect(fl.frequency); l.start(); this.nodes.push(l); }
      };
      if (cfg.wind) loopNoise('bandpass', cfg.wind[0], 0.6, cfg.wind[1], cfg.wind[0] * 0.45);
      if (cfg.crowd) loopNoise('bandpass', 550, 1.2, cfg.crowd, 120);
      if (cfg.tone) loopNoise('lowpass', 180, 0.7, cfg.tone, 0);
      if (cfg.rumble) { const o = c.createOscillator(); o.frequency.value = 43; const g = c.createGain(); g.gain.value = cfg.rumble; o.connect(g); g.connect(out); o.start(); this.nodes.push(o); }
      this.timer = setInterval(() => this.tick(cfg), 100);
    },
    tick(cfg) {
      if (!Audio.ctx || AGE._paused) return;
      const out = this.out, t = T();
      if (cfg.birds && Math.random() < cfg.birds) {
        const n = 2 + Math.floor(Math.random() * 3), base = rand(2600, 4200);
        for (let i = 0; i < n; i++) Audio.tone({ type: 'sine', f: base * rand(0.9, 1.1), f2: base * rand(1.2, 1.5), t: t + i * rand(0.09, 0.14), dur: 0.07, vol: 0.022, out });
      }
      if (cfg.crackle && Math.random() < cfg.crackle) Audio.noise({ t, dur: rand(0.01, 0.03), vol: rand(0.02, 0.06), filter: 'highpass', f: rand(1500, 4000), out });
      if (cfg.drips && Math.random() < cfg.drips) Audio.tone({ type: 'sine', f: rand(1100, 1700), f2: rand(500, 700), t, dur: 0.12, vol: 0.04, out });
    },
    stop() {
      if (this.timer) clearInterval(this.timer); this.timer = null;
      const out = this.out, nodes = this.nodes; this.nodes = []; this.out = null; this.kind = null;
      if (out && Audio.ctx) { out.gain.setTargetAtTime(0.0001, Audio.ctx.currentTime, 0.3); setTimeout(() => { nodes.forEach((n) => { try { n.stop(); } catch (e) {} }); try { out.disconnect(); } catch (e) {} }, 1500); }
    },
  };

  // ---------------------------------------------------------------- music
  const _ = 0;
  const TRACKS = {
    title: { bpm: 88, lead: [50, 57, 62, 65, 69, 65, 62, 57, 48, 55, 60, 64, 67, 64, 60, 55, 46, 53, 58, 62, 65, 62, 58, 53, 45, 52, 57, 61, 64, 61, 57, 52],
      bass: [38, _, _, _, _, _, _, _, 36, _, _, _, _, _, _, _, 34, _, _, _, _, _, _, _, 33, _, _, _, _, _, _, _], drums: '', pad: 50 },
    village: { bpm: 104, lead: [62, _, 65, 67, 69, _, 67, 65, 64, _, 62, 64, 65, 67, 69, _, 72, _, 71, 69, 67, _, 65, 67, 69, 67, 65, 64, 62, _, _, _],
      counter: [_, _, _, _, _, _, 74, _, _, _, _, _, 72, _, _, _, _, _, _, _, _, _, 74, _, 76, _, _, _, 74, _, _, _],
      bass: [38, _, _, _, 45, _, _, _, 43, _, _, _, 45, _, _, _, 41, _, _, _, 43, _, _, _, 45, _, _, _, 38, _, 45, _], drums: 'd..td.x.d.d.x.t.' },
    interior: { bpm: 72, lead: [69, _, _, _, 67, _, 65, _, 64, _, _, _, _, _, _, _, 65, _, _, _, 64, _, 62, _, 61, _, _, _, _, _, _, _],
      bass: [50, _, _, _, _, _, _, _, 46, _, _, _, _, _, _, _, 48, _, _, _, _, _, _, _, 45, _, _, _, _, _, _, _], drums: '', pad: 38 },
    temple: { bpm: 66, lead: [64, _, _, 65, _, _, _, _, 71, _, _, 72, _, _, _, _, 64, _, _, 65, _, _, 67, _, 65, _, _, _, _, _, _, _],
      bass: [40, _, _, _, _, _, _, _, 40, _, _, _, _, _, _, _, 41, _, _, _, _, _, _, _, 40, _, _, _, _, _, _, _], drums: 'd...............', pad: 40 },
    boss: { bpm: 150, lead: [76, _, 77, _, 76, _, 74, 72, 71, _, _, _, 72, _, 71, 69, 68, _, 69, _, 71, _, 72, 74, 76, _, _, _, 77, _, 76, _],
      bass: [40, 40, 52, 40, 41, 40, 52, 41, 40, 40, 52, 40, 43, 41, 40, 38, 40, 40, 52, 40, 41, 40, 52, 41, 44, 44, 56, 44, 45, 44, 41, 40],
      drums: 'k.hsk.hsk.hsk.ss', leadType: 'square', pad: 40 },
    sala: { bpm: 80, lead: [65, 69, 72, 76, 77, 76, 72, 69, 67, 71, 74, 79, 78, 74, 71, 67, 64, 67, 72, 76, 79, 76, 72, 67, 65, 69, 72, 77, 76, 72, 69, 65],
      bass: [41, _, _, _, _, _, _, _, 43, _, _, _, _, _, _, _, 36, _, _, _, _, _, _, _, 41, _, _, _, _, _, _, _], drums: '', pad: 53 },
    morte: { bpm: 56, lead: [69, _, 68, _, 67, _, 66, _, 65, _, _, _, 64, _, _, _], bass: [45, _, _, _, _, _, _, _, 40, _, _, _, _, _, _, _], drums: '', pad: 45 },
    fim: { bpm: 112, lead: [72, _, 76, 79, 84, _, 79, 76, 77, _, 81, 84, 86, _, 84, _, 84, _, 83, 81, 79, _, 76, 79, 77, 76, 74, 71, 72, _, _, _],
      bass: [48, _, 55, _, 48, _, 55, _, 53, _, 57, _, 53, _, 57, _, 55, _, 59, _, 55, _, 59, _, 53, _, 55, _, 48, _, 43, _], drums: 'd..td.x.d..td.tt', pad: 60 },
  };
  const SCENE_TRACK = { tela_inicio: 'title', jogo_Mara: 'village', Casa: 'interior', 'Porão': 'interior', dentro_do_templo: 'temple', boss_figth: 'boss', Sala_info: 'sala', morte: 'morte' };
  const Music = {
    cur: null, next: 0, step: 0, timer: null, bus: null,
    play(name) {
      if (!Audio.ctx) return;
      if (this.cur === name) return;
      const c = Audio.ctx;
      if (this.bus) { const old = this.bus; old.gain.setTargetAtTime(0.0001, c.currentTime, 0.2); setTimeout(() => { try { old.disconnect(); } catch (e) {} }, 1200); }
      this.cur = name; this.step = 0;
      if (!name || !TRACKS[name]) { this.bus = null; return; }
      this.bus = c.createGain(); this.bus.gain.value = 0.0001; this.bus.gain.setTargetAtTime(1, c.currentTime + 0.1, 0.4);
      this.bus.connect(Audio.music);
      this.next = c.currentTime + 0.15;
      if (!this.timer) this.timer = setInterval(() => this.tick(), 40);
    },
    tick() {
      const c = Audio.ctx; if (!c || !this.cur || !this.bus) return;
      const tr = TRACKS[this.cur]; const spb = 60 / tr.bpm / 2; // eighth notes
      while (this.next < c.currentTime + 0.25) {
        const i = this.step % tr.lead.length, t = this.next, out = this.bus;
        const sw = i % 2 ? spb * 0.06 : 0; // light swing / humanize
        const m = tr.lead[i];
        if (m) {
          if (tr.leadType === 'square') {
            Audio.tone({ type: 'square', f: N(m), t, dur: spb * 1.6, vol: 0.04, filter: 'lowpass', ff: 1700, out });
            Audio.tone({ type: 'sawtooth', f: N(m), t, dur: spb * 1.6, vol: 0.02, filter: 'lowpass', ff: 1300, detune: 10, out });
          } else Audio.pluck({ f: N(m), t: t + sw, dur: 1.3, vol: 0.13, out });
        }
        const cm = tr.counter && tr.counter[i]; if (cm) Audio.pluck({ f: N(cm), t: t + sw, dur: 0.9, vol: 0.06, bright: 2500, out });
        const b = tr.bass[i % tr.bass.length];
        if (b) {
          Audio.tone({ type: 'triangle', f: N(b), t, dur: tr.drums ? spb * 1.8 : spb * 7, vol: 0.17, filter: 'lowpass', ff: 520, out });
          Audio.tone({ type: 'sine', f: N(b - 12), t, dur: tr.drums ? spb * 1.4 : spb * 5, vol: 0.08, out });
        }
        if (tr.pad && i === 0) {
          const L = spb * tr.lead.length;
          Audio.tone({ type: 'sawtooth', f: N(tr.pad - 12), t, dur: L, vol: 0.02, filter: 'lowpass', ff: 420, attack: 1.2, out });
          Audio.tone({ type: 'sawtooth', f: N(tr.pad - 5), t, dur: L, vol: 0.014, filter: 'lowpass', ff: 420, attack: 1.5, detune: 7, out });
          Audio.tone({ type: 'sawtooth', f: N(tr.pad - 12), t, dur: L, vol: 0.012, filter: 'lowpass', ff: 380, attack: 1.4, detune: -9, out });
        }
        const d = tr.drums ? tr.drums[i % tr.drums.length] : '.';
        if (d === 'k') Audio.tone({ type: 'sine', f: 130, f2: 42, t, dur: 0.2, vol: 0.32, out });
        else if (d === 's') { Audio.noise({ t, dur: 0.13, vol: 0.09, filter: 'bandpass', f: 1700, out }); Audio.tone({ type: 'triangle', f: 190, t, dur: 0.08, vol: 0.06, out }); }
        else if (d === 'h') Audio.noise({ t, dur: 0.035, vol: 0.03, filter: 'highpass', f: 7000, out });
        else if (d === 'd') { Audio.tone({ type: 'sine', f: 150, f2: 70, t, dur: 0.3, vol: 0.22, out }); Audio.noise({ t, dur: 0.06, vol: 0.05, filter: 'lowpass', f: 900, out }); }
        else if (d === 'x') { Audio.tone({ type: 'sine', f: 420, f2: 300, t, dur: 0.07, vol: 0.08, out }); Audio.noise({ t, dur: 0.04, vol: 0.05, filter: 'bandpass', f: 2500, out }); }
        else if (d === 't') { Audio.noise({ t: t + sw, dur: 0.12, vol: 0.035, filter: 'highpass', f: 6500, out }); Audio.noise({ t: t + sw + 0.03, dur: 0.08, vol: 0.02, filter: 'highpass', f: 8000, out }); }
        this.step++; this.next += spb;
      }
    },
  };
  AGE.music = Music;

  // ================================================================ DOM UI
  const fontFile = '758a5ad5d3131fef02a270e9ab7ab030db457b06730add8a0b31581a76b93470-Silkscreen-Regular.ttf';
  const bodyFont = '8612da6519a39bab40fb3fb527dd7574679e45f603b2be582cf2d47a6b12b93f-VT323-Regular.ttf';
  const css = `
  @font-face { font-family: 'AgePixel'; src: url('${fontFile}'); }
  @font-face { font-family: 'AgeBody'; src: url('${bodyFont}'); }
  #age-ui { position: fixed; inset: 0; pointer-events: none; z-index: 50; font-family: 'AgePixel', monospace; color: #fff; user-select: none; }
  #age-ui * { box-sizing: border-box; }
  .age-fade { position: absolute; inset: 0; background: #000; opacity: 1; transition: opacity .25s ease; }
  .age-hurt { position: absolute; inset: 0; opacity: 0; transition: opacity .35s ease;
    background: radial-gradient(ellipse at center, rgba(160,0,0,0) 45%, rgba(170,0,0,.55) 100%); }
  .age-lowhp { position: absolute; inset: 0; opacity: 0; transition: opacity .6s; animation: ageLow 0.85s ease-in-out infinite;
    background: radial-gradient(ellipse at center, rgba(120,0,0,0) 55%, rgba(140,0,0,.35) 100%); }
  @keyframes ageLow { 50% { filter: brightness(1.6); } }
  .age-obj { position: absolute; top: 2.2vh; right: 1.6vw; max-width: 34vw; padding: 1.1vh 1.1vw; background: rgba(20,14,8,.72);
    border: 3px solid #c8962e; border-radius: 4px; text-align: right; transition: opacity .4s, transform .4s; opacity: 0; }
  .age-obj .t { font-size: max(11px, 1.05vw); color: #ffd36a; letter-spacing: 1px; }
  .age-obj .d { font-family: 'AgeBody', monospace; font-size: max(18px, 1.9vw); margin-top: .3vh; line-height: 1.05; text-shadow: 2px 2px 0 #000; }
  .age-obj.pulse { animation: agePulse .8s ease 2; }
  .age-memon .age-obj { opacity: 0 !important; }
  .age-panel.show ~ .age-memhud, .age-panel.show ~ .age-place { display: none; }
  @keyframes agePulse { 50% { transform: scale(1.06); border-color: #fff3c4; } }
  .age-mini { position: absolute; top: 1.6vh; left: 50%; transform: translateX(-50%); width: max(30vw, 260px); height: max(6.2vh, 30px); opacity: 0; transition: opacity .4s;
    background: rgba(20,14,8,.6); border: 2px solid rgba(200,150,46,.85); border-radius: 4px; }
  .age-mini svg { width: 100%; height: 100%; display: block; }
  .age-bow { position: absolute; top: 17vh; left: 1.5vw; display: flex; align-items: center; gap: .6vw; padding: .6vh .8vw .6vh .5vw; opacity: 0; transition: opacity .4s;
    background: rgba(20,14,8,.72); border: 3px solid #c8962e; border-radius: 4px; font-size: max(11px, 1vw); text-shadow: 2px 2px 0 #000; }
  .age-bow img { width: 3.4vw; height: 3.4vw; image-rendering: pixelated; }
  .age-shield { position: absolute; top: calc(17vh + max(7.5vh, 3.4vw + 24px)); left: 1.5vw; display: flex; align-items: center; gap: .6vw; padding: .6vh .8vw .6vh .5vw; opacity: 0; transition: opacity .4s;
    background: rgba(20,14,8,.7); border: 2px solid #c8962e; border-radius: 4px; font-size: max(11px, .95vw); text-shadow: 2px 2px 0 #000; }
  .age-shield svg { width: 3vw; height: 3vw; min-width: 26px; min-height: 26px; }
  .age-shield .pips { display: flex; gap: 4px; margin-top: .5vh; }
  .age-shield .pips i { width: 1.6vw; min-width: 12px; height: .9vh; min-height: 6px; background: #ffd36a; border: 1px solid #000; transition: opacity .2s; }
  .age-shield.broken { border-color: #d04040; } .age-shield.broken svg { opacity: .35; }
  .age-bow .bar { width: 6vw; height: .9vh; background: #3a2a14; border: 1px solid #000; margin-top: .5vh; }
  .age-bow .bar i { display: block; height: 100%; width: 100%; background: #ffd36a; }
  .age-key { display: inline-block; min-width: 1.9em; padding: .1em .35em; margin-right: .35em; text-align: center; color: #2a1d10; background: #f2e3c0;
    border: 2px solid #fff; border-bottom-width: 4px; border-radius: 4px; text-shadow: none; }
  .age-toast { position: absolute; top: 16vh; left: 50%; transform: translateX(-50%); padding: 1.2vh 2vw; font-size: max(15px, 1.6vw);
    background: rgba(10,8,4,.82); border: 3px solid #c8962e; border-radius: 4px; text-align: center; text-shadow: 2px 2px 0 #000;
    opacity: 0; transition: opacity .3s, top .3s; white-space: normal; width: max-content; max-width: min(62vw, 1000px); line-height: 1.35; }
  .age-toast.show { opacity: 1; top: 14vh; }
  .age-prompt { position: absolute; transform: translate(-50%, -100%); font-size: max(12px, 1.15vw); padding: .5vh .7vw; white-space: nowrap;
    background: rgba(10,8,4,.82); border: 2px solid #c8962e; border-radius: 4px; text-shadow: 2px 2px 0 #000; opacity: 0; transition: opacity .2s; }
  .age-prompt.show { opacity: 1; animation: ageBob 1.2s ease-in-out infinite; }
  @keyframes ageBob { 50% { margin-top: -6px; } }
  .age-help { position: absolute; top: 24vh; left: 50%; transform: translateX(-50%); font-size: max(12px, 1.1vw); padding: 1vh 1.5vw;
    background: rgba(10,8,4,.75); border: 2px solid rgba(200,150,46,.8); border-radius: 4px; opacity: 0; transition: opacity .6s; white-space: nowrap; text-shadow: 2px 2px 0 #000; }
  .age-help b { color: #ffd36a; font-weight: normal; }
  .age-hint { position: absolute; bottom: 4vh; left: 50%; transform: translateX(-50%); font-size: max(13px, 1.3vw); text-shadow: 3px 3px 0 #000;
    opacity: 0; transition: opacity .5s; white-space: nowrap; animation: ageBlink 1.6s ease-in-out infinite; }
  @keyframes ageBlink { 50% { opacity: .45; } }
  /* letterbox + captions + title cards */
  .age-bar { position: absolute; left: 0; right: 0; height: 0; background: #000; transition: height .5s ease; }
  .age-bar.top { top: 0; } .age-bar.bot { bottom: 0; display: flex; align-items: center; justify-content: center; }
  .age-cine .age-bar { height: 12vh; }
  .age-cap { font-family: 'AgeBody', monospace; font-size: max(20px, 2.4vw); text-align: center; color: #f6ead0; padding: 0 6vw; opacity: 0; transition: opacity .35s; text-shadow: 2px 2px 0 #000; }
  .age-cap.show { opacity: 1; }
  .age-skip { position: absolute; right: 1.5vw; bottom: 2vh; font-size: max(10px, .85vw); color: #9a8a6a; opacity: 0; transition: opacity .4s; }
  .age-cine .age-skip { opacity: 1; }
  .age-card { position: absolute; top: 42%; left: 50%; transform: translate(-50%, -50%); text-align: center; opacity: 0; transition: opacity .5s; }
  .age-card.show { opacity: 1; }
  .age-card .big { white-space: nowrap; font-size: max(40px, 6.5vw); color: #ffd36a; letter-spacing: .5em; text-shadow: 5px 5px 0 #000, 0 0 30px rgba(255,120,40,.6); transition: letter-spacing 2.6s ease; }
  .age-card.show .big { letter-spacing: .16em; }
  .age-card .big.long { font-size: max(28px, 4.2vw); }
  .age-card .sub { white-space: nowrap; margin-top: 1.5vh; font-size: max(14px, 1.6vw); color: #f6ead0; letter-spacing: .3em; text-shadow: 3px 3px 0 #000; }
  .age-card .line { width: 0; height: 3px; margin: 1.6vh auto 0; background: linear-gradient(90deg, transparent, #c8962e, transparent); transition: width 1.4s ease .3s; }
  .age-card.show .line { width: 40vw; }
  /* dialogue */
  .age-dlg { position: absolute; left: 50%; bottom: 4vh; transform: translateX(-50%) translateY(20px); width: min(78vw, 1200px); min-height: 22vh; display: flex; gap: 1.4vw;
    padding: 1.6vh 1.6vw; background: linear-gradient(#2e2012, #20160b); border: 4px solid #c8962e; box-shadow: 0 0 0 4px #000, 0 12px 40px rgba(0,0,0,.6);
    opacity: 0; transition: opacity .25s, transform .25s; }
  .age-dlg.show { opacity: 1; transform: translateX(-50%) translateY(0); }
  .age-dlg .pt { flex: 0 0 auto; width: 9vw; height: 9vw; max-height: 18vh; max-width: 18vh; border: 3px solid #c8962e; background: #6a4a26 center top / cover no-repeat;
    image-rendering: pixelated; box-shadow: inset 0 0 0 3px #000; }
  .age-dlg .bd { flex: 1; display: flex; flex-direction: column; }
  .age-dlg .nm { align-self: flex-start; font-size: max(12px, 1.15vw); color: #2a1d10; background: #ffd36a; padding: .3vh .8vw; margin-bottom: 1vh; border: 2px solid #000; }
  .age-dlg .tx { font-family: 'AgeBody', monospace; font-size: max(22px, 2.35vw); line-height: 1.12; color: #f6ead0; text-shadow: 2px 2px 0 #000; min-height: 2.3em; }
  .age-dlg .nx { align-self: flex-end; margin-top: auto; font-size: max(10px, .85vw); color: #ffd36a; opacity: 0; }
  .age-dlg .nx.on { opacity: 1; animation: ageBlink 1s infinite; }
  .age-dlg.hero .pt { order: 2; } .age-dlg.hero .nm { align-self: flex-end; } .age-dlg.hero .bd { text-align: right; }
  /* item card */
  .age-item { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; opacity: 0; transition: opacity .4s; background: radial-gradient(circle, rgba(255,210,100,.25), rgba(0,0,0,.65) 60%); }
  .age-item.show { opacity: 1; }
  .age-item .box { text-align: center; padding: 3vh 3vw; background: #2a1d10; border: 4px solid #c8962e; box-shadow: 0 0 0 4px #000, 0 0 60px rgba(255,200,80,.5); }
  .age-item img { width: 11vw; height: 11vw; image-rendering: pixelated; animation: ageSpin 2.4s ease-in-out infinite; }
  @keyframes ageSpin { 50% { transform: translateY(-10px) rotate(-6deg); } }
  .age-item .k { font-size: max(12px, 1.1vw); color: #d9c49a; letter-spacing: .3em; }
  .age-item .n { font-size: max(22px, 2.6vw); color: #ffd36a; margin: 1vh 0; text-shadow: 3px 3px 0 #000; }
  .age-item .d { font-family: 'AgeBody', monospace; font-size: max(18px, 1.9vw); color: #f6ead0; }
  /* plaque (Sala) */
  .age-plaque { position: absolute; top: 15vh; left: 50%; transform: translateX(-50%) translateY(-10px); width: min(72vw, 1100px); padding: 2.2vh 2.4vw;
    background: linear-gradient(#efe0bd, #d9c393); color: #3b2610; border: 4px solid #7a5524; box-shadow: 0 0 0 4px #000, 0 12px 40px rgba(0,0,0,.6);
    opacity: 0; transition: opacity .3s, transform .3s; }
  .age-plaque.show { opacity: 1; transform: translateX(-50%) translateY(0); }
  .age-plaque .n { font-size: max(10px, .9vw); color: #7a5524; letter-spacing: .2em; }
  .age-plaque h2 { margin: .4vh 0 1vh; font-weight: normal; font-size: max(18px, 2vw); color: #5a2a0a; }
  .age-plaque p { margin: 0; font-family: 'AgeBody', monospace; font-size: max(20px, 2.1vw); line-height: 1.12; }
  /* panels */
  .age-panel { position: absolute; inset: 0; display: none; align-items: center; justify-content: center; background: rgba(0,0,0,.62); pointer-events: auto; }
  .age-panel.show { display: flex; }
  .age-box { min-width: 30vw; padding: 3vh 3vw; background: #2a1d10; border: 4px solid #c8962e; box-shadow: 0 0 0 4px #000, 0 10px 40px rgba(0,0,0,.6); text-align: center; }
  .age-box h1 { margin: 0 0 2.4vh; font-size: max(26px, 3vw); font-weight: normal; color: #ffd36a; text-shadow: 3px 3px 0 #000; letter-spacing: 2px; }
  .age-box p { font-size: max(13px, 1.25vw); line-height: 1.5; margin: 0 0 2vh; }
  .age-btn { display: block; width: 100%; margin: 1vh 0; padding: 1.2vh 1vw; font: inherit; font-size: max(15px, 1.5vw); color: #fff; cursor: pointer;
    background: #5a3d1c; border: 3px solid #8a6230; text-shadow: 2px 2px 0 #000; }
  .age-btn.sel, .age-btn:hover { background: #c8962e; border-color: #fff3c4; color: #2a1d10; text-shadow: none; }
  .age-small { font-size: max(11px, .95vw) !important; color: #d9c49a; margin-top: 2vh !important; }
  .age-small b { color: #ffd36a; font-weight: normal; }
  .age-end h1 { font-size: max(34px, 4.4vw); }
  /* death */
  .age-death { align-items: flex-end; background: radial-gradient(ellipse at 50% 120%, rgba(150,0,0,.55), rgba(0,0,0,0) 60%); }
  .age-death .age-box { background: rgba(20,6,4,.85); border-color: #8a1a10; margin-bottom: 7vh; min-width: 36vw; }
  .age-death .where { font-size: max(13px, 1.3vw); color: #ffb3a0; margin-bottom: 1vh; }
  .age-death .tip { font-family: 'AgeBody', monospace; font-size: max(18px, 1.9vw); color: #f6ead0; margin: 1.4vh 0 1.6vh; }
  .age-death .tip b { color: #ffd36a; font-weight: normal; font-family: 'AgePixel'; font-size: .6em; display: block; margin-bottom: .4vh; letter-spacing: .2em; }
  .age-death .age-btn.sel, .age-death .age-btn:hover { background: #c83a2e; border-color: #ffd0c4; color: #fff; text-shadow: 2px 2px 0 #000; }
  .age-embers span { position: absolute; bottom: -10px; width: 6px; height: 6px; background: #ff6a2a; box-shadow: 0 0 8px #ff3a1a; animation: ageEmber linear infinite; opacity: 0; }
  @keyframes ageEmber { 0% { transform: translateY(0); opacity: 0; } 10% { opacity: 1; } 100% { transform: translateY(-90vh) translateX(6vw); opacity: 0; } }
  /* map */
  .age-map .age-box { width: min(86vw, 1300px); background: linear-gradient(#efe0bd, #d6bf8c); color: #3b2610; border-color: #7a5524; }
  .age-map h1 { color: #5a2a0a; text-shadow: 2px 2px 0 rgba(0,0,0,.15); }
  .age-map svg { width: 100%; display: block; }
  .age-saved { position: absolute; right: 1.6vw; bottom: 3vh; padding: .8vh 1.2vw; font-size: max(13px, 1.1vw); background: rgba(20,14,8,.8);
    border: 2px solid #6fbf4a; color: #c9f5b0; border-radius: 4px; opacity: 0; transform: translateY(10px); transition: opacity .3s, transform .3s; text-shadow: 2px 2px 0 #000; }
  .age-saved.show { opacity: 1; transform: none; }
  .age-saved.err { border-color: #d04040; color: #ffb0b0; }
  .age-map .obj { font-family: 'AgeBody', monospace; font-size: max(18px, 1.9vw); margin: 1vh 0 0; }
  .age-map .age-btn { width: auto; display: inline-block; padding: 1vh 3vw; }
  `;
  let UI = null;
  function buildUI() {
    if (UI) return UI;
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    const root = document.createElement('div'); root.id = 'age-ui';
    let embers = ''; for (let i = 0; i < 26; i++) embers += `<span style="left:${(i * 37) % 100}vw;animation-duration:${4 + (i % 5)}s;animation-delay:${(i * 0.37) % 4}s"></span>`;
    root.innerHTML = `
      <div class="age-hurt"></div><div class="age-lowhp"></div>
      <div class="age-mini"></div>
      <div class="age-obj"><div class="t">OBJETIVO</div><div class="d"></div></div>
      <div class="age-bow"><img src="age-arco.png"><div><span class="age-key">F</span>ARCO<div class="bar"><i></i></div></div></div>
      <div class="age-shield"><svg viewBox="-50 -50 100 100"><circle r="44" fill="#c8962e" stroke="#5a3a14" stroke-width="7"/><circle r="34" fill="none" stroke="#ffd36a" stroke-width="4"/><path d="M-16 20 L0 -20 L16 20" fill="none" stroke="#8a1a1a" stroke-width="8"/></svg><div><span class="age-key">Q</span>ESCUDO<div class="pips"><i></i><i></i><i></i></div></div></div>
      <div class="age-prompt"></div>
      <div class="age-toast"></div>
      <div class="age-help"></div>
      <div class="age-hint"></div>
      <div class="age-plaque"><div class="n"></div><h2></h2><p></p></div>
      <div class="age-bar top"></div><div class="age-bar bot"><div class="age-cap"></div></div>
      <div class="age-skip">ENTER avança • ESC pula</div>
      <div class="age-card"><div class="big"></div><div class="line"></div><div class="sub"></div></div>
      <div class="age-dlg"><div class="pt"></div><div class="bd"><div class="nm"></div><div class="tx"></div><div class="nx">ENTER ▸</div></div></div>
      <div class="age-item"><div class="box"><div class="k">NOVO ITEM</div><img src="age-arco.png"><div class="n">ARCO DE MARATONA</div><div class="d">Aperte <span class="age-key">F</span> para atirar flechas</div></div></div>
      <div class="age-panel age-pause"><div class="age-box"><h1>PAUSADO</h1><div class="btns"></div>
        <p class="age-small"><b>SETAS/A/D</b> mover &nbsp; <b>ESPAÇO/W</b> pular &nbsp; <b>E/J</b> atacar e interagir &nbsp; <b>F/L</b> arco &nbsp; <b>Q</b> escudo (segurar)<br><b>ENTER</b> diálogo &nbsp; <b>TAB</b> inventário &nbsp; <b>M</b> mapa &nbsp; <b>ESC</b> pausa &nbsp; <b>F11</b> tela cheia<br>No volume, use <b>← →</b></p></div></div>
      <div class="age-panel age-map"><div class="age-box"><h1>MAPA DE ATENAS</h1><div class="svg"></div><p class="obj"></p><div class="btns"></div></div></div>
      <div class="age-panel age-end"><div class="age-box"><h1>FIM</h1><p class="msg"></p><div class="btns"></div></div></div>
      <div class="age-panel age-death"><div class="age-embers">${embers}</div><div class="age-box"><div class="where"></div><div class="tip"></div><div class="btns"></div></div></div>
      <div class="age-saved"></div>
      <div class="age-fade"></div>`;
    document.body.appendChild(root);
    const q = (s) => root.querySelector(s);
    UI = {
      root, fade: q('.age-fade'), hurt: q('.age-hurt'), lowhp: q('.age-lowhp'), mini: q('.age-mini'), bow: q('.age-bow'), bowBar: q('.age-bow .bar i'), shield: q('.age-shield'), shieldPips: Array.from(root.querySelectorAll('.age-shield .pips i')),
      obj: q('.age-obj'), objD: q('.age-obj .d'), toast: q('.age-toast'), prompt: q('.age-prompt'),
      help: q('.age-help'), hint: q('.age-hint'), plaque: q('.age-plaque'), cap: q('.age-cap'), card: q('.age-card'),
      dlg: q('.age-dlg'), item: q('.age-item'),
      pause: q('.age-pause'), map: q('.age-map'), end: q('.age-end'), death: q('.age-death'), saved: q('.age-saved'),
    };
    return UI;
  }
  let toastTimer = null;
  function toast(msg, secs) {
    buildUI(); UI.toast.textContent = msg; UI.toast.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => UI.toast.classList.remove('show'), (secs || 2.6) * 1000);
  }
  AGE.toast = toast;
  let lastObjective = '';
  function setObjective(text) {
    buildUI();
    if (!text) { UI.obj.style.opacity = 0; return; }
    UI.obj.style.opacity = 1;
    if (text !== lastObjective) {
      UI.objD.textContent = text;
      if (lastObjective) { UI.obj.classList.remove('pulse'); void UI.obj.offsetWidth; UI.obj.classList.add('pulse'); }
      lastObjective = text;
    }
  }
  function hint(text) { buildUI(); UI.hint.textContent = text || ''; UI.hint.style.opacity = text ? 1 : 0; }
  function hurtFlash() { buildUI(); UI.hurt.style.transition = 'none'; UI.hurt.style.opacity = 1; void UI.hurt.offsetWidth; UI.hurt.style.transition = 'opacity .45s ease'; UI.hurt.style.opacity = 0; }

  // menus (pause / map / end / death) with keyboard + mouse navigation
  let activeMenu = null;
  function openMenu(panel, items, opts) {
    buildUI();
    const box = panel.querySelector('.btns'); box.innerHTML = '';
    const m = { panel, items, btns: [], sel: 0, opts: opts || {} };
    m.btns = items.map((it, i) => {
      const b = document.createElement('button'); b.className = 'age-btn'; b.textContent = typeof it.label === 'function' ? it.label() : it.label;
      b.onmouseenter = () => { m.sel = i; m.render(); };
      b.onclick = () => { Audio.init(); SFX.select(); it.action(b); if (typeof it.label === 'function') b.textContent = it.label(); };
      box.appendChild(b); return b;
    });
    m.render = () => m.btns.forEach((b, i) => b.classList.toggle('sel', i === m.sel));
    m.render();
    panel.classList.add('show'); activeMenu = m;
  }
  function closeMenu() { if (activeMenu) activeMenu.panel.classList.remove('show'); activeMenu = null; }
  function menuKey(e) {
    if (!activeMenu) return false;
    const m = activeMenu, k = e.code;
    if (k === 'ArrowDown' || k === 'KeyS') { m.sel = (m.sel + 1) % m.btns.length; m.render(); SFX.menu(); }
    else if (k === 'ArrowUp' || k === 'KeyW') { m.sel = (m.sel + m.btns.length - 1) % m.btns.length; m.render(); SFX.menu(); }
    else if (k === 'ArrowLeft' || k === 'ArrowRight' || k === 'KeyA' || k === 'KeyD') {
      const it = m.items[m.sel];
      if (it.adjust) { it.adjust(k === 'ArrowLeft' || k === 'KeyA' ? -1 : 1); m.btns[m.sel].textContent = it.label(); SFX.menu(); }
    }
    else if (k === 'Enter' || k === 'Space' || k === 'KeyE') { m.btns[m.sel].click(); }
    else if (k === 'Escape' || k === 'KeyP' || k === 'KeyM') { if (m.opts.onEsc && (k !== 'KeyM' || m.panel === UI.map)) m.opts.onEsc(); }
    return true;
  }

  // ================================================================ GAME REFS
  let game = null, curScene = null;
  gdjs.registerFirstRuntimeSceneLoadedCallback && gdjs.registerFirstRuntimeSceneLoadedCallback((rs) => { game = rs.getGame(); });
  const getGame = () => game || (curScene && curScene.getGame());
  function resFile(name) {
    try { const r = getGame().getGameData().resources.resources.find((x) => x.name === name); return r ? r.file : null; } catch (e) { return null; }
  }
  function objImage(sceneName, objName) {
    try {
      const g = getGame();
      const objs = (sceneName ? g.getSceneData(sceneName).objects : []).concat(g.getGameData().objects);
      const o = objs.find((x) => x.name === objName);
      return resFile(o.animations[0].directions[0].sprites[0].image);
    } catch (e) { return null; }
  }
  const cssUrl = (f) => (f ? 'url("' + encodeURI(f).replace(/"/g, '%22') + '")' : 'none');

  // ================================================================ TRANSITIONS
  AGE._transitioning = false;
  let transitionSince = 0;
  const RS = gdjs.evtTools.runtimeScene;
  ['pushScene', 'replaceScene', 'popScene'].forEach((fn) => {
    const orig = RS[fn];
    RS[fn] = function (rs, ...args) {
      if (AGE._bypass) return orig.call(this, rs, ...args);
      if (AGE._transitioning) return;
      AGE._transitioning = true; transitionSince = now();
      buildUI(); UI.fade.style.opacity = 1; SFX.door();
      // the request must be issued during a scene step, so it is replayed from the pre-events hook
      AGE._pending = { run: () => orig.call(this, rs, ...args), at: now() + 0.26, rs };
    };
  });
  function goScene(rs, name, clear) { RS.replaceScene(rs, name, clear !== false); }

  // ================================================================ INPUT (aliases + gamepad)
  const KEY_ALIAS = { KeyA: 37, KeyD: 39, KeyW: 32, KeyS: 40, KeyK: 32, KeyL: 70 };
  const im = () => { const g = getGame(); return g && g.getInputManager(); };
  const canOpenOverlay = () => curScene && isGameplay(curScene.getName()) && !AGE._transitioning && curScene.__age && !curScene.__age.dead;
  window.addEventListener('keydown', (e) => {
    Audio.init();
    if (AGE._ending && !activeMenu) return;
    if (activeMenu) { if (menuKey(e)) { e.preventDefault(); e.stopImmediatePropagation(); } return; }
    if (e.code === 'F11') { toggleFullscreen(); e.preventDefault(); return; }
    if (e.code === 'Tab') e.preventDefault();
    const st = curScene && curScene.__age;
    if (e.code === 'Escape' && st && st.cut) { st.cut.skip = true; e.preventDefault(); e.stopImmediatePropagation(); return; }
    if ((e.code === 'Escape' || e.code === 'KeyP') && canOpenOverlay()) { pause(); e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (e.code === 'KeyM' && !e.repeat && canOpenOverlay() && !st.cut && !st.dlg) { openMap(); e.preventDefault(); e.stopImmediatePropagation(); return; }
    const a = KEY_ALIAS[e.code]; if (a && im()) im().onKeyPressed(a, 0);
  }, true);
  window.addEventListener('keyup', (e) => {
    if (activeMenu) { e.stopImmediatePropagation(); if (im()) im().clearAllPressedKeys(); return; }
    const a = KEY_ALIAS[e.code]; if (a && im()) im().onKeyReleased(a, 0);
  }, true);
  window.addEventListener('mousedown', () => Audio.init(), true);
  window.addEventListener('contextmenu', (e) => e.preventDefault());

  const pad = { prev: {} };
  function pollGamepad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = pads && Array.from(pads).find((p) => p && p.connected);
    const input = im(); if (!gp || !input) return;
    const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0, B = (i) => !!(gp.buttons[i] && gp.buttons[i].pressed);
    const st = { 37: ax < -0.4 || B(14), 39: ax > 0.4 || B(15), 38: ay < -0.6 || B(12), 40: ay > 0.6 || B(13),
      32: B(0), 13: B(0) || B(1), 69: B(2) || B(1), 9: B(3), 70: B(5) || B(7), 81: B(4) || B(6) };
    for (const k in st) {
      if (st[k] && !pad.prev[k]) { activeMenu ? padMenu(+k) : input.onKeyPressed(+k, 0); }
      if (!st[k] && pad.prev[k]) input.onKeyReleased(+k, 0);
    }
    const start = B(9), back = B(8);
    if (start && !pad.prevStart) {
      if (activeMenu && activeMenu.opts.onEsc) activeMenu.opts.onEsc();
      else if (curScene && curScene.__age && curScene.__age.cut) curScene.__age.cut.skip = true;
      else if (canOpenOverlay()) pause();
    }
    if (back && !pad.prevBack) { if (activeMenu && activeMenu.panel === UI.map) closeMap(); else if (canOpenOverlay() && !curScene.__age.cut && !curScene.__age.dlg) openMap(); }
    pad.prevStart = start; pad.prevBack = back; pad.prev = st;
  }
  function padMenu(k) {
    const codes = { 40: 'ArrowDown', 38: 'ArrowUp', 13: 'Enter', 37: 'ArrowLeft', 39: 'ArrowRight' };
    if (codes[k]) menuKey({ code: codes[k] });
  }
  setInterval(() => { if (activeMenu) pollGamepad(); }, 50);

  function toggleFullscreen() {
    try {
      const remote = require('@electron/remote');
      const w = remote.getCurrentWindow(); w.setFullScreen(!w.isFullScreen()); return;
    } catch (e) {}
    try { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen(); } catch (e) {}
  }

  // ================================================================ PAUSE + MAP
  const pct = (v) => Math.round(v * 100) + '%';
  function pause() {
    const g = getGame(); if (!g || activeMenu) return;
    g.pause(true); AGE._paused = true; Audio.applySettings(); SFX.menu();
    if (UI) UI.help.style.opacity = 0;
    const rs = curScene;
    openMenu(UI.pause, [
      { label: 'Continuar', action: resume },
      { label: 'Salvar jogo', action: () => { const ok = saveProgress(rs, curSaveScene(rs)); toast(ok ? 'Jogo salvo! Use "Continuar" na tela inicial.' : 'Não foi possível salvar.', 2.4); } },
      { label: 'Mapa (M)', action: () => { closeMenu(); g.pause(false); AGE._paused = false; openMap(); } },
      { label: 'Reiniciar fase', action: () => { resume(); const n = rs.getName(); goScene(rs, n === 'Casa' || n === 'Porão' ? 'jogo_Mara' : n, true); } },
      { label: 'Diário de missões', action: () => { closeMenu(); openDiary(() => { AGE._paused = false; pause(); }); } },
      { label: () => 'Pergaminhos de Atenas (' + codexCount() + '/' + CODEX.length + ')', action: () => { closeMenu(); openCodex(() => { AGE._paused = false; pause(); }); } },
      { label: () => 'Evolução (nível ' + E().lv + (E().pts ? ', +' + E().pts + ' pontos' : '') + ')', action: () => { closeMenu(); openEvo(() => { AGE._paused = false; pause(); }); } },
      { label: () => 'Conquistas (' + ACH.filter((x) => E().ach[x.id]).length + '/' + ACH.length + ')', action: () => { closeMenu(); openAch(() => { AGE._paused = false; pause(); }); } },
      { label: 'Controles', action: () => { closeMenu(); openControls(() => { AGE._paused = false; pause(); }); } },
      { label: () => 'Bestiário (' + bestCount() + '/' + BEST.length + ')', action: () => { closeMenu(); openBestiary(() => { AGE._paused = false; pause(); }); } },
      { label: 'Galeria de arte', action: () => { closeMenu(); openGallery(() => { AGE._paused = false; pause(); }); } },
      { label: 'Opções (som, tela, texto)', action: () => { closeMenu(); openOptions(() => { AGE._paused = false; pause(); }); } },
      { label: 'Menu principal', action: () => { resume(); goScene(rs, 'tela_inicio', true); } },
    ], { onEsc: resume });
    let info = UI.pause.querySelector('.chron');
    if (!info) { info = document.createElement('p'); info.className = 'chron'; info.style.cssText = 'font-size:max(12px,1.05vw);margin:-1vh 0 1.6vh;color:#ffd36a'; UI.pause.querySelector('h1').after(info); }
    info.innerHTML = chronicleLine(rs);
  }
  function resume() {
    closeMenu(); const g = getGame(); AGE._paused = false; Audio.applySettings();
    if (g) { g.getInputManager().clearAllPressedKeys(); g.pause(false); }
  }
  AGE.pause = pause;

  // ---- map drawing
  const VX0 = -1300, VX1 = 8400;
  const vx = (x, w, pad0) => pad0 + ((x - VX0) / (VX1 - VX0)) * (w - pad0 * 2);
  const ICON = {
    house: (x, y, s, c) => `<g transform="translate(${x},${y}) scale(${s})"><rect x="-9" y="-8" width="18" height="12" fill="${c}" stroke="#3b2610" stroke-width="1.5"/><path d="M-12 -8 L0 -17 L12 -8 Z" fill="#b5532a" stroke="#3b2610" stroke-width="1.5"/><rect x="-2" y="-3" width="4" height="7" fill="#3b2610"/></g>`,
    temple: (x, y, s, c) => `<g transform="translate(${x},${y}) scale(${s})"><path d="M-14 -9 L0 -18 L14 -9 Z" fill="${c}" stroke="#3b2610" stroke-width="1.5"/><rect x="-13" y="-9" width="26" height="3" fill="${c}" stroke="#3b2610" stroke-width="1"/>${[-10, -4, 2, 8].map((v) => `<rect x="${v}" y="-6" width="3" height="10" fill="${c}" stroke="#3b2610" stroke-width=".8"/>`).join('')}<rect x="-15" y="4" width="30" height="3" fill="${c}" stroke="#3b2610" stroke-width="1"/></g>`,
    npc: (x, y, s) => `<g transform="translate(${x},${y}) scale(${s})"><circle cx="0" cy="-12" r="4" fill="#e8b98a" stroke="#3b2610"/><rect x="-4" y="-8" width="8" height="10" fill="#c0392b" stroke="#3b2610"/></g>`,
    arena: (x, y, s, c) => `<g transform="translate(${x},${y}) scale(${s})"><ellipse cx="0" cy="0" rx="15" ry="8" fill="${c}" stroke="#3b2610" stroke-width="1.5"/><path d="M-6 -14 L6 2 M6 -14 L-6 2" stroke="#3b2610" stroke-width="2.5"/></g>`,
    stones: (x, y, s, c) => `<g transform="translate(${x},${y}) scale(${s})"><path d="M-14 4 L-10 -10 L-5 4 Z M-4 4 L1 -14 L6 4 Z M7 4 L11 -8 L15 4 Z" fill="${c}" stroke="#3b2610" stroke-width="1.3"/></g>`,
  };
  function villageStripSVG(rs, w, h, small) {
    const st = rs.__age || {}, y = h * 0.62, P = small ? 14 : 30;
    let s = `<svg viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg">`;
    s += `<line x1="${P}" y1="${y}" x2="${w - P}" y2="${y}" stroke="${small ? '#c8962e' : '#7a5524'}" stroke-width="${small ? 2 : 4}" stroke-dasharray="${small ? '4 4' : '10 6'}"/>`;
    const sc = small ? 0.75 : 1.6, col = small ? '#f2e3c0' : '#f8eed6';
    s += ICON.house(vx(2517, w, P), y, sc, col);
    s += ICON.npc(vx(2237, w, P), y, sc);
    s += ICON.temple(vx(8130, w, P), y, sc, quest(rs) ? col : '#9a8a6a');
    if (!small) {
      s += `<text x="${vx(2237, w, P) - 30}" y="${y + 34}" font-size="15" fill="#3b2610" font-family="AgeBody">Guerreiro</text>`;
      s += `<text x="${vx(2517, w, P) + 6}" y="${y + 34}" font-size="15" fill="#3b2610" font-family="AgeBody">Casa</text>`;
      s += `<text x="${vx(8130, w, P) - 50}" y="${y + 34}" font-size="15" fill="#3b2610" font-family="AgeBody">Templo de Atena</text>`;
    }
    (st.enemies || []).forEach((en) => { if (en.state !== 'dead') s += `<circle cx="${vx(cx(en.o), w, P)}" cy="${y - (small ? 2 : 4)}" r="${small ? (en.captain ? 4 : 3) : (en.captain ? 8 : 6)}" fill="#d63a2a" stroke="#000" stroke-width="1"/>`; });
    (st.apples || []).forEach((a) => { s += `<circle cx="${vx(cx(a.o), w, P)}" cy="${y - (small ? 2 : 4)}" r="${small ? 2.5 : 5}" fill="#7dd35a" stroke="#000" stroke-width="1"/>`; });
    const p = player(rs);
    if (p && rs.getName() === 'jogo_Mara') {
      const px = vx(cx(p), w, P);
      s += `<path d="M${px} ${y - (small ? 6 : 12)} l${small ? -5 : -10} ${small ? -9 : -18} h${small ? 10 : 20} z" fill="#ffd36a" stroke="#000" stroke-width="1.5"><animate attributeName="opacity" values="1;.4;1" dur="1s" repeatCount="indefinite"/></path>`;
    }
    return s + '</svg>';
  }
  function mapSVG(rs) {
    const name = rs.getName(), stage = AGE.maxStage, q = quest(rs);
    const W = 1000, H = 380;
    const nodes = [
      { id: 'vila', x: 120, y: 280, label: 'Vila de Atenas', icon: 'house', done: stage >= 1, cur: name === 'jogo_Mara' },
      { id: 'casa', x: 140, y: 110, label: 'Casa e Porão', icon: 'house', done: capa(rs) || q, cur: name === 'Casa' || name === 'Porão' },
      { id: 'templo', x: 420, y: 230, label: 'Templo de Atena', icon: 'temple', done: stage >= 2, cur: name === 'dentro_do_templo' },
      { id: 'arena', x: 660, y: 140, label: 'Arena de Ares', icon: 'arena', done: stage >= 3, cur: name === 'boss_figth' },
    ];
    const reach = { vila: true, casa: true, templo: q, arena: stage >= 1, sala: stage >= 2 };
    let s = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">`;
    s += `<path d="M30 340 C 200 300, 260 360, 400 330 S 700 360, 980 320" fill="none" stroke="#b9a070" stroke-width="2"/>`;
    s += `<path d="M120 280 L140 110" stroke="#7a5524" stroke-width="4" stroke-dasharray="8 8"/>`;
    s += `<path d="M120 280 C 250 300, 300 220, 420 230 S 560 120, 660 140" fill="none" stroke="#7a5524" stroke-width="5" stroke-dasharray="12 8"/>`;
    nodes.forEach((n) => {
      const col = !reach[n.id] ? '#a99a7a' : n.done ? '#e8c35a' : '#f8eed6';
      if (n.cur) s += `<circle cx="${n.x}" cy="${n.y - 8}" r="38" fill="none" stroke="#c8962e" stroke-width="5"><animate attributeName="r" values="32;42;32" dur="1.4s" repeatCount="indefinite"/><animate attributeName="opacity" values="1;.3;1" dur="1.4s" repeatCount="indefinite"/></circle>`;
      s += ICON[n.icon](n.x, n.y, 2.2, col);
      if (n.id === 'vila') s += ICON.house(n.x + 34, n.y + 6, 1.4, col) + ICON.house(n.x - 32, n.y + 8, 1.3, col);
      s += `<text x="${n.x}" y="${n.y + 44}" text-anchor="middle" font-size="22" fill="#3b2610" font-family="AgeBody">${n.label}</text>`;
      if (n.done) s += `<path d="M${n.x + 22} ${n.y - 40} l8 8 l16 -18" fill="none" stroke="#2f7d1f" stroke-width="6" stroke-linecap="round"/>`;
      if (!reach[n.id]) s += `<text x="${n.x}" y="${n.y - 52}" text-anchor="middle" font-size="26" fill="#7a6a4a" font-family="AgeBody">?</text>`;
      if (n.cur) s += `<text x="${n.x}" y="${n.y - 58}" text-anchor="middle" font-size="16" fill="#8a1a10" font-family="AgePixel">VOCÊ ESTÁ AQUI</text>`;
    });
    s += `<g transform="translate(940,70)"><circle r="34" fill="none" stroke="#7a5524" stroke-width="2"/><path d="M0 -30 L7 0 L0 30 L-7 0 Z" fill="#7a5524"/><text y="-38" text-anchor="middle" font-size="16" fill="#3b2610" font-family="AgePixel">N</text></g>`;
    return s + '</svg>';
  }
  function openMap() {
    const rs = curScene, g = getGame(); if (!rs || !g || activeMenu) return;
    g.pause(true); AGE._paused = true; Audio.applySettings(); SFX.paper();
    const village = ['jogo_Mara', 'Casa', 'Porão'].indexOf(rs.getName()) !== -1;
    UI.map.querySelector('.svg').innerHTML = mapSVG(rs) + (village ? '<div style="margin-top:1vh;border-top:2px dashed #7a5524;padding-top:1vh">' + villageStripSVG(rs, 1000, 120, false) + '</div>' : '');
    UI.map.querySelector('.obj').textContent = 'Objetivo: ' + objectiveFor(rs);
    openMenu(UI.map, [{ label: 'Fechar (M)', action: closeMap }], { onEsc: closeMap });
  }
  function closeMap() { SFX.paper(); resume(); }

  // ================================================================ SAVE
  function saveProgress(rs, sceneName, opts) {
    opts = opts || {};
    const name = rs.getName(), p = player(rs);
    let x = null;
    if (name === 'jogo_Mara' && p && sceneName === 'jogo_Mara' && !opts.noPos) x = Math.round(p.getX());
    if (name === 'Casa' || name === 'Porão') x = 2380; // volta para a porta da casa
    const prev = getSave() || {};
    const data = {
      v: 2, scene: sceneName, capa: capa(rs), quest: quest(rs), stage: AGE.maxStage, t: Date.now(),
      x, talked: !!AGE.flags.talked, aegis: !!AGE.flags.aegis, diff: AGE.flags.diff || 'normal', story: AGE.story, stats: AGE.stats,
      killed: (AGE.killed || []).slice(), deaths: AGE.deaths || 0,
      read: name === 'Sala_info' ? Object.keys((rs.__age && rs.__age.read) || {}).length : (prev.read || 0),
    };
    const ok = LS.set('save', data);
    if (opts.notify !== false) saveBadge(ok);
    return ok;
  }
  let badgeTimer = null;
  function saveBadge(ok) {
    buildUI();
    UI.saved.textContent = ok ? '✔ Jogo salvo' : '✖ Não foi possível salvar';
    UI.saved.classList.toggle('err', !ok);
    UI.saved.classList.add('show'); clearTimeout(badgeTimer);
    badgeTimer = setTimeout(() => UI.saved.classList.remove('show'), 1800);
  }
  AGE.save = () => curScene && saveProgress(curScene, curSaveScene(curScene));
  function curSaveScene(rs) { const n = rs.getName(); return n === 'Casa' || n === 'Porão' ? 'jogo_Mara' : n; }
  function fmtSave(sv) {
    const d = new Date(sv.t || Date.now()), z = (n) => String(n).padStart(2, '0');
    return (PLACE[sv.scene] || sv.scene) + ' — ' + z(d.getDate()) + '/' + z(d.getMonth() + 1) + ' ' + z(d.getHours()) + ':' + z(d.getMinutes());
  }
  function _unusedOldSave(rs, sceneName) {
    LS.set('save', { scene: sceneName, capa: capa(rs), quest: quest(rs), stage: AGE.maxStage, t: Date.now() });
  }
  const getSave = () => LS.get('save', null);

  // ================================================================ PARTICLES / FX
  function fxLayer(rs) { try { return rs.getLayer('').getRenderer().getRendererObject(); } catch (e) { return null; } }
  function burst(rs, x, y, o) {
    const layer = fxLayer(rs); if (!layer || typeof PIXI === 'undefined') return;
    const st = rs.__age; const n = o.n || 10;
    for (let i = 0; i < n; i++) {
      const g = new PIXI.Graphics();
      const col = Array.isArray(o.color) ? o.color[i % o.color.length] : o.color;
      const s = rand(o.size ? o.size * 0.6 : 4, o.size || 9);
      g.beginFill(col, 1); g.drawRect(-s / 2, -s / 2, s, s); g.endFill();
      g.x = x; g.y = y; g.zIndex = 13; layer.addChild(g);
      const a = o.angle !== undefined ? o.angle + rand(-o.spread, o.spread) : rand(0, Math.PI * 2);
      const sp = rand(o.speed * 0.4, o.speed);
      st.parts.push({ g, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0, max: rand(o.life * 0.6, o.life), grav: o.grav || 0 });
    }
  }
  function updateParticles(rs, dt) {
    const st = rs.__age; if (!st.parts.length) return;
    for (let i = st.parts.length - 1; i >= 0; i--) {
      const p = st.parts[i]; p.life += dt;
      p.vy += p.grav * dt; p.g.x += p.vx * dt; p.g.y += p.vy * dt; p.g.alpha = 1 - p.life / p.max;
      if (p.life >= p.max) { p.g.destroy(); st.parts.splice(i, 1); }
    }
  }
  function shake(rs, amp, dur) { const st = rs.__age; if (amp >= st.shakeAmp * (st.shakeT > 0 ? 1 : 0)) { st.shakeAmp = amp; st.shakeT = dur; st.shakeDur = dur; } }
  function hitstop(rs, secs) { rs.__age.hitstop = Math.max(rs.__age.hitstop, secs); }
  function sceneRoot(rs) { try { return rs.getRenderer().getRendererObject(); } catch (e) { return null; } }

  // ================================================================ CAMERA BOUNDS
  const BOUNDS = {
    jogo_Mara: [-1275, 9207], Casa: [-72, 2417], 'Porão': [-13, 2014], dentro_do_templo: [2, 4800],
    boss_figth: [0, 2034], Sala_info: [-1400, 12000],
  };
  const PLAYER_BOUNDS = { boss_figth: [8, 2030], dentro_do_templo: [10, 99999] };

  // ================================================================ CUTSCENES
  // steps: {wait}, {cam: x|'player', dur}, {say, dur}, {title, sub, dur}, {item}, {fn}, {until: () => bool}
  function cinema(on) { buildUI(); UI.root.classList.toggle('age-cine', !!on); if (on) UI.help.style.opacity = 0; if (!on) { UI.cap.classList.remove('show'); UI.card.classList.remove('show'); } }
  function cutscene(rs, steps, onDone) {
    const st = rs.__age; if (st.cut) return;
    st.cut = { steps, i: -1, t: 0, camX: null, onDone };
    cinema(true); nextStep(rs);
  }
  function nextStep(rs) {
    const st = rs.__age, c = st.cut; if (!c) return;
    c.i++; c.t = 0;
    UI.cap.classList.remove('show'); UI.card.classList.remove('show'); UI.item.classList.remove('show');
    if (c.i >= c.steps.length) return endCut(rs);
    const s = c.steps[c.i];
    if (s.fn) { s.fn(); return nextStep(rs); }
    if (s.cam !== undefined) {
      const layer = rs.getLayer('');
      c.from = c.camX !== null ? c.camX : layer.getCameraX();
      c.to = s.cam === 'player' ? (player(rs) ? cx(player(rs)) : c.from) : s.cam;
      if (!s.dur) { c.camX = c.to; return nextStep(rs); }
    }
    c.typedFull = false; c.fullAt = undefined; c.sayAt = 0;
    if (s.say) { UI.cap.textContent = ''; void UI.cap.offsetWidth; UI.cap.classList.add('show'); }
    if (s.title) { UI.card.querySelector('.big').textContent = s.title; UI.card.querySelector('.big').classList.toggle('long', s.title.length > 9); UI.card.querySelector('.sub').textContent = s.sub || ''; void UI.card.offsetWidth; UI.card.classList.add('show'); SFX.whoosh(); }
    if (s.item) { UI.item.classList.add('show'); SFX.itemGet(); }
  }
  function updateCut(rs, dt, input) {
    const st = rs.__age, c = st.cut; if (!c) return;
    if (c.skip) { // run remaining state changes, then finish
      for (let i = c.i + 1; i < c.steps.length; i++) if (c.steps[i].fn) c.steps[i].fn();
      c.i = c.steps.length; return endCut(rs);
    }
    c.t += dt;
    const s = c.steps[c.i]; if (!s) return;
    let adv = c.t > 0.35 && (input.wasKeyJustPressed(13) || input.wasKeyJustPressed(32) || input.wasKeyJustPressed(69));
    // legendas aparecem letra por letra; o primeiro Enter só completa o texto
    if (s.say) {
      const full = s.say.length, n = Math.min(full, Math.floor((c.t - (c.sayAt || 0)) * 24));
      if (!c.typedFull) { UI.cap.textContent = s.say.slice(0, Math.max(0, n)); if (n >= full) { c.typedFull = true; c.fullAt = c.t; } else if (adv) { c.typedFull = true; c.fullAt = c.t; UI.cap.textContent = s.say; adv = false; } }
    }
    const readT = s.say ? (c.fullAt !== undefined ? c.fullAt : 99) + 1.4 + s.say.length * 0.03 : 0;
    if (s.cam !== undefined) {
      const k = ease(Math.min(1, c.t / s.dur));
      c.camX = c.from + (c.to - c.from) * k;
      if (c.t >= s.dur && !s.say) nextStep(rs);
      else if ((c.t >= Math.max(s.dur, s.say ? s.hold || 2.8 : 0) && (!s.say || c.t >= readT)) || (s.say && adv && c.typedFull && c.t >= s.dur)) nextStep(rs);
    } else if (s.wait !== undefined) { if (c.t >= s.wait) nextStep(rs); }
    else if (s.say) { if ((c.t >= (s.dur || 3) && c.t >= readT) || (adv && c.typedFull)) nextStep(rs); }
    else if (s.title || s.item) { if (c.t >= (s.dur || 3) || adv) nextStep(rs); }
    else if (s.until) { if (s.until()) nextStep(rs); }
  }
  function endCut(rs) {
    const st = rs.__age, c = st.cut; if (!c) return;
    st.cut = null; cinema(false); UI.item.classList.remove('show');
    st.camRelease = c.camX !== null ? { x: c.camX, t: 0 } : null; // blend back to the normal camera
    if (c.onDone) c.onDone();
  }

  // ================================================================ DIALOGUE
  const NPC_NAME = 'Leandros, guerreiro de Atenas';
  function startDialogue(rs, lines, onDone) {
    const st = rs.__age; if (st.dlg) return;
    buildUI();
    const npcImg = objImage('jogo_Mara', 'guerreiro'), heroImg = objImage(null, 'cabeca_guerreiro');
    st.dlg = { lines, i: 0, shown: 0, onDone, npcImg, heroImg };
    showLine(st.dlg); UI.dlg.classList.add('show');
  }
  function showLine(d) {
    const L = d.lines[d.i], hero = L.who === 'hero';
    UI.dlg.classList.toggle('hero', hero);
    const pt = UI.dlg.querySelector('.pt');
    pt.style.backgroundImage = L.img ? cssUrl(L.img) : cssUrl(hero ? d.heroImg : d.npcImg);
    const npcPt = L.img && String(L.img).indexOf('age-npc-') >= 0;
    pt.style.backgroundSize = npcPt ? '240%' : L.img ? '80%' : hero ? 'contain' : '210%';
    pt.style.backgroundPosition = npcPt ? '50% 29%' : L.img ? 'center' : hero ? 'center' : '45% 4%';
    pt.style.imageRendering = 'pixelated';
    pt.style.backgroundColor = L.img === OWL_SVG ? '#1d2a4a' : '';
    UI.dlg.querySelector('.nm').textContent = L.name || (hero ? HERO : NPC_NAME);
    d.shown = 0; d.full = false; UI.dlg.querySelector('.tx').textContent = ''; UI.dlg.querySelector('.nx').classList.remove('on');
    if (L.fn) L.fn();
  }
  function updateDialogue(rs, dt, input) {
    const st = rs.__age, d = st.dlg; if (!d) return;
    const L = d.lines[d.i], txt = L.text;
    if (!d.full) {
      const before = Math.floor(d.shown);
      d.shown += dt * 20; // mais lento: ~20 letras por segundo
      const n = Math.min(txt.length, Math.floor(d.shown));
      if (n > before && n % 2 === 0) SFX.blip(L.who !== 'hero');
      UI.dlg.querySelector('.tx').textContent = txt.slice(0, n);
      if (n >= txt.length) { d.full = true; UI.dlg.querySelector('.nx').classList.add('on'); }
    }
    const adv = input.wasKeyJustPressed(13) || input.wasKeyJustPressed(32) || input.wasKeyJustPressed(69);
    if (!adv) return;
    if (!d.full) { d.shown = txt.length; d.full = true; UI.dlg.querySelector('.tx').textContent = txt; UI.dlg.querySelector('.nx').classList.add('on'); return; }
    d.i++;
    if (d.i >= d.lines.length) { UI.dlg.classList.remove('show'); st.dlg = null; if (d.onDone) d.onDone(); return; }
    showLine(d); SFX.menu();
  }

  // ================================================================ PROMPTS (replace the in-world "[E] ..." texts)
  const PROMPTS = {
    jogo_Mara: { NewText: 'Falar', entrar: 'Entrar na casa', entrartemplo: (rs) => (quest(rs) ? 'Entrar no templo' : 'Templo (fechado)') },
    Casa: { NewText: 'Sair', descida: 'Descer ao porão' },
    'Porão': { NewText: 'Subir', pegar_capa_txt: 'Pegar o capacete' },
    boss_figth: { portal: 'Entrar no portal' },
  };
  function worldToScreen(rs, x, y) {
    const g = getGame(), layer = rs.getLayer(''), canvas = g.getRenderer().getCanvas();
    if (!canvas) return [0, 0];
    const r = canvas.getBoundingClientRect(), gw = g.getGameResolutionWidth(), gh = g.getGameResolutionHeight(), z = layer.getCameraZoom();
    const sx = (x - layer.getCameraX()) * z + gw / 2, sy = (y - layer.getCameraY()) * z + gh / 2;
    return [r.left + (sx * r.width) / gw, r.top + (sy * r.height) / gh];
  }
  function updatePrompts(rs) {
    const st = rs.__age, defs = PROMPTS[rs.getName()] || {};
    let label = null;
    for (const name in defs) {
      rs.getObjects(name).forEach((o) => { if (o.isVisible()) { o.hide(true); if (!label) label = typeof defs[name] === 'function' ? defs[name](rs) : defs[name]; } });
    }
    if (st.extraPrompt) label = st.extraPrompt;
    const p = player(rs);
    if (!label || !p || st.cut || st.dlg || st.dead) { UI.prompt.classList.remove('show'); return; }
    const pos = worldToScreen(rs, cx(p), p.getY() - 10);
    UI.prompt.innerHTML = '<span class="age-key">' + (touchUIOn() ? 'OK' : 'E') + '</span>' + esc(label);
    UI.prompt.style.left = pos[0] + 'px'; UI.prompt.style.top = pos[1] + 'px';
    UI.prompt.classList.add('show');
  }

  // ================================================================ SCENE ENTER
  function onEnter(rs, firstTime) {
    curScene = rs; game = rs.getGame();
    const name = rs.getName();
    if (name !== 'Sala_info') AGE._ending = false;
    if (name !== 'tela_inicio') titleControlsButton(false);
    if (typeof memHud === 'function') memHud('');
    buildUI(); dusk(false); placeMeter(false); stagePanel(''); bossBar(''); vignette(null);
    AGE._transitioning = false;
    UI.fade.style.opacity = 0;
    hint(''); cinema(false); UI.dlg.classList.remove('show'); UI.plaque.classList.remove('show'); UI.prompt.classList.remove('show');
    UI.lowhp.style.opacity = 0;
    if (activeMenu && (activeMenu.panel === UI.end || activeMenu.panel === UI.death)) closeMenu();
    document.body.style.cursor = isGameplay(name) ? 'none' : 'default';
    if (Audio.ctx) { Music.play(SCENE_TRACK[name] || null); Amb.play(name); Audio.setSpace(name); }
    if (STAGE[name] !== undefined) AGE.maxStage = Math.max(AGE.maxStage, STAGE[name]);
    if (typeof PIXI !== 'undefined') { if (!arrowTex) arrowTex = tex('age-flecha.png'); if (!bowTex) bowTex = tex('age-arco.png'); }
    if (!firstTime) return; // resumed from a popped scene: keep its state

    const p = player(rs);
    if (p) {
      const hb = p.getBehavior('Health');
      try { hb.SetCooldownDuration(D().cd, null); } catch (e) {}
      rs.__age.lastHP = hb.Health(null);
      if (!hb.__ageWrapped) {
        const origHit = hb.Hit;
        hb.Hit = function (dmg, a, b, ctx) { if (shieldBlocks(rs)) return; if (dmg > 0 && evoAbsorb(rs)) return; if (dmg > 0 && arenaGuard(rs, dmg, this)) return; return origHit.call(this, dmg, a, b, ctx); };
        hb.__ageWrapped = true;
      }
      syncGuardMax(); rs.__age.guard = GUARD_MAX;
    }
    if (name === 'tela_inicio') { setupTitle(rs); Audio.init(); Music.play('title'); Amb.play(name); }
    if (name === 'morte') setupDeath(rs);
    if (name === 'jogo_Mara') {
      setupVillage(rs);
      saveProgress(rs, 'jogo_Mara');
      if (AGE.flags.intro) { AGE.flags.intro = false; introCutscene(rs); } else showHelpOnce();
    }
    if (name === 'dentro_do_templo') saveProgress(rs, 'dentro_do_templo', { notify: false });
    if (name === 'dentro_do_templo') templeStory(rs);
    if (name === 'boss_figth') { saveProgress(rs, 'boss_figth'); setupBoss(rs); cutscene(rs, [{ wait: 0.3 }, chapterCard('IV', 'O Deus da Guerra')]); }
    if (name === 'Sala_info') {
      saveProgress(rs, 'Sala_info'); rs.__age.read = {}; (AGE.story.read || []).forEach((k) => { rs.__age.read[k] = true; });
      if (!AGE.story.salaIntro) {
        AGE.story.salaIntro = true;
        cutscene(rs, [{ wait: 0.3 }, chapterCard('V', 'A Memória de Atenas'), { say: 'Atena levou ' + HERO + ' ao Salão da Memória, onde a história da cidade está gravada em pedra.', dur: 3.6 }]
          .concat(salaIntroLines()).concat([{ title: 'SALÃO DA MEMÓRIA', sub: 'LEIA AS PEDRAS E ENTRE NOS 6 PORTAIS', dur: 2.6 }]));
      } else if (memCount() >= memTotal() && !AGE.story.memAll) {
        AGE.story.memAll = true;
        cutscene(rs, [{ wait: 0.5 }, { say: 'ATENA: "Maratona, Salamina, o Partenon, o teatro, a Assembleia, o porto... Agora você entende Atenas, ' + HERO + '."', dur: 4.4 },
          { say: 'ATENA: "Sócrates espera por você perto do fim do salão. Mostre a ele o que aprendeu."', dur: 3.6 },
          { say: 'ATENA: "Coragem, inteligência e um povo que decide junto. Essa é a verdadeira Égide. Siga até o fim do salão."', dur: 4.4 }]);
      }
      if (typeof AGE.restoreSalaX === 'number') { const rx = AGE.restoreSalaX; AGE.restoreSalaX = null; const pl = player(rs); if (pl) pl.setX(rx); }
    }
  }
  function showHelpOnce() {
    if (LS.get('helpShown12', false)) return;
    UI.help.innerHTML = '<b>SETAS/A D</b> mover &nbsp; <b>ESPAÇO</b> pular &nbsp; <b>E</b> atacar/falar &nbsp; <b>M</b> mapa &nbsp; <b>ESC</b> pausa';
    UI.help.style.opacity = 1; setTimeout(() => { UI.help.style.opacity = 0; }, 9000); LS.set('helpShown12', true);
  }

  // ================================================================ TITLE
  function setupTitle(rs) {
    const st = rs.__age;
    const bg0 = rs.getObjects('NewSprite')[0], tx0 = rs.getObjects('NewText2')[0];
    if (!bg0 || !tx0) return;
    const save = getSave();
    const buttons = [];
    const mk = (bg, tx, label, action) => {
      try { tx.setWrapping(false); } catch (e) {}
      tx.setText(label); tx.setCharacterSize(label.length > 6 ? 84 : 110);
      buttons.push({ bg, tx, action });
    };
    if (save && save.scene) {
      mk(bg0, tx0, 'Continuar', () => continueGame(rs, save));
      const bg1 = rs.createObject('NewSprite'), tx1 = rs.createObject('NewText2');
      bg1.setPosition(bg0.getX(), bg0.getY() + bg0.getHeight() + 34); bg1.setZOrder(bg0.getZOrder());
      bg1.setWidth(bg0.getWidth()); bg1.setHeight(bg0.getHeight() * 0.72); tx1.setZOrder(tx0.getZOrder());
      mk(bg1, tx1, 'Novo jogo', () => newGame(rs));
      buttons[1].tx.setCharacterSize(78);
    } else {
      mk(bg0, tx0, 'Jogar', () => newGame(rs));
    }
    st.title = { buttons, sel: 0, used: false };
    titleControlsButton(true);
    const touch = AGE.isTouch;
    if (buttons.length > 1) hint('Salvo: ' + fmtSave(save) + (touch ? '' : '   •   ENTER confirma'));
    else hint(touch ? 'Toque em Jogar para começar' : 'Aperte ENTER para começar   •   C: controles');
  }
  function updateTitle(rs) {
    const t = rs.__age.title; if (!t || t.used) return;
    const input = rs.getGame().getInputManager();
    const pos = rs.getLayer('').convertCoords(input.getCursorX(), input.getCursorY());
    let hover = -1;
    t.buttons.forEach((b, i) => {
      const a = b.bg.getAABB();
      if (pos[0] >= a.min[0] && pos[0] <= a.max[0] && pos[1] >= a.min[1] && pos[1] <= a.max[1]) hover = i;
    });
    if (input.getCursorX() !== t.lastCx || input.getCursorY() !== t.lastCy) { if (t.lastCx !== undefined) t.moved = true; t.lastCx = input.getCursorX(); t.lastCy = input.getCursorY(); }
    if (hover >= 0 && hover !== t.sel && t.moved) { t.sel = hover; SFX.menu(); }
    const kp = (c) => input.wasKeyJustPressed(c);
    if (kp(40) || kp(38)) { t.sel = (t.sel + 1) % t.buttons.length; SFX.menu(); }
    t.buttons.forEach((b, i) => {
      const on = i === t.sel;
      b.bg.setColor(on ? '77;47;22' : '255;255;255');
      b.tx.setColor(on ? '255;255;255' : '100;59;24');
      const s = on ? 1 + Math.sin(now() * 5) * 0.015 : 1; b.tx.setScale(s);
      b.tx.setX(b.bg.getX() + (b.bg.getWidth() - b.tx.getWidth()) / 2);
      b.tx.setY(b.bg.getY() + (b.bg.getHeight() - b.tx.getHeight()) / 2);
    });
    const click = input.isMouseButtonReleased(0) && hover >= 0;
    if (click) t.sel = hover;
    if (click || kp(13) || kp(32)) { t.used = true; Audio.init(); SFX.select(); t.buttons[t.sel].action(); }
  }
  function newGame(rs) { chooseDifficulty(rs); }
  function startNew(rs, diff) {
    gv(rs, 0).setBoolean(false); gv(rs, 1).setBoolean(false);
    AGE.flags = { talked: false, intro: true }; AGE.maxStage = 0; AGE.deaths = 0; AGE.killed = []; AGE.restoreX = null;
    AGE.stats = { t: 0, kills: 0, arrows: 0, blocks: 0, coins: [] };
    AGE.flags.diff = diff || 'normal'; AGE.story = {};
    LS.del('save');
    goScene(rs, 'jogo_Mara', true);
  }
  function continueGame(rs, save) {
    gv(rs, 0).setBoolean(!!save.capa); gv(rs, 1).setBoolean(!!save.quest);
    AGE.flags = { talked: save.talked !== false, intro: false, aegis: !!save.aegis, diff: save.diff || 'normal' };
    AGE.story = Object.assign({}, save.story || {});
    if (save.quest && save.scene !== 'jogo_Mara') AGE.story.night = true;
    AGE.stats = Object.assign({ t: 0, kills: 0, arrows: 0, blocks: 0, coins: [] }, save.stats || {}); AGE.stats.coins = (AGE.stats.coins || []).slice(); AGE.maxStage = save.stage || STAGE[save.scene] || 0;
    AGE.killed = (save.killed || []).slice(); AGE.deaths = save.deaths || 0;
    AGE.restoreX = save.scene === 'jogo_Mara' && typeof save.x === 'number' ? save.x : null;
    goScene(rs, save.scene, true);
  }

  // ================================================================ DEATH SCREEN
  const TIPS = [
    'Os soldados espartanos piscam antes de atacar: recue nessa hora!',
    'Capitães espartanos (os maiores) não param o golpe quando apanham.',
    'Use o arco (F) para acertar de longe. Capitães podem bloquear flechas com o escudo.',
    'Saia das colunas vermelhas: é ali que as flechas vão cair.',
    'Quando a área vermelha piscar perto de Ares, afaste-se ou pule para a plataforma.',
    'Maçãs recuperam 3 corações.',
    'Depois de levar dano você fica invencível por um instante.',
    'Curiosidade: os hoplitas lutavam em formação de falange, escudo com escudo.',
    'Curiosidade: Ares era o deus da guerra; Atena, a deusa da estratégia.',
  ];
  function setupDeath(rs) {
    AGE.deaths++;
    const t = rs.getObjects('NewText2')[0]; if (t) t.hide(true);
    const big = rs.getObjects('NewText')[0];
    if (big) { big.setX((1920 - big.getWidth()) / 2); big.setY(170); big.setOpacity(0); }
    rs.__age.deathT = now();
    setTimeout(() => {
      if (curScene !== rs) return;
      UI.death.querySelector('.where').textContent = 'Você caiu em batalha — ' + (PLACE[AGE.lastScene] || 'Atenas') + '   •   tentativa ' + AGE.deaths;
      UI.death.querySelector('.tip').innerHTML = '<b>DICA</b>' + esc(deathTip(AGE.lastScene));
      openMenu(UI.death, [
        { label: 'Tentar de novo', action: () => { closeMenu(); goScene(rs, AGE.lastScene || 'jogo_Mara', true); } },
        { label: 'Menu principal', action: () => { closeMenu(); goScene(rs, 'tela_inicio', true); } },
      ], { onEsc: () => { closeMenu(); goScene(rs, 'tela_inicio', true); } });
      document.body.style.cursor = 'default';
    }, 900);
  }
  function updateDeath(rs) {
    const big = rs.getObjects('NewText')[0], k = clamp((now() - rs.__age.deathT) / 1.2, 0, 1);
    if (big) { big.setOpacity(255 * k); big.setY(170 + (1 - k) * 40 + Math.sin(now() * 2) * 4); }
  }

  // ================================================================ PLAYER (all gameplay scenes)
  function setLock(rs, on) {
    const st = rs.__age, p = player(rs); if (!p) return;
    const pf = p.getBehavior('PlatformerObject');
    if (on && !st.locked) { st.locked = true; pf.ignoreDefaultControls(true); }
    else if (!on && st.locked) { st.locked = false; if (!st.dead) pf.ignoreDefaultControls(false); }
  }
  function updatePlayer(rs, dt) {
    const p = player(rs); if (!p) return;
    const st = rs.__age, name = rs.getName();
    const pf = p.getBehavior('PlatformerObject'), hb = p.getBehavior('Health');
    const jumping = pf.isJumping(), onFloor = pf.isOnFloor();
    if (jumping && !st.wasJumping) SFX.jump();
    if (onFloor && st.wasInAir && st.airTime > 0.25) { SFX.land(); burst(rs, cx(p), p.getAABB().max[1] - 4, { n: 6, color: [0xc9b48a, 0xa89068], speed: 140, life: 0.35, angle: -Math.PI / 2, spread: 1.3, grav: 500, size: 7 }); }
    st.airTime = onFloor ? 0 : st.airTime + dt;
    st.wasInAir = !onFloor; st.wasJumping = jumping;
    const stone = name !== 'jogo_Mara';
    if (onFloor && pf.isMovingEvenALittle()) { st.stepT -= dt; if (st.stepT <= 0) { SFX.step(stone); st.stepT = 0.27; } } else st.stepT = 0.05;
    let atk = false; try { atk = p.getVariables().get('ataque').getAsBoolean(); } catch (e) {}
    if (atk && !st.wasAtk) SFX.swing();
    st.wasAtk = atk;
    let hp = hb.Health(null);
    if (hp < 0) { try { hb.SetHealth(0, null); } catch (e) {} hp = 0; }
    if (hp < st.lastHP && !st.dead) {
      SFX.hurt(); hurtFlash(); shake(rs, 16, 0.3); hitstop(rs, 0.07);
      burst(rs, cx(p), p.getY() + p.getHeight() * 0.4, { n: 12, color: [0xd01010, 0xff4040, 0x8a0000], speed: 320, life: 0.45, grav: 700, size: 8 });
      const src = st.lastDamageX !== undefined ? st.lastDamageX : (p.isFlippedX() ? cx(p) - 1 : cx(p) + 1);
      st.knock = { vx: cx(p) < src ? -520 : 520, t: 0.16 };
      st.lastDamageX = undefined;
    } else if (hp > st.lastHP) {
      burst(rs, cx(p), p.getY() + p.getHeight() * 0.5, { n: 14, color: [0x7dff7d, 0xffffff, 0xffe066], speed: 200, life: 0.7, grav: -150, size: 7 });
    }
    st.lastHP = hp;
    // low health warning
    const low = hp > 0 && hp <= 2 && !st.dead && name !== 'Casa' && name !== 'Porão';
    UI.lowhp.style.opacity = low ? 1 : 0;
    if (low) { st.beatT = (st.beatT || 0) - dt; if (st.beatT <= 0) { SFX.heartbeat(); st.beatT = 0.9; } }
    if (st.knock && st.knock.t > 0) { st.knock.t -= dt; p.setX(p.getX() + st.knock.vx * dt); st.knock.vx *= 0.86; }
    let cd = false; try { cd = hb.IsDamageCooldownActive(null); } catch (e) {}
    p.setOpacity(cd && !st.dead ? (Math.floor(now() * 14) % 2 ? 90 : 255) : 255);
    const pb = PLAYER_BOUNDS[name];
    if (pb) { if (p.getX() < pb[0]) p.setX(pb[0]); if (p.getX() + p.getWidth() > pb[1]) p.setX(pb[1] - p.getWidth()); }
    // death
    if (!st.dead && hb.IsDead(null) && name !== 'Casa' && name !== 'Porão') {
      st.dead = true; st.deadT = now();
      pf.ignoreDefaultControls(true); pf.setMaxSpeed(0); pf.setJumpSpeed(0);
      try { p.getBehavior('Animation').setAnimationName('Morte'); } catch (e) {}
      SFX.death(); Music.play(null); rs.getTimeManager().setTimeScale(0.4); shake(rs, 10, 0.4);
      UI.dlg.classList.remove('show'); st.dlg = null; if (st.cut) { st.cut = null; cinema(false); }
      try { const CMF = PIXI.ColorMatrixFilter || (PIXI.filters && PIXI.filters.ColorMatrixFilter); const f = new CMF(); f.desaturate(); const root = sceneRoot(rs); if (root) root.filters = [f]; st.grey = f; } catch (e) {}
      UI.hurt.style.transition = 'opacity 1.2s'; UI.hurt.style.opacity = 1;
      AGE.lastScene = name;
    }
    if (st.dead && now() - st.deadT > 1.6 && !st.deathGo) {
      st.deathGo = true; rs.getTimeManager().setTimeScale(1); UI.hurt.style.opacity = 0; goScene(rs, 'morte', true);
    }
  }
  function damagePlayer(rs, amount, fromX, kind) {
    const p = player(rs); if (!p || rs.__age.dead) return false;
    const hb = p.getBehavior('Health');
    let cd = false; try { cd = hb.IsDamageCooldownActive(null); } catch (e) {}
    if (cd) return false;
    rs.__age.lastDamageX = fromX; rs.__age.lastDamageKind = kind || 'melee';
    hb.Hit(amount, false, false, null);
    return true;
  }

  // ================================================================ BOW
  let arrowTex = null, bowTex = null;
  function tex(file) {
    // na versão web, as texturas do enhancement ficam separadas das do GDevelop (que agora são liberadas ao trocar de cena)
    try { const u = file && /^https?:$/.test(location.protocol) && !/^data:/.test(file) ? file + (file.indexOf('?') < 0 ? '?age' : '&age') : file;
      const t = PIXI.Texture.from(u); t.baseTexture.scaleMode = PIXI.SCALE_MODES.NEAREST; return t; } catch (e) { return null; }
  }
  function updateBow(rs, dt, input) {
    const st = rs.__age, p = player(rs), name = rs.getName();
    const usable = hasBow(rs) && p && isGameplay(name) && name !== 'Casa' && name !== 'Porão' && name !== 'Sala_info';
    UI.bow.style.opacity = usable && !st.cut ? 1 : 0;
    st.bowCd = Math.max(0, (st.bowCd || 0) - dt);
    UI.bowBar.style.width = (100 * (1 - st.bowCd / 0.65)) + '%';
    if (usable && !st.cut && !st.dlg && !st.dead && !st.locked && !st.shield && !st.draw && input.wasKeyJustPressed(70) && st.bowCd <= 0) startDraw(rs, p);
    updateDraw(rs, dt);
    updateShield(rs, dt, input);
    // flying arrows
    if (!st.arrows) return;
    for (let i = st.arrows.length - 1; i >= 0; i--) {
      const a = st.arrows[i];
      a.life += dt;
      if (a.dead) { a.vy += 1400 * dt; a.s.x += a.vx * dt; a.s.y += a.vy * dt; a.s.rotation += 8 * dt * Math.sign(a.vx); a.s.alpha -= dt * 1.5; if (a.s.alpha <= 0) { a.s.destroy(); st.arrows.splice(i, 1); } continue; }
      a.s.x += a.vx * dt; if (a.vy) a.s.y += a.vy * dt;
      if (a.life > (MEM[name] ? 1.6 : 0.9)) { a.s.alpha -= dt * 4; if (a.s.alpha <= 0) { a.s.destroy(); st.arrows.splice(i, 1); } continue; }
      const box = { min: [a.s.x - 20, a.s.y - 8], max: [a.s.x + 20, a.s.y + 8] };
      if (name === 'jogo_Mara' || MEM[name]) {
        if (MEM[name] && memArrowHit(rs, a, box)) { a.s.destroy(); st.arrows.splice(i, 1); continue; }
        for (const en of st.enemies || []) {
          if (en.state === 'dead' || !overlap(box, en.o.getAABB())) continue;
          en.aggro = true;
          const facing = (en.dir > 0) !== (a.vx > 0); // enemy faces the arrow
          if (en.captain && facing && en.state !== 'windup' && Math.random() < 0.45) { SFX.clang(); deflect(rs, a); toast('O capitão bloqueou com o escudo!', 1.2); }
          else { en.o.getBehavior('Health').Hit(1, false, false, null); SFX.arrowHit(); a.s.destroy(); st.arrows.splice(i, 1); }
          break;
        }
      } else if (name === 'boss_figth') {
        const ares = rs.getObjects('ares')[0], B = st.boss;
        if (ares && ares.isVisible() && ares.getBehavior('Health').Health(null) > 0 && overlap(box, ares.getAABB())) {
          if (B && (B.state === 'idle' || B.state === 'wait') && Math.random() < 0.35) { SFX.clang(); deflect(rs, a); }
          else {
            ares.getBehavior('Health').Hit(1, false, false, null); SFX.arrowHit();
            ares.setColor('247;5;5'); st.aresFlash = 0.25;
            a.s.destroy(); st.arrows.splice(i, 1);
          }
        }
      }
    }
  }
  function deflect(rs, a) { a.dead = true; a.vx = -a.vx * 0.35; a.vy = -500; burst(rs, a.s.x, a.s.y, { n: 6, color: [0xffffff, 0xffd36a], speed: 260, life: 0.25, size: 5 }); }
  // ---- animação do arco: puxar a corda (0,3 s), soltar (corda vibra) e guardar
  const DRAW_T = 0.3, REL_T = 0.3;
  function drawBowShape(g, pull, vib, withArrow) {
    g.clear();
    const tipX = -12, tipY = 50;
    // braços do arco (madeira escura + brilho)
    g.lineStyle(12, 0x1e0f04, 1); g.moveTo(tipX, -tipY); g.quadraticCurveTo(34, 0, tipX, tipY);
    g.lineStyle(7, 0x7a4416, 1); g.moveTo(tipX, -tipY); g.quadraticCurveTo(34, 0, tipX, tipY);
    g.lineStyle(3, 0xc98b45, 1); g.moveTo(tipX + 3, -tipY + 6); g.quadraticCurveTo(24, -22, 9, -4);
    // pontas douradas e empunhadura
    g.lineStyle(0); g.beginFill(0xffd36a); g.drawRect(tipX - 5, -tipY - 5, 9, 9); g.drawRect(tipX - 5, tipY - 4, 9, 9); g.endFill();
    g.beginFill(0x8a1a1a); g.drawRect(5, -10, 10, 20); g.endFill();
    // corda
    const nx = tipX - pull + vib;
    g.lineStyle(3, 0xfff6e0, 1); g.moveTo(tipX, -tipY); g.lineTo(nx, 0); g.lineTo(tipX, tipY);
    if (withArrow) {
      g.lineStyle(6, 0x1e0f04, 1); g.moveTo(nx, 0); g.lineTo(nx + 78, 0);
      g.lineStyle(3, 0xb07a3a, 1); g.moveTo(nx, 0); g.lineTo(nx + 78, 0);
      g.lineStyle(0); g.beginFill(0xd8d8d8); g.moveTo(nx + 90, 0); g.lineTo(nx + 76, -7); g.lineTo(nx + 76, 7); g.closePath(); g.endFill();
      g.beginFill(0xc0392b); g.moveTo(nx - 2, 0); g.lineTo(nx + 12, -7); g.lineTo(nx + 16, -7); g.lineTo(nx + 6, 0); g.lineTo(nx + 16, 7); g.lineTo(nx + 12, 7); g.closePath(); g.endFill();
    }
  }
  function startDraw(rs, p) {
    const st = rs.__age, layer = fxLayer(rs); if (!layer || typeof PIXI === 'undefined') return;
    const g = new PIXI.Graphics(); g.zIndex = 12; layer.addChild(g);
    const pf = p.getBehavior('PlatformerObject');
    st.draw = { g, t: 0, phase: 'draw', dir: p.isFlippedX() ? -1 : 1, lockedHere: !st.locked };
    if (st.draw.lockedHere) pf.ignoreDefaultControls(true);
    SFX.bowDraw();
    updateDraw(rs, 0);
  }
  function endDraw(rs) {
    const st = rs.__age, d = st.draw; if (!d) return;
    try { d.g.destroy(); } catch (e) {}
    const p = player(rs);
    if (d.lockedHere && p && !st.locked && !st.dead && !st.shield) p.getBehavior('PlatformerObject').ignoreDefaultControls(false);
    st.draw = null;
  }
  function updateDraw(rs, dt) {
    const st = rs.__age, d = st.draw; if (!d) return;
    const p = player(rs);
    if (!p || st.dead || st.cut || st.dlg) return endDraw(rs);
    if (st.knock && st.knock.t > 0 && d.phase === 'draw') return endDraw(rs); // levou dano: perde o tiro
    d.t += dt;
    d.dir = p.isFlippedX() ? -1 : 1;
    const hx = cx(p) + d.dir * 58, hy = p.getY() + p.getHeight() * 0.42;
    d.g.x = hx; d.g.y = hy; d.g.scale.set(d.dir * 1.25, 1.25);
    if (d.phase === 'draw') {
      const k = Math.min(1, d.t / DRAW_T), pull = 30 * (1 - Math.pow(1 - k, 3));
      d.g.alpha = Math.min(1, d.t / 0.08);
      d.g.rotation = d.dir * -0.04 * k;
      drawBowShape(d.g, pull, 0, true);
      if (d.t >= DRAW_T) { d.phase = 'rel'; d.t = 0; fireArrow(rs, p, hx + d.dir * 90, hy, d.dir); }
    } else {
      const k = d.t / REL_T, decay = Math.max(0, 1 - k);
      const vib = Math.sin(d.t * 70) * 9 * decay;
      d.g.x = hx - d.dir * 10 * decay * decay; // recuo
      d.g.rotation = d.dir * 0.08 * decay;
      drawBowShape(d.g, 0, vib, false);
      d.g.alpha = k > 0.55 ? Math.max(0, 1 - (k - 0.55) / 0.45) : 1;
      if (d.t >= REL_T) endDraw(rs);
    }
  }
  function fireArrow(rs, p, x, y, dir) {
    const st = rs.__age, layer = fxLayer(rs); if (!layer) return;
    if (!arrowTex) arrowTex = tex('age-flecha.png');
    const s = new PIXI.Sprite(arrowTex); s.anchor.set(0.5); s.scale.set(3.2 * dir, 3.2);
    s.x = x; s.y = y; s.zIndex = 12; layer.addChild(s);
    st.arrows = st.arrows || []; st.arrows.push({ s, vx: dir * 1500, vy: 0, life: 0 }); artemisExtra(rs, s.x, s.y, dir);
    burst(rs, x - dir * 70, y, { n: 5, color: [0xffffff, 0xffe9b0], speed: 160, life: 0.2, angle: dir > 0 ? Math.PI : 0, spread: 0.6, size: 4 });
    st.bowCd = AGE.story.socrates === 'done' ? 0.42 : 0.65; SFX.shoot(); AGE.stats.arrows++;
  }

  // ================================================================ ESCUDO (Q)
  let GUARD_MAX = 3;
  function shieldUsable(rs) {
    const name = rs.getName();
    return isGameplay(name) && name !== 'Casa' && name !== 'Porão' && name !== 'Sala_info';
  }
  function drawAspis(g, hitFlash) {
    g.clear();
    g.lineStyle(7, 0x5a3a14, 1); g.beginFill(hitFlash ? 0xfff0c0 : 0xc8962e); g.drawCircle(0, 0, 46); g.endFill();
    g.lineStyle(4, 0xffd36a, 1); g.drawCircle(0, 0, 36);
    g.lineStyle(0); g.beginFill(0xe0b04a, 0.55); g.drawCircle(-12, -14, 14); g.endFill(); // brilho
    g.lineStyle(7, 0x8a1a1a, 1); g.moveTo(-16, 20); g.lineTo(0, -20); g.lineTo(16, 20); // Λ
  }
  function updateShield(rs, dt, input) {
    const st = rs.__age, p = player(rs); if (!p) return;
    if (st.guard === undefined) st.guard = GUARD_MAX;
    st.guardBreakT = Math.max(0, (st.guardBreakT || 0) - dt);
    st.sinceBlock = (st.sinceBlock || 0) + dt;
    const want = (input.isKeyPressed(81) || input.isKeyPressed(40)) && shieldUsable(rs) && !st.cut && !st.dlg && !st.dead && !st.draw && st.guardBreakT <= 0;
    let atk = false; try { atk = p.getVariables().get('ataque').getAsBoolean(); } catch (e) {}
    const pf = p.getBehavior('PlatformerObject');
    if (want && !atk && !st.shield) {
      const layer = fxLayer(rs); if (!layer || typeof PIXI === 'undefined') return;
      const g = new PIXI.Graphics(); g.zIndex = 12; layer.addChild(g);
      st.shield = { g, t: 0, flash: 0, lockedHere: !st.locked };
      if (st.shield.lockedHere) pf.ignoreDefaultControls(true);
      SFX.shieldUp();
    } else if (!want && st.shield) dropShield(rs);
    if (st.shield) {
      const sh = st.shield; sh.t += dt; sh.flash = Math.max(0, sh.flash - dt);
      const dir = p.isFlippedX() ? -1 : 1;
      const k = Math.min(1, sh.t / 0.09);
      sh.g.x = cx(p) + dir * (30 + 12 * k) + (sh.flash > 0 ? -dir * 8 * sh.flash / 0.15 : 0);
      sh.g.y = p.getY() + p.getHeight() * 0.5;
      sh.g.scale.set(dir * (0.7 + 0.3 * k), 0.7 + 0.3 * k);
      drawAspis(sh.g, sh.flash > 0.08);
    } else if (st.sinceBlock > 1.2 && st.guard < GUARD_MAX) st.guard = Math.min(GUARD_MAX, st.guard + dt / (AGE.story.hermon === 'done' ? 0.8 : 1.6));
    // HUD
    if (UI.shield) {
      const show = shieldUsable(rs) && !st.cut;
      UI.shield.style.opacity = show ? 1 : 0;
      UI.shield.classList.toggle('broken', st.guardBreakT > 0);
      UI.shieldPips.forEach((pip, i) => { pip.style.opacity = st.guard >= i + 1 ? 1 : (st.guard > i ? 0.25 + 0.5 * (st.guard - i) : 0.15); });
    }
  }
  function dropShield(rs) {
    const st = rs.__age, sh = st.shield; if (!sh) return;
    try { sh.g.destroy(); } catch (e) {}
    const p = player(rs);
    if (sh.lockedHere && p && !st.locked && !st.dead && !st.draw) p.getBehavior('PlatformerObject').ignoreDefaultControls(false);
    st.shield = null;
  }
  // chamado pela vida do jogador antes de cada dano: devolve true se o escudo segurou o golpe
  function shieldBlocks(rs) {
    const st = rs.__age, p = player(rs);
    const fx = st.lastDamageX, kind = st.lastDamageKind;
    if (!st.shield || !p || st.dead) return false;
    let cd = false; try { cd = p.getBehavior('Health').IsDamageCooldownActive(null); } catch (e) {}
    if (cd) return false;
    const dir = p.isFlippedX() ? -1 : 1, pc = cx(p);
    let src = fx;
    if (src === undefined) { const ares = rs.getObjects('ares')[0]; if (ares) src = cx(ares); }
    const front = kind === 'arrow' || src === undefined || Math.abs(src - pc) < 25 || Math.sign(src - pc) === dir;
    if (!front) return false;
    st.lastDamageX = undefined; st.lastDamageKind = undefined;
    st.guard -= 1; st.sinceBlock = 0; AGE.stats.blocks++;
    const sh = st.shield; sh.flash = 0.15;
    burst(rs, sh.g.x + dir * 20, sh.g.y - 10, { n: 12, color: [0xffffff, 0xffd36a, 0xffa030], speed: 360, life: 0.3, angle: dir > 0 ? 0 : Math.PI, spread: 1.1, grav: 500, size: 6 });
    shake(rs, 6, 0.12); hitstop(rs, 0.05);
    st.knock = { vx: -dir * 300, t: 0.1 };
    // o espartano que atacou fica atordoado
    (st.enemies || []).forEach((en) => {
      if (en.state === 'dead' || Math.abs(cx(en.o) - pc) > 280) return;
      if (en.state === 'strike' || en.state === 'recover') { en.state = 'hurt'; en.t = 0.55; en.counter = false; en.knock = { vx: cx(en.o) > pc ? 380 : -380, t: 0.12 }; }
    });
    if (st.guard <= 0) {
      st.guard = 0; st.guardBreakT = 1.2; SFX.guardBreak(); toast('O escudo cedeu! Espere ele se recuperar.', 1.8);
      dropShield(rs);
      st.knock = { vx: -dir * 520, t: 0.18 };
    } else SFX.block();
    return true;
  }
  function shootArrow(rs, p) {
    const st = rs.__age, layer = fxLayer(rs); if (!layer || typeof PIXI === 'undefined') return;
    if (!arrowTex) arrowTex = tex('age-flecha.png');
    if (!bowTex) bowTex = tex('age-arco.png');
    const dir = p.isFlippedX() ? -1 : 1;
    const s = new PIXI.Sprite(arrowTex); s.anchor.set(0.5); s.scale.set(3.2 * dir, 3.2);
    s.x = cx(p) + dir * 50; s.y = p.getY() + p.getHeight() * 0.42; layer.addChild(s);
    st.arrows = st.arrows || []; st.arrows.push({ s, vx: dir * 1500, vy: 0, life: 0 }); artemisExtra(rs, s.x, s.y, dir);
    // bow flash in front of the player
    const b = new PIXI.Sprite(bowTex); b.anchor.set(0.5); b.scale.set(3 * dir, 3); b.x = cx(p) + dir * 38; b.y = s.y; layer.addChild(b);
    st.parts.push({ g: b, vx: 0, vy: 0, life: 0, max: 0.3, grav: 0 });
    st.bowCd = AGE.story.socrates === 'done' ? 0.42 : 0.65; SFX.shoot(); AGE.stats.arrows++;
  }

  // ================================================================ VILLAGE
  const SPARTANS = [
    { x: 3500, type: 'inimigo' }, { x: 4250, type: 'inimigo2' }, { x: 4900, type: 'inimigo' },
    { x: 5600, type: 'inimigo2' }, { x: 6250, type: 'inimigo', captain: true }, { x: 6900, type: 'inimigo2' }, { x: 7450, type: 'inimigo', captain: true },
  ];
  const APPLES_VILLAGE = [4600, 6600];
  const NPC_X = 2237;
  function setupVillage(rs) {
    const st = rs.__age;
    st.enemies = []; st.spawned = false; st.apples = [];
    if (quest(rs)) { spawnSpartans(rs); setNpcDone(rs); }
    const p = player(rs);
    if (p && typeof AGE.restoreX === 'number') { p.setX(clamp(AGE.restoreX, -1200, 8200)); }
    AGE.restoreX = null;
    st.autoSaveT = 25;
  }
  function introCutscene(rs) {
    cutscene(rs, [
      { cam: 1200, dur: 0 }, { wait: 0.5 },
      { say: 'Atenas, século V antes de Cristo.', dur: 3.0 },
      { cam: 1900, dur: 3.0, say: 'A cidade da deusa Atena vive sua época de ouro: filósofos na Ágora, teatro e a primeira democracia do mundo.', hold: 3.6 },
      { cam: 4800, dur: 2.6, say: 'Mas espiões contam que Esparta, a cidade dos guerreiros, prepara uma invasão.', hold: 3.2 },
      { cam: 8250, dur: 2.8, say: 'E no Templo de Atena, algo antigo desperta. O deus da guerra observa a cidade...', hold: 3.4 },
      { fn: () => { SFX.roar(); shake(rs, 5, 0.8); } },
      { cam: 'player', dur: 2.2, say: HERO + ', um jovem hoplita, acaba de voltar para casa.', hold: 3.0 },
      { cam: NPC_X, dur: 1.8, say: 'Seu mentor, Leandros, o melhor guerreiro da cidade, parece preocupado...', hold: 3.0 },
      { cam: 'player', dur: 1.2 },
      chapterCard('I', 'O Capacete Perdido'),
    ], () => { showHelpOnce(); toast('Fale com o guerreiro à direita. Os moradores também têm histórias!', 3.2); });
  }
  function setNpcDone(rs) { const g = rs.getObjects('guerreiro')[0]; if (g) try { g.setAnimationName('quest_completa'); } catch (e) {} }
  function spawnSpartans(rs) {
    const st = rs.__age; if (st.spawned) return; st.spawned = true;
    SPARTANS.forEach((d, idx) => {
      if ((AGE.killed || []).indexOf(idx) !== -1) return;
      const e = rs.createObject(d.type); if (!e) return;
      e.setLayer(''); e.setZOrder(10);
      const sc = d.captain ? 2.75 : 2.35; e.setScale(sc);
      e.setPosition(d.x, 977 - e.getHeight() - 2);
      const pf = e.getBehavior('PlatformerObject');
      pf.setMaxSpeed(d.captain ? 150 : 175); pf.setAcceleration(1400); pf.setDeceleration(1800); pf.ignoreDefaultControls(true);
      const hb = e.getBehavior('Health');
      const maxHp = Math.max(1, (d.captain ? 5 : 3) + D().hp);
      try { hb.SetMaxHealth(maxHp, null); hb.SetHealth(maxHp, null); } catch (err) {}
      if (d.captain) e.setColor('255;205;160');
      e.setAnimationName('parado'); e.flipX(true);
      st.enemies.push({ idx, o: e, name: d.type, home: d.x, state: 'idle', t: rand(0, 2), dir: -1, lastHP: hb.Health(null), captain: !!d.captain, hurtT: 0 });
    });
    APPLES_VILLAGE.forEach((x) => spawnApple(rs, x, 870));
  }
  function invasionCutscene(rs) {
    spawnSpartans(rs);
    cutscene(rs, [
      { wait: 0.4 },
      chapterCard('II', 'A Invasão'),
      { fn: () => { SFX.horn(); } },
      { cam: 4300, dur: 2.0, say: 'Trombetas de guerra ecoam pela cidade...', hold: 2.6 },
      { fn: () => { SFX.roar(); shake(rs, 10, 0.6); } },
      { say: 'Os espartanos invadiram Atenas!', dur: 2.6 },
      { cam: 6600, dur: 1.8, say: 'Os capitães, maiores e mais fortes, lideram o ataque.', hold: 2.8 },
      { cam: 'player', dur: 1.4, say: 'Expulse os invasores e siga para o templo!', hold: 2.4 },
    ], () => { toast('Use a lança (E) e o arco (F)!', 2.6); saveProgress(rs, 'jogo_Mara'); });
  }
  function spawnApple(rs, x, y) {
    const a = rs.createObject('Apple'); if (!a) return;
    a.setLayer(''); a.setZOrder(9); a.setScale(3.2); a.setPosition(x - a.getWidth() / 2, y - a.getHeight());
    rs.__age.apples.push({ o: a, y0: a.getY(), ph: rand(0, 6) });
  }
  function updateApples(rs) {
    const st = rs.__age, p = player(rs); if (!st.apples || !p) return;
    for (let i = st.apples.length - 1; i >= 0; i--) {
      const ap = st.apples[i];
      if (!alive(rs, 'Apple', ap.o)) { st.apples.splice(i, 1); continue; }
      ap.o.setY(ap.y0 + Math.sin(now() * 3 + ap.ph) * 8);
      if (overlap(p.getAABB(), ap.o.getAABB()) && !st.dead) {
        const hb = p.getBehavior('Health'), max = hb.MaxHealth(null);
        hb.Heal(3, null); if (hb.Health(null) > max) hb.SetHealth(max, null);
        SFX.heal(); toast('Maçã! +3 de vida', 1.6);
        ap.o.deleteFromScene(rs); st.apples.splice(i, 1);
      }
    }
  }
  function updateEnemies(rs, dt) {
    const st = rs.__age, p = player(rs); if (!st.enemies || !p) return;
    const pc = cx(p), pa = p.getAABB();
    for (let i = st.enemies.length - 1; i >= 0; i--) {
      const en = st.enemies[i], e = en.o;
      if (!alive(rs, en.name, e)) { st.enemies.splice(i, 1); continue; }
      const pf = e.getBehavior('PlatformerObject'), hb = e.getBehavior('Health');
      const ec = cx(e), dx = pc - ec, adx = Math.abs(dx);
      const hp = hb.Health(null);
      en.t -= dt;
      if (en.state === 'dead') {
        e.setOpacity(Math.max(0, e.getOpacity() - 420 * dt)); e.setAngle(e.getAngle() + (en.dir > 0 ? -1 : 1) * 160 * dt);
        if (e.getOpacity() <= 0) { e.deleteFromScene(rs); st.enemies.splice(i, 1); }
        continue;
      }
      if (hp < en.lastHP) {
        const big = hp <= 0;
        SFX.hit(); hitstop(rs, big ? 0.09 : 0.05); shake(rs, big ? 10 : 6, 0.15);
        burst(rs, ec, e.getY() + e.getHeight() * 0.45, { n: big ? 18 : 10, color: [0xffffff, 0xffd36a, 0xff6a3a], speed: 380, life: 0.35, grav: 600, size: 7 });
        en.knock = { vx: dx > 0 ? -420 : 420, t: 0.12 }; en.hurtT = 0.12; en.aggro = true;
        if (!(en.captain && en.state === 'windup')) { en.state = 'hurt'; en.t = 0.22; en.counter = Math.random() < (en.captain ? 0.6 : 0.4); }
        if (hp <= 0) {
          en.state = 'dead'; en.dir = dx > 0 ? -1 : 1; SFX.enemyDie(); e.setColor('120;120;120');
          if (en.idx !== undefined && AGE.killed.indexOf(en.idx) === -1) { AGE.killed.push(en.idx); AGE.stats.kills++; saveProgress(rs, 'jogo_Mara', { notify: false }); }
          if (en.idx === undefined) AGE.stats.kills++;
          pf.ignoreDefaultControls(true); try { pf.setGravity(0); pf.setMaxFallingSpeed(0); } catch (err) {}
          e.setY(e.getY() - 6);
          const left = st.enemies.filter((x) => x.state !== 'dead').length;
          if (left === 0 && rs.getName() === 'jogo_Mara') {
            SFX.fanfare();
            cutscene(rs, [{ wait: 0.6 }, { title: 'ATENAS RESISTE!', sub: 'OS ESPARTANOS FUGIRAM', dur: 2.8 },
              { cam: 'player', dur: 0.8, say: 'O último capitão espartano cai de joelhos.', hold: 2.4 },
              { say: 'CAPITÃO: "Não viemos por vontade própria... Ares, o deus da guerra, nos prometeu Atenas."', dur: 4 },
              { say: 'CAPITÃO: "Ele está no Templo de Atena. Quer roubar a Égide, o escudo da deusa!"', dur: 4 },
              { say: HERO.toUpperCase() + ': "Então é para lá que eu vou."', dur: 2.6 },
            ], () => toast('Vá ao Templo de Atena, no fim da cidade!', 2.8));
          }
        }
      }
      en.lastHP = hp;
      if (en.knock && en.knock.t > 0) { en.knock.t -= dt; e.setX(e.getX() + en.knock.vx * dt); en.knock.vx *= 0.85; }
      if (en.hurtT > 0) en.hurtT -= dt;
      if (en.state === 'dead') continue;
      if (st.cut || st.dlg) { e.setAnimationName('parado'); continue; } // freeze during cutscenes/dialogue

      const face = (d) => { en.dir = d; e.flipX(d < 0); };
      const sight = en.aggro ? 1500 : 760;
      const canSee = adx < sight && Math.abs((p.getY() + p.getHeight()) - (e.getY() + e.getHeight())) < 260 && !st.dead;
      const reach = (e.getWidth() / 2) + 35;
      switch (en.state) {
        case 'idle':
          if (canSee) { en.state = 'chase'; break; }
          if (en.t <= 0) { en.t = rand(1.2, 2.6); en.walk = Math.random() < 0.6 ? (Math.random() < 0.5 ? -1 : 1) : 0; }
          if (en.walk && Math.abs(ec + en.walk * 40 - en.home) < 220) { face(en.walk); en.walk < 0 ? pf.simulateLeftKey() : pf.simulateRightKey(); e.setAnimationName('andar'); }
          else e.setAnimationName('parado');
          break;
        case 'chase':
          if (!canSee) { en.state = 'idle'; break; }
          face(dx > 0 ? 1 : -1);
          if (adx > reach) { dx > 0 ? pf.simulateRightKey() : pf.simulateLeftKey(); e.setAnimationName('andar'); }
          else { en.state = 'windup'; en.t = (en.captain ? 0.55 : 0.5) * D().wind; e.setAnimationName('ataq'); e.setAnimationFrame(0); e.pauseAnimation(); }
          st.enemies.forEach((o) => { if (o !== en && o.state !== 'dead' && Math.abs(cx(o.o) - ec) < 70) e.setX(e.getX() + (ec < cx(o.o) ? -1 : 1) * 60 * dt); });
          break;
        case 'windup': {
          const flash = Math.floor(now() * 16) % 2;
          if (en.hurtT <= 0) e.setColor(flash ? '255;250;180' : (en.captain ? '255;205;160' : '255;255;255'));
          if (en.t <= 0) {
            en.state = 'strike'; en.t = 0.28; e.setColor(en.captain ? '255;205;160' : '255;255;255');
            e.resumeAnimation(); e.setAnimationFrame(1); SFX.swing();
            const a = e.getAABB();
            const box = { min: [en.dir > 0 ? ec : ec - reach - 55, a.min[1] + 10], max: [en.dir > 0 ? ec + reach + 55 : ec, a.max[1]] };
            if (overlap(box, pa)) damagePlayer(rs, en.captain ? 2 : 1, ec);
          }
          break;
        }
        case 'strike':
          if (en.t <= 0) { en.state = 'recover'; en.t = en.captain ? 0.45 : 0.6; e.setAnimationName('parado'); }
          break;
        case 'recover':
          if (en.t <= 0) en.state = canSee ? 'chase' : 'idle';
          break;
        case 'hurt':
          e.setAnimationName('parado');
          if (en.t <= 0) {
            if (en.counter && canSee && adx < reach + 70) { face(dx > 0 ? 1 : -1); en.state = 'windup'; en.t = 0.3 * D().wind; e.setAnimationName('ataq'); e.setAnimationFrame(0); e.pauseAnimation(); }
            else en.state = canSee ? 'chase' : 'idle';
          }
          break;
      }
    }
  }
  // NPC dialogue (replaces the old Bondage dialogue)
  function npcLines(rs) {
    const left = (rs.__age.enemies || []).filter((x) => x.state !== 'dead').length;
    if (quest(rs)) {
      return left > 0
        ? [{ who: 'npc', text: 'Os espartanos entraram pelo leste! Expulse-os, herói!' }, { who: 'npc', text: 'Lembre-se: o arco (F) acerta de longe, mas os capitães se protegem com o escudo.' }]
        : [{ who: 'npc', text: 'Você salvou Atenas! O povo jamais esquecerá.' }, { who: 'hero', text: 'Os espartanos disseram que foi Ares quem os mandou. Ele está no templo.' },
           { who: 'npc', text: 'Ares?! O próprio deus da guerra? Então só Atena pode nos ajudar...' }, { who: 'npc', text: 'Vá ao templo, no fim da cidade. E que a deusa esteja com você, ' + HERO + '.' }];
    }
    if (capa(rs)) {
      return [
        { who: 'hero', text: 'Encontrei o seu capacete no porão!' },
        ...(AGE.story.letter ? [{ who: 'hero', text: 'E isto estava junto: uma carta com o selo de Esparta, assinada só com "A."' },
          { who: 'npc', text: 'Um espião dentro de Atenas?! Então a invasão é real... e alguém muito poderoso está por trás dela.' }] : []),
        { who: 'npc', text: 'Meu capacete! Pelos deuses do Olimpo, muito obrigado, guerreiro!' },
        { who: 'npc', text: 'Como prometido, tome isto. Este arco pertenceu ao meu pai, que lutou em Maratona.' },
        { who: 'npc', text: 'Aperte F para disparar flechas. Use-o com a sabedoria de Atena.' },
        { who: 'hero', text: 'Obrigado. Vou honrá-lo.' },
        { who: 'npc', text: 'Espere... você ouviu isso? São trombetas de guerra!' },
      ];
    }
    if (AGE.flags.talked) return [{ who: 'npc', text: 'O capacete deve estar na casa ao lado. Procure no porão!' }];
    return [
      { who: 'npc', text: 'Olá, ' + HERO + '! Graças aos deuses você voltou.' },
      { who: 'npc', text: 'Espiões dizem que soldados de Esparta estão planejando invadir a cidade.' },
      { who: 'hero', text: 'Esparta? Aqui, na cidade de Atena?' },
      { who: 'npc', text: 'Sim! E eu não posso lutar sem o meu capacete... eu o perdi!' },
      { who: 'npc', text: 'Ele deve estar em algum lugar na casa ao lado. Talvez no porão.' },
      { who: 'npc', text: 'Traga-o para mim e eu lhe darei uma recompensa digna de um herói!' },
      { who: 'hero', text: 'Pode deixar. Vou encontrá-lo!' },
    ];
  }
  function talkToNpc(rs) {
    const giving = capa(rs) && !quest(rs);
    const nightNow = quest(rs) && noEnemiesLeft(rs) && !AGE.story.night;
    startDialogue(rs, npcLines(rs), () => {
      AGE.flags.talked = true;
      if (nightNow) { nightCutscene(rs); return; }
      if (giving) {
        gv(rs, 1).setBoolean(true); gv(rs, 0).setBoolean(false); setNpcDone(rs); saveProgress(rs, 'jogo_Mara');
        cutscene(rs, [{ item: true, dur: 3.6 }], () => invasionCutscene(rs));
      }
    });
  }
  function updateVillage(rs, dt, input) {
    const st = rs.__age, p = player(rs);
    st.extraPrompt = null;
    if (updateOwl(rs, dt, input)) { updateEnemies(rs, dt); return; }
    if (updateVillagers(rs, dt, input)) { updateEnemies(rs, dt); return; }
    if (p && !st.cut && !st.dlg && !st.dead) {
      const zone = rs.getObjects('quadrado_fala')[0];
      const near = zone ? overlap(p.getAABB(), zone.getAABB()) : (quest(rs) && Math.abs(cx(p) - NPC_X) < 170);
      if (near && !zone) st.extraPrompt = 'Falar';
      if (near && input.wasKeyJustPressed(69)) { input.clearAllPressedKeys(); talkToNpc(rs); }
    }
    updateEnemies(rs, dt);
    st.autoSaveT = (st.autoSaveT || 25) - dt;
    if (st.autoSaveT <= 0 && !st.cut && !st.dlg && !st.dead) { st.autoSaveT = 25; saveProgress(rs, 'jogo_Mara', { notify: false }); }
  }
  AGE.canEnterTemple = function (rs) {
    const st = rs.__age || {};
    if (!quest(rs)) { SFX.deny(); toast('O templo está fechado. Ajude o guerreiro primeiro!', 2.6); return false; }
    const left = (st.enemies || []).filter((x) => x.state !== 'dead').length;
    if (left > 0) { SFX.deny(); toast('Derrote os espartanos antes de entrar! (' + left + ' restantes)', 2.6); return false; }
    if (!AGE.story.night) { SFX.deny(); toast('Fale com Leandros antes de partir para o templo.', 2.6); return false; }
    return true;
  };
  AGE.needHelmetIcon = function (rs) {
    if (!rs.hasLayer('inventario')) return false;
    return rs.getObjects('Iron_Helmet').every((o) => o.getLayer() !== 'inventario');
  };

  // ================================================================ BOSS
  function setupBoss(rs) {
    rs.__age.apples = [];
    rs.__age.boss = { state: 'wait', t: 0, phase: 1, count: 0, applesGiven: 0, arrows: [], max: D().ares };
    const ares = rs.getObjects('ares')[0];
    if (ares) { try { const h = ares.getBehavior('Health'); h.SetMaxHealth(D().ares, null); h.SetHealth(D().ares, null); } catch (e) {} }
  }
  AGE.bossAttacks = function (rs) {
    const st = rs.__age; if (!st || !st.boss) return;
    const B = st.boss, dt = st.dt || 0.016;
    const ares = rs.getObjects('ares')[0], hp_bar = rs.getObjects('vida_ares')[0], p = player(rs);
    if (!ares || !p || !ares.isVisible()) return;
    const anim = ares.getAnimationName();
    if (B.state === 'wait') {
      if (!B.introCut && anim === 'surgir') {
        B.introCut = true; Music.play('boss');
        cutscene(rs, [
          { fn: () => { SFX.roar(); shake(rs, 14, 1.2); } }, { wait: 0.8 },
          { title: 'ARES', sub: 'O DEUS DA GUERRA', dur: 3.2 },
          { say: 'ARES: "Um mortal no meu caminho? Atena agora manda crianças lutarem por ela!"', dur: 3.6 },
          { say: HERO.toUpperCase() + ': "Saia da cidade de Atena, Ares. A Égide não é sua!"', dur: 3.0 },
          { say: 'ARES: "Então venha tomar de volta... se conseguir!"', dur: 2.4 },
          { until: () => B.state !== 'wait' },
        ], () => toast('Derrote Ares!', 2));
      }
      if (hp_bar && hp_bar.isVisible() && anim !== 'surgir') { B.state = 'idle'; B.t = 1.2; }
      return;
    }
    if (st.cut) return;
    const hpAres = ares.getBehavior('Health').Health(null);
    if (B.phase === 1 && hpAres <= (B.max || 30) / 2) {
      B.phase = 2; SFX.roar(); shake(rs, 14, 0.8); toast('ARES: "Chega de brincadeira! Sinta a fúria da guerra!"', 3); ares.setColor('255;170;170');
      setTimeout(() => { if (curScene === rs && !rs.__age.dead) toast('ATENA: "' + HERO + ', quando o chão ficar vermelho, levante o escudo ou se afaste!"', 3.4); }, 3300);
    }
    if (hpAres <= 5 && hpAres > 0 && !B.taunt3) { B.taunt3 = true; toast('ARES: "Impossível... um simples mortal?!"', 2.6); }
    const cols = rs.getObjects('NewSprite3'), perigo = rs.getObjects('perigo')[0];
    const fast = B.phase === 2;
    B.t -= dt;
    switch (B.state) {
      case 'idle':
        if (B.t <= 0) {
          const near = cx(p) > 950;
          const choose = near ? (Math.random() < 0.65 ? 'spear' : 'arrows') : (Math.random() < 0.8 ? 'arrows' : 'spear');
          if (choose === 'arrows') {
            const n = cols.length; const idx = cols.map((_, i) => i).sort(() => Math.random() - 0.5);
            B.sel = idx.slice(0, fast ? n - 1 : Math.max(2, n - 2));
            B.second = fast && Math.random() < 0.6 ? idx.slice(n - 2) : null;
            B.state = 'warnArrows'; B.t = fast ? 0.95 : 1.2;
          } else { B.state = 'warnSpear'; B.t = fast ? 1.0 : 1.3; ares.setAnimationName('ataque_ares'); ares.setAnimationFrame(0); }
          SFX.warn();
        }
        break;
      case 'warnArrows': {
        const blink = Math.floor(now() * 8) % 2 === 0;
        cols.forEach((c, i) => { const on = B.sel.indexOf(i) !== -1; c.hide(!on); c.setOpacity(on ? (blink ? 170 : 90) : 0); });
        if (B.t <= 0) {
          cols.forEach((c) => c.hide(true));
          B.sel.forEach((i) => dropArrows(rs, cols[i], fast));
          SFX.arrows();
          if (B.second) { B.sel = B.second; B.second = null; B.state = 'warnArrows'; B.t = 0.8; SFX.warn(); }
          else { B.state = 'recover'; B.t = fast ? 0.9 : 1.3; }
        }
        break;
      }
      case 'warnSpear':
        if (perigo) { perigo.hide(false); perigo.setOpacity(Math.floor(now() * 8) % 2 ? 160 : 80); }
        if (B.t <= 0) {
          if (perigo) {
            if (overlap(perigo.getAABB(), p.getAABB())) damagePlayer(rs, 1, cx(ares));
            perigo.hide(true);
            burst(rs, cx(perigo), perigo.getAABB().max[1] - 10, { n: 22, color: [0xffd36a, 0xff6a3a, 0xc9b48a], speed: 420, life: 0.5, angle: -Math.PI / 2, spread: 1.4, grav: 900, size: 9 });
          }
          SFX.bigHit(); shake(rs, 14, 0.3);
          B.state = 'recover'; B.t = fast ? 0.8 : 1.2;
        }
        break;
      case 'recover':
        if (ares.getAnimationName() === 'ataque_ares' && ares.hasAnimationEnded()) ares.setAnimationName('parado');
        if (B.t <= 0) { B.state = 'idle'; B.t = fast ? 0.7 : 1.3; if (ares.getAnimationName() === 'ataque_ares') ares.setAnimationName('parado'); }
        break;
    }
    for (let i = B.arrows.length - 1; i >= 0; i--) {
      const a = B.arrows[i];
      if (!alive(rs, 'flecha', a)) { B.arrows.splice(i, 1); continue; }
      if (overlap(a.getAABB(), p.getAABB())) { damagePlayer(rs, 1, cx(a), 'arrow'); a.deleteFromScene(rs); B.arrows.splice(i, 1); continue; }
      if (a.getY() > 930) { burst(rs, cx(a), 960, { n: 6, color: [0xc9b48a, 0x8a7a5a], speed: 180, life: 0.3, angle: -Math.PI / 2, spread: 1.2, grav: 600, size: 6 }); a.deleteFromScene(rs); B.arrows.splice(i, 1); }
    }
    const php = p.getBehavior('Health').Health(null);
    if (php <= 3 && B.applesGiven < D().apples && st.apples.length === 0 && !st.dead) {
      B.applesGiven++; spawnApple(rs, rand(250, 750), 940); toast('Uma maçã apareceu! Pegue para recuperar vida.', 2.4);
    }
  };
  function dropArrows(rs, col, fast) {
    const B = rs.__age.boss;
    const count = fast ? 2 : 1;
    for (let k = 0; k < count; k++) {
      const a = rs.createObject('flecha'); if (!a) continue;
      a.setLayer(''); a.setScale(2);
      a.setPosition(col.getX() + col.getWidth() / 2 - a.getWidth() / 2, -140 - k * 260);
      B.arrows.push(a);
    }
  }
  function updateBossExtras(rs) {
    const st = rs.__age, B = st.boss; if (!B) return;
    const ares = rs.getObjects('ares')[0];
    if (st.aresFlash > 0) { st.aresFlash -= st.dt || 0.016; if (st.aresFlash <= 0 && ares) ares.setColor(B.phase === 2 ? '255;170;170' : '255;255;255'); }
    if (!ares && !B.won) {
      B.won = true;
      rs.getObjects('NewSprite3').forEach((c) => c.hide(true));
      B.arrows.forEach((a) => { if (alive(rs, 'flecha', a)) a.deleteFromScene(rs); }); B.arrows = [];
    }
    if (ares) {
      const hp = ares.getBehavior('Health').Health(null);
      if (B.lastHP !== undefined && hp < B.lastHP) {
        SFX.bigHit(); hitstop(rs, 0.06); shake(rs, 7, 0.15);
        const p = player(rs);
        const x = p ? Math.min(cx(p) + 90, ares.getAABB().max[0]) : cx(ares);
        burst(rs, x, ares.getY() + ares.getHeight() * 0.55, { n: 14, color: [0xffffff, 0xffd36a, 0xff3030], speed: 420, life: 0.4, grav: 700, size: 8 });
      }
      const bar = rs.getObjects('vida_ares')[0];
      if (bar && hp > 0) bar.setAnimationFrame(clamp(Math.round(((B.max || 30) - hp) / (B.max || 30) * 29), 0, 29));
      if (B.phase === 2 && hp > 0 && !(st.aresFlash > 0) && ares.getColor() === '255;255;255') ares.setColor('255;170;170');
      if (hp <= 0 && !B.deathFx) {
        B.deathFx = true; SFX.victory(); Music.play(null); shake(rs, 16, 0.8);
        if (st.cut) endCut(rs);
        rs.getObjects('NewSprite3').forEach((c) => c.hide(true));
        st.slowmo = now() + 1.6;
        cutscene(rs, [{ wait: 1.4 }, { title: 'VITÓRIA!', sub: 'ARES FOI DERROTADO', dur: 3.2 },
          { say: 'ARES: "Isto não acabou... Enquanto houver homens, haverá guerra."', dur: 3.6 },
          { say: HERO.toUpperCase() + ': "E enquanto houver Atenas, haverá quem a defenda."', dur: 3.2 },
          { fn: () => { if (AGE.stats.coins.indexOf(6) === -1) spawnCoin(rs, 6, 1500, 880); } },
          { say: 'Ares some numa nuvem de fumaça. Algo brilha onde ele estava... e um portal de luz se abre.', dur: 3.4 },
        ], () => toast('Pegue o brilho e entre no portal!', 2.6));
      }
      B.lastHP = hp;
    }
  }

  // ================================================================ SALA INFO + ENDING
  const PLAQUES = ['A democracia de Clístenes', 'Quem era cidadão?', 'Atena contra Poseidon', 'A era de Péricles', 'A Acrópole e o Partenon',
    'A Ágora', 'Filósofos e dramaturgos', 'Atenas contra Esparta', 'A Guerra do Peloponeso'];
  function updateSala(rs) {
    const st = rs.__age, p = player(rs); if (!p) return;
    if (st.ended) { UI.plaque.classList.remove('show'); for (let i = 1; i <= 9; i++) { const t = rs.getObjects('txt_0' + i)[0]; if (t) t.hide(true); } return; }
    let shown = 0;
    for (let i = 1; i <= 9; i++) {
      const t = rs.getObjects('txt_0' + i)[0];
      if (t && t.setOpacity) t.setOpacity(st.cut ? 0 : 255);
      if (t && t.isVisible() && st.frames > 3 && !st.cut) {
        t.hide(true); shown = i;
        if (!st.read[i]) { st.read[i] = true; SFX.paper(); AGE.story.read = Object.keys(st.read).map(Number);
          const ATC = { 1: 'Foi aqui que o povo aprendeu a decidir junto. Por isso vale a pena defender Atenas.', 3: 'Poseidon nunca aceitou perder para uma oliveira... nem Ares para um mortal.', 8: 'Um dia Atenas e Esparta lutarão de novo. Mas hoje, graças a você, há paz.' };
          if (ATC[i]) setTimeout(() => toast('ATENA: "' + ATC[i] + '"', 4), 1800); }
      }
    }
    if (st.cut) { if (st.plaque) UI.plaque.classList.remove('show'); st.plaque = 0; shown = 0; }
    else if (shown && st.plaque !== shown) {
      const t = rs.getObjects('txt_0' + shown)[0];
      UI.plaque.querySelector('.n').textContent = 'PEDRA ' + shown + ' DE 9';
      UI.plaque.querySelector('h2').textContent = PLAQUES[shown - 1];
      UI.plaque.querySelector('p').textContent = t.getText().replace(/\s*\n\s*/g, ' ').trim();
      UI.plaque.classList.add('show');
    } else if (!shown && st.plaque) UI.plaque.classList.remove('show');
    if (!st.cut) st.plaque = shown;
    const n = Object.keys(st.read).length;
    if (!st.ended && p.getX() > 11200 && memCount() < memTotal()) {
      p.setX(11050);
      if (!st.gateT || now() - st.gateT > 3) { st.gateT = now(); SFX.deny(); toast('ATENA: "Ainda faltam memórias para viver (' + memCount() + '/' + memTotal() + '). Entre nos portais de luz!"', 3); }
      return;
    }
    if (!st.ended && p.getX() > 11350 && !realmDone('olimpo')) {
      p.setX(11100); if (st.toHub) return; st.toHub = true;
      p.getBehavior('PlatformerObject').ignoreDefaultControls(true);
      cutscene(rs, [{ wait: 0.3 }, { say: 'De repente, o salão treme. Um trovão ecoa do alto do Olimpo...', dur: 3.2, fn: () => { SFX.roar(); shake(rs, 10, 1); } },
        { say: 'ATENA: "Ares não desistiu, ' + HERO + '. A verdadeira guerra começa agora."', dur: 3.6 }], () => { saveProgress(rs, 'caminho_deuses', { notify: false }); goScene(rs, 'caminho_deuses', true); });
      return;
    }
    if (!st.ended && p.getX() > 11350) {
      st.ended = true; UI.plaque.classList.remove('show');
      LS.del('save'); LS.set('completed', true);
      p.getBehavior('PlatformerObject').ignoreDefaultControls(true);
      Music.play('fim'); SFX.victory();
      AGE._ending = true; UI.fade.style.opacity = 1;
      setTimeout(() => { UI.fade.style.opacity = 0; startEnding(rs, n); }, 1200);
      if (false) setTimeout(() => {
        UI.end.querySelector('.msg').innerHTML = 'Você recuperou o capacete, ganhou o arco de Maratona,<br>expulsou os espartanos, derrotou Ares<br>e conheceu a história de Atenas!<br><br>Histórias lidas: <b style="color:#ffd36a">' + n + ' de 9</b>' + (AGE.deaths ? ' &nbsp;•&nbsp; Quedas em batalha: <b style="color:#ffd36a">' + AGE.deaths + '</b>' : '') + '<br><br>Obrigado por jogar <b style="color:#ffd36a">Age of Atenas</b>!';
        openMenu(UI.end, [{ label: 'Voltar ao menu', action: () => { closeMenu(); goScene(rs, 'tela_inicio', true); } }]);
        document.body.style.cursor = 'default';
      }, 900);
    }
  }

  // ================================================================ OBJECTIVES
  function objectiveFor(rs) {
    const name = rs.getName(), st = rs.__age || {}, q = quest(rs), c = capa(rs);
    if (name === 'jogo_Mara' || name === 'Casa' || name === 'Porão') {
      if (!q) {
        if (c) return 'Devolva o capacete a Leandros';
        if (name === 'Porão') return 'Pegue o capacete';
        if (AGE.flags.talked) return name === 'jogo_Mara' ? 'Procure o capacete na casa ao lado' : 'Procure o capacete no porão';
        return 'Fale com Leandros, o guerreiro à direita';
      }
      const left = (st.enemies || []).filter((x) => x.state !== 'dead').length;
      if (left > 0) return 'Derrote os espartanos (' + (SPARTANS.length - left) + '/' + SPARTANS.length + ')';
      return AGE.story.night ? 'Vá até o templo, no fim da cidade' : 'Volte e fale com Leandros';
    }
    if (name === 'dentro_do_templo') return 'Atravesse o templo';
    if (name === 'boss_figth') {
      if (!rs.getObjects('ares')[0]) return 'Entre no portal';
      return st.boss && st.boss.state !== 'wait' ? 'Derrote Ares' : 'Avance';
    }
    if (name === 'Sala_info') return memCount() < memTotal() ? 'Entre nos portais de memória (' + memCount() + '/' + memTotal() + ') e leia as pedras (' + Object.keys(st.read || {}).length + '/9)' : 'Leia a história (' + Object.keys(st.read || {}).length + '/9) e siga até o fim do salão';
    if (name === 'memoria_maratona') return st.mar && st.mar.phase === 'run' ? 'Corra até Atenas com a notícia!' : 'Derrote o exército persa ao lado de Teodoro';
    if (name === 'memoria_salamina') return 'Afunde os navios persas com o arco (F)';
    if (name === 'caminho_deuses') return artCount() >= ART_KEYS.length ? 'Entre no portal do Olimpo' : 'Encontre os artefatos divinos (' + artCount() + '/' + ART_KEYS.length + ')';
    if (name === 'reino_labirinto') return 'Abra os portões e vença o Minotauro';
    if (name === 'reino_hades') return 'Atravesse o Submundo e vença Hades';
    if (name === 'reino_poseidon') return st.pos && st.pos.phase !== 'explore' && st.pos.phase !== 'medusa' ? 'Vença Poseidon' : 'Vença a Medusa no templo';
    if (name === 'monte_olimpo') return st.oli && st.oli.phase === 'zeus' ? 'Vença o julgamento de Zeus' : 'Derrote Ares no Olimpo';
    if (name === 'reino_artemis') return st.art && st.art.phase === 'boss' ? 'Vença Ártemis' : 'Acerte os 4 alvos e encontre Ártemis';
    if (name === 'reino_afrodite') return 'Atravesse o jardim e vença Afrodite';
    if (name === 'reino_licia') return st.lic && st.lic.phase === 'boss' ? 'Vença a Quimera' : 'Atravesse as Montanhas da Lícia';
    if (name === 'memoria_teatro') return 'Vista a máscara certa em cada cena: tragédia ou comédia';
    if (name === 'memoria_assembleia') return st.asm && st.asm.phase !== 'talk' ? 'Leve os cidadãos à Pnyx e vote na Assembleia' : 'Descubra quem pode votar na Assembleia';
    if (name === 'memoria_pireu') return st.pir && st.pir.phase === 'pirates' ? 'Afunde os navios piratas com o arco (F)' : 'Leve a mercadoria certa a cada navio';
    if (name === 'memoria_partenon') return st.par && st.par.phase === 'race' ? 'Vença a corrida das tochas da Panateneia' : 'Construa o Partenon: traga os tambores de mármore da carroça';
    return '';
  }


  // ================================================================ v1.3 — HISTÓRIA EXPANDIDA
  const HERO = 'Nikias';
  AGE.stats = AGE.stats || { t: 0, kills: 0, arrows: 0, blocks: 0, coins: [] };
  const COIN_TOTAL = 8;
  const COIN_LORE = [
    'A dracma de prata trazia uma coruja: o símbolo da sabedoria de Atena.',
    'Os atenienses chamavam suas moedas simplesmente de "corujas".',
    'A prata vinha das minas de Láurion, perto de Atenas.',
    'Com a prata de Láurion, Atenas construiu uma enorme frota de navios.',
    'Um trabalhador ganhava mais ou menos uma dracma por dia.',
    'O ramo de oliveira, presente de Atena, também aparecia nas moedas.',
    'As "corujas" de Atenas circulavam por todo o Mediterrâneo.',
    'A coruja de Atena vê tudo no escuro... e agora vê você.',
  ];
  // onde ficam as 8 dracmas: air = precisa pular
  const COINS = {
    jogo_Mara: [{ id: 0, x: -1150 }, { id: 1, x: 4400, air: true }, { id: 2, x: 7600, air: true }],
    Casa: [{ id: 3, x: 1500 }], 'Porão': [{ id: 4, x: 700 }], dentro_do_templo: [{ id: 5, x: 2600 }],
    Sala_info: [{ id: 7, x: 6000 }],
  };
  const OWL_SVG = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" shape-rendering="crispEdges">
    <rect width="64" height="64" fill="#1d2a4a"/><circle cx="32" cy="34" r="30" fill="#2c3f6b"/>
    <rect x="14" y="16" width="36" height="40" fill="#b8b2a0"/><rect x="10" y="10" width="8" height="10" fill="#b8b2a0"/><rect x="46" y="10" width="8" height="10" fill="#b8b2a0"/>
    <rect x="16" y="20" width="14" height="14" fill="#fff6d0"/><rect x="34" y="20" width="14" height="14" fill="#fff6d0"/>
    <rect x="20" y="24" width="7" height="7" fill="#f2b632"/><rect x="38" y="24" width="7" height="7" fill="#f2b632"/>
    <rect x="22" y="26" width="3" height="3" fill="#000"/><rect x="40" y="26" width="3" height="3" fill="#000"/>
    <rect x="29" y="33" width="6" height="6" fill="#e08a1a"/><rect x="18" y="40" width="28" height="14" fill="#8f8a7a"/>
    <rect x="22" y="43" width="4" height="3" fill="#6e6a5c"/><rect x="30" y="46" width="4" height="3" fill="#6e6a5c"/><rect x="38" y="43" width="4" height="3" fill="#6e6a5c"/>
    <rect x="20" y="56" width="8" height="3" fill="#e08a1a"/><rect x="36" y="56" width="8" height="3" fill="#e08a1a"/></svg>`);

  function chapterOf(rs) {
    const n = rs ? rs.getName() : '';
    if (n === 'Sala_info') return ['V', 'A Memória de Atenas'];
    if (MEM[n] && MEM[n].realm) return [MEM[n].ch, MEM[n].title];
    if (MEM[n]) return ['V', 'Memória ' + MEM[n].n + ': ' + MEM[n].title];
    if (n === 'boss_figth') return ['IV', 'O Deus da Guerra'];
    if (n === 'dentro_do_templo') return ['III', 'O Templo de Atena'];
    if (rs && quest(rs)) return ['II', 'A Invasão'];
    return ['I', 'O Capacete Perdido'];
  }
  function chapterCard(num, title) { return { title: 'CAPÍTULO ' + num, sub: title.toUpperCase(), dur: 3 }; }

  // ---------------------------------------------------------------- moedas (dracmas da coruja)
  function setupCoins(rs) {
    const st = rs.__age, defs = COINS[rs.getName()]; st.coins = [];
    if (!defs || typeof PIXI === 'undefined') return;
    const p = player(rs); if (!p) return;
    const ground = p.getAABB().max[1];
    const frames = [1, 2, 3, 4].map((i) => tex(resFile('Coin_Spin_' + i + '.png'))).filter(Boolean);
    if (!frames.length) return;
    defs.forEach((d) => {
      if (AGE.stats.coins.indexOf(d.id) !== -1) return;
      spawnCoin(rs, d.id, d.x, ground - (d.air ? 190 : 55), frames);
    });
  }
  function spawnCoin(rs, id, x, y, frames) {
    const layer = fxLayer(rs); if (!layer) return;
    frames = frames || [1, 2, 3, 4].map((i) => tex(resFile('Coin_Spin_' + i + '.png'))).filter(Boolean);
    const c = new PIXI.Container(); c.x = x; c.y = y; c.zIndex = 9;
    const glow = new PIXI.Graphics(); glow.beginFill(0xffe680, 0.25); glow.drawCircle(0, 0, 46); glow.endFill(); glow.beginFill(0xfff4c0, 0.25); glow.drawCircle(0, 0, 28); glow.endFill();
    const s = new PIXI.AnimatedSprite(frames); s.anchor.set(0.5); s.scale.set(4.2); s.animationSpeed = 0.12; s.play();
    c.addChild(glow); c.addChild(s); layer.addChild(c);
    rs.__age.coins = rs.__age.coins || [];
    rs.__age.coins.push({ id, c, glow, y0: y, ph: rand(0, 6) });
  }
  function updateCoins(rs, dt) {
    const st = rs.__age, p = player(rs);
    if (st.frames === 6 && !st.coinsSet) { st.coinsSet = true; setupCoins(rs); }
    if (!st.coins || !p) return;
    const a = p.getAABB();
    for (let i = st.coins.length - 1; i >= 0; i--) {
      const k = st.coins[i];
      k.c.y = k.y0 + Math.sin(now() * 2.6 + k.ph) * 9; k.glow.alpha = 0.6 + Math.sin(now() * 5 + k.ph) * 0.4;
      if (Math.random() < dt * 3) burst(rs, k.c.x + rand(-26, 26), k.c.y + rand(-26, 26), { n: 1, color: [0xffffff, 0xffe680], speed: 30, life: 0.6, grav: -40, size: 4 });
      if (!st.cut && !st.dlg && !st.dead && a.max[0] > k.c.x - 34 && a.min[0] < k.c.x + 34 && a.max[1] > k.c.y - 34 && a.min[1] < k.c.y + 34) {
        burst(rs, k.c.x, k.c.y, { n: 18, color: [0xffffff, 0xffd36a, 0xfff4c0], speed: 300, life: 0.6, grav: 200, size: 6 });
        k.c.destroy({ children: true }); st.coins.splice(i, 1);
        if (AGE.stats.coins.indexOf(k.id) === -1) AGE.stats.coins.push(k.id);
        const n = AGE.stats.coins.length;
        SFX.pickup(); if (n === COIN_TOTAL) setTimeout(() => SFX.fanfare(), 350);
        toast('Dracma da Coruja ' + n + '/' + COIN_TOTAL + ' — ' + COIN_LORE[Math.min(n, COIN_TOTAL) - 1], 4.2);
        saveProgress(rs, curSaveScene(rs), { notify: false });
      }
    }
  }

  // ---------------------------------------------------------------- moradores da vila
  const VILLAGERS = [
    { key: 'dafne', name: 'Dafne, a menina', x: -650, tint: 0xfff0b0, scale: 4.6,
      lines: () => [
        { text: 'Oi, ' + HERO + '! Sabia que Atena e Poseidon disputaram esta cidade?' },
        { text: 'Poseidon bateu o tridente e fez brotar uma fonte... de água salgada!' },
        { text: 'Atena plantou uma oliveira: comida, azeite e madeira. O povo escolheu a dela!' },
        { text: 'Por isso a cidade se chama Atenas. A vovó jura que é verdade!' }] },
    { key: 'socrates', name: 'Sócrates, o filósofo', x: 1150, tint: 0xd8d8d8, scale: 5.6,
      lines: (rs) => quest(rs) ? [
        { text: 'Você enfrentou o medo para defender a cidade.' },
        { text: 'Talvez coragem seja isso: saber do perigo e agir mesmo assim. Pense nisso!' }] : [
        { text: 'Ah, jovem ' + HERO + '! Responda-me uma coisa: o que é a coragem?' },
        { who: 'hero', text: 'É... não ter medo?' },
        { text: 'Então um louco que pula de um penhasco é corajoso? Hmm...' },
        { text: 'Não se preocupe. Eu também não sei. Só sei que nada sei!' }] },
    { key: 'agata', name: 'Ágata, a mercadora', x: 1700, tint: 0xffc8dc, scale: 5.2,
      lines: () => {
        const n = AGE.stats.coins.length;
        return [
          { text: 'Azeite! Figos! Mel do monte Himeto! Tudo fresquinho na Ágora!' },
          { text: 'Nossas moedas, as dracmas, têm a coruja de Atena gravada.' },
          n >= COIN_TOTAL ? { text: 'O quê?! Você achou TODAS as oito dracmas antigas? A coruja abençoou você!' }
            : { text: 'Dizem que oito dracmas antigas se perderam pela cidade, até no templo. Você já achou ' + n + '.' }];
      } },
    { key: 'hermon', name: 'Hermon, velho hoplita', x: 2950, tint: 0xb8c4ff, scale: 5.8,
      lines: (rs) => (quest(rs) && !(rs.__age.enemies || []).some((e) => e.state !== 'dead')) ? [
        { text: 'Lutou como um verdadeiro hoplita, garoto! Maratona teria orgulho de você.' }] : [
        { text: 'Eu lutei em Maratona, garoto. Corremos contra os persas de escudo erguido.' },
        { text: 'Um hoplita sem escudo é um homem morto. Segure Q para levantar o seu!' },
        { text: 'O escudo aguenta alguns golpes e depois precisa respirar. Não abuse dele.' }] },
  ];
  function setupVillagers(rs) {
    const st = rs.__age; st.villagers = [];
    const layer = fxLayer(rs); if (!layer || typeof PIXI === 'undefined') return;
    const T = (dir, i) => tex(resFile('Male Character 4_Walking ' + dir + '_' + i + '.png'));
    const anim = { Left: [1, 2, 3].map((i) => T('Left', i)), Right: [1, 2, 3].map((i) => T('Right', i)), Down: [T('Down', 1)] };
    if (!anim.Down[0]) return;
    const p = player(rs); const ground = p ? p.getAABB().max[1] : 1040;
    VILLAGERS.forEach((v) => {
      const s = new PIXI.AnimatedSprite(anim.Down); s.anchor.set(0.5, 1); s.scale.set(v.scale); s.tint = v.tint;
      s.x = v.x; s.y = ground; s.zIndex = 8; s.animationSpeed = 0.1; layer.addChild(s);
      st.villagers.push({ v, s, anim, home: v.x, t: rand(1, 3), walk: 0, cur: 'Down' });
    });
  }
  function updateVillagers(rs, dt, input) {
    const st = rs.__age, p = player(rs);
    if (st.frames === 6 && !st.villagersSet) { st.villagersSet = true; setupVillagers(rs); }
    if (!st.villagers || !p) return false;
    villagerMarksTick(rs);
    const pc = cx(p); let near = null;
    st.villagers.forEach((w) => {
      const d = pc - w.s.x;
      if (Math.abs(d) < 130 && !near) near = w;
      const set = (k) => { if (w.cur !== k) { w.cur = k; w.s.textures = w.anim[k]; if (k !== 'Down') w.s.play(); } };
      if (near === w || st.cut || st.dlg) { set(Math.abs(d) < 130 ? (d < 0 ? 'Left' : 'Right') : 'Down'); w.s.gotoAndStop(0); return; }
      w.t -= dt;
      if (w.t <= 0) { w.t = rand(1.5, 3.5); w.walk = Math.random() < 0.55 ? (Math.random() < 0.5 ? -1 : 1) : 0; }
      if (w.walk && Math.abs(w.s.x + w.walk * 30 - w.home) < 110) { w.s.x += w.walk * 55 * dt; set(w.walk < 0 ? 'Left' : 'Right'); if (!w.s.playing) w.s.play(); }
      else { set('Down'); w.s.gotoAndStop(0); }
    });
    if (near && !st.cut && !st.dlg && !st.dead) {
      st.extraPrompt = 'Falar com ' + near.v.name.split(',')[0];
      if (input.wasKeyJustPressed(69)) {
        input.clearAllPressedKeys();
        const img = VILLAGER_LOOK[near.v.key] ? npcPortrait(VILLAGER_LOOK[near.v.key]) : resFile('Male Character 4_Walking Down_1.png');
        const lines = near.v.lines(rs).map((L) => Object.assign({ who: L.who || 'npc', name: L.who === 'hero' ? undefined : near.v.name, img: L.who === 'hero' ? undefined : img, tint: near.v.tint }, L));
        const v = near.v;
        startDialogue(rs, lines, () => { if (v.after) v.after(rs); });
        AGE.flags['met_' + v.key] = true;
      }
      return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- Atena e a Égide
  function syncGuardMax() {
    const m = AGE.flags.aegis ? 5 : 3;
    if (m === GUARD_MAX) return;
    GUARD_MAX = m;
    if (UI && UI.shield) {
      const box = UI.shield.querySelector('.pips'); box.innerHTML = '<i></i>'.repeat(m);
      UI.shieldPips = Array.from(box.querySelectorAll('i'));
      UI.shield.classList.toggle('aegis', m > 3);
    }
  }
  function templeStory(rs) {
    const seq = [{ wait: 0.3 }, chapterCard('III', 'O Templo de Atena')];
    if (AGE.flags.aegis) return cutscene(rs, seq);
    seq.push({ say: 'O templo está silencioso. Silencioso demais...', dur: 2.8 }, { fn: () => { SFX.heal(); } });
    cutscene(rs, seq, () => {
      const A = (text, extra) => Object.assign({ who: 'npc', name: 'Atena, deusa da sabedoria', img: OWL_SVG, text }, extra || {});
      startDialogue(rs, [
        A(HERO + '... Não tenha medo. Sou eu, Atena. Fale com minha coruja.'),
        A('Ares, o deus da guerra, invadiu meu templo. Foi ele quem mandou os espartanos.'),
        A('Ele quer a Égide, o escudo sagrado que protege Atenas. Sem ela, a cidade cairá.'),
        A('Desde Troia, quando guiei a lança de um mortal contra ele, Ares só pensa em vingança. O "A." da carta... era ele.'),
        { who: 'hero', text: 'Uma deusa... falando comigo? O que eu posso fazer contra um deus?' },
        A('Você devolveu a coragem à cidade. Agora leve um pouco da minha força.', { fn: () => {
          AGE.flags.aegis = true; syncGuardMax(); rs.__age.guard = GUARD_MAX; SFX.fanfare(); hurtFlashGold(); shake(rs, 6, 0.4);
          const p = player(rs); if (p) burst(rs, cx(p), p.getY() + p.getHeight() / 2, { n: 40, color: [0xffffff, 0xffd36a, 0xfff4c0], speed: 420, life: 1.0, grav: -120, size: 7 });
        } }),
        A('Seu escudo agora carrega a bênção da Égide: ele aguenta cinco golpes.'),
        A('Atravesse o templo. Ares espera por você na arena. Que a sabedoria guie sua lança.'),
      ], () => { toast('Bênção de Atena: escudo com 5 de defesa (segure Q)', 3.4); saveProgress(rs, 'dentro_do_templo'); });
    });
  }
  function hurtFlashGold() {
    buildUI(); const h = UI.hurt; const bg = h.style.background;
    h.style.background = 'radial-gradient(ellipse at center, rgba(255,240,180,.55) 0%, rgba(255,210,90,.25) 60%, rgba(255,200,80,0) 100%)';
    h.style.transition = 'none'; h.style.opacity = 1; void h.offsetWidth; h.style.transition = 'opacity 1.2s ease'; h.style.opacity = 0;
    setTimeout(() => { h.style.background = bg; }, 1300);
  }

  // ---------------------------------------------------------------- crônica (pausa)
  function chronicleLine(rs) {
    const ch = chapterOf(rs);
    return 'Capítulo ' + ch[0] + ' — ' + ch[1] + '<br><span style="color:#d9c49a">Dracmas da Coruja: ' + AGE.stats.coins.length + '/' + COIN_TOTAL +
      ' &nbsp;•&nbsp; Espartanos: ' + AGE.stats.kills + ' &nbsp;•&nbsp; Tempo: ' + fmtTime(AGE.stats.t) + '</span>';
  }
  function fmtTime(s) { s = Math.floor(s || 0); const m = Math.floor(s / 60), h = Math.floor(m / 60); return (h ? h + 'h ' : '') + (m % 60) + 'min ' + String(s % 60).padStart(2, '0') + 's'; }

  // ---------------------------------------------------------------- EPÍLOGO
  const EPI_CSS = `
  .age-epi { position: fixed; inset: 0; z-index: 70; display: none; overflow: hidden; background: #1a0f1f; pointer-events: auto; font-family: 'AgeBody', 'AgePixel', monospace; color: #f6ead0; }
  .age-epi.on { display: block; }
  .age-epi svg.sky { position: absolute; inset: 0; width: 100%; height: 100%; }
  .age-epi .sun { transition: transform 40s linear; }
  .age-epi.on .sun { transform: translateY(120px); }
  .age-epi .hero { position: absolute; left: 50%; bottom: 7vh; height: 40vh; transform: translateX(-50%) translateY(30px); opacity: 0; image-rendering: pixelated;
    transition: opacity 1.4s, transform 1.4s; filter: drop-shadow(0 0 18px rgba(255,200,90,.45)); }
  .age-epi .hero.in { opacity: 1; transform: translateX(-50%) translateY(0); }
  .age-epi .wreath { position: absolute; left: 50%; bottom: calc(7vh + 31vh); width: 15vh; transform: translateX(-50%) scale(.3); opacity: 0; transition: opacity 1s, transform 1.2s cubic-bezier(.2,1.6,.4,1); }
  .age-epi .wreath.in { opacity: 1; transform: translateX(-50%) scale(1); }
  .age-epi .owl { position: absolute; top: 18vh; left: -12vw; width: 9vh; image-rendering: pixelated; opacity: 0; }
  .age-epi .owl.fly { animation: ageOwl 7s ease-in-out forwards; }
  @keyframes ageOwl { 0% { left: -12vw; top: 28vh; opacity: 1; } 45% { left: 46vw; top: 10vh; } 60% { left: 50vw; top: 14vh; } 100% { left: 110vw; top: 4vh; opacity: 1; } }
  .age-epi .txt { position: absolute; left: 50%; top: 6vh; transform: translateX(-50%); width: min(86vw, 1100px); text-align: center; font-size: max(17px, 2vw); line-height: 1.45;
    text-shadow: 2px 2px 0 #000, 0 0 12px rgba(0,0,0,.8); min-height: 6em; }
  .age-epi .txt b { color: #ffd36a; font-weight: normal; }
  .age-epi .who { display: block; font-family: 'AgePixel', monospace; color: #ffd36a; font-size: .7em; letter-spacing: .2em; margin-bottom: .4em; }
  .age-epi .nx { position: absolute; right: 3vw; bottom: 3vh; font-family: 'AgePixel', monospace; font-size: max(12px, 1vw); color: #ffd36a; opacity: 0; animation: ageBlink 1.2s infinite; }
  .age-epi .nx.on { opacity: 1; }
  .age-epi .skip { position: absolute; left: 3vw; bottom: 3vh; font-family: 'AgePixel', monospace; font-size: max(11px, .9vw); color: rgba(255,255,255,.55); }
  .age-epi .card { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; background: rgba(10,6,4,.78); opacity: 0; pointer-events: none; transition: opacity .8s; }
  .age-epi .card.on { opacity: 1; pointer-events: auto; }
  .age-epi .card h1 { font-family: 'AgePixel', monospace; font-weight: normal; color: #ffd36a; font-size: max(40px, 7vw); margin: 0; letter-spacing: .2em; text-shadow: 5px 5px 0 #000, 0 0 40px rgba(255,150,40,.6); }
  .age-epi .card h2 { font-family: 'AgePixel', monospace; font-weight: normal; color: #ffd36a; font-size: max(20px, 2.6vw); margin: 0 0 2vh; letter-spacing: .12em; text-shadow: 3px 3px 0 #000; }
  .age-epi .card .sub { font-size: max(15px, 1.5vw); margin-top: 1.5vh; color: #f6ead0; }
  .age-epi .stats { display: grid; grid-template-columns: auto auto; gap: .8vh 3vw; font-size: max(15px, 1.5vw); margin: 1vh 0 2vh; text-align: left; }
  .age-epi .stats span:nth-child(2n) { color: #ffd36a; text-align: right; }
  .age-epi .rank { font-family: 'AgePixel', monospace; font-size: max(18px, 2.2vw); color: #fff3c4; margin: 1vh 0 .5vh; text-shadow: 3px 3px 0 #000; }
  .age-epi .stars { font-size: max(26px, 3vw); color: #ffd36a; letter-spacing: .3em; }
  .age-epi .stars i { font-style: normal; opacity: .25; } .age-epi .stars i.on { opacity: 1; text-shadow: 0 0 12px #ffb02e; }
  .age-epi .roll { position: absolute; left: 0; right: 0; top: 100%; text-align: center; font-size: max(16px, 1.7vw); line-height: 1.8; }
  .age-epi .roll.go { animation: ageRoll 26s linear forwards; }
  @keyframes ageRoll { from { transform: translateY(0); } to { transform: translateY(calc(-100% - 110vh)); } }
  .age-epi .roll h3 { font-family: 'AgePixel', monospace; font-weight: normal; color: #ffd36a; font-size: max(14px, 1.3vw); letter-spacing: .2em; margin: 5vh 0 .5vh; }
  .age-epi .btns { width: min(80vw, 420px); margin-top: 2vh; }
  .age-epi .spark { position: absolute; width: 6px; height: 6px; background: #ffd36a; box-shadow: 0 0 8px #ffb02e; animation: ageSpark 3s linear forwards; }
  @keyframes ageSpark { from { transform: translateY(0); opacity: 1; } to { transform: translateY(-40vh); opacity: 0; } }
  .age-shield.aegis { border-color: #fff3c4; box-shadow: 0 0 14px rgba(255,211,106,.6); }
  `;
  try { const s0 = document.createElement('style'); s0.id = 'age-epi-css'; s0.textContent = EPI_CSS; (document.head || document.documentElement).appendChild(s0); } catch (e) {}
  function epilogueSkySVG() {
    let cols = '';
    for (let i = 0; i < 8; i++) cols += `<rect x="${1102 + i * 26}" y="268" width="13" height="62" fill="#3a1f2c"/>`;
    let houses = '';
    for (let i = 0; i < 26; i++) { const x = i * 80 - 30, h = 40 + ((i * 37) % 60); houses += `<rect x="${x}" y="${560 - h}" width="70" height="${h + 80}" fill="#2a1622"/><rect x="${x + 14}" y="${575 - h}" width="10" height="12" fill="#ffb35c" opacity="${(i % 3) ? 0.85 : 0.3}"/>`; }
    let olives = '';
    [[90, 600], [260, 620], [1650, 610], [1820, 595]].forEach(([x, y]) => { olives += `<rect x="${x - 5}" y="${y}" width="10" height="70" fill="#1c0f14"/><ellipse cx="${x}" cy="${y}" rx="60" ry="34" fill="#22141b"/><ellipse cx="${x - 30}" cy="${y + 12}" rx="34" ry="22" fill="#22141b"/>`; });
    return `<svg class="sky" viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">
      <defs><linearGradient id="eg1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a2466"/><stop offset=".38" stop-color="#c9517a"/><stop offset=".62" stop-color="#f7a35a"/><stop offset=".8" stop-color="#ffd98a"/></linearGradient>
      <radialGradient id="eg2"><stop offset="0" stop-color="#fff6c8"/><stop offset=".5" stop-color="#ffd27a" stop-opacity=".7"/><stop offset="1" stop-color="#ffd27a" stop-opacity="0"/></radialGradient>
      <linearGradient id="eg3" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f7a65a"/><stop offset="1" stop-color="#6b2d4a"/></linearGradient></defs>
      <rect width="1920" height="1080" fill="url(#eg1)"/>
      <g class="sun"><circle cx="1500" cy="420" r="260" fill="url(#eg2)"/><circle cx="1500" cy="420" r="92" fill="#fff1b8"/></g>
      <rect y="520" width="1920" height="120" fill="url(#eg3)" opacity=".85"/>
      <path d="M0 640 L0 480 Q300 430 520 470 T900 420 L980 330 L1380 330 L1460 420 Q1700 440 1920 470 L1920 640 Z" fill="#4a2338"/>
      <rect x="1080" y="318" width="240" height="14" fill="#3a1f2c"/>${cols}<rect x="1080" y="330" width="240" height="12" fill="#3a1f2c"/><polygon points="1072,268 1328,268 1200,222" fill="#3a1f2c"/>
      ${houses}${olives}
      <rect y="640" width="1920" height="440" fill="#1c0f16"/>
      <g fill="#120a0f">${Array.from({ length: 34 }, (_, i) => `<circle cx="${i * 58 + 10}" cy="${700 + (i % 3) * 8}" r="${16 + (i % 4) * 2}"/><rect x="${i * 58 - 8}" y="${712 + (i % 3) * 8}" width="36" height="90" rx="12"/>`).join('')}</g>
      <g fill="#2b1420" opacity=".9">${[[300, 180], [380, 150], [430, 200]].map(([x, y]) => `<path d="M${x} ${y} q12 -10 24 0 q12 -10 24 0" stroke="#2b1420" stroke-width="5" fill="none"/>`).join('')}</g>
    </svg>`;
  }
  const WREATH_SVG = `<svg viewBox="0 0 120 70" xmlns="http://www.w3.org/2000/svg">${Array.from({ length: 9 }, (_, i) => {
    const a = Math.PI * (0.08 + i * 0.1), x = 60 - Math.cos(a) * 48, y = 62 - Math.sin(a) * 46, x2 = 60 + Math.cos(a) * 48;
    return `<ellipse cx="${x}" cy="${y}" rx="11" ry="5" fill="#7fae3a" stroke="#3d5a14" stroke-width="2" transform="rotate(${-a * 57 + 40} ${x} ${y})"/><ellipse cx="${x2}" cy="${y}" rx="11" ry="5" fill="#7fae3a" stroke="#3d5a14" stroke-width="2" transform="rotate(${a * 57 - 40} ${x2} ${y})"/>`;
  }).join('')}<circle cx="60" cy="16" r="4" fill="#ffd36a"/></svg>`;

  function rankOf(n, c, d) {
    if (n >= 9 && c >= COIN_TOTAL && d <= 1) return ['Lenda de Atenas', 3];
    if ((n >= 6 && c >= 4) || d === 0) return ['Herói de Atenas', 2];
    return ['Defensor de Atenas', 1];
  }
  function startEnding(rs, read) {
    const S = AGE.stats, coins = S.coins.length, d = AGE.deaths || 0;
    const [rank, stars] = rankOf(read, coins, d);
    LS.del('save');
    const best = LS.get('completed', null);
    LS.set('completed', { rank, stars, t: Date.now(), best: Math.max(stars, (best && best.stars) || 0) });
    if (!document.getElementById('age-epi-css')) { const s = document.createElement('style'); s.id = 'age-epi-css'; s.textContent = EPI_CSS; document.head.appendChild(s); }
    const el = document.createElement('div'); el.className = 'age-epi';
    const heroImg = objImage(null, 'Gladiador') || resFile('Guerreiro Pixel com Escudo Dourado.png');
    el.innerHTML = epilogueSkySVG() + `<img class="owl" src="${OWL_SVG}"><div class="wreath">${WREATH_SVG}</div>` +
      (heroImg ? `<img class="hero" src="${encodeURI(heroImg)}">` : '') +
      `<div class="txt"></div><div class="nx">ENTER ▸</div><div class="skip">${AGE.isTouch ? 'Toque para avançar' : 'Enter / Espaço: avançar   •   Esc: pular'}</div>
      <div class="card c-fim"><h1>FIM</h1><div class="sub">obrigado por jogar Age of Atenas</div></div>
      <div class="card c-stats"><h2>CRÔNICA DE ${HERO.toUpperCase()}</h2><div class="rank"></div><div class="stars"></div><div class="stats"></div><div class="btns"></div></div>
      <div class="roll"></div>`;
    document.body.appendChild(el);
    void el.offsetWidth; el.classList.add('on');
    document.body.style.cursor = 'default';
    const q = (s) => el.querySelector(s);
    const slides = [
      { t: 'Com Ares derrotado, os espartanos voltaram para casa sem lutar.' },
      { t: 'Atenas festejou por sete dias. Nas ruas, na Ágora e no teatro, todos falavam de <b>' + HERO + '</b>.', fn: () => q('.hero') && q('.hero').classList.add('in') },
      { t: 'No alto da Acrópole, diante do povo, uma coruja cruzou o céu ao pôr do sol...', fn: () => { q('.owl').classList.add('fly'); SFX.heal(); } },
      { who: 'ATENA', t: 'Você protegeu minha cidade com coragem — e com sabedoria. Receba a coroa de oliveira, herói de Atenas.', fn: () => { q('.wreath').classList.add('in'); SFX.fanfare(); sparks(24); } },
      coins >= COIN_TOTAL
        ? { who: 'ATENA', t: 'E das oito dracmas da coruja, nenhuma escapou dos seus olhos. Nada passa despercebido pela coruja... nem por você.' }
        : { t: 'Dizem que ainda há <b>' + (COIN_TOTAL - coins) + '</b> dracma' + (COIN_TOTAL - coins > 1 ? 's' : '') + ' da coruja perdida' + (COIN_TOTAL - coins > 1 ? 's' : '') + ' pela cidade, esperando por quem tiver olhos atentos.' },
      { t: 'Com os cinco artefatos divinos, ' + HERO + ' venceu o Minotauro, Ártemis, Hades, Afrodite e Poseidon, passou no <b>julgamento de Zeus</b> e derrotou <b>Ares no Monte Olimpo</b>.' },
      ...characterSlides(),
      { t: 'Nos anos seguintes, Atenas viveu sua <b>Era de Ouro</b>: o Partenon foi erguido, a democracia cresceu e filósofos como Sócrates mudaram o mundo.' },
      { t: 'Mas Ares tinha razão em uma coisa: a guerra voltaria. Em 431 a.C., Atenas e Esparta começaram a longa <b>Guerra do Peloponeso</b>...' },
      { t: 'A guerra durou até 404 a.C. e terminou com a derrota de Atenas. Em 338 a.C., Filipe II da Macedônia venceu as cidades gregas em <b>Queroneia</b>.' },
      { t: 'Seu filho, <b>Alexandre, o Grande</b>, levou a cultura grega até o Egito e a Ásia. Em 146 a.C., <b>Roma</b> conquistou a Grécia — e os romanos iam estudar filosofia... em Atenas.' },
      { t: 'Hoje Atenas é a <b>capital da Grécia</b>. O Partenon ainda está de pé na Acrópole, e a palavra <b>democracia</b> é usada no mundo inteiro.' },
      { t: '...mas essa já é outra história.' },
    ];
    let i = -1, typing = null, shown = 0, full = true, stage = 'slides', lastAdv = 0;
    function sparks(n) { for (let k = 0; k < n; k++) setTimeout(() => { const s = document.createElement('i'); s.className = 'spark'; s.style.left = rand(30, 70) + 'vw'; s.style.top = rand(40, 75) + 'vh'; el.appendChild(s); setTimeout(() => s.remove(), 3100); }, k * 90); }
    function show() {
      const s = slides[i]; if (s.fn) s.fn();
      const plain = s.t.replace(/<[^>]+>/g, ''); shown = 0; full = false; q('.nx').classList.remove('on');
      clearInterval(typing);
      typing = setInterval(() => {
        shown += 1;
        if (shown % 3 === 0) SFX.blip(false);
        if (shown >= plain.length) { finish(); return; }
        q('.txt').innerHTML = (s.who ? '<span class="who">' + s.who + '</span>' : '') + esc(plain.slice(0, shown));
      }, 45);
    }
    function finish() { clearInterval(typing); full = true; const s = slides[i]; q('.txt').innerHTML = (s.who ? '<span class="who">' + s.who + '</span>' : '') + s.t; q('.nx').classList.add('on'); }
    function next() {
      if (stage !== 'slides') return;
      if (!full) return finish();
      i++;
      if (i >= slides.length) return toFim();
      show();
    }
    function toFim() {
      stage = 'fim'; clearInterval(typing); q('.txt').innerHTML = ''; q('.nx').classList.remove('on'); q('.skip').style.display = 'none';
      q('.c-fim').classList.add('on'); SFX.victory(); sparks(40);
      setTimeout(toCredits, 4200);
    }
    function toCredits() {
      stage = 'credits'; q('.c-fim').classList.remove('on');
      q('.roll').innerHTML = `<h3>AGE OF ATENAS</h3><div>uma aventura na Grécia Antiga</div>
        <h3>CRIAÇÃO, ARTE E CENÁRIOS</h3><div>@Redzinho09</div>
        <h3>HERÓI</h3><div>${HERO}, o hoplita</div>
        <h3>ELENCO</h3><div>Atena, deusa da sabedoria</div><div>Ares, deus da guerra</div><div>Leandros, guerreiro de Atenas</div><div>Glaukê, a corujinha</div><div>Sócrates • Ágata • Hermon • Dafne</div><div>Os espartanos (que voltaram para casa)</div>
        <h3>HISTÓRIA</h3><div>Atenas, século V antes de Cristo</div><div>Maratona (490 a.C.) • Salamina (480 a.C.) • Partenon (447 a.C.)</div><div>Teatro de Dionísio • Assembleia na Pnyx • Porto do Pireu</div><h3>NAS MEMÓRIAS</h3><div>Teodoro, pai de Nikias • Temístocles • Péricles • Fídias • Aspásia</div><div>Ésquilo • Sófocles • Eurípides • Aristófanes • Sócrates</div>
        <h3>VERSÃO 1.3</h3><div>história expandida, música, sons, cutscenes e novo final</div><div>feitos com a ajuda do Claude</div>
        <h3>MOTOR</h3><div>GDevelop</div>
        <h3>E VOCÊ</h3><div>obrigado por jogar!</div>`;
      q('.roll').classList.add('go'); Music.play('fim');
      setTimeout(toStats, 15000);
    }
    function toStats() {
      if (stage === 'stats') return; stage = 'stats';
      q('.roll').style.display = 'none'; q('.c-fim').classList.remove('on');
      q('.rank').textContent = rank;
      q('.stars').innerHTML = [1, 2, 3].map((k) => '<i class="' + (k <= stars ? 'on' : '') + '">★</i>').join('');
      const row = (a, b) => '<span>' + a + '</span><span>' + b + '</span>';
      q('.stats').innerHTML = row('Tempo de jogo', fmtTime(S.t)) + row('Espartanos derrotados', S.kills) + row('Flechas disparadas', S.arrows) +
        row('Golpes bloqueados', S.blocks) + row('Quedas em batalha', d) + row('Dracmas da Coruja', coins + ' / ' + COIN_TOTAL) + row('Pergaminhos de Atenas', codexCount() + ' / ' + CODEX.length) + row('Nível', E().lv) + row('Conquistas', ACH.filter((x) => E().ach[x.id]).length + ' / ' + ACH.length) + row('Baús', CHESTS.filter((c) => E().chests[c.id]).length + ' / ' + CHESTS.length) + row('Missões secundárias', ['socrates', 'owl', 'hermon'].filter((k) => AGE.story[k] === 'done').length + ' / 3') + row('Dificuldade', D().name);
      q('.c-stats').classList.add('on'); SFX.fanfare();
      openMenu(q('.c-stats'), [
        { label: 'Jogar de novo', action: () => { leave(); goScene(rs, 'tela_inicio', true); } },
        { label: 'Menu principal', action: () => { leave(); goScene(rs, 'tela_inicio', true); } },
      ]);
    }
    function leave() { window.removeEventListener('keydown', onKey, true); el.removeEventListener('pointerdown', onTap); closeMenu(); clearInterval(typing); el.classList.remove('on'); setTimeout(() => el.remove(), 400); }
    function skipAll() { if (stage === 'slides') { clearInterval(typing); toFim(); } else if (stage === 'fim' || stage === 'credits') toStats(); }
    function onKey(e) {
      if (activeMenu) return; // stats buttons handled by the menu
      const k = e.code;
      if (k === 'Enter' || k === 'Space' || k === 'KeyE') { e.preventDefault(); e.stopImmediatePropagation(); if (now() - lastAdv > 0.2) { lastAdv = now(); stage === 'slides' ? next() : skipAll(); } }
      else if (k === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); skipAll(); }
    }
    function onTap(e) { if (activeMenu || e.target.closest('.age-btn')) return; stage === 'slides' ? next() : skipAll(); }
    window.addEventListener('keydown', onKey, true); el.addEventListener('pointerdown', onTap);
    setTimeout(next, 1400);
  }
  AGE.startEnding = (read) => curScene && startEnding(curScene, read || 0);


  // ================================================================ v1.4 — CONTROLES PC + CELULAR, DIFICULDADE
  const DIFF = {
    facil: { name: 'Fácil', cd: 1.5, wind: 1.35, hp: -1, ares: 22, apples: 3, desc: 'Inimigos mais lentos, mais tempo de proteção depois de levar dano e mais maçãs.' },
    normal: { name: 'Normal', cd: 0.9, wind: 1, hp: 0, ares: 30, apples: 2, desc: 'A aventura como ela foi pensada.' },
    dificil: { name: 'Difícil', cd: 0.65, wind: 0.8, hp: 2, ares: 40, apples: 1, desc: 'Espartanos mais resistentes, Ares com mais vida e quase nada de ajuda.' },
  };
  const D = () => DIFF[AGE.flags.diff] || DIFF.normal;
  const IS_TOUCH = ('ontouchstart' in window) || (navigator.maxTouchPoints || 0) > 0 || (window.matchMedia && matchMedia('(pointer: coarse)').matches);
  AGE.lastInput = IS_TOUCH ? 'touch' : 'key';
  if (!settings.touchUI) settings.touchUI = 'auto';
  function touchUIOn() {
    if (settings.touchUI === 'on') return true;
    if (settings.touchUI === 'off') return false;
    return AGE.lastInput === 'touch';
  }
  window.addEventListener('touchstart', () => { AGE.lastInput = 'touch'; }, { passive: true, capture: true });
  window.addEventListener('keydown', (e) => { if (!e.repeat && e.isTrusted) AGE.lastInput = 'key'; }, true);
  window.addEventListener('mousemove', (e) => { if (e.movementX || e.movementY) { if (AGE.lastInput === 'touch' && !IS_TOUCH) AGE.lastInput = 'key'; } }, true);

  // ataque direto com a lança (J, clique esquerdo, botão LANÇA): funciona até perto de portas e pessoas
  const ATK_SCENES = ['jogo_Mara', 'boss_figth'];
  function doAttack(rs) {
    const st = rs && rs.__age, p = rs && player(rs);
    if (!p || !st || ATK_SCENES.indexOf(rs.getName()) === -1) return;
    if (st.cut || st.dlg || st.dead || st.shield || st.draw || st.locked) return;
    const v = p.getVariables().get('ataque');
    if (!v.getAsBoolean()) v.setBoolean(true);
  }
  function faceCursor(rs) {
    const p = player(rs), g = getGame(); if (!p || !g) return;
    const inp = g.getInputManager(); const pos = rs.getLayer('').convertCoords(inp.getCursorX(), inp.getCursorY());
    if (Math.abs(pos[0] - cx(p)) > 20) p.flipX(pos[0] < cx(p));
  }
  function tapKey(k) { const inp = im(); if (!inp) return; inp.onKeyPressed(k, 0); setTimeout(() => inp.onKeyReleased(k, 0), 70); }
  window.addEventListener('mousedown', (e) => {
    if (e.target && e.target.tagName !== 'CANVAS') return;
    const rs = curScene; if (!rs || activeMenu || AGE._ending || !isGameplay(rs.getName()) || AGE.lastInput === 'touch') return;
    const st = rs.__age || {};
    if (st.cut || st.dlg) { tapKey(13); return; }
    if (e.button === 0) { faceCursor(rs); doAttack(rs); }
    else if (e.button === 2) { faceCursor(rs); tapKey(70); }
  }, true);
  window.addEventListener('keydown', (e) => {
    if (e.repeat || activeMenu || AGE._ending) return;
    if (e.code === 'KeyJ') { doAttack(curScene); e.stopImmediatePropagation(); }
    if (e.code === 'KeyC' && curScene && curScene.getName() === 'tela_inicio') openControls();
  }, true);

  // "clique para jogar" quando o jogo roda dentro de uma página (o teclado só funciona depois do clique)
  (function focusGate() {
    let inFrame = false; try { inFrame = window.self !== window.top; } catch (e) { inFrame = true; }
    if (!inFrame || IS_TOUCH) return;
    const mk = () => {
      if (document.getElementById('age-gate')) return;
      const g = document.createElement('div'); g.id = 'age-gate';
      g.style.cssText = 'position:fixed;inset:0;z-index:90;display:flex;align-items:center;justify-content:center;background:rgba(10,6,4,.55);cursor:pointer;font-family:AgePixel,monospace;color:#ffd36a;font-size:max(20px,2.4vw);text-shadow:3px 3px 0 #000;letter-spacing:.1em';
      g.innerHTML = '<div style="text-align:center">CLIQUE PARA JOGAR<div style="font-size:.5em;color:#f6ead0;margin-top:1.4vh;letter-spacing:.05em">teclado e mouse · no celular, toque na tela</div></div>';
      g.addEventListener('mousedown', (e) => { e.stopPropagation(); e.preventDefault(); try { window.focus(); } catch (x) {} Audio.init(); g.remove(); });
      document.body.appendChild(g);
    };
    if (document.body) mk(); else document.addEventListener('DOMContentLoaded', mk);
  })();

  // ---------------------------------------------------------------- tela de controles
  function controlsHTML() {
    const k = (s) => '<span class="age-key">' + s + '</span>';
    return `<div style="display:grid;grid-template-columns:1fr 1fr;gap:2vw;text-align:left;font-size:max(12px,1vw);line-height:1.9">
      <div><div style="color:#ffd36a;margin-bottom:.6vh">COMPUTADOR</div>
        ${k('A')}${k('D')} ou setas — andar<br>${k('W')} ou ${k('ESPAÇO')} — pular<br>${k('J')} ou clique esquerdo — lança<br>clique direito, ${k('F')} ou ${k('L')} — arco<br>
        ${k('Q')} ou ${k('S')} (segurar) — escudo<br>${k('E')} — falar / entrar / pegar<br>${k('ENTER')} — avançar diálogo<br>${k('TAB')} inventário · ${k('M')} mapa · ${k('ESC')} pausa</div>
      <div><div style="color:#ffd36a;margin-bottom:.6vh">CELULAR</div>
        ◀ ▶ — andar<br>PULAR — pular<br>LANÇA — atacar<br>ARCO — atirar flecha<br>ESCUDO (segurar) — defender<br>OK — falar, entrar e avançar diálogo<br>PAUSA · MAPA · BOLSA<br>
        <div style="color:#ffd36a;margin-top:1vh">CONTROLE</div>A pula · X lança · RB arco · LB escudo · Start pausa</div></div>`;
  }
  function openControls(back) {
    buildUI();
    let pnl = document.querySelector('.age-ctrl');
    if (!pnl) {
      pnl = document.createElement('div'); pnl.className = 'age-panel age-ctrl';
      pnl.innerHTML = '<div class="age-box" style="max-width:min(92vw,1000px)"><h1>CONTROLES</h1><div class="lst"></div><div class="btns" style="margin-top:2vh"></div></div>';
      UI.root.appendChild(pnl);
    }
    pnl.querySelector('.lst').innerHTML = controlsHTML();
    const TL = { auto: 'Automático', on: 'Sempre', off: 'Nunca' };
    openMenu(pnl, [
      { label: () => 'Botões na tela: ' + TL[settings.touchUI], action: () => { settings.touchUI = settings.touchUI === 'auto' ? 'on' : settings.touchUI === 'on' ? 'off' : 'auto'; saveSettings(); } },
      { label: 'Voltar', action: () => { closeMenu(); if (back) back(); } },
    ], { onEsc: () => { closeMenu(); if (back) back(); } });
  }
  AGE.openControls = openControls;
  // botão "CONTROLES" na tela inicial
  function titleControlsButton(show) {
    let b = document.getElementById('age-ctrl-btn');
    if (!b) {
      b = document.createElement('button'); b.id = 'age-ctrl-btn'; b.className = 'age-btn'; b.textContent = 'CONTROLES';
      b.style.cssText = 'position:fixed;right:2vw;top:2.5vh;width:auto;z-index:55;font-size:max(12px,1.1vw);padding:1vh 1.4vw';
      b.addEventListener('click', (e) => { e.stopPropagation(); Audio.init(); SFX.select(); openControls(); });
      document.body.appendChild(b);
    }
    b.style.display = show ? 'block' : 'none';
  }
  // escolha de dificuldade antes de um jogo novo
  function chooseDifficulty(rs) {
    buildUI();
    let pnl = document.querySelector('.age-diffp');
    if (!pnl) {
      pnl = document.createElement('div'); pnl.className = 'age-panel age-diffp';
      pnl.innerHTML = '<div class="age-box"><h1>DIFICULDADE</h1><p class="ds" style="min-height:3em;max-width:36vw;margin:0 auto 1.5vh"></p><div class="btns"></div></div>';
      UI.root.appendChild(pnl);
    }
    const ds = pnl.querySelector('.ds');
    const keys = ['facil', 'normal', 'dificil'];
    const cancel = () => { closeMenu(); const t = rs.__age && rs.__age.title; if (t) t.used = false; };
    openMenu(pnl, keys.map((k) => ({ label: DIFF[k].name, action: () => { closeMenu(); startNew(rs, k); } }))
      .concat([{ label: 'Voltar', action: cancel }]), { onEsc: cancel });
    activeMenu.sel = 1; activeMenu.render();
    const upd = () => { if (!activeMenu || activeMenu.panel !== pnl) return clearInterval(iv); const k = keys[activeMenu.sel]; ds.textContent = k ? DIFF[k].desc : 'Voltar para a tela inicial.'; };
    const iv = setInterval(upd, 80); upd();
  }


  // ================================================================ v1.5 — MAIS HISTÓRIA: MISSÕES, NOITE, PERSONAGENS
  AGE.story = AGE.story || {};
  const SQ = () => AGE.story;
  const noEnemiesLeft = (rs) => !((rs.__age && rs.__age.enemies) || []).some((e) => e.state !== 'dead');
  const SOC_IMG = () => resFile('Male Character 4_Walking Down_1.png');
  const say = (name, text, extra) => Object.assign({ who: 'npc', name, img: SOC_IMG(), text }, extra || {});

  // ---------------------------------------------------------------- Sócrates: as três perguntas
  const QUIZ = [
    { q: 'Que presente fez os atenienses escolherem Atena como protetora da cidade?', a: ['Uma fonte de água salgada', 'A oliveira', 'Um cavalo de bronze'], ok: 1,
      yes: 'Exato! Poseidon deu água salgada; Atena deu a oliveira: alimento, azeite e madeira.' },
    { q: 'Como se chama o governo em que os próprios cidadãos votam as leis, criado aqui em Atenas?', a: ['Monarquia', 'Tirania', 'Democracia'], ok: 2,
      yes: 'Democracia: "poder do povo". Mas lembre: mulheres, estrangeiros e escravizados não votavam.' },
    { q: 'Qual animal aparecia gravado nas moedas de Atenas?', a: ['A coruja', 'O leão', 'O golfinho'], ok: 0,
      yes: 'A coruja de Atena! Por isso chamamos nossas dracmas de "corujas".' },
  ];
  function quizPanel() {
    buildUI();
    let pnl = document.querySelector('.age-quiz');
    if (!pnl) {
      pnl = document.createElement('div'); pnl.className = 'age-panel age-quiz';
      pnl.innerHTML = '<div class="age-box" style="max-width:min(90vw,820px)"><h1 style="font-size:max(20px,2.2vw)">SÓCRATES PERGUNTA</h1><div class="n" style="color:#d9c49a;font-size:max(11px,.9vw);margin-bottom:1vh"></div><p class="qq"></p><div class="btns"></div></div>';
      UI.root.appendChild(pnl);
    }
    return pnl;
  }
  function askQuestion(rs, i) {
    const st = rs.__age, Q = QUIZ[i], pnl = quizPanel();
    st.quiz = true;
    pnl.querySelector('.n').textContent = 'PERGUNTA ' + (i + 1) + ' DE ' + QUIZ.length;
    pnl.querySelector('.qq').textContent = Q.q;
    const end = () => { st.quiz = false; };
    openMenu(pnl, Q.a.map((txt, k) => ({ label: txt, action: () => {
      closeMenu(); end();
      if (k === Q.ok) {
        SFX.pickup();
        startDialogue(rs, [say('Sócrates, o filósofo', Q.yes)], () => {
          if (i + 1 < QUIZ.length) askQuestion(rs, i + 1);
          else {
            SQ().socrates = 'done'; SFX.fanfare(); saveProgress(rs, 'jogo_Mara');
            startDialogue(rs, [say('Sócrates, o filósofo', 'Três respostas certas! Você pensa antes de agir, ' + HERO + '. Isso é sabedoria.'),
              say('Sócrates, o filósofo', 'Leve este pergaminho. Quem pensa rápido também mira rápido.'),
            ], () => toast('Pergaminho de Sócrates: o arco recarrega mais rápido!', 3));
          }
        });
      } else {
        SFX.deny();
        startDialogue(rs, [say('Sócrates, o filósofo', 'Hmm... tem certeza? Quem pergunta não erra para sempre. Pense outra vez!')], () => askQuestion(rs, i));
      }
    } })), { onEsc: () => { closeMenu(); end(); startDialogue(rs, [say('Sócrates, o filósofo', 'Volte quando quiser. As perguntas não fogem!')]); } });
  }

  // ---------------------------------------------------------------- Dafne: a corujinha Glaukê
  const OWL_PERCH_X = 7350;
  function owlGraphic() {
    const g = new PIXI.Graphics(), px = (x, y, w, h, c) => { g.beginFill(c); g.drawRect(x * 4, y * 4, w * 4, h * 4); g.endFill(); };
    px(-4, -6, 8, 10, 0xb8b2a0); px(-5, -8, 2, 3, 0xb8b2a0); px(3, -8, 2, 3, 0xb8b2a0);
    px(-3, -5, 3, 3, 0xfff6d0); px(1, -5, 3, 3, 0xfff6d0); px(-2, -4, 1, 1, 0x000000); px(2, -4, 1, 1, 0x000000);
    px(-1, -2, 2, 1, 0xe08a1a); px(-3, 0, 6, 3, 0x8f8a7a); px(-2, 4, 1, 1, 0xe08a1a); px(1, 4, 1, 1, 0xe08a1a);
    g.wing = new PIXI.Graphics(); g.wing.beginFill(0x8f8a7a); g.wing.drawRect(-24, -8, 10, 18); g.wing.drawRect(14, -8, 10, 18); g.wing.endFill(); g.addChild(g.wing);
    g.scale.set(1.6); return g;
  }
  function updateOwl(rs, dt, input) {
    const st = rs.__age, p = player(rs), S = SQ(); if (!p || typeof PIXI === 'undefined') return false;
    const layer = fxLayer(rs); if (!layer) return false;
    const name = rs.getName();
    // corujinha empoleirada esperando ser encontrada
    if (name === 'jogo_Mara' && S.owl === 'asked') {
      if (!st.owlPerch) { const g = owlGraphic(); g.x = OWL_PERCH_X; g.y = p.getAABB().max[1] - 70; g.zIndex = 9; layer.addChild(g); st.owlPerch = g; }
      const g = st.owlPerch; g.y += Math.sin(now() * 3) * 0.3; g.wing.scale.y = 0.6 + Math.abs(Math.sin(now() * 2)) * 0.2;
      if (Math.abs(cx(p) - OWL_PERCH_X) < 120 && !st.cut && !st.dlg && !st.dead) {
        st.extraPrompt = 'Pegar a corujinha';
        if (input.wasKeyJustPressed(69)) {
          input.clearAllPressedKeys(); g.destroy(); st.owlPerch = null; S.owl = 'found'; SFX.heal();
          burst(rs, OWL_PERCH_X, p.getY(), { n: 16, color: [0xffffff, 0xb8b2a0], speed: 200, life: 0.6, grav: 100, size: 5 });
          toast('Glaukê pousou no seu ombro! Leve-a de volta para Dafne.', 3); saveProgress(rs, 'jogo_Mara', { notify: false });
          return true;
        }
        return true;
      }
    } else if (st.owlPerch) { st.owlPerch.destroy(); st.owlPerch = null; }
    // corujinha companheira: segue o herói e voa até a dracma mais próxima
    if (S.owl === 'found' || S.owl === 'done') {
      if (!st.owlPet) { const g = owlGraphic(); g.zIndex = 13; g.x = cx(p); g.y = p.getY() - 60; layer.addChild(g); st.owlPet = g; }
      const g = st.owlPet, dir = p.isFlippedX() ? -1 : 1;
      let tx = cx(p) - dir * 70, ty = p.getY() - 40;
      const coin = S.owl === 'done' && (st.coins || []).reduce((b, k) => (!b || Math.abs(k.c.x - cx(p)) < Math.abs(b.c.x - cx(p)) ? k : b), null);
      if (coin && Math.abs(coin.c.x - cx(p)) < 1100) { tx = coin.c.x; ty = coin.c.y - 80; if (Math.random() < dt * 4) burst(rs, g.x, g.y, { n: 1, color: [0xfff4c0], speed: 20, life: 0.5, size: 4 }); }
      g.x += (tx - g.x) * Math.min(1, dt * 3); g.y += (ty + Math.sin(now() * 4) * 10 - g.y) * Math.min(1, dt * 3);
      g.scale.x = tx < g.x ? -1.6 : 1.6; g.wing.scale.y = 0.5 + Math.abs(Math.sin(now() * 14)) * 0.6;
    }
    return false;
  }

  // ---------------------------------------------------------------- Hermon: o desafio do escudo
  function updateHermon(rs) {
    const S = SQ();
    if (S.hermon === 'active' && AGE.stats.blocks - (S.hermonStart || 0) >= 3) {
      S.hermon = 'done'; SFX.fanfare();
      toast('Desafio de Hermon cumprido! "Lição do hoplita": o escudo se recupera 2x mais rápido.', 3.6);
      saveProgress(rs, curSaveScene(rs), { notify: false });
    }
  }

  // ---------------------------------------------------------------- falas dos moradores (versão 1.5)
  (function upgradeVillagers() {
    const V = (k) => VILLAGERS.find((v) => v.key === k);
    const soc = V('socrates'), daf = V('dafne'), her = V('hermon');
    const oldSoc = soc.lines;
    soc.lines = (rs) => {
      if (SQ().socrates === 'done') return [{ text: 'Meu jovem amigo! Continua pensando antes de agir? Ótimo. O arco agradece.' }];
      return oldSoc(rs).concat([{ text: 'Façamos assim: responda três perguntas sobre a nossa cidade. Se acertar, ganha um presente.' }]);
    };
    soc.after = (rs) => { if (SQ().socrates !== 'done') askQuestion(rs, 0); };
    daf.lines = (rs) => {
      const S = SQ();
      if (S.owl === 'done') return [{ text: 'A Glaukê gosta de você! Ela adora coisas brilhantes, sabia? Siga ela que você acha dracmas!' }];
      if (S.owl === 'found') return [
        { text: 'GLAUKÊ!!! Você achou ela!' }, { text: 'Hmm... ela não quer sair do seu ombro. Acho que ela escolheu você.' },
        { text: 'Pode ficar com ela! A Glaukê adora coisas brilhantes: ela vai te mostrar onde estão as dracmas perdidas!' }];
      const myth = [
        { text: 'Oi, ' + HERO + '! Sabia que Atena e Poseidon disputaram esta cidade?' },
        { text: 'Poseidon fez brotar uma fonte de água salgada. Atena plantou uma oliveira, e o povo escolheu a dela!' }];
      return (S.owl === 'asked' ? [] : myth).concat([
        { text: 'Mas... ' + HERO + ', minha corujinha Glaukê fugiu! Ela é cinza, pequenininha, de olhos amarelos.' },
        { text: 'Ela adora lugares altos. Acho que voou para perto do templo, no fim da cidade. Você me ajuda?' }]);
    };
    daf.after = (rs) => {
      const S = SQ();
      if (S.owl === 'found') { S.owl = 'done'; SFX.fanfare(); toast('Glaukê agora é sua companheira: ela voa até as dracmas próximas!', 3.4); saveProgress(rs, 'jogo_Mara'); }
      else if (!S.owl) { S.owl = 'asked'; toast('Missão: encontre a corujinha Glaukê perto do templo.', 3); saveProgress(rs, 'jogo_Mara', { notify: false }); }
    };
    const oldHer = her.lines;
    her.lines = (rs) => {
      const S = SQ();
      if (S.hermon === 'done') return [{ text: 'Eu vi! Bloqueou como um verdadeiro hoplita. Maratona teria orgulho de você, garoto.' },
        { text: 'Seu pai lutou ao meu lado na falange. Hoje, eu vejo ele em você.' }];
      if (S.hermon === 'active') return [{ text: 'Ainda faltam ' + Math.max(0, 3 - (AGE.stats.blocks - (S.hermonStart || 0))) + ' golpes bloqueados. Segure Q quando o inimigo atacar!' }];
      if (!quest(rs)) return oldHer(rs).concat([{ text: 'Quando a batalha chegar, me procure. Vou te ensinar uma lição de hoplita.' }]);
      return [{ text: 'A batalha chegou, garoto. Hora da lição!' },
        { text: 'Um hoplita não vence só atacando. Bloqueie três golpes inimigos com o escudo (Q) e eu te ensino o resto.' }];
    };
    her.after = (rs) => { const S = SQ(); if (quest(rs) && !S.hermon) { S.hermon = 'active'; S.hermonStart = AGE.stats.blocks; toast('Desafio de Hermon: bloqueie 3 golpes com o escudo (Q)', 3); } };
  })();

  // ---------------------------------------------------------------- o pergaminho do porão
  function onCapaPicked(rs) {
    if (rs.getName() !== 'Porão' || SQ().letter) return;
    SQ().letter = true;
    cutscene(rs, [{ wait: 0.8 },
      { say: 'Ao lado do capacete, escondido entre as ânforas, há um pergaminho com o selo de Esparta.', dur: 3.4 },
      { say: 'PERGAMINHO: "Escondam o capacete de Leandros. Sem seu líder, Atenas não resistirá. — A."', dur: 4.2 },
      { say: HERO.toUpperCase() + ': "A.?... Quem mandaria um espião até Atenas?"', dur: 3 },
    ], () => { toast('Leve o capacete (e o pergaminho) para Leandros.', 2.8); saveProgress(rs, 'jogo_Mara', { notify: false }); });
  }

  // ---------------------------------------------------------------- a noite antes da batalha
  function nightCutscene(rs) {
    buildUI();
    let n = UI.root.querySelector('.age-night');
    if (!n) {
      n = document.createElement('div'); n.className = 'age-night';
      n.style.cssText = 'position:absolute;inset:0;opacity:0;transition:opacity 1.6s;pointer-events:none;background:radial-gradient(circle at 55% 82%, rgba(255,150,50,.28) 0, rgba(255,120,40,0) 16%), linear-gradient(rgba(6,10,40,.78), rgba(10,12,40,.62))';
      UI.root.insertBefore(n, UI.root.firstChild);
    }
    const p = player(rs);
    cutscene(rs, [
      { fn: () => { n.style.opacity = 1; Music.play('temple'); } }, { wait: 1.8 },
      { title: 'A NOITE ANTES DA BATALHA', sub: 'FOGUEIRAS NA ÁGORA', dur: 3 },
      { say: 'Naquela noite, os atenienses acenderam fogueiras e contaram histórias.', dur: 3.2 },
      { fn: () => { if (p) burst(rs, cx(p) + 120, p.getAABB().max[1] - 10, { n: 30, color: [0xffb030, 0xff6a1a, 0xffe080], speed: 120, life: 1.4, angle: -Math.PI / 2, spread: 0.5, grav: -80, size: 6 }); } },
      { say: 'LEANDROS: "Seu pai lutou ao meu lado em Maratona, ' + HERO + '. Ele teria orgulho de você hoje."', dur: 4 },
      { say: 'HERMON: "Ares sempre odiou Atena. Na guerra de Troia, ela guiou a lança do herói Diomedes..."', dur: 4 },
      { say: 'HERMON: "...e o deus da guerra foi ferido por um mortal. Ares nunca esqueceu essa vergonha."', dur: 4 },
      { say: 'LEANDROS: "Agora ele quer a Égide, o escudo de Atena. Para se vingar dela — e de nós."', dur: 4 },
      { say: HERO.toUpperCase() + ': "Então amanhã eu termino o que Diomedes começou."', dur: 3.2 },
      { fn: () => { n.style.opacity = 0; Music.play('village'); SFX.horn(); } }, { wait: 1.8 },
      { say: 'O sol nasce sobre a Acrópole. É hora de ir ao Templo de Atena.', dur: 3 },
    ], () => { SQ().night = true; saveProgress(rs, 'jogo_Mara'); toast('Siga para o Templo de Atena, no fim da cidade!', 2.8); });
  }

  // ---------------------------------------------------------------- diário de missões
  function diaryHTML(rs) {
    const S = SQ(), st = (rs && rs.__age) || {}, ch = chapterOf(rs);
    const mark = (s) => s === 'done' ? '<b style="color:#8fdc6a">✔</b>' : s ? '<b style="color:#ffd36a">…</b>' : '<b style="color:#6a5a40">○</b>';
    const sideN = ['socrates', 'owl', 'hermon'].filter((k) => S[k] === 'done').length;
    const row = (m, t, d) => '<div style="margin:.7vh 0">' + m + ' ' + t + (d ? '<div style="color:#d9c49a;font-size:.85em;margin-left:1.6em">' + d + '</div>' : '') + '</div>';
    return '<div style="text-align:left;font-size:max(12px,1vw);line-height:1.5">' +
      '<div style="color:#ffd36a;margin-bottom:.5vh">HISTÓRIA PRINCIPAL — CAPÍTULO ' + ch[0] + ': ' + ch[1].toUpperCase() + '</div>' +
      row('<b style="color:#ffd36a">▸</b>', esc(objectiveFor(rs) || '—')) +
      '<div style="color:#ffd36a;margin:1.4vh 0 .5vh">MISSÕES SECUNDÁRIAS (' + sideN + '/3)</div>' +
      row(mark(S.socrates), 'As perguntas de Sócrates', S.socrates === 'done' ? 'Recompensa: o arco recarrega mais rápido.' : 'Fale com Sócrates, perto do começo da vila.') +
      row(mark(S.owl), 'A corujinha de Dafne', S.owl === 'done' ? 'Glaukê voa até as dracmas próximas.' : S.owl === 'found' ? 'Leve Glaukê de volta para Dafne.' : S.owl === 'asked' ? 'Procure Glaukê perto do templo, no fim da cidade.' : 'Fale com Dafne, à esquerda do começo da vila.') +
      row(mark(S.hermon), 'O desafio de Hermon', S.hermon === 'done' ? 'O escudo se recupera 2x mais rápido.' : S.hermon === 'active' ? 'Bloqueie golpes com o escudo: ' + Math.min(3, AGE.stats.blocks - (S.hermonStart || 0)) + '/3.' : 'Fale com Hermon depois que a invasão começar.') +
      diaryQuests2(row) +
      '<div style="color:#ffd36a;margin:1.4vh 0 .5vh">COLEÇÃO</div>' +
      row('<b style="color:#ffd36a">◎</b>', 'Dracmas da Coruja: ' + AGE.stats.coins.length + '/' + COIN_TOTAL) +
      (S.letter ? row('<b style="color:#ffd36a">✉</b>', 'Pergaminho espartano assinado "A."', S.night ? 'Era de Ares, o deus da guerra.' : 'Quem seria "A."?') : '') + '</div>';
  }
  function diaryQuests2(row) {
    if (typeof E !== 'function') return '';
    const q = E().q, m = E().mats, ok = '<b style="color:#8fdc6a">✔</b>', on = '<b style="color:#ffd36a">…</b>', no = '<b style="color:#6a5a40">○</b>';
    const st = (v, done) => v === done ? ok : v ? on : no;
    const nm = ['cobre', 'estanho', 'carvao'].filter((k) => m[k]).length;
    let h = '<div style="color:#ffd36a;margin:1.4vh 0 .5vh">MISSÕES DA CIDADE E DOS DEUSES</div>' +
      row(st(q.ferreiro, 'feito'), 'O ferreiro Brontes', q.ferreiro === 'feito' ? 'Você ganhou a Espada de bronze.' : q.ferreiro ? 'Materiais nos baús: ' + nm + '/3 (cobre, estanho, carvão).' : 'Fale com Brontes, na vila.') +
      row(st(q.agata, 'feito'), 'As mercadorias de Ágata', q.agata === 'feito' ? 'Desconto de amigo na loja.' : q.agata === 'pego' ? 'Devolva as mercadorias para Ágata.' : q.agata ? 'Pegue o ladrão no leste da vila.' : 'Fale com Ágata, na Ágora.') +
      row(st(q.soldado, 'feito'), 'A guarda de Atenas', q.soldado === 'feito' ? 'Recompensa recebida.' : 'Expulse os espartanos e fale com Dêmos.') +
      row(st(q.teano, 'feito'), 'O Paládio de Teano', q.teano === 'feito' ? 'Bênção de Atena: +1 coração dourado.' : q.teano === 'achou' ? 'Leve o Paládio para Teano.' : q.teano ? 'Procure o Paládio dentro do templo.' : 'Fale com Teano, perto do templo.') +
      row(st(q.enigma, 'feito'), 'O enigma de Atena', q.enigma === 'feito' ? 'Poder: Escudo de Atena (R / PODER).' : 'Fale com Atena no Caminho dos Deuses.');
    if (AGE.story.hubIntro) h += row(st(q.hermes, 'feito'), 'As cartas de Hermes', q.hermes === 'feito' ? 'Sandálias Aladas: pulo duplo!' : q.hermes ? 'Entregues: ' + hermesCount() + '/3 — ' + Object.keys(LETTERS).filter((k) => !H().hl[k]).map((k) => LETTERS[k]).join(', ') : 'Fale com Hermes no Caminho dos Deuses.') +
      row(E().arenaBest >= 10 ? ok : E().arenaBest ? on : no, 'A Arena dos Heróis', 'Recorde: onda ' + (E().arenaBest || 0) + ' de 10.');
    return h + realmQuestRows(row);
  }
  function openDiary(back) {
    buildUI();
    let pnl = document.querySelector('.age-diary');
    if (!pnl) {
      pnl = document.createElement('div'); pnl.className = 'age-panel age-diary';
      pnl.innerHTML = '<div class="age-box" style="max-width:min(92vw,820px);min-width:min(92vw,560px)"><h1>DIÁRIO</h1><div class="lst" style="max-height:58vh;overflow-y:auto;padding-right:1vw"></div><div class="btns" style="margin-top:2vh"></div></div>';
      UI.root.appendChild(pnl);
    }
    pnl.querySelector('.lst').innerHTML = diaryHTML(curScene);
    openMenu(pnl, [{ label: 'Voltar', action: () => { closeMenu(); if (back) back(); } }], { onEsc: () => { closeMenu(); if (back) back(); } });
  }

  // ---------------------------------------------------------------- destino de cada personagem (epílogo)
  function characterSlides() {
    const S = SQ();
    return [
      { who: 'O QUE ACONTECEU DEPOIS', t: '<b>Leandros</b> voltou a comandar a guarda de Atenas — agora com o capacete bem preso na cabeça.' },
      { t: S.socrates === 'done' ? '<b>Sócrates</b> passou anos contando na Ágora sobre o jovem que acertou todas as suas perguntas.'
        : '<b>Sócrates</b> continuou fazendo perguntas pela Ágora... e nunca achou quem respondesse todas.' },
      { t: S.owl === 'done' ? '<b>Dafne</b> e a corujinha <b>Glaukê</b> desfilaram no festival de Atena. Glaukê, é claro, preferiu o ombro de ' + HERO + '.'
        : S.owl ? '<b>Dafne</b> reencontrou sua corujinha Glaukê no festival de Atena. Ela tinha voltado sozinha... ou alguém a ajudou?'
        : '<b>Dafne</b> procurou sua corujinha por dias. Glaukê só voltou no festival, cansada de esperar por um herói.' },
      { t: S.hermon === 'done' ? '<b>Hermon</b> passou a ensinar às crianças a "defesa de ' + HERO + '" com o escudo.'
        : '<b>Hermon</b> contou de novo, pela centésima vez, a história da batalha de Maratona.' },
      { t: '<b>Ágata</b> escreveu na sua barraca: "Aqui comprou figos o herói de Atenas". As vendas triplicaram.' },
    ];
  }


  // ================================================================ v1.6 — AS MEMÓRIAS DE ATENAS (3 fases novas)
  const MEM = {
    memoria_maratona: { n: 'I', title: 'Maratona', year: '490 a.C.', place: 'Planície de Maratona', portal: 2600 },
    memoria_salamina: { n: 'II', title: 'Salamina', year: '480 a.C.', place: 'Estreito de Salamina', portal: 6400 },
    memoria_partenon: { n: 'III', title: 'O Partenon', year: '447 a.C.', place: 'Acrópole de Atenas', portal: 9900 },
  };
  const MEM_KEYS = Object.keys(MEM);
  const memKey = (n) => n.replace('memoria_', '');
  Object.keys(MEM).forEach((n) => {
    GAMEPLAY.push(n); PLACE[n] = MEM[n].place; STAGE[n] = 3; ATK_SCENES.push(n);
    const mangled = n.replace(/_/g, '_95');
    if (!gdjs[mangled + 'Code']) gdjs[mangled + 'Code'] = { func: function () {}, idToCallbackMap: new Map(), localVariables: [] };
  });
  SCENE_TRACK.memoria_maratona = 'boss'; SCENE_TRACK.memoria_salamina = 'boss'; SCENE_TRACK.memoria_partenon = 'village';
  BOUNDS.memoria_maratona = [-600, 14470]; BOUNDS.memoria_salamina = [380, 3300]; BOUNDS.memoria_partenon = [-1275, 9207];
  const memDone = (k) => !!(AGE.story.mem && AGE.story.mem[k]);
  const memCount = () => MEM_KEYS.filter((n) => memDone(memKey(n))).length;
  function finishMemory(rs, key, lines) {
    AGE.story.mem = AGE.story.mem || {}; AGE.story.mem[key] = true; AGE.story.memCk = null;
    AGE.restoreSalaX = MEM['memoria_' + key].portal;
    cutscene(rs, lines.concat([{ title: 'MEMÓRIA CONCLUÍDA', sub: memCount() + ' DE ' + memTotal(), dur: 2.6 }]), () => {
      saveProgress(rs, 'Sala_info', { notify: false }); goScene(rs, 'Sala_info', true);
    });
  }

  // ---------------------------------------------------------------- base comum: animação, ataque, vida, inimigos
  function memAnimate(rs) {
    const st = rs.__age, p = player(rs); if (!p || st.dead) return;
    const pf = p.getBehavior('PlatformerObject');
    const v = pf.getCurrentSpeed ? pf.getCurrentSpeed() : 0;
    if (!st.draw && !st.shield && !st.matk && Math.abs(v) > 5) p.flipX(v < 0);
    let a = 'parado';
    if (st.matk) a = 'bater';
    else if (!pf.isOnFloor()) a = pf.isJumping() ? 'pulo' : 'cair';
    else if (pf.isMovingEvenALittle() && Math.abs(v) > 5) a = 'andar';
    if (p.getAnimationName() !== a) p.setAnimationName(a);
    const heart = rs.getObjects('coracao')[0];
    if (heart) heart.setAnimationFrame(clamp(8 - Math.round(p.getBehavior('Health').Health(null)), 0, 8));
  }
  function memAttack(rs, dt, input) {
    const st = rs.__age, p = player(rs); if (!p) return;
    if (input.wasKeyJustPressed(69) && !st.extraPrompt && !st.carry) doAttack(rs);
    const v = p.getVariables().get('ataque');
    if (v.getAsBoolean() && !st.matk) { if (st.carry || st.cut || st.dlg) { v.setBoolean(false); return; } st.matk = { t: 0, hit: false }; }
    if (!st.matk) return;
    const m = st.matk; m.t += dt;
    if (!m.hit && m.t > 0.07) {
      m.hit = true;
      const dir = p.isFlippedX() ? -1 : 1, pc = cx(p), a = p.getAABB();
      const reach = playerReach(), box = { min: [dir > 0 ? pc : pc - reach, a.min[1]], max: [dir > 0 ? pc + reach : pc, a.max[1]] };
      if (st.boss2 && st.boss2.active && overlap(box, st.boss2.box())) hurtBoss(rs, st.boss2, playerDmg(), 'spear');
      (st.enemies || []).forEach((en) => { if (en.state !== 'dead' && overlap(box, en.o.getAABB())) en.o.getBehavior('Health').Hit(1, false, false, null); });
      (st.archers || []).forEach((ar) => { if (!ar.dead && overlap(box, ar.box())) hitArcher(rs, ar); });
    }
    if (m.t > 0.3) { st.matk = null; v.setBoolean(false); }
  }
  function spawnFoe(rs, type, x, o) {
    o = o || {};
    const e = rs.createObject(type); if (!e) return null;
    e.setLayer(''); e.setZOrder(10); e.setScale(o.big ? 2.75 : 2.35);
    e.setPosition(x, 977 - e.getHeight() - 2);
    const pf = e.getBehavior('PlatformerObject');
    pf.setMaxSpeed(o.speed || (o.big ? 150 : 175)); pf.setAcceleration(1400); pf.setDeceleration(1800); pf.ignoreDefaultControls(true);
    const hb = e.getBehavior('Health'), hp = Math.max(1, (o.hp || (o.big ? 5 : 3)) + D().hp);
    try { hb.SetMaxHealth(hp, null); hb.SetHealth(hp, null); } catch (err) {}
    if (o.tint) e.setColor(o.tint);
    e.setAnimationName('parado'); e.flipX(true);
    const en = { o: e, name: type, home: x, state: 'chase', t: 0.3, dir: -1, lastHP: hp, captain: !!o.big, hurtT: 0, aggro: true, tintBase: o.tint };
    rs.__age.enemies.push(en);
    return en;
  }
  const aliveFoes = (rs) => (rs.__age.enemies || []).filter((e) => e.state !== 'dead').length;
  // flechas inimigas (arqueiros persas e navios)
  function foeShot(rs, x, y, dir, opts) {
    const layer = fxLayer(rs); if (!layer) return;
    if (!arrowTex) arrowTex = tex('age-flecha.png');
    const s = new PIXI.Sprite(arrowTex); s.anchor.set(0.5); s.scale.set(3 * dir, 3); s.tint = 0xffb0b0; s.x = x; s.y = y; s.zIndex = 12; layer.addChild(s);
    rs.__age.foeShots = rs.__age.foeShots || [];
    rs.__age.foeShots.push({ s, vx: dir * ((opts && opts.speed) || 820), vy: (opts && opts.vy) || 0, g: (opts && opts.g) || 0, life: 0 });
    SFX.shoot();
  }
  function updateFoeShots(rs, dt) {
    const st = rs.__age, p = player(rs); if (!st.foeShots || !p) return;
    const pa = p.getAABB();
    for (let i = st.foeShots.length - 1; i >= 0; i--) {
      const f = st.foeShots[i]; f.life += dt; f.vy += f.g * dt; f.s.x += f.vx * dt; f.s.y += f.vy * dt;
      if (f.g) f.s.rotation = Math.atan2(f.vy, f.vx) - (f.vx < 0 ? Math.PI : 0);
      const box = { min: [f.s.x - 18, f.s.y - 8], max: [f.s.x + 18, f.s.y + 8] };
      if (!st.dead && overlap(box, pa)) { damagePlayer(rs, 1, f.s.x, 'arrow'); f.s.destroy(); st.foeShots.splice(i, 1); continue; }
      if (f.life > 4 || f.s.y > 1000) { if (f.s.y > 1000) burst(rs, f.s.x, 975, { n: 5, color: [0xc9b48a, 0x8a7a5a], speed: 150, life: 0.3, angle: -Math.PI / 2, spread: 1.2, grav: 600, size: 5 }); f.s.destroy(); st.foeShots.splice(i, 1); }
    }
  }
  // arqueiros persas parados que atiram
  function spawnArcher(rs, x) {
    const e = rs.createObject('inimigo3') || rs.createObject('inimigo'); if (!e) return;
    e.setLayer(''); e.setZOrder(9); e.setScale(2.2); e.setPosition(x, 977 - e.getHeight() - 2);
    try { e.getBehavior('PlatformerObject').ignoreDefaultControls(true); } catch (err) {}
    e.setColor('190;150;255'); e.flipX(true); e.setAnimationName('parado');
    const ar = { o: e, hp: 2 + Math.max(0, D().hp), t: rand(1.2, 2.4), dead: false, box: () => e.getAABB() };
    rs.__age.archers = rs.__age.archers || []; rs.__age.archers.push(ar);
  }
  function hitArcher(rs, ar) {
    ar.hp -= sdOn(rs) ? 2 : 1; SFX.hit(); burst(rs, cx(ar.o), ar.o.getY() + 60, { n: 10, color: [0xffffff, 0xffd36a, 0xff6a3a], speed: 300, life: 0.3, grav: 600, size: 6 });
    ar.o.setColor('255;80;80'); setTimeout(() => { try { ar.o.setColor(ar.col || '190;150;255'); } catch (e) {} }, 150);
    if (ar.hp <= 0) { ar.dead = true; SFX.enemyDie(); AGE.stats.kills++; }
  }
  function updateArchers(rs, dt) {
    const st = rs.__age, p = player(rs); if (!st.archers || !p) return;
    st.archers.forEach((ar) => {
      if (ar.dead) { ar.o.setOpacity(Math.max(0, ar.o.getOpacity() - 400 * dt)); if (ar.o.getOpacity() <= 0 && !ar.gone) { ar.gone = true; ar.o.deleteFromScene(rs); } return; }
      const dx = cx(p) - cx(ar.o); ar.o.flipX(dx < 0);
      if (st.cut || st.dlg || Math.abs(dx) > 1300) return;
      ar.t -= dt;
      if (ar.t < 0.45 && ar.t + dt >= 0.45) ar.o.setColor('255;250;160'); // aviso: vai atirar
      if (ar.t <= 0) {
        ar.t = rand(2.2, 3.2) * D().wind; ar.o.setColor(ar.col || '190;150;255');
        foeShot(rs, cx(ar.o) + Math.sign(dx) * 40, ar.o.getY() + ar.o.getHeight() * 0.45, Math.sign(dx) || -1);
      }
    });
  }
  function memArrowHit(rs, a, box) {
    const st = rs.__age;
    for (const ar of st.archers || []) if (!ar.dead && overlap(box, ar.box())) { hitArcher(rs, ar); return true; }
    for (const sh of st.ships || []) if (!sh.sunk && overlap(box, sh.box())) { hitShip(rs, sh); return true; }
    if (st.boss2 && st.boss2.active && overlap(box, st.boss2.box())) { hurtBoss(rs, st.boss2, playerDmg() * 0.7 * (realmDone('poseidon') ? 2 : 1), 'arrow'); return true; }
    return false;
  }

  // ---------------------------------------------------------------- cenários desenhados (fundo, chão, efeitos)
  function memBackdrop(rs, kind) {
    const layer = fxLayer(rs); if (!layer || typeof PIXI === 'undefined') return;
    const st = rs.__age, bg = new PIXI.Container(); bg.zIndex = -100000; layer.addChild(bg); st.bg = bg;
    if (kind === 'plain') {
      const t = tex(resFile('fundo_montanhas.jpg'));
      if (t) { const ts = new PIXI.TilingSprite(t, 24000 / 1.45, 768); ts.scale.set(1.45); ts.y = -170; ts.x = -4000; bg.addChild(ts); st.parallax = { o: ts, k: 0.55, x0: -4000 }; }
      const g = new PIXI.Graphics();
      g.beginFill(0x6f8f3a); g.drawRect(-4000, 960, 24000, 30); g.endFill();
      g.beginFill(0x8a6a3e); g.drawRect(-4000, 985, 24000, 400); g.endFill();
      g.beginFill(0x7a5c34); for (let x = -4000; x < 20000; x += 140) g.drawRect(x + ((x / 140) % 3) * 30, 1010 + ((x / 140) % 4) * 18, 50, 10); g.endFill();
      g.beginFill(0x557a2a); for (let x = -4000; x < 20000; x += 60) g.drawRect(x, 950 - ((x / 60) % 3) * 6, 14, 14 + ((x / 60) % 3) * 6); g.endFill();
      g.zIndex = -50000; layer.addChild(g);
    } else if (kind === 'sea') {
      const sky = new PIXI.Graphics();
      const bands = [0x2c3f7a, 0x3d5a9a, 0x5a7cb8, 0x86a3cf, 0xb8c9dd, 0xe8d3a8];
      bands.forEach((c, i) => { sky.beginFill(c); sky.drawRect(-2000, -300 + i * 165, 9000, 170); sky.endFill(); });
      sky.beginFill(0x3a4a5e); sky.moveTo(-2000, 620); [[-1200, 470], [-300, 560], [500, 430], [1400, 540], [2300, 400], [3200, 520], [4200, 450], [5200, 560], [7000, 520]].forEach(([x, y]) => sky.lineTo(x, y)); sky.lineTo(7000, 700); sky.lineTo(-2000, 700); sky.endFill();
      bg.addChild(sky);
      const sea = new PIXI.Graphics(); sea.beginFill(0x1d5f8a); sea.drawRect(-2000, 690, 9000, 900); sea.endFill(); sea.beginFill(0x2a78a8); sea.drawRect(-2000, 690, 9000, 40); sea.endFill();
      bg.addChild(sea);
      const waves = new PIXI.Graphics(); bg.addChild(waves); st.waves = waves;
      // convés do trirreme grego
      const deck = new PIXI.Graphics();
      deck.beginFill(0x5a3a1c); deck.drawRect(360, 975, 1960, 40); deck.endFill();
      deck.beginFill(0x7a5228); for (let x = 360; x < 2320; x += 90) deck.drawRect(x, 978, 84, 12); deck.endFill();
      deck.beginFill(0x3e2812); deck.drawPolygon([200, 960, 360, 1015, 2320, 1015, 2500, 1060, 2320, 1180, 360, 1180]); deck.endFill();
      deck.beginFill(0x8a1a1a); deck.drawRect(360, 1040, 2040, 14); deck.endFill();
      deck.beginFill(0xd8c8a0); for (let x = 400; x < 2300; x += 70) deck.drawCircle(x, 1100, 10); deck.endFill(); // escudos na borda
      deck.lineStyle(10, 0x5a3a1c); deck.moveTo(560, 975); deck.lineTo(560, 470); deck.lineStyle(0);
      deck.beginFill(0xe8e0c8); deck.drawPolygon([570, 490, 860, 515, 860, 690, 570, 715]); deck.endFill();
      deck.beginFill(0x8a1a1a); deck.drawCircle(715, 600, 40); deck.endFill(); deck.beginFill(0xe8e0c8); deck.drawCircle(715, 600, 26); deck.endFill();
      deck.zIndex = -40000; layer.addChild(deck);
      const front = new PIXI.Graphics(); front.zIndex = 50; layer.addChild(front); st.seaFront = front;
    } else if (kind === 'city') {
      // obra do Partenon, no começo da cidade
      const site = new PIXI.Graphics(); site.zIndex = 3; layer.addChild(site); st.site = site;
    }
    if (kind === 'plain') { const cm = new PIXI.ColorMatrixFilter(); cm.sepia(false); cm.alpha = 0.3; layer.filters = (layer.filters || []).concat([cm]); st.memFilter = { layer, cm }; }
  }
  function memUpdateBackdrop(rs, dt) {
    const st = rs.__age, layer = rs.getLayer('');
    if (st.parallax) st.parallax.o.x = st.parallax.x0 + layer.getCameraX() * st.parallax.k;
    if (st.waves) {
      const w = st.waves, t = now(); w.clear();
      w.beginFill(0x4a98c8, 0.8);
      for (let x = -2000; x < 7000; x += 120) w.drawRect(x + ((t * 60) % 120), 720 + Math.sin(t * 2 + x * 0.01) * 6, 60, 6);
      w.endFill();
      const f = st.seaFront; f.clear(); f.beginFill(0x1d5f8a, 0.92); f.drawRect(2320, 1000, 3000, 400); f.drawRect(-2000, 1000, 2360, 400); f.endFill();
      f.beginFill(0x4a98c8); for (let x = 2320; x < 5300; x += 90) f.drawRect(x + ((t * 80) % 90), 995 + Math.sin(t * 3 + x * 0.02) * 5, 46, 8); f.endFill();
    }
  }
  function memCleanup(rs) { const st = rs.__age; if (st.memFilter) { try { st.memFilter.layer.filters = (st.memFilter.layer.filters || []).filter((f) => f !== st.memFilter.cm); } catch (e) {} } }

  // HUD de tarefa da fase (texto grande no topo)
  function memHud(text, warn) {
    buildUI();
    let h = UI.root.querySelector('.age-memhud');
    if (!h) {
      h = document.createElement('div'); h.className = 'age-memhud';
      h.style.cssText = 'position:absolute;top:2.2vh;left:50%;transform:translateX(-50%);max-width:46vw;padding:.9vh 1.2vw;background:rgba(20,14,8,.78);border:3px solid #c8962e;border-radius:6px;text-align:center;font-family:AgePixel,monospace;font-size:clamp(11px,1.25vw,20px);line-height:1.35;color:#fff3c4;text-shadow:2px 2px 0 #000;letter-spacing:.06em;transition:opacity .3s';
      UI.root.appendChild(h);
    }
    h.style.opacity = text ? 1 : 0; if (text) h.textContent = text;
    const big = !!text && text.length <= 4, touch = document.body.classList.contains('age-touch-dev');
    h.style.fontSize = big ? 'clamp(30px,5vw,72px)' : 'clamp(11px,1.25vw,20px)'; h.style.top = big ? '30vh' : '2.2vh';
    // no PC fica no canto direito (lugar do objetivo); no celular, no centro (o canto tem os botões)
    if (big || touch) { h.style.left = '50%'; h.style.right = 'auto'; h.style.transform = 'translateX(-50%)'; h.style.maxWidth = touch ? '40vw' : '46vw'; }
    else { h.style.left = 'auto'; h.style.right = '1.6vw'; h.style.transform = 'none'; h.style.maxWidth = '44vw'; }
    h.style.background = big ? 'transparent' : 'rgba(20,14,8,.78)'; h.style.borderColor = big ? 'transparent' : (warn ? '#ff8a6a' : '#c8962e');
    h.style.color = warn ? '#ff8a6a' : '#fff3c4';
    UI.root.classList.toggle('age-memon', !!text);
  }

  // ---------------------------------------------------------------- MEMÓRIA I — MARATONA
  const MAR_WAVES = [
    [{ t: 'inimigo' }, { t: 'inimigo2' }, { t: 'inimigo' }],
    [{ t: 'inimigo' }, { t: 'inimigo2', big: true }, { t: 'inimigo' }, { arch: true }],
    [{ t: 'inimigo2' }, { t: 'inimigo', big: true }, { t: 'inimigo' }, { t: 'inimigo2', big: true }, { arch: true }, { arch: true }],
  ];
  const RUN_START = 3400, RUN_END = 13600;
  const runTime = () => ({ facil: 75, normal: 60, dificil: 50 }[AGE.flags.diff] || 60);
  function setupMaratona(rs) {
    const st = rs.__age; st.enemies = []; st.archers = []; st.apples = [];
    memBackdrop(rs, 'plain');
    st.mar = { phase: 'battle', wave: -1, next: 0 };
    // falange grega ao fundo (Teodoro e companheiros)
    st.allies = [];
    [-380, -250].forEach((x, i) => { const g = rs.createObject('guerreiro'); if (g) { g.setLayer(''); g.setZOrder(5); g.setScale(150 / Math.max(1, g.getHeight() / (g.getScaleY ? g.getScaleY() : 1))); g.setPosition(x, 977 - g.getHeight()); try { g.setAnimationName(i ? 'parado' : 'quest_completa'); } catch (e) {} st.allies.push(g); } });
    const ck = AGE.story.memCk === 'maratona_run';
    const intro = [{ wait: 0.3 }, { title: 'MEMÓRIA I', sub: 'MARATONA, 490 a.C.', dur: 3 }];
    if (ck) { startRun(rs, true); return cutscene(rs, intro.concat([{ say: 'De volta à corrida! Atenas precisa da notícia.', dur: 2.4 }])); }
    cutscene(rs, intro.concat([
      { say: 'Atena mostra a Nikias uma memória antiga: a planície de Maratona, 490 anos antes de Cristo.', dur: 3.8 },
      { say: 'Um enorme exército do Império Persa desembarcou aqui para conquistar Atenas.', dur: 3.4 },
      { say: 'TEODORO, PAI DE NIKIAS: "Filho? Não importa como você chegou aqui... fique ao meu lado!"', dur: 4 },
      { say: 'TEODORO: "Os hoplitas lutam juntos. Cada escudo protege o homem ao lado. Avançar!"', dur: 3.6 },
    ]), () => { toast('Derrote as ondas de soldados persas! (J / clique: lança)', 3); st.mar.next = 0.5; });
  }
  function updateMaratona(rs, dt) {
    const st = rs.__age, M = st.mar, p = player(rs); if (!M || !p) return;
    if (M.phase === 'battle') {
      if (st.cut) return;
      const left = aliveFoes(rs) + (st.archers || []).filter((a) => !a.dead).length;
      memHud(M.wave >= 0 ? 'ONDA PERSA ' + (M.wave + 1) + ' DE 3   •   INIMIGOS: ' + left : '');
      if (left === 0) {
        M.next -= dt;
        if (M.next <= 0) {
          M.wave++;
          if (M.wave >= MAR_WAVES.length) { M.phase = 'victory'; return battleWon(rs); }
          SFX.horn(); toast('Onda ' + (M.wave + 1) + ': os persas atacam!', 2);
          const baseX = cx(p) + 650;
          MAR_WAVES[M.wave].forEach((w, i) => {
            if (w.arch) spawnArcher(rs, baseX + 500 + i * 90);
            else spawnFoe(rs, w.t, baseX + i * 130, { big: w.big, tint: w.big ? '255;215;120' : '200;170;255' });
          });
          if (M.wave === 1) spawnApple(rs, cx(p) - 200, 900);
          M.next = 1.6;
        }
      }
    } else if (M.phase === 'run') updateRun(rs, dt);
  }
  function battleWon(rs) {
    const st = rs.__age; memHud('');
    cutscene(rs, [
      { wait: 0.6 }, { title: 'VITÓRIA EM MARATONA!', sub: 'OS PERSAS FOGEM PARA OS NAVIOS', dur: 3 },
      { say: 'Contra todas as chances, os atenienses venceram o exército persa.', dur: 3.2 },
      { say: 'TEODORO: "Mas Atenas ainda não sabe! Se acharem que perdemos, vão se render aos persas!"', dur: 4 },
      { say: 'TEODORO: "O mensageiro Fidípides está exausto. Corra você, Nikias! Corra até Atenas!"', dur: 3.8 },
    ], () => startRun(rs, false));
  }
  function startRun(rs, fromCk) {
    const st = rs.__age, p = player(rs);
    st.mar.phase = 'run'; AGE.story.memCk = 'maratona_run'; saveProgress(rs, 'memoria_maratona', { notify: false });
    if (p) p.setX(RUN_START);
    st.run = { t: runTime(), obstacles: [], rain: 0 };
    // pedras para pular (plataformas de verdade) + desenho
    const layer = fxLayer(rs); const g = new PIXI.Graphics(); g.zIndex = 8; layer.addChild(g); st.run.g = g;
    for (let x = RUN_START + 900, k = 0; x < RUN_END - 400; x += rand(650, 950), k++) {
      const h = k % 3 === 2 ? 120 : 80, w = 110;
      const o = rs.createObject('contato'); if (!o) continue;
      o.setLayer(''); o.setPosition(x, 977 - h); o.setWidth(w); o.setHeight(h); o.hide(true);
      g.beginFill(0x6e6a62); g.drawRoundedRect(x, 977 - h, w, h + 8, 14); g.endFill();
      g.beginFill(0x8e8a80); g.drawRoundedRect(x + 10, 977 - h + 6, w - 40, 18, 8); g.endFill();
      st.run.obstacles.push(o);
    }
    // portão de Atenas no fim
    g.beginFill(0xd8cfb8); g.drawRect(RUN_END, 640, 60, 340); g.drawRect(RUN_END + 300, 640, 60, 340); g.drawRect(RUN_END - 30, 600, 420, 50); g.endFill();
    g.beginFill(0x8a1a1a); g.drawRect(RUN_END - 30, 650, 420, 10); g.endFill();
    for (let i = 0; i < 4; i++) spawnApple(rs, RUN_START + 2200 + i * 2400, 900);
    toast(fromCk ? 'Corra até Atenas!' : 'Corra até Atenas antes que o tempo acabe! Cuidado com as flechas.', 3);
  }
  function updateRun(rs, dt) {
    const st = rs.__age, R = st.run, p = player(rs); if (!R || !p || st.cut) return;
    R.t -= dt;
    const dist = Math.max(0, Math.round((RUN_END - cx(p)) / 250));
    memHud('CORRA ATÉ ATENAS!   ' + Math.max(0, Math.ceil(R.t)) + 's   •   faltam ' + dist + ' estádios', R.t < 10);
    // chuva de flechas persas à frente do corredor
    R.rain -= dt;
    if (R.rain <= 0) {
      R.rain = rand(1.1, 1.8) * D().wind;
      const x = cx(p) + rand(250, 700);
      const mark = new PIXI.Graphics(); mark.beginFill(0xff3030, 0.45); mark.drawEllipse(0, 0, 60, 12); mark.endFill(); mark.x = x; mark.y = 975; mark.zIndex = 7; fxLayer(rs).addChild(mark);
      st.parts.push({ g: mark, vx: 0, vy: 0, life: 0, max: 0.9, grav: 0 });
      setTimeout(() => { if (curScene === rs && st.run) foeShot(rs, x - 160, 520, 1, { speed: 260, vy: 650, g: 700 }); }, 650);
    }
    if (cx(p) >= RUN_END + 150) {
      st.run = null; memHud(''); setLock(rs, true);
      finishMemory(rs, 'maratona', [
        { wait: 0.3 }, { fn: () => SFX.fanfare() },
        { title: 'NENIKÉKAMEN!', sub: '"VENCEMOS!"', dur: 3 },
        { say: 'A notícia da vitória chega a Atenas. A cidade está salva!', dur: 3 },
        { say: 'Dizem que o mensageiro Fidípides correu cerca de 40 km de Maratona até Atenas.', dur: 3.6 },
        { say: 'Por causa dessa história, a corrida de 42 km hoje se chama... maratona!', dur: 3.4 },
        { say: 'TEODORO: "Nikias... cuide de Atenas por mim." A memória se desfaz em luz.', dur: 3.6 },
      ]);
    } else if (R.t <= 0) {
      SFX.deny(); toast('A notícia não chegou a tempo! Tente de novo.', 2.6);
      p.setX(RUN_START); R.t = runTime();
    }
  }

  // ---------------------------------------------------------------- MEMÓRIA II — SALAMINA
  function salWaves() { return { facil: [2, 2, 3], normal: [2, 3, 4], dificil: [3, 4, 5] }[AGE.flags.diff] || [2, 3, 4]; }
  function setupSalamina(rs) {
    const st = rs.__age; st.enemies = []; st.ships = []; st.apples = [];
    memBackdrop(rs, 'sea');
    st.sal = { wave: -1, next: 0, sunk: 0, total: salWaves().reduce((a, b) => a + b, 0), started: false };
    const p = player(rs); if (p) p.setX(1500);
    cutscene(rs, [{ wait: 0.3 }, { title: 'MEMÓRIA II', sub: 'SALAMINA, 480 a.C.', dur: 3 },
      { say: 'Dez anos depois de Maratona, os persas voltam com o rei Xerxes e centenas de navios.', dur: 3.6 },
      { say: 'Atenas é evacuada e queimada. Mas o general Temístocles tem um plano...', dur: 3.4 },
      { say: 'Atrair a frota persa para o estreito de Salamina, onde os navios grandes não conseguem manobrar.', dur: 4 },
      { say: 'TEMÍSTOCLES: "Arqueiro! Afunde os navios persas antes que eles abordem o nosso trirreme!"', dur: 4 },
    ], () => { st.sal.started = true; st.sal.next = 0.5; toast('Atire com o arco (F / clique direito). Use o escudo contra as flechas!', 3.4); });
  }
  function drawShip(g, t, hurt) {
    g.clear();
    g.beginFill(hurt ? 0xa04020 : 0x3a2418); g.drawPolygon([-190, 0, 190, 0, 230, -30, 170, 70, -170, 70, -230, -40]); g.endFill();
    g.beginFill(0xc8962e); g.drawRect(-190, 8, 380, 8); g.endFill();
    g.lineStyle(5, 0x2a1a10); for (let i = -150; i <= 150; i += 38) { const a = Math.sin(t * 5 + i) * 18; g.moveTo(i, 50); g.lineTo(i - 18 + a, 120); } g.lineStyle(0);
    g.lineStyle(8, 0x2a1a10); g.moveTo(0, 0); g.lineTo(0, -230); g.lineStyle(0);
    g.beginFill(0x6a3a8a); g.drawPolygon([-110, -220, 110, -220, 120, -60, -120, -60]); g.endFill();
    g.beginFill(0xffd36a); g.drawCircle(0, -140, 34); g.endFill();
    g.beginFill(0x2a1a10); g.drawRect(-150, -34, 24, 34); g.drawCircle(-138, -42, 11); g.endFill(); // arqueiro
  }
  function spawnShip(rs, i) {
    const layer = fxLayer(rs), g = new PIXI.Graphics(); g.zIndex = 40; layer.addChild(g);
    const sh = { g, x: 3500 + i * 520, y: 930, hp: 3 + Math.max(0, D().hp - 1), sunk: false, shoot: rand(2.5, 4), stopX: 2470 + (i % 2) * 160, boarded: false, sinkT: 0, hurt: 0 };
    sh.box = () => ({ min: [sh.x - 200, sh.y - 90], max: [sh.x + 200, sh.y + 60] });
    rs.__age.ships.push(sh);
  }
  function hitShip(rs, sh) {
    if (sh.onHit) return sh.onHit(rs, sh);
    sh.hp -= 1; sh.hurt = 0.15; SFX.arrowHit(); shake(rs, 4, 0.1);
    burst(rs, sh.x - 150, sh.y - 30, { n: 10, color: [0xffd36a, 0xff6a1a, 0xffffff], speed: 260, life: 0.4, grav: 400, size: 6 });
    if (sh.hp <= 0) { sh.sunk = true; SFX.bigHit(); rs.__age.sal.sunk++; AGE.stats.kills++; toast('Navio persa afundado! (' + rs.__age.sal.sunk + '/' + rs.__age.sal.total + ')', 1.6); }
  }
  function updateSalamina(rs, dt) {
    const st = rs.__age, S = st.sal, p = player(rs); if (!S || !p) return;
    st.ships.forEach((sh) => {
      if (sh.sunk) { sh.sinkT += dt; sh.y += 70 * dt; sh.g.rotation = Math.min(0.5, sh.sinkT * 0.3); sh.g.alpha = Math.max(0, 1 - sh.sinkT / 2.4); if (Math.random() < dt * 8) burst(rs, sh.x + rand(-150, 150), 1000, { n: 2, color: [0xffffff, 0x9fd0f0], speed: 80, life: 0.6, angle: -Math.PI / 2, spread: 0.6, grav: -50, size: 5 }); }
      else if (!st.cut) {
        if (sh.x > sh.stopX) sh.x -= 95 * dt;
        else if (!sh.boarded) { // abordagem!
          sh.boarded = true; SFX.horn(); toast('Os persas abordaram o trirreme! Lança neles!', 2);
          spawnFoe(rs, 'inimigo', 2150, { tint: '200;170;255' }); spawnFoe(rs, 'inimigo2', 2050, { tint: '200;170;255' });
        }
        sh.shoot -= dt;
        if (sh.shoot < 0.5 && sh.shoot + dt >= 0.5) burst(rs, sh.x - 138, sh.y - 50, { n: 6, color: [0xfff4a0], speed: 60, life: 0.4, size: 5 });
        if (sh.shoot <= 0 && sh.x < 3250) { sh.shoot = rand(2.6, 4) * D().wind; foeShot(rs, sh.x - 160, p.getY() + p.getHeight() * 0.42, -1, { speed: 700 }); }
      }
      sh.hurt = Math.max(0, sh.hurt - dt);
      sh.g.x = sh.x; sh.g.y = sh.y + Math.sin(now() * 2 + sh.x) * 4; drawShip(sh.g, now(), sh.hurt > 0);
    });
    if (!S.started || st.cut) return;
    const afloat = st.ships.filter((s) => !s.sunk).length, foes = aliveFoes(rs);
    memHud('NAVIOS AFUNDADOS: ' + S.sunk + ' / ' + S.total + (foes ? '   •   INVASORES NO CONVÉS: ' + foes : ''));
    if (afloat === 0 && foes === 0) {
      S.next -= dt;
      if (S.next <= 0) {
        S.wave++;
        const W = salWaves();
        if (S.wave >= W.length) { S.started = false; memHud(''); return salaminaWon(rs); }
        SFX.horn(); toast('Onda ' + (S.wave + 1) + ': navios persas no estreito!', 2.2);
        for (let i = 0; i < W[S.wave]; i++) spawnShip(rs, i);
        if (S.wave >= 1) spawnApple(rs, rand(200, 1400), 900);
        S.next = 1.5;
      }
    }
  }
  function salaminaWon(rs) {
    finishMemory(rs, 'salamina', [
      { wait: 0.6 }, { fn: () => SFX.fanfare() },
      { title: 'VITÓRIA EM SALAMINA!', sub: 'A FROTA PERSA FOI DESTRUÍDA', dur: 3 },
      { say: 'Do alto de um morro, o rei Xerxes assistiu à derrota de sua frota.', dur: 3.2 },
      { say: 'Os navios de Atenas foram pagos com a prata das minas de Láurion: as "corujas" salvaram a Grécia!', dur: 4 },
      { say: 'Depois de Salamina, os persas nunca mais conseguiram conquistar Atenas.', dur: 3.2 },
    ]);
  }

  // ---------------------------------------------------------------- MEMÓRIA III — O PARTENON E A PANATENEIA (v1.7: refeita)
  // Obra perto, carroça de mármore perto, cada viagem tem um desafio diferente e um minijogo de encaixe.
  const SITE_X = -620, SITE_W = 1000, CART_X = 1250, NEED = 5, GY = 977, DH = 64;
  const PDY = 62;   // 2.4.6: a rua desta memória fica 62 pontos abaixo da base dos desenhos (obra, carroça, Fídias, Péricles, corrida)
  const RACE_END = 4300, HURDLES = [320, 960, 1560, 2160, 2760, 3360, 3880];
  function parBounds(phase) {
    BOUNDS.memoria_partenon = phase === 'race' ? [-1275, RACE_END + 700] : [-1275, CART_X + 650];
    PLAYER_BOUNDS.memoria_partenon = phase === 'race' ? [-1240, RACE_END + 520] : [-1240, CART_X + 230];
  }
  function dusk(on) {
    buildUI(); let d = UI.root.querySelector('.age-dusk');
    if (!d && on) { d = document.createElement('div'); d.className = 'age-dusk'; d.style.cssText = 'position:absolute;inset:0;pointer-events:none;transition:opacity 1.2s;opacity:0;background:linear-gradient(rgba(60,30,120,.6),rgba(255,120,40,.38) 70%,rgba(60,20,0,.5));mix-blend-mode:multiply;background-blend-mode:normal'; UI.root.insertBefore(d, UI.root.firstChild); }
    if (d) d.style.opacity = on ? 1 : 0;
  }
  // tambor de coluna em pé (y = base)
  function drawDrum(g, x, y, w, h, a) {
    a = a === undefined ? 1 : a;
    g.lineStyle(3, 0x5a5040, 0.9 * a); g.beginFill(0xcfc7b2, a); g.drawRect(x - w / 2, y - h, w, h); g.endFill(); g.lineStyle(0);
    g.beginFill(0xf6f1e4, a); g.drawRect(x - w / 2 + w * 0.1, y - h, w * 0.42, h); g.endFill();
    g.beginFill(0xb3aa93, a); for (let k = -2; k <= 2; k++) g.drawRect(x + k * w * 0.19 - 1.5, y - h + 3, 3, h - 6); g.endFill();
    g.beginFill(0xfdfaf2, a); g.drawEllipse(x, y - h, w / 2, Math.max(4, w * 0.13)); g.endFill();
    g.lineStyle(2, 0x8f8672, 0.8 * a); g.drawEllipse(x, y - h, w / 2, Math.max(4, w * 0.13)); g.moveTo(x - w / 2, y); g.lineTo(x + w / 2, y); g.lineStyle(0);
  }
  function setupPartenon(rs) {
    const st = rs.__age; st.enemies = []; st.apples = [];
    memBackdrop(rs, 'city');
    const layer = fxLayer(rs);
    const saved = AGE.story.parN || 0;
    st.par = { phase: 'build', delivered: Math.min(NEED, saved), loose: null, rollers: [], rollQ: [], trip: -1, place: null, flying: null };
    parBounds('build');
    const p = player(rs); if (p) p.setX(SITE_X + SITE_W / 2 + 200);
    // trabalhadores, Fídias e Péricles
    const WA = npcAnim('escravo'), WALK = WA ? WA.Right : [1, 2, 3].map((i) => tex(resFile('Male Character 4_Walking Right_' + i + '.png'))).filter(Boolean);
    const T = tex(resFile('Male Character 4_Walking Down_1.png'));
    st.parNpcs = [[SITE_X + SITE_W / 2 + 120, 0xffe0a0, 'Fídias'], [SITE_X + SITE_W / 2 + 300, 0xd0b0ff, 'Péricles']].map(([x, tint, name]) => {
      const NT = tex(npcFile(LOOK_BY_LABEL[name], 'Down'));
      if (!T && !NT) return null; const s = new PIXI.Sprite(NT || T); s.anchor.set(0.5, NT ? 43 / 44 : 1); s.scale.set(NT ? 4.2 : 5.6); s.tint = NT ? 0xffffff : tint; s.x = x; s.y = GY + PDY; s.zIndex = 8; layer.addChild(s);
      const lab = new PIXI.Text(name, { fontFamily: 'AgePixel, monospace', fontSize: 22, fill: 0xfff3c4, stroke: 0x000000, strokeThickness: 5 }); lab.anchor.set(0.5, 1); lab.x = x; lab.y = GY + PDY - 175; lab.zIndex = 8; layer.addChild(lab);
      return { s, name };
    }).filter(Boolean);
    st.workers = [SITE_X - 300, SITE_X + 40, SITE_X + 330].map((x, i) => {
      if (!WALK.length) return null; const sc = WA ? 3.6 : 4.8; const s = new PIXI.Sprite(WALK[0]); s.anchor.set(0.5, WA ? 43 / 44 : 1); s.scale.set(sc); s.tint = WA ? 0xffffff : [0xe8c8a0, 0xc8a080, 0xf0d8b0][i]; s.x = x; s.y = 887 + PDY - (i === 1 ? 140 : 0); s.zIndex = 4; if (i === 2) s.scale.x = -sc; layer.addChild(s); return { s, ph: i * 1.7 };
    }).filter(Boolean);
    // carroça com boi (mármore do monte Pentélico)
    const cart = new PIXI.Graphics(); cart.zIndex = 6; layer.addChild(cart); st.cartG = cart;
    const sign = new PIXI.Text('MÁRMORE DO PENTÉLICO', { fontFamily: 'AgePixel, monospace', fontSize: 20, fill: 0xfff3c4, stroke: 0x000000, strokeThickness: 5 });
    sign.anchor.set(0.5, 1); sign.x = CART_X; sign.y = GY + PDY - 210; sign.zIndex = 7; layer.addChild(sign); st.cartSign = sign;
    const carryG = new PIXI.Graphics(); drawDrum(carryG, 0, 0, 92, 58); carryG.zIndex = 12; carryG.visible = false; layer.addChild(carryG); st.carryG = carryG;
    const looseG = new PIXI.Graphics(); drawDrum(looseG, 0, 0, 92, 58); looseG.zIndex = 9; looseG.visible = false; layer.addChild(looseG); st.looseG = looseG;
    st.rollG = new PIXI.Graphics(); st.rollG.zIndex = 11; layer.addChild(st.rollG);
    st.arrowG = new PIXI.Graphics(); st.arrowG.zIndex = 13; layer.addChild(st.arrowG);
    if (st.site) st.site.y = PDY; cart.y = PDY; st.rollG.y = PDY;
    drawSite(rs); drawCart(rs);
    const ck = AGE.story.memCk === 'partenon_race';
    const intro = [{ wait: 0.3 }, { title: 'MEMÓRIA III', sub: 'O PARTENON, 447 a.C.', dur: 3 }];
    if (ck) { st.par.delivered = NEED; drawSite(rs); return cutscene(rs, intro.concat([{ say: 'De volta à Panateneia! A corrida das tochas vai recomeçar.', dur: 2.6 }]), () => startRace(rs)); }
    if (saved > 0) return cutscene(rs, intro.concat([{ say: 'FÍDIAS: "Você voltou! Já temos ' + saved + ' de ' + NEED + ' fileiras. Vamos terminar!"', dur: 3 }]), () => toast('Pegue o mármore na carroça ▶ e encaixe na obra ◀', 3));
    cutscene(rs, intro.concat([
      { say: 'Depois das guerras, Atenas vive sua Era de Ouro. Péricles decide reconstruir a Acrópole, queimada pelos persas.', dur: 4.2 },
      { cam: SITE_X, dur: 1.4, say: 'O escultor Fídias comanda a obra do novo templo de Atena: o Partenon.', hold: 2.6 },
      { say: 'FÍDIAS: "Cada coluna é feita de tambores de mármore, um em cima do outro. Precisamos de mais ' + NEED + ' fileiras!"', dur: 4.2 },
      { cam: CART_X, dur: 1.4, say: 'PÉRICLES: "A carroça trouxe o mármore do monte Pentélico. Leve um tambor de cada vez, Nikias!"', hold: 3.2 },
      { cam: 'player', dur: 1.0 },
    ]), () => toast('Pegue o tambor na carroça (E / OK), traga até a obra e encaixe na hora certa!', 3.6));
  }
  function drawCart(rs) {
    const st = rs.__age, g = st.cartG, P = st.par; if (!g) return;
    g.clear(); const x = CART_X;
    // boi
    g.beginFill(0x7a4a26); g.drawRoundedRect(x + 120, 840, 150, 80, 30); g.endFill();
    g.beginFill(0x8a5a30); g.drawRoundedRect(x + 250, 830, 60, 52, 16); g.endFill();
    g.beginFill(0xf0e6cc); g.drawRect(x + 262, 818, 8, 18); g.drawRect(x + 292, 818, 8, 18); g.endFill();
    g.beginFill(0x000000); g.drawRect(x + 290, 848, 6, 6); g.endFill();
    g.beginFill(0x5e3818); [x + 132, x + 160, x + 228, x + 252].forEach((lx) => g.drawRect(lx, 912, 14, 65)); g.endFill();
    g.lineStyle(6, 0x4a2e14); g.moveTo(x + 60, 905); g.lineTo(x + 140, 870); g.lineStyle(0);
    // carroça
    g.beginFill(0x7a5228); g.drawRect(x - 130, 880, 200, 30); g.endFill();
    g.beginFill(0x5a3a1c); g.drawRect(x - 130, 905, 200, 8); g.endFill();
    [x - 90, x + 30].forEach((wx) => { g.beginFill(0x4a2e14); g.drawCircle(wx, 940, 36); g.endFill(); g.beginFill(0x8a6a3e); g.drawCircle(wx, 940, 26); g.endFill(); g.lineStyle(4, 0x4a2e14); for (let k = 0; k < 4; k++) { const a = k * Math.PI / 4; g.moveTo(wx - Math.cos(a) * 26, 940 - Math.sin(a) * 26); g.lineTo(wx + Math.cos(a) * 26, 940 + Math.sin(a) * 26); } g.lineStyle(0); g.beginFill(0x4a2e14); g.drawCircle(wx, 940, 7); g.endFill(); });
    // tambores que ainda faltam
    const left = P ? NEED - P.delivered - (st.carry ? 1 : 0) - (P.loose ? 1 : 0) - (P.flying ? 1 : 0) : 0;
    for (let i = 0; i < Math.min(3, left); i++) drawDrum(g, x - 90 + i * 64, 880, 58, 40);
  }
  function drawSite(rs) {
    const st = rs.__age, g = st.site; if (!g) return;
    const n = st.par ? st.par.delivered : NEED, done = n >= NEED;
    g.clear();
    const x0 = SITE_X - SITE_W / 2, W = SITE_W, top = 887, COLS = 8;
    // paredão de pedra da Acrópole atrás da obra (separa o templo da cidade)
    g.beginFill(0x9c8460); g.drawPolygon([x0 - 300, 980, x0 - 230, 640, x0 - 90, 520, x0 + W + 90, 520, x0 + W + 240, 650, x0 + W + 320, 980]); g.endFill();
    g.beginFill(0xb59a6e); g.drawPolygon([x0 - 230, 640, x0 - 90, 520, x0 + W + 90, 520, x0 + W + 240, 650, x0 + W + 180, 660, x0 + W + 60, 560, x0 - 60, 560, x0 - 180, 660]); g.endFill();
    g.lineStyle(4, 0x7d6646, 0.8); for (let k = 0; k < 6; k++) { const yy = 600 + k * 62; g.moveTo(x0 - 260 + k * 10, yy); g.lineTo(x0 + W + 270 - k * 10, yy + (k % 2 ? 8 : -6)); } g.lineStyle(0);
    // rocha da Acrópole + degraus (crepidoma)
    g.beginFill(0x9c8a68); g.drawRect(x0 - 140, 962, W + 280, 20); g.endFill();
    g.beginFill(0xb9a27a); for (let k = 0; k < 9; k++) g.drawRect(x0 - 130 + k * (W + 260) / 9, 966, 70, 8); g.endFill();
    [[x0 - 36, 945, W + 72, 22], [x0 - 18, 922, W + 36, 24], [x0, 899, W, 24]].forEach(([x, y, w, h]) => {
      g.beginFill(0xe6dfcc); g.drawRect(x, y, w, h); g.endFill(); g.beginFill(0xc9c0a8); g.drawRect(x, y + h - 5, w, 5); g.endFill();
    });
    const colX = (c) => x0 + 56 + c * ((W - 112) / (COLS - 1));
    // parede interna (cela) ao fundo
    g.beginFill(0xd8cfb8, done ? 1 : Math.min(1, n * 0.22)); g.drawRect(x0 + 120, top - n * DH, W - 240, n * DH); g.endFill();
    for (let c = 0; c < COLS; c++) {
      const xx = colX(c);
      for (let r = 0; r < NEED; r++) {
        const w = 74 - r * 2, yb = top - r * DH;
        if (r < n) drawDrum(g, xx, yb, w, DH);
        else { g.lineStyle(2, 0xffffff, 0.28); g.drawRect(xx - w / 2, yb - DH, w, DH); g.lineStyle(0); }
      }
      if (done) { g.lineStyle(3, 0x5a5040); g.beginFill(0xf1ebdc); g.drawPolygon([xx - 32, top - NEED * DH, xx + 32, top - NEED * DH, xx + 46, top - NEED * DH - 14, xx - 46, top - NEED * DH - 14]); g.endFill(); g.beginFill(0xe6dfcc); g.drawRect(xx - 48, top - NEED * DH - 26, 96, 12); g.endFill(); g.lineStyle(0); }
    }
    const capY = top - NEED * DH - 26;
    if (!done) {
      // andaimes e guindaste de madeira
      g.lineStyle(7, 0x8a6a3e, 0.95);
      [x0 - 26, x0 + W / 2, x0 + W + 26].forEach((px) => { g.moveTo(px, 960); g.lineTo(px, capY - 30); });
      [780, 660].forEach((py) => { g.moveTo(x0 - 40, py); g.lineTo(x0 + W + 40, py); });
      g.lineStyle(4, 0x8a6a3e, 0.8); g.moveTo(x0 - 26, 960); g.lineTo(x0 + W / 2, 660); g.moveTo(x0 + W + 26, 960); g.lineTo(x0 + W / 2, 660);
      g.lineStyle(0); g.beginFill(0x6a4a24); g.drawRect(x0 - 40, 652, W + 80, 10); g.drawRect(x0 - 40, 772, W + 80, 10); g.endFill();
      const cxr = x0 + W + 90; g.lineStyle(9, 0x6a4a24); g.moveTo(cxr - 50, 960); g.lineTo(cxr, 520); g.moveTo(cxr + 50, 960); g.lineTo(cxr, 520); g.moveTo(cxr, 520); g.lineTo(x0 + W - 120, 470);
      g.lineStyle(3, 0x3a2a14); g.moveTo(x0 + W - 120, 470); g.lineTo(x0 + W - 120, 600); g.lineStyle(0);
      g.beginFill(0x4a2e14); g.drawCircle(cxr, 880, 22); g.endFill(); g.beginFill(0x8a6a3e); g.drawCircle(cxr, 880, 12); g.endFill();
    } else {
      // entablamento pintado + frontão
      g.beginFill(0xe9e2cf); g.drawRect(x0 - 20, capY - 34, W + 40, 34); g.endFill();
      g.beginFill(0x2f5aa8); g.drawRect(x0 - 20, capY - 74, W + 40, 40); g.endFill();
      for (let k = 0; k < 16; k++) { const tx = x0 - 10 + k * (W + 20) / 16; g.beginFill(0x1d3a78); g.drawRect(tx, capY - 72, 18, 36); g.endFill(); g.beginFill(0xb8322a); g.drawRect(tx + 22, capY - 70, (W + 20) / 16 - 26, 32); g.endFill(); g.beginFill(0xffd36a); g.drawCircle(tx + 22 + ((W + 20) / 16 - 26) / 2, capY - 54, 6); g.endFill(); }
      g.beginFill(0xf1ebdc); g.drawRect(x0 - 32, capY - 92, W + 64, 18); g.endFill();
      g.beginFill(0xf1ebdc); g.drawPolygon([x0 - 40, capY - 92, x0 + W + 40, capY - 92, x0 + W / 2, capY - 230]); g.endFill();
      g.beginFill(0x2f5aa8); g.drawPolygon([x0 + 10, capY - 100, x0 + W - 10, capY - 100, x0 + W / 2, capY - 212]); g.endFill();
      g.beginFill(0xf6f1e4); [[0.28, 34], [0.38, 50], [0.5, 70], [0.62, 50], [0.72, 34]].forEach(([f, h]) => g.drawRoundedRect(x0 + W * f - 14, capY - 100 - h, 28, h, 10)); g.endFill();
      g.beginFill(0xffd36a); g.drawCircle(x0 + W / 2, capY - 236, 16); g.drawCircle(x0 - 40, capY - 98, 12); g.drawCircle(x0 + W + 40, capY - 98, 12); g.endFill();
    }
  }
  const PAR_FACTS = ['O Partenon foi feito com cerca de 100 mil toneladas de mármore do monte Pentélico.',
    'As colunas são um pouco mais grossas no meio, para parecerem retas de longe.',
    'Os arquitetos se chamavam Ictino e Calícrates. Fídias cuidou das esculturas.',
    'O templo era pintado de cores vivas: azul, vermelho e dourado!',
    'Dentro ficou Atena Partenos: 12 metros de ouro e marfim. O templo ficou pronto em 438 a.C.'];
  const TRIP_EVENT = ['none', 'roll', 'thieves', 'roll+thief', 'final'];
  function startTrip(rs, i) {
    const st = rs.__age, P = st.par, p = player(rs), pc = cx(p), ev = TRIP_EVENT[i] || 'none', d = AGE.flags.diff;
    P.trip = i;
    const nRoll = { facil: 2, normal: 3, dificil: 4 }[d] || 3;
    if (ev === 'roll' || ev === 'roll+thief' || ev === 'final') {
      const n = ev === 'final' ? nRoll + 1 : ev === 'roll+thief' ? nRoll : nRoll;
      for (let k = 0; k < n; k++) P.rollQ.push({ at: now() + 1.4 + k * (ev === 'final' ? 1.15 : 1.5), v: (ev === 'roll' ? 380 : 460) + k * 20 });
      SFX.warn(); toast(ev === 'final' ? 'ÚLTIMO TAMBOR! Tambores rolando e ladrões... cuidado!' : 'Tambores rolando da Acrópole! PULE por cima deles!', 2.6);
    }
    if (ev === 'thieves' || ev === 'roll+thief' || ev === 'final') {
      const xs = ev === 'thieves' ? [pc - 650, pc - 860] : ev === 'final' ? [pc - 760, pc - 1000] : [pc - 820];
      xs.forEach((x, k) => spawnFoe(rs, k % 2 ? 'inimigo2' : 'inimigo', Math.max(SITE_X + SITE_W / 2 + 60, x), { tint: '170;130;90', hp: 2, big: ev === 'final' && k === 1 }));
      if (ev === 'thieves') setTimeout(() => toast('Ladrões de mármore! Solte o tambor (E / OK) e lute — ou pule por cima.', 3.2), 400);
    }
  }
  function placeMeter(show, P) {
    buildUI(); let m = UI.root.querySelector('.age-place');
    if (!m) {
      m = document.createElement('div'); m.className = 'age-place';
      m.innerHTML = '<div class="l">ENCAIXE O TAMBOR — APERTE <b>E / OK</b> NO DOURADO</div><div class="bar"><i class="z"></i><i class="n"></i></div>';
      const css = document.createElement('style'); css.textContent = `
        .age-place { position:absolute; left:50%; bottom:max(24vh,96px); transform:translateX(-50%); width:min(62vw,560px); opacity:0; transition:opacity .2s; pointer-events:none; text-align:center; font-family:AgePixel,monospace; }
        .age-place.show { opacity:1; }
        .age-place .l { display:inline-block; padding:3px 10px; background:rgba(20,14,8,.8); border-radius:4px; font-size:max(11px,1.1vw); color:#fff3c4; text-shadow:2px 2px 0 #000; margin-bottom:6px; letter-spacing:1px; }
        .age-place .bar { position:relative; height:max(26px,4.4vh); background:rgba(20,14,8,.85); border:3px solid #c8962e; border-radius:6px; overflow:hidden; }
        .age-place .z { position:absolute; top:0; bottom:0; background:linear-gradient(#ffe9a0,#d8a530); box-shadow:0 0 12px #ffd36a; }
        .age-place .n { position:absolute; top:-2px; bottom:-2px; width:6px; margin-left:-3px; background:#fff; box-shadow:0 0 0 2px #000; }
        .age-place.ok .bar { border-color:#7dff7d; } .age-place.bad .bar { border-color:#ff5a4a; animation: ageShakeX .25s; }
        @keyframes ageShakeX { 25% { transform:translateX(-6px); } 75% { transform:translateX(6px); } }`;
      document.head.appendChild(css); UI.root.appendChild(m);
    }
    m.classList.toggle('show', !!show);
    if (show && P) { const z = m.querySelector('.z'); z.style.left = (50 - P.zone * 50) + '%'; z.style.width = (P.zone * 100) + '%'; m.querySelector('.n').style.left = (P.pos * 100) + '%'; }
    return m;
  }
  function updatePartenon(rs, dt, input) {
    const st = rs.__age, P = st.par, p = player(rs); if (!P || !p) return;
    const pc = cx(p), pf = p.getBehavior('PlatformerObject'), t = now();
    // céu acompanha a câmera (antes sobrava um pedaço cinza)
    const layer = rs.getLayer(''), sky = rs.getObjects('NewPanelSprite')[0];
    if (sky) { const w = Math.max(2290, layer.getCameraWidth() + 240); sky.setWidth(w); sky.setX(layer.getCameraX() - w / 2); }
    st.parNpcs && st.parNpcs.forEach((n, i) => { n.s.scale.x = Math.abs(n.s.scale.x) * (pc < n.s.x ? -1 : 1); n.s.y = GY + PDY + Math.abs(Math.sin(t * 2 + i)) * -3; });
    if (P.phase === 'build') {
      (st.workers || []).forEach((w, i) => { const k = Math.sin(t * 6 + w.ph); w.s.y = (i === 1 ? 747 : 887) + PDY + (k > 0.7 ? -6 : 0); if (k > 0.97 && Math.random() < 0.3) burst(rs, w.s.x + (w.s.scale.x > 0 ? 30 : -30), w.s.y - 50, { n: 4, color: [0xffffff, 0xffd36a], speed: 160, life: 0.25, grav: 400, size: 4 }); });
      const target = st.carry ? SITE_X : P.loose ? P.loose.x : CART_X;
      const dist = Math.round(Math.abs(target - pc) / 40);
      const what = st.carry ? 'LEVE ATÉ A OBRA' : P.loose ? 'PEGUE O TAMBOR QUE CAIU' : 'PEGUE O TAMBOR NA CARROÇA';
      memHud('PARTENON ' + P.delivered + '/' + NEED + '  •  ' + what + (dist > 6 ? (target < pc ? '  ◀ ' : '  ▶ ') + dist + 'm' : ''));
      // seta flutuante indicando o destino
      const ag = st.arrowG; ag.clear();
      if (dist > 6 && !st.cut && !P.place) { const dir = target < pc ? -1 : 1, ax = pc + dir * 110, ay = p.getY() - 30 + Math.sin(t * 6) * 6; ag.beginFill(0xffd36a); ag.lineStyle(3, 0x000000); ag.drawPolygon([ax + dir * 26, ay, ax - dir * 6, ay - 18, ax - dir * 6, ay + 18]); ag.endFill(); ag.lineStyle(0); }
      // tambor carregado
      st.carryG.visible = !!st.carry && !P.place; st.carryG.x = pc; st.carryG.y = p.getY() + 14 + (pf.isMovingEvenALittle() && pf.isOnFloor() ? Math.abs(Math.sin(t * 12)) * -4 : 0);
      st.looseG.visible = !!P.loose; if (P.loose) { st.looseG.x = P.loose.x; st.looseG.y = GY + PDY; }
      if (st.carry && !P.place) { pf.setMaxSpeed(250); pf.setJumpSpeed(560); } else if (!P.place) { pf.setMaxSpeed(300); pf.setJumpSpeed(600); }
      updateRollers(rs, dt);
      if (P.flying) {
        const f = P.flying; f.t += dt; const k = Math.min(1, f.t / 0.7), e = 1 - Math.pow(1 - k, 3);
        f.g.x = f.x0 + (f.x1 - f.x0) * e; f.g.y = f.y0 + (f.y1 - f.y0) * e - Math.sin(k * Math.PI) * 160;
        if (k >= 1) { f.g.destroy(); P.flying = null; landDrum(rs); }
      }
      if (P.place) return updatePlace(rs, dt, input, p, pf);
      if (st.cut || st.dlg) return;
      const E = input.wasKeyJustPressed(69);
      if (st.carry) {
        if (Math.abs(pc - SITE_X) < SITE_W / 2 + 80) {
          st.extraPrompt = 'Encaixar o tambor';
          if (E) { input.clearAllPressedKeys(); startPlace(rs, p, pf); }
        } else {
          st.extraPrompt = 'Soltar o tambor';
          if (E) { input.clearAllPressedKeys(); P.loose = { x: pc }; st.carry = null; SFX.land(); }
        }
        if (st.carry && st.knock && st.knock.t > 0) { P.loose = { x: pc }; st.carry = null; SFX.deny(); toast('Você deixou o tambor cair! Pegue de novo.', 1.8); burst(rs, pc, 960 + PDY, { n: 10, color: [0xffffff, 0xd9d2c0], speed: 200, life: 0.4, grav: 600, size: 6 }); }
      } else if (P.loose && Math.abs(P.loose.x - pc) < 110) {
        st.extraPrompt = 'Pegar o tambor';
        if (E) { input.clearAllPressedKeys(); P.loose = null; st.carry = true; SFX.pickup(); }
      } else if (!P.loose && Math.abs(pc - CART_X) < 200 && P.delivered < NEED && !P.flying) {
        st.extraPrompt = 'Pegar um tambor de mármore';
        if (E) { input.clearAllPressedKeys(); st.carry = true; SFX.pickup(); drawCart(rs); startTrip(rs, P.delivered); }
      }
    } else if (P.phase === 'race') updateRace(rs, dt);
  }
  // pés do herói (a caixa de colisão do sprite passa um pouco do chão)
  function feetY(rs, p, pf) {
    const st = rs.__age, b = p.getAABB().max[1];
    if (pf.isOnFloor() && !pf.isJumping()) st.footOff = b - GY;
    return b - (st.footOff === undefined ? 62 : st.footOff);
  }
  function updateRollers(rs, dt) {
    const st = rs.__age, P = st.par, p = player(rs), t = now(), g = st.rollG, layer = rs.getLayer('');
    while (P.rollQ.length && t >= P.rollQ[0].at) { const q = P.rollQ.shift(); P.rollers.push({ x: Math.max(SITE_X + SITE_W / 2 + 40, layer.getCameraX() - layer.getCameraWidth() / 2 - 60), v: q.v, a: 0 }); SFX.whoosh(); }
    g.clear(); if (!P.rollers.length) return;
    const feet = feetY(rs, p, p.getBehavior('PlatformerObject')), pc = cx(p);
    for (let i = P.rollers.length - 1; i >= 0; i--) {
      const r = P.rollers[i]; r.x += r.v * dt; r.a += (r.v / 32) * dt;
      const R = 32, y = GY - R;
      g.beginFill(0xcfc7b2); g.drawCircle(r.x, y, R); g.endFill(); g.beginFill(0xf6f1e4); g.drawCircle(r.x - 5, y - 5, R - 10); g.endFill();
      g.lineStyle(3, 0x8f8672); for (let k = 0; k < 3; k++) { const a = r.a + k * Math.PI / 3; g.moveTo(r.x - Math.cos(a) * (R - 4), y - Math.sin(a) * (R - 4)); g.lineTo(r.x + Math.cos(a) * (R - 4), y + Math.sin(a) * (R - 4)); } g.lineStyle(0);
      if (Math.random() < 0.3) burst(rs, r.x - R, GY + PDY - 4, { n: 1, color: [0xc9b48a], speed: 80, life: 0.3, angle: -Math.PI / 2, spread: 1, grav: 300, size: 5 });
      if (!r.hit && Math.abs(r.x - pc) < R + 14 && feet > GY - 2 * R + 14) { r.hit = true; if (damagePlayer(rs, 1, r.x - 40, 'melee')) shake(rs, 8, 0.2); }
      if (r.x > CART_X + 900) P.rollers.splice(i, 1);
    }
  }
  function startPlace(rs, p, pf) {
    const st = rs.__age, P = st.par, d = AGE.flags.diff;
    const speed = (0.9 + P.delivered * 0.22) * ({ facil: 0.8, normal: 1, dificil: 1.25 }[d] || 1);
    const zone = Math.max(0.1, 0.24 - P.delivered * 0.025 + (d === 'facil' ? 0.06 : d === 'dificil' ? -0.03 : 0));
    P.place = { pos: 0, dir: 1, speed, zone, tries: 0, cool: 0.25 };
    pf.ignoreDefaultControls(true); p.flipX(cx(p) > SITE_X);
    SFX.select(); placeMeter(true, P.place);
  }
  function updatePlace(rs, dt, input, p, pf) {
    const st = rs.__age, P = st.par, L = P.place, m = placeMeter(true, L);
    L.cool -= dt; L.pos += L.dir * L.speed * dt;
    if (L.pos > 1) { L.pos = 2 - L.pos; L.dir = -1; } if (L.pos < 0) { L.pos = -L.pos; L.dir = 1; }
    st.carryG.visible = true; st.carryG.x = cx(p); st.carryG.y = p.getY() + 14;
    const E = input.wasKeyJustPressed(69) || input.wasKeyJustPressed(13) || input.wasKeyJustPressed(32);
    if (E && L.cool <= 0) {
      input.clearAllPressedKeys(); L.cool = 0.35;
      const off = Math.abs(L.pos - 0.5);
      if (off <= L.zone / 2) {
        const perfect = off <= L.zone / 6;
        m.classList.remove('bad'); m.classList.add('ok'); setTimeout(() => { m.classList.remove('ok'); placeMeter(false); }, 350);
        P.place = null; st.carry = null; st.carryG.visible = false; pf.ignoreDefaultControls(false);
        if (perfect) { SFX.itemGet(); toast('PERFEITO! Fídias aplaude.', 1.6); AGE.stats.perfect = (AGE.stats.perfect || 0) + 1; } else SFX.pickup();
        // o guindaste leva o tambor até o topo das colunas
        const g = new PIXI.Graphics(); drawDrum(g, 0, 0, 92, 58); g.zIndex = 12; fxLayer(rs).addChild(g);
        P.flying = { g, t: 0, x0: cx(p), y0: p.getY() + 14, x1: SITE_X, y1: 887 + PDY - P.delivered * DH };
      } else {
        L.tries++; SFX.deny(); m.classList.remove('bad'); void m.offsetWidth; m.classList.add('bad'); shake(rs, 4, 0.15);
        const tip = L.pos < 0.5 ? 'Cedo demais!' : 'Tarde demais!';
        toast('FÍDIAS: "' + tip + ' Mais uma vez."', 1.2);
        if (L.tries >= 3) { L.zone = Math.min(0.4, L.zone + 0.06); L.speed *= 0.85; }
      }
    }
  }
  function landDrum(rs) {
    const st = rs.__age, P = st.par;
    P.delivered++; AGE.story.parN = P.delivered;
    SFX.clang(); shake(rs, 6, 0.25); drawSite(rs); drawCart(rs);
    burst(rs, SITE_X, 887 + PDY - P.delivered * DH, { n: 28, color: [0xffffff, 0xe8e2d2, 0xffd36a], speed: 320, life: 0.7, grav: 300, size: 7 });
    toast(PAR_FACTS[P.delivered - 1], 4);
    saveProgress(rs, 'memoria_partenon', { notify: false });
    if (P.delivered >= NEED) { P.phase = 'built'; memHud(''); st.arrowG.clear(); st.rollG.clear(); P.rollers = []; P.rollQ = []; (st.workers || []).forEach((w) => w.s.visible = false); setTimeout(() => { if (curScene === rs) partenonBuilt(rs); }, 900); }
  }
  function partenonBuilt(rs) {
    const st = rs.__age;
    (st.enemies || []).forEach((e) => { if (e.state !== 'dead') { try { e.o.deleteFromScene(rs); } catch (err) {} e.state = 'dead'; } });
    AGE.story.memCk = 'partenon_race'; saveProgress(rs, 'memoria_partenon', { notify: false });
    cutscene(rs, [{ wait: 0.4 }, { cam: SITE_X, dur: 1.6 }, { fn: () => { SFX.fanfare(); shake(rs, 5, 0.6); burst(rs, SITE_X, 560 + PDY, { n: 40, color: [0xffd36a, 0xffffff, 0x2f5aa8, 0xb8322a], speed: 420, life: 1.1, grav: 200, size: 8 }); } },
      { title: 'O PARTENON', sub: 'O TEMPLO DE ATENA ESTÁ DE PÉ', dur: 3.2 },
      { say: 'FÍDIAS: "Olhe as cores, Nikias! Azul, vermelho e ouro. E lá dentro ficará Atena Partenos."', dur: 3.8 },
      { say: 'PÉRICLES: "Para celebrar, faremos a Panateneia, o grande festival de Atena!"', dur: 3.2 },
      { say: 'PÉRICLES: "Ao pôr do sol começa a lampadedromia, a corrida das tochas. Pule as barreiras e não deixe ninguém passar!"', dur: 4.4 },
      { cam: 'player', dur: 1.0 },
    ], () => startRace(rs));
  }
  function startRace(rs) {
    const st = rs.__age, p = player(rs), layer = fxLayer(rs), P = st.par;
    P.phase = 'race'; parBounds('race'); dusk(true); placeMeter(false); memHud('');
    const AT = npcAnim('atleta'), frames = AT ? AT.Right : [1, 2, 3].map((i) => tex(resFile('Male Character 4_Walking Right_' + i + '.png'))).filter(Boolean);
    const sp = { facil: [226, 238, 252], normal: [244, 256, 270], dificil: [260, 274, 288] }[AGE.flags.diff] || [244, 256, 270];
    (st.racers || []).forEach((r) => { r.s.destroy(); r.torch.destroy(); }); st.racers = [];
    const x0 = SITE_X + SITE_W / 2 + 160;
    ['Cálias', 'Lísias', 'Damon'].forEach((name, i) => {
      if (!frames.length) return;
      const s = new PIXI.AnimatedSprite(frames); s.anchor.set(0.5, AT ? 43 / 44 : 1); s.scale.set(AT ? 4.2 : 5.6); s.tint = [0xffc8c8, 0xc8ffc8, 0xc8e0ff][i]; s.animationSpeed = 0.25;
      s.x = x0 + 90 + i * 70; s.y = GY + PDY; s.zIndex = 9 - i; layer.addChild(s);
      const torch = new PIXI.Graphics(); torch.zIndex = 9; layer.addChild(torch);
      const lab = new PIXI.Text(name, { fontFamily: 'AgePixel, monospace', fontSize: 18, fill: 0xffffff, stroke: 0x000000, strokeThickness: 4 }); lab.anchor.set(0.5, 1); lab.y = AT ? -46 : -34; s.addChild(lab); lab.scale.set(1 / (AT ? 4.2 : 5.6));
      st.racers.push({ s, name, v: sp[i], x: s.x, torch, trip: 0, tripChance: { facil: 0.22, normal: 0.14, dificil: 0.07 }[AGE.flags.diff] || 0.14, done: {} });
    });
    if (p) { p.setX(x0); p.flipX(false); }
    // barreiras e chegada
    if (st.hurdG) st.hurdG.destroy();
    const hg = new PIXI.Graphics(); hg.zIndex = 7; hg.y = PDY; layer.addChild(hg); st.hurdG = hg;
    st.hurdles = HURDLES.map((x) => ({ x, down: false }));
    drawHurdles(rs);
    if (!st.finish) {
      const g = new PIXI.Graphics(); g.zIndex = 8; g.y = PDY; layer.addChild(g); st.finish = g;
      g.beginFill(0x6a4a24); g.drawRect(RACE_END - 8, 640, 12, 340); g.drawRect(RACE_END + 196, 640, 12, 340); g.endFill();
      for (let k = 0; k < 8; k++) { g.beginFill(k % 2 ? 0xffffff : 0x111111); g.drawRect(RACE_END + 4 + k * 24, 640, 24, 24); g.endFill(); g.beginFill(k % 2 ? 0x111111 : 0xffffff); g.drawRect(RACE_END + 4 + k * 24, 664, 24, 24); g.endFill(); }
      g.beginFill(0xffd36a); g.drawCircle(RACE_END + 100, 610, 26); g.endFill(); g.beginFill(0x8a4a1a); g.drawRoundedRect(RACE_END + 86, 590, 28, 36, 8); g.endFill();
      // altar com fogo sagrado
      g.beginFill(0xe6dfcc); g.drawRect(RACE_END + 270, 900, 90, 77); g.endFill(); g.beginFill(0xc9c0a8); g.drawRect(RACE_END + 262, 890, 106, 14); g.endFill();
    }
    if (!st.ptorch) { st.ptorch = new PIXI.Graphics(); st.ptorch.zIndex = 13; layer.addChild(st.ptorch); }
    st.race = { t: -3.4, done: false, stumble: 0, hits: 0 };
    toast('Corrida das tochas! Chegue primeiro ao altar. PULE as barreiras!', 3);
  }
  function drawHurdles(rs) {
    const st = rs.__age, g = st.hurdG; g.clear();
    st.hurdles.forEach((h) => {
      if (h.down) { g.beginFill(0x8a6a3e); g.drawRect(h.x - 40, GY - 14, 80, 12); g.endFill(); return; }
      g.beginFill(0x6a4a24); g.drawRect(h.x - 30, GY - 62, 8, 62); g.drawRect(h.x + 22, GY - 62, 8, 62); g.endFill();
      g.beginFill(0xc8962e); g.drawRect(h.x - 38, GY - 66, 76, 12); g.endFill(); g.beginFill(0xffffff); g.drawRect(h.x - 30, GY - 63, 14, 6); g.drawRect(h.x - 2, GY - 63, 14, 6); g.drawRect(h.x + 26, GY - 63, 8, 6); g.endFill();
    });
  }
  function drawTorch(g, x, y, t) {
    g.clear();
    g.beginFill(0x6a4a24); g.drawRect(x - 3, y, 6, 34); g.endFill();
    const f = 1 + Math.sin(t * 22) * 0.15;
    g.beginFill(0xff7a1a, 0.9); g.drawEllipse(x, y - 8, 10 * f, 16 * f); g.endFill();
    g.beginFill(0xffd36a); g.drawEllipse(x, y - 4, 5 * f, 9 * f); g.endFill();
    g.beginFill(0xffa040, 0.18); g.drawCircle(x, y - 6, 46 * f); g.endFill();
  }
  function updateRace(rs, dt) {
    const st = rs.__age, R = st.race, p = player(rs); if (!R || !p) return;
    const pf = p.getBehavior('PlatformerObject'), t = now(), pc = cx(p);
    const hand = p.isFlippedX() ? -28 : 28;
    drawTorch(st.ptorch, pc + hand, p.getY() + 30, t);
    if (Math.random() < 0.25) burst(rs, pc + hand, p.getY() + 14, { n: 1, color: [0xffd36a, 0xff7a1a], speed: 60, life: 0.4, angle: -Math.PI / 2, spread: 0.8, grav: -200, size: 4 });
    st.racers.forEach((r) => drawTorch(r.torch, r.x + 26, r.s.y - 120, t + r.v));
    if (st.cut) return;
    R.t += dt;
    if (R.t < 0) {
      pf.ignoreDefaultControls(true);
      const n = Math.ceil(-R.t); memHud(n > 3 ? '' : String(n));
      if (n !== R.lastN) { R.lastN = n; if (n <= 3) SFX.menu(); }
      return;
    }
    if (!R.go) { R.go = true; pf.ignoreDefaultControls(false); SFX.horn(); memHud('JÁ!'); }
    // barreiras do jogador
    if (R.stumble > 0) { R.stumble -= dt; pf.setMaxSpeed(R.stumble > 0 ? 120 : 300); }
    const feet = feetY(rs, p, pf);
    st.hurdles.forEach((h) => {
      if (!h.down && Math.abs(h.x - pc) < 34 && feet > GY - 48) {
        h.down = true; R.stumble = 0.75; R.hits++; pf.setMaxSpeed(120); SFX.hit(); shake(rs, 6, 0.2); drawHurdles(rs);
        burst(rs, h.x, GY + PDY - 20, { n: 12, color: [0xc8962e, 0x8a6a3e, 0xc9b48a], speed: 260, life: 0.5, grav: 700, size: 6 });
        toast('Tropeçou! Pule as barreiras (W / PULAR).', 1.4);
      }
    });
    let pos = 1;
    const leader = Math.max.apply(null, st.racers.map((r) => r.x));
    st.racers.forEach((r) => {
      if (!r.s.playing) r.s.play();
      let v = r.v * (0.94 + 0.08 * Math.sin(t * 1.3 + r.v));
      if (r.x > RACE_END - 900) v *= 1.06; // arrancada final
      if (r.trip > 0) { r.trip -= dt; v *= 0.4; }
      r.x = Math.min(RACE_END + 240, r.x + v * dt);
      // pulo automático nas barreiras (às vezes tropeçam)
      let hop = 0;
      for (const h of st.hurdles) {
        const k = (r.x - (h.x - 80)) / 130;
        if (k > 0 && k < 1) {
          if (r.done[h.x] === undefined) { r.done[h.x] = Math.random() < r.tripChance; if (r.done[h.x]) { r.trip = 0.7; burst(rs, h.x, GY - 30, { n: 6, color: [0xc9b48a], speed: 160, life: 0.3, grav: 500, size: 5 }); } }
          if (!r.done[h.x]) hop = Math.sin(k * Math.PI) * 80;
        }
      }
      r.s.x = r.x; r.s.y = GY + PDY - hop;
      if (r.x > pc) pos++;
      if (r.x >= RACE_END + 240) r.s.stop();
    });
    const toGo = Math.max(0, Math.round((RACE_END - pc) / 40));
    if (R.t > 0.8) memHud('CORRIDA DAS TOCHAS  •  ' + pos + 'º LUGAR  •  ' + toGo + 'm', pos > 1 && pc < leader - 200);
    const first = st.racers.find((r) => r.x >= RACE_END && !R.done);
    if (pc >= RACE_END && !R.done) {
      R.done = true; memHud(''); SFX.victory(); pf.ignoreDefaultControls(true);
      burst(rs, RACE_END + 315, 880, { n: 40, color: [0xffd36a, 0xff7a1a, 0xffffff], speed: 360, life: 1, grav: -100, size: 8 });
      AGE.story.parN = 0;
      finishMemory(rs, 'partenon', [
        { wait: 0.6 }, { title: 'CAMPEÃO DA PANATENEIA!', sub: 'PRÊMIO: UMA ÂNFORA DE AZEITE SAGRADO', dur: 3.4 },
        { say: 'Nikias acende o fogo do altar de Atena. A cidade inteira comemora.', dur: 3.4 },
        { say: 'Os prêmios da Panateneia eram ânforas pintadas, cheias do azeite das oliveiras sagradas de Atena.', dur: 4 },
        { say: 'O Partenon ainda está de pé na Acrópole, quase 2.500 anos depois.', dur: 3.4 },
        { say: 'PÉRICLES: "Lembre-se, Nikias: nossa força não está só nas pedras, mas no povo que decide junto."', dur: 4 },
      ]);
      setTimeout(() => dusk(false), 1500);
    } else if (first && !R.done) {
      R.done = true; SFX.deny(); pf.ignoreDefaultControls(true);
      toast(first.name + ' chegou primeiro!' + (R.hits ? ' Você tropeçou ' + R.hits + 'x — pule as barreiras.' : ' Tente de novo!'), 2.6);
      setTimeout(() => { if (curScene === rs) { pf.ignoreDefaultControls(false); startRace(rs); } }, 2400);
    }
  }

  // ---------------------------------------------------------------- portais no Salão da Memória
  function setupSalaPortals(rs) {
    const st = rs.__age, layer = fxLayer(rs), p = player(rs); if (!layer || !p) return;
    st.portals = MEM_KEYS.map((n) => {
      const g = new PIXI.Graphics(); g.zIndex = 4; layer.addChild(g);
      const t = new PIXI.Text(MEM[n].title.toUpperCase() + '\n' + MEM[n].year, { fontFamily: 'AgePixel, monospace', fontSize: 34, fill: 0xffe8a0, align: 'center', stroke: 0x000000, strokeThickness: 6 });
      t.anchor.set(0.5, 1); layer.addChild(t); t.zIndex = 5;
      return { n, g, t, x: MEM[n].portal };
    });
    st.portalGround = p.getAABB().max[1];
  }
  function updateSalaPortals(rs, input) {
    const st = rs.__age, p = player(rs); if (!p) return;
    if (st.frames === 6 && !st.portals) setupSalaPortals(rs);
    if (!st.portals) return;
    updateSalaExam(rs, input);
    const y = st.portalGround, t = now();
    st.portals.forEach((o) => {
      const done = memDone(memKey(o.n)), g = o.g; g.clear();
      const c1 = done ? 0x7fd06a : 0x7a5cff, c2 = done ? 0xd8ffc8 : 0xd8c8ff;
      g.beginFill(c1, 0.35 + 0.1 * Math.sin(t * 3)); g.drawEllipse(0, 0, 120, 190); g.endFill();
      g.beginFill(c2, 0.55); g.drawEllipse(0, 0, 80 + Math.sin(t * 4) * 6, 150); g.endFill();
      g.beginFill(0xffffff, 0.6); g.drawEllipse(0, 0, 30, 90); g.endFill();
      g.x = o.x; g.y = y - 200; o.t.x = o.x; o.t.y = y - 400; o.t.text = MEM[o.n].title.toUpperCase() + '\n' + MEM[o.n].year + (done ? '  ✔' : '');
      if (Math.random() < 0.15) burst(rs, o.x + rand(-80, 80), y - rand(60, 340), { n: 1, color: [c2, 0xffffff], speed: 30, life: 0.8, grav: -60, size: 5 });
    });
    if (st.cut || st.dlg || st.dead || st.ended) return;
    const near = st.portals.find((o) => Math.abs(cx(p) - o.x) < 150);
    if (near) {
      st.extraPrompt = (memDone(memKey(near.n)) ? 'Reviver: ' : 'Entrar na memória: ') + MEM[near.n].title;
      if (input.wasKeyJustPressed(69)) { input.clearAllPressedKeys(); AGE.story.memCk = null; saveProgress(rs, 'Sala_info', { notify: false }); goScene(rs, near.n, true); }
    }
  }
  function salaIntroLines() {
    return [
      { say: 'ATENA: "' + HERO + ', a Égide não protege só com bronze. Ela protege com memória."', dur: 3.8 },
      { say: 'ATENA: "Antes de voltar para casa, viva seis momentos que fizeram Atenas ser quem ela é."', dur: 3.8 },
      { say: 'Seis portais de luz brilham no salão: Maratona, Salamina, o Partenon, o Teatro, a Assembleia e o Porto do Pireu.', dur: 3.8 },
      { say: 'Cada memória libera Pergaminhos de Atenas. Leia todos no menu de pausa!', dur: 3 },
    ];
  }
  function updateMemory(rs, dt, input) {
    const name = rs.getName();
    dt = Math.min(0.1, rs.getTimeManager().getElapsedTime() / 1000); // tempo do jogo: igual ao do herói, mesmo com FPS baixo
    if (name === 'memoria_maratona') updateMaratona(rs, dt);
    else if (name === 'memoria_salamina') updateSalamina(rs, dt);
    else if (name === 'memoria_partenon') updatePartenon(rs, dt, input);
    else updateMemory18(rs, name, dt, input);
    memAttack(rs, dt, input); memAnimate(rs);
    updateEnemies(rs, dt); updateArchers(rs, dt); updateFoeShots(rs, dt); memUpdateBackdrop(rs, dt);
  }
  function setupMemory(rs) {
    const name = rs.getName(); rs.__age.memSetup = true;
    rs.getObjects('contato').forEach((o) => o.hide(true));
    const p = player(rs); if (p) { const pf = p.getBehavior('PlatformerObject'); pf.setMaxSpeed(300); pf.setJumpSpeed(600); }
    memHud('');
    saveProgress(rs, name, { notify: false });
    if (name === 'memoria_maratona') setupMaratona(rs);
    else if (name === 'memoria_salamina') setupSalamina(rs);
    else if (name === 'memoria_partenon') setupPartenon(rs);
    else setupMemory18(rs, name);
  }


  // ================================================================ v1.8 — MAIS ATENAS: ASSEMBLEIA, PIREU, TEATRO, PERGAMINHOS E A PROVA DE SÓCRATES
  Object.assign(MEM, {
    memoria_teatro: { n: 'IV', title: 'O Teatro', year: '430 a.C.', place: 'Teatro de Dionísio', portal: 1600 },
    memoria_assembleia: { n: 'V', title: 'A Assembleia', year: '443 a.C.', place: 'Colina da Pnyx', portal: 4300 },
    memoria_pireu: { n: 'VI', title: 'O Porto do Pireu', year: '440 a.C.', place: 'Porto do Pireu', portal: 7350 },
  });
  ['memoria_teatro', 'memoria_assembleia', 'memoria_pireu'].forEach((n) => {
    MEM_KEYS.push(n); GAMEPLAY.push(n); PLACE[n] = MEM[n].place; STAGE[n] = 3; ATK_SCENES.push(n);
    const mangled = n.replace(/_/g, '_95');
    if (!gdjs[mangled + 'Code']) gdjs[mangled + 'Code'] = { func: function () {}, idToCallbackMap: new Map(), localVariables: [] };
  });
  SCENE_TRACK.memoria_teatro = 'village'; SCENE_TRACK.memoria_assembleia = 'village'; SCENE_TRACK.memoria_pireu = 'boss';
  BOUNDS.memoria_assembleia = [-430, 4300]; BOUNDS.memoria_pireu = [-230, 3600]; PLAYER_BOUNDS.memoria_pireu = [-200, 2780]; BOUNDS.memoria_teatro = [-430, 2600];
  const memTotal = () => MEM_KEYS.length;

  // ---------------------------------------------------------------- utilidades
  const ptext = (str, size, color) => { const t = new PIXI.Text(str, { fontFamily: 'AgePixel, monospace', fontSize: size || 20, fill: color || 0xfff3c4, stroke: 0x000000, strokeThickness: 5, align: 'center' }); t.anchor.set(0.5, 1); return t; };
  function personAnims() { const T = (d, i) => tex(resFile('Male Character 4_Walking ' + d + '_' + i + '.png')); return { Left: [1, 2, 3].map((i) => T('Left', i)), Right: [1, 2, 3].map((i) => T('Right', i)), Down: [T('Down', 1)] }; }
  function makePerson(rs, x, tint, scale, label, look) {
    const layer = fxLayer(rs); if (!layer) return null;
    const NA = typeof npcAnim === 'function' ? npcAnim(look || lookFor(label, tint)) : null;
    const A = NA || personAnims(); if (!A.Down[0]) return null;
    if (NA) { scale = (scale || 5.6) * NPC_SC; tint = 0xffffff; }
    const s = new PIXI.AnimatedSprite(A.Down); s.anchor.set(0.5, NA ? 43 / 44 : 1); s.scale.set(scale || 5.6); s.tint = tint; s.x = x; s.y = GY; s.zIndex = 8; s.animationSpeed = 0.16; layer.addChild(s);
    let t = null; if (label) { t = ptext(label, 24); t.zIndex = 9; layer.addChild(t); }
    return { s, A, label: t, cur: 'Down', tx: null, speed: 150, scale: scale || 5.6 };
  }
  function stepPerson(P, dt, px) {
    const s = P.s; let k = 'Down', walking = false;
    if (P.tx !== null && Math.abs(P.tx - s.x) > 10) { const d = Math.sign(P.tx - s.x); s.x += d * P.speed * dt; k = d < 0 ? 'Left' : 'Right'; walking = true; }
    else if (px !== undefined && Math.abs(px - s.x) < 170) k = px < s.x ? 'Left' : 'Right';
    if (P.cur !== k) { P.cur = k; s.textures = P.A[k]; }
    if (walking) { if (!s.playing) s.play(); } else s.gotoAndStop(0);
    if (P.label) { P.label.x = s.x; P.label.y = s.y - s.height - 6; }
  }
  function choicePanel() {
    buildUI(); let pnl = document.querySelector('.age-choice');
    if (!pnl) {
      pnl = document.createElement('div'); pnl.className = 'age-panel age-choice';
      pnl.innerHTML = '<div class="age-box" style="max-width:min(92vw,880px)"><h1 style="font-size:max(18px,2vw)"></h1><div class="n" style="color:#d9c49a;font-size:max(11px,.9vw);margin-bottom:1vh"></div><p class="qq" style="font-family:AgeBody,monospace;font-size:max(17px,1.6vw);line-height:1.25"></p><div class="btns"></div></div>';
      UI.root.appendChild(pnl);
    }
    return pnl;
  }
  function askChoice(rs, o, cb) {
    const st = rs.__age, pnl = choicePanel();
    pnl.querySelector('h1').textContent = o.title || ''; pnl.querySelector('.n').textContent = o.sub || ''; pnl.querySelector('.qq').textContent = o.q;
    st.quiz = true; SFX.paper();
    openMenu(pnl, o.opts.map((txt, k) => ({ label: txt, action: () => {
      closeMenu(); st.quiz = false; try { rs.getGame().getInputManager().clearAllPressedKeys(); } catch (e) {} cb(k);
    } })), { onEsc: () => {} });
  }
  function runQuiz(rs, o, done) {
    let i = 0, score = 0;
    const next = () => {
      if (i >= o.qs.length) return done(score);
      const Q = o.qs[i];
      askChoice(rs, { title: o.title, sub: 'PERGUNTA ' + (i + 1) + ' DE ' + o.qs.length + '   •   ACERTOS: ' + score, q: Q.q, opts: Q.a }, (k) => {
        const right = k === Q.ok; if (right) { score++; SFX.pickup(); } else SFX.deny();
        i++;
        startDialogue(rs, [say(o.who, (right ? 'Certo! ' : 'Hmm, não. A resposta é: ' + Q.a[Q.ok] + '. ') + (Q.why || ''))], next);
      });
    };
    next();
  }

  // ---------------------------------------------------------------- PERGAMINHOS DE ATENAS (enciclopédia que vai sendo liberada)
  const CODEX = [
    { id: 'onde', t: 'Onde fica Atenas', how: 'Comece a aventura.', x: 'Atenas fica na Grécia, no sudeste da Europa, na região da Ática, perto do mar Egeu. É uma das cidades mais antigas do mundo (cerca de 3.400 anos) e é a capital da Grécia até hoje. Na Antiguidade, a Grécia não era um país só: era formada por cidades independentes, as pólis (cidades-Estado), como Atenas, Esparta, Corinto e Tebas.' },
    { id: 'origem', t: 'O nome da cidade', how: 'Comece a aventura.', x: 'Atenas cresceu em volta de uma colina alta, a Acrópole. Segundo o mito, Atena e Poseidon disputaram a cidade: Poseidon fez brotar uma fonte de água salgada (ou deu um cavalo, em outras versões) e Atena deu uma oliveira, que trazia alimento, madeira e azeite. O povo escolheu Atena, deusa da sabedoria, da estratégia e das artes.' },
    { id: 'periodos', t: 'Os períodos da história', how: 'Chegue ao Salão da Memória.', x: 'Arcaico (c. 800–500 a.C.): a política e a sociedade se organizam. Clássico (c. 500–323 a.C.): auge da democracia, da filosofia e das artes. Helenístico (323–146 a.C.): a cultura grega se espalha pelo mundo. Depois, domínio romano (a partir de 146 a.C.), bizantino, latino e otomano. Em 1834, Atenas vira capital da Grécia independente.' },
    { id: 'democracia', t: 'A democracia', how: 'Viva a memória da Assembleia.', x: 'Democracia vem do grego demos (povo) + kratos (poder): "governo do povo". Ela começou a se formar no século VI a.C. com as reformas de Sólon (594 a.C.) e de Clístenes (508 a.C.) e teve seu auge no século V a.C., com Péricles. Era uma democracia DIRETA: os cidadãos votavam pessoalmente, levantando a mão.' },
    { id: 'instituicoes', t: 'Eclésia, Bulé e Helieia', how: 'Viva a memória da Assembleia.', x: 'Eclésia: a assembleia onde os cidadãos discutiam e votavam, na colina da Pnyx. Bulé: o conselho de 500 cidadãos sorteados, que preparava os assuntos da assembleia. Helieia: o tribunal popular, com jurados cidadãos. Péricles criou um pagamento para os jurados, para que os pobres também pudessem participar. Ostracismo: votando em cacos de cerâmica (óstracos), o povo podia afastar alguém da cidade por 10 anos.' },
    { id: 'quem', t: 'Quem podia votar?', how: 'Viva a memória da Assembleia.', x: 'Só os cidadãos: homens livres, adultos, filhos de família ateniense. NÃO votavam: as mulheres, as pessoas escravizadas, os estrangeiros residentes (metecos) e as crianças. Por isso a democracia ateniense era muito diferente da atual: só uma parte da população tinha direitos políticos. Mesmo assim, foi muito importante para as ideias de participação e cidadania.' },
    { id: 'sociedade', t: 'A sociedade', how: 'Viva a memória da Assembleia.', x: 'Cidadãos: homens livres e adultos, com direitos políticos. Mulheres: importantes na família e na religião, mas sem direitos políticos e com vida social limitada. Metecos: estrangeiros que viviam em Atenas, muitos comerciantes e artesãos, sem cidadania. Pessoas escravizadas: trabalhavam em casas, campos, oficinas e minas, sem liberdade. Era uma sociedade muito desigual, mesmo sendo democrática.' },
    { id: 'economia', t: 'A economia', how: 'Viva a memória do Porto do Pireu.', x: 'A economia de Atenas se baseava no comércio marítimo, na agricultura (oliveiras, uvas e cereais), no azeite de oliva, na cerâmica (vasos pintados), na mineração de prata nas minas de Láurion e na pesca. As moedas de prata tinham a coruja de Atena e eram chamadas de "corujas".' },
    { id: 'pireu', t: 'O porto do Pireu', how: 'Viva a memória do Porto do Pireu.', x: 'O Pireu era o grande porto de Atenas e um dos mais importantes da Grécia. Por ele saíam azeite, vinho, cerâmica e prata e chegavam trigo, madeira e outros produtos de todo o Mediterrâneo. Longas muralhas ligavam a cidade ao porto, para que Atenas nunca ficasse sem comida, mesmo em guerra.' },
    { id: 'educacao', t: 'A educação', how: 'Responda às perguntas de Sócrates na vila.', x: 'A educação era valorizada, principalmente para os meninos de famílias com mais dinheiro: leitura e escrita, matemática, música, poesia, filosofia e educação física. O objetivo era formar cidadãos capazes de pensar, argumentar e participar da vida pública. As meninas geralmente estudavam em casa, e os pobres e escravizados tinham poucas oportunidades.' },
    { id: 'filosofia', t: 'Os filósofos', how: 'Responda às perguntas de Sócrates na vila.', x: 'Filosofia é buscar entender o mundo, a justiça, a verdade e o conhecimento usando a razão. Sócrates (470–399 a.C.) ensinava fazendo perguntas. Platão (c. 428–348 a.C.), seu aluno, fundou a Academia. Aristóteles (384–322 a.C.), aluno de Platão, estudou biologia, política, lógica e ética. Sócrates foi condenado à morte em Atenas em 399 a.C.' },
    { id: 'arquitetura', t: 'Arte e monumentos', how: 'Viva a memória do Partenon.', x: 'Os gregos buscavam beleza, harmonia e equilíbrio. Partenon: templo de Atena na Acrópole, símbolo da Grécia. Acrópole: a parte alta da cidade, com os templos. Erecteion: templo famoso pelas cariátides, colunas em forma de mulheres. Ágora: a grande praça do comércio, da política e da vida social. Prédios públicos do mundo todo copiam até hoje as colunas gregas.' },
    { id: 'teatro', t: 'O teatro', how: 'Viva a memória do Teatro.', x: 'As peças eram apresentadas nas festas de Dionísio, deus do vinho e das celebrações, em teatros ao ar livre para milhares de pessoas. Tragédia: histórias dramáticas, sofrimento, destino e deuses. Comédia: situações engraçadas e críticas aos políticos e aos costumes.' },
    { id: 'dramaturgos', t: 'Os dramaturgos', how: 'Viva a memória do Teatro.', x: 'Ésquilo, Sófocles e Eurípides escreveram tragédias (como "Prometeu Acorrentado", "Édipo Rei", "Antígona" e "Medeia"). Aristófanes escreveu comédias (como "As Aves", "As Nuvens", "As Rãs" e "Lisístrata"). Os atores eram todos homens e usavam máscaras.' },
    { id: 'religiao', t: 'Os deuses', how: 'Encontre Atena no templo.', x: 'Os atenienses eram politeístas: acreditavam em muitos deuses, com sentimentos humanos. Atena: sabedoria e estratégia (protetora da cidade). Zeus: céu e trovões. Poseidon: mares e terremotos. Afrodite: amor e beleza. Apolo: música, profecia e artes. Ártemis: caça e natureza. Ares: guerra. Hermes: comércio e mensageiros. Templos, festas e sacrifícios faziam parte do dia a dia.' },
    { id: 'medicas', t: 'As Guerras Médicas', how: 'Viva as memórias de Maratona e Salamina.', x: 'As Guerras Médicas (490–479 a.C.) foram entre as cidades gregas e o Império Persa. Atenas teve papel decisivo nas batalhas de Maratona (490 a.C.) e Salamina (480 a.C.). A vitória aumentou muito a força política e militar de Atenas.' },
    { id: 'esparta', t: 'Atenas x Esparta', how: 'Enfrente os espartanos na vila.', x: 'Atenas valorizava a filosofia e as artes; Esparta, a formação militar. Atenas desenvolveu a democracia; Esparta tinha um governo oligárquico com dois reis. Atenas vivia do comércio e do artesanato, com forte atividade no mar; Esparta, da agricultura e do exército em terra. Na educação, Atenas buscava formação cultural e física; Esparta, disciplina militar.' },
    { id: 'peloponeso', t: 'A Guerra do Peloponeso', how: 'Leia as últimas pedras do Salão da Memória.', x: 'De 431 a 404 a.C., Atenas (líder de uma aliança marítima) lutou contra Esparta (líder da Liga do Peloponeso). A rivalidade entre as duas foi uma das causas. A guerra terminou com a derrota de Atenas, que perdeu grande parte do seu poder.' },
    { id: 'declinio', t: 'O declínio de Atenas', how: 'Passe na Prova de Sócrates.', x: 'Em 338 a.C., Filipe II da Macedônia venceu as cidades gregas na Batalha de Queroneia. Seu filho, Alexandre, o Grande, espalhou a cultura grega pela Ásia e pelo Egito. Em 146 a.C., Roma conquistou a Grécia. Mesmo sem independência, Atenas continuou sendo um grande centro de estudos, filosofia e cultura.' },
    { id: 'hoje', t: 'Atenas hoje', how: 'Passe na Prova de Sócrates.', x: 'Hoje Atenas é a capital da Grécia e uma das cidades mais visitadas da Europa, misturando ruínas antigas e prédios modernos. Pontos famosos: Acrópole, Partenon, Museu da Acrópole, Antiga Ágora, Teatro de Dionísio, Estádio Panatenaico e o bairro de Plaka.' },
    { id: 'linha', t: 'Linha do tempo', how: 'Passe na Prova de Sócrates.', x: 'c. 1600 a.C.: primeiros povoados. 621 a.C.: Drácon escreve as leis. 594 a.C.: reformas de Sólon. 508 a.C.: reformas de Clístenes. 490 a.C.: Maratona. 480 a.C.: Salamina. Século V a.C.: auge de Atenas (Péricles, Partenon). 431–404 a.C.: Guerra do Peloponeso. 399 a.C.: morte de Sócrates. 338 a.C.: domínio da Macedônia. 146 a.C.: conquista romana. 1834: capital da Grécia independente.' },
    { id: 'heranca', t: 'A herança de Atenas', how: 'Passe na Prova de Sócrates.', x: 'Política: a democracia e a participação dos cidadãos. Filosofia: o pensamento crítico. Educação: o valor do conhecimento. Teatro: a tragédia e a comédia. Arquitetura e arte: proporção e beleza. História: formas de investigar e registrar o passado. Atenas ajudou a construir bases da civilização ocidental — mas sua democracia não era igual para todos, e essa comparação também é uma lição.' },
  ];
  const CODEX_MEM = { maratona: ['medicas'], salamina: ['medicas'], partenon: ['arquitetura'], teatro: ['teatro', 'dramaturgos'], assembleia: ['democracia', 'instituicoes', 'quem', 'sociedade'], pireu: ['economia', 'pireu'] };
  function unlockCodex(ids, quiet) {
    const C = AGE.story.codex = AGE.story.codex || {}; const nw = [];
    [].concat(ids).forEach((id) => { if (!C[id] && CODEX.some((e) => e.id === id)) { C[id] = 1; nw.push(id); } });
    if (nw.length && !quiet) { const c = CODEX.find((e) => e.id === nw[0]); toast('NOVO PERGAMINHO DE ATENAS: ' + c.t + (nw.length > 1 ? ' (+' + (nw.length - 1) + ')' : '') + ' — leia no menu de pausa', 3.2); SFX.paper(); }
    return nw.length;
  }
  const codexCount = () => Object.keys(AGE.story.codex || {}).length;
  function codexAuto(rs) {
    const S = AGE.story, n = rs.getName(), ids = ['onde', 'origem'];
    if (n === 'Sala_info' || MEM[n] || n === 'caminho_deuses') ids.push('periodos');
    Object.keys(CODEX_MEM).forEach((k) => { if (memDone(k) || n === 'caminho_deuses' || (AGE.story.realm && AGE.story.realm[k])) ids.push.apply(ids, CODEX_MEM[k]); });
    if (AGE.flags.aegis) ids.push('religiao');
    if (n === 'boss_figth' || n === 'dentro_do_templo' || n === 'Sala_info' || (n === 'jogo_Mara' && quest(rs))) ids.push('esparta');
    if (S.socrates === 'done') ids.push('educacao', 'filosofia');
    if (n === 'caminho_deuses' || (n === 'Sala_info' && rs.__age && rs.__age.read && (rs.__age.read[8] || rs.__age.read[9]))) ids.push('peloponeso');
    if (S.examBest >= 7) ids.push('declinio', 'hoje', 'linha', 'heranca', 'filosofia');
    const quiet = !(S.codex && Object.keys(S.codex).length); // primeira vez: libera sem aviso
    unlockCodex(ids, quiet || !!(rs.__age && (rs.__age.cut || rs.__age.dlg)));
  }
  function openCodex(back) {
    buildUI();
    let pnl = document.querySelector('.age-codex');
    if (!pnl) {
      pnl = document.createElement('div'); pnl.className = 'age-panel age-codex';
      pnl.innerHTML = '<div class="age-box" style="max-width:min(94vw,900px);min-width:min(94vw,560px)"><h1>PERGAMINHOS DE ATENAS</h1><div class="cnt" style="color:#d9c49a;font-size:max(11px,.9vw);margin:-1vh 0 1vh"></div><div class="txt" style="display:none;text-align:left;font-family:AgeBody,monospace;font-size:max(16px,1.45vw);line-height:1.3;max-height:52vh;overflow:auto;padding:1vh 1vw;background:rgba(0,0,0,.25);border:2px solid #6a4a24;margin-bottom:1.4vh"></div><div class="btns" style="max-height:62vh;overflow:auto"></div></div>';
      UI.root.appendChild(pnl);
    }
    const C = AGE.story.codex || {}, txt = pnl.querySelector('.txt');
    pnl.querySelector('.cnt').textContent = codexCount() + ' DE ' + CODEX.length + ' PERGAMINHOS';
    const list = () => {
      txt.style.display = 'none'; pnl.querySelector('h1').textContent = 'PERGAMINHOS DE ATENAS';
      openMenu(pnl, CODEX.map((e) => ({ label: C[e.id] ? e.t : '??? — ' + e.how, action: () => { if (!C[e.id]) { SFX.deny(); return; } show(e); } }))
        .concat([{ label: 'Voltar', action: () => { closeMenu(); if (back) back(); } }]), { onEsc: () => { closeMenu(); if (back) back(); } });
    };
    const show = (e) => {
      pnl.querySelector('h1').textContent = e.t.toUpperCase(); txt.textContent = e.x; txt.style.display = 'block'; txt.scrollTop = 0;
      openMenu(pnl, [{ label: 'Voltar à lista', action: list }], { onEsc: list });
    };
    list();
  }

  // ---------------------------------------------------------------- A PROVA DE SÓCRATES (no fim do Salão da Memória)
  const EXAM_X = 10450;
  const EXAM = [
    { q: 'O que era Atenas na Antiguidade?', a: ['Um império com um único rei', 'Uma cidade-Estado (pólis) independente', 'Uma província de Roma desde o início'], ok: 1, why: 'A Grécia era formada por várias pólis independentes, como Atenas, Esparta, Corinto e Tebas.' },
    { q: 'O que significa a palavra "democracia"?', a: ['Governo dos deuses', 'Governo dos ricos', 'Governo do povo'], ok: 2, why: 'Demos = povo; kratos = poder.' },
    { q: 'Quem podia votar na Assembleia de Atenas?', a: ['Todos os moradores', 'Só os homens adultos cidadãos', 'Homens e mulheres cidadãos'], ok: 1, why: 'Mulheres, estrangeiros (metecos), escravizados e crianças não votavam.' },
    { q: 'Qual instituição era o conselho de 500 cidadãos sorteados?', a: ['A Bulé', 'A Helieia', 'A Eclésia'], ok: 0, why: 'A Bulé preparava os assuntos; a Eclésia votava; a Helieia julgava.' },
    { q: 'Quem foi Péricles?', a: ['Um filósofo que só fazia perguntas', 'Um líder político do auge de Atenas', 'Um rei de Esparta'], ok: 1, why: 'Péricles liderou Atenas no século V a.C. e incentivou a construção do Partenon.' },
    { q: 'Quem fundou a Academia?', a: ['Platão', 'Sócrates', 'Aristóteles'], ok: 0, why: 'Platão, aluno de Sócrates, fundou a Academia. Aristóteles foi aluno de Platão.' },
    { q: 'Qual era o porto de Atenas?', a: ['Pireu', 'Láurion', 'Maratona'], ok: 0, why: 'Láurion era onde ficavam as minas de prata.' },
    { q: 'Em homenagem a qual deus eram as festas de teatro?', a: ['Zeus', 'Ares', 'Dionísio'], ok: 2, why: 'Dionísio, deus do vinho e das celebrações.' },
    { q: 'Qual a principal diferença entre Atenas e Esparta?', a: ['Atenas valorizava filosofia e artes; Esparta, a formação militar', 'Esparta tinha democracia; Atenas, dois reis', 'Não havia diferença'], ok: 0, why: 'Essa rivalidade foi uma das causas da Guerra do Peloponeso.' },
    { q: 'Quem venceu a Guerra do Peloponeso (431–404 a.C.)?', a: ['Atenas', 'Esparta', 'A Pérsia'], ok: 1, why: 'A derrota enfraqueceu muito o poder de Atenas.' },
    { q: 'Quem conquistou a Grécia em 146 a.C.?', a: ['Os persas', 'Os macedônios', 'Os romanos'], ok: 2, why: 'Antes, em 338 a.C., a Macedônia de Filipe II já dominava as cidades gregas.' },
    { q: 'Por que Atenas é importante até hoje?', a: ['Porque inventou a pólvora', 'Pela democracia, filosofia, teatro, arquitetura e educação', 'Porque nunca perdeu uma guerra'], ok: 1, why: 'Atenas é um dos grandes berços da civilização ocidental.' },
  ];
  function updateSalaExam(rs, input) {
    const st = rs.__age, p = player(rs); if (!p) return;
    const open = memCount() >= memTotal();
    if (!open) return;
    if (!st.examNpc) {
      st.examNpc = makePerson(rs, EXAM_X, 0xd8d8d8, 5.6, 'SÓCRATES'); if (!st.examNpc) return;
      st.examNpc.s.y = st.portalGround || GY; st.examNpc.s.alpha = 0.92;
    }
    const P = st.examNpc; stepPerson(P, st.dt || 0.016, cx(p)); P.s.y = st.portalGround || GY;
    if (Math.random() < 0.06) burst(rs, P.s.x + rand(-40, 40), P.s.y - rand(20, 160), { n: 1, color: [0xd8c8ff, 0xffffff], speed: 20, life: 0.8, grav: -60, size: 4 });
    if (st.cut || st.dlg || st.quiz || st.dead || st.ended) return;
    if (Math.abs(cx(p) - EXAM_X) < 150) {
      st.extraPrompt = AGE.story.examBest >= 7 ? 'Refazer a Prova de Sócrates' : 'Fazer a Prova de Sócrates';
      if (input.wasKeyJustPressed(69)) { input.clearAllPressedKeys(); startExam(rs); }
    }
  }
  function startExam(rs) {
    const qs = EXAM.slice().sort(() => Math.random() - 0.5).slice(0, 10);
    startDialogue(rs, [
      say('Sócrates (memória)', 'Ah, ' + HERO + '! Você viveu seis memórias de Atenas. Mas será que aprendeu?'),
      say('Sócrates (memória)', 'Dez perguntas. Acerte sete e eu lhe entrego os últimos pergaminhos de Atenas.'),
    ], () => runQuiz(rs, { title: 'A PROVA DE SÓCRATES', who: 'Sócrates (memória)', qs }, (score) => {
      AGE.story.examBest = Math.max(AGE.story.examBest || 0, score);
      saveProgress(rs, 'Sala_info', { notify: false });
      if (score >= 7) {
        SFX.fanfare(); shake(rs, 4, 0.3);
        startDialogue(rs, [say('Sócrates (memória)', score + ' de 10! ' + (score === 10 ? 'Perfeito! Até eu fiquei sem perguntas.' : 'Muito bem.') + ' Você é um verdadeiro filósofo de Atenas.'),
          say('Sócrates (memória)', 'Leve os pergaminhos que contam o que aconteceu depois. E lembre: só sei que nada sei!')], () => { unlockCodex(['declinio', 'hoje', 'linha', 'heranca', 'filosofia']); toast('Título conquistado: FILÓSOFO DE ATENAS', 3); });
      } else startDialogue(rs, [say('Sócrates (memória)', score + ' de 10. Quase! Leia os pergaminhos no menu de pausa e volte quando quiser.')]);
    }));
  }

  // ================================================================ MEMÓRIA IV — O TEATRO DE DIONÍSIO
  const TRAG_X = 560, COM_X = 1440, TEA_C = 1000;
  const PLAYS = [
    { txt: 'Édipo descobre a verdade terrível sobre o seu destino e o seu passado.', k: 'T', who: '"Édipo Rei", tragédia de Sófocles' },
    { txt: 'Dois atenienses cansados da cidade fundam uma cidade nas nuvens... com os pássaros!', k: 'C', who: '"As Aves", comédia de Aristófanes' },
    { txt: 'Prometeu roubou o fogo dos deuses para dar aos humanos. Zeus o acorrenta numa montanha.', k: 'T', who: '"Prometeu Acorrentado", tragédia atribuída a Ésquilo' },
    { txt: 'As mulheres de Atenas e Esparta fazem greve até os homens acabarem com a guerra!', k: 'C', who: '"Lisístrata", comédia de Aristófanes' },
    { txt: 'Antígona desafia o rei para dar um enterro digno ao irmão, mesmo sabendo o castigo.', k: 'T', who: '"Antígona", tragédia de Sófocles' },
    { txt: 'Um filósofo aparece pendurado num cesto, "pensando nas nuvens", e todo mundo ri dele.', k: 'C', who: '"As Nuvens", comédia de Aristófanes (que zombava de Sócrates!)' },
    { txt: 'Medeia, traída pelo marido Jasão, toma uma decisão terrível.', k: 'T', who: '"Medeia", tragédia de Eurípides' },
    { txt: 'O deus Dionísio desce ao mundo dos mortos para trazer de volta um bom poeta... e se atrapalha todo.', k: 'C', who: '"As Rãs", comédia de Aristófanes' },
    { txt: 'O rei Agamêmnon volta vitorioso de Troia, mas uma tragédia o espera em casa.', k: 'T', who: '"Agamêmnon", tragédia de Ésquilo' },
    { txt: 'Um ateniense sobe ao Olimpo montado num besouro gigante para pedir paz aos deuses!', k: 'C', who: '"A Paz", comédia de Aristófanes' },
  ];
  function maskG(kind) {
    const g = new PIXI.Graphics(), T = kind === 'T';
    g.lineStyle(4, 0x2a1a10); g.beginFill(T ? 0xf2efe6 : 0xffe9a8); g.drawEllipse(0, 0, 44, 56); g.endFill();
    g.beginFill(0x2a1a10); g.drawEllipse(-17, -12, 9, 7); g.drawEllipse(17, -12, 9, 7); g.endFill();
    g.lineStyle(5, 0x2a1a10);
    if (T) { g.moveTo(-30, -26); g.lineTo(-8, -20); g.moveTo(30, -26); g.lineTo(8, -20); g.arc(0, 34, 18, Math.PI * 1.15, Math.PI * 1.85); }
    else { g.moveTo(-30, -20); g.lineTo(-8, -28); g.moveTo(30, -20); g.lineTo(8, -28); g.arc(0, 10, 20, Math.PI * 0.15, Math.PI * 0.85); }
    g.lineStyle(0); g.beginFill(T ? 0x3a6ab0 : 0xc8402a); g.drawRect(-46, -60, 92, 12); g.endFill();
    return g;
  }
  function setupTeatro(rs) {
    const st = rs.__age, layer = fxLayer(rs); st.enemies = []; st.apples = [];
    memBackdrop(rs, 'city');
    // o teatro: arquibancada em semicírculo (theatron), orquestra, skené e o altar de Dionísio
    const g = new PIXI.Graphics(); g.zIndex = 2; layer.addChild(g);
    g.beginFill(0x9c8460); g.drawPolygon([-600, 980, -500, 520, -200, 360, 2200, 360, 2500, 520, 2600, 980]); g.endFill();
    for (let r = 0; r < 12; r++) {
      const y = 900 - r * 44, inset = r * 30;
      g.beginFill(r % 2 ? 0xd8cfb8 : 0xe6dfcc); g.drawRect(-480 + inset, y, 2960 - inset * 2, 22); g.endFill();
      g.beginFill(0xb3aa93); g.drawRect(-480 + inset, y + 22, 2960 - inset * 2, 6); g.endFill();
    }
    // público (cabecinhas coloridas)
    const crowd = new PIXI.Graphics(); crowd.zIndex = 2; layer.addChild(crowd); st.crowd = crowd;
    st.heads = []; for (let r = 1; r < 12; r++) for (let x = -440 + r * 30; x < 2440 - r * 30; x += rand(34, 60)) if (Math.abs(x - TEA_C) > 60 || r > 6) st.heads.push({ x, y: 900 - r * 44 - 4, c: [0xe8b98a, 0xc8946a, 0x8a5a3a, 0xf0d0a8][Math.floor(rand(0, 4))], cl: [0xb8322a, 0x2f5aa8, 0xe8e0c8, 0x6a8a3a, 0xc8962e][Math.floor(rand(0, 5))], ph: rand(0, 6) });
    // skené (cenário com 3 portas) e orquestra
    const sk = new PIXI.Graphics(); sk.zIndex = 3; layer.addChild(sk);
    sk.beginFill(0xc9a77a); sk.drawRect(TEA_C - 520, 700, 1040, 240); sk.endFill();
    sk.beginFill(0xe6dfcc); for (let k = 0; k < 9; k++) sk.drawRect(TEA_C - 500 + k * 124, 700, 22, 240); sk.endFill();
    sk.beginFill(0x2f5aa8); sk.drawRect(TEA_C - 530, 680, 1060, 24); sk.endFill();
    sk.beginFill(0x3a2418); [-300, 0, 300].forEach((dx) => sk.drawRect(TEA_C + dx - 50, 800, 100, 140)); sk.endFill();
    sk.beginFill(0xc8402a); sk.drawRect(TEA_C - 50, 790, 100, 14); sk.endFill();
    sk.beginFill(0xd9cfb6); sk.drawEllipse(TEA_C, 975, 900, 22); sk.endFill();
    sk.beginFill(0xe6dfcc); sk.drawRect(TEA_C - 34, 920, 68, 55); sk.endFill(); sk.beginFill(0xc9c0a8); sk.drawRect(TEA_C - 44, 912, 88, 12); sk.endFill();
    sk.beginFill(0x6a8a3a); sk.drawCircle(TEA_C - 14, 906, 10); sk.drawCircle(TEA_C + 12, 904, 12); sk.endFill(); // hera de Dionísio
    // pedestais das máscaras
    [[TRAG_X, 'T', 'TRAGÉDIA'], [COM_X, 'C', 'COMÉDIA']].forEach(([x, k, lab]) => {
      const pd = new PIXI.Graphics(); pd.zIndex = 6; layer.addChild(pd);
      pd.beginFill(0xe6dfcc); pd.drawRect(x - 46, 880, 92, 97); pd.endFill(); pd.beginFill(0xc9c0a8); pd.drawRect(x - 56, 868, 112, 16); pd.drawRect(x - 56, 960, 112, 17); pd.endFill();
      const m = maskG(k); m.x = x; m.y = 790; m.scale.set(1.5); m.zIndex = 7; layer.addChild(m);
      const t = ptext(lab, 30, k === 'T' ? 0xb8d0ff : 0xffc0a0); t.x = x; t.y = 690; t.zIndex = 7; layer.addChild(t);
      st['mask' + k] = m;
    });
    st.figs = []; st.figG = new PIXI.Graphics(); st.figG.zIndex = 12; layer.addChild(st.figG);
    st.headMask = null;
    const p = player(rs); if (p) p.setX(TEA_C - 60);
    const need = { facil: 5, normal: 6, dificil: 7 }[AGE.flags.diff] || 6;
    st.tea = { phase: 'intro', round: -1, score: 0, need, total: 8, t: 0, lim: 0, order: PLAYS.slice().sort(() => Math.random() - 0.5).slice(0, 8) };
    cutscene(rs, [{ wait: 0.3 }, { title: 'MEMÓRIA IV', sub: 'O TEATRO DE DIONÍSIO, 430 a.C.', dur: 3 },
      { say: 'É primavera: Atenas celebra as Grandes Dionísias, a festa de Dionísio, deus do vinho e das celebrações.', dur: 4 },
      { say: 'Milhares de pessoas lotam o teatro ao ar livre, na encosta da Acrópole, para assistir às peças.', dur: 3.6 },
      { say: 'DIRETOR DO CORO: "Nikias! O ator principal sumiu. Você vai ter que trocar de máscara em cada cena!"', dur: 4.2 },
      { say: 'DIRETOR DO CORO: "Cena triste e terrível? Máscara da TRAGÉDIA. Cena engraçada? Máscara da COMÉDIA. Rápido!"', dur: 4.4 },
      { say: 'Corra até a máscara e aperte E / OK — ou toque direto no botão TRAGÉDIA ou COMÉDIA no quadro da cena.', dur: 4.2 },
    ], () => { st.tea.phase = 'play'; nextScene(rs); });
  }
  function stagePanel(text, sub, frac) {
    buildUI(); let b = UI.root.querySelector('.age-stagep');
    if (!b) {
      b = document.createElement('div'); b.className = 'age-stagep';
      b.style.cssText = 'position:absolute;left:50%;transform:translateX(-50%);top:2.2vh;width:min(60vw,820px);padding:1vh 1.4vw;background:rgba(20,14,8,.86);border:3px solid #c8962e;border-radius:6px;text-align:center;transition:opacity .25s;pointer-events:none';
      b.innerHTML = '<div class="s" style="font-family:AgePixel,monospace;color:#ffd36a;font-size:max(10px,.9vw);letter-spacing:1px"></div><div class="t" style="font-family:AgeBody,monospace;font-size:max(16px,1.6vw);line-height:1.15;margin:.4vh 0;text-shadow:2px 2px 0 #000"></div><div style="height:7px;background:#3a2a14;border:1px solid #000"><i style="display:block;height:100%;background:#ffd36a;width:100%"></i></div><div class="mk" style="display:flex;gap:1.2vw;justify-content:center;margin-top:1vh;pointer-events:auto"><button data-k="T" class="age-btn" style="margin:0;padding:.8vh 1.4vw;background:#2f5aa8;color:#fff">TRAGÉDIA</button><button data-k="C" class="age-btn" style="margin:0;padding:.8vh 1.4vw;background:#b8402a;color:#fff">COMÉDIA</button></div>';
      UI.root.appendChild(b);
      b.querySelectorAll('.mk button').forEach((btn) => {
        const go = (e) => { e.preventDefault(); e.stopPropagation(); const rs = curScene; if (rs && rs.__age && rs.__age.tea && rs.__age.tea.phase === 'play' && !rs.__age.cut) { Audio.init(); judgeScene(rs, btn.dataset.k); } };
        btn.addEventListener('touchstart', go, { passive: false }); btn.addEventListener('click', go);
      });
    }
    if (document.body.classList.contains('age-touch-dev')) { b.style.top = 'calc(1.6vh + clamp(46px, 15vh, 92px) * .6 + 8px)'; b.style.left = '50%'; b.style.right = 'auto'; b.style.transform = 'translateX(-50%)'; b.style.width = 'min(60vw,820px)'; }
    else { b.style.top = '2.2vh'; b.style.left = 'auto'; b.style.right = '1.6vw'; b.style.transform = 'none'; b.style.width = 'min(58vw,820px)'; }
    b.style.opacity = text ? 1 : 0; UI.root.classList.toggle('age-memon', !!text); if (!text) return;
    b.querySelector('.s').textContent = sub || ''; b.querySelector('.t').textContent = text;
    const bar = b.querySelector('i'); bar.style.width = Math.max(0, Math.min(1, frac)) * 100 + '%'; bar.style.background = frac < 0.3 ? '#ff6a4a' : '#ffd36a';
  }
  function nextScene(rs) {
    const st = rs.__age, T = st.tea;
    T.round++;
    if (T.round >= T.total) return teatroEnd(rs);
    const base = { facil: 14, normal: 12, dificil: 9.5 }[AGE.flags.diff] || 12;
    T.lim = Math.max(7, base - T.round * 0.4); T.t = T.lim; T.cur = T.order[T.round]; T.picked = false;
    SFX.horn();
    if (T.round >= 3) T.figT = 1.2; // o público começa a jogar figos e azeitonas
  }
  function updateTeatro(rs, dt, input) {
    const st = rs.__age, T = st.tea, p = player(rs); if (!T || !p) return;
    const t = now(), pc = cx(p);
    // público animado
    const c = st.crowd; c.clear();
    const cheer = T.cheer > 0 ? (T.cheer -= dt, 1) : 0, boo = T.boo > 0 ? (T.boo -= dt, 1) : 0;
    st.heads.forEach((h) => {
      const j = cheer ? Math.abs(Math.sin(t * 12 + h.ph)) * -10 : 0;
      c.beginFill(h.cl); c.drawRect(h.x - 9, h.y - 4 + j, 18, 14); c.endFill();
      c.beginFill(h.c); c.drawCircle(h.x, h.y - 12 + j, 8); c.endFill();
      if (cheer && Math.sin(t * 12 + h.ph) > 0) { c.beginFill(h.c); c.drawRect(h.x - 14, h.y - 30 + j, 5, 14); c.drawRect(h.x + 9, h.y - 30 + j, 5, 14); c.endFill(); }
      if (boo && h.ph > 4.5) { c.beginFill(0x3a2a14); c.drawRect(h.x - 5, h.y - 10, 10, 3); c.endFill(); }
    });
    ['T', 'C'].forEach((k) => { const m = st['mask' + k]; if (m) m.y = 790 + Math.sin(t * 2 + (k === 'T' ? 0 : 2)) * 6; });
    // máscara no rosto do herói
    if (st.headMask) { st.headMask.x = pc; st.headMask.y = p.getY() + 60; st.headMask.alpha = Math.min(1, (st.headMaskT -= dt) * 2); if (st.headMaskT <= 0) { st.headMask.destroy(); st.headMask = null; } }
    updateFigs(rs, dt, p);
    if (T.phase !== 'play' || st.cut || st.dlg) { stagePanel(''); return; }
    memHud('');
    T.t -= dt;
    stagePanel(T.cur.txt, 'CENA ' + (T.round + 1) + ' DE ' + T.total + '   •   ACERTOS: ' + T.score + ' (PRECISA DE ' + T.need + ')   •   ' + Math.ceil(Math.max(0, T.t)) + 's', T.t / T.lim);
    const at = Math.abs(pc - TRAG_X) < 130 ? 'T' : Math.abs(pc - COM_X) < 130 ? 'C' : null;
    if (at) {
      st.extraPrompt = 'Vestir a máscara da ' + (at === 'T' ? 'TRAGÉDIA' : 'COMÉDIA');
      if (input.wasKeyJustPressed(69)) { input.clearAllPressedKeys(); judgeScene(rs, at); return; }
    }
    if (T.t <= 0) judgeScene(rs, null);
  }
  function judgeScene(rs, k) {
    const st = rs.__age, T = st.tea, p = player(rs), ok = k === T.cur.k;
    if (k) { if (st.headMask) st.headMask.destroy(); const m = maskG(k); m.scale.set(0.7); m.zIndex = 14; fxLayer(rs).addChild(m); st.headMask = m; st.headMaskT = 1.6; }
    if (ok) {
      T.score++; T.cheer = 1.6; SFX.fanfare(); burst(rs, cx(p), p.getY(), { n: 24, color: [0xffd36a, 0xffffff, 0x6a8a3a], speed: 320, life: 0.8, grav: 300, size: 6 });
      toast('APLAUSOS! ' + T.cur.who + '.', 2.6);
    } else {
      T.boo = 1.6; SFX.deny(); shake(rs, 3, 0.2);
      toast((k ? 'Máscara errada! ' : 'O tempo acabou! ') + 'Era ' + (T.cur.k === 'T' ? 'TRAGÉDIA' : 'COMÉDIA') + ': ' + T.cur.who + '.', 3);
    }
    T.phase = 'wait'; stagePanel('');
    setTimeout(() => { if (curScene === rs && T.phase === 'wait') { T.phase = 'play'; nextScene(rs); } }, 2300);
  }
  function updateFigs(rs, dt, p) {
    const st = rs.__age, T = st.tea, g = st.figG; g.clear();
    if (T.phase === 'play' && T.figT !== undefined && !st.cut) {
      T.figT -= dt;
      if (T.figT <= 0) { T.figT = rand(0.9, 1.6) * ({ facil: 1.4, normal: 1, dificil: 0.75 }[AGE.flags.diff] || 1); st.figs.push({ x: cx(p) + rand(-260, 260), y: 360, vx: rand(-40, 40), vy: 0, olive: Math.random() < 0.5 }); }
    }
    const feet = feetY(rs, p, p.getBehavior('PlatformerObject')), pc = cx(p), top = p.getY() + 40;
    for (let i = st.figs.length - 1; i >= 0; i--) {
      const f = st.figs[i]; f.vy += 900 * dt; f.x += f.vx * dt; f.y += f.vy * dt;
      g.beginFill(f.olive ? 0x5a6a2a : 0x6a2a5a); g.drawEllipse(f.x, f.y, f.olive ? 9 : 13, f.olive ? 12 : 14); g.endFill();
      g.beginFill(0x3a2a14); g.drawRect(f.x - 2, f.y - (f.olive ? 16 : 18), 4, 6); g.endFill();
      if (Math.abs(f.x - pc) < 40 && f.y > top && f.y < feet) { damagePlayer(rs, 1, f.x, 'arrow'); burst(rs, f.x, f.y, { n: 8, color: [0x6a2a5a, 0xc04080], speed: 160, life: 0.3, grav: 500, size: 5 }); st.figs.splice(i, 1); continue; }
      if (f.y > GY) { burst(rs, f.x, GY - 4, { n: 4, color: [f.olive ? 0x5a6a2a : 0x6a2a5a], speed: 120, life: 0.3, grav: 500, size: 4 }); st.figs.splice(i, 1); }
    }
  }
  function teatroEnd(rs) {
    const st = rs.__age, T = st.tea; stagePanel(''); T.phase = 'end'; st.figs = [];
    if (T.score < T.need) {
      SFX.deny();
      return cutscene(rs, [{ say: 'DIRETOR DO CORO: "' + T.score + ' de ' + T.total + '... O público vaiou! Vamos apresentar de novo!"', dur: 3.4 }], () => {
        T.round = -1; T.score = 0; T.order = PLAYS.slice().sort(() => Math.random() - 0.5).slice(0, 8); T.phase = 'play'; nextScene(rs);
      });
    }
    T.cheer = 6;
    finishMemory(rs, 'teatro', [
      { wait: 0.4 }, { fn: () => { SFX.fanfare(); shake(rs, 4, 0.4); } }, { title: 'O PÚBLICO APLAUDE DE PÉ!', sub: T.score + ' DE ' + T.total + ' CENAS CERTAS', dur: 3.2 },
      { say: 'Os juízes do festival dão o prêmio ao coro: uma coroa de hera, a planta de Dionísio.', dur: 3.6 },
      { say: 'No teatro grego, os atores eram todos homens e usavam máscaras para viver vários papéis.', dur: 3.6 },
      { say: 'Ésquilo, Sófocles e Eurípides escreviam tragédias. Aristófanes fazia todo mundo rir com suas comédias.', dur: 4 },
      { say: 'Tragédia e comédia nasceram aqui, em Atenas — e o teatro do mundo inteiro veio delas.', dur: 3.6 },
    ]);
  }

  // ================================================================ MEMÓRIA V — A ASSEMBLEIA (ECLÉSIA) NA PNYX
  const PNYX_X = 3500;
  const PEOPLE = [
    { name: 'Demóstrato', role: 'oleiro', who: 'cidadao', x: 300, tint: 0xe8d0a0, lines: ['Sou Demóstrato, oleiro do bairro do Cerâmico. Faço vasos pintados.', 'Tenho 34 anos. Meu pai e minha mãe são atenienses, como os pais deles.'],
      fact: 'Cidadão era o homem livre, adulto, filho de pais atenienses. Só os cidadãos votavam na Eclésia.' },
    { name: 'Lísia', role: 'tecelã', who: 'mulher', x: 620, tint: 0xffb8d8, lines: ['Sou Lísia. Teço os mantos da família e participo das festas de Atena.', 'Meu marido vai à Assembleia toda semana... eu nunca pude ir.'],
      fact: 'As mulheres eram importantes na família e na religião, mas não tinham direitos políticos.' },
    { name: 'Bêndis', role: 'armeiro', who: 'meteco', x: 940, tint: 0xa8d8ff, lines: ['Vim da Trácia há 15 anos. Faço os melhores escudos da cidade!', 'Pago impostos e até luto no exército... mas continuo sendo estrangeiro.'],
      fact: 'Metecos eram estrangeiros que moravam em Atenas: comerciantes e artesãos, sem cidadania.' },
    { name: 'Cleón', role: 'remador', who: 'cidadao', x: 1240, tint: 0xd8b888, lines: ['Sou Cleón, remador dos trirremes. Tenho 22 anos e nasci no Pireu.', 'Sou pobre, mas sou cidadão! Na democracia, meu voto vale o mesmo que o de um rico.'],
      fact: 'Em Atenas, até cidadãos pobres, como os remadores, votavam: algo raro no mundo antigo.' },
    { name: 'Manes', role: 'mineiro', who: 'escravo', x: 1520, tint: 0xb89878, lines: ['Eu sou Manes. Trabalho nas minas de prata de Láurion.', 'Não tenho liberdade. Meu dono decide tudo por mim.'],
      fact: 'Pessoas escravizadas trabalhavam em casas, campos, oficinas e minas, sem liberdade nem direitos.' },
    { name: 'Timon', role: 'menino', who: 'crianca', x: 1790, tint: 0xfff0b0, scale: 3.9, lines: ['Eu tenho 12 anos! Quero votar também!', 'Meu pai disse que só quando eu for adulto e cidadão.'],
      fact: 'Crianças não votavam: só os cidadãos adultos participavam da Assembleia.' },
    { name: 'Nícias', role: 'agricultor', who: 'cidadao', x: 2060, tint: 0xc8d8a0, lines: ['Sou Nícias, plantador de oliveiras aqui da Ática. Tenho 50 anos.', 'Hoje quero falar na Assembleia: todo cidadão tem o direito de dar a sua opinião.'],
      fact: 'Na Eclésia, qualquer cidadão podia pedir a palavra e falar: era a isegoria, a igualdade de fala.' },
    { name: 'Aspásia', role: 'de Mileto', who: 'meteco', x: 2330, tint: 0xffd0a0, lines: ['Sou Aspásia, de Mileto. Converso sobre filosofia com Péricles e até com Sócrates!', 'Mas sou mulher e estrangeira. Na Assembleia, não tenho voto.'],
      fact: 'Aspásia, de Mileto, ficou famosa pela inteligência — mas, como mulher e meteca, não podia votar.' },
    { name: 'Hipônico', role: 'conselheiro', who: 'cidadao', x: 2600, tint: 0xd0c0ff, lines: ['Sou Hipônico. Fui sorteado este ano para o Conselho dos 500, a Bulé!', 'Nós preparamos os assuntos que a Assembleia vai votar hoje.'],
      fact: 'A Bulé tinha 500 cidadãos sorteados, 50 de cada uma das 10 tribos de Atenas.' },
  ];
  function setupAssembleia(rs) {
    const st = rs.__age, layer = fxLayer(rs); st.enemies = []; st.apples = [];
    memBackdrop(rs, 'plain');
    const g = new PIXI.Graphics(); g.zIndex = -30000; layer.addChild(g);
    // Ágora: pórtico (stoa) e barracas
    g.beginFill(0xe6dfcc); g.drawRect(-400, 640, 2400, 26); g.endFill(); g.beginFill(0xc8402a); g.drawRect(-400, 666, 2400, 14); g.endFill();
    g.beginFill(0xf1ebdc); for (let x = -380; x < 2000; x += 110) g.drawRect(x, 680, 26, 280); g.endFill();
    g.beginFill(0xd8cfb8, 0.6); g.drawRect(-400, 680, 2400, 280); g.endFill();
    [[150, 0xc8402a], [800, 0x2f5aa8], [1450, 0x6a8a3a]].forEach(([x, c]) => { g.beginFill(c); g.drawPolygon([x - 90, 860, x + 90, 860, x + 70, 820, x - 70, 820]); g.endFill(); g.beginFill(0x7a5228); g.drawRect(x - 80, 860, 160, 40); g.drawRect(x - 76, 900, 10, 77); g.drawRect(x + 66, 900, 10, 77); g.endFill(); });
    // colina da Pnyx com a bema (tribuna de pedra) e o povo sentado
    g.beginFill(0x8a7a50); g.drawPolygon([2700, 980, 2900, 640, 3200, 540, 4300, 540, 4300, 980]); g.endFill();
    for (let r = 0; r < 6; r++) { g.beginFill(r % 2 ? 0xa89868 : 0x9c8c5c); g.drawRect(2950 + r * 20, 600 + r * 60, 1400, 16); g.endFill(); }
    g.beginFill(0xc9c0a8); g.drawRect(PNYX_X - 90, 860, 180, 117); g.endFill(); g.beginFill(0xe6dfcc); g.drawRect(PNYX_X - 70, 820, 140, 44); g.drawRect(PNYX_X - 110, 940, 220, 37); g.endFill();
    const crowd = new PIXI.Graphics(); crowd.zIndex = -29000; layer.addChild(crowd); st.pnyxCrowd = crowd;
    st.seats = []; for (let r = 0; r < 6; r++) for (let x = 3000 + r * 20; x < 4300; x += rand(40, 66)) st.seats.push({ x, y: 600 + r * 60, c: [0xe8b98a, 0xc8946a, 0x8a5a3a][Math.floor(rand(0, 3))], cl: [0xe8e0c8, 0xb8a888, 0xd0c0a0][Math.floor(rand(0, 3))], ph: rand(0, 6) });
    const signA = ptext('ÁGORA', 30, 0xffe8a0); signA.x = 700; signA.y = 630; signA.zIndex = 5; layer.addChild(signA);
    const signP = ptext('COLINA DA PNYX', 30, 0xffe8a0); signP.x = PNYX_X; signP.y = 520; signP.zIndex = 5; layer.addChild(signP);
    st.asm = { phase: 'talk', done: 0, invited: 0, right: 0, people: [], hands: 0, fought: false };
    PEOPLE.forEach((d) => { const P = makePerson(rs, d.x, d.tint, d.scale || 5.6, d.name); if (P) { P.d = d; P.state = 'idle'; st.asm.people.push(P); } });
    const p = player(rs); if (p) p.setX(-150);
    cutscene(rs, [{ wait: 0.3 }, { title: 'MEMÓRIA V', sub: 'A ASSEMBLEIA DE ATENAS, 443 a.C.', dur: 3 },
      { say: 'Atenas, no tempo de Péricles. Hoje é dia de Eclésia: a Assembleia em que o povo decide as leis.', dur: 4 },
      { say: 'O ARAUTO: "' + HERO + ', ajude a chamar os cidadãos para a colina da Pnyx! Mas atenção: nem todo mundo pode votar."', dur: 4.4 },
      { say: 'Converse com cada pessoa da Ágora (E / OK) e decida: ela pode ou não pode votar na Assembleia?', dur: 4 },
    ], () => toast('Fale com as 9 pessoas da Ágora e descubra quem pode votar.', 3));
  }
  function updateAssembleia(rs, dt, input) {
    const st = rs.__age, A = st.asm, p = player(rs); if (!A || !p) return;
    const pc = cx(p), t = now();
    // povo sentado na Pnyx (levanta a mão nas votações)
    const c = st.pnyxCrowd; c.clear();
    st.seats.forEach((h, i) => {
      c.beginFill(h.cl); c.drawRect(h.x - 10, h.y - 18, 20, 18); c.endFill(); c.beginFill(h.c); c.drawCircle(h.x, h.y - 26, 8); c.endFill();
      if (A.hands > 0 && (i * 37 % 100) < A.handPct) { c.beginFill(h.c); c.drawRect(h.x + 8, h.y - 52 + Math.sin(t * 6 + h.ph) * 3, 5, 22); c.endFill(); }
    });
    if (A.hands > 0) A.hands -= dt;
    // pessoas
    let k = 0;
    A.people.forEach((P) => {
      if (P.state === 'follow') { k++; P.tx = A.phase === 'gather' || A.phase === 'vote' ? PNYX_X - 520 + k * 90 : pc - (p.isFlippedX() ? -1 : 1) * (90 + k * 70); P.speed = 300; }
      stepPerson(P, dt, pc);
      if (P.label) P.label.style.fill = P.state === 'follow' ? 0x9dff8a : P.state === 'no' ? 0xc8b8a0 : 0xfff3c4;
    });
    if (A.phase === 'talk') {
      const left = A.people.filter((P) => P.state === 'idle').length;
      memHud('ECLÉSIA  •  PESSOAS: ' + (PEOPLE.length - left) + '/' + PEOPLE.length + '  •  CIDADÃOS CHAMADOS: ' + A.invited + '/4');
      if (st.cut || st.dlg || st.quiz) return;
      const near = A.people.find((P) => P.state === 'idle' && Math.abs(P.s.x - pc) < 120);
      if (near) {
        st.extraPrompt = 'Falar com ' + near.d.name;
        if (input.wasKeyJustPressed(69)) { input.clearAllPressedKeys(); talkCitizen(rs, near); }
      }
      if (!left && !st.cut && !st.dlg && !st.quiz) { A.phase = 'walk'; toast('Agora leve os cidadãos até a colina da Pnyx ▶', 3); SFX.horn(); }
      else if (pc > 2850 && left && (!A.warnT || t - A.warnT > 4)) { A.warnT = t; toast('Ainda faltam pessoas na Ágora para conversar (' + (PEOPLE.length - left) + '/' + PEOPLE.length + ').', 2.4); }
    } else if (A.phase === 'walk') {
      memHud('LEVE OS CIDADÃOS ATÉ A PNYX ▶');
      if (pc > 2700 && !A.fought) {
        A.fought = true; A.phase = 'fight'; SFX.roar(); shake(rs, 6, 0.3);
        cutscene(rs, [{ say: 'Partidários da tirania tentam impedir a Assembleia! "O poder deve ficar com poucos!"', dur: 3.4 }], () => {
          const n = { facil: 2, normal: 3, dificil: 4 }[AGE.flags.diff] || 3;
          for (let i = 0; i < n; i++) spawnFoe(rs, i % 2 ? 'inimigo2' : 'inimigo', pc + 600 + i * 160, { tint: '150;150;150', big: i === 2 });
        });
      }
    } else if (A.phase === 'fight') {
      const foes = aliveFoes(rs); memHud('DEFENDA A ASSEMBLEIA  •  OPOSITORES: ' + foes);
      if (!foes && !st.cut) { A.phase = 'gather'; toast('A democracia está protegida! Suba à bema da Pnyx.', 2.6); }
    } else if (A.phase === 'gather') {
      memHud('SUBA À BEMA (TRIBUNA) DA PNYX');
      if (Math.abs(pc - PNYX_X) < 150 && !st.cut && !st.dlg && !st.quiz) {
        st.extraPrompt = 'Abrir a Assembleia';
        if (input.wasKeyJustPressed(69)) { input.clearAllPressedKeys(); A.phase = 'vote'; memHud(''); startVotes(rs); }
      }
    }
  }
  function talkCitizen(rs, P) {
    const st = rs.__age, A = st.asm, d = P.d, img = npcPortrait(lookFor(d.name, d.tint));
    const lines = d.lines.map((text) => ({ who: 'npc', name: d.name + ', ' + d.role, img, tint: d.tint, text }));
    startDialogue(rs, lines, () => askChoice(rs, { title: 'ECLÉSIA', sub: d.name.toUpperCase() + ', ' + d.role.toUpperCase(), q: d.name + ' pode votar na Assembleia de Atenas?', opts: ['Sim: chamar para votar na Pnyx', 'Não: não tem direito ao voto'] }, (k) => {
      const can = d.who === 'cidadao', ok = (k === 0) === can;
      if (ok) { A.right++; SFX.pickup(); } else SFX.deny();
      P.state = can ? 'follow' : 'no'; if (can) A.invited++;
      const head = ok ? 'Isso mesmo! ' : (can ? 'Na verdade, ' + d.name + ' é cidadão e pode votar! ' : 'Não pode, não. ');
      startDialogue(rs, [say('O arauto', head + d.fact)]);
      saveProgress(rs, 'memoria_assembleia', { notify: false });
    }));
  }
  const VOTES = [
    { q: 'PÉRICLES PROPÕE: "Vamos usar o tesouro da cidade para reconstruir a Acrópole e erguer um grande templo para Atena: o Partenon!"', yes: 82,
      res: 'Aprovado! Os trabalhos do Partenon começaram em 447 a.C. e deram emprego a muitos artesãos da cidade.' },
    { q: 'NÍCIAS PROPÕE: "Que os jurados da Helieia, o tribunal do povo, recebam um pagamento por dia de trabalho, para que os pobres também possam participar."', yes: 68,
      res: 'Aprovado! Péricles criou mesmo esse pagamento: assim, cidadãos pobres podiam ser jurados sem perder o dia de trabalho.' },
    { q: 'OSTRACISMO! Cada cidadão escreve um nome num caco de cerâmica (óstraco). O mais votado sai de Atenas por 10 anos. Em quem você vota?', opts: ['Tucídides, o rival de Péricles', 'Péricles', 'Não escrevo nenhum nome'], yes: 60,
      res: 'Em 443 a.C., o mais votado foi Tucídides, filho de Melésias (não confunda com o historiador!). Ele teve de deixar Atenas por 10 anos.' },
  ];
  function startVotes(rs) {
    const st = rs.__age, A = st.asm;
    cutscene(rs, [{ cam: PNYX_X, dur: 1.4 }, { say: 'Milhares de cidadãos sentam na colina. A Bulé, o conselho dos 500, preparou os assuntos do dia.', dur: 4 },
      { say: 'O ARAUTO: "Quem quer falar à Assembleia?" Na Eclésia, todo cidadão pode pedir a palavra.', dur: 3.6 },
      { say: 'As votações são feitas levantando a mão. A maioria decide.', dur: 3 }], () => vote(rs, 0));
  }
  function vote(rs, i) {
    const st = rs.__age, A = st.asm, V = VOTES[i];
    if (!V) return assembleiaEnd(rs);
    askChoice(rs, { title: 'ECLÉSIA — VOTAÇÃO', sub: 'ASSUNTO ' + (i + 1) + ' DE ' + VOTES.length, q: V.q, opts: V.opts || ['Levantar a mão: SIM', 'Não levantar: NÃO'] }, (k) => {
      A.hands = 3.2; A.handPct = V.yes; SFX.fanfare(); shake(rs, 3, 0.3);
      const mine = V.opts ? 'Você escreveu: ' + V.opts[k] + '.' : 'Você votou ' + (k === 0 ? 'SIM' : 'NÃO') + '.';
      setTimeout(() => {
        if (curScene !== rs) return;
        startDialogue(rs, [say('O arauto', mine + ' A contagem: cerca de ' + V.yes + '% da Assembleia votou a favor.'), say('O arauto', V.res)], () => vote(rs, i + 1));
      }, 1600);
    });
  }
  function assembleiaEnd(rs) {
    const st = rs.__age, A = st.asm;
    finishMemory(rs, 'assembleia', [
      { wait: 0.4 }, { title: 'A ASSEMBLEIA DECIDIU', sub: 'VOCÊ ACERTOU ' + A.right + ' DE ' + PEOPLE.length + ' SOBRE QUEM PODIA VOTAR', dur: 3.4 },
      { say: 'PÉRICLES: "Nosso governo se chama democracia porque está nas mãos de muitos, e não de poucos."', dur: 4.2 },
      { say: 'Democracia: demos (povo) + kratos (poder). Ela começou com Sólon e Clístenes e teve seu auge com Péricles.', dur: 4.2 },
      { say: 'Eclésia votava, a Bulé preparava, a Helieia julgava. E cada cidadão votava pessoalmente: era uma democracia direta.', dur: 4.4 },
      { say: 'Mas mulheres, metecos, escravizados e crianças ficavam de fora. A democracia de Atenas era para poucos.', dur: 4.2 },
      { say: 'Mesmo assim, foi lá que nasceu a ideia de que o povo pode governar. Essa ideia mudou o mundo.', dur: 3.8 },
    ]);
  }

  // ================================================================ MEMÓRIA VI — O PORTO DO PIREU
  const STALLS = [{ k: 'azeite', x: 60, name: 'AZEITE' }, { k: 'ceramica', x: 330, name: 'CERÂMICA' }, { k: 'prata', x: 600, name: 'PRATA' }];
  const BERTHS = [1250, 1850, 2450];
  const DESTS = ['EGITO', 'SICÍLIA', 'MAR NEGRO', 'FENÍCIA', 'CHIPRE', 'ETRÚRIA'];
  const GOOD_NAME = { azeite: 'AZEITE', ceramica: 'CERÂMICA', prata: 'PRATA' };
  function drawGood(g, k, x, y, s) {
    s = s || 1;
    if (k === 'azeite') { g.lineStyle(3 * s, 0x2a1a10); g.beginFill(0xc8702a); g.drawEllipse(x, y - 34 * s, 20 * s, 30 * s); g.endFill(); g.beginFill(0xc8702a); g.drawRect(x - 7 * s, y - 72 * s, 14 * s, 14 * s); g.drawPolygon([x - 4 * s, y - 6 * s, x + 4 * s, y - 6 * s, x, y + 6 * s]); g.endFill(); g.lineStyle(0); g.beginFill(0xffe08a); g.drawRect(x - 12 * s, y - 40 * s, 6 * s, 14 * s); g.endFill(); }
    else if (k === 'ceramica') { g.lineStyle(3 * s, 0x2a1a10); g.beginFill(0xd86a2a); g.drawPolygon([x - 14 * s, y, x + 14 * s, y, x + 24 * s, y - 34 * s, x + 12 * s, y - 56 * s, x - 12 * s, y - 56 * s, x - 24 * s, y - 34 * s]); g.endFill(); g.lineStyle(0); g.beginFill(0x1a1410); g.drawRect(x - 22 * s, y - 40 * s, 44 * s, 12 * s); g.drawCircle(x, y - 20 * s, 6 * s); g.endFill(); }
    else { g.lineStyle(3 * s, 0x2a2a30); g.beginFill(0xc8ccd8); g.drawPolygon([x - 28 * s, y, x + 28 * s, y, x + 20 * s, y - 22 * s, x - 20 * s, y - 22 * s]); g.endFill(); g.lineStyle(0); g.beginFill(0xffffff); g.drawRect(x - 14 * s, y - 18 * s, 12 * s, 4 * s); g.endFill(); g.beginFill(0xe8e0ff); g.drawCircle(x + 10 * s, y - 30 * s, 9 * s); g.endFill(); }
  }
  function drawMerchant(g, t) {
    g.clear();
    g.beginFill(0x6a4424); g.drawPolygon([-200, -10, 200, -10, 240, -60, 190, 60, -190, 60, -250, -50]); g.endFill();
    g.beginFill(0x8a5a30); g.drawRect(-200, -14, 400, 12); g.endFill();
    g.beginFill(0xffffff); g.drawCircle(-205, 10, 10); g.endFill(); g.beginFill(0x000000); g.drawCircle(-205, 10, 5); g.endFill(); // olho na proa
    g.lineStyle(8, 0x3a2418); g.moveTo(0, -10); g.lineTo(0, -250); g.lineStyle(0);
    g.beginFill(0xf0e6cc); g.drawPolygon([-130, -240, 130, -240, 140 + Math.sin(t * 2) * 6, -70, -140 + Math.sin(t * 2) * 6, -70]); g.endFill();
    g.beginFill(0xb8322a); for (let k = -110; k < 130; k += 60) g.drawRect(k, -240, 22, 170); g.endFill();
  }
  function setupPireu(rs) {
    const st = rs.__age, layer = fxLayer(rs); st.enemies = []; st.apples = []; st.ships = [];
    const bg = new PIXI.Container(); bg.zIndex = -100000; layer.addChild(bg);
    const sky = new PIXI.Graphics(); [0x3d6ab0, 0x5a86c8, 0x86a8dc, 0xb8d0ea, 0xe8e0c0].forEach((col, i) => { sky.beginFill(col); sky.drawRect(-2000, -300 + i * 200, 7000, 210); sky.endFill(); });
    sky.beginFill(0x7a8a6a); sky.moveTo(-2000, 700); [[-1000, 560], [0, 600], [700, 520], [1500, 590], [2300, 540], [3200, 600], [5000, 560]].forEach(([x, y]) => sky.lineTo(x, y)); sky.lineTo(5000, 720); sky.lineTo(-2000, 720); sky.endFill();
    sky.beginFill(0xd8cfb8); sky.drawRect(-2000, 640, 1700, 22); sky.endFill(); // Longas Muralhas ao longe
    bg.addChild(sky);
    const sea = new PIXI.Graphics(); sea.beginFill(0x1d6a9a); sea.drawRect(-2000, 700, 7000, 300); sea.endFill(); sea.beginFill(0x2a88b8); sea.drawRect(-2000, 700, 7000, 24); sea.endFill(); bg.addChild(sea);
    const waves = new PIXI.Graphics(); bg.addChild(waves); st.waves2 = waves;
    // cais de pedra, armazém (stoa) e barracas
    const q = new PIXI.Graphics(); q.zIndex = -20000; layer.addChild(q);
    q.beginFill(0xb8a888); q.drawRect(-600, 962, 3500, 400); q.endFill(); q.beginFill(0x9c8c6c); for (let x = -600; x < 2900; x += 90) q.drawRect(x, 966 + ((x / 90) % 2) * 24, 86, 4); q.endFill();
    q.beginFill(0x8a7a5a); q.drawRect(-600, 958, 3500, 8); q.endFill();
    q.beginFill(0xe6dfcc); q.drawRect(-450, 620, 1250, 26); q.endFill(); q.beginFill(0xc8402a); q.drawRect(-450, 646, 1250, 12); q.endFill();
    q.beginFill(0xf1ebdc); for (let x = -430; x < 800; x += 100) q.drawRect(x, 658, 24, 304); q.endFill(); q.beginFill(0xd8cfb8, 0.55); q.drawRect(-450, 658, 1250, 304); q.endFill();
    const stalls = new PIXI.Graphics(); stalls.zIndex = 5; layer.addChild(stalls);
    STALLS.forEach((s) => {
      stalls.beginFill(0x7a5228); stalls.drawRect(s.x - 90, 880, 180, 24); stalls.drawRect(s.x - 84, 904, 12, 73); stalls.drawRect(s.x + 72, 904, 12, 73); stalls.endFill();
      [-52, 0, 52].forEach((dx) => drawGood(stalls, s.k, s.x + dx, 880, 0.95));
      const t = ptext(s.name, 30, 0xffe8a0); t.x = s.x; t.y = 790; t.zIndex = 6; layer.addChild(t);
    });
    const harbor = ptext('PORTO DO PIREU', 30, 0xffffff); harbor.x = 1800; harbor.y = 520; harbor.zIndex = 5; layer.addChild(harbor);
    // navios mercantes atracados
    st.merch = BERTHS.map((x, i) => {
      const g = new PIXI.Graphics(); g.zIndex = -25000; layer.addChild(g);
      const bub = new PIXI.Graphics(); bub.zIndex = 15; layer.addChild(bub);
      const lab = ptext('', 26, 0xffffff); lab.zIndex = 16; layer.addChild(lab);
      return { x, g, bub, lab, want: null, dest: null, cool: 0, bob: rand(0, 6) };
    });
    st.carryGood = new PIXI.Graphics(); st.carryGood.zIndex = 13; layer.addChild(st.carryGood);
    const D2 = AGE.flags.diff;
    st.pir = { phase: 'intro', need: { facil: 6, normal: 8, dificil: 10 }[D2] || 8, time: { facil: 130, normal: 115, dificil: 100 }[D2] || 115, left: 0, done: 0, coins: 0, carry: null };
    st.sal = { sunk: 0, total: 0 };
    const p = player(rs); if (p) p.setX(800);
    cutscene(rs, [{ wait: 0.3 }, { title: 'MEMÓRIA VI', sub: 'O PORTO DO PIREU, 440 a.C.', dur: 3 },
      { say: 'O Pireu, o grande porto de Atenas. Navios de todo o Mediterrâneo chegam e partem o dia inteiro.', dur: 3.8 },
      { say: 'Atenas vende azeite, cerâmica pintada e a prata das minas de Láurion. E compra trigo, madeira e muito mais.', dur: 4.2 },
      { say: 'MERCADOR: "' + HERO + ', os navios vão partir! Leve a mercadoria certa para cada um antes que o tempo acabe!"', dur: 4.2 },
    ], () => { startTrade(rs); });
  }
  function newOrder(rs, m) {
    const S = STALLS[Math.floor(rand(0, STALLS.length))];
    m.want = S.k; m.dest = DESTS[Math.floor(rand(0, DESTS.length))];
  }
  function startTrade(rs) {
    const st = rs.__age, P = st.pir;
    P.phase = 'trade'; P.left = P.time; P.done = 0; P.carry = null;
    st.merch.forEach((m) => newOrder(rs, m));
    toast('Pegue a mercadoria na barraca (E / OK) e leve ao navio que pede por ela!', 3.4);
  }
  function updatePireu(rs, dt, input) {
    const st = rs.__age, P = st.pir, p = player(rs); if (!P || !p) return;
    const t = now(), pc = cx(p);
    const w = st.waves2; w.clear(); w.beginFill(0x5ab0e0, 0.8); for (let x = -2000; x < 5000; x += 120) w.drawRect(x + ((t * 50) % 120), 740 + Math.sin(t * 2 + x * 0.01) * 6, 60, 6); w.endFill();
    st.merch.forEach((m) => {
      m.g.x = m.x; m.g.y = 900 + Math.sin(t * 1.5 + m.bob) * 4; drawMerchant(m.g, t + m.bob);
      const b = m.bub; b.clear(); m.lab.text = '';
      if (P.phase === 'trade' && m.want) {
        m.cool = Math.max(0, m.cool - dt);
        if (m.cool <= 0) {
          b.beginFill(0xfff6e0); b.lineStyle(4, 0x2a1a10); b.drawRoundedRect(m.x - 95, 530, 190, 150, 16); b.endFill(); b.lineStyle(0);
          b.beginFill(0xfff6e0); b.drawPolygon([m.x - 14, 678, m.x + 14, 678, m.x, 700]); b.endFill();
          drawGood(b, m.want, m.x, 665, 1.35);
          m.lab.text = m.dest; m.lab.x = m.x; m.lab.y = 524;
        }
      }
    });
    st.carryGood.clear();
    if (P.carry) drawGood(st.carryGood, P.carry, pc, p.getY() + 30, 1);
    if (P.phase === 'trade') {
      if (!st.cut && !st.dlg) P.left -= dt;
      memHud('NAVIOS CARREGADOS: ' + P.done + '/' + P.need + '  •  ' + Math.ceil(Math.max(0, P.left)) + 's  •  CORUJAS: ' + P.coins, P.left < 15);
      if (P.left <= 0) {
        P.phase = 'fail'; SFX.deny(); memHud('');
        return cutscene(rs, [{ say: 'MERCADOR: "Os navios partiram sem toda a carga! Vamos tentar de novo amanhã cedo."', dur: 3.2 }], () => startTrade(rs));
      }
      if (st.cut || st.dlg) return;
      const stall = STALLS.find((s) => Math.abs(pc - s.x) < 110);
      const berth = st.merch.find((m) => Math.abs(pc - m.x) < 170);
      if (stall) {
        st.extraPrompt = (P.carry ? 'Trocar por ' : 'Pegar ') + stall.name.toLowerCase();
        if (input.wasKeyJustPressed(69)) { input.clearAllPressedKeys(); P.carry = stall.k; SFX.pickup(); }
      } else if (berth && P.carry && berth.cool <= 0) {
        st.extraPrompt = 'Embarcar ' + GOOD_NAME[P.carry].toLowerCase() + ' para ' + berth.dest.toLowerCase();
        if (input.wasKeyJustPressed(69)) {
          input.clearAllPressedKeys();
          if (P.carry === berth.want) {
            P.done++; P.coins += 4; P.carry = null; SFX.itemGet(); burst(rs, berth.x, 760, { n: 18, color: [0xffd36a, 0xffffff], speed: 260, life: 0.6, grav: 300, size: 6 });
            const facts = ['O azeite de oliva era um dos produtos mais importantes de Atenas.', 'Os vasos de cerâmica pintada de Atenas eram vendidos em todo o Mediterrâneo.',
              'A prata de Láurion virava moedas: as "corujas", com a coruja de Atena.', 'Do Egito e do Mar Negro vinha o trigo que alimentava Atenas.',
              'Atenas também vivia da pesca e da agricultura: oliveiras, uvas e cereais.', 'As Longas Muralhas ligavam Atenas ao Pireu, protegendo o caminho do porto.'];
            toast('+4 CORUJAS! ' + facts[(P.done - 1) % facts.length], 3);
            berth.want = null; berth.cool = 1.2; setTimeout(() => { if (curScene === rs && P.phase === 'trade') newOrder(rs, berth); }, 1200);
            if (P.done >= P.need) { P.phase = 'pirates0'; memHud(''); startPirates(rs); }
          } else { SFX.deny(); toast('Este navio para ' + berth.dest + ' quer ' + GOOD_NAME[berth.want] + '!', 1.6); }
        }
      }
    } else if (P.phase === 'pirates') updatePirates(rs, dt);
  }
  function startPirates(rs) {
    const st = rs.__age, P = st.pir;
    cutscene(rs, [{ cam: 2400, dur: 1.2 }, { fn: () => { SFX.horn(); shake(rs, 5, 0.4); } }, { say: 'PIRATAS! Navios piratas querem roubar a prata do porto!', dur: 3 },
      { say: 'MERCADOR: "Use o arco (F)! Afunde os piratas antes que eles abordem o cais!"', dur: 3.4 }, { cam: 'player', dur: 0.8 }], () => {
      P.phase = 'pirates';
      const n = { facil: 2, normal: 3, dificil: 4 }[AGE.flags.diff] || 3;
      st.sal.total = n; st.sal.sunk = 0;
      for (let i = 0; i < n; i++) {
        const layer = fxLayer(rs), g = new PIXI.Graphics(); g.zIndex = 40; g.tint = 0x707088; layer.addChild(g);
        const sh = { g, x: 3400 + i * 560, y: 930, hp: 3 + Math.max(0, D().hp - 1), sunk: false, shoot: rand(2.5, 4), stopX: 2950 + (i % 2) * 150, boarded: false, sinkT: 0, hurt: 0, pirate: true };
        sh.box = () => ({ min: [sh.x - 200, sh.y - 90], max: [sh.x + 200, sh.y + 60] });
        sh.onHit = (rs2, s2) => { s2.hp -= 1; s2.hurt = 0.15; SFX.arrowHit(); shake(rs2, 4, 0.1); burst(rs2, s2.x - 150, s2.y - 30, { n: 10, color: [0xffd36a, 0xff6a1a, 0xffffff], speed: 260, life: 0.4, grav: 400, size: 6 });
          if (s2.hp <= 0) { s2.sunk = true; SFX.bigHit(); st.sal.sunk++; AGE.stats.kills++; toast('Navio pirata afundado! (' + st.sal.sunk + '/' + st.sal.total + ')', 1.6); } };
        st.ships.push(sh);
      }
    });
  }
  function updatePirates(rs, dt) {
    const st = rs.__age, p = player(rs), S = st.sal;
    st.ships.forEach((sh) => {
      if (sh.sunk) { sh.sinkT += dt; sh.y += 70 * dt; sh.g.rotation = Math.min(0.5, sh.sinkT * 0.3); sh.g.alpha = Math.max(0, 1 - sh.sinkT / 2.4); }
      else if (!st.cut) {
        if (sh.x > sh.stopX) sh.x -= 90 * dt;
        else if (!sh.boarded) { sh.boarded = true; SFX.horn(); toast('Piratas no cais! Lança neles!', 2); spawnFoe(rs, 'inimigo', 2600, { tint: '120;120;140' }); }
        sh.shoot -= dt;
        if (sh.shoot <= 0 && sh.x < 3300) { sh.shoot = rand(2.6, 4) * D().wind; foeShot(rs, sh.x - 160, p.getY() + p.getHeight() * 0.42, -1, { speed: 650 }); }
      }
      sh.hurt = Math.max(0, sh.hurt - dt);
      sh.g.x = sh.x; sh.g.y = sh.y + Math.sin(now() * 2 + sh.x) * 4; drawShip(sh.g, now(), sh.hurt > 0);
    });
    if (st.cut) return;
    const foes = aliveFoes(rs), afloat = st.ships.filter((s) => !s.sunk).length;
    memHud('PIRATAS AFUNDADOS: ' + S.sunk + '/' + S.total + (foes ? '  •  NO CAIS: ' + foes : ''));
    if (!afloat && !foes) { st.pir.phase = 'end'; memHud(''); pireuEnd(rs); }
  }
  function pireuEnd(rs) {
    const P = rs.__age.pir;
    AGE.stats.corujas = (AGE.stats.corujas || 0) + P.coins;
    finishMemory(rs, 'pireu', [
      { wait: 0.5 }, { fn: () => SFX.fanfare() }, { title: 'O PORTO ESTÁ SALVO!', sub: P.coins + ' CORUJAS DE PRATA GANHAS', dur: 3.2 },
      { say: 'O comércio pelo mar fez de Atenas uma cidade rica. O Pireu era um dos portos mais importantes da Grécia.', dur: 4 },
      { say: 'A economia de Atenas: comércio marítimo, agricultura, azeite, cerâmica, prata de Láurion e pesca.', dur: 4 },
      { say: 'E as moedas de prata, com a coruja de Atena, eram aceitas em todo o Mediterrâneo.', dur: 3.6 },
    ]);
  }

  // ---------------------------------------------------------------- despacho das novas fases
  function setupMemory18(rs, name) {
    if (name === 'memoria_teatro') setupTeatro(rs);
    else if (name === 'memoria_assembleia') setupAssembleia(rs);
    else if (name === 'memoria_pireu') setupPireu(rs);
    else if (MEM[name] && MEM[name].realm) { PLAYER_BOUNDS[name] = null; setupRealm(rs, name); }
  }
  function updateMemory18(rs, name, dt, input) {
    if (name === 'memoria_teatro') updateTeatro(rs, dt, input);
    else if (name === 'memoria_assembleia') updateAssembleia(rs, dt, input);
    else if (name === 'memoria_pireu') updatePireu(rs, dt, input);
    else if (MEM[name] && MEM[name].realm) updateRealm(rs, name, dt, input);
  }


  // ================================================================ celular sem memória de vídeo: avisa e recarrega em vez de ficar tela preta
  (function watchContextLost() {
    let armed = false;
    function arm() {
      const c = document.querySelector('canvas'); if (!c) return setTimeout(arm, 500);
      if (armed) return; armed = true;
      c.addEventListener('webglcontextlost', () => {
        let m = document.getElementById('age-ctxlost');
        if (!m) {
          m = document.createElement('div'); m.id = 'age-ctxlost';
          m.style.cssText = 'position:fixed;inset:0;z-index:99;background:#120c06;color:#ffd36a;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;font-family:AgePixel,monospace;font-size:18px;line-height:1.6;padding:8vw';
          m.innerHTML = '<div>O celular ficou sem memória de vídeo.<br>Seu progresso está salvo.</div><button style="margin-top:3vh;font:inherit;padding:12px 24px;background:#c8962e;color:#2a1d10;border:3px solid #fff3c4;border-radius:6px">TOCAR PARA RECARREGAR</button>';
          m.querySelector('button').onclick = () => location.reload();
          document.body.appendChild(m);
        }
      });
    }
    if (typeof document !== 'undefined') setTimeout(arm, 800);
  })();


  // ================================================================ v2.0 — A IRA DOS DEUSES
  // evolução (nível, Força, Vida, Defesa, Velocidade), dracmas e loja, armas, baús, conquistas,
  // missões da cidade e 4 capítulos novos: Labirinto do Minotauro, Submundo de Hades, Templo de Poseidon e o Olimpo.

  // ---------------------------------------------------------------- dados salvos
  const E = () => {
    const S = AGE.story;
    if (!S.evo) S.evo = { lv: 1, xp: 0, pts: 0, F: 0, V: 0, Df: 0, S: 0, money: 0, gear: {}, weapon: 'lanca', mats: {}, chests: {}, ach: {}, q: {}, bless: 0 };
    return S.evo;
  };
  const ATTR = { F: 'Força', V: 'Vida', Df: 'Defesa', S: 'Velocidade' };
  const ATTR_D = { F: '+25% de dano em cada golpe', V: '+1 coração dourado (absorve um golpe, recarrega a cada fase)', Df: '+7% de chance de aparar um golpe sem perder vida', S: '+6% de velocidade' };
  const xpNeed = (lv) => 60 + lv * 40;
  const WEAPONS = { lanca: { n: 'Lança de hoplita', b: 0 }, bronze: { n: 'Espada de bronze', b: 0.5 }, atena: { n: 'Lança de Atena', b: 0.25 }, zeus: { n: 'Espada de Zeus', b: 1 } };
  function playerDmg() { const e = E(); return (1 + 0.25 * e.F) + (WEAPONS[e.weapon] ? WEAPONS[e.weapon].b : 0); }
  function playerReach() { return E().weapon === 'atena' ? 240 : 150; }
  function addMoney(n) { E().money = Math.max(0, E().money + n); }
  function addXP(rs, n) {
    const e = E(); e.xp += n;
    while (e.xp >= xpNeed(e.lv)) { e.xp -= xpNeed(e.lv); e.lv++; e.pts++; e.lvFlash = 1; SFX.fanfare(); toast('SUBIU PARA O NÍVEL ' + e.lv + '! Escolha um atributo.', 2.6); if (rs && rs.__age) refillBonus(rs); }
  }
  const bonusMax = () => E().V + (E().bless || 0) + (AGE.story.realm && AGE.story.realm.hades ? 2 : 0);
  function refillBonus(rs) { if (rs && rs.__age) rs.__age.bonus = bonusMax(); }

  // dano do herói nos inimigos do GDevelop (espartanos, Ares, etc.)
  function patchEnemyHealth() {
    const H = gdjs.evtsExt__Health__Health && gdjs.evtsExt__Health__Health.Health;
    if (!H || H.prototype.__ageEvo) return;
    const orig = H.prototype.Hit;
    H.prototype.Hit = function (dmg, a, b, c) {
      try {
        if (dmg > 0 && this.owner && this.owner.getName && this.owner.getName() !== 'Gladiador') {
          dmg = dmg * playerDmg();
          if (E().weapon === 'zeus' && curScene) burst(curScene, this.owner.getX() + this.owner.getWidth() / 2, this.owner.getY() + this.owner.getHeight() / 2, { n: 10, color: [0xaee8ff, 0xffffff, 0x6ab8ff], speed: 380, life: 0.25, size: 5 });
        }
      } catch (e) {}
      return orig.call(this, dmg, a, b, c);
    };
    H.prototype.__ageEvo = true;
  }
  // corações dourados e defesa (chamado pela vida do herói antes de cada dano)
  function evoAbsorb(rs) {
    const st = rs.__age, p = player(rs); if (!st || !p || st.dead) return false;
    let cd = false; try { cd = p.getBehavior('Health').IsDamageCooldownActive(null); } catch (e) {}
    if (cd) return false;
    if ((st.absorbT || 0) > 0 || st.cut || (st.aegisT || 0) > 0) return true;
    const dchance = Math.min(0.5, E().Df * 0.07 + (E().gear.escudo ? 0.12 : 0));
    if (dchance > 0 && Math.random() < dchance) {
      st.absorbT = 0.7; SFX.clang(); toast('APAROU!', 0.8);
      burst(rs, cx(p), p.getY() + 60, { n: 10, color: [0xffffff, 0xd8e8ff], speed: 260, life: 0.3, size: 5 });
      return true;
    }
    if ((st.bonus || 0) > 0) {
      st.bonus--; st.absorbT = 0.9; SFX.block(); shake(rs, 5, 0.15);
      burst(rs, cx(p), p.getY() + 60, { n: 16, color: [0xffd36a, 0xfff4c0], speed: 300, life: 0.4, size: 6 });
      return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- HUD: nível, XP, dracmas, corações dourados
  function evoHud(rs) {
    buildUI();
    let h = UI.root.querySelector('.age-evo');
    if (!h) {
      h = document.createElement('div'); h.className = 'age-evo';
      h.style.cssText = 'position:absolute;left:1.5vw;top:calc(17vh + 2 * max(7.5vh, 3.4vw + 24px));padding:.5vh .7vw;background:rgba(20,14,8,.72);border:2px solid #c8962e;border-radius:4px;font-family:AgePixel,monospace;font-size:max(10px,.85vw);color:#fff3c4;text-shadow:2px 2px 0 #000;transition:opacity .3s;pointer-events:none;min-width:9vw';
      h.innerHTML = '<div><b class="lv" style="color:#ffd36a"></b> <span class="pt" style="color:#9dff8a"></span></div><div style="height:6px;background:#3a2a14;border:1px solid #000;margin:3px 0"><i style="display:block;height:100%;background:#7fd0ff;width:0"></i></div><div class="mo"></div><div class="bh" style="color:#ffd36a"></div>';
      UI.root.appendChild(h);
    }
    const n = rs.getName(), st = rs.__age || {}, e = E();
    const show = isGameplay(n) && n !== 'Casa' && !st.cut && !AGE._ending;
    h.style.opacity = show ? 1 : 0; if (!show) return;
    h.querySelector('.lv').textContent = 'NÍVEL ' + e.lv;
    h.querySelector('.pt').textContent = e.pts ? '+' + e.pts + ' PONTO' + (e.pts > 1 ? 'S' : '') : '';
    h.querySelector('i').style.width = Math.round(100 * e.xp / xpNeed(e.lv)) + '%';
    h.querySelector('.mo').textContent = 'DRACMAS: ' + e.money;
    const bm = bonusMax(); h.querySelector('.bh').textContent = bm ? 'DOURADOS: ' + '♥'.repeat(Math.max(0, st.bonus || 0)) + '♡'.repeat(Math.max(0, bm - (st.bonus || 0))) : '';
  }
  function levelUpChoice(rs) {
    const e = E(), keys = Object.keys(ATTR).filter((k) => e[k] < 5);
    if (!keys.length) { e.pts = 0; return; }
    askChoice(rs, { title: 'NÍVEL ' + e.lv + '!', sub: 'ESCOLHA UM ATRIBUTO (' + e.pts + ' PONTO' + (e.pts > 1 ? 'S' : '') + ')', q: 'Cada atributo vai até 5. ' + keys.map((k) => ATTR[k] + ' ' + e[k] + '/5').join('  •  '),
      opts: keys.map((k) => ATTR[k] + ': ' + ATTR_D[k]) }, (i) => {
      const k = keys[i]; e[k]++; e.pts--; SFX.itemGet(); refillBonus(rs);
      toast(ATTR[k].toUpperCase() + ' ' + e[k] + '/5', 1.6);
      saveProgress(rs, curSaveScene(rs), { notify: false });
    });
  }

  // ---------------------------------------------------------------- tela de evolução e equipamentos (menu de pausa)
  function openEvo(back) {
    buildUI();
    let pnl = document.querySelector('.age-evop');
    if (!pnl) {
      pnl = document.createElement('div'); pnl.className = 'age-panel age-evop';
      pnl.innerHTML = '<div class="age-box" style="max-width:min(94vw,860px);min-width:min(94vw,560px)"><h1>EVOLUÇÃO</h1><div class="inf" style="text-align:left;font-family:AgeBody,monospace;font-size:max(15px,1.3vw);line-height:1.3;margin-bottom:1.2vh"></div><div class="btns" style="max-height:52vh;overflow:auto"></div></div>';
      UI.root.appendChild(pnl);
    }
    const render = () => {
      const e = E(), owned = ['lanca'].concat(Object.keys(WEAPONS).filter((k) => k !== 'lanca' && e.gear[k]));
      const mats = ['cobre', 'estanho', 'carvao'].filter((m) => e.mats[m]).map((m) => ({ cobre: 'cobre', estanho: 'estanho', carvao: 'carvão' }[m]));
      pnl.querySelector('.inf').innerHTML = 'Nível <b>' + e.lv + '</b> — XP ' + e.xp + '/' + xpNeed(e.lv) + ' — Dracmas: <b>' + e.money + '</b><br>' +
        Object.keys(ATTR).map((k) => ATTR[k] + ' ' + e[k] + '/5').join(' • ') + '<br>Arma: <b>' + WEAPONS[e.weapon].n + '</b> (dano ' + playerDmg().toFixed(2) + ', alcance ' + playerReach() + ')' +
        (e.gear.escudo ? ' • Escudo de ouro' : '') + (mats.length ? '<br>Materiais: ' + mats.join(', ') : '') +
        (AGE.story.realm ? '<br>Artefatos: ' + ART_KEYS.filter((k) => AGE.story.realm[k]).map((k) => ART_NAME[k]).join(', ') : '') + (POW().zeus || POW().atena ? '<br>Poderes (R / PODER): ' + [POW().zeus ? 'Relâmpago Supremo' : '', POW().atena ? 'Escudo de Atena' : ''].filter(Boolean).join(', ') : '');
      const items = [];
      Object.keys(ATTR).forEach((k) => { if (e.pts > 0 && e[k] < 5) items.push({ label: '+1 ' + ATTR[k] + ' (' + e[k] + '/5)', action: () => { e[k]++; e.pts--; SFX.itemGet(); if (curScene) refillBonus(curScene); render(); } }); });
      if (owned.length > 1) items.push({ label: 'Trocar arma: ' + WEAPONS[e.weapon].n, action: () => { e.weapon = owned[(owned.indexOf(e.weapon) + 1) % owned.length]; render(); } });
      items.push({ label: 'Voltar', action: () => { closeMenu(); if (back) back(); } });
      openMenu(pnl, items, { onEsc: () => { closeMenu(); if (back) back(); } });
    };
    render();
  }
  function openAch(back) {
    buildUI();
    let pnl = document.querySelector('.age-achp');
    if (!pnl) {
      pnl = document.createElement('div'); pnl.className = 'age-panel age-achp';
      pnl.innerHTML = '<div class="age-box" style="max-width:min(94vw,860px);min-width:min(94vw,560px)"><h1>CONQUISTAS</h1><div class="lst" style="text-align:left;font-size:max(11px,.95vw);line-height:1.6;max-height:56vh;overflow:auto;margin-bottom:1.2vh"></div><div class="btns"></div></div>';
      UI.root.appendChild(pnl);
    }
    const a = E().ach;
    pnl.querySelector('h1').textContent = 'CONQUISTAS (' + ACH.filter((x) => a[x.id]).length + '/' + ACH.length + ')';
    pnl.querySelector('.lst').innerHTML = ACH.map((x) => '<div style="color:' + (a[x.id] ? '#ffd36a' : '#7a6a50') + '">' + (a[x.id] ? '★ ' : '☆ ') + x.t + ' <span style="color:#d9c49a;font-family:AgeBody,monospace">— ' + x.d + '</span></div>').join('');
    openMenu(pnl, [{ label: 'Voltar', action: () => { closeMenu(); if (back) back(); } }], { onEsc: () => { closeMenu(); if (back) back(); } });
  }

  // ---------------------------------------------------------------- conquistas
  const ACH = [
    { id: 'kill1', t: 'Primeiro combate', d: 'Derrote um inimigo.', ok: () => AGE.stats.kills >= 1 },
    { id: 'kill50', t: 'Hoplita veterano', d: 'Derrote 50 inimigos.', ok: () => AGE.stats.kills >= 50 },
    { id: 'lv5', t: 'Herói em ascensão', d: 'Chegue ao nível 5.', ok: () => E().lv >= 5 },
    { id: 'lv10', t: 'Semideus', d: 'Chegue ao nível 10.', ok: () => E().lv >= 10 },
    { id: 'rich', t: 'Bolsa cheia', d: 'Junte 300 dracmas.', ok: () => E().money >= 300 },
    { id: 'owl', t: 'Olhos de coruja', d: 'Ache as 8 dracmas da coruja.', ok: () => AGE.stats.coins.length >= COIN_TOTAL },
    { id: 'chests', t: 'Caçador de tesouros', d: 'Abra todos os baús.', ok: () => CHESTS.every((c) => E().chests[c.id]) },
    { id: 'quests', t: 'Amigo do povo', d: 'Complete as missões do ferreiro, de Ágata, de Dêmos e de Teano.', ok: () => ['ferreiro', 'agata', 'soldado', 'teano'].every((k) => E().q[k] === 'feito') },
    { id: 'riddle', t: 'Sabedoria de Atena', d: 'Resolva o enigma de Atena.', ok: () => E().q.enigma === 'feito' },
    { id: 'mem', t: 'Guardião da memória', d: 'Viva as 6 memórias de Atenas.', ok: () => memCount() >= memTotal() },
    { id: 'philo', t: 'Filósofo', d: 'Acerte 7 na Prova de Sócrates.', ok: () => (AGE.story.examBest || 0) >= 7 },
    { id: 'mino', t: 'Matador do Minotauro', d: 'Vença o Minotauro.', ok: () => !!(AGE.story.realm && AGE.story.realm.labirinto) },
    { id: 'hades', t: 'Senhor do Submundo', d: 'Vença Hades.', ok: () => !!(AGE.story.realm && AGE.story.realm.hades) },
    { id: 'medusa', t: 'Olhar de pedra', d: 'Vença a Medusa.', ok: () => !!(AGE.story.realm && AGE.story.realm.medusa) },
    { id: 'posei', t: 'Domador dos mares', d: 'Vença Poseidon.', ok: () => !!(AGE.story.realm && AGE.story.realm.poseidon) },
    { id: 'ares', t: 'Herói do Olimpo', d: 'Vença Ares no Olimpo.', ok: () => !!(AGE.story.realm && AGE.story.realm.olimpo) },
  ];
  function checkAch(rs) {
    const a = E().ach;
    for (const x of ACH) if (!a[x.id] && x.ok()) { a[x.id] = 1; SFX.itemGet(); toast('CONQUISTA: ' + x.t + ' — ' + x.d, 3); addMoney(15); return; }
  }

  // ---------------------------------------------------------------- baús escondidos
  const CHESTS = [
    { id: 'v1', scene: 'jogo_Mara', x: -950, money: 25 },
    { id: 'v2', scene: 'jogo_Mara', x: 3450, money: 10, mat: 'cobre' },
    { id: 'v3', scene: 'jogo_Mara', x: 6300, money: 10, mat: 'estanho' },
    { id: 't1', scene: 'dentro_do_templo', x: 2600, money: 10, mat: 'carvao' },
    { id: 'p1', scene: 'Porão', x: 1650, money: 35 },
    { id: 'r1', scene: 'reino_labirinto', x: 2450, money: 40 },
    { id: 'r2', scene: 'reino_hades', x: 2750, money: 40 },
    { id: 'r3', scene: 'reino_poseidon', x: 3450, money: 40 },
  ];
  const MAT_N = { cobre: 'cobre', estanho: 'estanho', carvao: 'carvão' };
  function drawChest(g, open) {
    g.clear();
    g.lineStyle(4, 0x2a1a10); g.beginFill(0x8a5a2a); g.drawRect(-46, -52, 92, 52); g.endFill();
    g.beginFill(0xc8962e); g.drawRect(-46, -34, 92, 8); g.drawRect(-8, -40, 16, 18); g.endFill();
    if (open) { g.beginFill(0x6a4020); g.drawPolygon([-46, -52, 46, -52, 40, -86, -40, -86]); g.endFill(); g.lineStyle(0); g.beginFill(0xffd36a, 0.6); g.drawEllipse(0, -56, 36, 10); g.endFill(); }
    else { g.beginFill(0xa06a30); g.drawRoundedRect(-48, -70, 96, 22, 8); g.endFill(); }
    g.lineStyle(0);
  }
  function updateChests(rs, input) {
    const st = rs.__age, p = player(rs), name = rs.getName(); if (!p) return;
    if (!st.chestG) {
      const pf = p.getBehavior('PlatformerObject'); if (!pf.isOnFloor() && st.frames < 120) return;
      const ground = (MEM[name] ? GY : p.getAABB().max[1]) + (MEM[name] ? 0 : -6);
      st.chestG = CHESTS.filter((c) => c.scene === name).map((c) => {
        const g = new PIXI.Graphics(); g.x = c.x; g.y = ground; g.zIndex = 7; fxLayer(rs).addChild(g); drawChest(g, !!E().chests[c.id]); return { c, g };
      });
    }
    if (st.cut || st.dlg || st.quiz || st.dead) return;
    for (const k of st.chestG) {
      if (E().chests[k.c.id]) continue;
      if (Math.random() < 0.04) burst(rs, k.c.x + rand(-40, 40), k.g.y - 50, { n: 1, color: [0xffd36a, 0xffffff], speed: 30, life: 0.6, grav: -60, size: 4 });
      if (Math.abs(cx(p) - k.c.x) < 110) {
        st.extraPrompt = 'Abrir o baú';
        if (input.wasKeyJustPressed(69)) {
          input.clearAllPressedKeys(); E().chests[k.c.id] = 1; drawChest(k.g, true); SFX.itemGet(); shake(rs, 3, 0.15);
          burst(rs, k.c.x, k.g.y - 60, { n: 24, color: [0xffd36a, 0xffffff, 0xc8962e], speed: 320, life: 0.7, grav: 400, size: 6 });
          addMoney(k.c.money); addXP(rs, 20);
          if (k.c.mat) E().mats[k.c.mat] = 1;
          toast('BAÚ: +' + k.c.money + ' dracmas' + (k.c.mat ? ' e ' + MAT_N[k.c.mat] + ' para o ferreiro!' : '') + '  (' + CHESTS.filter((c) => E().chests[c.id]).length + '/' + CHESTS.length + ')', 2.8);
          saveProgress(rs, curSaveScene(rs), { notify: false });
        }
        return;
      }
    }
  }

  // ---------------------------------------------------------------- moradores novos e missões da cidade
  const imgNpc = () => resFile('Male Character 4_Walking Down_1.png');
  VILLAGERS.push(
    { key: 'ferreiro', name: 'Brontes, o ferreiro', x: 3950, tint: 0xff9a6a, scale: 6.2, lines: () => {
      const q = E().q, m = E().mats, n = ['cobre', 'estanho', 'carvao'].filter((k) => m[k]).length;
      if (q.ferreiro === 'feito') return [{ text: 'Essa espada de bronze vai durar mais que nós dois, garoto!' }, { text: 'Bronze é cobre misturado com estanho. Foi o metal dos heróis de Troia.' }];
      if (q.ferreiro === 'ativo' && n >= 3) return [{ text: 'Cobre, estanho e carvão! Agora sim. Segure firme...' }, { text: '*CLANG! CLANG! CLANG!*' }, { text: 'Pronto: uma Espada de bronze! Equipe no menu de pausa, em Evolução.' }];
      if (q.ferreiro === 'ativo') return [{ text: 'Ainda faltam materiais: ' + n + '/3. Procure baús pela vila e no templo.' }];
      return [{ text: 'Ei, hoplita! Com o ataque espartano, preciso fazer armas melhores.' }, { text: 'Traga cobre, estanho e carvão. Escondem-se baús pela vila e até no templo.' }, { text: 'Com eles, faço uma Espada de bronze só para você.' }];
    }, after: (rs) => {
      const q = E().q, m = E().mats;
      if (!q.ferreiro) { q.ferreiro = 'ativo'; toast('MISSÃO: traga cobre, estanho e carvão para Brontes (baús).', 3); }
      else if (q.ferreiro === 'ativo' && m.cobre && m.estanho && m.carvao) { q.ferreiro = 'feito'; E().gear.bronze = 1; E().weapon = 'bronze'; SFX.fanfare(); addXP(rs, 60); toast('ESPADA DE BRONZE! Mais dano em cada golpe.', 3); }
      saveProgress(rs, 'jogo_Mara', { notify: false });
    } },
    { key: 'soldado', name: 'Dêmos, soldado da guarda', x: 5300, tint: 0xb0c8ff, scale: 5.8, lines: (rs) => {
      const q = E().q;
      if (q.soldado === 'feito') return [{ text: 'A guarda de Atenas agradece, ' + HERO + '. Você é um de nós.' }];
      if (quest(rs) && noEnemiesLeft(rs)) return [{ text: 'Você expulsou os invasores! Tome: a recompensa da guarda.' }];
      if (quest(rs)) return [{ text: 'Os espartanos estão na cidade! Derrote todos e volte aqui.' }];
      return [{ text: 'Sou Dêmos, da guarda. Dizem que há espartanos perto da cidade...' }, { text: 'Se eles atacarem, ajude a defender. A guarda paga bem!' }];
    }, after: (rs) => {
      const q = E().q;
      if (q.soldado !== 'feito' && quest(rs) && noEnemiesLeft(rs)) { q.soldado = 'feito'; addMoney(50); addXP(rs, 60); SFX.itemGet(); toast('+50 dracmas da guarda de Atenas!', 2.6); saveProgress(rs, 'jogo_Mara', { notify: false }); }
    } },
    { key: 'teano', name: 'Teano, sacerdotisa de Atena', x: 7620, tint: 0xf0e8ff, scale: 5.6, lines: () => {
      const q = E().q;
      if (q.teano === 'feito') return [{ text: 'Atena sorri para você. Sinta a bênção no seu coração.' }];
      if (q.teano === 'achou') return [{ text: 'O Paládio! A estátua sagrada de Atena voltou!' }, { text: 'Receba a bênção da deusa: um coração dourado a mais, para sempre.' }];
      if (q.teano === 'ativo') return [{ text: 'O Paládio ficou dentro do templo, depois do corredor. Cuidado lá dentro!' }];
      return [{ text: 'Sou Teano, sacerdotisa do templo. Na confusão, o Paládio sumiu!' }, { text: 'É uma pequena estátua sagrada de Atena, que protege a cidade.' }, { text: 'Se entrar no templo, procure por ela. Atena vai recompensar você.' }];
    }, after: (rs) => {
      const q = E().q;
      if (!q.teano) { q.teano = 'ativo'; toast('MISSÃO: encontre o Paládio dentro do templo.', 3); }
      else if (q.teano === 'achou') { q.teano = 'feito'; E().bless = (E().bless || 0) + 1; refillBonus(rs); SFX.heal(); addXP(rs, 60); toast('BÊNÇÃO DE ATENA: +1 coração dourado permanente!', 3); }
      saveProgress(rs, 'jogo_Mara', { notify: false });
    } },
  );
  // Ágata: loja e as mercadorias roubadas
  (function upgradeAgata() {
    const ag = VILLAGERS.find((v) => v.key === 'agata'); if (!ag) return;
    const prevAfter = ag.after;
    ag.after = (rs) => { if (prevAfter) prevAfter(rs); agataMenu(rs); };
  })();
  const SHOP = [
    { k: 'cura', n: 'Mel e figos (cura 3 corações)', p: 10 },
    { k: 'escudo', n: 'Escudo de ouro (+12% para aparar golpes)', p: 70 },
    { k: 'atena', n: 'Lança de Atena (alcance bem maior)', p: 90 },
  ];
  function agataMenu(rs) {
    const q = E().q, opts = ['Ver a loja (' + E().money + ' dracmas)'];
    const quest1 = q.agata !== 'feito' && q.agata !== 'ativo';
    if (quest1) opts.push('Missão: as mercadorias roubadas');
    if (q.agata === 'pego') opts.push('Devolver as mercadorias');
    opts.push('Até logo');
    askChoice(rs, { title: 'ÁGATA, A MERCADORA', sub: 'ÁGORA DE ATENAS', q: 'O que você quer, ' + HERO + '?', opts }, (i) => {
      const o = opts[i];
      if (o.indexOf('Ver a loja') === 0) return shopMenu(rs);
      if (o.indexOf('Missão') === 0) {
        q.agata = 'ativo';
        return startDialogue(rs, [say('Ágata, a mercadora', 'Um ladrão levou meu saco de figos e azeite! Fugiu para o leste da vila.'), say('Ágata, a mercadora', 'Alcance ele e dê um golpe (ou uma flechada). Eu pago bem!')], () => toast('MISSÃO: pegue o ladrão no leste da vila.', 3));
      }
      if (o.indexOf('Devolver') === 0) { q.agata = 'feito'; addMoney(45); addXP(rs, 60); SFX.itemGet(); return startDialogue(rs, [say('Ágata, a mercadora', 'Minhas mercadorias! Tome 45 dracmas. E daqui em diante, desconto de amigo na loja!')]); }
    });
  }
  function shopMenu(rs) {
    const e = E(), disc = e.q.agata === 'feito' ? 0.8 : 1;
    const items = SHOP.filter((s) => s.k === 'cura' || !e.gear[s.k]);
    const price = (s) => Math.round(s.p * disc);
    askChoice(rs, { title: 'LOJA DE ÁGATA', sub: 'VOCÊ TEM ' + e.money + ' DRACMAS' + (disc < 1 ? ' • DESCONTO DE AMIGO' : ''), q: 'Escolha um item:', opts: items.map((s) => s.n + ' — ' + price(s) + ' dr').concat(['Sair']) }, (i) => {
      const s = items[i]; if (!s) return;
      if (e.money < price(s)) { SFX.deny(); toast('Dracmas insuficientes!', 1.6); return shopMenu(rs); }
      e.money -= price(s); SFX.itemGet();
      if (s.k === 'cura') { const hb = player(rs).getBehavior('Health'); try { hb.SetHealth(Math.min(hb.MaxHealth(null), hb.Health(null) + 3), null); } catch (err) {} toast('Delícia! +3 corações.', 1.6); }
      else { e.gear[s.k] = 1; if (s.k === 'atena') e.weapon = 'atena'; toast('Comprado: ' + s.n.split(' (')[0] + '!', 2); }
      saveProgress(rs, 'jogo_Mara', { notify: false });
      shopMenu(rs);
    });
  }
  // ladrão fugindo (missão de Ágata)
  function updateThief(rs, dt) {
    const st = rs.__age, p = player(rs), q = E().q; if (!p) return;
    if (q.agata !== 'ativo') { if (st.thief) { st.thief.s.visible = false; if (st.thief.label) st.thief.label.visible = false; } return; }
    if (!st.thief) { st.thief = makePerson(rs, 5000, 0x6a5a4a, 5.4, 'LADRÃO'); if (!st.thief) return; st.thief.s.y = p.getAABB().max[1]; }
    const T = st.thief, pc = cx(p);
    T.s.visible = true;
    const d = T.s.x - pc;
    T.tx = Math.abs(d) < 520 ? clamp(T.s.x + Math.sign(d || 1) * 300, 3600, 8100) : null; T.speed = 230;
    stepPerson(T, dt, pc); T.s.y = st.villagerY || T.s.y;
    let caught = false;
    const atk = p.getVariables().get('ataque').getAsBoolean();
    if (atk && Math.abs(d) < 170) caught = true;
    (st.arrows || []).forEach((a) => { if (Math.abs(a.s.x - T.s.x) < 50 && Math.abs(a.s.y - (T.s.y - 90)) < 120) caught = true; });
    if (caught) {
      q.agata = 'pego'; T.s.visible = false; if (T.label) T.label.visible = false; SFX.bigHit(); shake(rs, 5, 0.2);
      burst(rs, T.s.x, T.s.y - 80, { n: 20, color: [0xc8702a, 0xffe08a, 0x6a2a5a], speed: 300, life: 0.6, grav: 500, size: 6 });
      toast('Pegou o ladrão! Leve as mercadorias de volta para Ágata.', 3); addXP(rs, 30);
    }
  }
  // o Paládio dentro do templo (missão de Teano)
  function updatePalladium(rs, input) {
    const st = rs.__age, p = player(rs), q = E().q; if (!p || q.teano !== 'ativo') return;
    const X = 3400;
    if (!st.palG) {
      if (!p.getBehavior('PlatformerObject').isOnFloor()) return;
      const g = new PIXI.Graphics(); g.x = X; g.y = p.getAABB().max[1]; g.zIndex = 7; fxLayer(rs).addChild(g); st.palG = g;
      g.beginFill(0xe6dfcc); g.drawRect(-40, -40, 80, 40); g.endFill();
      g.beginFill(0x8a6a3e); g.drawRect(-14, -130, 28, 90); g.drawCircle(0, -142, 16); g.endFill();
      g.beginFill(0xc8962e); g.drawRect(-26, -112, 14, 40); g.drawRect(12, -150, 6, 110); g.endFill();
    }
    st.palG.alpha = 0.85 + Math.sin(now() * 4) * 0.15;
    if (Math.random() < 0.08) burst(rs, X + rand(-30, 30), st.palG.y - rand(40, 150), { n: 1, color: [0xffd36a, 0xffffff], speed: 30, life: 0.7, grav: -60, size: 4 });
    if (st.cut || st.dlg) return;
    if (Math.abs(cx(p) - X) < 120) {
      st.extraPrompt = 'Pegar o Paládio';
      if (input.wasKeyJustPressed(69)) { input.clearAllPressedKeys(); q.teano = 'achou'; st.palG.destroy(); st.palG = null; SFX.heal(); addXP(rs, 30); toast('Você encontrou o Paládio! Leve para Teano, perto do templo.', 3); saveProgress(rs, curSaveScene(rs), { notify: false }); }
    }
  }

  // ---------------------------------------------------------------- tick geral da evolução
  function evoTick(rs, input) {
    const st = rs.__age, name = rs.getName(), dt = st.dt || 0.016;
    patchEnemyHealth();
    if (!isGameplay(name)) { evoHud(rs); return; }
    const e = E();
    if (st.bonus === undefined) refillBonus(rs);
    st.absorbT = Math.max(0, (st.absorbT || 0) - dt);
    // XP e dracmas por inimigo derrotado
    if (st.killSeen === undefined) st.killSeen = AGE.stats.kills;
    if (AGE.stats.kills > st.killSeen) { const n = AGE.stats.kills - st.killSeen; st.killSeen = AGE.stats.kills; addXP(rs, 12 * n); addMoney(3 * n); }
    // XP por memória concluída
    const mc = memCount(); if (e.memSeen === undefined) e.memSeen = mc; if (mc > e.memSeen) { addXP(rs, 80 * (mc - e.memSeen)); addMoney(30 * (mc - e.memSeen)); e.memSeen = mc; }
    // velocidade
    const p = player(rs);
    if (p && !st.dead) {
      const pf = p.getBehavior('PlatformerObject'), cur = pf.getMaxSpeed(), m = (1 + 0.06 * e.S) * ((st.slowT || 0) > 0 ? 0.55 : 1);
      if (st.spdSet === undefined || Math.abs(cur - st.spdSet) > 0.5) st.spdBase = cur;
      const want = st.spdBase * m; if (Math.abs(cur - want) > 0.5) pf.setMaxSpeed(want); st.spdSet = want;
    }
    updateChests(rs, input);
    if (AMB_KIND[name] && st.frames > 2) { setupAmbience(rs); updateAmbience(rs, dt); }
    updatePots(rs, dt);
    hermesTick(rs, input); doubleJumpTick(rs, input);
    if (name === 'jogo_Mara') updateThief(rs, dt);
    if (name === 'dentro_do_templo') updatePalladium(rs, input);
    if (st.frames % 60 === 13) checkAch(rs);
    if (e.pts > 0 && !st.cut && !st.dlg && !st.quiz && !st.dead && !activeMenu && !AGE._paused && st.frames > 60 && !st.lvAsked && !(st.boss2 && !st.boss2.dead) && !aliveFoes(rs) && ['jogo_Mara', 'Sala_info', 'caminho_deuses', 'Casa'].indexOf(name) !== -1) { st.lvAsked = true; setTimeout(() => { if (curScene === rs) { st.lvAsked = false; if (E().pts > 0 && !rs.__age.cut && !rs.__age.dlg && !rs.__age.quiz && !activeMenu && !(rs.__age.boss2 && !rs.__age.boss2.dead)) levelUpChoice(rs); } }, 700); }
    evoHud(rs);
  }

  // ================================================================ CHEFES (desenhados com PIXI)
  function bossBar(name, f) {
    buildUI(); let b = UI.root.querySelector('.age-bossbar2');
    if (!b) {
      b = document.createElement('div'); b.className = 'age-bossbar2';
      b.style.cssText = 'position:absolute;left:50%;transform:translateX(-50%);bottom:3vh;width:min(44vw,620px);pointer-events:none;text-align:center;font-family:AgePixel,monospace;transition:opacity .3s;opacity:0';
      b.innerHTML = '<div class="n" style="color:#ffd36a;font-size:max(11px,1vw);text-shadow:2px 2px 0 #000;margin-bottom:4px;letter-spacing:2px"></div><div style="height:14px;background:#2a0a08;border:3px solid #c8962e;border-radius:4px;overflow:hidden"><i style="display:block;height:100%;background:linear-gradient(#ff5a4a,#a01010);width:100%;transition:width .2s"></i></div>';
      UI.root.appendChild(b);
    }
    b.style.opacity = name ? 1 : 0; if (!name) return;
    b.querySelector('.n').textContent = name; b.querySelector('i').style.width = Math.max(0, f) * 100 + '%';
  }
  function makeBoss(rs, o) {
    const layer = fxLayer(rs), g = new PIXI.Graphics(); g.zIndex = 11; layer.addChild(g);
    const hp = o.hp[AGE.flags.diff] || o.hp.normal;
    const B = Object.assign({ g, y: GY, face: -1, t: 0, state: 'idle', st: 0, hurtT: 0, inv: 0, dead: false, fx: [] }, o, { hp, hpMax: hp });
    B.box = B.box || (() => ({ min: [B.x - B.w / 2, B.y - B.h], max: [B.x + B.w / 2, B.y] }));
    rs.__age.boss2 = B; bossBar(B.name, 1);
    return B;
  }
  function hurtBoss(rs, B, dmg, how) {
    if (!B || B.dead || B.inv > 0 || !B.active) return false;
    if (B.guard && B.guard(how)) { SFX.clang(); burst(rs, B.x, B.y - B.h / 2, { n: 8, color: [0xffffff, 0xffd36a], speed: 260, life: 0.25, size: 5 }); if (!B.guardMsgT || now() - B.guardMsgT > 3) { B.guardMsgT = now(); toast(B.guardMsg || 'Bloqueado!', 1.6); } return false; }
    dmg = talosDmg(B, how, dmg); B.hp -= dmg; B.hurtT = 0.15; B.inv = how === 'arrow' ? 0.05 : 0.18; SFX.hit(); shake(rs, 4, 0.1); hitstop(rs, 0.03);
    burst(rs, B.x, B.y - B.h * 0.55, { n: 12, color: E().weapon === 'zeus' && how !== 'arrow' ? [0xaee8ff, 0xffffff] : [0xffd36a, 0xff6a4a, 0xffffff], speed: 320, life: 0.35, grav: 300, size: 6 });
    bossBar(B.name, B.hp / B.hpMax);
    if (B.hp <= 0) { B.dead = true; B.active = false; bossBar(''); SFX.bigHit(); shake(rs, 12, 0.6); AGE.stats.kills++; clearArena(rs, B); if (B.onDie) B.onDie(rs, B); }
    return true;
  }
  function clearArena(rs, B) {
    const st = rs.__age; if (B) B.fx = [];
    (st.enemies || []).forEach((en) => { if (en.state !== 'dead') { try { en.o.getBehavior('Health').SetHealth(0, null); } catch (e) {} } });
    if (st.had) st.had.wisps = []; st.foeShots && st.foeShots.forEach((f) => { try { f.s.destroy(); } catch (e) {} }); st.foeShots = [];
    if (st.petT > 0) { st.petT = 0.01; }
  }
  function bossHitPlayer(rs, B, box, dmg) {
    const p = player(rs), st = rs.__age; if (!p || st.dead) return;
    if (!overlap(box, p.getAABB())) return;
    if (now() - (B.lastHit || 0) < 1) return;
    const g0 = st.guard;
    if (damagePlayer(rs, dmg, (box.min[0] + box.max[0]) / 2, 'melee')) B.lastHit = now();
    if (st.guard < g0 && B.onBlocked) B.onBlocked(rs, B);
  }
  // efeitos de chão compartilhados: ondas de choque, pedras caindo, colunas
  function bossFx(rs, B, dt) {
    const p = player(rs), st = rs.__age, g = st.fxG; if (!g || !p) return;
    g.clear();
    const pc = cx(p), feet = feetY(rs, p, p.getBehavior('PlatformerObject'));
    for (let i = B.fx.length - 1; i >= 0; i--) {
      const f = B.fx[i]; f.t += dt;
      if (f.k === 'wave') {
        f.x += f.v * dt;
        g.beginFill(f.col || 0xc9b48a, 0.9); g.drawPolygon([f.x - 30, GY, f.x, GY - f.h, f.x + 30, GY]); g.endFill();
        if (!f.hit && Math.abs(f.x - pc) < 28 && feet > GY - f.h + 6) { f.hit = true; if (now() - (B.lastHit || 0) > 1) { if (damagePlayer(rs, f.dmg || 1, f.x - Math.sign(f.v) * 50, 'melee')) B.lastHit = now(); } }
        if (f.x < f.min || f.x > f.max) B.fx.splice(i, 1);
      } else if (f.k === 'drop') {
        if (f.t < f.warn) { g.beginFill(0x000000, 0.35 + 0.2 * Math.sin(f.t * 20)); g.drawEllipse(f.x, GY, 50, 12); g.endFill(); continue; }
        f.y = (f.y || -200) + (f.vy = (f.vy || 300) + 2400 * dt) * dt;
        g.beginFill(f.col || 0x7a6a50); g.lineStyle(3, 0x2a1a10); g.drawRect(f.x - 30, f.y - 30, 60, 60); g.endFill(); g.lineStyle(0);
        if (!f.hit && Math.abs(f.x - pc) < 50 && f.y > p.getY() && f.y - 60 < feet) { f.hit = true; damagePlayer(rs, f.dmg || 1, f.x, 'arrow'); }
        if (f.y > GY) { burst(rs, f.x, GY - 10, { n: 10, color: [f.col || 0x7a6a50, 0xc9b48a], speed: 220, life: 0.4, grav: 600, size: 6 }); shake(rs, 3, 0.1); B.fx.splice(i, 1); }
      } else if (f.k === 'pillar') {
        if (f.t < f.warn) { g.beginFill(f.col, 0.25 + 0.25 * Math.sin(f.t * 18)); g.drawEllipse(f.x, GY, 60, 14); g.endFill(); continue; }
        const a = Math.max(0, 1 - (f.t - f.warn) / 0.6);
        g.beginFill(f.col, 0.75 * a); g.drawRect(f.x - 40, GY - 640, 80, 640); g.endFill(); g.beginFill(0xffffff, 0.6 * a); g.drawRect(f.x - 12, GY - 640, 24, 640); g.endFill();
        if (!f.hit && f.t - f.warn < 0.25 && Math.abs(f.x - pc) < 50) { f.hit = true; damagePlayer(rs, f.dmg || 1, f.x, 'arrow'); }
        if (a <= 0) B.fx.splice(i, 1);
      } else if (f.k === 'orb') {
        const dx = pc - f.x, dy = (p.getY() + 80) - f.y, d = Math.hypot(dx, dy) || 1;
        f.vx += (dx / d) * 260 * dt; f.vy += (dy / d) * 260 * dt; const sp = Math.hypot(f.vx, f.vy); if (sp > f.max) { f.vx *= f.max / sp; f.vy *= f.max / sp; }
        f.x += f.vx * dt; f.y += f.vy * dt;
        g.beginFill(f.col, 0.35); g.drawCircle(f.x, f.y, 26); g.endFill(); g.beginFill(0xffffff, 0.85); g.drawCircle(f.x, f.y, 10); g.endFill();
        if (Math.abs(f.x - pc) < 40 && Math.abs(f.y - (p.getY() + 90)) < 90) { damagePlayer(rs, 1, f.x, 'arrow'); B.fx.splice(i, 1); continue; }
        if (st.matk && st.matk.t < 0.25) { const dir = p.isFlippedX() ? -1 : 1; if (Math.sign(f.x - pc) === dir && Math.abs(f.x - pc) < playerReach() && Math.abs(f.y - (p.getY() + 90)) < 120) { burst(rs, f.x, f.y, { n: 10, color: [f.col, 0xffffff], speed: 200, life: 0.3, size: 5 }); B.fx.splice(i, 1); continue; } }
        if (f.t > 7) B.fx.splice(i, 1);
      }
    }
  }

  // ================================================================ OS REINOS DOS DEUSES
  const REALM = {
    caminho_deuses: { ch: 'V', title: 'O Caminho dos Deuses', place: 'Caminho dos Deuses' },
    reino_labirinto: { ch: 'VI', title: 'O Labirinto do Minotauro', place: 'Labirinto de Creta', key: 'labirinto', art: 'o Raio de Zeus', portal: 700 },
    reino_hades: { ch: 'VII', title: 'O Reino de Hades', place: 'Submundo', key: 'hades', art: 'o Elmo das Trevas', portal: 1400 },
    reino_poseidon: { ch: 'VIII', title: 'O Poder de Poseidon', place: 'Templo de Poseidon', key: 'poseidon', art: 'o Tridente', portal: 2100 },
    monte_olimpo: { ch: 'IX', title: 'A Guerra do Olimpo', place: 'Monte Olimpo', key: 'olimpo', portal: 2900 },
  };
  Object.keys(REALM).forEach((n) => {
    MEM[n] = Object.assign({ n: REALM[n].ch, realm: true, year: '', portal: 0 }, REALM[n]);
    GAMEPLAY.push(n); PLACE[n] = REALM[n].place; STAGE[n] = 4; ATK_SCENES.push(n);
    SCENE_TRACK[n] = n === 'caminho_deuses' ? 'village' : 'boss';
    const mangled = n.replace(/_/g, '_95');
    if (!gdjs[mangled + 'Code']) gdjs[mangled + 'Code'] = { func: function () {}, idToCallbackMap: new Map(), localVariables: [] };
  });
  BOUNDS.caminho_deuses = [-430, 3300]; BOUNDS.reino_labirinto = [-430, 4800]; BOUNDS.reino_hades = [-430, 5200]; BOUNDS.reino_poseidon = [-430, 5600]; BOUNDS.monte_olimpo = [-430, 2700];
  const realmDone = (k) => !!(AGE.story.realm && AGE.story.realm[k]);
  const artCount = () => ART_KEYS.filter(realmDone).length;
  function finishRealm(rs, key, lines) {
    AGE.story.realm = AGE.story.realm || {}; AGE.story.realm[key] = true;
    addXP(rs, 200); addMoney(100);
    AGE.restoreHubX = REALM['reino_' + key] ? REALM['reino_' + key].portal : 2900;
    cutscene(rs, lines.concat([{ title: 'CAPÍTULO CONCLUÍDO', sub: 'ARTEFATOS: ' + artCount() + ' DE ' + ART_KEYS.length, dur: 2.6 }]), () => {
      saveProgress(rs, 'caminho_deuses', { notify: false }); goScene(rs, 'caminho_deuses', true);
    });
  }
  function platform(rs, x, y, w, h, col) {
    const o = rs.createObject('contato'); if (!o) return null;
    o.setLayer(''); o.setPosition(x, y); o.setWidth(w); o.setHeight(h); o.hide(true);
    const g = new PIXI.Graphics(); g.zIndex = 6; fxLayer(rs).addChild(g);
    if (h >= 500) { // grade de ferro (portões e paredes da arena)
      g.beginFill(0x000000, 0.25); g.drawRect(x - 10, y, w + 20, h); g.endFill();
      g.beginFill(0x3a3a42); for (let bx = x - 6; bx <= x + w; bx += 20) g.drawRect(bx, y, 9, h); g.endFill();
      g.beginFill(0x55555f); for (let yy = y + 40; yy < y + h; yy += 120) g.drawRect(x - 12, yy, w + 24, 12); g.endFill();
      g.beginFill(0x5a4a3a); g.drawRect(x - 30, y - 30, w + 60, 34); g.endFill();
    } else {
      g.lineStyle(4, 0x1a1208); g.beginFill(col || 0x6a5a48); g.drawRect(x, y, w, h); g.endFill(); g.lineStyle(0);
      g.beginFill(0xffffff, 0.12); g.drawRect(x, y, w, 8); g.endFill();
    }
    return { o, g, x, y, w, h };
  }
  function removePlatform(P) { if (!P) return; try { P.o.deleteFromScene(curScene); } catch (e) {} try { P.g.destroy(); } catch (e) {} }
  function realmSky(rs, top, mid, bottom, stars) {
    const layer = fxLayer(rs), bg = new PIXI.Graphics(); bg.zIndex = -100000; layer.addChild(bg);
    const cols = [top, mid, bottom];
    for (let i = 0; i < 12; i++) { const k = i / 11, a = k < 0.5 ? cols[0] : cols[1], b = k < 0.5 ? cols[1] : cols[2], kk = k < 0.5 ? k * 2 : (k - 0.5) * 2; const lerp = (c1, c2) => { const r = ((c1 >> 16) & 255) * (1 - kk) + ((c2 >> 16) & 255) * kk, g = ((c1 >> 8) & 255) * (1 - kk) + ((c2 >> 8) & 255) * kk, bl = (c1 & 255) * (1 - kk) + (c2 & 255) * kk; return (r << 16) | (g << 8) | bl; }; bg.beginFill(lerp(a, b)); bg.drawRect(-3000, -400 + i * 120, 12000, 122); bg.endFill(); }
    if (stars) { bg.beginFill(0xffffff, 0.8); for (let i = 0; i < 160; i++) bg.drawRect(rand(-3000, 9000), rand(-400, 600), 3, 3); bg.endFill(); }
    return bg;
  }
  function realmFloor(rs, x0, x1, col, top) {
    const g = new PIXI.Graphics(); g.zIndex = -20000; fxLayer(rs).addChild(g);
    g.beginFill(col); g.drawRect(x0, GY - 4, x1 - x0, 500); g.endFill();
    g.beginFill(top); g.drawRect(x0, GY - 8, x1 - x0, 14); g.endFill();
    g.beginFill(0x000000, 0.18); for (let x = x0; x < x1; x += 110) g.drawRect(x, GY + 20 + ((x / 110) % 3) * 22, 80, 6); g.endFill();
    return g;
  }
  function realmIntro(rs, chap, extra, cb) {
    const R = REALM[rs.getName()];
    cutscene(rs, [{ wait: 0.3 }, chapterCard(R.ch, R.title)].concat(extra || []), cb);
  }

  // ---------------------------------------------------------------- HUB: o Caminho dos Deuses
  function setupHub(rs) {
    const st = rs.__age, layer = fxLayer(rs); st.enemies = []; st.apples = [];
    realmSky(rs, 0x1a1040, 0x5a3a8a, 0xe8a060, true);
    const m = new PIXI.Graphics(); m.zIndex = -90000; layer.addChild(m);
    m.beginFill(0x3a2a5a); m.drawPolygon([1800, 980, 2600, 300, 2900, 200, 3200, 280, 4200, 980]); m.endFill();
    m.beginFill(0xffffff, 0.85); m.drawPolygon([2700, 260, 2900, 200, 3100, 260, 3000, 300, 2800, 300]); m.endFill();
    m.beginFill(0xffd36a); m.drawRect(2820, 150, 160, 50); m.drawPolygon([2800, 150, 3000, 150, 2900, 110]); m.endFill(); // templo dos deuses no topo
    m.beginFill(0xffffff, 0.22); for (let i = 0; i < 8; i++) m.drawEllipse(rand(-400, 4600), rand(330, 470), rand(160, 300), rand(26, 40)); m.endFill();
    realmFloor(rs, -1000, 5200, 0xd8cfb8, 0xf1ebdc);
    st.hubPortals = ['reino_labirinto', 'reino_artemis', 'reino_hades', 'reino_afrodite', 'reino_poseidon', 'monte_olimpo', ARENA, 'reino_licia'].map((n) => {
      const g = new PIXI.Graphics(); g.zIndex = 4; layer.addChild(g);
      const t = ptext('', 30, 0xffe8a0); t.zIndex = 5; layer.addChild(t);
      return { n, g, t, x: REALM[n].portal };
    });
    st.atena = makePerson(rs, 120, 0xfff0c0, 5.8, 'ATENA'); if (st.atena) st.atena.s.y = GY;
    const p = player(rs);
    if (p) p.setX(typeof AGE.restoreHubX === 'number' ? AGE.restoreHubX - 60 : -200); AGE.restoreHubX = null;
    const S = AGE.story;
    if (S.hubIntro && !S.hubIntro2) {
      S.hubIntro2 = true;
      cutscene(rs, [{ wait: 0.4 }, { say: 'ATENA: "Notícias ruins: Ares também enganou ÁRTEMIS e AFRODITE. Dois portais novos se abriram."', dur: 4.4 }, { say: 'ATENA: "Agora são cinco artefatos para abrir o Olimpo. E resolva meu enigma: ele dá um poder!"', dur: 4 }]);
    }
    if (!S.hubIntro) {
      S.hubIntro = true; S.hubIntro2 = true;
      realmIntro(rs, 'V', [
        { say: 'Mas a vitória no templo não foi o fim. Ares fugiu para o Monte Olimpo...', dur: 3.6 },
        { say: 'ATENA: "' + HERO + ', Ares quer começar uma guerra entre os próprios deuses. Se ele vencer, a Grécia inteira vai queimar."', dur: 4.6 },
        { say: 'ATENA: "Para enfrentá-lo no Olimpo, você precisa de cinco artefatos divinos."', dur: 3.6 },
        { say: 'ATENA: "O Raio de Zeus, no Labirinto do Minotauro. O Arco de Ártemis, no bosque sagrado. O Elmo das Trevas, com Hades."', dur: 5 },
        { say: 'ATENA: "O Cinto de Afrodite, no jardim dela. E o Tridente de Poseidon, no mar. Ares enganou todos eles."', dur: 4.6 },
        { say: 'ATENA: "Cada reino é mais perigoso que o anterior. Fique mais forte, junte dracmas e volte quando precisar."', dur: 4.2 },
      ], () => toast('Entre nos portais. Dica: suba de nível e compre equipamentos antes dos chefes!', 3.6));
    } else if (artCount() >= ART_KEYS.length && !S.realm.olimpoOpen) {
      S.realm.olimpoOpen = true;
      cutscene(rs, [{ wait: 0.5 }, { say: 'ATENA: "Todos os artefatos! O caminho para o Olimpo está aberto. Ares espera por você."', dur: 4 }, { cam: 2900, dur: 1.4 }, { fn: () => { SFX.fanfare(); shake(rs, 5, 0.6); } }, { cam: 'player', dur: 1 }]);
    }
  }
  function updateHub(rs, dt, input) {
    const st = rs.__age, p = player(rs); if (!p) return;
    const t = now(), y = GY;
    if (st.atena) { stepPerson(st.atena, dt, cx(p)); upgradeHubAtena(rs); }
    st.hubPortals.forEach((o) => {
      const R = REALM[o.n], done = realmDone(R.key), locked = o.n === 'monte_olimpo' && artCount() < ART_KEYS.length, g = o.g; g.clear();
      const c1 = locked ? 0x4a4a5a : done ? 0x7fd06a : o.n === 'monte_olimpo' ? 0xffd36a : o.n === ARENA ? 0xff7a2a : 0xc04aff, c2 = locked ? 0x8a8a9a : done ? 0xd8ffc8 : 0xfff0d0;
      g.beginFill(c1, 0.35 + 0.1 * Math.sin(t * 3)); g.drawEllipse(0, 0, 120, 190); g.endFill();
      g.beginFill(c2, locked ? 0.25 : 0.55); g.drawEllipse(0, 0, 80 + Math.sin(t * 4) * 6, 150); g.endFill();
      g.x = o.x; g.y = y - 200; o.t.x = o.x; o.t.y = y - 400;
      o.t.text = R.title.toUpperCase() + (o.n === ARENA ? '\nRECORDE: ' + (E().arenaBest || 0) + '/10' : locked ? '\n(' + artCount() + '/' + ART_KEYS.length + ' ARTEFATOS)' : done ? '  ✔' : '');
      if (!locked && Math.random() < 0.12) burst(rs, o.x + rand(-80, 80), y - rand(60, 340), { n: 1, color: [c2, 0xffffff], speed: 30, life: 0.8, grav: -60, size: 5 });
    });
    memHud('ARTEFATOS: ' + artCount() + '/' + ART_KEYS.length + '  •  NÍVEL ' + E().lv);
    if (st.cut || st.dlg || st.quiz || st.dead) return;
    const pc = cx(p);
    if (st.atena && Math.abs(st.atena.s.x - pc) < 130) {
      st.extraPrompt = 'Falar com Atena';
      if (input.wasKeyJustPressed(69)) { input.clearAllPressedKeys(); talkAtena(rs); }
      return;
    }
    const near = st.hubPortals.find((o) => Math.abs(pc - o.x) < 150);
    if (near) {
      const locked = near.n === 'monte_olimpo' && artCount() < ART_KEYS.length;
      st.extraPrompt = locked ? 'Olimpo (precisa dos 3 artefatos)' : (realmDone(REALM[near.n].key) ? 'Voltar: ' : 'Entrar: ') + REALM[near.n].title;
      if (input.wasKeyJustPressed(69)) {
        input.clearAllPressedKeys();
        if (locked) { SFX.deny(); toast('ATENA: "Traga todos os artefatos primeiro (' + artCount() + '/' + ART_KEYS.length + ')."', 2.6); return; }
        saveProgress(rs, 'caminho_deuses', { notify: false }); goScene(rs, near.n, true);
      }
    }
  }
  const A_SAY = (text) => ({ who: 'npc', name: 'Atena, deusa da sabedoria', img: OWL_SVG, text });
  function talkAtena(rs) {
    const q = E().q;
    if (q.enigma === 'feito') return startDialogue(rs, [A_SAY(artCount() >= ART_KEYS.length ? 'O Olimpo espera. Lembre: coragem com sabedoria.' : 'Faltam ' + (ART_KEYS.length - artCount()) + ' artefato(s). Use o que aprendeu em Atenas.')]);
    startDialogue(rs, [A_SAY('Antes de seguir, um enigma. A sabedoria também é uma arma.')], () => {
      askChoice(rs, { title: 'O ENIGMA DE ATENA', sub: 'PRIMEIRA PERGUNTA', q: 'Nasci da cabeça do meu pai, já vestida de armadura. Dei uma oliveira a uma cidade. Quem sou eu?', opts: ['Ártemis', 'Atena', 'Afrodite'] }, (k) => {
        if (k !== 1) { SFX.deny(); return startDialogue(rs, [A_SAY('Não... pense em quem está falando com você!')]); }
        askChoice(rs, { title: 'O ENIGMA DE ATENA', sub: 'SEGUNDA PERGUNTA', q: 'Sou feita de cacos de cerâmica. Com um nome escrito em mim, um político pode ser afastado de Atenas por dez anos. O que sou?', opts: ['Um óstraco', 'Uma ânfora', 'Uma dracma'] }, (k2) => {
          if (k2 !== 0) { SFX.deny(); return startDialogue(rs, [A_SAY('Quase! Lembre da Assembleia na Pnyx...')]); }
          q.enigma = 'feito'; E().pts++; SFX.fanfare(); addXP(rs, 40);
          E().pow = E().pow || {}; E().pow.atena = 1; startDialogue(rs, [A_SAY('Sábio como uma coruja! Receba minha bênção: um ponto de atributo extra e o ESCUDO DE ATENA.'), A_SAY('Aperte R (ou o botão PODER) e nada vai ferir você por 4 segundos.')]);
          saveProgress(rs, 'caminho_deuses', { notify: false });
        });
      });
    });
  }

  // ---------------------------------------------------------------- CAPÍTULO VII — O LABIRINTO DO MINOTAURO
  const LAB = { spikes: [900, 2700], pend: [1850], arenaL: 3700, arenaR: 4750 };
  function setupLabirinto(rs) {
    const st = rs.__age, layer = fxLayer(rs); st.enemies = []; st.apples = [];
    realmSky(rs, 0x1a120a, 0x2a1e12, 0x3a2a18, false);
    const w = new PIXI.Graphics(); w.zIndex = -90000; layer.addChild(w);
    for (let y = 300; y < 980; y += 60) for (let x = -800 + ((y / 60) % 2) * 60; x < 6800; x += 120) { w.beginFill(((x + y) / 60) % 3 ? 0x4a3a28 : 0x54422e); w.drawRect(x, y, 116, 56); w.endFill(); }
    w.beginFill(0x000000, 0.25); w.drawRect(-800, 300, 7600, 60); w.endFill();
    st.torches = []; for (let x = -200; x < 6400; x += 520) st.torches.push(x);
    st.torchG = new PIXI.Graphics(); st.torchG.zIndex = -80000; layer.addChild(st.torchG);
    realmFloor(rs, -1000, 7000, 0x3a2a18, 0x6a5238);
    st.trapG = new PIXI.Graphics(); st.trapG.zIndex = 5; layer.addChild(st.trapG);
    st.fxG = new PIXI.Graphics(); st.fxG.zIndex = 12; layer.addChild(st.fxG);
    st.lab = { gates: [], levers: [], spawned: {}, phase: 'explore' };
    // plataformas com alavancas e portões
    [{ lx: 1350, gx: 1600 }, { lx: 3150, gx: 3400 }].forEach((d, i) => {
      const gate = platform(rs, d.gx, 380, 70, 600, 0x5a4a3a);
      const lg = new PIXI.Graphics(); lg.zIndex = 7; layer.addChild(lg);
      st.lab.gates.push(gate); st.lab.levers.push({ x: d.lx, y: GY, g: lg, on: false, i });
    });
    const p = player(rs); if (p) p.setX(-250);
    st.ariadne = makePerson(rs, -120, 0xffd0e0, 5.4, 'ARIADNE'); if (st.ariadne) st.ariadne.s.y = GY;
    realmIntro(rs, 'VI', [
      { say: 'Creta. Embaixo do palácio do rei Minos, o arquiteto Dédalo construiu um labirinto sem saída.', dur: 4 },
      { say: 'Lá vive o Minotauro: metade homem, metade touro. E Ares escondeu ali o Raio de Zeus.', dur: 4 },
      { say: 'ARIADNE: "Tome este fio de ouro, como fiz com Teseu. Ele mostra o caminho. Mas cuidado com as armadilhas!"', dur: 4.4 },
      { say: 'ARIADNE: "Cada portão tem uma alavanca na frente. Chegue nela e aperte E / OK."', dur: 3.6 },
    ], () => toast('Siga o fio dourado. Quando as lanças ficarem LARANJA, espere ou pule!', 3.2));
  }
  function updateLabirinto(rs, dt, input) {
    const st = rs.__age, L = st.lab, p = player(rs); if (!L || !p) return;
    const t = now(), pc = cx(p), pf = p.getBehavior('PlatformerObject'), feet = feetY(rs, p, pf);
    if (st.ariadne) stepPerson(st.ariadne, dt, pc);
    const tg = st.torchG; tg.clear();
    st.torches.forEach((x) => { tg.beginFill(0x3a2a14); tg.drawRect(x - 6, 560, 12, 60); tg.endFill(); const f = 1 + Math.sin(t * 14 + x) * 0.2; tg.beginFill(0xff7a1a); tg.drawEllipse(x, 548, 12 * f, 20 * f); tg.endFill(); tg.beginFill(0xffd36a); tg.drawEllipse(x, 552, 6 * f, 10 * f); tg.endFill(); tg.beginFill(0xffa040, 0.08); tg.drawCircle(x, 560, 160); tg.endFill(); });
    // fio de Ariadne até o próximo objetivo
    const g = st.trapG; g.clear();
    const goal = !L.levers[0].on ? L.levers[0].x : !L.levers[1].on ? L.levers[1].x : LAB.arenaL + 300;
    g.beginFill(0xffd36a, 0.85); for (let x = Math.min(pc, goal); x < Math.max(pc, goal); x += 40) g.drawRect(x, GY - 14 + Math.sin(x * 0.05 + t * 3) * 3, 22, 4); g.endFill();
    // lanças do chão (sobem e descem)
    LAB.spikes.forEach((sx, i) => {
      const cyc = (t * 0.45 + i * 0.37) % 1, up = cyc > 0.72, warn = cyc > 0.5 && !up, cycN = Math.floor(t * 0.45 + i * 0.37);
      g.beginFill(0x1a1208); g.drawRect(sx - 90, GY - 6, 180, 10); g.endFill();
      const hgt = up ? 70 : warn ? 14 : 4;
      g.beginFill(warn ? 0xff8a4a : 0xc8c0b0); for (let x = sx - 84; x < sx + 84; x += 24) g.drawPolygon([x, GY - 2, x + 12, GY - 2 - hgt, x + 24, GY - 2]); g.endFill();
      if (warn) { g.beginFill(0xff8a4a, 0.25 + 0.2 * Math.sin(t * 20)); g.drawRect(sx - 90, GY - 90, 180, 84); g.endFill(); }
      if (up && L.spikeHit !== cycN + ':' + i && Math.abs(pc - sx) < 90 && feet > GY - 50) { L.spikeHit = cycN + ':' + i; damagePlayer(rs, 1, sx, 'arrow'); }
    });
    // machados pendulares
    LAB.pend.forEach((px, i) => {
      const a = Math.sin(t * 1.2 + i * 1.3) * 1.0, len = 520, ax = px + Math.sin(a) * len, ay = 340 + Math.cos(a) * len;
      g.beginFill(0x000000, 0.3); g.drawEllipse(ax, GY - 2, 60, 10); g.endFill();
      g.lineStyle(8, 0x3a2a14); g.moveTo(px, 340); g.lineTo(ax, ay); g.lineStyle(0);
      g.beginFill(0x9a9aa8); g.lineStyle(3, 0x2a2a30); g.drawPolygon([ax - 70, ay - 20, ax + 70, ay - 20, ax + 50, ay + 40, ax - 50, ay + 40]); g.endFill(); g.lineStyle(0);
      if (Math.abs(ax - pc) < 55 && ay + 40 > p.getY() + 60 && ay - 20 < feet && now() - (L.axeHit || 0) > 1.5) { if (damagePlayer(rs, 1, ax - Math.sign(Math.cos(a)) * 30, 'melee')) L.axeHit = now(); }
    });
    // alavancas
    L.levers.forEach((lv) => {
      const lg = lv.g; lg.clear(); lg.beginFill(0x3a3a40); lg.drawRect(lv.x - 20, lv.y - 16, 40, 16); lg.endFill();
      lg.lineStyle(8, 0x8a6a3e); lg.moveTo(lv.x, lv.y - 12); lg.lineTo(lv.x + (lv.on ? 34 : -34), lv.y - 70); lg.lineStyle(0);
      lg.beginFill(lv.on ? 0x7fd06a : 0xd04040); lg.drawCircle(lv.x + (lv.on ? 34 : -34), lv.y - 74, 12); lg.endFill();
      if (!lv.on && !st.cut && !st.dlg && Math.abs(pc - lv.x) < 90 && feet < lv.y + 10) {
        st.extraPrompt = 'Puxar a alavanca';
        if (input.wasKeyJustPressed(69)) { input.clearAllPressedKeys(); lv.on = true; SFX.door(); shake(rs, 5, 0.4); removePlatform(L.gates[lv.i]); toast('Um portão de pedra se abriu!', 2); }
      }
    });
    // guardas do labirinto
    [[400, 2], [2200, 2]].forEach(([x, n], i) => { if (!L.spawned[i] && pc > x) { L.spawned[i] = 1; for (let k = 0; k < n + (AGE.flags.diff === 'dificil' ? 1 : 0); k++) spawnFoe(rs, k % 2 ? 'inimigo2' : 'inimigo', pc + 700 + k * 150, { tint: '190;150;110' }); toast('Guardas do labirinto!', 1.6); } });
    if (L.phase === 'explore') {
      memHud('LABIRINTO  •  PORTÕES ABERTOS: ' + L.levers.filter((l) => l.on).length + '/2');
      if (pc > LAB.arenaL + 120 && L.levers[1].on) startMinotaur(rs);
    } else if (L.phase === 'boss') updateMinotaur(rs, dt);
  }
  function startMinotaur(rs) {
    const st = rs.__age, L = st.lab; L.phase = 'boss';
    try { const hb = player(rs).getBehavior('Health'); hb.SetHealth(hb.MaxHealth(null), null); } catch (e) {}
    toast('Ariadne jogou um saco de figos: vida cheia!', 2); SFX.heal();
    st.arenaWall = platform(rs, LAB.arenaL - 80, 380, 60, 600, 0x5a4a3a);
    PLAYER_BOUNDS.reino_labirinto = [LAB.arenaL - 20, LAB.arenaR - 60];
    const B = makeBoss(rs, { name: 'O MINOTAURO', x: LAB.arenaR - 200, w: 190, h: 280, hp: { facil: 14, normal: 20, dificil: 28 }, face: -1 });
    B.onDie = (rs2) => {
      PLAYER_BOUNDS.reino_labirinto = null;
      E().gear.zeus = 1; E().weapon = 'zeus';
      finishRealm(rs2, 'labirinto', [{ wait: 0.8 }, { fn: () => SFX.fanfare() }, { title: 'O MINOTAURO CAIU!', sub: 'VOCÊ ENCONTROU O RAIO DE ZEUS', dur: 3 },
        { say: 'O Raio de Zeus se funde à sua arma: agora ela é a ESPADA DE ZEUS, com dano elétrico!', dur: 4 },
        { say: 'No mito, foi o herói Teseu que venceu o Minotauro, guiado pelo fio de Ariadne.', dur: 3.8 }]);
    };
    B.onBlocked = (rs2, b) => { if (b.state === 'charge') { b.state = 'stun'; b.st = 2; toast('O Minotauro bateu no escudo e ficou tonto! ATAQUE!', 2); SFX.bigHit(); shake(rs2, 8, 0.3); } };
    cutscene(rs, [{ cam: LAB.arenaR - 300, dur: 1.2 }, { fn: () => { SFX.roar(); shake(rs, 10, 1); } }, { say: 'O MINOTAURO: "MUUUURRRR! Ninguém sai do meu labirinto!"', dur: 2.8 },
      { say: 'Dica: quando aparecer o "!", ele vai investir. PULE por cima ou segure o ESCUDO. Depois de bater na parede ele fica TONTO: ataque!', dur: 5 }, { cam: 'player', dur: 0.8 }], () => { B.active = true; B.state = 'walk'; B.st = 1.2; });
  }
  function drawMinotaur(g, B, t) {
    g.clear(); const hurt = B.hurtT > 0, sk = hurt ? 0xffffff : 0x6a3a1c, sk2 = hurt ? 0xffe0e0 : 0x8a4a24;
    const charge = B.state === 'charge' || B.state === 'windup', b = Math.sin(t * 6) * 4;
    g.beginFill(0x3a2210); g.drawRect(-80, -150, 54, 150); g.drawRect(26, -150, 54, 150); g.endFill();
    g.beginFill(0x1a1008); g.drawRect(-86, -22, 66, 22); g.drawRect(20, -22, 66, 22); g.endFill();
    g.beginFill(0x8a1a1a); g.drawPolygon([-92, -200, 92, -200, 74, -126, -74, -126]); g.endFill();
    g.beginFill(0xc8962e); g.drawRect(-92, -206, 184, 12); g.endFill();
    g.beginFill(sk); g.drawRoundedRect(-110, -320 + b, 220, 130, 40); g.endFill();
    g.beginFill(sk2); g.drawEllipse(-44, -270 + b, 40, 30); g.drawEllipse(44, -270 + b, 40, 30); g.endFill();
    // braços e machado duplo (lábris)
    const sw = B.state === 'slam' ? -1.4 + Math.min(1, B.anim || 0) * 2.4 : Math.sin(t * 2) * 0.15;
    g.beginFill(sk); g.drawRect(-150, -310 + b, 48, 120); g.drawRect(102, -310 + b, 48, 120); g.endFill();
    const hx = 126, hy = -200 + b, ex = hx + Math.cos(-1.2 + sw) * 150, ey = hy + Math.sin(-1.2 + sw) * 150;
    g.lineStyle(10, 0x4a2e14); g.moveTo(hx, hy); g.lineTo(ex, ey); g.lineStyle(0);
    g.beginFill(0xb0b0bc); g.lineStyle(3, 0x2a2a30); g.drawPolygon([ex - 50, ey - 40, ex, ey - 6, ex + 50, ey - 40, ex + 50, ey + 40, ex, ey + 6, ex - 50, ey + 40]); g.endFill(); g.lineStyle(0);
    // cabeça de touro
    const hy2 = charge ? -250 : -360 + b, hx2 = charge ? 70 : 0;
    g.beginFill(sk2); g.drawRoundedRect(hx2 - 60, hy2 - 20, 120, 110, 30); g.endFill();
    g.beginFill(0x3a2210); g.drawRoundedRect(hx2 - 40, hy2 + 50, 80, 46, 18); g.endFill();
    g.beginFill(0x000000); g.drawCircle(hx2 - 16, hy2 + 70, 6); g.drawCircle(hx2 + 16, hy2 + 70, 6); g.endFill();
    g.lineStyle(5, 0xc8962e); g.drawCircle(hx2, hy2 + 88, 12); g.lineStyle(0);
    g.beginFill(B.state === 'windup' ? 0xffff60 : 0xff3a2a); g.drawCircle(hx2 - 26, hy2 + 20, 9); g.drawCircle(hx2 + 26, hy2 + 20, 9); g.endFill();
    g.beginFill(0xf0e6cc); g.drawPolygon([hx2 - 56, hy2, hx2 - 120, hy2 - 30, hx2 - 130, hy2 - 80, hx2 - 96, hy2 - 30, hx2 - 50, hy2 - 20]); g.drawPolygon([hx2 + 56, hy2, hx2 + 120, hy2 - 30, hx2 + 130, hy2 - 80, hx2 + 96, hy2 - 30, hx2 + 50, hy2 - 20]); g.endFill();
    if (B.state === 'stun') { g.beginFill(0xffd36a); for (let k = 0; k < 3; k++) { const a = t * 5 + k * 2.1; g.drawStar ? g.drawStar(hx2 + Math.cos(a) * 60, hy2 - 50 + Math.sin(a) * 14, 5, 12, 6) : g.drawCircle(hx2 + Math.cos(a) * 60, hy2 - 50, 8); } g.endFill(); }
    if (B.state === 'windup') { g.beginFill(0xffd36a); g.lineStyle(4, 0x2a1a10); g.drawRect(-14, -470, 28, 60); g.drawRect(-14, -400, 28, 24); g.endFill(); g.lineStyle(0); }
    g.scale.set(-B.face * 0.85, 0.85); g.x = B.x; g.y = B.y;
  }
  function updateMinotaur(rs, dt) {
    const st = rs.__age, B = st.boss2, p = player(rs); if (!B || !p) return;
    const t = now(), pc = cx(p); B.t += dt; B.hurtT -= dt; B.inv -= dt;
    bossFx(rs, B, dt);
    if (B.dead) { B.g.alpha = Math.max(0, B.g.alpha - dt * 0.6); B.g.y += dt * 40; return; }
    drawMinotaur(B.g, B, t);
    if (!B.active) return;
    B.st -= dt;
    const L = LAB.arenaL + 40, R = LAB.arenaR - 40, rage = B.hp < B.hpMax / 2;
    if (B.state === 'walk') {
      memHud('ATAQUE quando ele estiver tonto!'); B.face = pc < B.x ? -1 : 1;
      if (Math.abs(pc - B.x) > 170) B.x = clamp(B.x + B.face * 90 * dt, L + 100, R - 100); else { B.st -= dt * 2; B.x = clamp(B.x - B.face * 70 * dt, L + 100, R - 100); }
      if (Math.abs(pc - B.x) < 80 && now() - (B.lastHit || 0) > 1) { bossHitPlayer(rs, B, { min: [B.x - 60, GY - 220], max: [B.x + 60, GY] }, 1); if (now() - (B.lastHit || 0) < 0.1) { B.state = 'stun'; B.st = 0.6; B.backoff = true; } }
      if (B.st <= 0) { const r = Math.random(); if (r < 0.55) { B.state = 'windup'; B.st = 1.4; SFX.roar(); memHud('ELE VAI INVESTIR! PULE ou use o ESCUDO', true); } else if (r < 0.8) { B.state = 'leap'; B.st = 1.1; B.from = B.x; B.to = clamp(pc, L + 120, R - 120); } else { B.state = 'rocks'; B.st = 1.6; } }
    } else if (B.state === 'windup') {
      B.face = pc < B.x ? -1 : 1; if (Math.random() < 0.3) burst(rs, B.x - B.face * 60, GY - 6, { n: 2, color: [0xc9b48a], speed: 120, life: 0.3, angle: -Math.PI / 2, spread: 1, grav: 400, size: 5 });
      if (B.st <= 0) { B.state = 'charge'; B.st = 2.4; }
    } else if (B.state === 'charge') {
      B.x += B.face * (rage ? 560 : 460) * dt;
      if (Math.abs(B.x - pc) < 90 && feetY(rs, p, p.getBehavior('PlatformerObject')) > GY - 70) bossHitPlayer(rs, B, { min: [B.x - 90, -9999], max: [B.x + 90, 9999] }, AGE.flags.diff === 'dificil' ? 2 : 1);
      if (B.x < L + 110 || B.x > R - 110) { B.x = clamp(B.x, L + 110, R - 110); B.state = 'stun'; B.st = 2.4; toast('Ele bateu na parede e ficou TONTO! Ataque!', 1.6); SFX.bigHit(); shake(rs, 10, 0.4); if (rage) for (let k = 0; k < 2; k++) B.fx.push({ k: 'drop', x: rand(L + 60, R - 60), t: 0, warn: 0.9 + k * 0.3 }); }
    } else if (B.state === 'leap') {
      const k = 1 - Math.max(0, B.st) / 0.9; B.x = B.from + (B.to - B.from) * k; B.y = GY - Math.sin(k * Math.PI) * 300; B.anim = k;
      if (B.st <= 0) { B.y = GY; B.state = 'slam'; B.st = 0.6; SFX.bigHit(); shake(rs, 10, 0.4); B.fx.push({ k: 'wave', x: B.x - 60, v: -420, h: 36, t: 0, min: L, max: R, dmg: 1 }, { k: 'wave', x: B.x + 60, v: 420, h: 36, t: 0, min: L, max: R, dmg: 1 }); bossHitPlayer(rs, B, { min: [B.x - 110, GY - 200], max: [B.x + 110, GY] }, 1); }
    } else if (B.state === 'slam') { B.anim = 1; if (B.st <= 0) { B.state = 'stun'; B.st = 1.2; } }
    else if (B.state === 'rocks') {
      if (!B.rocked) { B.rocked = true; SFX.roar(); shake(rs, 8, 0.6); for (let k = 0; k < (rage ? 4 : 3); k++) B.fx.push({ k: 'drop', x: k === 0 ? pc : rand(L + 60, R - 60), t: 0, warn: 0.7 + k * 0.25 }); }
      if (B.st <= 0) { B.rocked = false; B.state = 'walk'; B.st = 1.2; }
    } else if (B.state === 'stun') { if (B.backoff) { B.x = clamp(B.x - B.face * 260 * dt, L + 100, R - 100); } else memHud('TONTO! ATAQUE AGORA!'); if (B.st <= 0) { B.backoff = false; B.state = 'walk'; B.st = 1.2; } }
  }

  // ---------------------------------------------------------------- CAPÍTULO VIII — O REINO DE HADES
  const HAD = { arenaL: 3900, arenaR: 5100 };
  function setupHades(rs) {
    const st = rs.__age, layer = fxLayer(rs); st.enemies = []; st.apples = [];
    realmSky(rs, 0x05030a, 0x1a0a2a, 0x2a1040, true);
    const r = new PIXI.Graphics(); r.zIndex = -90000; layer.addChild(r);
    r.beginFill(0x120818); r.drawPolygon([-1000, 980, -600, 420, -200, 600, 300, 380, 900, 560, 1500, 360, 2200, 600, 2800, 400, 3500, 620, 4200, 380, 5000, 560, 6000, 400, 6000, 980]); r.endFill();
    st.styx = new PIXI.Graphics(); st.styx.zIndex = -85000; layer.addChild(st.styx);
    realmFloor(rs, -1000, 6000, 0x1a1420, 0x3a2a4a);
    st.fxG = new PIXI.Graphics(); st.fxG.zIndex = 12; layer.addChild(st.fxG);
    st.flames = []; for (let x = -300; x < 5200; x += 420) st.flames.push(x);
    st.flameG = new PIXI.Graphics(); st.flameG.zIndex = 4; layer.addChild(st.flameG);
    st.had = { phase: 'explore', spawned: {}, wisps: [], wT: 3 };
    st.caronte = makePerson(rs, 150, 0x8a8a9a, 6, 'CARONTE'); if (st.caronte) st.caronte.s.y = GY;
    const p = player(rs); if (p) p.setX(-250);
    realmIntro(rs, 'VII', [
      { say: 'O Submundo: o reino dos mortos, onde governa Hades, irmão de Zeus e de Poseidon.', dur: 4 },
      { say: 'CARONTE: "Para atravessar o rio Estige, os gregos punham uma moeda, o óbolo, na boca dos mortos..."', dur: 4.4 },
      { say: 'CARONTE: "' + (E().money >= 2 ? 'Duas dracmas e eu levo você. Obrigado!' : 'Você não tem moedas? Hmm... passe, herói. Só desta vez.') + '"', dur: 3.4, fn: () => addMoney(-2) },
      { say: 'Hades se aliou a Ares. Esqueletos e almas perdidas guardam o caminho até o trono.', dur: 3.8 },
    ], () => toast('Cuidado com as almas que voam até você: acerte com a lança ou com flechas!', 3));
  }
  function updateHades(rs, dt, input) {
    const st = rs.__age, H = st.had, p = player(rs); if (!H || !p) return;
    const t = now(), pc = cx(p);
    if (st.caronte) stepPerson(st.caronte, dt, pc);
    const s = st.styx; s.clear(); s.beginFill(0x2a4a6a, 0.6); s.drawRect(-1000, 900, 7000, 60); s.endFill(); s.beginFill(0x5a8ab0, 0.5); for (let x = -1000; x < 6000; x += 140) s.drawRect(x + ((t * 40) % 140), 910 + Math.sin(t + x) * 4, 70, 4); s.endFill();
    const fg = st.flameG; fg.clear();
    st.flames.forEach((x) => { fg.beginFill(0x3a2a4a); fg.drawRect(x - 14, 880, 28, 97); fg.endFill(); const f = 1 + Math.sin(t * 12 + x) * 0.2; fg.beginFill(0x4ab0ff, 0.9); fg.drawEllipse(x, 860, 16 * f, 30 * f); fg.endFill(); fg.beginFill(0xd0f0ff); fg.drawEllipse(x, 866, 7 * f, 14 * f); fg.endFill(); if (!st.bdHid) { fg.beginFill(0x4ab0ff, 0.07); fg.drawCircle(x, 860, 180); fg.endFill(); } });
    // almas penadas
    if (H.phase === 'explore' && !st.cut) {
      H.wT -= dt; if (H.wT <= 0) { H.wT = rand(2.5, 4.5) * D().wind; H.wisps.push({ x: pc + rand(500, 800) * (Math.random() < 0.7 ? 1 : -1), y: rand(500, 700), vx: 0, vy: 0, t: 0 }); }
    }
    const g = st.fxG;
    if (H.phase !== 'boss') g.clear();
    for (let i = H.wisps.length - 1; i >= 0; i--) {
      const w = H.wisps[i]; w.t += dt; const dx = pc - w.x, dy = p.getY() + 80 - w.y, d = Math.hypot(dx, dy) || 1;
      w.vx += dx / d * 200 * dt; w.vy += dy / d * 200 * dt; const sp = Math.hypot(w.vx, w.vy); if (sp > 210) { w.vx *= 210 / sp; w.vy *= 210 / sp; }
      w.x += w.vx * dt; w.y += w.vy * dt + Math.sin(t * 5 + i) * 0.6;
      g.beginFill(0xbfe8ff, 0.35); g.drawCircle(w.x, w.y, 30); g.endFill(); g.beginFill(0xffffff, 0.8); g.drawCircle(w.x, w.y, 14); g.endFill(); g.beginFill(0x000000); g.drawRect(w.x - 7, w.y - 4, 4, 4); g.drawRect(w.x + 3, w.y - 4, 4, 4); g.endFill();
      let dead = false;
      if (st.matk && st.matk.t < 0.25) { const dir = p.isFlippedX() ? -1 : 1; if (Math.sign(w.x - pc) === dir && Math.abs(w.x - pc) < playerReach() && Math.abs(w.y - (p.getY() + 90)) < 130) dead = true; }
      (st.arrows || []).forEach((a) => { if (Math.abs(a.s.x - w.x) < 40 && Math.abs(a.s.y - w.y) < 40) dead = true; });
      if (dead) { burst(rs, w.x, w.y, { n: 12, color: [0xbfe8ff, 0xffffff], speed: 200, life: 0.4, size: 5 }); SFX.enemyDie(); H.wisps.splice(i, 1); addXP(rs, 4); continue; }
      if (Math.abs(dx) < 40 && Math.abs(dy) < 80) { damagePlayer(rs, 1, w.x, 'arrow'); H.wisps.splice(i, 1); continue; }
      if (w.t > 12) H.wisps.splice(i, 1);
    }
    [[900, 3], [2000, 3], [3550, 3]].forEach(([x, n], i) => { if (!H.spawned[i] && pc > x) { H.spawned[i] = 1; for (let k = 0; k < n + Math.max(0, D().hp - 1); k++) spawnFoe(rs, k % 2 ? 'inimigo2' : 'inimigo', pc + 650 + k * 140, { tint: '225;225;205', hp: 3 }); toast('Esqueletos se levantam do chão!', 1.6); } });
    if (H.phase === 'explore') { memHud('SUBMUNDO  •  ATÉ O TRONO DE HADES ▶'); if (pc > HAD.arenaL + 150) startHadesBoss2(rs); }
    else if (H.phase === 'boss') { memHud(''); updateHadesBoss2(rs, dt); }
  }
  function startHadesBoss(rs) {
    const st = rs.__age; st.had.phase = 'boss'; st.had.wisps = [];
    st.arenaWall = platform(rs, HAD.arenaL - 80, 380, 60, 600, 0x2a2238);
    PLAYER_BOUNDS.reino_hades = [HAD.arenaL - 20, HAD.arenaR - 60];
    const B = makeBoss(rs, { name: 'HADES, SENHOR DOS MORTOS', x: HAD.arenaR - 260, w: 200, h: 380, hp: { facil: 28, normal: 40, dificil: 52 }, face: -1, float: 120 });
    B.box = () => ({ min: [B.x - 100, B.y - B.float - 380], max: [B.x + 100, B.y - B.float] });
    B.onDie = (rs2) => { PLAYER_BOUNDS.reino_hades = null; finishRealm(rs2, 'hades', [{ wait: 0.8 }, { fn: () => SFX.fanfare() }, { title: 'HADES FOI VENCIDO!', sub: 'VOCÊ GANHOU O ELMO DAS TREVAS', dur: 3 },
      { say: 'HADES: "Está bem, mortal... leve o elmo. Ares prometeu coisas que não podia cumprir."', dur: 4 },
      { say: 'O Elmo das Trevas protege você: +2 corações dourados para sempre!', dur: 3.4 },
      { say: 'No mito, Hades não era um deus do mal: ele só governava o mundo dos mortos, com justiça.', dur: 4 }]); };
    cutscene(rs, [{ cam: HAD.arenaR - 300, dur: 1.2 }, { fn: () => { SFX.roar(); shake(rs, 6, 0.8); } }, { say: 'HADES: "Um vivo no meu reino? Ares disse que você viria. Fique... para sempre!"', dur: 3.6 },
      { say: 'Dica: destrua as esferas sombrias com a lança. Quando Hades descer ao chão, ataque!', dur: 3.6 }, { cam: 'player', dur: 0.8 }], () => { B.active = true; B.state = 'float'; B.st = 1.5; });
  }
  function drawHades(g, B, t) {
    g.clear(); const hurt = B.hurtT > 0, y0 = -B.float;
    g.beginFill(hurt ? 0xffffff : 0x1a1028); g.drawPolygon([-110, y0, 110, y0, 70, y0 - 300, -70, y0 - 300]); g.endFill();
    g.beginFill(0x2a1a40); g.drawPolygon([-60, y0 - 40, 60, y0 - 40, 40, y0 - 280, -40, y0 - 280]); g.endFill();
    g.beginFill(0xc8962e); g.drawRect(-70, y0 - 300, 140, 12); g.endFill();
    g.beginFill(hurt ? 0xffe0e0 : 0xb8c0c8); g.drawRoundedRect(-44, y0 - 380, 88, 84, 20); g.endFill();
    g.beginFill(0x4ab0ff); g.drawRect(-26, y0 - 350, 14, 8); g.drawRect(12, y0 - 350, 14, 8); g.endFill();
    for (let k = -3; k <= 3; k++) { const f = 1 + Math.sin(t * 10 + k) * 0.3; g.beginFill(0x4ab0ff, 0.8); g.drawEllipse(k * 16, y0 - 390 - 20 * f, 10, 26 * f); g.endFill(); }
    g.beginFill(0x3a3a48); g.drawPolygon([-40, y0 - 378, -30, y0 - 410, -15, y0 - 378, 0, y0 - 416, 15, y0 - 378, 30, y0 - 410, 40, y0 - 378]); g.endFill();
    g.lineStyle(8, 0x2a2a30); g.moveTo(120, y0 - 20); g.lineTo(120, y0 - 360); g.lineStyle(5, 0x8a8a9a); g.moveTo(104, y0 - 360); g.lineTo(104, y0 - 400); g.moveTo(136, y0 - 360); g.lineTo(136, y0 - 400); g.moveTo(104, y0 - 360); g.lineTo(136, y0 - 360); g.lineStyle(0);
    g.scale.x = -B.face; g.x = B.x; g.y = B.y;
  }
  function updateHadesBoss(rs, dt) {
    const st = rs.__age, B = st.boss2, p = player(rs); if (!B || !p) return;
    const t = now(), pc = cx(p); B.t += dt; B.hurtT -= dt; B.inv -= dt;
    bossFx(rs, B, dt);
    if (B.dead) { B.g.alpha = Math.max(0, B.g.alpha - dt * 0.6); return; }
    drawHades(B.g, B, t);
    if (!B.active) return;
    B.st -= dt; B.face = pc < B.x ? -1 : 1;
    const L = HAD.arenaL + 60, R = HAD.arenaR - 60, rage = B.hp < B.hpMax / 2;
    if (B.state === 'float') {
      B.float += (160 + Math.sin(t * 2) * 30 - B.float) * Math.min(1, dt * 3);
      B.x += (clamp(pc + (B.x > pc ? 380 : -380), L + 120, R - 120) - B.x) * Math.min(1, dt * 0.8);
      if (B.st <= 0) {
        const r = Math.random();
        if (r < 0.4) { B.state = 'orbs'; B.st = 1; for (let k = 0; k < (rage ? 4 : 3); k++) B.fx.push({ k: 'orb', x: B.x, y: B.y - B.float - 200, vx: rand(-200, 200), vy: rand(-200, -50), max: rage ? 230 : 190, col: 0x6a3aff, t: 0 }); SFX.shoot(); }
        else if (r < 0.75) { B.state = 'pillars'; B.st = 1.6; for (let k = 0; k < (rage ? 5 : 3); k++) B.fx.push({ k: 'pillar', x: k === 0 ? pc : rand(L, R), t: 0, warn: 0.9 + k * 0.15, col: 0x4ab0ff, dmg: 2 }); SFX.warn(); }
        else { B.state = 'land'; B.st = 2.4; toast('Hades desceu! ATAQUE!', 1.2); }
        if (rage && !B.summoned && B.hp < B.hpMax * 0.5) { B.summoned = true; spawnFoe(rs, 'inimigo', L + 80, { tint: '225;225;205' }); spawnFoe(rs, 'inimigo2', R - 80, { tint: '225;225;205' }); toast('Hades chamou esqueletos!', 1.6); }
      }
    } else if (B.state === 'land') {
      B.float += (0 - B.float) * Math.min(1, dt * 5);
      if (Math.abs(pc - B.x) < 150) bossHitPlayer(rs, B, { min: [B.x - 80, GY - 300], max: [B.x + 80, GY] }, 1);
      if (B.st <= 0) { B.state = 'float'; B.st = rage ? 1 : 1.6; }
    } else if (B.st <= 0) { B.state = 'float'; B.st = rage ? 1.2 : 1.8; }
  }

  // ---------------------------------------------------------------- CAPÍTULO IX — O PODER DE POSEIDON (com a Medusa)
  const POS = { medL: 1900, medR: 2950, arenaL: 3900, arenaR: 4880 };
  function setupPoseidon(rs) {
    const st = rs.__age, layer = fxLayer(rs); st.enemies = []; st.apples = [];
    realmSky(rs, 0x1a3a6a, 0x4a7ab0, 0x9ac0e0, false);
    const sea = new PIXI.Graphics(); sea.zIndex = -90000; layer.addChild(sea);
    sea.beginFill(0x1a5a8a); sea.drawRect(-2000, 640, 9000, 400); sea.endFill();
    st.seaW = new PIXI.Graphics(); st.seaW.zIndex = -85000; layer.addChild(st.seaW);
    // templo em ruínas da Medusa
    const tm = new PIXI.Graphics(); tm.zIndex = -30000; layer.addChild(tm);
    tm.beginFill(0x9aa8a0); for (let k = 0; k < 6; k++) tm.drawRect(POS.medL + 60 + k * 170, 640 + (k % 3) * 40, 46, 340 - (k % 3) * 40); tm.endFill();
    tm.beginFill(0x8a9890); tm.drawRect(POS.medL + 40, 620, 600, 30); tm.endFill();
    for (let k = 0; k < 4; k++) { tm.beginFill(0x8a8a8a); tm.drawRoundedRect(POS.medL + 120 + k * 230, 860, 50, 117, 18); tm.drawCircle(POS.medL + 145 + k * 230, 845, 24); tm.endFill(); } // heróis petrificados
    realmFloor(rs, -1000, 5000, 0x6a5a48, 0x9a8a70);
    st.fxG = new PIXI.Graphics(); st.fxG.zIndex = 12; layer.addChild(st.fxG);
    platform(rs, 1300, 860, 180, 40, 0x7a5228); platform(rs, 1560, 780, 160, 40, 0x7a5228);
    platform(rs, POS.arenaL + 150, 830, 170, 40, 0x7a5228); platform(rs, POS.arenaL + 520, 830, 170, 40, 0x7a5228);
    st.pos = { phase: 'explore', spawned: {} };
    const p = player(rs); if (p) p.setX(-250);
    realmIntro(rs, 'VIII', [
      { say: 'O mar Egeu. Aqui fica o antigo templo de Poseidon, deus dos mares e dos terremotos.', dur: 4 },
      { say: 'Foi neste templo que Medusa foi amaldiçoada: quem olhar nos olhos dela vira pedra.', dur: 4 },
      { say: 'Poseidon perdeu Atenas para Atena, lembra? Ares usou essa mágoa para atraí-lo para a guerra.', dur: 4.2 },
    ], () => toast('Guerreiros do mar pela frente. Depois, o templo da Medusa...', 3));
  }
  function updatePoseidon(rs, dt, input) {
    const st = rs.__age, P = st.pos, p = player(rs); if (!P || !p) return;
    const t = now(), pc = cx(p);
    const w = st.seaW; w.clear(); w.beginFill(0x6ab0e0, 0.7); for (let x = -2000; x < 7000; x += 130) w.drawRect(x + ((t * 50) % 130), 660 + Math.sin(t * 2 + x * 0.01) * 6, 70, 6); w.endFill();
    [[700, 3]].forEach(([x, n], i) => { if (!P.spawned[i] && pc > x) { P.spawned[i] = 1; for (let k = 0; k < n + Math.max(0, D().hp - 1); k++) spawnFoe(rs, k % 2 ? 'inimigo2' : 'inimigo', pc + 650 + k * 150, { tint: '120;190;210' }); toast('Guerreiros do mar!', 1.6); } });
    if (P.phase === 'explore') {
      memHud('ATÉ O TEMPLO DA MEDUSA ▶');
      if (pc > POS.medL + 150 && !aliveFoes(rs)) startMedusa(rs);
    } else if (P.phase === 'medusa') { memHud(''); updateMedusa(rs, dt); }
    else if (P.phase === 'walk') { memHud('ATÉ O MAR DE POSEIDON ▶'); if (pc > POS.arenaL + 120) startPoseidonBoss2(rs); }
    else if (P.phase === 'poseidon') { memHud(''); updatePoseidonBoss2(rs, dt); }
  }
  function petrify(rs) {
    const st = rs.__age, p = player(rs); if (!p || st.petT > 0) return;
    st.petT = 1.6; try { p.setColor('150;150;150'); } catch (e) {}
    p.getBehavior('PlatformerObject').ignoreDefaultControls(true); SFX.guardBreak(); shake(rs, 6, 0.3);
    damagePlayer(rs, 1, cx(p), 'arrow'); toast('PETRIFICADO! Da próxima vez, vire de costas ou use o escudo.', 2);
  }
  function startMedusa(rs) {
    const st = rs.__age; st.pos.phase = 'medusa';
    st.arenaWall = platform(rs, POS.medL - 80, 380, 60, 600, 0x6a7a72); st.arenaWall2 = platform(rs, POS.medR + 20, 380, 60, 600, 0x6a7a72);
    const B = makeBoss(rs, { name: 'MEDUSA', x: POS.medR - 220, w: 160, h: 300, hp: { facil: 18, normal: 26, dificil: 34 }, face: -1 });
    B.onDie = (rs2) => {
      AGE.story.realm = AGE.story.realm || {}; AGE.story.realm.medusa = true; addXP(rs2, 100); addMoney(40);
      removePlatform(st.arenaWall); removePlatform(st.arenaWall2); st.pos.phase = 'walk'; st.boss2 = null;
      cutscene(rs2, [{ wait: 0.6 }, { title: 'MEDUSA FOI VENCIDA!', sub: '', dur: 2.4 }, { say: 'No mito, o herói Perseu venceu a Medusa olhando só para o reflexo dela no escudo.', dur: 4 }, { say: 'Agora, o mar. Poseidon espera.', dur: 2.4 }]);
    };
    cutscene(rs, [{ cam: POS.medR - 300, dur: 1.2 }, { say: 'MEDUSA: "Mais um herói para a minha coleção de estátuas..."', dur: 3.2 },
      { say: 'Dica: quando os olhos dela brilharem, VIRE DE COSTAS para ela ou segure o ESCUDO (Q)!', dur: 4 }, { cam: 'player', dur: 0.8 }], () => { B.active = true; B.state = 'slither'; B.st = 1.5; });
  }
  function drawMedusa(g, B, t) {
    g.clear(); const hurt = B.hurtT > 0;
    g.beginFill(hurt ? 0xffffff : 0x3a7a3a); for (let k = 0; k < 6; k++) { const yy = -k * 22, xx = Math.sin(t * 4 + k) * 14 + k * 8; g.drawEllipse(xx, yy - 10, 70 - k * 6, 18); } g.endFill();
    g.beginFill(hurt ? 0xffe0e0 : 0x5a9a5a); g.drawRoundedRect(-44, -260, 88, 130, 30); g.endFill();
    g.beginFill(0xc8962e); g.drawRect(-44, -160, 88, 12); g.endFill();
    g.beginFill(hurt ? 0xffe0e0 : 0x8ac08a); g.drawRoundedRect(-36, -330, 72, 76, 22); g.endFill();
    const glow = B.state === 'gaze' ? 0xffff40 : 0xff3a2a; g.beginFill(glow); g.drawCircle(-14, -300, 7); g.drawCircle(14, -300, 7); g.endFill();
    if (B.state === 'gaze') { g.beginFill(0xffff80, 0.25 + 0.2 * Math.sin(t * 20)); g.drawCircle(0, -300, 70); g.endFill(); }
    for (let k = 0; k < 8; k++) { const a = -Math.PI + k * Math.PI / 7, sx = Math.cos(a) * 40, sy = -330 + Math.sin(a) * 30; g.lineStyle(9, 0x2a6a2a); g.moveTo(sx, sy); g.lineTo(sx * 1.8 + Math.sin(t * 6 + k) * 10, sy - 40 + Math.cos(t * 5 + k) * 10); g.lineStyle(0); g.beginFill(0x2a6a2a); g.drawCircle(sx * 1.8 + Math.sin(t * 6 + k) * 10, sy - 40 + Math.cos(t * 5 + k) * 10, 8); g.endFill(); }
    g.scale.x = -B.face; g.x = B.x; g.y = B.y;
  }
  function updateMedusa(rs, dt) {
    const st = rs.__age, B = st.boss2, p = player(rs); if (!B || !p) return;
    const t = now(), pc = cx(p); B.t += dt; B.hurtT -= dt; B.inv -= dt;
    if (st.petT > 0) { st.petT -= dt; if (st.petT <= 0) { try { p.setColor('255;255;255'); } catch (e) {} if (!st.cut && !st.dlg && !st.dead) p.getBehavior('PlatformerObject').ignoreDefaultControls(false); } }
    bossFx(rs, B, dt);
    if (B.dead) { B.g.alpha = Math.max(0, B.g.alpha - dt * 0.8); return; }
    drawMedusa(B.g, B, t);
    if (!B.active) return;
    B.st -= dt; const L = POS.medL + 80, R = POS.medR - 80;
    if (B.state === 'slither') {
      B.face = pc < B.x ? -1 : 1; B.x = clamp(B.x + B.face * 140 * dt, L + 80, R - 80);
      if (Math.abs(pc - B.x) < 130) bossHitPlayer(rs, B, { min: [B.x - 90, GY - 120], max: [B.x + 90, GY] }, 1);
      if (B.st <= 0) { const r = Math.random(); if (r < 0.45) { B.state = 'gaze'; B.st = 1.4; SFX.warn(); memHud('OS OLHOS DA MEDUSA BRILHAM: VIRE DE COSTAS!', true); } else { B.state = 'spit'; B.st = 1.2; for (let k = 0; k < 3; k++) setTimeout(() => { if (B.active && curScene === rs) foeShot(rs, B.x + B.face * 40, B.y - 300, B.face, { speed: 520 }); }, k * 260); } }
    } else if (B.state === 'gaze') {
      if (B.st <= 0) {
        memHud('');
        const facing = Math.sign(B.x - pc) === (p.isFlippedX() ? -1 : 1);
        if (facing && !st.shield) petrify(rs); else { SFX.block(); toast('Você evitou o olhar da Medusa!', 1.2); }
        B.state = 'slither'; B.st = 1.6;
      }
    } else if (B.st <= 0) { B.state = 'slither'; B.st = 1.4; }
  }
  function startPoseidonBoss(rs) {
    const st = rs.__age; st.pos.phase = 'poseidon';
    st.arenaWall = platform(rs, POS.arenaL - 80, 380, 60, 600, 0x6a5a48);
    PLAYER_BOUNDS.reino_poseidon = [POS.arenaL - 20, POS.arenaR];
    const B = makeBoss(rs, { name: 'POSEIDON, DEUS DOS MARES', x: POS.arenaR + 200, w: 380, h: 640, hp: { facil: 30, normal: 42, dificil: 56 }, face: -1, rise: 0 });
    B.box = () => B.slamT > 0 ? { min: [B.tx - 120, GY - 120], max: [B.tx + 120, GY] } : { min: [B.x - 200, GY - 640 + (1 - B.rise) * 640], max: [B.x + 200, GY - 100] };
    B.guard = (how) => how !== 'arrow' && !(B.slamT > 0);
    B.guardMsg = 'Poseidon está no mar: use FLECHAS, ou ataque o tridente quando ele bater no cais!';
    B.onDie = (rs2) => { PLAYER_BOUNDS.reino_poseidon = null; finishRealm(rs2, 'poseidon', [{ wait: 0.8 }, { fn: () => SFX.fanfare() }, { title: 'POSEIDON SE RENDEU!', sub: 'VOCÊ GANHOU O TRIDENTE', dur: 3 },
      { say: 'POSEIDON: "Eu perdi Atenas para Atena há muito tempo... e Ares usou minha raiva. Leve o tridente."', dur: 4.4 },
      { say: 'O Tridente fortalece suas flechas: agora elas causam o dobro de dano!', dur: 3.4 },
      { say: 'Os gregos rezavam a Poseidon antes de cada viagem pelo mar — e o mar era a vida de Atenas.', dur: 4 }]); };
    cutscene(rs, [{ cam: POS.arenaR - 100, dur: 1.4 }, { fn: () => { SFX.roar(); shake(rs, 12, 1.4); } }, { say: 'O mar se levanta... POSEIDON surge das ondas!', dur: 3 },
      { say: 'POSEIDON: "Atena sempre roubou o que era meu! Ares me prometeu vingança!"', dur: 3.6 },
      { say: 'Dica: acerte FLECHAS (F) nele. Quando o tridente bater no cais, ataque o tridente com a lança. Suba nos caixotes para fugir das ondas!', dur: 5 }, { cam: 'player', dur: 0.8 }], () => { B.active = true; B.state = 'idle'; B.st = 1.5; });
  }
  function drawPoseidon(g, B, t) {
    g.clear(); const hurt = B.hurtT > 0, base = GY - 100 + (1 - B.rise) * 640, sk = hurt ? 0xffffff : 0x5aa0b8;
    g.beginFill(sk); g.drawRoundedRect(-200, base - 420, 400, 440, 80); g.endFill();
    g.beginFill(hurt ? 0xffffff : 0x4a8aa0); g.drawEllipse(-80, base - 330, 70, 50); g.drawEllipse(80, base - 330, 70, 50); g.endFill();
    g.beginFill(sk); g.drawRoundedRect(-90, base - 580, 180, 170, 50); g.endFill();
    g.beginFill(0xe8f0f8); g.drawPolygon([-100, base - 470, 100, base - 470, 70, base - 330, 0, base - 290, -70, base - 330]); g.endFill(); // barba
    g.beginFill(0x1a3a5a); g.drawRect(-50, base - 530, 30, 14); g.drawRect(20, base - 530, 30, 14); g.endFill();
    g.beginFill(0xffd36a); g.drawPolygon([-90, base - 580, -70, base - 640, -40, base - 590, 0, base - 660, 40, base - 590, 70, base - 640, 90, base - 580]); g.endFill();
    g.beginFill(0x1a5a8a, 0.9); g.drawRect(-260, base - 20, 520, 200); g.endFill();
    // braço e tridente
    const slam = B.slamT > 0, tx = slam ? B.tx - B.x : -260, ty = slam ? GY - 40 - base : -500;
    g.lineStyle(40, sk); g.moveTo(-160, base - 360); g.lineTo(slam ? tx * 0.45 : -240, slam ? -100 : base - 420); g.lineStyle(14, 0xc8962e); g.moveTo(slam ? tx * 0.45 : -240, slam ? -100 : base - 420); g.lineTo(tx, slam ? ty : base + ty); g.lineStyle(0);
    const hx = tx, hy = slam ? ty : base + ty;
    g.beginFill(0xffd36a); g.drawRect(hx - 50, hy - 10, 100, 16); g.drawPolygon([hx - 50, hy - 10, hx - 40, hy - 70, hx - 30, hy - 10]); g.drawPolygon([hx - 10, hy - 10, hx, hy - 90, hx + 10, hy - 10]); g.drawPolygon([hx + 30, hy - 10, hx + 40, hy - 70, hx + 50, hy - 10]); g.endFill();
    g.x = B.x; g.y = 0;
  }
  function updatePoseidonBoss(rs, dt) {
    const st = rs.__age, B = st.boss2, p = player(rs); if (!B || !p) return;
    const t = now(), pc = cx(p); B.t += dt; B.hurtT -= dt; B.inv -= dt; B.slamT = (B.slamT || 0) - dt;
    B.rise += ((B.dead ? 0 : 1) - B.rise) * Math.min(1, dt * 1.2);
    bossFx(rs, B, dt);
    drawPoseidon(B.g, B, t);
    if (B.dead) { B.g.alpha = Math.max(0, B.g.alpha - dt * 0.5); return; }
    if (!B.active) return;
    B.st -= dt; const L = POS.arenaL, R = POS.arenaR, rage = B.hp < B.hpMax / 2;
    if (B.state === 'idle' && B.st <= 0) {
      const r = Math.random();
      if (r < 0.35) { B.state = 'wave'; B.st = rage ? 2.4 : 3; SFX.whoosh(); toast('ONDA GIGANTE! Suba num caixote ou pule!', 1.6); B.fx.push({ k: 'wave', x: R + 40, v: rage ? -520 : -440, h: 120, t: 0, min: L - 100, max: R + 100, dmg: 2, col: 0x3a8ac0 }); }
      else if (r < 0.65) { B.state = 'pillars'; B.st = 1.8; for (let k = 0; k < (rage ? 5 : 3); k++) B.fx.push({ k: 'pillar', x: k === 0 ? pc : rand(L + 60, R - 60), t: 0, warn: 0.9 + k * 0.18, col: 0x5ac8ff, dmg: 1 }); SFX.warn(); }
      else { B.state = 'slam'; B.st = 0.8; B.tx = clamp(pc, L + 100, R - 100); toast('O tridente vai descer!', 1); }
    } else if (B.state === 'slam') {
      if (B.st <= 0 && !(B.slamT > 0) && !B.slammed) { B.slammed = true; B.slamT = 2.4; SFX.bigHit(); shake(rs, 12, 0.4); bossHitPlayer(rs, B, { min: [B.tx - 90, GY - 200], max: [B.tx + 90, GY] }, 2); toast('Ataque o tridente agora!', 1.4); }
      if (B.slammed && B.slamT <= 0) { B.slammed = false; B.state = 'idle'; B.st = rage ? 0.8 : 1.4; }
    } else if (B.state !== 'idle' && B.st <= 0) { B.state = 'idle'; B.st = rage ? 0.9 : 1.5; }
    if (Math.random() < dt * 0.5 && !(B.slamT > 0)) foeShot(rs, B.x - 220, GY - 500, -1, { speed: 620 });
  }

  // ---------------------------------------------------------------- CAPÍTULO X — A GUERRA DO OLIMPO (Ares)
  function aresFrames(prefix, n, from) { const a = []; for (let i = from || 1; i <= n; i++) { const t = tex(resFile(prefix + (i === 1 && !from ? '' : i) + '.png')) || tex(resFile(prefix + (i === 1 && !from ? '' : i))); if (t) a.push(t); } return a; }
  function setupOlimpo(rs) {
    const st = rs.__age, layer = fxLayer(rs); st.enemies = []; st.apples = [];
    realmSky(rs, 0x3a6ac8, 0x8ab8f0, 0xfff0d0, false);
    const c = new PIXI.Graphics(); c.zIndex = -90000; layer.addChild(c);
    c.beginFill(0xffffff, 0.9); for (let i = 0; i < 14; i++) c.drawEllipse(rand(-800, 3400), rand(700, 900), rand(200, 380), rand(40, 70)); c.endFill();
    c.beginFill(0xf1ebdc); for (let k = 0; k < 10; k++) c.drawRect(-300 + k * 320, 420, 54, 560); c.endFill();
    c.beginFill(0xffd36a); c.drawRect(-340, 390, 3400, 34); c.endFill();
    c.beginFill(0xe6dfcc); c.drawPolygon([700, 390, 1900, 390, 1300, 250]); c.endFill();
    realmFloor(rs, -1000, 3600, 0xe6dfcc, 0xffd36a);
    st.fxG = new PIXI.Graphics(); st.fxG.zIndex = 12; layer.addChild(st.fxG);
    st.oli = { phase: 'intro' };
    const p = player(rs); if (p) p.setX(-150);
    // Ares com os desenhos originais do jogo
    const fr = ['ataque_ares'].concat([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((k) => 'ataque_ares' + k)).map((n) => tex(resFile(n))).filter(Boolean);
    const idle = [tex(resFile('Aries.png'))].filter(Boolean);
    const spr = new PIXI.AnimatedSprite(idle.length ? idle : fr); spr.anchor.set(0.5, 0.98); spr.scale.set(4.2); spr.animationSpeed = 0.2; spr.zIndex = 11; spr.x = 2100; spr.y = GY + 8; spr.play(); layer.addChild(spr);
    st.aresSpr = { spr, atk: fr.length ? fr : idle, idle: idle.length ? idle : fr, cur: 'idle' };
    realmIntro(rs, 'IX', [
      { say: 'O Monte Olimpo, morada dos doze deuses. Os deuses assistem em silêncio.', dur: 3.6 },
      realmDone('zeus') ? { say: 'ZEUS: "Ares, meu filho, você foi longe demais. Que este mortal decida a guerra."', dur: 4 } : { say: 'ZEUS observa do trono, desconfiado. Ares sussurrou mentiras no ouvido do pai.', dur: 3.8 },
      { say: 'ARES: "Um mortal com o Raio, o Elmo e o Tridente... Vou adorar quebrar todos eles!"', dur: 4 },
      { say: 'ATENA: "Coragem e sabedoria, ' + HERO + '. Quando ele erguer o escudo, espere ou ataque pelas costas."', dur: 4.4 },
    ], () => (realmDone('zeus') ? startAres(rs) : startZeus(rs)));
  }
  function startAres(rs) {
    const st = rs.__age; st.oli.phase = 'boss';
    PLAYER_BOUNDS.monte_olimpo = [-380, 2650];
    const B = makeBoss(rs, { name: 'ARES, DEUS DA GUERRA', x: 2100, w: 220, h: 420, hp: { facil: 40, normal: 56, dificil: 72 }, face: -1 });
    B.guard = (how) => how !== 'power' && B.state === 'shield' && Math.sign(cx(player(rs)) - B.x) === B.face;
    B.guardMsg = 'Ares ergueu o escudo! Ataque pelas costas ou espere.';
    B.onDie = (rs2) => {
      PLAYER_BOUNDS.monte_olimpo = null;
      AGE.story.realm = AGE.story.realm || {}; AGE.story.realm.olimpo = true; addXP(rs2, 300);
      cutscene(rs2, [{ wait: 1 }, { fn: () => { SFX.fanfare(); shake(rs2, 14, 1.2); } }, { title: 'ARES FOI DERROTADO!', sub: 'A GUERRA DOS DEUSES ACABOU', dur: 3.4 },
        { say: 'ZEUS: "Está decidido. Ares ficará longe da Grécia por mil anos."', dur: 3.6 },
        { say: 'ATENA: "Você não venceu só com força, ' + HERO + '. Venceu com o que aprendeu: memória, sabedoria e coragem."', dur: 4.6 },
        { say: 'ATENA: "Agora volte para casa. Atenas espera seu herói."', dur: 3.2 }], () => {
        AGE.restoreSalaX = 11400; saveProgress(rs2, 'Sala_info', { notify: false }); goScene(rs2, 'Sala_info', true);
      });
    };
    B.active = true; B.state = 'walk'; B.st = 1.5;
  }
  function updateOlimpo(rs, dt, input) {
    const st = rs.__age, O = st.oli, p = player(rs); if (!O || !p) return;
    const B = st.boss2, A = st.aresSpr, t = now(), pc = cx(p);
    if (!B) return;
    if (O.phase === 'zeus') return updateZeus(rs, dt);
    zeusHelp(rs, dt);
    B.t += dt; B.hurtT -= dt; B.inv -= dt;
    bossFx(rs, B, dt);
    const sc = A.cur === 'atk' ? 6 : 4.2; A.spr.x = B.x; A.spr.y = B.y + 8; A.spr.scale.set(sc * (B.face < 0 ? -1 : 1), sc); A.spr.tint = B.hurtT > 0 ? 0xff8080 : B.state === 'shield' ? 0xc8d8ff : 0xffffff;
    if (B.dead) { A.spr.alpha = Math.max(0, A.spr.alpha - dt * 0.5); return; }
    if (B.state === 'shield') { const g = st.fxG; g.beginFill(0xffd36a, 0.35 + 0.15 * Math.sin(t * 10)); g.drawEllipse(B.x + B.face * 120, B.y - 220, 40, 150); g.endFill(); }
    if (!B.active) return;
    memHud('');
    B.st -= dt; const L = -360, R = 2600, rage = B.hp < B.hpMax / 2;
    const setAnim = (k) => { if (A.cur === k) return; A.cur = k; A.spr.textures = A[k]; A.spr.anchor.set(0.5, k === 'atk' ? 0.62 : 0.98); A.spr.play(); };
    if (B.state === 'walk') {
      setAnim('idle'); B.face = pc < B.x ? -1 : 1; B.x = clamp(B.x + B.face * 150 * dt, L + 120, R - 120);
      if (Math.abs(pc - B.x) < 160) bossHitPlayer(rs, B, { min: [B.x - 100, GY - 380], max: [B.x + 100, GY] }, 1);
      if (B.st <= 0) {
        const r = Math.random();
        if (r < 0.35) { B.state = 'windup'; B.st = 0.7; SFX.roar(); }
        else if (r < 0.6) { B.state = 'rain'; B.st = 2; SFX.warn(); toast('Lanças do céu!', 1.2); for (let k = 0; k < (rage ? 7 : 5); k++) B.fx.push({ k: 'drop', x: k === 0 ? pc : rand(L + 80, R - 80), t: 0, warn: 0.7 + k * 0.18, col: 0xc83a2a, dmg: 1 }); }
        else if (r < 0.82) { B.state = 'shield'; B.st = 2.6; SFX.clang(); }
        else { B.state = 'cry'; B.st = 1.2; SFX.roar(); shake(rs, 10, 0.6); const n = rage ? 3 : 2; const far = pc < (L + R) / 2 ? R - 140 : L + 140; for (let k = 0; k < n; k++) spawnFoe(rs, k % 2 ? 'inimigo2' : 'inimigo', far + (far > pc ? -1 : 1) * k * 160, { tint: '255;140;120', hp: 2 }); toast('Ares chamou os espíritos da guerra!', 1.6); }
      }
    } else if (B.state === 'windup') { setAnim('atk'); B.face = pc < B.x ? -1 : 1; if (B.st <= 0) { B.state = 'dash'; B.st = 1.1; } }
    else if (B.state === 'dash') {
      setAnim('atk'); B.x = clamp(B.x + B.face * (rage ? 820 : 700) * dt, L + 100, R - 100);
      bossHitPlayer(rs, B, { min: [B.x - 120, GY - 380], max: [B.x + 120, GY] }, 2);
      if (B.st <= 0 || B.x <= L + 100 || B.x >= R - 100) { B.state = 'tired'; B.st = 1.2; }
    } else if (B.state === 'tired') { setAnim('idle'); if (B.st <= 0) { B.state = 'walk'; B.st = rage ? 0.9 : 1.5; } }
    else if (B.st <= 0) { B.state = 'walk'; B.st = rage ? 1 : 1.6; }
  }

  // ---------------------------------------------------------------- despacho
  function setupRealm(rs, name) {
    rs.__age.boss2 = null; bossBar('');
    if (name === 'caminho_deuses') setupHub(rs);
    else if (name === 'reino_labirinto') setupLabirinto(rs);
    else if (name === 'reino_hades') setupHades(rs);
    else if (name === 'reino_poseidon') setupPoseidon(rs);
    else if (name === 'monte_olimpo') setupOlimpo(rs);
    else setupRealm21(rs, name);
  }
  function updateRealm(rs, name, dt, input) {
    if (name === 'caminho_deuses') updateHub(rs, dt, input);
    else if (name === 'reino_labirinto') updateLabirinto(rs, dt, input);
    else if (name === 'reino_hades') updateHades(rs, dt, input);
    else if (name === 'reino_poseidon') updatePoseidon(rs, dt, input);
    else if (name === 'monte_olimpo') updateOlimpo(rs, dt, input);
    else updateRealm21(rs, name, dt, input);
  }
  CODEX.push(
    { id: 'minotauro', t: 'Teseu e o Minotauro', how: 'Vença o Minotauro.', x: 'O rei Minos, de Creta, mandou o arquiteto Dédalo construir um labirinto para prender o Minotauro, metade homem e metade touro. Atenas tinha de enviar jovens para serem devorados. O herói ateniense Teseu entrou no labirinto, venceu o monstro e achou a saída graças ao fio que a princesa Ariadne lhe deu.' },
    { id: 'hadesm', t: 'Hades e o Submundo', how: 'Vença Hades.', x: 'Hades era irmão de Zeus e de Poseidon e governava o mundo dos mortos. Para atravessar o rio Estige, as almas pagavam o barqueiro Caronte — por isso os gregos punham uma moeda, o óbolo, na boca dos mortos. O cão de três cabeças, Cérbero, guardava a entrada.' },
    { id: 'poseidonm', t: 'Poseidon e Medusa', how: 'Vença Poseidon.', x: 'Poseidon era o deus dos mares, dos cavalos e dos terremotos, e carregava um tridente. Ele perdeu a disputa por Atenas para Atena. Medusa, uma das górgonas, transformava em pedra quem a olhasse; o herói Perseu a venceu usando o reflexo no escudo.' },
    { id: 'olimpo', t: 'Os deuses do Olimpo', how: 'Vença Ares no Olimpo.', x: 'Os gregos acreditavam que os doze principais deuses moravam no Monte Olimpo, o mais alto da Grécia: Zeus, Hera, Poseidon, Deméter, Atena, Apolo, Ártemis, Ares, Afrodite, Hefesto, Hermes e Dioniso (ou Héstia). Ares, deus da guerra, era temido e pouco amado — ao contrário de Atena, deusa da guerra inteligente.' },
  );
  AGE._v20 = { hurtBoss, E, addXP, levelUpChoice };
  CODEX_MEM.labirinto = ['minotauro']; CODEX_MEM.hades = ['hadesm']; CODEX_MEM.poseidon = ['poseidonm']; CODEX_MEM.olimpo = ['olimpo'];


  // ================================================================ v2.1 — OS DEUSES DO OLIMPO (sprites desenhados, ataques e poderes)
  const GOD_IMG = { poseidon: 'age-god-poseidon.png', hades: 'age-god-hades.png', atena: 'age-god-atena.png', zeus: 'age-god-zeus.png', afrodite: 'age-god-afrodite.png', artemis: 'age-god-artemis.png' };
  const ART_KEYS = ['labirinto', 'artemis', 'hades', 'afrodite', 'poseidon'];
  const ART_NAME = { labirinto: 'Raio de Zeus', artemis: 'Arco de Ártemis', hades: 'Elmo das Trevas', afrodite: 'Cinto de Afrodite', poseidon: 'Tridente de Poseidon' };
  Object.assign(REALM, {
    reino_artemis: { ch: 'VII', title: 'O Bosque de Ártemis', place: 'Bosque Sagrado', key: 'artemis', portal: 1150 },
    reino_afrodite: { ch: 'IX', title: 'O Jardim de Afrodite', place: 'Jardim de Afrodite', key: 'afrodite', portal: 2250 },
  });
  REALM.reino_labirinto.portal = 600; REALM.reino_hades.portal = 1700; REALM.reino_poseidon.portal = 2800; REALM.monte_olimpo.portal = 3400;
  REALM.reino_hades.ch = 'IX'; REALM.reino_poseidon.ch = 'XI'; REALM.monte_olimpo.ch = 'XII';
  ['reino_artemis', 'reino_afrodite'].forEach((n) => {
    MEM[n] = Object.assign({ n: REALM[n].ch, realm: true, year: '', portal: 0 }, REALM[n]);
    GAMEPLAY.push(n); PLACE[n] = REALM[n].place; STAGE[n] = 4; ATK_SCENES.push(n); SCENE_TRACK[n] = 'boss';
    const mangled = n.replace(/_/g, '_95');
    if (!gdjs[mangled + 'Code']) gdjs[mangled + 'Code'] = { func: function () {}, idToCallbackMap: new Map(), localVariables: [] };
  });
  ['reino_hades', 'reino_poseidon', 'monte_olimpo'].forEach((n) => { MEM[n].n = REALM[n].ch; MEM[n].ch = REALM[n].ch; });
  BOUNDS.caminho_deuses = [-430, 3900]; BOUNDS.reino_artemis = [-430, 4600]; BOUNDS.reino_afrodite = [-430, 4400];

  // ---------------------------------------------------------------- sprite de deus com respiração, brilho e aura
  function godSprite(rs, key, scale) {
    const t = tex(GOD_IMG[key]); if (!t) return null;
    const s = new PIXI.Sprite(t); s.anchor.set(0.5, 1); s.scale.set(scale); s.zIndex = 11; fxLayer(rs).addChild(s); return s;
  }
  function poseGod(B, t) {
    const s = B.spr; if (!s) return;
    const br = 1 + Math.sin(t * 2.2) * 0.018;
    s.scale.set(B.sc * (B.face < 0 ? -1 : 1), B.sc * br);
    s.x = B.x; s.y = B.y - (B.float || 0) + Math.sin(t * 1.6) * (B.bob || 0);
    s.tint = B.hurtT > 0 ? 0xff8a8a : B.charge > 0 ? (Math.floor(t * 12) % 2 ? 0xffffff : 0xfff08a) : 0xffffff;
    s.alpha = B.dead ? Math.max(0, s.alpha - 0.01) : 1;
  }
  function godBoss(rs, key, o) {
    const spr = godSprite(rs, key, o.sc || 1.7);
    const B = makeBoss(rs, Object.assign({ w: (spr ? spr.width * 0.42 : 200), h: (spr ? spr.height * 0.86 : 400) }, o));
    B.spr = spr; B.sc = o.sc || 1.7; B.g.visible = false; B.fx2 = [];
    if (!B.box || o.boxFloat) B.box = () => ({ min: [B.x - B.w / 2, B.y - (B.float || 0) - B.h], max: [B.x + B.w / 2, B.y - (B.float || 0)] });
    return B;
  }
  // ---------------------------------------------------------------- efeitos novos: correntes, redemoinhos, marcas, projéteis, raios
  function fx2(rs, B, dt) {
    const st = rs.__age, p = player(rs); if (!p || !B || !B.fx2) return;
    if (!st.fxG2) { st.fxG2 = new PIXI.Graphics(); st.fxG2.zIndex = 13; fxLayer(rs).addChild(st.fxG2); }
    const g = st.fxG2; g.clear();
    const pc = cx(p), pf = p.getBehavior('PlatformerObject'), feet = feetY(rs, p, pf), py = p.getY() + 90, t = now();
    for (let i = B.fx2.length - 1; i >= 0; i--) {
      const f = B.fx2[i]; f.t += dt;
      if (f.k === 'chain') {
        if (f.t < f.warn) { g.beginFill(0x9a3aff, 0.3 + 0.2 * Math.sin(f.t * 20)); g.drawEllipse(f.x, GY, 70, 14); g.endFill(); continue; }
        const a = Math.max(0, 1 - (f.t - f.warn) / 0.8), hgt = Math.min(1, (f.t - f.warn) * 6) * 260;
        g.lineStyle(10, 0x6a2aaa, a); for (let k = -1; k <= 1; k++) { g.moveTo(f.x + k * 26, GY); for (let y = 0; y < hgt; y += 26) g.lineTo(f.x + k * 26 + (y % 52 ? 10 : -10), GY - y); } g.lineStyle(0);
        if (!f.hit && f.t - f.warn < 0.3 && Math.abs(f.x - pc) < 70 && feet > GY - 220) { f.hit = true; if (damagePlayer(rs, 1, f.x, 'arrow')) { st.rootT = 1.3; toast('PRESO NAS CORRENTES!', 1.2); } }
        if (a <= 0) B.fx2.splice(i, 1);
      } else if (f.k === 'vortex') {
        const life = Math.min(1, f.t * 2, (f.dur - f.t) * 2);
        for (let k = 0; k < 4; k++) { g.lineStyle(6, f.col, 0.6 * life); g.arc(f.x, f.y, f.r * (0.3 + k * 0.22), t * (3 + k) + k, t * (3 + k) + k + 4); } g.lineStyle(0);
        g.beginFill(f.col, 0.25 * life); g.drawCircle(f.x, f.y, f.r * 0.35); g.endFill();
        const dx = f.x - pc; if (Math.abs(dx) < f.r * 2.4 && life > 0.3) p.setX(p.getX() + Math.sign(dx) * f.pull * dt);
        if (Math.abs(dx) < 70 && Math.abs(f.y - py) < f.r) { if (now() - (f.lastHit || 0) > 1) { f.lastHit = now(); damagePlayer(rs, 1, f.x, 'arrow'); } }
        if (Math.random() < 0.3) burst(rs, f.x + rand(-f.r, f.r), f.y + rand(-f.r * 0.6, f.r * 0.6), { n: 1, color: [f.col, 0xffffff], speed: 40, life: 0.5, size: 4 });
        if (f.t > f.dur) B.fx2.splice(i, 1);
      } else if (f.k === 'mark') {
        const k = Math.min(1, f.t / f.dur), r = 90 - 50 * k;
        g.lineStyle(5, f.col, 0.9); g.drawCircle(pc, py, r); g.moveTo(pc - r - 20, py); g.lineTo(pc - r + 18, py); g.moveTo(pc + r - 18, py); g.lineTo(pc + r + 20, py); g.moveTo(pc, py - r - 20); g.lineTo(pc, py - r + 18); g.moveTo(pc, py + r - 18); g.lineTo(pc, py + r + 20); g.lineStyle(0);
        if (f.t >= f.dur) {
          B.fx2.splice(i, 1);
          const facing = Math.sign(B.x - pc) === (p.isFlippedX() ? -1 : 1);
          if ((st.shield && facing) || (st.aegisT || 0) > 0) { SFX.block(); shake(rs, 6, 0.2); toast(f.okMsg || 'BLOQUEADO!', 1.4); burst(rs, pc, py, { n: 20, color: [0xffffff, f.col], speed: 340, life: 0.4, size: 6 }); }
          else { SFX.bigHit(); shake(rs, 12, 0.4); burst(rs, pc, py, { n: 26, color: [f.col, 0xffffff], speed: 420, life: 0.5, size: 7 }); st.absorbT = 0; damagePlayer(rs, f.dmg || 3, B.x, 'arrow'); if (f.onHit) f.onHit(rs); }
        }
      } else if (f.k === 'proj') {
        f.vy += (f.g || 0) * dt; f.x += f.vx * dt; f.y += f.vy * dt;
        if (f.kind === 'heart') { g.beginFill(0xff5aa0); g.drawCircle(f.x - 9, f.y - 4, 11); g.drawCircle(f.x + 9, f.y - 4, 11); g.drawPolygon([f.x - 19, f.y, f.x + 19, f.y, f.x, f.y + 20]); g.endFill(); }
        else if (f.kind === 'petal') { g.beginFill(Math.floor(f.x) % 2 ? 0xff9ac8 : 0xffc8e0); g.drawEllipse(f.x, f.y, 10, 6); g.endFill(); }
        else if (f.kind === 'arrow') { g.lineStyle(5, 0x7aff9a); g.moveTo(f.x - Math.sign(f.vx) * 40, f.y); g.lineTo(f.x, f.y); g.lineStyle(0); g.beginFill(0xd8ffd8); g.drawPolygon([f.x, f.y - 8, f.x + Math.sign(f.vx) * 16, f.y, f.x, f.y + 8]); g.endFill(); }
        if (Math.abs(f.x - pc) < 40 && f.y > p.getY() + 10 && f.y < feet) {
          B.fx2.splice(i, 1);
          const facing = Math.sign(f.x - pc) === (p.isFlippedX() ? -1 : 1);
          if (st.shield && facing) { SFX.block(); continue; }
          if (damagePlayer(rs, f.dmg === undefined ? 1 : f.dmg, f.x, 'arrow') || f.dmg === 0) { if (f.onHit) f.onHit(rs); }
          continue;
        }
        if (f.t > 5 || f.y > GY + 20) B.fx2.splice(i, 1);
      } else if (f.k === 'bolt') {
        const a = Math.max(0, 1 - f.t / 0.45);
        g.lineStyle(14, 0xfff08a, a); g.moveTo(f.x, -200); let yy = -200, xx = f.x; while (yy < f.y) { yy += 70; xx = f.x + rand(-40, 40); g.lineTo(xx, yy); } g.lineStyle(5, 0xffffff, a); g.moveTo(f.x, -200); g.lineTo(f.x, f.y); g.lineStyle(0);
        if (f.t > 0.45) B.fx2.splice(i, 1);
      } else if (f.k === 'pulse') {
        f.r += f.v * dt; const a = Math.max(0, 1 - f.r / f.max);
        g.lineStyle(14, f.col, a); g.drawCircle(f.x, f.y, f.r); g.lineStyle(0);
        if (f.r > f.max) B.fx2.splice(i, 1);
      }
    }
  }
  // efeitos de estado no herói: preso, lento, encantado
  function statusTick(rs, dt) {
    const st = rs.__age, p = player(rs); if (!p) return;
    const pf = p.getBehavior('PlatformerObject');
    st.rootT = Math.max(0, (st.rootT || 0) - dt); st.slowT = Math.max(0, (st.slowT || 0) - dt); st.charmT = Math.max(0, (st.charmT || 0) - dt);
    const lock = st.rootT > 0 || st.charmT > 0;
    if (lock) { pf.ignoreDefaultControls(true); st.statusLock = true; if (st.charmT > 0 && st.boss2) { if (st.boss2.x < cx(p)) pf.simulateLeftKey(); else pf.simulateRightKey(); p.setColor('255;170;210'); } else p.setColor('200;150;255'); }
    else if (st.statusLock) { st.statusLock = false; if (!st.cut && !st.dlg && !st.dead && !(st.petT > 0)) pf.ignoreDefaultControls(false); try { p.setColor('255;255;255'); } catch (e) {} }
  }
  function darkOverlay(on, col) {
    buildUI(); let d = UI.root.querySelector('.age-dark2');
    if (!d) { d = document.createElement('div'); d.className = 'age-dark2'; d.style.cssText = 'position:absolute;inset:0;pointer-events:none;transition:opacity .6s;opacity:0'; UI.root.insertBefore(d, UI.root.firstChild); }
    if (col) d.style.background = col; d.style.opacity = on ? 1 : 0;
  }
  function flashScreen(col) { buildUI(); const f = document.createElement('div'); f.style.cssText = 'position:absolute;inset:0;pointer-events:none;background:' + (col || '#fff') + ';opacity:.85;transition:opacity .5s'; UI.root.appendChild(f); requestAnimationFrame(() => { f.style.opacity = 0; }); setTimeout(() => f.remove(), 600); }

  // ================================================================ PODERES DIVINOS (tecla R / botão PODER)
  const POW = () => { const e = E(); e.pow = e.pow || {}; if (e.q.enigma === 'feito') e.pow.atena = 1; if (realmDone('zeus')) e.pow.zeus = 1; return e.pow; };
  function powerButton(show) {
    const root = document.getElementById('age-touch'); if (!root) return;
    let b = root.querySelector('.PW');
    if (!b) {
      b = document.createElement('div'); b.className = 'tb act PW'; b.textContent = 'PODER';
      b.style.cssText = 'right:calc(2.5vw + var(--u) * 2.49);bottom:calc(3vh + var(--u) * 1.12);width:calc(var(--u) * .95);height:calc(var(--u) * .95);background:rgba(120,80,200,.55);border-color:#d8c8ff';
      const go = (e) => { e.preventDefault(); e.stopPropagation(); AGE._powerTap = true; b.classList.add('dn'); setTimeout(() => b.classList.remove('dn'), 120); };
      b.addEventListener('touchstart', go, { passive: false }); b.addEventListener('mousedown', go);
      root.appendChild(b);
    }
    b.style.display = show ? 'flex' : 'none';
  }
  function powerTick(rs, input) {
    const st = rs.__age, pw = POW(), e = E(), dt = st.dt || 0.016, name = rs.getName();
    e.cdZ = Math.max(0, (e.cdZ || 0) - dt); e.cdA = Math.max(0, (e.cdA || 0) - dt);
    st.aegisT = Math.max(0, (st.aegisT || 0) - dt);
    const has = pw.zeus || pw.atena, can = has && ATK_SCENES.indexOf(name) !== -1;
    powerButton(can && !st.cut);
    // escudo de Atena: cúpula dourada
    if (st.aegisT > 0) { const p = player(rs); if (p) { if (!st.aegisG) { st.aegisG = new PIXI.Graphics(); st.aegisG.zIndex = 14; fxLayer(rs).addChild(st.aegisG); } const g = st.aegisG; g.clear(); g.lineStyle(6, 0xffd36a, 0.5 + 0.3 * Math.sin(now() * 10)); g.beginFill(0xfff0a0, 0.12); g.drawEllipse(cx(p), p.getY() + 100, 120, 150); g.endFill(); g.lineStyle(0); } }
    else if (st.aegisG) { st.aegisG.clear(); }
    const pressed = input.wasKeyJustPressed(82) || AGE._powerTap; AGE._powerTap = false;
    if (!pressed || !can || st.cut || st.dlg || st.dead || st.quiz) return;
    if (pw.zeus && e.cdZ <= 0) return zeusStrike(rs);
    if (pw.atena && e.cdA <= 0) { e.cdA = 25; st.aegisT = 4; SFX.heal(); flashScreen('#fff3c4'); toast('ESCUDO DE ATENA: 4 segundos sem levar dano!', 1.6); return; }
    SFX.deny(); toast('Poder recarregando: ' + (pw.zeus ? 'Zeus ' + Math.ceil(e.cdZ) + 's' : '') + (pw.atena ? '  Atena ' + Math.ceil(e.cdA) + 's' : ''), 1.4);
  }
  function zeusStrike(rs) {
    const st = rs.__age, e = E(), p = player(rs), layer = rs.getLayer('');
    e.cdZ = 40; SFX.bigHit(); flashScreen('#fffbe0'); shake(rs, 14, 0.5); toast('RELÂMPAGO SUPREMO!', 1.4);
    const L = layer.getCameraX() - layer.getCameraWidth() / 2, R = L + layer.getCameraWidth();
    const holder = st.boss2 || (st.boltB = st.boltB || { fx2: [] });
    holder.fx2 = holder.fx2 || []; if (st.boss2) st.boltB = st.boltB || { fx2: [] };
    (st.enemies || []).forEach((en) => { if (en.state === 'dead') return; const x = cx(en.o); if (x < L || x > R) return; holder.fx2.push({ k: 'bolt', x, y: GY, t: 0 }); try { en.o.getBehavior('Health').Hit(3, false, false, null); } catch (err) {} });
    if (st.boss2 && st.boss2.active) { holder.fx2.push({ k: 'bolt', x: st.boss2.x, y: GY, t: 0 }); st.boss2.inv = 0; hurtBoss(rs, st.boss2, playerDmg() * 5, 'power'); }
    if (!st.boss2) { st.boltTicker = 0.5; }
  }

  // ================================================================ ATENA no Caminho dos Deuses (sprite) e enigma com poder
  function upgradeHubAtena(rs) {
    const st = rs.__age; if (!st.atena || st.atenaSpr) return;
    st.atena.s.visible = false;
    const s = godSprite(rs, 'atena', 1.25); if (!s) return; s.x = 120; s.y = GY; s.zIndex = 9; st.atenaSpr = s;
    if (st.atena.label) st.atena.label.y = GY - s.height - 10;
  }

  // ================================================================ HADES (sprite e ataques novos)
  function startHadesBoss2(rs) {
    const st = rs.__age; st.had.phase = 'boss'; st.had.wisps = [];
    st.arenaWall = platform(rs, HAD.arenaL - 80, 380, 60, 600, 0x2a2238);
    PLAYER_BOUNDS.reino_hades = [HAD.arenaL - 20, HAD.arenaR - 60];
    const B = godBoss(rs, 'hades', { name: 'HADES, DEUS DO SUBMUNDO', x: HAD.arenaR - 260, hp: { facil: 30, normal: 42, dificil: 56 }, face: -1, float: 90, sc: 1.75, boxFloat: true });
    B.onDie = (rs2) => { darkOverlay(false); PLAYER_BOUNDS.reino_hades = null; finishRealm(rs2, 'hades', [{ wait: 0.8 }, { fn: () => SFX.fanfare() }, { title: 'HADES FOI VENCIDO!', sub: 'VOCÊ GANHOU O ELMO DAS TREVAS', dur: 3 },
      { say: 'HADES: "Está bem, mortal... leve o elmo. Ares prometeu coisas que não podia cumprir."', dur: 4 },
      { say: 'O Elmo das Trevas protege você: +2 corações dourados para sempre!', dur: 3.4 },
      { say: 'No mito, Hades não era um deus do mal: ele governava o mundo dos mortos com justiça.', dur: 4 }]); };
    cutscene(rs, [{ cam: HAD.arenaR - 300, dur: 1.2 }, { fn: () => { SFX.roar(); shake(rs, 6, 0.8); darkOverlay(true, 'radial-gradient(ellipse at center, rgba(40,0,60,0) 40%, rgba(30,0,50,.55) 100%)'); } },
      { say: 'HADES: "Um vivo no meu reino? Ares disse que você viria. Fique... para sempre!"', dur: 3.6 },
      { say: 'Dica: fuja das CORRENTES que saem do chão, destrua as ESFERAS com a lança e ataque quando ele descer. No DOMÍNIO DAS ALMAS, corra para longe do centro!', dur: 5.2 }, { cam: 'player', dur: 0.8 }], () => { B.active = true; B.state = 'float'; B.st = 1.5; });
  }
  function updateHadesBoss2(rs, dt) {
    const st = rs.__age, B = st.boss2, p = player(rs); if (!B || !p) return;
    const t = now(), pc = cx(p); B.t += dt; B.hurtT -= dt; B.inv -= dt;
    bossFx(rs, B, dt); fx2(rs, B, dt); statusTick(rs, dt); poseGod(B, t);
    if (Math.random() < 0.25) burst(rs, B.x + rand(-80, 80), B.y - B.float - rand(80, 400), { n: 1, color: [0x9a3aff, 0x4ab0ff], speed: 40, life: 0.8, grav: -80, size: 5 });
    if (B.dead) return;
    if (!B.active) return;
    B.st -= dt; B.face = pc < B.x ? -1 : 1;
    const L = HAD.arenaL + 60, R = HAD.arenaR - 60, rage = B.hp < B.hpMax / 2;
    if (!B.dom1 && B.hp < B.hpMax * 0.6) { B.dom1 = true; B.state = 'domain'; B.st = 5; }
    else if (!B.dom2 && B.hp < B.hpMax * 0.25) { B.dom2 = true; B.state = 'domain'; B.st = 5; }
    if (B.state === 'domain') {
      if (!B.domOn) { B.domOn = true; SFX.roar(); shake(rs, 10, 1); toast('DOMÍNIO DAS ALMAS! Corra para longe do centro!', 2.2); darkOverlay(true, 'radial-gradient(ellipse at center, rgba(60,0,90,.15) 20%, rgba(10,0,20,.8) 100%)'); B.fx2.push({ k: 'vortex', x: B.x, y: GY - 120, r: 170, pull: 150, dur: 4.6, t: 0, col: 0x9a3aff }); for (let k = 0; k < 3; k++) B.fx.push({ k: 'orb', x: B.x, y: B.y - 300, vx: rand(-260, 260), vy: -200, max: 170, col: 0x6a3aff, t: 0 }); }
      B.float += (40 - B.float) * Math.min(1, dt * 2);
      if (B.st <= 0) { B.domOn = false; darkOverlay(true, 'radial-gradient(ellipse at center, rgba(40,0,60,0) 40%, rgba(30,0,50,.55) 100%)'); B.state = 'land'; B.st = 2.6; toast('Hades está cansado! ATAQUE!', 1.4); }
      return;
    }
    if (B.state === 'float') {
      B.float += (170 + Math.sin(t * 2) * 30 - B.float) * Math.min(1, dt * 3);
      B.x += (clamp(pc + (B.x > pc ? 380 : -380), L + 120, R - 120) - B.x) * Math.min(1, dt * 0.8);
      if (B.st <= 0) {
        const r = Math.random();
        if (r < 0.32) { B.state = 'orbs'; B.st = 1; for (let k = 0; k < (rage ? 4 : 3); k++) B.fx.push({ k: 'orb', x: B.x, y: B.y - B.float - 200, vx: rand(-200, 200), vy: rand(-200, -50), max: rage ? 230 : 190, col: 0x6a3aff, t: 0 }); SFX.shoot(); }
        else if (r < 0.62) { B.state = 'chains'; B.st = 1.6; SFX.warn(); for (let k = 0; k < (rage ? 4 : 3); k++) B.fx2.push({ k: 'chain', x: k === 0 ? pc : clamp(pc + (k % 2 ? 1 : -1) * k * 170, L, R), t: 0, warn: 0.75 + k * 0.12 }); }
        else if (r < 0.8 && aliveFoes(rs) < 3) { B.state = 'summon'; B.st = 1.2; SFX.roar(); for (let k = 0; k < (rage ? 3 : 2); k++) { const x = clamp(pc + (k % 2 ? 1 : -1) * rand(250, 420), L + 40, R - 40); burst(rs, x, GY - 10, { n: 16, color: [0x5a4a3a, 0xe8e8d8], speed: 240, life: 0.6, angle: -Math.PI / 2, spread: 1, grav: 500, size: 6 }); spawnFoe(rs, k % 2 ? 'inimigo2' : 'inimigo', x, { tint: '225;225;205', hp: 2 }); } toast('INVOCAR MORTOS!', 1.2); }
        else { B.state = 'land'; B.st = 2.4; toast('Hades desceu! ATAQUE!', 1.2); }
      }
    } else if (B.state === 'land') {
      B.float += (0 - B.float) * Math.min(1, dt * 5);
      if (Math.abs(pc - B.x) < 150) bossHitPlayer(rs, B, { min: [B.x - 80, GY - 300], max: [B.x + 80, GY] }, 1);
      if (B.st <= 0) { B.state = 'float'; B.st = rage ? 1 : 1.6; }
    } else if (B.st <= 0) { B.state = 'float'; B.st = rage ? 1.2 : 1.8; }
  }

  // ================================================================ POSEIDON (sprite e ataques novos)
  function startPoseidonBoss2(rs) {
    const st = rs.__age; st.pos.phase = 'poseidon';
    st.arenaWall = platform(rs, POS.arenaL - 80, 380, 60, 600, 0x6a5a48);
    PLAYER_BOUNDS.reino_poseidon = [POS.arenaL - 20, POS.arenaR];
    const B = godBoss(rs, 'poseidon', { name: 'POSEIDON, DEUS DOS MARES', x: POS.arenaR + 260, hp: { facil: 32, normal: 46, dificil: 60 }, face: -1, sc: 2.3, rise: 0 });
    B.y = GY + 520;
    B.box = () => B.slamT > 0 ? { min: [B.tx - 120, GY - 120], max: [B.tx + 120, GY] } : { min: [B.x - 220, B.y - 560], max: [B.x + 220, B.y - 60] };
    B.guard = (how) => how === 'spear' && !(B.slamT > 0);
    B.guardMsg = 'Poseidon está no mar: use FLECHAS, ou ataque o tridente quando ele bater no cais!';
    B.tri = new PIXI.Graphics(); B.tri.zIndex = 12; fxLayer(rs).addChild(B.tri);
    B.onDie = (rs2) => { darkOverlay(false); PLAYER_BOUNDS.reino_poseidon = null; finishRealm(rs2, 'poseidon', [{ wait: 0.8 }, { fn: () => SFX.fanfare() }, { title: 'POSEIDON SE RENDEU!', sub: 'VOCÊ GANHOU O TRIDENTE', dur: 3 },
      { say: 'POSEIDON: "Eu perdi Atenas para Atena há muito tempo... e Ares usou minha raiva. Leve o tridente."', dur: 4.4 },
      { say: 'O Tridente fortalece suas flechas: agora elas causam o dobro de dano!', dur: 3.4 },
      { say: 'Os gregos rezavam a Poseidon antes de cada viagem pelo mar — e o mar era a vida de Atenas.', dur: 4 }]); };
    cutscene(rs, [{ cam: POS.arenaR - 100, dur: 1.4 }, { fn: () => { SFX.roar(); shake(rs, 12, 1.4); darkOverlay(true, 'linear-gradient(rgba(10,20,40,.55), rgba(10,30,60,.15))'); } }, { say: 'O céu escurece, o mar se levanta... POSEIDON surge das ondas!', dur: 3 },
      { say: 'POSEIDON: "Atena sempre roubou o que era meu! Ares me prometeu vingança!"', dur: 3.6 },
      { say: 'Dica: FLECHAS (F) acertam Poseidon. PULE o tridente rasteiro, fuja do REDEMOINHO e, no TSUNAMI, segure o ESCUDO virado para o mar!', dur: 5.2 }, { cam: 'player', dur: 0.8 }], () => { B.active = true; B.state = 'idle'; B.st = 1.5; });
  }
  function drawTrident(g, x, y, ang) {
    g.clear(); const c = Math.cos(ang), s = Math.sin(ang), L = 300, ex = x + c * L, ey = y + s * L;
    g.lineStyle(14, 0xc8962e); g.moveTo(x, y); g.lineTo(ex, ey); g.lineStyle(0);
    g.beginFill(0x8ae8ff); const px = -s, py = c;
    [-1, 0, 1].forEach((k) => g.drawPolygon([ex + px * k * 34 - c * 10, ey + py * k * 34 - s * 10, ex + px * k * 34 + c * (k ? 60 : 80), ey + py * k * 34 + s * (k ? 60 : 80), ex + px * (k * 34 + 10) - c * 10, ey + py * (k * 34 + 10) - s * 10]));
    g.drawRect(ex - 40, ey - 6, 80, 12); g.endFill();
  }
  function updatePoseidonBoss2(rs, dt) {
    const st = rs.__age, B = st.boss2, p = player(rs); if (!B || !p) return;
    const t = now(), pc = cx(p); B.t += dt; B.hurtT -= dt; B.inv -= dt; B.slamT = (B.slamT || 0) - dt;
    B.rise += ((B.dead ? 0 : 1) - B.rise) * Math.min(1, dt * 1.2);
    B.y = GY + 520 - B.rise * 420; B.face = -1;
    bossFx(rs, B, dt); fx2(rs, B, dt); statusTick(rs, dt); poseGod(B, t);
    if (Math.random() < 0.4) burst(rs, B.x + rand(-260, 260), GY - 20, { n: 1, color: [0xbfe8ff, 0xffffff], speed: 90, life: 0.5, angle: -Math.PI / 2, spread: 0.8, grav: 300, size: 5 });
    if (B.slamT > 0) drawTrident(B.tri, B.x - 120, B.y - 420, Math.atan2(GY - 60 - (B.y - 420), B.tx - (B.x - 120)) - 0.05);
    else if (B.state === 'thrust') drawTrident(B.tri, B.x - 140 - Math.min(1, B.anim || 0) * (B.x - 140 - (POS.arenaL + 60)), GY - 40, Math.PI);
    else B.tri.clear();
    if (B.dead) { B.tri.clear(); return; }
    if (!B.active) return;
    B.st -= dt; const L = POS.arenaL, R = POS.arenaR, rage = B.hp < B.hpMax / 2;
    if (!B.tsu && B.hp < B.hpMax * 0.5) { B.tsu = true; B.state = 'tsunami'; B.st = 3.2; SFX.roar(); shake(rs, 10, 1.5); toast('TSUNAMI! Segure o ESCUDO (Q) virado para o mar!', 2.6); B.fx2.push({ k: 'mark', t: 0, dur: 2.8, col: 0x5ac8ff, dmg: 3, okMsg: 'O escudo segurou o tsunami!' }); }
    if (B.state === 'tsunami') {
      const g = st.fxG2; const k = Math.min(1, (3.2 - B.st) / 3); g.beginFill(0x2a7ab0, 0.75); g.drawRect(R + 300 - k * (R - L + 400), GY - 420, 3000, 520); g.endFill(); g.beginFill(0xffffff, 0.6); g.drawRect(R + 300 - k * (R - L + 400), GY - 430, 3000, 18); g.endFill();
      if (B.st <= 0) { B.state = 'idle'; B.st = 1.5; }
      return;
    }
    if (B.state === 'idle' && B.st <= 0) {
      const r = Math.random();
      if (r < 0.25) { B.state = 'wave'; B.st = rage ? 2.4 : 3; SFX.whoosh(); toast('ONDA GIGANTE! Suba num caixote ou pule!', 1.6); B.fx.push({ k: 'wave', x: R + 40, v: rage ? -520 : -440, h: 120, t: 0, min: L - 100, max: R + 100, dmg: 2, col: 0x3a8ac0 }); }
      else if (r < 0.45) { B.state = 'thrust'; B.st = 1.6; B.anim = 0; SFX.warn(); toast('Tridente rasteiro: PULE!', 1); }
      else if (r < 0.65) { B.state = 'whirl'; B.st = 2; SFX.whoosh(); B.fx2.push({ k: 'vortex', x: clamp(pc + rand(-120, 120), L + 100, R - 60), y: GY - 90, r: 120, pull: 160, dur: 3.6, t: 0, col: 0x5ac8ff }); toast('REDEMOINHO!', 1); }
      else { B.state = 'slam'; B.st = 0.8; B.tx = clamp(pc, L + 100, R - 100); toast('O tridente vai descer!', 1); }
    } else if (B.state === 'thrust') {
      B.anim = Math.max(0, (1.6 - B.st - 0.6) * 2.2);
      if (B.anim > 0 && B.anim < 1.2) { const tipX = B.x - 140 - Math.min(1, B.anim) * (B.x - 140 - (POS.arenaL + 60)) - 300; const feet = feetY(rs, p, p.getBehavior('PlatformerObject')); if (pc > tipX && feet > GY - 70 && now() - (B.lastHit || 0) > 1) { if (damagePlayer(rs, 2, B.x, 'melee')) B.lastHit = now(); } }
      if (B.st <= 0) { B.state = 'idle'; B.st = rage ? 0.9 : 1.4; }
    } else if (B.state === 'slam') {
      if (B.st <= 0 && !(B.slamT > 0) && !B.slammed) { B.slammed = true; B.slamT = 2.4; SFX.bigHit(); shake(rs, 12, 0.4); bossHitPlayer(rs, B, { min: [B.tx - 90, GY - 200], max: [B.tx + 90, GY] }, 2); toast('Ataque o tridente agora!', 1.4); }
      if (B.slammed && B.slamT <= 0) { B.slammed = false; B.state = 'idle'; B.st = rage ? 0.8 : 1.4; }
    } else if (B.state !== 'idle' && B.st <= 0) { B.state = 'idle'; B.st = rage ? 0.9 : 1.5; }
    if (Math.random() < dt * 0.45 && !(B.slamT > 0)) foeShot(rs, B.x - 220, GY - 460, -1, { speed: 620 });
  }

  // ================================================================ CAPÍTULO VIII — O BOSQUE DE ÁRTEMIS
  const ART = { arenaL: 3300, arenaR: 4500 };
  function forestBg(rs) {
    const layer = fxLayer(rs); realmSky(rs, 0x0a1430, 0x1a3050, 0x2a4a3a, true);
    const g = new PIXI.Graphics(); g.zIndex = -90000; layer.addChild(g);
    g.beginFill(0xf0f0d0); g.drawCircle(1800, 200, 90); g.endFill(); g.beginFill(0xf0f0d0, 0.15); g.drawCircle(1800, 200, 180); g.endFill();
    for (let layerK = 0; layerK < 2; layerK++) for (let x = -900; x < 5200; x += layerK ? 150 : 230) {
      const h = rand(380, 620) - layerK * 120, col = layerK ? 0x10261a : 0x0a1a12, tx = x + rand(-40, 40);
      g.beginFill(0x1a120a); g.drawRect(tx - 12, GY - h * 0.35, 24, h * 0.35); g.endFill();
      g.beginFill(col); g.drawPolygon([tx - 90, GY - h * 0.3, tx, GY - h, tx + 90, GY - h * 0.3]); g.drawPolygon([tx - 70, GY - h * 0.55, tx, GY - h * 1.05, tx + 70, GY - h * 0.55]); g.endFill();
    }
    realmFloor(rs, -1000, 5400, 0x1a2a12, 0x3a5a2a);
    const gr = new PIXI.Graphics(); gr.zIndex = -10000; layer.addChild(gr);
    gr.beginFill(0x4a7a3a); for (let x = -900; x < 5200; x += 22) gr.drawPolygon([x, GY, x + 6, GY - rand(12, 30), x + 12, GY]); gr.endFill();
  }
  function setupArtemis(rs) {
    const st = rs.__age, layer = fxLayer(rs); st.enemies = []; st.apples = [];
    forestBg(rs);
    st.fxG = new PIXI.Graphics(); st.fxG.zIndex = 12; layer.addChild(st.fxG);
    st.fireflies = []; for (let i = 0; i < 40; i++) st.fireflies.push({ x: rand(-800, 5000), y: rand(500, 940), ph: rand(0, 6) });
    st.ffG = new PIXI.Graphics(); st.ffG.zIndex = 5; layer.addChild(st.ffG);
    platform(rs, 1500, 840, 200, 36, 0x4a3a22); platform(rs, ART.arenaL + 200, 820, 180, 36, 0x4a3a22); platform(rs, ART.arenaR - 380, 820, 180, 36, 0x4a3a22);
    st.art = { phase: 'explore', spawned: {}, targets: [] };
    // alvos de treino de Ártemis
    [700, 1100, 2300, 2700].forEach((x) => { const g = new PIXI.Graphics(); g.zIndex = 6; layer.addChild(g); st.art.targets.push({ x, y: 925, g, hit: false }); });
    const p = player(rs); if (p) p.setX(-250);
    realmIntro(rs, 'VII', [
      { say: 'Um bosque sagrado à luz da lua. Aqui caça Ártemis, irmã gêmea de Apolo e deusa da caça e da natureza.', dur: 4.4 },
      { say: 'Ares convenceu Ártemis de que os humanos iam destruir as florestas dela.', dur: 3.6 },
      { say: 'Uma voz entre as árvores: "Prove que tem boa mira, mortal. Acerte meus alvos com flechas!"', dur: 4 },
    ], () => toast('Acerte os 4 alvos com flechas (F). Cuidado com os caçadores!', 3));
  }
  function updateArtemis(rs, dt, input) {
    const st = rs.__age, A = st.art, p = player(rs); if (!A || !p) return;
    const t = now(), pc = cx(p);
    const ff = st.ffG; ff.clear(); st.fireflies.forEach((f) => { const a = 0.4 + 0.6 * Math.abs(Math.sin(t * 2 + f.ph)); ff.beginFill(0xd8ff8a, a); ff.drawCircle(f.x + Math.sin(t + f.ph) * 20, f.y + Math.cos(t * 0.8 + f.ph) * 14, 4); ff.endFill(); });
    A.targets.forEach((T) => {
      const g = T.g; g.clear(); if (T.hit) return;
      g.beginFill(0x6a4a24); g.drawRect(T.x - 5, T.y, 10, GY - T.y); g.endFill();
      [[46, 0xffffff], [34, 0xd04040], [22, 0xffffff], [10, 0xd04040]].forEach(([r, c]) => { g.beginFill(c); g.drawCircle(T.x, T.y, r); g.endFill(); });
      const spear = st.matk && st.matk.t < 0.25 && Math.sign(T.x - pc) === (p.isFlippedX() ? -1 : 1) && Math.abs(T.x - pc) < playerReach() + 30;
      const hitNow = spear || (st.arrows || []).some((a) => a.s && Math.abs(a.s.x - T.x) < 50 && Math.abs(a.s.y - T.y) < 75);
      [hitNow].forEach((a) => { if (!T.hit && a) { T.hit = true; SFX.itemGet(); addXP(rs, 10); burst(rs, T.x, T.y, { n: 16, color: [0xffffff, 0xd04040, 0xffd36a], speed: 260, life: 0.5, size: 6 }); toast('Na mosca! (' + A.targets.filter((x) => x.hit).length + '/4)', 1.2); } });
    });
    [[1300, 3], [2500, 3]].forEach(([x, n], i) => { if (!A.spawned[i] && pc > x) { A.spawned[i] = 1; for (let k = 0; k < n + Math.max(0, D().hp - 1); k++) spawnFoe(rs, k % 2 ? 'inimigo2' : 'inimigo', pc + 650 + k * 150, { tint: '140;200;120' }); toast('Caçadores de Ártemis!', 1.6); } });
    const hits = A.targets.filter((x) => x.hit).length;
    if (A.phase === 'explore') {
      memHud('BOSQUE DE ÁRTEMIS  •  ALVOS: ' + hits + '/4');
      if (pc > ART.arenaL - 200 && hits < 4) { p.setX(ART.arenaL - 260); if (!A.warnT || t - A.warnT > 3) { A.warnT = t; toast('Uma flecha verde crava no chão: "Primeiro, os alvos!" (' + hits + '/4) — siga a seta verde.', 2.6); } }
      if (pc > ART.arenaL + 100 && hits >= 4) startArtemisBoss(rs);
    } else if (A.phase === 'boss') { memHud(''); updateArtemisBoss(rs, dt); }
  }
  function startArtemisBoss(rs) {
    const st = rs.__age; st.art.phase = 'boss';
    st.arenaWall = platform(rs, ART.arenaL - 80, 380, 60, 600, 0x2a3a22);
    PLAYER_BOUNDS.reino_artemis = [ART.arenaL - 20, ART.arenaR - 40];
    const B = godBoss(rs, 'artemis', { name: 'ÁRTEMIS, DEUSA DA CAÇA', x: ART.arenaR - 420, hp: { facil: 26, normal: 36, dificil: 48 }, face: -1, sc: 1.9 });
    B.onDie = (rs2) => { PLAYER_BOUNDS.reino_artemis = null; finishRealm(rs2, 'artemis', [{ wait: 0.8 }, { fn: () => SFX.fanfare() }, { title: 'ÁRTEMIS BAIXOU O ARCO', sub: 'VOCÊ GANHOU O ARCO DE ÁRTEMIS', dur: 3 },
      { say: 'ÁRTEMIS: "Você caça com honra, mortal. Ares mentiu: vocês não querem destruir as florestas."', dur: 4.4 },
      { say: 'O Arco de Ártemis dispara TRÊS flechas de uma vez!', dur: 3 },
      { say: 'Os gregos honravam Ártemis como protetora dos animais, das florestas e das crianças.', dur: 3.8 }]); };
    cutscene(rs, [{ cam: ART.arenaR - 300, dur: 1.2 }, { fn: () => SFX.horn() }, { say: 'ÁRTEMIS: "Boa mira. Agora veja se consegue fugir da caçadora!"', dur: 3.4 },
      { say: 'Dica: quando aparecer a MARCA DA CAÇA em você, segure o ESCUDO (Q) virado para ela! Cuidado também com a CHUVA DE FLECHAS e com a corça.', dur: 5 }, { cam: 'player', dur: 0.8 }], () => { B.active = true; B.state = 'aim'; B.st = 1.4; });
  }
  function updateArtemisBoss(rs, dt) {
    const st = rs.__age, B = st.boss2, p = player(rs); if (!B || !p) return;
    const t = now(), pc = cx(p); B.t += dt; B.hurtT -= dt; B.inv -= dt;
    bossFx(rs, B, dt); fx2(rs, B, dt); statusTick(rs, dt); poseGod(B, t);
    if (B.dead || !B.active) return;
    B.st -= dt; const L = ART.arenaL + 60, R = ART.arenaR - 60, rage = B.hp < B.hpMax / 2;
    if (B.state !== 'leap') B.face = pc < B.x ? -1 : 1;
    if (B.state === 'aim') {
      const g = st.fxG2; if (g) { g.lineStyle(2, 0x7aff9a, 0.4 + 0.4 * Math.sin(t * 20)); g.moveTo(B.x, B.y - 240); g.lineTo(pc, p.getY() + 90); g.lineStyle(0); }
      if (B.st <= 0) {
        const n = rage ? 3 : 1; for (let k = 0; k < n; k++) setTimeout(() => { if (curScene === rs && B.active) { const dx = cx(p) - B.x, dy = (p.getY() + 90) - (B.y - 240), d = Math.hypot(dx, dy) || 1; B.fx2.push({ k: 'proj', kind: 'arrow', x: B.x, y: B.y - 240, vx: dx / d * 1000, vy: dy / d * 1000, t: 0, dmg: 1 }); SFX.shoot(); } }, k * 180);
        B.state = 'pick'; B.st = 0.8;
      }
    } else if (B.state === 'pick') {
      if (B.st <= 0) {
        const r = Math.random();
        if (r < 0.3) { B.state = 'aim'; B.st = rage ? 0.9 : 1.3; }
        else if (r < 0.5) { B.state = 'rain'; B.st = 2; SFX.warn(); toast('CHUVA DE FLECHAS!', 1.2); for (let k = 0; k < (rage ? 8 : 6); k++) B.fx.push({ k: 'drop', x: k === 0 ? pc : rand(L, R), t: 0, warn: 0.6 + k * 0.15, col: 0x7aff9a, dmg: 1 }); }
        else if (r < 0.7) { B.state = 'leap'; B.st = 0.9; B.from = B.x; B.to = B.x > (L + R) / 2 ? L + 120 : R - 120; SFX.whoosh(); }
        else if (r < 0.85) { B.state = 'mark'; B.st = 3; SFX.warn(); toast('MARCA DA CAÇA! Escudo virado para Ártemis!', 2); B.fx2.push({ k: 'mark', t: 0, dur: 2.4, col: 0x7aff9a, dmg: 3, okMsg: 'Você bloqueou a flecha da caçadora!' }); }
        else { B.state = 'deer'; B.st = 2; SFX.horn(); toast('A corça sagrada investe!', 1.2); B.deer = { x: B.x > pc ? R + 60 : L - 60, v: B.x > pc ? -720 : 720 }; }
      }
    } else if (B.state === 'leap') {
      const k = 1 - Math.max(0, B.st) / 0.9; B.x = B.from + (B.to - B.from) * k; B.y = GY - Math.sin(k * Math.PI) * 260; B.face = B.to > B.from ? -1 : 1;
      if (B.st <= 0) { B.y = GY; B.state = 'aim'; B.st = 0.8; }
    } else if (B.state === 'deer') {
      const d = B.deer, g = st.fxG2; d.x += d.v * dt;
      if (g) { g.beginFill(0xf0f0e8); g.drawRoundedRect(d.x - 70, GY - 130, 140, 70, 30); g.drawRect(d.x - 60, GY - 70, 16, 70); g.drawRect(d.x + 44, GY - 70, 16, 70); g.drawRoundedRect(d.x + Math.sign(d.v) * 70 - 20, GY - 190, 40, 70, 14); g.endFill(); g.lineStyle(5, 0xd8c8a0); g.moveTo(d.x + Math.sign(d.v) * 70, GY - 190); g.lineTo(d.x + Math.sign(d.v) * 50, GY - 240); g.moveTo(d.x + Math.sign(d.v) * 80, GY - 190); g.lineTo(d.x + Math.sign(d.v) * 100, GY - 240); g.lineStyle(0); }
      bossHitPlayer(rs, B, { min: [d.x - 70, GY - 130], max: [d.x + 70, GY] }, 1);
      if (B.st <= 0 || d.x < L - 200 || d.x > R + 200) { B.state = 'aim'; B.st = 1; }
    } else if (B.st <= 0) { B.state = 'pick'; B.st = 0.5; }
  }

  // ================================================================ CAPÍTULO X — O JARDIM DE AFRODITE
  const AFR = { arenaL: 3000, arenaR: 4200 };
  function setupAfrodite(rs) {
    const st = rs.__age, layer = fxLayer(rs); st.enemies = []; st.apples = [];
    realmSky(rs, 0xff9ac8, 0xffc8d8, 0xfff0e0, false);
    const g = new PIXI.Graphics(); g.zIndex = -90000; layer.addChild(g);
    g.beginFill(0xffffff, 0.7); for (let i = 0; i < 12; i++) g.drawEllipse(rand(-800, 5000), rand(150, 450), rand(140, 260), rand(30, 50)); g.endFill();
    for (let x = -700; x < 5000; x += 420) { g.beginFill(0xf1ebdc); g.drawRect(x, 560, 40, 420); g.endFill(); g.beginFill(0x6aa04a); for (let k = 0; k < 6; k++) g.drawCircle(x + 20 + rand(-30, 30), 560 + k * 60, 26); g.endFill(); g.beginFill(0xff5a8a); for (let k = 0; k < 8; k++) g.drawCircle(x + 20 + rand(-34, 34), 560 + rand(0, 380), 8); g.endFill(); }
    g.beginFill(0xe6dfcc); g.drawRect(1900, 860, 260, 117); g.endFill(); g.beginFill(0x8ac8f0); g.drawRect(1915, 860, 230, 20); g.endFill(); g.beginFill(0xf1ebdc); g.drawRect(2010, 700, 40, 160); g.drawCircle(2030, 690, 30); g.endFill(); // fonte
    realmFloor(rs, -1000, 5200, 0xb8a888, 0xe8d8c0);
    const fl = new PIXI.Graphics(); fl.zIndex = -10000; layer.addChild(fl);
    for (let x = -900; x < 5000; x += 34) { fl.beginFill(0x4a8a3a); fl.drawRect(x, GY - 22, 4, 22); fl.endFill(); fl.beginFill([0xff5a8a, 0xffd36a, 0xffffff, 0xc86aff][Math.floor(rand(0, 4))]); fl.drawCircle(x + 2, GY - 24, 7); fl.endFill(); }
    st.fxG = new PIXI.Graphics(); st.fxG.zIndex = 12; layer.addChild(st.fxG);
    st.doves = []; for (let i = 0; i < 10; i++) st.doves.push({ x: rand(-800, 5000), y: rand(150, 500), v: rand(60, 120) });
    st.doveG = new PIXI.Graphics(); st.doveG.zIndex = -80000; layer.addChild(st.doveG);
    platform(rs, AFR.arenaL + 180, 830, 170, 36, 0xe6dfcc); platform(rs, AFR.arenaR - 360, 830, 170, 36, 0xe6dfcc);
    st.afr = { phase: 'explore', spawned: {} };
    const p = player(rs); if (p) p.setX(-250);
    realmIntro(rs, 'IX', [
      { say: 'O Jardim de Afrodite, deusa do amor e da beleza. Rosas, pombas e um perfume doce no ar.', dur: 4 },
      { say: 'No mito, Afrodite era a amada de Ares. Ela vai defendê-lo... com encantos.', dur: 3.8 },
      { say: 'Cuidado: os guardas do jardim estão encantados e não sabem o que fazem.', dur: 3.4 },
    ], () => toast('Atravesse o jardim até Afrodite.', 2.4));
  }
  function updateAfrodite(rs, dt, input) {
    const st = rs.__age, A = st.afr, p = player(rs); if (!A || !p) return;
    const t = now(), pc = cx(p);
    const dg = st.doveG; dg.clear(); st.doves.forEach((d) => { d.x += d.v * dt; if (d.x > 5200) d.x = -900; const w = Math.sin(t * 10 + d.x) * 8; dg.beginFill(0xffffff); dg.drawEllipse(d.x, d.y, 18, 9); dg.drawPolygon([d.x - 6, d.y, d.x + 6, d.y, d.x, d.y - 16 - w]); dg.endFill(); });
    if (Math.random() < 0.15) burst(rs, pc + rand(-900, 900), 300, { n: 1, color: [0xff9ac8, 0xffc8e0], speed: 40, life: 3, grav: 60, size: 5 });
    [[800, 3], [1900, 3]].forEach(([x, n], i) => { if (!A.spawned[i] && pc > x) { A.spawned[i] = 1; for (let k = 0; k < n + Math.max(0, D().hp - 1); k++) spawnFoe(rs, k % 2 ? 'inimigo2' : 'inimigo', pc + 650 + k * 150, { tint: '255;170;210' }); toast('Guardas encantados!', 1.6); } });
    if (A.phase === 'explore') { memHud('JARDIM DE AFRODITE ▶'); if (pc > AFR.arenaL + 120) startAfroditeBoss(rs); }
    else if (A.phase === 'boss') { memHud(''); updateAfroditeBoss(rs, dt); }
  }
  function startAfroditeBoss(rs) {
    const st = rs.__age; st.afr.phase = 'boss';
    st.arenaWall = platform(rs, AFR.arenaL - 80, 380, 60, 600, 0xe6dfcc);
    PLAYER_BOUNDS.reino_afrodite = [AFR.arenaL - 20, AFR.arenaR - 40];
    const B = godBoss(rs, 'afrodite', { name: 'AFRODITE, DEUSA DO AMOR', x: AFR.arenaR - 420, hp: { facil: 26, normal: 36, dificil: 48 }, face: -1, sc: 1.9, bob: 8 });
    B.onDie = (rs2) => { PLAYER_BOUNDS.reino_afrodite = null; finishRealm(rs2, 'afrodite', [{ wait: 0.8 }, { fn: () => SFX.fanfare() }, { title: 'AFRODITE SE ACALMOU', sub: 'VOCÊ GANHOU O CINTO DE AFRODITE', dur: 3 },
      { say: 'AFRODITE: "Ares só ama a guerra... talvez eu mereça alguém melhor. Leve meu cinto, herói."', dur: 4.4 },
      { say: 'O Cinto de Afrodite cura 1 coração a cada 20 segundos!', dur: 3.2 },
      { say: 'Os gregos contavam que Afrodite nasceu da espuma do mar, perto da ilha de Chipre.', dur: 3.8 }]); };
    cutscene(rs, [{ cam: AFR.arenaR - 300, dur: 1.2 }, { fn: () => SFX.heal() }, { say: 'AFRODITE: "Que herói bonito... Seria uma pena machucar você. Venha cá!"', dur: 3.4 },
      { say: 'Dica: os CORAÇÕES encantam e puxam você até ela. Quando ela brilhar rosa (AURA DO AMOR), ataque para impedir a cura. PULE o ENCANTO DIVINO!', dur: 5.2 }, { cam: 'player', dur: 0.8 }], () => { B.active = true; B.state = 'flowers'; B.st = 1.2; });
  }
  function updateAfroditeBoss(rs, dt) {
    const st = rs.__age, B = st.boss2, p = player(rs); if (!B || !p) return;
    const t = now(), pc = cx(p); B.t += dt; B.hurtT -= dt; B.inv -= dt;
    bossFx(rs, B, dt); fx2(rs, B, dt); statusTick(rs, dt); poseGod(B, t);
    if (Math.random() < 0.2) burst(rs, B.x + rand(-80, 80), B.y - rand(60, 400), { n: 1, color: [0xff5aa0, 0xffc8e0], speed: 30, life: 1, grav: -60, size: 6 });
    if (B.dead || !B.active) return;
    B.st -= dt; B.face = pc < B.x ? -1 : 1; const L = AFR.arenaL + 60, R = AFR.arenaR - 60, rage = B.hp < B.hpMax / 2;
    if (B.state === 'aura') {
      const g = st.fxG2; if (g) { g.lineStyle(8, 0xff5aa0, 0.5 + 0.3 * Math.sin(t * 12)); g.drawEllipse(B.x, B.y - 220, 150, 250); g.lineStyle(0); }
      if (B.hurtT > 0.1) { B.state = 'idle'; B.st = 1; toast('Você interrompeu a cura!', 1.2); return; }
      B.healAcc = (B.healAcc || 0) + dt; if (B.healAcc > 0.5) { B.healAcc = 0; B.hp = Math.min(B.hpMax, B.hp + 1); bossBar(B.name, B.hp / B.hpMax); }
      if (B.st <= 0) { B.state = 'idle'; B.st = 1; }
      return;
    }
    if (B.state === 'idle' || B.st > 0) { if (B.st > 0) return; }
    const r = Math.random();
    if (r < 0.3) { B.state = 'flowers'; B.st = 1.6; for (let k = 0; k < (rage ? 9 : 7); k++) B.fx2.push({ k: 'proj', kind: 'petal', x: B.x, y: B.y - 260, vx: B.face * rand(380, 620), vy: rand(-380, -120), g: 600, t: 0, dmg: 1, onHit: (r2) => { r2.__age.slowT = 2; toast('Pétalas grudentas: mais lento!', 1); } }); SFX.shoot(); }
    else if (r < 0.55) { B.state = 'kiss'; B.st = 1.6; SFX.heal(); B.fx2.push({ k: 'proj', kind: 'heart', x: B.x, y: B.y - 240, vx: B.face * 520, vy: 0, t: 0, dmg: 0, onHit: (r2) => { r2.__age.charmT = 2.2; toast('BEIJO ENCANTADO! Você anda até ela...', 1.6); } }); }
    else if (r < 0.75 && B.hp < B.hpMax * 0.9) { B.state = 'aura'; B.st = 3.2; toast('AURA DO AMOR: ela está se curando! Ataque!', 1.6); }
    else { B.state = 'divine'; B.st = 2; SFX.roar(); B.fx2.push({ k: 'pulse', x: B.x, y: GY - 200, r: 20, v: 700, max: 900, col: 0xff5aa0, t: 0 }); B.fx.push({ k: 'wave', x: B.x - 40, v: -600, h: 48, t: 0, min: L - 100, max: R + 100, dmg: 1, col: 0xff5aa0 }, { k: 'wave', x: B.x + 40, v: 600, h: 48, t: 0, min: L - 100, max: R + 100, dmg: 1, col: 0xff5aa0 }); toast('ENCANTO DIVINO: PULE a onda de corações!', 1.6); }
    if (Math.abs(pc - B.x) < 130) bossHitPlayer(rs, B, { min: [B.x - 70, GY - 300], max: [B.x + 70, GY] }, 1);
  }

  // ================================================================ ZEUS — o julgamento no Olimpo
  function startZeus(rs) {
    const st = rs.__age; st.oli.phase = 'zeus';
    if (st.aresSpr) st.aresSpr.spr.visible = false;
    PLAYER_BOUNDS.monte_olimpo = [-380, 2650];
    const B = godBoss(rs, 'zeus', { name: 'ZEUS, REI DOS DEUSES', x: 2000, hp: { facil: 34, normal: 46, dificil: 60 }, face: -1, sc: 1.9 });
    B.onDie = (rs2) => {
      AGE.story.realm = AGE.story.realm || {}; AGE.story.realm.zeus = true; E().pow = E().pow || {}; E().pow.zeus = 1; addXP(rs2, 150); darkOverlay(false);
      saveProgress(rs2, 'monte_olimpo', { notify: false });
      if (B.spr) B.spr.visible = false;
      cutscene(rs2, [{ wait: 0.6 }, { fn: () => { SFX.fanfare(); flashScreen('#fffbe0'); } }, { title: 'ZEUS RECONHECE SEU VALOR', sub: 'NOVO PODER: RELÂMPAGO SUPREMO (R / PODER)', dur: 3.4 },
        { say: 'ZEUS: "Ares mentiu para mim também. Você é digno, ' + HERO + '. Leve meu Relâmpago Supremo."', dur: 4.2 },
        { say: 'ZEUS: "E eu mesmo vou lançar raios contra Ares ao seu lado!"', dur: 3.2 },
        { fn: () => { if (st.aresSpr) { st.aresSpr.spr.visible = true; SFX.roar(); shake(rs2, 10, 1); } } }, { say: 'ARES: "Pai?! Traidor! Então eu mesmo acabo com isso!"', dur: 3.2 }], () => startAres(rs2));
    };
    cutscene(rs, [{ cam: 2000, dur: 1.2 }, { fn: () => { SFX.bigHit(); flashScreen('#fffbe0'); shake(rs, 12, 0.8); } },
      { say: 'ZEUS: "Ares diz que você é um traidor que roubou artefatos dos deuses. Prove o contrário... em combate!"', dur: 4.4 },
      { say: 'Dica: fuja dos RAIOS (círculos amarelos), PULE a onda do SALTO DIVINO e, no RELÂMPAGO SUPREMO, segure o ESCUDO virado para ele!', dur: 5.2 }, { cam: 'player', dur: 0.8 }], () => { B.active = true; B.state = 'walk'; B.st = 1.4; });
  }
  function updateZeus(rs, dt) {
    const st = rs.__age, B = st.boss2, p = player(rs); if (!B || !p) return;
    const t = now(), pc = cx(p); B.t += dt; B.hurtT -= dt; B.inv -= dt; B.charge = Math.max(0, (B.charge || 0) - dt);
    bossFx(rs, B, dt); fx2(rs, B, dt); statusTick(rs, dt); poseGod(B, t);
    if (Math.random() < 0.15) burst(rs, B.x + rand(-90, 90), B.y - rand(100, 450), { n: 1, color: [0xfff08a, 0x8ac8ff], speed: 60, life: 0.4, size: 4 });
    if (B.dead || !B.active) return;
    B.st -= dt; const L = -360, R = 2600, rage = B.hp < B.hpMax / 2;
    if (!B.supreme && B.hp < B.hpMax * 0.5) { B.supreme = true; B.state = 'supreme'; B.st = 3; B.charge = 2.6; SFX.warn(); darkOverlay(true, 'rgba(10,10,40,.55)'); toast('RELÂMPAGO SUPREMO! Escudo virado para Zeus!', 2.4); B.fx2.push({ k: 'mark', t: 0, dur: 2.6, col: 0xfff08a, dmg: 4, okMsg: 'O escudo aguentou o raio de Zeus!', onHit: () => flashScreen('#fffbe0') }); }
    if (B.state === 'supreme') { if (B.st <= 0) { darkOverlay(false); flashScreen('#fffbe0'); B.fx2.push({ k: 'bolt', x: pc, y: GY, t: 0 }); B.state = 'walk'; B.st = 1.5; } return; }
    if (B.state === 'walk') {
      B.face = pc < B.x ? -1 : 1; B.x = clamp(B.x + B.face * 130 * dt, L + 120, R - 120);
      if (Math.abs(pc - B.x) < 150) bossHitPlayer(rs, B, { min: [B.x - 90, GY - 380], max: [B.x + 90, GY] }, 1);
      if (B.st <= 0) {
        const r = Math.random();
        if (r < 0.4) { B.state = 'bolts'; B.st = 1.8; SFX.warn(); for (let k = 0; k < (rage ? 5 : 3); k++) B.fx.push({ k: 'pillar', x: k === 0 ? pc : clamp(pc + rand(-500, 500), L, R), t: 0, warn: 0.8 + k * 0.2, col: 0xfff08a, dmg: 2 }); }
        else if (r < 0.65) { B.state = 'storm'; B.st = 4; darkOverlay(true, 'rgba(20,20,50,.5)'); toast('TEMPESTADE!', 1.2); B.stormT = 0; }
        else { B.state = 'leap'; B.st = 1; B.from = B.x; B.to = clamp(pc, L + 120, R - 120); SFX.whoosh(); }
      }
    } else if (B.state === 'storm') {
      B.stormT -= dt; const g = st.fxG2; if (g) { g.lineStyle(2, 0x9ab8ff, 0.5); for (let k = 0; k < 40; k++) { const x = pc + rand(-1200, 1200), y = rand(-100, 1000); g.moveTo(x, y); g.lineTo(x - 10, y + 40); } g.lineStyle(0); }
      if (B.stormT <= 0) { B.stormT = rage ? 0.45 : 0.65; B.fx.push({ k: 'pillar', x: clamp(pc + rand(-300, 300), L, R), t: 0, warn: 0.6, col: 0xfff08a, dmg: 1 }); }
      if (B.st <= 0) { darkOverlay(false); B.state = 'walk'; B.st = 1.2; }
    } else if (B.state === 'leap') {
      const k = 1 - Math.max(0, B.st) / 1; B.x = B.from + (B.to - B.from) * k; B.y = GY - Math.sin(k * Math.PI) * 380;
      if (B.st <= 0) { B.y = GY; B.state = 'walk'; B.st = rage ? 0.8 : 1.4; SFX.bigHit(); shake(rs, 12, 0.4); B.fx2.push({ k: 'bolt', x: B.x, y: GY, t: 0 }); B.fx.push({ k: 'wave', x: B.x - 60, v: -620, h: 46, t: 0, min: L, max: R, dmg: 1, col: 0xfff08a }, { k: 'wave', x: B.x + 60, v: 620, h: 46, t: 0, min: L, max: R, dmg: 1, col: 0xfff08a }); bossHitPlayer(rs, B, { min: [B.x - 140, GY - 220], max: [B.x + 140, GY] }, 2); }
    } else if (B.st <= 0) { B.state = 'walk'; B.st = 1.2; }
  }
  // Zeus ajuda contra Ares
  function zeusHelp(rs, dt) {
    const st = rs.__age, B = st.boss2; if (!B || !B.active || !realmDone('zeus') || st.oli.phase !== 'boss') return;
    st.zeusHelpT = (st.zeusHelpT === undefined ? 8 : st.zeusHelpT) - dt;
    if (st.zeusHelpT <= 0) { st.zeusHelpT = 14; B.fx2 = B.fx2 || []; B.fx2.push({ k: 'bolt', x: B.x, y: GY, t: 0 }); flashScreen('#fffbe0'); SFX.bigHit(); toast('ZEUS lança um raio em Ares!', 1.2); B.inv = 0; hurtBoss(rs, B, 3, 'power'); }
    if (!st.fxG2) fx2(rs, B, dt); else fx2(rs, B, dt);
  }

  // ---------------------------------------------------------------- Ártemis: arco triplo / Afrodite: cinto que cura
  function artemisExtra(rs, x, y, dir) {
    if (!realmDone('artemis')) return;
    const st = rs.__age, layer = fxLayer(rs); if (!layer || !arrowTex) return;
    [-1, 1].forEach((k) => { const s = new PIXI.Sprite(arrowTex); s.anchor.set(0.5); s.scale.set(3.2 * dir, 3.2); s.rotation = k * 0.12 * dir; s.x = x; s.y = y; s.zIndex = 12; s.tint = 0xb8ffc8; layer.addChild(s); st.arrows.push({ s, vx: dir * 1450, vy: k * 180, life: 0 }); });
  }
  function relicTick(rs, dt) {
    const st = rs.__age, p = player(rs); if (!p || st.dead || st.cut) return;
    if (realmDone('afrodite')) {
      st.beltT = (st.beltT === undefined ? 20 : st.beltT) - dt;
      if (st.beltT <= 0) { st.beltT = 20; const hb = p.getBehavior('Health'); try { if (hb.Health(null) < hb.MaxHealth(null)) { hb.SetHealth(hb.Health(null) + 1, null); burst(rs, cx(p), p.getY() + 60, { n: 10, color: [0xff5aa0, 0xffc8e0], speed: 160, life: 0.6, grav: -100, size: 6 }); } } catch (e) {} }
    }
    if (st.boltB && st.boltB.fx2.length) fx2(rs, st.boltB, dt);
    const B0 = st.boss2; if (B0 && B0.fx2 && B0.fx2.length && !B0.spr && rs.getName() !== 'monte_olimpo') fx2(rs, B0, dt);
  }

  // ---------------------------------------------------------------- despacho das fases novas
  function setupRealm21(rs, name) {
    if (name === 'reino_artemis') setupArtemis(rs);
    else if (name === 'reino_afrodite') setupAfrodite(rs);
    else if (name === 'reino_licia') setupLicia(rs);
    else if (name === ARENA) setupArena(rs);
  }
  function updateRealm21(rs, name, dt, input) {
    if (name === 'reino_artemis') updateArtemis(rs, dt, input);
    else if (name === 'reino_afrodite') updateAfrodite(rs, dt, input);
    else if (name === 'reino_licia') updateLicia(rs, dt, input);
    else if (name === ARENA) updateArena(rs, dt, input);
  }
  CODEX.push(
    { id: 'artemism', t: 'Ártemis, a caçadora', how: 'Vença Ártemis.', x: 'Ártemis era filha de Zeus e irmã gêmea de Apolo. Deusa da caça, das florestas, dos animais selvagens e da lua, protegia também as crianças. Andava com um arco de prata e uma corça sagrada. Seu grande templo ficava em Éfeso, uma das Sete Maravilhas do Mundo Antigo.' },
    { id: 'afroditem', t: 'Afrodite, a deusa do amor', how: 'Vença Afrodite.', x: 'Afrodite era a deusa do amor e da beleza. Segundo Hesíodo, nasceu da espuma do mar, perto de Chipre. Era casada com Hefesto, o ferreiro dos deuses, mas amava Ares. A pomba e a rosa eram seus símbolos.' },
    { id: 'zeusm', t: 'Zeus, o rei dos deuses', how: 'Vença o julgamento de Zeus.', x: 'Zeus era o rei dos deuses do Olimpo, senhor do céu e do trovão. Seu símbolo era o raio, forjado pelos Ciclopes. Em sua honra eram feitos os Jogos Olímpicos, em Olímpia, a partir de 776 a.C. Sua estátua em Olímpia, feita por Fídias, era uma das Sete Maravilhas.' },
  );
  AGE._v21 = { powerTick, zeusStrike, POW, evoTick, relicTick };
  CODEX_MEM.artemis = ['artemism']; CODEX_MEM.afrodite = ['afroditem']; CODEX_MEM.zeus = ['zeusm'];
  ACH.push(
    { id: 'artemis', t: 'Mira divina', d: 'Vença Ártemis.', ok: () => realmDone('artemis') },
    { id: 'afrodite', t: 'Coração de pedra', d: 'Vença Afrodite.', ok: () => realmDone('afrodite') },
    { id: 'zeus', t: 'Digno do Olimpo', d: 'Vença o julgamento de Zeus.', ok: () => realmDone('zeus') },
  );


  // ================================================================ v2.2 — PERSONAGENS COM VISUAL PRÓPRIO + MARCADORES DE MISSÃO
  const NPC_SC = 0.75; // os sprites novos têm o dobro de altura dos antigos
  const npcFile = (look, fr) => 'age-npc-' + look + '_' + fr + '.png';
  function npcAnim(look) {
    const D0 = tex(npcFile(look, 'Down')); if (!D0) return null;
    const A = { Down: [D0], Left: [1, 2, 3].map((i) => tex(npcFile(look, 'Left' + i))), Right: [1, 2, 3].map((i) => tex(npcFile(look, 'Right' + i))) };
    A.Down.forEach((t) => t && (t.baseTexture.scaleMode = PIXI.SCALE_MODES.NEAREST));
    return A;
  }
  const VILLAGER_LOOK = { dafne: 'dafne', socrates: 'socrates', agata: 'agata', hermon: 'hermon', ferreiro: 'ferreiro', soldado: 'soldado', teano: 'teano' };
  const LOOK_BY_LABEL = { 'ARIADNE': 'ariadne', 'CARONTE': 'caronte', 'SÓCRATES': 'socrates', 'LADRÃO': 'ladrao', 'HERMES': 'hermes', 'Fídias': 'fidias', 'Péricles': 'pericles',
    'Demóstrato': 'cidadao', 'Lísia': 'mulher', 'Bêndis': 'cidadao2', 'Cleón': 'cidadao2', 'Manes': 'escravo', 'Timon': 'menino', 'Nícias': 'velho', 'Aspásia': 'mulher2', 'Hipônico': 'cidadao' };
  const GENERIC = ['cidadao', 'cidadao2', 'mulher', 'velho', 'mulher2', 'atleta'];
  function lookFor(label, tint) { return LOOK_BY_LABEL[label] || GENERIC[Math.abs((tint || 0) % GENERIC.length)]; }
  function npcPortrait(look) { return npcFile(look, 'Down'); }
  // troca a aparência dos moradores da vila
  function restyleVillagers(rs) {
    const st = rs.__age; if (!st.villagers || st.restyled) return; st.restyled = true;
    st.villagers.forEach((w) => {
      const look = VILLAGER_LOOK[w.v.key]; const A = look && npcAnim(look); if (!A) return;
      w.anim = A; w.cur = null; w.s.textures = A.Down; w.s.tint = 0xffffff; w.s.anchor.set(0.5, 43 / 44); w.s.scale.set(w.v.scale * NPC_SC); w.look = look;
    });
  }
  // marcadores "!" (missão nova) e "?" (pode entregar)
  function villagerMark(v, rs) {
    const q = E().q, m = E().mats;
    switch (v.key) {
      case 'ferreiro': return !q.ferreiro ? '!' : q.ferreiro === 'ativo' && m.cobre && m.estanho && m.carvao ? '?' : null;
      case 'agata': return !q.agata ? '!' : q.agata === 'pego' ? '?' : null;
      case 'soldado': return q.soldado !== 'feito' && quest(rs) && noEnemiesLeft(rs) ? '?' : null;
      case 'teano': return !q.teano ? '!' : q.teano === 'achou' ? '?' : null;
      case 'teano2': return null;
      default: return v.mark ? v.mark(rs) : null;
    }
  }
  function drawMarks(rs, list) {
    const st = rs.__age, layer = fxLayer(rs); if (!layer) return;
    st.marks = st.marks || new Map();
    const t = now();
    list.forEach(({ key, x, y, mark }) => {
      let m = st.marks.get(key);
      if (!m) {
        m = new PIXI.Container(); m.zIndex = 20; layer.addChild(m); st.marks.set(key, m);
        m.bg = new PIXI.Graphics(); m.addChild(m.bg);
        m.tx = new PIXI.Text('', { fontFamily: 'AgePixel, monospace', fontSize: 64, fill: 0xffd36a, stroke: 0x2a1a10, strokeThickness: 6 }); m.tx.anchor.set(0.5, 0.5); m.addChild(m.tx);
      }
      m.visible = !!mark && !st.cut;
      if (m.visible && m.tx.text !== mark) {
        m.tx.text = mark; const col = mark === '?' ? 0x5ad04a : 0xffb020;
        m.bg.clear(); m.bg.beginFill(0x2a1a10); m.bg.drawCircle(0, 0, 48); m.bg.endFill(); m.bg.beginFill(col); m.bg.drawCircle(0, 0, 42); m.bg.endFill();
        m.bg.beginFill(0x2a1a10); m.bg.drawPolygon([-14, 40, 14, 40, 0, 64]); m.bg.endFill();
        m.tx.style.fill = 0xffffff;
      }
      m.x = x; m.y = y - 80 + Math.sin(t * 4 + x) * 8; m.scale.set(1 + Math.max(0, Math.sin(t * 4 + x)) * 0.08);
    });
  }
  function villagerMarksTick(rs) {
    const st = rs.__age; if (!st.villagers) return;
    restyleVillagers(rs);
    drawMarks(rs, st.villagers.map((w) => ({ key: w.v.key, x: w.s.x, y: w.s.y - w.s.height, mark: villagerMark(w.v, rs) })));
  }


  // ================================================================ v2.2 — CENÁRIOS COM PROFUNDIDADE (parallax, clima, luz) e ÂNFORAS QUEBRÁVEIS
  const AMB_KIND = { reino_labirinto: 'lab', reino_hades: 'hades', reino_poseidon: 'sea', monte_olimpo: 'olimpo', reino_artemis: 'forest', reino_afrodite: 'garden', caminho_deuses: 'hub', arena_coliseu: 'arena' };
  const VIGNETTE = {
    lab: 'radial-gradient(ellipse at 50% 60%, rgba(0,0,0,0) 35%, rgba(30,12,0,.65) 100%)',
    hades: 'radial-gradient(ellipse at 50% 60%, rgba(0,0,0,0) 30%, rgba(30,0,50,.6) 100%)',
    forest: 'radial-gradient(ellipse at 50% 40%, rgba(0,0,0,0) 40%, rgba(0,10,30,.55) 100%)',
    sea: 'linear-gradient(rgba(255,255,255,0) 60%, rgba(0,40,80,.25))',
    olimpo: 'radial-gradient(ellipse at 50% 0%, rgba(255,240,180,.25) 0%, rgba(0,0,0,0) 60%)',
    garden: 'radial-gradient(ellipse at 50% 30%, rgba(255,200,230,.18) 0%, rgba(0,0,0,0) 70%)',
    hub: 'radial-gradient(ellipse at 50% 100%, rgba(255,160,80,.18) 0%, rgba(0,0,0,0) 60%)',
    arena: 'radial-gradient(ellipse at 50% 30%, rgba(255,230,160,.12) 0%, rgba(40,20,0,.35) 100%)',
  };
  function vignette(kind) {
    buildUI(); let v = UI.root.querySelector('.age-vig');
    if (!v) { v = document.createElement('div'); v.className = 'age-vig'; v.style.cssText = 'position:absolute;inset:0;pointer-events:none;transition:opacity .8s;opacity:0'; UI.root.insertBefore(v, UI.root.firstChild); }
    if (kind && VIGNETTE[kind]) { v.style.background = VIGNETTE[kind]; v.style.opacity = 1; } else v.style.opacity = 0;
  }
  function paraLayer(rs, f, z) { const g = new PIXI.Graphics(); g.zIndex = z || -95000; fxLayer(rs).addChild(g); rs.__age.para = rs.__age.para || []; rs.__age.para.push({ g, f }); return g; }
  function ridge(g, x0, x1, base, amp, step, col, seed) {
    g.beginFill(col); g.moveTo(x0, base + 600);
    for (let x = x0, k = seed || 0; x <= x1; x += step, k++) g.lineTo(x, base - amp * (0.5 + 0.5 * Math.sin(k * 1.7) * Math.cos(k * 0.63 + 1)));
    g.lineTo(x1, base + 600); g.endFill();
  }
  function setupAmbience(rs) {
    const st = rs.__age, kind = AMB_KIND[rs.getName()]; if (!kind || st.amb) return;
    st.amb = { kind, parts: [], t: 0 }; st.para = [];
    const X0 = -4000, X1 = 9000;
    if (kind === 'lab') {
      const g = paraLayer(rs, 0.45, -95000);
      for (let x = X0; x < X1; x += 360) { g.beginFill(0x24180c); g.drawRect(x, 330, 70, 650); g.drawRect(x + 290, 330, 70, 650); g.endFill(); g.beginFill(0x1a1008); g.drawPolygon([x, 330, x + 360, 330, x + 180, 250]); g.endFill(); g.beginFill(0x0e0804); g.drawRect(x + 90, 460, 180, 520); g.endFill(); }
      const g2 = paraLayer(rs, 0.2, -94000); g2.alpha = 0.6;
      for (let x = X0; x < X1; x += 240) { g2.beginFill(0x3a2a18); g2.drawPolygon([x, 300, x + 40, 300, x + 20, 300 + 60 + (x % 7) * 10]); g2.endFill(); } // estalactites
    } else if (kind === 'hades') {
      const g = paraLayer(rs, 0.5, -95000); ridge(g, X0, X1, 640, 260, 140, 0x1a0e28, 3);
      g.beginFill(0x6a3aff, 0.12); g.drawRect(X0, 820, X1 - X0, 40); g.endFill();
      const g2 = paraLayer(rs, 0.25, -94000); for (let x = X0; x < X1; x += 180) { g2.beginFill(0x0a0612); g2.drawPolygon([x, 290, x + 70, 290, x + 35, 290 + 90 + (Math.abs(x) % 5) * 22]); g2.endFill(); }
    } else if (kind === 'sea') {
      const g = paraLayer(rs, 0.85, -95000); g.beginFill(0x5a7a9a, 0.7); [[ -500, 140], [900, 90], [2300, 180], [4200, 120], [6000, 160]].forEach(([x, h]) => g.drawEllipse(x, 640, 260, h)); g.endFill();
      g.beginFill(0xe8e0d0, 0.8); g.drawRect(860, 520, 70, 50); g.drawPolygon([850, 520, 940, 520, 895, 490]); g.endFill(); // templo na ilha
      const c = paraLayer(rs, 0.6, -94500); c.beginFill(0xffffff, 0.75); for (let i = 0; i < 22; i++) c.drawEllipse(X0 + i * 620, 120 + (i % 4) * 60, 180, 34); c.endFill();
    } else if (kind === 'olimpo') {
      const c1 = paraLayer(rs, 0.3, -95000); c1.beginFill(0xffffff, 0.55); for (let i = 0; i < 30; i++) c1.drawEllipse(X0 + i * 450, 150 + (i % 5) * 50, 220, 40); c1.endFill();
      const st2 = paraLayer(rs, 0.55, -94500);
      for (let k = 0; k < 6; k++) { const x = -600 + k * 760; st2.beginFill(0xf1ebdc, 0.45); st2.drawRect(x - 30, 470, 60, 210); st2.drawCircle(x, 450, 34); st2.drawRect(x - 50, 680, 100, 30); st2.endFill(); st2.beginFill(0xffd36a, 0.5); st2.drawRect(x - 34, 420, 68, 10); st2.endFill(); }
    } else if (kind === 'forest') {
      const g = paraLayer(rs, 0.55, -95000);
      for (let x = X0; x < X1; x += 120) { const h = 420 + (Math.abs(x * 7) % 200); g.beginFill(0x0c1e2e); g.drawPolygon([x - 70, GY, x, GY - h, x + 70, GY]); g.endFill(); }
      const g2 = paraLayer(rs, 0.3, -96000); g2.alpha = 0.7; ridge(g2, X0, X1, 760, 220, 160, 0x162a40, 5);
    } else if (kind === 'garden') {
      const g = paraLayer(rs, 0.55, -95000); ridge(g, X0, X1, 760, 200, 180, 0xe8a0c0, 2);
      g.beginFill(0xffffff, 0.5); for (let x = X0; x < X1; x += 700) { g.drawRect(x, 620, 26, 140); g.drawRect(x + 70, 620, 26, 140); g.drawRect(x - 10, 608, 116, 14); } g.endFill();
    } else if (kind === 'hub' || kind === 'arena') {
      const c = paraLayer(rs, 0.4, -95000); c.beginFill(0xffffff, kind === 'hub' ? 0.22 : 0.5); for (let i = 0; i < 26; i++) c.drawEllipse(X0 + i * 520, 60 + (i % 4) * 50, 200, 30); c.endFill();
    }
    st.ambG = new PIXI.Graphics(); st.ambG.zIndex = 15; fxLayer(rs).addChild(st.ambG);
    vignette(kind);
  }
  const AMB_SPEC = {
    lab: { n: 40, col: [0xd8c8a0], size: 3, vy: [-8, 8], vx: [-10, 10], life: [4, 8], glow: false },
    hades: { n: 55, col: [0x9a5aff, 0x4ab0ff, 0xff6a3a], size: 4, vy: [-70, -30], vx: [-15, 15], life: [2, 4], glow: true },
    sea: { n: 30, col: [0xffffff, 0xd8f0ff], size: 3, vy: [-30, 10], vx: [-80, -30], life: [2, 4], glow: false },
    olimpo: { n: 45, col: [0xffe8a0, 0xffffff], size: 3, vy: [-20, -5], vx: [-10, 10], life: [3, 6], glow: true },
    forest: { n: 30, col: [0x6a9a3a, 0xa8c060, 0xc8a040], size: 6, vy: [30, 60], vx: [-30, 10], life: [4, 7], leaf: true },
    garden: { n: 20, col: [0xffe060, 0xffffff, 0xa0d8ff], size: 5, vy: [-20, 20], vx: [-40, 40], life: [3, 6], butterfly: true },
    hub: { n: 35, col: [0xffffff, 0xffe8a0], size: 3, vy: [-10, 10], vx: [-6, 6], life: [2, 5], glow: true },
    arena: { n: 30, col: [0xd8c098], size: 4, vy: [-10, 10], vx: [20, 60], life: [3, 6] },
  };
  function updateAmbience(rs, dt) {
    const st = rs.__age, A = st.amb; if (!A) return;
    const layer = rs.getLayer(''), cxm = layer.getCameraX(), cym = layer.getCameraY(), W = layer.getCameraWidth(), H = layer.getCameraHeight();
    (st.para || []).forEach((P) => { P.g.x = cxm * P.f; });
    const S = AMB_SPEC[A.kind]; A.t += dt;
    while (A.parts.length < S.n) A.parts.push({ x: cxm + rand(-W / 2, W / 2), y: cym + rand(-H / 2, H / 2), vx: rand(S.vx[0], S.vx[1]), vy: rand(S.vy[0], S.vy[1]), life: rand(S.life[0], S.life[1]), t: 0, c: S.col[Math.floor(rand(0, S.col.length))], ph: rand(0, 6) });
    const g = st.ambG; g.clear();
    for (let i = A.parts.length - 1; i >= 0; i--) {
      const q = A.parts[i]; q.t += dt; q.x += (q.vx + (S.leaf ? Math.sin(A.t * 2 + q.ph) * 40 : 0)) * dt; q.y += q.vy * dt;
      const a = Math.min(1, q.t * 2, (q.life - q.t) * 2);
      if (q.t > q.life || Math.abs(q.x - cxm) > W) { A.parts.splice(i, 1); continue; }
      if (S.glow) { g.beginFill(q.c, 0.18 * a); g.drawCircle(q.x, q.y, S.size * 3); g.endFill(); }
      if (S.butterfly) { const w = Math.abs(Math.sin(A.t * 14 + q.ph)) * S.size * 1.6; g.beginFill(q.c, a); g.drawEllipse(q.x - w / 2, q.y, w / 2 + 1, S.size); g.drawEllipse(q.x + w / 2, q.y, w / 2 + 1, S.size); g.endFill(); continue; }
      if (S.leaf) { g.beginFill(q.c, a); g.drawEllipse(q.x, q.y, S.size, S.size / 2); g.endFill(); continue; }
      g.beginFill(q.c, 0.8 * a); g.drawRect(q.x, q.y, S.size, S.size); g.endFill();
    }
  }

  // ---------------------------------------------------------------- ânforas quebráveis
  const POTS = {
    jogo_Mara: [-300, 2300, 4600, 6900],
    reino_labirinto: [600, 1150, 2050, 3000],
    reino_hades: [700, 1700, 2600, 3500],
    reino_poseidon: [500, 1200, 3300],
    reino_artemis: [900, 1900, 2800],
    reino_afrodite: [600, 1500, 2500],
    memoria_maratona: [1200, 2200, 6000, 9000],
    memoria_partenon: [300, 700],
    memoria_assembleia: [1000, 2000],
    memoria_pireu: [-100, 750],
  };
  function drawPot(g, k) {
    const c = [0xc8702a, 0xb85a2a, 0xd88a3a][k % 3];
    g.clear(); g.lineStyle(4, 0x2a1a10);
    g.beginFill(c); g.drawEllipse(0, -46, 30, 40); g.endFill();
    g.beginFill(c); g.drawRect(-12, -98, 24, 18); g.drawPolygon([-12, -8, 12, -8, 6, 0, -6, 0]); g.endFill();
    g.lineStyle(0); g.beginFill(0x1a1410); g.drawRect(-30, -54, 60, 10); g.drawRect(-8, -36, 16, 12); g.endFill();
    g.lineStyle(5, 0x2a1a10); g.arc(-22, -80, 12, Math.PI * 0.6, Math.PI * 1.6); g.arc(22, -80, 12, -Math.PI * 0.6, Math.PI * 0.4); g.lineStyle(0);
  }
  function updatePots(rs, dt) {
    const st = rs.__age, p = player(rs), name = rs.getName(), list = POTS[name]; if (!list || !p) return;
    if (!st.pots) {
      const pf = p.getBehavior('PlatformerObject'); if (!pf.isOnFloor() && st.frames < 120) return;
      const ground = MEM[name] ? GY : p.getAABB().max[1] - 6;
      st.pots = list.map((x, k) => { const g = new PIXI.Graphics(); drawPot(g, k); g.x = x; g.y = ground; g.zIndex = 7; fxLayer(rs).addChild(g); return { x, g, broken: false, k }; });
      st.coins2 = [];
    }
    const atkVar = p.getVariables().get('ataque'), attacking = (atkVar && atkVar.getAsBoolean()) || (st.matk && st.matk.t < 0.3);
    const pc = cx(p), dir = p.isFlippedX() ? -1 : 1, reach = typeof playerReach === 'function' ? playerReach() : 150;
    st.pots.forEach((P) => {
      if (P.broken) return;
      let hit = attacking && Math.sign(P.x - pc || dir) === dir && Math.abs(P.x - pc) < reach + 20;
      (st.arrows || []).forEach((a) => { if (Math.abs(a.s.x - P.x) < 36 && Math.abs(a.s.y - (P.g.y - 50)) < 60) hit = true; });
      if (!hit) return;
      P.broken = true; P.g.visible = false; SFX.hit(); shake(rs, 3, 0.1);
      burst(rs, P.x, P.g.y - 40, { n: 18, color: [0xc8702a, 0x2a1a10, 0xd88a3a], speed: 300, life: 0.6, grav: 900, size: 7 });
      const n = 2 + Math.floor(rand(0, 3));
      for (let i = 0; i < n; i++) st.coins2.push({ x: P.x, y: P.g.y - 50, vx: rand(-220, 220), vy: rand(-520, -320), t: 0, gy: P.g.y, heart: i === 0 && Math.random() < 0.3 });
    });
    if (!st.coinG) { st.coinG = new PIXI.Graphics(); st.coinG.zIndex = 9; fxLayer(rs).addChild(st.coinG); }
    const g = st.coinG; g.clear();
    for (let i = st.coins2.length - 1; i >= 0; i--) {
      const c = st.coins2[i]; c.t += dt;
      if (c.y < c.gy - 14 || c.vy < 0) { c.vy += 1400 * dt; c.x += c.vx * dt; c.y += c.vy * dt; if (c.y > c.gy - 14 && c.vy > 0) { c.y = c.gy - 14; c.vy = -Math.abs(c.vy) * 0.35; c.vx *= 0.6; if (Math.abs(c.vy) < 60) c.vy = 0; } }
      if (c.heart) { g.beginFill(0xff3a4a); g.drawCircle(c.x - 7, c.y - 4, 9); g.drawCircle(c.x + 7, c.y - 4, 9); g.drawPolygon([c.x - 15, c.y, c.x + 15, c.y, c.x, c.y + 16]); g.endFill(); }
      else { const w = Math.abs(Math.cos(c.t * 8)) * 14 + 2; g.beginFill(0xffd36a); g.lineStyle(3, 0x8a5a10); g.drawEllipse(c.x, c.y, w, 14); g.endFill(); g.lineStyle(0); }
      if (c.t > 0.4 && Math.abs(c.x - pc) < 60 && Math.abs(c.y - (p.getY() + 100)) < 120) {
        st.coins2.splice(i, 1);
        if (c.heart) { const hb = p.getBehavior('Health'); try { if (hb.Health(null) < hb.MaxHealth(null)) hb.SetHealth(hb.Health(null) + 1, null); } catch (e) {} SFX.heal(); }
        else { addMoney(2); SFX.pickup(); }
        continue;
      }
      if (c.t > 12) st.coins2.splice(i, 1);
    }
  }


  // ================================================================ v2.2 — A ARENA DOS HERÓIS (desafio de ondas com recorde)
  const ARENA = 'arena_coliseu';
  MEM[ARENA] = { n: '★', realm: true, ch: '★', title: 'A Arena dos Heróis', place: 'Arena dos Heróis', year: '', portal: 0 };
  GAMEPLAY.push(ARENA); PLACE[ARENA] = 'Arena dos Heróis'; STAGE[ARENA] = 4; ATK_SCENES.push(ARENA); SCENE_TRACK[ARENA] = 'boss';
  if (!gdjs['arena_95coliseuCode']) gdjs['arena_95coliseuCode'] = { func: function () {}, idToCallbackMap: new Map(), localVariables: [] };
  BOUNDS[ARENA] = [-430, 2700];
  const ARENA_PORTAL_X = 3950;
  BOUNDS.caminho_deuses = [-430, 4400];
  REALM[ARENA] = { ch: '★', title: 'A Arena dos Heróis', place: 'Arena dos Heróis', key: 'arena', portal: ARENA_PORTAL_X };
  const WAVES = 10, AL = -300, AR = 2600;
  function arenaWave(n) {
    if (n === 10) return { boss: true, txt: 'ONDA 10 — TALOS, O GIGANTE DE BRONZE!' };
    if (n === 5) return { foes: [['inimigo', { big: true, hp: 6, tint: '255;210;120' }], ['inimigo2', { big: true, hp: 6, tint: '255;210;120' }]], txt: 'ONDA 5 — OS CAMPEÕES DE ESPARTA!' };
    const list = [], k = 2 + Math.floor(n / 2);
    for (let i = 0; i < k; i++) list.push([i % 2 ? 'inimigo2' : 'inimigo', { hp: 2 + Math.floor(n / 3), speed: 175 + n * 6, tint: n >= 7 ? '255;150;150' : undefined }]);
    return { foes: list, txt: 'ONDA ' + n };
  }
  function setupArena(rs) {
    const st = rs.__age, layer = fxLayer(rs); st.enemies = []; st.apples = [];
    realmSky(rs, 0x4a8ad8, 0x9ac8f0, 0xffe8c0, false);
    // arquibancadas
    const g = new PIXI.Graphics(); g.zIndex = -90000; layer.addChild(g);
    g.beginFill(0xb89a70); g.drawRect(-1500, 360, 5600, 620); g.endFill();
    for (let r = 0; r < 9; r++) { g.beginFill(r % 2 ? 0xd8c098 : 0xe8d4b0); g.drawRect(-1500, 400 + r * 54, 5600, 30); g.endFill(); g.beginFill(0xa88a60); g.drawRect(-1500, 430 + r * 54, 5600, 8); g.endFill(); }
    g.beginFill(0x9a7a50); for (let x = -1500; x < 4100; x += 260) { g.drawRect(x, 330, 60, 560); } g.endFill();
    g.beginFill(0xb8322a); for (let x = -1400; x < 4100; x += 520) { g.drawPolygon([x, 330, x + 60, 330, x + 30, 380]); } g.endFill();
    g.beginFill(0x6a4a24); g.drawRect(-1500, 880, 5600, 30); g.endFill();
    // camarote dos juízes
    g.beginFill(0xf1ebdc); g.drawRect(1050, 300, 300, 120); g.endFill(); g.beginFill(0x6a3a8a); g.drawRect(1040, 290, 320, 20); g.endFill(); g.beginFill(0xffd36a); g.drawPolygon([1040, 290, 1360, 290, 1200, 230]); g.endFill();
    const crowd = new PIXI.Graphics(); crowd.zIndex = -89000; layer.addChild(crowd); st.crowd = crowd;
    st.heads = []; for (let r = 0; r < 9; r++) for (let x = -1450; x < 4050; x += rand(30, 52)) st.heads.push({ x, y: 412 + r * 54, c: [0xe8b98a, 0xc8946a, 0x8a5a3a][Math.floor(rand(0, 3))], cl: [0xb8322a, 0x2f5aa8, 0xe8e0c8, 0x6a8a3a, 0xc8962e][Math.floor(rand(0, 5))], ph: rand(0, 6) });
    realmFloor(rs, -1500, 4100, 0xd8b878, 0xe8cc90);
    st.fxG = new PIXI.Graphics(); st.fxG.zIndex = 12; layer.addChild(st.fxG);
    // portão de saída
    const gate = new PIXI.Graphics(); gate.zIndex = 4; layer.addChild(gate); st.arenaGate = gate;
    gate.beginFill(0x6a4a24); gate.drawRect(AL - 140, 700, 200, 277); gate.endFill(); gate.beginFill(0x1a1008); gate.drawRect(AL - 120, 720, 160, 257); gate.endFill();
    const gt = ptext('SAÍDA', 26, 0xffe8a0); gt.x = AL - 40; gt.y = 690; gt.zIndex = 5; layer.addChild(gt);
    const p = player(rs); if (p) p.setX(AL + 120);
    st.ar = { phase: 'lobby', wave: 0, pause: 0, earned: 0, cheer: 0 };
    const best = E().arenaBest || 0;
    cutscene(rs, [{ wait: 0.3 }, { title: 'A ARENA DOS HERÓIS', sub: 'RECORDE: ' + (best ? 'ONDA ' + best : 'NENHUM'), dur: 2.6 },
      { say: 'O JUIZ: "Bem-vindo à arena! São ' + WAVES + ' ondas de guerreiros. Na décima, o gigante de bronze TALOS."', dur: 4.2 },
      { say: 'O JUIZ: "Cada onda vale dracmas e experiência. Se cair, você só sai da arena, sem morrer. Ande para a direita para começar!"', dur: 4.6 }],
      () => toast('Ande para a direita para começar. Volte ao portão SAÍDA (E / OK) para sair entre as ondas.', 3.4));
  }
  function arenaGuard(rs, dmg, hb) {
    if (rs.getName() !== ARENA) return false;
    let h = 99; try { h = hb.Health(null); } catch (e) {}
    if (dmg < h) return false;
    arenaEnd(rs, false); return true;
  }
  function arenaEnd(rs, won) {
    const st = rs.__age, A = st.ar; if (!A || A.phase === 'end') return;
    const cleared = won ? WAVES : A.wave - 1;
    A.phase = 'end'; memHud(''); bossBar('');
    (st.enemies || []).forEach((en) => { if (en.state !== 'dead') { try { en.o.deleteFromScene(rs); } catch (e) {} en.state = 'dead'; } });
    if (st.boss2) { st.boss2.active = false; st.boss2.g.visible = false; }
    const p = player(rs); try { const hb = p.getBehavior('Health'); hb.SetHealth(hb.MaxHealth(null), null); } catch (e) {}
    const e = E(), rec = cleared > (e.arenaBest || 0);
    if (rec) e.arenaBest = cleared;
    if (won) { e.ach.arena = 1; }
    saveProgress(rs, 'caminho_deuses', { notify: false });
    cutscene(rs, [{ wait: 0.5 }, { fn: () => (won ? SFX.fanfare() : SFX.deny()) },
      { title: won ? 'CAMPEÃO DA ARENA!' : 'FIM DA LUTA', sub: 'ONDAS VENCIDAS: ' + cleared + '/' + WAVES + (rec ? '  •  NOVO RECORDE!' : '') + '  •  +' + A.earned + ' DRACMAS', dur: 3.4 },
      won ? { say: 'O JUIZ: "Ninguém vencia Talos desde Jasão e os Argonautas! Leve a coroa de oliveira, campeão!"', dur: 4 } : { say: 'O JUIZ: "Belo combate! Volte mais forte — suba de nível e melhore suas armas."', dur: 3.4 }],
      () => { AGE.restoreHubX = ARENA_PORTAL_X; goScene(rs, 'caminho_deuses', true); });
  }
  function startWave(rs) {
    const st = rs.__age, A = st.ar, p = player(rs); A.wave++;
    const W = arenaWave(A.wave); A.phase = 'fight';
    SFX.horn(); toast(W.txt, 2); A.cheer = 1.5;
    if (W.boss) return startTalos(rs);
    const pc = cx(p);
    W.foes.forEach(([type, o], i) => { const left = i % 2 === 0; const x = left ? Math.max(AL + 40, pc - 700 - i * 60) : Math.min(AR - 40, pc + 700 + i * 60); setTimeout(() => { if (curScene === rs && A.phase === 'fight') spawnFoe(rs, type, x, o); }, i * 450); });
    A.spawnWait = W.foes.length * 0.45 + 0.4;
  }
  function updateArena(rs, dt, input) {
    const st = rs.__age, A = st.ar, p = player(rs); if (!A || !p) return;
    const t = now(), pc = cx(p);
    const c = st.crowd; c.clear(); const cheer = A.cheer > 0; A.cheer -= dt;
    st.heads.forEach((h) => { const j = cheer ? Math.abs(Math.sin(t * 12 + h.ph)) * -8 : 0; c.beginFill(h.cl); c.drawRect(h.x - 8, h.y - 2 + j, 16, 12); c.endFill(); c.beginFill(h.c); c.drawCircle(h.x, h.y - 9 + j, 7); c.endFill(); });
    if (A.phase === 'end' || st.cut) return;
    const nearGate = Math.abs(pc - (AL - 40)) < 140;
    if (A.phase === 'lobby' || A.phase === 'rest') {
      memHud(A.phase === 'lobby' ? 'ANDE PARA A DIREITA PARA COMEÇAR ▶' : 'PRÓXIMA ONDA: ' + (A.wave + 1) + '/' + WAVES + '  •  ' + Math.ceil(Math.max(0, A.pause)) + 's');
      if (nearGate && !st.dlg && !st.quiz) { st.extraPrompt = 'Sair da arena'; if (input.wasKeyJustPressed(69)) { input.clearAllPressedKeys(); return arenaEnd(rs, false); } }
      if (A.phase === 'lobby' && pc > AL + 400) startWave(rs);
      if (A.phase === 'rest') { A.pause -= dt; if (A.pause <= 0) startWave(rs); }
      return;
    }
    if (A.wave === WAVES) { updateTalos(rs, dt); return; }
    A.spawnWait -= dt;
    const left = aliveFoes(rs) + beastsAlive(rs);
    memHud('ONDA ' + A.wave + '/' + WAVES + '  •  INIMIGOS: ' + left + '  •  RECORDE: ' + (E().arenaBest || 0));
    if (A.spawnWait <= 0 && !left) waveCleared(rs);
  }
  function waveCleared(rs) {
    const st = rs.__age, A = st.ar, p = player(rs);
    const gain = 5 * A.wave; A.earned += gain; addMoney(gain); addXP(rs, 10 * A.wave); A.cheer = 2.5; SFX.itemGet();
    if (A.wave >= WAVES) return arenaEnd(rs, true);
    if (A.wave % 3 === 0) { try { const hb = p.getBehavior('Health'); hb.SetHealth(Math.min(hb.MaxHealth(null), hb.Health(null) + 2), null); } catch (e) {} toast('ONDA ' + A.wave + ' VENCIDA! +' + gain + ' dracmas e +2 corações', 2.4); SFX.heal(); }
    else toast('ONDA ' + A.wave + ' VENCIDA! +' + gain + ' dracmas', 2);
    if (A.wave > (E().arenaBest || 0)) E().arenaBest = A.wave;
    A.phase = 'rest'; A.pause = 4;
  }
  // ---------------------------------------------------------------- TALOS, o gigante de bronze (mito de Creta e dos Argonautas)
  function startTalos(rs) {
    const st = rs.__age;
    const B = makeBoss(rs, { name: 'TALOS, O GIGANTE DE BRONZE', x: AR - 300, w: 220, h: 420, hp: { facil: 26, normal: 36, dificil: 48 }, face: -1 });
    B.onDie = (rs2) => { burst(rs2, B.x, GY - 200, { n: 40, color: [0xffd36a, 0xc8902e, 0xff6a1a], speed: 420, life: 1, grav: 400, size: 8 }); setTimeout(() => { if (curScene === rs2) waveCleared(rs2); }, 1200); };
    cutscene(rs, [{ cam: AR - 300, dur: 1.2 }, { fn: () => { SFX.roar(); shake(rs, 12, 1); } },
      { say: 'TALOS, o gigante de bronze que guardava Creta, entra na arena! O chão treme.', dur: 3.4, fn: () => unlockCodex(['talos']) },
      { say: 'Dica: no mito, o ponto fraco de Talos era o TORNOZELO. Quando ele brilhar vermelho, ataque as pernas!', dur: 4.2 }, { cam: 'player', dur: 0.8 }],
      () => { B.active = true; B.state = 'walk'; B.st = 1.4; });
  }
  function drawTalos(g, B, t) {
    g.clear(); const hot = B.state === 'heat' || B.state === 'weak', hurt = B.hurtT > 0;
    const br = hurt ? 0xffffff : hot ? 0xff8a3a : 0xc8902e, bd = hurt ? 0xffe0c0 : hot ? 0xc84a1a : 0x8a5a1a, b = Math.sin(t * 3) * 4;
    g.beginFill(0x000000, 0.3); g.drawEllipse(0, -4, 140, 16); g.endFill(); g.lineStyle(6, 0x2a1408);
    g.beginFill(bd); g.drawRect(-80, -170, 56, 170); g.drawRect(24, -170, 56, 170); g.endFill();
    g.beginFill(B.state === 'weak' ? 0xff3a1a : bd); g.drawRect(-84, -40, 64, 20); g.drawRect(20, -40, 64, 20); g.endFill();
    g.beginFill(br); g.drawRoundedRect(-110, -380 + b, 220, 220, 30); g.endFill();
    g.beginFill(bd); g.drawRect(-110, -270 + b, 220, 14); for (let k = -2; k <= 2; k++) g.drawRect(k * 40 - 4, -370 + b, 8, 90); g.endFill();
    g.beginFill(br); g.drawRect(-160, -370 + b, 50, 170); g.drawRect(110, -370 + b, 50, 170); g.endFill();
    g.beginFill(br); g.drawRoundedRect(-60, -470 + b, 120, 100, 24); g.endFill();
    g.beginFill(bd); g.drawRect(-60, -430 + b, 120, 14); g.endFill();
    g.beginFill(hot ? 0xffff60 : 0xff5a1a); g.drawRect(-36, -440 + b, 22, 10); g.drawRect(14, -440 + b, 22, 10); g.endFill();
    g.beginFill(0xb8322a); g.drawRect(-10, -500 + b, 20, 34); g.endFill();
    if (B.state === 'weak') { g.beginFill(0xffd36a, 0.4 + 0.3 * Math.sin(t * 20)); g.drawCircle(-52, -30, 40); g.drawCircle(52, -30, 40); g.endFill(); }
    if (B.state === 'throw') { g.beginFill(0x7a6a50); g.drawCircle(130, -420, 46); g.endFill(); }
    g.scale.set(-B.face * 0.9, 0.9); g.x = B.x; g.y = B.y;
  }
  function updateTalos(rs, dt) {
    const st = rs.__age, B = st.boss2, p = player(rs); if (!B || !p) return;
    const t = now(), pc = cx(p); B.t += dt; B.hurtT -= dt; B.inv -= dt;
    bossFx(rs, B, dt); drawTalos(B.g, B, t);
    if (B.dead) { B.g.alpha = Math.max(0, B.g.alpha - dt * 0.6); return; }
    if (!B.active) return;
    memHud(B.state === 'weak' ? 'TORNOZELO EXPOSTO! ATAQUE AS PERNAS!' : 'ONDA 10/10 — TALOS');
    B.st -= dt; const L = AL + 60, R = AR - 60, rage = B.hp < B.hpMax / 2;
    if (B.state === 'walk') {
      B.face = pc < B.x ? -1 : 1;
      if (Math.abs(pc - B.x) > 180) B.x = clamp(B.x + B.face * (Math.abs(pc - B.x) > 700 ? 200 : 90) * dt, L + 120, R - 120);
      if (Math.abs(pc - B.x) < 90 && now() - (B.lastHit || 0) > 1) bossHitPlayer(rs, B, { min: [B.x - 80, GY - 300], max: [B.x + 80, GY] }, 1);
      if (B.st <= 0) {
        const r = Math.random();
        if (r < 0.4) { B.state = 'stomp'; B.st = 1.1; SFX.warn(); }
        else if (r < 0.7) { B.state = 'throw'; B.st = 1.2; SFX.roar(); }
        else { B.state = 'heat'; B.st = 1.6; SFX.warn(); toast('Talos está esquentando...', 1.2); }
      }
    } else if (B.state === 'stomp') {
      if (B.st <= 0) { B.state = 'walk'; B.st = rage ? 1.1 : 1.7; SFX.bigHit(); shake(rs, 12, 0.4); B.fx.push({ k: 'wave', x: B.x - 80, v: -430, h: 40, t: 0, min: L, max: R, dmg: 1, col: 0xc8902e }, { k: 'wave', x: B.x + 80, v: 430, h: 40, t: 0, min: L, max: R, dmg: 1, col: 0xc8902e }); }
    } else if (B.state === 'throw') {
      if (B.st <= 0) { for (let k = 0; k < (rage ? 3 : 2); k++) B.fx.push({ k: 'drop', x: k === 0 ? pc : clamp(pc + rand(-400, 400), L, R), t: 0, warn: 0.8 + k * 0.3, col: 0x7a6a50, dmg: 1 }); B.state = 'walk'; B.st = 1.4; }
    } else if (B.state === 'heat') {
      if (Math.random() < 0.3) burst(rs, B.x + rand(-100, 100), GY - rand(100, 400), { n: 1, color: [0xff6a1a, 0xffd36a], speed: 80, life: 0.5, grav: -100, size: 5 });
      if (Math.abs(pc - B.x) < 170 && now() - (B.lastHit || 0) > 1) bossHitPlayer(rs, B, { min: [B.x - 170, GY - 400], max: [B.x + 170, GY] }, 1);
      if (B.st <= 0) { B.state = 'weak'; B.st = 3; SFX.guardBreak(); toast('O calor abriu o tornozelo de Talos! ATAQUE!', 1.8); }
    } else if (B.state === 'weak') { if (B.st <= 0) { B.state = 'walk'; B.st = 1.2; } }
  }
  // dano normal reduzido fora da fraqueza; na fraqueza, dano em dobro
  function talosDmg(B, how, dmg) { if (!B || B.name.indexOf('TALOS') < 0) return dmg; return B.state === 'weak' ? dmg * 2 : dmg * 0.5; }
  ACH.push({ id: 'arena', t: 'Campeão da Arena', d: 'Vença as 10 ondas da Arena dos Heróis.', ok: () => !!E().ach.arena });
  CODEX.push({ id: 'talos', t: 'Talos, o gigante de bronze', how: 'Enfrente Talos na Arena.', x: 'Na mitologia grega, Talos era um gigante de bronze feito por Hefesto para proteger a ilha de Creta. Ele dava três voltas na ilha por dia e atirava pedras nos navios inimigos. Seu único ponto fraco era uma veia no tornozelo, fechada por um prego de bronze. Os Argonautas, com a ajuda da feiticeira Medeia, o venceram assim.' });
  CODEX_MEM.arena = ['talos'];


  // ================================================================ v2.2 — MISSÃO DE HERMES: AS CARTAS DOS DEUSES (recompensa: Sandálias Aladas = pulo duplo)
  const HERMES_X = 420;
  const LETTERS = { ariadne: 'Ariadne (Labirinto)', caronte: 'Caronte (Submundo)', teano: 'Teano (vila de Atenas)' };
  const H = () => { const e = E(); e.hl = e.hl || {}; return e; };
  const hermesPending = (k) => H().q.hermes === 'ativo' && !H().hl[k];
  const hermesCount = () => Object.keys(LETTERS).filter((k) => H().hl[k]).length;
  const HSAY = (text) => ({ who: 'npc', name: 'Hermes, mensageiro dos deuses', img: npcPortrait('hermes'), text });
  function deliverLetter(rs, k, who) {
    H().hl[k] = 1; SFX.itemGet(); addXP(rs, 30); addMoney(10);
    toast('Carta entregue a ' + who + '! (' + hermesCount() + '/3)' + (hermesCount() >= 3 ? ' Volte até Hermes.' : ''), 2.6);
    saveProgress(rs, curSaveScene(rs), { notify: false });
  }
  // Teano recebe a carta pela conversa normal da vila
  (function hookTeano() {
    const tv = VILLAGERS.find((v) => v.key === 'teano'); if (!tv) return;
    const L0 = tv.lines, A0 = tv.after;
    tv.lines = (rs) => hermesPending('teano') ? [{ text: 'Uma carta de Hermes? Para mim?' }, { text: '"Teano, Ares quer roubar o fogo sagrado do templo. Guarde bem a chama." Obrigada, mensageiro!' }] : L0(rs);
    tv.after = (rs) => { if (hermesPending('teano')) return deliverLetter(rs, 'teano', 'Teano'); if (A0) A0(rs); };
  })();
  function hermesTick(rs, input) {
    const st = rs.__age, p = player(rs), name = rs.getName(); if (!p) return;
    const pc = cx(p);
    // Hermes no Caminho dos Deuses
    if (name === 'caminho_deuses') {
      if (!st.hermes) { st.hermes = makePerson(rs, HERMES_X, 0xffffff, 5.6, 'HERMES', 'hermes'); if (st.hermes) st.hermes.s.y = GY; }
      const Hm = st.hermes; if (!Hm) return;
      stepPerson(Hm, st.dt || 0.016, pc); Hm.s.y = GY - 12 + Math.sin(now() * 3) * 10; // flutua com as sandálias
      if (Math.random() < 0.1) burst(rs, Hm.s.x + rand(-20, 20), GY - 6, { n: 1, color: [0xffffff], speed: 40, life: 0.5, grav: -40, size: 4 });
      const q = H().q.hermes, mark = !q ? '!' : q === 'ativo' && hermesCount() >= 3 ? '?' : null;
      drawMarks(rs, [{ key: 'hermes', x: Hm.s.x, y: Hm.s.y - Hm.s.height, mark }]);
      if (st.cut || st.dlg || st.quiz || st.dead) return;
      if (Math.abs(Hm.s.x - pc) < 130) {
        st.extraPrompt = 'Falar com Hermes';
        if (input.wasKeyJustPressed(69)) { input.clearAllPressedKeys(); talkHermes(rs); }
      }
      return;
    }
    // entregas em outros lugares
    let target = null;
    if (name === 'reino_labirinto' && st.ariadne && hermesPending('ariadne')) target = ['ariadne', 'Ariadne', st.ariadne];
    if (name === 'reino_hades' && st.caronte && hermesPending('caronte')) target = ['caronte', 'Caronte', st.caronte];
    if (!target) return;
    drawMarks(rs, [{ key: 'letter', x: target[2].s.x, y: target[2].s.y - target[2].s.height, mark: '!' }]);
    if (st.cut || st.dlg || st.dead || Math.abs(target[2].s.x - pc) > 130) return;
    st.extraPrompt = 'Entregar a carta de Hermes';
    if (input.wasKeyJustPressed(69)) {
      input.clearAllPressedKeys();
      const k = target[0], who = target[1], img = npcPortrait(k);
      const text = k === 'ariadne' ? ['Uma carta de Hermes!', '"Ariadne, o fio de ouro guiará o herói até o fim." Que bom saber que ele confia em mim!']
        : ['Hmm... uma carta para o velho Caronte?', '"Caronte, deixe o herói voltar do Submundo." Hermes sempre pede favores... Está bem.'];
      startDialogue(rs, text.map((t) => ({ who: 'npc', name: who, img, text: t })), () => {
        deliverLetter(rs, k, who);
        if (st.marks && st.marks.get('letter')) st.marks.get('letter').visible = false;
      });
    }
  }
  function talkHermes(rs) {
    const e = H(), q = e.q.hermes;
    if (!q) {
      return startDialogue(rs, [HSAY('Ei, ei! Você é o herói de Atena? Que sorte! Sou Hermes, o mensageiro dos deuses.'),
        HSAY('Ares está espalhando mentiras por todo lado. Preciso avisar meus amigos, mas estou cheio de entregas!'),
        HSAY('Leve estas 3 cartas: para Ariadne, no Labirinto; para Caronte, no Submundo; e para Teano, a sacerdotisa da vila.'),
        HSAY('Faça isso e eu dou um presente: minhas SANDÁLIAS ALADAS!')], () => {
        e.q.hermes = 'ativo'; SFX.paper(); toast('MISSÃO: entregue as 3 cartas de Hermes (menu de pausa > Diário).', 3.2);
        saveProgress(rs, 'caminho_deuses', { notify: false });
      });
    }
    if (q === 'ativo' && hermesCount() < 3) return startDialogue(rs, [HSAY('Faltam ' + (3 - hermesCount()) + ' cartas: ' + Object.keys(LETTERS).filter((k) => !e.hl[k]).map((k) => LETTERS[k]).join(', ') + '.')]);
    if (q === 'ativo') {
      return startDialogue(rs, [HSAY('Todas entregues! Você é mais rápido do que eu pensava.'), HSAY('Tome as SANDÁLIAS ALADAS. Agora você pode PULAR DE NOVO no ar!')], () => {
        e.q.hermes = 'feito'; e.gear.sandalias = 1; SFX.fanfare(); addXP(rs, 80); flashScreen('#ffffff');
        toast('SANDÁLIAS ALADAS: aperte PULAR de novo no ar para um pulo duplo!', 3.4);
        saveProgress(rs, 'caminho_deuses', { notify: false });
      });
    }
    startDialogue(rs, [HSAY('Sabia que eu inventei a lira com o casco de uma tartaruga? E também sou o deus do comércio e dos viajantes!')]);
  }
  // pulo duplo com as Sandálias Aladas
  function doubleJumpTick(rs, input) {
    const st = rs.__age, p = player(rs); if (!p || !E().gear.sandalias || st.cut || st.dlg || st.dead) return;
    const pf = p.getBehavior('PlatformerObject');
    if (pf.isOnFloor()) { st.dj = false; return; }
    if (st.dj) return;
    const pressed = input.wasKeyJustPressed(32) || input.wasKeyJustPressed(38);
    if (!pressed) return;
    st.dj = true; pf.setCanJump(); pf.simulateJumpKey(); SFX.whoosh();
    burst(rs, cx(p), p.getAABB().max[1] - 40, { n: 14, color: [0xffffff, 0xe8f0ff], speed: 220, life: 0.4, angle: Math.PI / 2, spread: 1.6, grav: 200, size: 6 });
  }
  ACH.push({ id: 'hermes', t: 'Mensageiro dos deuses', d: 'Entregue as 3 cartas de Hermes.', ok: () => H().q.hermes === 'feito' });


  // ================================================================ v2.3 — DESAFIOS NOVOS (harpias, esqueletos arqueiros, Cérbero), MISSÕES DOS REINOS e RASTREADOR
  // ---------------------------------------------------------------- HARPIAS: voam, mergulham no herói e sobem de novo
  function spawnHarpy(rs, x, y) {
    const st = rs.__age; st.harpies = st.harpies || [];
    const g = new PIXI.Graphics(); g.zIndex = 13; fxLayer(rs).addChild(g);
    st.harpies.push({ g, x, y: y || 560, hy: y || 560, vx: 0, vy: 0, hp: 2 + (AGE.flags.diff === 'dificil' ? 1 : 0), state: 'hover', t: rand(1.2, 2.4), hurt: 0, face: -1, ph: rand(0, 6) });
  }
  function drawHarpy(g, h, t) {
    g.clear(); const flap = Math.sin(t * (h.state === 'dive' ? 22 : 12) + h.ph), hurt = h.hurt > 0;
    const wing = hurt ? 0xffffff : 0x6a4a8a, wing2 = hurt ? 0xffe0e0 : 0x8a6aaa, skin = hurt ? 0xffffff : 0xe8b98a;
    g.beginFill(wing); g.drawPolygon([-8, -10, -70, -40 - flap * 34, -96, -6 - flap * 20, -40, 6]); g.drawPolygon([8, -10, 70, -40 - flap * 34, 96, -6 - flap * 20, 40, 6]); g.endFill();
    g.beginFill(wing2); g.drawPolygon([-20, -6, -64, -26 - flap * 26, -58, 0]); g.drawPolygon([20, -6, 64, -26 - flap * 26, 58, 0]); g.endFill();
    g.beginFill(0x4a2a6a); g.drawEllipse(0, 4, 20, 30); g.endFill();
    g.beginFill(skin); g.drawCircle(0, -34, 15); g.endFill();
    g.beginFill(0x2a1a3a); g.drawPolygon([-16, -40, 16, -40, 22, -10, 12, -22, -12, -22, -22, -10]); g.endFill();
    g.beginFill(h.state === 'aim' ? 0xffff40 : 0xff3a3a); g.drawRect(-8, -38, 5, 4); g.drawRect(3, -38, 5, 4); g.endFill();
    g.lineStyle(4, 0xc8962e); g.moveTo(-8, 30); g.lineTo(-14, 46); g.moveTo(8, 30); g.lineTo(14, 46); g.lineStyle(0);
    g.x = h.x; g.y = h.y; g.scale.x = h.face < 0 ? 1 : -1;
  }
  function updateHarpies(rs, dt) {
    const st = rs.__age, p = player(rs); if (!st.harpies || !st.harpies.length || !p) return;
    const t = now(), pc = cx(p), py = p.getY() + 80;
    for (let i = st.harpies.length - 1; i >= 0; i--) {
      const h = st.harpies[i]; h.hurt -= dt;
      if (h.dead) { h.vy += 900 * dt; h.y += h.vy * dt; h.g.rotation += dt * 6; h.g.alpha -= dt; if (h.g.alpha <= 0) { h.g.destroy(); st.harpies.splice(i, 1); } else drawHarpy(h.g, h, t); continue; }
      if (st.cut) { drawHarpy(h.g, h, t); continue; }
      h.face = pc < h.x ? -1 : 1;
      if (h.state === 'hover') {
        const tx = pc + (h.x > pc ? 320 : -320);
        h.x += (tx - h.x) * Math.min(1, dt * 1.2); h.y += (h.hy + Math.sin(t * 2 + h.ph) * 30 - h.y) * Math.min(1, dt * 2);
        h.t -= dt; if (h.t <= 0) { h.state = 'aim'; h.t = 0.6; SFX.warn(); }
      } else if (h.state === 'aim') {
        h.t -= dt; h.y -= 40 * dt;
        if (h.t <= 0) { h.state = 'dive'; const dx = pc - h.x, dy = py - h.y, d = Math.hypot(dx, dy) || 1; h.vx = dx / d * 620; h.vy = dy / d * 620; SFX.whoosh(); }
      } else if (h.state === 'dive') {
        h.x += h.vx * dt; h.y += h.vy * dt;
        if (Math.abs(h.x - pc) < 50 && Math.abs(h.y - py) < 80) { damagePlayer(rs, 1, h.x, 'arrow'); h.state = 'up'; }
        if (h.y > GY - 40) { h.state = 'up'; burst(rs, h.x, GY - 10, { n: 6, color: [0xc9b48a], speed: 140, life: 0.3, grav: 400, size: 5 }); }
      } else if (h.state === 'up') {
        h.y -= 360 * dt; h.x += h.vx * 0.3 * dt;
        if (h.y <= h.hy) { h.state = 'hover'; h.t = rand(1.6, 3) * D().wind; }
      }
      // dano: lança (quando baixa) e flechas
      let hit = false;
      if (st.matk && st.matk.t < 0.25 && !h.hitBy) { const dir = p.isFlippedX() ? -1 : 1; if (Math.sign(h.x - pc) === dir && Math.abs(h.x - pc) < playerReach() + 20 && Math.abs(h.y - py) < 150) { hit = true; h.hitBy = st.matk; } }
      if (st.matk !== h.hitBy) h.hitBy = null;
      (st.arrows || []).forEach((a) => { if (!a.usedH && Math.abs(a.s.x - h.x) < 60 && Math.abs(a.s.y - h.y) < 60) { hit = true; a.usedH = true; a.life = 99; } });
      if (hit) {
        h.hp -= (E().weapon === 'zeus' ? 2 : 1) * (sdOn(rs) ? 2 : 1); h.hurt = 0.15; SFX.hit(); burst(rs, h.x, h.y, { n: 12, color: [0x8a6aaa, 0xffffff], speed: 260, life: 0.4, grav: 300, size: 6 });
        if (h.state === 'dive' || h.state === 'aim') { h.state = 'up'; h.vx = 0; }
        if (h.hp <= 0) { h.dead = true; h.vy = -200; SFX.enemyDie(); AGE.stats.kills++; }
      }
      drawHarpy(h.g, h, t);
    }
  }
  const harpiesAlive = (rs) => (rs.__age.harpies || []).filter((h) => !h.dead).length;

  // ---------------------------------------------------------------- ESQUELETOS ARQUEIROS (Hades)
  function spawnSkelArcher(rs, x) {
    spawnArcher(rs, x);
    const st = rs.__age, ar = st.archers && st.archers[st.archers.length - 1]; if (!ar) return;
    ar.col = '235;235;215'; try { ar.o.setColor(ar.col); } catch (e) {}
  }

  // ---------------------------------------------------------------- CÉRBERO, o cão de três cabeças (mini-chefe do Submundo)
  const CERB = { L: 2450, R: 3450 };
  function startCerberus(rs) {
    const st = rs.__age, H = st.had; H.phase = 'cerb'; H.wisps = [];
    st.cerbWallL = platform(rs, CERB.L - 80, 380, 60, 600, 0x2a2238); st.cerbWallR = platform(rs, CERB.R + 20, 380, 60, 600, 0x2a2238);
    const B = makeBoss(rs, { name: 'CÉRBERO, GUARDIÃO DO SUBMUNDO', x: CERB.R - 220, w: 300, h: 230, hp: { facil: 12, normal: 16, dificil: 22 }, face: -1 });
    B.onDie = (rs2) => {
      removePlatform(st.cerbWallL); removePlatform(st.cerbWallR); H.phase = 'explore'; st.boss2 = null; addXP(rs2, 80); addMoney(30);
      AGE.story.realm = AGE.story.realm || {}; AGE.story.realm.cerbero = true;
      cutscene(rs2, [{ wait: 0.5 }, { title: 'CÉRBERO DORMIU', sub: 'O CAMINHO ATÉ HADES ESTÁ LIVRE', dur: 2.6 },
        { say: 'No mito, o músico Orfeu fez Cérbero dormir tocando a lira. E Héracles o levou acorrentado, no seu 12º trabalho.', dur: 4.6 }]);
    };
    cutscene(rs, [{ cam: (CERB.L + CERB.R) / 2, dur: 1.2 }, { fn: () => { SFX.roar(); shake(rs, 10, 0.8); } },
      { say: 'Três rosnados ao mesmo tempo... É CÉRBERO, o cão de três cabeças que guarda o Submundo!', dur: 3.6 },
      { say: 'Dica: quando as cabeças brilharem, PULE o fogo azul. Depois da mordida ele fica cansado: ataque!', dur: 4.2 }, { cam: 'player', dur: 0.8 }],
      () => { B.active = true; B.state = 'walk'; B.st = 1.4; });
  }
  function drawCerberus(g, B, t) {
    g.clear(); const hurt = B.hurtT > 0, fur = hurt ? 0xffffff : 0x4a3a5c, fur2 = hurt ? 0xffe0e0 : 0x6a5a80, run = B.state === 'lunge' ? 14 : 4;
    const legs = [-110, -60, 60, 110];
    g.beginFill(fur); legs.forEach((lx, i) => g.drawRect(lx - 14, -80 + Math.sin(t * run + i) * 6, 28, 80)); g.endFill();
    g.beginFill(0x111018); legs.forEach((lx) => g.drawRect(lx - 18, -12, 36, 12)); g.endFill();
    g.lineStyle(4, 0x0a0610); g.beginFill(fur2); g.drawRoundedRect(-150, -170, 260, 110, 50); g.endFill(); g.lineStyle(0);
    g.lineStyle(10, fur); g.moveTo(-140, -140); g.lineTo(-190, -190 + Math.sin(t * 6) * 12); g.lineStyle(0); // cauda
    g.beginFill(0x8a2a2a); for (let k = 0; k < 5; k++) g.drawPolygon([-120 + k * 50, -170, -100 + k * 50, -200, -80 + k * 50, -170]); g.endFill();
    const glow = B.state === 'breath0' || B.state === 'breath';
    [[90, -230, 0], [150, -190, 1.3], [40, -260, 2.6]].forEach(([hx, hy, ph], k) => {
      const bob = Math.sin(t * 3 + ph) * 8 + (B.state === 'lunge' ? 20 : 0);
      g.beginFill(fur2); g.drawRect(hx - 50, hy + bob + 20, 40, 60); g.endFill();
      g.lineStyle(4, 0x0a0610); g.beginFill(fur); g.drawRoundedRect(hx - 40, hy + bob - 30, 90, 64, 20); g.endFill(); g.lineStyle(0);
      g.beginFill(fur2); g.drawRoundedRect(hx + 20, hy + bob - 6, 52, 36, 10); g.endFill();
      g.beginFill(fur); g.drawPolygon([hx - 30, hy + bob - 28, hx - 22, hy + bob - 62, hx - 6, hy + bob - 28]); g.drawPolygon([hx + 4, hy + bob - 28, hx + 14, hy + bob - 60, hx + 26, hy + bob - 28]); g.endFill();
      g.beginFill(glow ? 0x7ae0ff : 0xff3a2a); g.drawCircle(hx + 14, hy + bob - 8, 7); g.endFill();
      g.beginFill(0xffffff); g.drawPolygon([hx + 40, hy + bob + 24, hx + 46, hy + bob + 36, hx + 52, hy + bob + 24]); g.drawPolygon([hx + 58, hy + bob + 24, hx + 64, hy + bob + 36, hx + 70, hy + bob + 24]); g.endFill();
      if (glow) { g.beginFill(0x7ae0ff, 0.25 + 0.2 * Math.sin(t * 20 + k)); g.drawCircle(hx + 60, hy + bob + 10, 30); g.endFill(); }
    });
    g.scale.set(-B.face * 0.9, 0.9); g.x = B.x; g.y = B.y;
  }
  function updateCerberus(rs, dt) {
    const st = rs.__age, B = st.boss2, p = player(rs); if (!B || !p) return;
    const t = now(), pc = cx(p); B.t += dt; B.hurtT -= dt; B.inv -= dt;
    bossFx(rs, B, dt);
    if (B.dead) { B.g.alpha = Math.max(0, B.g.alpha - dt * 0.8); drawCerberus(B.g, B, t); return; }
    drawCerberus(B.g, B, t);
    if (!B.active) return;
    B.st -= dt; const L = CERB.L + 60, R = CERB.R - 60, rage = B.hp < B.hpMax / 2;
    if (B.state === 'walk') {
      memHud('CÉRBERO  •  ATAQUE QUANDO ELE ESTIVER CANSADO'); B.face = pc < B.x ? -1 : 1;
      if (Math.abs(pc - B.x) > 200) B.x = clamp(B.x + B.face * 110 * dt, L + 120, R - 120); else B.st -= dt;
      if (Math.abs(pc - B.x) < 90 && now() - (B.lastHit || 0) > 1) bossHitPlayer(rs, B, { min: [B.x - 80, GY - 200], max: [B.x + 80, GY] }, 1);
      if (B.st <= 0) {
        if (Math.random() < 0.55) { B.state = 'crouch'; B.st = 0.9; SFX.roar(); memHud('ELE VAI PULAR EM VOCÊ! PULE ou ESCUDO', true); }
        else { B.state = 'breath0'; B.st = 1; SFX.warn(); memHud('FOGO AZUL! PULE!', true); }
      }
    } else if (B.state === 'crouch') { B.face = pc < B.x ? -1 : 1; if (B.st <= 0) { B.state = 'lunge'; B.st = 0.8; B.from = B.x; B.to = clamp(pc + B.face * 60, L + 120, R - 120); SFX.whoosh(); } }
    else if (B.state === 'lunge') {
      const k = 1 - Math.max(0, B.st) / 0.8; B.x = B.from + (B.to - B.from) * k; B.y = GY - Math.sin(k * Math.PI) * 140;
      if (Math.abs(B.x - pc) < 110 && feetY(rs, p, p.getBehavior('PlatformerObject')) > GY - 80) bossHitPlayer(rs, B, { min: [B.x - 110, -9999], max: [B.x + 110, 9999] }, AGE.flags.diff === 'dificil' ? 2 : 1);
      if (B.st <= 0) { B.y = GY; B.state = 'tired'; B.st = rage ? 1.6 : 2.2; shake(rs, 6, 0.2); SFX.bigHit(); }
    } else if (B.state === 'breath0') { if (B.st <= 0) { B.state = 'breath'; B.st = 1.2; SFX.shoot(); const n = rage ? 3 : 2; for (let k = 0; k < n; k++) B.fx.push({ k: 'wave', x: B.x + B.face * (120 + k * 30), v: B.face * (380 + k * 90), h: 54, t: 0, min: L - 100, max: R + 100, dmg: 1, col: 0x7ae0ff }); } }
    else if (B.state === 'breath') { if (B.st <= 0) { B.state = 'tired'; B.st = 1.4; } }
    else if (B.state === 'tired') { memHud('CANSADO! ATAQUE AGORA!'); if (B.st <= 0) { B.state = 'walk'; B.st = rage ? 1 : 1.6; } }
  }

  // ---------------------------------------------------------------- MISSÕES DOS REINOS (uma em cada reino) + recompensa: 1 ponto de atributo
  const RQ = {
    reino_labirinto: { id: 'jovens', title: 'Os jovens de Atenas', giver: 'Ariadne', kind: 'cage', items: [[620], [2250], [3000]], verb: 'Libertar o jovem',
      intro: 'ARIADNE: "Três jovens de Atenas estão presos em jaulas pelo labirinto. Liberte-os, por favor!"', done: 'Os jovens voltam para casa! No mito, Atenas mandava 14 jovens a Creta... até Teseu acabar com isso.' },
    reino_artemis: { id: 'filhotes', title: 'Os filhotes da corça', giver: 'Ártemis', kind: 'fawn', items: [[450], [1600, 840], [2950]], verb: 'Pegar o filhote',
      intro: 'Uma corça chora no bosque: três filhotes se perderam. Leve-os de volta (os caçadores querem pegá-los).', done: 'Os filhotes voltaram para a mãe. Ártemis protegia os animais e os filhotes de todas as espécies.' },
    reino_hades: { id: 'almas', title: 'As almas perdidas', giver: 'Caronte', kind: 'soul', items: [[1200], [2150], [3700]], verb: 'Guiar a alma',
      intro: 'CARONTE: "Três almas se perderam no caminho até o rio. Guie-as até mim e eu as levo para o descanso."', done: 'As almas atravessam o rio Estige em paz. Para os gregos, uma alma sem enterro vagava perdida.' },
    reino_afrodite: { id: 'flechas', title: 'As flechas de Eros', giver: 'Eros', kind: 'arrow', items: [[500], [1500], [2500]], verb: 'Pegar a flecha dourada',
      intro: 'EROS, filho de Afrodite, perdeu três flechas douradas pelo jardim. Quem é atingido por elas se apaixona!', done: 'Eros agradece. Na mitologia, Eros (o Cupido dos romanos) era o deus do amor e filho de Afrodite.' },
    reino_poseidon: { id: 'perolas', title: 'As pérolas de Anfitrite', giver: 'Anfitrite', kind: 'pearl', items: [[420], [1640, 780], [3500]], verb: 'Pegar a pérola',
      intro: 'ANFITRITE, rainha do mar e esposa de Poseidon, perdeu três pérolas na praia. Encontre-as!', done: 'Anfitrite sorri: "Talvez meu marido se acalme agora." Ela era uma nereida, deusa do mar.' },
  };
  const RQS = () => { const e = E(); e.rq = e.rq || {}; return e.rq; };
  const rqCount = (name) => (RQS()[name] || []).filter(Boolean).length;
  const rqDone = (name) => RQ[name] && rqCount(name) >= RQ[name].items.length;
  function drawQuestItem(g, kind, t, ph) {
    g.clear(); const b = Math.sin(t * 3 + ph) * 5;
    if (kind === 'cage') {
      g.beginFill(0x000000, 0.25); g.drawEllipse(0, 0, 60, 10); g.endFill();
      g.beginFill(0xe8b98a); g.drawCircle(0, -78, 13); g.endFill(); g.beginFill(0xf0e6cc); g.drawRect(-14, -64, 28, 48); g.endFill(); g.beginFill(0x6a4a2a); g.drawRect(-12, -16, 8, 16); g.drawRect(4, -16, 8, 16); g.endFill();
      g.beginFill(0x3a3a42); for (let x = -50; x <= 50; x += 14) g.drawRect(x - 3, -120, 6, 120); g.drawRect(-56, -126, 112, 10); g.drawRect(-56, -4, 112, 8); g.endFill();
      g.beginFill(0xffd36a); g.drawRect(-8, -70, 16, 12); g.endFill();
    } else if (kind === 'fawn') {
      g.beginFill(0x000000, 0.25); g.drawEllipse(0, 0, 40, 8); g.endFill();
      g.beginFill(0xc8885a); g.drawRoundedRect(-30, -46 + b * 0.3, 54, 28, 12); g.drawRect(-24, -22, 8, 22); g.drawRect(12, -22, 8, 22); g.drawRoundedRect(16, -66 + b * 0.3, 22, 26, 8); g.endFill();
      g.beginFill(0xffffff); for (let k = 0; k < 4; k++) g.drawCircle(-20 + k * 12, -38 + b * 0.3, 3); g.endFill();
      g.beginFill(0x000000); g.drawCircle(30, -58 + b * 0.3, 3); g.endFill();
    } else if (kind === 'soul') {
      g.beginFill(0xbfe8ff, 0.3); g.drawEllipse(0, -70 + b, 34, 60); g.endFill(); g.beginFill(0xe8f8ff, 0.85); g.drawCircle(0, -100 + b, 16); g.drawPolygon([-16, -96 + b, 16, -96 + b, 22, -40 + b, 0, -30 + b, -22, -40 + b]); g.endFill();
      g.beginFill(0x2a3a5a); g.drawRect(-7, -104 + b, 4, 5); g.drawRect(3, -104 + b, 4, 5); g.endFill();
    } else if (kind === 'arrow') {
      g.rotation = 0; g.beginFill(0xffd36a, 0.25); g.drawCircle(0, -60 + b, 34); g.endFill();
      g.lineStyle(5, 0xffd36a); g.moveTo(-34, -40 + b); g.lineTo(30, -84 + b); g.lineStyle(0);
      g.beginFill(0xff5aa0); g.drawPolygon([30, -84 + b, 22, -66 + b, 44, -94 + b]); g.drawCircle(-34, -40 + b, 7); g.endFill();
    } else if (kind === 'pearl') {
      g.beginFill(0x000000, 0.25); g.drawEllipse(0, 0, 40, 8); g.endFill();
      g.beginFill(0xd890b0); g.drawPolygon([-36, -6, 36, -6, 28, -30, -28, -30]); g.endFill(); g.beginFill(0xe8a8c8); g.drawEllipse(0, -40 + b * 0.4, 36, 20); g.endFill();
      g.beginFill(0xffffff); g.drawCircle(0, -26, 12); g.endFill(); g.beginFill(0xffffff, 0.3 + 0.2 * Math.sin(t * 5 + ph)); g.drawCircle(0, -26, 24); g.endFill();
    }
  }
  function setupRealmQuest(rs) {
    const st = rs.__age, name = rs.getName(), Q = RQ[name]; if (!Q || st.rqItems) return;
    const got = RQS()[name] = RQS()[name] || [];
    st.rqItems = Q.items.map((it, i) => {
      const g = new PIXI.Graphics(); g.zIndex = 7; fxLayer(rs).addChild(g);
      return { i, x: it[0], y: it[1] || GY, g, done: !!got[i], ph: i * 2 };
    });
    st.rqItems.forEach((it) => { it.g.x = it.x; it.g.y = it.y; it.g.visible = !it.done; });
    if (!rqDone(name) && !st.rqAnnounced) {
      st.rqAnnounced = true;
      setTimeout(() => { if (curScene === rs && !rqDone(name)) { SFX.paper(); toast('MISSÃO: ' + Q.title + ' (0' + rqCount(name) + '/3) — ' + Q.intro, 5); } }, 600);
    }
  }
  function updateRealmQuest(rs, input) {
    const st = rs.__age, name = rs.getName(), Q = RQ[name], p = player(rs);
    if (!Q || !p) return;
    if (!st.rqItems) { if (!st.cut && st.frames > 30) setupRealmQuest(rs); return; }
    const t = now(), pc = cx(p), feet = feetY(rs, p, p.getBehavior('PlatformerObject'));
    st.rqItems.forEach((it) => {
      if (it.done) return;
      drawQuestItem(it.g, Q.kind, t, it.ph);
      if (Math.random() < 0.05) burst(rs, it.x + rand(-30, 30), it.y - rand(20, 110), { n: 1, color: [0xffd36a, 0xffffff], speed: 30, life: 0.7, grav: -60, size: 4 });
      if (st.cut || st.dlg || st.quiz || st.dead || (st.boss2 && st.boss2.active)) return;
      if (Math.abs(pc - it.x) < 110 && Math.abs(feet - it.y) < 90) {
        st.extraPrompt = Q.verb;
        if (input.wasKeyJustPressed(69)) {
          input.clearAllPressedKeys(); it.done = true; it.g.visible = false; RQS()[name][it.i] = 1;
          SFX.itemGet(); addXP(rs, 20); burst(rs, it.x, it.y - 60, { n: 20, color: [0xffd36a, 0xffffff, 0x8affc8], speed: 280, life: 0.6, grav: 200, size: 6 });
          if (rqDone(name)) {
            E().pts = (E().pts || 0) + 1; addMoney(40); addXP(rs, 60); SFX.fanfare();
            startDialogue(rs, [{ who: 'npc', name: Q.giver, img: OWL_SVG, text: 'Missão cumprida: ' + Q.title + '! ' + Q.done }, { who: 'npc', name: Q.giver, img: OWL_SVG, text: 'Recompensa: +40 dracmas e +1 ponto de atributo (menu de pausa > Evolução).' }]);
          } else toast(Q.title + ': ' + rqCount(name) + '/3', 1.8);
          saveProgress(rs, curSaveScene(rs), { notify: false });
        }
      }
    });
  }
  function realmQuestRows(row) {
    const ok = '<b style="color:#8fdc6a">✔</b>', on = '<b style="color:#ffd36a">…</b>', no = '<b style="color:#6a5a40">○</b>';
    if (!AGE.story.hubIntro) return '';
    return '<div style="color:#ffd36a;margin:1.4vh 0 .5vh">MISSÕES DOS REINOS</div>' + Object.keys(RQ).map((n) => {
      const c = rqCount(n), Q = RQ[n];
      return row(c >= 3 ? ok : c ? on : no, Q.title + ' — ' + REALM[n].title, c >= 3 ? 'Recompensa recebida: +1 ponto de atributo.' : 'Encontrados: ' + c + '/3.');
    }).join('');
  }

  // ---------------------------------------------------------------- RASTREADOR DE MISSÃO (texto no topo + seta sobre o herói)
  function questTarget(rs) {
    const name = rs.getName(), st = rs.__age, q = E().q, m = E().mats, p = player(rs); if (!p) return null;
    const pc = cx(p);
    if (name === 'reino_artemis' && st.art && st.art.phase === 'explore') {
      const left = st.art.targets.filter((T) => !T.hit);
      if (left.length && (pc > 2950 || !RQ[name] || rqDone(name) || left.some((T) => T.x < pc - 200))) {
        const n = left.reduce((a, b) => (Math.abs(a.x - pc) < Math.abs(b.x - pc) ? a : b));
        return { label: 'Alvos de Ártemis ' + (4 - left.length) + '/4 (flecha ou lança)', x: n.x };
      }
    }
    if (RQ[name] && st.rqItems && !rqDone(name)) {
      const left = st.rqItems.filter((i) => !i.done); if (!left.length) return null;
      const n = left.reduce((a, b) => (Math.abs(a.x - pc) < Math.abs(b.x - pc) ? a : b));
      return { label: RQ[name].title + ' ' + rqCount(name) + '/3', x: n.x };
    }
    if (name === 'jogo_Mara') {
      const vx = (k) => { const w = (st.villagers || []).find((v) => v.v.key === k); return w ? w.s.x : null; };
      if (q.agata === 'ativo' && st.thief && st.thief.s.visible) return { label: 'Pegue o ladrão de Ágata', x: st.thief.s.x };
      if (q.agata === 'pego') return { label: 'Devolva as mercadorias a Ágata', x: vx('agata') };
      if (q.ferreiro === 'ativo' && m.cobre && m.estanho && m.carvao) return { label: 'Leve os materiais a Brontes', x: vx('ferreiro') };
      if (q.teano === 'achou') return { label: 'Leve o Paládio a Teano', x: vx('teano') };
      if (typeof hermesPending === 'function' && hermesPending('teano')) return { label: 'Carta de Hermes para Teano', x: vx('teano') };
    }
    if (name === 'dentro_do_templo' && q.teano === 'ativo') return { label: 'Encontre o Paládio', x: 3400 };
    return null;
  }
  function trackerTick(rs) {
    buildUI();
    let el = UI.root.querySelector('.age-qtrack');
    if (!el) {
      el = document.createElement('div'); el.className = 'age-qtrack';
      el.style.cssText = 'position:absolute;left:50%;transform:translateX(-50%);padding:.4vh 1vw;background:rgba(40,24,8,.82);border:2px solid #8fdc6a;border-radius:20px;font-family:AgePixel,monospace;font-size:clamp(10px,1vw,16px);color:#d8ffc8;text-shadow:2px 2px 0 #000;white-space:nowrap;pointer-events:none;transition:opacity .3s;opacity:0';
      UI.root.appendChild(el);
    }
    const st = rs.__age, p = player(rs);
    const T = !st.cut && !st.dlg && !AGE._ending && isGameplay(rs.getName()) && !(st.boss2 && st.boss2.active) ? questTarget(rs) : null;
    if (!st.qArrow) { st.qArrow = new PIXI.Graphics(); st.qArrow.zIndex = 15; fxLayer(rs).addChild(st.qArrow); }
    const g = st.qArrow; g.clear();
    if (!T || T.x === null || !p || (UI.toast && UI.toast.classList.contains('show'))) { el.style.opacity = 0; return; }
    const pc = cx(p), d = T.x - pc, m = Math.round(Math.abs(d) / 40);
    el.textContent = '★ ' + T.label + (m > 3 ? '  ' + (d < 0 ? '◀ ' : '▶ ') + m + 'm' : '  ★ AQUI');
    let top = 12;
    [UI.root.querySelector('.age-memhud'), UI.mini].forEach((e2) => { if (!e2) return; const cs = getComputedStyle(e2); if (cs.opacity === '0' || cs.display === 'none') return; if (e2.classList.contains('age-memhud') && !e2.textContent) return; const r = e2.getBoundingClientRect(); if (r.width && r.left < innerWidth * 0.62 && r.right > innerWidth * 0.38) top = Math.max(top, r.bottom + 4); });
    el.style.top = top + 'px';
    el.style.opacity = 1;
    if (m > 3) {
      const t = now(), dir = Math.sign(d), ax = pc + dir * 70, ay = p.getY() - 10 + Math.sin(t * 6) * 5;
      g.beginFill(0x8fdc6a); g.lineStyle(3, 0x000000); g.drawPolygon([ax + dir * 24, ay, ax - dir * 6, ay - 16, ax - dir * 6, ay + 16]); g.endFill(); g.lineStyle(0);
    }
  }

  // ---------------------------------------------------------------- inimigos novos nos reinos e na arena
  function v23Spawns(rs) {
    const st = rs.__age, name = rs.getName(), p = player(rs); if (!p || st.cut) return;
    const pc = cx(p); st.v23s = st.v23s || {};
    const once = (k, cond, fn) => { if (!st.v23s[k] && cond) { st.v23s[k] = 1; fn(); } };
    if (name === 'reino_poseidon') {
      once('h1', pc > 1100 && st.pos && st.pos.phase === 'explore', () => { spawnHarpy(rs, pc + 600, 520); spawnHarpy(rs, pc + 900, 600); toast('HARPIAS! Acerte com flechas (F) ou com a lança quando elas mergulharem.', 2.6); });
    } else if (name === 'reino_afrodite') {
      once('h1', pc > 1200 && st.afr && st.afr.phase === 'explore', () => { spawnHarpy(rs, pc + 700, 540); spawnHarpy(rs, pc - 600, 600); toast('Harpias no jardim!', 1.8); });
    } else if (name === 'reino_artemis') {
      once('h1', pc > 2000 && st.art && st.art.phase === 'explore', () => { spawnHarpy(rs, pc + 650, 560); toast('Uma harpia!', 1.4); });
    } else if (name === 'reino_hades') {
      const H = st.had; if (!H) return;
      once('a1', pc > 1500 && H.phase === 'explore', () => { spawnSkelArcher(rs, pc + 700); spawnSkelArcher(rs, pc + 900); toast('Esqueletos arqueiros! Levante o ESCUDO (Q) contra as flechas.', 2.6); });
      if (!st.v23s.cerb && pc > CERB.L - 60 && H.phase === 'explore' && !(AGE.story.realm && AGE.story.realm.cerbero)) {
        if (aliveFoes(rs) || harpiesAlive(rs) || beastsAlive(rs)) { p.setX(CERB.L - 160); if (!st.cerbWarn || now() - st.cerbWarn > 3) { st.cerbWarn = now(); toast('Um rosnado vem da frente... derrote os esqueletos primeiro!', 2); } }
        else if (pc > CERB.L + 100 && pc < CERB.R - 150) { st.v23s.cerb = 1; startCerberus(rs); }
        else if (pc >= CERB.R - 150) st.v23s.cerb = 1;
      }
    } else if (name === ARENA && st.ar) {
      const A = st.ar;
      if (A.phase === 'fight' && (A.wave === 4 || A.wave === 7 || A.wave === 9)) once('arena' + A.wave, true, () => { const n = A.wave === 9 ? 3 : 2; for (let k = 0; k < n; k++) spawnHarpy(rs, pc + (k % 2 ? -1 : 1) * (500 + k * 120), 520 + k * 40); toast('Harpias na arena!', 1.4); });
    }
  }
  function v23Tick(rs, input) {
    const name = rs.getName(), st = rs.__age;
    if (!isGameplay(name)) { trackerTick(rs); return; }
    if (MEM[name] && MEM[name].realm && document.body.classList.contains('age-touch-dev') && BOUNDS[name] && !AGE['_pad_' + name]) { AGE['_pad_' + name] = 1; BOUNDS[name] = [BOUNDS[name][0] - 300, BOUNDS[name][1] + 150]; }
    v23Spawns(rs);
    updateHarpies(rs, st.dt || 0.016);
    if (RQ[name]) updateRealmQuest(rs, input);
    if (name === 'reino_hades' && st.had && st.had.phase === 'cerb') updateCerberus(rs, st.dt || 0.016);
    trackerTick(rs);
    // botões de toque somem durante as cenas (a cena fica visível; toque em qualquer lugar avança)
    const tch = document.getElementById('age-touch'); if (tch) tch.classList.toggle('cine', !!st.cut);
    const bb = UI.root && UI.root.querySelector('.age-bossbar2');
    if (bb) {
      bb.style.visibility = st.cut ? 'hidden' : 'visible';
      const mh = UI.root.querySelector('.age-memhud'), r = mh && mh.style.opacity !== '0' && mh.textContent ? mh.getBoundingClientRect() : null;
      const touch = document.body.classList.contains('age-touch-dev');
      bb.style.bottom = 'auto'; bb.style.top = Math.max(r && r.height ? r.bottom + 6 : 0, touch ? 12 : 14) + 'px';
    }
  }
  CODEX.push({ id: 'cerberom', t: 'Cérbero e as harpias', how: 'Vença Cérbero no Submundo.', x: 'Cérbero era o cão de três cabeças que guardava a porta do Submundo: deixava as almas entrarem, mas não saírem. Orfeu o fez dormir com a música da lira, e Héracles o capturou no último dos seus 12 trabalhos. As harpias eram criaturas com corpo de pássaro e rosto de mulher, que roubavam comida e levavam pessoas pelos ares.' });
  CODEX_MEM.cerbero = ['cerberom'];
  ACH.push(
    { id: 'cerbero', t: 'Domador de cães', d: 'Vença Cérbero.', ok: () => !!(AGE.story.realm && AGE.story.realm.cerbero) },
    { id: 'rq', t: 'Amigo dos deuses', d: 'Complete as 5 missões dos reinos.', ok: () => Object.keys(RQ).every(rqDone) },
  );
  AGE._v23 = { spawnHarpy, startCerberus, RQ, RQS };

  // ================================================================ v2.3 — GDD: ALTARES DE HÉSTIA (checkpoints), CHEFES COM APRESENTAÇÃO,
  // ================================================================        DICAS POR FASE, OPÇÕES DE ACESSIBILIDADE, BESTIÁRIO E BOTÃO DE PODER COM RECARGA
  const CK_ALTARS = { reino_labirinto: [1150, 3550], reino_hades: [1600, 3560], reino_poseidon: [1250, 3200], reino_artemis: [1850, 3150], reino_afrodite: [1150, 2780] };
  const CK_SCENES = ['reino_labirinto', 'reino_hades', 'reino_poseidon', 'reino_artemis', 'reino_afrodite', 'monte_olimpo'];
  const isPrim = (v) => v === null || ['number', 'boolean', 'string', 'undefined'].indexOf(typeof v) !== -1;

  // ---------------------------------------------------------------- acessibilidade: tremor e clarões
  if (settings.shakeF === undefined) settings.shakeF = 1;
  const _v24shake = shake;
  shake = function (rs, amp, dur) { const f = settings.shakeF; if (!(f > 0)) return; return _v24shake(rs, amp * f, dur); };
  const _v24flash = flashScreen;
  flashScreen = function (col) { if (settings.flash === false) return; return _v24flash(col); };
  const V24_CSS = `
  body.age-bigtext .age-dlg .tx { font-size: max(27px, 2.9vw); }
  body.age-bigtext .age-dlg .nm { font-size: max(15px, 1.4vw); }
  body.age-bigtext .age-toast { font-size: max(19px, 2vw); }
  body.age-bigtext .age-obj .d { font-size: max(22px, 2.3vw); }
  body.age-bigtext .age-obj .t, body.age-bigtext .age-prompt, body.age-bigtext .age-help { font-size: max(15px, 1.4vw); }
  body.age-bigtext .age-cap { font-size: max(24px, 2.9vw); }
  body.age-bigtext .age-memhud { font-size: max(14px, 1.25vw) !important; }
  body.age-bigtext .age-best .txt, body.age-bigtext .age-codex .txt { font-size: max(21px, 2.2vw) !important; }
  .age-panel.show ~ .age-qtrack, .age-panel.show ~ .age-pwchip, .age-panel.show ~ .age-v24card { display: none !important; }
  #age-ui:has(.age-panel.show) .age-qtrack, #age-ui:has(.age-panel.show) .age-pwchip, #age-ui:has(.age-panel.show) .age-bossbar2, #age-ui:has(.age-panel.show) .age-v24card { display: none !important; }
  .age-v24card { position: absolute; left: 50%; top: 21vh; transform: translateX(-50%); text-align: center; pointer-events: none; font-family: AgePixel, monospace;
    opacity: 0; transition: opacity .35s, top .35s; white-space: nowrap; z-index: 5; }
  .age-v24card.on { opacity: 1; top: 19vh; }
  .age-v24card .a { font-size: max(24px, 3.6vw); color: #ffd36a; letter-spacing: .25em; text-shadow: 4px 4px 0 #000, 0 0 24px rgba(255,140,40,.55); }
  .age-v24card .b { font-size: max(11px, 1.1vw); color: #f6ead0; letter-spacing: .2em; margin-top: .8vh; text-shadow: 2px 2px 0 #000; }
  .age-v24card .c { font-family: AgeBody, monospace; font-size: max(15px, 1.6vw); color: #bfe8ff; margin-top: .6vh; text-shadow: 2px 2px 0 #000; }
  .age-v24card.rage .a { color: #ff6a4a; text-shadow: 4px 4px 0 #000, 0 0 26px rgba(255,40,20,.7); }
  #age-touch .PW.rdy { box-shadow: 0 0 calc(var(--u) * .18) #d8c8ff; animation: agePwPulse 1.3s infinite; }
  @keyframes agePwPulse { 50% { box-shadow: 0 0 calc(var(--u) * .34) #fff; } }
  .age-pwchip { position: absolute; left: 1.4vw; bottom: 9vh; padding: .7vh .9vw; font-family: AgePixel, monospace; font-size: max(10px, .9vw); color: #efe6ff;
    background: rgba(40,24,70,.78); border: 2px solid #b8a0ff; border-radius: 4px; text-shadow: 2px 2px 0 #000; pointer-events: none; display: none; overflow: hidden; }
  .age-pwchip i { position: absolute; left: 0; bottom: 0; height: 3px; background: #d8c8ff; }
  .age-pwchip.rdy { border-color: #fff3c4; color: #fff3c4; box-shadow: 0 0 10px rgba(255,220,140,.5); }
  .age-best .txt { text-align: left; font-family: AgeBody, monospace; font-size: max(17px, 1.75vw); line-height: 1.15; color: #f6ead0; max-height: 52vh; overflow-y: auto; margin-bottom: 1.4vh; }
  .age-best .txt .hd { display: flex; gap: 1.2vw; align-items: center; margin-bottom: 1vh; }
  .age-best .txt .ic { flex: 0 0 auto; width: 11vh; height: 11vh; min-width: 54px; min-height: 54px; background: rgba(0,0,0,.35); border: 2px solid #c8962e; border-radius: 4px; display: flex; align-items: center; justify-content: center; overflow: hidden; }
  .age-best .txt .ic img, .age-best .txt .ic svg { max-width: 100%; max-height: 100%; image-rendering: pixelated; }
  .age-best .txt b { color: #ffd36a; font-family: AgePixel, monospace; font-size: .62em; letter-spacing: 1px; display: block; margin-top: .9vh; }
  .age-best .txt .ok { color: #8aff8a; font-family: AgePixel, monospace; font-size: .6em; }
  `;
  try { const s1 = document.createElement('style'); s1.id = 'age-v24-css'; s1.textContent = V24_CSS; (document.head || document.documentElement).appendChild(s1); } catch (e) {}
  function applyTextSize() { try { document.body.classList.toggle('age-bigtext', !!settings.bigText); } catch (e) {} }
  applyTextSize();

  // ---------------------------------------------------------------- menu de opções (pausa)
  function openOptions(back) {
    buildUI();
    let pnl = document.querySelector('.age-opts');
    if (!pnl) {
      pnl = document.createElement('div'); pnl.className = 'age-panel age-opts';
      pnl.innerHTML = '<div class="age-box" style="max-width:min(92vw,760px)"><h1>OPÇÕES</h1><div style="color:#d9c49a;font-size:max(11px,.9vw);margin:-1vh 0 1.2vh">som • tela • acessibilidade  (◀ ▶ ajusta)</div><div class="btns"></div></div>';
      UI.root.appendChild(pnl);
    }
    const SHK = (f) => (f >= 1 ? 'Normal' : f > 0 ? 'Reduzido' : 'Desligado');
    const TL = { auto: 'Automático', on: 'Sempre', off: 'Nunca' };
    const stepShake = (d) => { const L = [0, 0.5, 1]; let i = L.indexOf(settings.shakeF); if (i < 0) i = 2; settings.shakeF = L[(i + (d || 1) + 3) % 3]; saveSettings(); if (settings.shakeF > 0 && curScene && curScene.__age) _v24shake(curScene, 10 * settings.shakeF, 0.3); };
    const done = () => { closeMenu(); if (back) back(); };
    openMenu(pnl, [
      { label: () => 'Música: ' + pct(settings.musicVol), action: () => { settings.musicVol = settings.musicVol >= 1 ? 0 : Math.round((settings.musicVol + 0.1) * 10) / 10; saveSettings(); Audio.applySettings(); },
        adjust: (d) => { settings.musicVol = clamp(Math.round((settings.musicVol + d * 0.1) * 10) / 10, 0, 1); saveSettings(); Audio.applySettings(); } },
      { label: () => 'Efeitos: ' + pct(settings.sfxVol), action: () => { settings.sfxVol = settings.sfxVol >= 1 ? 0 : Math.round((settings.sfxVol + 0.1) * 10) / 10; saveSettings(); Audio.applySettings(); SFX.hit(); },
        adjust: (d) => { settings.sfxVol = clamp(Math.round((settings.sfxVol + d * 0.1) * 10) / 10, 0, 1); saveSettings(); Audio.applySettings(); SFX.hit(); } },
      { label: () => 'Tremor de tela: ' + SHK(settings.shakeF), action: () => stepShake(-1), adjust: (d) => stepShake(d) },
      { label: () => 'Clarões na tela: ' + (settings.flash === false ? 'Desligados' : 'Ligados'), action: () => { settings.flash = settings.flash === false; saveSettings(); }, adjust: () => { settings.flash = settings.flash === false; saveSettings(); } },
      { label: () => 'Texto: ' + (settings.bigText ? 'Grande' : 'Normal'), action: () => { settings.bigText = !settings.bigText; saveSettings(); applyTextSize(); }, adjust: () => { settings.bigText = !settings.bigText; saveSettings(); applyTextSize(); } },
      { label: () => 'Botões na tela: ' + TL[settings.touchUI || 'auto'], action: () => { settings.touchUI = settings.touchUI === 'auto' ? 'on' : settings.touchUI === 'on' ? 'off' : 'auto'; saveSettings(); } },
      { label: 'Tela cheia (F11)', action: toggleFullscreen },
      { label: 'Voltar', action: done },
    ], { onEsc: done });
  }
  AGE.openOptions = openOptions;

  // ---------------------------------------------------------------- dicas da tela de derrota, por fase e por chefe
  const TIPS_SCENE = {
    jogo_Mara: ['Os espartanos piscam antes de atacar: recue e contra-ataque.', 'Capitães (os maiores) aguentam mais: bloqueie com o escudo antes de atacar.', 'Maçãs recuperam 3 corações.'],
    boss_figth: ['Saia das colunas vermelhas: é ali que as flechas caem.', 'Ares bloqueia a lança: alterne com o arco.', 'Na metade da vida, Ares fica furioso e mais rápido.'],
    memoria_maratona: ['Os arqueiros persas atacam de longe: avance entre as flechas ou use o arco.', 'Na corrida, pule as pedras sem parar.'],
    memoria_salamina: ['Afunde os navios com flechas ANTES que eles encostem.', 'Quem pular no convés deve cair primeiro: priorize!'],
    memoria_partenon: ['Aperte OK quando o marcador estiver na zona DOURADA.', 'Pule os tambores rolando e fique longe dos ladrões.'],
    memoria_teatro: ['Tragédia = sofrimento e destino; comédia = sátira e riso.', 'Pule os figos e azeitonas que o público joga.'],
    memoria_assembleia: ['Em Atenas, só os homens adultos filhos de atenienses votavam.', 'Proteja os cidadãos no caminho até a Pnyx.'],
    memoria_pireu: ['Leia a bandeira de cada navio antes de entregar a carga.', 'Use o arco nos piratas antes que abordem o cais.'],
    reino_labirinto: ['Siga o fio dourado de Ariadne e puxe as alavancas.', 'Quando aparecer o "!", o Minotauro vai investir: PULE ou segure o ESCUDO.', 'Depois de bater na parede ele fica TONTO: é a hora de atacar.'],
    reino_hades: ['Fuja dos círculos roxos: as correntes saem dali.', 'Quebre as esferas sombrias com a lança.', 'No Domínio das Almas, corra para longe do centro.'],
    reino_poseidon: ['Quando os olhos da Medusa brilharem, VIRE DE COSTAS.', 'Pule o tridente rasteiro; no tsunami, escudo virado para o mar.', 'Suba nos caixotes para fugir das ondas.'],
    reino_artemis: ['Na MARCA DA CAÇA, segure o escudo virado para Ártemis.', 'Os alvos aceitam flecha ou lança. A seta verde mostra os que faltam.'],
    reino_afrodite: ['Os corações puxam você até ela: pule ou saia da frente.', 'Quando ela brilhar rosa, ATAQUE para interromper a cura.', 'Evite as flores: elas deixam você lento.'],
    monte_olimpo: ['Fuja dos círculos amarelos: ali cai um raio.', 'No Relâmpago Supremo, segure o escudo virado para Zeus.', 'Contra Ares, saia das marcas das lanças que caem do céu.'],
    arena_coliseu: ['Talos só se machuca quando o calor abre o tornozelo.', 'Harpias mergulham: espere o mergulho e acerte com a lança.'],
  };
  function deathTip(scene) {
    const L = TIPS_SCENE[scene || AGE.lastScene];
    return L && Math.random() < 0.8 ? pick(L) : pick(TIPS);
  }

  // ---------------------------------------------------------------- altares de Héstia
  function drawAltar(A, t) {
    const g = A.g; g.clear(); const x = A.x, y = GY;
    if (A.lit) { g.beginFill(0xffb03a, 0.10 + 0.05 * Math.sin(t * 5)); g.drawCircle(x, y - 90, 90); g.endFill(); }
    g.beginFill(0x4e473d); g.drawRect(x - 38, y - 10, 76, 10); g.endFill();
    g.beginFill(0x7a7264); g.drawRect(x - 30, y - 52, 60, 42); g.endFill();
    g.beginFill(0x948b7c); g.drawRect(x - 40, y - 60, 80, 10); g.endFill();
    g.beginFill(0x5e574b); for (let k = -1; k <= 1; k++) g.drawRect(x + k * 18 - 3, y - 46, 6, 30); g.endFill();
    g.beginFill(0xa8823a); g.drawPolygon([x - 20, y - 60, x + 20, y - 60, x + 36, y - 78, x - 36, y - 78]); g.endFill();
    g.beginFill(0x6a4a1a); g.drawRect(x - 36, y - 80, 72, 4); g.endFill();
    if (A.lit) {
      const f = (k) => 1 + 0.18 * Math.sin(t * 13 + k * 2.1);
      g.beginFill(0xff5a1a, 0.95); g.drawPolygon([x - 30, y - 80, x + 30, y - 80, x + 8, y - 80 - 58 * f(0), x - 4, y - 80 - 46 * f(1)]); g.endFill();
      g.beginFill(0xffa52a, 0.95); g.drawPolygon([x - 20, y - 80, x + 20, y - 80, x + 4, y - 80 - 44 * f(2)]); g.endFill();
      g.beginFill(0xfff0a0, 0.95); g.drawPolygon([x - 9, y - 80, x + 9, y - 80, x, y - 80 - 24 * f(3)]); g.endFill();
    } else {
      g.beginFill(0x3a332a); g.drawEllipse(x, y - 82, 26, 6); g.endFill();
      g.beginFill(0xc84a1a, 0.5 + 0.3 * Math.sin(t * 3)); g.drawCircle(x - 6, y - 83, 3); g.drawCircle(x + 8, y - 82, 2); g.endFill();
    }
  }
  function setupAltars(rs) {
    const st = rs.__age, xs = CK_ALTARS[rs.getName()]; st.altars = [];
    if (!xs) return;
    const layer = fxLayer(rs); if (!layer) return;
    xs.forEach((x) => { const g = new PIXI.Graphics(); g.zIndex = 7; layer.addChild(g); st.altars.push({ x, g, lit: false }); });
  }
  function lightAltar(rs, A, p) {
    const st = rs.__age; A.lit = true; st.ck = { x: A.x, y: null, kind: 'altar' };
    SFX.heal(); burst(rs, A.x, GY - 100, { n: 22, color: [0xffd36a, 0xff8a2a, 0xffffff], speed: 240, life: 0.7, grav: -120, size: 6 });
    try { const hb = p.getBehavior('Health'); if (hb.Health(null) < hb.MaxHealth(null)) hb.SetHealth(hb.Health(null) + 1, null); } catch (e) {}
    toast('ALTAR DE HÉSTIA ACESO! Se cair, você volta aqui.', 2.4);
  }
  function snapBoss(B) { const s = { __keys: Object.keys(B) }; s.__keys.forEach((k) => { if (isPrim(B[k])) s[k] = B[k]; }); return s; }
  function restoreBoss(B, s) {
    Object.keys(B).forEach((k) => {
      if (s.__keys.indexOf(k) !== -1) return;
      const v = B[k]; if (isPrim(v) || (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof PIXI.DisplayObject))) delete B[k];
    });
    s.__keys.forEach((k) => { if (k in s) B[k] = s[k]; });
    B.hp = B.hpMax; B.dead = false; B.active = true; B.hurtT = 0; B.inv = 1.2; B.lastHit = now(); B.charge = 0;
    if (B.fx) B.fx.length = 0; if (B.fx2) B.fx2.length = 0;
  }
  function v24DeathMenu(rs) {
    const st = rs.__age, name = rs.getName(), g = getGame(), ck = st.ck;
    if (curScene !== rs || !st.dead || !ck) return;
    AGE.deaths = (AGE.deaths || 0) + 1; AGE.lastScene = name;
    if (g) { g.pause(true); AGE._paused = true; }
    buildUI();
    UI.death.querySelector('.where').textContent = 'Você caiu — ' + (PLACE[name] || 'Grécia') + '   •   tentativa ' + AGE.deaths;
    UI.death.querySelector('.tip').innerHTML = '<b>DICA</b>' + esc(deathTip(name));
    const boss = ck.kind === 'boss' && ck.B && !ck.B.dead;
    const leave = (to) => { closeMenu(); if (g) g.pause(false); AGE._paused = false; goScene(rs, to, true); };
    openMenu(UI.death, [
      { label: boss ? 'Tentar o chefe de novo' : 'Voltar ao altar de Héstia', action: () => v24Revive(rs) },
      { label: 'Recomeçar desde o início', action: () => leave(name) },
      { label: 'Menu principal', action: () => leave('tela_inicio') },
    ], { onEsc: () => v24Revive(rs) });
    document.body.style.cursor = 'default';
  }
  function v24Revive(rs) {
    const st = rs.__age, g = getGame(), p = player(rs), ck = st.ck;
    closeMenu(); if (g) g.pause(false); AGE._paused = false;
    if (!p || !ck || curScene !== rs) return;
    const pf = p.getBehavior('PlatformerObject'), hb = p.getBehavior('Health');
    st.dead = false; st.deathGo = false; st.v24dead = false;
    try { hb.SetHealth(hb.MaxHealth(null), null); } catch (e) {}
    st.lastHP = 99;
    pf.setMaxSpeed(st.v24spd || st.spdSet || 300); st.spdSet = pf.getMaxSpeed(); pf.setJumpSpeed(st.v24jmp || 600);
    if (!(st.cut || st.dlg || st.quiz)) pf.ignoreDefaultControls(false);
    try { const r = sceneRoot(rs); if (r) r.filters = null; } catch (e) {} st.grey = null;
    rs.getTimeManager().setTimeScale(1); st.lastTs = 1;
    UI.hurt.style.transition = 'opacity .6s'; UI.hurt.style.opacity = 0;
    const y = ck.y != null ? ck.y : GY - p.getHeight() - 4;
    p.setX(ck.x - p.getWidth() / 2); p.setY(y - 6);
    try { if (pf.setCurrentFallSpeed) pf.setCurrentFallSpeed(0); } catch (e) {}
    st.knock = null; st.rootT = 0; st.slowT = 0; st.charmT = 0; st.aegisT = 2.5; st.matk = null;
    try { darkOverlay(false); } catch (e) {}
    const B = st.boss2;
    if (ck.kind === 'boss' && ck.B && ck.B === B && !B.dead) {
      restoreBoss(B, ck.snap); clearArena(rs, B); if (B.fx2) B.fx2.length = 0; bossBar(B.name, 1);
    }
    Music.play(SCENE_TRACK[rs.getName()] || null);
    SFX.heal(); flashScreen('#fff3c4');
    burst(rs, cx(p), p.getY() + p.getHeight() * 0.5, { n: 26, color: [0xffd36a, 0xff8a2a, 0xffffff], speed: 260, life: 0.8, grav: -140, size: 7 });
    toast(ck.kind === 'boss' ? 'De pé, herói! A luta recomeça.' : 'A chama de Héstia trouxe você de volta!', 2);
  }

  // ---------------------------------------------------------------- apresentação dos chefes (nome + objetivo) e aviso de fase 2
  const BOSS_INFO = [
    [/MINOTAURO/, 'A FERA DO LABIRINTO', 'Pule a investida • ataque quando ele ficar tonto'],
    [/CÉRBERO/, 'GUARDIÃO DO SUBMUNDO', 'Pule a investida • ataque quando ele cansar'],
    [/HADES/, 'SENHOR DOS MORTOS', 'Fuja das correntes • ataque quando ele descer'],
    [/MEDUSA/, 'A GÓRGONA', 'Olhos brilhando? Vire de costas!'],
    [/POSEIDON/, 'DEUS DOS MARES', 'Flechas nele • pule o tridente rasteiro'],
    [/ÁRTEMIS|ARTEMIS/, 'DEUSA DA CAÇA', 'Escudo na Marca da Caça'],
    [/AFRODITE/, 'DEUSA DO AMOR', 'Ataque para interromper a cura'],
    [/ZEUS/, 'O JULGAMENTO', 'Fuja dos raios • escudo no Relâmpago Supremo'],
    [/ARES/, 'A BATALHA FINAL', 'Saia das marcas das lanças • ataque quando ele cansar'],
    [/TALOS/, 'O GIGANTE DE BRONZE', 'Espere o calor abrir o tornozelo'],
  ];
  let cardTimer = null;
  function bossCard(a, b, c, rage) {
    buildUI(); let el = UI.root.querySelector('.age-v24card');
    if (!el) { el = document.createElement('div'); el.className = 'age-v24card'; el.innerHTML = '<div class="a"></div><div class="b"></div><div class="c"></div>'; UI.root.appendChild(el); }
    el.querySelector('.a').textContent = a; el.querySelector('.b').textContent = b || ''; el.querySelector('.c').textContent = c || '';
    el.classList.toggle('rage', !!rage); el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
    clearTimeout(cardTimer); cardTimer = setTimeout(() => el.classList.remove('on'), rage ? 1700 : 2600);
  }
  function bossCardTick(rs) {
    const st = rs.__age, B = st.boss2;
    if (!B || !B.active || B.dead || st.cut) return;
    const nm = String(B.name || '');
    const info = BOSS_INFO.find((r) => r[0].test(nm)) || [null, '', ''];
    const short = nm.split(',')[0].replace(/^O /, '');
    if (st.v24cardB !== B) { st.v24cardB = B; bossCard(short, nm.indexOf(',') > 0 ? nm.split(',')[1].trim() : info[1], info[2]); return; }
    if (!B.v24ph2 && B.hp <= B.hpMax * 0.5 && B.hp > 0) { B.v24ph2 = true; bossCard('FASE 2', short + ' ESTÁ FURIOS' + (/ÁRTEMIS|AFRODITE|MEDUSA/.test(nm) ? 'A' : 'O') + '!', 'Os ataques ficam mais rápidos', true); SFX.roar(); }
  }

  // ---------------------------------------------------------------- botão PODER com recarga e duração
  function powerHud(rs) {
    const st = rs.__age, pw = POW(), e = E(), name = rs.getName();
    const can = (pw.zeus || pw.atena) && ATK_SCENES.indexOf(name) !== -1 && !st.cut && !st.dead;
    const cdz = pw.zeus ? (e.cdZ || 0) : Infinity, cda = pw.atena ? (e.cdA || 0) : Infinity;
    const cd = Math.min(cdz, cda), full = cd === cdz ? 40 : 25, ready = cd <= 0;
    const label = (st.aegisT || 0) > 0 ? 'ÉGIDE ' + Math.ceil(st.aegisT) : ready ? 'PODER' : Math.ceil(cd) + 's';
    const prog = ready ? 1 : clamp(1 - cd / full, 0, 1);
    const b = document.querySelector('#age-touch .PW'), touchOn = !!(b && b.style.display !== 'none' && b.offsetParent);
    if (b && touchOn) {
      if (b.textContent !== label) b.textContent = label;
      const bg = ready ? '' : 'conic-gradient(rgba(216,200,255,.6) ' + Math.round(prog * 100) + '%, rgba(30,20,50,.6) 0)';
      if (b.style.backgroundImage !== bg) b.style.backgroundImage = bg;
      b.classList.toggle('rdy', ready);
    }
    buildUI(); let c = UI.root.querySelector('.age-pwchip');
    if (!c) { c = document.createElement('div'); c.className = 'age-pwchip'; c.innerHTML = '<span></span><i></i>'; UI.root.appendChild(c); }
    const show = can && !touchOn && !activeMenu;
    c.style.display = show ? 'block' : 'none'; if (!show) return;
    const txt = 'R  •  ' + ((st.aegisT || 0) > 0 ? 'ÉGIDE ' + Math.ceil(st.aegisT) + 's' : ready ? 'PODER PRONTO' : 'PODER ' + Math.ceil(cd) + 's');
    const sp = c.querySelector('span'); if (sp.textContent !== txt) sp.textContent = txt;
    c.querySelector('i').style.width = Math.round(prog * 100) + '%'; c.classList.toggle('rdy', ready);
  }

  // ---------------------------------------------------------------- BESTIÁRIO (galeria de criaturas e chefes)
  const SV = {
    helm: (c) => `<svg viewBox="0 0 32 32"><path d="M6 20 Q6 6 16 5 Q26 6 26 20 L22 20 L22 14 L19 14 L19 26 L13 26 L13 14 L10 14 L10 20Z" fill="#c8962e" stroke="#000" stroke-width="1.2"/><path d="M9 6 Q16 -2 23 6 L21 8 Q16 3 11 8Z" fill="${c}" stroke="#000"/></svg>`,
    bow: (c) => `<svg viewBox="0 0 32 32"><path d="M8 3 Q26 16 8 29" fill="none" stroke="${c}" stroke-width="3"/><line x1="8" y1="3" x2="8" y2="29" stroke="#eee" stroke-width="1"/><line x1="4" y1="16" x2="28" y2="16" stroke="#ddd" stroke-width="2"/><path d="M28 16 L24 13 L24 19Z" fill="#ddd"/></svg>`,
    ship: (c) => `<svg viewBox="0 0 32 32"><path d="M3 20 L29 20 L25 27 L7 27Z" fill="${c}" stroke="#000"/><line x1="16" y1="4" x2="16" y2="20" stroke="#5a3a1a" stroke-width="2"/><path d="M17 5 L27 17 L17 17Z" fill="#e8dcc0" stroke="#000"/><path d="M2 29 Q8 26 14 29 T30 29" stroke="#4aa0e0" stroke-width="2" fill="none"/></svg>`,
    bull: () => `<svg viewBox="0 0 32 32"><path d="M3 6 Q6 14 11 13 M29 6 Q26 14 21 13" stroke="#e8dcc0" stroke-width="3" fill="none"/><ellipse cx="16" cy="17" rx="8" ry="9" fill="#7a4a24" stroke="#000"/><ellipse cx="16" cy="23" rx="5" ry="3.5" fill="#c98a5a"/><circle cx="12.5" cy="15" r="1.6" fill="#ff3a2a"/><circle cx="19.5" cy="15" r="1.6" fill="#ff3a2a"/></svg>`,
    wing: () => `<svg viewBox="0 0 32 32"><path d="M16 14 Q6 2 1 10 Q6 12 4 17 Q10 14 16 18Z M16 14 Q26 2 31 10 Q26 12 28 17 Q22 14 16 18Z" fill="#8a6aa8" stroke="#000"/><circle cx="16" cy="13" r="3.6" fill="#e0b090" stroke="#000"/><path d="M14 20 L13 26 M18 20 L19 26" stroke="#c8962e" stroke-width="2"/></svg>`,
    skull: () => `<svg viewBox="0 0 32 32"><path d="M7 15 Q7 4 16 4 Q25 4 25 15 L22 19 L22 24 L10 24 L10 19Z" fill="#e8e2d0" stroke="#000"/><circle cx="12" cy="14" r="2.6" fill="#2a2238"/><circle cx="20" cy="14" r="2.6" fill="#2a2238"/><path d="M13 21 L13 24 M16 21 L16 24 M19 21 L19 24" stroke="#000"/></svg>`,
    dog: () => `<svg viewBox="0 0 32 32">${[6, 16, 26].map((x, i) => `<ellipse cx="${x}" cy="${14 - (i === 1 ? 4 : 0)}" rx="5" ry="5.5" fill="#3a2f3a" stroke="#000"/><circle cx="${x - 2}" cy="${13 - (i === 1 ? 4 : 0)}" r="1.1" fill="#ff5a1a"/><circle cx="${x + 2}" cy="${13 - (i === 1 ? 4 : 0)}" r="1.1" fill="#ff5a1a"/>`).join('')}<rect x="5" y="19" width="22" height="9" rx="3" fill="#2a222a" stroke="#000"/></svg>`,
    snake: () => `<svg viewBox="0 0 32 32"><circle cx="16" cy="17" r="7" fill="#9ac07a" stroke="#000"/>${[0, 1, 2, 3, 4, 5].map((k) => { const a = Math.PI * (1.05 + k * 0.18); return `<path d="M${16 + Math.cos(a) * 6} ${17 + Math.sin(a) * 6} q${Math.cos(a) * 6} ${Math.sin(a) * 6 - 3} ${Math.cos(a) * 9} ${Math.sin(a) * 9}" stroke="#3a8a3a" stroke-width="2.2" fill="none"/>`; }).join('')}<circle cx="13" cy="16" r="1.6" fill="#ffe14a"/><circle cx="19" cy="16" r="1.6" fill="#ffe14a"/></svg>`,
    giant: () => `<svg viewBox="0 0 32 32"><rect x="10" y="3" width="12" height="9" fill="#c87a3a" stroke="#000"/><rect x="7" y="12" width="18" height="10" fill="#b06a2a" stroke="#000"/><rect x="9" y="22" width="5" height="8" fill="#a05a20" stroke="#000"/><rect x="18" y="22" width="5" height="8" fill="#a05a20" stroke="#000"/><circle cx="20" cy="29" r="1.6" fill="#ff4a1a"/><rect x="13" y="6" width="2" height="2" fill="#ffd36a"/><rect x="17" y="6" width="2" height="2" fill="#ffd36a"/></svg>`,
    rose: () => `<svg viewBox="0 0 32 32"><path d="M16 30 L16 14" stroke="#3a8a3a" stroke-width="2"/><circle cx="16" cy="11" r="7" fill="#e0407a" stroke="#000"/><path d="M12 11 Q16 6 20 11 Q16 15 12 11Z" fill="#ff8ab0"/><path d="M16 22 Q10 19 9 23 Q13 25 16 22Z" fill="#4aa04a"/></svg>`,
    wave: () => `<svg viewBox="0 0 32 32"><path d="M2 22 Q8 12 14 20 Q20 28 26 18 Q29 14 30 16 L30 30 L2 30Z" fill="#2a7ac0" stroke="#000"/><path d="M16 4 L16 18 M11 7 L11 4 L21 4 L21 7" stroke="#e8c84a" stroke-width="2" fill="none"/></svg>`,
    torch: () => `<svg viewBox="0 0 32 32"><rect x="6" y="18" width="20" height="10" fill="#6a5a8a" stroke="#000"/><path d="M8 18 L16 6 L24 18Z" fill="#8a6ad0" stroke="#000"/><circle cx="16" cy="14" r="2" fill="#ff4a9a"/></svg>`,
  };
  const godImg = (k) => '<img src="' + GOD_IMG[k] + '" alt="">';
  const BEST = [
    { id: 'soldado', n: 'Soldado espartano', sc: ['jogo_Mara'], ic: SV.helm('#c02a1a'), how: 'Ele pisca antes de golpear: recue e contra-ataque, ou segure o escudo.', x: 'Os meninos de Esparta começavam o treino militar, a agogê, aos 7 anos.' },
    { id: 'capitao', n: 'Capitão espartano', sc: ['jogo_Mara'], ic: SV.helm('#ffd36a'), how: 'É maior e não interrompe o golpe quando apanha: bloqueie, pule e só então ataque.', x: 'O escudo redondo dos hoplitas se chamava aspis; a palavra "hoplita" vem de hoplon, o equipamento.' },
    { id: 'ares1', n: 'Ares, deus da guerra', sc: ['boss_figth'], ic: SV.helm('#8a1a10'), how: 'Saia das colunas vermelhas (flechas) e da área do golpe de lança; ataque na recuperação. Ele bloqueia a lança: use o arco também.', x: 'Para os romanos, Ares era Marte — o nome do "planeta vermelho".' },
    { id: 'persa', n: 'Arqueiro persa', sc: ['memoria_maratona'], ic: SV.bow('#c8962e'), how: 'Ataca de longe: avance entre as flechas ou responda com o arco.', x: 'Em Maratona (490 a.C.), os atenienses e seus aliados de Plateia venceram um exército persa bem maior.' },
    { id: 'navio', n: 'Navio persa', sc: ['memoria_salamina'], ic: SV.ship('#7a3a2a'), how: 'Afunde com flechas antes que encoste; quem pular no convés deve cair primeiro.', x: 'Em Salamina (480 a.C.), as trirremes gregas atraíram a frota persa para um estreito apertado e venceram.' },
    { id: 'tirano', n: 'Partidário da tirania', sc: ['memoria_assembleia'], ic: SV.helm('#5a5a5a'), how: 'Defenda a Assembleia com lança e escudo, sem deixar os cidadãos sozinhos.', x: 'Com o ostracismo, os atenienses podiam mandar para o exílio, por 10 anos, um político considerado perigoso.' },
    { id: 'pirata', n: 'Pirata', sc: ['memoria_pireu'], ic: SV.ship('#2a2a2a'), how: 'Use o arco antes que o barco encoste no cais.', x: 'O Pireu, ligado a Atenas pelos Longos Muros, era o porto mais movimentado do mundo grego.' },
    { id: 'minotauro', n: 'Minotauro', sc: ['reino_labirinto'], done: 'labirinto', ic: SV.bull(), how: 'Quando aparecer o "!", ele vai investir: PULE ou segure o ESCUDO. Depois de bater na parede fica TONTO — ataque!', x: 'Teseu venceu o Minotauro e achou a saída do labirinto graças ao fio de Ariadne.' },
    { id: 'harpia', n: 'Harpia', sc: ['reino_poseidon', 'reino_afrodite', 'reino_artemis', 'arena_coliseu'], ic: SV.wing(), how: 'Voa e mergulha: espere o mergulho e acerte com a lança, ou derrube com flechas.', x: 'No mito dos Argonautas, as harpias roubavam a comida do rei Fineu até serem expulsas.' },
    { id: 'cacador', n: 'Caçador do bosque', sc: ['reino_artemis'], ic: SV.bow('#4a8a3a'), how: 'Pressiona à distância: aproxime-se pulando as flechas ou use o arco.', x: 'Ártemis protegia os animais selvagens — e punia quem caçava sem respeito.' },
    { id: 'artemis', n: 'Ártemis', sc: ['reino_artemis'], done: 'artemis', ic: godImg('artemis'), how: 'Na MARCA DA CAÇA, segure o escudo virado para ela. Fuja da Chuva de Flechas e da corça sagrada.', x: 'Irmã gêmea de Apolo, Ártemis nasceu na ilha de Delos.' },
    { id: 'esqueleto', n: 'Esqueleto arqueiro', sc: ['reino_hades'], ic: SV.skull(), how: 'Mantenha distância das flechas e ataque entre um disparo e outro.', x: 'Os gregos punham uma moeda, o óbolo, junto aos mortos para pagar o barqueiro Caronte.' },
    { id: 'cerbero', n: 'Cérbero', sc: ['reino_hades'], done: 'cerbero', ic: SV.dog(), how: 'Pule a investida e ataque quando ele cansar. Fuja do bafo de fogo.', x: 'Capturar Cérbero foi o último dos doze trabalhos de Héracles.' },
    { id: 'hades', n: 'Hades', sc: ['reino_hades'], done: 'hades', ic: godImg('hades'), how: 'Fuja dos círculos roxos (correntes), quebre as esferas com a lança e ataque quando ele descer.', x: 'Hades era irmão de Zeus e de Poseidon; na partilha do mundo, ficou com o reino dos mortos.' },
    { id: 'guarda', n: 'Guarda encantado', sc: ['reino_afrodite'], ic: SV.rose(), how: 'Protege os caminhos: derrube-o antes de atravessar as flores que deixam lento.', x: 'A rosa, a pomba e a murta eram símbolos de Afrodite.' },
    { id: 'afrodite', n: 'Afrodite', sc: ['reino_afrodite'], done: 'afrodite', ic: godImg('afrodite'), how: 'Os corações puxam você até ela. Quando brilhar rosa (Aura do Amor), ATAQUE para impedir a cura.', x: 'Segundo o poeta Hesíodo, Afrodite nasceu da espuma do mar, perto de Chipre.' },
    { id: 'guerreiro', n: 'Guerreiro do mar', sc: ['reino_poseidon'], ic: SV.wave(), how: 'Luta de perto: controle a distância com a lança e o arco.', x: 'Na disputa por Atenas, Poseidon ofereceu uma fonte de água salgada; Atena, a oliveira — e venceu.' },
    { id: 'medusa', n: 'Medusa', sc: ['reino_poseidon'], done: 'medusa', ic: SV.snake(), how: 'Quando os olhos brilharem, VIRE DE COSTAS ou segure o escudo.', x: 'Perseu venceu Medusa olhando apenas o reflexo dela no escudo polido.' },
    { id: 'poseidon', n: 'Poseidon', sc: ['reino_poseidon'], done: 'poseidon', ic: godImg('poseidon'), how: 'Acerte flechas; pule o tridente rasteiro; fuja do redemoinho; no tsunami, escudo virado para o mar.', x: 'Deus dos mares, Poseidon também era chamado de "sacudidor da terra", por causa dos terremotos.' },
    { id: 'zeus', n: 'Zeus', sc: ['monte_olimpo'], done: 'zeus', ic: godImg('zeus'), how: 'Fuja dos círculos amarelos, pule a onda do Salto Divino e segure o escudo no Relâmpago Supremo.', x: 'Os Jogos Olímpicos, que segundo a tradição começaram em 776 a.C., eram em honra a Zeus.' },
    { id: 'ares2', n: 'Ares no Olimpo', sc: ['monte_olimpo'], done: 'olimpo', ic: SV.helm('#ff3a1a'), how: 'Pule a investida, saia das marcas das lanças que caem do céu e espere o escudo baixar para atacar.', x: 'Na Ilíada, de Homero, Ares chega a ser ferido pelo herói Diomedes, com a ajuda de Atena.' },
    { id: 'talos', n: 'Talos', sc: ['arena_coliseu'], ic: SV.giant(), how: 'Só se machuca quando o calor abre o tornozelo: espere esse momento e ataque.', x: 'Talos, gigante de bronze, protegia Creta; os Argonautas o venceram com a ajuda de Medeia.' },
  ];
  const bestSeen = (b) => { const sv = AGE.story.seen || {}; return b.sc.some((s) => sv[s]) || (b.done && realmDone(b.done)); };
  const bestCount = () => BEST.filter(bestSeen).length;
  function openBestiary(back) {
    buildUI();
    let pnl = document.querySelector('.age-best');
    if (!pnl) {
      pnl = document.createElement('div'); pnl.className = 'age-panel age-best';
      pnl.innerHTML = '<div class="age-box" style="max-width:min(94vw,900px);min-width:min(94vw,560px)"><h1>BESTIÁRIO</h1><div class="cnt" style="color:#d9c49a;font-size:max(11px,.9vw);margin:-1vh 0 1vh"></div><div class="txt" style="display:none"></div><div class="btns"></div></div>';
      UI.root.appendChild(pnl);
    }
    const txt = pnl.querySelector('.txt');
    const list = () => {
      txt.style.display = 'none'; pnl.querySelector('h1').textContent = 'BESTIÁRIO';
      pnl.querySelector('.cnt').textContent = bestCount() + ' DE ' + BEST.length + ' CRIATURAS DESCOBERTAS';
      openMenu(pnl, BEST.map((b) => {
        const s = bestSeen(b), win = b.done && realmDone(b.done);
        return { label: s ? b.n + (win ? '  ✓' : '') : '??? — ' + (PLACE[b.sc[0]] || 'lugar desconhecido'), action: () => { if (!s) { SFX.deny(); return; } show(b); } };
      }).concat([{ label: 'Voltar', action: () => { closeMenu(); if (back) back(); } }]), { onEsc: () => { closeMenu(); if (back) back(); } });
    };
    const show = (b) => {
      pnl.querySelector('h1').textContent = b.n.toUpperCase();
      const win = b.done && realmDone(b.done);
      txt.innerHTML = '<div class="hd"><div class="ic">' + b.ic + '</div><div>' + esc(b.sc.map((s) => PLACE[s] || s).join(' • ')) +
        (b.done ? '<br><span class="ok">' + (win ? 'VENCIDO ✓' : 'AINDA NÃO VENCIDO') + '</span>' : '') + '</div></div>' +
        '<b>COMO VENCER</b>' + esc(b.how) + '<b>VOCÊ SABIA?</b>' + esc(b.x);
      txt.style.display = 'block'; txt.scrollTop = 0;
      openMenu(pnl, [{ label: 'Voltar à lista', action: list }], { onEsc: list });
    };
    list();
  }
  AGE.openBestiary = openBestiary;
  ACH.push({ id: 'bestiario', t: 'Naturalista', d: 'Descubra todas as criaturas do Bestiário.', ok: () => bestCount() >= BEST.length });

  // ---------------------------------------------------------------- tick
  function v24Tick(rs, input) {
    const st = rs.__age, name = rs.getName(), p = player(rs);
    const sv = AGE.story.seen || (AGE.story.seen = {}); if (!sv[name] && st.frames > 3) sv[name] = 1;
    try { powerHud(rs); } catch (e) {}
    if (CK_SCENES.indexOf(name) === -1 || !p) return;
    const pf = p.getBehavior('PlatformerObject'), t = now();
    if (!st.v24setup && st.frames > 3) { st.v24setup = true; setupAltars(rs); }
    if (!st.dead) { st.v24spd = pf.getMaxSpeed(); st.v24jmp = pf.getJumpSpeed(); }
    (st.altars || []).forEach((A) => {
      drawAltar(A, t);
      if (!A.lit && !st.dead && !st.cut && Math.abs(cx(p) - A.x) < 60 && !(st.boss2 && st.boss2.active && !st.boss2.dead)) lightAltar(rs, A, p);
    });
    if (st.ck && st.ck.y == null && !st.dead && pf.isOnFloor() && Math.abs(cx(p) - st.ck.x) < 140) st.ck.y = p.getY();
    const B = st.boss2;
    if (B && B.active && !B.dead && st.v24ckB !== B && !st.cut && !st.dead && pf.isOnFloor()) {
      st.v24ckB = B; st.ck = { x: cx(p), y: p.getY(), kind: 'boss', B, snap: snapBoss(B) };
    }
    bossCardTick(rs);
    if (st.dead && !st.deathGo && st.ck) {
      st.deathGo = true; st.v24dead = t;
      setTimeout(() => v24DeathMenu(rs), 1500);
    }
  }
  AGE._v24 = { openOptions, openBestiary, v24Revive, BEST, deathTip };


  // ================================================================ v2.4 — ARTE DO GDD: personagens, deuses, criaturas, chefes e cenários do documento
  const GA = (n) => 'age-npc-gdd_' + n + '.png';
  function gtex(n) { const t = tex(GA(n)); if (t) t.baseTexture.scaleMode = PIXI.SCALE_MODES.NEAREST; return t; }  // pixel art: sem suavização
  const tvalid = (t) => !!(t && t.baseTexture && t.baseTexture.valid);

  // ---------------------------------------------------------------- moradores: quadros reais de cada direção (Down parado, Right1-3/Left1-3 andando)
  // Os quadros Left originais são o espelho exato (pixel a pixel) dos Right; para estes moradores o Left é montado espelhando o Right.
  const MIRROR_LOOKS = ['socrates', 'agata', 'dafne', 'hermon', 'teano', 'ferreiro', 'soldado', 'caronte', 'pericles', 'fidias', 'ariadne', 'atleta', 'cidadao', 'cidadao2', 'escravo', 'hermes', 'ladrao', 'menino', 'mulher', 'mulher2', 'velho'];
  const _npcAnim25 = npcAnim, NPC_CACHE = {};
  npcAnim = function (look) {
    if (MIRROR_LOOKS.indexOf(look) === -1) return _npcAnim25(look);
    if (NPC_CACHE[look]) return NPC_CACHE[look];
    const D0 = tex(npcFile(look, 'Down')); if (!D0) return null;
    const R = [1, 2, 3].map((i) => tex(npcFile(look, 'Right' + i)));
    const L = R.map((t) => new PIXI.Texture(t.baseTexture, undefined, undefined, undefined, PIXI.groupD8.MIRROR_HORIZONTAL));
    [D0].concat(R).forEach((t) => { t.baseTexture.scaleMode = PIXI.SCALE_MODES.NEAREST; });
    return (NPC_CACHE[look] = { Down: [D0], Left: L, Right: R });
  };

  // ---------------------------------------------------------------- 2.4.5: moradores com a arte do GDD enviada (como na 2.4.2)
  // a arte é carregada com resolução = altura/44, então o jogo continua vendo 44 "pontos" de altura (mesmo tamanho e colisão)
  const HI_LOOKS = ['socrates', 'agata', 'dafne', 'hermon', 'teano', 'ferreiro', 'soldado', 'caronte', 'pericles', 'fidias', 'leandros', 'temistocles'];
  const HI_CACHE = {};
  function hiTex(look) {
    if (HI_CACHE[look]) return HI_CACHE[look];
    const t = tex(GA('st_' + look)); if (!t) return null; const bt = t.baseTexture;
    const fix = () => { const h = bt.realHeight; if (h > 62 && Math.abs(bt.resolution - h / 44) > 0.01) { bt.setResolution(h / 44); bt.scaleMode = PIXI.SCALE_MODES.LINEAR; } };
    if (bt.valid) fix(); else bt.once('loaded', fix);
    return (HI_CACHE[look] = t);
  }
  const _npcAnim245 = npcAnim;
  npcAnim = function (look) {
    if (HI_LOOKS.indexOf(look) === -1) return _npcAnim245(look);
    const key = 'hi_' + look; if (NPC_CACHE[key]) return NPC_CACHE[key];
    const D = hiTex(look); if (!D) return null;
    const M = new PIXI.Texture(D.baseTexture, undefined, undefined, undefined, PIXI.groupD8.MIRROR_HORIZONTAL);
    return (NPC_CACHE[key] = { Down: [D], Right: [D, D, D], Left: [M, M, M] });
  };
  // quem carrega o quadro de frente direto (Fídias e Péricles no Partenon) recebe a mesma arte
  const _tex245 = tex;
  tex = function (file) {
    if (typeof file === 'string') { const m = /^age-npc-([a-z0-9]+)_Down\.png$/.exec(file); if (m && HI_LOOKS.indexOf(m[1]) !== -1) { const h = hiTex(m[1]); if (h) return h; } }
    return _tex245(file);
  };
  // Leandros, o mentor, com a arte do GDD na vila
  function leandrosTick(rs) {
    if (rs.getName() !== 'jogo_Mara') return; const st = rs.__age, list = rs.getObjects('guerreiro'); if (!list || !list.length) return;
    st.v25lea = st.v25lea || new Map();
    list.forEach((o) => {
      let s = st.v25lea.get(o);
      if (!s) { const A = npcAnim('leandros'); if (!A) return; s = new PIXI.Sprite(A.Down[0]); s.anchor.set(0.5, 43 / 44); fxLayer(rs).addChild(s); st.v25lea.set(o, s); }
      if (!tvalid(s.texture) || s.texture.baseTexture.resolution < 1.5) return;
      try { o.setOpacity(0); } catch (e) {}
      const bb = o.getAABB(), H = Math.max(120, bb.max[1] - bb.min[1]) * 1.05, sc = H / 44;
      s.zIndex = o.getZOrder(); s.scale.set(sc * (o.isFlippedX() ? -1 : 1), sc); s.x = (bb.min[0] + bb.max[0]) / 2; s.y = bb.max[1];
    });
  }

  // ---------------------------------------------------------------- retratos nos diálogos e nas legendas
  const PT_NAMES = [[/^atena/i, 'pt_atena'], [/^zeus/i, 'pt_zeus'], [/^ares\b/i, 'pt_ares'], [/^poseidon/i, 'pt_poseidon'], [/^hades/i, 'pt_hades'], [/^(á|a)rtemis/i, 'pt_artemis'],
    [/^afrodite/i, 'pt_afrodite'], [/^hermes/i, 'pt2_hermes'], [/^hefesto/i, 'pt2_hefesto'], [/^hera\b/i, 'pt2_hera'], [/^ariadne/i, 'pt2_ariadne'], [/^eros/i, 'pt2_eros'], [/^leandros/i, 'npc:leandros'], [/^tem(í|i)stocles/i, 'npc:temistocles'],
    [/^s(ó|o)crates/i, 'npc:socrates'], [/^(á|a)gata/i, 'npc:agata'], [/^dafne/i, 'npc:dafne'], [/^teano/i, 'npc:teano'], [/^hermon/i, 'npc:hermon'], [/^brontes/i, 'npc:ferreiro'],
    [/^d(ê|e)mos/i, 'npc:soldado'], [/^caronte/i, 'npc:caronte'], [/^p(é|e)ricles/i, 'npc:pericles'], [/^f(í|i)dias/i, 'npc:fidias'], [/^glauk/i, 'glauke'], [/^medusa/i, 'c_medusa_1'], [/^(a )?quimera/i, 'c_quimera_1']];
  const ptKey = (nm) => { const r = PT_NAMES.find((x) => x[0].test(String(nm || '').trim())); return r ? r[1] : null; };
  const ptFile = (k) => (k.indexOf('npc:') === 0 ? GA('st_' + k.slice(4)) : GA(k));  // retrato: arte grande do GDD
  function ptStyle(el, k) {
    if (!el || !k) return; const framed = /^pt2?_/.test(k), npc = k.indexOf('npc:') === 0;
    el.style.backgroundImage = cssUrl(ptFile(k)); el.style.backgroundRepeat = 'no-repeat';
    el.style.backgroundSize = framed ? 'cover' : npc ? '185%' : 'contain';
    el.style.backgroundPosition = framed ? 'center' : npc ? '50% 10%' : 'center bottom';
    el.style.backgroundColor = framed ? '' : '#3a2a18'; el.style.imageRendering = framed ? 'pixelated' : 'auto';
  }
  const _showLine25 = showLine;
  showLine = function (d) {
    _showLine25(d);
    try { const L = d.lines[d.i]; if (L.who === 'hero') return; const k = ptKey(L.name || NPC_NAME) || (L.img === OWL_SVG ? 'glauke' : null); if (k) ptStyle(UI.dlg.querySelector('.pt'), k); } catch (e) {}
  };
  function capPortraitTick(rs) {
    const st = rs.__age; buildUI();
    let el = UI.root.querySelector('.age-cappt');
    if (!el) { el = document.createElement('div'); el.className = 'age-cappt'; el.style.cssText = 'position:absolute;left:2vw;bottom:2.2vh;width:14vh;height:14vh;border:3px solid #c8962e;border-radius:4px;opacity:0;transition:opacity .3s;pointer-events:none;z-index:6;box-shadow:0 0 0 3px #2a1a10'; UI.root.appendChild(el); }
    const c = st.cut, s = c && c.steps && c.steps[c.i], m = s && s.say && /^([A-ZÁÉÍÓÚÂÊÔÃÕÇ ]{3,16})\s*:/.exec(s.say);
    const k = m ? ptKey(m[1].charAt(0) + m[1].slice(1).toLowerCase()) : null;
    if (k && el.__k !== k) { ptStyle(el, k); el.__k = k; }
    el.style.opacity = k ? 1 : 0; UI.cap.style.paddingLeft = k ? 'calc(14vh + 5vw)' : '';
  }

  // ---------------------------------------------------------------- Glaukê, a coruja (arte do GDD)
  const _owlG25 = owlGraphic;
  owlGraphic = function () {
    const g = _owlG25();
    try {
      const t = gtex('glauke'), s = new PIXI.Sprite(t); s.anchor.set(0.5, 0.6); g.addChild(s);
      const fit = () => { s.scale.set(54 / t.height); g.clear(); if (g.wing) g.wing.visible = false; };
      if (tvalid(t)) fit(); else { s.visible = false; t.baseTexture.once('loaded', () => { s.visible = true; fit(); }); }
    } catch (e) {}
    return g;
  };

  // ---------------------------------------------------------------- sprites de arte presos aos desenhos dos chefes
  // criaturas animadas do pacote de sprites: 1 parado · 2-3 andar · 4 preparo · 5 ataque · 6 dano · 7 derrota · 8 pose
  const ANIM = { espartano: 93, arqueiro: 79, pirata: 80, harpia: 92, esqueleto: 77, lobo: 65, centauro: 83, gorgona: 87, ciclope: 89, minotauro: 78, cerbero: 66, medusa: 77, talos: 98, quimera: 94 };
  const AX = { espartano: 0.47, arqueiro: 0.47, pirata: 0.476, harpia: 0.493, esqueleto: 0.445, lobo: 0.471, centauro: 0.5, gorgona: 0.38, ciclope: 0.548, minotauro: 0.484, cerbero: 0.479, medusa: 0.365, talos: 0.514, quimera: 0.467 };
  const cf = (name, fr) => 'c_' + name + '_' + fr;
  const walkFr = (t, sp) => (Math.floor(t * (sp || 8)) % 2 ? 2 : 3);
  const CF = {};
  function artTex(n) {
    const m = /^c_([a-z]+)_(\d)$/.exec(n); if (!m) return gtex(n);
    const L = CF[m[1]] || (CF[m[1]] = { base: gtex('c_' + m[1]), fr: null });
    if (!L.fr) {
      if (!tvalid(L.base)) return null;
      const bt = L.base.baseTexture, w = bt.width / 8, h = bt.height; L.fr = [];
      for (let i = 0; i < 8; i++) L.fr.push(new PIXI.Texture(bt, new PIXI.Rectangle(Math.round(i * w), 0, Math.floor(w), h)));
    }
    return L.fr[+m[2] - 1];
  }
  function artSpr(g, n) {
    const tx = artTex(n);
    if (!g.__art) { if (!tx) return null; const s = new PIXI.Sprite(tx); s.anchor.set(0.5, 1); g.addChild(s); g.__art = s; g.__artN = n; g.__ov = new PIXI.Graphics(); g.addChild(g.__ov); }
    else if (g.__artN !== n && tvalid(tx)) { g.__art.texture = tx; g.__artN = n; }
    return tvalid(g.__art.texture) ? g.__art : null;
  }
  function drawArt(g, o) {
    const s = artSpr(g, o.n); if (!s) return false;
    g.clear(); g.__ov.clear(); g.scale.set(1, 1); g.rotation = 0; g.x = o.x; g.y = o.y;
    const sc = o.H / (o.bh || s.texture.height);
    s.anchor.set(o.ax || 0.5, o.ay || 1); s.scale.set(sc * o.face * (o.dir || 1) * (o.sx || 1), sc * (o.sy || 1));
    s.rotation = (o.lean || 0) * o.face; s.x = 0; s.y = o.dy || 0; s.visible = true;
    s.tint = o.hurt ? 0xff7070 : o.flash ? (Math.floor(o.t * 14) % 2 ? 0xffffff : o.flash) : (o.tint || 0xffffff);
    if (!o.noShadow) { g.beginFill(0x000000, 0.25); g.drawEllipse(0, -3, Math.min(Math.abs(s.width) * 0.36, o.H * 0.6), 12); g.endFill(); }
    return true;
  }
  const anim = (name, fr, o) => Object.assign({ n: cf(name, fr), bh: ANIM[name], ax: AX[name] }, o);
  const _dMino25 = drawMinotaur;
  drawMinotaur = function (g, B, t) {
    const S = B.state, fr = B.dead ? 7 : S === 'windup' ? 4 : S === 'charge' ? walkFr(t, 14) : (S === 'slam' || S === 'rocks') ? 5 : S === 'stun' ? 6 : S === 'leap' ? 3 : S === 'walk' ? walkFr(t, 6) : 1;
    const ok = drawArt(g, anim('minotauro', fr, { x: B.x, y: B.y, face: B.face, H: 320, t, hurt: B.hurtT > 0, flash: S === 'windup' ? 0xffe060 : 0 }));
    if (!ok) return _dMino25(g, B, t);
    const ov = g.__ov;
    if (S === 'windup') { ov.beginFill(0xffd36a); ov.lineStyle(4, 0x2a1a10); ov.drawRect(-14, -415, 28, 50); ov.drawRect(-14, -358, 28, 20); ov.endFill(); ov.lineStyle(0); }
    if (S === 'stun') { ov.beginFill(0xffd36a); for (let k = 0; k < 3; k++) { const a = t * 5 + k * 2.1; ov.drawCircle(Math.cos(a) * 64, -330 + Math.sin(a) * 14, 9); } ov.endFill(); }
  };
  const _dMed25 = drawMedusa;
  drawMedusa = function (g, B, t) {
    const S = String(B.state || ''), gaze = S === 'gaze';
    const fr = B.dead ? 7 : gaze ? 5 : /0$/.test(S) ? 4 : S === 'walk' || S === 'move' ? walkFr(t, 5) : (S && S !== 'idle' && S !== 'wait') ? 5 : 1;
    const ok = drawArt(g, anim('medusa', fr, { x: B.x, y: B.y, face: B.face, H: 300, t, hurt: B.hurtT > 0, flash: gaze ? 0xffff60 : 0 }));
    if (!ok) return _dMed25(g, B, t);
    if (gaze) { g.beginFill(0xffff80, 0.22 + 0.18 * Math.sin(t * 20)); g.drawCircle(0, -0.9 * 300, 90); g.endFill(); }
  };
  const _dCerb25 = drawCerberus;
  drawCerberus = function (g, B, t) {
    const S = B.state, glow = S === 'breath0' || S === 'breath';
    const fr = B.dead ? 7 : S === 'breath' ? 5 : (S === 'breath0' || S === 'crouch') ? 4 : S === 'lunge' ? walkFr(t, 14) : S === 'tired' ? 6 : S === 'walk' ? walkFr(t, 7) : 1;
    const ok = drawArt(g, anim('cerbero', fr, { x: B.x, y: B.y, face: B.face, H: 230, t, hurt: B.hurtT > 0, flash: glow ? 0x9af0ff : 0, tint: S === 'tired' ? 0xa0a0b8 : 0 }));
    if (!ok) return _dCerb25(g, B, t);
    if (glow) { g.beginFill(0x7ae0ff, 0.22 + 0.18 * Math.sin(t * 20)); g.drawCircle(B.face * 0.75 * 230, -0.45 * 230, 70); g.endFill(); }
    if (S === 'tired') { const ov = g.__ov; ov.beginFill(0xffffff, 0.8); for (let k = 0; k < 3; k++) ov.drawRect(B.face * 0.37 * 230 + k * 22, -0.95 * 230 - 30 - k * 24 - ((t * 30) % 20), 14, 4); ov.endFill(); }
  };
  const _dHarp25 = drawHarpy;
  drawHarpy = function (g, h, t) {
    const fr = h.dead ? 7 : h.state === 'aim' ? 4 : h.state === 'dive' ? 5 : h.state === 'up' ? 3 : h.hurt > 0 ? 6 : (Math.floor(t * 6 + h.ph) % 2 ? 1 : 2);
    const ok = drawArt(g, anim('harpia', fr, { x: h.x, y: h.y + 75, face: h.face, H: 150, t, hurt: h.hurt > 0, flash: h.state === 'aim' ? 0xffff60 : 0, noShadow: true }));
    if (!ok) return _dHarp25(g, h, t);
  };
  const _dTalos25 = drawTalos;
  drawTalos = function (g, B, t) {
    const S = B.state, hot = S === 'heat' || S === 'weak';
    const fr = B.dead ? 7 : S === 'stomp' ? 5 : S === 'throw' ? 4 : S === 'weak' ? 6 : S === 'walk' ? walkFr(t, 4) : 1;
    const ok = drawArt(g, anim('talos', fr, { x: B.x, y: B.y, face: B.face, H: 460, t, hurt: B.hurtT > 0, flash: S === 'heat' ? 0xff8a3a : 0, tint: S === 'weak' ? 0xffb080 : 0 }));
    if (!ok) return _dTalos25(g, B, t);
    if (S === 'weak') { g.beginFill(0xffd36a, 0.4 + 0.3 * Math.sin(t * 20)); g.drawCircle(-50, -30, 44); g.drawCircle(50, -30, 44); g.endFill(); }
    if (hot) { g.beginFill(0xff6a1a, 0.12 + 0.08 * Math.sin(t * 10)); g.drawEllipse(0, -230, 200, 260); g.endFill(); }
  };
  // formas novas dos deuses na fase 2: Poseidon Corrompido e Hades sombrio
  const FORMS = [[/POSEIDON/, 'poseidon_c', 'POSEIDON SE CORROMPEU! O mar fica furioso.'], [/HADES/, 'hades_d', 'HADES REVELA SUA FORMA SOMBRIA!']];
  function formTick(rs) {
    const st = rs.__age, B = st.boss2; if (!B || !B.spr || B.dead) return;
    const rule = FORMS.find((r) => r[0].test(B.name || '')); if (!rule) return;
    st.v25forms = st.v25forms || new Map(); let f = st.v25forms.get(B);
    if (!f) { f = { tex0: B.spr.texture, sc0: B.sc }; st.v25forms.set(B, f); }
    if (B.active && !B.v25form && B.hp <= B.hpMax * 0.5 && B.hp > 0) {
      const tx = gtex(rule[1]); if (!tvalid(tx) || !tvalid(f.tex0)) return;
      B.v25form = true; const h0 = f.tex0.height * f.sc0; B.spr.texture = tx; B.sc = h0 * 0.92 / tx.height;
      toast(rule[2], 2.4); SFX.roar(); shake(rs, 12, 0.6); burst(rs, B.x, B.y - 250, { n: 30, color: [0x7ae0ff, 0x9a3aff, 0xffffff], speed: 360, life: 0.8, grav: 0, size: 8 });
    } else if (!B.v25form && B.spr.texture !== f.tex0) { B.spr.texture = f.tex0; B.sc = f.sc0; }
  }

  // ---------------------------------------------------------------- cenários do GDD como fundo distante (com troca suave por região)
  const BACK = {
    reino_labirinto: [[-1e9, 'labirinto'], [3450, 'labirinto_g']], reino_hades: [[-1e9, 'submundo'], [3700, 'hades_g']], reino_poseidon: [[-1e9, 'costa'], [3600, 'dominio']],
    reino_artemis: [[-1e9, 'floresta'], [3100, 'bosque']], reino_afrodite: [[-1e9, 'afrodite'], [2900, 'jardim']], monte_olimpo: [[-1e9, 'olimpo']], caminho_deuses: [[-1e9, 'caminho_olimpo']],
    arena_coliseu: [[-1e9, 'arena_herois']], reino_licia: [[-1e9, 'licia_g']],
  };
  const BACK_TINT = { labirinto: 0x9a8a7a, labirinto_g: 0x9a8a7a, hades_g: 0xb09090, dominio: 0xb8c8d8, bosque: 0xa8b8b0, submundo: 0xa898b8, inferno: 0xb09090, floresta: 0xa8b8b0, floresta2: 0xa8b8b0, costa: 0xd8e0e8, templo_poseidon: 0xb8c8d8 };
  function backdropTick(rs) {
    const st = rs.__age, name = rs.getName(), L = BACK[name]; if (!L) return;
    const layer = rs.getLayer(''), cxm = layer.getCameraX(), W = layer.getCameraWidth();
    if (!st.bd) { const c = new PIXI.Container(); c.zIndex = -99500; fxLayer(rs).addChild(c); st.bd = { c, sets: {} }; }
    let key = L[0][1]; L.forEach(([x, k]) => { if (cxm >= x) key = k; });
    if (name === 'monte_olimpo' && st.boss2 && /ARES/.test(st.boss2.name || '')) key = 'arena_ares';
    const Dd = st.bd;
    if (!Dd.sets[key]) { const sp = new PIXI.Sprite(gtex('bg_' + key)); sp.anchor.set(0.5, 1); sp.alpha = 0; sp.tint = BACK_TINT[key] || 0xd8d8d8; Dd.c.addChild(sp); Dd.sets[key] = sp; }
    let shown = false;
    Object.keys(Dd.sets).forEach((k) => {
      const sp = Dd.sets[k]; sp.alpha = clamp(sp.alpha + (k === key ? 0.025 : -0.025), 0, 1); sp.visible = sp.alpha > 0;
      if (!sp.visible || !tvalid(sp.texture)) return; shown = true;
      // uma única imagem, escala uniforme (sem esticar), cobrindo a largura da tela; fica presa à câmera (sem parallax: é uma camada só)
      const sc = W / sp.texture.width; sp.scale.set(sc); sp.x = cxm; sp.y = GY - 30;
    });
    if (!AGE._bdPost) {   // a câmera ainda é limitada às bordas da fase depois dos eventos: reposiciona o fundo com a câmera final
      AGE._bdPost = 1;
      gdjs.registerRuntimeScenePostEventsCallback((r) => { try { backdropPlace(r); } catch (e) {} });
    }
    // com o cenário do GDD visível, as decorações procedurais de fundo não são desenhadas por cima dele
    if (shown && (!st.bdHid || (st.frames || 0) % 15 === 0)) {   // reaplica: camadas decorativas criadas depois (ambiente) também ficam ocultas
      st.bdHid = true;
      // -95000..-86000 paisagens/nuvens · -85000 ondas do mar e rio Estige · -80000 brilhos · templo cinza da Medusa (-30000, só decoração; as paredes da arena são plataformas à parte)
      fxLayer(rs).children.forEach((ch) => { const z = ch.zIndex; if (ch !== Dd.c && ((z <= -85000 && z > -99500) || z === -80000 || (name === 'reino_poseidon' && z === -30000))) ch.visible = false; });
    }
  }

  function backdropPlace(rs) {
    const st = rs.__age; if (!st || !st.bd || !BACK[rs.getName()]) return;
    const layer = rs.getLayer(''), cxm = layer.getCameraX(), W = layer.getCameraWidth();
    Object.keys(st.bd.sets).forEach((k) => { const sp = st.bd.sets[k]; if (sp.visible && tvalid(sp.texture)) { sp.scale.set(W / sp.texture.width); sp.x = cxm; } });
  }


  // ---------------------------------------------------------------- 2.4.4: visual das fases com as artes originais do projeto
  // plataformas e chão: calçamento original (fundo_geral_casa2) tingido por região, ou grama/terra do 9-patch original
  const REG_LOOK = {
    reino_labirinto: { t: 'pedra', tint: 0xc49c6c }, reino_hades: { t: 'pedra', tint: 0x8a70b4 },
    reino_poseidon: { t: 'pedra', tint: 0x8cb4c4 }, reino_artemis: { t: 'grama' }, reino_afrodite: { t: 'grama', terra: 0xf2d0c8 },
    monte_olimpo: { t: 'pedra', tint: 0xf4ecd6 }, caminho_deuses: { t: 'pedra', tint: 0xeadcc0 },
    arena_coliseu: { t: 'pedra', tint: 0xdcbc88 }, reino_licia: { t: 'pedra', tint: 0xacb4c2 },
  };
  function skinRect(rs, g, x, y, w, h, floor) {
    const L = REG_LOOK[rs.getName()]; if (!L || w <= 0 || h <= 0) return;
    const c = new PIXI.Container();
    if (L.t === 'pedra') {
      const ts = new PIXI.TilingSprite(gtex('tx_pedra'), w, h); ts.position.set(x, y); ts.tileScale.set(floor ? 0.5 : 0.4); ts.tint = L.tint; c.addChild(ts);
    } else {
      const top = Math.min(48, h);
      const gr = new PIXI.TilingSprite(gtex('tx_grama'), w, top); gr.position.set(x, y); gr.tileScale.set(3); c.addChild(gr);
      if (h > top) { const dt = new PIXI.TilingSprite(gtex('tx_terra'), w, h - top); dt.position.set(x, y + top); dt.tileScale.set(3); if (L.terra) dt.tint = L.terra; c.addChild(dt); }
    }
    const e = new PIXI.Graphics();
    if (!floor) { e.lineStyle(3, 0x1a1208, 0.85); e.drawRect(x, y, w, h); e.lineStyle(0); e.beginFill(0x000000, 0.22); e.drawRect(x, y + h - 7, w, 7); e.endFill(); }
    e.beginFill(0xffffff, 0.13); e.drawRect(x, y, w, 5); e.endFill();
    if (floor) { e.beginFill(0x000000, 0.25); e.drawRect(x, y + 60, w, 440); e.endFill(); }   // o chão escurece para baixo
    c.addChild(e); g.addChild(c);
  }
  const _platform244 = platform;
  platform = function (rs, x, y, w, h, col) { const P = _platform244(rs, x, y, w, h, col); if (P && h < 500) { try { skinRect(rs, P.g, x, y, w, h, false); } catch (e) {} } return P; };
  const _realmFloor244 = realmFloor;
  realmFloor = function (rs, x0, x1, col, top) { const g = _realmFloor244(rs, x0, x1, col, top); try { skinRect(rs, g, x0, GY - 8, x1 - x0, 500, true); } catch (e) {} return g; };

  // pedras gregas com inscrição (pedra01/pedra02 do projeto original) apoiadas no chão, atrás dos personagens
  const DECO = {
    reino_labirinto: [[260, 1], [2650, 2]], reino_hades: [[420, 2], [2480, 1]], reino_poseidon: [[300, 1], [1350, 2]],
    reino_artemis: [[380, 2], [2250, 1]], reino_afrodite: [[420, 1], [2050, 2]], reino_licia: [[320, 2], [1900, 1]],
  };
  function decoTick(rs) {
    const st = rs.__age, name = rs.getName(), L = DECO[name]; if (!L || st.deco244) return; st.deco244 = true;
    const R = REG_LOOK[name];
    L.forEach(([x, k]) => {
      const sp = new PIXI.Sprite(gtex('deco_pedra' + k)); sp.anchor.set(0.5, 1); sp.scale.set(0.8); sp.position.set(x, GY - 4); sp.zIndex = -15000;
      if (R && R.t === 'pedra' && name !== 'monte_olimpo') sp.tint = R.tint | 0x404040;
      fxLayer(rs).addChild(sp);
    });
  }
  // sombra do Nikias no chão: integra o personagem ao cenário
  function shadowTick(rs) {
    const st = rs.__age, p = rs.getObjects('Gladiador')[0]; if (!p) return;
    if (!st.pShadow244) { const g = new PIXI.Graphics(); g.beginFill(0x000000, 0.3); g.drawEllipse(0, 0, 50, 10); g.endFill(); fxLayer(rs).addChild(g); st.pShadow244 = g; }
    const g = st.pShadow244; let on = true;
    try { on = p.getBehavior('PlatformerObject').isOnFloor(); } catch (e) {}
    g.visible = !p.isHidden() && (p.getOpacity() > 40 || !!st.sd);
    g.x = p.getCenterXInScene(); g.y = p.getY() + p.getHeight() - 3; g.zIndex = p.getZOrder() - 1;
    g.scale.set(p.getWidth() / 130, p.getWidth() / 130); g.alpha = on ? 1 : 0.3;
  }

  // ---------------------------------------------------------------- CRIATURAS DO GDD (lobos, cães do Hades, esqueletos, centauros, górgonas, ciclopes, hoplitas...)
  const BEAST = {
    lobo: { an: 'lobo', nm: 'Lobo selvagem', h: 110, hp: 2, spd: 300, reach: 120, wind: 0.45, atk: 'bite', col: 0x8a8a8a },
    cao: { n: 'cao_hades', nm: 'Cão do Hades', h: 120, hp: 2, spd: 320, reach: 120, wind: 0.4, atk: 'bite', col: 0x4a3a5a },
    esqueleto: { an: 'esqueleto', nm: 'Esqueleto', h: 180, hp: 3, spd: 140, reach: 140, wind: 0.6, atk: 'swing', col: 0xe8e2d0 },
    centauro: { an: 'centauro', nm: 'Centauro arqueiro', h: 200, hp: 4, spd: 260, reach: 0, wind: 0.7, atk: 'shoot', col: 0xc89a6a, keep: 440 },
    gorgona: { an: 'gorgona', nm: 'Górgona', h: 185, hp: 3, spd: 80, reach: 0, wind: 1.0, atk: 'gaze', col: 0x6ac06a, keep: 480 },
    ciclope: { an: 'ciclope', nm: 'Ciclope', h: 290, hp: 8, spd: 100, reach: 200, wind: 0.85, atk: 'smash', col: 0xc89a7a },
    corrompido: { n: 'corrompido', nm: 'Soldado corrompido', h: 185, hp: 3, spd: 170, reach: 130, wind: 0.55, atk: 'swing', col: 0x8a5a3a },
    hoplita: { n: 'hoplita', nm: 'Hoplita encantado', h: 190, hp: 4, spd: 130, reach: 150, wind: 0.6, atk: 'swing', col: 0xc8962e, shield: true },
    arqueiro: { an: 'arqueiro', nm: 'Arqueiro persa', h: 185, hp: 2, spd: 160, reach: 0, wind: 0.7, atk: 'shoot', col: 0xc8962e, keep: 460 },
    espartano: { an: 'espartano', nm: 'Soldado espartano', h: 190, hp: 3, spd: 180, reach: 140, wind: 0.5, atk: 'swing', col: 0xc02a1a },
    pirata: { an: 'pirata', nm: 'Pirata', h: 180, hp: 3, spd: 210, reach: 130, wind: 0.45, atk: 'swing', col: 0x8a2a1a },
  };
  function spawnBeast(rs, type, x) {
    const st = rs.__age, d = BEAST[type]; if (!d) return null; st.beasts = st.beasts || [];
    const g = new PIXI.Graphics(); g.zIndex = 9; fxLayer(rs).addChild(g);
    const bx = BOUNDS[rs.getName()] || [-400, 5000];
    const b = { type, d, g, x: clamp(x, bx[0] + 60, bx[1] - 60), y: GY, hp: d.hp + (AGE.flags.diff === 'dificil' ? 1 : 0), face: -1, state: 'idle', t: 0, cd: rand(0.6, 1.4), hurt: 0, w: d.h * 0.7, ph: rand(0, 6) };
    st.beasts.push(b); burst(rs, b.x, GY - 40, { n: 10, color: [0x2a1a10, d.col], speed: 200, life: 0.5, grav: 300, size: 6 }); return b;
  }
  const beastsAlive = (rs) => ((rs && rs.__age && rs.__age.beasts) || []).filter((b) => !b.dead).length;
  function beastShot(rs, b, kind, tx) {
    const st = rs.__age; st.bshots = st.bshots || [];
    if (!st.bshotG) { st.bshotG = new PIXI.Graphics(); st.bshotG.zIndex = 13; fxLayer(rs).addChild(st.bshotG); }
    const y0 = b.y - b.d.h * 0.62, x0 = b.x + b.face * 40;
    if (kind === 'arrow') st.bshots.push({ k: kind, x: x0, y: y0, vx: b.face * 900, vy: 0, gr: 0, life: 2 });
    else { const T = 1.0, vx = (tx - x0) / T; st.bshots.push({ k: kind, x: x0, y: y0 - 60, vx, vy: -620, gr: 1240, life: 3 }); }
    SFX.shoot();
  }
  function beastShotsTick(rs, dt, p, pc, py) {
    const st = rs.__age; if (!st.bshots || !st.bshotG) return; const g = st.bshotG; g.clear();
    for (let i = st.bshots.length - 1; i >= 0; i--) {
      const s = st.bshots[i]; s.life -= dt; s.vy += s.gr * dt; s.x += s.vx * dt; s.y += s.vy * dt;
      if (s.k === 'arrow') { g.lineStyle(5, 0x5a3a1a); g.moveTo(s.x - Math.sign(s.vx) * 40, s.y); g.lineTo(s.x, s.y); g.lineStyle(0); g.beginFill(0xd8d8e0); g.drawPolygon([s.x, s.y - 6, s.x + Math.sign(s.vx) * 14, s.y, s.x, s.y + 6]); g.endFill(); }
      else { g.beginFill(0x7a6a5a); g.lineStyle(3, 0x3a2e24); g.drawCircle(s.x, s.y, 26); g.endFill(); g.lineStyle(0); }
      let gone = s.life <= 0 || s.y > GY - 10;
      if (!gone && !st.dead && Math.abs(s.x - pc) < (s.k === 'rock' ? 70 : 45) && Math.abs(s.y - py) < 100) { damagePlayer(rs, 1, s.x - Math.sign(s.vx) * 30, 'arrow'); gone = true; }
      if (gone) { if (s.k === 'rock') { burst(rs, s.x, Math.min(s.y, GY - 10), { n: 12, color: [0x7a6a5a, 0xc9b48a], speed: 260, life: 0.5, grav: 600, size: 7 }); SFX.land(); } st.bshots.splice(i, 1); }
    }
  }
  function beastHit(rs, b, p, pc, py) {
    const st = rs.__age; let hit = null;
    if (st.matk && st.matk.t < 0.25 && b.hitBy !== st.matk) {
      const dir = p.isFlippedX() ? -1 : 1;
      if (Math.sign(b.x - pc) === dir && Math.abs(b.x - pc) < playerReach() + b.w * 0.45 && Math.abs((b.y - b.d.h * 0.5) - py) < b.d.h * 0.6 + 70) { hit = 'spear'; b.hitBy = st.matk; }
    }
    if (st.matk !== b.hitBy) b.hitBy = null;
    (st.arrows || []).forEach((a) => { if (!hit && a.s && !a.usedB && Math.abs(a.s.x - b.x) < b.w * 0.5 + 10 && a.s.y > b.y - b.d.h && a.s.y < b.y + 10) { hit = 'arrow'; a.usedB = true; a.life = 99; } });
    if (!hit) return;
    if (b.d.shield && (b.state === 'walk' || b.state === 'idle' || b.state === 'wind') && Math.sign(pc - b.x) === b.face) {
      SFX.block(); burst(rs, b.x + b.face * 50, b.y - b.d.h * 0.5, { n: 8, color: [0xffd36a, 0xffffff], speed: 260, life: 0.3, grav: 0, size: 5 });
      if (!st.v25shieldTip) { st.v25shieldTip = 1; toast('O hoplita bloqueia de frente! Pule por cima ou espere ele atacar.', 2.6); }
      return;
    }
    b.hp -= (E().weapon === 'zeus' ? 2 : 1) * (sdOn(rs) ? 2 : 1); b.hurt = 0.18; b.x += (b.x > pc ? 1 : -1) * 26; SFX.hit();
    burst(rs, b.x, b.y - b.d.h * 0.5, { n: 12, color: [b.d.col, 0xffffff], speed: 260, life: 0.4, grav: 300, size: 6 });
    if (b.state === 'wind' && b.type !== 'ciclope') { b.state = 'rec'; b.t = 0.5; }
    if (b.hp <= 0) { b.dead = true; b.vy = -320; SFX.enemyDie(); AGE.stats.kills++; addXP(rs, b.type === 'ciclope' ? 30 : 8); if (Math.random() < 0.5) addMoney(b.type === 'ciclope' ? 10 : 2); }
  }
  function drawBeast(b, t) {
    const S = b.state, d = b.d, walk = S === 'walk';
    let ok;
    if (d.an) {
      const fr = b.dead ? 7 : S === 'wind' ? 4 : S === 'atk' ? 5 : b.hurt > 0 ? 6 : walk ? walkFr(t + b.ph, d.spd > 250 ? 10 : 7) : 1;
      ok = drawArt(b.g, anim(d.an, fr, { x: b.x, y: b.y, face: b.face, H: d.h, t, hurt: b.hurt > 0 && !b.dead, flash: S === 'wind' ? (b.type === 'gorgona' ? 0xffff60 : 0xffd040) : 0 }));
    } else ok = drawArt(b.g, { n: d.n, x: b.x, y: b.y, face: b.face, H: d.h, t, hurt: b.hurt > 0, flash: S === 'wind' ? 0xffd040 : 0,
      dy: walk ? -Math.abs(Math.sin(t * 10 + b.ph)) * 8 : 0, sy: S === 'wind' ? 0.94 : 1, sx: S === 'atk' ? 1.06 : 1, lean: S === 'wind' ? -0.08 : S === 'atk' ? 0.1 : 0 });
    if (!ok) { const g = b.g; g.clear(); g.scale.set(1); g.x = b.x; g.y = b.y; g.beginFill(d.col); g.drawRoundedRect(-b.w / 2, -d.h, b.w, d.h, 16); g.endFill(); return; }
    const ov = b.g.__ov;
    if (S === 'wind' && !b.dead) { ov.beginFill(0xffd36a); ov.lineStyle(3, 0x2a1a10); ov.drawRect(-9, -d.h - 70, 18, 38); ov.drawRect(-9, -d.h - 26, 18, 14); ov.endFill(); ov.lineStyle(0); }
    if (b.type === 'gorgona' && S === 'wind') { b.g.beginFill(0xffff80, 0.2 + 0.15 * Math.sin(t * 20)); b.g.drawCircle(0, -d.h * 0.8, 70); b.g.endFill(); }
    if (b.type === 'ciclope' && S === 'wind') { b.g.beginFill(0xff3a2a, 0.18 + 0.12 * Math.sin(t * 18)); b.g.drawEllipse(b.face * 60, -4, 260, 18); b.g.endFill(); }
  }
  function updateBeasts(rs, dt) {
    const st = rs.__age, p = player(rs); if (!st.beasts || !p) return;
    const t = now(), pc = cx(p), pf = p.getBehavior('PlatformerObject'), feet = feetY(rs, p, pf), py = p.getY() + p.getHeight() * 0.5;
    const bx = BOUNDS[rs.getName()] || [-400, 5000], pb = PLAYER_BOUNDS[rs.getName()];
    beastShotsTick(rs, dt, p, pc, py);
    for (let i = st.beasts.length - 1; i >= 0; i--) {
      const b = st.beasts[i]; b.hurt -= dt; b.cd -= dt;
      if (b.dead) { b.deadT = (b.deadT || 0) + dt; if (!b.d.an) { b.vy += 1200 * dt; b.y += b.vy * dt * 0.3; } if (b.deadT > 0.7) b.g.alpha -= dt * 1.2; drawBeast(b, t); if (b.g.alpha <= 0) { b.g.destroy(); st.beasts.splice(i, 1); } continue; }
      if (st.cut || st.dead) { drawBeast(b, t); continue; }
      const dx = pc - b.x, adx = Math.abs(dx), d = b.d;
      if (b.state !== 'atk') b.face = dx < 0 ? -1 : 1;
      if (b.state === 'idle') { if (adx < 1000) b.state = 'walk'; }
      else if (b.state === 'walk') {
        const ranged = d.keep, want = ranged ? d.keep : Math.max(60, d.reach - 30);
        if (adx > want + 40) b.x += b.face * d.spd * dt; else if (ranged && adx < want - 120) b.x -= b.face * d.spd * 0.8 * dt;
        const ready = b.cd <= 0 && (ranged ? adx < 950 : d.atk === 'charge' ? adx < 800 : adx < d.reach + 20);
        if (ready) { b.state = 'wind'; b.t = d.wind * (AGE.flags.diff === 'facil' ? 1.35 : 1); if (d.atk !== 'bite') SFX.warn(); }
      } else if (b.state === 'wind') {
        b.t -= dt;
        if (b.t <= 0) {
          b.state = 'atk'; b.hitDone = false;
          if (d.atk === 'bite') { b.t = 0.28; SFX.whoosh(); }
          else if (d.atk === 'swing') { b.t = 0.22; SFX.swing(); }
          else if (d.atk === 'charge') { b.t = 1.0; SFX.whoosh(); }
          else if (d.atk === 'shoot') { b.t = 0.2; beastShot(rs, b, 'arrow'); }
          else if (d.atk === 'rock') { b.t = 0.35; beastShot(rs, b, 'rock', pc); }
          else if (d.atk === 'smash') { b.t = 0.4; SFX.bigHit(); shake(rs, 10, 0.4); burst(rs, b.x + b.face * 80, GY - 10, { n: 22, color: [0xc9b48a, 0x8a7a5a], speed: 380, life: 0.6, grav: 700, size: 8 }); if (Math.abs(pc - (b.x + b.face * 60)) < 270 && feet > GY - 70) damagePlayer(rs, 1, b.x, 'melee'); }
          else if (d.atk === 'gaze') {
            b.t = 0.3; const facing = (p.isFlippedX() ? -1 : 1) === Math.sign(b.x - pc);
            if (adx < 800 && facing && !st.shield) { if (damagePlayer(rs, 1, b.x, 'magic')) { st.rootT = 1.0; try { p.setColor('170;170;170'); setTimeout(() => { try { p.setColor('255;255;255'); } catch (e) {} }, 900); } catch (e) {} } toast('Você olhou para a Górgona! Vire de COSTAS quando ela brilhar.', 2.2); }
            else if (adx < 800 && !st.v25gazeOk) { st.v25gazeOk = 1; toast('Boa! De costas (ou de escudo), o olhar da Górgona não pega.', 2.2); }
          }
        }
      } else if (b.state === 'atk') {
        b.t -= dt;
        if (d.atk === 'bite') b.x += b.face * 620 * dt;
        if (d.atk === 'charge') b.x += b.face * 640 * dt;
        if ((d.atk === 'bite' || d.atk === 'swing' || d.atk === 'charge') && !b.hitDone) {
          const r = d.atk === 'charge' ? 90 : d.reach;
          if (Math.abs(pc - b.x) < r && Math.sign(pc - b.x) !== -b.face * (d.atk === 'charge' ? 0 : 1) && feet > GY - d.h * 0.9) { b.hitDone = true; damagePlayer(rs, 1, b.x, 'melee'); }
        }
        if (b.t <= 0) { b.state = 'rec'; b.t = d.atk === 'charge' ? 0.9 : 0.55; b.cd = rand(1.2, 2.2); }
      } else if (b.state === 'rec') { b.t -= dt; if (b.t <= 0) b.state = 'walk'; }
      b.x = clamp(b.x, bx[0] + 40, bx[1] - 40);
      if (pb && pb[0] < pb[1] && pc >= pb[0] - 40) b.x = clamp(b.x, pb[0] - 400, pb[1]);
      beastHit(rs, b, p, pc, py); drawBeast(b, t);
    }
  }
  const BEAST_SPAWNS = {
    reino_artemis: [[450, ['lobo', 'lobo'], 900], [2000, ['centauro'], 650], [2550, ['lobo', 'lobo'], 560]],
    reino_hades: [[600, ['cao', 'cao'], 800], [1500, ['esqueleto', 'esqueleto'], 700], [3480, ['cao'], 300]],
    reino_poseidon: [[450, ['pirata', 'pirata'], 750], [900, ['gorgona'], 800], [3250, ['gorgona'], 450]],
    reino_labirinto: [[2250, ['esqueleto'], 550]],
    reino_afrodite: [[1300, ['hoplita'], 700], [2250, ['corrompido', 'corrompido'], 550]],
    reino_licia: [[250, ['lobo', 'lobo'], 850], [1050, ['arqueiro'], 700], [1650, ['centauro'], 700], [2150, ['ciclope'], 650], [2650, ['lobo', 'arqueiro'], 400]],
  };
  const ARENA_BEASTS = { 2: ['lobo', 'lobo'], 3: ['arqueiro'], 4: ['pirata', 'espartano'], 5: ['hoplita', 'espartano'], 6: ['centauro'], 7: ['corrompido', 'corrompido'], 8: ['ciclope'], 9: ['gorgona', 'esqueleto', 'cao'] };
  function beastSpawnTick(rs) {
    const st = rs.__age, name = rs.getName(), p = player(rs); if (!p || st.cut) return;
    const pc = cx(p); st.v25sp = st.v25sp || {};
    (BEAST_SPAWNS[name] || []).forEach(([x, types, ahead], i) => {
      if (st.v25sp[i] || pc < x) return; st.v25sp[i] = 1;
      types.forEach((ty, k) => spawnBeast(rs, ty, x + ahead + k * 160));
    });
    if (name === ARENA && st.ar && st.ar.phase === 'fight' && st.v25wave !== st.ar.wave) {
      st.v25wave = st.ar.wave; (ARENA_BEASTS[st.ar.wave] || []).forEach((ty, k) => setTimeout(() => { if (curScene === rs) spawnBeast(rs, ty, k % 2 ? pc - 750 : pc + 750); }, 600 + k * 500));
    }
  }
  const _clearArena25 = clearArena;
  clearArena = function (rs, B) { _clearArena25(rs, B); ((rs.__age && rs.__age.beasts) || []).forEach((b) => { if (!b.dead) { b.dead = true; b.vy = -200; } }); };
  const _zeusStrike25 = zeusStrike;
  zeusStrike = function (rs) {
    const r = _zeusStrike25.apply(this, arguments);
    try { const p = player(rs), pc = cx(p); (rs.__age.beasts || []).forEach((b) => { if (!b.dead && Math.abs(b.x - pc) < 1000) { b.hp -= 3; b.hurt = 0.3; if (b.hp <= 0) { b.dead = true; b.vy = -300; AGE.stats.kills++; } } }); } catch (e) {}
    return r;
  };

  // ---------------------------------------------------------------- CAPÍTULO EXTRA — AS MONTANHAS DA LÍCIA e A QUIMERA
  const LIC = { arenaL: 3200, arenaR: 4250 };
  REALM.reino_licia = { ch: 'EXTRA', title: 'As Montanhas da Lícia', place: 'Montanhas da Lícia', key: 'licia', portal: 4300 };
  MEM.reino_licia = Object.assign({ n: 'EXTRA', realm: true, year: '', portal: 0 }, REALM.reino_licia);
  GAMEPLAY.push('reino_licia'); PLACE.reino_licia = 'Montanhas da Lícia'; STAGE.reino_licia = 4; ATK_SCENES.push('reino_licia'); SCENE_TRACK.reino_licia = 'boss';
  if (!gdjs.reino_95liciaCode) gdjs.reino_95liciaCode = { func: function () {}, idToCallbackMap: new Map(), localVariables: [] };
  BOUNDS.reino_licia = [-430, 4400]; AMB_KIND.reino_licia = 'hub';
  CK_ALTARS.reino_licia = [1350, 2900]; CK_SCENES.push('reino_licia');
  TIPS_SCENE.reino_licia = ['Quando a boca da Quimera brilhar laranja, saia da FRENTE dela ou segure o ESCUDO.', 'A marca vermelha no chão mostra onde a Quimera vai cair: saia de lá!', 'Não pise nas poças verdes de veneno da cauda de serpente.', 'Depois do salto ela fica cansada: é a hora de atacar.'];
  BOSS_INFO.unshift([/QUIMERA/, 'FERA DA LÍCIA', 'Saia da frente quando a boca brilhar']);
  function setupLicia(rs) {
    const st = rs.__age, layer = fxLayer(rs); st.enemies = []; st.apples = [];
    realmSky(rs, 0x4a7ac8, 0x9ac4ec, 0xf4e4c4, false);
    const g = new PIXI.Graphics(); g.zIndex = -90000; layer.addChild(g);
    ridge(g, -1500, 5600, 900, 260, 200, 0x6a6a72, 4);
    g.beginFill(0xffffff, 0.6); for (let i = 0; i < 10; i++) g.drawEllipse(rand(-800, 5000), rand(120, 380), rand(140, 260), rand(26, 44)); g.endFill();
    realmFloor(rs, -1000, 5200, 0x7a6448, 0xa8946a);
    platform(rs, 850, 840, 200, 36, 0x8a7a5a); platform(rs, 1500, 800, 190, 36, 0x8a7a5a); platform(rs, 2050, 760, 200, 36, 0x8a7a5a);
    platform(rs, LIC.arenaL + 230, 830, 170, 36, 0x8a7a5a); platform(rs, LIC.arenaR - 380, 830, 170, 36, 0x8a7a5a);
    st.fxG = new PIXI.Graphics(); st.fxG.zIndex = 12; layer.addChild(st.fxG);
    st.qg = new PIXI.Graphics(); st.qg.zIndex = 12; layer.addChild(st.qg);
    st.lic = { phase: 'explore' };
    const p = player(rs); if (p) p.setX(-250);
    realmIntro(rs, 'EXTRA', [
      { say: 'As Montanhas da Lícia, no sul da Ásia Menor. Dizem que o fogo sai das próprias rochas...', dur: 4 },
      { say: 'Aqui vive a QUIMERA: leão na frente, cabra no meio e serpente no lugar da cauda. Ares a libertou.', dur: 4.4 },
      { say: 'Cuidado com os lobos, os centauros e o CICLOPE que guardam a trilha.', dur: 3.4 },
    ], () => toast('Atravesse as montanhas e vença a Quimera.', 2.6));
  }
  function updateLicia(rs, dt) {
    const st = rs.__age, L = st.lic, p = player(rs); if (!L || !p) return;
    const pc = cx(p), t = now();
    if (L.phase === 'explore') { memHud('MONTANHAS DA LÍCIA ▶'); if (pc > LIC.arenaL + 120 && !st.cut) startQuimera(rs); }
    else if (L.phase === 'boss') { memHud(''); updateQuimera(rs, dt, t); }
  }
  function startQuimera(rs) {
    const st = rs.__age; st.lic.phase = 'boss';
    st.arenaWall = platform(rs, LIC.arenaL - 80, 380, 60, 600, 0x6a5a40);
    PLAYER_BOUNDS.reino_licia = [LIC.arenaL - 20, LIC.arenaR - 40];
    const B = makeBoss(rs, { name: 'A QUIMERA, FERA DA LÍCIA', x: LIC.arenaR - 320, w: 330, h: 220, hp: { facil: 24, normal: 34, dificil: 46 }, face: -1 });
    B.globs = []; B.pud = []; B.air = 0;
    B.onDie = (rs2) => { PLAYER_BOUNDS.reino_licia = null; B.globs = []; B.pud = []; finishLicia(rs2); };
    cutscene(rs, [{ cam: LIC.arenaR - 320, dur: 1.2 }, { fn: () => { SFX.roar(); shake(rs, 12, 0.8); } },
      { say: 'Um rugido de leão, um balido de cabra e um silvo de serpente ao mesmo tempo... É a QUIMERA!', dur: 4 },
      { say: 'Dica: boca brilhando = FOGO na frente dela (saia ou use o ESCUDO). Marca vermelha = SALTO. Poças verdes = VENENO.', dur: 5.4 },
      { cam: 'player', dur: 0.8 }], () => { B.active = true; B.state = 'walk'; B.st = 1.2; });
  }
  const QH = 250;   // altura do corpo da Quimera no jogo; boca/fogo medidos no quadro 5 da arte (ponta do fogo a 0,59·altura à frente, 0,32·altura acima do chão)
  function drawQuimera(g, B, t) {
    const S = B.state;
    // quadro 4 = sopro de fogo saindo da boca; quadro 8 = rugido (preparo). O quadro 5 do pacote traz só a ponta do fogo do quadro 4 vazada atrás do corpo, por isso não é usado
    const fr = B.dead ? 7 : S === 'fire' ? 4 : (S === 'fire0' || S === 'leap0' || S === 'poison0') ? 8 : S === 'leap' ? 3 : S === 'tired' ? 6 : S === 'walk' ? walkFr(t, 6) : 1;
    const ok = drawArt(g, anim('quimera', fr, { x: B.x, y: B.y - (B.air || 0), face: B.face, H: QH, t, hurt: B.hurtT > 0, noShadow: true,
      flash: S === 'fire0' ? 0xffa040 : S === 'leap0' ? 0xff6060 : S === 'poison0' ? 0x80ff80 : 0, tint: S === 'tired' ? 0xa8a8b0 : 0 }));
    if (!ok) { g.clear(); g.scale.set(1); g.x = B.x; g.y = B.y - (B.air || 0); return; }
    if (S === 'fire0') { g.beginFill(0xff8a2a, 0.3 + 0.2 * Math.sin(t * 20)); g.drawCircle(B.face * 0.33 * QH, -0.65 * QH, 36); g.endFill(); }   // boca aberta do rugido
    if (S === 'tired') { const ov = g.__ov; ov.beginFill(0xffffff, 0.8); for (let k = 0; k < 3; k++) ov.drawRect(B.face * 0.1 * QH + k * 22, -QH - 20 - k * 24 - ((t * 30) % 20), 14, 4); ov.endFill(); }
  }
  function updateQuimera(rs, dt, t) {
    const st = rs.__age, B = st.boss2, p = player(rs); if (!B || !p) return;
    const pc = cx(p), pf = p.getBehavior('PlatformerObject'), feet = feetY(rs, p, pf), q = st.qg; B.t = (B.t || 0) + dt; B.hurtT -= dt; B.inv -= dt;
    bossFx(rs, B, dt); q.clear();
    q.beginFill(0x000000, 0.25); q.drawEllipse(B.x, GY - 3, 150 * (1 - Math.min(0.5, (B.air || 0) / 700)), 14); q.endFill();
    // poças de veneno e bolas de veneno
    for (let i = B.pud.length - 1; i >= 0; i--) {
      const u = B.pud[i]; u.t -= dt; const a = Math.min(1, u.t);
      q.beginFill(0x5ad04a, 0.45 * a); q.drawEllipse(u.x, GY - 2, 80, 16); q.endFill(); q.beginFill(0xb8ff80, 0.5 * a); q.drawEllipse(u.x + Math.sin(t * 3 + i) * 20, GY - 6, 20, 6); q.endFill();
      if (!st.dead && Math.abs(pc - u.x) < 80 && feet > GY - 30) { st.slowT = Math.max(st.slowT || 0, 0.5); u.tick = (u.tick || 0) - dt; if (u.tick <= 0) { u.tick = 0.9; damagePlayer(rs, 1, u.x, 'poison'); } }
      if (u.t <= 0) B.pud.splice(i, 1);
    }
    for (let i = B.globs.length - 1; i >= 0; i--) {
      const o = B.globs[i]; o.vy += 1300 * dt; o.x += o.vx * dt; o.y += o.vy * dt;
      q.beginFill(0x5ad04a); q.lineStyle(3, 0x2a6a1a); q.drawCircle(o.x, o.y, 16); q.endFill(); q.lineStyle(0);
      if (o.y >= GY - 6) { B.pud.push({ x: o.x, t: 4.5 }); burst(rs, o.x, GY - 10, { n: 8, color: [0x5ad04a, 0xb8ff80], speed: 180, life: 0.4, grav: 500, size: 6 }); B.globs.splice(i, 1); }
    }
    if (B.state === 'leap0' || B.state === 'leap') { q.beginFill(0xff3a2a, 0.25 + 0.2 * Math.sin(t * 18)); q.drawEllipse(B.tx, GY - 4, 190, 22); q.endFill(); }
    if (B.state === 'fire0') { q.beginFill(0xff8a2a, 0.12 + 0.1 * Math.sin(t * 16)); q.drawRect(Math.min(B.x + B.face * 0.42 * QH, B.x + B.face * 620), GY - 0.3 * QH - 90, 620 - 0.42 * QH, 180); q.endFill(); }
    if (B.state === 'fire') {
      const x0 = B.x + B.face * 0.86 * QH, y0 = GY - 0.3 * QH;   // continua a partir da ponta do fogo desenhado no quadro 4; alcance visual = alcance do dano (620)
      for (let k = 0; k < 3; k++) { const L = 620 - 0.86 * QH + Math.sin(t * 30 + k) * 20; q.beginFill([0xff3a1a, 0xff8a2a, 0xffd36a][k], 0.75 - k * 0.15); q.drawPolygon([x0, y0 - 18 + k * 6, x0 + B.face * L, y0 - 90 + k * 30, x0 + B.face * L, y0 + 90 - k * 30, x0, y0 + 18 - k * 6]); q.endFill(); }
    }
    drawQuimera(B.g, B, t);
    if (B.dead) { B.g.alpha = Math.max(0, B.g.alpha - dt * 0.8); B.air = 0; return; }
    if (!B.active) return;
    const rage = B.hp < B.hpMax / 2, Lb = LIC.arenaL + 140, Rb = LIC.arenaR - 140; B.st -= dt;
    if (B.state === 'walk') {
      B.face = pc < B.x ? -1 : 1; if (Math.abs(pc - B.x) > 280) B.x += B.face * (rage ? 180 : 125) * dt; B.x = clamp(B.x, Lb, Rb);
      if (B.st <= 0) {
        const r = Math.random(); B.state = r < 0.4 ? 'fire0' : r < 0.75 ? 'leap0' : 'poison0';
        B.st = B.state === 'fire0' ? (rage ? 0.75 : 0.95) : B.state === 'leap0' ? (rage ? 0.6 : 0.8) : 0.6; if (B.state === 'leap0') B.tx = clamp(pc, Lb, Rb); SFX.warn();
      }
    } else if (B.state === 'fire0') { if (B.st <= 0) { B.state = 'fire'; B.st = rage ? 1.4 : 1.1; B.fireHit = false; SFX.whoosh(); shake(rs, 6, 0.4); } }
    else if (B.state === 'fire') {
      const dx = (pc - B.x) * B.face;
      if (!B.fireHit && dx > 40 && dx < 620 && feet > GY - 280) { if (damagePlayer(rs, 1, B.x, 'melee')) B.fireHit = true; }
      if (B.st <= 0) { B.state = 'walk'; B.st = rage ? 0.9 : 1.4; }
    } else if (B.state === 'leap0') { B.face = B.tx < B.x ? -1 : 1; if (B.st <= 0) { B.state = 'leap'; B.st = 0.8; B.lx0 = B.x; SFX.jump(); } }
    else if (B.state === 'leap') {
      const k = 1 - Math.max(0, B.st) / 0.8; B.x = B.lx0 + (B.tx - B.lx0) * k; B.air = Math.sin(k * Math.PI) * 340;
      if (B.st <= 0) {
        B.air = 0; B.x = B.tx; SFX.bigHit(); shake(rs, 14, 0.5); burst(rs, B.x, GY - 10, { n: 26, color: [0xc9b48a, 0x8a7a5a], speed: 420, life: 0.6, grav: 700, size: 8 });
        if (Math.abs(pc - B.x) < 200 && feet > GY - 70) damagePlayer(rs, 1, B.x, 'melee');
        B.state = 'tired'; B.st = rage ? 1.0 : 1.5;
      }
    } else if (B.state === 'poison0') {
      if (B.st <= 0) {
        const n = rage ? 5 : 3, x0 = B.x - B.face * 0.45 * QH, y0 = GY - 0.49 * QH;   // sai da cabeça de serpente da cauda (quadro 8)
        for (let k = 0; k < n; k++) { const tx = clamp(pc + (k - (n - 1) / 2) * 150, Lb - 100, Rb + 100), T = 0.9; B.globs.push({ x: x0, y: y0, vx: (tx - x0) / T, vy: (GY - y0 - 0.5 * 1300 * T * T) / T }); }
        SFX.shoot(); B.state = 'walk'; B.st = rage ? 1.2 : 1.7;
      }
    } else if (B.state === 'tired') { if (B.st <= 0) { B.state = 'walk'; B.st = 1.0; } }
  }
  function finishLicia(rs) {
    AGE.story.realm = AGE.story.realm || {}; AGE.story.realm.licia = true;
    addXP(rs, 250); addMoney(150); E().pts = (E().pts || 0) + 2;
    AGE.restoreHubX = REALM.reino_licia.portal;
    cutscene(rs, [{ wait: 0.8 }, { fn: () => SFX.fanfare() }, { title: 'A QUIMERA CAIU', sub: '+2 PONTOS DE EVOLUÇÃO • +150 DRACMAS', dur: 3 },
      { say: 'No mito, o herói Belerofonte venceu a Quimera montado em Pégaso, o cavalo alado.', dur: 4.2 },
      { say: 'Na Lícia (sul da atual Turquia) existe até hoje um lugar onde chamas saem das rochas: o monte Quimera.', dur: 4.6 },
      { title: 'CAPÍTULO EXTRA CONCLUÍDO', sub: 'MONTANHAS DA LÍCIA', dur: 2.4 }], () => { saveProgress(rs, 'caminho_deuses', { notify: false }); goScene(rs, 'caminho_deuses', true); });
  }

  // ---------------------------------------------------------------- Caminho dos Deuses: Atena com a arte nova, Hefesto (forja) e Hera (missões)
  const HUB_GODS = [{ k: 'hera', n: 'hera_p', x: -300, name: 'Hera, rainha do Olimpo' }, { k: 'hefesto', n: 'hefesto_c', x: 3675, name: 'Hefesto, deus da forja' }];
  function choice(title, opts) {
    buildUI(); let pnl = document.querySelector('.age-choice');
    if (!pnl) { pnl = document.createElement('div'); pnl.className = 'age-panel age-choice'; pnl.innerHTML = '<div class="age-box" style="max-width:min(92vw,720px)"><h1></h1><div class="btns"></div></div>'; UI.root.appendChild(pnl); }
    pnl.querySelector('h1').textContent = title; const g = getGame(); if (g) { g.pause(true); AGE._paused = true; }
    const close = () => { closeMenu(); if (g) g.pause(false); AGE._paused = false; };
    openMenu(pnl, opts.map(([label, fn]) => ({ label, action: () => { close(); if (fn) fn(); } })), { onEsc: close });
  }
  function talkHefesto(rs) {
    const e = E(); e.q = e.q || {}; const n = e.q.hef || 0, cost = 120 + n * 80;
    const H = (text) => ({ who: 'npc', name: 'Hefesto, deus da forja', text });
    if (n >= 3) return startDialogue(rs, [H('Sua lança já é a melhor que eu sei forjar. Nem Ares tem uma igual!')]);
    startDialogue(rs, [H('Sou Hefesto, o ferreiro dos deuses. Forjei o raio de Zeus, o tridente de Poseidon e a armadura de Aquiles.'),
      H('Com dracmas eu reforço sua arma: +1 de FORÇA para sempre. Melhoria ' + (n + 1) + ' de 3: ' + cost + ' dracmas.')], () => {
      choice('FORJA DE HEFESTO', [['Reforçar a arma (' + cost + ' dracmas)', () => {
        if ((e.money || 0) < cost) { SFX.deny(); toast('Faltam dracmas: você tem ' + (e.money || 0) + ' de ' + cost + '.', 2.4); return; }
        e.money -= cost; e.F = (e.F || 0) + 1; e.q.hef = n + 1; SFX.clang(); SFX.itemGet(); toast('HEFESTO REFORÇOU SUA ARMA! FORÇA +1 (' + (n + 1) + '/3)', 2.6);
        saveProgress(rs, rs.getName(), { notify: false });
      }], ['Agora não', null]]);
    });
  }
  function rqAllDone() { try { return Object.keys(RQ).filter((n) => rqDone(n)).length; } catch (e) { return 0; } }
  function talkHera(rs) {
    const e = E(); e.q = e.q || {}; const done = rqAllDone(), tier = e.q.hera || 0;
    const H = (text) => ({ who: 'npc', name: 'Hera, rainha do Olimpo', text });
    const lines = [H('Sou Hera, rainha do Olimpo e protetora das famílias. O pavão é o meu símbolo.')];
    let reward = null;
    if (tier === 0 && done >= 2) { lines.push(H('Você ajudou quem precisava em ' + done + ' reinos. Receba minha bênção: +2 pontos de evolução e 120 dracmas.')); reward = () => { e.q.hera = 1; e.pts = (e.pts || 0) + 2; addMoney(120); }; }
    else if (tier === 1 && done >= 5) { lines.push(H('Todas as cinco missões dos reinos! Até Zeus ficaria orgulhoso. Leve +3 pontos de evolução e 250 dracmas.')); reward = () => { e.q.hera = 2; e.pts = (e.pts || 0) + 3; addMoney(250); }; }
    else if (tier >= 2) lines.push(H('Os reinos estão em paz graças a você. Vá, herói: o Olimpo espera.'));
    else lines.push(H('Em cada reino alguém precisa de ajuda: jovens no Labirinto, filhotes no bosque, almas no Submundo, flechas de Eros e pérolas no mar.'),
      H('Você completou ' + done + ' de 5. ' + (tier === 0 ? 'Complete 2 e volte aqui.' : 'Complete as 5 e eu lhe darei um presente maior.')));
    startDialogue(rs, lines, () => { if (reward) { reward(); SFX.fanfare(); toast('BÊNÇÃO DE HERA!', 2.4); saveProgress(rs, rs.getName(), { notify: false }); } });
  }
  function hubTick(rs, input) {
    const st = rs.__age, p = player(rs); if (rs.getName() !== 'caminho_deuses' || !p) return;
    const t = now(), pc = cx(p);
    if (st.atena && !st.v25at) { const tx = gtex('atena_full'); if (tvalid(tx)) { st.v25at = 1; const s = st.atena.s; try { s.stop && s.stop(); } catch (e) {} s.textures = [tx]; s.anchor.set(0.5, 1); s.scale.set(230 / tx.height); s.tint = 0xffffff; s.y = GY; } }
    if (!st.v25gods) st.v25gods = HUB_GODS.map((G) => { const c = new PIXI.Container(); c.zIndex = 6; fxLayer(rs).addChild(c); const g = new PIXI.Graphics(); c.addChild(g); const s = new PIXI.Sprite(gtex(G.n)); s.anchor.set(0.5, 1); c.addChild(s); return Object.assign({ c, g, s }, G); });
    st.v25gods.forEach((G) => {
      const g = G.g; g.clear(); G.c.x = G.x; G.c.y = GY;
      g.beginFill(G.k === 'hefesto' ? 0xff8a2a : 0xc8a0ff, 0.16 + 0.08 * Math.sin(t * 3)); g.drawEllipse(0, -170, 120, 130); g.endFill();
      g.beginFill(0xe6dfcc); g.drawRect(-62, -44, 124, 44); g.endFill(); g.beginFill(0xc8bfa8); g.drawRect(-74, -58, 148, 16); g.endFill();
      if (tvalid(G.s.texture)) { G.s.scale.set(165 / G.s.texture.height); G.s.y = -64 + Math.sin(t * 2 + G.x) * 6; }
      if (G.k === 'hefesto' && Math.random() < 0.12) burst(rs, G.x + rand(-40, 40), GY - 120, { n: 1, color: [0xff8a2a, 0xffd36a], speed: 80, life: 0.5, grav: 200, size: 5 });
    });
    const ICON = { labirinto: 'raio', artemis: 'arco', hades: 'elmo', afrodite: 'cinto', poseidon: 'tridente' };
    (st.hubPortals || []).forEach((o) => {
      const R = REALM[o.n]; if (!R) return;
      if (o.n === 'reino_licia') o.t.text = 'MONTANHAS\nDA LÍCIA' + (realmDone('licia') ? '  ✔' : '');
      const ic = ICON[R.key]; if (!ic) return;
      if (!o.ic) { o.ic = new PIXI.Sprite(gtex('i_' + ic)); o.ic.anchor.set(0.5); o.ic.zIndex = 6; fxLayer(rs).addChild(o.ic); }
      const has = realmDone(R.key); if (tvalid(o.ic.texture)) o.ic.scale.set(84 / o.ic.texture.height);
      o.ic.x = o.x; o.ic.y = GY - 200 + Math.sin(t * 2 + o.x) * 8; o.ic.tint = has ? 0xffffff : 0x3a3a4a; o.ic.alpha = has ? 1 : 0.7;
    });
    if (st.cut || st.dlg || st.quiz || st.dead || activeMenu) return;
    const near = st.v25gods.find((G) => Math.abs(G.x - pc) < 120); if (!near) return;
    st.extraPrompt = 'Falar com ' + near.name.split(',')[0];
    if (input.wasKeyJustPressed(69)) { input.clearAllPressedKeys(); if (near.k === 'hefesto') talkHefesto(rs); else talkHera(rs); }
  }
  // ---------------------------------------------------------------- GALERIA (GDD: "Extras — galeria de personagens e artes")
  const GAL = [
    ['PERSONAGENS', [['npc:leandros', 'Leandros'], ['npc:hermon', 'Hermon'], ['npc:socrates', 'Sócrates'], ['npc:agata', 'Ágata'], ['npc:dafne', 'Dafne'], ['npc:teano', 'Teano'], ['npc:ferreiro', 'Brontes'],
      ['npc:soldado', 'Dêmos'], ['npc:caronte', 'Caronte'], ['npc:pericles', 'Péricles'], ['npc:fidias', 'Fídias'], ['npc:temistocles', 'Temístocles'], ['pt2_ariadne', 'Ariadne'], ['pt2_eros', 'Eros'], ['glauke', 'Glaukê']]],
    ['DEUSES', [['pt_atena', 'Atena'], ['pt_zeus', 'Zeus'], ['pt_ares', 'Ares'], ['pt_poseidon', 'Poseidon'], ['pt_hades', 'Hades'], ['pt_artemis', 'Ártemis'], ['pt_afrodite', 'Afrodite'],
      ['pt2_hefesto', 'Hefesto'], ['pt2_hermes', 'Hermes'], ['pt2_hera', 'Hera'], ['atena_full', 'Atena (corpo inteiro)'], ['zeus_full', 'Zeus (corpo inteiro)']]],
    ['CRIATURAS E CHEFES', [['c_espartano_1', 'Soldado espartano'], ['c_arqueiro_1', 'Arqueiro persa'], ['c_pirata_1', 'Pirata'], ['hoplita', 'Hoplita'], ['corrompido', 'Soldado corrompido'], ['c_lobo_1', 'Lobo selvagem'],
      ['cao_hades', 'Cão do Hades'], ['c_harpia_1', 'Harpia'], ['c_esqueleto_1', 'Esqueleto'], ['c_centauro_1', 'Centauro'], ['c_gorgona_1', 'Górgona'], ['c_ciclope_1', 'Ciclope'], ['c_minotauro_1', 'Minotauro'],
      ['c_medusa_1', 'Medusa'], ['c_cerbero_1', 'Cérbero'], ['c_talos_1', 'Talos'], ['c_quimera_1', 'Quimera'], ['poseidon_c', 'Poseidon corrompido'], ['hades_d', 'Hades sombrio'], ['ares_d', 'Ares (final)'], ['ares_a', 'Ares, o antagonista']]],
    ['ITENS E ARTEFATOS', [['i_raio', 'Raio de Zeus'], ['i_arco', 'Arco de Ártemis'], ['i_elmo', 'Elmo das Trevas'], ['i_cinto', 'Cinto de Afrodite'], ['i_tridente', 'Tridente de Poseidon'], ['i_escudo', 'Escudo de Atena'],
      ['i_sandalias', 'Sandálias de Hermes'], ['i_bronze', 'Bronze'], ['i_cobre', 'Cobre'], ['i_estanho', 'Estanho'], ['i_carvao', 'Carvão'], ['i_dracma', 'Dracma']]],
    ['CENÁRIOS', [['bg_atenas_g', 'Atenas'], ['bg_vila', 'Vila (invasão)'], ['bg_templo_atena', 'Templo de Atena'], ['bg_salao', 'Salão da Memória'], ['bg_costas_atenas', 'Costas de Atenas'], ['bg_atenas2', 'Atenas (urbano)'],
      ['bg_labirinto', 'Labirinto'], ['bg_labirinto_g', 'Labirinto de Creta'], ['bg_floresta', 'Floresta de Ártemis'], ['bg_bosque', 'Bosque de Ártemis'], ['bg_hades_g', 'Reino de Hades'], ['bg_submundo', 'Submundo'],
      ['bg_jardim', 'Jardim de Afrodite'], ['bg_afrodite', 'Templo de Afrodite'], ['bg_costa', 'Costa de Poseidon'], ['bg_dominio', 'Domínio de Poseidon'], ['bg_templo_poseidon', 'Templo de Poseidon'],
      ['bg_licia_g', 'Montanhas da Lícia'], ['bg_caminho_olimpo', 'Caminho do Olimpo'], ['bg_olimpo', 'Monte Olimpo'], ['bg_olimpo_g', 'Olimpo'], ['bg_arena_ares', 'Arena de Ares'], ['bg_arena_herois', 'Arena dos Heróis'], ['bg_ilhas_titas', 'Ilhas dos Titãs']]],
  ];
  const GAL_CSS = `.age-gal .txt { max-height: 60vh; overflow-y: auto; text-align: left; touch-action: pan-y; }
  .age-gal h3 { font-family: AgePixel, monospace; font-size: max(11px, 1vw); color: #ffd36a; margin: 1.4vh 0 .8vh; letter-spacing: 2px; }
  .age-gal .gr { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(24vw, 130px), 1fr)); gap: 1vh; }
  .age-gal figure { margin: 0; background: rgba(0,0,0,.35); border: 2px solid #7a5a2a; border-radius: 4px; padding: .6vh; text-align: center; }
  .age-gal figure div { height: 13vh; min-height: 60px; background: center / contain no-repeat; image-rendering: auto; }
  .age-gal figure.wide div { background-size: cover; }
  .age-gal figcaption { font-family: AgeBody, monospace; font-size: max(13px, 1.2vw); color: #f6ead0; margin-top: .4vh; }`;
  try { const s2 = document.createElement('style'); s2.textContent = GAL_CSS; (document.head || document.documentElement).appendChild(s2); } catch (e) {}
  function openGallery(back) {
    buildUI(); let pnl = document.querySelector('.age-gal');
    if (!pnl) {
      pnl = document.createElement('div'); pnl.className = 'age-panel age-gal';
      pnl.innerHTML = '<div class="age-box" style="max-width:min(95vw,1000px);width:95vw"><h1>GALERIA</h1><div class="txt">' + GAL.map(([sec, list]) => '<h3>' + sec + '</h3><div class="gr">' +
        list.map(([k, nm]) => '<figure class="' + (k.indexOf('bg_') === 0 ? 'wide' : '') + '"><div style="background-image:' + cssUrl(ptFile(k)).replace(/"/g, "'") + (k.indexOf('npc:') === 0 ? ';background-size:auto 112%;background-position:50% 0' : '') + '"></div><figcaption>' + esc(nm) + '</figcaption></figure>').join('') + '</div>').join('') +
        '</div><div class="btns"></div></div>';
      UI.root.appendChild(pnl);
    }
    const done = () => { closeMenu(); if (back) back(); };
    openMenu(pnl, [{ label: 'Voltar', action: done }], { onEsc: done });
    const tx = pnl.querySelector('.txt'); if (tx) tx.scrollTop = 0;
  }
  AGE.openGallery = openGallery;

  // ---------------------------------------------------------------- bestiário com a arte do GDD + criaturas novas
  const artImg = (n) => '<img src="' + GA(n) + '" alt="">';
  [['soldado', 'c_espartano_1'], ['capitao', 'hoplita'], ['ares1', 'ares_a'], ['persa', 'c_arqueiro_1'], ['pirata', 'c_pirata_1'], ['minotauro', 'c_minotauro_1'], ['harpia', 'c_harpia_1'], ['esqueleto', 'c_esqueleto_1'],
    ['cerbero', 'c_cerbero_1'], ['medusa', 'c_medusa_1'], ['talos', 'c_talos_1'], ['ares2', 'ares_d'], ['cacador', 'c_arqueiro_1'], ['guarda', 'hoplita'], ['tirano', 'corrompido']].forEach(([id, n]) => { const b = BEST.find((x) => x.id === id); if (b) b.ic = artImg(n); });
  BEST.push(
    { id: 'lobo', n: 'Lobo selvagem', sc: ['reino_artemis', 'reino_licia', 'arena_coliseu'], ic: artImg('c_lobo_1'), how: 'Corre e morde. Quando ele se agachar, recue ou bloqueie e contra-ataque.', x: 'Segundo a lenda, Rômulo e Remo, fundadores de Roma, foram criados por uma loba.' },
    { id: 'cao', n: 'Cão do Hades', sc: ['reino_hades', 'arena_coliseu'], ic: artImg('cao_hades'), how: 'Rápido como um lobo: espere a mordida passar e ataque.', x: 'Os gregos imaginavam o Submundo guardado por cães, e Cérbero era o maior deles.' },
    { id: 'centauro', n: 'Centauro', sc: ['reino_artemis', 'reino_licia', 'arena_coliseu'], ic: artImg('c_centauro_1'), how: 'Atira flechas enquanto galopa: pule as flechas, aproxime-se e ataque, ou responda com o arco.', x: 'O centauro Quíron era sábio e foi professor de heróis como Aquiles e Jasão.' },
    { id: 'gorgona', n: 'Górgona', sc: ['reino_poseidon', 'arena_coliseu'], ic: artImg('c_gorgona_1'), how: 'Quando os olhos brilharem, fique de COSTAS para ela ou segure o escudo.', x: 'As Górgonas eram três irmãs: Esteno, Euríale e Medusa — só Medusa era mortal.' },
    { id: 'ciclope', n: 'Ciclope', sc: ['reino_licia', 'arena_coliseu'], ic: artImg('c_ciclope_1'), how: 'Quando ele erguer a clava (marca vermelha no chão), PULE: a pancada faz o chão tremer. Depois ataque.', x: 'Na Odisseia, Ulisses engana o ciclope Polifemo dizendo que seu nome era "Ninguém".' },
    { id: 'corrompido', n: 'Soldado corrompido', sc: ['reino_afrodite', 'arena_coliseu'], ic: artImg('corrompido'), how: 'Ataca de perto: espere o golpe passar e contra-ataque.', x: 'Fobos (medo) e Deimos (terror) eram filhos de Ares e o acompanhavam nas batalhas.' },
    { id: 'hoplita', n: 'Hoplita encantado', sc: ['reino_afrodite', 'arena_coliseu'], ic: artImg('hoplita'), how: 'Bloqueia de frente com o escudo: ataque logo depois do golpe dele, ou pule para as costas.', x: 'Os hoplitas lutavam em falange: uma parede de escudos, ombro a ombro.' },
    { id: 'quimera', n: 'Quimera', sc: ['reino_licia'], done: 'licia', ic: artImg('c_quimera_1'), how: 'Boca brilhando = fogo na frente (saia ou use o escudo). Marca vermelha = salto. Poças verdes = veneno. Ataque quando ela cansar.', x: 'Belerofonte venceu a Quimera montado em Pégaso, o cavalo alado.' },
  );
  ACH.push(
    { id: 'quimera', t: 'Belerofonte', d: 'Vença a Quimera nas Montanhas da Lícia.', ok: () => realmDone('licia') },
    { id: 'hera', t: 'Favor de Hera', d: 'Complete as 5 missões dos reinos e fale com Hera.', ok: () => ((E().q || {}).hera || 0) >= 2 },
    { id: 'forja', t: 'Arma divina', d: 'Faça as 3 melhorias da forja de Hefesto.', ok: () => ((E().q || {}).hef || 0) >= 3 },
  );

  // ---------------------------------------------------------------- imagens da cena que não carregaram (internet instável ou jogo aberto durante uma atualização)
  function missingImages(rs) {
    const g = rs.getGame(), im = g.getImageManager(); if (!im || !im._loadedTextures || !im._resourceLoader) return [];
    let d = null; try { d = g.getSceneAndExtensionsData(rs.getName()); } catch (e) {}
    const used = (d && d.sceneData && d.sceneData.usedResources) || [], out = [];
    used.forEach((x) => { const r = im._resourceLoader.getResource(x.name); if (!r || r.kind !== 'image') return; const t = im._loadedTextures.get(r); if (!t || t.destroyed || !t.valid) out.push(r); });
    return out;
  }
  function invalidVisible(rs) {
    const im = rs.getGame().getImageManager(), inv = im && im._invalidTexture && im._invalidTexture.baseTexture; if (!inv) return 0; let n = 0;
    const walk = (c, d) => { if (!c || d > 4) return; if (c.texture && c.texture.baseTexture === inv) n++; (c.children || []).forEach((k) => walk(k, d + 1)); };
    rs.getAdhocListOfAllInstances().forEach((o) => { try { walk(o.getRendererObject(), 0); } catch (e) {} });
    return n;
  }
  async function repairImages(rs, list) {
    const name = rs.getName(), im = rs.getGame().getImageManager(); AGE._fix = AGE._fix || {};
    const k = AGE._fix[name] = (AGE._fix[name] || 0) + 1;
    try { console.warn('[age] imagens faltando em', name, list.map((r) => r.name + ' ' + r.file)); } catch (e) {}
    if (k > 2) {
      choice('AS IMAGENS NÃO CARREGARAM', [['Recarregar o jogo (o progresso fica salvo)', () => { try { saveProgress(rs, name === 'Porão' || name === 'Casa' ? 'jogo_Mara' : name, { notify: false }); } catch (e) {} setTimeout(() => location.reload(), 200); }], ['Continuar assim', null]]);
      return;
    }
    toast('Carregando as imagens da cena...', 1.6);
    for (const r of list) {
      for (let tr = 0; tr < 3; tr++) {
        try { im._loadedTextures.delete(r); await im.loadResource(r.name); const t = im._loadedTextures.get(r); if (t && t.valid) break; } catch (e) {}
        await new Promise((res) => setTimeout(res, 600 * (tr + 1)));
      }
    }
    if (curScene !== rs) return;
    if (!missingImages(rs).length) goScene(rs, name, true);
  }
  function imageRepairTick(rs) {
    const st = rs.__age; if (st.v26busy || !(st.frames >= 20) || st.frames > 1200 || st.frames % 45 !== 0) return;
    const miss = missingImages(rs); if (!miss.length || !invalidVisible(rs)) return;
    st.v26busy = true; repairImages(rs, miss).then(() => { st.v26busy = false; }, () => { st.v26busy = false; });
  }
  // ---------------------------------------------------------------- tick
  function v25Tick(rs, input) {
    const st = rs.__age, name = rs.getName(), dt = Math.min(0.05, rs.getTimeManager().getElapsedTime() / 1000);
    try { imageRepairTick(rs); } catch (e) {}
    try { backdropTick(rs); } catch (e) { if (!AGE._v25e1) { AGE._v25e1 = 1; console.warn('v25 bd', e); } }
    try { capPortraitTick(rs); } catch (e) {}
    try { formTick(rs); } catch (e) {}
    try { hubTick(rs, input); } catch (e) { if (!AGE._v25e2) { AGE._v25e2 = 1; console.warn('v25 hub', e); } }
    try { beastSpawnTick(rs); updateBeasts(rs, dt); } catch (e) { if (!AGE._v25e3) { AGE._v25e3 = 1; console.warn('v25 beasts', e); } }
    try { leandrosTick(rs); } catch (e) {}
    try { sdTick(rs, input); if (!AGE._sdPost) { AGE._sdPost = 1; gdjs.registerRuntimeScenePostEventsCallback((r) => { try { sdRender(r); } catch (e) { if (!AGE._sdErr) { AGE._sdErr = 1; console.warn('semideus', e); } } }); } } catch (e) { if (!AGE._sdErr2) { AGE._sdErr2 = 1; console.warn('semideus', e); } }
    try { decoTick(rs); shadowTick(rs); } catch (e) { if (!AGE._v244e) { AGE._v244e = 1; console.warn('v244', e); } }
  }
  AGE._v25 = { spawnBeast, beastsAlive, openGallery, BEAST, startQuimera, gtex };


  // ---------------------------------------------------------------- 2.4.7: sem o Salão da Memória e sem as 6 memórias (capítulo V)
  // quem tentar ir para o salão (ou para uma memória) vai para o Caminho dos Deuses; depois de Ares no Olimpo, o epílogo começa ali mesmo
  const NO_MEM_SCENES = ['Sala_info', 'memoria_maratona', 'memoria_salamina', 'memoria_partenon', 'memoria_teatro', 'memoria_assembleia', 'memoria_pireu'];
  function endingNow(rs) {
    if (AGE._ending) return;
    const p = rs.getObjects('Gladiador')[0];
    LS.del('save'); LS.set('completed', true);
    try { p.getBehavior('PlatformerObject').ignoreDefaultControls(true); } catch (e) {}
    try { Music.play('fim'); SFX.victory(); } catch (e) {}
    AGE._ending = true; UI.fade.style.opacity = 1;
    setTimeout(() => { UI.fade.style.opacity = 0; startEnding(rs, 9); }, 1200);
  }
  ['replaceScene', 'pushScene'].forEach((fn) => {
    const orig = RS[fn]; if (!orig) return;
    RS[fn] = function (rs, name, ...rest) {
      if (NO_MEM_SCENES.indexOf(name) !== -1) {
        if (realmDone('olimpo')) { endingNow(rs); return; }
        try { saveProgress(rs, 'caminho_deuses', { notify: false }); } catch (e) {}
        name = 'caminho_deuses';
      }
      return orig.call(this, rs, name, ...rest);
    };
  });
  // os pergaminhos que vinham das memórias abrem no Caminho dos Deuses
  CODEX.forEach((c) => { if (/mem[óo]ria|Salão/i.test(c.how || '')) c.how = 'Chegue ao Caminho dos Deuses.'; });
  // conquistas e bestiário que só existiam no salão e nas memórias
  for (let i = ACH.length - 1; i >= 0; i--) if (ACH[i].id === 'mem' || ACH[i].id === 'philo') ACH.splice(i, 1);
  for (let i = BEST.length - 1; i >= 0; i--) { const sc = BEST[i].sc || []; if (sc.length && sc.every((s) => NO_MEM_SCENES.indexOf(s) !== -1)) BEST.splice(i, 1); }
  GAL.forEach((sec) => { for (let i = sec[1].length - 1; i >= 0; i--) if (sec[1][i][0] === 'bg_salao') sec[1].splice(i, 1); });


  // ---------------------------------------------------------------- 2.5: NIKIAS SEMIDEUS
  // Conjunto SEPARADO de sprites (prancha "Nikias – Forma de Semideus"). O Nikias original não muda: nos movimentos normais
  // ele continua com os quadros da 2.4.6. Depois dos 5 artefatos, a tecla T / botão DEUS transforma por 20 s.
  // A física, a hitbox e os controles continuam os do Nikias original; só o desenho muda enquanto a forma divina dura.
  const SD = {"parado":[[0,0,45,58,31.0,58],[47,0,43,59,29.0,59],[92,0,44,59,30.0,59],[138,0,48,59,32.0,59]],"andar":[[0,61,41,58,31.0,58],[43,61,37,58,25.5,58],[82,61,33,58,24.0,58],[117,61,36,58,26.0,58],[155,61,34,58,24.0,58],[191,61,36,58,26.0,58],[229,61,35,59,26.0,59],[266,61,41,59,28.0,59]],"pulo":[[0,122,36,47,25.0,47],[38,122,32,43,22.0,43],[72,122,30,48,23.0,48],[104,122,45,48,34.0,48]],"queda":[[0,172,40,45,24.0,45],[42,172,36,45,25.0,45],[80,172,42,48,25.0,48],[124,172,35,46,24.0,46]],"ataque":[[0,222,53,49,33.0,49],[55,222,44,46,25.0,46],[101,222,43,45,25.0,45],[146,222,46,46,25.0,46],[194,222,46,44,24.0,44],[242,222,55,51,40.0,51],[299,222,55,45,25.0,45],[356,222,61,45,27.0,45],[419,222,58,44,29.0,44],[479,222,46,45,26.0,45],[527,222,50,45,26.0,45],[579,222,52,44,22.0,44],[633,222,41,45,25.0,45]],"forte":[[0,275,45,43,29.0,43],[47,275,53,44,33.0,44],[102,275,68,45,37.0,45],[172,275,79,48,66.0,48],[253,275,55,46,32.0,46]],"defesa":[[0,325,36,45,24.0,45],[38,325,35,45,24.0,45],[75,325,31,45,20.0,45],[108,325,36,46,23.0,46]],"esquiva":[[0,373,42,41,29.0,41],[44,373,49,39,34.0,39],[95,373,51,43,40.0,43]],"dano":[[0,418,33,43,21.0,43],[35,418,28,42,17.0,42],[65,418,35,41,19.0,41],[102,418,29,43,16.0,43]],"transformar":[[0,463,42,58,30.0,58],[44,463,42,59,30.0,59],[88,463,48,59,35.0,59],[138,463,59,58,37.0,58],[199,463,64,59,34.0,59],[265,463,73,61,36.0,61],[340,463,78,61,43.0,61],[420,463,79,61,43.0,61]],"efeitos":[[0,526,75,36,37.5,36],[77,526,43,55,21.5,55],[122,526,59,58,29.5,58],[183,526,60,58,30.0,58]]};   // por animação: [x, y, largura, altura, pé-x, pé-y] no atlas gdd_semideus.png
  const SD_TEX = {}, SD_DUR = 20, SD_CD = 45, SD_SIZE = 1.25;   // semideus: 25% maior que os outros personagens (só o desenho; a hitbox continua a mesma)
  const SD_HITS = [[3, 4, 5, 6], [6, 7, 8, 9], [9, 10, 11, 12]];   // 3 golpes do combo da prancha
  function sdTex(an, i) {
    const k = an + ':' + i; if (SD_TEX[k]) return SD_TEX[k];
    const base = gtex('semideus'); if (!base || !tvalid(base)) return null; const r = SD[an][i];
    return (SD_TEX[k] = new PIXI.Texture(base.baseTexture, new PIXI.Rectangle(r[0], r[1], r[2], r[3])));
  }
  const sdReady = () => ART_KEYS.every((k) => realmDone(k));
  function sdButton(show, label) {
    const root = document.getElementById('age-touch'); if (!root) return;
    let b = root.querySelector('.SDB');
    if (!b) {
      b = document.createElement('div'); b.className = 'tb act SDB'; b.textContent = 'DEUS';
      b.style.cssText = 'right:calc(2.5vw + var(--u) * 3.55);bottom:calc(3vh + var(--u) * 1.12);width:calc(var(--u) * .95);height:calc(var(--u) * .95);background:rgba(200,150,30,.6);border-color:#ffe08a;font-size:calc(var(--u) * .2)';
      const go = (e) => { e.preventDefault(); e.stopPropagation(); AGE._sdTap = true; b.classList.add('dn'); setTimeout(() => b.classList.remove('dn'), 120); };
      b.addEventListener('touchstart', go, { passive: false }); b.addEventListener('mousedown', go);
      root.appendChild(b);
    }
    b.style.display = show ? 'flex' : 'none'; if (label && b.textContent !== label) b.textContent = label;
  }
  function sdFeet(p) { let m = -1e9; p.getHitBoxes().forEach((h) => h.vertices.forEach((v) => { if (v[1] > m) m = v[1]; })); return m; }
  function sdEnd(rs, now) {
    const st = rs.__age, S = st.sd; if (!S) return; const p = player(rs);
    if (!now && S.phase !== 'out') { S.phase = 'out'; S.t = 0; return; }
    [S.spr, S.aura, S.fx, S.lion, S.ring].forEach((o) => { if (o) o.destroy(); }); st.sd = null;
    if (p) { p.setOpacity(255); if (S.locked && !st.cut && !st.dead) try { p.getBehavior('PlatformerObject').ignoreDefaultControls(false); } catch (e) {} }
    E().cdD = SD_CD;
  }
  function sdTick(rs, input) {
    const st = rs.__age, e = E(), dt = st.dt || 0.016, name = rs.getName(), p = player(rs);
    e.cdD = Math.max(0, (e.cdD || 0) - dt);
    const can = sdReady() && ATK_SCENES.indexOf(name) !== -1 && p;
    if (can && !e.sdIntro && !st.cut && !st.dlg) { e.sdIntro = 1; toast('NOVO PODER: FORMA DE SEMIDEUS — tecla T / botão DEUS', 3); }
    sdButton(can && !st.cut, st.sd ? Math.ceil(st.sd.phase === 'on' ? SD_DUR - st.sd.t : 0) + 's' : e.cdD > 0 ? Math.ceil(e.cdD) + 's' : 'DEUS');
    const pressed = input.wasKeyJustPressed(84) || AGE._sdTap; AGE._sdTap = false;
    const S = st.sd;
    if (S) {
      if (st.dead || !p) { sdEnd(rs, true); return; }
      S.t += dt; S.clock += dt;
      if (S.phase === 'in' && S.t >= 1.3) { S.phase = 'on'; S.t = 0; SFX.fanfare(); flashScreen('#fff1b8'); if (S.locked && !st.cut) try { p.getBehavior('PlatformerObject').ignoreDefaultControls(false); } catch (e2) {} S.locked = false; }
      else if (S.phase === 'on') { e.cdZ = 0; e.cdA = 0; sdKnockGuard(rs); sdAttackWave(rs, p, S); if (S.t >= SD_DUR) sdBlast(rs, p, S); }
      else if (S.phase === 'blast') { sdBlastTick(rs, p, S); if (S.t >= 1.1) { if (S.locked && !st.cut && !st.dead) try { p.getBehavior('PlatformerObject').ignoreDefaultControls(false); } catch (e2) {} S.locked = false; sdEnd(rs); } }
      else if (S.phase === 'out' && S.t >= 0.8) sdEnd(rs, true);
      const hp = p.getBehavior('Health').Health(); if (S.hp != null && hp < S.hp) S.hurtT = 0.45; S.hp = hp;
      S.hurtT = Math.max(0, (S.hurtT || 0) - dt);
      sdWaves(rs, dt);
      return;
    }
    if (!pressed || !can || st.cut || st.dlg || st.dead || st.quiz) return;
    if (e.cdD > 0) { SFX.deny(); toast('Forma de semideus recarregando: ' + Math.ceil(e.cdD) + 's', 1.4); return; }
    st.sd = { phase: 'in', t: 0, clock: 0, hp: null, locked: !st.locked };
    if (st.sd.locked) try { p.getBehavior('PlatformerObject').ignoreDefaultControls(true); } catch (e2) {}
    SFX.heal(); toast('NIKIAS DESPERTA O PODER DOS DEUSES! Golpes em dobro, ondas de luz e metade do dano', 2.6);
  }
  function sdFrame(rs, p, S) {
    const st = rs.__age;
    if (S.phase === 'in') return ['transformar', Math.min(7, Math.floor(S.t / 0.16))];
    if (S.phase === 'out') return ['transformar', Math.max(0, 7 - Math.floor(S.t / 0.1))];
    if (S.phase === 'blast') return ['forte', Math.min(4, Math.floor(S.t / 0.11))];
    if (S.hurtT > 0) return ['dano', Math.min(3, Math.floor((0.45 - S.hurtT) / 0.12))];
    if (st.shield) return ['defesa', 1 + (Math.floor(S.clock * 4) % 3)];
    const an = p.getAnimationName(), pf = p.getBehavior('PlatformerObject');
    if (an === 'bater') {
      if (!S.atk) { S.hit = (S.lastAtk != null && S.clock - S.lastAtk < 0.9) ? ((S.hit || 0) + 1) % 3 : 0; S.atk = { t: 0 }; }
      S.atk.t += st.dt || 0.016; S.lastAtk = S.clock;
      return ['ataque', SD_HITS[S.hit][Math.min(3, Math.floor(S.atk.t / 0.07))]];
    }
    S.atk = null;
    const onFloor = pf.isOnFloor();
    if (!onFloor) { S.air = (S.air || 0) + (st.dt || 0.016); }
    else { if (S.air > 0.2) S.land = 0.16; S.air = 0; }
    S.land = Math.max(0, (S.land || 0) - (st.dt || 0.016));
    if (!onFloor) return pf.isJumping() ? ['pulo', Math.min(3, Math.floor(S.air / 0.12))] : ['queda', Math.floor(S.clock * 8) % 2];
    if (S.land > 0) return ['queda', S.land > 0.08 ? 2 : 3];
    if (an === 'andar') return ['andar', Math.floor(S.clock * 11) % 8];
    return ['parado', Math.floor(S.clock * 5) % 4];
  }
  function sdRender(rs) {
    const st = rs.__age, S = st && st.sd; if (!S) return; const p = player(rs); if (!p) return;
    const L = fxLayer(rs);
    if (!S.spr) { S.aura = new PIXI.Graphics(); S.fx = new PIXI.Sprite(); S.fx.anchor.set(0.5, 1); S.spr = new PIXI.Sprite(); [S.aura, S.fx, S.spr].forEach((o) => L.addChild(o)); }
    const [an, i] = sdFrame(rs, p, S), tx = sdTex(an, i); if (!tx) return;
    const r = SD[an][i], s = Math.abs(p.getScaleX()) * SD_SIZE, face = p.isFlippedX() ? -1 : 1;
    p.setOpacity(0);
    const x = p.getCenterXInScene() + 4 * s * face, y = sdFeet(p) + 1 * s / SD_SIZE, z = p.getZOrder();
    S.spr.texture = tx; S.spr.anchor.set(r[4] / r[2], r[5] / r[3]); S.spr.scale.set(s * face, s); S.spr.position.set(x, y); S.spr.zIndex = z + 1;
    let inv = false; try { inv = p.getBehavior('Health').IsDamageCooldownActive(); } catch (e) {}
    S.spr.alpha = inv && S.phase === 'on' ? (Math.floor(S.clock * 14) % 2 ? 0.45 : 1) : 1;
    // aura dourada pulsando e partículas subindo
    const g = S.aura, k = S.phase === 'in' ? Math.min(1, S.t / 1.3) : S.phase === 'out' ? Math.max(0, 1 - S.t / 0.8) : 1, pulse = 0.5 + 0.5 * Math.sin(S.clock * 6);
    g.clear(); g.zIndex = z - 1; const H = 60 * s;
    g.beginFill(0xffc83a, (0.10 + 0.07 * pulse) * k); g.drawEllipse(x, y - H * 0.5, 26 * s + 3 * s * pulse, H * 0.62); g.endFill();
    g.beginFill(0xfff0a0, (0.10 + 0.05 * pulse) * k); g.drawEllipse(x, y - H * 0.5, 17 * s, H * 0.45); g.endFill();
    S.parts = S.parts || [];
    if (S.phase !== 'out' && Math.random() < 0.6) S.parts.push({ x: x + (Math.random() - 0.5) * 34 * s, y: y - Math.random() * 20 * s, v: (25 + Math.random() * 35) * s, life: 1 });
    S.parts = S.parts.filter((q) => (q.life -= (st.dt || 0.016) * 1.3) > 0);
    S.parts.forEach((q) => { q.y -= q.v * (st.dt || 0.016); g.beginFill(q.life > 0.5 ? 0xfff2a8 : 0xffb830, q.life * k); g.drawRect(q.x, q.y, 1.6 * s, 1.6 * s); g.endFill(); });
    // efeitos da prancha: coluna de luz na transformação, anel no chão durante a forma divina
    const fx = S.fx; fx.zIndex = z - 1;
    if (S.phase === 'blast') fx.visible = false;
    else if (S.phase === 'in' || S.phase === 'out') { const ft = sdTex('efeitos', S.phase === 'in' && S.t > 1.0 ? 2 : 1); if (ft) { fx.texture = ft; fx.visible = true; fx.scale.set(s * 1.1); fx.position.set(x, y + 2 * s); fx.alpha = 0.85 * k; } }
    else { const ft = sdTex('efeitos', 0); if (ft) { fx.texture = ft; fx.visible = true; fx.scale.set(s * 0.6, s * 0.5); fx.position.set(x, y + 4 * s); fx.alpha = 0.35 + 0.25 * pulse; } }
  }

  // ---------------------------------------------------------------- 2.5.1: o poder do semideus (golpes, defesa, golpe final)
  function sdOn(rs) { const S = rs && rs.__age && rs.__age.sd; return !!(S && (S.phase === 'on' || S.phase === 'blast')); }
  // golpes mais fortes: dano em dobro e alcance 50% maior enquanto a forma divina estiver ativa
  { const pd = playerDmg, pr = playerReach;
    playerDmg = function () { return pd() * (sdOn(curScene) ? 2 : 1); };
    playerReach = function () { return Math.round(pr() * (sdOn(curScene) ? 1.5 : 1)); }; }
  // quase invencível: metade do dano (golpes fortes caem pela metade, golpes de 1 coração são anulados um sim, outro não)
  { const dp = damagePlayer;
    damagePlayer = function (rs, amount, fromX, kind) {
      if (sdOn(rs) && amount >= 2) { rs.__age.sdNoAlt = true; try { return dp(rs, Math.ceil(amount / 2), fromX, kind); } finally { rs.__age.sdNoAlt = false; } }
      return dp(rs, amount, fromX, kind);
    }; }
  { const ea = evoAbsorb;
    evoAbsorb = function (rs) {
      if (ea(rs)) return true;
      const st = rs.__age; if (!sdOn(rs) || st.sdNoAlt) return false;
      const p = player(rs); let cd = false; try { cd = p.getBehavior('Health').IsDamageCooldownActive(null); } catch (e) {}
      if (cd) return false;
      const S = st.sd; S.half = !S.half; if (!S.half) return false;
      st.absorbT = 0.6; SFX.clang(); toast('A ARMADURA DIVINA SEGUROU O GOLPE!', 0.9);
      burst(rs, cx(p), p.getY() + p.getHeight() * 0.45, { n: 14, color: [0xffd36a, 0xfff4c0, 0xffffff], speed: 300, life: 0.35, size: 6 });
      return true;
    }; }
  // escudo divino: não quebra e rebate projéteis como uma lança de luz
  { const sb = shieldBlocks;
    shieldBlocks = function (rs) {
      const st = rs.__age; if (!sdOn(rs)) return sb(rs);
      const kind = st.lastDamageKind, fx = st.lastDamageX, g = st.guard;
      st.guard = Math.max(st.guard || 0, 3);
      const r = sb(rs);
      st.guard = g;
      if (r && (kind === 'arrow' || kind === 'magic')) { const p = player(rs); if (p) sdSpawnWave(rs, p, p.isFlippedX() ? -1 : 1, true); toast('REBATIDO!', 0.7); }
      return r;
    }; }
  // sem empurrão: enquanto a forma divina estiver ativa o recuo do herói é ignorado
  function sdKnockGuard(rs) {
    const st = rs.__age; if (st.__sdKnock) return; st.__sdKnock = 1;
    let kv = st.knock;
    Object.defineProperty(st, 'knock', { configurable: true, enumerable: true, get() { return kv; }, set(v) { kv = sdOn(rs) && v ? null : v; } });
  }
  // onda de luz: o arco dourado da prancha sai da lança a cada golpe
  let SD_ARC = null;
  function sdArcTex() {
    if (SD_ARC) return SD_ARC; const base = gtex('semideus'); if (!base || !tvalid(base)) return null;
    return (SD_ARC = new PIXI.Texture(base.baseTexture, new PIXI.Rectangle(219, 275, 32, 48)));
  }
  function sdAttackWave(rs, p, S) {
    let atk = false; try { atk = p.getVariables().get('ataque').getAsBoolean(); } catch (e) {}
    if (atk && !S.wasAtk) sdSpawnWave(rs, p, p.isFlippedX() ? -1 : 1, false);
    S.wasAtk = atk;
  }
  function sdSpawnWave(rs, p, dir, reflect) {
    const st = rs.__age, L = fxLayer(rs), t = sdArcTex(); if (!L || !t) return;
    const a = p.getAABB(), s = Math.abs(p.getScaleX()) * SD_SIZE, spr = new PIXI.Sprite(t);
    spr.anchor.set(0.35, 0.5); spr.scale.set(s * 1.25 * dir, s * 1.25); spr.zIndex = p.getZOrder() + 2;
    const w = { spr, x: cx(p) + dir * 30, y: (a.min[1] + a.max[1]) / 2, dir, t: 0, hit: [], reflect, top: a.min[1] - 30, bot: a.max[1] };
    spr.position.set(w.x, w.y); L.addChild(spr);
    (st.sdWaveL = st.sdWaveL || []).push(w);
    if (reflect) burst(rs, w.x, w.y, { n: 12, color: [0xffffff, 0xffd36a], speed: 340, life: 0.3, size: 6 });
  }
  function sdHitAt(rs, box, w, mult) {
    const st = rs.__age, pc = cx(player(rs)), once = (o) => { if (w.hit.indexOf(o) !== -1) return false; w.hit.push(o); return true; };
    const spark = (x, y) => burst(rs, x, y, { n: 10, color: [0xffd36a, 0xfff4c0, 0xffffff], speed: 300, life: 0.35, grav: 200, size: 6 });
    (st.enemies || []).forEach((en) => { if (en.state !== 'dead' && overlap(box, en.o.getAABB()) && once(en)) { try { en.o.getBehavior('Health').Hit(mult, false, false, null); } catch (e) {} spark(cx(en.o), en.o.getY() + en.o.getHeight() * 0.4); } });
    (st.archers || []).forEach((ar) => { if (!ar.dead && overlap(box, ar.box()) && once(ar)) { for (let k = 0; k < mult && !ar.dead; k++) hitArcher(rs, ar); } });
    (st.harpies || []).forEach((h) => {
      if (h.dead || !(h.x + 50 > box.min[0] && h.x - 50 < box.max[0] && h.y + 60 > box.min[1] && h.y - 60 < box.max[1]) || !once(h)) return;
      h.hp -= 2 * mult; h.hurt = 0.15; spark(h.x, h.y); if (h.state === 'dive' || h.state === 'aim') { h.state = 'up'; h.vx = 0; }
      if (h.hp <= 0) { h.dead = true; h.vy = -200; SFX.enemyDie(); AGE.stats.kills++; }
    });
    (st.beasts || []).forEach((b) => {
      if (b.dead || !(b.x + b.w * 0.5 > box.min[0] && b.x - b.w * 0.5 < box.max[0] && b.y - b.d.h < box.max[1] && b.y > box.min[1]) || !once(b)) return;
      b.hp -= 2 * mult; b.hurt = 0.18; spark(b.x, b.y - b.d.h * 0.5);
      if (b.hp <= 0) { b.dead = true; b.vy = -320; SFX.enemyDie(); AGE.stats.kills++; addXP(rs, b.type === 'ciclope' ? 30 : 8); if (Math.random() < 0.5) addMoney(b.type === 'ciclope' ? 10 : 2); }
    });
    const B = st.boss2; if (B && B.active && !B.dead && overlap(box, B.box()) && once(B)) { B.inv = 0; hurtBoss(rs, B, playerDmg() * 0.6 * mult, 'power'); }
    if (rs.getName() === 'boss_figth') { const ares = rs.getObjects('ares')[0];
      if (ares && ares.isVisible() && ares.getBehavior('Health').Health(null) > 0 && overlap(box, ares.getAABB()) && once(ares)) { try { ares.getBehavior('Health').Hit(mult, false, false, null); ares.setColor('255;210;90'); st.aresFlash = 0.25; } catch (e) {} spark(cx(ares), ares.getY() + ares.getHeight() * 0.4); } }
  }
  function sdWaves(rs, dt) {
    const st = rs.__age, list = st.sdWaveL; if (!list || !list.length) return;
    for (let i = list.length - 1; i >= 0; i--) {
      const w = list[i]; w.t += dt; w.x += w.dir * 1000 * dt;
      w.spr.position.set(w.x, w.y); w.spr.alpha = Math.min(1, (0.5 - w.t) / 0.2);
      if (Math.random() < 0.5) burst(rs, w.x - w.dir * 10, w.y + (Math.random() - 0.5) * 60, { n: 1, color: [0xffd36a, 0xfff4c0], speed: 40, life: 0.25, grav: -60, size: 4 });
      sdHitAt(rs, { min: [w.x - 30, w.top], max: [w.x + 30, w.bot] }, w, w.reflect ? 2 : 1);
      if (w.t >= 0.5) { w.spr.destroy(); list.splice(i, 1); }
    }
  }
  // golpe final divino: ao acabar o tempo, o leão de luz da prancha explode e acerta todos os inimigos da tela
  function sdBlast(rs, p, S) {
    const st = rs.__age;
    S.phase = 'blast'; S.t = 0; S.blastHit = false; S.locked = !st.locked;
    if (S.locked) try { p.getBehavior('PlatformerObject').ignoreDefaultControls(true); } catch (e) {}
    SFX.roar ? SFX.roar() : SFX.bigHit(); toast('GOLPE FINAL DIVINO!', 1.4);
  }
  function sdBlastTick(rs, p, S) {
    const st = rs.__age, L = fxLayer(rs); if (!L) return;
    const s = Math.abs(p.getScaleX()) * SD_SIZE, a = p.getAABB(), x = cx(p), y = a.max[1];
    if (!S.lion) { const t = sdTex('efeitos', 3); S.lion = new PIXI.Sprite(t || PIXI.Texture.EMPTY); S.lion.anchor.set(0.5, 0.5); S.ring = new PIXI.Graphics(); L.addChild(S.ring); L.addChild(S.lion); }
    const k = Math.min(1, S.t / 0.45);
    if (S.t >= 0.4 && !S.blastHit) {
      S.blastHit = true; SFX.bigHit(); flashScreen('#ffe08a'); shake(rs, 18, 0.6); hitstop(rs, 0.08);
      const layer = rs.getLayer(''), Lx = layer.getCameraX() - layer.getCameraWidth() / 2, Rx = Lx + layer.getCameraWidth();
      const Ty = layer.getCameraY() - layer.getCameraHeight() / 2, By = Ty + layer.getCameraHeight();
      sdHitAt(rs, { min: [Lx, Ty], max: [Rx, By] }, { hit: [] }, 3);
      burst(rs, x, y - 40, { n: 40, color: [0xffd36a, 0xfff4c0, 0xffffff, 0xff9a2a], speed: 620, life: 0.7, grav: 200, size: 8 });
    }
    S.lion.position.set(x, y - (60 + 50 * k) * s); S.lion.zIndex = p.getZOrder() + 3;
    S.lion.scale.set(s * (1 + 2.6 * k)); S.lion.alpha = S.t < 0.75 ? Math.min(1, S.t / 0.15) : Math.max(0, 1 - (S.t - 0.75) / 0.35);
    const g = S.ring; g.clear(); g.zIndex = p.getZOrder() - 1;
    if (S.t >= 0.4) { const r = (S.t - 0.4) * 2600, al = Math.max(0, 1 - (S.t - 0.4) / 0.7); g.lineStyle(10 * s / SD_SIZE, 0xffd36a, al); g.drawEllipse(x, y - 30 * s, r, r * 0.45); g.lineStyle(4 * s / SD_SIZE, 0xffffff, al); g.drawEllipse(x, y - 30 * s, r * 0.8, r * 0.36); }
  }

  // ---------------------------------------------------------------- 2.5.2: pulo melhor
  // pulo mais alto e mais firme (sobe rápido, desce rápido), toque curto já dá um pulo bom,
  // tempo de tolerância na beirada e pulo "guardado" quando aperta um pouco antes de pousar.
  const JP = { js: 800, gu: 1200, gf: 1700, mf: 950, coyote: 0.1, buf: 0.13 };
  function jumpFeel(rs, input) {
    const st = rs.__age, p = player(rs); if (!p) return false;
    const pf = p.getBehavior('PlatformerObject'); if (!pf) return false;
    const dt = Math.min(0.05, rs.getTimeManager().getElapsedTime() / 1000);
    // física: só mexe quando os valores são os padrão do herói (não atrapalha água, voo, cenas especiais)
    const js = pf.getJumpSpeed();
    if (js === 600) pf.setJumpSpeed(JP.js); else if (js === 560) pf.setJumpSpeed(Math.round(JP.js * 560 / 600));
    if (pf.getMaxFallingSpeed() === 700) pf.setMaxFallingSpeed(JP.mf);
    const g = pf.getGravity(), onFloor = pf.isOnFloor();
    if (g === 1000 || g === JP.gu || g === JP.gf) {
      const want = !onFloor && pf.getCurrentFallSpeed() - pf.getCurrentJumpSpeed() > 0 ? JP.gf : JP.gu;
      if (g !== want) pf.setGravity(want);
    }
    // ajudas de controle
    if (onFloor) { st.jfAir = 0; st.jfJumped = false; } else st.jfAir = (st.jfAir || 0) + dt;
    if (pf.isJumping()) st.jfJumped = true;
    const free = !(st.cut || st.dlg || st.dead || st.quiz || st.locked) && !pf.shouldIgnoreDefaultControls();
    if (!free) { st.jfBuf = 0; return false; }
    const pressed = input.wasKeyJustPressed(32) || input.wasKeyJustPressed(38);
    if (st.jfBuf > 0) {
      st.jfBuf -= dt;
      if (onFloor && !pf.isJumping()) { st.jfBuf = 0; pf.setCanJump(); pf.simulateJumpKey(); st.jfJumped = true; return true; }
    }
    if (!pressed) return false;
    // toque rápido no chão: garante o pulo mesmo se o dedo soltou antes do quadro seguinte (celular lento)
    if (onFloor) { if (!pf.isJumping()) { pf.simulateJumpKey(); st.jfJumped = true; } return true; }
    if (!pf.isJumping() && !st.jfJumped && st.jfAir <= JP.coyote) { pf.setCanJump(); pf.simulateJumpKey(); st.jfJumped = true; return true; }
    return 'air';
  }
  // depois dos eventos: o arco do pulo inteiro usa o sprite de pulo, como antes (o de queda fica para quedas de beirada)
  function jumpPost(rs) {
    const st = rs.__age, p = player(rs); if (!st || !p) return;
    const pf = p.getBehavior('PlatformerObject'); if (!pf) return;
    const onFloor = pf.isOnFloor();
    if (!onFloor && st.jfJumped && p.getAnimationName() === 'cair') p.setAnimationName('pulo');
  }
  { const dj = doubleJumpTick;
    doubleJumpTick = function (rs, input) {
      if (!AGE._jfPost) { AGE._jfPost = 1; gdjs.registerRuntimeScenePostEventsCallback((r2) => { try { jumpPost(r2); } catch (e) { if (!AGE._jpErr) { AGE._jpErr = 1; console.warn('jumpPost', e); } } }); }
      let r = false; try { r = jumpFeel(rs, input); } catch (e) { if (!AGE._jfErr) { AGE._jfErr = 1; console.warn('jump', e); } }
      if (r === true) return;
      const st = rs.__age, had = st.dj;
      dj(rs, input);
      if (r === 'air' && st.dj === had) st.jfBuf = JP.buf;
    }; }

  // ================================================================ MAIN LOOP HOOKS
  gdjs.registerRuntimeScenePreEventsCallback(function (rs) {
    const first = !rs.__age;
    if (first) rs.__age = { parts: [], shakeT: 0, shakeAmp: 0, hitstop: 0, stepT: 0, lastHP: 99, rt: now() };
    if (rs !== curScene || first) onEnter(rs, first);
    const st = rs.__age, t = now();
    st.frames = (st.frames || 0) + 1;
    const dt = clamp(t - st.rt, 0, 0.05); st.rt = t; st.dt = dt;
    if (AGE._transitioning && t - transitionSince > 2.5) { AGE._transitioning = false; AGE._pending = null; UI.fade.style.opacity = 0; }
    pollGamepad();
    if (AGE._pending && t >= AGE._pending.at && AGE._pending.rs === rs) {
      const pend = AGE._pending; AGE._pending = null;
      AGE._bypass = true; try { pend.run(); } finally { AGE._bypass = false; }
      return;
    }
    // time scale: hit-stop, slow motion, death
    const ts = st.hitstop > 0 ? 0.08 : st.dead ? 0.4 : (st.slowmo && t < st.slowmo) ? 0.35 : 1;
    if (st.hitstop > 0) st.hitstop -= dt;
    if (st.lastTs !== ts) { rs.getTimeManager().setTimeScale(ts); st.lastTs = ts; }
    updateParticles(rs, dt);
    const name = rs.getName(), input = rs.getGame().getInputManager();
    if (name === 'tela_inicio') { updateTitle(rs); return; }
    if (name === 'morte') { updateDeath(rs); return; }
    if (!isGameplay(name)) return;
    updateCut(rs, dt, input);
    updateDialogue(rs, dt, input);
    setLock(rs, !!(st.cut || st.dlg || st.quiz));
    updatePlayer(rs, dt);
    updateApples(rs);
    updateBow(rs, dt, input);
    const c = capa(rs);
    if (st.capaSeen === undefined) st.capaSeen = c;
    if (c && !st.capaSeen) { SFX.pickup(); toast('Você encontrou o capacete!', 2.2); saveProgress(rs, 'jogo_Mara'); onCapaPicked(rs); }
    st.capaSeen = c;
    if (name === 'Porão' && (c || quest(rs))) rs.getObjects('pegar_capa_txt').forEach((o) => o.hide(true));
    if (name === 'jogo_Mara') updateVillage(rs, dt, input);
    if (name === 'Sala_info') { st.extraPrompt = null; updateSalaPortals(rs, input); updateSala(rs); }
    if (st.frames % 30 === 7 && isGameplay(name)) codexAuto(rs);
    evoTick(rs, input);
    if (isGameplay(name)) { powerTick(rs, input); relicTick(rs, st.dt || 0.016); } else powerButton(false);
    if (MEM[name]) { st.extraPrompt = null; if (!st.memSetup && st.frames >= 2) setupMemory(rs); if (st.memSetup) updateMemory(rs, dt, input); }
    try { v23Tick(rs, input); } catch (e) { if (!AGE._v23err) { AGE._v23err = 1; console.warn('v23', e); } }
    try { v24Tick(rs, input); } catch (e) { if (!AGE._v24err) { AGE._v24err = 1; console.warn('v24', e); } }
    try { v25Tick(rs, input); } catch (e) { if (!AGE._v25err) { AGE._v25err = 1; console.warn('v25', e); } }
    updateCoins(rs, dt);
    if (name !== 'jogo_Mara') updateOwl(rs, dt, input);
    updateHermon(rs);
    if (!st.cut && !AGE._ending) AGE.stats.t += dt;
    if (st.cut || st.dlg) input.clearAllPressedKeys(); // nothing else reacts to keys while busy
  });
  gdjs.registerRuntimeScenePostEventsCallback(function (rs) {
    const st = rs.__age; if (!st) return;
    const name = rs.getName();
    if (name === 'boss_figth') updateBossExtras(rs);
    const busy = st.cut || st.dlg || st.ended;
    if (isGameplay(name)) {
      setObjective(busy ? '' : objectiveFor(rs));
      updatePrompts(rs);
      const showMini = name === 'jogo_Mara' && !busy;
      UI.mini.style.opacity = showMini ? 1 : 0;
      if (showMini && st.frames % 6 === 0) UI.mini.innerHTML = villageStripSVG(rs, 600, 66, true);
      // temple: cinematic bars during the original zoom-in walk
      if (name === 'dentro_do_templo') {
        const z = rs.getLayer('').getCameraZoom();
        if (z > 1.5 && !st.templeCine) { st.templeCine = true; cinema(true); UI.cap.textContent = 'Uma presença divina... e furiosa.'; UI.cap.classList.add('show'); SFX.roar(); }
      }
    } else { setObjective(''); UI.mini.style.opacity = 0; UI.prompt.classList.remove('show'); }
    if (!isGameplay(name)) UI.bow.style.opacity = 0;
    // camera: cutscene override, release blend, clamp, shake
    const b = BOUNDS[name];
    let layer = null; try { layer = rs.getLayer(''); } catch (e) {}
    const camBefore = layer ? layer.getCameraX() : 0, camBeforeY = layer ? layer.getCameraY() : 0;
    // village cutscenes: lower the camera a bit so the street stays visible above the letterbox
    if (layer && name === 'jogo_Mara') {
      const target = st.cut ? 120 : 0;
      st.camYOff = (st.camYOff || 0) + (target - (st.camYOff || 0)) * Math.min(1, (st.dt || 0.016) * 3);
      if (Math.abs(st.camYOff) < 0.5 && !st.cut) st.camYOff = 0;
      layer.setCameraY(540 + st.camYOff);
    }
    if (layer) {
      if (st.cut && st.cut.camX !== null) layer.setCameraX(st.cut.camX);
      else if (st.camRelease) {
        st.camRelease.t += st.dt || 0.016;
        const k = ease(Math.min(1, st.camRelease.t / 0.6));
        layer.setCameraX(st.camRelease.x + (layer.getCameraX() - st.camRelease.x) * k);
        if (k >= 1) st.camRelease = null;
      }
      if (b) {
        const half = layer.getCameraWidth() / 2, x = layer.getCameraX();
        if (b[1] - b[0] <= half * 2) layer.setCameraX((b[0] + b[1]) / 2);
        else layer.setCameraX(clamp(x, b[0] + half, b[1] - half));
      }
    }
    // objects with the "stay on screen" behavior (sky, backgrounds) were placed for the old camera position
    if (layer && (Math.abs(layer.getCameraX() - camBefore) > 0.01 || Math.abs(layer.getCameraY() - camBeforeY) > 0.01)) {
      const d = layer.getCameraX() - camBefore, dy = layer.getCameraY() - camBeforeY;
      if (!st.stayObjs) { st.stayObjs = []; rs.getAdhocListOfAllInstances().forEach((o) => { if (o.hasBehavior && o.hasBehavior('StayOnScreen')) st.stayObjs.push(o); }); }
      st.stayObjs.forEach((o) => { o.setX(o.getX() + d); o.setY(o.getY() + dy); });
    }
    // céu de fundo: em telas muito largas (celular deitado) o painel do céu não cobria tudo e sobrava cinza
    if (layer && (name === 'jogo_Mara' || name === 'memoria_partenon' || name === 'memoria_teatro')) {
      const camL = layer.getCameraX() - layer.getCameraWidth() / 2, camR = camL + layer.getCameraWidth();
      rs.getObjects('NewPanelSprite').forEach((o) => {
        if (o.getLayer() !== '') return;
        if (o.getX() > camL - 4 || o.getX() + o.getWidth() < camR + 4) { const w = Math.max(o.getWidth(), layer.getCameraWidth() + 240); o.setWidth(w); o.setX(layer.getCameraX() - w / 2); }
      });
    }
    // parede de pedra do Salão da Memória: cobre a tela toda em telas muito largas
    if (layer && name === 'Sala_info') {
      const camL = layer.getCameraX() - layer.getCameraWidth() / 2, camR = camL + layer.getCameraWidth();
      rs.getObjects('NewTiledSprite2').forEach((o) => {
        if (o.getX() > camL - 4 || o.getX() + o.getWidth() < camR + 4) { const w = Math.max(o.getWidth(), layer.getCameraWidth() + 600); o.setWidth(w); o.setX(Math.min(o.getX(), camL - 200)); if (o.getX() + o.getWidth() < camR + 4) o.setX(camR + 200 - w); }
      });
    }
    if (document.body.classList.contains('age-touch-dev')) rs.getObjects('tab').forEach((o) => { if (o.isVisible()) o.hide(true); });
    // hide the HUD layer during cutscenes
    if (rs.hasLayer('interface')) { const hud = rs.getLayer('interface'); const want = !(st.cut); if (hud.isVisible() !== want) hud.show(want); }
    const root = sceneRoot(rs);
    if (root) {
      if (st.shakeT > 0) {
        st.shakeT -= st.dt || 0.016;
        const k = st.shakeAmp * Math.max(0, st.shakeT / st.shakeDur);
        root.x = rand(-k, k); root.y = rand(-k, k);
      } else if (root.x || root.y) { root.x = 0; root.y = 0; }
    }
  });
  gdjs.registerRuntimeSceneUnloadedCallback && gdjs.registerRuntimeSceneUnloadedCallback(function (rs) {
    if (rs.__age) {
      rs.__age.parts.forEach((p) => p.g.destroy()); rs.__age.parts = [];
      (rs.__age.arrows || []).forEach((a) => a.s.destroy()); rs.__age.arrows = [];
      const root = sceneRoot(rs); if (root) root.filters = null;
    }
    if (curScene === rs) curScene = null;
  });

  AGE._dbg = { invasionCutscene, introCutscene, cutscene, talkToNpc, openMap };

  // ================================================================ TOUCH CONTROLS (celular / tablet)
  AGE.isTouch = ('ontouchstart' in window) || (navigator.maxTouchPoints || 0) > 0 || (window.matchMedia && matchMedia('(pointer: coarse)').matches);
  function setupTouch() {
    if (document.getElementById('age-touch')) return;
    const tcss = `
    #age-touch { position: fixed; inset: 0; z-index: 60; pointer-events: none; font-family: 'AgePixel', monospace; display: none; touch-action: none; }
    #age-touch.on { display: block; }
    #age-touch.cine .lr, #age-touch.cine .act { opacity: 0 !important; pointer-events: none !important; }
    #age-touch .tb { transition: opacity .25s; }
    #age-touch .tb { position: absolute; pointer-events: auto; display: flex; align-items: center; justify-content: center; color: #fff;
      background: rgba(30,20,10,.45); border: 3px solid rgba(255,211,106,.75); border-radius: 50%; text-shadow: 2px 2px 0 #000;
      font-size: min(4.2vh, 22px); user-select: none; -webkit-user-select: none; touch-action: none; }
    #age-touch .tb.dn { background: rgba(200,150,46,.75); transform: scale(.94); }
    #age-touch .tb small { display: block; font-size: .6em; opacity: .9; }
    #age-touch { --u: clamp(46px, 15vh, 92px); }
    #age-touch .lr { width: calc(var(--u) * 1.15); height: calc(var(--u) * 1.15); bottom: 3vh; font-size: calc(var(--u) * .45); border-radius: 22%; }
    #age-touch .L { left: 2.5vw; } #age-touch .R { left: calc(2.5vw + var(--u) * 1.3); }
    #age-touch .act { width: var(--u); height: var(--u); flex-direction: column; font-size: calc(var(--u) * .2); }
    #age-touch .J { right: 2.5vw; bottom: 3vh; width: calc(var(--u) * 1.2); height: calc(var(--u) * 1.2); }
    #age-touch .E { right: calc(2.5vw + var(--u) * 1.32); bottom: 3vh; }
    #age-touch .Q { right: calc(2.5vw + var(--u) * 2.44); bottom: 3vh; }
    #age-touch .F { right: calc(2.5vw + var(--u) * 1.32); bottom: calc(3vh + var(--u) * 1.1); }
    #age-touch .K { right: calc(2.5vw + var(--u) * .15); bottom: calc(3vh + var(--u) * 1.3); width: calc(var(--u) * .9); height: calc(var(--u) * .9); }
    #age-touch .sm { width: calc(var(--u) * 1.2); height: calc(var(--u) * .6); top: 1.6vh; border-radius: 12px; font-size: calc(var(--u) * .19); }
    #age-touch .P { right: 1.6vw; } #age-touch .M { right: calc(1.6vw + var(--u) * 1.3); } #age-touch .I { right: calc(1.6vw + var(--u) * 2.6); }
    body.age-touch-dev .age-obj { top: calc(1.6vh + clamp(46px, 15vh, 92px) * .6 + 8px); }
    body.age-touch-dev .age-memon .age-memhud, body.age-touch-dev .age-memhud { max-width: 40vw !important; }
    body.age-touch-dev .age-help, body.age-touch-dev .age-pause .age-small { display: none !important; }
    body.age-touch-dev .age-bow .age-key, body.age-touch-dev .age-shield .age-key { display: none; }
    body { background: #000 !important; }
    @media (max-height: 520px) {
      .age-box { padding: 1.5vh 2vw !important; }
      .age-box h1 { margin-bottom: 1vh !important; font-size: 26px !important; }
      .age-btn { margin: .6vh 0 !important; padding: .9vh 1vw !important; font-size: 14px !important; }
      .age-box { max-height: 94vh; overflow-y: auto; }
      .age-pause .btns { display: grid; grid-template-columns: 1fr 1fr; column-gap: 1vw; }
      .age-pause .age-box { min-width: 70vw; }
      .age-toast { font-size: 13px !important; max-width: 62vw; top: 19vh !important; padding: 6px 12px !important; }
      .age-obj { max-width: 30vw; padding: .8vh .9vw; } .age-obj .d { font-size: 14px; } .age-obj .t { font-size: 10px; }
    }
    #age-rotate { position: fixed; inset: 0; z-index: 80; background: #120c06; color: #ffd36a; display: none; align-items: center; justify-content: center;
      text-align: center; font-family: 'AgePixel', monospace; font-size: 22px; line-height: 1.6; padding: 10vw; }
    @media (orientation: portrait) { #age-rotate.touch { display: flex; } }
    `;
    const st = document.createElement('style'); st.textContent = tcss; document.head.appendChild(st);
    const rot = document.createElement('div'); rot.id = 'age-rotate'; rot.className = 'touch';
    rot.innerHTML = '<div>📱↻<br><br>Gire o celular<br>para jogar deitado</div>';
    document.body.appendChild(rot);
    const root = document.createElement('div'); root.id = 'age-touch';
    root.innerHTML = `
      <div class="tb lr L" data-k="37">◀</div><div class="tb lr R" data-k="39">▶</div>
      <div class="tb act J" data-k="32">PULAR</div>
      <div class="tb act E" data-a="atk">LANÇA</div>
      <div class="tb act F" data-k="70">ARCO</div>
      <div class="tb act Q" data-k="81">ESCUDO</div>
      <div class="tb act K" data-k="13" data-k2="69">OK</div>
      <div class="tb sm I" data-k="9">BOLSA</div><div class="tb sm M" data-a="map">MAPA</div><div class="tb sm P" data-a="pause">PAUSA</div>`;
    document.body.appendChild(root);
    window.addEventListener('orientationchange', () => setTimeout(() => window.dispatchEvent(new Event('resize')), 300));
    setTimeout(() => window.dispatchEvent(new Event('resize')), 1500);
    const held = new Map(); // pointerId -> element
    const press = (el) => {
      Audio.init();
      const k = +el.dataset.k, a = el.dataset.a, input = im();
      el.classList.add('dn');
      if (a === 'pause') { if (curScene && curScene.__age && curScene.__age.cut) curScene.__age.cut.skip = true; else if (canOpenOverlay()) pause(); return; }
      if (a === 'map') { const s2 = curScene && curScene.__age; if (canOpenOverlay() && s2 && !s2.cut && !s2.dlg) openMap(); return; }
      if (a === 'atk') { doAttack(curScene); return; }
      if (k && input) input.onKeyPressed(k, 0);
      if (el.dataset.k2 && input) input.onKeyPressed(+el.dataset.k2, 0);
    };
    const release = (el) => { el.classList.remove('dn'); const k = +el.dataset.k, input = im(); if (k && input) input.onKeyReleased(k, 0); if (el.dataset.k2 && input) input.onKeyReleased(+el.dataset.k2, 0); };
    root.addEventListener('pointerdown', (e) => {
      const el = e.target.closest('.tb'); if (!el) return;
      e.preventDefault(); try { el.setPointerCapture(e.pointerId); } catch (x) {}
      held.set(e.pointerId, el); press(el);
    });
    // slide between ◀ and ▶ without lifting the finger
    root.addEventListener('pointermove', (e) => {
      const cur = held.get(e.pointerId); if (!cur || !cur.classList.contains('lr')) return;
      const over = document.elementFromPoint(e.clientX, e.clientY);
      const el = over && over.closest && over.closest('.lr');
      if (el && el !== cur) { release(cur); held.set(e.pointerId, el); press(el); }
    });
    const up = (e) => { const el = held.get(e.pointerId); if (el) { release(el); held.delete(e.pointerId); } };
    root.addEventListener('pointerup', up); root.addEventListener('pointercancel', up); root.addEventListener('lostpointercapture', up);
    // tap on the dialogue box / caption advances (Enter)
    const tapAdvance = (e) => {
      const s2 = curScene && curScene.__age; if (!s2 || activeMenu) return;
      if ((s2.dlg || s2.cut) && !e.target.closest('#age-touch .tb')) {
        const input = im(); if (input) { input.onKeyPressed(13, 0); setTimeout(() => input.onKeyReleased(13, 0), 60); }
      }
    };
    window.addEventListener('pointerdown', tapAdvance, true);
    window.addEventListener('touchstart', () => Audio.init(), { passive: true, capture: true });
    // show only during gameplay, outside menus
    setInterval(() => {
      const name = curScene && curScene.getName();
      const tui = touchUIOn();
      document.body.classList.toggle('age-touch-dev', tui);
      const on = tui && !!name && isGameplay(name) && !activeMenu && !AGE._ending;
      root.classList.toggle('on', on);
      if (on) {
        const s2 = curScene.__age || {};
        const bow = hasBow(curScene) && name !== 'Casa' && name !== 'Porão' && name !== 'Sala_info';
        root.querySelector('.F').style.display = bow ? 'flex' : 'none';
        root.querySelector('.K').style.opacity = (s2.dlg || s2.cut) ? 1 : 0.45;
      } else held.forEach((el, id) => { release(el); held.delete(id); });
    }, 120);
  }
  if (document.body) setupTouch(); else document.addEventListener('DOMContentLoaded', setupTouch);

  document.title = 'Age of Atenas';
})();
