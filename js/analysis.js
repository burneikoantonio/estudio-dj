// Análise de áudio: forma de onda, BPM, grade de batidas e tom.
// Roda num Web Worker (em segundo plano) para não travar a tela.
window.DJ = window.DJ || {};

DJ.analysis = (() => {
  function workerMain() {
    const PEAKS_PER_SEC = 150;

    self.onmessage = (e) => {
      const { id, mono, sr } = e.data;
      try {
        const peaks = computePeaks(mono, sr);
        const { x, dsr } = downsample(mono, sr, 11025);
        const tempo = detectTempo(x, dsr);
        const key = detectKey(x, dsr);
        const energy = computeEnergy(peaks);
        self.postMessage({ id, ok: true, peaks, peaksPerSec: PEAKS_PER_SEC, ...tempo, key, energy },
          [peaks.amp.buffer, peaks.low.buffer, energy.buffer]);
      } catch (err) {
        self.postMessage({ id, ok: false, error: String(err && err.message || err) });
      }
    };

    // Picos para desenhar a forma de onda, com quanto de grave há em cada pedaço (para colorir).
    function computePeaks(x, sr) {
      const per = sr / PEAKS_PER_SEC;
      const n = Math.ceil(x.length / per);
      const amp = new Float32Array(n);
      const low = new Float32Array(n);
      const a = Math.exp(-2 * Math.PI * 180 / sr);
      let lp = 0;
      for (let b = 0; b < n; b++) {
        const s0 = Math.floor(b * per), s1 = Math.min(x.length, Math.floor((b + 1) * per));
        let mx = 0, le = 0, he = 0;
        for (let i = s0; i < s1; i++) {
          const v = x[i];
          lp = lp * a + v * (1 - a);
          const av = v < 0 ? -v : v;
          if (av > mx) mx = av;
          le += lp * lp;
          const hv = v - lp;
          he += hv * hv;
        }
        amp[b] = mx;
        low[b] = le + he > 0 ? le / (le + he) : 0;
      }
      return { amp, low };
    }

    // Energia por segundo (0..1) — usada para achar começo/fim "de verdade" da música.
    function computeEnergy(peaks) {
      const n = Math.ceil(peaks.amp.length / PEAKS_PER_SEC);
      const out = new Float32Array(n);
      let max = 1e-9;
      for (let s = 0; s < n; s++) {
        let sum = 0, c = 0;
        for (let i = s * PEAKS_PER_SEC; i < Math.min(peaks.amp.length, (s + 1) * PEAKS_PER_SEC); i++) { sum += peaks.amp[i]; c++; }
        out[s] = c ? sum / c : 0;
        if (out[s] > max) max = out[s];
      }
      for (let s = 0; s < n; s++) out[s] /= max;
      return out;
    }

    function downsample(x, sr, target) {
      const f = Math.max(1, Math.round(sr / target));
      const n = Math.floor(x.length / f);
      const y = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        let s = 0;
        for (let j = 0; j < f; j++) s += x[i * f + j];
        y[i] = s / f;
      }
      return { x: y, dsr: sr / f };
    }

    function onsetEnvelope(x, sr) {
      const fps = 200;
      const hop = Math.round(sr / fps);
      const win = hop * 2;
      const n = Math.floor((x.length - win) / hop);
      if (n < 10) return { env: new Float32Array(0), lowEnv: new Float32Array(0), fps: sr / hop };
      const a = Math.exp(-2 * Math.PI * 150 / sr);
      const lpSig = new Float32Array(x.length);
      let lp = 0;
      for (let i = 0; i < x.length; i++) { lp = lp * a + x[i] * (1 - a); lpSig[i] = lp; }
      const eF = new Float32Array(n), eL = new Float32Array(n);
      for (let f = 0; f < n; f++) {
        let sf = 0, sl = 0;
        const o = f * hop;
        for (let i = 0; i < win; i++) { const v = x[o + i]; sf += v * v; const l = lpSig[o + i]; sl += l * l; }
        eF[f] = Math.log(1 + 1000 * sf / win);
        eL[f] = Math.log(1 + 1000 * sl / win);
      }
      const env = new Float32Array(n), lowEnv = new Float32Array(n);
      for (let f = 1; f < n; f++) {
        const df = Math.max(0, eF[f] - eF[f - 1]);
        const dl = Math.max(0, eL[f] - eL[f - 1]);
        env[f] = df + 1.5 * dl;
        lowEnv[f] = dl;
      }
      // remove a média local para destacar só os "ataques"
      const w = Math.round(sr / hop * 0.4);
      const out = new Float32Array(n);
      let acc = 0;
      for (let f = 0; f < n; f++) {
        acc += env[f];
        if (f >= w) acc -= env[f - w];
        const mean = acc / Math.min(f + 1, w);
        out[f] = Math.max(0, env[f] - mean);
      }
      return { env: out, lowEnv, fps: sr / hop };
    }

    function interp(arr, pos) {
      const i = Math.floor(pos);
      if (i < 0 || i + 1 >= arr.length) return 0;
      const fr = pos - i;
      return arr[i] * (1 - fr) + arr[i + 1] * fr;
    }

    function detectTempo(x, sr) {
      const { env, lowEnv, fps } = onsetEnvelope(x, sr);
      const N = env.length;
      if (N < fps * 4) return { bpm: 120, firstBeat: 0, bpmConfidence: 0 };

      // 1) Autocorrelação: quais distâncias entre ataques se repetem mais?
      const maxLag = Math.ceil(fps * 60 / 60 * 4) + 2;
      const ac = new Float32Array(maxLag + 1);
      for (let L = 1; L <= maxLag; L++) {
        let s = 0;
        for (let i = 0; i + L < N; i++) s += env[i] * env[i + L];
        ac[L] = s / (N - L);
      }
      let best = 120, bestScore = -1;
      for (let bpm = 70; bpm <= 180; bpm += 0.25) {
        const L = fps * 60 / bpm;
        let s = 0;
        for (let k = 1; k <= 4; k++) s += interp(ac, L * k) / Math.sqrt(k);
        const prior = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 122) / 0.55, 2));
        s *= 0.6 + 0.4 * prior;
        if (s > bestScore) { bestScore = s; best = bpm; }
      }

      // 2) Refino: testa BPMs bem próximos e todas as fases, ao longo da música inteira.
      let fine = best, finePhase = 0, fineScore = -1;
      const scan = (from, to, step) => {
        for (let bpm = from; bpm <= to; bpm += step) {
          const P = fps * 60 / bpm;
          const beats = Math.floor((N - 1) / P);
          for (let ph = 0; ph < P; ph += 1) {
            let s = 0;
            for (let k = 0; k < beats; k++) s += interp(env, ph + k * P);
            s /= beats;
            if (s > fineScore) { fineScore = s; fine = bpm; finePhase = ph; }
          }
        }
      };
      scan(best - 1.5, best + 1.5, 0.05);
      const c = fine;
      fineScore = -1;
      scan(c - 0.06, c + 0.06, 0.01);

      let bpm = Math.round(fine * 100) / 100;
      if (Math.abs(bpm - Math.round(bpm)) < 0.08) bpm = Math.round(bpm);

      // 3) Qual das 4 batidas é o "1" do compasso? A que tem mais bumbo.
      const P = fps * 60 / bpm;
      const scores = [];
      for (let off = 0; off < 4; off++) {
        let s = 0;
        for (let k = off; ; k += 4) {
          const pos = finePhase + k * P;
          if (pos >= N) break;
          s += interp(lowEnv, pos) + interp(lowEnv, pos + 1);
        }
        scores.push(s);
      }
      const maxS = Math.max(...scores);
      let bestOff = scores.indexOf(maxS);
      // Empate (bumbo em todas as batidas): o "1" costuma ser a primeira batida forte da música.
      const second = [...scores].sort((a, b) => b - a)[1];
      if (maxS < second * 1.25) {
        let emax = 0;
        for (let i = 0; i < N; i++) if (env[i] > emax) emax = env[i];
        let first = 0;
        while (first < N && env[first] < emax * 0.3) first++;
        const k = Math.round((first - finePhase) / P);
        bestOff = ((k % 4) + 4) % 4;
      }
      const beatSec = 60 / bpm;
      let firstBeat = (finePhase / fps) + bestOff * beatSec;
      while (firstBeat - 4 * beatSec >= 0) firstBeat -= 4 * beatSec;

      // média de ataques para comparação de confiança
      let mean = 0;
      for (let i = 0; i < N; i++) mean += env[i];
      mean /= N;
      const bpmConfidence = Math.max(0, Math.min(1, (fineScore / (mean + 1e-9) - 1) / 3));
      return { bpm, firstBeat, bpmConfidence };
    }

    // Detecção de tom: mede a energia de cada nota (Dó, Dó#, Ré...) e compara com
    // perfis de escalas maiores e menores (Krumhansl-Schmuckler).
    function detectKey(x, sr) {
      const N = 8192;
      if (x.length < N * 4) return null;
      const frames = Math.min(140, Math.floor(x.length / N));
      const step = Math.floor((x.length - N) / frames);
      const hann = new Float32Array(N);
      for (let i = 0; i < N; i++) hann[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1));
      const chroma = new Float64Array(12);
      const notes = [];
      for (let m = 40; m <= 83; m++) {
        const f = 440 * Math.pow(2, (m - 69) / 12);
        if (f < sr / 2 - 50) notes.push({ pc: m % 12, coeff: 2 * Math.cos(2 * Math.PI * f / sr) });
      }
      const buf = new Float32Array(N);
      for (let fr = 0; fr < frames; fr++) {
        const o = fr * step;
        let energy = 0;
        for (let i = 0; i < N; i++) { buf[i] = x[o + i] * hann[i]; energy += buf[i] * buf[i]; }
        if (energy < 1e-4) continue;
        const frameChroma = new Float64Array(12);
        for (const nt of notes) {
          let s1 = 0, s2 = 0;
          const c = nt.coeff;
          for (let i = 0; i < N; i++) { const s0 = buf[i] + c * s1 - s2; s2 = s1; s1 = s0; }
          const p = s1 * s1 + s2 * s2 - c * s1 * s2;
          frameChroma[nt.pc] += Math.sqrt(Math.max(0, p));
        }
        let mx = 0;
        for (let k = 0; k < 12; k++) mx = Math.max(mx, frameChroma[k]);
        if (mx > 0) for (let k = 0; k < 12; k++) chroma[k] += frameChroma[k] / mx;
      }
      const major = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
      const minor = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
      const corr = (prof, rot) => {
        let ma = 0, mb = 0;
        for (let i = 0; i < 12; i++) { ma += prof[i]; mb += chroma[i]; }
        ma /= 12; mb /= 12;
        let num = 0, da = 0, db = 0;
        for (let i = 0; i < 12; i++) {
          const a = prof[i] - ma, b = chroma[(i + rot) % 12] - mb;
          num += a * b; da += a * a; db += b * b;
        }
        return num / Math.sqrt(da * db + 1e-12);
      };
      let best = null;
      for (let r = 0; r < 12; r++) {
        const cM = corr(major, r), cm = corr(minor, r);
        if (!best || cM > best.score) best = { pc: r, minor: false, score: cM };
        if (cm > best.score) best = { pc: r, minor: true, score: cm };
      }
      return best && best.score > 0.2 ? { pc: best.pc, minor: best.minor, confidence: best.score } : null;
    }
  }

  let worker = null;
  let nextId = 1;
  const pending = new Map();

  function getWorker() {
    if (worker) return worker;
    const src = `(${workerMain.toString()})();`;
    const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
    worker = new Worker(url);
    worker.onmessage = (e) => {
      const p = pending.get(e.data.id);
      if (!p) return;
      pending.delete(e.data.id);
      if (e.data.ok) p.resolve(e.data); else p.reject(new Error(e.data.error));
    };
    return worker;
  }

  function toMono(buffer) {
    const n = buffer.length;
    const mono = new Float32Array(n);
    const chs = buffer.numberOfChannels;
    for (let c = 0; c < chs; c++) {
      const d = buffer.getChannelData(c);
      for (let i = 0; i < n; i++) mono[i] += d[i] / chs;
    }
    return mono;
  }

  function analyze(buffer) {
    const mono = toMono(buffer);
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      getWorker().postMessage({ id, mono, sr: buffer.sampleRate }, [mono.buffer]);
    });
  }

  return { analyze };
})();
