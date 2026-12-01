// Gravação pelo microfone e exportação de arquivos (MP3/WAV, pasta do Spotify).
window.DJ = window.DJ || {};

DJ.recorder = (() => {
  let stream = null, rec = null, chunks = [], analyser = null, startedAt = 0;

  async function start() {
    const ctx = DJ.engine.getCtx();
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } });
    const src = ctx.createMediaStreamSource(stream);
    analyser = ctx.createAnalyser(); analyser.fftSize = 1024; src.connect(analyser);
    const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
    const mimeType = types.find((t) => MediaRecorder.isTypeSupported(t)) || '';
    rec = new MediaRecorder(stream, mimeType ? { mimeType, audioBitsPerSecond: 192000 } : undefined);
    chunks = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.start(250);
    startedAt = ctx.currentTime;
    return { startedAt };
  }

  function level() {
    if (!analyser) return 0;
    const d = new Float32Array(analyser.fftSize); analyser.getFloatTimeDomainData(d);
    let pk = 0; for (const v of d) pk = Math.max(pk, Math.abs(v));
    return pk;
  }

  function stop() {
    return new Promise((resolve, reject) => {
      if (!rec) return resolve(null);
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
        rec = null; stream = null; analyser = null;
        try {
          const ctx = DJ.engine.getCtx();
          let buf = await ctx.decodeAudioData(await blob.arrayBuffer());
          // compensa o atraso do sistema de som (o que você ouviu saiu um pouco antes do que foi gravado)
          const lat = (ctx.outputLatency || 0) + (ctx.baseLatency || 0) + 0.02;
          if (lat > 0 && buf.duration > lat + 0.1) buf = DJ.dsp.slice(buf, lat, buf.duration);
          // deixa em estéreo
          if (buf.numberOfChannels === 1) {
            const st = ctx.createBuffer(2, buf.length, buf.sampleRate);
            st.copyToChannel(buf.getChannelData(0), 0); st.copyToChannel(buf.getChannelData(0), 1);
            buf = st;
          }
          resolve(buf);
        } catch (e) { reject(e); }
      };
      rec.stop();
    });
  }
  const recording = () => !!rec;
  return { start, stop, level, recording };
})();

DJ.exporter = (() => {
  let dir = null;

  async function init() {
    dir = await DJ.db.getMeta('exportDir').catch(() => null);
  }
  async function encode(buffer, format = 'mp3') {
    return format === 'wav' ? DJ.dsp.wav(buffer) : DJ.dsp.mp3(buffer, 256);
  }
  function download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
  const safeName = (s) => (s || 'musica').replace(/[\\/:*?"<>|]+/g, '-').trim().slice(0, 80);

  async function chooseFolder() {
    if (!window.showDirectoryPicker) throw new Error('Use o Edge ou o Chrome para escolher uma pasta.');
    dir = await window.showDirectoryPicker({ id: 'remixes-spotify', mode: 'readwrite' });
    await DJ.db.setMeta('exportDir', dir);
    return dir.name;
  }
  async function folderReady(ask) {
    if (!dir) return false;
    let perm = await dir.queryPermission({ mode: 'readwrite' });
    if (perm !== 'granted' && ask) perm = await dir.requestPermission({ mode: 'readwrite' });
    return perm === 'granted';
  }
  // Salva na pasta escolhida (a mesma que você liga no Spotify em "Arquivos locais").
  async function saveToFolder(blob, name) {
    if (!(await folderReady(true))) throw new Error('Escolha a pasta de remixes primeiro.');
    const fh = await dir.getFileHandle(name, { create: true });
    const w = await fh.createWritable();
    await w.write(blob); await w.close();
    return `${dir.name}/${name}`;
  }

  return { init, encode, download, chooseFolder, folderReady, saveToFolder, safeName, get folderName() { return dir?.name || null; } };
})();
