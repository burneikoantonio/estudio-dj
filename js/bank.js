// Banco de instrumentos GRAVADOS de verdade (samples), para as batidas soarem naturais.
// - Bateria acústica: Tone.js audio / web-audio-samples (Chromium, licença BSD).
// - Instrumentos melódicos: FluidR3 GM (Frank Wen), licença Creative Commons BY 3.0, via midi-js-soundfonts.
// Os sons são baixados só quando usados e ficam guardados no navegador.
window.DJ = window.DJ || {};

DJ.bank = (() => {
  const DRUM_URL = 'https://tonejs.github.io/audio/drum-samples/acoustic-kit/';
  const FLUID = 'https://gleitz.github.io/midi-js-soundfonts/FluidR3_GM/';
  const NOTE = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

  // bateria e percussão gravadas: arquivo, ajuste de altura (semitons) e volume
  const DRUMS = {
    rkick: { name: 'Bumbo', file: 'kick', semis: 0, vol: 1 },
    rsnare: { name: 'Caixa', file: 'snare', semis: 0, vol: 0.9 },
    rhat: { name: 'Chimbal', file: 'hihat', semis: 0, vol: 0.6 },
    rtom1: { name: 'Tom agudo', file: 'tom1', semis: 0, vol: 0.8 },
    rtom2: { name: 'Tom médio', file: 'tom2', semis: 0, vol: 0.8 },
    rsurdo: { name: 'Surdo', file: 'tom3', semis: -6, vol: 1 },
    rzabumba: { name: 'Zabumba', file: 'tom3', semis: -3, vol: 1 },
    rtanta: { name: 'Tantã', file: 'tom2', semis: -4, vol: 0.85 },
    ragogo: { name: "Agogô", fluid: "agogo", midi: 72, vol: 1.6 },
    rbloco: { name: "Tamborim (bloco)", fluid: "woodblock", midi: 76, vol: 1.6 },
  };
  // instrumentos melódicos gravados (FluidR3)
  const MEL = {
    violao: { name: 'Violão (náilon)', fluid: 'acoustic_guitar_nylon', range: [40, 84], pluck: true },
    violaoaco: { name: 'Violão (aço)', fluid: 'acoustic_guitar_steel', range: [40, 84], pluck: true },
    sanfonar: { name: 'Sanfona', fluid: 'accordion', range: [48, 90], pluck: false },
    baixoac: { name: 'Baixo acústico', fluid: 'acoustic_bass', range: [28, 60], pluck: true },
    baixoel: { name: 'Baixo elétrico', fluid: 'electric_bass_finger', range: [28, 60], pluck: true },
    pianor: { name: 'Piano', fluid: 'acoustic_grand_piano', range: [36, 96], pluck: true },
    teclado: { name: 'Teclado (piano elétrico)', fluid: 'electric_piano_1', range: [36, 96], pluck: true },
    orgao: { name: 'Órgão', fluid: 'drawbar_organ', range: [36, 96], pluck: false },
    cordas: { name: 'Cordas (violinos)', fluid: 'string_ensemble_1', range: [40, 96], pluck: false },
    metaisr: { name: 'Trompete', fluid: 'trumpet', range: [52, 84], pluck: false },
    sax: { name: 'Sax', fluid: 'alto_sax', range: [49, 81], pluck: false },
    gaita: { name: 'Gaita', fluid: 'harmonica', range: [55, 84], pluck: false },
  };
  const STEP = 3; // carrega uma nota a cada 3 semitons e ajusta as do meio (fica natural e baixa menos)

  const buffers = new Map(); // chave -> AudioBuffer
  const loading = new Map();
  const noteName = (m) => NOTE[m % 12] + (Math.floor(m / 12) - 1);

  function fetchBuf(key, url) {
    if (buffers.has(key)) return Promise.resolve(buffers.get(key));
    if (loading.has(key)) return loading.get(key);
    const p = fetch(url).then((r) => { if (!r.ok) throw new Error('som indisponível'); return r.arrayBuffer(); })
      .then((ab) => DJ.engine.getCtx().decodeAudioData(ab))
      .then((b) => { buffers.set(key, b); loading.delete(key); return b; })
      .catch((e) => { loading.delete(key); throw e; });
    loading.set(key, p);
    return p;
  }
  const melNotes = (id) => { const m = MEL[id]; const out = []; for (let n = m.range[0]; n <= m.range[1]; n += STEP) out.push(n); return out; };

  async function load(id) {
    if (DRUMS[id]) {
      const d = DRUMS[id];
      return d.fluid ? fetchBuf(`${d.fluid}:${d.midi}`, `${FLUID}${d.fluid}-mp3/${noteName(d.midi)}.mp3`) : fetchBuf(`kit:${d.file}`, `${DRUM_URL}${d.file}.mp3`);
    }
    if (MEL[id]) return Promise.all(melNotes(id).map((n) => fetchBuf(`${MEL[id].fluid}:${n}`, `${FLUID}${MEL[id].fluid}-mp3/${noteName(n)}.mp3`).catch(() => null)));
    return null;
  }
  const isSample = (id) => !!(DRUMS[id] || MEL[id]);
  // carrega tudo que uma batida usa (antes de tocar ou gravar)
  async function preloadPattern(p) {
    const ids = new Set();
    for (const r of p.drums || []) ids.add(r.inst);
    if (p.bass) ids.add(p.bass.inst);
    if (p.chords) ids.add(p.chords.inst);
    if (p.melody) ids.add(p.melody.inst);
    for (const l of p.layers || []) ids.add(l.inst);
    await Promise.all([...ids].filter(isSample).map((id) => load(id).catch(() => null)));
  }
  const ready = (id) => (DRUMS[id] ? buffers.has(DRUMS[id].fluid ? `${DRUMS[id].fluid}:${DRUMS[id].midi}` : `kit:${DRUMS[id].file}`) : MEL[id] ? melNotes(id).some((n) => buffers.has(`${MEL[id].fluid}:${n}`)) : false);

  function playBuffer(c, out, t, buf, { rate = 1, vol = 1, len = null, release = 0.08 }) {
    const s = c.createBufferSource(); s.buffer = buf; s.playbackRate.value = rate;
    const g = c.createGain(); g.gain.setValueAtTime(vol, t);
    s.connect(g).connect(out); s.start(t);
    if (len != null) { g.gain.setValueAtTime(vol, t + len); g.gain.linearRampToValueAtTime(0, t + len + release); s.stop(t + len + release + 0.02); }
  }

  function playDrum(id, c, out, t, v) {
    const d = DRUMS[id];
    const buf = buffers.get(d.fluid ? `${d.fluid}:${d.midi}` : `kit:${d.file}`);
    if (!buf) { load(id).catch(() => {}); return; }
    playBuffer(c, out, t, buf, { rate: Math.pow(2, (d.semis || 0) / 12), vol: v * d.vol });
  }
  function playNote(id, c, out, t, v, midi, len) {
    const m = MEL[id];
    const base = melNotes(id).reduce((a, b) => (Math.abs(b - midi) < Math.abs(a - midi) ? b : a));
    const buf = buffers.get(`${m.fluid}:${base}`);
    if (!buf) { load(id).catch(() => {}); return; }
    const rate = Math.pow(2, (midi - base) / 12);
    // instrumentos de sopro/fole/arco seguram a nota por mais tempo e soam mais baixo no arquivo original
    const dur = m.pluck ? Math.max(len, 0.25) + 0.35 : Math.max(len, 0.55);
    playBuffer(c, out, t, buf, { rate, vol: v * (m.pluck ? 0.9 : 1.9), len: Math.min(dur, buf.duration / rate), release: m.pluck ? 0.25 : 0.12 });
  }

  // registra os instrumentos gravados no app (aparecem nas listas como os outros)
  for (const [id, d] of Object.entries(DRUMS)) DJ.instruments.I[id] = { name: d.name, kind: 'drum', sample: true, play: (c, o, t, v) => playDrum(id, c, o, t, v) };
  for (const [id, m] of Object.entries(MEL)) DJ.instruments.I[id] = { name: m.name, kind: 'melodic', sample: true, play: (c, o, t, v, note = 60, len = 0.5) => playNote(id, c, o, t, v, note, len) };

  return { load, preloadPattern, isSample, ready, DRUMS, MEL };
})();
