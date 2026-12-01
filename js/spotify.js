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
    let url = `/playlists/${id}/tracks?limit=100&fields=next,items(track(id,uri,name,duration_ms,artists(name)))`;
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
      const input = h('input', { type: 'text', placeholder: 'Cole aqui o Client ID do seu app do Spotify', value: clientId || '', class: 'sp-input' });
      root.append(
        h('h3', {}, '🟢 Spotify ', h('span', { class: 'q', dataset: { learn: 'spotify' } }, '?')),
        h('p', { class: 'muted' }, 'Ligando o Spotify, o app lê suas playlists para sugerir o que remixar e cria playlists para você. Precisa fazer uma vez só:'),
        h('ol', { class: 'sp-steps' },
          h('li', {}, 'Entre em ', h('a', { href: 'https://developer.spotify.com/dashboard', target: '_blank', rel: 'noopener' }, 'developer.spotify.com/dashboard'), ' com a sua conta Premium e clique em "Create app".'),
          h('li', {}, 'Nome: "Estúdio DJ". Em "Redirect URIs" adicione exatamente: ', h('code', {}, redirectUri()), '. Marque "Web API" e salve.'),
          h('li', {}, 'Copie o "Client ID" (não é senha) e cole abaixo.')),
        h('div', { class: 'row' }, input,
          h('button', { class: 'btn primary', onclick: async () => { try { await setClientId(input.value); await login(); } catch (e) { toast(e.message); } } }, 'Conectar ao Spotify')),
      );
      return;
    }
    const list = h('div', { class: 'sp-playlists' });
    const detail = h('div', { class: 'sp-detail' });
    root.append(
      h('div', { class: 'sp-head' }, h('h3', {}, '🟢 Spotify conectado'),
        h('button', { class: 'btn small', onclick: () => loadPlaylists().catch((e) => toast(e.message)) }, '↻ Atualizar playlists'),
        h('button', { class: 'btn small ghost', onclick: logout }, 'Desconectar')),
      h('div', { class: 'sp-body' }, list, detail),
    );
    const draw = () => {
      list.innerHTML = '';
      if (!playlists.length) list.append(h('div', { class: 'muted' }, 'Clique em "Atualizar playlists".'));
      for (const pl of playlists) {
        list.append(h('button', { class: 'sp-pl', onclick: () => openPlaylist(pl, detail) }, h('b', {}, pl.name), h('span', { class: 'muted small' }, `${pl.tracks?.total ?? pl.items?.total ?? ''} músicas`)));
      }
    };
    draw();
    if (!playlists.length) loadPlaylists().then(draw).catch((e) => toast('Spotify: ' + e.message));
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
        return h('div', { class: `sp-tr ${local ? 'have' : ''}` },
          h('span', {}, local ? '✓' : '·'),
          h('span', { class: 'sp-name' }, `${t.name} — ${t.artists.map((a) => a.name).join(', ')}`),
          local ? h('button', { class: 'btn small', onclick: () => DJ.app.openRemixFor(local) }, '🎤 Remixar') : h('span', { class: 'muted small' }, 'sem arquivo no PC'));
      });
      root.innerHTML = '';
      root.append(
        h('h4', {}, pl.name),
        h('p', { class: 'muted small' }, `${have} de ${tracks.length} músicas desta playlist estão no seu PC. O Spotify não deixa outros apps pegarem o áudio; para remixar, a música precisa estar como arquivo (MP3, WAV...) na sua Biblioteca.`),
        ...rows,
      );
    } catch (e) { root.innerHTML = ''; root.append(h('div', { class: 'muted' }, 'Erro: ' + e.message)); }
  }

  return { init, render, login, logout, loadPlaylists, playlistTracks, createPlaylist, searchUri, findLocal, get playlists() { return playlists; }, on: (fn) => { listeners.add(fn); return () => listeners.delete(fn); }, get connected() { return !!tok; }, redirectUri };
})();
