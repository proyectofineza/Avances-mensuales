// Consulta ejecutiva: API de solo lectura para el Directorio y su asistente.
// GET /api/consulta                → rutas y parámetros
// GET /api/consulta/:recurso       → { esquema, version, generado, corte…, datos }   (&formato=csv baja la tabla)
// Entra un usuario del portal (admin o solo lectura) con su sesión, o una clave de servicio en Authorization: Bearer.
// PUT /api/consulta/reglas (solo admin, con su sesión) → horario de Fineglass y feriados o cierres por unidad
import { handler, json, mismoSitio, readBody, requireUser, HttpError } from '../lib/auth.mjs';
import { getJSON, setJSON } from '../lib/store.mjs';
import { requireCredencial } from '../lib/credenciales.mjs';
import { consolidado } from '../lib/consulta.mjs';
import { leerConfig, todosLosTickets } from '../lib/tickets.mjs';
import { RUTAS, aCsv, consultaTickets, mesPedido, reglasDe, validarParametros, buscarSucursal } from '../lib/consulta-datos.mjs';

const SEGURIDAD = { 'x-content-type-options': 'nosniff', vary: 'Authorization, Cookie' };

// Si viene el encabezado Authorization vale solo esa clave: una clave mala nunca cae en la sesión.
const autorizar = (req) => (req.headers.has('authorization') ? requireCredencial(req) : requireUser(req, ['admin', 'lectura']));

export default handler(async (req, context) => {
  const url = new URL(req.url);
  const recurso = context?.params?.recurso || url.pathname.replace(/^\/api\/consulta\/?/, '');

  if (req.method === 'PUT' && recurso === 'reglas') {
    mismoSitio(req);
    await requireUser(req, ['admin']);
    const reglas = reglasDe(await readBody(req), await getJSON('consulta-reglas'));
    await setJSON('consulta-reglas', reglas);
    return json({ reglas });
  }
  if (req.method !== 'GET') throw new HttpError(405, 'Esta consulta es de solo lectura.');
  const quien = await autorizar(req);

  if (!recurso) {
    return json({
      nombre: 'Consulta ejecutiva · FINEZA S.A.', moneda: 'PYG',
      rutas: Object.entries(RUTAS).map(([r, x]) => ({ ruta: `/api/consulta/${r}`, para: x.que, parametros: [...x.params, 'formato'] })),
    }, 200, SEGURIDAD);
  }
  if (!Object.hasOwn(RUTAS, recurso)) throw new HttpError(404, 'Esa consulta no existe. La lista está en /api/consulta.');
  const q = Object.fromEntries([...url.searchParams].map(([k, v]) => [k, v.trim()]).filter(([, v]) => v !== ''));
  validarParametros(recurso, q);

  let r, base;
  if (recurso === 'tickets') {
    const [config, tickets] = await Promise.all([leerConfig(), todosLosTickets()]);
    base = { esquema: 1, generado: new Date().toISOString() };
    r = consultaTickets(tickets, config);
  } else {
    const g = await consolidado();
    const { c } = g;
    base = { esquema: c.esquema, version: g.version, generado: g.generado, publicado_en: c.publicado_en, corte_empresa: c.corte_empresa, corte_sucursales: c.corte_sucursales, moneda: 'PYG', ...(g.desactualizado ? { desactualizado: true } : {}) };
    const extra = {};
    // El detalle diario se lee solo cuando se pide (un mes).
    if ((recurso === 'historico' && q.detalle === 'diario') || (recurso === 'sucursal' && q.diario !== 'no')) {
      const mes = mesPedido(c, q);
      const filas = mes ? (await getJSON(`sucursales/${mes}`))?.filas || [] : [];
      extra.filas = filas;
      const s = recurso === 'sucursal' ? buscarSucursal(c, q.buscar).sucursal : null;
      if (s) extra.diarias = filas.filter((f) => f.sucursal === s.nombre).sort((a, b) => a.fecha.localeCompare(b.fecha)).map((f) => ({ fecha: f.fecha, venta: f.monto }));
    }
    r = RUTAS[recurso].fn(c, q, extra);
    // El motivo de un feriado es texto libre: lo ve solo quien lo carga.
    if (recurso === 'filtros' && quien.rol !== 'admin') r.datos.reglas = { ...r.datos.reglas, cierres: r.datos.reglas.cierres.map(({ fecha, unidades }) => ({ fecha, unidades })) };
  }

  if (q.formato === 'csv') {
    return new Response(aCsv(r.tabla), {
      status: r.estado || 200,
      headers: { ...SEGURIDAD, 'content-type': 'text/csv; charset=utf-8', 'cache-control': 'no-store', 'content-disposition': `attachment; filename="consulta-${recurso}.csv"` },
    });
  }
  return json({ ...base, datos: r.datos }, r.estado || 200, SEGURIDAD);
});

export const config = { path: ['/api/consulta', '/api/consulta/:recurso'] };
