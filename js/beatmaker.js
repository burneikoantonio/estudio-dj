// Tela "Criar beat": grade de quadradinhos (step sequencer), pads ao vivo, estilos prontos,
// ideias automáticas, batida "parecida com uma música", vocal chops e gravação de voz.
window.DJ = window.DJ || {};

DJ.beatmaker = (() => {
  const { $, h, toast } = DJ.util;
  const ST = DJ.styles, SEQ = DJ.seq, INS = DJ.instruments;
  const NOTE = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  const PAD_KEYS = ['1', '2', '3', '4', 'q', 'w', 'e', 'r', 'a', 's', 'd', 'f', 'z', 'x', 'c', 'v'];
  const player = new SEQ.Player();
  let p = null;          // padrão atual
  let editBar = -1;      // -1 = editar todos os compassos
  let curStep = -1;
  let recPads = false;
  let pads = [];         // [{ label, kind: 'inst'|'sample'|'fx', id }]
  let chopIds = [];      // ids de samples (vocal chops / voz gravada)
  let savedId = null;
  const openSecs = {};
  let advanced = false; // modo simples por padrão
  let kitAtual = "acustico";
  let kitEscolhido = false;
  const comKit = (np) => (kitEscolhido ? DJ.groove.applyKit(np, kitAtual) : np);
  const ICON = {
    play: '<svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>',
    stop: '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2.5"/></svg>',
  };
  const previewSamples = new Set();

  // ---------- utilidades ----------
  function chordName(key, deg) {
    const sc = ST.scaleOf(key.minor);
    const r = SEQ.degToSemi(sc, deg), third = SEQ.degToSemi(sc, deg + 2) - r, fifth = SEQ.degToSemi(sc, deg + 4) - r;
    const q = fifth === 6 ? 'dim' : third === 3 ? 'm' : '';
    return NOTE[(key.pc + r) % 12] + q;
  }
  function noteName(key, d) { const m = SEQ.keyRoots(key).mel + SEQ.degToSemi(ST.scaleOf(key.minor), d); return NOTE[m % 12] + (Math.floor(m / 12) - 1); }
  const expand = (str) => (str.length >= 64 ? str : str.repeat(64 / str.length));

  function setPattern(np, keepPlaying = true) {
    p = np;
    if (player.playing && keepPlaying) player.pattern = p;
    rebuildPads();
    render();
  }

  // ---------- tela ----------
  function render() {
    const root = $('#view-beat');
    if (!root) return;
    root.innerHTML = '';
    const s = ST.S[p.styleId] || {};

    const styleSel = h('select', { class: 'bm-style' });
    for (const fam of ST.FAMILIES) {
      const og = h('optgroup', { label: fam });
      ST.list().filter((id) => ST.S[id].family === fam).forEach((id) => og.append(h('option', { value: id, selected: id === p.styleId }, `${ST.S[id].name} (${ST.S[id].range[0]}–${ST.S[id].range[1]})`)));
      styleSel.append(og);
    }
    styleSel.addEventListener("change", () => { setPattern(comKit(ST.toPattern(styleSel.value))); DJ.taste.record('preview', { styleId: styleSel.value }); });

    const bpm = h('input', { type: 'number', min: 50, max: 200, value: p.bpm, class: 'num' });
    bpm.addEventListener('change', () => { p.bpm = Math.max(50, Math.min(200, +bpm.value || 120)); });
    const keySel = h('select', {}, ...NOTE.flatMap((n, pc) => [h('option', { value: `${pc}m`, selected: p.key.pc === pc && p.key.minor }, `${n} menor`), h('option', { value: `${pc}M`, selected: p.key.pc === pc && !p.key.minor }, `${n} maior`)]));
    keySel.addEventListener('change', () => { p.key = { pc: parseInt(keySel.value, 10), minor: keySel.value.endsWith('m') }; render(); });
    const swing = h('input', { type: 'range', min: 0, max: 0.5, step: 0.01, value: p.swing || 0 });
    swing.addEventListener('input', () => { p.swing = +swing.value; });

    const playBtn = h('button', { class: `bm-play ${player.playing ? 'on' : ''}`, title: player.playing ? 'Parar' : 'Tocar', onclick: () => toggle(), html: player.playing ? ICON.stop : ICON.play });

    const somSel = h("label", {}, "Som ", (() => { const s2 = h("select", {}, ...Object.entries(DJ.groove.KITS).map(([k, v]) => h("option", { value: k, selected: k === (p.kit || kitAtual) }, v.name))); s2.addEventListener("change", () => { kitAtual = s2.value; kitEscolhido = true; setPattern(DJ.groove.applyKit(p, s2.value)); }); return s2; })());
    const more = h('details', { class: 'more bm-more' }, h('summary', { class: 'btn' }, 'Mais'),
      h('div', { class: 'more-body bm-more-body' },
        somSel,
        h('label', {}, 'Velocidade (BPM) ', bpm), h('label', {}, 'Tom ', keySel), h('label', {}, 'Balanço ', swing),
        h('button', { class: 'btn small', onclick: likeSong }, 'Parecida com uma música'),
        h('button', { class: 'btn small', onclick: saveBeat }, 'Salvar'),
        h('button', { class: 'btn small', onclick: openSaved }, 'Meus beats'),
        h('button', { class: 'btn small', onclick: toStudio }, 'Levar para o Remix'),
        h('button', { class: 'btn small', onclick: exportBeat }, 'Exportar'),
        h('button', { class: 'btn small', onclick: () => { advanced = !advanced; render(); } }, advanced ? 'Modo simples' : 'Mostrar tudo (avançado)')));
    root.append(
      h('div', { class: 'bm-top' },
        h('h1', { class: 'page-title' }, 'Criar beat'),
        h('div', { class: 'bm-top-ctl' }, playBtn,
          h('button', { class: 'btn primary', title: 'Cria uma batida nova no estilo escolhido', onclick: () => { setPattern(comKit(SEQ.generateIdea(p.styleId, { seed: Date.now() }))); DJ.taste.record('create', { styleId: p.styleId }); } }, 'Nova ideia'),
          styleSel, more)),
      h('p', { class: 'bm-info muted' }, s.simple || '', ' ', h('span', { class: 'q', dataset: { learn: 'style_' + p.styleId } }, '?')),
    );

    if (!advanced) {
      // modo simples: só a grade. Clique num quadradinho para ligar/desligar; no nome, para silenciar.
      root.append(instrumentPanel());
      const grid = h('div', { class: 'bm-grid bm-simple' });
      grid.append(h('div', { class: 'bm-row head' }, h('div', { class: 'bm-name' }),
        h('div', { class: 'bm-steps' }, ...Array.from({ length: 16 }, (_, i) => h('div', { class: `bm-num ${i % 4 === 0 ? 'beat' : ''}` }, i % 4 === 0 ? String(i / 4 + 1) : '')))));
      p.drums.forEach((row) => {
        const steps = h('div', { class: 'bm-steps' });
        const full = row.steps.length > 16;
        for (let i = 0; i < 16; i++) {
          const ch = row.steps[i % row.steps.length];
          const c = cell(ch && ch !== '.', ch, () => {
            const cur = full ? row.steps.split('') : row.steps.split('');
            const next = (cur[i] || '.') === '.' ? 'x' : '.';
            if (full) for (let b = 0; b < cur.length / 16; b++) cur[b * 16 + i] = next; else cur[i] = next;
            row.steps = cur.join(''); render();
          }, i % 4 === 0 ? 'beat' : '');
          c.dataset.step = i;
          steps.append(c);
        }
        const nome = row.inst.startsWith('sample:') ? 'Sample' : (INS.I[row.inst]?.name || row.inst);
        grid.append(h('div', { class: `bm-row ${row.mute ? 'muted-row' : ''}` },
          h('button', { class: 'bm-inst', title: row.mute ? 'Ligar o som' : 'Silenciar', onclick: () => { row.mute = !row.mute; render(); } }, nome), steps));
      });
      root.append(grid);
      highlight(curStep);
      return;
    }

    // compassos
    const bars = h('div', { class: 'bm-bars' }, h('span', { class: 'lbl' }, 'Editar: '),
      ...[-1, 0, 1, 2, 3].map((b) => h('button', { class: `btn small ${editBar === b ? 'on' : ''}`, onclick: () => { editBar = b; render(); } }, b < 0 ? 'Todos os compassos' : `Compasso ${b + 1}`)));
    root.append(bars);

    // grade da bateria
    const grid = h('div', { class: 'bm-grid' });
    const stepHead = h('div', { class: 'bm-row head' }, h('div', { class: 'bm-name' }, 'Bateria ', h('span', { class: 'q', dataset: { learn: 'stepseq' } }, '?')),
      h('div', { class: 'bm-steps' }, ...Array.from({ length: 16 }, (_, i) => h('div', { class: `bm-num ${i % 4 === 0 ? 'beat' : ''}` }, i % 4 === 0 ? String(i / 4 + 1) : '·'))));
    grid.append(stepHead);
    p.drums.forEach((row, ri) => grid.append(drumRow(row, ri)));
    const addSel = h('select', { class: 'mini' }, h('option', { value: '' }, '+ adicionar instrumento...'),
      ...INS.drumIds().map((id) => h('option', { value: id }, INS.I[id].name)), h('option', { value: 'k808' }, '808'),
      ...chopIds.map((id, i) => h('option', { value: 'sample:' + id }, `Sample ${i + 1}: ${SEQ.samples.get(id)?.name || ''}`)));
    addSel.addEventListener('change', () => { if (!addSel.value) return; p.drums.push({ inst: addSel.value, vol: 0.8, steps: '................' }); rebuildPads(); render(); });
    grid.append(h('div', { class: 'bm-row' }, h('div', { class: 'bm-name' }, addSel)));

    // baixo e acordes (ficam escondidos até abrir)
    const bassBox = h("div", { class: "bm-hidden-rows" + (openSecs.bass ? " open" : "") });
    grid.append(h("button", { class: "btn ghost small bm-toggle", onclick: () => { openSecs.bass = !openSecs.bass; render(); } }, openSecs.bass ? "Esconder baixo e acordes" : "Mostrar baixo e acordes"), bassBox);
    bassBox.append(h("div", { class: "bm-sep" }, "Baixo ", h('span', { class: 'q', dataset: { learn: 'bassline' } }, '?'), h('span', { class: 'muted small' }, ' clique para trocar: 1 = nota do acorde, 5 = quinta, 8 = oitava, 3 = terça')));
    bassBox.append(bassRow());

    // acordes
    bassBox.append(h("div", { class: "bm-sep" }, "Acordes ", h("span", { class: "q", dataset: { learn: "chords" } }, "?")));
    bassBox.append(chordsRow());

    root.append(grid);
    const sec = (id, title, el) => { const d = h("details", { class: "bm-sec", open: !!openSecs[id] }, h("summary", {}, title), el); d.addEventListener("toggle", () => { openSecs[id] = d.open; }); return d; };
    root.append(sec("melody", "Melodia", melodyRoll()), sec("pads", "Pads ao vivo, vocal chops e sua voz", padsPanel()));

    highlight(curStep);
  }

  // ---------- Instrumentos: ligar, desligar, trocar e adicionar ----------
  const PERC = {
    pandeiro: 'XoxoXoxoXoxoXoxo', shaker: 'xoxoxoxoxoxoxoxo', triangle: 'oxoXoxoXoxoXoxoX', rbloco: 'x.xx.x.x.xx.x.x.',
    ragogo: 'x.x...x.x.x...x.', rtom1: '..x..x....x..x..', rtom2: 'x.....x.....x...', clap: '....X.......X...', rsurdo: '........X.......', rhat: 'x.x.x.x.x.x.x.x.',
  };
  const HARM = ['violao', 'violaoaco', 'sanfonar', 'pianor', 'teclado', 'orgao', 'cordas'];
  const SOLO = ['sanfonar', 'violao', 'pianor', 'teclado', 'sax', 'metaisr', 'gaita', 'cordas'];
  function instrumentPanel() {
    const nm = (id) => INS.I[id]?.name || id;
    const chip = (label, on, toggle, remove) => h('span', { class: `inst-chip ${on ? 'on' : ''}` },
      h('button', { class: 'inst-tog', title: on ? 'Desligar' : 'Ligar', onclick: toggle }, label),
      remove ? h('button', { class: 'inst-x', title: 'Tirar', onclick: remove }, '×') : null);
    const chips = [];
    p.drums.forEach((r, i) => chips.push(chip(r.inst.startsWith('sample:') ? 'Sample' : nm(r.inst), !r.mute, () => { r.mute = !r.mute; render(); }, () => { p.drums.splice(i, 1); render(); })));
    if (p.bass) chips.push(chip(`Baixo (${nm(p.bass.inst)})`, !p.bass.mute, () => { p.bass.mute = !p.bass.mute; render(); }));
    const harm = h('select', {}, h('option', { value: '' }, 'Harmonia: nenhuma'), ...HARM.map((id) => h('option', { value: id, selected: p.chords && !p.chords.mute && p.chords.inst === id }, `Harmonia: ${nm(id)}`)));
    harm.addEventListener('change', () => {
      if (!harm.value) { if (p.chords) p.chords.mute = true; }
      else { p.chords = p.chords || { vol: 0.45, prog: [0, 4, 5, 3], steps: 'x.....x.x.....x.' }; p.chords.inst = harm.value; p.chords.mute = false; p.chords.vol = 0.45; }
      render();
    });
    const solo = h('select', {}, h('option', { value: '' }, 'Solo: nenhum'), ...SOLO.map((id) => h('option', { value: id, selected: p.melody && !p.melody.mute && p.melody.notes?.some(Boolean) && p.melody.inst === id }, `Solo: ${nm(id)}`)));
    solo.addEventListener('change', () => {
      if (!solo.value) { if (p.melody) p.melody.mute = true; }
      else {
        p.melody = p.melody || { vol: 0.5, notes: Array(64).fill(null) };
        if (!p.melody.notes?.some(Boolean)) { const idea = SEQ.generateIdea(p.styleId, { key: p.key, bpm: p.bpm }); p.melody.notes = idea.melody.notes; }
        p.melody.inst = solo.value; p.melody.mute = false; p.melody.vol = 0.5;
      }
      render();
    });
    const add = h('select', {}, h('option', { value: '' }, '+ Percussão'), ...Object.keys(PERC).map((id) => h('option', { value: id }, nm(id))));
    add.addEventListener('change', () => { if (!add.value) return; p.drums.push({ inst: add.value, vol: 0.6, steps: PERC[add.value] }); render(); });
    return h('div', { class: 'inst-panel' }, h('div', { class: 'inst-chips' }, ...chips), h('div', { class: 'inst-sel' }, harm, solo, add));
  }

  function cell(on, ch, onclick, extra = '') {
    return h('div', { class: `bm-cell ${on ? 'on' : ''} ${ch === 'X' ? 'acc' : ch === 'o' ? 'soft' : ''} ${extra}`, onclick }, '');
  }

  function drumRow(row, ri) {
    const instSel = h('select', { class: 'mini' },
      ...INS.drumIds().concat(['k808']).map((id) => h('option', { value: id, selected: row.inst === id }, INS.I[id].name)),
      ...chopIds.map((id, i) => h('option', { value: 'sample:' + id, selected: row.inst === 'sample:' + id }, `Sample ${i + 1}`)));
    instSel.addEventListener('change', () => { row.inst = instSel.value; rebuildPads(); });
    const vol = h('input', { type: 'range', min: 0, max: 1, step: 0.01, value: row.vol ?? 0.8, class: 'bm-vol', title: 'Volume' });
    vol.addEventListener('input', () => { row.vol = +vol.value; });
    const steps = h('div', { class: 'bm-steps' });
    const full = row.steps.length > 16;
    for (let i = 0; i < 16; i++) {
      const idx = editBar < 0 ? i : editBar * 16 + i;
      const ch = full ? row.steps[idx % row.steps.length] : row.steps[i];
      const c = cell(ch && ch !== '.', ch, (e) => {
        const cur = full || editBar >= 0 ? expand(row.steps).split('') : row.steps.split('');
        const next = e.shiftKey ? (cur[idx % cur.length] === 'X' ? 'x' : 'X') : (cur[idx % cur.length] === '.' ? 'x' : '.');
        if (editBar < 0 && cur.length > 16) { for (let b = 0; b < 4; b++) cur[b * 16 + i] = next; }
        else cur[idx % cur.length] = next;
        row.steps = cur.join('');
        render();
      }, i % 4 === 0 ? 'beat' : '');
      c.dataset.step = i;
      steps.append(c);
    }
    return h('div', { class: `bm-row ${row.mute ? 'muted-row' : ''}` },
      h('div', { class: 'bm-name' }, instSel, vol,
        h('button', { class: `btn small ${row.mute ? 'on' : ''}`, title: 'Silenciar', onclick: () => { row.mute = !row.mute; render(); } }, 'M'),
        h('button', { class: 'btn small ghost', title: 'Tocar', onclick: () => tapInst(row.inst, row.vol) }, '▶︎'),
        h('button', { class: 'btn small ghost', title: 'Remover linha', onclick: () => { p.drums.splice(ri, 1); rebuildPads(); render(); } }, '✕')),
      steps);
  }

  function bassRow() {
    const b = p.bass || (p.bass = { inst: 'bass', vol: 0.8, steps: Array(16).fill(null) });
    const instSel = h('select', { class: 'mini' }, h('option', { value: 'bass', selected: b.inst === 'bass' }, 'Baixo synth'), h('option', { value: 'k808', selected: b.inst === 'k808' }, '808'));
    instSel.addEventListener('change', () => { b.inst = instSel.value; });
    const order = [null, 0, 7, 12, 'third'];
    const label = { 0: '1', 7: '5', 12: '8', third: '3' };
    const steps = h('div', { class: 'bm-steps' });
    for (let i = 0; i < 16; i++) {
      const n = b.steps[i];
      const c = h('div', { class: `bm-cell bass ${n ? 'on' : ''} ${i % 4 === 0 ? 'beat' : ''}`, dataset: { step: i }, onclick: () => {
        const cur = n ? n.n : null;
        const nx = order[(order.indexOf(cur) + 1) % order.length];
        b.steps[i] = nx == null ? null : { n: nx, len: 2 };
        render();
      } }, n ? label[n.n] : '');
      steps.append(c);
    }
    return h('div', { class: `bm-row ${b.mute ? 'muted-row' : ''}` }, h('div', { class: 'bm-name' }, instSel,
      h('button', { class: `btn small ${b.mute ? 'on' : ''}`, onclick: () => { b.mute = !b.mute; render(); } }, 'M')), steps);
  }

  function chordsRow() {
    const cr = p.chords || (p.chords = { inst: 'keys', vol: 0.5, prog: [0, 5, 3, 4], steps: 'x...............' });
    const instSel = h('select', { class: 'mini' }, ...INS.melodicIds().map((id) => h('option', { value: id, selected: cr.inst === id }, INS.I[id].name)));
    instSel.addEventListener('change', () => { cr.inst = instSel.value; });
    const progSel = cr.prog.map((d, bi) => {
      const sel = h('select', { class: 'mini', title: `Acorde do compasso ${bi + 1}` }, ...[0, 1, 2, 3, 4, 5, 6].map((k) => h('option', { value: k, selected: k === d }, chordName(p.key, k))));
      sel.addEventListener('change', () => { cr.prog[bi] = +sel.value; });
      return sel;
    });
    const steps = h('div', { class: 'bm-steps' });
    for (let i = 0; i < 16; i++) {
      const ch = cr.steps[i];
      steps.append(h('div', { class: `bm-cell chord ${ch === 'x' ? 'on' : ch === '-' ? 'hold' : ''} ${i % 4 === 0 ? 'beat' : ''}`, dataset: { step: i }, title: 'Clique: toca / segura / nada', onclick: () => {
        const a = cr.steps.split('');
        a[i] = a[i] === '.' ? 'x' : a[i] === 'x' ? '-' : '.';
        cr.steps = a.join(''); render();
      } }));
    }
    return h('div', { class: `bm-row ${cr.mute ? 'muted-row' : ''}` },
      h('div', { class: 'bm-name chords' }, instSel, h('div', { class: 'prog' }, ...progSel),
        h('button', { class: `btn small ${cr.mute ? 'on' : ''}`, onclick: () => { cr.mute = !cr.mute; render(); } }, 'M')),
      steps);
  }

  function melodyRoll() {
    const m = p.melody || (p.melody = { inst: 'lead', vol: 0.5, notes: Array(64).fill(null) });
    const instSel = h('select', { class: 'mini' }, ...INS.melodicIds().map((id) => h('option', { value: id, selected: m.inst === id }, INS.I[id].name)),
      ...chopIds.map((id, i) => h('option', { value: 'sample:' + id, selected: m.inst === 'sample:' + id }, `Sample ${i + 1} (afinado)`)));
    instSel.addEventListener('change', () => { m.inst = instSel.value; });
    const roll = h('div', { class: 'roll' });
    for (let d = 13; d >= 0; d--) {
      const row = h('div', { class: 'roll-row' }, h('div', { class: 'roll-note' }, noteName(p.key, d)));
      for (let s = 0; s < 64; s++) {
        const n = m.notes[s];
        const on = n && n.d === d;
        const inside = !on && (() => { for (let k = 1; k < 4; k++) { const q = m.notes[s - k]; if (q && q.d === d && q.len > k) return true; } return false; })();
        row.append(h('div', { class: `roll-cell ${on ? 'on' : ''} ${inside ? 'hold' : ''} ${s % 16 === 0 ? 'bar' : s % 4 === 0 ? 'beat' : ''}`, dataset: { step: s }, onclick: (e) => {
          if (on) m.notes[s] = e.shiftKey ? { d, len: Math.min(8, n.len + 1) } : null;
          else { m.notes[s] = { d, len: 1 }; INS.I[m.inst]?.play(DJ.engine.getCtx(), DJ.engine.getCtx().destination, DJ.engine.getCtx().currentTime, 0.6, SEQ.keyRoots(p.key).mel + SEQ.degToSemi(ST.scaleOf(p.key.minor), d), 0.25); }
          render();
        } }));
      }
      roll.append(row);
    }
    return h('div', { class: 'panel bm-melody' },
      h('div', { class: 'row' }, h('h3', {}, 'Melodia ', h('span', { class: 'q', dataset: { learn: 'melody' } }, '?')), instSel,
        h('button', { class: 'btn small', onclick: () => { const idea = SEQ.generateIdea(p.styleId, { key: p.key, bpm: p.bpm }); idea.chords = p.chords; m.notes = idea.melody.notes; render(); } }, 'Gerar melodia'),
        h('button', { class: 'btn small ghost', onclick: () => { m.notes = Array(64).fill(null); render(); } }, 'Limpar'),
        h('span', { class: 'muted small' }, 'Clique para pôr/tirar notas. Shift+clique numa nota = deixa mais longa. Só notas da escala, então não tem como desafinar.')),
      roll);
  }

  // ---------- pads ----------
  function rebuildPads() {
    pads = [];
    const seen = new Set();
    for (const r of p.drums) if (!seen.has(r.inst) && pads.length < 8) { seen.add(r.inst); pads.push({ label: r.inst.startsWith('sample:') ? 'Sample' : INS.I[r.inst]?.name || r.inst, kind: r.inst.startsWith('sample:') ? 'sample' : 'inst', id: r.inst.replace('sample:', '') }); }
    for (const extra of ['clap', 'hatO', 'snare', 'k808', 'conga', 'cowbell', 'rim', 'tom']) if (pads.length < 8 && !seen.has(extra)) { seen.add(extra); pads.push({ label: INS.I[extra].name, kind: 'inst', id: extra }); }
    chopIds.slice(0, 4).forEach((id, i) => pads.push({ label: `Vocal ${i + 1}`, kind: 'sample', id }));
    const fx = ['buzina', 'apito', 'sirene', 'explosao', 'scratch', 'laser', 'subida', 'drop'];
    for (const id of fx) if (pads.length < 16) pads.push({ label: DJ.fxsounds.LIST[id].name.split(' (')[0], kind: 'fx', id });
  }

  function tapInst(inst, vol = 0.9) {
    const c = DJ.engine.getCtx();
    if (inst.startsWith('sample:')) INS.playSample(c, c.destination, c.currentTime, SEQ.samples.get(inst.slice(7))?.buffer, vol);
    else INS.I[inst]?.play(c, c.destination, c.currentTime, vol, SEQ.keyRoots(p.key).bass, 0.6);
  }

  function hitPad(i) {
    const pad = pads[i];
    if (!pad) return;
    const c = DJ.engine.getCtx();
    if (pad.kind === 'inst') tapInst(pad.id);
    else if (pad.kind === 'sample') INS.playSample(c, c.destination, c.currentTime, SEQ.samples.get(pad.id)?.buffer, 1);
    else DJ.fxsounds.play(pad.id, c.destination);
    const el = document.querySelector(`.pad[data-i="${i}"]`);
    if (el) { el.classList.add('hit'); setTimeout(() => el.classList.remove('hit'), 120); }
    // gravar na grade, no passo mais próximo
    if (recPads && player.playing && pad.kind !== 'fx') {
      const inst = pad.kind === 'sample' ? 'sample:' + pad.id : pad.id;
      let row = p.drums.find((r) => r.inst === inst);
      if (!row) { row = { inst, vol: 0.85, steps: '.'.repeat(64) }; p.drums.push(row); }
      const total = 64;
      const step = ((Math.round(player.stepAt()) % total) + total) % total;
      const a = expand(row.steps).split('');
      a[step] = 'x';
      row.steps = a.join('');
      clearTimeout(hitPad.t); hitPad.t = setTimeout(render, 300);
    }
  }

  function padsPanel() {
    const grid = h('div', { class: 'pads-grid' }, ...pads.map((pd, i) => h('button', { class: `pad pad-${pd.kind}`, dataset: { i }, onpointerdown: (e) => { e.preventDefault(); hitPad(i); } },
      h('span', { class: 'pad-key' }, PAD_KEYS[i].toUpperCase()), h('span', {}, pd.label))));
    return h('div', { class: 'panel bm-pads' },
      h('div', { class: 'row' }, h('h3', {}, 'Pads ao vivo ', h('span', { class: 'q', dataset: { learn: 'pads' } }, '?')),
        h('button', { class: `btn ${recPads ? 'rec on' : ''}`, onclick: () => { recPads = !recPads; if (recPads && !player.playing) toggle(); render(); } }, recPads ? '● Gravando pads' : '● Gravar pads na grade'),
        h('button', { class: 'btn', onclick: makeChops }, 'Vocal chops de uma música'),
        h('button', { class: 'btn', onclick: recordVoice }, 'Gravar voz'),
        h('span', { class: 'muted small' }, 'Toque com o mouse ou com as teclas mostradas.')),
      grid);
  }

  // ---------- tocar ----------
  function toggle() {
    if (player.playing) { player.stop(); curStep = -1; highlight(-1); }
    else { player.onStep = (s) => { curStep = s; highlight(s); }; player.start(p); }
    const b = document.querySelector('#view-beat .bm-play');
    if (b) { b.innerHTML = player.playing ? ICON.stop : ICON.play; b.classList.toggle('on', player.playing); b.title = player.playing ? 'Parar' : 'Tocar'; }
  }
  function highlight(s) {
    document.querySelectorAll('#view-beat .bm-cell.now, #view-beat .roll-cell.now').forEach((e) => e.classList.remove('now'));
    if (s < 0) return;
    const bar = Math.floor(s / 16), st = s % 16;
    if (editBar < 0 || editBar === bar) document.querySelectorAll(`#view-beat .bm-steps .bm-cell[data-step="${st}"]`).forEach((e) => e.classList.add('now'));
    document.querySelectorAll(`#view-beat .roll-cell[data-step="${s}"]`).forEach((e) => e.classList.add('now'));
  }

  // ---------- ações ----------
  async function pickTrack(title) {
    const lib = DJ.library.tracks.filter((t) => t.analysis);
    if (!lib.length) { toast('Adicione e analise músicas na Biblioteca primeiro.'); return null; }
    return DJ.app.pickTrack(title, lib);
  }

  // Batida parecida com uma música: o app escuta a bateria dela e copia o desenho (não o áudio).
  async function likeSong() {
    const tr = await DJ.app.pickOrSearch('Batida parecida com qual música?');
    if (!tr) return;
    const prog = DJ.app.progress(`Escutando a bateria de "${tr.title}"...`);
    try {
      let np = await DJ.groove.fromTrack(tr, { onProgress: prog.update, kit: kitAtual });
      np = DJ.groove.applyKit(np, kitAtual);
      prog.close();
      setPattern(np);
      toast(`Batida parecida com "${tr.title}": ${np.bpm} BPM, mesmo desenho de bumbo, caixa e chimbal. Troque o "Som" em Mais.`, 7000);
    } catch (e) { prog.close(); toast(e.message, 7000); }
  }

  async function makeChops() {
    const tr = await pickTrack('Cortar o vocal de qual música?');
    if (!tr) return;
    if (!DJ.library.canRemix(tr)) { toast("O artista dessa música não permite usar pedaços dela (licença ND).", 7000); return; }
    const prog = DJ.app.progress('Separando a voz da música...');
    try {
      const stems = await DJ.stems.get(tr, { onProgress: prog.update });
      prog.update({ text: 'Achando os pedaços de voz...', p: 1 });
      const cuts = await DJ.dsp.chops(stems.vocals, 8);
      if (!cuts.length) throw new Error('Não achei trechos de voz claros nessa música.');
      for (const [i, c] of cuts.entries()) {
        const buf = DJ.dsp.slice(stems.vocals, c.start / stems.vocals.sampleRate, c.end / stems.vocals.sampleRate);
        const id = await DJ.sources.add(buf, { name: `${tr.title} — corte ${i + 1}`, kind: 'chop' });
        if (DJ.library.isPreview(tr)) previewSamples.add(id);
        SEQ.samples.set(id, { name: `${tr.title} ${i + 1}`, buffer: buf });
        chopIds.unshift(id);
      }
      rebuildPads(); render();
      toast(`${cuts.length} vocal chops criados! Eles estão nos pads e podem entrar na grade.`, 6000);
    } catch (e) { toast(e.message, 7000); }
    prog.close();
  }

  async function recordVoice() {
    const res = await DJ.app.recordVoiceDialog({ key: p.key, bpm: p.bpm, onStart: () => { if (!player.playing) toggle(); }, onStop: () => { if (player.playing) toggle(); } });
    if (!res) return;
    const id = await DJ.sources.add(res.buffer, { name: res.name, kind: 'voice' });
    SEQ.samples.set(id, { name: res.name, buffer: res.buffer });
    chopIds.unshift(id);
    rebuildPads(); render();
    toast('Voz adicionada aos pads e à lista de samples.');
  }

  async function saveBeat() {
    const name = prompt('Nome do beat:', p.name || 'Meu beat');
    if (!name) return;
    p.name = name;
    savedId = savedId || DJ.sources.uid();
    await DJ.db.put('beats', { id: savedId, name, pattern: JSON.parse(JSON.stringify(p)), samples: chopIds.slice(0, 16), savedAt: Date.now() });
    DJ.taste.record('save', { styleId: p.styleId, bpm: p.bpm });
    toast('Beat salvo em "Meus beats".');
  }
  async function openSaved() {
    const all = (await DJ.db.all('beats')).sort((a, b) => b.savedAt - a.savedAt);
    if (!all.length) return toast('Nenhum beat salvo ainda.');
    const pick = await DJ.app.pickFromList('Meus beats', all.map((b) => ({ label: b.name, sub: `${ST.S[b.pattern.styleId]?.name || ''} · ${b.pattern.bpm} BPM`, value: b })), (b) => DJ.db.del('beats', b.id));
    if (!pick) return;
    for (const id of pick.samples || []) { const buf = await DJ.sources.get(id); if (buf) { SEQ.samples.set(id, { name: 'Sample', buffer: buf }); if (!chopIds.includes(id)) chopIds.push(id); } }
    savedId = pick.id;
    setPattern(pick.pattern);
  }
  async function toStudio() {
    const prog = DJ.app.progress('Gravando a batida...');
    try {
      const buf = await SEQ.render(p, 8, { tail: 0 });
      const exact = DJ.dsp.slice(buf, 0, 8 * 4 * 60 / p.bpm);
      const id = await DJ.sources.add(exact, { name: p.name, kind: 'beat' });
      prog.close();
      DJ.app.openStudioWithBeat({ src: id, pattern: p, bars: 8 });
    } catch (e) { prog.close(); toast(e.message); }
  }
  async function exportBeat() {
    if ([...p.drums.map((d) => d.inst), p.melody?.inst || ""].some((i) => i.startsWith("sample:") && previewSamples.has(i.slice(7)))) { toast("Esse beat usa pedaços de uma prévia de 30 s: ele pode ser tocado aqui, mas não exportado."); return; }
    const bars = parseInt(prompt('Quantos compassos exportar? (4 compassos ≈ ' + Math.round(16 * 60 / p.bpm) + ' s)', '16'), 10);
    if (!bars) return;
    const prog = DJ.app.progress('Gravando e convertendo para MP3...');
    try {
      const buf = await SEQ.render(p, bars, { tail: 1.5 });
      const blob = await DJ.exporter.encode(buf, 'mp3');
      DJ.exporter.download(blob, DJ.exporter.safeName(p.name || 'beat') + '.mp3');
      DJ.taste.record('export', { styleId: p.styleId, bpm: p.bpm });
    } catch (e) { toast(e.message); }
    prog.close();
  }

  function onKey(e) {
    const k = e.key.toLowerCase();
    const i = PAD_KEYS.indexOf(k);
    if (i >= 0) { e.preventDefault(); hitPad(i); return true; }
    if (k === ' ') { e.preventDefault(); toggle(); return true; }
    return false;
  }

  function init() {
    p = ST.toPattern('funk');
    rebuildPads();
  }
  function show() { if (!p) init(); render(); }
  function hide() { if (player.playing) toggle(); }

  return { init, show, hide, onKey, get pattern() { return p; }, setPattern, player };
})();
