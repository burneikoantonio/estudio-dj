// Ligação com o Spotify: login seguro (PKCE, sem senha passando pelo app), leitura das suas playlists,
// comparação com as músicas que você tem no PC e criação de playlists.
window.DJ = window.DJ || {};

DJ.spotify = (() => {
  const { h, toast } = DJ.util;
  const SCOPES = 'playlist-read-private playlist-read-collaborative playlist-modify-private playlist-modify-public';
  let clientId = null, tok = null, me = null;
  let playlists = [];
  const listeners = new Set();
  const emit = () => listeners.forEach((fn) => fn());
  const redirectUri = () => location.origin + location.pathname.replace(/index\.html$/, '');

  const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  function randomString(n = 64) { const a = new Uint8Array(n); crypto.getRandomValues(a); return b64url(a).slice(0, n); }

  async function init() {
    clientId = await DJ.db.getMeta('spotifyClientId');
    tok = await DJ.db.getMeta('spotifyToken');
    const q = new URLSearchParams(location.search);
    if (q.get('code') && sessionStorage.getItem('sp_verifier')) {
      try { await exchange(q.get('code')); DJ.spotify.justConnected = true; toast('Spotify conectado! ✓'); } catch (e) { toast('Spotify: ' + e.message, 7000); }
      history.replaceState(null, '', redirectUri());
    } else if (q.get('error')) {
      toast('Spotify: acesso não autorizado.'); history.replaceState(null, '', redirectUri());
    }
    emit();
  }

  async function setClientId(id) { clientId = id.trim(); await DJ.db.setMeta('spotifyClientId', clientId); emit(); }

  async function login() {
    if (!clientId) throw new Error('Cole o Client ID primeiro.');
    const verifier = randomString(64);
    const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    sessionStorage.setItem('sp_verifier', verifier);
    const u = new URL('https://accounts.spotify.com/authorize');
    u.search = new URLSearchParams({ client_id: clientId, response_type: 'code', redirect_uri: redirectUri(), code_challenge_method: 'S256', code_challenge: challenge, scope: SCOPES }).toString();
    location.href = u.toString();
  }

  async function tokenRequest(params) {
    const r = await fetch('https://accounts.spotify.com/api/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: clientId, ...params }) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error_description || j.error || 'erro no login');
    tok = { access: j.access_token, refresh: j.refresh_token || tok?.refresh, exp: Date.now() + (j.expires_in - 60) * 1000 };
    await DJ.db.setMeta('spotifyToken', tok);
    return tok;
  }
  async function exchange(code) {
    const verifier = sessionStorage.getItem('sp_verifier');
    sessionStorage.removeItem('sp_verifier');
    await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: redirectUri(), code_verifier: verifier });
  }
  async function access() {
    if (!tok) throw new Error('Conecte o Spotify primeiro.');
    if (Date.now() > tok.exp) await tokenRequest({ grant_type: 'refresh_token', refresh_token: tok.refresh });
    return tok.access;
  }
  async function api(path, opts = {}) {
    const url = path.startsWith('http') ? path : `https://api.spotify.com/v1${path}`;
    const r = await fetch(url, { ...opts, headers: { Authorization: `Bearer ${await access()}`, 'Content-Type': 'application/json', ...(opts.headers || {}) } });
    if (r.status === 401) { tok.exp = 0; return api(path, opts); }
    if (r.status === 429) { await new Promise((res) => setTimeout(res, 1500)); return api(path, opts); }
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error?.message || `erro ${r.status}`); }
    return r.status === 204 ? null : r.json();
  }
  async function logout() { tok = null; me = null; playlists = []; await DJ.db.setMeta('spotifyToken', null); emit(); }

  async function loadPlaylists() {
    me = me || await api('/me');
    const out = [];
    let url = '/me/playlists?limit=50';
    while (url) { const j = await api(url); out.push(...j.items.filter(Boolean)); url = j.next; }
    playlists = out;
    emit();
    return out;
  }
  async function playlistTracks(id) {
    const out = [];
    let url = `/playlists/${id}/tracks?limit=100&fields=next,items(track(id,uri,name,duration_ms,artists(name),album(images)))`;
    while (url) { const j = await api(url); out.push(...j.items.map((i) => i.track).filter((t) => t && t.id)); url = j.next; }
    return out;
  }

  // Compara nomes ignorando acentos, maiúsculas, "feat." e textos entre parênteses.
  const norm = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/\b(feat|ft|part|participacao)\b.*$/, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
  function findLocal(spTrack) {
    const tn = norm(spTrack.name), an = norm(spTrack.artists?.[0]?.name);
    let best = null;
    for (const t of DJ.library.tracks) {
      const lt = norm(t.title), la = norm(t.artist), whole = norm(t.name);
      let s = 0;
      if (lt === tn) s += 2; else if (tn && (lt.includes(tn) || whole.includes(tn))) s += 1;
      if (an && (la.includes(an) || whole.includes(an))) s += 1;
      if (s >= 2 && (!best || s > best.s)) best = { t, s };
    }
    return best?.t || null;
  }

  async function createPlaylist(name, uris, description = 'Criada pelo Estúdio DJ') {
    me = me || await api('/me');
    const pl = await api(`/users/${me.id}/playlists`, { method: 'POST', body: JSON.stringify({ name, description, public: false }) });
    for (let i = 0; i < uris.length; i += 100) await api(`/playlists/${pl.id}/tracks`, { method: 'POST', body: JSON.stringify({ uris: uris.slice(i, i + 100) }) });
    return pl;
  }
  async function searchUri(track) {
    const q = `${track.title} ${track.artist || ''}`.trim();
    const j = await api(`/search?type=track&limit=1&q=${encodeURIComponent(q)}`);
    return j.tracks?.items?.[0]?.uri || null;
  }

  // ---------- Tela (dentro da Biblioteca) ----------
  function render(root) {
    root.innerHTML = '';
    const connected = !!tok;
    if (!clientId || !connected) {
      const input = h('input', { type: 'text', placeholder: 'Client ID do seu app do Spotify', value: clientId || '', class: 'sp-input' });
      root.append(h('div', { class: 'sp-card' },
        h('div', { class: 'sp-row' },
          h('div', {}, h('b', {}, 'Spotify'), h('div', { class: 'muted small' }, 'Conecte para trazer suas playlists para o app.')),
          h('span', { class: 'q', dataset: { learn: 'spotify' } }, '?')),
        h('details', { class: 'sp-how' }, h('summary', {}, 'Como conectar'),
          h('ol', { class: 'sp-steps' },
            h('li', {}, 'Entre em ', h('a', { href: 'https://developer.spotify.com/dashboard', target: '_blank', rel: 'noopener' }, 'developer.spotify.com/dashboard'), ' e clique em "Create app".'),
            h('li', {}, 'Em "Redirect URIs" adicione: ', h('code', {}, redirectUri()), ' e marque "Web API".'),
            h('li', {}, 'Copie o "Client ID" e cole abaixo.')),
          h('div', { class: 'row' }, input,
            h('button', { class: 'btn primary', onclick: async () => { try { await setClientId(input.value); await login(); } catch (e) { toast(e.message); } } }, 'Conectar')))));
      return;
    }
    const detail = h('div', { class: 'sp-detail' });
    const list = h('div', { class: 'sp-playlists' });
    const browse = h('details', { class: 'sp-browse' }, h('summary', {}, 'Ver playlists'), h('div', { class: 'sp-body' }, list, detail));
    root.append(h('div', { class: 'sp-card' },
      h('div', { class: 'sp-row' },
        h('div', {}, h('b', {}, 'Spotify conectado'), h('div', { class: 'muted small' }, 'Importe uma playlist: as músicas entram no app com capa, BPM e tom (prévia de 30 s).')),
        h('button', { class: 'btn primary', onclick: () => importDialog() }, 'Importar uma playlist'),
        h('button', { class: 'btn ghost small', onclick: logout }, 'Desconectar')),
      browse));
    const draw = () => {
      list.innerHTML = '';
      for (const pl of playlists) list.append(h('button', { class: 'sp-pl', onclick: () => openPlaylist(pl, detail) }, h('b', {}, pl.name), h('span', { class: 'muted small' }, `${pl.tracks?.total ?? pl.items?.total ?? ''} músicas`)));
    };
    browse.addEventListener('toggle', () => { if (browse.open) (playlists.length ? Promise.resolve() : loadPlaylists()).then(draw).catch((e) => toast('Spotify: ' + e.message)); });
  }

  // Coloca a capa oficial do Spotify em todas as músicas do app que vieram (ou estão) no Spotify.
  async function refreshArt() {
    // prévias que vieram da busca (sem link do Spotify): acha a mesma música no Spotify
    if (tok) for (const t of DJ.library.tracks.filter((x) => x.source === 'preview' && !x.spotify?.uri)) {
      try { const uri = await searchUri({ title: t.title, artist: t.artist }); if (uri) { t.spotify = { uri }; await DJ.library.save(t); } } catch (e) { break; }
    }
    const todo = DJ.library.tracks.filter((t) => t.spotify?.uri && !t.spotifyArt);
    if (!todo.length) return 0;
    const idOf = (uri) => uri.split(':').pop();
    let n = 0;
    if (tok) {
      for (let i = 0; i < todo.length; i += 50) {
        const part = todo.slice(i, i + 50);
        try {
          const j = await api(`/tracks?ids=${part.map((t) => idOf(t.spotify.uri)).join(',')}`);
          for (const [k, tr] of (j.tracks || []).entries()) { const url = tr?.album?.images?.[0]?.url; if (url) { await DJ.library.setSpotifyArt(part[k].id, url); n++; } }
        } catch (e) { break; }
      }
    }
    // sem login (ou se a API recusar): usa a imagem pública da página da música
    for (const t of DJ.library.tracks.filter((x) => x.spotify?.uri && !x.spotifyArt)) {
      try {
        const r = await fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent('https://open.spotify.com/track/' + idOf(t.spotify.uri))}`);
        const j = await r.json();
        if (j.thumbnail_url) { await DJ.library.setSpotifyArt(t.id, j.thumbnail_url); n++; }
      } catch (e) { /* segue */ }
    }
    return n;
  }

  // Escolhe uma playlist e traz as músicas para o app (prévias de 30 s, com capa, BPM e tom).
  async function importDialog() {
    let pls = playlists;
    try { if (!pls.length) pls = await loadPlaylists(); } catch (e) { return toast('Spotify: ' + e.message); }
    const pick = await DJ.app.pickFromList('Importar qual playlist?', pls.map((pl) => ({ label: pl.name, sub: `${pl.tracks?.total ?? pl.items?.total ?? '?'} músicas · cerca de 3 s por música`, value: pl })));
    if (!pick) return;
    const prog = DJ.app.progress(`Trazendo "${pick.name}"...`);
    let cancel = false;
    try {
      const r = await DJ.discover.importPlaylist(pick, (i, n, name) => { prog.update({ text: `"${pick.name}": ${i} de ${n} — ${name}`, p: i / n }); return cancel; });
      toast(`${r.found} de ${r.total} músicas de "${pick.name}" estão no app.`, 6000);
      refreshArt();
    } catch (e) { toast('Erro: ' + e.message, 6000); }
    prog.close();
  }

  async function openPlaylist(pl, root) {
    root.innerHTML = '';
    root.append(h('div', { class: 'muted' }, 'Carregando...'));
    try {
      const tracks = await playlistTracks(pl.id);
      let have = 0;
      const rows = tracks.map((t) => {
        const local = findLocal(t);
        if (local) { have++; if (!local.spotify) { local.spotify = { uri: t.uri, playlist: pl.name }; DJ.library.save(local); } }
        if (local && t.album?.images?.[0]) DJ.library.setSpotifyArt(local.id, t.album.images[0].url, t.uri);
        return h('div', { class: `sp-tr ${local ? 'have' : ''}` },
          h('span', {}, local ? '✓' : '·'),
          h('span', { class: 'sp-name' }, `${t.name} — ${t.artists.map((a) => a.name).join(', ')}`),
          local ? h('button', { class: 'btn small', onclick: () => DJ.app.openRemixFor(local) }, 'Remixar') : h('span', { class: 'muted small' }, 'sem arquivo no PC'));
      });
      root.innerHTML = '';
      root.append(
        h('h4', {}, pl.name),
        h('p', { class: 'muted small' }, `${have} de ${tracks.length} músicas desta playlist estão no seu PC. O Spotify não deixa outros apps pegarem o áudio; para remixar, a música precisa estar como arquivo (MP3, WAV...) na sua Biblioteca.`),
        ...rows,
      );
    } catch (e) { root.innerHTML = ''; root.append(h('div', { class: 'muted' }, 'Erro: ' + e.message)); }
  }

  return { init, render, importDialog, refreshArt, login, logout, loadPlaylists, playlistTracks, createPlaylist, searchUri, findLocal, get playlists() { return playlists; }, on: (fn) => { listeners.add(fn); return () => listeners.delete(fn); }, get connected() { return !!tok; }, redirectUri };
})();
