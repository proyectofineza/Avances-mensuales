// Límite de PIN equivocados: MAX_INTENTOS por cada ventana de BLOQUEO_MIN minutos.
// Cada intento ocupa un lugar ANTES de comprobar el PIN. Los lugares se crean con onlyIfNew (lo garantiza Netlify
// Blobs: si dos pedidos van por el mismo, uno solo lo consigue), así que mandar cientos juntos no suma intentos.
// Blob intentos/<id>/<ventana>-<lugar>. El id sale de la cuenta y de la sal de su PIN: con un PIN nuevo se empieza de cero.
// Hace falta @netlify/blobs 10 o posterior: las anteriores ignoran onlyIfNew.
import crypto from 'node:crypto';
import { HttpError } from './auth.mjs';
import { getJSON, store } from './store.mjs';

export const MAX_INTENTOS = 5;
export const BLOQUEO_MIN = 15;
const VENTANA = BLOQUEO_MIN * 60e3;

export function errorBloqueo(hasta) {
  const min = Math.max(Math.ceil((hasta - Date.now()) / 60e3), 1);
  return new HttpError(429, `Demasiados intentos fallidos. Probá de nuevo en ${min} minuto${min === 1 ? '' : 's'}.`);
}

// Ocupa un lugar o lanza 429. Devuelve { ultimo, hasta, olvidar }: si era el último de la ventana, cuándo termina,
// y para liberar los lugares al acertar el PIN.
export async function reservarIntento(cuenta, sal) {
  const ventana = Math.floor(Date.now() / VENTANA);
  const hasta = (ventana + 1) * VENTANA;
  const id = crypto.createHash('sha256').update(`${cuenta}|${sal}`).digest('hex').slice(0, 32);
  const marca = crypto.randomUUID();
  const k = (n) => `intentos/${id}/${ventana}-${n}`;
  for (let n = 1; n <= MAX_INTENTOS; n++) {
    const r = await store().setJSON(k(n), { marca }, { onlyIfNew: true });
    if (r?.modified === false) continue;
    // La librería también informa "guardado" si Netlify respondió un error: vale solo si el lugar quedó con esta marca.
    if ((await getJSON(k(n)))?.marca !== marca) continue;
    return { ultimo: n === MAX_INTENTOS, hasta, olvidar: () => Promise.all(Array.from({ length: n }, (_, i) => store().delete(k(i + 1)))) };
  }
  throw errorBloqueo(hasta);
}
