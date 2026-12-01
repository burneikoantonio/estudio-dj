// Seu gosto: aprende com curtidas/descartes e com o que você salva, exporta e toca,
// e usa isso para recomendar estilos de remix e músicas para modificar.
window.DJ = window.DJ || {};

DJ.taste = (() => {
  const W = { like: 3, dislike: -3, save: 2, export: 3, play: 0.4, create: 1, preview: 0.2 };
  let prof = { styles: {}, tracks: {}, bpm: [], history: [] };
  let loaded = false;
  const listeners = new Set();

  async function load() {
    if (loaded) return prof;
    prof = (await DJ.db.getMeta('taste')) || prof;
    prof.styles ||= {}; prof.tracks ||= {}; prof.bpm ||= []; prof.history ||= [];
    loaded = true;
    return prof;
  }
  const save = () => DJ.db.setMeta('taste', prof);

  async function record(type, { styleId, trackId, bpm } = {}) {
    await load();
    const w = W[type] || 0;
    if (styleId) prof.styles[styleId] = (prof.styles[styleId] || 0) + w;
    if (trackId) prof.tracks[trackId] = (prof.tracks[trackId] || 0) + w;
    if (bpm && w > 0) { prof.bpm.push(bpm); if (prof.bpm.length > 60) prof.bpm.shift(); }
    prof.history.push({ type, styleId, trackId, at: Date.now() });
    if (prof.history.length > 300) prof.history.shift();
    await save();
    listeners.forEach((fn) => fn());
  }

  const styleAffinity = (id) => Math.tanh((prof.styles[id] || 0) / 8); // -1..1
  const tried = (id) => prof.history.some((h) => h.styleId === id);

  // Estilos recomendados para uma voz (BPM e tom da música de origem).
  function recommendStyles({ bpm, key } = {}, n = 4) {
    const ST = DJ.styles;
    const out = ST.list().map((id) => {
      const s = ST.S[id];
      const fit = bpm ? ST.fitTempo(id, bpm) : { bpm: s.bpm, change: 1, cost: 0, factor: 1 };
      const tempoScore = Math.max(0, 1 - fit.cost / 0.25); // até ~19% de mudança ainda vale algo
      const aff = styleAffinity(id);
      const novelty = tried(id) ? 0 : 0.08;
      const score = 0.6 * tempoScore + 0.3 * (aff + 1) / 2 + novelty + Math.random() * 0.04;
      const pct = Math.round((fit.change - 1) * 100);
      const how = fit.factor === 2 ? ' contando a voz em "tempo dobrado"' : fit.factor === 0.5 ? ' contando a voz em "meio tempo"' : '';
      const tech = bpm
        ? `Voz em ${bpm.toFixed(0)} BPM → ${s.name} em ${fit.bpm} BPM${how}: a voz ${pct === 0 ? 'não muda de velocidade' : `fica ${Math.abs(pct)}% mais ${pct > 0 ? 'rápida' : 'lenta'}`}${key ? ', tom mantido' : ''}.`
        : `${s.name} costuma ficar entre ${s.range[0]} e ${s.range[1]} BPM.`;
      const simple = aff > 0.3 ? 'Você tem curtido esse estilo.' : aff < -0.3 ? 'Você não tem curtido muito, mas encaixa bem.' : !tried(id) ? 'Você ainda não testou esse estilo: que tal arriscar?' : 'Encaixa bem com essa voz.';
      return { id, fit, score, tech, simple };
    });
    return out.sort((a, b) => b.score - a.score).slice(0, n);
  }

  // Músicas da biblioteca que valem a pena remixar.
  function recommendSongs(n = 8) {
    const lib = DJ.library.tracks.filter((t) => t.analysis);
    const favBpm = prof.bpm.length ? prof.bpm.reduce((a, b) => a + b, 0) / prof.bpm.length : null;
    const topStyles = Object.entries(prof.styles).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id]) => id);
    return lib.map((t) => {
      const like = Math.tanh((prof.tracks[t.id] || 0) / 5);
      const remixed = prof.history.some((h) => h.trackId === t.id && h.type === 'create');
      let fitBest = null;
      for (const sid of topStyles.length ? topStyles : ['funk', 'piseiro', 'trap']) {
        const f = DJ.styles.fitTempo(sid, t.analysis.bpm);
        if (!fitBest || f.cost < fitBest.cost) fitBest = { ...f, sid };
      }
      const fitScore = fitBest ? Math.max(0, 1 - fitBest.cost / 0.2) : 0.5;
      const bpmNear = favBpm ? Math.max(0, 1 - Math.abs(t.analysis.bpm - favBpm) / 40) : 0.5;
      const inSpotify = t.spotify ? 0.15 : 0;
      const score = 0.35 * fitScore + 0.25 * (like + 1) / 2 + 0.15 * bpmNear + inSpotify + (remixed ? -0.2 : 0.1) + Math.random() * 0.05;
      const sname = DJ.styles.S[fitBest.sid].name;
      const why = `${t.analysis.bpm.toFixed(0)} BPM: encaixa em ${sname} ${Math.abs(fitBest.change - 1) < 0.03 ? 'quase sem mudar a velocidade' : `mudando ${Math.round(Math.abs(fitBest.change - 1) * 100)}% a velocidade`}${t.spotify ? ' · está nas suas playlists do Spotify' : ''}.`;
      return { t, score, why, styleId: fitBest.sid };
    }).sort((a, b) => b.score - a.score).slice(0, n);
  }

  return { load, record, recommendStyles, recommendSongs, styleAffinity, on: (fn) => { listeners.add(fn); return () => listeners.delete(fn); }, get profile() { return prof; } };
})();
