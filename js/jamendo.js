// Jamendo: músicas inteiras, grátis e legais (licenças Creative Commons), direto no app.
// Precisa de um "Client ID" grátis do portal de desenvolvedores do Jamendo.
window.DJ = window.DJ || {};

DJ.jamendo = (() => {
  const { h, toast } = DJ.util;
  const API = 'https://api.jamendo.com/v3.0';
  const GENRES = [['pop', 'Pop'], ['latin', 'Latina'], ['hiphop', 'Hip hop'], ['electronic', 'Eletrônica'], ['funk', 'Funk'], ['reggae', 'Reggae'], ['rock', 'Rock'], ['acoustic', 'Acústica'], ['rnb', 'R&B'], ['dance', 'Dance']];
  let clientId = null;
  let results = [];
  const audio = new Audio();
  audio.crossOrigin = 'anonymous';

  async function init() { clientId = await DJ.db.getMeta('jamendoClientId'); }

  async function api(path, params) {
    const u = new URL(`${API}/${path}/`);
    u.search = new URLSearchParams({ client_id: clientId, format: 'json', ...params }).toString();
    const r = await fetch(u);
    const j = await r.json();
    if (j.headers?.status !== 'success') throw new Error(j.headers?.error_message?.includes('Client Id') ? 'Client ID do Jamendo inválido.' : (j.headers?.error_message || 'erro no Jamendo'));
    return j.results;
  }

  // Busca por nome/artista ou por estilo. Mais tocadas primeiro.
  async function search({ q, genre, limit = 30 } = {}) {
    const params = { limit, include: 'musicinfo licenses', audioformat: 'mp32', imagesize: 600, boost: 'popularity_total' };
    if (q) params.search = q;
    if (genre) params.fuzzytags = genre;
    if (!q && !genre) params.order = 'popularity_month';
    const res = await api('tracks', params);
    return res.map((t) => ({
      id: 'jm:' + t.id, jamendoId: t.id, name: t.name, artist: t.artist_name, album: t.album_name,
      art: t.album_image || t.image, audio: t.audio, duration: t.duration,
      genres: t.musicinfo?.tags?.genres || [], license: t.license_ccurl || '',
      noDerivs: /-nd\b|\/by-nd|by-nc-nd/.test(t.license_ccurl || ''),
      nonCommercial: /-nc\b|by-nc/.test(t.license_ccurl || ''),
      shareurl: t.shareurl,
    }));
  }

  const licenseName = (url) => { const m = url.match(/licenses\/([a-z-]+)\/([\d.]+)/); return m ? `CC ${m[1].toUpperCase()} ${m[2]}` : 'Creative Commons'; };

  // Coloca a música na Biblioteca (inteira, sem arquivo para baixar).
  async function add(t) {
    const rec = await DJ.library.addJamendo(t);
    DJ.library.analyzeTrack(rec).then(() => DJ.covers.ensure(rec)).catch(() => {});
    return rec;
  }

  function play(t, btn) {
    if (!audio.paused && audio.dataset.id === t.id) { audio.pause(); btn.textContent = 'Ouvir'; return; }
    document.querySelectorAll('.jm-ouvir').forEach((b) => (b.textContent = 'Ouvir'));
    audio.src = t.audio; audio.dataset.id = t.id; audio.play();
    btn.textContent = 'Parar';
  }
  audio.addEventListener('ended', () => document.querySelectorAll('.jm-ouvir').forEach((b) => (b.textContent = 'Ouvir')));

  function row(t) {
    const inLib = DJ.library.byId(t.id);
    const addBtn = h('button', { class: `btn small ${inLib ? '' : 'primary'}`, disabled: !!inLib }, inLib ? 'Na biblioteca' : 'Adicionar');
    addBtn.onclick = async () => { addBtn.disabled = true; addBtn.textContent = 'Adicionando...'; try { await add(t); addBtn.textContent = 'Na biblioteca'; addBtn.classList.remove('primary'); } catch (e) { addBtn.disabled = false; addBtn.textContent = 'Adicionar'; toast(e.message); } };
    const m = Math.floor(t.duration / 60), s = String(t.duration % 60).padStart(2, '0');
    return h('div', { class: 'tr-row jm-row' },
      h('img', { class: 'tr-art', src: t.art, alt: '', loading: 'lazy' }),
      h('div', { class: 'tr-name' }, h('div', { class: 'tr-title' }, t.name),
        h('div', { class: 'tr-artist' }, [t.artist, `${m}:${s}`, t.genres.slice(0, 2).join(', '), t.noDerivs ? 'só para tocar' : 'pode remixar'].filter(Boolean).join(' · '))),
      h('a', { class: 'jm-lic muted small', href: t.license, target: '_blank', rel: 'noopener', title: 'Licença desta música' }, licenseName(t.license)),
      h('button', { class: 'btn small jm-ouvir', onclick: (e) => play(t, e.currentTarget) }, 'Ouvir'),
      addBtn);
  }

  function render(root) {
    root.innerHTML = '';
    if (!clientId) {
      const input = h('input', { type: 'text', placeholder: 'Client ID do Jamendo' });
      root.append(h('div', { class: 'sp-card' },
        h('div', { class: 'sp-row' },
          h('div', {}, h('b', {}, 'Músicas grátis e inteiras (Jamendo)'), h('div', { class: 'muted small' }, 'Milhares de músicas completas e liberadas, para tocar e remixar sem pagar nada.')),
          h('span', { class: 'q', dataset: { learn: 'jamendo' } }, '?')),
        h('details', { class: 'sp-how', open: true }, h('summary', {}, 'Como ligar (uma vez só, grátis)'),
          h('ol', { class: 'sp-steps' },
            h('li', {}, 'Entre em ', h('a', { href: 'https://devportal.jamendo.com', target: '_blank', rel: 'noopener' }, 'devportal.jamendo.com'), ' e crie uma conta grátis (ou entre com a sua).'),
            h('li', {}, 'Clique em "My Applications" e crie um app. Nome: "Estúdio DJ"; site: ', h('code', {}, 'https://burneikoantonio.github.io/estudio-dj/'), '.'),
            h('li', {}, 'Copie o "Client ID" e cole abaixo.')),
          h('div', { class: 'row' }, input, h('button', { class: 'btn primary', onclick: async () => {
            const id = input.value.trim(); if (!id) return;
            clientId = id;
            try { await api('tracks', { limit: 1 }); await DJ.db.setMeta('jamendoClientId', id); toast('Jamendo ligado!'); render(root); }
            catch (e) { clientId = null; toast(e.message); }
          } }, 'Ligar')))));
      return;
    }
    const q = h('input', { type: 'search', placeholder: 'Buscar música, artista ou estilo', class: 'jm-q' });
    const list = h('div', { class: 'jm-list' });
    const run = async (opts, label) => {
      list.innerHTML = ''; list.append(h('div', { class: 'muted' }, `Buscando ${label || ''}...`));
      try {
        results = await search(opts);
        list.innerHTML = '';
        if (!results.length) list.append(h('div', { class: 'muted' }, 'Nada encontrado. Tente outro nome ou estilo.'));
        results.forEach((t) => list.append(row(t)));
        if (results.length) list.append(h('button', { class: 'btn small', onclick: async (e) => { e.currentTarget.disabled = true; for (const t of results.slice(0, 10)) if (!DJ.library.byId(t.id)) await add(t); toast('As 10 primeiras estão na Biblioteca.'); run(opts, label); } }, 'Adicionar as 10 primeiras'));
      } catch (e) { list.innerHTML = ''; list.append(h('div', { class: 'muted' }, e.message)); }
    };
    q.addEventListener('keydown', (e) => { if (e.key === 'Enter' && q.value.trim()) run({ q: q.value.trim() }, `"${q.value.trim()}"`); });
    root.append(h('div', { class: 'sp-card jm-card' },
      h('div', { class: 'sp-row' },
        h('div', {}, h('b', {}, 'Músicas grátis e inteiras'), h('div', { class: 'muted small' }, 'Do Jamendo, com licença Creative Commons. Toque, mixe e remixe sem pagar.')),
        h('span', { class: 'q', dataset: { learn: 'jamendo' } }, '?')),
      h('div', { class: 'row jm-search' }, q, h('button', { class: 'btn', onclick: () => q.value.trim() && run({ q: q.value.trim() }, `"${q.value.trim()}"`) }, 'Buscar')),
      h('div', { class: 'jm-genres' }, h('button', { class: 'chip', onclick: () => run({}, 'as mais tocadas') }, 'Mais tocadas'),
        ...GENRES.map(([g, n]) => h('button', { class: 'chip', onclick: () => run({ genre: g }, n) }, n))),
      list));
  }

  return { init, render, search, add, licenseName, get ready() { return !!clientId; } };
})();
