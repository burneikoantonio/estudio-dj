// Sequenciador: toca e renderiza padrões de batida (bateria, baixo, acordes, melodia e samples),
// e gera ideias de beat novas a partir de um estilo.
window.DJ = window.DJ || {};

DJ.seq = (() => {
  const INS = DJ.instruments;
  const ST = DJ.styles;
  const samples = new Map(); // id -> { name, buffer }
  const VEL = { X: 1, x: 0.8, o: 0.45 };

  function keyRoots(key) {
    let bass = 36 + key.pc; if (bass > 43) bass -= 12;
    let chord = 48 + key.pc; if (chord > 54) chord -= 12;
    let mel = 60 + key.pc; if (mel > 66) mel -= 12;
    return { bass, chord, mel };
  }
  function degToSemi(scale, d) { const o = Math.floor(d / 7); return scale[((d % 7) + 7) % 7] + 12 * o; }

  // Agenda os passos [from, to) do padrão a partir do tempo t0 (passo "from" toca em t0).
  function schedule(c, out, p, t0, from, to, outs = {}) {
    const stepDur = 60 / p.bpm / 4;
    const scale = ST.scaleOf(p.key.minor);
    const R = keyRoots(p.key);
    const totalSteps = (p.bars || 4) * 16;
    const dest = (part) => outs[part] || out;
    for (let s = from; s < to; s++) {
      const abs = ((s % totalSteps) + totalSteps) % totalSteps;
      const bar = Math.floor(abs / 16), st = abs % 16;
      const swing = st % 2 === 1 ? (p.swing || 0) * stepDur : 0;
      const t = t0 + (s - from) * stepDur + swing;
      // "mão humana": pequenas variações de tempo e de força, como um músico de verdade
      const hum = p.humanize ? (Math.sin(s * 12.9898) * 43758.5453) % 1 : 0;
      const tH = Math.max(t0, t + hum * 0.006);
      const vH = p.humanize ? 0.88 + Math.abs(hum) * 0.24 : 1;
      const deg = p.chords?.prog?.[bar % p.chords.prog.length] ?? 0;
      const chordRootSemi = degToSemi(scale, deg);
      // bateria
      for (const row of p.drums || []) {
        if (row.mute) continue;
        const ch = row.steps[abs % row.steps.length];
        const v = VEL[ch];
        if (!v) continue;
        const vol = v * (row.vol ?? 1) * vH;
        if (row.inst.startsWith('sample:')) { INS.playSample(c, dest('drums'), t, samples.get(row.inst.slice(7))?.buffer, vol, row.pitch || 0); continue; }
        const inst = INS.I[row.inst];
        if (!inst) continue;
        if (inst.kind === 'bass808') {
          let next = 1;
          while (next < 16 && !VEL[row.steps[(abs + next) % row.steps.length]]) next++;
          const note = R.bass + chordRootSemi + (row.pitch || 0);
          const slide = p.slides && next >= 6 && st >= 8 ? note + (bar % 2 ? 5 : -2) : null;
          inst.play(c, dest('bass'), t, vol, note, Math.min(1.6, next * stepDur), slide);
        } else if (p.rolls && row.inst === 'hat' && ch === 'X') {
          for (let k = 0; k < 3; k++) inst.play(c, dest('drums'), t + k * stepDur / 3, vol * (0.7 + k * 0.1));
        } else inst.play(c, dest('drums'), tH, vol);
      }
      // baixo
      const b = p.bass;
      if (b && !b.mute && b.steps?.[st]) {
        const n = b.steps[st];
        const semi = n.n === 'third' ? degToSemi(scale, deg + 2) - chordRootSemi : n.n;
        INS.I[b.inst]?.play(c, dest('bass'), t, b.vol ?? 0.8, R.bass + chordRootSemi + semi, n.len * stepDur * 0.95);
      }
      // acordes
      const cr = p.chords;
      if (cr && !cr.mute && cr.steps[st] === 'x') {
        let len = 1; while (cr.steps[st + len] === '-') len++;
        const tones = [0, 2, 4].concat(cr.seventh ? [6] : []).map((k) => R.chord + degToSemi(scale, deg + k));
        for (const m of tones) INS.I[cr.inst]?.play(c, dest('chords'), t, (cr.vol ?? 0.5), m, len * stepDur);
      }
      // melodia
      const mel = p.melody;
      if (mel && !mel.mute && mel.notes) {
        const n = mel.notes[abs % mel.notes.length];
        if (n) {
          if (mel.inst?.startsWith('sample:')) INS.playSample(c, dest('melody'), t, samples.get(mel.inst.slice(7))?.buffer, mel.vol ?? 0.6, degToSemi(scale, n.d), n.len * stepDur);
          else INS.I[mel.inst]?.play(c, dest('melody'), t, mel.vol ?? 0.5, R.mel + degToSemi(scale, n.d), n.len * stepDur);
        }
      }
    }
  }

  async function render(p, bars = p.bars || 4, { tail = 0.8, sr = 44100 } = {}) {
    if (DJ.bank) await DJ.bank.preloadPattern(p); // instrumentos gravados precisam estar carregados
    const dur = bars * 4 * 60 / p.bpm;
    const c = new OfflineAudioContext(2, Math.ceil((dur + tail) * sr), sr);
    const out = c.createGain(); out.gain.value = 0.6;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 2; comp.attack.value = 0.02; comp.release.value = 0.25;
    const lim = c.createDynamicsCompressor(); lim.threshold.value = -1.5; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.08;
    out.connect(comp).connect(lim).connect(c.destination);
    schedule(c, out, p, 0, 0, bars * 16);
    return c.startRendering();
  }

  // ---------- Tocador ao vivo ----------
  class Player {
    constructor() { this.playing = false; this.onStep = null; this.pattern = null; }
    get c() { return DJ.engine.getCtx(); }
    ensureOut() {
      if (this.out) return;
      const c = this.c;
      this.out = c.createGain(); this.out.gain.value = 0.8;
      this.comp = c.createDynamicsCompressor(); this.comp.threshold.value = -16; this.comp.ratio.value = 2; this.comp.attack.value = 0.02; this.comp.release.value = 0.25;
      this.out.connect(this.comp).connect(c.destination);
      this.analyser = c.createAnalyser(); this.comp.connect(this.analyser);
      this.recDest = c.createMediaStreamDestination(); this.comp.connect(this.recDest);
    }
    start(pattern, fromStep = 0) {
      this.ensureOut();
      this.pattern = pattern;
      this.playing = true;
      const token = (this.token = (this.token || 0) + 1);
      if (DJ.bank) { DJ.bank.preloadPattern(pattern).finally(() => { if (this.playing && this.token === token) this.begin(fromStep); }); return; }
      this.begin(fromStep);
    }
    begin(fromStep) {
      this.step = fromStep;
      this.nextTime = this.c.currentTime + 0.06;
      this.startTime = this.nextTime;
      clearInterval(this.timer);
      this.timer = setInterval(() => this.tick(), 25);
      this.tick();
    }
    tick() {
      const c = this.c, p = this.pattern;
      if (!p) return;
      const stepDur = 60 / p.bpm / 4;
      while (this.nextTime < c.currentTime + 0.12) {
        schedule(c, this.out, p, this.nextTime, this.step, this.step + 1);
        const s = this.step, at = this.nextTime;
        if (this.onStep) setTimeout(() => this.playing && this.onStep(s % ((p.bars || 4) * 16)), Math.max(0, (at - c.currentTime) * 1000));
        this.step++;
        this.nextTime += stepDur;
      }
    }
    stop() { this.playing = false; clearInterval(this.timer); }
    // passo atual com fração (para gravar pads no tempo certo)
    stepAt(time = this.c.currentTime) {
      const p = this.pattern; const stepDur = 60 / p.bpm / 4;
      return (this.step - (this.nextTime - time) / stepDur);
    }
  }

  // ---------- Gerador de ideias ----------
  function rng(seed) { let s = (seed >>> 0) || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; }; }
  const PROGS = {
    minor: [[0, 5, 2, 6], [0, 3, 4, 0], [0, 5, 3, 4], [0, 6, 5, 6], [0, 3, 5, 4], [0, 1, 5, 4]],
    major: [[0, 4, 5, 3], [0, 3, 4, 3], [0, 5, 3, 4], [0, 3, 0, 4], [5, 3, 0, 4], [0, 1, 3, 4]],
  };

  function mutateSteps(str, r, amount, allowed = 'xo') {
    const a = str.split('');
    for (let i = 0; i < a.length; i++) {
      if (r() < amount) a[i] = a[i] === '.' ? allowed[Math.floor(r() * allowed.length)] : (r() < 0.5 ? '.' : a[i]);
    }
    return a.join('');
  }

  function melody(p, r, density = 0.35) {
    const notes = Array(64).fill(null);
    const scale = ST.scaleOf(p.key.minor);
    // motivo de 2 compassos: chamada (compassos 1-2) e resposta (3-4)
    const rhythm = [];
    for (let i = 0; i < 32; i++) if (r() < (i % 4 === 0 ? density * 1.6 : i % 2 === 0 ? density : density * 0.5)) rhythm.push(i);
    let prev = 4;
    for (let half = 0; half < 2; half++) {
      for (const i of rhythm) {
        const bar = Math.floor((half * 32 + i) / 16);
        const deg = p.chords?.prog[bar % p.chords.prog.length] ?? 0;
        const chordTones = [deg, deg + 2, deg + 4].map((d) => ((d % 7) + 7) % 7);
        let d;
        if (i % 4 === 0 || r() < 0.5) d = chordTones[Math.floor(r() * 3)] + (r() < 0.3 ? 7 : 0);
        else d = Math.max(0, Math.min(13, prev + (r() < 0.5 ? 1 : -1)));
        // a "resposta" termina na tônica
        if (half === 1 && i === rhythm[rhythm.length - 1]) d = 7;
        prev = d;
        const nextI = rhythm.find((x) => x > i) ?? 32;
        notes[half * 32 + i] = { d, len: Math.max(1, Math.min(4, nextI - i)) };
      }
    }
    void scale;
    return notes;
  }

  function generateIdea(styleId, { seed = Date.now(), key, bpm, variation = 0.5 } = {}) {
    const r = rng(seed);
    const s = ST.S[styleId];
    const p = ST.toPattern(styleId);
    if (key) p.key = { ...key };
    else if (r() < 0.6) p.key = { pc: Math.floor(r() * 12), minor: s.key.minor };
    if (bpm) p.bpm = bpm;
    else p.bpm = Math.round(s.range[0] + r() * (s.range[1] - s.range[0]));
    // varia a bateria: notas-fantasma e virada no último compasso
    p.drums = p.drums.map((d, i) => {
      if (i === 0) return d; // mantém o bumbo principal (é a identidade do estilo)
      const body = mutateSteps(d.steps, r, 0.08 * variation);
      const fill = mutateSteps(body, r, 0.25 * variation, 'xX');
      return { ...d, steps: body.repeat(3) + fill };
    });
    const progs = PROGS[p.key.minor ? 'minor' : 'major'];
    if (p.chords && r() < 0.7) p.chords.prog = [...progs[Math.floor(r() * progs.length)]];
    p.melody = { inst: s.lead || 'lead', vol: 0.5, notes: melody(p, r, 0.25 + 0.2 * variation) };
    p.name = `${s.name} — ideia ${Math.floor(r() * 900 + 100)}`;
    return p;
  }

  return { schedule, render, Player, generateIdea, samples, keyRoots, degToSemi };
})();
