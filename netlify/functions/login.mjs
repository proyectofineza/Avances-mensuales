import { handler, json, readBody, HttpError, createSessionCookie } from '../lib/auth.mjs';
import { registrarIngreso } from '../lib/store.mjs';
import { comprobarUsuario } from '../lib/ingreso.mjs';

export default handler(async (req) => {
  if (req.method !== 'POST') throw new HttpError(405, 'Método no permitido.');
  const body = await readBody(req);
  const user = await comprobarUsuario(body.ci, body.pin);
  await registrarIngreso(user.ci);
  return json({ ci: user.ci, nombre: user.nombre, rol: user.rol }, 200, { 'set-cookie': createSessionCookie(user) });
});

export const config = { path: '/api/login' };
