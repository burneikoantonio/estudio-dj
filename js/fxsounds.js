// Efeitos de DJ prontos (buzina, sirene, apito, explosão...), sintetizados por código: sem direitos autorais.
window.DJ = window.DJ || {};

DJ.fxsounds = (() => {
  const SR = 44100;
  const cache = new Map();

  function osc(c, type, t, f) { const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); return o; }
  function noiseSrc(c) { const s = c.createBufferSource(); s.buffer = DJ.instruments.noise(c); s.loop = true; return s; }

  const LIST = {
    buzina: {
      name: 'Buzina (air horn)', dur: 2.2, make(c, out) {
        const g = c.createGain(); g.gain.value = 0; g.connect(out);
        const pattern = [[0, 0.18], [0.24, 0.18], [0.48, 0.18], [0.72, 1.2]];
        for (const [t0, d] of pattern) { g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.25, t0 + 0.02); g.gain.setValueAtTime(0.25, t0 + d); g.gain.linearRampToValueAtTime(0, t0 + d + 0.04); }
        const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1500; f.Q.value = 0.4; f.connect(g);
        for (const [m, det] of [[1, 0], [1.5, 6], [2, -8], [1.01, 12]]) { const o = osc(c, 'sawtooth', 0, 220 * m); o.detune.value = det; o.connect(f); o.start(0); o.stop(2.2); }
      },
    },
    sirene: {
      name: 'Sirene', dur: 3, make(c, out) {
        const o = osc(c, 'square', 0, 700);
        const lfo = osc(c, 'sine', 0, 1.4); const lg = c.createGain(); lg.gain.value = 350; lfo.connect(lg).connect(o.frequency);
        const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 3000;
        const g = c.createGain(); g.gain.setValueAtTime(0, 0); g.gain.linearRampToValueAtTime(0.12, 0.1); g.gain.setValueAtTime(0.12, 2.6); g.gain.linearRampToValueAtTime(0, 3);
        o.connect(f).connect(g).connect(out); o.start(0); lfo.start(0); o.stop(3); lfo.stop(3);
      },
    },
    apito: {
      name: 'Apito de funk', dur: 1.4, make(c, out) {
        const g = c.createGain(); g.connect(out); g.gain.value = 0;
        for (const [t0, d] of [[0, 0.12], [0.18, 0.12], [0.36, 0.7]]) { g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.18, t0 + 0.01); g.gain.setValueAtTime(0.18, t0 + d); g.gain.linearRampToValueAtTime(0, t0 + d + 0.03); }
        const o = osc(c, 'sine', 0, 2800); const tr = osc(c, 'sine', 0, 32); const tg = c.createGain(); tg.gain.value = 120;
        tr.connect(tg).connect(o.frequency); o.connect(g); o.start(0); tr.start(0); o.stop(1.4); tr.stop(1.4);
        const n = noiseSrc(c); const nf = c.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 2800; nf.Q.value = 3; const ng = c.createGain(); ng.gain.value = 0.15;
        n.connect(nf).connect(ng).connect(g); n.start(0); n.stop(1.4);
      },
    },
    subida: {
      name: 'Subida (riser)', dur: 4, make(c, out) {
        const n = noiseSrc(c); const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 2;
        f.frequency.setValueAtTime(300, 0); f.frequency.exponentialRampToValueAtTime(9000, 3.9);
        const g = c.createGain(); g.gain.setValueAtTime(0.02, 0); g.gain.exponentialRampToValueAtTime(0.4, 3.9); g.gain.linearRampToValueAtTime(0, 4);
        n.connect(f).connect(g).connect(out); n.start(0); n.stop(4);
        const o = osc(c, 'sawtooth', 0, 200); o.frequency.exponentialRampToValueAtTime(1600, 3.9);
        const og = c.createGain(); og.gain.setValueAtTime(0.0, 0); og.gain.linearRampToValueAtTime(0.06, 3.8); og.gain.linearRampToValueAtTime(0, 4);
        o.connect(og).connect(out); o.start(0); o.stop(4);
      },
    },
    descida: {
      name: 'Descida (downlifter)', dur: 2.5, make(c, out) {
        const n = noiseSrc(c); const f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 3;
        f.frequency.setValueAtTime(9000, 0); f.frequency.exponentialRampToValueAtTime(150, 2.4);
        const g = c.createGain(); g.gain.setValueAtTime(0.35, 0); g.gain.exponentialRampToValueAtTime(0.001, 2.5);
        n.connect(f).connect(g).connect(out); n.start(0); n.stop(2.5);
      },
    },
    explosao: {
      name: 'Impacto / explosão', dur: 3, make(c, out) {
        const o = osc(c, 'sine', 0, 120); o.frequency.exponentialRampToValueAtTime(30, 1.5);
        const g = c.createGain(); g.gain.setValueAtTime(0.9, 0); g.gain.exponentialRampToValueAtTime(0.001, 2.5);
        o.connect(g).connect(out); o.start(0); o.stop(2.6);
        const n = noiseSrc(c); const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(8000, 0); f.frequency.exponentialRampToValueAtTime(200, 2.5);
        const ng = c.createGain(); ng.gain.setValueAtTime(0.5, 0); ng.gain.exponentialRampToValueAtTime(0.001, 3);
        n.connect(f).connect(ng).connect(out); n.start(0); n.stop(3);
      },
    },
    laser: {
      name: 'Laser', dur: 0.6, make(c, out) {
        for (let k = 0; k < 3; k++) {
          const o = osc(c, 'square', k * 0.15, 2500); o.frequency.exponentialRampToValueAtTime(180, k * 0.15 + 0.14);
          const g = c.createGain(); g.gain.setValueAtTime(0.12, k * 0.15); g.gain.exponentialRampToValueAtTime(0.001, k * 0.15 + 0.15);
          o.connect(g).connect(out); o.start(k * 0.15); o.stop(k * 0.15 + 0.16);
        }
      },
    },
    scratch: {
      name: 'Scratch', dur: 1.2, make(c, out) {
        // ruído com "vai e vem" de altura, imitando o disco sendo arranhado
        const n = noiseSrc(c); const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 6;
        const g = c.createGain(); g.gain.value = 0;
        const moves = [[0, 0.12, 600, 2400], [0.15, 0.1, 2400, 500], [0.3, 0.08, 700, 2600], [0.42, 0.25, 2600, 300], [0.75, 0.1, 500, 2200], [0.88, 0.25, 2200, 250]];
        for (const [t0, d, f0, f1] of moves) {
          f.frequency.setValueAtTime(f0, t0); f.frequency.exponentialRampToValueAtTime(f1, t0 + d);
          g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.5, t0 + 0.01); g.gain.setValueAtTime(0.5, t0 + d - 0.01); g.gain.linearRampToValueAtTime(0, t0 + d);
        }
        n.connect(f).connect(g).connect(out); n.start(0); n.stop(1.2);
      },
    },
    rewind: {
      name: 'Rebobinar (rewind)', dur: 1.6, make(c, out) {
        const o = osc(c, 'sawtooth', 0, 300); o.frequency.setValueAtTime(300, 0); o.frequency.exponentialRampToValueAtTime(1800, 0.6); o.frequency.exponentialRampToValueAtTime(80, 1.5);
        const lfo = osc(c, 'square', 0, 18); const lg = c.createGain(); lg.gain.value = 0.5; const g = c.createGain(); g.gain.value = 0.1;
        lfo.connect(lg).connect(g.gain);
        const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2500;
        o.connect(f).connect(g).connect(out); o.start(0); lfo.start(0); o.stop(1.6); lfo.stop(1.6);
      },
    },
    gongo: {
      name: 'Gongo', dur: 4, make(c, out) {
        for (const [f, a] of [[110, 0.3], [167, 0.2], [243, 0.15], [331, 0.1], [452, 0.07]]) {
          const o = osc(c, 'sine', 0, f); o.frequency.exponentialRampToValueAtTime(f * 0.97, 3.5);
          const g = c.createGain(); g.gain.setValueAtTime(0.0001, 0); g.gain.exponentialRampToValueAtTime(a, 0.03); g.gain.exponentialRampToValueAtTime(0.0001, 4);
          o.connect(g).connect(out); o.start(0); o.stop(4);
        }
      },
    },
    palmas: {
      name: 'Palmas da galera', dur: 2.2, make(c, out) {
        for (let k = 0; k < 8; k++) for (let j = 0; j < 6; j++) DJ.instruments.I.clap.play(c, out, k * 0.25 + Math.random() * 0.03, 0.35);
      },
    },
    drop: {
      name: '"Drop!" (queda)', dur: 1.5, make(c, out) {
        const o = osc(c, 'sine', 0, 400); o.frequency.exponentialRampToValueAtTime(40, 1.2);
        const sh = c.createWaveShaper(); const cv = new Float32Array(256); for (let i = 0; i < 256; i++) cv[i] = Math.tanh((i / 127.5 - 1) * 4); sh.curve = cv;
        const g = c.createGain(); g.gain.setValueAtTime(0.5, 0); g.gain.exponentialRampToValueAtTime(0.001, 1.5);
        o.connect(sh).connect(g).connect(out); o.start(0); o.stop(1.5);
      },
    },
  };

  async function get(id) {
    if (cache.has(id)) return cache.get(id);
    const fx = LIST[id];
    const c = new OfflineAudioContext(2, Math.ceil(fx.dur * SR), SR);
    const out = c.createGain(); out.connect(c.destination);
    fx.make(c, out);
    const buf = await c.startRendering();
    cache.set(id, buf);
    return buf;
  }

  // Toca na hora, por cima de tudo (saída principal).
  async function play(id, dest) {
    const buf = await get(id);
    const ctx = DJ.engine.getCtx();
    const s = ctx.createBufferSource(); s.buffer = buf;
    s.connect(dest || DJ.engine.mixer.bus); s.start();
    return s;
  }

  return { LIST, get, play, ids: () => Object.keys(LIST) };
})();
