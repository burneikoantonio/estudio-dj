// Capas dos álbuns: lê a imagem que vem dentro do arquivo de música (MP3, M4A, FLAC),
// tira as cores principais e guarda junto da música. Sem capa, gera uma com as iniciais.
window.DJ = window.DJ || {};

DJ.covers = (() => {
  const urlCache = new Map();
  const blobUrls = new WeakMap();
  const pending = new Map();
  const listeners = new Set();
  const emit = (id) => listeners.forEach((fn) => fn(id));

  // ---------------- leitura das tags ----------------
  const ascii = (u8, a, b) => String.fromCharCode(...u8.subarray(a, b));
  const synchsafe = (u8, o) => (u8[o] << 21) | (u8[o + 1] << 14) | (u8[o + 2] << 7) | u8[o + 3];
  const be32 = (u8, o) => ((u8[o] << 24) >>> 0) + (u8[o + 1] << 16) + (u8[o + 2] << 8) + u8[o + 3];

  function sniffMime(u8) {
    if (u8[0] === 0xff && u8[1] === 0xd8) return 'image/jpeg';
    if (u8[0] === 0x89 && u8[1] === 0x50) return 'image/png';
    if (u8[0] === 0x47 && u8[1] === 0x49) return 'image/gif';
    if (ascii(u8, 8, 12) === 'WEBP') return 'image/webp';
    return null;
  }

  // ID3v2 (MP3): quadro APIC (v2.3/v2.4) ou PIC (v2.2)
  function id3(u8) {
    if (ascii(u8, 0, 3) !== 'ID3') return null;
    const ver = u8[3], flags = u8[5];
    const size = synchsafe(u8, 6) + 10;
    let o = 10;
    if (flags & 0x40) o += ver === 4 ? synchsafe(u8, 10) : be32(u8, 10) + 4; // cabeçalho estendido
    let best = null;
    while (o + 10 < Math.min(size, u8.length)) {
      const v22 = ver === 2;
      const id = ascii(u8, o, o + (v22 ? 3 : 4));
      if (!/^[A-Z0-9]{3,4}$/.test(id)) break;
      const fsize = v22 ? (u8[o + 3] << 16) | (u8[o + 4] << 8) | u8[o + 5] : ver === 4 ? synchsafe(u8, o + 4) : be32(u8, o + 4);
      const head = v22 ? 6 : 10;
      const body = o + head;
      if (id === 'APIC' || id === 'PIC') {
        const enc = u8[body];
        let p = body + 1, mime;
        if (id === 'PIC') { mime = 'image/' + ascii(u8, p, p + 3).toLowerCase().replace('jpg', 'jpeg'); p += 3; }
        else { const e = u8.indexOf(0, p); mime = ascii(u8, p, e) || 'image/jpeg'; p = e + 1; }
        const picType = u8[p]; p += 1;
        // descrição (termina em 0, ou 00 00 se UTF-16)
        if (enc === 1 || enc === 2) { while (p + 1 < body + fsize && !(u8[p] === 0 && u8[p + 1] === 0)) p += 2; p += 2; }
        else { while (p < body + fsize && u8[p] !== 0) p++; p += 1; }
        const data = u8.slice(p, body + fsize);
        if (!mime.includes('/')) mime = 'image/' + mime;
        const real = sniffMime(data) || mime;
        if (data.length > 100 && (!best || picType === 3)) best = { data, mime: real }; // 3 = capa da frente
      }
      if (fsize <= 0) break;
      o = body + fsize;
    }
    return best;
  }

  // MP4/M4A: moov > udta > meta > ilst > covr > data
  function mp4(u8) {
    if (ascii(u8, 4, 8) !== 'ftyp') return null;
    const find = (start, end, path) => {
      let o = start;
      while (o + 8 <= end) {
        let size = be32(u8, o);
        const type = ascii(u8, o + 4, o + 8);
        let hdr = 8;
        if (size === 1) { size = be32(u8, o + 12) + be32(u8, o + 8) * 4294967296; hdr = 16; }
        else if (size === 0) size = end - o;
        if (size < 8) return null;
        if (type === path[0]) {
          if (path.length === 1) return { start: o + hdr, end: Math.min(end, o + size) };
          const inner = type === 'meta' ? o + hdr + 4 : o + hdr; // "meta" tem 4 bytes de versão/flags
          const r = find(inner, Math.min(end, o + size), path.slice(1));
          if (r) return r;
        }
        o += size;
      }
      return null;
    };
    const d = find(0, u8.length, ['moov', 'udta', 'meta', 'ilst', 'covr', 'data']);
    if (!d) return null;
    const data = u8.slice(d.start + 8, d.end); // pula tipo (4) + local (4)
    return { data, mime: sniffMime(data) || 'image/jpeg' };
  }

  // FLAC: bloco de metadados tipo 6 (PICTURE)
  function flac(u8) {
    if (ascii(u8, 0, 4) !== 'fLaC') return null;
    let o = 4;
    for (;;) {
      if (o + 4 > u8.length) return null;
      const last = u8[o] & 0x80, type = u8[o] & 0x7f;
      const len = (u8[o + 1] << 16) | (u8[o + 2] << 8) | u8[o + 3];
      const b = o + 4;
      if (type === 6) {
        let p = b + 4;
        const ml = be32(u8, p); p += 4; const mime = ascii(u8, p, p + ml); p += ml;
        const dl = be32(u8, p); p += 4 + dl;
        p += 16;
        const n = be32(u8, p); p += 4;
        const data = u8.slice(p, p + n);
        return { data, mime: sniffMime(data) || mime || 'image/jpeg' };
      }
      if (last) return null;
      o = b + len;
    }
  }

  async function readFromFile(file) {
    // a capa fica no começo do arquivo (MP3/FLAC); no M4A pode estar no fim, então lemos tudo se for pequeno
    const head = new Uint8Array(await file.slice(0, 10).arrayBuffer());
    let u8;
    if (ascii(head, 0, 3) === 'ID3') u8 = new Uint8Array(await file.slice(0, synchsafe(head, 6) + 10).arrayBuffer());
    else if (file.size <= 60e6) u8 = new Uint8Array(await file.arrayBuffer());
    else u8 = new Uint8Array(await file.slice(0, 8e6).arrayBuffer());
    const pic = id3(u8) || mp4(u8) || flac(u8);
    return pic ? new Blob([pic.data], { type: pic.mime }) : null;
  }

  // ---------------- cores ----------------
  const hex = (r, g, b) => '#' + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
  function lum(r, g, b) { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); }
  function sat(r, g, b) { const mx = Math.max(r, g, b), mn = Math.min(r, g, b); return mx === 0 ? 0 : (mx - mn) / mx; }

  // Reduz para 40×40 e agrupa as cores (k-means simples).
  async function colorsFromImage(blob) {
    const bmp = await createImageBitmap(blob);
    const c = document.createElement('canvas'); c.width = 40; c.height = 40;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(bmp, 0, 0, 40, 40);
    bmp.close?.();
    const d = g.getImageData(0, 0, 40, 40).data;
    const px = [];
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) px.push([d[i], d[i + 1], d[i + 2]]);
    const K = 6;
    let cents = Array.from({ length: K }, (_, k) => px[Math.floor((k + 0.5) * px.length / K)].slice());
    let assign = new Array(px.length).fill(0);
    for (let it = 0; it < 10; it++) {
      const sum = cents.map(() => [0, 0, 0, 0]);
      for (let i = 0; i < px.length; i++) {
        let bi = 0, bd = Infinity;
        for (let k = 0; k < K; k++) { const dr = px[i][0] - cents[k][0], dg = px[i][1] - cents[k][1], db = px[i][2] - cents[k][2]; const dd = dr * dr + dg * dg + db * db; if (dd < bd) { bd = dd; bi = k; } }
        assign[i] = bi; const s = sum[bi]; s[0] += px[i][0]; s[1] += px[i][1]; s[2] += px[i][2]; s[3]++;
      }
      cents = sum.map((s, k) => (s[3] ? [s[0] / s[3], s[1] / s[3], s[2] / s[3]] : cents[k]));
    }
    const counts = cents.map((_, k) => assign.filter((a) => a === k).length);
    const groups = cents.map((c, k) => ({ c, n: counts[k] / px.length, s: sat(...c), l: lum(...c) })).filter((x) => x.n > 0.02);
    groups.sort((a, b) => b.n - a.n);
    const main = groups[0];
    // destaque: a cor mais viva que aparece bem, diferente da principal
    const far = (a, b) => Math.hypot(a.c[0] - b.c[0], a.c[1] - b.c[1], a.c[2] - b.c[2]);
    const acc = groups.slice().sort((a, b) => (b.s * Math.sqrt(b.n) + (far(b, main) > 60 ? 0.2 : 0)) - (a.s * Math.sqrt(a.n) + (far(a, main) > 60 ? 0.2 : 0)))[0];
    // média geral da capa para saber se é clara ou escura
    let avg = 0; for (const g2 of groups) avg += g2.l * g2.n;
    return { main: hex(...main.c), accent: hex(...(acc === main && groups[1] ? groups[1] : acc).c), dark: avg < 0.18 };
  }

  // ---------------- capa gerada (sem imagem no arquivo) ----------------
  const PALETA = [
    { main: '#FAC775', accent: '#C9771A' }, { main: '#85B7EB', accent: '#185FA5' }, { main: '#ED93B1', accent: '#B83A66' },
    { main: '#9FE1CB', accent: '#1D8A66' }, { main: '#AFA9EC', accent: '#534AB7' }, { main: '#F0997B', accent: '#C04A22' }, { main: '#C0DD97', accent: '#4F7F1A' },
  ];
  function reserva(tr) {
    const s = String(tr?.id || tr?.title || '');
    let n = 0; for (let i = 0; i < s.length; i++) n = (n * 31 + s.charCodeAt(i)) >>> 0;
    return { ...PALETA[n % PALETA.length], dark: false, generated: true };
  }
  function initials(tr) {
    const words = (tr.title || tr.name || '?').replace(/\(.*?\)/g, '').split(/\s+/).filter((w) => /\w/.test(w));
    return (words[0]?.[0] || '?').toUpperCase() + (words[1]?.[0] || '').toUpperCase();
  }
  function generatedURL(tr) {
    const k = 'gen:' + tr.id;
    if (urlCache.has(k)) return urlCache.get(k);
    const col = tr.colors?.generated ? tr.colors : reserva(tr);
    const c = document.createElement('canvas'); c.width = c.height = 300;
    const g = c.getContext('2d');
    g.fillStyle = col.main; g.fillRect(0, 0, 300, 300);
    g.fillStyle = col.accent; g.globalAlpha = 0.9;
    g.beginPath(); g.arc(70, 70, 150, 0, Math.PI * 2); g.fill();
    g.globalAlpha = 1; g.fillStyle = col.main;
    g.font = 'bold 120px "Segoe UI", system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = lum(...hexToRgb(col.accent)) > 0.3 ? '#1b1b1b' : '#ffffff';
    g.fillText(initials(tr), 150, 160);
    const url = c.toDataURL('image/png');
    urlCache.set(k, url);
    return url;
  }
  function hexToRgb(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }

  // ---------------- API ----------------
  async function fileOf(tr) {
    if (tr.source === 'blob') return tr.blob;
    if (tr.source === 'preview') return null;
    if (tr.source === 'folder' && !DJ.library.folderNeedsPermission) return tr.handle.getFile();
    return null;
  }

  // Garante que a música tem capa e cores (lê uma vez e guarda no banco).
  function ensure(tr) {
    if (!tr) return Promise.resolve(null);
    if (tr.colors && tr.coverChecked) return Promise.resolve(tr.colors);
    if (pending.has(tr.id)) return pending.get(tr.id);
    const p = (async () => {
      let blob = null;
      // 1º a capa oficial do Spotify (a da sua playlist); 2º a que vem no arquivo; 3º a do iTunes; senão, gerada
      if (tr.spotifyArt) { try { const r = await fetch(tr.spotifyArt); if (r.ok) blob = await r.blob(); } catch (e) { blob = null; } }
      if (!blob) { try { const f = await fileOf(tr); if (f) blob = await readFromFile(f); } catch (e) { blob = null; } }
      if (!blob && tr.art) { try { const r = await fetch(tr.art); if (r.ok) blob = await r.blob(); } catch (e) { blob = null; } }
      if (blob) {
        try { tr.colors = await colorsFromImage(blob); tr.cover = blob; } catch (e) { blob = null; }
      }
      if (!blob) tr.colors = reserva(tr);
      tr.coverChecked = true;
      DJ.library.save(tr);
      emit(tr.id);
      return tr.colors;
    })().finally(() => pending.delete(tr.id));
    pending.set(tr.id, p);
    return p;
  }

  function url(tr) {
    if (!tr) return '';
    if (tr.cover instanceof Blob) {
      if (!blobUrls.has(tr.cover)) blobUrls.set(tr.cover, URL.createObjectURL(tr.cover));
      return blobUrls.get(tr.cover);
    }
    return generatedURL(tr);
  }
  const colors = (tr) => tr?.colors || reserva(tr);

  return { ensure, url, colors, reserva, colorsFromImage, readFromFile, parse: { id3, mp4, flac }, on: (fn) => { listeners.add(fn); return () => listeners.delete(fn); }, lum, hexToRgb, hex };
})();
