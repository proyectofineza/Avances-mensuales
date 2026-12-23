// Consulta ejecutiva: lee las fuentes, guarda el consolidado y lo rehace cuando algo cambia.
//   consulta-sello       → { rev }  cambia con cada carga o publicación (store.mjs)
//   consulta-consolidado → { rev, generado, version, c }  ver construir() en consulta-datos.mjs
//   consulta-reglas      → horario de Fineglass y feriados o cierres por unidad
// Se rehace en la primera consulta después de un cambio, al cambiar el día y, por las dudas, cada hora. Al
// publicar o cargar ventas se adelanta en segundo plano. No escribe ninguna fuente: solo su propia copia.
import crypto from 'node:crypto';
import { getJSON, setJSON, store, SELLO_CONSULTA } from './store.mjs';
import { mesesCerrados } from './meses.mjs';
import { construir, ESQUEMA } from './consulta-datos.mjs';
import { hoyAsuncion } from '../../public/js/calc.js';

const CLAVE = 'consulta-consolidado';
const VIGENCIA_MS = 3600e3;
let enCurso = null; // reconstrucción en marcha: { rev, promesa }
let memoria = null; // el mismo proceso no vuelve a bajar el consolidado si el sello no cambió

const porMes = async (prefijo) => {
  const { blobs } = await store().list({ prefix: prefijo });
  const meses = blobs.map((b) => b.key.slice(prefijo.length)).filter((m) => /^\d{4}-\d{2}$/.test(m));
  const datos = await Promise.all(meses.map((m) => getJSON(prefijo + m)));
  return Object.fromEntries(meses.map((m, i) => [m, datos[i]]).filter(([, d]) => d));
};

async function leerFuentes() {
  const [published, cerrados, cierres, histories, metas, diarios, historia, maestro, cerradas, objetivos, reglas] = await Promise.all([
    getJSON('published'), mesesCerrados(), porMes('cierre/'), porMes('history/'), getJSON('metas-anuales', {}), porMes('sucursales/'),
    getJSON('suc-historia', {}), getJSON('sucursales-maestro'), getJSON('sucursales-cerradas'), porMes('sucursales-objetivos/'), getJSON('consulta-reglas'),
  ]);
  return {
    hoy: hoyAsuncion(), published, cerrados, cierres, histories, metas, diarios, historia, maestro: maestro?.filas || [],
    cerradas: cerradas?.filas || [], objetivos: Object.fromEntries(Object.entries(objetivos).map(([m, o]) => [m, o.filas || []])), reglas,
  };
}

const sirve = (g, rev) => g && g.rev === rev && g.c?.esquema === ESQUEMA && g.c.hoy === hoyAsuncion() && Date.now() - Date.parse(g.generado) < VIGENCIA_MS;

// → { rev, generado, version, c }. El sello se lee antes que los datos: si algo cambia mientras se arma, la
// próxima consulta ve otro sello y lo vuelve a armar.
export async function consolidado() {
  const rev = (await getJSON(SELLO_CONSULTA))?.rev || 'inicial';
  if (sirve(memoria, rev)) return memoria;
  const guardado = await getJSON(CLAVE);
  if (sirve(guardado, rev)) { memoria = guardado; return guardado; }
  if (enCurso?.rev !== rev) {
    const promesa = rehacer(rev).finally(() => { if (enCurso?.promesa === promesa) enCurso = null; });
    enCurso = { rev, promesa };
  }
  try {
    return await enCurso.promesa;
  } catch (err) {
    // Mejor lo último que se armó, avisando que está desactualizado, que nada.
    if (!guardado?.c || guardado.c.esquema !== ESQUEMA) throw err;
    console.error('No se pudo rehacer la consulta', err);
    return { ...guardado, desactualizado: true };
  }
}

async function rehacer(rev) {
  const c = construir(await leerFuentes());
  const huella = crypto.createHash('sha256').update(JSON.stringify({ ...c, hoy: null })).digest('hex').slice(0, 10);
  const nuevo = { rev, generado: new Date().toISOString(), version: `${c.corte_empresa || c.corte_sucursales || 'sin-datos'}-${huella}`, c };
  try { await setJSON(CLAVE, nuevo); } catch (err) { console.error('No se pudo guardar la consulta', err); }
  memoria = nuevo;
  return nuevo;
}

// Después de publicar o cargar: se arma en segundo plano, sin demorar ni hacer fallar la carga.
export function adelantarConsulta(context) {
  if (typeof context?.waitUntil !== 'function') return;
  context.waitUntil(consolidado().catch((err) => console.error('No se pudo adelantar la consulta', err)));
}
