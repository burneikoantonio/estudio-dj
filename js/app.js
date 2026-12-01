// Liga tudo: abas, biblioteca, transições, gravação, atalhos e instalação no computador.
(() => {
  const { $, $$, toast, h } = DJ.util;
  const E = DJ.engine;
  const UI = DJ.ui;
  const AM = DJ.automix;

  // ---------- Abas ----------
  let view = 'mix';
  const MODS = { remix: () => DJ.studioUI, beat: () => DJ.beatmaker, myremixes: () => DJ.myremixes, discover: () => DJ.discover };
  function showView(name, skipShow) {
    if (name !== view) MODS[view]?.()?.hide?.();
    view = name;
    $$('.tab[data-view]').forEach((x) => x.classList.toggle('active', x.dataset.view === name));
    $$('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${name}`));
    if (name === 'mix') { UI.drawOverviewStatic('A'); UI.drawOverviewStatic('B'); }
    if (name === 'library') { DJ.spotify.render($('#spotify-panel')); DJ.jamendo.render($('#jamendo-panel')); }
    if (!skipShow) MODS[name]?.()?.show?.();
  }
  $$('.tab[data-view]').forEach((b) => b.addEventListener('click', () => showView(b.dataset.view)));
  Object.assign(DJ.app, {
    showView,
    openRemixFor: (tr) => { showView('remix'); DJ.studioUI.wizard(tr); },
    openStudioWithBeat: (args) => DJ.studioUI.withBeat(args),
  });

  // ---------- Montagem ----------
  E.getCtx(); // cria o motor (o som só sai depois do primeiro clique, regra dos navegadores)
  UI.buildDeck('A');
  UI.buildDeck('B');
  UI.buildMixer();
  DJ.learn.initPanel();
  DJ.beatmaker.init();

  // efeitos sonoros ao vivo no modo DJ
  const fxPads = $('#dj-fx-pads');
  DJ.fxsounds.ids().forEach((id) => fxPads.append(h('button', { class: 'pad pad-fx', onpointerdown: (e) => { e.preventDefault(); DJ.fxsounds.play(id); } }, DJ.fxsounds.LIST[id].name)));

  // destrava o áudio no primeiro clique
  const unlock = () => { E.getCtx(); window.removeEventListener('pointerdown', unlock); };
  window.addEventListener('pointerdown', unlock);

  E.on((type, data) => {
    if (type === 'channel' || type === 'mixer') UI.refreshMixer(data);
    if (['state', 'load', 'loop', 'cues', 'tempo'].includes(type)) {
      UI.refreshDeck('A'); UI.refreshDeck('B');
      if (type === 'tempo') UI.refreshTempo(data.deck);
    }
    if (type === 'load' || type === 'state') scheduleLists();
    if (type === 'rec') {
      $('#rec-btn').classList.toggle('on', data.on);
      $('#rec-btn').textContent = data.on ? 'Parar gravação' : 'Gravar';
      if (!data.on) $('#rec-time').textContent = '';
    }
  });

  let listTimer = null;
  function scheduleLists() { clearTimeout(listTimer); listTimer = setTimeout(UI.renderLists, 60); }
  DJ.library.on(() => {
    scheduleLists();
    $('#reconnect-btn').classList.toggle('hidden', !DJ.library.folderNeedsPermission);
  });

  // ---------- Biblioteca ----------
  $('#file-input').addEventListener('change', async (e) => {
    const n = await DJ.library.addFiles(e.target.files);
    toast(n ? `${n} música(s) adicionada(s). Analisando...` : 'Nenhum arquivo de áudio novo.');
    e.target.value = '';
    if (n) analyzeAll();
  });
  $('#folder-btn').addEventListener('click', async () => {
    try {
      const n = await DJ.library.openFolder();
      toast(`Pasta conectada: ${n} música(s) nova(s). O app vai lembrar desta pasta.`);
      if (n) analyzeAll();
    } catch (e) { if (e.name !== 'AbortError') toast(e.message, 6000); }
  });
  if (!DJ.library.canOpenFolder()) $('#folder-btn').title = 'Disponível no Edge e no Chrome';
  $('#reconnect-btn').addEventListener('click', async () => {
    const n = await DJ.library.reconnectFolder();
    toast(DJ.library.folderNeedsPermission ? 'Acesso não liberado.' : `Pasta reconectada${n ? `: ${n} nova(s)` : ''}.`);
  });
  $('#demo-btn').addEventListener('click', async () => {
    await DJ.library.addDemoTracks();
    toast('Músicas de demonstração adicionadas. Analisando...');
    analyzeAll();
  });
  $('#analyze-btn').addEventListener('click', analyzeAll);
  let analyzing = false;
  async function analyzeAll() {
    if (analyzing) return;
    analyzing = true;
    await DJ.library.analyzeAll((i, n, t) => { $('#lib-status').textContent = `Analisando ${i}/${n}: ${t.title}`; });
    $('#lib-status').textContent = '';
    analyzing = false;
  }
  const dz = $('#view-library');
  ['dragover', 'dragenter'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('over'); }));
  dz.addEventListener('dragleave', () => dz.classList.remove('over'));
  dz.addEventListener('drop', async (e) => {
    e.preventDefault(); dz.classList.remove('over');
    const n = await DJ.library.addFiles(e.dataTransfer.files);
    toast(`${n} música(s) adicionada(s).`);
    if (n) analyzeAll();
  });
  $('#lib-search').addEventListener('input', scheduleLists);
  $('#mini-search').addEventListener('input', scheduleLists);

  // ---------- Transição automática ----------
  const styleSel = $('#tr-style');
  Object.entries(AM.STYLES).forEach(([k, s]) => styleSel.append(h('option', { value: k, selected: k === AM.settings.style }, s.name)));
  const showDesc = () => { $('#tr-desc').textContent = AM.STYLES[styleSel.value].desc; };
  styleSel.addEventListener('change', () => { AM.settings.style = styleSel.value; showDesc(); });
  $('#tr-beats').addEventListener('change', (e) => { AM.settings.beats = parseInt(e.target.value, 10); UI.drawOverviewStatic('A'); UI.drawOverviewStatic('B'); });
  showDesc();
  $('#tr-go').addEventListener('click', () => AM.start());
  $('#tr-cancel').addEventListener('click', () => AM.cancel('Transição cancelada.'));
  $('#autodj').addEventListener('change', (e) => AM.setAutoDj(e.target.checked));

  AM.on((type) => {
    const r = AM.running;
    $('#tr-go').classList.toggle('hidden', !!r);
    $('#tr-cancel').classList.toggle('hidden', !r);
    if (type === 'tick' && r) {
      $('#tr-progress').style.width = `${Math.round((r.progress || 0) * 100)}%`;
      const beat = Math.floor((r.progress || 0) * r.beats) + 1;
      $('#tr-status').textContent = r.progress > 0
        ? `${AM.STYLES[r.style].name}: deck ${r.out.name} → deck ${r.inn.name} · batida ${beat} de ${r.beats}`
        : `Esperando o "1" do próximo compasso do deck ${r.out.name}...`;
    }
    if (type === 'end' || type === 'cancel') {
      $('#tr-progress').style.width = '0%';
      $('#tr-status').textContent = type === 'end' ? 'Transição concluída' : '';
    }
    if (type === 'queue' || type === 'loaded') UI.renderQueue();
    if (type === 'loaded') { UI.refreshDeck('A'); UI.refreshDeck('B'); UI.drawOverviewStatic('A'); UI.drawOverviewStatic('B'); scheduleLists(); }
    if (type === 'settings') $('#autodj').checked = AM.settings.autoDj;
  });
  UI.renderQueue();

  // ---------- Gravação ----------
  $('#rec-btn').addEventListener('click', async () => {
    if (!E.recording()) { if ([E.deck("A"), E.deck("B")].some((d) => d.track && (DJ.library.isPreview(d.track.rec) || !DJ.library.canRemix(d.track.rec)))) { toast("Com prévias de 30 s ou músicas que não permitem remix tocando, a gravação do mix não fica disponível."); return; }
      E.startRecording(); toast('Gravando tudo que sai do master...'); return; }
    const blob = await E.stopRecording();
    if (!blob) return;
    const ext = blob.type.includes('mp4') ? 'm4a' : blob.type.includes('ogg') ? 'ogg' : 'webm';
    const d = new Date();
    const name = `mix-${d.toISOString().slice(0, 16).replace(/[T:]/g, '-')}.${ext}`;
    const a = h('a', { href: URL.createObjectURL(blob), download: name });
    document.body.append(a); a.click(); a.remove();
    toast(`Mix salvo: ${name} (pasta Downloads)`, 5000);
  });

  // ---------- Atalhos ----------
  $('#keys-btn').addEventListener('click', () => $('#keys-dialog').showModal());
  const held = new Set();
  window.addEventListener('keydown', (e) => {
    if (e.target.closest?.('input, select, textarea, dialog') || e.metaKey || e.ctrlKey) return;
    if (view === 'beat') { if (!e.repeat) DJ.beatmaker.onKey(e); return; }
    if (view === 'remix') { DJ.studioUI.onKey(e); return; }
    if (view !== 'mix') return;
    const k = e.key.toLowerCase();
    if (held.has(k)) return;
    const A = E.deck('A'), B = E.deck('B');
    const map = {
      a: () => UI.playToggle('A'), l: () => UI.playToggle('B'),
      s: () => A.cue(), k: () => B.cue(),
      d: () => UI.doSync('A'), j: () => UI.doSync('B'),
      1: () => A.hotCue(0, e.shiftKey), 2: () => A.hotCue(1, e.shiftKey), 3: () => A.hotCue(2, e.shiftKey), 4: () => A.hotCue(3, e.shiftKey),
      7: () => B.hotCue(0, e.shiftKey), 8: () => B.hotCue(1, e.shiftKey), 9: () => B.hotCue(2, e.shiftKey), 0: () => B.hotCue(3, e.shiftKey),
      q: () => A.setLoop(4), p: () => B.setLoop(4),
      z: () => A.setBend(-0.04), x: () => A.setBend(0.04), n: () => B.setBend(-0.04), m: () => B.setBend(0.04),
      arrowleft: () => { if (AM.running) AM.cancel('Você assumiu o crossfader.'); E.mixer.set('crossfader', Math.max(0, E.mixer.state.crossfader - (e.shiftKey ? 0.1 : 0.03))); },
      arrowright: () => { if (AM.running) AM.cancel('Você assumiu o crossfader.'); E.mixer.set('crossfader', Math.min(1, E.mixer.state.crossfader + (e.shiftKey ? 0.1 : 0.03))); },
      ' ': () => (AM.running ? AM.cancel('Transição cancelada.') : AM.start()),
    };
    if (map[k]) {
      e.preventDefault();
      if (!['arrowleft', 'arrowright'].includes(k)) held.add(k);
      E.getCtx();
      map[k]();
    }
  });
  window.addEventListener('keyup', (e) => {
    const k = e.key.toLowerCase();
    held.delete(k);
    if (k === 'z' || k === 'x') E.deck('A').setBend(0);
    if (k === 'n' || k === 'm') E.deck('B').setBend(0);
  });

  // ---------- Instalar no computador (PWA) ----------
  let installEvt = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; $('#install-btn').classList.remove('hidden'); });
  $('#install-btn').addEventListener('click', async () => {
    if (!installEvt) return;
    installEvt.prompt();
    await installEvt.userChoice;
    installEvt = null;
    $('#install-btn').classList.add('hidden');
  });
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  window.addEventListener('resize', () => { UI.drawOverviewStatic('A'); UI.drawOverviewStatic('B'); });

  // ---------- Início ----------
  DJ.library.init().then(async () => {
    await Promise.all([DJ.taste.load(), DJ.exporter.init(), DJ.jamendo.init().catch(() => {}), DJ.spotify.init().catch(() => {})]);
    if (DJ.spotify.justConnected) showView('library');
    setTimeout(() => DJ.spotify.refreshArt().catch(() => {}), 3000);
    UI.renderLists();
    if (!DJ.library.tracks.length) toast('Bem-vindo! Comece em Biblioteca → Músicas de demonstração, ou adicione suas músicas.', 7000);
    else if (DJ.library.tracks.some((t) => !t.analysis)) analyzeAll();
  }).catch((e) => toast('Erro ao abrir a biblioteca: ' + e.message, 8000));

  requestAnimationFrame(UI.frame);
  DJ.spotify.on(() => { if (view === 'library') DJ.spotify.render($('#spotify-panel')); });
  window.app = { E, UI, AM, library: DJ.library }; // para testes
})();
