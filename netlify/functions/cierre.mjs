// Cierre de mes: el último reporte publicado de un mes y cómo evolucionó.
// GET ?mes=AAAA-MM (todos) → { mes, meses, reporte, history }   ver lib/cierre.mjs
import { handler, json, requireUser, HttpError } from '../lib/auth.mjs';
import { leerCierre } from '../lib/cierre.mjs';

export default handler(async (req) => {
  if (req.method !== 'GET') throw new HttpError(405, 'Método no permitido.');
  await requireUser(req);
  return json(await leerCierre(new URL(req.url).searchParams.get('mes')));
});

export const config = { path: '/api/cierre' };
