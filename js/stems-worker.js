// Trabalhador em segundo plano que separa voz, bateria, baixo e outros instrumentos
// com o modelo de IA HTDemucs (Meta AI, licença MIT), usando a placa de vídeo (WebGPU).
import { DemucsProcessor } from './vendor/demucs-web/processor.js';

const ORT_VERSION = '1.31.1';
const ORT_BASE = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/`;
const MODELS = {
  fp16: { url: 'https://huggingface.co/kreiners/htdemucs-fp16-web-onnx/resolve/main/htdemucs_fp16.onnx', label: 'IA rápida (placa de vídeo, 92 MB)' },
  fp32: { url: 'https://huggingface.co/timcsy/demucs-web-onnx/resolve/main/htdemucs_embedded.onnx', label: 'IA padrão (181 MB)' },
};

let proc = null;
let backend = null;
let currentId = null;

const post = (m, t) => self.postMessage(m, t || []);

async function cachedModel(url, onProgress) {
  const cache = await caches.open('estudio-dj-modelos-ia');
  let res = await cache.match(url);
  if (!res) {
    // baixa em partes; se a internet cair, continua de onde parou (até 6 tentativas)
    const chunks = [];
    let loaded = 0, total = 0;
    for (let attempt = 0; ; attempt++) {
      try {
        const net = await fetch(url, loaded ? { headers: { Range: `bytes=${loaded}-` } } : undefined);
        if (!net.ok) throw new Error(`erro ${net.status}`);
        if (loaded && net.status !== 206) { chunks.length = 0; loaded = 0; } // servidor não aceitou continuar
        if (!total) total = parseInt(net.headers.get('Content-Length') || '0', 10) + loaded;
        const reader = net.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value); loaded += value.length;
          onProgress(total ? loaded / total : 0, loaded);
        }
        break;
      } catch (e) {
        if (attempt >= 5) throw new Error(`Não consegui baixar o modelo de IA (${e.message}). Verifique a internet e tente de novo.`);
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
      }
    }
    const blob = new Blob(chunks);
    try { await cache.put(url, new Response(blob, { headers: { 'Content-Type': 'application/octet-stream' } })); } catch (e) { /* sem espaço: segue sem guardar */ }
    return blob.arrayBuffer();
  }
  onProgress(1, 0);
  return res.arrayBuffer();
}

async function init() {
  if (proc) return;
  const ort = await import(`${ORT_BASE}ort.webgpu.min.mjs`);
  ort.env.wasm.wasmPaths = ORT_BASE;
  ort.env.logLevel = 'error';
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1;
  let adapter = null;
  if (self.navigator.gpu) {
    try { adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }); } catch (e) { adapter = null; }
  }
  const useF16 = !!adapter && adapter.features.has('shader-f16');
  const model = useF16 ? MODELS.fp16 : MODELS.fp32;
  backend = adapter ? (useF16 ? 'gpu-f16' : 'gpu') : 'cpu';
  post({ type: 'status', id: currentId, stage: 'download', text: `Baixando o modelo de IA: ${model.label} (só na primeira vez)...`, p: 0 });
  const buf = await cachedModel(model.url, (p) => post({ type: 'progress', id: currentId, stage: 'download', p }));
  post({ type: 'status', id: currentId, stage: 'load', text: 'Preparando a IA na placa de vídeo...', p: 0 });
  if (adapter) ort.env.webgpu.powerPreference = 'high-performance';
  proc = new DemucsProcessor({
    ort,
    sessionOptions: { executionProviders: adapter ? ['webgpu', 'wasm'] : ['wasm'], graphOptimizationLevel: 'all' },
    onProgress: ({ progress }) => post({ type: 'progress', id: currentId, stage: 'separate', p: progress }),
  });
  await proc.loadModel(buf);
}

self.onmessage = async (e) => {
  const { type, id, left, right } = e.data;
  if (type !== 'separate') return;
  currentId = id;
  try {
    await init();
    post({ type: 'status', id, stage: 'separate', text: backend === 'cpu' ? 'Separando com o processador (pode demorar vários minutos)...' : 'Separando com a placa de vídeo...', p: 0 });
    const t0 = performance.now();
    const r = await proc.separate(left, right);
    const out = {};
    const transfer = [];
    for (const k of ['vocals', 'drums', 'bass', 'other']) {
      out[k] = { left: r[k].left, right: r[k].right };
      transfer.push(r[k].left.buffer, r[k].right.buffer);
    }
    post({ type: 'done', id, stems: out, backend, seconds: (performance.now() - t0) / 1000 }, transfer);
  } catch (err) {
    proc = null;
    post({ type: 'error', id, error: String(err && err.message || err) });
  }
};
