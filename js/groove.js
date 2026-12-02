// "Batida parecida com uma música": escuta a bateria de uma música (separada pela IA),
// descobre em que momentos de cada compasso caem o bumbo, a caixa/palma e o chimbal,
// e transforma isso num padrão que o app toca com os próprios instrumentos (parecido, não igual).
window.DJ = window.DJ || {};

DJ.groove = (() => {
  // energia por banda (graves, médios, agudos) em quadros de ~5 ms
  function bands(buf) {
    const sr = buf.sampleRate, x = buf.getChannelData(0), y = buf.numberOfChannels > 1 ? buf.getChannelData(1) : x;
    const hop = Math.round(sr / 200), n = Math.floor(x.length / hop);
    const lo = new Float32Array(n), mi = new Float32Array(n), hi = new Float32Array(n);
    const aL = Math.exp(-2 * Math.PI * 150 / sr), aM = Math.exp(-2 * Math.PI * 2500 / sr);
    let l = 0, m = 0;
    for (let f = 0; f < n; f++) {
      let sl = 0, sm = 0, sh = 0;
      for (let i = f * hop; i < (f + 1) * hop; i++) {
        const v = (x[i] + y[i]) * 0.5;
        l = l * aL + v * (1 - aL);           // abaixo de ~150 Hz: bumbo/surdo
        m = m * aM + v * (1 - aM);           // abaixo de ~2,5 kHz
        const mid = m - l, high = v - m;     // 150 Hz–2,5 kHz: caixa/palma; acima: chimbal/ganzá
        sl += l * l; sm += mid * mid; sh += high * high;
      }
      lo[f] = Math.log(1e-9 + sl / hop); mi[f] = Math.log(1e-9 + sm / hop); hi[f] = Math.log(1e-9 + sh / hop);
    }
    return { lo, mi, hi, fps: sr / hop };
  }
  // força do "ataque" (subida de energia) perto de cada instante
  function onset(e, f) {
    let best = 0;
    for (let k = f - 2; k <= f + 2; k++) if (k > 3 && k < e.length) best = Math.max(best, e[k] - Math.min(e[k - 2], e[k - 3]));
    return best;
  }

  // Devolve, para cada banda, a força média em cada um dos 16 passos do compasso (0..1).
  function stepProfile(drums, bpm, firstBeat) {
    const { lo, mi, hi, fps } = bands(drums);
    const stepSec = 60 / bpm / 4;
    const totalSteps = Math.floor((drums.duration - firstBeat) / stepSec);
    const prof = { lo: new Float32Array(16), mi: new Float32Array(16), hi: new Float32Array(16) };
    const cnt = new Float32Array(16);
    for (let s = 0; s < totalSteps; s++) {
      const f = Math.round((firstBeat + s * stepSec) * fps);
      const k = s % 16;
      prof.lo[k] += onset(lo, f); prof.mi[k] += onset(mi, f); prof.hi[k] += onset(hi, f); cnt[k]++;
    }
    for (const b of ['lo', 'mi', 'hi']) {
      let mx = 1e-9;
      for (let k = 0; k < 16; k++) { prof[b][k] /= Math.max(1, cnt[k]); mx = Math.max(mx, prof[b][k]); }
      for (let k = 0; k < 16; k++) prof[b][k] /= mx;
    }
    return prof;
  }
  // transforma a força em notação de passos: X forte, x normal, o fraco, . nada
  function toSteps(arr, th = 0.5) {
    return Array.from(arr, (v) => (v >= 0.85 ? 'X' : v >= th + 0.15 ? 'x' : v >= th ? 'o' : '.')).join('');
  }

  // Escolhe o estilo da casa mais parecido (pelo BPM) para emprestar instrumentos e harmonia.
  function nearestStyle(bpm) {
    let best = 'pagode', cost = Infinity;
    for (const id of DJ.styles.list()) { const f = DJ.styles.fitTempo(id, bpm); if (f.cost < cost) { cost = f.cost; best = id; } }
    return best;
  }

  // Cria o padrão de batida parecido com a música.
  async function fromTrack(tr, { onProgress, kit = 'acustico' } = {}) {
    if (!tr.analysis) await DJ.library.analyzeTrack(tr);
    const stems = await DJ.stems.get(tr, { onProgress });
    const a = tr.analysis;
    const prof = stepProfile(stems.drums, a.bpm, a.firstBeat);
    // a faixa do meio também "ouve" o bumbo: descontamos para sobrar só caixa/palma
    const midOnly = prof.mi.map((v, i) => Math.max(0, v - 0.75 * prof.lo[i]));
    const mMax = Math.max(1e-9, ...midOnly); for (let i = 0; i < 16; i++) midOnly[i] /= mMax;
    const kick = toSteps(prof.lo, 0.55), snare = toSteps(prof.mi, 0.6), hat = toSteps(prof.hi, 0.45);
    // baixo: quando o baixo "ataca" em cada passo
    const bassProf = stepProfile(stems.bass, a.bpm, a.firstBeat).lo;
    const bassSteps = Array.from(bassProf, (v, i) => (v >= 0.55 ? { n: i % 8 === 6 ? 7 : 0, len: 2 } : null));
    const base = nearestStyle(a.bpm);
    const sty = DJ.styles.S[base];
    const p = DJ.styles.toPattern(base);
    p.name = `Parecida com ${tr.title}`;
    p.bpm = Math.round(a.bpm);
    p.key = a.key ? { ...a.key } : { ...sty.key };
    p.swing = 0.04;
    p.humanize = true;
    const K = KITS[kit] || KITS.acustico;
    p.drums = [
      { inst: K.kick, vol: 1, steps: kick },
      { inst: K.snare, vol: 0.85, steps: snare },
      { inst: K.hat, vol: 0.55, steps: hat },
    ].filter((r) => /[Xxo]/.test(r.steps));
    if (bassSteps.some(Boolean)) p.bass = { inst: K.bass, vol: 0.8, steps: bassSteps };
    p.chords = { inst: K.chords, vol: 0.45, prog: sty.chords ? [...sty.chords.prog] : [0, 4, 5, 3], steps: 'x.....x.x.....x.' };
    p.melody = { inst: K.chords, vol: 0.4, notes: Array(64).fill(null), mute: true };
    p.source = { trackId: tr.id, title: tr.title, profile: { kick, snare, hat } };
    return p;
  }

  // Conjuntos de instrumentos: acústico (banda de verdade), batidão (paredão) e eletrônico.
  const KITS = {
    acustico: { name: 'Banda (instrumentos gravados)', kick: 'rkick', snare: 'rsnare', hat: 'rhat', extra: 'shaker', bass: 'baixoel', chords: 'violao' },
    batidao: { name: 'Batidão / paredão', kick: 'rkick', snare: 'clap', hat: 'shaker', extra: 'tamborim', bass: 'baixoel', chords: 'teclado' },
    eletronico: { name: 'Eletrônico', kick: 'kick', snare: 'snare', hat: 'hat', extra: null, bass: 'bass', chords: 'pad' },
  };

  // Troca os instrumentos de qualquer batida por um conjunto (Banda, Batidão, Eletrônico), mantendo o desenho.
  const ROLE = {
    kick: ['kick', 'kick2', 'akick', 'rkick', 'zabumba', 'surdo', 'k808'],
    snare: ['snare', 'asnare', 'rsnare', 'clap', 'snap', 'rim'],
    hat: ['hat', 'ahat', 'rhat', 'hatO', 'shaker', 'pandeiro', 'triangle'],
  };
  function applyKit(p, kit) {
    const K = KITS[kit];
    if (!K) return p;
    const q = JSON.parse(JSON.stringify(p));
    for (const row of q.drums) {
      if (row.inst.startsWith('sample:')) continue;
      if (ROLE.kick.includes(row.inst) && row.inst !== 'zabumba' && row.inst !== 'surdo') row.inst = K.kick;
      else if (ROLE.snare.includes(row.inst)) row.inst = K.snare;
      else if (['hat', 'ahat', 'rhat', 'shaker'].includes(row.inst)) row.inst = K.hat;
    }
    if (q.bass) q.bass.inst = K.bass;
    if (q.chords) q.chords.inst = K.chords;
    if (q.melody && !q.melody.inst?.startsWith('sample:')) q.melody.inst = kit === 'eletronico' ? 'lead' : kit === 'batidao' ? 'teclado' : 'pianor';
    q.humanize = kit !== 'eletronico';
    q.kit = kit;
    return q;
  }

  return { fromTrack, stepProfile, KITS, nearestStyle, applyKit };
})();
