// Instrumentos sintetizados (bateria, percussão brasileira, 808, baixo, teclados, sanfona...).
// Funcionam ao vivo e na renderização (OfflineAudioContext). Cada função toca uma nota no tempo t.
window.DJ = window.DJ || {};

DJ.instruments = (() => {
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const noiseMap = new WeakMap();
  function noise(c) {
    let b = noiseMap.get(c);
    if (!b) {
      b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
      const d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      noiseMap.set(c, b);
    }
    return b;
  }
  function env(g, t, a, peak, d) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }
  function noiseHit(c, out, t, { type = 'highpass', f = 7000, q = 0.8, peak = 0.3, dur = 0.05, f2 }) {
    const n = c.createBufferSource(); n.buffer = noise(c);
    const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
    if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t + dur);
    const g = c.createGain(); env(g, t, 0.001, peak, dur);
    n.connect(fl).connect(g).connect(out); n.start(t, Math.random() * 1.5); n.stop(t + dur + 0.05);
  }
  function tone(c, out, t, { f, f2, type = 'sine', peak = 0.5, a = 0.002, dur = 0.2, glide = 0.05, filter }) {
    const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + glide);
    const g = c.createGain(); env(g, t, a, peak, dur);
    let node = o;
    if (filter) { const fl = c.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = filter; o.connect(fl); node = fl; }
    node.connect(g).connect(out); o.start(t); o.stop(t + a + dur + 0.05);
  }

  // Cada instrumento: (c, out, t, vel, note, len) — note em MIDI quando é melódico; len em segundos.
  const I = {
    kick: { name: 'Bumbo', kind: 'drum', play: (c, o, t, v) => tone(c, o, t, { f: 150, f2: 45, peak: 0.95 * v, dur: 0.38, glide: 0.12 }) },
    kick2: { name: 'Bumbo seco', kind: 'drum', play: (c, o, t, v) => { tone(c, o, t, { f: 120, f2: 55, peak: 0.9 * v, dur: 0.18, glide: 0.06 }); noiseHit(c, o, t, { type: 'bandpass', f: 3000, peak: 0.15 * v, dur: 0.01 }); } },
    k808: {
      name: '808', kind: 'bass808', play: (c, o, t, v, note = 36, len = 0.8, slideTo) => {
        const osc = c.createOscillator(); osc.type = 'sine';
        osc.frequency.setValueAtTime(mtof(note) * 2.2, t);
        osc.frequency.exponentialRampToValueAtTime(mtof(note), t + 0.03);
        if (slideTo) osc.frequency.exponentialRampToValueAtTime(mtof(slideTo), t + Math.min(len, 0.25));
        const sh = c.createWaveShaper(); const cv = new Float32Array(256);
        for (let i = 0; i < 256; i++) { const x = i / 127.5 - 1; cv[i] = Math.tanh(x * 2.2); } sh.curve = cv;
        const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.7 * v, t + 0.005);
        g.gain.setValueAtTime(0.7 * v, t + Math.max(0.01, len - 0.08)); g.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.15);
        osc.connect(sh).connect(g).connect(o); osc.start(t); osc.stop(t + len + 0.2);
      },
    },
    snare: { name: 'Caixa', kind: 'drum', play: (c, o, t, v) => { noiseHit(c, o, t, { type: 'bandpass', f: 2200, q: 0.6, peak: 0.5 * v, dur: 0.18 }); tone(c, o, t, { f: 220, f2: 160, peak: 0.35 * v, dur: 0.1 }); } },
    clap: { name: 'Palma', kind: 'drum', play: (c, o, t, v) => { for (const d of [0, 0.011, 0.022]) noiseHit(c, o, t + d, { type: 'bandpass', f: 1600, q: 1, peak: 0.45 * v, dur: d === 0.022 ? 0.18 : 0.02 }); } },
    snap: { name: 'Estalo', kind: 'drum', play: (c, o, t, v) => { noiseHit(c, o, t, { type: 'bandpass', f: 2800, q: 3, peak: 0.5 * v, dur: 0.06 }); } },
    rim: { name: 'Aro', kind: 'drum', play: (c, o, t, v) => { tone(c, o, t, { f: 1700, type: 'triangle', peak: 0.35 * v, dur: 0.03 }); noiseHit(c, o, t, { type: 'bandpass', f: 4000, peak: 0.15 * v, dur: 0.02 }); } },
    hat: { name: 'Chimbal fechado', kind: 'drum', play: (c, o, t, v) => noiseHit(c, o, t, { f: 8000, peak: 0.22 * v, dur: 0.04 }) },
    hatO: { name: 'Chimbal aberto', kind: 'drum', play: (c, o, t, v) => noiseHit(c, o, t, { f: 7000, peak: 0.2 * v, dur: 0.28 }) },
    shaker: { name: 'Ganzá', kind: 'drum', play: (c, o, t, v) => noiseHit(c, o, t, { type: 'bandpass', f: 6500, q: 1.5, peak: 0.18 * v, dur: 0.06 }) },
    triangle: {
      name: 'Triângulo', kind: 'drum', play: (c, o, t, v) => {
        for (const f of [3750, 5200, 7100]) tone(c, o, t, { f, type: 'sine', peak: 0.08 * v, dur: v > 0.7 ? 0.5 : 0.09 });
      },
    },
    zabumba: { name: 'Zabumba', kind: 'drum', play: (c, o, t, v) => { tone(c, o, t, { f: 110, f2: 60, peak: 0.9 * v, dur: 0.45, glide: 0.08 }); noiseHit(c, o, t, { type: 'lowpass', f: 900, peak: 0.2 * v, dur: 0.05 }); } },
    bacalhau: { name: 'Zabumba (bacalhau)', kind: 'drum', play: (c, o, t, v) => noiseHit(c, o, t, { type: 'bandpass', f: 2500, q: 2, peak: 0.35 * v, dur: 0.03 }) },
    surdo: { name: 'Surdo', kind: 'drum', play: (c, o, t, v) => tone(c, o, t, { f: 85, f2: 62, peak: 0.85 * v, dur: 0.7, glide: 0.15 }) },
    tanta: { name: 'Tantã', kind: 'drum', play: (c, o, t, v) => tone(c, o, t, { f: 140, f2: 100, peak: 0.6 * v, dur: 0.3, glide: 0.06 }) },
    pandeiro: { name: 'Pandeiro', kind: 'drum', play: (c, o, t, v) => { noiseHit(c, o, t, { type: 'bandpass', f: 7500, q: 1.2, peak: 0.16 * v, dur: 0.08 }); if (v > 0.85) tone(c, o, t, { f: 300, f2: 200, peak: 0.25, dur: 0.06 }); } },
    tamborim: { name: 'Tamborim', kind: 'drum', play: (c, o, t, v) => { tone(c, o, t, { f: 900, f2: 700, peak: 0.3 * v, dur: 0.05 }); noiseHit(c, o, t, { type: 'bandpass', f: 3500, peak: 0.12 * v, dur: 0.03 }); } },
    conga: { name: 'Atabaque', kind: 'drum', play: (c, o, t, v) => tone(c, o, t, { f: 260, f2: 200, peak: 0.5 * v, dur: 0.22, glide: 0.04 }) },
    congaL: { name: 'Atabaque grave', kind: 'drum', play: (c, o, t, v) => tone(c, o, t, { f: 170, f2: 130, peak: 0.55 * v, dur: 0.28, glide: 0.05 }) },
    tom: { name: 'Tom', kind: 'drum', play: (c, o, t, v) => tone(c, o, t, { f: 200, f2: 110, peak: 0.6 * v, dur: 0.3, glide: 0.1 }) },
    cowbell: {
      name: 'Agogô', kind: 'drum', play: (c, o, t, v) => {
        for (const f of [587, 880]) tone(c, o, t, { f: v > 0.85 ? f * 0.75 : f, type: 'square', peak: 0.07 * v, dur: 0.18, filter: 3000 });
      },
    },

    // --- bateria acústica (mais "banda", menos eletrônico) ---
    akick: {
      name: 'Bumbo acústico', kind: 'drum', play: (c, o, t, v) => {
        tone(c, o, t, { f: 110, f2: 52, peak: 0.85 * v, dur: 0.24, glide: 0.07 });
        tone(c, o, t, { f: 62, type: 'triangle', peak: 0.35 * v, dur: 0.18 });
        noiseHit(c, o, t, { type: 'bandpass', f: 2800, q: 1.2, peak: 0.12 * v, dur: 0.012 }); // batida do pedal
      },
    },
    asnare: {
      name: 'Caixa acústica', kind: 'drum', play: (c, o, t, v) => {
        tone(c, o, t, { f: 196, f2: 175, peak: 0.32 * v, dur: 0.09 });
        tone(c, o, t, { f: 330, peak: 0.12 * v, dur: 0.05 });
        noiseHit(c, o, t, { type: 'highpass', f: 1200, peak: 0.38 * v, dur: 0.16 }); // esteira
        noiseHit(c, o, t, { type: 'bandpass', f: 4500, q: 0.8, peak: 0.16 * v, dur: 0.09 });
      },
    },
    ahat: {
      name: 'Chimbal (prato)', kind: 'drum', play: (c, o, t, v) => {
        // técnica clássica: vários osciladores quadrados desafinados formam o som metálico
        const g = c.createGain(); env(g, t, 0.001, 0.08 * v, v > 0.9 ? 0.22 : 0.05);
        const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 7000;
        const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 10000; bp.Q.value = 0.8;
        hp.connect(bp).connect(g).connect(o);
        for (const r of [2, 3, 4.16, 5.43, 6.79, 8.21]) { const osc = c.createOscillator(); osc.type = 'square'; osc.frequency.value = 40 * r * 2.2; osc.connect(hp); osc.start(t); osc.stop(t + 0.3); }
      },
    },
    abass: {
      name: 'Baixo (dedo)', kind: 'melodic', play: (c, o, t, v, note = 36, len = 0.3) => {
        const f0 = mtof(note);
        const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.7;
        lp.frequency.setValueAtTime(1400, t); lp.frequency.exponentialRampToValueAtTime(500, t + 0.15);
        const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.42 * v, t + 0.006);
        g.gain.exponentialRampToValueAtTime(0.18 * v, t + 0.12); g.gain.setValueAtTime(0.18 * v, t + Math.max(0.13, len * 0.8)); g.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.08);
        lp.connect(g).connect(o);
        [[1, 'sine', 1], [2, 'triangle', 0.35], [3, 'sine', 0.12]].forEach(([m, ty, a]) => {
          const osc = c.createOscillator(); osc.type = ty; osc.frequency.value = f0 * m;
          const og = c.createGain(); og.gain.value = a; osc.connect(og).connect(lp); osc.start(t); osc.stop(t + len + 0.1);
        });
      },
    },

    // --- melódicos ---
    bass: {
      name: 'Baixo', kind: 'melodic', play: (c, o, t, v, note = 36, len = 0.25) => {
        const osc = c.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = mtof(note);
        const f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 4;
        f.frequency.setValueAtTime(1100, t); f.frequency.exponentialRampToValueAtTime(260, t + Math.max(0.05, len * 0.8));
        const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35 * v, t + 0.008);
        g.gain.setValueAtTime(0.35 * v, t + len * 0.85); g.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.03);
        osc.connect(f).connect(g).connect(o); osc.start(t); osc.stop(t + len + 0.06);
      },
    },
    keys: {
      name: 'Teclado (piano elétrico)', kind: 'melodic', play: (c, o, t, v, note = 60, len = 0.5) => {
        const car = c.createOscillator(); car.frequency.value = mtof(note);
        const mod = c.createOscillator(); mod.frequency.value = mtof(note) * 2;
        const mg = c.createGain(); mg.gain.setValueAtTime(mtof(note) * 1.2, t); mg.gain.exponentialRampToValueAtTime(mtof(note) * 0.1, t + 0.4);
        mod.connect(mg).connect(car.frequency);
        const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.16 * v, t + 0.005);
        g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.3, len) + 0.4);
        car.connect(g).connect(o); car.start(t); mod.start(t); car.stop(t + len + 0.5); mod.stop(t + len + 0.5);
      },
    },
    piano: {
      name: 'Piano', kind: 'melodic', play: (c, o, t, v, note = 60, len = 0.5) => {
        const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.14 * v, t + 0.004);
        g.gain.exponentialRampToValueAtTime(0.03 * v, t + 0.5); g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.4, len) + 0.6);
        const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(5000, t); f.frequency.exponentialRampToValueAtTime(1500, t + 0.6);
        f.connect(g).connect(o);
        [[1, 'triangle', 0], [2, 'sine', 0.3], [1, 'sawtooth', 0.08]].forEach(([m, ty, gl]) => {
          const osc = c.createOscillator(); osc.type = ty; osc.frequency.value = mtof(note) * m; osc.detune.value = (Math.random() - 0.5) * 6;
          const og = c.createGain(); og.gain.value = gl || 1; osc.connect(og).connect(f); osc.start(t); osc.stop(t + len + 1.1);
        });
      },
    },
    sanfona: {
      name: 'Sanfona', kind: 'melodic', play: (c, o, t, v, note = 72, len = 0.3) => {
        const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.09 * v, t + 0.03);
        g.gain.setValueAtTime(0.09 * v, t + Math.max(0.04, len - 0.03)); g.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.06);
        const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1400; f.Q.value = 0.5;
        const lfo = c.createOscillator(); lfo.frequency.value = 5.5; const lg = c.createGain(); lg.gain.value = 6;
        lfo.connect(lg);
        f.connect(g).connect(o);
        for (const [ty, det] of [['sawtooth', -9], ['sawtooth', 9], ['square', 0]]) {
          const osc = c.createOscillator(); osc.type = ty; osc.frequency.value = mtof(note); osc.detune.value = det;
          lg.connect(osc.detune); osc.connect(f); osc.start(t); osc.stop(t + len + 0.1);
        }
        lfo.start(t); lfo.stop(t + len + 0.1);
      },
    },
    lead: {
      name: 'Teclado de piseiro (lead)', kind: 'melodic', play: (c, o, t, v, note = 72, len = 0.2) => {
        const osc = c.createOscillator(); osc.type = 'square'; osc.frequency.value = mtof(note);
        const osc2 = c.createOscillator(); osc2.type = 'sawtooth'; osc2.frequency.value = mtof(note); osc2.detune.value = 12;
        const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(4500, t); f.frequency.exponentialRampToValueAtTime(1600, t + 0.2); f.Q.value = 2;
        const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.08 * v, t + 0.005);
        g.gain.setValueAtTime(0.08 * v, t + Math.max(0.02, len - 0.03)); g.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.08);
        osc.connect(f); osc2.connect(f); f.connect(g).connect(o);
        osc.start(t); osc2.start(t); osc.stop(t + len + 0.1); osc2.stop(t + len + 0.1);
      },
    },
    pluck: {
      name: 'Pluck (dedilhado)', kind: 'melodic', play: (c, o, t, v, note = 72, len = 0.2) => {
        const osc = c.createOscillator(); osc.type = 'square'; osc.frequency.value = mtof(note);
        const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(3500, t); f.frequency.exponentialRampToValueAtTime(350, t + 0.25);
        const g = c.createGain(); env(g, t, 0.003, 0.09 * v, 0.3);
        osc.connect(f).connect(g).connect(o); osc.start(t); osc.stop(t + 0.35);
      },
    },
    guitar: {
      name: 'Violão', kind: 'melodic', play: (c, o, t, v, note = 60, len = 0.5) => {
        // corda dedilhada: harmônicos que somem rápido, com brilho inicial que vai fechando
        const f0 = mtof(note), dur = Math.max(0.6, len) + 0.7;
        const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.8;
        lp.frequency.setValueAtTime(Math.min(9000, f0 * 12), t); lp.frequency.exponentialRampToValueAtTime(Math.max(300, f0 * 2), t + 0.5);
        const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.16 * v, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        lp.connect(g).connect(o);
        [[1, 'triangle', 1], [2, 'sawtooth', 0.25], [3, 'sine', 0.15]].forEach(([m, ty, a]) => {
          const osc = c.createOscillator(); osc.type = ty; osc.frequency.value = f0 * m; osc.detune.value = (Math.random() - 0.5) * 8;
          const og = c.createGain(); og.gain.value = a; osc.connect(og).connect(lp); osc.start(t); osc.stop(t + dur + 0.05);
        });
        noiseHit(c, o, t, { type: 'bandpass', f: 3000, q: 1, peak: 0.05 * v, dur: 0.015 });
      },
    },
    pad: {
      name: 'Pad (fundo)', kind: 'melodic', play: (c, o, t, v, note = 60, len = 1) => {
        const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.05 * v, t + 0.15);
        g.gain.setValueAtTime(0.05 * v, t + Math.max(0.16, len - 0.1)); g.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.3);
        const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2000; f.connect(g).connect(o);
        for (const det of [-8, 8]) { const osc = c.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = mtof(note); osc.detune.value = det; osc.connect(f); osc.start(t); osc.stop(t + len + 0.35); }
      },
    },
    brass: {
      name: 'Metais', kind: 'melodic', play: (c, o, t, v, note = 60, len = 0.25) => {
        const osc = c.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = mtof(note);
        const f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 1;
        f.frequency.setValueAtTime(600, t); f.frequency.exponentialRampToValueAtTime(3500, t + 0.06); f.frequency.exponentialRampToValueAtTime(1200, t + len);
        const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.12 * v, t + 0.03);
        g.gain.setValueAtTime(0.12 * v, t + Math.max(0.04, len - 0.04)); g.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.08);
        osc.connect(f).connect(g).connect(o); osc.start(t); osc.stop(t + len + 0.1);
      },
    },
  };

  // Toca um áudio gravado/cortado (vocal chop, efeito, sua voz) como instrumento.
  function playSample(c, out, t, buffer, v = 1, semis = 0, len) {
    if (!buffer) return;
    const s = c.createBufferSource(); s.buffer = buffer; s.playbackRate.value = Math.pow(2, semis / 12);
    const g = c.createGain(); g.gain.value = v;
    s.connect(g).connect(out); s.start(t);
    if (len) { g.gain.setValueAtTime(v, t + len); g.gain.linearRampToValueAtTime(0, t + len + 0.02); s.stop(t + len + 0.03); }
  }

  const drumIds = () => Object.keys(I).filter((k) => I[k].kind === 'drum');
  const melodicIds = () => Object.keys(I).filter((k) => I[k].kind === 'melodic');

  return { I, mtof, playSample, drumIds, melodicIds, noise };
})();
