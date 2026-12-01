// Utilidades gerais compartilhadas por todo o app.
window.DJ = window.DJ || {};

DJ.util = (() => {
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const dbToGain = (db) => Math.pow(10, db / 20);

  function fmtTime(sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  function $(sel, root = document) { return root.querySelector(sel); }
  function $$(sel, root = document) { return Array.from(root.querySelectorAll(sel)); }

  function h(tag, attrs = {}, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === false || v == null) continue;
      if (k === 'class') el.className = v;
      else if (k === 'html') el.innerHTML = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of children.flat()) {
      if (c == null || c === false) continue;
      el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return el;
  }

  let toastTimer = null;
  function toast(msg, ms = 3200) {
    const t = $('#toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), ms);
  }

  // Lê "Artista - Título.mp3" e devolve { artist, title }.
  function parseName(fileName) {
    const base = fileName.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
    const m = base.match(/^(.+?)\s+[-–—]\s+(.+)$/);
    if (m) return { artist: m[1].trim(), title: m[2].trim() };
    return { artist: '', title: base };
  }

  // Tom musical → notação Camelot (usada por DJs para mixagem harmônica).
  const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  const NOTE_PT = ['Dó', 'Dó#', 'Ré', 'Mi♭', 'Mi', 'Fá', 'Fá#', 'Sol', 'Lá♭', 'Lá', 'Si♭', 'Si'];
  const CAMELOT_MAJOR = { 0: 8, 7: 9, 2: 10, 9: 11, 4: 12, 11: 1, 6: 2, 1: 3, 8: 4, 3: 5, 10: 6, 5: 7 };
  const CAMELOT_MINOR = { 9: 8, 4: 9, 11: 10, 6: 11, 1: 12, 8: 1, 3: 2, 10: 3, 5: 4, 0: 5, 7: 6, 2: 7 };

  function keyInfo(key, semitoneShift = 0) {
    if (!key) return null;
    const pc = ((key.pc + semitoneShift) % 12 + 12) % 12;
    const num = key.minor ? CAMELOT_MINOR[pc] : CAMELOT_MAJOR[pc];
    return {
      pc, minor: key.minor,
      camelot: `${num}${key.minor ? 'A' : 'B'}`,
      num, letter: key.minor ? 'A' : 'B',
      name: `${NOTE_NAMES[pc]}${key.minor ? 'm' : ''}`,
      namePt: `${NOTE_PT[pc]} ${key.minor ? 'menor' : 'maior'}`,
    };
  }

  // 0 = combina perfeitamente, 1 = combina, 2 = arriscado, 3 = choca
  function keyCompat(a, b) {
    if (!a || !b) return null;
    if (a.num === b.num && a.letter === b.letter) return 0;
    const d = Math.min((a.num - b.num + 12) % 12, (b.num - a.num + 12) % 12);
    if (a.letter === b.letter && d === 1) return 1;
    if (a.num === b.num) return 1;
    if (a.letter === b.letter && d === 2) return 2;
    return 3;
  }

  function semitonesFromRate(rate) { return 12 * Math.log2(rate); }

  return { clamp, dbToGain, fmtTime, $, $$, h, toast, parseName, keyInfo, keyCompat, semitonesFromRate };
})();
