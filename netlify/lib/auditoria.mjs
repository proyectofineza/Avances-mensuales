// Auditoría de accesos con clave o con navegador vinculado. No guarda claves, cookies, filtros ni preguntas.
//   consulta-auditoria/<id>/ok                     → última consulta que respondió bien
//   consulta-auditoria/<id>/rechazo/<minuto>-<x>   → acceso negado (401 o 403)
//   consulta-auditoria/<id>/error/<minuto>-<x>     → entró, pero la consulta respondió con error (o usó la clave donde no corresponde)
// <id>: el de la clave; si el navegador se vinculó con cédula y PIN, el de la vinculación.
// Un rechazo se anota solo si el secreto presentado era el correcto (clave o vinculación vencida o revocada). Con un
// secreto equivocado o sin cookie no se sabe de quién vino: cualquiera podría escribir el identificador de otro.
import crypto from 'node:crypto';
import { cadena, estadoCredencial } from './credenciales.mjs';
import { getJSON, setJSON, store } from './store.mjs';
import { listarVinculos } from './vinculos.mjs';

const PREFIJO = 'consulta-auditoria/';
export const DIAS_AUDITORIA = 90;
export const CONTROL = { frecuencia_minutos: 60, desde: '08:00', hasta: '22:00', zona: 'America/Asuncion' };
export const OMITIDAS_ALERTA = 2;
const HORA = 3600e3, DIA = 864e5, UTC_PY = -3 * HORA; // Paraguay está fijo en UTC-3 desde octubre de 2024

export const horaPy = (f) => (f ? `${new Date((typeof f === 'number' ? f : Date.parse(f)) + UTC_PY).toISOString().slice(0, 19)}-03:00` : null);

// quien: { id } de una clave o { vinculo, credencial } de un navegador. rechazo: { id, motivo, via, vinculo }.
export async function anotarAcceso(context, { quien, rechazo }, recurso, http) {
  const id = rechazo?.id || quien?.credencial || quien?.vinculo || (quien?.ci ? null : quien?.id);
  if (!id) return;
  const vinculo = rechazo?.vinculo || quien?.vinculo || null;
  const x = { fecha: new Date().toISOString(), http, recurso, via: vinculo ? 'navegador' : 'clave', ...(vinculo ? { vinculo } : {}), ...(rechazo ? { motivo: rechazo.motivo } : {}) };
  // Una clave buena usada donde no corresponde no es una falla de esa clave: va como error, no como rechazo.
  const tipo = rechazo && rechazo.motivo !== 'sin_permiso' ? 'rechazo' : http < 400 ? 'ok' : 'error';
  const marca = crypto.createHash('sha256').update([http, recurso, x.motivo, vinculo].join('|')).digest('hex').slice(0, 10);
  const tarea = (tipo === 'ok' ? setJSON(`${PREFIJO}${id}/ok`, x) : store().setJSON(`${PREFIJO}${id}/${tipo}/${x.fecha.slice(0, 16).replace(':', '')}-${marca}`, x, { onlyIfNew: true }))
    .catch((err) => console.error('No se pudo anotar el acceso', err)); // no poder anotar no impide consultar
  if (typeof context?.waitUntil === 'function') context.waitUntil(tarea); else await tarea;
}

const claves = async (prefijo) => (await store().list({ prefix: prefijo })).blobs.map((b) => b.key);
const nuevas = (l) => l.sort((a, b) => b.fecha.localeCompare(a.fecha));

// Actividad de una o varias claves juntas (una clave y las que la reemplazaron).
export async function actividad(ids, cuantos = 10) {
  const una = async (id) => {
    const lista = await claves(`${PREFIJO}${id}/`);
    const de = (tipo) => lista.filter((k) => k.startsWith(`${PREFIJO}${id}/${tipo}/`)).sort().reverse().slice(0, cuantos);
    const [ok, rechazos, errores] = await Promise.all([getJSON(`${PREFIJO}${id}/ok`), Promise.all(de('rechazo').map((k) => getJSON(k))), Promise.all(de('error').map((k) => getJSON(k)))]);
    return { ok: ok ? [ok] : [], rechazos: rechazos.filter(Boolean), errores: errores.filter(Boolean) };
  };
  const todas = await Promise.all(ids.map(una));
  const rechazos = nuevas(todas.flatMap((x) => x.rechazos)), errores = nuevas(todas.flatMap((x) => x.errores));
  return {
    ultima_exitosa: nuevas(todas.flatMap((x) => x.ok))[0] || null,
    ultimo_rechazo: rechazos[0] || null,
    ultimo_error: errores.find((x) => !x.motivo) || null,
    errores_recientes: nuevas([...rechazos.map((x) => ({ tipo: 'rechazo', ...x })), ...errores.map((x) => ({ tipo: 'error_consulta', ...x }))]).slice(0, cuantos),
  };
}

// Horas de control (08:00 a 22:00, una por hora) que ya terminaron sin ningún contacto desde `desde`.
export function omitidas(desde, ahora) {
  let n = 0;
  const [de, a] = [CONTROL.desde, CONTROL.hasta].map((h) => +h.slice(0, 2));
  for (let t = Math.floor(Math.max(desde, ahora - 31 * DIA) / HORA) * HORA + HORA; t + HORA <= ahora; t += HORA) {
    const h = new Date(t + UTC_PY).getUTCHours();
    if (h >= de && h <= a) n++;
  }
  return n;
}

const DETALLE = {
  acceso_rechazado: 'El último intento con esta clave o con su navegador vinculado fue rechazado.',
  clave_no_vigente: 'La clave está vencida o revocada. No quiere decir que alguien haya intentado usarla.',
  sin_comprobaciones: 'Pasaron dos o más horas de control sin ninguna consulta. No hay un rechazo registrado: puede ser que la tarea no corrió, o que el navegador perdió la vinculación y ya no se identifica.',
  sin_actividad: 'Todavía no hay consultas registradas desde que empezó el seguimiento. No es una falla.',
  en_orden: 'El último acceso fue aceptado.',
};

// Lo único que ve el permiso de auditoría: el estado de su clave objetivo, siguiendo las renovaciones.
export async function estadoDeClave({ objetivo, desde }) {
  const lista = await cadena(objetivo);
  if (!lista.length) return null;
  const ahora = Date.now(), actual = lista.at(-1), ids = lista.map((c) => c.id);
  const [act, vinculos] = await Promise.all([actividad(ids), listarVinculos()]);
  const publico = (x) => { if (!x) return null; const { vinculo, fecha, ...r } = x; return { fecha: horaPy(fecha), ...r, vinculacion: vinculo || null }; };
  const contacto = [act.ultima_exitosa, act.ultimo_rechazo, act.ultimo_error].filter(Boolean).map((x) => Date.parse(x.fecha)).sort((a, b) => b - a)[0] || null;
  const faltan = omitidas(Math.max(contacto || 0, Date.parse(desde)), ahora);
  const estadoClave = estadoCredencial(actual);
  const ok = act.ultima_exitosa?.fecha || '', no = act.ultimo_rechazo?.fecha || '';
  const estado = no > ok ? 'acceso_rechazado' : estadoClave !== 'activa' ? 'clave_no_vigente' : faltan >= OMITIDAS_ALERTA ? 'sin_comprobaciones' : contacto ? 'en_orden' : 'sin_actividad';
  return {
    esquema: 1, generado: horaPy(ahora),
    diagnostico: { estado, alerta: !['en_orden', 'sin_actividad'].includes(estado), detalle: DETALLE[estado] },
    clave: { id: actual.id, nombre: actual.nombre, estado: estadoClave, creada: horaPy(actual.creado), vence: horaPy(actual.vence), revocada: horaPy(actual.revocado), renovaciones: lista.length - 1 },
    ultima_exitosa: publico(act.ultima_exitosa),
    ultimo_rechazo: publico(act.ultimo_rechazo),
    errores_recientes: act.errores_recientes.map(publico),
    vinculaciones: vinculos.filter((v) => ids.includes(v.credencial)).map((v) => ({ id: v.id, estado: v.estado.replace(' ', '_'), creada: horaPy(v.creado), vence: horaPy(v.vence) })),
    comprobaciones: { ...CONTROL, seguimiento_desde: horaPy(desde), ultimo_contacto: horaPy(contacto), omitidas_consecutivas: faltan, alerta_desde: OMITIDAS_ALERTA },
  };
}

// Borra los rechazos y errores de más de DIAS_AUDITORIA. La última consulta exitosa queda.
export async function limpiarAuditoria() {
  const tope = new Date(Date.now() - DIAS_AUDITORIA * DIA).toISOString().slice(0, 10);
  const viejas = (await claves(PREFIJO)).filter((k) => { const [, , tipo, x] = k.split('/'); return tipo !== 'ok' && x?.slice(0, 10) < tope; });
  for (let i = 0; i < viejas.length; i += 50) await Promise.all(viejas.slice(i, i + 50).map((k) => store().delete(k)));
  return viejas.length;
}
