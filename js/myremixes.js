// "Meus remixes": suas músicas prontas, separadas em seções por gênero (ex.: Piseiro, Trap, Mashups),
// tocador do app, curtir/descartar, pasta do Spotify e playlists.
window.DJ = window.DJ || {};

DJ.myremixes = (() => {
  const { $, h, toast, fmtTime } = DJ.util;
  let items = [];
  let custom = [];
  const audio = new Audio();
  let queue = [], qi = -1;

  async function load() {
    items = (await DJ.db.all('remixes')).sort((a, b) => b.createdAt - a.createdAt);
    custom = (await DJ.db.getMeta('remixSections')) || [];
  }
  async function add(r) {
    const rec = { id: DJ.sources.uid(), createdAt: Date.now(), likes: 0, ...r };
    await DJ.db.put('remixes', rec);
    await load();
    return rec;
  }
  async function sectionNames() { await load(); return [...new Set([...custom, ...items.map((i) => i.genre || 'Meus remixes')])]; }

  function play(list, i) {
    queue = list; qi = i;
    const it = queue[qi];
    if (!it) return;
    audio.src = URL.createObjectURL(it.blob);
    audio.play();
    DJ.taste.record('play', { styleId: it.styleId });
    renderPlayer();
  }
  audio.addEventListener('ended', () => { if (qi + 1 < queue.length) play(queue, qi + 1); else renderPlayer(); });
  audio.addEventListener('timeupdate', () => { const t = $('#rp-time'); if (t) t.textContent = `${fmtTime(audio.currentTime)} / ${fmtTime(audio.duration)}`; const b = $('#rp-bar i'); if (b && audio.duration) b.style.width = `${audio.currentTime / audio.duration * 100}%`; });

  function renderPlayer() {
    const el = $('#remix-player');
    if (!el) return;
    const it = queue[qi];
    el.innerHTML = '';
    if (!it) { el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    el.append(
      h('button', { class: 'btn', onclick: () => (audio.paused ? audio.play() : audio.pause()) }, audio.paused ? '▶︎' : '❚❚'),
      h('button', { class: 'btn small', onclick: () => qi > 0 && play(queue, qi - 1) }, 'Anterior'),
      h('button', { class: 'btn small', onclick: () => qi + 1 < queue.length && play(queue, qi + 1) }, 'PrÃ³xima'),
      h('div', { class: 'rp-info' }, h('b', {}, it.name), h('span', { class: 'muted small' }, it.genre || '')),
      h('div', { id: 'rp-bar', class: 'rp-bar', onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); audio.currentTime = (e.clientX - r.left) / r.width * audio.duration; } }, h('i')),
      h('span', { id: 'rp-time', class: 'small' }, ''),
      h('button', { class: 'btn small ghost', onclick: () => { audio.pause(); queue = []; qi = -1; renderPlayer(); } }, '✕'));
  }
  audio.addEventListener('play', renderPlayer); audio.addEventListener('pause', renderPlayer);

  async function render() {
    await load();
    const root = $('#view-myremixes');
    root.innerHTML = '';
    const groups = new Map();
    for (const s of custom) groups.set(s, []);
    for (const it of items) { const g = it.genre || 'Meus remixes'; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(it); }

    const folder = DJ.exporter.folderName;
    root.append(h('div', { class: 'panel mr-top' },
      h('div', {}, h('h2', {}, 'Meus remixes'), h('p', { class: 'muted' }, 'Suas músicas prontas, separadas por seção. A seção vem do estilo do remix, e você pode criar as suas e mover músicas entre elas.')),
      h('div', { class: 'mr-actions' },
        h('button', { class: 'btn', onclick: async () => { const n = prompt('Nome da nova seção (ex.: "Piseiro do João", "Treino", "Festa"):'); if (n) { custom.push(n); await DJ.db.setMeta('remixSections', custom); render(); } } }, '＋ Nova seção'),
        h('button', { class: 'btn', onclick: async () => { try { const n = await DJ.exporter.chooseFolder(); toast(`Pasta escolhida: ${n}`); render(); } catch (e) { if (e.name !== 'AbortError') toast(e.message); } } }, folder ? `Pasta do Spotify: ${folder}` : 'Escolher pasta do Spotify'),
        h('span', { class: 'q', dataset: { learn: 'spotifylocal' } }, '?'))));

    if (!items.length && !custom.length) root.append(h('div', { class: 'empty panel' }, 'Nenhum remix ainda. Vá em Remix, crie o seu e clique em "Finalizar".'));

    for (const [g, list] of groups) {
      const sec = h('div', { class: 'panel mr-section' },
        h('div', { class: 'mr-head' }, h('h3', {}, g, h('span', { class: 'muted small' }, ` · ${list.length} música(s)`)),
          list.length ? h('button', { class: 'btn small', onclick: () => play(list, 0) }, '▶︎ Tocar seção') : null,
          list.length && DJ.spotify.connected ? h('button', { class: 'btn small', title: 'Cria no Spotify uma playlist com as músicas ORIGINAIS usadas nesses remixes', onclick: () => spotifyPlaylist(g, list) }, 'Playlist das originais') : null,
          h('button', { class: 'btn small ghost', onclick: async () => { const n = prompt('Novo nome da seção:', g); if (!n) return; for (const it of list) { it.genre = n; await DJ.db.put('remixes', it); } custom = custom.map((c) => (c === g ? n : c)); await DJ.db.setMeta('remixSections', custom); render(); } }, 'Renomear'),
          !list.length ? h('button', { class: 'btn small ghost', onclick: async () => { custom = custom.filter((c) => c !== g); await DJ.db.setMeta('remixSections', custom); render(); } }, 'Apagar') : null));
      list.forEach((it, i) => sec.append(row(it, list, i)));
      root.append(sec);
    }
  }

  function row(it, list, i) {
    return h('div', { class: 'mr-row' },
      h('button', { class: 'btn small primary', onclick: () => play(list, i) }, '▶︎'),
      h('div', { class: 'mr-name' }, h('b', {}, it.name), h('span', { class: 'muted small' }, `${fmtTime(it.duration)} · ${(it.format || 'mp3').toUpperCase()} · ${new Date(it.createdAt).toLocaleDateString()}`), it.credits?.length ? h("span", { class: "muted small" }, "Créditos: " + it.credits.join("; ")) : null),
      h('button', { class: `btn small ghost ${it.likes > 0 ? 'on' : ''}`, title: 'Curti (o app aprende seu gosto)', onclick: async () => { it.likes = 1; await DJ.db.put('remixes', it); DJ.taste.record('like', { styleId: it.styleId }); render(); } }, 'Curti'),
      h('button', { class: `btn small ghost ${it.likes < 0 ? 'on' : ''}`, title: 'Não curti', onclick: async () => { it.likes = -1; await DJ.db.put('remixes', it); DJ.taste.record('dislike', { styleId: it.styleId }); render(); } }, 'NÃ£o curti'),
      h('button', { class: 'btn small ghost', title: 'Mover para outra seção', onclick: async () => { const names = await sectionNames(); const n = prompt(`Mover para qual seção?\n(${names.join(', ')})`, it.genre); if (n) { it.genre = n; await DJ.db.put('remixes', it); render(); } } }, 'Seção'),
      it.projectId ? h('button', { class: 'btn small ghost', title: 'Abrir o projeto para editar', onclick: async () => { const p = await DJ.studio.load(it.projectId); if (p) DJ.studioUI.open(p); else toast('Projeto não encontrado.'); } }, 'Editar') : null,
      it.preview ? h("span", { class: "muted small" }, "feito com prévias: só no app") : null,
      it.preview ? null : h("button", { class: "btn small ghost", title: "Colocar na Biblioteca para tocar no modo DJ', onclick: async () => { const f = new File([it.blob], `${DJ.exporter.safeName(it.name)}.${it.format || 'mp3'}`, { type: it.blob.type }); await DJ.library.addFiles([f]); toast('Na Biblioteca do DJ!'); } }, 'Usar no DJ'),
      it.preview ? null : h("button", { class: "btn small ghost", title: "Salvar na pasta do Spotify", onclick: async () => { try { const pth = await DJ.exporter.saveToFolder(it.blob, `${DJ.exporter.safeName(it.name)}.${it.format || 'mp3'}`); toast(`Salvo em ${pth}`); } catch (e) { toast(e.message); } } }, 'Pasta Spotify'),
      it.preview ? null : h("button", { class: "btn small ghost", title: "Baixar arquivo", onclick: () => DJ.exporter.download(it.blob, `${DJ.exporter.safeName(it.name)}.${it.format || 'mp3'}`) }, 'Baixar'),
      h('button', { class: 'btn small ghost', title: 'Apagar', onclick: async () => { if (confirm(`Apagar "${it.name}" de Meus remixes?`)) { await DJ.db.del('remixes', it.id); render(); } } }, 'Apagar'));
  }

  async function spotifyPlaylist(name, list) {
    const prog = DJ.app.progress('Procurando as músicas originais no Spotify...');
    try {
      const ids = [...new Set(list.flatMap((r) => r.sourceTracks || []))];
      const uris = [];
      for (const id of ids) {
        const t = DJ.library.byId(id);
        if (!t) continue;
        const uri = t.spotify?.uri || await DJ.spotify.searchUri(t);
        if (uri) uris.push(uri);
      }
      if (!uris.length) throw new Error('Não achei as originais no Spotify.');
      const pl = await DJ.spotify.createPlaylist(`${name} — originais (Estúdio DJ)`, uris);
      prog.close();
      toast(`Playlist "${pl.name}" criada no Spotify com ${uris.length} música(s)!`, 7000);
    } catch (e) { prog.close(); toast('Spotify: ' + e.message, 7000); }
  }

  return { render, add, load, sectionNames, show: render };
})();
