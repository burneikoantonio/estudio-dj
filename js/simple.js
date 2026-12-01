// Tela Mixar simples (estilo Apple): duas capas, tocar/pausar, volume, controle deslizante entre as músicas,
// "Passar para a próxima", três efeitos e "A seguir". O modo completo fica em "Mais controles".
(() => {
  const { $, h, toast } = DJ.util;
  const E = DJ.engine, AM = DJ.automix;
  const view = $('#view-mix');

  // tudo que já existe vai para "Mais controles"
  const pro = h('div', { id: 'mix-pro', class: 'mix-pro' });
  const tt = view.querySelector('.turntables');
  [...view.children].forEach((c) => { if (c !== tt) pro.append(c); });

  const icon = {
    play: '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><rect x="6" y="5" width="4.5" height="14" rx="1.5"/><rect x="13.5" y="5" width="4.5" height="14" rx="1.5"/></svg>',
  };

  function deckCol(n) {
    const d = E.deck(n);
    const capa = $(`#capa-${n}`);
    const play = h('button', { class: 'mx-play', title: 'Tocar / pausar', onclick: () => { if (!d.track) return toast('Escolha uma música em "A seguir" ou no Início.'); DJ.ui.playToggle(n); } });
    const vol = h('input', { type: 'range', min: 0, max: 1, step: 0.01, value: d.ch.state.volume, class: 'mx-vol', title: 'Volume' });
    vol.addEventListener('input', () => d.ch.set('volume', +vol.value));
    const sub = h('div', { class: 'mx-sub' });
    const col = h('div', { class: `mx-deck mx-${n}` }, capa, sub, h('div', { class: 'mx-ctl' }, play, h('span', { class: 'mx-vol-ico', 'aria-hidden': 'true', html: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7"/></svg>' }), vol));
    return { col, play, vol, sub, d };
  }
  const dA = deckCol('A'), dB = deckCol('B');

  const xf = h('input', { type: 'range', min: 0, max: 1, step: 0.001, value: E.mixer.state.crossfader, class: 'mx-xf', 'aria-label': 'Entre as duas músicas' });
  xf.addEventListener('input', () => { if (AM.running) AM.cancel('Você assumiu o controle da passagem.'); E.mixer.set('crossfader', +xf.value); });
  const nameA = h('span', { class: 'mx-xf-name' }), nameB = h('span', { class: 'mx-xf-name r' });

  const nextBtn = h('button', { class: 'btn primary mx-next', onclick: passar }, 'Próxima música');
  const status = h('div', { class: 'mx-status' });

  const fx = [
    { id: 'eco', nome: 'Eco', on: (d) => d.ch.state.fxOn && d.ch.state.fxType === 'echo', set: (d, v) => { d.ch.set('fxType', 'echo'); d.ch.set('fxWet', 0.5); d.ch.set('fxOn', v); } },
    { id: 'abafar', nome: 'Abafar', on: (d) => d.ch.state.filter < -0.1, set: (d, v) => d.ch.set('filter', v ? -0.6 : 0) },
    { id: 'repetir', nome: 'Repetir', on: (d) => !!d.loop, set: (d, v) => (v ? d.setLoop(4) : d.exitLoop()) },
  ];
  const fxBtns = fx.map((f) => h('button', { class: 'chip mx-fx', title: `${f.nome} na música que está tocando mais alto`, onclick: () => { const d = frente(); if (!d?.track) return toast('Toque uma música primeiro.'); f.set(d, !f.on(d)); refresh(); } }, f.nome));

  const proto = h('button', { class: 'btn ghost mx-more', onclick: () => { pro.classList.toggle('open'); proto.textContent = pro.classList.contains('open') ? 'Menos controles' : 'Mais controles'; if (pro.classList.contains('open')) { DJ.ui.drawOverviewStatic('A'); DJ.ui.drawOverviewStatic('B'); } } }, 'Mais controles');

  const nextList = h('div', { class: 'mx-next-list' });
  if (tt) tt.remove();
  const panel = h('div', { class: 'mx-simple' },
    h('div', { class: 'mx-decks' }, dA.col, dB.col),
    h('div', { class: 'mx-xf-row' }, nameA, xf, nameB),
    h('div', { class: 'mx-actions' }, nextBtn, h('div', { class: 'mx-fxs' }, ...fxBtns)),
    status,
    h('div', { class: 'mx-card' }, h('h3', {}, 'A seguir'), nextList),
    proto);
  view.append(panel, pro);

  function frente() {
    const A = E.deck('A'), B = E.deck('B');
    const x = E.mixer.state.crossfader;
    let f = x <= 0.5 ? A : B;
    if (!f.track) f = f === A ? B : A;
    return f;
  }
  function tras() { const f = frente(); return E.other(f.name); }

  async function passar() {
    const f = frente(), t = tras();
    if (!f.track) return toast('Escolha uma música em "A seguir" ou no Início.');
    if (!f.playing && !t.playing) { f.play(); return; }
    if (!t.track || t.track.id === f.track.id) {
      const s = sugestoes(1)[0];
      if (!s) return toast('Adicione mais músicas para passar para a próxima.');
      status.textContent = `Preparando "${s.title}"...`;
      await DJ.ui.loadToDeck(t.name, s);
    }
    AM.settings.style = AM.settings.style || 'blend';
    AM.start();
  }

  function sugestoes(n = 6) {
    const f = frente();
    const exclude = [E.deck('A').track?.id, E.deck('B').track?.id].filter(Boolean);
    if (f?.track) {
      const ref = { bpm: f.bpm, effBpm: f.effBpm, keyInfo: DJ.util.keyInfo(f.track.analysis?.key) };
      const s = DJ.library.suggest(ref, exclude).map((x) => x.t);
      if (s.length) return s.slice(0, n);
    }
    return DJ.library.tracks.filter((t) => !exclude.includes(t.id)).slice(0, n);
  }

  let listSig = '';
  function renderNext() {
    const list = sugestoes(6);
    const sig = list.map((t) => t.id).join('|') + (frente()?.track?.id || '');
    if (sig === listSig) return;
    listSig = sig;
    nextList.innerHTML = '';
    if (!list.length) {
      nextList.append(h('div', { class: 'mx-empty' }, h('p', {}, 'Ainda não tem músicas.'), h('button', { class: 'btn primary', onclick: () => DJ.look.abrir('library') }, 'Adicionar músicas')));
      return;
    }
    for (const t of list) {
      nextList.append(h('div', { class: 'mx-row' },
        h('img', { src: DJ.covers.url(t), alt: '' }),
        h('div', { class: 'mx-row-txt' }, h('b', {}, t.title), h('span', {}, [t.artist, t.analysis ? `${Math.round(t.analysis.bpm)} BPM` : '', t.source === 'preview' ? 'prévia 30 s' : ''].filter(Boolean).join(' · '))),
        h('button', { class: 'btn small', onclick: async () => { const d = !E.deck('A').track ? 'A' : !E.deck('B').track ? 'B' : tras().name; await DJ.ui.loadToDeck(d, t); if (!frente().playing) E.deck(d).play(); } }, 'Tocar')));
    }
  }

  function refresh() {
    for (const x of [dA, dB]) {
      const d = x.d;
      x.play.innerHTML = d.playing ? icon.pause : icon.play;
      x.play.classList.toggle('on', d.playing);
      x.play.disabled = !d.track;
      if (document.activeElement !== x.vol) x.vol.value = d.ch.state.volume;
      const art = d.track ? [d.track.artist, d.track.rec?.source === 'preview' ? 'prévia 30 s' : ''].filter(Boolean).join(' · ') : '';
      if (x.sub.textContent !== art) x.sub.textContent = art;
    }
    if (document.activeElement !== xf) xf.value = E.mixer.state.crossfader;
    nameA.textContent = E.deck('A').track?.title || 'A';
    nameB.textContent = E.deck('B').track?.title || 'B';
    const f = frente();
    fx.forEach((fz, i) => fxBtns[i].classList.toggle('active', !!f?.track && fz.on(f)));
    nextBtn.disabled = !!AM.running;
    nextBtn.textContent = AM.running ? 'Passando...' : (!E.deck('A').playing && !E.deck('B').playing && f?.track ? 'Tocar' : 'Próxima música');
    renderNext();
  }

  E.on((type) => { if (['state', 'load', 'mixer', 'channel', 'loop'].includes(type)) refresh(); });
  AM.on((type) => {
    if (type === 'tick' && AM.running) status.textContent = AM.running.progress > 0 ? `Passando para "${AM.running.inn.track?.title}"...` : 'Esperando o começo do próximo compasso...';
    if (type === 'end') status.textContent = '';
    if (type === 'cancel') status.textContent = '';
    refresh();
  });
  DJ.library.on(() => { listSig = ''; refresh(); });
  refresh();
})();
