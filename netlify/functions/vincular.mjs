// Página para vincular el navegador del asistente con la Consulta ejecutiva (ver lib/vinculos.mjs).
// GET  /vincular → el formulario, o la lista de consultas si este navegador ya está vinculado
// POST /vincular (formulario) → con=clave { clave } | con=usuario { ci, pin } | con=salir
// La clave y el PIN viajan solo en el cuerpo del formulario: no se aceptan en la dirección ni se vuelven a mostrar.
import { handler, HttpError } from '../lib/auth.mjs';
import { comprobarClave } from '../lib/credenciales.mjs';
import { comprobarUsuario } from '../lib/ingreso.mjs';
import { registrar } from '../lib/registro.mjs';
import { anotarAcceso } from '../lib/auditoria.mjs';
import { borrarCookie, crearVinculo, leerVinculo, revisarVinculo, revocarVinculo } from '../lib/vinculos.mjs';
import { paginaVinculado, paginaVincular } from '../lib/consulta-html.mjs';
import { pagina } from '../lib/consulta-exportar.mjs';

const volver = (cookie) => new Response(null, { status: 303, headers: { location: '/vincular', 'set-cookie': cookie, 'cache-control': 'no-store' } });

export default handler(async (req, context) => {
  if (req.method === 'GET') {
    // Lo que venga en la dirección se ignora (ChatGPT agrega ?utm_source=…). No se redirige para sacarlo: Netlify
    // vuelve a sumar los parámetros a la redirección y quedaría en un círculo sin fin.
    const { quien: v, rechazo } = await revisarVinculo(req) || {};
    // El asistente empieza por acá: si su vinculación ya no sirve, se entera la auditoría aunque no abra ninguna consulta.
    if (rechazo) await anotarAcceso(context, { rechazo }, 'vincular', 401);
    return pagina(v ? paginaVinculado(v) : paginaVincular());
  }
  if (req.method !== 'POST') throw new HttpError(405, 'Método no permitido.');
  try {
    if (!/^application\/x-www-form-urlencoded/i.test(req.headers.get('content-type') || '')) throw new HttpError(400, 'Solicitud inválida.');
    const cuerpo = await req.text();
    if (cuerpo.length > 2000) throw new HttpError(400, 'Solicitud inválida.');
    const f = Object.fromEntries(new URLSearchParams(cuerpo));
    const actual = await leerVinculo(req);
    if (f.con === 'salir') {
      if (actual) await revocarVinculo(actual.vinculo, actual.nombre);
      return volver(borrarCookie());
    }
    let origen;
    if (f.con === 'clave') origen = { credencial: await comprobarClave(f.clave) };
    else if (f.con === 'usuario') origen = { usuario: await comprobarUsuario(f.ci, f.pin) };
    else throw new HttpError(400, 'Solicitud inválida.');
    const { cookie } = await crearVinculo(origen);
    if (actual) await revocarVinculo(actual.vinculo, actual.nombre); // la anterior de este navegador no queda suelta
    const quien = origen.credencial || origen.usuario;
    await registrar(context, { id: quien.id, ci: quien.ci, nombre: quien.nombre }, 'vincular', { detalle: 'Vinculó un navegador' });
    return volver(cookie);
  } catch (err) {
    if (!(err instanceof HttpError)) throw err;
    if (err.rechazo) await anotarAcceso(context, { rechazo: err.rechazo }, 'vincular', err.status);
    return pagina(paginaVincular({ error: err.message }), err.status);
  }
});

export const config = { path: '/vincular' };
