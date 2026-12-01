// Processamento de áudio pesado, feito em segundo plano (Web Worker):
// - mudar velocidade sem mudar o tom (time-stretch, algoritmo WSOLA)
// - mudar o tom sem mudar a velocidade (pitch shift)
// - autotune e voz grave/aguda preservando o timbre (TD-PSOLA + detecção de nota YIN)
// - limpeza da voz (portão de ruído), cortes de vocal (vocal chops)
// - exportação WAV e MP3
window.DJ = window.DJ || {};

DJ.dsp = (() => {
  function core() {
    const hann = (n) => { const w = new Float32Array(n); for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n); return w; };

    // ---- WSOLA: muda a duração mantendo o tom. rate > 1 = mais rápido (mais curto).
    function wsola(chs, rate) {
      const N = 2048, Hs = N / 2, delta = 640, L = 1024;
      const x0 = chs[0];
      const len = x0.length;
      const mono = new Float32Array(len);
      for (const c of chs) for (let i = 0; i < len; i++) mono[i] += c[i] / chs.length;
      const outLen = Math.ceil(len / rate);
      const outs = chs.map(() => new Float32Array(outLen + N));
      const norm = new Float32Array(outLen + N);
      const w = hann(N);
      let prev = 0;
      for (let k = 0; ; k++) {
        const sPos = k * Hs;
        if (sPos >= outLen) break;
        const nominal = Math.round(sPos * rate);
        let best = Math.min(Math.max(0, nominal), Math.max(0, len - N));
        if (k > 0) {
          const nat = prev + Hs;
          if (nat + L < len) {
            const lo = Math.max(0, nominal - delta), hi = Math.min(len - N, nominal + delta);
            let bestC = -Infinity;
            // busca grossa (passo 4) e depois fina
            for (let c = lo; c <= hi; c += 4) {
              let s = 0;
              for (let i = 0; i < L; i += 4) s += mono[c + i] * mono[nat + i];
              if (s > bestC) { bestC = s; best = c; }
            }
            const b0 = best; bestC = -Infinity;
            for (let c = Math.max(lo, b0 - 4); c <= Math.min(hi, b0 + 4); c++) {
              let s = 0;
              for (let i = 0; i < L; i += 2) s += mono[c + i] * mono[nat + i];
              if (s > bestC) { bestC = s; best = c; }
            }
          }
        }
        for (let ci = 0; ci < chs.length; ci++) {
          const x = chs[ci], o = outs[ci];
          for (let i = 0; i < N && best + i < len; i++) o[sPos + i] += x[best + i] * w[i];
        }
        for (let i = 0; i < N; i++) norm[sPos + i] += w[i];
        prev = best;
      }
      return outs.map((o) => { const r = new Float32Array(outLen); for (let i = 0; i < outLen; i++) r[i] = norm[i] > 1e-3 ? o[i] / norm[i] : o[i]; return r; });
    }

    // Reamostragem cúbica: speed > 1 lê mais rápido (som mais agudo e curto).
    function resample(x, speed, outLen) {
      outLen = outLen || Math.floor(x.length / speed);
      const y = new Float32Array(outLen);
      for (let i = 0; i < outLen; i++) {
        const p = i * speed, k = Math.floor(p), t = p - k;
        const xm1 = x[k - 1] || 0, x0 = x[k] || 0, x1 = x[k + 1] || 0, x2 = x[k + 2] || 0;
        const a = -0.5 * xm1 + 1.5 * x0 - 1.5 * x1 + 0.5 * x2;
        const b = xm1 - 2.5 * x0 + 2 * x1 - 0.5 * x2;
        const c = -0.5 * xm1 + 0.5 * x1;
        y[i] = ((a * t + b) * t + c) * t + x0;
      }
      return y;
    }

    // Velocidade (tempoRatio: 1.1 = 10% mais rápido) + tom (semitons), independentes.
    function stretchPitch(chs, tempoRatio, semis) {
      const f = Math.pow(2, (semis || 0) / 12);
      if (Math.abs(tempoRatio - 1) < 1e-4 && Math.abs(f - 1) < 1e-4) return chs.map((c) => new Float32Array(c));
      const outLen = Math.round(chs[0].length / tempoRatio);
      let st = Math.abs(tempoRatio / f - 1) < 1e-4 ? chs.map((c) => new Float32Array(c)) : wsola(chs, tempoRatio / f);
      if (Math.abs(f - 1) > 1e-4) st = st.map((c) => resample(c, f, outLen));
      return st.map((c) => { if (c.length === outLen) return c; const r = new Float32Array(outLen); r.set(c.subarray(0, outLen)); return r; });
    }

    // ---- Detecção de nota (YIN). Devolve f0 (Hz, 0 = sem nota) a cada "hop" amostras.
    function yin(x, sr, hop = 256) {
      const W = 1024, minF = 70, maxF = 1000;
      const tauMin = Math.floor(sr / maxF), tauMax = Math.min(W - 1, Math.ceil(sr / minF));
      const frames = Math.max(0, Math.floor((x.length - W - tauMax) / hop));
      const f0 = new Float32Array(frames);
      const d = new Float32Array(tauMax + 1);
      for (let fr = 0; fr < frames; fr++) {
        const o = fr * hop;
        let energy = 0;
        for (let i = 0; i < W; i++) energy += x[o + i] * x[o + i];
        if (energy / W < 1e-6) { f0[fr] = 0; continue; }
        for (let tau = tauMin; tau <= tauMax; tau++) {
          let s = 0;
          for (let i = 0; i < W; i++) { const v = x[o + i] - x[o + i + tau]; s += v * v; }
          d[tau] = s;
        }
        // diferença normalizada cumulativa
        let run = 0, found = -1;
        const dn = new Float32Array(tauMax + 1);
        for (let tau = 1; tau <= tauMax; tau++) {
          if (tau < tauMin) { run += 0; dn[tau] = 1; continue; }
          run += d[tau];
          dn[tau] = run > 0 ? d[tau] * (tau - tauMin + 1) / run : 1;
        }
        for (let tau = tauMin + 1; tau < tauMax; tau++) {
          if (dn[tau] < 0.15) { while (tau + 1 < tauMax && dn[tau + 1] < dn[tau]) tau++; found = tau; break; }
        }
        if (found < 0) { f0[fr] = 0; continue; }
        const a = dn[found - 1], b = dn[found], c = dn[found + 1];
        const den = a - 2 * b + c;
        const shift = den !== 0 ? 0.5 * (a - c) / den : 0;
        f0[fr] = sr / (found + shift);
      }
      return { f0, hop };
    }

    // ---- TD-PSOLA: muda a altura da voz (ratio por trecho) mantendo duração e timbre.
    function psola(x, sr, f0Track, ratioAt) {
      const { f0, hop } = f0Track;
      const len = x.length;
      const f0At = (t) => { const i = Math.min(f0.length - 1, Math.max(0, Math.round(t / hop))); return f0[i] || 0; };
      // marcas de análise: uma por período nas partes com nota; a cada 5 ms nas outras
      const marks = [];
      let t = 0;
      while (t < len) {
        const f = f0At(t);
        if (f > 0) {
          const T = sr / f;
          // alinha a marca ao pico mais próximo
          let best = t, bv = -Infinity;
          for (let i = Math.max(0, Math.round(t - T / 4)); i < Math.min(len, Math.round(t + T / 4)); i++) if (x[i] > bv) { bv = x[i]; best = i; }
          marks.push({ t: best, T, voiced: true });
          t = best + T;
        } else {
          marks.push({ t: Math.round(t), T: sr * 0.005, voiced: false });
          t += sr * 0.005;
        }
      }
      const out = new Float32Array(len), norm = new Float32Array(len);
      let ts = 0, mi = 0;
      while (ts < len && marks.length) {
        while (mi + 1 < marks.length && Math.abs(marks[mi + 1].t - ts) <= Math.abs(marks[mi].t - ts)) mi++;
        const m = marks[mi];
        const T = m.T;
        const r = m.voiced ? ratioAt(ts) : 1;
        const half = Math.round(T);
        for (let i = -half; i <= half; i++) {
          const si = m.t + i, oi = Math.round(ts) + i;
          if (si < 0 || si >= len || oi < 0 || oi >= len) continue;
          const w = 0.5 + 0.5 * Math.cos(Math.PI * i / (half + 1));
          out[oi] += x[si] * w; norm[oi] += w;
        }
        ts += m.voiced ? T / r : T;
      }
      for (let i = 0; i < len; i++) if (norm[i] > 0.05) out[i] /= norm[i]; else out[i] = out[i];
      return out;
    }

    // Autotune: leva cada nota para a nota mais próxima da escala.
    function autotune(chs, sr, { keyPc = 0, minor = false, strength = 1, speed = 0.3, semis = 0, chromatic = false }) {
      const mono = new Float32Array(chs[0].length);
      for (const c of chs) for (let i = 0; i < mono.length; i++) mono[i] += c[i] / chs.length;
      const tr = yin(mono, sr);
      const scale = chromatic ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] : (minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11]);
      const ratios = new Float32Array(tr.f0.length);
      let smooth = 1;
      const alpha = 1 - Math.min(0.98, speed); // speed 0 = robótico (instantâneo), 1 = natural (lento)
      for (let i = 0; i < tr.f0.length; i++) {
        const f = tr.f0[i];
        let target = 1;
        if (f > 0) {
          const midi = 69 + 12 * Math.log2(f / 440) + semis;
          let best = Math.round(midi), bd = 99;
          for (let m = Math.floor(midi) - 2; m <= Math.ceil(midi) + 2; m++) {
            const pc = ((m - keyPc) % 12 + 12) % 12;
            if (scale.includes(pc) && Math.abs(m - midi) < bd) { bd = Math.abs(m - midi); best = m; }
          }
          const corrected = midi + (best - midi) * strength;
          target = Math.pow(2, (corrected - (midi - semis)) / 12);
        } else target = Math.pow(2, semis / 12);
        smooth = smooth + (target - smooth) * alpha;
        ratios[i] = smooth;
      }
      const ratioAt = (t) => ratios[Math.min(ratios.length - 1, Math.max(0, Math.round(t / tr.hop)))] || 1;
      return chs.map((c) => psola(c, sr, tr, ratioAt));
    }

    // Portão de ruído: abaixa o som quando é só chiado (entre as frases).
    function gate(chs, sr) {
      const win = Math.round(sr * 0.02);
      const n = chs[0].length, frames = Math.ceil(n / win);
      const rms = new Float32Array(frames);
      for (let f = 0; f < frames; f++) {
        let s = 0, c = 0;
        for (const ch of chs) for (let i = f * win; i < Math.min(n, (f + 1) * win); i++) { s += ch[i] * ch[i]; c++; }
        rms[f] = Math.sqrt(s / Math.max(1, c));
      }
      const sorted = Array.from(rms).sort((a, b) => a - b);
      const floor = sorted[Math.floor(sorted.length * 0.1)] || 0;
      const peak = sorted[Math.floor(sorted.length * 0.95)] || 1;
      const th = Math.max(floor * 2.5, peak * 0.04);
      let g = 0;
      const gains = new Float32Array(frames);
      for (let f = 0; f < frames; f++) {
        const open = rms[f] > th || (f + 1 < frames && rms[f + 1] > th) ? 1 : 0;
        g = open ? Math.min(1, g + 0.5) : Math.max(0.02, g * 0.82);
        gains[f] = g;
      }
      return chs.map((ch) => {
        const o = new Float32Array(n);
        for (let i = 0; i < n; i++) {
          const fp = i / win, f = Math.floor(fp), t = fp - f;
          const gg = (gains[f] || 0) * (1 - t) + (gains[f + 1] ?? gains[f] ?? 0) * t;
          o[i] = ch[i] * gg;
        }
        return o;
      });
    }

    function normalize(chs, peakDb = -1) {
      let pk = 0;
      for (const c of chs) for (let i = 0; i < c.length; i++) { const a = Math.abs(c[i]); if (a > pk) pk = a; }
      if (pk < 1e-6) return chs;
      const g = Math.pow(10, peakDb / 20) / pk;
      return chs.map((c) => { const o = new Float32Array(c.length); for (let i = 0; i < c.length; i++) o[i] = c[i] * g; return o; });
    }

    // Cortes de vocal: acha começos de sílabas/frases e devolve até "max" pedaços.
    function chops(chs, sr, max = 16) {
      const mono = new Float32Array(chs[0].length);
      for (const c of chs) for (let i = 0; i < mono.length; i++) mono[i] += c[i] / chs.length;
      const hop = Math.round(sr * 0.01);
      const frames = Math.floor(mono.length / hop);
      const e = new Float32Array(frames);
      for (let f = 0; f < frames; f++) { let s = 0; for (let i = 0; i < hop; i++) s += mono[f * hop + i] ** 2; e[f] = Math.log(1e-8 + s / hop); }
      const onsets = [];
      let last = -100;
      for (let f = 3; f < frames - 1; f++) {
        const d = e[f] - e[f - 3];
        if (d > 2.2 && e[f] > -11 && f - last > 18) { onsets.push({ f, s: d + e[f] * 0.1 }); last = f; }
      }
      // cada pedaço vai do começo da sílaba até a próxima sílaba (ou até o som cair), no máximo 0,8 s
      const all = onsets.slice().sort((a, b) => a.f - b.f);
      const cuts = all.map((o, i) => {
        const peakE = Math.max(...Array.from(e.subarray(o.f, Math.min(frames, o.f + 8))));
        let endF = Math.min(frames, o.f + 80, all[i + 1] ? all[i + 1].f - 1 : frames);
        for (let f = o.f + 12; f < endF; f++) if (e[f] < peakE - 3.5) { endF = f; break; }
        return { start: o.f * hop, end: endF * hop, s: o.s };
      }).filter((c) => c.end - c.start >= sr * 0.12);
      // os mais fortes primeiro, depois em ordem de tempo
      return cuts.sort((a, b) => b.s - a.s).slice(0, max).sort((a, b) => a.start - b.start).map(({ start, end }) => ({ start, end }));
    }

    // ---- Exportação
    function wav(chs, sr) {
      const n = chs[0].length, nc = chs.length;
      const buf = new ArrayBuffer(44 + n * nc * 2);
      const v = new DataView(buf);
      const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
      w(0, 'RIFF'); v.setUint32(4, 36 + n * nc * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
      v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, nc, true); v.setUint32(24, sr, true);
      v.setUint32(28, sr * nc * 2, true); v.setUint16(32, nc * 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * nc * 2, true);
      let o = 44;
      for (let i = 0; i < n; i++) for (let c = 0; c < nc; c++) { const s = Math.max(-1, Math.min(1, chs[c][i])); v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true); o += 2; }
      return buf;
    }

    function mp3(chs, sr, kbps = 256) {
      if (!self.lamejs) importScripts('https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js');
      const nc = Math.min(2, chs.length);
      const enc = new lamejs.Mp3Encoder(nc, sr, kbps);
      const toI = (f) => { const o = new Int16Array(f.length); for (let i = 0; i < f.length; i++) { const s = Math.max(-1, Math.min(1, f[i])); o[i] = s < 0 ? s * 0x8000 : s * 0x7fff; } return o; };
      const L = toI(chs[0]), R = nc > 1 ? toI(chs[1]) : null;
      const parts = [];
      const block = 1152;
      for (let i = 0; i < L.length; i += block) {
        const l = L.subarray(i, i + block);
        const d = R ? enc.encodeBuffer(l, R.subarray(i, i + block)) : enc.encodeBuffer(l);
        if (d.length) parts.push(new Uint8Array(d));
      }
      const end = enc.flush();
      if (end.length) parts.push(new Uint8Array(end));
      return parts;
    }

    return { wsola, resample, stretchPitch, yin, psola, autotune, gate, normalize, chops, wav, mp3 };
  }

  // ----- lado da página -----
  let worker = null, nextId = 1;
  const pending = new Map();
  function getWorker() {
    if (worker) return worker;
    const src = `const C = (${core.toString()})();
self.onmessage = (e) => {
  const { id, fn, args } = e.data;
  try {
    const r = C[fn](...args);
    const tr = [];
    const collect = (v) => { if (v && v.buffer instanceof ArrayBuffer) tr.push(v.buffer); else if (v instanceof ArrayBuffer) tr.push(v); else if (Array.isArray(v)) v.forEach(collect); };
    collect(r);
    self.postMessage({ id, ok: true, r }, tr);
  } catch (err) { self.postMessage({ id, ok: false, error: String(err && err.message || err) }); }
};`;
    worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    worker.onmessage = (e) => {
      const p = pending.get(e.data.id);
      if (!p) return;
      pending.delete(e.data.id);
      e.data.ok ? p.resolve(e.data.r) : p.reject(new Error(e.data.error));
    };
    return worker;
  }
  function call(fn, ...args) {
    const id = nextId++;
    return new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); getWorker().postMessage({ id, fn, args }); });
  }

  const chsOf = (buf) => Array.from({ length: buf.numberOfChannels }, (_, i) => new Float32Array(buf.getChannelData(i)));
  function toBuffer(chs, sr) {
    const ctx = DJ.engine.getCtx();
    const b = ctx.createBuffer(chs.length, chs[0].length, sr);
    chs.forEach((c, i) => b.copyToChannel(c, i));
    return b;
  }

  return {
    core,
    chsOf, toBuffer,
    async stretchPitch(buf, tempoRatio, semis) { return toBuffer(await call('stretchPitch', chsOf(buf), tempoRatio, semis), buf.sampleRate); },
    async autotune(buf, opts) { return toBuffer(await call('autotune', chsOf(buf), buf.sampleRate, opts), buf.sampleRate); },
    async gate(buf) { return toBuffer(await call('gate', chsOf(buf), buf.sampleRate), buf.sampleRate); },
    async normalize(buf, db) { return toBuffer(await call('normalize', chsOf(buf), db), buf.sampleRate); },
    async chops(buf, max) { return call('chops', chsOf(buf), buf.sampleRate, max); },
    async wav(buf) { return new Blob([await call('wav', chsOf(buf), buf.sampleRate)], { type: 'audio/wav' }); },
    async mp3(buf, kbps) { return new Blob(await call('mp3', chsOf(buf), buf.sampleRate, kbps), { type: 'audio/mpeg' }); },
    // Limpeza de voz completa: portão de ruído + filtro de graves + presença + compressor + volume.
    async cleanVoice(buf) {
      const gated = await this.gate(buf);
      const oc = new OfflineAudioContext(gated.numberOfChannels, gated.length, gated.sampleRate);
      const s = oc.createBufferSource(); s.buffer = gated;
      const hp = oc.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 90; hp.Q.value = 0.7;
      const mud = oc.createBiquadFilter(); mud.type = 'peaking'; mud.frequency.value = 300; mud.gain.value = -3; mud.Q.value = 1;
      const pres = oc.createBiquadFilter(); pres.type = 'peaking'; pres.frequency.value = 3500; pres.gain.value = 3; pres.Q.value = 0.8;
      const comp = oc.createDynamicsCompressor(); comp.threshold.value = -22; comp.ratio.value = 4; comp.attack.value = 0.005; comp.release.value = 0.15;
      s.connect(hp).connect(mud).connect(pres).connect(comp).connect(oc.destination);
      s.start();
      return this.normalize(await oc.startRendering(), -1.5);
    },
    // Recorta um pedaço de um AudioBuffer (em segundos).
    slice(buf, t0, t1) {
      const sr = buf.sampleRate, a = Math.max(0, Math.floor(t0 * sr)), b = Math.min(buf.length, Math.floor(t1 * sr));
      const ctx = DJ.engine.getCtx();
      const out = ctx.createBuffer(buf.numberOfChannels, Math.max(1, b - a), sr);
      for (let c = 0; c < buf.numberOfChannels; c++) out.copyToChannel(buf.getChannelData(c).subarray(a, b), c);
      return out;
    },
  };
})();
