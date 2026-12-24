// Claves de acceso de solo lectura para la Consulta ejecutiva (solo admin). Ver netlify/lib/credenciales.mjs.
// GET                                       → { claves, vinculaciones }  (sin los secretos)
// POST { accion: 'crear', nombre, dias }    → { token, credencial, claves }  el token se muestra una sola vez
// POST { accion: 'crear-auditoria', nombre, dias, objetivo } → clave que solo ve el estado de la clave `objetivo` (lib/auditoria.mjs)
// POST { accion: 'renovar', id, dias }      → igual; la anterior sigue sirviendo 24 horas
// POST { accion: 'revocar', id }            → deja de servir en el acto, también para lo que se vinculó con ella
// POST { accion: 'desvincular', id }        → corta un navegador vinculado (lib/vinculos.mjs)
import { handler, json, readBody, requireUser, HttpError } from '../lib/auth.mjs';
import { crearCredencial, listarCredenciales, renovarCredencial, revocarCredencial } from '../lib/credenciales.mjs';
import { actividad } from '../lib/auditoria.mjs';
import { listarVinculos, revocarVinculo } from '../lib/vinculos.mjs';

export default handler(async (req) => {
  const user = await requireUser(req, ['admin']);
  const listas = async () => { const [claves, vinculaciones] = await Promise.all([listarCredenciales(), listarVinculos()]); 
    // Actividad de cada clave y de cada navegador vinculado con usuario (los vinculados con clave cuentan en su clave).
    const de = async (x) => ({ ...x, actividad: await actividad([x.id], 5) });
    const [c, v] = await Promise.all([Promise.all(claves.map(de)), Promise.all(vinculaciones.map((x) => (x.con === 'usuario' ? de(x) : x)))]);
    return { claves: c, vinculaciones: v };
  };
  if (req.method === 'GET') return json(await listas());
  if (req.method !== 'POST') throw new HttpError(405, 'Método no permitido.');
  const body = await readBody(req);
  let r = {};
  if (body?.accion === 'crear') r = await crearCredencial({ nombre: body.nombre, dias: body.dias, por: user.nombre });
  else if (body?.accion === 'crear-auditoria') r = await crearCredencial({ nombre: body.nombre, dias: body.dias, por: user.nombre, permiso: 'auditoria', objetivo: body.objetivo });
  else if (body?.accion === 'renovar') r = await renovarCredencial(body.id, { dias: body.dias, por: user.nombre });
  else if (body?.accion === 'revocar') await revocarCredencial(body.id, user.nombre);
  else if (body?.accion === 'desvincular') await revocarVinculo(body.id, user.nombre);
  else throw new HttpError(400, 'Acción desconocida.');
  return json({ ...r, ...await listas() });
});

export const config = { path: '/api/consulta-claves' };
