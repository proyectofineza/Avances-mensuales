// Reemplazo de @netlify/blobs para las pruebas de pantallas: todo queda en memoria.
const mem = globalThis.__blobsPrueba || (globalThis.__blobsPrueba = new Map());

// Demora opcional por pedido (globalThis.__demoraBlobs, en ms) para medir tiempos parecidos a los reales.
const espera = () => (globalThis.__demoraBlobs ? new Promise((ok) => setTimeout(ok, globalThis.__demoraBlobs)) : null);

// onlyIfNew, como en Netlify: solo escribe si la clave no existe.
async function guardar(k, texto, o) {
  if (o?.onlyIfNew) {
    await espera();
    if (globalThis.__fallaCondicional) return { modified: true, etag: '' }; // así informa la librería real un error 5xx
    if (mem.has(k)) return { modified: false };
  }
  mem.set(k, texto);
  return { modified: true };
}

export function getStore() {
  return {
    async get(k, o) { await espera(); const v = mem.get(k); return v === undefined ? null : (o?.type === 'json' ? JSON.parse(v) : v); },
    async setJSON(k, v, o) { return guardar(k, JSON.stringify(v), o); },
    async set(k, v, o) { return guardar(k, typeof v === 'string' ? v : JSON.stringify(v), o); },
    async delete(k) { mem.delete(k); },
    async list(o) { await espera(); return { blobs: [...mem.keys()].filter((key) => !o?.prefix || key.startsWith(o.prefix)).map((key) => ({ key })) }; },
  };
}
