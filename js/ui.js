// Componentes de tela: botões giratórios (knobs), decks, mixer, formas de onda e lista de músicas.
window.DJ = window.DJ || {};

DJ.ui = (() => {
  const { $, $$, h, clamp, fmtTime, keyInfo, keyCompat, semitonesFromRate, toast } = DJ.util;
  const E = DJ.engine;

  // ---------- Knob (botão giratório) ----------
  function knob({ label, min = -1, max = 1, value = 0, def = value, learn, onChange, fmt, size = '' }) {
    let v = value;
    const dial = h('div', { class: 'knob-dial' }, h('div', { class: 'knob-ind' }));
    const val = h('div', { class: 'knob-val' });
    const el = h('div', { class: `knob ${size}`, dataset: learn ? { learn } : {}, title: 'Arraste para cima/baixo • duplo clique volta ao centro' },
      dial, h('div', { class: 'knob-label' }, label), val);
    const render = () => {
      const f = (v - min) / (max - min);
      dial.style.setProperty('--rot', `${-135 + f * 270}deg`);
      const centerF = (def - min) / (max - min);
      dial.style.setProperty('--from', `${Math.min(f, centerF) * 270}deg`);
      dial.style.setProperty('--to', `${Math.max(f, centerF) * 270}deg`);
      val.textContent = fmt ? fmt(v) : v.toFixed(1);
      el.classList.toggle('changed', Math.abs(v - def) > (max - min) * 0.01);
    };
    const set = (nv, fire = true) => {
      nv = clamp(nv, min, max);
      if (Math.abs(nv - def) < (max - min) * 0.015) nv = def; // "trava" no centro
      v = nv; render();
      if (fire) onChange?.(v);
    };
    let startY = 0, startV = 0;
    dial.addEventListener('pointerdown', (e) => {
      dial.setPointerCapture(e.pointerId); startY = e.clientY; startV = v; e.preventDefault();
      const move = (ev) => set(startV + (startY - ev.clientY) / (ev.shiftKey ? 600 : 150) * (max - min));
      const up = () => { dial.removeEventListener('pointermove', move); dial.removeEventListener('pointerup', up); };
      dial.addEventListener('pointermove', move); dial.addEventListener('pointerup', up);
    });
    dial.addEventListener('dblclick', () => set(def));
    dial.addEventListener('wheel', (e) => { e.preventDefault(); set(v - Math.sign(e.deltaY) * (max - min) / 40); }, { passive: false });
    render();
    return { el, set, get: () => v };
  }

  // ---------- Deck ----------
  const deckUI = {};

  function buildDeck(name) {
    const d = E.deck(name);
    const root = $(`#deck-${name}`);
    root.innerHTML = '';
    const q = (id) => h('span', { class: 'q', dataset: { learn: id } }, '?');
    const btn = (txt, cls, learn, on, title) => h('button', { class: `btn ${cls || ''}`, dataset: learn ? { learn } : {}, onclick: on, title }, txt);

    const ui = {};
    ui.title = h('div', { class: 'deck-title' }, 'Arraste uma música para cá');
    ui.artist = h('div', { class: 'deck-artist' }, 'ou use ▶︎A / ▶︎B na lista de músicas');
    ui.bpm = h('div', { class: 'bpm-big', dataset: { learn: 'bpm' } }, '---');
    ui.bpmOrig = h('div', { class: 'bpm-orig' });
    ui.key = h('div', { class: 'key-badge', dataset: { learn: 'key' } }, '--');
    ui.time = h('div', { class: 'time' }, '0:00');
    ui.remain = h('div', { class: 'remain' }, '-0:00');
    ui.beats = h('div', { class: 'beat-dots', dataset: { learn: 'phrase' } }, [0, 1, 2, 3].map(() => h('i')));
    ui.bar = h('div', { class: 'bar-count' });
    ui.overview = h('canvas', { class: 'overview', dataset: { learn: 'waveform' } });

    ui.play = btn('▶︎', 'play', 'play', () => playToggle(name));
    ui.cue = btn('CUE', 'cue', 'cue', () => d.cue());
    ui.sync = btn('SYNC', 'sync', 'sync', () => doSync(name));

    ui.hot = [0, 1, 2, 3].map((i) => {
      const b = btn(String(i + 1), 'hot', 'hotcue', (e) => d.hotCue(i, e.shiftKey));
      b.addEventListener('contextmenu', (e) => { e.preventDefault(); d.hotCue(i, true); });
      return b;
    });

    const loopSizes = [0.25, 0.5, 1, 2, 4, 8, 16];
    ui.loops = loopSizes.map((n) => btn(n < 1 ? `1/${1 / n}` : String(n), 'loop', 'loop', () => d.setLoop(n)));
    const jumpSel = h('select', { class: 'mini', title: 'Tamanho do pulo (batidas)' }, [1, 4, 8, 16, 32].map((n) => h('option', { value: n, selected: n === 16 }, n)));

    ui.tempo = h('input', { type: 'range', class: 'tempo-fader', min: -1, max: 1, step: 0.0005, value: 0, dataset: { learn: 'tempo' } });
    ui.tempo.addEventListener('input', () => { d.syncOn = false; d.setTempo(-parseFloat(ui.tempo.value) * d.range); followSync(name); });
    ui.tempo.addEventListener('dblclick', () => { d.setTempo(0); followSync(name); });
    ui.tempoVal = h('div', { class: 'tempo-val' }, '0.0%');
    ui.range = h('select', { class: 'mini', title: 'Faixa do tempo' }, [['0.08', '±8%'], ['0.16', '±16%'], ['0.5', '±50%']].map(([v, t]) => h('option', { value: v }, t)));
    ui.range.addEventListener('change', () => { d.range = parseFloat(ui.range.value); refreshTempo(name); });
    const nudge = (dir) => {
      const b = btn(dir < 0 ? '−' : '+', 'nudge', 'nudge', null, dir < 0 ? 'Segure para frear' : 'Segure para acelerar');
      b.addEventListener('pointerdown', () => d.setBend(dir * 0.04));
      ['pointerup', 'pointerleave'].forEach((ev) => b.addEventListener(ev, () => d.bend && d.setBend(0)));
      return b;
    };

    // FX
    ui.fxType = h('select', { class: 'mini', dataset: { learn: 'fx' } },
      h('option', { value: 'echo' }, 'Eco'), h('option', { value: 'reverb' }, 'Reverb'), h('option', { value: 'flanger' }, 'Flanger'));
    ui.fxType.addEventListener('change', () => d.ch.set('fxType', ui.fxType.value));
    ui.fxBeats = h('select', { class: 'mini', title: 'Tempo do efeito em batidas' },
      [['0.25', '1/4'], ['0.5', '1/2'], ['0.75', '3/4'], ['1', '1'], ['2', '2']].map(([v, t]) => h('option', { value: v, selected: v === '0.75' }, t)));
    ui.fxBeats.addEventListener('change', () => d.ch.set('fxBeats', parseFloat(ui.fxBeats.value)));
    ui.fxWet = knob({ label: 'MIX', min: 0, max: 1, value: 0.5, def: 0, learn: 'drywet', size: 'small', fmt: (v) => `${Math.round(v * 100)}%`, onChange: (v) => d.ch.set('fxWet', v) });
    ui.fxOn = btn('FX', 'fx-on', 'fx', () => d.ch.set('fxOn', !d.ch.state.fxOn));

    root.append(
      h('div', { class: 'deck-head' },
        h('div', { class: 'deck-letter' }, name),
        h('div', { class: 'deck-names' }, ui.title, ui.artist),
        h('div', { class: 'deck-meta' }, h('div', {}, ui.bpm, ui.bpmOrig), ui.key)),
      h('div', { class: 'deck-time' }, ui.time, ui.beats, ui.bar, ui.remain),
      ui.overview,
      h('div', { class: 'deck-body' },
        h('div', { class: 'transport' }, ui.cue, ui.play, ui.sync),
        h('div', { class: 'pads' },
          h('div', { class: 'pad-row' }, h('span', { class: 'lbl' }, 'HOT CUE ', q('hotcue')), ...ui.hot),
          h('div', { class: 'pad-row' }, h('span', { class: 'lbl' }, 'LOOP ', q('loop')), ...ui.loops,
            btn('½', 'small', 'loop', () => d.resizeLoop(0.5), 'Metade do loop'), btn('×2', 'small', 'loop', () => d.resizeLoop(2), 'Dobro do loop')),
          h('div', { class: 'pad-row' }, h('span', { class: 'lbl' }, 'PULAR ', q('beatjump')),
            btn('◀︎◀︎', 'small', 'beatjump', () => d.beatJump(-parseInt(jumpSel.value, 10))), jumpSel,
            btn('▶︎▶︎', 'small', 'beatjump', () => d.beatJump(parseInt(jumpSel.value, 10))),
            h('span', { class: 'lbl sep' }, 'GRADE ', q('beatgrid')),
            btn('◀︎', 'small', 'beatgrid', () => shiftGrid(name, -0.01), 'Mover a grade 10 ms para trás'),
            btn('▶︎', 'small', 'beatgrid', () => shiftGrid(name, 0.01), 'Mover a grade 10 ms para frente'),
            btn('÷2', 'small', 'beatgrid', () => scaleBpm(name, 0.5), 'BPM pela metade'),
            btn('×2', 'small', 'beatgrid', () => scaleBpm(name, 2), 'BPM em dobro'),
            btn('TAP', 'small', 'bpm', () => tap(name), 'Bata no ritmo para medir o BPM')),
          h('div', { class: 'pad-row' }, h('span', { class: 'lbl' }, 'MIX ', q('mixpoints')),
            btn('Entrada aqui', 'small', 'mixpoints', () => setMixPoint(name, 'mixIn')),
            btn('Saída aqui', 'small', 'mixpoints', () => setMixPoint(name, 'mixOut')),
            btn('Automático', 'small ghost', 'mixpoints', () => setMixPoint(name, null))),
          h('div', { class: 'pad-row fx-row' }, h('span', { class: 'lbl' }, 'EFEITO ', q('fx')), ui.fxType, ui.fxBeats, ui.fxWet.el, ui.fxOn)),
        h('div', { class: 'tempo-col' },
          h('span', { class: 'lbl' }, 'TEMPO ', q('tempo')), ui.tempo, ui.tempoVal, ui.range,
          h('div', { class: 'nudges' }, nudge(-1), nudge(1)))),
    );

    // clique no overview = pular para aquela posição
    ui.overview.addEventListener('pointerdown', (e) => {
      if (!d.track) return;
      const r = ui.overview.getBoundingClientRect();
      d.seek((e.clientX - r.left) / r.width * d.duration);
    });
    // arrastar música para o deck
    root.addEventListener('dragover', (e) => { e.preventDefault(); root.classList.add('drop'); });
    root.addEventListener('dragleave', () => root.classList.remove('drop'));
    root.addEventListener('drop', async (e) => {
      e.preventDefault(); root.classList.remove('drop');
      const id = e.dataTransfer.getData('text/track-id');
      if (id) return loadToDeck(name, DJ.library.byId(id));
      if (e.dataTransfer.files.length) {
        await DJ.library.addFiles(e.dataTransfer.files);
        const f = e.dataTransfer.files[0];
        const t = DJ.library.tracks.find((x) => x.name === f.name && x.size === f.size);
        if (t) loadToDeck(name, t);
      }
    });
    deckUI[name] = ui;
    refreshDeck(name);
  }

  async function playToggle(name) {
    const d = E.deck(name), o = E.other(name);
    if (!d.track) return toast(`Carregue uma música no deck ${name}.`);
    const wasPlaying = d.playing;
    d.toggle();
    if (!wasPlaying && d.syncOn && o.playing) d.alignPhase(o);
  }

  function doSync(name) {
    const d = E.deck(name), o = E.other(name);
    if (!d.track || !o.track) return toast('Carregue músicas nos dois decks para sincronizar.');
    if (d.syncOn) { d.syncOn = false; refreshDeck(name); return; }
    if (d.sync(o)) { d.syncOn = true; refreshTempo(name); refreshDeck(name); }
  }
  function followSync(name) {
    const o = E.other(name), d = E.deck(name);
    if (o.syncOn && o.track && d.bpm) { o.sync(d); refreshTempo(o.name); }
    refreshTempo(name); refreshDeck(name);
  }

  function shiftGrid(name, dt) {
    const d = E.deck(name);
    if (!d.track?.analysis) return;
    d.track.analysis.firstBeat += dt;
    d.track.rec.analysis = d.track.analysis;
    DJ.library.save(d.track.rec);
  }
  function scaleBpm(name, f) {
    const d = E.deck(name);
    if (!d.track?.analysis) return;
    d.track.analysis.bpm = Math.round(d.track.analysis.bpm * f * 100) / 100;
    d.setRate();
    DJ.library.save(d.track.rec);
    refreshDeck(name);
  }
  const taps = { A: [], B: [] };
  function tap(name) {
    const now = performance.now();
    const arr = taps[name];
    if (arr.length && now - arr[arr.length - 1] > 2000) arr.length = 0;
    arr.push(now);
    if (arr.length >= 4) {
      const iv = (arr[arr.length - 1] - arr[0]) / (arr.length - 1);
      const bpm = Math.round(60000 / iv * 10) / 10;
      const d = E.deck(name);
      if (d.track?.analysis) {
        // o tap mede o BPM efetivo; convertemos para o BPM original
        d.track.analysis.bpm = Math.round(bpm / (1 + d.tempo) * 100) / 100;
        // a última batida do TAP foi "em cima" de uma batida: usamos ela como referência da grade
        d.track.analysis.firstBeat = d.position() % (60 / d.track.analysis.bpm);
        DJ.library.save(d.track.rec);
        d.setRate();
        refreshDeck(name);
      }
      toast(`TAP: ${bpm} BPM`);
    } else toast(`TAP ${arr.length}/4... continue batendo no ritmo`, 1200);
  }
  function setMixPoint(name, key) {
    const d = E.deck(name);
    if (!d.track) return;
    if (key == null) { delete d.track.rec.mixIn; delete d.track.rec.mixOut; toast('Pontos de entrada/saída: automáticos'); }
    else { d.track.rec[key] = d.snap(d.position(), true); toast(key === 'mixIn' ? 'Ponto de ENTRADA marcado' : 'Ponto de SAÍDA marcado'); }
    DJ.library.save(d.track.rec);
    drawOverviewStatic(name);
  }

  async function loadToDeck(name, tr) {
    if (!tr) return;
    const d = E.deck(name);
    if (d.playing) {
      const g = E.mixer.xfGains()[name] * d.ch.state.volume;
      if (g > 0.05 && !confirm(`O deck ${name} está tocando para o público. Trocar a música mesmo assim?`)) return;
    }
    const ui = deckUI[name];
    ui.title.textContent = 'Abrindo e analisando...';
    ui.artist.textContent = tr.title;
    try {
      const t = await DJ.library.prepare(tr);
      d.load(t);
      d.syncOn = false;
      d.setTempo(0);
      $(`#deck-${name}`).classList.add('loaded');
    } catch (e) {
      toast('Não consegui abrir: ' + e.message, 6000);
      ui.title.textContent = 'Erro ao abrir';
    }
    refreshDeck(name); refreshTempo(name);
    drawOverviewStatic(name);
  }

  function refreshTempo(name) {
    const d = E.deck(name), ui = deckUI[name];
    if (!ui) return;
    if (Math.abs(d.tempo) > d.range) { d.range = Math.abs(d.tempo) > 0.16 ? 0.5 : 0.16; }
    ui.range.value = String(d.range);
    ui.tempo.value = String(-d.tempo / d.range);
    ui.tempoVal.textContent = `${d.tempo >= 0 ? '+' : ''}${(d.tempo * 100).toFixed(1)}%`;
  }

  function refreshDeck(name) {
    const d = E.deck(name), o = E.other(name), ui = deckUI[name];
    if (!ui) return;
    const t = d.track;
    if (t) {
      ui.title.textContent = t.title || '(sem título)';
      ui.artist.textContent = t.artist || '';
      ui.bpm.textContent = d.bpm ? d.effBpm.toFixed(1) : '---';
      ui.bpmOrig.textContent = d.bpm && Math.abs(d.tempo) > 0.0005 ? `original ${d.bpm.toFixed(1)}` : 'BPM';
      const ki = keyInfo(t.analysis?.key, Math.round(semitonesFromRate(d.rate)));
      const ko = o.track ? keyInfo(o.track.analysis?.key, Math.round(semitonesFromRate(o.rate))) : null;
      if (ki) {
        const comp = keyCompat(ki, ko);
        ui.key.innerHTML = '';
        ui.key.append(h('b', {}, ki.camelot), h('span', {}, ki.name), comp == null ? '' : h('em', { class: `kc kc${comp}`, title: ['Combina perfeitamente', 'Combina', 'Arriscado', 'Não combina'][comp] }, ['✓✓', '✓', '~', '✗'][comp]));
        ui.key.style.setProperty('--hue', ki.num * 30);
        ui.key.title = `${ki.namePt} — Camelot ${ki.camelot}`;
      } else { ui.key.textContent = '--'; }
    }
    ui.play.classList.toggle('on', d.playing);
    ui.play.textContent = d.playing ? '❚❚' : '▶︎';
    ui.sync.classList.toggle('on', !!d.syncOn);
    ui.hot.forEach((b, i) => b.classList.toggle('set', d.hotCues[i] != null));
    ui.loops.forEach((b, i) => b.classList.toggle('on', !!d.loop && d.loop.beats === [0.25, 0.5, 1, 2, 4, 8, 16][i]));
    ui.fxOn.classList.toggle('on', d.ch.state.fxOn);
    ui.fxType.value = d.ch.state.fxType;
    ui.fxBeats.value = String(d.ch.state.fxBeats);
    ui.fxWet.set(d.ch.state.fxWet, false);
  }

  // ---------- Mixer ----------
  const mixUI = { A: {}, B: {} };
  function buildMixer() {
    const root = $('#mixer');
    root.innerHTML = '';
    const strip = (name) => {
      const ch = E.mixer.channels[name];
      const m = mixUI[name];
      const dbFmt = (v) => (v <= -25.5 ? '−∞' : `${v > 0 ? '+' : ''}${v.toFixed(0)}dB`);
      m.trim = knob({ label: 'GANHO', min: -12, max: 12, value: 0, def: 0, learn: 'trim', fmt: dbFmt, onChange: (v) => ch.set('trim', v) });
      const band = (key, label, learn) => {
        const kk = 'kill' + key[0].toUpperCase() + key.slice(1);
        m[key] = knob({ label, min: -26, max: 6, value: 0, def: 0, learn, fmt: dbFmt, onChange: (v) => ch.set(key, v) });
        m[kk] = h('button', { class: 'btn kill', dataset: { learn: 'kill' }, onclick: () => ch.set(kk, !ch.state[kk]) }, 'KILL');
        return h('div', { class: 'eq-band' }, m[key].el, m[kk]);
      };
      m.filter = knob({ label: 'FILTRO', min: -1, max: 1, value: 0, def: 0, learn: 'filter', fmt: (v) => (v < -0.02 ? 'abafa' : v > 0.02 ? 'afina' : 'off'), onChange: (v) => ch.set('filter', v) });
      m.vu = h('div', { class: 'vu', dataset: { learn: 'vu' } }, h('div', { class: 'vu-fill' }));
      m.vol = h('input', { type: 'range', class: 'ch-fader', min: 0, max: 1, step: 0.001, value: ch.state.volume, dataset: { learn: 'volume' } });
      m.vol.addEventListener('input', () => ch.set('volume', parseFloat(m.vol.value)));
      return h('div', { class: `strip strip-${name}` },
        h('div', { class: 'strip-name' }, name),
        m.trim.el,
        band('high', 'AGUDOS', 'eqhigh'), band('mid', 'MÉDIOS', 'eqmid'), band('low', 'GRAVES', 'eqlow'),
        m.filter.el,
        h('div', { class: 'fader-row' }, m.vu, m.vol));
    };
    const center = h('div', { class: 'mix-center' },
      h('div', { class: 'lbl' }, 'MASTER ', h('span', { class: 'q', dataset: { learn: 'master' } }, '?')));
    mixUI.master = knob({ label: 'VOLUME', min: 0, max: 1, value: 0.9, def: 0.9, learn: 'master', fmt: (v) => `${Math.round(v * 100)}%`, onChange: (v) => E.mixer.set('masterVol', v) });
    mixUI.masterVu = h('div', { class: 'vu master', dataset: { learn: 'vu' } }, h('div', { class: 'vu-fill' }));
    mixUI.lim = h('div', { class: 'lim', title: 'Limitador segurando os picos', dataset: { learn: 'vu' } }, 'LIM');
    mixUI.eqHelp = h('div', { class: 'eq-help' }, 'EQ ', h('span', { class: 'q', dataset: { learn: 'eq' } }, '?'));
    center.append(mixUI.master.el, h('div', { class: 'master-meter' }, mixUI.masterVu, mixUI.lim), mixUI.eqHelp);

    mixUI.xf = h('input', { type: 'range', class: 'crossfader', min: 0, max: 1, step: 0.001, value: 0.5, dataset: { learn: 'crossfader' } });
    mixUI.xf.addEventListener('input', () => {
      if (DJ.automix.running) DJ.automix.cancel('Você mexeu no crossfader: a transição automática parou e o controle é seu.');
      E.mixer.set('crossfader', parseFloat(mixUI.xf.value));
    });
    mixUI.xf.addEventListener('dblclick', () => E.mixer.set('crossfader', 0.5));
    mixUI.curve = h('select', { class: 'mini', title: 'Curva do crossfader', dataset: { learn: 'crossfader' } },
      h('option', { value: 'smooth' }, 'Curva: suave'), h('option', { value: 'sharp' }, 'Curva: corte'));
    mixUI.curve.addEventListener('change', () => E.mixer.set('curve', mixUI.curve.value));

    root.append(
      h('div', { class: 'strips' }, strip('A'), center, strip('B')),
      h('div', { class: 'xf-row' }, h('span', { class: 'xf-l' }, 'A'), mixUI.xf, h('span', { class: 'xf-r' }, 'B')),
      h('div', { class: 'xf-foot' }, h('span', { class: 'lbl' }, 'CROSSFADER ', h('span', { class: 'q', dataset: { learn: 'crossfader' } }, '?')), mixUI.curve),
    );
  }

  function refreshMixer(evt) {
    if (evt?.ch) {
      const m = mixUI[evt.ch], s = E.mixer.channels[evt.ch].state;
      const k = evt.key;
      if (['trim', 'high', 'mid', 'low', 'filter'].includes(k)) m[k].set(s[k], false);
      if (k.startsWith('kill')) m[k].classList.toggle('on', s[k]);
      if (k === 'volume') m.vol.value = s.volume;
      if (k.startsWith('fx')) refreshDeck(evt.ch);
      return;
    }
    const st = E.mixer.state;
    mixUI.xf.value = st.crossfader;
    mixUI.curve.value = st.curve;
  }

  // ---------- Formas de onda ----------
  const ovCache = {};
  const ovVer = {};
  function fitCanvas(cv) {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(10, Math.round(cv.clientWidth * dpr)), hh = Math.max(10, Math.round(cv.clientHeight * dpr));
    if (cv.width !== w || cv.height !== hh) { cv.width = w; cv.height = hh; return true; }
    return false;
  }
  // cores vindas do tema (capas dos álbuns): a onda usa a cor da "outra" música
  const thc = (k, a = 1) => (DJ.theme ? DJ.theme.rgba(k, a) : `rgba(128,128,128,${a})`);
  function waveColor(low, alpha = 1) {
    const th = DJ.theme?.get();
    if (!th) return `rgba(128,128,128,${alpha})`;
    const f = clamp((low - 0.15) / 0.7, 0, 1);
    const t = 0.55 + 0.45 * f; // graves = cor cheia; agudos = mais perto da cor do texto
    const c = th.botao.map((v, i) => Math.round(th.texto[i] + (v - th.texto[i]) * t));
    return `rgba(${c[0]},${c[1]},${c[2]},${alpha})`;
  }

  function drawOverviewStatic(name) {
    const d = E.deck(name), ui = deckUI[name];
    if (!ui) return;
    const cv = ui.overview;
    fitCanvas(cv);
    const off = document.createElement('canvas');
    off.width = cv.width; off.height = cv.height;
    const g = off.getContext('2d');
    const a = d.track?.analysis;
    if (a?.peaks) {
      const { amp, low } = a.peaks;
      const W = off.width, H = off.height, per = amp.length / W;
      for (let x = 0; x < W; x++) {
        const i0 = Math.floor(x * per), i1 = Math.max(i0 + 1, Math.floor((x + 1) * per));
        let mx = 0, lo = 0;
        for (let i = i0; i < i1 && i < amp.length; i++) { if (amp[i] > mx) mx = amp[i]; lo += low[i]; }
        lo /= (i1 - i0);
        const hh = Math.max(1, mx * H * 0.92);
        g.fillStyle = waveColor(lo);
        g.fillRect(x, (H - hh) / 2, 1, hh);
      }
      // pontos de entrada/saída
      const dur = d.duration;
      const mark = (t, color, label) => {
        const x = t / dur * W;
        g.fillStyle = color; g.fillRect(x - 1, 0, 2, H);
        g.font = `${10 * (window.devicePixelRatio || 1)}px system-ui`; g.fillText(label, x + 3, H - 3);
      };
      mark(DJ.automix.mixIn(d), thc("texto"), "entrada");
      mark(DJ.automix.mixOut(d), thc("texto"), "saída");
    }
    ovCache[name] = off;
    ovVer[name] = DJ.theme?.version;
  }

  function drawOverview(name) {
    const d = E.deck(name), ui = deckUI[name];
    const cv = ui.overview;
    if (fitCanvas(cv) || ovVer[name] !== DJ.theme?.version) drawOverviewStatic(name);
    const g = cv.getContext('2d');
    const W = cv.width, H = cv.height;
    g.clearRect(0, 0, W, H);
    if (ovCache[name]) g.drawImage(ovCache[name], 0, 0);
    if (!d.track) return;
    const dur = d.duration, pos = d.position();
    const x = pos / dur * W;
    g.fillStyle = thc("fundo", 0.55); g.fillRect(0, 0, x, H);
    d.hotCues.forEach((t, i) => { if (t != null) { const hx = t / dur * W; g.fillStyle = HOT_COLORS[i]; g.fillRect(hx - 1, 0, 3, H * 0.35); } });
    if (d.loop) { g.fillStyle = thc("botao", 0.3); g.fillRect(d.loop.start / dur * W, 0, Math.max(2, (d.loop.end - d.loop.start) / dur * W), H); }
    g.fillStyle = thc("texto"); g.fillRect(x - 1, 0, 2, H);
  }
  const HOT_KEYS = ["a", "b", "botao", "texto"];
  const HOT_COLORS = { get 0() { return thc("a"); }, get 1() { return thc("b"); }, get 2() { return thc("botao"); }, get 3() { return thc("texto"); } };

  function drawZoom(name) {
    const d = E.deck(name);
    const cv = $(`#zoom-${name}`);
    fitCanvas(cv);
    const g = cv.getContext('2d');
    const W = cv.width, H = cv.height;
    g.clearRect(0, 0, W, H);
    const a = d.track?.analysis;
    if (!a?.peaks) {
      g.fillStyle = thc("texto", 0.45); g.font = `${12 * (window.devicePixelRatio || 1)}px system-ui`;
      g.fillText(`Deck ${name}: vazio`, 12, H / 2 + 4);
      return;
    }
    const span = 8 * d.rate; // segundos de música visíveis (mesma escala de tempo real para os dois decks)
    const pos = d.position();
    const t0 = pos - span / 2;
    const pps = a.peaksPerSec, { amp, low } = a.peaks;
    const sPerPx = span / W;
    // grade de batidas
    if (d.bpm) {
      const bs = d.beatSec;
      let k = Math.ceil((t0 - d.firstBeat) / bs);
      for (; ; k++) {
        const t = d.firstBeat + k * bs;
        if (t > t0 + span) break;
        const x = (t - t0) / sPerPx;
        const down = ((k % 4) + 4) % 4 === 0;
        const phraseStart = ((k % 16) + 16) % 16 === 0;
        g.fillStyle = phraseStart ? thc("texto", 0.45) : down ? thc("texto", 0.22) : thc("texto", 0.08);
        g.fillRect(Math.round(x), 0, phraseStart ? 2 : 1, H);
      }
    }
    for (let x = 0; x < W; x++) {
      const ta = t0 + x * sPerPx;
      if (ta < 0 || ta > d.duration) continue;
      const i0 = Math.floor(ta * pps), i1 = Math.max(i0 + 1, Math.floor((ta + sPerPx) * pps));
      let mx = 0, lo = 0, n = 0;
      for (let i = i0; i < i1 && i < amp.length; i++) { if (amp[i] > mx) mx = amp[i]; lo += low[i]; n++; }
      if (!n) continue;
      const hh = Math.max(1, mx * H * 0.95);
      g.fillStyle = waveColor(lo / n, ta < pos ? 0.55 : 1);
      g.fillRect(x, (H - hh) / 2, 1, hh);
    }
    if (d.loop) {
      g.fillStyle = thc("botao", 0.22);
      g.fillRect((d.loop.start - t0) / sPerPx, 0, (d.loop.end - d.loop.start) / sPerPx, H);
    }
    d.hotCues.forEach((t, i) => {
      if (t == null) return;
      const x = (t - t0) / sPerPx;
      if (x < -20 || x > W) return;
      g.fillStyle = HOT_COLORS[i];
      g.fillRect(x, 0, 2, H);
      g.font = `bold ${11 * (window.devicePixelRatio || 1)}px system-ui`; g.fillText(String(i + 1), x + 4, 14 * (window.devicePixelRatio || 1));
    });
  }

  // Atualiza o que muda a cada quadro (tempo, VU, batidas).
  function frame() {
    for (const name of ['A', 'B']) {
      const d = E.deck(name), ui = deckUI[name];
      drawZoom(name); drawOverview(name);
      const pos = d.position();
      ui.time.textContent = fmtTime(pos);
      ui.remain.textContent = '-' + fmtTime(d.duration - pos);
      if (d.bpm && d.track) {
        const bi = d.beatIndex(pos);
        const inBar = ((bi % 4) + 4) % 4;
        ui.beats.querySelectorAll('i').forEach((el, i) => el.classList.toggle('on', i === inBar && d.playing));
        const barNo = Math.floor(bi / 4) + 1;
        ui.bar.textContent = bi >= 0 ? `compasso ${barNo} · frase ${Math.floor((barNo - 1) / 4) + 1}` : 'introdução';
      }
      const lv = d.ch.level();
      const vu = mixUI[name].vu.firstChild;
      vu.style.height = `${clamp(Math.pow(lv, 0.6) * 100, 0, 100)}%`;
      vu.classList.toggle('hot', lv > 0.95);
      // aviso de fim de música
      $(`#deck-${name}`).classList.toggle('ending', d.playing && d.duration - pos < 30);
    }
    const m = E.mixer.level();
    mixUI.masterVu.firstChild.style.height = `${clamp(Math.pow(m.peak, 0.6) * 100, 0, 100)}%`;
    mixUI.lim.classList.toggle('on', m.reduction < -1);
    if (E.recording()) $('#rec-time').textContent = fmtTime(E.recElapsed());
    requestAnimationFrame(frame);
  }

  // ---------- Lista de músicas ----------
  // Linha de música: capa, nome, informações curtas e "Tocar". O resto fica no menu "...".
  function trackRow(tr, { compact, ref } = {}) {
    const a = tr.analysis;
    const ki = keyInfo(a?.key);
    const m = ref ? DJ.library.match(tr, ref) : null;
    const status = tr.analyzing ? 'analisando...' : tr.error ? 'não abriu' : a ? '' : 'na fila';
    const meta = [tr.artist || (tr.source === 'demo' ? 'Demonstração' : ''), a ? `${Math.round(a.bpm)} BPM` : '', ki ? ki.camelot : '', a ? fmtTime(a.duration) : '', tr.source === 'preview' ? 'prévia 30 s' : '', status].filter(Boolean).join(' · ');
    const play = async () => {
      const A = E.deck('A'), B = E.deck('B');
      const deck = !A.track ? 'A' : !B.track ? 'B' : (A.playing && !B.playing ? 'B' : (B.playing && !A.playing ? 'A' : 'B'));
      await loadToDeck(deck, tr);
      if (!A.playing && !B.playing) E.deck(deck).play();
    };
    const menu = h('details', { class: 'row-menu' }, h('summary', { class: 'btn ghost small', title: 'Mais' }, '...'),
      h('div', { class: 'row-menu-body' },
        h('button', { class: 'btn small', onclick: () => { DJ.look.abrir('create'); DJ.studioUI.coverStart(tr); } }, 'Fazer minha versão (cantar)'),
        h('button', { class: 'btn small', onclick: () => loadToDeck('A', tr) }, 'Tocar no lado A'),
        h('button', { class: 'btn small', onclick: () => loadToDeck('B', tr) }, 'Tocar no lado B'),
        h('button', { class: 'btn small', onclick: () => { DJ.automix.enqueue(tr.id); toast(`Na fila: ${tr.title}`); } }, 'Pôr na fila do Auto DJ'),
        compact ? null : h('button', { class: 'btn small', onclick: () => { if (confirm(`Remover "${tr.title}" do app? (o arquivo original não é apagado)`)) DJ.library.remove(tr); } }, 'Remover do app')));
    const row = h('div', { class: 'tr-row', draggable: 'true' },
      h('img', { class: 'tr-art', src: DJ.covers ? DJ.covers.url(tr) : '', alt: '', loading: 'lazy' }),
      h('div', { class: 'tr-name' }, h('div', { class: 'tr-title' }, tr.title), h('div', { class: 'tr-artist' }, meta)),
      ref && m ? h('div', { class: 'tr-match', title: 'Quanto combina com o que está tocando (BPM e tom)' }, h('div', { class: 'match-bar' }, h('i', { style: `width:${m.score}%` }))) : h('div'),
      h('button', { class: 'btn small primary', onclick: play }, 'Tocar'),
      menu);
    row.addEventListener('dragstart', (e) => e.dataTransfer.setData('text/track-id', tr.id));
    return row;
  }

  function currentRef() {
    const A = E.deck('A'), B = E.deck('B');
    const x = E.mixer.state.crossfader;
    let d = null;
    if (A.playing && B.playing) d = x <= 0.5 ? A : B;
    else d = A.playing ? A : B.playing ? B : (A.track ? A : B.track ? B : null);
    if (!d || !d.track) return null;
    return { bpm: d.bpm, effBpm: d.effBpm, keyInfo: keyInfo(d.track.analysis?.key, Math.round(semitonesFromRate(d.rate))), deck: d.name };
  }

  function renderLists() {
    const lib = DJ.library.tracks;
    const qLib = ($('#lib-search').value || '').toLowerCase();
    const qMini = ($('#mini-search').value || '').toLowerCase();
    const ref = currentRef();
    const filt = (q) => (t) => !q || `${t.title} ${t.artist}`.toLowerCase().includes(q);
    const libEl = $('#lib-list');
    libEl.innerHTML = '';
    if (!lib.length) libEl.append(h('div', { class: 'empty' }, 'Nenhuma música ainda. Importe uma playlist do Spotify, adicione músicas ou escolha uma pasta.'));
    else {
      lib.filter(filt(qLib)).forEach((t) => libEl.append(trackRow(t, { ref })));
    }
    const mini = $('#mini-list');
    mini.innerHTML = '';
    let list = lib.filter(filt(qMini));
    if (ref) list = list.map((t) => ({ t, s: DJ.library.match(t, ref)?.score ?? -1 })).sort((a, b) => b.s - a.s).map((x) => x.t);
    if (!list.length) mini.append(h('div', { class: 'empty' }, 'Vá em Biblioteca para adicionar músicas (ou clique em Músicas de demonstração).'));
    list.forEach((t) => mini.append(trackRow(t, { compact: true, ref })));
  }

  function renderQueue() {
    const q = $('#queue');
    q.innerHTML = '';
    const items = DJ.automix.queue;
    if (!items.length) { q.append(h('div', { class: 'muted small' }, 'Fila vazia: o Auto DJ vai escolher a música que mais combina.')); return; }
    items.forEach((id, i) => {
      const t = DJ.library.byId(id);
      if (!t) return;
      q.append(h('div', { class: 'q-item' }, h('span', {}, `${i + 1}. ${t.title}`), h('button', { class: 'btn small ghost', onclick: () => DJ.automix.dequeue(i) }, '✕')));
    });
  }

  return { buildDeck, buildMixer, refreshDeck, refreshTempo, refreshMixer, frame, renderLists, renderQueue, loadToDeck, playToggle, doSync, drawOverviewStatic };
})();
