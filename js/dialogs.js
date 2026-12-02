// Janelas do app: escolher música, listas, progresso, gravar e tratar a voz.
window.DJ = window.DJ || {};
DJ.app = DJ.app || {};

(() => {
  const { h, toast, fmtTime } = DJ.util;
  const NOTE = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

  function modal(title, body, { wide } = {}) {
    const d = h('dialog', { class: `modal ${wide ? 'wide' : ''}` });
    const close = h('button', { class: 'btn ghost modal-x', onclick: () => d.close() }, '✕');
    d.append(h('div', { class: 'modal-head' }, h('h3', {}, title), close), body);
    document.body.append(d);
    d.addEventListener('close', () => setTimeout(() => d.remove(), 50));
    d.showModal();
    return d;
  }

  DJ.app.modal = modal;

  DJ.app.pickTrack = (title, list = DJ.library.tracks) => new Promise((resolve) => {
    let chosen = null;
    const search = h('input', { type: 'search', placeholder: 'Buscar...', class: 'full' });
    const box = h('div', { class: 'pick-list' });
    const draw = () => {
      const q = search.value.toLowerCase();
      box.innerHTML = '';
      list.filter((t) => !q || `${t.title} ${t.artist}`.toLowerCase().includes(q)).forEach((t) => {
        const ki = DJ.util.keyInfo(t.analysis?.key);
        box.append(h('button', { class: 'pick-item', onclick: () => { chosen = t; d.close(); } },
          h('b', {}, t.title), h('span', { class: 'muted small' }, `${t.artist || ''} · ${t.analysis ? t.analysis.bpm.toFixed(0) + ' BPM' : ''} ${ki ? '· ' + ki.camelot : ''} ${t.hasStems ? '· já separada' : ''}`)));
      });
      if (!box.children.length) box.append(h('div', { class: 'muted' }, 'Nenhuma música. Adicione músicas na Biblioteca.'));
    };
    search.addEventListener('input', draw);
    const d = modal(title, h('div', {}, search, box));
    d.addEventListener('close', () => resolve(chosen));
    draw();
    search.focus();
  });

  // Escolher uma música da biblioteca OU buscar qualquer música pelo nome (entra como prévia de 30 s).
  DJ.app.pickOrSearch = (title) => new Promise((resolve) => {
    let chosen = null;
    const search = h('input', { type: 'search', placeholder: 'Nome da música e artista (ex.: Resenha dos Amigos)', class: 'full' });
    const box = h('div', { class: 'pick-list' });
    const lib = () => {
      const q = search.value.toLowerCase();
      box.innerHTML = '';
      DJ.library.tracks.filter((t) => t.analysis && (!q || `${t.title} ${t.artist}`.toLowerCase().includes(q))).slice(0, 30).forEach((t) => {
        box.append(h('button', { class: 'pick-item', onclick: () => { chosen = t; d.close(); } }, h('b', {}, t.title), h('span', { class: 'muted small' }, `${t.artist || ''} · ${Math.round(t.analysis.bpm)} BPM`)));
      });
    };
    const web = async () => {
      const q = search.value.trim();
      if (!q) return;
      box.innerHTML = ''; box.append(h('div', { class: 'muted' }, 'Buscando...'));
      try {
        const res = await DJ.discover.itunes(q, 8);
        box.innerHTML = '';
        res.forEach((r) => box.append(h('button', { class: 'pick-item', onclick: async () => {
          box.innerHTML = ''; box.append(h('div', { class: 'muted' }, `Ouvindo a prévia de "${r.name}"...`));
          try { const ref = await DJ.discover.analyze(r); const tr = await DJ.library.addPreview(ref); await DJ.library.analyzeTrack(tr); DJ.covers.ensure(tr); chosen = tr; d.close(); } catch (e) { box.innerHTML = ''; box.append(h('div', { class: 'muted' }, e.message)); }
        } }, h('b', {}, r.name), h('span', { class: 'muted small' }, `${r.artist} · ${r.genre || ''}`))));
        if (!res.length) box.append(h('div', { class: 'muted' }, 'Nada encontrado.'));
      } catch (e) { box.innerHTML = ''; box.append(h('div', { class: 'muted' }, e.message)); }
    };
    search.addEventListener('input', lib);
    search.addEventListener('keydown', (e) => { if (e.key === 'Enter') web(); });
    const d = modal(title, h('div', {}, h('div', { class: 'row' }, search, h('button', { class: 'btn primary', onclick: web }, 'Buscar pelo nome')),
      h('p', { class: 'muted small' }, 'Escolha uma das suas músicas abaixo ou busque qualquer música pelo nome.'), box));
    d.addEventListener('close', () => resolve(chosen));
    lib(); search.focus();
  });

  DJ.app.pickFromList =(title, items, onDelete) => new Promise((resolve) => {
    let chosen = null;
    const box = h('div', { class: 'pick-list' });
    items.forEach((it) => {
      const row = h('div', { class: 'pick-row' },
        h('button', { class: 'pick-item', onclick: () => { chosen = it.value; d.close(); } }, h('b', {}, it.label), h('span', { class: 'muted small' }, it.sub || '')),
        onDelete ? h('button', { class: 'btn small ghost', title: 'Apagar', onclick: async () => { if (confirm(`Apagar "${it.label}"?`)) { await onDelete(it.value); row.remove(); } } }, 'Apagar') : null);
      box.append(row);
    });
    const d = modal(title, box);
    d.addEventListener('close', () => resolve(chosen));
  });

  DJ.app.progress = (text) => {
    const label = h('div', { class: 'prog-text' }, text);
    const bar = h('div', { class: 'progress' }, h('div', { class: 'prog-fill' }));
    const d = h('dialog', { class: 'modal progress-modal' }, label, bar, h('div', { class: 'muted small' }, 'Pode continuar usando o app; isso roda em segundo plano.'));
    document.body.append(d);
    d.addEventListener('cancel', (e) => e.preventDefault());
    d.showModal();
    return {
      update(m = {}) {
        if (m.text) label.textContent = m.text;
        if (m.p != null) bar.firstChild.style.width = `${Math.round(m.p * 100)}%`;
        if (m.stage === 'separate' && m.p != null && !m.text) label.textContent = `Separando voz e instrumentos... ${Math.round(m.p * 100)}%`;
        if (m.stage === 'download' && m.p != null && !m.text) label.textContent = `Baixando o modelo de IA (só na primeira vez)... ${Math.round(m.p * 100)}%`;
      },
      close() { d.close(); d.remove(); },
    };
  };

  // Tratamento da voz: limpeza, autotune, grave/aguda, eco e reverb.
  DJ.app.processVoice = async (buf, o) => {
    let b = buf;
    if (o.clean) b = await DJ.dsp.cleanVoice(b);
    const strength = { off: 0, leve: 0.5, forte: 0.9, robo: 1 }[o.autotune || 'off'];
    if (strength > 0 || o.semis) {
      b = await DJ.dsp.autotune(b, { keyPc: o.key?.pc ?? 0, minor: !!o.key?.minor, strength, speed: o.autotune === 'robo' ? 0 : o.autotune === 'forte' ? 0.15 : 0.5, semis: o.semis || 0, chromatic: strength === 0 });
    }
    if (o.echo || o.reverb) {
      const tail = 2.5;
      const oc = new OfflineAudioContext(2, Math.ceil((b.duration + tail) * b.sampleRate), b.sampleRate);
      const s = oc.createBufferSource(); s.buffer = b; s.connect(oc.destination);
      if (o.echo) {
        const d = oc.createDelay(2); d.delayTime.value = (o.bpm ? 60 / o.bpm * 0.75 : 0.35); const fb = oc.createGain(); fb.gain.value = 0.38;
        const sg = oc.createGain(); sg.gain.value = 0.4; s.connect(sg).connect(d).connect(oc.destination); d.connect(fb).connect(d);
      }
      if (o.reverb) {
        const cv = oc.createConvolver(); const len = oc.sampleRate * 2; const ir = oc.createBuffer(2, len, oc.sampleRate);
        for (let ch = 0; ch < 2; ch++) { const dd = ir.getChannelData(ch); for (let i = 0; i < len; i++) dd[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
        cv.buffer = ir; const sg = oc.createGain(); sg.gain.value = 0.35; s.connect(sg).connect(cv).connect(oc.destination);
      }
      s.start();
      b = await oc.startRendering();
    }
    return b;
  };

  function voiceControls(opts) {
    const st = { clean: true, autotune: 'off', semis: 0, echo: false, reverb: false, key: { ...(opts.key || { pc: 0, minor: true }) } };
    const keySel = h('select', {}, ...NOTE.flatMap((n, pc) => [h('option', { value: `${pc}m`, selected: st.key.pc === pc && st.key.minor }, `${n} menor`), h('option', { value: `${pc}M`, selected: st.key.pc === pc && !st.key.minor }, `${n} maior`)]));
    keySel.addEventListener('change', () => { st.key = { pc: parseInt(keySel.value, 10), minor: keySel.value.endsWith('m') }; });
    const at = h('select', {}, ...[['off', 'Desligado'], ['leve', 'Leve (natural)'], ['forte', 'Forte (trap/funk)'], ['robo', 'Robótico (efeito T-Pain)']].map(([v, t]) => h('option', { value: v }, t)));
    at.addEventListener('change', () => { st.autotune = at.value; });
    const semis = h('input', { type: 'range', min: -12, max: 12, step: 1, value: 0 });
    const semisVal = h('span', {}, '0');
    semis.addEventListener('input', () => { st.semis = +semis.value; semisVal.textContent = `${st.semis > 0 ? '+' : ''}${st.semis} ${st.semis < 0 ? '(mais grave)' : st.semis > 0 ? '(mais aguda)' : ''}`; });
    const chk = (k, label, learn) => { const c = h('input', { type: 'checkbox', checked: st[k] }); c.addEventListener('change', () => { st[k] = c.checked; }); return h('label', { class: 'switch' }, c, label, learn ? h('span', { class: 'q', dataset: { learn } }, '?') : null); };
    const el = h('div', { class: 'voice-ctl' },
      chk('clean', ' Limpar a voz (tira chiado, equaliza, iguala o volume) ', 'voiceclean'),
      h('label', {}, 'Autotune ', h('span', { class: 'q', dataset: { learn: 'autotune' } }, '?'), at, ' na escala de ', keySel),
      h('label', {}, 'Voz grave/aguda (semitons) ', h('span', { class: 'q', dataset: { learn: 'pitchshift' } }, '?'), semis, semisVal),
      h('div', { class: 'row' }, chk('echo', ' Eco ', 'echo'), chk('reverb', ' Reverb ', 'reverb')));
    return { el, st };
  }
  DJ.app.voiceControls = voiceControls;

  // Gravar voz pelo microfone, ouvir e tratar.
  DJ.app.recordVoiceDialog = (opts = {}) => new Promise((resolve) => {
    let raw = null, processed = null, result = null, meterT = null, previewSrc = null;
    const status = h('div', { class: 'rec-status' }, 'Clique em Gravar. Se o navegador pedir, permita o uso do microfone.');
    const meter = h('div', { class: 'meter' }, h('i'));
    const recBtn = h('button', { class: 'btn rec big' }, '● Gravar');
    const ctl = voiceControls(opts);
    const listenBtn = h('button', { class: 'btn', disabled: true }, '▶︎ Ouvir');
    const applyBtn = h('button', { class: 'btn', disabled: true }, '✓ Aplicar tratamento');
    const name = h('input', { type: 'text', value: `Minha voz ${new Date().toLocaleTimeString().slice(0, 5)}` });
    const useBtn = h('button', { class: 'btn primary', disabled: true }, 'Usar esta voz');
    const stopPreview = () => { try { previewSrc?.stop(); } catch (e) {} previewSrc = null; };

    recBtn.onclick = async () => {
      if (!DJ.recorder.recording()) {
        try {
          stopPreview();
          await DJ.recorder.start();
          opts.onStart?.();
          recBtn.textContent = '■ Parar'; recBtn.classList.add('on');
          status.textContent = opts.bpm ? 'Gravando... a batida está tocando para você cantar no tempo.' : 'Gravando...';
          const t0 = performance.now();
          meterT = setInterval(() => { meter.firstChild.style.width = `${Math.min(100, DJ.recorder.level() * 140)}%`; status.textContent = `Gravando... ${fmtTime((performance.now() - t0) / 1000)}`; }, 60);
        } catch (e) { status.textContent = 'Não consegui usar o microfone: ' + e.message; }
      } else {
        clearInterval(meterT); opts.onStop?.();
        recBtn.textContent = '● Gravar de novo'; recBtn.classList.remove('on');
        raw = await DJ.recorder.stop(); processed = raw;
        status.textContent = `Gravado: ${raw.duration.toFixed(1)} s. Ouça, escolha o tratamento e clique em Aplicar.`;
        [listenBtn, applyBtn, useBtn].forEach((b) => (b.disabled = false));
      }
    };
    listenBtn.onclick = () => {
      stopPreview();
      const c = DJ.engine.getCtx();
      previewSrc = c.createBufferSource(); previewSrc.buffer = processed; previewSrc.connect(c.destination); previewSrc.start();
    };
    applyBtn.onclick = async () => {
      applyBtn.disabled = true; status.textContent = 'Tratando a voz...';
      try { processed = await DJ.app.processVoice(raw, { ...ctl.st, bpm: opts.bpm }); status.textContent = 'Pronto! Clique em Ouvir.'; } catch (e) { status.textContent = 'Erro: ' + e.message; }
      applyBtn.disabled = false;
    };
    useBtn.onclick = () => { result = { buffer: processed, name: name.value || 'Minha voz' }; d.close(); };

    const d = modal('Gravar voz', h('div', { class: 'rec-dialog' },
      h('div', { class: 'row' }, recBtn, meter), status,
      h('h4', {}, 'Tratamento da voz'), ctl.el,
      h('div', { class: 'row' }, listenBtn, applyBtn),
      h('div', { class: 'row' }, h('label', {}, 'Nome ', name), useBtn)));
    d.addEventListener('close', async () => {
      clearInterval(meterT); stopPreview();
      if (DJ.recorder.recording()) { await DJ.recorder.stop(); opts.onStop?.(); }
      resolve(result);
    });
  });
})();
