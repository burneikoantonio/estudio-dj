// Biblioteca de músicas: guarda os arquivos e as análises no próprio navegador
// (IndexedDB), para você não precisar importar de novo.
window.DJ = window.DJ || {};

DJ.library = (() => {
  const { parseName, keyInfo, keyCompat } = DJ.util;
  const AUDIO_EXT = /\.(mp3|wav|ogg|oga|flac|m4a|aac|opus|webm)$/i;
  let db = null;
  let tracks = [];
  const listeners = new Set();
  const bufferCache = new Map(); // id -> AudioBuffer (as últimas abertas)
  let dirHandle = null;
  let folderNeedsPermission = false;

  const emit = () => listeners.forEach((fn) => fn());
  const on = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

  const tx = (...a) => DJ.db.tx(...a);
  const putTrack = (tr) => tx('tracks', 'readwrite', (s) => s.put(stripRuntime(tr)));
  const delTrack = (id) => tx('tracks', 'readwrite', (s) => s.delete(id));
  const getMeta = (k) => tx('meta', 'readonly', (s) => s.get(k));
  const setMeta = (k, v) => tx('meta', 'readwrite', (s) => s.put(v, k));

  function stripRuntime(tr) {
    const { analyzing, error, ...rest } = tr;
    return rest;
  }

  async function init() {
    db = await DJ.db.open();
    tracks = (await tx('tracks', 'readonly', (s) => s.getAll())) || [];
    tracks.sort((a, b) => (a.addedAt || 0) - (b.addedAt || 0));
    dirHandle = await getMeta('dirHandle').catch(() => null);
    if (dirHandle) {
      const perm = await dirHandle.queryPermission?.({ mode: 'read' });
      folderNeedsPermission = perm !== 'granted';
    }
    emit();
  }

  function makeRecord(name, extra) {
    const { artist, title } = parseName(name);
    return { id: `${name}|${extra.size || 0}`, name, artist, title, addedAt: Date.now(), plays: 0, ...extra };
  }

  async function addFiles(fileList) {
    let added = 0;
    for (const f of Array.from(fileList)) {
      if (!AUDIO_EXT.test(f.name) && !(f.type || '').startsWith('audio/')) continue;
      const rec = makeRecord(f.name, { size: f.size, source: 'blob', blob: f });
      if (tracks.some((t) => t.id === rec.id)) continue;
      tracks.push(rec);
      await putTrack(rec);
      added++;
    }
    emit();
    return added;
  }

  async function scanDir(handle, path = '') {
    const out = [];
    for await (const entry of handle.values()) {
      if (entry.kind === 'file' && AUDIO_EXT.test(entry.name)) out.push({ handle: entry, path: path + entry.name });
      else if (entry.kind === 'directory') out.push(...await scanDir(entry, path + entry.name + '/'));
    }
    return out;
  }

  async function openFolder() {
    if (!window.showDirectoryPicker) throw new Error('Seu navegador não abre pastas. Use o Edge ou o Chrome no Windows.');
    dirHandle = await window.showDirectoryPicker({ id: 'musicas', mode: 'read' });
    await setMeta('dirHandle', dirHandle);
    folderNeedsPermission = false;
    return rescanFolder();
  }

  async function reconnectFolder() {
    if (!dirHandle) return 0;
    const perm = await dirHandle.requestPermission({ mode: 'read' });
    folderNeedsPermission = perm !== 'granted';
    if (folderNeedsPermission) return 0;
    return rescanFolder();
  }

  async function rescanFolder() {
    const files = await scanDir(dirHandle);
    let added = 0;
    for (const { handle, path } of files) {
      const file = await handle.getFile();
      const rec = makeRecord(handle.name, { size: file.size, source: 'folder', handle, path });
      const existing = tracks.find((t) => t.id === rec.id);
      if (existing) { if (existing.source === 'folder') existing.handle = handle; continue; }
      tracks.push(rec);
      await putTrack(rec);
      added++;
    }
    emit();
    return added;
  }

  async function addDemoTracks() {
    const demos = [
      { name: 'Estúdio DJ - Demo Noite (124 BPM)', params: { bpm: 124, root: 57, minor: true, seed: 3, style: 'house' } },
      { name: 'Estúdio DJ - Demo Praia (126 BPM)', params: { bpm: 126, root: 60, minor: false, seed: 7, style: 'house' } },
      { name: 'Estúdio DJ - Demo Quebrada (120 BPM)', params: { bpm: 120, root: 64, minor: true, seed: 11, style: 'breaks' } },
      { name: 'Estúdio DJ - Demo Sol (128 BPM)', params: { bpm: 128, root: 55, minor: false, seed: 5, style: 'house' } },
    ];
    for (const d of demos) {
      const rec = makeRecord(d.name, { size: d.params.bpm, source: 'demo', demo: d.params });
      if (tracks.some((t) => t.id === rec.id)) continue;
      tracks.push(rec);
      await putTrack(rec);
    }
    emit();
  }

  // Música das suas playlists sem arquivo: usa a prévia de 30 s (iTunes). Só para usar dentro do app.
  async function addPreview(ref) {
    const id = 'pv:' + ref.id;
    let rec = tracks.find((t) => t.id === id);
    if (!rec) {
      rec = { id, name: `${ref.artist} - ${ref.name}`, title: ref.name, artist: ref.artist, source: 'preview', preview: ref.preview,
        art: ref.art ? ref.art.replace('100x100bb', '600x600bb') : null, genre: ref.genre, durationMs: ref.durationMs || null, addedAt: Date.now(), plays: 0 };
      tracks.push(rec);
    }
    if (ref.playlists) rec.playlists = [...new Set([...(rec.playlists || []), ...ref.playlists])];
    if (ref.spotifyUri) rec.spotify = { uri: ref.spotifyUri };
    if (ref.spotifyArt && rec.spotifyArt !== ref.spotifyArt) { rec.spotifyArt = ref.spotifyArt; rec.coverChecked = false; delete rec.cover; }
    await putTrack(rec);
    emit();
    return rec;
  }
  // Capa oficial do Spotify (a mesma da sua playlist) para qualquer música do app.
  async function setSpotifyArt(id, art, uri) {
    const rec = tracks.find((t) => t.id === id);
    if (!rec || !art) return;
    if (uri) rec.spotify = { ...(rec.spotify || {}), uri };
    if (rec.spotifyArt === art) return;
    rec.spotifyArt = art; rec.coverChecked = false; delete rec.cover;
    await putTrack(rec);
    emit();
  }
  // Música inteira do Jamendo (grátis, Creative Commons): toca direto do servidor deles.
  async function addJamendo(t) {
    let rec = tracks.find((x) => x.id === t.id);
    if (!rec) {
      rec = { id: t.id, name: `${t.artist} - ${t.name}`, title: t.name, artist: t.artist, source: 'jamendo', audioUrl: t.audio, art: t.art,
        genre: t.genres?.[0], license: t.license, noDerivs: !!t.noDerivs, nonCommercial: !!t.nonCommercial, shareurl: t.shareurl, addedAt: Date.now(), plays: 0 };
      tracks.push(rec);
      await putTrack(rec);
      emit();
    }
    return rec;
  }
  // Pode virar remix? Não quando a licença do artista proíbe obras derivadas ("ND").
  const canRemix = (idOrTrack) => { const t = typeof idOrTrack === 'string' ? tracks.find((x) => x.id === idOrTrack) : idOrTrack; return !(t?.source === 'jamendo' && t.noDerivs); };
  const isPreview = (idOrTrack) => { const t = typeof idOrTrack === 'string' ? tracks.find((x) => x.id === idOrTrack) : idOrTrack; return t?.source === 'preview'; };

  async function getBuffer(tr) {
    if (bufferCache.has(tr.id)) return bufferCache.get(tr.id);
    let buffer;
    if (tr.source === 'demo') buffer = await DJ.synth.demoTrack(tr.demo);
    else if (tr.source === 'preview' || tr.source === 'jamendo') {
      const r = await fetch(tr.source === 'jamendo' ? tr.audioUrl : tr.preview);
      if (!r.ok) throw new Error('Não consegui baixar a prévia dessa música agora.');
      buffer = await DJ.engine.decode(await r.arrayBuffer());
    } else {
      let file = tr.blob;
      if (tr.source === 'folder') {
        if (folderNeedsPermission) throw new Error('Clique em "Reconectar pasta" na Biblioteca para liberar o acesso.');
        file = await tr.handle.getFile();
      }
      buffer = await DJ.engine.decode(await file.arrayBuffer());
    }
    bufferCache.set(tr.id, buffer);
    if (bufferCache.size > 6) bufferCache.delete(bufferCache.keys().next().value);
    return buffer;
  }

  async function analyzeTrack(tr, buffer) {
    if (tr.analysis && tr.analysis.v === 4) return tr.analysis;
    tr.analyzing = true; emit();
    try {
      buffer = buffer || await getBuffer(tr);
      const r = await DJ.analysis.analyze(buffer);
      tr.analysis = { v: 4, bpm: r.bpm, firstBeat: r.firstBeat, bpmConfidence: r.bpmConfidence, key: r.key,
        peaks: r.peaks, peaksPerSec: r.peaksPerSec, energy: r.energy, duration: buffer.duration };
      tr.error = null;
      await putTrack(tr);
      return tr.analysis;
    } catch (e) {
      tr.error = e.message;
      throw e;
    } finally {
      tr.analyzing = false; emit();
    }
  }

  // Prepara uma música para tocar num deck (abre + analisa).
  async function prepare(tr) {
    const buffer = await getBuffer(tr);
    await analyzeTrack(tr, buffer);
    return { id: tr.id, title: tr.title, artist: tr.artist, buffer, analysis: tr.analysis, hotCues: tr.hotCues, rec: tr };
  }

  async function analyzeAll(onProgress) {
    const todo = tracks.filter((t) => !t.analysis || t.analysis.v !== 4);
    let i = 0;
    for (const t of todo) {
      onProgress?.(++i, todo.length, t);
      try { await analyzeTrack(t); bufferCache.delete(t.id); } catch (e) { /* segue para a próxima */ }
    }
  }

  async function save(tr) { await putTrack(tr); emit(); }
  async function remove(tr) { tracks = tracks.filter((t) => t !== tr); bufferCache.delete(tr.id); await delTrack(tr.id); emit(); }

  // Quanto uma música combina com a que está tocando (0..100).
  function match(tr, ref) {
    if (!tr.analysis || !ref || !ref.bpm) return null;
    const refBpm = ref.effBpm || ref.bpm;
    const cands = [tr.analysis.bpm, tr.analysis.bpm * 2, tr.analysis.bpm / 2];
    const diff = Math.min(...cands.map((b) => Math.abs(b - refBpm) / refBpm));
    const bpmScore = Math.max(0, 1 - diff / 0.08);
    const ka = keyInfo(tr.analysis.key), kb = ref.keyInfo;
    const kc = keyCompat(ka, kb);
    const keyScore = kc == null ? 0.5 : [1, 0.8, 0.4, 0][kc];
    return { score: Math.round(100 * (0.6 * bpmScore + 0.4 * keyScore)), bpmDiff: diff, keyCompat: kc };
  }

  function suggest(ref, excludeIds = []) {
    return tracks
      .filter((t) => t.analysis && !excludeIds.includes(t.id))
      .map((t) => ({ t, m: match(t, ref) }))
      .filter((x) => x.m)
      .sort((a, b) => b.m.score - a.m.score || (a.t.plays || 0) - (b.t.plays || 0));
  }

  return {
    init, on, addFiles, addPreview, addJamendo, canRemix, setSpotifyArt, isPreview, openFolder, reconnectFolder, addDemoTracks, prepare, getBuffer, analyzeAll, analyzeTrack, save, remove, match, suggest,
    get tracks() { return tracks; },
    get hasFolder() { return !!dirHandle; },
    get folderNeedsPermission() { return folderNeedsPermission; },
    canOpenFolder: () => !!window.showDirectoryPicker,
    byId: (id) => tracks.find((t) => t.id === id),
  };
})();
