// Visual novo: o app inteiro usa só as cores das capas das duas músicas dos decks.
// A música mais alta (pelo crossfader) pinta o fundo; a outra pinta os botões e destaques.
// Também: barra inferior, tela Início (grade de capas) e capas girando na tela Mixar.
(() => {
  const { $, $$, h } = DJ.util;
  const E = DJ.engine;
  const C = DJ.covers;

  // =================== cores: contas ===================
  const rgb = (hex) => C.hexToRgb(hex);
  const toHex = (c) => C.hex(c[0], c[1], c[2]);
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const L = (c) => C.lum(c[0], c[1], c[2]);
  const contrast = (a, b) => { const x = L(a), y = L(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const WHITE = [255, 255, 255], BLACK = [0, 0, 0];
  // empurra a cor para o preto ou para o branco até ter o contraste pedido contra todas as superfícies
  function ensure(fg, bgs, ratio) {
    const worst = (c) => Math.min(...bgs.map((b) => contrast(c, b)));
    if (worst(fg) >= ratio) return fg;
    const toward = L(bgs[0]) > 0.18 ? BLACK : WHITE;
    for (let t = 0.05; t <= 1.0001; t += 0.05) { const c = mix(fg, toward, t); if (worst(c) >= ratio) return c; }
    const other = toward === BLACK ? WHITE : BLACK;
    return worst(toward) >= worst(other) ? toward : other;
  }
  // ajusta a luminosidade sem perder a cor
  function toLum(c, target, dir) {
    let x = c;
    for (let i = 0; i < 40; i++) {
      const l = L(x);
      if ((dir > 0 && l >= target) || (dir < 0 && l <= target)) break;
      x = mix(x, dir > 0 ? WHITE : BLACK, 0.06);
    }
    return x;
  }

  const NEUTRA = { main: '#D9D9DE', accent: '#3A3A3C', dark: false };

  // Estilo Apple: fundo claro neutro, cartões brancos e texto quase preto.
  // A cor das capas aparece nos botões, nos detalhes e num brilho suave atrás de tudo.
  const BASE = { fundo: [245, 245, 247], vidro: [255, 255, 255], vidroF: [234, 234, 239], texto: [29, 29, 31], muted: [99, 99, 104], linha: [222, 222, 228], fundoForte: [255, 255, 255] };
  function palette(F, Bk) {
    const surfaces = [BASE.fundo, BASE.vidro, BASE.vidroF];
    // botões: cor da outra música (ou um tom mais escuro da mesma capa, com uma só)
    const src = Bk || F;
    const cands = [rgb(src.accent), rgb(src.main)];
    let botao = cands.sort((a, b) => contrast(b, BASE.vidro) - contrast(a, BASE.vidro))[0];
    if (!Bk) botao = toLum(rgb(F.accent), 0.14, -1);
    botao = ensure(botao, [BASE.vidro], 4.5); // texto branco em cima do botão e botão visível no branco
    const botaoTexto = ensure(WHITE, [botao], 4.5);
    // brilho de fundo: as cores principais das duas capas, bem suaves
    const glowA = rgb(F.main), glowB = Bk ? rgb(Bk.main) : rgb(F.accent);
    return { dark: false, ...BASE, texto: ensure(BASE.texto, surfaces, 4.5), muted: ensure(BASE.muted, surfaces, 4.5), botao, botaoTexto, glowA, glowB };
  }
  function deckColor(d, pal) {
    const col = d.track ? C.colors(d.track.rec || d.track) : null;
    const base = col ? rgb(col.accent) : pal.botao;
    const c = ensure(base, [BASE.vidro, BASE.vidroF], 3);
    return { c, t: ensure(L(c) > 0.25 ? BLACK : WHITE, [c], 4.5) };
  }

  // =================== animação das cores (~1 s) ===================
  const KEYS = ['fundo', 'vidro', 'vidroF', 'texto', 'muted', 'botao', 'botaoTexto', 'linha', 'fundoForte', 'a', 'aT', 'b', 'bT', 'glowA', 'glowB'];
  const CSSVAR = { fundo: '--fundo', vidro: '--vidro', vidroF: '--vidro-forte', texto: '--texto', muted: '--muted', botao: '--botao', botaoTexto: '--botao-texto', linha: '--linha', fundoForte: '--fundo-forte', a: '--a', aT: '--a-texto', b: '--b', bT: '--b-texto', glowA: '--glow-a', glowB: '--glow-b' };
  let cur = null, from = null, target = null, t0 = 0, darkNow = false;
  const theme = { version: 0, get: () => cur, css: (k) => (cur ? `rgb(${cur[k].map(Math.round).join(',')})` : '#888'), rgba: (k, a) => (cur ? `rgba(${cur[k].map(Math.round).join(',')},${a})` : `rgba(128,128,128,${a})`) };
  DJ.theme = theme;

  function computeTarget() {
    const A = E.deck('A'), B = E.deck('B');
    const xf = E.mixer.state.crossfader;
    let F = xf <= 0.5 ? A : B, Bk = F === A ? B : A;
    if (!F.track && Bk.track) [F, Bk] = [Bk, F];
    const fc = F.track ? C.colors(F.track.rec || F.track) : NEUTRA;
    const bc = Bk.track ? C.colors(Bk.track.rec || Bk.track) : null;
    const p = palette(fc, bc);
    const da = deckColor(A, p), db = deckColor(B, p);
    return { p: { ...p, a: da.c, aT: da.t, b: db.c, bT: db.t }, front: F };
  }

  function apply(vals, dark) {
    const r = document.documentElement.style;
    for (const k of KEYS) r.setProperty(CSSVAR[k], toHex(vals[k]));
    r.setProperty('--c-a', toHex(vals.a)); r.setProperty('--c-b', toHex(vals.b));
    if (dark !== darkNow || !theme.version) {
      darkNow = dark;
      document.documentElement.classList.toggle('tema-escuro', dark);
      document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
    }
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', toHex(vals.fundo));
    theme.version++;
  }

  let frontDeck = null, lastKey = '';
  function tick(now) {
    const { p, front } = computeTarget();
    frontDeck = front;
    const key = KEYS.map((k) => toHex(p[k])).join('');
    if (key !== lastKey) { lastKey = key; from = cur ? { ...cur } : p; target = p; t0 = now; }
    if (target) {
      const k = Math.min(1, (now - t0) / 1000);
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2; // suave
      const next = {};
      for (const key2 of KEYS) next[key2] = mix(from[key2], target[key2], e);
      cur = next;
      apply(cur, target.dark);
      if (k >= 1) target = null;
    }
    updateDecks();
    requestAnimationFrame(tick);
  }

  // =================== barra inferior ===================
  const svg = (paths) => `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
  const ICONES = {
    home: svg('<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/>'),
    mix: svg('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2"/>'),
    library: svg('<path d="M6 5v14M11 8v11M16 5v14"/>'),
    create: svg('<path d="M12 5v14M5 12h14"/>'),
  };
  const ABAS = [{ id: 'home', nome: 'Início' }, { id: 'mix', nome: 'Mixar' }, { id: 'library', nome: 'Biblioteca' }, { id: 'create', nome: 'Criar' }];
  const CRIAR = ['remix', 'beat', 'myremixes', 'discover'];
  const barra = h('nav', { class: 'bottombar' });
  ABAS.forEach((a) => {
    const b = h('button', { class: 'bb-tab', dataset: { aba: a.id } });
    b.innerHTML = `${ICONES[a.id]}<span>${a.nome}</span>`;
    b.addEventListener('click', () => abrir(a.id));
    barra.append(b);
  });
  document.body.append(barra);

  function abrir(aba) {
    if (aba === 'home') {
      DJ.app.showView('mix', true);
      $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-home'));
      renderHome();
    } else if (aba === 'create') DJ.app.showView('remix');
    else DJ.app.showView(aba);
    marcar(aba);
  }
  function marcar(aba) {
    $$('.bb-tab').forEach((b) => b.classList.toggle('active', b.dataset.aba === aba));
    document.body.dataset.aba = aba;
    $$('.create-sub .chip').forEach((c) => c.classList.toggle('active', c.dataset.v === DJ.app.view));
  }
  const showOrig = DJ.app.showView;
  DJ.app.showView = (name, skip) => {
    showOrig(name, skip);
    DJ.app.view = name;
    if (!skip) marcar(CRIAR.includes(name) ? 'create' : name);
  };

  const sub = h('div', { class: 'create-sub' });
  [['remix', 'Remix'], ['beat', 'Criar beat'], ['myremixes', 'Meus remixes'], ['discover', 'Descobrir']].forEach(([v, n]) => {
    sub.append(h('button', { class: 'chip', dataset: { v }, onclick: () => DJ.app.showView(v) }, n));
  });
  $('main').prepend(sub);

  // =================== Início: grade de capas ===================
  const home = h('section', { id: 'view-home', class: 'view' });
  $('main').prepend(home);
  function cardColors(tr) {
    const col = C.colors(tr);
    const bg = rgb(col.main);
    const fg = ensure(L(bg) > 0.25 ? mix(bg, BLACK, 0.85) : mix(bg, WHITE, 0.9), [bg], 4.5);
    return { bg: toHex(bg), fg: toHex(fg) };
  }
  let homeSig = '';
  function renderHome(force = true) {
    const tracks = DJ.library.tracks;
    const sig = tracks.map((t) => t.id + (t.colors?.main || '') + (t.analysis ? 1 : 0)).join('|');
    if (!force && sig === homeSig && home.children.length) return; // nada mudou: não repete a animação
    homeSig = sig;
    home.innerHTML = '';
    home.append(h("div", { class: "hero" },
      h("div", { class: "hero-txt" }, h("span", { class: "hero-kicker" }, "Faça a sua versão"), h("h2", {}, "Infiel — Marília Mendonça"),
        h("p", {}, "O app monta uma batida nova no mesmo tom da original e te guia passo a passo para você cantar por cima. O remix da prévia de 30 s fica pronto junto.")),
      h("button", { class: "btn primary big", onclick: () => { DJ.look.abrir("create"); DJ.studioUI.coverFromSearch("Infiel Marília Mendonça"); } }, "Começar")));
    if (!tracks.length) {
      home.append(h('div', { class: 'home-empty' },
        h('p', {}, 'Ainda não tem músicas aqui.'),
        h('button', { class: 'btn primary big', onclick: () => abrir('library') }, 'Adicionar músicas')));
      return;
    }
    home.append(h("h1", { class: "home-title" }, "Suas músicas"));
    const grade = h('div', { class: 'cover-grid' });
    tracks.forEach((t, i) => {
      const c = cardColors(t);
      const card = h('button', { class: 'cover', dataset: { id: t.id }, style: `--c:${c.bg};--f:${c.fg};animation-delay:${Math.min(i, 20) * 40}ms` },
        h('div', { class: 'cover-art' }, h('img', { src: C.url(t), alt: '', loading: 'lazy' })),
        h('div', { class: 'cover-info' },
          h('strong', {}, t.title || t.name),
          h('span', {}, [t.artist, t.analysis?.bpm ? `${Math.round(t.analysis.bpm)} bpm` : ''].filter(Boolean).join(' · '))));
      card.addEventListener('click', () => tocar(t));
      grade.append(card);
    });
    home.append(grade);
  }
  async function tocar(t) {
    const A = E.deck('A'), B = E.deck('B');
    const deck = !A.track ? 'A' : !B.track ? 'B' : (A.playing && !B.playing ? 'B' : 'A');
    abrir('mix');
    await DJ.ui.loadToDeck(deck, t);
  }
  let homeTimer = null;
  const refreshHome = () => { clearTimeout(homeTimer); homeTimer = setTimeout(() => { if (document.body.dataset.aba === 'home') renderHome(false); }, 150); };
  DJ.library.on(refreshHome);
  C.on(refreshHome);

  // capas e cores de todas as músicas, aos poucos, em segundo plano
  let scanning = false;
  async function scanCovers() {
    if (scanning) return;
    scanning = true;
    for (const t of DJ.library.tracks.slice()) if (!t.coverChecked) { await C.ensure(t); await new Promise((r) => setTimeout(r, 30)); }
    scanning = false;
  }
  DJ.library.on(() => setTimeout(scanCovers, 200));

  // =================== Capas na tela Mixar ===================
  const capa = (n) => h('div', { class: 'tt', id: `capa-${n}` },
    h('div', { class: 'tt-art' }, h('img', { alt: '' })), h('div', { class: 'tt-name' }));
  $('#view-mix').prepend(h('div', { class: 'turntables' }, capa('A'), capa('B')));
  E.on((type, data) => { if (type === 'load') { const d = E.deck(data.deck); if (d.track?.rec) C.ensure(d.track.rec); } });

  function updateDecks() {
    ['A', 'B'].forEach((n) => {
      const d = E.deck(n), v = $(`#capa-${n}`);
      if (!v) return;
      v.classList.toggle('spin', !!d.playing);
      v.classList.toggle('front', d === frontDeck && !!d.track);
      v.classList.toggle('empty', !d.track);
      const img = v.querySelector('img');
      const src = d.track ? C.url(d.track.rec || d.track) : '';
      if (img.dataset.src !== src) { img.dataset.src = src; if (src) img.src = src; else img.removeAttribute('src'); }
      const nome = d.track ? d.track.title : 'Escolha uma música';
      const el = v.querySelector('.tt-name');
      if (el.textContent !== nome) el.textContent = nome;
    });
  }

  DJ.look = { abrir, palette, contrast: (a, b) => contrast(rgb(a), rgb(b)) };
  abrir('home');
  requestAnimationFrame(tick);
  setTimeout(scanCovers, 1500);
})();
