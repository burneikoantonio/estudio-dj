// Motor de áudio: decks (tocadores), canais do mixer, efeitos, crossfader e gravação.
window.DJ = window.DJ || {};

DJ.engine = (() => {
  const { clamp, dbToGain } = DJ.util;
  let ctx = null;
  let mixer = null;
  const decks = {};
  const listeners = new Set();

  function emit(type, data) { listeners.forEach((fn) => fn(type, data)); }
  function on(fn) { listeners.add(fn); return () => listeners.delete(fn); }

  function getCtx() {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
      mixer = new Mixer(ctx);
      decks.A = new Deck('A', mixer.channels.A);
      decks.B = new Deck('B', mixer.channels.B);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  // Sala de reverb gerada por código (ruído que decai).
  function makeImpulse(c, seconds = 2.4, decay = 3) {
    const len = Math.floor(c.sampleRate * seconds);
    const buf = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }

  class Channel {
    constructor(c, name, out) {
      this.c = c;
      this.name = name;
      this.input = c.createGain(); // trim / ganho
      this.low = c.createBiquadFilter(); this.low.type = 'lowshelf'; this.low.frequency.value = 220;
      this.mid = c.createBiquadFilter(); this.mid.type = 'peaking'; this.mid.frequency.value = 1100; this.mid.Q.value = 0.7;
      this.high = c.createBiquadFilter(); this.high.type = 'highshelf'; this.high.frequency.value = 3500;
      this.hp = c.createBiquadFilter(); this.hp.type = 'highpass'; this.hp.frequency.value = 10; this.hp.Q.value = 1.2;
      this.lp = c.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 22000; this.lp.Q.value = 1.2;
      this.fxIn = c.createGain();
      this.dry = c.createGain();
      this.fxOut = c.createGain();
      this.fader = c.createGain();
      this.xf = c.createGain();
      this.analyser = c.createAnalyser(); this.analyser.fftSize = 1024;

      this.input.connect(this.low).connect(this.mid).connect(this.high).connect(this.hp).connect(this.lp).connect(this.fxIn);
      this.fxIn.connect(this.dry).connect(this.fxOut);
      this.fxOut.connect(this.fader).connect(this.xf).connect(out);
      this.fader.connect(this.analyser);

      // --- Efeitos (cada um tem um "envio" que começa desligado) ---
      // Eco (delay)
      this.echoSend = c.createGain(); this.echoSend.gain.value = 0;
      this.echoDelay = c.createDelay(4); this.echoDelay.delayTime.value = 0.375;
      this.echoFb = c.createGain(); this.echoFb.gain.value = 0.45;
      this.echoTone = c.createBiquadFilter(); this.echoTone.type = 'lowpass'; this.echoTone.frequency.value = 4500;
      this.fxIn.connect(this.echoSend).connect(this.echoDelay).connect(this.echoTone).connect(this.fxOut);
      this.echoTone.connect(this.echoFb).connect(this.echoDelay);
      // Reverb
      this.revSend = c.createGain(); this.revSend.gain.value = 0;
      this.rev = c.createConvolver(); this.rev.buffer = makeImpulse(c);
      this.fxIn.connect(this.revSend).connect(this.rev).connect(this.fxOut);
      // Flanger
      this.flSend = c.createGain(); this.flSend.gain.value = 0;
      this.flDelay = c.createDelay(0.05); this.flDelay.delayTime.value = 0.004;
      this.flFb = c.createGain(); this.flFb.gain.value = 0.55;
      this.flLfo = c.createOscillator(); this.flLfo.frequency.value = 0.25;
      this.flDepth = c.createGain(); this.flDepth.gain.value = 0.003;
      this.flLfo.connect(this.flDepth).connect(this.flDelay.delayTime);
      this.flLfo.start();
      this.fxIn.connect(this.flSend).connect(this.flDelay).connect(this.fxOut);
      this.flDelay.connect(this.flFb).connect(this.flDelay);

      this.state = { trim: 0, high: 0, mid: 0, low: 0, killHigh: false, killMid: false, killLow: false,
        filter: 0, volume: 0.85, fxType: 'echo', fxWet: 0.5, fxBeats: 0.75, fxOn: false, dryCut: false };
      this.applyAll();
    }
    set(key, value) { this.state[key] = value; this.apply(key); emit('channel', { ch: this.name, key, value }); }
    ramp(param, v, tc = 0.015) { param.setTargetAtTime(v, this.c.currentTime, tc); }
    applyAll() { Object.keys(this.state).forEach((k) => this.apply(k)); }
    apply(key) {
      const s = this.state;
      switch (key) {
        case 'trim': this.ramp(this.input.gain, dbToGain(s.trim)); break;
        case 'high': case 'killHigh': this.ramp(this.high.gain, s.killHigh ? -40 : s.high); break;
        case 'mid': case 'killMid': this.ramp(this.mid.gain, s.killMid ? -40 : s.mid); break;
        case 'low': case 'killLow': this.ramp(this.low.gain, s.killLow ? -40 : s.low); break;
        case 'filter': {
          const v = s.filter;
          const lpF = v < -0.02 ? 22000 * Math.pow(10, v * 2.4) : 22000; // até ~90 Hz
          const hpF = v > 0.02 ? 15 * Math.pow(10, v * 2.6) : 10;        // até ~6 kHz
          this.ramp(this.lp.frequency, lpF, 0.02);
          this.ramp(this.hp.frequency, hpF, 0.02);
          const q = Math.abs(v) > 0.02 ? 1.2 + Math.abs(v) * 3 : 0.7;
          this.ramp(this.lp.Q, q); this.ramp(this.hp.Q, q);
          break;
        }
        case 'volume': this.ramp(this.fader.gain, Math.pow(s.volume, 1.6)); break;
        case 'dryCut': this.ramp(this.dry.gain, s.dryCut ? 0 : 1, 0.01); break;
        case 'fxType': case 'fxWet': case 'fxOn': case 'fxBeats': this.applyFx(); break;
      }
    }
    applyFx(beatSec = this.beatSec || 0.5) {
      const s = this.state;
      const w = s.fxOn ? s.fxWet : 0;
      this.ramp(this.echoSend.gain, s.fxType === 'echo' ? w : 0, 0.01);
      this.ramp(this.revSend.gain, s.fxType === 'reverb' ? w * 1.4 : 0, 0.01);
      this.ramp(this.flSend.gain, s.fxType === 'flanger' ? w : 0, 0.01);
      this.echoDelay.delayTime.setTargetAtTime(clamp(beatSec * s.fxBeats, 0.02, 3.9), this.c.currentTime, 0.05);
      this.flLfo.frequency.setTargetAtTime(1 / clamp(beatSec * s.fxBeats * 8, 0.5, 30), this.c.currentTime, 0.05);
    }
    level() {
      const d = new Float32Array(this.analyser.fftSize);
      this.analyser.getFloatTimeDomainData(d);
      let pk = 0;
      for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > pk) pk = a; }
      return pk;
    }
  }

  class Mixer {
    constructor(c) {
      this.c = c;
      this.bus = c.createGain();
      this.master = c.createGain(); this.master.gain.value = 0.9;
      this.limiter = c.createDynamicsCompressor();
      this.limiter.threshold.value = -1.5; this.limiter.knee.value = 0; this.limiter.ratio.value = 20;
      this.limiter.attack.value = 0.002; this.limiter.release.value = 0.12;
      this.analyser = c.createAnalyser(); this.analyser.fftSize = 1024;
      this.recDest = c.createMediaStreamDestination();
      this.bus.connect(this.master).connect(this.limiter);
      this.limiter.connect(c.destination);
      this.limiter.connect(this.analyser);
      this.limiter.connect(this.recDest);
      this.channels = { A: new Channel(c, 'A', this.bus), B: new Channel(c, 'B', this.bus) };
      this.state = { crossfader: 0.5, curve: 'smooth', masterVol: 0.9 };
      this.applyXf();
    }
    set(key, value) {
      this.state[key] = value;
      if (key === 'masterVol') this.master.gain.setTargetAtTime(value, this.c.currentTime, 0.015);
      else this.applyXf();
      emit('mixer', { key, value });
    }
    xfGains(x = this.state.crossfader, curve = this.state.curve) {
      if (curve === 'sharp') return { A: clamp((1 - x) / 0.06, 0, 1), B: clamp(x / 0.06, 0, 1) };
      return { A: Math.cos(x * Math.PI / 2), B: Math.sin(x * Math.PI / 2) };
    }
    applyXf() {
      const g = this.xfGains();
      this.channels.A.xf.gain.setTargetAtTime(g.A, this.c.currentTime, 0.01);
      this.channels.B.xf.gain.setTargetAtTime(g.B, this.c.currentTime, 0.01);
    }
    level() {
      const d = new Float32Array(this.analyser.fftSize);
      this.analyser.getFloatTimeDomainData(d);
      let pk = 0;
      for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > pk) pk = a; }
      return { peak: pk, reduction: this.limiter.reduction };
    }
  }

  class Deck {
    constructor(name, channel) {
      this.name = name;
      this.ch = channel;
      this.track = null;   // { id, title, artist, buffer, analysis }
      this.src = null;
      this.playing = false;
      this.offset = 0;     // posição (s) quando começou a tocar
      this.t0 = 0;         // tempo do contexto quando começou
      this.tempo = 0;      // ajuste de velocidade, -0.5..+0.5 (fração)
      this.bend = 0;       // empurrão temporário (nudge)
      this.range = 0.08;
      this.cuePoint = 0;
      this.hotCues = [null, null, null, null];
      this.loop = null;    // { start, end, beats }
      this.quantize = true;
    }
    get c() { return getCtx(); }
    get bpm() { return this.track?.analysis?.bpm || 0; }
    get firstBeat() { return this.track?.analysis?.firstBeat || 0; }
    get rate() { return (1 + this.tempo) * (1 + this.bend); }
    get effBpm() { return this.bpm * (1 + this.tempo); }
    get beatSec() { return this.bpm ? 60 / this.bpm : 0.5; }
    get duration() { return this.track?.buffer?.duration || 0; }

    load(track) {
      this.stop(true);
      this.track = track;
      this.offset = 0;
      this.loop = null;
      this.hotCues = track.hotCues ? [...track.hotCues] : [null, null, null, null];
      this.cuePoint = track.analysis ? Math.max(0, this.firstBeat) : 0;
      this.offset = this.cuePoint;
      this.ch.beatSec = this.beatSec / this.rate;
      this.ch.applyFx(this.ch.beatSec);
      emit('load', { deck: this.name });
    }

    position() {
      if (!this.playing) return this.offset;
      let p = this.offset + (this.c.currentTime - this.t0) * this.rate;
      if (this.loop && p >= this.loop.end) {
        const len = this.loop.end - this.loop.start;
        p = this.loop.start + ((p - this.loop.start) % len);
      }
      return p;
    }

    rebase() { this.offset = this.position(); this.t0 = this.c.currentTime; }

    startSource(at) {
      const c = this.c;
      if (this.src) { try { this.src.onended = null; this.src.stop(); } catch (e) {} this.src.disconnect(); }
      const s = c.createBufferSource();
      s.buffer = this.track.buffer;
      s.playbackRate.value = this.rate;
      if (this.loop && at < this.loop.end) {
        s.loop = true; s.loopStart = this.loop.start; s.loopEnd = this.loop.end;
      }
      s.connect(this.ch.input);
      s.start(0, clamp(at, 0, this.duration - 0.001));
      s.onended = () => { if (this.src === s && this.playing) { this.playing = false; this.offset = this.duration; this.src = null; emit('state', { deck: this.name }); emit('ended', { deck: this.name }); } };
      this.src = s;
      this.offset = at;
      this.t0 = c.currentTime;
    }

    play() {
      if (!this.track || this.playing) return;
      if (this.offset >= this.duration - 0.05) this.offset = this.cuePoint;
      this.playing = true;
      this.startSource(this.offset);
      emit('state', { deck: this.name });
    }
    pause() {
      if (!this.playing) return;
      this.offset = this.position();
      this.playing = false;
      if (this.src) { this.src.onended = null; try { this.src.stop(); } catch (e) {} this.src.disconnect(); this.src = null; }
      emit('state', { deck: this.name });
    }
    stop(silent) {
      this.pause();
      if (!silent) emit('state', { deck: this.name });
    }
    toggle() { this.playing ? this.pause() : this.play(); }

    seek(t) {
      if (!this.track) return;
      t = clamp(t, 0, this.duration - 0.01);
      if (this.loop && (t < this.loop.start || t >= this.loop.end)) this.loop = null;
      if (this.playing) this.startSource(t); else this.offset = t;
      emit('seek', { deck: this.name });
    }

    // Arredonda para a batida mais próxima (quantize).
    snap(t, force) {
      if (!(this.quantize || force) || !this.bpm) return t;
      const b = Math.round((t - this.firstBeat) / this.beatSec);
      return this.firstBeat + b * this.beatSec;
    }
    beatPhase(t = this.position()) {
      if (!this.bpm) return 0;
      const b = (t - this.firstBeat) / this.beatSec;
      return b - Math.floor(b);
    }
    beatIndex(t = this.position()) { return this.bpm ? Math.floor((t - this.firstBeat) / this.beatSec + 1e-6) : 0; }

    // Pula mantendo o deck "no tempo" (mesma fase da batida).
    jumpTo(target) {
      if (!this.playing || !this.quantize || !this.bpm) return this.seek(target);
      const ph = this.beatPhase();
      const tb = Math.round((target - this.firstBeat) / this.beatSec);
      this.seek(this.firstBeat + (tb + ph) * this.beatSec);
    }

    cue() {
      if (!this.track) return;
      if (this.playing) { this.pause(); this.seek(this.cuePoint); }
      else { this.cuePoint = this.snap(this.position()); this.seek(this.cuePoint); }
      emit('cues', { deck: this.name });
    }

    hotCue(i, del) {
      if (!this.track) return;
      if (del) { this.hotCues[i] = null; }
      else if (this.hotCues[i] == null) { this.hotCues[i] = this.snap(this.position()); }
      else { this.jumpTo(this.hotCues[i]); if (!this.playing) this.play(); }
      this.track.hotCues = [...this.hotCues];
      emit('cues', { deck: this.name });
    }

    setLoop(beats) {
      if (!this.track) return;
      if (this.loop && this.loop.beats === beats) return this.exitLoop();
      const pos = this.position();
      const len = beats * this.beatSec;
      let start = this.bpm ? this.firstBeat + Math.floor((pos - this.firstBeat) / this.beatSec) * this.beatSec : pos;
      if (beats < 1 && this.bpm) start = this.firstBeat + Math.floor((pos - this.firstBeat) / len) * len;
      this.loop = { start, end: start + len, beats };
      if (this.playing) {
        if (this.src && pos < this.loop.end) {
          this.rebase();
          this.src.loopStart = this.loop.start; this.src.loopEnd = this.loop.end; this.src.loop = true;
        } else this.startSource(start);
      }
      emit('loop', { deck: this.name });
    }
    resizeLoop(factor) {
      if (!this.loop) return;
      const beats = clamp(this.loop.beats * factor, 1 / 8, 64);
      const pos = this.position();
      this.loop = { start: this.loop.start, end: this.loop.start + beats * this.beatSec, beats };
      if (this.playing) {
        if (pos >= this.loop.end) this.startSource(this.loop.start + ((pos - this.loop.start) % (this.loop.end - this.loop.start)));
        else { this.rebase(); this.src.loopEnd = this.loop.end; }
      }
      emit('loop', { deck: this.name });
    }
    exitLoop() {
      if (!this.loop) return;
      if (this.playing && this.src) { this.rebase(); this.src.loop = false; }
      this.loop = null;
      emit('loop', { deck: this.name });
    }

    beatJump(beats) {
      if (!this.track) return;
      const t = this.position() + beats * this.beatSec;
      if (this.loop) { const d = beats * this.beatSec; this.loop = { ...this.loop, start: this.loop.start + d, end: this.loop.end + d }; }
      if (this.playing) this.startSource(clamp(t, 0, this.duration - 0.01)); else this.offset = clamp(t, 0, this.duration);
      emit('seek', { deck: this.name });
    }

    setRate() {
      if (this.playing) {
        this.rebase();
        this.src.playbackRate.setTargetAtTime(this.rate, this.c.currentTime, 0.005);
      }
      this.ch.beatSec = this.beatSec / this.rate;
      this.ch.applyFx(this.ch.beatSec);
    }
    setTempo(frac) { this.tempo = clamp(frac, -0.5, 0.5); this.setRate(); emit('tempo', { deck: this.name }); }
    setBend(b) { this.bend = b; this.setRate(); }

    // Sincroniza com o outro deck: mesmo BPM e batidas alinhadas.
    sync(other) {
      if (!this.bpm || !other || !other.bpm) return false;
      let target = other.effBpm;
      let ratio = target / this.bpm;
      if (ratio > 1.5) target /= 2; else if (ratio < 0.67) target *= 2;
      this.setTempo(target / this.bpm - 1);
      if (Math.abs(this.tempo) > this.range) this.range = Math.abs(this.tempo) > 0.16 ? 0.5 : 0.16;
      if (other.playing && this.playing) this.alignPhase(other);
      emit('tempo', { deck: this.name });
      return true;
    }
    alignPhase(other) {
      let d = other.beatPhase() - this.beatPhase();
      if (d > 0.5) d -= 1; if (d < -0.5) d += 1;
      // alinha também o compasso (o "1" cai junto do "1")
      const ob = ((other.beatIndex() % 4) + 4) % 4, tb = ((this.beatIndex() % 4) + 4) % 4;
      let barD = ob - tb; if (barD > 2) barD -= 4; if (barD < -1) barD += 4;
      const t = this.position() + (d + barD) * this.beatSec;
      if (this.loop) this.loop = null;
      this.startSource(clamp(t, 0, this.duration - 0.01));
    }
  }

  // --- Gravação do mix ---
  let recorder = null, chunks = [], recStart = 0;
  function startRecording() {
    getCtx();
    const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
    const mimeType = types.find((t) => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || '';
    recorder = new MediaRecorder(mixer.recDest.stream, mimeType ? { mimeType, audioBitsPerSecond: 256000 } : undefined);
    chunks = [];
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.start(1000);
    recStart = performance.now();
    emit('rec', { on: true });
  }
  function stopRecording() {
    return new Promise((resolve) => {
      if (!recorder) return resolve(null);
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        recorder = null;
        emit('rec', { on: false });
        resolve(blob);
      };
      recorder.stop();
    });
  }
  const recording = () => !!recorder;
  const recElapsed = () => (recorder ? (performance.now() - recStart) / 1000 : 0);

  async function decode(arrayBuffer) { return getCtx().decodeAudioData(arrayBuffer); }

  return {
    getCtx, on, emit, decode,
    get mixer() { getCtx(); return mixer; },
    deck: (n) => { getCtx(); return decks[n]; },
    other: (n) => { getCtx(); return decks[n === 'A' ? 'B' : 'A']; },
    startRecording, stopRecording, recording, recElapsed,
  };
})();
