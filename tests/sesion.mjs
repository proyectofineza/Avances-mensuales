// Cookie de sesión de un usuario de prueba guardado en los Blobs en memoria.
import { createSessionCookie } from '../netlify/lib/auth.mjs';

export const cookieDe = (ci) => createSessionCookie(JSON.parse(globalThis.__blobsPrueba.get('users')).find((u) => u.ci === ci)).split(';')[0];
