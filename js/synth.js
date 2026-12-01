// Sintetizador simples: cria batidas e músicas de demonstração por código
// (sem direitos autorais), usadas nas aulas e para testar o DJ sem arquivos.
window.DJ = window.DJ || {};

DJ.synth = (() => {
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
  let noiseCache = null;

  function noise(c) {
    if (noiseCache && noiseCache.sampleRate === c.sampleRate && noiseCache._ctx === c) return noiseCache;
    const b = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    b._ctx = c;
    noiseCache = b;
    return b;
  }

  function env(c, g, t, a, peak, d) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }

  const inst = {
    kick(c, out, t, v = 1) {
      const o = c.createOscillator(), g = c.createGain();
      o.frequency.setValueAtTime(160, t);
      o.frequency.exponentialRampToValueAtTime(42, t + 0.13);
      env(c, g, t, 0.002, 0.95 * v, 0.38);
      o.connect(g).connect(out); o.start(t); o.stop(t + 0.45);
    },
    clap(c, out, t, v = 1) {
      const n = c.createBufferSource(); n.buffer = noise(c);
      const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1700; f.Q.value = 0.9;
      const g = c.createGain(); env(c, g, t, 0.002, 0.55 * v, 0.2);
      n.connect(f).connect(g).connect(out); n.start(t, Math.random() * 0.5); n.stop(t + 0.25);
    },
    hat(c, out, t, v = 1, open = false) {
      const n = c.createBufferSource(); n.buffer = noise(c);
      const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7500;
      const g = c.createGain(); env(c, g, t, 0.001, 0.22 * v, open ? 0.22 : 0.045);
      n.connect(f).connect(g).connect(out); n.start(t, Math.random() * 0.5); n.stop(t + 0.3);
    },
    bass(c, out, t, midi, dur, v = 1) {
      const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(midi);
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 5;
      f.frequency.setValueAtTime(900, t); f.frequency.exponentialRampToValueAtTime(220, t + dur * 0.8);
      const g = c.createGain(); g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.32 * v, t + 0.01);
      g.gain.setValueAtTime(0.32 * v, t + dur * 0.7);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur * 0.95);
      o.connect(f).connect(g).connect(out); o.start(t); o.stop(t + dur);
    },
    pad(c, out, t, midis, dur, v = 1) {
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.06 * v, t + 0.08);
      g.gain.setValueAtTime(0.06 * v, t + dur - 0.1);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2200;
      f.connect(g).connect(out);
      for (const m of midis) for (const det of [-7, 7]) {
        const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m); o.detune.value = det;
        o.connect(f); o.start(t); o.stop(t + dur);
      }
    },
    pluck(c, out, t, midi, v = 1) {
      const o = c.createOscillator(); o.type = 'square'; o.frequency.value = mtof(midi);
      const f = c.createBiquadFilter(); f.type = 'lowpass';
      f.frequency.setValueAtTime(3500, t); f.frequency.exponentialRampToValueAtTime(400, t + 0.25);
      const g = c.createGain(); env(c, g, t, 0.003, 0.09 * v, 0.3);
      o.connect(f).connect(g).connect(out); o.start(t); o.stop(t + 0.35);
    },
    click(c, out, t, high) {
      const o = c.createOscillator(); o.frequency.value = high ? 1760 : 1100;
      const g = c.createGain(); env(c, g, t, 0.001, 0.25, 0.06);
      o.connect(g).connect(out); o.start(t); o.stop(t + 0.1);
    },
  };

  // Progressões de acordes (graus relativos à tônica).
  const PROG = {
    minor: [[0, 3, 7], [-4, 0, 3], [3, 7, 10], [-2, 2, 5]],   // i  VI  III  VII
    major: [[0, 4, 7], [7, 11, 14], [9, 12, 16], [5, 9, 12]],  // I  V  vi  IV
  };

  // Escreve "bars" compassos de música começando em t0.
  // parts: { kick, clap, hat, bass, pad, lead, click }
  function writeBars(c, out, { bpm, root, minor, t0, bars, parts, barOffset = 0, seed = 1, style = 'house' }) {
    const beat = 60 / bpm;
    const prog = minor ? PROG.minor : PROG.major;
    const scale = minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11];
    let rnd = seed * 9301 + 49297;
    const rand = () => { rnd = (rnd * 9301 + 49297) % 233280; return rnd / 233280; };
    const melody = Array.from({ length: 8 }, () => scale[Math.floor(rand() * scale.length)] + (rand() > 0.7 ? 12 : 0));
    for (let bar = 0; bar < bars; bar++) {
      const tb = t0 + bar * 4 * beat;
      const chord = prog[(bar + barOffset) % 4];
      for (let b = 0; b < 4; b++) {
        const t = tb + b * beat;
        if (parts.kick) {
          if (style === 'breaks') { if (b === 0 || b === 2.5) inst.kick(c, out, t); if (b === 2) inst.kick(c, out, t + beat / 2); }
          else inst.kick(c, out, t);
        }
        if (parts.clap && (b === 1 || b === 3)) inst.clap(c, out, t);
        if (parts.hat) { inst.hat(c, out, t + beat / 2, 1, style === 'house'); if (style !== 'house') { inst.hat(c, out, t, 0.6); } }
        if (parts.click) inst.click(c, out, t, b === 0);
        if (parts.bass) {
          const bm = root - 24 + chord[0];
          if (style === 'house') inst.bass(c, out, t + beat / 2, bm, beat / 2);
          else { inst.bass(c, out, t, bm, beat * 0.45); inst.bass(c, out, t + beat * 0.75, bm + 12, beat * 0.25, 0.7); }
        }
        if (parts.lead) {
          const m = root + 12 + melody[(bar * 2 + b) % 8];
          inst.pluck(c, out, t, m);
          if ((b + bar) % 2 === 0) inst.pluck(c, out, t + beat / 2, m + (minor ? 3 : 4), 0.6);
        }
      }
      if (parts.pad) inst.pad(c, out, tb, chord.map((x) => root + x), 4 * beat);
    }
  }

  async function render(seconds, fn, sr = 44100) {
    const c = new OfflineAudioContext(2, Math.ceil(seconds * sr), sr);
    const out = c.createGain(); out.gain.value = 0.55;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -10; comp.ratio.value = 4;
    out.connect(comp).connect(c.destination);
    fn(c, out);
    return c.startRendering();
  }

  // Música completa de demonstração com estrutura: intro, verso, pausa, refrão (drop), final.
  async function demoTrack({ bpm, root, minor, seed, style }) {
    const beat = 60 / bpm, bar = 4 * beat;
    const sections = [
      { bars: 8, parts: { kick: 1, hat: 1 } },                              // Intro
      { bars: 16, parts: { kick: 1, hat: 1, clap: 1, bass: 1, pad: 1 } },   // Verso
      { bars: 8, parts: { pad: 1, lead: 1, hat: 1 } },                      // Pausa (breakdown)
      { bars: 16, parts: { kick: 1, hat: 1, clap: 1, bass: 1, pad: 1, lead: 1 } }, // Refrão / drop
      { bars: 8, parts: { kick: 1, hat: 1, clap: 1 } },                     // Final (outro)
    ];
    const total = sections.reduce((s, x) => s + x.bars, 0);
    const pre = 0.25; // pequena pausa antes da primeira batida
    return render(pre + total * bar + 1.5, (c, out) => {
      let t = pre, off = 0;
      for (const s of sections) {
        writeBars(c, out, { bpm, root, minor, t0: t, bars: s.bars, parts: s.parts, barOffset: off, seed, style });
        t += s.bars * bar; off += s.bars;
      }
    });
  }

  // Pequeno loop para os exemplos sonoros das aulas.
  async function loop({ bpm = 120, bars = 2, root = 57, minor = true, parts, style = 'house', seed = 3 }) {
    const len = bars * 4 * 60 / bpm;
    return render(len, (c, out) => writeBars(c, out, { bpm, root, minor, t0: 0, bars, parts, seed, style }));
  }

  return { demoTrack, loop, inst, writeBars, render };
})();
