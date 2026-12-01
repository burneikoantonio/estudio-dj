// Estúdio de remix — o "motor": projetos, faixas, clipes, seções (arranjo), reprodução e renderização.
// Tudo é medido em BATIDAS (beats) no BPM do projeto. Os áudios entram já no BPM do projeto.
window.DJ = window.DJ || {};

// ---------- Fontes de áudio (guardadas no banco local) ----------
DJ.sources = (() => {
  const mem = new Map();
  const toI16 = (f) => { const o = new Int16Array(f.length); for (let i = 0; i < f.length; i++) { const v = f[i] < -1 ? -1 : f[i] > 1 ? 1 : f[i]; o[i] = v * 32767; } return o; };
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  async function add(buffer, meta = {}) {
    const id = meta.id || uid();
    mem.set(id, buffer);
    const chs = [];
    for (let c = 0; c < buffer.numberOfChannels; c++) chs.push(toI16(buffer.getChannelData(c)));
    await DJ.db.put('sources', { id, name: meta.name || 'Áudio', kind: meta.kind || 'audio', sr: buffer.sampleRate, length: buffer.length, chs, createdAt: Date.now() });
    return id;
  }
  // ids especiais: "track:<id>" = música inteira da biblioteca; "stem:<id>:<parte>" = parte separada
  async function get(id) {
    if (mem.has(id)) return mem.get(id);
    if (id.startsWith('track:')) {
      const tr = DJ.library.byId(id.slice(6));
      return tr ? DJ.library.getBuffer(tr) : null;
    }
    if (id.startsWith('stem:')) {
      const [, trackId, part] = id.match(/^stem:(.*):(\w+)$/) || [];
      const st = await DJ.stems.load(trackId);
      return st ? st[part] : null;
    }
    const r = await DJ.db.get('sources', id);
    if (!r) return null;
    const ctx = DJ.engine.getCtx();
    const b = ctx.createBuffer(r.chs.length, r.length, r.sr);
    r.chs.forEach((i16, c) => { const f = new Float32Array(i16.length); for (let i = 0; i < i16.length; i++) f[i] = i16[i] / 32767; b.copyToChannel(f, c); });
    mem.set(id, b);
    return b;
  }
  const del = (id) => { mem.delete(id); return DJ.db.del('sources', id); };
  return { add, get, del, uid, mem };
})();

DJ.studio = (() => {
  const uid = () => DJ.sources.uid();
  const COLORS = { vocal: '#ff5d8f', beat: '#ffb703', inst: '#4cc9f0', song: '#a78bfa', fx: '#3ddc97', voice: '#ff8c42' };

  function newProject({ name = 'Novo projeto', bpm = 120, key = { pc: 0, minor: true }, styleId = null } = {}) {
    return { id: uid(), name, bpm, key, styleId, genre: styleId ? DJ.styles.S[styleId]?.name : null, sections: [], tracks: [], createdAt: Date.now(), updatedAt: Date.now() };
  }
  function addTrack(p, { name, kind = 'inst' } = {}) {
    const t = { id: uid(), name: name || 'Faixa', kind, color: COLORS[kind] || '#888', vol: 0.85, pan: 0, mute: false, solo: false, fx: { filter: 0, echo: 0, reverb: 0 }, clips: [] };
    p.tracks.push(t);
    return t;
  }
  const beatSec = (p) => 60 / p.bpm;
  function lengthBeats(p) {
    let m = 0;
    for (const t of p.tracks) for (const c of t.clips) m = Math.max(m, c.start + c.len);
    for (const s of p.sections) m = Math.max(m, s.end);
    return m;
  }
  function addClip(track, { src, start = 0, offset = 0, len, gain = 1, name }) {
    const c = { id: uid(), src, start, offset, len, gain, fadeIn: 0.005, fadeOut: 0.01, name };
    track.clips.push(c);
    return c;
  }

  // ---------- Operações de arranjo (valem para todas as faixas) ----------
  function splitAt(p, beat) {
    const bs = beatSec(p);
    for (const t of p.tracks) {
      const add = [];
      for (const c of t.clips) {
        if (beat > c.start + 1e-6 && beat < c.start + c.len - 1e-6) {
          const leftLen = beat - c.start;
          add.push({ ...c, id: uid(), start: beat, offset: c.offset + leftLen * bs, len: c.len - leftLen });
          c.len = leftLen;
        }
      }
      t.clips.push(...add);
    }
  }
  function splitClip(p, track, clip, beat) {
    if (!(beat > clip.start && beat < clip.start + clip.len)) return null;
    const leftLen = beat - clip.start;
    const right = { ...clip, id: uid(), start: beat, offset: clip.offset + leftLen * beatSec(p), len: clip.len - leftLen };
    clip.len = leftLen;
    track.clips.push(right);
    return right;
  }
  function shiftFrom(p, beat, d) {
    for (const t of p.tracks) for (const c of t.clips) if (c.start >= beat - 1e-6) c.start += d;
    for (const s of p.sections) { if (s.start >= beat - 1e-6) { s.start += d; s.end += d; } else if (s.end > beat) s.end += d; }
  }
  function clipsIn(p, a, b) {
    const out = [];
    for (const t of p.tracks) for (const c of t.clips) if (c.start >= a - 1e-6 && c.start + c.len <= b + 1e-6) out.push({ t, c });
    return out;
  }
  function deleteRange(p, a, b) {
    splitAt(p, a); splitAt(p, b);
    for (const { t, c } of clipsIn(p, a, b)) t.clips.splice(t.clips.indexOf(c), 1);
    p.sections = p.sections.filter((s) => !(s.start >= a - 1e-6 && s.end <= b + 1e-6));
    shiftFrom(p, b, -(b - a));
  }
  function duplicateRange(p, a, b, label) {
    splitAt(p, a); splitAt(p, b);
    const len = b - a;
    const copies = clipsIn(p, a, b).map(({ t, c }) => ({ t, c: { ...c, id: uid(), start: c.start + len } }));
    const secCopies = p.sections.filter((s) => s.start >= a - 1e-6 && s.end <= b + 1e-6).map((s) => ({ ...s, id: uid(), start: s.start + len, end: s.end + len, name: label || s.name }));
    shiftFrom(p, b, len);
    for (const { t, c } of copies) t.clips.push(c);
    p.sections.push(...secCopies);
    p.sections.sort((x, y) => x.start - y.start);
  }
  // Troca de lugar a seção i com a vizinha (dir = +1 para frente, -1 para trás).
  function moveSection(p, i, dir) {
    const secs = p.sections;
    const j = i + dir;
    if (j < 0 || j >= secs.length) return;
    const first = secs[Math.min(i, j)], second = secs[Math.max(i, j)];
    const a0 = first.start, mid = first.end, b1 = second.end;
    if (Math.abs(second.start - mid) > 1e-6) return;
    splitAt(p, a0); splitAt(p, mid); splitAt(p, b1);
    const lenA = mid - a0, lenB = b1 - mid;
    const inA = clipsIn(p, a0, mid), inB = clipsIn(p, mid, b1);
    for (const { c } of inA) c.start += lenB;
    for (const { c } of inB) c.start -= lenA;
    first.start += lenB; first.end += lenB;
    second.start -= lenA; second.end -= lenA;
    secs.sort((x, y) => x.start - y.start);
  }

  // ---------- Detecção automática das partes de uma música ----------
  // Divide em frases de 8 compassos e dá nomes pela energia (e pela presença de voz, se houver).
  function detectSections(analysis, beatsTotal, vocalEnergy) {
    const phraseBeats = 32;
    const E = analysis.energy; // energia por segundo (0..1)
    const bpm = analysis.bpm, bsec = 60 / bpm;
    const n = Math.max(1, Math.round(beatsTotal / phraseBeats));
    const phrases = [];
    for (let i = 0; i < n; i++) {
      const a = i * phraseBeats, b = Math.min(beatsTotal, (i + 1) * phraseBeats);
      if (b - a < 4) { if (phrases.length) phrases[phrases.length - 1].end = b; continue; }
      const t0 = analysis.firstBeat + a * bsec, t1 = analysis.firstBeat + b * bsec;
      let s = 0, k = 0, v = 0;
      for (let t = Math.floor(t0); t < Math.ceil(t1) && t < E.length; t++) { s += E[t]; k++; if (vocalEnergy) v += vocalEnergy[t] || 0; }
      phrases.push({ start: a, end: b, e: k ? s / k : 0, v: k ? v / k : 0 });
    }
    const maxE = Math.max(...phrases.map((p) => p.e), 1e-6), maxV = Math.max(...phrases.map((p) => p.v), 1e-6);
    const count = {};
    return phrases.map((ph, i) => {
      const e = ph.e / maxE, v = vocalEnergy ? ph.v / maxV : 0.5;
      let name;
      if (i === 0 && e < 0.75) name = 'Introdução';
      else if (i === phrases.length - 1 && e < 0.8) name = 'Final';
      else if (e >= 0.85) name = 'Refrão';
      else if (vocalEnergy && v < 0.25) name = e < 0.6 ? 'Pausa' : 'Instrumental';
      else if (e < 0.55) name = 'Ponte';
      else name = 'Verso';
      count[name] = (count[name] || 0) + 1;
      return { id: uid(), name: count[name] > 1 && !['Introdução', 'Final'].includes(name) ? `${name} ${count[name]}` : name, start: ph.start, end: ph.end };
    });
  }

  // Energia por segundo de um AudioBuffer (para saber onde tem voz).
  function energyPerSecond(buf) {
    const sr = buf.sampleRate, n = Math.ceil(buf.duration);
    const out = new Float32Array(n);
    const d = buf.getChannelData(0);
    for (let s = 0; s < n; s++) {
      let acc = 0, c = 0;
      for (let i = s * sr; i < Math.min(d.length, (s + 1) * sr); i += 16) { acc += d[i] * d[i]; c++; }
      out[s] = c ? Math.sqrt(acc / c) : 0;
    }
    return out;
  }

  // ---------- Gráfico de áudio (ao vivo e na renderização) ----------
  function makeImpulse(c, seconds = 2.2) {
    const len = Math.floor(c.sampleRate * seconds);
    const b = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
    return b;
  }
  function buildGraph(c, p, dest) {
    const master = c.createGain(); master.gain.value = 0.9;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -3; comp.knee.value = 3; comp.ratio.value = 12; comp.attack.value = 0.003; comp.release.value = 0.1;
    master.connect(comp).connect(dest);
    const rev = c.createConvolver(); rev.buffer = makeImpulse(c); rev.connect(master);
    const anySolo = p.tracks.some((t) => t.solo);
    const nodes = {};
    for (const t of p.tracks) {
      const input = c.createGain();
      const lp = c.createBiquadFilter(); lp.type = 'lowpass';
      const hp = c.createBiquadFilter(); hp.type = 'highpass';
      const f = t.fx?.filter || 0;
      lp.frequency.value = f < -0.02 ? 22000 * Math.pow(10, f * 2.3) : 22000;
      hp.frequency.value = f > 0.02 ? 15 * Math.pow(10, f * 2.6) : 10;
      const pan = c.createStereoPanner(); pan.pan.value = t.pan || 0;
      const g = c.createGain(); g.gain.value = (t.mute || (anySolo && !t.solo)) ? 0 : Math.pow(t.vol ?? 0.85, 1.6);
      input.connect(lp).connect(hp).connect(pan).connect(g).connect(master);
      if (t.fx?.echo > 0) {
        const send = c.createGain(); send.gain.value = t.fx.echo;
        const d = c.createDelay(3); d.delayTime.value = Math.min(2.9, beatSec(p) * 0.75);
        const fb = c.createGain(); fb.gain.value = 0.4;
        const tone = c.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 4000;
        g.connect(send).connect(d).connect(tone).connect(master); tone.connect(fb).connect(d);
      }
      if (t.fx?.reverb > 0) { const send = c.createGain(); send.gain.value = t.fx.reverb * 1.2; g.connect(send).connect(rev); }
      nodes[t.id] = { input, gain: g };
    }
    return { master, rev, nodes };
  }
  // Efeitos de um clipe só (para pôr filtro/eco/reverb apenas numa parte da música).
  function clipFx(c, p, graph, cl, from, to) {
    const fx = cl.fx;
    if (!fx || (!fx.filter && !fx.echo && !fx.reverb)) { from.connect(to); return; }
    let node = from;
    if (fx.filter) {
      const f = c.createBiquadFilter();
      f.type = fx.filter < 0 ? 'lowpass' : 'highpass';
      f.frequency.value = fx.filter < 0 ? 22000 * Math.pow(10, fx.filter * 2.3) : 15 * Math.pow(10, fx.filter * 2.6);
      f.Q.value = 1.5;
      node.connect(f); node = f;
    }
    node.connect(to);
    if (fx.echo) {
      const send = c.createGain(); send.gain.value = fx.echo;
      const d = c.createDelay(3); d.delayTime.value = Math.min(2.9, beatSec(p) * 0.75);
      const fb = c.createGain(); fb.gain.value = 0.45;
      node.connect(send).connect(d).connect(graph.master); d.connect(fb).connect(d);
    }
    if (fx.reverb) { const send = c.createGain(); send.gain.value = fx.reverb * 1.3; node.connect(send).connect(graph.rev); }
  }

  function scheduleClips(c, p, graph, whenCtx, fromBeat, buffers) {
    const nodes = graph.nodes;
    const bs = beatSec(p);
    const srcs = [];
    for (const t of p.tracks) {
      const node = nodes[t.id];
      for (const cl of t.clips) {
        const end = cl.start + cl.len;
        if (end <= fromBeat) continue;
        const buf = buffers.get(cl.src);
        if (!buf) continue;
        const skipBeats = Math.max(0, fromBeat - cl.start);
        const when = whenCtx + Math.max(0, cl.start - fromBeat) * bs;
        const off = cl.offset + skipBeats * bs;
        const dur = (cl.len - skipBeats) * bs;
        if (off >= buf.duration || dur <= 0) continue;
        const s = c.createBufferSource(); s.buffer = buf;
        const g = c.createGain(); const gv = cl.gain ?? 1;
        g.gain.setValueAtTime(skipBeats > 0 ? gv : 0, when);
        if (!skipBeats) g.gain.linearRampToValueAtTime(gv, when + (cl.fadeIn || 0.005));
        g.gain.setValueAtTime(gv, when + Math.max(0.01, dur - (cl.fadeOut || 0.01)));
        g.gain.linearRampToValueAtTime(0, when + dur);
        s.connect(g);
        clipFx(c, p, graph, cl, g, node.input);
        s.start(when, off, Math.min(dur + 0.01, buf.duration - off));
        srcs.push(s);
      }
    }
    return srcs;
  }

  async function loadBuffers(p) {
    const m = new Map();
    for (const t of p.tracks) for (const c of t.clips) if (!m.has(c.src)) m.set(c.src, await DJ.sources.get(c.src));
    return m;
  }

  // ---------- Tocador ----------
  const player = {
    playing: false, startBeat: 0, t0: 0, srcs: [], graph: null, loop: null, project: null, onEnd: null,
    async play(p, fromBeat = 0, loop = null) {
      this.stop();
      const c = DJ.engine.getCtx();
      const buffers = await loadBuffers(p);
      this.project = p;
      this.graph = buildGraph(c, p, c.destination);
      this.analyser = c.createAnalyser(); this.graph.master.connect(this.analyser);
      const when = c.currentTime + 0.05;
      this.srcs = scheduleClips(c, p, this.graph, when, fromBeat, buffers);
      this.startBeat = fromBeat; this.t0 = when; this.playing = true; this.loop = loop;
      const total = lengthBeats(p);
      clearInterval(this.timer);
      this.timer = setInterval(() => {
        const b = this.position();
        if (this.loop && b >= this.loop.end) this.play(p, this.loop.start, this.loop);
        else if (b >= total) { this.stop(); this.onEnd?.(); }
      }, 50);
    },
    stop() {
      clearInterval(this.timer);
      for (const s of this.srcs) { try { s.stop(); } catch (e) {} }
      this.srcs = [];
      if (this.graph) { try { this.graph.master.disconnect(); } catch (e) {} }
      if (this.playing) this.startBeat = this.position();
      this.playing = false;
    },
    position() {
      if (!this.playing || !this.project) return this.startBeat;
      const c = DJ.engine.getCtx();
      return this.startBeat + Math.max(0, c.currentTime - this.t0) / beatSec(this.project);
    },
    // atualiza volume/mute/solo sem parar
    refreshMix(p) {
      if (!this.graph) return;
      const anySolo = p.tracks.some((t) => t.solo);
      for (const t of p.tracks) { const n = this.graph.nodes[t.id]; if (n) n.gain.gain.setTargetAtTime((t.mute || (anySolo && !t.solo)) ? 0 : Math.pow(t.vol ?? 0.85, 1.6), DJ.engine.getCtx().currentTime, 0.02); }
    },
  };

  async function render(p, { fromBeat = 0, toBeat = null, sr = 44100 } = {}) {
    const end = toBeat ?? lengthBeats(p);
    const dur = (end - fromBeat) * beatSec(p) + 1.5;
    const c = new OfflineAudioContext(2, Math.ceil(dur * sr), sr);
    const g = buildGraph(c, p, c.destination);
    const buffers = await loadBuffers(p);
    scheduleClips(c, p, g, 0, fromBeat, buffers);
    return c.startRendering();
  }

  async function save(p) { p.updatedAt = Date.now(); await DJ.db.put('projects', JSON.parse(JSON.stringify(p))); }
  const list = () => DJ.db.all('projects');
  const load = (id) => DJ.db.get('projects', id);
  async function remove(p) {
    await DJ.db.del('projects', p.id);
  }

  return { newProject, addTrack, addClip, lengthBeats, beatSec, splitAt, splitClip, deleteRange, duplicateRange, moveSection, detectSections, energyPerSecond, player, render, save, list, load, remove, COLORS, loadBuffers };
})();
