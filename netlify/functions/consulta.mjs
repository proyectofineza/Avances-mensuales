// Consulta ejecutiva: API de solo lectura para el Directorio y su asistente.
// GET /api/consulta                → rutas y parámetros
// GET /api/consulta/:recurso       → { esquema, version, generado, corte…, datos }   (&formato=csv baja la tabla)
// GET /api/consulta/exportar       → todo junto en un archivo: modo=resumen|completo, formato=json|xlsx|csv (ZIP con un CSV por tabla)
// GET /api/consulta/ver            → lo mismo en una página HTML: modo=resumen|completo, o mes=AAAA-MM (ventas diarias)
// GET /api/consulta/registro       → quién consultó y exportó (solo admin, con su sesión)
// Entra un usuario del portal (admin o solo lectura) con su sesión, una clave de servicio en Authorization: Bearer, o
// un navegador vinculado en /vincular (lib/vinculos.mjs), siempre como solo lectura.
// formato=html muestra cualquier consulta en una página sin JavaScript (lib/consulta-html.mjs).
// PUT /api/consulta/reglas (solo admin, con su sesión) → horario de Fineglass y feriados o cierres por unidad
import { handler, json, readBody, requireUser, HttpError } from '../lib/auth.mjs';
import { getJSON, setJSON, store } from '../lib/store.mjs';
import { requireCredencial } from '../lib/credenciales.mjs';
import { consolidado } from '../lib/consulta.mjs';
import { MODOS, aExcel, aHtml, aJson, aZip, armar, htmlError, pagina } from '../lib/consulta-exportar.mjs';
import { paginaConsulta, paginaError } from '../lib/consulta-html.mjs';
import { revisarVinculo } from '../lib/vinculos.mjs';
import { anotarAcceso } from '../lib/auditoria.mjs';
import { leerRegistro, registrar } from '../lib/registro.mjs';
import { leerConfig, todosLosTickets } from '../lib/tickets.mjs';
import { RUTAS, aCsv, consultaTickets, mesPedido, reglasDe, validarParametros, buscarSucursal } from '../lib/consulta-datos.mjs';
import { PANTALLAS, TODAS } from '../lib/consulta-pantallas.mjs';
import { leerCierre } from '../lib/cierre.mjs';
import { mensualTodas } from '../lib/sucursal-acceso.mjs';

const SEGURIDAD = { 'x-content-type-options': 'nosniff', vary: 'Authorization, Cookie' };

// Si viene el encabezado Authorization vale solo esa clave: una clave mala nunca cae en la sesión.
// Sin él, manda la sesión del portal; si no hay o venció, la vinculación. Una sesión sin permiso (403) no se saltea.
// Cada resultado queda en `accesos`, para anotarlo en la auditoría cuando se sabe cómo respondió.
const accesos = new WeakMap();
async function autorizar(req) {
  try {
    const quien = await identificar(req);
    accesos.set(req, { quien });
    return quien;
  } catch (err) {
    if (err.rechazo) accesos.set(req, { rechazo: err.rechazo });
    throw err;
  }
}
async function identificar(req) {
  if (req.headers.has('authorization')) return requireCredencial(req);
  try { return await requireUser(req, ['admin', 'lectura']); } catch (err) {
    if (err.status !== 401) throw err;
    const v = await revisarVinculo(req);
    if (v?.quien) return v.quien;
    throw Object.assign(new HttpError(401, 'Sin autorización. Ingresá al portal, o vinculá este navegador en /vincular.'), { rechazo: v?.rechazo });
  }
}

// Las tablas juntas, todas de la misma versión: si se publica algo mientras se leen las ventas diarias, se empieza de nuevo.
async function juntar(opciones, meses) {
  for (let i = 0; i < 3; i++) {
    const g = await consolidado();
    const pedidos = meses(g.c);
    const leidos = await Promise.all(pedidos.map((m) => getJSON(`sucursales/${m}`)));
    if ((await consolidado()).version === g.version) return armar(g, { ...opciones, diarios: Object.fromEntries(pedidos.map((m, j) => [m, leidos[j]?.filas || []])) });
  }
  throw new HttpError(503, 'Se están cargando datos en este momento. Probá de nuevo en un minuto.');
}
const soloEstos = (q, ...ok) => { const mal = Object.keys(q).filter((k) => !ok.includes(k)); if (mal.length) throw new HttpError(400, `Parámetro no reconocido: ${mal.map((x) => x.slice(0, 30)).join(', ')}. Acepta: ${ok.join(', ')}.`); };

// De dónde leen las consultas de pantallas (lib/consulta-pantallas.mjs). El clima es el último guardado por el portal.
const VIGENCIA_CLIMA_MS = 3 * 3600e3;
const io = {
  getJSON, cierre: leerCierre, mensual: mensualTodas,
  list: async (prefijo) => (await store().list({ prefix: prefijo })).blobs.map((b) => b.key.slice(prefijo.length)),
  clima: async (mes) => {
    const [clima, hist] = await Promise.all([getJSON('clima'), mes ? getJSON('clima-historial', { dias: {} }) : null]);
    const x = clima ? { ...clima, vencido: Date.now() - Date.parse(clima.actualizado) >= VIGENCIA_CLIMA_MS } : { dias: [] };
    if (hist) x.historial = Object.entries(hist.dias).filter(([f]) => f.startsWith(mes)).sort(([a], [b]) => a.localeCompare(b)).map(([fecha, d]) => ({ fecha, ...d }));
    return x;
  },
};
// Todo lo leído es de la misma publicación: si algo se carga mientras se lee, se empieza de nuevo.
async function pantalla(recurso, q) {
  for (let i = 0; i < 3; i++) {
    const g = await consolidado();
    let r, error = null;
    try { r = PANTALLAS[recurso].fn(g.c, q, await PANTALLAS[recurso].leer(io, g.c, q)); } catch (err) { error = err; }
    if ((await consolidado()).version !== g.version) continue;
    if (error) throw error;
    return { g, r };
  }
  throw new HttpError(503, 'Se están cargando datos en este momento. Probá de nuevo en un minuto.');
}

const ARCHIVOS = { json: ['application/json; charset=utf-8', 'json', aJson], xlsx: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx', aExcel], csv: ['application/zip', 'zip', aZip] };
async function exportar(q) {
  soloEstos(q, 'modo', 'formato');
  const { modo = 'resumen', formato = 'json' } = q;
  if (!MODOS.includes(modo)) throw new HttpError(400, `El modo puede ser: ${MODOS.join(' o ')}.`);
  if (!Object.hasOwn(ARCHIVOS, formato)) throw new HttpError(400, 'El formato puede ser json, xlsx o csv.');
  const [tipo, ext, hacer] = ARCHIVOS[formato];
  const x = await juntar({ modo }, mesesDe(modo));
  return new Response(hacer(x), { headers: { ...SEGURIDAD, 'content-type': tipo, 'cache-control': 'no-store', 'content-disposition': `attachment; filename="fineza-${modo}-${x.metadata.corte_empresa || x.metadata.corte_sucursales || 'sin-datos'}.${ext}"` } });
}
const mesesDe = (modo) => (c) => { const l = Object.keys(c.dia_semana); return modo === 'completo' ? l : l.filter((m) => m === c.mes_sucursales); };

async function ver(req, q, context) {
  try {
    const quien = await autorizar(req);
    soloEstos(q, 'modo', 'mes');
    const { modo = 'resumen', mes } = q;
    if (!MODOS.includes(modo)) throw new HttpError(400, `El modo puede ser: ${MODOS.join(' o ')}.`);
    await registrar(context, quien, 'ver', { detalle: `Página de datos para IA, ${mes ? `ventas diarias ${mes.slice(0, 7)}` : modo}` });
    if (!mes) return pagina(aHtml(await juntar({ modo }, modo === 'completo' ? () => [] : mesesDe(modo))));
    const x = await juntar({ modo: 'completo' }, (c) => { if (!Object.hasOwn(c.dia_semana, mes)) throw new HttpError(404, 'No hay ventas diarias de ese mes.'); return [mes]; });
    const nombres = new Map(x.tablas.find((t) => t.id === 'sucursales').filas.map((s) => [s.sucursal_id, s.sucursal]));
    const diarias = x.tablas.find((t) => t.id === 'ventas_diarias');
    return pagina(aHtml({ metadata: x.metadata, tablas: [{ ...diarias, titulo: `Ventas diarias por sucursal, ${mes}`, filas: diarias.filas.map((f) => ({ fecha: f.fecha, sucursal: nombres.get(f.sucursal_id), venta: f.venta })) }] }, { mes }));
  } catch (err) {
    if (!(err instanceof HttpError)) throw err;
    return pagina(htmlError(err.message), err.status);
  }
}

export default handler(async (req, context) => {
  let http = 500;
  try {
    const r = await responder(req, context);
    http = r.status;
    return r;
  } catch (err) {
    if (err instanceof HttpError) http = err.status;
    throw err;
  } finally {
    // De la dirección se anota solo el nombre de una consulta que existe: nada de lo que haya escrito quien pregunta.
    const acceso = accesos.get(req), recurso = recursoDe(new URL(req.url), context);
    if (acceso) await anotarAcceso(context, acceso, !recurso ? 'lista' : Object.hasOwn(TODAS, recurso) || ['exportar', 'ver'].includes(recurso) ? recurso : 'desconocida', http);
  }
});
async function responder(req, context) {
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.searchParams.get('formato')?.trim() !== 'html') return consultar(req, context);
  const recurso = recursoDe(url, context);
  const q = parametrosDe(url);
  try { return await consultar(req, context); } catch (err) {
    if (!(err instanceof HttpError)) throw err;
    return pagina(paginaError(recurso, q, err.message, err.status), err.status);
  }
}
const recursoDe = (url, context) => context?.params?.recurso || url.pathname.replace(/^\/api\/consulta\/?/, '');
// Sin los vacíos ni los utm_… que ChatGPT agrega a los enlaces.
const parametrosDe = (url) => Object.fromEntries([...url.searchParams].map(([k, v]) => [k, v.trim()]).filter(([k, v]) => v !== '' && !k.startsWith('utm_')));

async function consultar(req, context) {
  const url = new URL(req.url);
  const recurso = recursoDe(url, context);

  if (req.method === 'PUT' && recurso === 'reglas') {
    await requireUser(req, ['admin']);
    const reglas = reglasDe(await readBody(req), await getJSON('consulta-reglas'));
    await setJSON('consulta-reglas', reglas);
    return json({ reglas });
  }
  if (req.method !== 'GET') throw new HttpError(405, 'Esta consulta es de solo lectura.');
  const q = parametrosDe(url);
  if (recurso === 'ver') return ver(req, q, context);
  if (recurso === 'registro') { await requireUser(req, ['admin']); return json({ registro: await leerRegistro() }); }
  const quien = await autorizar(req);

  if (!recurso) {
    return json({
      nombre: 'Consulta ejecutiva · FINEZA S.A.', moneda: 'PYG',
      rutas: Object.entries(TODAS).map(([r, x]) => ({ ruta: `/api/consulta/${r}`, para: x.que, parametros: [...x.params, 'formato'] })).concat([
        { ruta: '/api/consulta/exportar', para: 'Todas las tablas juntas en un archivo, de una misma publicación.', parametros: ['modo', 'formato'] },
        { ruta: '/api/consulta/ver', para: 'Las mismas tablas en una página HTML.', parametros: ['modo', 'mes'] },
      ]),
    }, 200, SEGURIDAD);
  }
  if (recurso === 'exportar') {
    const r = await exportar(q);
    await registrar(context, quien, 'exportar', { exporta: true, detalle: `${q.modo || 'resumen'}, ${q.formato || 'json'}` });
    return r;
  }
  if (!Object.hasOwn(TODAS, recurso)) throw new HttpError(404, 'Esa consulta no existe. La lista está en /api/consulta.');
  validarParametros(recurso, q, TODAS);
  await registrar(context, quien, recurso, q.formato === 'csv' ? { exporta: true, detalle: `${recurso}, csv` } : {});

  let r, base;
  if (recurso === 'tickets') {
    const [config, tickets] = await Promise.all([leerConfig(), todosLosTickets()]);
    base = { esquema: 1, generado: new Date().toISOString() };
    r = consultaTickets(tickets, config, Date.now(), q);
  } else {
    const listo = Object.hasOwn(PANTALLAS, recurso) ? await pantalla(recurso, q) : null;
    const g = listo?.g || await consolidado();
    const { c } = g;
    base = { esquema: c.esquema, version: g.version, generado: g.generado, publicado_en: c.publicado_en, corte_empresa: c.corte_empresa, corte_minorista: c.corte_minorista, corte_sucursales: c.corte_sucursales, moneda: 'PYG', ...(g.desactualizado ? { desactualizado: true } : {}) };
    const extra = {};
    // El detalle diario se lee solo cuando se pide (un mes).
    if ((recurso === 'historico' && q.detalle === 'diario') || (recurso === 'sucursal' && q.diario !== 'no')) {
      const mes = mesPedido(c, q);
      const filas = mes ? (await getJSON(`sucursales/${mes}`))?.filas || [] : [];
      extra.filas = filas;
      const s = recurso === 'sucursal' ? buscarSucursal(c, q.buscar).sucursal : null;
      if (s) extra.diarias = filas.filter((f) => f.sucursal === s.nombre).sort((a, b) => a.fecha.localeCompare(b.fecha)).map((f) => ({ fecha: f.fecha, venta: f.monto }));
    }
    r = listo?.r || RUTAS[recurso].fn(c, q, extra);
    // El motivo de un feriado es texto libre: lo ve solo quien lo carga.
    if (recurso === 'filtros' && quien.rol !== 'admin') r.datos.reglas = { ...r.datos.reglas, cierres: r.datos.reglas.cierres.map(({ fecha, unidades }) => ({ fecha, unidades })) };
  }

  if (q.formato === 'csv') {
    return new Response(aCsv(r.tabla), {
      status: r.estado || 200,
      headers: { ...SEGURIDAD, 'content-type': 'text/csv; charset=utf-8', 'cache-control': 'no-store', 'content-disposition': `attachment; filename="consulta-${recurso}.csv"` },
    });
  }
  const respuesta = { ...base, datos: r.datos };
  if (q.formato === 'html') return pagina(paginaConsulta(recurso, q, respuesta), r.estado || 200);
  if (q.formato === 'json') return new Response(JSON.stringify(respuesta, null, 2), { status: r.estado || 200, headers: { ...SEGURIDAD, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
  return json(respuesta, r.estado || 200, SEGURIDAD);
}

export const config = { path: ['/api/consulta', '/api/consulta/:recurso'] };
