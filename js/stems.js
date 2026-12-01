// Separação de voz e instrumentos (stems).
// Modo IA: HTDemucs na placa de vídeo, gera voz, bateria, baixo e outros.
// Modo rápido: truque de "centro do estéreo", instantâneo mas com qualidade baixa.
window.DJ = window.DJ || {};

DJ.stems = (() => {
  const SR = 44100;
  const NAMES = { vocals: 'Voz', drums: 'Bateria', bass: 'Baixo', other: 'Outros (teclado, guitarra...)', instrumental: 'Instrumental (tudo menos a voz)' };
  let worker = null;
  let nextId = 1;
  const pending = new Map();
  const memCache = new Map(); // trackId -> stems (AudioBuffers)

  function getWorker() {
    if (worker) return worker;
    worker = new Worker('js/stems-worker.js?v=' + (document.querySelector('script[src*="stems.js"]')?.src.split('v=')[1] || Date.now()), { type: 'module' });
    worker.onmessage = (e) => {
      const m = e.data;
      const p = pending.get(m.id);
      if (!p) return;
      if (m.type === 'progress' || m.type === 'status') p.onProgress?.(m);
      else if (m.type === 'done') { pending.delete(m.id); p.resolve(m); }
      else if (m.type === 'error') { pending.delete(m.id); p.reject(new Error(m.error)); }
    };
    worker.onerror = (e) => {
      for (const [id, p] of pending) { p.reject(new Error(e.message || 'Falha no separador')); pending.delete(id); }
      worker = null;
    };
    return worker;
  }

  async function gpuInfo() {
    if (!navigator.gpu) return { gpu: false, f16: false };
    try {
      const a = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
      return { gpu: !!a, f16: !!a && a.features.has('shader-f16') };
    } catch (e) { return { gpu: false, f16: false }; }
  }

  // A IA trabalha em 44,1 kHz estéreo.
  async function to44k(buffer) {
    let b = buffer;
    if (b.sampleRate !== SR) {
      const oc = new OfflineAudioContext(2, Math.ceil(b.duration * SR), SR);
      const s = oc.createBufferSource(); s.buffer = b; s.connect(oc.destination); s.start();
      b = await oc.startRendering();
    }
    const left = new Float32Array(b.getChannelData(0));
    const right = new Float32Array(b.numberOfChannels > 1 ? b.getChannelData(1) : b.getChannelData(0));
    return { left, right };
  }

  function makeBuffer(l, r, sr = SR) {
    const ctx = DJ.engine.getCtx();
    const b = ctx.createBuffer(2, l.length, sr);
    b.copyToChannel(l, 0); b.copyToChannel(r, 1);
    return b;
  }
  const toI16 = (f) => { const o = new Int16Array(f.length); for (let i = 0; i < f.length; i++) { const v = f[i] < -1 ? -1 : f[i] > 1 ? 1 : f[i]; o[i] = v * 32767; } return o; };
  const toF32 = (i16) => { const o = new Float32Array(i16.length); for (let i = 0; i < i16.length; i++) o[i] = i16[i] / 32767; return o; };

  function withInstrumental(stems) {
    if (stems.instrumental || !stems.drums) return stems;
    const len = stems.drums.length, ctx = DJ.engine.getCtx();
    const out = ctx.createBuffer(2, len, stems.drums.sampleRate);
    for (let c = 0; c < 2; c++) {
      const o = out.getChannelData(c);
      for (const k of ['drums', 'bass', 'other']) { const d = stems[k].getChannelData(c); for (let i = 0; i < len; i++) o[i] += d[i]; }
    }
    return { ...stems, instrumental: out };
  }

  async function load(trackId) {
    if (memCache.has(trackId)) return memCache.get(trackId);
    const rec = await DJ.db.get('stems', trackId);
    if (!rec) return null;
    const stems = {};
    for (const [k, v] of Object.entries(rec.stems)) stems[k] = makeBuffer(toF32(v.l), toF32(v.r), v.sr);
    const full = withInstrumental(stems);
    full.quality = rec.quality;
    remember(trackId, full);
    return full;
  }
  function remember(id, stems) { memCache.set(id, stems); if (memCache.size > 2) memCache.delete(memCache.keys().next().value); }

  async function save(trackId, raw, quality) {
    const st = {};
    for (const [k, v] of Object.entries(raw)) st[k] = { sr: SR, l: toI16(v.left), r: toI16(v.right) };
    try { await DJ.db.put('stems', { quality, savedAt: Date.now(), stems: st }, trackId); } catch (e) { DJ.util.toast('Não consegui guardar as partes separadas (pouco espaço?). Elas valem até fechar o app.'); }
  }

  async function has(trackId) { return memCache.has(trackId) || !!(await DJ.db.get('stems', trackId)); }
  async function remove(trackId) { memCache.delete(trackId); await DJ.db.del('stems', trackId); }

  // Modo rápido: a voz costuma estar no "meio" do estéreo. Funciona mal com músicas mono ou com muito efeito.
  function fastSeparate(left, right) {
    const n = left.length;
    const voc = { left: new Float32Array(n), right: new Float32Array(n) };
    const inst = { left: new Float32Array(n), right: new Float32Array(n) };
    const hp = Math.exp(-2 * Math.PI * 180 / SR), lp = Math.exp(-2 * Math.PI * 7000 / SR);
    let h1 = 0, h1in = 0, l1 = 0;
    for (let i = 0; i < n; i++) {
      const mid = (left[i] + right[i]) * 0.5, side = (left[i] - right[i]) * 0.5;
      // passa-faixa 180 Hz–7 kHz no meio = região da voz
      const hpo = hp * (h1 + mid - h1in); h1in = mid; h1 = hpo;
      l1 = l1 * lp + hpo * (1 - lp);
      voc.left[i] = voc.right[i] = l1;
      inst.left[i] = left[i] - l1 * 0.9 + side * 0.2;
      inst.right[i] = right[i] - l1 * 0.9 - side * 0.2;
    }
    return { vocals: voc, instrumental: inst };
  }

  // Separa (ou carrega já separado) uma música da biblioteca.
  async function get(track, { quality = 'ia', onProgress } = {}) {
    const cached = await load(track.id);
    if (cached && (cached.quality === 'ia' || quality === 'rapida')) return cached;
    onProgress?.({ stage: 'prep', text: 'Abrindo a música...', p: 0 });
    const buffer = await DJ.library.getBuffer(track);
    const { left, right } = await to44k(buffer);
    let raw;
    if (quality === 'rapida') {
      raw = fastSeparate(left, right);
    } else {
      const id = nextId++;
      const res = await new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject, onProgress });
        getWorker().postMessage({ type: 'separate', id, left, right }, [left.buffer, right.buffer]);
      });
      raw = res.stems;
      onProgress?.({ stage: 'done', text: `Separado em ${Math.round(res.seconds)} s`, p: 1 });
    }
    await save(track.id, raw, quality);
    const stems = {};
    for (const [k, v] of Object.entries(raw)) stems[k] = makeBuffer(v.left, v.right);
    const full = withInstrumental(stems);
    full.quality = quality;
    remember(track.id, full);
    track.hasStems = quality;
    DJ.library.save(track);
    return full;
  }

  return { get, load, has, remove, gpuInfo, NAMES, makeBuffer };
})();
