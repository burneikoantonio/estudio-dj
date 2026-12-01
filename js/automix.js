// Transição automática entre os decks e o Auto DJ (fila que toca sozinha).
window.DJ = window.DJ || {};

DJ.automix = (() => {
  const { clamp } = DJ.util;
  const E = DJ.engine;
  const smooth = (p) => p * p * (3 - 2 * p);

  // Cada estilo diz, para o progresso p (0 → 1), como ficam os controles.
  // xf: 0 = só a música que sai, 1 = só a música que entra.
  const STYLES = {
    blend: {
      name: 'Mistura suave',
      desc: 'As duas músicas tocam juntas e uma vai sumindo enquanto a outra aparece. Os graves da nova entram aos poucos e os da antiga saem aos poucos, para não embolar.',
      at: (p) => ({ xf: smooth(p), inLow: -26 + 26 * clamp(p * 2, 0, 1), outLow: -26 * clamp((p - 0.5) * 2, 0, 1) }),
    },
    bassswap: {
      name: 'Troca de graves',
      desc: 'A nova entra sem graves. No meio, num "1" do compasso, os graves trocam de lugar de uma vez: saem da antiga e entram na nova. É o truque mais usado em música eletrônica.',
      at: (p) => ({ xf: p < 0.4 ? 0.5 * smooth(p / 0.4) : p < 0.6 ? 0.5 : 0.5 + 0.5 * smooth((p - 0.6) / 0.4),
        inKill: p < 0.5, outKill: p >= 0.5 }),
    },
    filter: {
      name: 'Filtro',
      desc: 'A música que sai vai ficando "fina" (o filtro tira os graves), enquanto a nova entra "abafada" e vai abrindo até ficar normal.',
      at: (p) => ({ xf: smooth(clamp((p - 0.1) / 0.8, 0, 1)), outFilter: 0.8 * smooth(p), inFilter: -0.8 * (1 - smooth(clamp(p * 1.15, 0, 1))) }),
    },
    echoout: {
      name: 'Eco de saída',
      desc: 'Na metade, a música que sai ganha eco. Aos 3/4 ela é cortada e só o eco continua, enquanto a nova entra por cima. Bom para músicas que não combinam muito.',
      at: (p) => ({ xf: p < 0.75 ? 0 : 0.5 + 0.5 * smooth((p - 0.75) / 0.25), outEcho: p >= 0.5, outDry: p < 0.75 }),
    },
    cut: {
      name: 'Corte no tempo',
      desc: 'Corte seco: no "1" do compasso, troca de uma música para a outra de uma vez. Antes do corte, a música que sai sobe um filtro para criar expectativa.',
      at: (p) => ({ xf: p < 0.5 ? 0 : 1, outFilter: p < 0.5 ? 0.5 * smooth(clamp((p - 0.25) / 0.25, 0, 1)) : 0 }),
    },
  };

  const settings = { style: 'bassswap', beats: 16, autoDj: false };
  let running = null;
  let queue = [];
  const listeners = new Set();
  const emit = (type) => listeners.forEach((fn) => fn(type));
  const on = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

  function mixIn(deck) {
    const r = deck.track?.rec;
    if (r && r.mixIn != null) return r.mixIn;
    return deck.firstBeat || 0;
  }
  function mixOut(deck, beats = settings.beats) {
    const r = deck.track?.rec;
    if (r && r.mixOut != null) return r.mixOut;
    if (!deck.bpm) return Math.max(0, deck.duration - 20);
    const end = deck.duration - beats * deck.beatSec - 2 * deck.beatSec;
    const phrase = 16 * deck.beatSec;
    const t = deck.firstBeat + Math.floor((end - deck.firstBeat) / phrase) * phrase;
    return Math.max(deck.firstBeat, t > deck.duration * 0.5 ? t : end);
  }

  // Descobre quem sai e quem entra.
  function pickDecks() {
    const A = E.deck('A'), B = E.deck('B');
    const x = E.mixer.state.crossfader;
    if (A.playing && !B.playing) return { out: A, inn: B };
    if (B.playing && !A.playing) return { out: B, inn: A };
    if (A.playing && B.playing) return x <= 0.5 ? { out: A, inn: B } : { out: B, inn: A };
    return null;
  }

  function canStart() {
    const p = pickDecks();
    if (!p) return 'Coloque uma música tocando primeiro.';
    if (!p.inn.track) return `Carregue uma música no deck ${p.inn.name} (a próxima).`;
    if (!p.out.bpm || !p.inn.bpm) return 'As músicas ainda estão sendo analisadas.';
    return null;
  }

  function start() {
    if (running) return;
    const err = canStart();
    if (err) { DJ.util.toast(err); return; }
    const { out, inn } = pickDecks();
    const c = E.getCtx();
    const mixer = E.mixer;

    inn.sync(out);
    inn.syncOn = true;
    const outBeatsReal = out.beatSec / out.rate; // duração real de 1 batida (s)
    // próximo "1" do compasso da música que sai
    const b = (out.position() - out.firstBeat) / out.beatSec;
    let nextBar = Math.ceil(b / 4) * 4;
    if (nextBar - b < 1) nextBar += 4;
    const waitBeats = nextBar - b;

    if (!inn.playing) {
      let start = mixIn(inn);
      while (start - waitBeats * inn.beatSec < 0) start += 4 * inn.beatSec;
      inn.seek(start - waitBeats * inn.beatSec);
      inn.ch.set('volume', Math.max(inn.ch.state.volume, out.ch.state.volume, 0.6));
      inn.play();
    } else {
      inn.alignPhase(out);
    }

    const outSide = out.name === 'A' ? 0 : 1;
    running = {
      out, inn, style: settings.style, beats: settings.beats,
      t0: c.currentTime + waitBeats * outBeatsReal,
      dur: settings.beats * outBeatsReal,
      prevCurve: mixer.state.curve,
      xfStart: mixer.state.crossfader,
      outSide,
      timer: null,
    };
    mixer.set('curve', 'smooth');
    running.timer = setInterval(tick, 30);
    tick();
    emit('start');
  }

  function toXf(r, v) { return r.outSide === 0 ? v : 1 - v; }

  function tick() {
    const r = running;
    if (!r) return;
    const c = E.getCtx();
    const mixer = E.mixer;
    const now = c.currentTime;
    const p = (now - r.t0) / r.dur;
    if (p < 0) {
      // preparação: deixa só a música que sai audível
      const pre = clamp(1 - (r.t0 - now) / 1.2, 0, 1);
      const from = r.xfStart, to = toXf(r, 0);
      mixer.set('crossfader', from + (to - from) * Math.max(pre, 0.3));
      apply(r, STYLES[r.style].at(0));
      r.progress = 0;
      emit('tick');
      return;
    }
    if (p >= 1) return finish();
    r.progress = p;
    mixer.set('crossfader', toXf(r, STYLES[r.style].at(p).xf));
    apply(r, STYLES[r.style].at(p));
    emit('tick');
  }

  function apply(r, s) {
    const o = r.out.ch, i = r.inn.ch;
    if (s.inLow != null) i.set('low', s.inLow);
    if (s.outLow != null) o.set('low', s.outLow);
    if (s.inKill != null && i.state.killLow !== s.inKill) i.set('killLow', s.inKill);
    if (s.outKill != null && o.state.killLow !== s.outKill) o.set('killLow', s.outKill);
    if (s.outFilter != null) o.set('filter', s.outFilter);
    if (s.inFilter != null) i.set('filter', s.inFilter);
    if (s.outEcho != null && o.state.fxOn !== s.outEcho) {
      if (s.outEcho) { o.set('fxType', 'echo'); o.set('fxBeats', 0.75); o.set('fxWet', 0.7); o.echoFb.gain.value = 0.6; }
      else o.echoFb.gain.value = 0.45;
      o.set('fxOn', s.outEcho);
    }
    if (s.outDry != null && o.state.dryCut === s.outDry) o.set('dryCut', !s.outDry);
  }

  function resetChannel(ch) {
    if (ch.state.low !== 0) ch.set('low', 0);
    if (ch.state.killLow) ch.set('killLow', false);
    if (ch.state.filter !== 0) ch.set('filter', 0);
    if (ch.state.dryCut) ch.set('dryCut', false);
    if (ch.state.fxOn) ch.set('fxOn', false);
    ch.echoFb.gain.value = 0.45;
  }

  function finish() {
    const r = running;
    clearInterval(r.timer);
    running = null;
    const mixer = E.mixer;
    mixer.set('crossfader', toXf(r, 1));
    // deixa o eco terminar antes de parar a música que saiu
    const outDeck = r.out;
    const delay = r.style === 'echoout' ? 2500 : 0;
    setTimeout(() => { outDeck.pause(); resetChannel(outDeck.ch); }, delay);
    resetChannel(r.inn.ch);
    mixer.set('curve', r.prevCurve);
    if (r.out.track?.rec) { r.out.track.rec.plays = (r.out.track.rec.plays || 0) + 1; DJ.library.save(r.out.track.rec); }
    emit('end');
    if (settings.autoDj) setTimeout(() => prepareNext(outDeck), delay + 300);
  }

  function cancel(reason) {
    const r = running;
    if (!r) return;
    clearInterval(r.timer);
    running = null;
    resetChannel(r.out.ch); resetChannel(r.inn.ch);
    E.mixer.set('curve', r.prevCurve);
    emit('cancel');
    if (reason) DJ.util.toast(reason);
  }

  // ---------- Auto DJ ----------
  function nextFromQueue(ref, excludeIds) {
    while (queue.length) {
      const id = queue.shift();
      const t = DJ.library.byId(id);
      if (t) { emit('queue'); return t; }
    }
    const sug = DJ.library.suggest(ref, excludeIds);
    return sug.length ? sug[0].t : null;
  }

  async function prepareNext(freeDeck) {
    if (!settings.autoDj) return;
    const other = E.other(freeDeck.name);
    const ref = { bpm: other.bpm, effBpm: other.effBpm, keyInfo: DJ.util.keyInfo(other.track?.analysis?.key) };
    const exclude = [other.track?.id, freeDeck.track?.id].filter(Boolean);
    const next = nextFromQueue(ref, exclude);
    if (!next) { DJ.util.toast('Auto DJ: acabaram as músicas da fila.'); return; }
    try {
      const t = await DJ.library.prepare(next);
      freeDeck.load(t);
      emit('loaded');
    } catch (e) { DJ.util.toast('Auto DJ não conseguiu abrir: ' + next.title); }
  }

  async function setAutoDj(onOff) {
    settings.autoDj = onOff;
    emit('settings');
    if (!onOff) return;
    const A = E.deck('A'), B = E.deck('B');
    if (!A.playing && !B.playing) {
      if (!A.track) {
        const first = nextFromQueue(null, []) || DJ.library.tracks.find((t) => t.analysis);
        if (!first) { DJ.util.toast('Adicione músicas na Biblioteca primeiro.'); settings.autoDj = false; emit('settings'); return; }
        A.load(await DJ.library.prepare(first));
        emit('loaded');
      }
      E.mixer.set('crossfader', 0);
      A.play();
      await prepareNext(B);
    } else {
      const playing = A.playing ? A : B;
      const free = E.other(playing.name);
      if (!free.track || free.track.id === playing.track.id) await prepareNext(free);
    }
  }

  // verificação periódica: hora de começar a próxima transição?
  setInterval(() => {
    if (!settings.autoDj || running) return;
    const p = pickDecks();
    if (!p || !p.inn.track || !p.out.track) return;
    if (p.out.position() >= mixOut(p.out)) start();
  }, 200);

  return {
    STYLES, settings, start, cancel, on, mixIn, mixOut, setAutoDj, canStart,
    get running() { return running; },
    get queue() { return queue; },
    enqueue(id) { queue.push(id); emit('queue'); },
    dequeue(i) { queue.splice(i, 1); emit('queue'); },
    clearQueue() { queue = []; emit('queue'); },
  };
})();
