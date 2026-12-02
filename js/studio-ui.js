// Tela "Remix": projetos, assistente de remix (voz + nova batida), edição de arranjo e linha do tempo.
window.DJ = window.DJ || {};

DJ.studioUI = (() => {
  const { $, h, toast, fmtTime, keyInfo } = DJ.util;
  const S = DJ.studio, ST = DJ.styles;
  let proj = null;
  let pxPerBeat = 14;
  let selSection = -1;
  let sel = null; // { track, clip }
  let raf = null;
  let dirty = false;
  const root = () => $("#view-remix");
  // cores das faixas vêm das capas (tema)
  const kc = (kind) => ({ vocal: "var(--a)", song: "var(--a)", beat: "var(--b)", fx: "var(--b)", inst: "var(--botao)", voice: "var(--botao)" }[kind] || "var(--botao)");

  // =================== início (sem projeto aberto) ===================
  async function home() {
    stopPlay();
    proj = null;
    const r = root(); r.innerHTML = '';
    const projects = (await S.list()).sort((a, b) => b.updatedAt - a.updatedAt);
    const recs = DJ.taste.recommendSongs(6);
    r.append(
      h('div', { class: 'studio-home' },
        h('div', { class: 'panel start-cards' },
          h('h2', {}, 'O que você quer fazer?'),
          h('button', { class: 'start-card', onclick: () => wizard() }, h('b', {}, 'Remix: voz + nova batida'), h('span', {}, 'Pega o vocal de uma música e coloca uma batida de outro estilo (trap, funk, piseiro...) ou a batida de outra música. O app recomenda os estilos e você ouve uma prévia antes.')),
          h('button', { class: 'start-card', onclick: () => editSong() }, h('b', {}, 'Editar uma música'), h('span', {}, 'Corta partes, repete o refrão, muda a ordem, põe efeitos e sons, e separa os instrumentos se quiser.')),
          h('button', { class: 'start-card', onclick: () => blank() }, h('b', {}, 'Projeto em branco'), h('span', {}, 'Começa do zero: grave sua voz, traga batidas do "Criar beat" e partes de músicas.'))),
        h('div', { class: 'panel' },
          h('h3', {}, 'Sugestões para remixar ', h('span', { class: 'q', dataset: { learn: 'recs' } }, '?')),
          recs.length ? h('div', { class: 'rec-list' }, ...recs.map((x) => h('div', { class: 'rec-item' },
            h('div', {}, h('b', {}, x.t.title), h('div', { class: 'muted small' }, x.why)),
            h('button', { class: 'btn small primary', onclick: () => wizard(x.t) }, 'Remixar')))) : h('p', { class: 'muted' }, 'Adicione músicas na Biblioteca para receber sugestões. Quanto mais você usar e curtir, melhores ficam.')),
        h('div', { class: 'panel' },
          h('h3', {}, 'Meus projetos'),
          projects.length ? h('div', { class: 'proj-list' }, ...projects.map((p) => h('div', { class: 'proj-item' },
            h('button', { class: 'pick-item', onclick: () => open(p) }, h('b', {}, p.name), h('span', { class: 'muted small' }, `${p.genre || 'Sem estilo'} · ${Math.round(p.bpm)} BPM · ${new Date(p.updatedAt).toLocaleDateString()}`)),
            h('button', { class: 'btn small ghost', title: 'Apagar projeto', onclick: async () => { if (confirm(`Apagar o projeto "${p.name}"?`)) { await S.remove(p); home(); } } }, 'Apagar')))) : h('p', { class: 'muted' }, 'Nenhum projeto ainda.'))));
  }

  // =================== assistente de remix ===================
  async function wizard(preTrack) {
    const tr = preTrack || await DJ.app.pickTrack('1/3 · Qual música tem a VOZ que você quer usar?', DJ.library.tracks.filter((t) => t.analysis));
    if (!tr) return;
    if (!tr.analysis) { toast('Essa música ainda não foi analisada.'); return; }
    if (!DJ.library.canRemix(tr)) { toast("O artista dessa música não permite remix (licença ND). Ela pode ser tocada no Mixar, mas não remixada.", 7000); return; }
    const prog = DJ.app.progress('Separando a voz da música...');
    let stems;
    try { stems = await DJ.stems.get(tr, { onProgress: prog.update }); } catch (e) { prog.close(); toast('Não consegui separar: ' + e.message, 8000); return; }
    prog.close();
    chooseBeat(tr, stems);
  }

  function chorusRange(tr, stems) {
    const a = tr.analysis;
    const ve = S.energyPerSecond(stems.vocals);
    const songBeats = Math.floor((a.duration - a.firstBeat) / (60 / a.bpm));
    const secs = S.detectSections(a, songBeats, ve);
    const ch = secs.find((s) => s.name.startsWith('Refrão')) || secs[Math.min(1, secs.length - 1)];
    return { secs, ve, songBeats, chorus: ch };
  }

  function chooseBeat(tr, stems) {
    const a = tr.analysis;
    const ki = keyInfo(a.key);
    const recs = DJ.taste.recommendStyles({ bpm: a.bpm, key: a.key }, 4);
    let previewing = null;
    const seeds = {};
    const stopPrev = () => { if (previewing) { previewing.forEach((s) => { try { s.stop(); } catch (e) {} }); previewing = null; } };
    const info = chorusRange(tr, stems);

    async function preview(styleId, btn) {
      stopPrev();
      btn.textContent = '...';
      try {
        const fit = ST.fitTempo(styleId, a.bpm);
        seeds[styleId] = seeds[styleId] || Date.now();
        const pat = DJ.seq.generateIdea(styleId, { key: a.key || undefined, bpm: fit.bpm, seed: seeds[styleId] });
        const bars = 4, beatS = 60 / fit.bpm;
        const beat = await DJ.seq.render(pat, bars, { tail: 0.3 });
        // pedaço do refrão, já na velocidade nova
        const songBeat = 60 / a.bpm;
        const t0 = a.firstBeat + info.chorus.start * songBeat;
        const lenSong = bars * 4 / fit.factor * songBeat;
        const piece = DJ.dsp.slice(stems.vocals, t0, t0 + lenSong);
        const voc = await DJ.dsp.stretchPitch(piece, fit.change, 0);
        const c = DJ.engine.getCtx(), when = c.currentTime + 0.05;
        const s1 = c.createBufferSource(); s1.buffer = beat; const g1 = c.createGain(); g1.gain.value = 0.75; s1.connect(g1).connect(c.destination); s1.start(when);
        const s2 = c.createBufferSource(); s2.buffer = voc; s2.connect(c.destination); s2.start(when, 0, bars * 4 * beatS);
        previewing = [s1, s2];
        DJ.taste.record('preview', { styleId });
        btn.textContent = '■ Parar';
        btn.onclick = () => { stopPrev(); btn.textContent = '▶︎ Prévia'; btn.onclick = () => preview(styleId, btn); };
      } catch (e) { btn.textContent = '▶︎ Prévia'; toast(e.message); }
    }

    const card = (rec) => {
      const s = ST.S[rec.id];
      const pv = h('button', { class: 'btn' }, '▶︎ Prévia');
      pv.onclick = () => preview(rec.id, pv);
      return h('div', { class: 'style-card' },
        h('div', { class: 'sc-head' }, h('b', {}, s.name), h('span', { class: 'tag' }, s.family)),
        h('p', {}, rec.simple),
        h('p', { class: 'muted small' }, '', rec.tech),
        h('div', { class: 'row' }, pv,
          h('button', { class: 'btn small ghost', title: 'Gostei', onclick: (e) => { DJ.taste.record('like', { styleId: rec.id }); e.target.classList.add('on'); } }, 'Curti'),
          h('button', { class: 'btn small ghost', title: 'Não gostei', onclick: (e) => { DJ.taste.record('dislike', { styleId: rec.id }); e.target.classList.add('on'); } }, 'NÃ£o curti'),
          h('button', { class: 'btn primary', onclick: () => { stopPrev(); d.close(); buildStyleRemix(tr, stems, rec.id, seeds[rec.id] || Date.now()); } }, 'Usar este')));
    };
    const allSel = h('select', {}, ...ST.list().map((id) => h('option', { value: id }, `${ST.S[id].name} (${ST.S[id].family})`)));
    const allPv = h('button', { class: 'btn' }, '▶︎ Prévia');
    allPv.onclick = () => preview(allSel.value, allPv);

    const d = DJ.app.modal(`2/3 · Que batida combina com "${tr.title}"?`, h('div', { class: 'wizard' },
      h('p', { class: 'muted' }, `Voz: ${a.bpm.toFixed(0)} BPM${ki ? `, tom ${ki.namePt} (${ki.camelot})` : ''}. A nova batida será criada no mesmo tom, então nada desafina. Ouça as prévias (um pedaço do refrão com a batida nova).`),
      h('div', { class: 'style-cards' }, ...recs.map(card)),
      h('div', { class: 'row' }, h('span', {}, 'Ou escolha qualquer estilo: '), allSel, allPv, h('button', { class: 'btn', onclick: () => { stopPrev(); d.close(); buildStyleRemix(tr, stems, allSel.value, seeds[allSel.value] || Date.now()); } }, 'Usar')),
      h('hr'),
      h('div', { class: 'row' }, h('b', {}, 'Ou: usar a batida de OUTRA música '), h('span', { class: 'q', dataset: { learn: 'mashup' } }, '?'),
        h('button', { class: 'btn', onclick: async () => { stopPrev(); d.close(); const b = await DJ.app.pickTrack('Usar a batida (instrumental) de qual música?', DJ.library.tracks.filter((t) => t.analysis && t.id !== tr.id)); if (b && !DJ.library.canRemix(b)) toast("O artista dessa música não permite remix (licença ND). Ela pode ser tocada no Mixar, mas não remixada.", 7000); else if (b) buildMashup(tr, stems, b); } }, 'Escolher música da batida'))), { wide: true });
    d.addEventListener('close', stopPrev);
  }

  // variações da batida por parte da música (arranjo automático)
  function variantFor(name, pat) {
    const v = JSON.parse(JSON.stringify(pat));
    const keepDrums = (fn) => { v.drums = v.drums.filter((d, i) => fn(d, i)); };
    if (/Introdução/.test(name)) { keepDrums((d, i) => i === 0 || /hat|shaker|triangle|pandeiro/.test(d.inst)); v.melody.mute = true; if (v.bass) v.bass.mute = true; }
    else if (/Verso/.test(name)) { v.melody.mute = true; }
    else if (/Ponte|Pausa/.test(name)) { keepDrums((d) => /hat|shaker|triangle|pandeiro/.test(d.inst)); if (v.bass) v.bass.mute = true; }
    else if (/Final/.test(name)) { v.melody.mute = true; if (v.chords) v.chords.mute = true; }
    return v;
  }

  async function buildStyleRemix(tr, stems, styleId, seed, opts = {}) {
    const prog = opts.quiet ? { update() {}, close() {} } : DJ.app.progress('Montando o remix...');
    try {
      const a = tr.analysis;
      const fit = ST.fitTempo(styleId, a.bpm);
      const p = S.newProject({ name: `${tr.title} (${ST.S[styleId].name})`, bpm: fit.bpm, key: a.key || ST.S[styleId].key, styleId });
      p.sourceTracks = [tr.id];
      prog.update({ text: 'Ajustando a velocidade da voz sem mudar o tom...', p: 0.2 });
      const voc = Math.abs(fit.change - 1) < 0.002 ? stems.vocals : await DJ.dsp.stretchPitch(stems.vocals, fit.change, 0);
      const vocId = await DJ.sources.add(voc, { name: `Voz — ${tr.title}`, kind: 'vocal' });
      const info = chorusRange(tr, stems);
      const songToProj = fit.factor; // 1 batida da música = "factor" batidas do projeto
      const totalBeats = Math.floor(info.songBeats * songToProj / 4) * 4;
      p.sections = info.secs.map((s) => ({ ...s, start: s.start * songToProj, end: Math.min(totalBeats, s.end * songToProj) })).filter((s) => s.end > s.start);
      const vt = S.addTrack(p, { name: `Voz (${tr.title})`, kind: 'vocal' });
      S.addClip(vt, { src: vocId, start: 0, offset: a.firstBeat / fit.change, len: totalBeats, name: 'Voz' });
      // batida por seção
      const pat = DJ.seq.generateIdea(styleId, { key: p.key, bpm: fit.bpm, seed });
      const bt = S.addTrack(p, { name: `Batida ${ST.S[styleId].name}`, kind: 'beat' });
      bt.vol = 0.75;
      const cache = new Map();
      let k = 0;
      for (const sec of p.sections) {
        prog.update({ text: `Criando a batida: ${sec.name}...`, p: 0.3 + 0.6 * (k++ / p.sections.length) });
        const bars = Math.ceil((sec.end - sec.start) / 4);
        const v = variantFor(sec.name, pat);
        const ck = JSON.stringify([v.drums.map((d) => d.inst), !!v.melody.mute, !!v.bass?.mute, !!v.chords?.mute, bars]);
        if (!cache.has(ck)) {
          const buf = await DJ.seq.render(v, bars, { tail: 0 });
          cache.set(ck, await DJ.sources.add(DJ.dsp.slice(buf, 0, bars * 4 * 60 / p.bpm), { name: `Batida ${sec.name}`, kind: 'beat' }));
        }
        S.addClip(bt, { src: cache.get(ck), start: sec.start, offset: 0, len: sec.end - sec.start, name: sec.name });
      }
      p.pattern = pat;
      S.addTrack(p, { name: 'Efeitos sonoros', kind: 'fx' });
      await S.save(p);
      DJ.taste.record('create', { styleId, trackId: tr.id, bpm: fit.bpm });
      prog.close();
      if (opts.quiet) return p;
      open(p);
      toast('Remix montado! Ouça, mexa nas partes e exporte quando gostar.', 6000);
      return p;
    } catch (e) { prog.close(); if (opts.quiet) throw e; toast('Erro ao montar: ' + e.message, 8000); console.error(e); }
  }

  // Voz de uma música + instrumental de outra (mashup).
  async function buildMashup(trV, stemsV, trB) {
    const prog = DJ.app.progress('Separando a música da batida...');
    try {
      const stemsB = await DJ.stems.get(trB, { onProgress: prog.update });
      const a = trV.analysis, b = trB.analysis;
      // velocidade: a batida vai para o BPM da voz (ou metade/dobro)
      let ratio = a.bpm / b.bpm;
      if (ratio > 1.4) ratio /= 2; else if (ratio < 0.7) ratio *= 2;
      const projBpm = b.bpm * ratio;
      const factor = projBpm / a.bpm; // batidas do projeto por batida da voz
      // tom: leva a batida para o tom da voz pelo menor caminho
      let semis = 0;
      if (a.key && b.key) {
        const majA = a.key.minor ? (a.key.pc + 3) % 12 : a.key.pc, majB = b.key.minor ? (b.key.pc + 3) % 12 : b.key.pc;
        semis = ((majA - majB) % 12 + 12) % 12; if (semis > 6) semis -= 12;
      }
      prog.update({ text: `Ajustando a batida: ${Math.round((ratio - 1) * 100)}% de velocidade e ${semis} semitons...`, p: 0.5 });
      const inst = await DJ.dsp.stretchPitch(stemsB.instrumental, ratio, semis);
      const instId = await DJ.sources.add(inst, { name: `Batida — ${trB.title}`, kind: 'inst' });
      const vocId = 'stem:' + trV.id + ':vocals';
      const info = chorusRange(trV, stemsV);
      const p = S.newProject({ name: `${trV.title} × ${trB.title}`, bpm: Math.round(projBpm * 100) / 100, key: a.key || b.key || { pc: 0, minor: true } });
      p.genre = 'Mashups';
      p.sourceTracks = [trV.id, trB.id];
      const totalBeats = Math.floor(info.songBeats * factor / 4) * 4;
      p.sections = info.secs.map((s) => ({ ...s, start: s.start * factor, end: Math.min(totalBeats, s.end * factor) })).filter((s) => s.end > s.start);
      // Se a voz não precisa mudar de velocidade (factor 1 ou 2), usa a parte separada direto.
      const vt = S.addTrack(p, { name: `Voz (${trV.title})`, kind: 'vocal' });
      if (Math.abs(factor - 1) < 1e-3 || Math.abs(factor - 2) < 1e-3 || Math.abs(factor - 0.5) < 1e-3) S.addClip(vt, { src: vocId, start: 0, offset: a.firstBeat, len: totalBeats });
      else {
        const change = projBpm / (a.bpm * Math.round(factor));
        const voc = await DJ.dsp.stretchPitch(stemsV.vocals, change, 0);
        S.addClip(vt, { src: await DJ.sources.add(voc, { name: 'Voz', kind: 'vocal' }), start: 0, offset: a.firstBeat / change, len: totalBeats });
      }
      const bt = S.addTrack(p, { name: `Batida de ${trB.title}`, kind: 'inst' });
      bt.vol = 0.75;
      const bBeatSec = 60 / projBpm;
      const startOff = b.firstBeat / ratio;
      const avail = Math.floor((inst.duration - startOff) / bBeatSec / 4) * 4;
      for (let pos = 0; pos < totalBeats && avail > 0; pos += avail) S.addClip(bt, { src: instId, start: pos, offset: startOff, len: Math.min(avail, totalBeats - pos) });
      S.addTrack(p, { name: 'Efeitos sonoros', kind: 'fx' });
      await S.save(p);
      DJ.taste.record('create', { trackId: trV.id });
      prog.close();
      open(p);
    } catch (e) { prog.close(); toast('Erro: ' + e.message, 8000); console.error(e); }
  }

  async function editSong() {
    const tr = await DJ.app.pickTrack('Qual música você quer editar?', DJ.library.tracks.filter((t) => t.analysis && DJ.library.canRemix(t)));
    if (!tr) return;
    const a = tr.analysis;
    const p = S.newProject({ name: `${tr.title} (editada)`, bpm: a.bpm, key: a.key || { pc: 0, minor: true } });
    p.genre = 'Edições';
    p.sourceTracks = [tr.id];
    const songBeats = Math.floor((a.duration - a.firstBeat) / (60 / a.bpm) / 4) * 4;
    p.sections = S.detectSections(a, songBeats, null);
    const t = S.addTrack(p, { name: tr.title, kind: 'song' });
    t.songId = tr.id;
    S.addClip(t, { src: 'track:' + tr.id, start: 0, offset: a.firstBeat, len: songBeats });
    S.addTrack(p, { name: 'Efeitos sonoros', kind: 'fx' });
    await S.save(p);
    open(p);
    toast('As partes da música foram detectadas automaticamente. Renomeie se o nome não bater.', 6000);
  }

  async function blank() {
    const sid = 'funk';
    const p = S.newProject({ name: 'Projeto novo', bpm: ST.S[sid].bpm, key: ST.S[sid].key });
    p.sections = [{ id: DJ.sources.uid(), name: 'Parte 1', start: 0, end: 32 }];
    S.addTrack(p, { name: 'Efeitos sonoros', kind: 'fx' });
    await S.save(p);
    open(p);
  }

  // usado pelo "Criar beat"
  async function withBeat({ src, pattern, bars }) {
    let p = proj;
    if (!p || !confirm(`Adicionar a batida ao projeto aberto "${p.name}"?\n(Cancelar = criar projeto novo)`)) {
      p = S.newProject({ name: pattern.name || 'Meu beat', bpm: pattern.bpm, key: pattern.key, styleId: pattern.styleId });
      p.sections = [{ id: DJ.sources.uid(), name: 'Parte 1', start: 0, end: bars * 4 * 2 }];
      S.addTrack(p, { name: 'Efeitos sonoros', kind: 'fx' });
    }
    if (Math.abs(p.bpm - pattern.bpm) > 0.01) toast(`Atenção: o projeto está em ${p.bpm} BPM e a batida em ${pattern.bpm} BPM.`, 6000);
    const t = S.addTrack(p, { name: `Batida ${pattern.name || ''}`, kind: 'beat' });
    const total = Math.max(S.lengthBeats(p), bars * 4);
    for (let pos = 0; pos < total; pos += bars * 4) S.addClip(t, { src, start: pos, offset: 0, len: Math.min(bars * 4, total - pos) });
    await S.save(p);
    DJ.app.showView('remix');
    open(p);
  }

  // =================== editor ===================
  function open(p) {
    if (p.cover && !p.cover.lyrics) p.cover.lyricsTried = false;
    if (p.cover) { p.cover.rate = p.cover.rate || 1; p.cover.offset = p.cover.offset || 0; if (!p.cover.durSec) { const t0 = DJ.library.byId(p.cover.trackId); p.cover.durSec = t0?.durationMs ? t0.durationMs / 1000 : 0; } }
    stopPlay();
    proj = p; selSection = -1; sel = null; dirty = false;
    DJ.app.showView('remix', true);
    render();
  }
  function markDirty() { dirty = true; const b = $('#st-save'); if (b) b.classList.add('primary'); }

  function render() {
    const r = root(); r.innerHTML = '';
    const p = proj;
    const ki = keyInfo(p.key);
    const total = Math.max(S.lengthBeats(p), 16);
    const name = h('input', { type: 'text', value: p.name, class: 'st-name' });
    name.addEventListener('change', () => { p.name = name.value; markDirty(); });

    const head = h('div', { class: 'panel st-head' },
      h('button', { class: 'btn ghost', onclick: async () => { if (dirty && confirm('Salvar as mudanças antes de sair?')) await S.save(p); home(); } }, '← Projetos'),
      name,
      h('span', { class: 'tag' }, `${Math.round(p.bpm * 10) / 10} BPM`),
      ki ? h('span', { class: 'tag' }, `${ki.namePt} (${ki.camelot})`) : null,
      p.genre ? h('span', { class: 'tag' }, p.genre) : null,
      h('button', { id: 'st-play', class: 'btn big primary', onclick: togglePlay }, S.player.playing ? '■ Parar' : '▶︎ Tocar'),
      h('span', { id: 'st-pos', class: 'st-pos' }, '0:00'),
      h('button', { id: 'st-save', class: 'btn', onclick: async () => { await S.save(p); dirty = false; $('#st-save').classList.remove('primary'); toast('Projeto salvo.'); } }, 'Salvar'),
      h('button', { class: 'btn primary', onclick: () => finish() }, '✓ Finalizar / exportar'));

    const addBar = h('div', { class: 'st-add' },
      h('span', { class: 'lbl' }, 'Adicionar: '),
      h('button', { class: 'btn small', onclick: addVoice }, 'Gravar voz'),
      h('button', { class: 'btn small', onclick: addFx }, 'Efeito sonoro'),
      h('button', { class: 'btn small', onclick: addPart }, 'Parte de uma música'),
      h('button', { class: 'btn small', onclick: addBeat }, 'Batida de um estilo'),
      p.tracks.some((t) => t.kind === 'song' && t.songId) ? h('button', { class: 'btn small', onclick: splitStems }, 'Separar instrumentos') : null,
      h('span', { class: 'lbl sep' }, 'Zoom'),
      (() => { const z = h('input', { type: 'range', min: 4, max: 40, value: pxPerBeat }); z.addEventListener('input', () => { pxPerBeat = +z.value; drawTimeline(); }); return z; })());

    if (p.cover && !kara.edit) { r.append(head, coverPanel()); return; }
    r.append(head, p.cover ? coverPanel() : null, sectionsPanel(), addBar, h('div', { id: 'st-timeline', class: 'st-timeline' }), clipPanel());
    drawTimeline();
    void total;
  }

  // ----- painel de seções (arranjo) -----
  function sectionsPanel() {
    const p = proj;
    const total = Math.max(S.lengthBeats(p), 1);
    const bar = h('div', { class: 'sec-bar' });
    p.sections.forEach((s, i) => {
      bar.append(h('button', { class: `sec-block ${i === selSection ? 'sel' : ''} sec-${(s.name.match(/^\D+/) || [''])[0].trim().replace(/\s/g, '')}`, style: `flex:${s.end - s.start}`, title: `${s.name}: compassos ${s.start / 4 + 1}–${s.end / 4}`, onclick: () => { selSection = i === selSection ? -1 : i; render(); } },
        h('b', {}, s.name), h('span', {}, `${(s.end - s.start) / 4} comp.`)));
    });
    void total;
    const s = p.sections[selSection];
    const actions = s ? h('div', { class: 'sec-actions' },
      h('span', {}, `Parte selecionada: `, h('b', {}, s.name)),
      h('button', { class: 'btn small', title: 'Toca de novo essa parte logo depois dela', onclick: () => op(() => S.duplicateRange(proj, s.start, s.end, s.name.replace(/\s\d+$/, '') + ' (repetido)')) }, '⧉ Repetir mais uma vez'),
      h('button', { class: 'btn small', onclick: () => { if (confirm(`Tirar "${s.name}" da música?`)) op(() => { S.deleteRange(proj, s.start, s.end); selSection = -1; }); } }, 'Tirar esta parte'),
      h('button', { class: 'btn small', onclick: () => op(() => { S.moveSection(proj, selSection, -1); selSection = Math.max(0, selSection - 1); }) }, '◀︎ Mover antes'),
      h('button', { class: 'btn small', onclick: () => op(() => { S.moveSection(proj, selSection, 1); selSection = Math.min(proj.sections.length - 1, selSection + 1); }) }, 'Mover depois ▶︎'),
      h('button', { class: 'btn small', onclick: () => { const n = prompt('Nome da parte:', s.name); if (n) { s.name = n; markDirty(); render(); } } }, 'Renomear'),
      h('button', { class: 'btn small', onclick: () => playFrom(s.start, { start: s.start, end: s.end }) }, 'Ouvir em loop'),
      h('span', { class: 'lbl sep' }, 'Efeito só nesta parte:'),
      ...[['Nenhum', null], ['Abafado', { filter: -0.6 }], ['Fino', { filter: 0.55 }], ['Eco', { echo: 0.5 }], ['Reverb', { reverb: 0.6 }]].map(([lbl, fx]) =>
        h('button', { class: 'btn small ghost', onclick: () => op(() => sectionFx(s, fx)) }, lbl)),
    ) : h('div', { class: 'muted small sec-hint' }, 'Clique numa parte para repetir, tirar, mudar de lugar ou pôr efeito só nela. As partes foram detectadas automaticamente pela energia da música e pela voz.');
    return h('div', { class: 'panel sec-panel' }, h('h3', {}, 'Partes da música (arranjo) ', h('span', { class: 'q', dataset: { learn: 'arrangement' } }, '?')), bar, actions);
  }
  function sectionFx(s, fx) {
    S.splitAt(proj, s.start); S.splitAt(proj, s.end);
    for (const t of proj.tracks) for (const c of t.clips) if (c.start >= s.start - 1e-6 && c.start + c.len <= s.end + 1e-6) c.fx = fx ? { ...fx } : null;
  }
  function op(fn) { const wasPlaying = S.player.playing; stopPlay(); fn(); markDirty(); render(); if (wasPlaying) playFrom(0); }

  // ----- linha do tempo -----
  function drawTimeline() {
    const el = $('#st-timeline');
    if (!el) return;
    const p = proj;
    el.innerHTML = '';
    const total = Math.max(S.lengthBeats(p), 16) + 16;
    const width = total * pxPerBeat;
    const ruler = h('div', { class: 'st-ruler', style: `width:${width}px` });
    for (let b = 0; b < total; b += 4) {
      const bar = b / 4 + 1;
      if (pxPerBeat * 4 < 24 && bar % 4 !== 1) continue;
      ruler.append(h('span', { style: `left:${b * pxPerBeat}px` }, String(bar)));
    }
    for (const s of p.sections) ruler.append(h('i', { class: 'sec-mark', style: `left:${s.start * pxPerBeat}px` }, s.name));
    ruler.addEventListener('pointerdown', (e) => { const r = ruler.getBoundingClientRect(); const beat = Math.round((e.clientX - r.left) / pxPerBeat); playFrom(Math.max(0, beat)); });
    const lanes = h("div", { class: "st-lanes", style: `width:${width}px;--bw:${pxPerBeat * 4}px` });
    const heads = h('div', { class: 'st-heads' }, h('div', { class: 'st-head-ruler' }, 'Faixas'));
    for (const t of p.tracks) {
      heads.append(trackHead(t));
      const lane = h('div', { class: 'st-lane' });
      for (const c of t.clips) lane.append(clipEl(t, c));
      lane.addEventListener('pointerdown', (e) => { if (e.target === lane) { sel = null; refreshSel(); } });
      lanes.append(lane);
    }
    const playhead = h('div', { id: 'st-playhead', class: 'st-playhead' });
    const scroller = h('div', { class: 'st-scroll' }, ruler, lanes, playhead);
    el.append(heads, scroller);
    updatePlayhead();
  }

  function trackHead(t) {
    const vol = h('input', { type: 'range', min: 0, max: 1, step: 0.01, value: t.vol, title: 'Volume' });
    vol.addEventListener('input', () => { t.vol = +vol.value; S.player.refreshMix(proj); markDirty(); });
    const fxSel = (k, label) => { const r = h('input', { type: 'range', min: k === 'filter' ? -1 : 0, max: 1, step: 0.05, value: t.fx[k] || 0, title: label }); r.addEventListener('change', () => { t.fx[k] = +r.value; markDirty(); if (S.player.playing) playFrom(S.player.position()); }); r.addEventListener('dblclick', () => { t.fx[k] = 0; r.value = 0; markDirty(); }); return h('label', { class: 'mini-fx' }, label, r); };
    return h('div', { class: 'st-head', style: `--c:${kc(t.kind)}` },
      h('div', { class: 'st-tname' }, h('b', { title: t.name }, t.name),
        h('button', { class: `btn small ${t.mute ? 'on' : ''}`, title: 'Silenciar', onclick: () => { t.mute = !t.mute; S.player.refreshMix(proj); markDirty(); drawTimeline(); } }, 'M'),
        h('button', { class: `btn small ${t.solo ? 'on' : ''}`, title: 'Ouvir só esta', onclick: () => { t.solo = !t.solo; S.player.refreshMix(proj); markDirty(); drawTimeline(); } }, 'S'),
        h('button', { class: 'btn small ghost', title: 'Apagar faixa', onclick: () => { if (confirm(`Apagar a faixa "${t.name}"?`)) { proj.tracks.splice(proj.tracks.indexOf(t), 1); markDirty(); render(); } } }, '✕')),
      h('div', { class: 'st-tctl' }, vol, fxSel('filter', 'Filtro'), fxSel('echo', 'Eco'), fxSel('reverb', 'Rev')));
  }

  const peaksCache = new Map();
  async function drawClipWave(cv, c) {
    let buf = peaksCache.get(c.src);
    if (!buf) { buf = await DJ.sources.get(c.src); if (!buf) return; peaksCache.set(c.src, buf); }
    const g = cv.getContext('2d');
    const W = cv.width = Math.max(2, cv.clientWidth), H = cv.height = cv.clientHeight || 40;
    const d = buf.getChannelData(0), sr = buf.sampleRate;
    const bs = S.beatSec(proj);
    const t0 = c.offset, t1 = c.offset + c.len * bs;
    g.fillStyle = DJ.theme ? DJ.theme.rgba("texto", 0.55) : "rgba(128,128,128,0.55)";
    for (let x = 0; x < W; x++) {
      const a = Math.floor((t0 + (t1 - t0) * x / W) * sr), b = Math.floor((t0 + (t1 - t0) * (x + 1) / W) * sr);
      let mx = 0; for (let i = a; i < b && i < d.length; i += 8) { const v = Math.abs(d[i]); if (v > mx) mx = v; }
      const hh = Math.max(1, mx * H * 0.9); g.fillRect(x, (H - hh) / 2, 1, hh);
    }
  }

  function clipEl(t, c) {
    const el = h('div', { class: `st-clip ${sel?.clip === c ? 'sel' : ''} ${c.fx ? 'has-fx' : ''}`, style: `left:${c.start * pxPerBeat}px;width:${Math.max(4, c.len * pxPerBeat)}px;--c:${kc(t.kind)}`, title: c.name || '' },
      h('canvas'), h('span', { class: 'clip-name' }, c.name || ''), h('i', { class: 'h-l' }), h('i', { class: 'h-r' }));
    requestAnimationFrame(() => drawClipWave(el.querySelector('canvas'), c));
    el.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      sel = { track: t, clip: c }; refreshSel();
      const mode = e.target.classList.contains('h-l') ? 'l' : e.target.classList.contains('h-r') ? 'r' : 'move';
      const x0 = e.clientX, s0 = c.start, l0 = c.len, o0 = c.offset;
      const snap = (v) => (e.altKey ? Math.round(v * 4) / 4 : Math.round(v));
      el.setPointerCapture(e.pointerId);
      const move = (ev) => {
        const db = (ev.clientX - x0) / pxPerBeat;
        if (mode === 'move') c.start = Math.max(0, snap(s0 + db));
        else if (mode === 'r') c.len = Math.max(0.25, snap(l0 + db));
        else { const nd = Math.min(l0 - 0.25, Math.max(-s0, snap(db))); c.start = s0 + nd; c.len = l0 - nd; c.offset = Math.max(0, o0 + nd * S.beatSec(proj)); }
        el.style.left = `${c.start * pxPerBeat}px`; el.style.width = `${c.len * pxPerBeat}px`;
      };
      const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); if (c.start !== s0 || c.len !== l0) { markDirty(); drawTimeline(); } };
      el.addEventListener('pointermove', move); el.addEventListener('pointerup', up);
    });
    return el;
  }

  function refreshSel() {
    document.querySelectorAll('.st-clip.sel').forEach((e) => e.classList.remove('sel'));
    const cp = $('#st-clip-panel'); if (cp) cp.replaceWith(clipPanel());
    if (sel) drawTimeline();
  }

  function clipPanel() {
    if (!sel) return h('div', { id: 'st-clip-panel', class: 'panel muted small' }, 'Dica: clique num bloco da linha do tempo para editar. Arraste para mover (com Alt = ajuste fino) e puxe as bordas para cortar o começo ou o fim.');
    const { track: t, clip: c } = sel;
    const gain = h('input', { type: 'range', min: 0, max: 2, step: 0.05, value: c.gain ?? 1 });
    gain.addEventListener('change', () => { c.gain = +gain.value; markDirty(); });
    const isVoice = ['vocal', 'voice'].includes(t.kind);
    return h('div', { id: 'st-clip-panel', class: 'panel clip-panel' },
      h('b', {}, `Bloco: ${c.name || t.name}`),
      h('button', { class: 'btn small', title: 'Corta este bloco em dois na posição da agulha', onclick: () => { const r = S.splitClip(proj, t, c, Math.round(S.player.position())); if (!r) toast('Coloque a agulha (clique na régua) dentro do bloco.'); else { markDirty(); drawTimeline(); } } }, 'Dividir na agulha'),
      h('button', { class: 'btn small', onclick: () => { t.clips.push({ ...c, id: DJ.sources.uid(), start: c.start + c.len }); markDirty(); drawTimeline(); } }, '⧉ Duplicar'),
      h('button', { class: 'btn small', onclick: () => { t.clips.splice(t.clips.indexOf(c), 1); sel = null; markDirty(); drawTimeline(); refreshSel(); } }, 'Apagar Apagar'),
      h('label', {}, 'Volume ', gain),
      h('span', { class: 'lbl sep' }, 'Efeito no bloco:'),
      ...[['Nenhum', null], ['Abafado', { filter: -0.6 }], ['Fino', { filter: 0.55 }], ['Eco', { echo: 0.5 }], ['Reverb', { reverb: 0.6 }]].map(([lbl, fx]) => h('button', { class: 'btn small ghost', onclick: () => { c.fx = fx; markDirty(); drawTimeline(); } }, lbl)),
      isVoice ? h('button', { class: 'btn small primary', onclick: () => processClip(t, c) }, 'Tratar voz (autotune, limpar...)') : null);
  }

  async function processClip(t, c) {
    const ctl = DJ.app.voiceControls({ key: proj.key });
    ctl.st.clean = false;
    const go = h('button', { class: 'btn primary' }, 'Aplicar');
    const d = DJ.app.modal('Tratar a voz deste bloco', h('div', {}, ctl.el, h('p', { class: 'muted small' }, 'Cria uma cópia tratada; o original continua guardado.'), go));
    go.onclick = async () => {
      d.close();
      const prog = DJ.app.progress('Tratando a voz...');
      try {
        const src = await DJ.sources.get(c.src);
        const bs = S.beatSec(proj);
        const piece = DJ.dsp.slice(src, c.offset, c.offset + c.len * bs);
        const out = await DJ.app.processVoice(piece, { ...ctl.st, bpm: proj.bpm });
        const id = await DJ.sources.add(out, { name: `${c.name || 'Voz'} (tratada)`, kind: 'voice' });
        c.src = id; c.offset = 0; c.name = `${c.name || 'Voz'} `;
        markDirty(); drawTimeline();
      } catch (e) { toast(e.message); }
      prog.close();
    };
  }

  // ----- adicionar coisas -----
  function fxTrack() { return proj.tracks.find((t) => t.kind === 'fx') || S.addTrack(proj, { name: 'Efeitos sonoros', kind: 'fx' }); }
  async function addFx() {
    const items = DJ.fxsounds.ids().map((id) => ({ label: DJ.fxsounds.LIST[id].name, sub: 'clique em ▶︎ para ouvir antes', value: id }));
    const box = h('div', { class: 'pick-list' });
    let chosen = null;
    const d = DJ.app.modal('Efeito sonoro (entra na posição da agulha)', box);
    for (const it of items) box.append(h('div', { class: 'pick-row' },
      h('button', { class: 'btn small', onclick: () => DJ.fxsounds.play(it.value, DJ.engine.getCtx().destination) }, '▶︎'),
      h('button', { class: 'pick-item', onclick: () => { chosen = it.value; d.close(); } }, h('b', {}, it.label))));
    d.addEventListener('close', async () => {
      if (!chosen) return;
      const buf = await DJ.fxsounds.get(chosen);
      const id = await DJ.sources.add(buf, { name: DJ.fxsounds.LIST[chosen].name, kind: 'fx' });
      const at = Math.round(S.player.position());
      S.addClip(fxTrack(), { src: id, start: at, offset: 0, len: Math.ceil(buf.duration / S.beatSec(proj)), name: DJ.fxsounds.LIST[chosen].name });
      markDirty(); drawTimeline();
      toast('Efeito adicionado na posição da agulha. Arraste para ajustar.');
    });
  }
  async function addVoice() {
    const startBeat = Math.round(S.player.position());
    const res = await DJ.app.recordVoiceDialog({ key: proj.key, bpm: proj.bpm, onStart: () => playFrom(startBeat), onStop: () => stopPlay() });
    if (!res) return;
    const id = await DJ.sources.add(res.buffer, { name: res.name, kind: 'voice' });
    const t = S.addTrack(proj, { name: res.name, kind: 'voice' });
    S.addClip(t, { src: id, start: startBeat, offset: 0, len: Math.ceil(res.buffer.duration / S.beatSec(proj)), name: res.name });
    markDirty(); render();
  }
  async function addPart() {
    const tr = await DJ.app.pickTrack('Pegar uma parte de qual música?', DJ.library.tracks.filter((t) => t.analysis && DJ.library.canRemix(t)));
    if (!tr) return;
    const part = await DJ.app.pickFromList('Qual parte?', ['vocals', 'instrumental', 'drums', 'bass', 'other', 'full'].map((k) => ({ label: k === 'full' ? 'Música inteira' : DJ.stems.NAMES[k], value: k })));
    if (!part) return;
    const prog = DJ.app.progress('Preparando...');
    try {
      const a = tr.analysis;
      const buf = part === 'full' ? await DJ.library.getBuffer(tr) : (await DJ.stems.get(tr, { onProgress: prog.update }))[part];
      let ratio = proj.bpm / a.bpm; if (ratio > 1.4) ratio /= 2; else if (ratio < 0.7) ratio *= 2;
      let semis = 0;
      if (a.key && proj.key && part !== 'drums') { const mA = proj.key.minor ? (proj.key.pc + 3) % 12 : proj.key.pc, mB = a.key.minor ? (a.key.pc + 3) % 12 : a.key.pc; semis = ((mA - mB) % 12 + 12) % 12; if (semis > 6) semis -= 12; }
      prog.update({ text: `Ajustando para ${proj.bpm} BPM e para o tom do projeto (${semis} semitons)...`, p: 0.6 });
      const out = Math.abs(ratio - 1) < 0.002 && !semis ? buf : await DJ.dsp.stretchPitch(buf, ratio, semis);
      const id = await DJ.sources.add(out, { name: `${tr.title} — ${part}`, kind: 'inst' });
      const t = S.addTrack(proj, { name: `${tr.title} (${part === 'full' ? 'inteira' : DJ.stems.NAMES[part].split(' ')[0]})`, kind: part === 'vocals' ? 'vocal' : 'inst' });
      const off = a.firstBeat / ratio;
      S.addClip(t, { src: id, start: Math.round(S.player.position() / 4) * 4, offset: off, len: Math.floor((out.duration - off) / S.beatSec(proj) / 4) * 4 });
      proj.sourceTracks = [...new Set([...(proj.sourceTracks || []), tr.id])];
      markDirty(); render();
    } catch (e) { toast(e.message); }
    prog.close();
  }
  async function addBeat() {
    const sid = await DJ.app.pickFromList('Batida de qual estilo?', ST.list().map((id) => ({ label: ST.S[id].name, sub: `${ST.S[id].family} · fica em ${proj.bpm} BPM, no tom do projeto`, value: id })));
    if (!sid) return;
    const prog = DJ.app.progress('Criando a batida...');
    try {
      const pat = DJ.seq.generateIdea(sid, { key: proj.key, bpm: proj.bpm, seed: Date.now() });
      const total = Math.max(32, Math.ceil(S.lengthBeats(proj) / 4) * 4);
      const bars = total / 4;
      const buf = await DJ.seq.render(pat, bars, { tail: 0 });
      const id = await DJ.sources.add(DJ.dsp.slice(buf, 0, bars * 4 * 60 / proj.bpm), { name: `Batida ${ST.S[sid].name}`, kind: 'beat' });
      const t = S.addTrack(proj, { name: `Batida ${ST.S[sid].name}`, kind: 'beat' });
      t.vol = 0.75;
      S.addClip(t, { src: id, start: 0, offset: 0, len: total });
      if (!proj.styleId) { proj.styleId = sid; proj.genre = ST.S[sid].name; }
      markDirty(); render();
    } catch (e) { toast(e.message); }
    prog.close();
  }
  async function splitStems() {
    const t = proj.tracks.find((x) => x.kind === 'song');
    const tr = DJ.library.byId(t.songId || (t.clips[0]?.src || '').replace('track:', ''));
    if (!tr) return toast('Música original não encontrada.');
    const prog = DJ.app.progress('Separando os instrumentos...');
    try {
      await DJ.stems.get(tr, { onProgress: prog.update });
      for (const part of ['vocals', 'drums', 'bass', 'other']) {
        const nt = S.addTrack(proj, { name: DJ.stems.NAMES[part].split(' ')[0], kind: part === 'vocals' ? 'vocal' : 'inst' });
        nt.clips = t.clips.map((c) => ({ ...c, id: DJ.sources.uid(), src: `stem:${tr.id}:${part}` }));
      }
      proj.tracks.splice(proj.tracks.indexOf(t), 1);
      markDirty(); render();
      toast('Pronto: agora cada instrumento é uma faixa. Use M (silenciar) e S (solo) para ouvir separado.', 6000);
    } catch (e) { toast(e.message, 8000); }
    prog.close();
  }

  // ----- tocar -----
  async function playFrom(beat, loop = null) {
    await S.player.play(proj, beat, loop);
    S.player.onEnd = () => { setPlayBtn(); };
    setPlayBtn();
    cancelAnimationFrame(raf);
    const tick = () => { updatePlayhead(); if (S.player.playing) raf = requestAnimationFrame(tick); };
    tick();
  }
  function stopPlay() { S.player.stop(); cancelAnimationFrame(raf); setPlayBtn(); updatePlayhead(); }
  function togglePlay() { S.player.playing ? stopPlay() : playFrom(S.player.startBeat || 0); }
  function setPlayBtn() { const b = $('#st-play'); if (b) b.textContent = S.player.playing ? '■ Parar' : '▶︎ Tocar'; }
  function updatePlayhead() {
    const ph = $('#st-playhead'); if (!ph || !proj) return;
    const pos = S.player.position();
    ph.style.left = `${pos * pxPerBeat}px`;
    const t = $('#st-pos'); if (t) t.textContent = `${fmtTime(pos * S.beatSec(proj))} · compasso ${Math.floor(pos / 4) + 1}`;
  }

  // ----- finalizar -----
  async function finish() {
    const p = proj;
    const name = h('input', { type: 'text', value: p.name });
    const sections = await DJ.myremixes.sectionNames();
    const genre = h('input', { type: 'text', value: p.genre || 'Meus remixes', list: 'genre-list' });
    const dl = h('datalist', { id: 'genre-list' }, ...sections.map((s) => h('option', { value: s })));
    const fmt = h('select', {}, h('option', { value: 'mp3' }, 'MP3 (leve)'), h('option', { value: 'wav' }, 'WAV (qualidade máxima)'));
    const toLib = h('input', { type: 'checkbox', checked: true });
    const toDl = h('input', { type: 'checkbox' });
    const toSp = h('input', { type: 'checkbox', checked: !!DJ.exporter.folderName });
    const usesPreview = (p.sourceTracks || []).some((id) => DJ.library.isPreview(id));
    if (usesPreview) { toDl.checked = false; toDl.disabled = true; toSp.checked = false; toSp.disabled = true; toLib.disabled = true; }
    const go = h('button', { class: 'btn primary big' }, 'Finalizar');
    const d = DJ.app.modal('✓ Finalizar música', h('div', { class: 'finish' },
      h('label', {}, 'Nome ', name),
      h('label', {}, 'Seção / gênero em "Meus remixes" ', h('span', { class: 'q', dataset: { learn: 'genresections' } }, '?'), genre, dl),
      h('label', {}, 'Formato ', fmt),
      h('label', { class: 'switch' }, toLib, ' Guardar em "Meus remixes" (toca no app)'),
      h('label', { class: 'switch' }, toSp, ` Salvar na pasta do Spotify ${DJ.exporter.folderName ? `(${DJ.exporter.folderName})` : '(escolha a pasta em Meus remixes)'}`),
      h('label', { class: 'switch' }, toDl, ' Baixar o arquivo'),
      usesPreview ? h("p", { class: "muted small" }, "Este remix usa prévias de 30 segundos das suas playlists, então ele fica só dentro do app (para ouvir em Meus remixes). Para baixar ou levar ao Spotify, use músicas que você tenha como arquivo.") : null,
      go));
    go.onclick = async () => {
      d.close();
      p.name = name.value || p.name; p.genre = genre.value || 'Meus remixes';
      await S.save(p);
      const prog = DJ.app.progress('Renderizando a música inteira...');
      try {
        const buf = await S.render(p);
        prog.update({ text: 'Convertendo...', p: 0.7 });
        const blob = await DJ.exporter.encode(buf, fmt.value);
        const file = `${DJ.exporter.safeName(p.name)}.${fmt.value}`;
        if (toLib.checked) await DJ.myremixes.add({ name: p.name, genre: p.genre, preview: usesPreview, credits: (p.sourceTracks || []).map((id) => DJ.library.byId(id)).filter((t) => t?.source === "jamendo").map((t) => `${t.artist} — ${t.title} (${DJ.jamendo.licenseName(t.license)}, Jamendo)`), styleId: p.styleId, projectId: p.id, sourceTracks: p.sourceTracks || [], blob, duration: buf.duration, format: fmt.value });
        if (toSp.checked) { try { await DJ.exporter.saveToFolder(blob, file); } catch (e) { toast('Pasta do Spotify: ' + e.message, 6000); } }
        if (toDl.checked) DJ.exporter.download(blob, file);
        DJ.taste.record('export', { styleId: p.styleId, bpm: p.bpm });
        prog.close();
        toast(`"${p.name}" finalizada! ${toLib.checked ? 'Está em Meus remixes.' : ''}`, 6000);
      } catch (e) { prog.close(); toast('Erro: ' + e.message, 8000); console.error(e); }
    };
  }

  // =================== "Fazer minha versão": você canta a música por cima de uma batida nova ===================
  // Monta a batida no BPM e no TOM da música original (para cantar no mesmo tom), dividida em partes,
  // com uma faixa vazia para a sua voz, a prévia original como guia e um tutorial passo a passo.
  async function coverFromSearch(q) {
    const prog = DJ.app.progress(`Procurando "${q}"...`);
    try {
      const res = await DJ.discover.itunes(q, 6);
      const r = res.find((x) => !/acústico|acustico/i.test(x.name)) || res[0];
      if (!r) throw new Error('Não achei essa música.');
      prog.update({ text: `Ouvindo a prévia de "${r.name}" para medir BPM e tom...`, p: 0.4 });
      const ref = await DJ.discover.analyze(r);
      const tr = await DJ.library.addPreview(ref);
      await DJ.library.analyzeTrack(tr);
      DJ.covers.ensure(tr);
      prog.close();
      coverStart(tr);
    } catch (e) { prog.close(); toast(e.message, 7000); }
  }

  async function coverStart(tr) {
    if (!tr.analysis) { const prog = DJ.app.progress('Analisando a música...'); try { await DJ.library.analyzeTrack(tr); } catch (e) { prog.close(); return toast(e.message); } prog.close(); }
    const a = tr.analysis;
    const ki = keyInfo(a.key);
    const recs0 = DJ.taste.recommendStyles({ bpm: a.bpm, key: a.key }, 6).filter((r) => r.id !== "batidao");
    const recs = [{ id: "batidao", fit: ST.fitTempo("batidao", a.bpm) }, ...recs0.slice(0, 3)];
    let previewing = null;
    const stopPrev = () => { if (previewing) { try { previewing.stop(); } catch (e) {} previewing = null; } };
    const card = (rec) => {
      const s = ST.S[rec.id];
      const pv = h('button', { class: 'btn small' }, 'Ouvir a batida');
      pv.onclick = async () => {
        stopPrev(); pv.textContent = '...';
        const pat = DJ.seq.generateIdea(rec.id, { key: a.key || s.key, bpm: rec.fit.bpm, seed: 11 });
        const buf = await DJ.seq.render(pat, 4, { tail: 0.3 });
        const c = DJ.engine.getCtx(); previewing = c.createBufferSource(); previewing.buffer = buf; previewing.connect(c.destination); previewing.start();
        pv.textContent = 'Ouvir a batida';
      };
      return h('div', { class: 'style-card' }, h('div', { class: 'sc-head' }, h('b', {}, s.name)), h('p', { class: 'muted small' }, `${rec.fit.bpm} BPM · ${s.simple}`),
        h('div', { class: 'row' }, pv, h('button', { class: 'btn primary small', onclick: () => { stopPrev(); d.close(); buildCover(tr, rec.id); } }, 'Usar este')));
    };
    const d = DJ.app.modal(`Sua versão de "${tr.title}"`, h('div', { class: 'wizard' },
      h('p', {}, `Você vai cantar "${tr.title}" (${tr.artist}) por cima de uma batida nova, feita pelo app no mesmo tom da original${ki ? ` (${ki.namePt})` : ''}, para a sua voz encaixar. Escolha o estilo:`),
      h('div', { class: 'style-cards' }, ...recs.map(card)),
      h("hr"),
      h("div", { class: "row" }, h("b", {}, "Ou use a batida de outra música como base"),
        h("button", { class: "btn primary", onclick: async () => {
          stopPrev(); d.close();
          const ref = await DJ.app.pickOrSearch("Usar a batida de qual música? (ex.: Resenha dos Amigos)");
          if (!ref) return;
          const prog = DJ.app.progress(`Escutando a bateria de "${ref.title}"...`);
          try { const pat = DJ.groove.applyKit(await DJ.groove.fromTrack(ref, { onProgress: prog.update }), "batidao"); prog.close(); buildCover(tr, DJ.groove.nearestStyle(pat.bpm), pat); }
          catch (e) { prog.close(); toast(e.message, 7000); }
        } }, "Escolher a música da batida"))), { wide: true });
    d.addEventListener('close', stopPrev);
  }

  // Partes típicas de uma música, ajustadas ao tamanho da original.
  function coverSections(totalBars) {
    const base = [['Introdução', 4], ['Verso 1', 16], ['Refrão', 16], ['Verso 2', 16], ['Refrão 2', 16], ['Ponte', 8], ['Refrão final', 16], ['Final', 4]];
    const sum = base.reduce((s, x) => s + x[1], 0);
    const k = totalBars / sum;
    let at = 0;
    return base.map(([name, bars]) => {
      const b = Math.max(4, Math.round((bars * k) / 4) * 4);
      const sec = { id: DJ.sources.uid(), name, start: at * 4, end: (at + b) * 4 };
      at += b;
      return sec;
    });
  }

  async function buildCover(tr, styleId, base = null) {
    const prog = DJ.app.progress("Montando a sua versão...");
    try {
      const a = tr.analysis;
      // com batida de outra música: fica na velocidade da música que você vai cantar (ou dobro/metade, o mais perto da batida)
      let fit = ST.fitTempo(styleId, a.bpm);
      if (base) { const c = [a.bpm, a.bpm * 2, a.bpm / 2].sort((x, y) => Math.abs(x - base.bpm) - Math.abs(y - base.bpm))[0]; fit = { bpm: Math.round(c * 10) / 10, factor: c / a.bpm, change: 1 }; }
      const baseName = base ? `batida de ${(base.source?.title || "outra música").replace(/\s*[(\[].*$/, "")}` : ST.S[styleId].name;
      const durSec = (tr.durationMs ? tr.durationMs / 1000 : 180);
      const totalBars = Math.max(32, Math.round(durSec * fit.bpm / 240));
      const p = S.newProject({ name: `Minha versão de ${tr.title} (${baseName})`, bpm: fit.bpm, key: a.key || ST.S[styleId].key, styleId });
      p.genre = base ? "Minhas versões" : ST.S[styleId].name;
      p.sourceTracks = [];
      p.cover = { trackId: tr.id, title: tr.title, artist: tr.artist, durSec, rate: fit.bpm / (a.bpm * (fit.factor || 1)), offset: 0, autotune: "leve", done: {} };
      p.sections = coverSections(totalBars);
      const pat = base ? { ...JSON.parse(JSON.stringify(base)), bpm: fit.bpm, key: { ...p.key } } : DJ.seq.generateIdea(styleId, { key: p.key, bpm: fit.bpm, seed: Date.now() });
      if (!pat.melody) pat.melody = { inst: "keys", vol: 0.4, notes: Array(64).fill(null), mute: true };
      p.pattern = pat;
      const bt = S.addTrack(p, { name: base ? `Batida (${baseName.replace("batida de ", "")})` : `Batida ${baseName}`, kind: 'beat' });
      bt.vol = 0.7;
      const cache = new Map();
      let k = 0;
      for (const sec of p.sections) {
        prog.update({ text: `Criando a batida: ${sec.name}...`, p: 0.1 + 0.7 * (k++ / p.sections.length) });
        const bars = Math.ceil((sec.end - sec.start) / 4);
        const v = variantFor(sec.name.replace(/ \d$/, '').replace(' final', ''), pat);
        const ck = JSON.stringify([v.drums.map((x) => x.inst), !!v.melody.mute, !!v.bass?.mute, !!v.chords?.mute, bars]);
        if (!cache.has(ck)) {
          const buf = await DJ.seq.render(v, bars, { tail: 0 });
          cache.set(ck, await DJ.sources.add(DJ.dsp.slice(buf, 0, bars * 4 * 60 / p.bpm), { name: `Batida ${sec.name}`, kind: 'beat' }));
        }
        S.addClip(bt, { src: cache.get(ck), start: sec.start, offset: 0, len: sec.end - sec.start, name: sec.name });
      }
      // guia: a prévia original, na velocidade da batida (fica silenciada; ligue para cantar junto)
      prog.update({ text: 'Preparando a música original como guia...', p: 0.85 });
      try {
        const orig = await DJ.library.getBuffer(tr);
        const change = fit.bpm / (a.bpm * fit.factor);
        const guide = Math.abs(change - 1) < 0.002 ? orig : await DJ.dsp.stretchPitch(orig, change, 0);
        const gt = S.addTrack(p, { name: 'Original (guia)', kind: 'song' });
        gt.mute = true;
        const ch = p.sections.find((s) => s.name === 'Refrão');
        S.addClip(gt, { src: await DJ.sources.add(guide, { name: `Guia — ${tr.title}`, kind: 'song' }), start: ch ? ch.start : 0, offset: 0, len: Math.floor(guide.duration / S.beatSec(p)), name: 'Prévia original (30 s)' });
      } catch (e) { /* sem guia, segue */ }
      S.addTrack(p, { name: 'Sua voz', kind: 'voice' });
      await S.save(p);
      DJ.taste.record('create', { styleId, trackId: tr.id, bpm: fit.bpm });
      prog.close();
      open(p);
      // e já deixa pronto o remix da prévia de 30 s, em segundo plano
      previewRemix(tr, styleId);
    } catch (e) { prog.close(); toast('Erro ao montar: ' + e.message, 8000); console.error(e); }
  }

  async function previewRemix(tr, styleId) {
    try {
      toast('Preparando também o remix da prévia de 30 s, em segundo plano...', 5000);
      const stems = await DJ.stems.get(tr);
      const p = await buildStyleRemix(tr, stems, styleId, Date.now(), { quiet: true });
      if (proj && proj.cover && p) { proj.cover.previewRemixId = p.id; await S.save(proj); if (root().querySelector('.cover-tut')) render(); }
      toast('Remix da prévia pronto! Está no passo 7 do tutorial e em Meus projetos.', 6000);
    } catch (e) { toast('Não consegui montar o remix da prévia: ' + e.message, 7000); }
  }

  // Grava a sua voz a partir de uma parte, com a batida tocando.
  async function recordFrom(beat, label) {
    const res = await DJ.app.recordVoiceDialog({ key: proj.key, bpm: proj.bpm, onStart: () => playFrom(Math.max(0, beat - 4)), onStop: () => stopPlay() });
    if (!res) return;
    const id = await DJ.sources.add(res.buffer, { name: res.name, kind: 'voice' });
    let t = proj.tracks.find((x) => x.name === 'Sua voz') || S.addTrack(proj, { name: 'Sua voz', kind: 'voice' });
    // a gravação começa 1 compasso antes da parte (contagem); o clipe acompanha
    S.addClip(t, { src: id, start: Math.max(0, beat - 4), offset: 0, len: Math.ceil(res.buffer.duration / S.beatSec(proj)), name: label || res.name });
    proj.cover.done.gravou = true;
    markDirty(); await S.save(proj); render();
  }

  // =================== Karaokê: a letra passa na tela e você grava por cima ===================
  // A letra vem na hora de um banco de letras aberto (LRCLIB) e fica guardada só no seu app.
  const cleanTitle = (s) => (s || '').replace(/\s*[(\[].*?[)\]]/g, '').trim();
  async function fetchLyrics(c) {
    const q = new URLSearchParams({ track_name: cleanTitle(c.title), artist_name: c.artist || '' });
    const r = await fetch(`https://lrclib.net/api/search?${q}`);
    const list = await r.json();
    if (!Array.isArray(list) || !list.length) return null;
    const dur = c.durSec || 0;
    const best = list.filter((x) => x.syncedLyrics).sort((a, b) => Math.abs(a.duration - dur) - Math.abs(b.duration - dur))[0] || list[0];
    if (best.syncedLyrics) {
      const lines = [];
      for (const ln of best.syncedLyrics.split('\n')) {
        const m = ln.match(/^\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)$/);
        if (m) lines.push({ t: +m[1] * 60 + +m[2], text: m[3] });
      }
      return { synced: true, lines };
    }
    return { synced: false, lines: (best.plainLyrics || '').split('\n').filter(Boolean).map((text) => ({ t: null, text })) };
  }

  let kara = { raf: 0, rec: false, manual: 0 };
  function lyricIndex(c, sec) {
    const L = c.lyrics?.lines || [];
    let i = -1;
    for (let k = 0; k < L.length; k++) { if (L[k].t == null) break; if (L[k].t / c.rate + (c.offset || 0) <= sec) i = k; else break; }
    return i;
  }
  function drawLyrics() {
    const c = proj?.cover, box = $('#kara-lines');
    if (!c || !box) return;
    const L = c.lyrics?.lines || [];
    const sec = S.player.position() * S.beatSec(proj);
    const i = c.lyrics?.synced ? lyricIndex(c, sec) : kara.manual;
    if (box.dataset.i === String(i)) return;
    box.dataset.i = String(i);
    box.innerHTML = '';
    const show = (k, cls) => { if (k >= 0 && k < L.length) box.append(h('div', { class: `kl ${cls}` }, L[k].text || '♪')); else box.append(h('div', { class: `kl ${cls}` }, '')); };
    if (i < 0) { const first = L.find((x) => x.t != null); const wait = first ? Math.max(0, first.t / c.rate + (c.offset || 0) - sec) : 0; box.append(h('div', { class: 'kl cur' }, S.player.playing && wait > 0 ? `Prepare-se... ${Math.ceil(wait)}` : 'Aperte Ensaiar ou Gravar'), h('div', { class: 'kl next' }, L[0]?.text || '')); return; }
    show(i - 1, 'prev'); show(i, 'cur'); show(i + 1, 'next'); show(i + 2, 'next2');
  }
  function karaLoop() { cancelAnimationFrame(kara.raf); const f = () => { drawLyrics(); updatePlayhead(); if (S.player.playing) kara.raf = requestAnimationFrame(f); }; f(); }

  async function karaPlay() { await playFrom(0); karaLoop(); }
  async function karaRecord(btn, status) {
    const c = proj.cover;
    if (!kara.rec) {
      try { await DJ.recorder.start(); } catch (e) { status.textContent = 'Não consegui usar o microfone: ' + e.message; return; }
      kara.rec = true; btn.textContent = 'Parar'; btn.classList.add('on');
      status.textContent = 'Gravando... cante seguindo a letra. Use fone de ouvido.';
      await playFrom(0); karaLoop();
      S.player.onEnd = () => { if (kara.rec) karaRecord(btn, status); };
      return;
    }
    kara.rec = false; btn.textContent = 'Gravar'; btn.classList.remove('on');
    stopPlay();
    status.textContent = 'Deixando sua voz bonita (limpeza + autotune)...';
    try {
      let voz = await DJ.recorder.stop();
      voz = await DJ.app.processVoice(voz, { clean: true, autotune: c.autotune || 'leve', key: proj.key, bpm: proj.bpm });
      const id = await DJ.sources.add(voz, { name: 'Minha voz', kind: 'voice' });
      const t = proj.tracks.find((x) => x.name === 'Sua voz') || S.addTrack(proj, { name: 'Sua voz', kind: 'voice' });
      t.clips = [];
      S.addClip(t, { src: id, start: 0, offset: 0, len: Math.ceil(voz.duration / S.beatSec(proj)), name: 'Minha voz' });
      c.done.gravou = true;
      markDirty(); await S.save(proj);
      status.textContent = 'Pronto! Clique em "Ouvir minha versão". Se gostou, poste.';
      render();
    } catch (e) { status.textContent = 'Erro: ' + e.message; }
  }

  // Renderiza sem a faixa-guia (a música original não vai junto) e manda para postar ou baixar.
  async function karaPost(status) {
    const c = proj.cover;
    if (!c.done.gravou) { status.textContent = 'Grave sua voz primeiro.'; return; }
    status.textContent = 'Preparando o arquivo...';
    try {
      const copy = JSON.parse(JSON.stringify(proj));
      copy.tracks = copy.tracks.filter((t) => t.name !== 'Original (guia)');
      const buf = await S.render(copy);
      const blob = await DJ.exporter.encode(buf, 'mp3');
      const name = `${DJ.exporter.safeName(`Minha versão de ${cleanTitle(c.title)}`)}.mp3`;
      await DJ.myremixes.add({ name: `Minha versão de ${cleanTitle(c.title)}`, genre: 'Minhas versões', styleId: proj.styleId, projectId: proj.id, sourceTracks: [], blob, duration: buf.duration, format: 'mp3' });
      const file = new File([blob], name, { type: 'audio/mpeg' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: `Minha versão de ${cleanTitle(c.title)}` }).catch(() => {});
        status.textContent = 'Pronto! Também ficou guardada em Meus remixes.';
      } else {
        DJ.exporter.download(blob, name);
        status.textContent = `Baixado: ${name} (pasta Downloads). Também ficou em Meus remixes.`;
      }
      DJ.taste.record('export', { styleId: proj.styleId, bpm: proj.bpm });
    } catch (e) { status.textContent = 'Erro: ' + e.message; }
  }

  function coverPanel() {
    const c = proj.cover;
    const status = h('div', { class: 'kara-status muted' }, c.done.gravou ? 'Sua voz está gravada. Ouça, regrave ou poste.' : '');
    const lines = h('div', { id: 'kara-lines', class: 'kara-lines' }, h('div', { class: 'kl cur' }, c.lyrics ? 'Aperte Ensaiar ou Gravar' : 'Buscando a letra...'));
    const recBtn = h('button', { class: 'kara-rec' }, 'Gravar');
    recBtn.onclick = () => karaRecord(recBtn, status);
    const at = h('select', { title: 'Autotune na sua voz' }, ...[['leve', 'Autotune leve'], ['forte', 'Autotune forte'], ['off', 'Sem autotune']].map(([v, t]) => h('option', { value: v, selected: (c.autotune || 'leve') === v }, t)));
    at.addEventListener('change', () => { c.autotune = at.value; S.save(proj); });
    const off = (d) => h('button', { class: 'btn small ghost', title: d < 0 ? 'A letra está atrasada' : 'A letra está adiantada', onclick: () => { c.offset = Math.round(((c.offset || 0) + d) * 10) / 10; S.save(proj); $('#kara-off').textContent = `${c.offset > 0 ? '+' : ''}${c.offset.toFixed(1)} s`; delete $('#kara-lines').dataset.i; drawLyrics(); } }, d < 0 ? '−' : '+');
    const panel = h('div', { class: 'panel kara' },
      h('div', { class: 'kara-head' }, h('div', {}, h('h2', {}, cleanTitle(c.title)), h('div', { class: 'muted' }, `${c.artist} · na sua versão`))),
      lines,
      h('div', { class: 'kara-ctl' },
        h('button', { class: 'btn', onclick: () => (S.player.playing && !kara.rec ? stopPlay() : karaPlay()) }, 'Ensaiar'),
        recBtn,
        h('button', { class: 'btn', disabled: !c.done.gravou, onclick: () => karaPlay() }, 'Ouvir minha versão'),
        h('button', { class: 'btn primary', disabled: !c.done.gravou, onclick: () => karaPost(status) }, 'Postar')),
      status,
      h('div', { class: 'kara-opts muted small' }, at,
        c.lyrics?.synced ? h('span', { class: 'kara-sync' }, 'Ajustar a letra ', off(-0.5), h('span', { id: 'kara-off' }, `${(c.offset || 0) > 0 ? '+' : ''}${(c.offset || 0).toFixed(1)} s`), off(0.5)) : null,
        c.lyrics && !c.lyrics.synced ? h('button', { class: 'btn small', onclick: () => { kara.manual++; delete $('#kara-lines').dataset.i; drawLyrics(); } }, 'Próxima linha') : null,
        h('button', { class: 'btn small ghost', onclick: () => { kara.edit = !kara.edit; render(); } }, kara.edit ? 'Esconder edição' : 'Editar a música (avançado)')));
    if (!c.lyrics && !c.lyricsTried) {
      c.lyricsTried = true;
      fetchLyrics(c).then((ly) => {
        c.lyrics = ly;
        S.save(proj);
        if (!ly) { const b = $('#kara-lines'); if (b) b.innerHTML = '<div class="kl cur">Não achei a letra dessa música. Cante de memória ou abra a letra no celular.</div>'; return; }
        render();
      }).catch(() => { const b = $('#kara-lines'); if (b) b.innerHTML = '<div class="kl cur">Não consegui buscar a letra agora.</div>'; });
    }
    setTimeout(drawLyrics, 0);
    return panel;
  }

  function onKey(e) {
    if (e.key === ' ') { e.preventDefault(); if (proj) togglePlay(); return true; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { sel.track.clips.splice(sel.track.clips.indexOf(sel.clip), 1); sel = null; markDirty(); drawTimeline(); refreshSel(); return true; }
    return false;
  }

  function show() { if (!proj) home(); }
  function hide() { stopPlay(); }

  return { show, hide, home, open, wizard, withBeat, coverStart, coverFromSearch, onKey, get project() { return proj; } };
})();
