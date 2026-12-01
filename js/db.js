// Banco de dados local do app (IndexedDB): músicas, partes separadas, projetos, remixes e beats.
// Tudo fica guardado no próprio computador, dentro do navegador.
window.DJ = window.DJ || {};

DJ.db = (() => {
  const VERSION = 3;
  const STORES = {
    tracks: { keyPath: 'id' },   // músicas da biblioteca
    meta: null,                  // configurações e pastas (chave/valor)
    stems: null,                 // partes separadas (voz, bateria, baixo, outros) por música
    sources: { keyPath: 'id' },  // áudios usados nos projetos (gravações, batidas renderizadas, efeitos)
    projects: { keyPath: 'id' }, // projetos do estúdio de remix
    remixes: { keyPath: 'id' },  // músicas prontas (exportadas para "Meus remixes")
    beats: { keyPath: 'id' },    // batidas salvas do criador de beat
    refs: { keyPath: 'id' },     // músicas analisadas pela prévia de 30 s (busca e playlists do Spotify)
  };
  let dbp = null;

  function open() {
    if (dbp) return dbp;
    dbp = new Promise((resolve, reject) => {
      const r = indexedDB.open('estudio-dj', VERSION);
      r.onupgradeneeded = () => {
        const d = r.result;
        for (const [name, opts] of Object.entries(STORES)) {
          if (!d.objectStoreNames.contains(name)) d.createObjectStore(name, opts || undefined);
        }
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    return dbp;
  }

  async function tx(store, mode, fn) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = db.transaction(store, mode);
      const res = fn(t.objectStore(store));
      t.oncomplete = () => resolve(res && 'result' in res ? res.result : undefined);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error('Transação cancelada (talvez falte espaço em disco).'));
    });
  }

  return {
    open, tx,
    get: (store, key) => tx(store, 'readonly', (s) => s.get(key)),
    all: (store) => tx(store, 'readonly', (s) => s.getAll()),
    keys: (store) => tx(store, 'readonly', (s) => s.getAllKeys()),
    put: (store, value, key) => tx(store, 'readwrite', (s) => (key === undefined ? s.put(value) : s.put(value, key))),
    del: (store, key) => tx(store, 'readwrite', (s) => s.delete(key)),
    getMeta: (k) => tx('meta', 'readonly', (s) => s.get(k)),
    setMeta: (k, v) => tx('meta', 'readwrite', (s) => s.put(v, k)),
  };
})();
