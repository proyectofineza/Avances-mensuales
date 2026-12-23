// Comprueba cédula y PIN, con el límite de intentos por usuario. Lo usan el ingreso al portal y la vinculación
// del asistente: comparten los intentos, así que probar en uno cuenta también para el otro.
import { HttpError, verifyPin } from './auth.mjs';
import { errorBloqueo, reservarIntento } from './intentos.mjs';
import { getUsers } from './store.mjs';

const ERROR_CRED = 'Cédula o PIN incorrectos.';

export async function comprobarUsuario(cedula, clave) {
  const ci = String(cedula || '').replace(/\D/g, '');
  const pin = String(clave || '');
  if (!ci || !/^\d{4,6}$/.test(pin)) throw new HttpError(401, ERROR_CRED);

  const user = (await getUsers()).find((u) => u.ci === ci);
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
  return user;
}
