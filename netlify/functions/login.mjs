import { handler, json, readBody, HttpError, verifyPin, createSessionCookie } from '../lib/auth.mjs';
import { getUsers, registrarIngreso } from '../lib/store.mjs';
import { reservarIntento, errorBloqueo } from '../lib/intentos.mjs';

const ERROR_CRED = 'Cédula o PIN incorrectos.';

export default handler(async (req) => {
  if (req.method !== 'POST') throw new HttpError(405, 'Método no permitido.');
  const body = await readBody(req);
  const ci = String(body.ci || '').replace(/\D/g, '');
  const pin = String(body.pin || '');
  if (!ci || !/^\d{4,6}$/.test(pin)) throw new HttpError(401, ERROR_CRED);

  const users = await getUsers();
  const user = users.find((u) => u.ci === ci);
  if (!user) throw new HttpError(401, ERROR_CRED);

  // El intento se anota antes de comprobar el PIN (ver lib/intentos.mjs).
  const intento = await reservarIntento(`usuario:${ci}`, user.pinSalt);
  if (!(await verifyPin(pin, user.pinHash, user.pinSalt))) {
    if (intento.ultimo) throw errorBloqueo(intento.hasta);
    throw new HttpError(401, ERROR_CRED);
  }
  await intento.olvidar();

  if (user.pendiente) throw new HttpError(403, 'Tu solicitud todavía está pendiente. Vas a poder ingresar cuando el administrador la apruebe.');
  if (!user.activo) throw new HttpError(403, 'Tu usuario está desactivado. Consultá con el administrador.');

  await registrarIngreso(user.ci);
  return json({ ci: user.ci, nombre: user.nombre, rol: user.rol }, 200, { 'set-cookie': createSessionCookie(user.ci) });
});

export const config = { path: '/api/login' };
