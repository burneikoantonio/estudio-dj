// "Descobrir": busca uma música pelo nome, mede BPM e tom pela prévia de 30 s (iTunes/Apple)
// e recomenda músicas parecidas e que combinam para transição — inclusive das suas playlists do Spotify.
window.DJ = window.DJ || {};

DJ.discover = (() => {
  const { $, h, toast, keyInfo, keyCompat } = DJ.util;
  const norm = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/\b(feat|ft|part|participacao)\b.*$/, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
  let refs = [];            // músicas já analisadas
  let seed = null;          // música escolhida para recomendar
  let results = [];         // resultados da busca
  let job = null;           // análise de playlist em andamento
  const audio = new Audio();
  let lastItunes = 0;

  async function load() { refs = await DJ.db.all('refs'); }

  // O iTunes aceita poucas buscas por minuto: espaçamos as chamadas.
  async function itunes(term, limit = 8) {
    const wait = Math.max(0, lastItunes + 3100 - Date.now());
    if (wait) await new Promise((r) => setTimeout(r, wait));
    lastItunes = Date.now();
    const r = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=song&limit=${limit}&country=BR`);
    if (r.status === 403 || r.status === 429) throw new Error('O serviço de prévias pediu uma pausa. Tente de novo em 1 minuto.');
    const j = await r.json();
    return (j.results || []).filter((x) => x.previewUrl).map((x) => ({
      id: 'it:' + x.trackId, name: x.trackName, artist: x.artistName, genre: x.primaryGenreName, preview: x.previewUrl,
      art: x.artworkUrl100, durationMs: x.trackTimeMillis,
    }));
  }

  // Baixa a prévia, mede BPM/tom/energia e guarda.
  async function analyze(ref) {
    const cached = refs.find((r) => r.id === ref.id);
    if (cached?.bpm) return cached;
    const res = await fetch(ref.preview);
    const buf = await DJ.engine.getCtx().decodeAudioData(await res.arrayBuffer());
    const a = await DJ.analysis.analyze(buf);
    const energy = a.energy.length ? a.energy.reduce((s, v) => s + v, 0) / a.energy.length : 0.5;
    let rms = 0; const d = buf.getChannelData(0); for (let i = 0; i < d.length; i += 64) rms += d[i] * d[i]; rms = Math.sqrt(rms / (d.length / 64));
    const rec = { ...cached, ...ref, bpm: a.bpm, key: a.key, energy, loud: rms, analyzedAt: Date.now() };
    rec.localId = findLocalId(rec);
    await DJ.db.put('refs', rec);
    refs = refs.filter((r) => r.id !== rec.id).concat(rec);
    return rec;
  }
  function findLocalId(ref) {
    const tn = norm(ref.name), an = norm(ref.artist);
    const t = DJ.library.tracks.find((t) => { const w = norm(t.name); return (norm(t.title) === tn || w.includes(tn)) && (!an || w.includes(an) || norm(t.artist).includes(an)); });
    return t?.id || null;
  }

  // ---------- recomendações ----------
  function bpmDiff(a, b) { return Math.min(...[b, b * 2, b / 2].map((x) => Math.abs(x - a) / a)); }
  function score(seedR, r) {
    const bd = bpmDiff(seedR.bpm, r.bpm);
    const ka = keyInfo(seedR.key), kb = keyInfo(r.key);
    const kc = keyCompat(ka, kb);
    const sameGenre = seedR.genre && r.genre && seedR.genre === r.genre;
    const trans = Math.max(0, 1 - bd / 0.08) * 0.6 + (kc == null ? 0.2 : [0.4, 0.32, 0.12, 0][kc]);
    const similar = (sameGenre ? 0.35 : 0) + Math.max(0, 1 - bd / 0.15) * 0.3 + (1 - Math.min(1, Math.abs((seedR.energy || 0.5) - (r.energy || 0.5)) * 3)) * 0.2 + (ka && kb && ka.minor === kb.minor ? 0.15 : 0);
    const pct = Math.round(bd * 100);
    const why = [
      pct <= 1 ? 'mesmo BPM' : `BPM ${Math.round(r.bpm)} (${pct}% de diferença${Math.abs(r.bpm * 2 - seedR.bpm) / seedR.bpm < 0.08 || Math.abs(r.bpm / 2 - seedR.bpm) / seedR.bpm < 0.08 ? ', em tempo dobrado/metade' : ''})`,
      kb ? `tom ${kb.camelot} ${['= mesmo tom', '✓ combina', '~ arriscado', '✗ não combina'][kc] || ''}` : 'tom não detectado',
      sameGenre ? `mesmo gênero (${r.genre})` : null,
    ].filter(Boolean).join(' · ');
    return { trans, similar, why, kc, bd };
  }

  function candidates() {
    const out = [...refs.filter((r) => r.bpm)];
    // músicas da biblioteca (arquivos) também entram
    for (const t of DJ.library.tracks) {
      if (!t.analysis || out.some((r) => r.localId === t.id)) continue;
      out.push({ id: 'lib:' + t.id, name: t.title, artist: t.artist, bpm: t.analysis.bpm, key: t.analysis.key, energy: 0.5, localId: t.id, fromLibrary: true });
    }
    return out;
  }

  function recommend(s, n = 12) {
    const all = candidates().filter((r) => r.id !== s.id && !(norm(r.name) === norm(s.name) && norm(r.artist) === norm(s.artist)));
    const scored = all.map((r) => ({ r, ...score(s, r) }));
    return {
      transitions: scored.filter((x) => x.bd < 0.1).sort((a, b) => b.trans - a.trans).slice(0, n),
      similar: scored.sort((a, b) => b.similar - a.similar).slice(0, n),
    };
  }

  // Sequência (set): começa na música escolhida e vai pegando a próxima que melhor combina.
  function buildSet(s, len = 10) {
    const pool = candidates().filter((r) => r.id !== s.id);
    const set = [s];
    let cur = s;
    while (set.length < len && pool.length) {
      let best = null;
      for (const r of pool) { const sc = score(cur, r); const v = sc.trans + (r.energy >= cur.energy ? 0.05 : 0); if (!best || v > best.v) best = { r, v, why: sc.why }; }
      if (!best || best.v < 0.3) break;
      set.push({ ...best.r, why: best.why });
      pool.splice(pool.indexOf(best.r), 1);
      cur = best.r;
    }
    return set;
  }

  // ---------- playlists do Spotify ----------
  async function importPlaylist(pl, onProg) {
    const tracks = await DJ.spotify.playlistTracks(pl.id);
    let done = 0, found = 0;
    for (const t of tracks) {
      if (job?.cancel) break;
      const name = t.name, artist = t.artists?.[0]?.name || '';
      const spotifyArt = t.album?.images?.[0]?.url || null;
      const existing = refs.find((r) => r.spotifyId === t.id) || refs.find((r) => norm(r.name) === norm(name) && norm(r.artist) === norm(artist) && r.bpm);
      if (existing) {
        if (!existing.playlists?.includes(pl.name) || existing.spotifyArt !== spotifyArt) { existing.playlists = [...new Set([...(existing.playlists || []), pl.name])]; existing.spotifyId = t.id; existing.spotifyUri = t.uri; existing.spotifyArt = spotifyArt; await DJ.db.put("refs", existing); }
        if (existing.localId) DJ.library.setSpotifyArt(existing.localId, spotifyArt, t.uri);
        if (!existing.localId && existing.preview) await DJ.library.addPreview(existing);
        done++; found++; onProg(done, tracks.length, name); continue;
      }
      try {
        const res = await itunes(`${name} ${artist}`, 5);
        const live = /ao vivo|live/i.test(name);
        const pick = res.map((r) => {
          let s = 0;
          if (norm(r.name) === norm(name)) s += 3; else if (norm(r.name).includes(norm(name))) s += 1.5;
          if (norm(r.artist).includes(norm(artist)) || norm(artist).includes(norm(r.artist))) s += 2;
          if (!live && /ao vivo|live/i.test(r.name)) s -= 1;
          if (t.duration_ms && r.durationMs) s -= Math.min(2, Math.abs(t.duration_ms - r.durationMs) / 30000);
          return { r, s };
        }).sort((a, b) => b.s - a.s)[0];
        if (pick && pick.s >= 3) {
          const rec = await analyze({ ...pick.r, name, artist, spotifyId: t.id, spotifyUri: t.uri, spotifyArt, playlists: [pl.name] });
          if (!rec.localId) await DJ.library.addPreview(rec); else DJ.library.setSpotifyArt(rec.localId, spotifyArt, t.uri);
          found++;
        }
      } catch (e) {
        if (/pausa/.test(e.message)) { onProg(done, tracks.length, 'pausa de 60 s pedida pelo serviço...'); await new Promise((r) => setTimeout(r, 60000)); }
      }
      done++;
      onProg(done, tracks.length, name);
    }
    return { total: tracks.length, found };
  }

  // ---------- tela ----------
  function play(ref, btn) {
    if (!audio.paused && audio.dataset.id === ref.id) { audio.pause(); btn.textContent = '▶︎'; return; }
    audio.src = ref.preview; audio.dataset.id = ref.id; audio.play();
    document.querySelectorAll('.dc-play').forEach((b) => (b.textContent = '▶︎'));
    btn.textContent = '■';
  }
  audio.addEventListener('ended', () => document.querySelectorAll('.dc-play').forEach((b) => (b.textContent = '▶︎')));

  function refRow(r, extra) {
    const ki = keyInfo(r.key);
    const playBtn = r.preview ? h('button', { class: 'btn small dc-play', title: 'Ouvir a prévia de 30 s', onclick: (e) => play(r, e.currentTarget) }, '▶︎') : h('span', { class: 'muted small' }, '');
    const local = r.localId && DJ.library.byId(r.localId);
    return h('div', { class: 'dc-row' },
      r.art ? h('img', { src: r.art, alt: '', loading: 'lazy' }) : h('div', { class: 'dc-noart' }, ''),
      playBtn,
      h('div', { class: 'dc-name' }, h('b', {}, r.name), h('span', { class: 'muted small' }, `${r.artist || ''}${r.genre ? ' · ' + r.genre : ''}${r.playlists?.length ? ' · ' + r.playlists.join(', ') : ''}`), extra ? h('span', { class: 'small dc-why' }, extra) : null),
      h('div', { class: 'dc-meta' }, r.bpm ? h('b', {}, `${Math.round(r.bpm)} BPM`) : null, ki ? h('span', { class: 'key-chip', style: `--hue:${ki.num * 30}`, title: ki.namePt }, ki.camelot) : null),
      local ? h('span', { class: 'dc-local', title: 'Você tem o arquivo: dá para tocar e remixar' }, '✓ no PC') : h('span', { class: 'muted small', title: 'Para tocar inteira ou remixar, adicione o arquivo na Biblioteca' }, 'só prévia'),
      h('button', { class: 'btn small', onclick: () => choose(r), title: 'Recomendar músicas a partir desta' }, '↻ Partir desta'),
      local ? h('button', { class: 'btn small ghost', title: 'Carregar no deck A do modo DJ', onclick: () => { DJ.app.showView('mix'); DJ.ui.loadToDeck('A', local); } }, 'DJ') : null);
  }

  async function choose(r) {
    const box = $('#dc-seed');
    box.innerHTML = '';
    box.append(h('div', { class: 'muted' }, `Analisando "${r.name}" pela prévia de 30 s...`));
    try {
      seed = r.bpm ? r : await analyze(r);
      render();
      document.querySelector('#dc-seed').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) { box.innerHTML = ''; box.append(h('div', { class: 'muted' }, 'Não consegui analisar: ' + e.message)); }
  }

  function seedPanel() {
    if (!seed) return h('div', { id: 'dc-seed' });
    const ki = keyInfo(seed.key);
    const rec = recommend(seed);
    const styles = DJ.taste.recommendStyles({ bpm: seed.bpm, key: seed.key }, 3);
    const n = candidates().length - 1;
    return h('div', { id: 'dc-seed', class: 'panel dc-seed' },
      h('div', { class: 'dc-seed-head' },
        seed.art ? h('img', { src: seed.art.replace('100x100', '200x200'), alt: '' }) : null,
        h('div', {}, h('h2', {}, seed.name), h('div', { class: 'muted' }, `${seed.artist || ''}${seed.genre ? ' · ' + seed.genre : ''}`),
          h('div', { class: 'dc-facts' },
            h('span', {}, h('b', {}, `${Math.round(seed.bpm)} BPM`), ' ', h('span', { class: 'q', dataset: { learn: 'bpm' } }, '?')),
            ki ? h('span', {}, h('b', {}, `${ki.namePt} (${ki.camelot})`), ' ', h('span', { class: 'q', dataset: { learn: 'key' } }, '?')) : h('span', { class: 'muted' }, 'tom não detectado'),
            h('span', { class: 'muted small' }, 'medido pela prévia de 30 s — pode variar um pouco da música inteira')),
          h('div', { class: 'dc-styles' }, h('span', { class: 'muted small' }, 'Estilos de remix que encaixam: '), ...styles.map((s) => h('span', { class: 'tag', title: s.tech }, DJ.styles.S[s.id].name))))),
      n < 5 ? h('p', { class: 'dc-warn' }, `Só há ${Math.max(0, n)} outras músicas analisadas para comparar. Analise suas playlists do Spotify (abaixo) ou busque mais músicas para receber recomendações melhores.`) : null,
      h('div', { class: 'dc-cols' },
        h('div', {}, h('h3', {}, '⇄ Combinam para transição ', h('span', { class: 'q', dataset: { learn: 'transition' } }, '?')), h('p', { class: 'muted small' }, 'BPM perto (dá para sincronizar) e tom compatível (não desafina).'),
          ...(rec.transitions.length ? rec.transitions.map((x) => refRow(x.r, x.why)) : [h('div', { class: 'muted' }, 'Nenhuma ainda.')])),
        h('div', {}, h('h3', {}, '≈ Parecidas ', h('span', { class: 'q', dataset: { learn: 'similar' } }, '?')), h('p', { class: 'muted small' }, 'Mesmo gênero, velocidade e energia parecidas.'),
          ...(rec.similar.length ? rec.similar.map((x) => refRow(x.r, x.why)) : [h('div', { class: 'muted' }, 'Nenhuma ainda.')]))),
      h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: () => showSet() }, 'Montar uma sequência (set) a partir desta'), h('span', { class: 'q', dataset: { learn: 'setplan' } }, '?'),
        seed.localId ? h('button', { class: 'btn', onclick: () => DJ.app.openRemixFor(DJ.library.byId(seed.localId)) }, 'Remixar esta') : null));
  }

  function showSet() {
    const set = buildSet(seed, 10);
    const box = h('div', { class: 'dc-set' }, h('p', { class: 'muted' }, 'Ordem sugerida: cada música combina com a anterior (BPM e tom), e a energia tende a subir.'),
      ...set.map((r, i) => h('div', { class: 'dc-set-item' }, h('span', { class: 'dc-n' }, String(i + 1)), refRow(r, i ? r.why : 'começo'))));
    const missing = set.filter((r) => !r.localId).length;
    if (missing) box.append(h('p', { class: 'muted small' }, `${missing} música(s) desta sequência não estão no seu PC (só prévia). Para tocar o set no modo DJ, adicione os arquivos na Biblioteca.`));
    const ids = set.filter((r) => r.localId).map((r) => r.localId);
    if (ids.length) box.append(h('button', { class: 'btn primary', onclick: () => { DJ.automix.clearQueue(); ids.forEach((id) => DJ.automix.enqueue(id)); d.close(); DJ.app.showView('mix'); toast(`${ids.length} música(s) na fila do Auto DJ.`); } }, `Colocar as ${ids.length} que estão no PC na fila do Auto DJ`));
    if (DJ.spotify.connected) box.append(h('button', { class: 'btn', onclick: async () => {
      const uris = [];
      for (const r of set) { if (r.spotifyUri) uris.push(r.spotifyUri); else { try { const u = await DJ.spotify.searchUri({ title: r.name, artist: r.artist }); if (u) uris.push(u); } catch (e) { /* segue */ } } }
      try { const pl = await DJ.spotify.createPlaylist(`Set: ${seed.name} (Estúdio DJ)`, uris); toast(`Playlist "${pl.name}" criada no Spotify!`); } catch (e) { toast('Spotify: ' + e.message); }
    } }, 'Criar essa sequência como playlist no Spotify'));
    const d = DJ.app.modal('Sequência sugerida', box, { wide: true });
  }

  function playlistsPanel() {
    const box = h('div', { class: 'panel dc-pl' }, h('h3', {}, 'Analisar minhas playlists do Spotify ', h('span', { class: 'q', dataset: { learn: 'playlistscan' } }, '?')));
    if (!DJ.spotify.connected) {
      box.append(h('p', { class: 'muted' }, 'Conecte o Spotify na aba Biblioteca. Depois volte aqui para analisar suas playlists.'),
        h('button', { class: 'btn', onclick: () => DJ.app.showView('library') }, 'Ir para a Biblioteca'));
      return box;
    }
    const list = h('div', { class: 'dc-pl-list' });
    const status = h('div', { id: 'dc-job', class: 'small' }, job ? job.text : '');
    const draw = () => {
      list.innerHTML = '';
      for (const pl of DJ.spotify.playlists) {
        const n = refs.filter((r) => r.playlists?.includes(pl.name)).length;
        list.append(h('div', { class: 'dc-pl-item' }, h('b', {}, pl.name), h('span', { class: 'muted small' }, `${n} analisadas de ${pl.tracks?.total ?? pl.items?.total ?? '?'}`),
          h('button', { class: 'btn small', disabled: !!job, onclick: () => runImport(pl) }, n ? 'Atualizar' : 'Analisar')));
      }
      if (!DJ.spotify.playlists.length) list.append(h('div', { class: 'muted' }, 'Carregando playlists...'));
    };
    draw();
    if (!DJ.spotify.playlists.length) DJ.spotify.loadPlaylists().then(draw).catch((e) => list.replaceChildren(h('div', { class: 'muted' }, 'Spotify: ' + e.message)));
    box.append(h('p', { class: 'muted small' }, 'O app lê o nome de cada música, acha a prévia de 30 s no iTunes e mede BPM e tom. Leva cerca de 3 segundos por música (limite do serviço). Só precisa fazer uma vez por playlist.'), status,
      job ? h('button', { class: 'btn small', onclick: () => { job.cancel = true; } }, 'Parar') : null, list);
    return box;
  }

  async function runImport(pl) {
    job = { text: `Começando "${pl.name}"...`, cancel: false };
    render();
    try {
      const r = await importPlaylist(pl, (i, n, name) => { job.text = `"${pl.name}": ${i} de ${n} — ${name}`; const s = $('#dc-job'); if (s) s.textContent = job.text; });
      toast(`"${pl.name}": ${r.found} de ${r.total} músicas analisadas.`, 6000);
    } catch (e) { toast('Erro: ' + e.message, 6000); }
    job = null;
    render();
  }

  async function search(q) {
    const box = $('#dc-results');
    box.innerHTML = ''; box.append(h('div', { class: 'muted' }, 'Buscando...'));
    try {
      results = await itunes(q, 10);
      box.innerHTML = '';
      if (!results.length) box.append(h('div', { class: 'muted' }, 'Nada encontrado. Tente nome da música + artista.'));
      results.forEach((r) => { const c = refs.find((x) => x.id === r.id); box.append(refRow(c || r)); });
    } catch (e) { box.innerHTML = ''; box.append(h('div', { class: 'muted' }, 'Erro na busca: ' + e.message)); }
  }

  async function render() {
    await load();
    const root = $('#view-discover');
    root.innerHTML = '';
    const input = h('input', { type: 'search', placeholder: 'Nome da música e artista (ex.: Tá Escrito Revelação)', class: 'dc-input' });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && input.value.trim()) search(input.value.trim()); });
    root.append(
      h('div', { class: 'panel dc-top' },
        h('h2', {}, 'Descobrir'),
        h('p', { class: 'muted' }, 'Digite o nome de uma música. O app ouve a prévia de 30 s, mede o BPM e o tom e recomenda músicas parecidas e que combinam para transição, usando as suas playlists analisadas e a sua Biblioteca.'),
        h('div', { class: 'row' }, input, h('button', { class: 'btn primary', onclick: () => input.value.trim() && search(input.value.trim()) }, 'Buscar'),
          h('span', { class: 'muted small' }, `${refs.filter((r) => r.bpm).length} músicas já analisadas`)),
        h('div', { id: 'dc-results', class: 'dc-results' })),
      seedPanel(),
      playlistsPanel());
    if (results.length) { const box = $('#dc-results'); results.forEach((r) => box.append(refRow(refs.find((x) => x.id === r.id) || r))); }
    input.focus();
  }

  function hide() { audio.pause(); }

  return { render, show: render, hide, itunes, analyze, recommend, buildSet, load, importPlaylist, get refs() { return refs; } };
})();
