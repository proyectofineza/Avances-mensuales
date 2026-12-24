// Estado de la clave Directorio para quien tiene permiso de auditoría (Kipi). Solo lectura. Ver lib/auditoria.mjs.
// GET  /api/auditoria/directorio  → JSON (formato=html: la misma información en una página)
// GET  /auditoria                 → página para vincular un navegador con la clave de auditoría, o el estado si ya lo está
// POST /auditoria (formulario)    → con=clave { clave } | con=salir
// Entra solo una clave creada con permiso de auditoría, por Authorization: Bearer o vinculada en /auditoria. Las claves
// de consulta y las sesiones del portal no sirven acá, y la de auditoría no sirve para consultar ventas.
import { handler, json, HttpError } from '../lib/auth.mjs';
import { comprobarClave, credencialActiva, requireCredencial } from '../lib/credenciales.mjs';
import { anotarAcceso, estadoDeClave } from '../lib/auditoria.mjs';
import { borrarCookie, crearVinculo, revisarVinculo, revocarVinculo } from '../lib/vinculos.mjs';
import { paginaAuditoria, paginaVincularAuditoria } from '../lib/consulta-html.mjs';
import { pagina } from '../lib/consulta-exportar.mjs';

const RUTA = '/auditoria';
const volver = (cookie) => new Response(null, { status: 303, headers: { location: RUTA, 'set-cookie': cookie, 'cache-control': 'no-store' } });
const SIN = 'Sin autorización. Hace falta una clave con permiso de auditoría.';

async function autorizar(req) {
  if (req.headers.has('authorization')) return requireCredencial(req, 'auditoria');
  const v = await revisarVinculo(req, 'auditoria');
  if (v?.quien) return credencialActiva(v.quien.credencial).then((c) => c || Promise.reject(new HttpError(401, SIN)));
  throw Object.assign(new HttpError(401, SIN), { rechazo: v?.rechazo });
}
const estado = async (quien) => {
  const x = await estadoDeClave({ objetivo: quien.objetivo, desde: quien.creado });
  if (!x) throw new HttpError(404, 'La clave a seguir ya no existe.');
  return x;
};

async function estadoActual(req, context, html) {
  let quien, http = 500, rechazo;
  try {
    quien = await autorizar(req);
    const x = await estado(quien);
    http = 200;
    return html ? pagina(paginaAuditoria(x)) : json(x, 200, { vary: 'Authorization, Cookie' });
  } catch (err) {
    if (err instanceof HttpError) { http = err.status; rechazo = err.rechazo; }
    throw err;
  } finally {
    await anotarAcceso(context, { quien: quien && { id: quien.id }, rechazo }, 'auditoria', http);
  }
}

export default handler(async (req, context) => {
  const url = new URL(req.url);
  if (url.pathname !== RUTA) {
    if (req.method !== 'GET') throw new HttpError(405, 'Esta consulta es de solo lectura.');
    const html = url.searchParams.get('formato') === 'html';
    try { return await estadoActual(req, context, html); } catch (err) {
      if (!html || !(err instanceof HttpError)) throw err;
      return pagina(paginaVincularAuditoria({ error: err.message }), err.status);
    }
  }
  const sinCabecera = new Request(req.url, { headers: { cookie: req.headers.get('cookie') || '' } });
  if (req.method === 'GET') {
    try { return await estadoActual(sinCabecera, context, true); } catch (err) {
      if (err.status !== 401) throw err;
      return pagina(paginaVincularAuditoria({ error: err.rechazo ? 'La vinculación anterior dejó de servir. Vinculá de nuevo.' : '' }));
    }
  }
  if (req.method !== 'POST') throw new HttpError(405, 'Método no permitido.');
  try {
    if (!/^application\/x-www-form-urlencoded/i.test(req.headers.get('content-type') || '')) throw new HttpError(400, 'Solicitud inválida.');
    const cuerpo = await req.text();
    if (cuerpo.length > 2000) throw new HttpError(400, 'Solicitud inválida.');
    const f = Object.fromEntries(new URLSearchParams(cuerpo));
    const actual = (await revisarVinculo(req, 'auditoria'))?.quien;
    if (f.con === 'salir') {
      if (actual) await revocarVinculo(actual.vinculo, actual.nombre);
      return volver(borrarCookie('auditoria'));
    }
    if (f.con !== 'clave') throw new HttpError(400, 'Solicitud inválida.');
    const { cookie } = await crearVinculo({ credencial: await comprobarClave(f.clave, 'auditoria') });
    if (actual) await revocarVinculo(actual.vinculo, actual.nombre);
    return volver(cookie);
  } catch (err) {
    if (!(err instanceof HttpError)) throw err;
    if (err.rechazo) await anotarAcceso(context, err, 'vincular', err.status);
    return pagina(paginaVincularAuditoria({ error: err.message }), err.status);
  }
});

export const config = { path: ['/api/auditoria/directorio', '/auditoria'] };
