// Modo Aprender: painel lateral com explicações, exemplos sonoros (antes/depois) e aulas.
window.DJ = window.DJ || {};

DJ.learn = (() => {
  const { $, $$, h } = DJ.util;
  const C = DJ.learnContent;
  const BAR = 2; // 1 compasso a 120 BPM = 2 s

  // ---------- Exemplos sonoros ----------
  const loops = {};
  async function L(name) {
    if (loops[name]) return loops[name];
    const S = DJ.synth;
    const defs = {
      full: { parts: { kick: 1, hat: 1, clap: 1, bass: 1, pad: 1, lead: 1 } },
      fullB: { parts: { kick: 1, hat: 1, clap: 1, bass: 1, pad: 1 }, root: 60, minor: false, style: 'breaks', seed: 7 },
      drums: { parts: { kick: 1, hat: 1, clap: 1 } },
      clicks: { parts: { click: 1, kick: 1 } },
      chordsA: { parts: { pad: 1, bass: 1 }, root: 57, minor: true },
      chordsOk: { parts: { pad: 1, lead: 1 }, root: 60, minor: false, seed: 9 },
      chordsBad: { parts: { pad: 1, lead: 1 }, root: 63, minor: true, seed: 9 },
    };
    loops[name] = await S.loop({ bpm: 120, bars: 2, ...defs[name] });
    return loops[name];
  }

  let demo = null; // { nodes, timers, out }
  function stopDemo() {
    if (!demo) return;
    demo.timers.forEach(clearTimeout);
    try { demo.out.gain.setTargetAtTime(0, demo.c.currentTime, 0.03); } catch (e) {}
    const d = demo;
    setTimeout(() => d.srcs.forEach((s) => { try { s.stop(); } catch (e) {} }), 200);
    demo = null;
    setStatus('');
    updateDemoButton(false);
  }

  function src(c, buffer, dest, t, dur, { rate = 1, offset = 0, loop = true, loopStart, loopEnd } = {}) {
    const s = c.createBufferSource();
    s.buffer = buffer; s.loop = loop; s.playbackRate.value = rate;
    if (loopStart != null) { s.loopStart = loopStart; s.loopEnd = loopEnd; }
    s.connect(dest); s.start(t, offset); if (dur) s.stop(t + dur);
    demo.srcs.push(s);
    return s;
  }
  const gain = (c, v, dest) => { const g = c.createGain(); g.gain.value = v; if (dest) g.connect(dest); return g; };
  const biq = (c, type, f, g = 0, q = 0.7) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.gain.value = g; b.Q.value = q; return b; };

  const DEMOS = {
    async bpm(c, out, t) {
      const b = await L('full');
      src(c, b, out, t, 8);
      src(c, b, out, t + 8, 6.4, { rate: 1.25 });
      return [[0, 'ANTES: 120 BPM'], [8, 'DEPOIS: 150 BPM (25% mais rápido)'], [14.4, null]];
    },
    async deck(c, out, t) {
      const a = await L('full'), b = await L('fullB');
      src(c, a, out, t, 12);
      src(c, b, gain(c, 0.8, out), t + 4, 8);
      return [[0, 'Só o deck A'], [4, 'Deck A + deck B juntos (desencontrados de propósito)'], [12, null]];
    },
    async cue(c, out, t) {
      const a = await L('full');
      src(c, a, out, t, 3, { loop: false });
      src(c, a, out, t + 3.6, 4, { loop: false });
      return [[0, 'Tocando a partir do CUE'], [3, 'Apertou CUE: voltou ao ponto e pausou'], [3.6, 'Play de novo a partir do CUE'], [7.6, null]];
    },
    async hotcue(c, out, t) {
      const a = await L('full');
      src(c, a, out, t, 3, { loop: false });
      src(c, a, out, t + 3, 4, { loop: false });
      return [[0, 'Tocando...'], [3, 'Hot cue! Pulou para o início, sem perder a batida'], [7, null]];
    },
    async loop(c, out, t) {
      const a = await L('full');
      src(c, a, out, t, 3.5, { loop: false });
      src(c, a, out, t + 3.5, 2, { offset: 3, loopStart: 3, loopEnd: 3.5 });
      src(c, a, out, t + 5.5, 1, { offset: 3, loopStart: 3, loopEnd: 3.125 });
      src(c, a, out, t + 6.5, 4, { offset: 0 });
      return [[0, 'Normal'], [3.5, 'LOOP de 1 batida'], [5.5, 'LOOP de 1/4 de batida (stutter)'], [6.5, 'Saiu do loop'], [10.5, null]];
    },
    async tempo(c, out, t) {
      const a = await L('full');
      const s = src(c, a, out, t, 10);
      s.playbackRate.setValueAtTime(1, t + 2);
      s.playbackRate.linearRampToValueAtTime(1.12, t + 8);
      return [[0, 'Tempo 0%'], [2, 'Subindo o tempo... (fica mais rápido e mais agudo)'], [8, '+12%: quase 2 semitons mais agudo'], [10, null]];
    },
    async sync(c, out, t) {
      const a = await L('drums');
      src(c, a, out, t, 16);
      src(c, a, gain(c, 0.85, out), t + 0.09, 8, { rate: 1.012 });
      src(c, a, gain(c, 0.85, out), t + 8, 8);
      return [[0, 'ANTES: batidas desalinhadas (som de "galope")'], [8, 'DEPOIS: sincronizadas, soam como uma só'], [16, null]];
    },
    async phrase(c, out, t) {
      const a = await L('clicks');
      src(c, a, out, t, 8);
      return [[0, 'Conte junto: UM-2-3-4, UM-2-3-4 (o "1" é o clique mais agudo)'], [8, null]];
    },
    async crossfader(c, out, t) {
      const a = await L('full'), b = await L('full');
      const ga = gain(c, 1, out), gb = gain(c, 0, out);
      src(c, a, ga, t, 16);
      src(c, b, gb, t, 16, { rate: 1 });
      const pts = 40;
      for (let i = 0; i <= pts; i++) {
        const x = i / pts, tt = t + 4 + 8 * x;
        ga.gain.linearRampToValueAtTime(Math.cos(x * Math.PI / 2), tt);
        gb.gain.linearRampToValueAtTime(Math.sin(x * Math.PI / 2), tt);
      }
      // B usa outro timbre (filtro) para notar a diferença
      return [[0, 'Crossfader todo em A'], [4, 'Deslizando de A para B (8 s)...'], [12, 'Crossfader todo em B'], [16, null]];
    },
    async trim(c, out, t) {
      const a = await L('full');
      const g = gain(c, 0.25, out);
      src(c, a, g, t, 8);
      g.gain.setValueAtTime(1, t + 4);
      return [[0, 'Ganho baixo (-12 dB)'], [4, 'Ganho certo'], [8, null]];
    },
    async eq(c, out, t) {
      const a = await L('full');
      const lo = biq(c, 'lowshelf', 220), mi = biq(c, 'peaking', 1100, 0, 0.7), hi = biq(c, 'highshelf', 3500);
      lo.connect(mi).connect(hi).connect(out);
      src(c, a, lo, t, 20);
      lo.gain.setValueAtTime(-30, t + 4); lo.gain.setValueAtTime(0, t + 8);
      mi.gain.setValueAtTime(-30, t + 8); mi.gain.setValueAtTime(0, t + 12);
      hi.gain.setValueAtTime(-30, t + 12); hi.gain.setValueAtTime(0, t + 16);
      return [[0, 'Normal'], [4, 'Sem GRAVES'], [8, 'Sem MÉDIOS'], [12, 'Sem AGUDOS'], [16, 'Normal de novo'], [20, null]];
    },
    async eqlow(c, out, t) { return eqOne(c, out, t, 'lowshelf', 220, 'Sem GRAVES (fica fino)'); },
    async eqmid(c, out, t) { return eqOne(c, out, t, 'peaking', 1100, 'Sem MÉDIOS (fica oco)'); },
    async eqhigh(c, out, t) { return eqOne(c, out, t, 'highshelf', 3500, 'Sem AGUDOS (fica abafado)'); },
    async kill(c, out, t) {
      const a = await L('full');
      const lo = biq(c, 'lowshelf', 220); lo.connect(out);
      src(c, a, lo, t, 8);
      lo.gain.setValueAtTime(-40, t + 4); lo.gain.setValueAtTime(0, t + 6);
      return [[0, 'Normal'], [4, 'KILL nos graves!'], [6, 'Graves de volta no "1"'], [8, null]];
    },
    async filter(c, out, t) {
      const a = await L('full');
      const lp = biq(c, 'lowpass', 22000, 0, 4), hp = biq(c, 'highpass', 10, 0, 4);
      lp.connect(hp).connect(out);
      src(c, a, lp, t, 16);
      lp.frequency.setValueAtTime(22000, t + 2); lp.frequency.exponentialRampToValueAtTime(200, t + 7);
      lp.frequency.setValueAtTime(22000, t + 8);
      hp.frequency.setValueAtTime(10, t + 9); hp.frequency.exponentialRampToValueAtTime(3000, t + 14);
      hp.frequency.setValueAtTime(10, t + 15);
      return [[0, 'Filtro no meio (desligado)'], [2, 'Girando para a ESQUERDA: abafado (passa-baixa)'], [8, 'Normal'], [9, 'Girando para a DIREITA: fino (passa-alta)'], [15, 'Normal'], [16, null]];
    },
    async echo(c, out, t) {
      const a = await L('full');
      const dry = gain(c, 1, out);
      const send = gain(c, 0, null);
      const d = c.createDelay(2); d.delayTime.value = 0.375;
      const fb = gain(c, 0.5, d);
      send.connect(d); d.connect(fb); d.connect(out);
      const s = src(c, a, dry, t, 8); s.connect(send);
      send.gain.setValueAtTime(0.7, t + 4);
      return [[0, 'Seco (sem efeito)'], [4, 'Com ECO de 3/4 de batida'], [8, null]];
    },
    async reverb(c, out, t) {
      const a = await L('drums');
      const conv = c.createConvolver();
      const len = c.sampleRate * 2.4, ir = c.createBuffer(2, len, c.sampleRate);
      for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
      conv.buffer = ir;
      const send = c.createGain(); send.gain.value = 0;
      send.connect(conv).connect(out);
      const s = src(c, a, out, t, 8); s.connect(send);
      send.gain.setValueAtTime(1, t + 4);
      return [[0, 'Seco'], [4, 'Com REVERB (salão grande)'], [8, null]];
    },
    async flanger(c, out, t) {
      const a = await L('full');
      const d = c.createDelay(0.05); d.delayTime.value = 0.004;
      const lfo = c.createOscillator(); lfo.frequency.value = 0.35;
      const depth = gain(c, 0.003, d.delayTime);
      lfo.connect(depth); lfo.start(t); lfo.stop(t + 9); demo.srcs.push(lfo);
      const fb = gain(c, 0.6, d); d.connect(fb);
      const send = c.createGain(); send.gain.value = 0;
      send.connect(d); d.connect(out);
      const s = src(c, a, out, t, 8); s.connect(send);
      send.gain.setValueAtTime(0.9, t + 4);
      return [[0, 'Normal'], [4, 'Com FLANGER (avião passando)'], [8, null]];
    },
    async clip(c, out, t) {
      const a = await L('full');
      const g = gain(c, 1, null);
      const ws = c.createWaveShaper();
      const curve = new Float32Array(1024);
      for (let i = 0; i < 1024; i++) { const x = (i / 511.5) - 1; curve[i] = Math.max(-0.35, Math.min(0.35, x)); }
      ws.curve = curve;
      const clean = gain(c, 1, out), dirty = gain(c, 0, out);
      g.connect(clean); g.connect(ws); ws.connect(dirty);
      src(c, a, g, t, 8);
      clean.gain.setValueAtTime(0, t + 4); dirty.gain.setValueAtTime(1.6, t + 4);
      return [[0, 'Limpo (verde/amarelo)'], [4, 'ESTOURADO (vermelho): som distorcido'], [8, null]];
    },
    async key(c, out, t) {
      const a = await L('chordsA'), ok = await L('chordsOk'), bad = await L('chordsBad');
      src(c, a, out, t, 16);
      src(c, ok, gain(c, 0.9, out), t, 8);
      src(c, bad, gain(c, 0.9, out), t + 8, 8);
      return [[0, 'COMBINAM: Lá menor (8A) + Dó maior (8B)'], [8, 'BRIGAM: Lá menor (8A) + Mi♭ menor (2A)'], [16, null]];
    },
    async bassswap(c, out, t) {
      const a = await L('full'), b = await L('fullB');
      const la = biq(c, 'lowshelf', 220), lb = biq(c, 'lowshelf', 220, -40);
      la.connect(out); lb.connect(gain(c, 0.9, out));
      src(c, a, la, t, 16); src(c, b, lb, t, 16);
      la.gain.setValueAtTime(-40, t + 8); lb.gain.setValueAtTime(0, t + 8);
      return [[0, 'As duas juntas, graves só da música A'], [8, 'TROCA! Agora os graves são só da música B'], [16, null]];
    },
    async echoout(c, out, t) {
      const a = await L('full'), b = await L('fullB');
      const dry = gain(c, 1, out);
      const send = c.createGain(); send.gain.value = 0;
      const d = c.createDelay(2); d.delayTime.value = 0.375;
      const fb = gain(c, 0.62, d); d.connect(fb); send.connect(d); d.connect(out);
      const s = src(c, a, dry, t, 8); s.connect(send);
      send.gain.setValueAtTime(0.8, t + 3); dry.gain.setValueAtTime(0, t + 4);
      src(c, b, gain(c, 0.9, out), t + 6, 6);
      return [[0, 'Música A tocando'], [3, 'Liga o eco...'], [4, 'Corta a música: só o eco continua'], [6, 'Música B entra no "1"'], [12, null]];
    },
  };

  async function eqOne(c, out, t, type, f, label) {
    const a = await L('full');
    const e = biq(c, type, f, 0, 0.7); e.connect(out);
    src(c, a, e, t, 8);
    e.gain.setValueAtTime(-30, t + 4);
    return [[0, 'Normal'], [4, label], [8, null]];
  }

  async function playDemo(id) {
    stopDemo();
    const fn = DEMOS[id] || (id.startsWith('style:') ? styleDemo(id.slice(6)) : null);
    if (!fn) return;
    const c = DJ.engine.getCtx();
    const out = c.createGain(); out.gain.value = 0.9; out.connect(c.destination);
    demo = { c, out, srcs: [], timers: [] };
    const mine = demo;
    setStatus('Preparando o exemplo...');
    updateDemoButton(true);
    const t = c.currentTime + 0.15;
    const steps = await fn(c, out, t);
    if (demo !== mine) return;
    for (const [at, label] of steps) {
      mine.timers.push(setTimeout(() => {
        if (demo !== mine) return;
        if (label == null) { stopDemo(); return; }
        setStatus(label);
      }, (t - c.currentTime + at) * 1000));
    }
  }

  // ---------- Painel lateral ----------
  let current = null;
  function setStatus(txt) { const s = $('#lp-status'); if (s) { s.textContent = txt; s.classList.toggle('on', !!txt); } }
  function updateDemoButton(playing) { const b = $('#lp-demo'); if (b) b.textContent = playing ? '■ Parar exemplo' : '▶ Ouvir antes e depois'; }

  // Estilos musicais viram termos automaticamente ("style_funk", "style_trap"...).
  function getTerm(id) {
    if (C.terms[id]) return C.terms[id];
    const m = id.match(/^style_(\w+)$/);
    const s = m && DJ.styles && DJ.styles.S[m[1]];
    if (!s) return null;
    return { title: `${s.name} (${s.family})`, simple: s.simple, tech: s.tech, sound: `Uma batida de ${s.name} em ${s.bpm} BPM, criada pelo app.`, tip: `Faixa típica: ${s.range[0]}–${s.range[1]} BPM.`, demo: 'style:' + m[1] };
  }
  function styleDemo(styleId) {
    return async (c, out, t) => {
      const s = DJ.styles.S[styleId];
      const pat = DJ.seq.generateIdea(styleId, { seed: 7, bpm: s.bpm, key: s.key });
      const buf = await DJ.seq.render(pat, 4, { tail: 0.5 });
      src(c, buf, out, t, buf.duration, { loop: false });
      return [[0, `Tocando: ${s.name}`], [buf.duration, null]];
    };
  }

  function showTerm(id, open = true) {
    const t = getTerm(id);
    if (!t || current === id) { if (open) openPanel(); return; }
    current = id;
    stopDemo();
    const body = $('#lp-body');
    body.innerHTML = '';
    body.append(
      h('h3', {}, t.title),
      h('div', { class: 'lp-sec' }, h('h4', {}, 'Em palavras simples'), h('p', {}, t.simple)),
      h('div', { class: 'lp-sec tech' }, h('h4', {}, 'Técnico'), h('p', {}, t.tech)),
    );
    if (t.demo && (DEMOS[t.demo] || t.demo.startsWith('style:'))) {
      body.append(h('div', { class: 'lp-sec sound' },
        h('h4', {}, 'Como soa'),
        t.sound ? h('p', {}, t.sound) : null,
        h('button', { id: 'lp-demo', class: 'btn primary', onclick: () => (demo ? stopDemo() : playDemo(t.demo)) }, '▶ Ouvir antes e depois'),
        h('div', { id: 'lp-status', class: 'lp-status' })));
    }
    if (t.tip) body.append(h('div', { class: 'lp-sec tip' }, h('h4', {}, 'Dica'), h('p', {}, t.tip)));
    if (open) openPanel();
  }
  function openPanel() { $('#learn-panel').classList.add('open'); }
  function closePanel() { $('#learn-panel').classList.remove('open'); stopDemo(); }

  function initPanel() {
    $('#lp-close').addEventListener('click', closePanel);
    // "?" em qualquer lugar abre o termo
    document.addEventListener('click', (e) => {
      const q = e.target.closest('.q[data-learn]');
      if (q) { e.preventDefault(); e.stopPropagation(); current = null; showTerm(q.dataset.learn); }
    }, true);
    // No modo aprender, passar o mouse em um controle mostra a explicação
    let hoverTimer = null;
    document.addEventListener('mouseover', (e) => {
      if (!document.body.classList.contains('learn-mode')) return;
      const el = e.target.closest('[data-learn]');
      if (!el || el.closest('#learn-panel')) return;
      clearTimeout(hoverTimer);
      hoverTimer = setTimeout(() => showTerm(el.dataset.learn), 250);
    });
  }

  // ---------- Aba Aprender (aulas + glossário) ----------
  function renderView() {
    const list = $('#lessons-list');
    const content = $('#lesson-content');
    list.innerHTML = '';
    C.lessons.forEach((ls, i) => {
      list.append(h('button', { class: 'lesson-btn', onclick: () => { $$('.lesson-btn', list).forEach((b) => b.classList.remove('active')); list.children[i].classList.add('active'); show(i); } }, ls.title));
    });
    function show(i) {
      const ls = C.lessons[i];
      content.innerHTML = '';
      content.append(
        h('h2', {}, ls.title),
        h('p', { class: 'lesson-body' }, ls.body),
        h('div', { class: 'term-cards' }, ls.terms.map((id) => termCard(id))),
        h('div', { class: 'try-it' }, h('strong', {}, 'Tente agora: '), ls.tryIt),
        h('div', { class: 'lesson-nav' },
          i > 0 ? h('button', { class: 'btn', onclick: () => list.children[i - 1].click() }, '← Aula anterior') : h('span'),
          i < C.lessons.length - 1 ? h('button', { class: 'btn primary', onclick: () => list.children[i + 1].click() }, 'Próxima aula →') : h('span')),
      );
    }
    list.children[0].classList.add('active');
    show(0);

    const gl = $('#glossary');
    const search = $('#glossary-search');
    const draw = () => {
      const q = search.value.trim().toLowerCase();
      gl.innerHTML = '';
      Object.keys(C.terms)
        .filter((id) => !q || (C.terms[id].title + C.terms[id].simple).toLowerCase().includes(q))
        .sort((a, b) => C.terms[a].title.localeCompare(C.terms[b].title))
        .forEach((id) => gl.append(termCard(id)));
    };
    search.addEventListener('input', draw);
    draw();
  }

  function termCard(id) {
    const t = C.terms[id];
    return h('div', { class: 'term-card', onclick: () => { current = null; showTerm(id); } },
      h('div', { class: 'tc-title' }, t.title, t.demo ? h('span', { class: 'tc-sound', title: 'Tem exemplo sonoro' }, '♪') : null),
      h('div', { class: 'tc-simple' }, t.simple));
  }

  return { initPanel, renderView, showTerm, playDemo, stopDemo };
})();
