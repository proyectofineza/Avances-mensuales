// Guardado de los tickets de asistencia de las sucursales (Netlify Blobs, store "ventas").
//   tickets/<SUCURSAL>        → { sucursal, rev, tickets: [ticket] }   todos los tickets de esa sucursal
//   tickets-config            → { areas, plazos, marcas }              ver normalizarConfig
//   tickets-numeros           → { rev, areas: { id: último número } }  correlativo por área
//   ticket-foto/<id>-<n>      → { tipo, datos (base64) }               fotos adjuntas
// Un blob por sucursal: así dos sucursales que levantan tickets a la vez nunca se pisan. Dentro de una
// sucursal, cada cambio se escribe con un número de revisión y se vuelve a leer para confirmarlo.
import crypto from 'node:crypto';
import { getJSON, setJSON, store } from './store.mjs';
import { HttpError } from './auth.mjs';
import { normalizarConfig, MAX_FOTO_BYTES, MAX_FOTOS } from '../../public/js/tickets.js';

const clave = (suc) => `tickets/${encodeURIComponent(suc)}`;
export const nuevoId = () => crypto.randomBytes(9).toString('base64url');

export async function leerConfig() {
  return normalizarConfig((await getJSON('tickets-config')) || {});
}
// Guarda áreas y plazos (las marcas se mantienen) o, con { marcas }, solo las marcas.
export async function guardarConfig(cambios) {
  const actual = await leerConfig();
  const c = normalizarConfig({ ...actual, ...cambios });
  await setJSON('tickets-config', c);
  return c;
}

// Siguiente número correlativo del área (1, 2, 3…), en tickets-numeros → { rev, areas: { id: último } }.
// Se escribe con revisión y se relee para confirmar, como los tickets.
export async function siguienteNumero(areaId) {
  for (let intento = 0; intento < 5; intento++) {
    const actual = (await getJSON('tickets-numeros')) || { rev: null, areas: {} };
    const areas = { ...(actual.areas || {}) };
    const n = (Number(areas[areaId]) || 0) + 1;
    areas[areaId] = n;
    const rev = nuevoId();
    await setJSON('tickets-numeros', { rev, areas });
    const releido = await getJSON('tickets-numeros');
    if (releido?.rev === rev) return n;
  }
  throw new HttpError(409, 'Se levantaron varios pedidos al mismo tiempo. Probá de nuevo.');
}

export async function ticketsDe(sucursal) {
  return (await getJSON(clave(sucursal)))?.tickets || [];
}

export async function todosLosTickets() {
  const { blobs } = await store().list({ prefix: 'tickets/' });
  const grupos = await Promise.all(blobs.map((b) => getJSON(b.key)));
  return grupos.flatMap((g) => g?.tickets || []);
}

// Aplica fn(tickets) sobre los tickets de una sucursal y guarda. fn devuelve el resultado o lanza.
// Si otro cambio se escribió al mismo tiempo, se vuelve a aplicar sobre lo último (hasta 4 veces).
export async function modificarTickets(sucursal, fn) {
  for (let intento = 0; intento < 4; intento++) {
    const actual = (await getJSON(clave(sucursal))) || { sucursal, rev: null, tickets: [] };
    const tickets = structuredClone(actual.tickets || []);
    const resultado = await fn(tickets);
    const rev = nuevoId();
    await setJSON(clave(sucursal), { sucursal, rev, tickets });
    const releido = await getJSON(clave(sucursal));
    if (releido?.rev === rev) return resultado;
  }
  throw new HttpError(409, 'Hubo otro cambio en este ticket al mismo tiempo. Probá de nuevo.');
}

// Fotos: llegan como data URL (image/jpeg, png o webp) ya achicadas por el navegador.
const FOTO_RE = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/;
export function leerFotos(lista, yaTiene = 0) {
  const fotos = Array.isArray(lista) ? lista : [];
  if (yaTiene + fotos.length > MAX_FOTOS) throw new HttpError(400, `Se pueden adjuntar hasta ${MAX_FOTOS} fotos por ticket.`);
  return fotos.map((f) => {
    const m = FOTO_RE.exec(String(f || ''));
    if (!m) throw new HttpError(400, 'La foto no es una imagen válida (JPG, PNG o WEBP).');
    if (Math.floor(m[2].length * 3 / 4) > MAX_FOTO_BYTES) throw new HttpError(400, 'La foto es muy pesada. Probá con otra o sacala de nuevo.');
    return { tipo: m[1], datos: m[2] };
  });
}

// Cada foto con su propio id (así dos fotos subidas a la vez no se pisan). Devuelve los ids.
export async function guardarFotos(ticketId, fotos) {
  const ids = fotos.map(() => nuevoId());
  await Promise.all(fotos.map((f, i) => setJSON(`ticket-foto/${ticketId}-${ids[i]}`, f)));
  return ids;
}

export async function leerFoto(ticketId, fotoId) {
  if (!/^[\w-]{6,20}$/.test(String(ticketId)) || !/^[\w-]{6,20}$/.test(String(fotoId))) return null;
  return getJSON(`ticket-foto/${ticketId}-${fotoId}`);
}
