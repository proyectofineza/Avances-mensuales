// Registro de quién consulta y exporta la Consulta ejecutiva. Un blob por anotación, así nada pisa a nada:
//   consulta-registro/<día>/<hora>-<id>  → { fecha, quien, con, accion, detalle }
// Una misma exportación se anota una vez por minuto y una misma consulta una vez por hora, por persona: repetir
// pedidos no llena el registro ni tapa lo que hicieron otros. netlify/functions/registro-diario.mjs borra lo vencido.
import crypto from 'node:crypto';
import { getJSON, store } from './store.mjs';

const PREFIJO = 'consulta-registro/';
export const DIAS_REGISTRO = 90;

export function registrar(context, quien, accion, { exporta = false, detalle = '' } = {}) {
  const fecha = new Date().toISOString();
  const persona = quien.vinculo ? `v${quien.vinculo}` : quien.ci ? `u${quien.ci}` : `c${quien.id}`;
  const id = crypto.createHash('sha256').update(`${persona}|${accion}|${detalle}`).digest('hex').slice(0, 16);
  const clave = `${PREFIJO}${fecha.slice(0, 10)}/${exporta ? fecha.slice(11, 16).replace(':', '') : fecha.slice(11, 13)}-${id}`;
  const tarea = store().setJSON(clave, { fecha, quien: quien.nombre, con: quien.vinculo ? 'vinculación' : quien.ci ? 'usuario' : 'clave', accion: exporta ? 'exportación' : 'consulta', detalle: detalle || accion }, { onlyIfNew: true })
    .catch((err) => console.error('No se pudo anotar la consulta', err)); // no poder anotar no impide consultar
  if (typeof context?.waitUntil === 'function') { context.waitUntil(tarea); return Promise.resolve(); }
  return tarea;
}

const limite = () => `${PREFIJO}${new Date(Date.now() - DIAS_REGISTRO * 864e5).toISOString().slice(0, 10)}`;
const listar = async () => (await store().list({ prefix: PREFIJO })).blobs.map((b) => b.key).filter((k) => k.startsWith(PREFIJO)).sort().reverse();

// Lo último, de lo más nuevo a lo más viejo.
export async function leerRegistro(cuantos = 200) {
  const desde = limite();
  const filas = await Promise.all((await listar()).filter((k) => k >= desde).slice(0, cuantos).map((k) => getJSON(k)));
  return filas.filter(Boolean).sort((a, b) => b.fecha.localeCompare(a.fecha));
}

// Borra todo lo que pasó de DIAS_REGISTRO, de a 50.
export async function limpiarRegistro() {
  const tope = limite(), viejas = (await listar()).filter((k) => k < tope);
  for (let i = 0; i < viejas.length; i += 50) await Promise.all(viejas.slice(i, i + 50).map((k) => store().delete(k)));
  return viejas.length;
}
