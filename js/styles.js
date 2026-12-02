// Estilos musicais: padrões de batida prontos, faixa de BPM, instrumentos típicos e explicações.
// Notação das linhas (16 passos = 1 compasso de 4 tempos, cada tempo tem 4 passos):
//   bateria:  X = forte, x = normal, o = fraco, . = nada
//   baixo:    1 = nota base do acorde, 3 = terça, 5 = quinta, 8 = oitava acima, - = segura a nota anterior, . = nada
//   acordes:  x = toca o acorde, - = segura
window.DJ = window.DJ || {};

DJ.styles = (() => {
  const S = {
    funk: {
      name: 'Funk carioca', family: 'Brasileiros', bpm: 130, range: [125, 135], swing: 0, key: { pc: 9, minor: true },
      simple: 'A batida do baile: o "tamborzão", com graves pesados e palmas fortes. Feito para dançar.',
      tech: '125–135 BPM. Base no tamborzão (padrão sincopado de bumbo e atabaque herdado do Miami bass e de ritmos afro-brasileiros), 808 e palmas no 2 e no 4. Pouca harmonia; o foco é o ritmo e a voz.',
      drums: [
        { inst: 'kick', vol: 1, steps: 'X..x..X...X..x..' },
        { inst: 'clap', vol: 0.9, steps: '....X.......X...' },
        { inst: 'conga', vol: 0.7, steps: '..x..x..x.x..x.x' },
        { inst: 'congaL', vol: 0.7, steps: 'x.....x.....x...' },
        { inst: 'hat', vol: 0.5, steps: '..x...x...x...x.' },
      ],
      bass: { inst: 'k808', vol: 0.9, steps: '1-.1-.1-..1-.1..' },
      chords: { inst: 'brass', vol: 0.5, prog: [0, 0, 5, 6], steps: 'x...............' },
      lead: 'brass',
    },
    bregafunk: {
      name: 'Brega funk', family: 'Brasileiros', bpm: 165, range: [155, 172], swing: 0, key: { pc: 2, minor: true },
      simple: 'Funk de Recife: rápido, com aquele "pa-pa" quebrado e muito balanço.',
      tech: '155–172 BPM. Bumbo em semínimas com caixa deslocada (parente do dembow), 808 com notas curtas e sintetizadores agudos. Muitas vezes é sentido como "metade" (cerca de 82 BPM).',
      drums: [
        { inst: 'kick', vol: 1, steps: 'X...X...X...X...' },
        { inst: 'snare', vol: 0.8, steps: '...x..x....x..x.' },
        { inst: 'clap', vol: 0.6, steps: '....X.......X...' },
        { inst: 'hat', vol: 0.45, steps: 'x.x.x.x.x.x.x.x.' },
        { inst: 'tamborim', vol: 0.5, steps: '.x...x...x...x.x' },
      ],
      bass: { inst: 'k808', vol: 0.85, steps: '1..1..1.5..5..8.' },
      chords: { inst: 'lead', vol: 0.6, prog: [0, 5, 2, 6], steps: 'x..x..x...x..x..' },
      lead: 'lead',
    },
    piseiro: {
      name: 'Piseiro / pisadinha', family: 'Brasileiros', bpm: 155, range: [145, 165], swing: 0, key: { pc: 7, minor: false },
      simple: 'O som do teclado e do paredão: batida reta e animada, teclado "chorando" e baixo pulando. Estilo do João Gomes e Barões da Pisadinha.',
      tech: '145–165 BPM. Bumbo em todos os tempos (four on the floor), palma no 2 e 4, chimbal no contratempo, baixo de teclado sincopado e solos de "teclado de piseiro" (timbre de sanfona/lead) em escala maior.',
      drums: [
        { inst: 'kick', vol: 1, steps: 'X...X...X...X...' },
        { inst: 'clap', vol: 0.75, steps: '....X.......X...' },
        { inst: 'hatO', vol: 0.4, steps: '..x...x...x...x.' },
        { inst: 'shaker', vol: 0.35, steps: 'xoxoxoxoxoxoxoxo' },
      ],
      bass: { inst: 'bass', vol: 0.85, steps: '1..1..5.1..1..8.' },
      chords: { inst: 'keys', vol: 0.45, prog: [0, 4, 5, 3], steps: '..x...x...x...x.' },
      lead: 'lead',
    },
    forro: {
      name: 'Forró (baião)', family: 'Brasileiros', bpm: 125, range: [110, 140], swing: 0.08, key: { pc: 7, minor: false },
      simple: 'O trio pé de serra: zabumba, triângulo e sanfona. Gingado de dois pra lá, dois pra cá.',
      tech: '110–140 BPM. Zabumba no padrão do baião (colcheia pontuada + semicolcheia), triângulo contínuo com acento no contratempo, sanfona em escala maior/mixolídia.',
      drums: [
        { inst: 'zabumba', vol: 1, steps: 'X..x....X..x....' },
        { inst: 'bacalhau', vol: 0.6, steps: '....x.x.....x.x.' },
        { inst: 'triangle', vol: 0.7, steps: 'oxoXoxoXoxoXoxoX' },
        { inst: 'shaker', vol: 0.25, steps: 'x.x.x.x.x.x.x.x.' },
      ],
      bass: { inst: 'abass', vol: 0.7, steps: '1..5....1..5....' },
      chords: { inst: 'sanfona', vol: 0.45, prog: [0, 3, 4, 0], steps: 'x...x...x...x...' },
      lead: 'sanfona',
    },
    pagode: {
      name: 'Pagode', family: 'Brasileiros', bpm: 100, range: [88, 122], swing: 0.12, key: { pc: 2, minor: false },
      simple: 'Roda de samba: pandeiro, tantã, surdo e cavaquinho. Batida gostosa e balançada.',
      tech: '88–122 BPM (pagode romântico mais lento, de roda mais rápido). Surdo marcando o tempo 2 (o mais forte do samba), pandeiro em semicolcheias, tamborim no "teleco-teco", harmonia com acordes de sétima.',
      drums: [
        { inst: 'surdo', vol: 0.9, steps: '........X.......' },
        { inst: 'tanta', vol: 0.6, steps: 'x..x..x.x..x..x.' },
        { inst: 'pandeiro', vol: 0.8, steps: 'XoxoXoxoXoxoXoxo' },
        { inst: 'tamborim', vol: 0.55, steps: 'x.xx.x.x.xx.x.x.' },
        { inst: 'shaker', vol: 0.3, steps: 'xxxxxxxxxxxxxxxx' },
      ],
      bass: { inst: 'abass', vol: 0.75, steps: '1...5.1.1...5.8.' },
      chords: { inst: 'guitar', vol: 0.5, prog: [0, 5, 1, 4], steps: 'x.x..x.x.x.x..x.', seventh: true },
      lead: 'guitar',
    },
    sertanejo: {
      name: 'Sertanejo', family: 'Brasileiros', bpm: 80, range: [70, 92], swing: 0.05, key: { pc: 4, minor: false },
      simple: 'Violão dedilhado, batida de balada e refrão para cantar junto. Clima de "modão" e sofrência.',
      tech: '70–92 BPM. Bateria pop simples (bumbo no 1 e no "3 e", caixa no 2 e no 4), violão em arpejos/batida, baixo seguindo a fundamental. Progressões I–V–vi–IV.',
      drums: [
        { inst: "akick", vol: 0.9, steps: "X.....x.X......." },
        { inst: "asnare", vol: 0.75, steps: "....X.......X..." },
        { inst: "ahat", vol: 0.5, steps: "x.x.x.x.x.x.x.x." },
      ],
      bass: { inst: 'abass', vol: 0.7, steps: '1-----.51-----.5' },
      chords: { inst: 'guitar', vol: 0.55, prog: [0, 4, 5, 3], steps: 'x.xx.xx.x.xx.xx.' },
      lead: 'piano',
    },
    batidao: {
      name: "Batidão (tipo Resenha dos Amigos)", family: "Brasileiros", bpm: 145, range: [136, 160], swing: 0.02, key: { pc: 4, minor: false },
      simple: "O batidão do paredão: bumbo marcado em 3+3+2, palma junto do bumbo, ganzá correndo e teclado. Parecido com a base de \"Resenha dos Amigos\".",
      tech: "136–160 BPM. Desenho tirado da bateria de \"Resenha dos Amigos\" (DG e Batidão Stronda) pelo próprio app: bumbo nos passos 1, 7, 9 e 13 (síncope 3+3+2), palma reforçando o bumbo e no 2 e 4, ganzá em semicolcheias com acento, baixo seguindo o bumbo e teclado no contratempo.",
      drums: [
        { inst: "akick", vol: 1, steps: "X.....x.x...x..." },
        { inst: "clap", vol: 0.75, steps: "X...o.X.o...X.o." },
        { inst: "shaker", vol: 0.5, steps: "X.xox.x.x.x.X.x." },
        { inst: "tamborim", vol: 0.35, steps: "..o...o...o...o." },
      ],
      bass: { inst: "abass", vol: 0.85, steps: "1.....1.5...1..." },
      chords: { inst: "keys", vol: 0.45, prog: [0, 4, 5, 3], steps: "..x...x...x...x." },
      lead: "keys",
    },
    trap: {
      name: 'Trap', family: 'Urbanos', bpm: 140, range: [130, 160], swing: 0, key: { pc: 1, minor: true }, halfTime: true,
      simple: 'Graves 808 enormes, chimbal correndo e caixa pesada. Som escuro e marcante.',
      tech: '130–160 BPM com sensação de metade (half-time): a caixa cai só no tempo 3. Chimbal em semicolcheias com "rolls" (fusas), 808 longo com slides de nota, melodias em escala menor.',
      drums: [
        { inst: 'k808', vol: 0.9, steps: 'X......x..X.....' },
        { inst: 'clap', vol: 0.9, steps: '........X.......' },
        { inst: 'snare', vol: 0.5, steps: '........X.......' },
        { inst: 'hat', vol: 0.5, steps: 'xxxxxxxxxxxXxxxx' },
        { inst: 'hatO', vol: 0.3, steps: '......x.......x.' },
      ],
      bass: null,
      chords: { inst: 'pad', vol: 0.4, prog: [0, 5, 3, 6], steps: 'x---------------' },
      lead: 'pluck',
      rolls: true,
    },
    hiphop: {
      name: 'Hip hop (boom bap)', family: 'Urbanos', bpm: 90, range: [82, 98], swing: 0.18, key: { pc: 5, minor: true },
      simple: 'O rap clássico: "bum-bap", batida com balanço, ótima para rimar.',
      tech: '82–98 BPM, swing nas semicolcheias. Bumbo sincopado, caixa forte no 2 e no 4 ("bap"), samples de teclado/jazz, baixo grave e simples.',
      drums: [
        { inst: 'kick2', vol: 1, steps: 'X......X.XX.....' },
        { inst: 'asnare', vol: 0.9, steps: '....X.......X...' },
        { inst: 'ahat', vol: 0.45, steps: 'x.x.x.x.x.x.x.xx' },
      ],
      bass: { inst: 'bass', vol: 0.7, steps: '1......1.11.....' },
      chords: { inst: 'keys', vol: 0.5, prog: [0, 3, 5, 4], steps: 'x.......x.......', seventh: true },
      lead: 'keys',
    },
    reggaeton: {
      name: 'Reggaeton', family: 'Urbanos', bpm: 95, range: [88, 100], swing: 0, key: { pc: 11, minor: true },
      simple: 'O "tum-tchi-tum-tchá" latino (dembow). Dá vontade de dançar colado.',
      tech: '88–100 BPM. Ritmo dembow: bumbo em todos os tempos e caixa no padrão 3+3+2 (passos 4, 7, 12 e 15), baixo seguindo o bumbo, acordes menores.',
      drums: [
        { inst: 'kick', vol: 1, steps: 'X...X...X...X...' },
        { inst: 'snare', vol: 0.8, steps: '...x..x....x..x.' },
        { inst: 'hat', vol: 0.4, steps: 'x.x.x.x.x.x.x.x.' },
        { inst: 'rim', vol: 0.4, steps: '..x.......x.....' },
      ],
      bass: { inst: 'k808', vol: 0.8, steps: '1..1..1.1..1..1.' },
      chords: { inst: 'pluck', vol: 0.5, prog: [0, 5, 2, 6], steps: 'x..x..x.x..x..x.' },
      lead: 'pluck',
    },
    drill: {
      name: 'Drill', family: 'Urbanos', bpm: 142, range: [138, 146], swing: 0, key: { pc: 6, minor: true }, halfTime: true,
      simple: 'Primo sombrio do trap: 808 deslizando, caixa atrasada e chimbal em "galope".',
      tech: '138–146 BPM em half-time. Caixas nos passos 9 e 15 (deslocadas), chimbal em tercinas/síncopes, 808 com glides longos entre notas, melodias menores e tensas.',
      drums: [
        { inst: 'k808', vol: 0.9, steps: 'X.........X..x..' },
        { inst: 'snare', vol: 0.85, steps: '........X.....X.' },
        { inst: 'hat', vol: 0.5, steps: 'x..x..x.x..x.x..' },
        { inst: 'rim', vol: 0.35, steps: '...x.......x....' },
      ],
      bass: null,
      chords: { inst: 'pad', vol: 0.4, prog: [0, 1, 5, 4], steps: 'x-------x-------' },
      lead: 'piano',
      slides: true,
    },
    rnb: {
      name: 'R&B', family: 'Urbanos', bpm: 75, range: [65, 85], swing: 0.12, key: { pc: 3, minor: false },
      simple: 'Romântico e suave: teclado macio, estalos de dedo e graves aveludados.',
      tech: '65–85 BPM. Acordes de sétima e nona no piano elétrico, estalos/caixa no 2 e no 4, chimbal com swing, baixo melódico e 808 suave.',
      drums: [
        { inst: 'kick', vol: 0.85, steps: 'X.....x...X.....' },
        { inst: 'snap', vol: 0.8, steps: '....X.......X...' },
        { inst: 'hat', vol: 0.35, steps: 'x.xxx.x.x.xxx.x.' },
      ],
      bass: { inst: 'k808', vol: 0.6, steps: '1-----..5---1---' },
      chords: { inst: 'keys', vol: 0.55, prog: [0, 5, 1, 4], steps: 'x-----x---------', seventh: true },
      lead: 'keys',
    },
  };

  // Instrumentos gravados de verdade (js/bank.js) nos estilos naturais. Funk, trap, drill e reggaeton seguem eletrônicos.
  const REAL = {
    pagode: { surdo: "rsurdo", tanta: "rtanta", tamborim: "rbloco", abass: "baixoac", guitar: "violao" },
    sertanejo: { akick: "rkick", asnare: "rsnare", ahat: "rhat", abass: "baixoel", guitar: "violaoaco", piano: "pianor" },
    forro: { zabumba: "rzabumba", abass: "baixoac", sanfona: "sanfonar" },
    piseiro: { kick: "rkick", bass: "baixoel", keys: "teclado", lead: "sanfonar" },
    batidao: { akick: "rkick", abass: "baixoel", keys: "teclado" },
    hiphop: { kick2: "rkick", asnare: "rsnare", ahat: "rhat", bass: "baixoac", keys: "teclado" },
    rnb: { kick: "rkick", hat: "rhat", k808: "baixoel", keys: "teclado" },
  };
  for (const [id, map] of Object.entries(REAL)) {
    const s = S[id]; if (!s) continue;
    s.drums.forEach((d) => { if (map[d.inst]) d.inst = map[d.inst]; });
    if (s.bass && map[s.bass.inst]) s.bass.inst = map[s.bass.inst];
    if (s.chords && map[s.chords.inst]) s.chords.inst = map[s.chords.inst];
    if (map[s.lead]) s.lead = map[s.lead];
    s.real = true;
  }

  const FAMILIES = ['Brasileiros', 'Urbanos'];
  const MINOR = [0, 2, 3, 5, 7, 8, 10], MAJOR = [0, 2, 4, 5, 7, 9, 11];
  const scaleOf = (minor) => (minor ? MINOR : MAJOR);

  function parseBass(str) {
    if (!str) return null;
    const out = Array(16).fill(null);
    for (let i = 0; i < 16; i++) {
      const ch = str[i];
      if ('1358'.includes(ch)) {
        let len = 1; while (str[i + len] === '-') len++;
        out[i] = { n: { 1: 0, 3: 'third', 5: 7, 8: 12 }[ch], len };
      }
    }
    return out;
  }

  // Monta um padrão (o "beat") a partir de um estilo.
  function toPattern(id, overrides = {}) {
    const s = S[id];
    const p = {
      name: s.name, styleId: id, bpm: s.bpm, swing: s.swing || 0,
      key: { ...s.key }, bars: 4,
      drums: s.drums.map((d) => ({ ...d })),
      bass: s.bass ? { inst: s.bass.inst, vol: s.bass.vol, steps: parseBass(s.bass.steps) } : null,
      chords: s.chords ? { ...s.chords, prog: [...s.chords.prog] } : null,
      melody: { inst: s.lead || 'lead', vol: 0.5, notes: Array(64).fill(null) },
      ...overrides,
    };
    if (s.rolls) p.rolls = true;
    if (s.family === "Brasileiros" || s.humanize) p.humanize = true;
    if (s.slides) p.slides = true;
    // 808 em estilos sem linha de baixo: a nota segue o acorde
    return p;
  }

  // Qual BPM usar num estilo para uma voz que está em "vocalBpm" (pode usar metade/dobro).
  function fitTempo(styleId, vocalBpm) {
    const s = S[styleId];
    const cands = [vocalBpm, vocalBpm * 2, vocalBpm / 2];
    let best = null;
    for (const b of cands) {
      const clamped = Math.min(s.range[1], Math.max(s.range[0], b));
      const change = clamped / b;
      const cost = Math.abs(Math.log2(change));
      if (!best || cost < best.cost) best = { bpm: Math.round(clamped * 10) / 10, factor: b / vocalBpm, change, cost };
    }
    return best; // change = quanto a voz precisa acelerar (1.05 = 5% mais rápido)
  }

  return { S, FAMILIES, scaleOf, toPattern, fitTempo, parseBass, list: () => Object.keys(S) };
})();
