// Claves de acceso de solo lectura para la Consulta ejecutiva (solo admin). Ver netlify/lib/credenciales.mjs.
// GET                                       → { claves }  (sin el secreto)
// POST { accion: 'crear', nombre, dias }    → { token, credencial, claves }  el token se muestra una sola vez
// POST { accion: 'renovar', id, dias }      → igual; la anterior sigue sirviendo 24 horas
// POST { accion: 'revocar', id }            → { claves }  deja de servir en el acto
import { handler, mismoSitio, json, readBody, requireUser, HttpError } from '../lib/auth.mjs';
import { crearCredencial, listarCredenciales, renovarCredencial, revocarCredencial } from '../lib/credenciales.mjs';

export default handler(async (req) => {
  if (req.method !== 'GET') mismoSitio(req);
  const user = await requireUser(req, ['admin']);
  if (req.method === 'GET') return json({ claves: await listarCredenciales() });
  if (req.method !== 'POST') throw new HttpError(405, 'Método no permitido.');
  const body = await readBody(req);
  let r = {};
  if (body?.accion === 'crear') r = await crearCredencial({ nombre: body.nombre, dias: body.dias, por: user.nombre });
  else if (body?.accion === 'renovar') r = await renovarCredencial(body.id, { dias: body.dias, por: user.nombre });
  else if (body?.accion === 'revocar') await revocarCredencial(body.id, user.nombre);
  else throw new HttpError(400, 'Acción desconocida.');
  return json({ ...r, claves: await listarCredenciales() });
});

export const config = { path: '/api/consulta-claves' };
