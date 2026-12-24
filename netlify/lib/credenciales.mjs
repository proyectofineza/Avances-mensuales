// Credenciales de servicio de solo lectura para la Consulta ejecutiva (asistente del Directorio).
//   consulta-cred/<id>     → { id, nombre, hash, creado, por, vence, reemplazadaPor, permiso?, objetivo? }
//                            permiso 'auditoria': solo ve el estado de la clave `objetivo` (lib/auditoria.mjs), nunca ventas
//   consulta-revocada/<id> → { fecha, por }  aparte: nada la vuelve a escribir, así renovar o anotar un uso al mismo
//                            tiempo nunca deshace una revocación
//   consulta-uso/<id>      → { ultimoUso }
// La clave (fza_<id>_<secreto>) se muestra una sola vez al crearla; se guarda solo su SHA-256. Alcanza con
// SHA-256 (sin scrypt) porque el secreto son 256 bits al azar: no se puede adivinar por fuerza bruta.
// Solo la aceptan /api/consulta, por el encabezado Authorization: Bearer, y el formulario de /vincular. Nunca por la dirección (quedaría en
// registros e historiales), y ninguna otra función del portal la mira.
import crypto from 'node:crypto';
import { getJSON, setJSON, store } from './store.mjs';
import { HttpError } from './auth.mjs';

export const DIAS_DEFECTO = 90;
export const DIAS_MAX = 365;
export const MAX_ACTIVAS = 10;
export const HORAS_SOLAPE = 24; // al renovar, la clave anterior sigue sirviendo este tiempo para poder cambiarla
const USO_CADA_MS = 10 * 60e3;
const DIA = 864e5;

const clave = (id) => `consulta-cred/${id}`;
// La credencial con su revocación (si la tiene).
async function leer(id) {
  const [c, r] = await Promise.all([getJSON(clave(id)), getJSON(`consulta-revocada/${id}`)]);
  return c && { ...c, revocado: r?.fecha || null, revocadoPor: r?.por || null };
}
const TOKEN_RE = /^fza_([a-f0-9]{16})_([A-Za-z0-9_-]{43})$/;
const huella = (secreto) => crypto.createHash('sha256').update(secreto).digest('hex');

export const estadoCredencial = (c, ahora = Date.now()) => (c.revocado ? 'revocada' : Date.parse(c.vence) <= ahora ? 'vencida' : 'activa');

const permisoDe = (c) => c.permiso || 'consulta';
const publica = (c, uso) => ({
  id: c.id, nombre: c.nombre, estado: estadoCredencial(c), creado: c.creado, por: c.por, vence: c.vence,
  revocado: c.revocado || null, revocadoPor: c.revocadoPor || null, reemplazadaPor: c.reemplazadaPor || null,
  ultimoUso: uso?.ultimoUso || null, permiso: permisoDe(c), objetivo: c.objetivo || null,
});

async function todas() {
  const { blobs } = await store().list({ prefix: 'consulta-cred/' });
  return (await Promise.all(blobs.map((b) => leer(b.key.slice('consulta-cred/'.length))))).filter(Boolean);
}

export async function listarCredenciales() {
  const lista = await todas();
  const usos = await Promise.all(lista.map((c) => getJSON(`consulta-uso/${c.id}`)));
  return lista.map((c, i) => publica(c, usos[i])).sort((a, b) => b.creado.localeCompare(a.creado));
}

const diasValidos = (dias) => {
  const n = dias === undefined || dias === null || dias === '' ? DIAS_DEFECTO : Number(dias);
  if (!Number.isInteger(n) || n < 1 || n > DIAS_MAX) throw new HttpError(400, `La vigencia tiene que ser de 1 a ${DIAS_MAX} días.`);
  return n;
};

// → { token, credencial }. El token no se puede volver a ver.
export async function crearCredencial({ nombre, dias, por, reemplaza = null, permiso = 'consulta', objetivo = null }) {
  const limpio = String(nombre ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (limpio.length < 3) throw new HttpError(400, 'Poné un nombre que diga quién la va a usar.');
  const vigencia = diasValidos(dias);
  if (!['consulta', 'auditoria'].includes(permiso)) throw new HttpError(400, 'Ese permiso no existe.');
  if (permiso === 'auditoria') {
    const o = await buscar(objetivo);
    if (permisoDe(o) !== 'consulta') throw new HttpError(400, 'Elegí una clave de consulta para seguir.');
    if (!reemplaza && estadoCredencial(o) !== 'activa') throw new HttpError(400, 'Esa clave ya no está activa. Elegí otra.');
  }
  if ((await todas()).filter((c) => estadoCredencial(c) === 'activa' && c.id !== reemplaza).length >= MAX_ACTIVAS) {
    throw new HttpError(400, `Ya hay ${MAX_ACTIVAS} claves activas. Revocá alguna que no se use.`);
  }
  const id = crypto.randomBytes(8).toString('hex');
  const secreto = crypto.randomBytes(32).toString('base64url');
  const ahora = Date.now();
  const c = { id, nombre: limpio, hash: huella(secreto), creado: new Date(ahora).toISOString(), por, vence: new Date(ahora + vigencia * DIA).toISOString(), ...(permiso === 'auditoria' ? { permiso, objetivo } : {}) };
  await setJSON(clave(id), c);
  return { token: `fza_${id}_${secreto}`, credencial: publica(c) };
}

const buscar = async (id) => {
  const c = /^[a-f0-9]{16}$/.test(String(id)) ? await leer(id) : null;
  if (!c) throw new HttpError(404, 'Esa clave no existe.');
  return c;
};

export async function revocarCredencial(id, por) {
  const c = await buscar(id);
  if (!c.revocado) await setJSON(`consulta-revocada/${id}`, { fecha: new Date().toISOString(), por });
  return publica(await leer(id));
}

// Clave nueva con el mismo nombre; la anterior vence a las HORAS_SOLAPE (o antes, si ya le quedaba menos).
export async function renovarCredencial(id, { dias, por }) {
  const vieja = await buscar(id);
  if (vieja.revocado) throw new HttpError(400, 'Esa clave está revocada. Creá una nueva.');
  if (vieja.reemplazadaPor) throw new HttpError(409, 'Esa clave ya se renovó. Usá la nueva.');
  const nueva = await crearCredencial({ nombre: vieja.nombre, dias, por, reemplaza: id, permiso: permisoDe(vieja), objetivo: vieja.objetivo });
  vieja.vence = new Date(Math.min(Date.parse(vieja.vence), Date.now() + HORAS_SOLAPE * 3600e3)).toISOString();
  vieja.reemplazadaPor = nueva.credencial.id;
  const { revocado, revocadoPor, ...guardar } = vieja;
  await setJSON(clave(id), guardar);
  // Si la revocaron mientras se renovaba, la nueva tampoco queda.
  if ((await leer(id)).revocado) {
    await revocarCredencial(nueva.credencial.id, por);
    throw new HttpError(409, 'Esa clave se revocó mientras se renovaba. Creá una nueva.');
  }
  return nueva;
}

// Credencial todavía activa por su id (sin el secreto): para comprobar en cada pedido la vinculación que nació de ella.
export async function credencialActiva(id) {
  const c = await leer(id);
  return c && estadoCredencial(c) === 'activa' ? c : null;
}

// 'activa', 'vencida' o 'revocada' (también si ya no existe).
export async function estadoDe(id) { const c = await leer(id); return c ? estadoCredencial(c) : 'revocada'; }

// Una clave y las que la fueron reemplazando al renovarla, de la más vieja a la actual.
export async function cadena(id) {
  const l = [];
  for (let c = /^[a-f0-9]{16}$/.test(String(id)) ? await leer(id) : null; c && !l.some((x) => x.id === c.id); c = c.reemplazadaPor ? await leer(c.reemplazadaPor) : null) l.push(c);
  return l;
}

// Credencial válida del encabezado Authorization, o error 401. Mismo mensaje para todos los rechazos.
// Si el secreto era el correcto, el error lleva `rechazo` para la auditoría: se sabe con seguridad de qué clave es.
export const requireCredencial = (req, permiso) => comprobarClave(/^Bearer\s+(\S+)\s*$/i.exec(req.headers.get('authorization') || '')?.[1], permiso);
export async function comprobarClave(token, permiso = 'consulta') {
  const rechazo = new HttpError(401, 'Clave de acceso inválida, vencida o revocada.');
  const m = TOKEN_RE.exec(String(token || '').trim());
  if (!m) throw rechazo;
  const c = await leer(m[1]);
  if (!c) throw rechazo;
  const a = Buffer.from(huella(m[2]), 'hex'), b = Buffer.from(c.hash, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw rechazo;
  const estado = estadoCredencial(c);
  if (estado !== 'activa') throw Object.assign(rechazo, { rechazo: { id: c.id, motivo: `clave_${estado}` } });
  if (permisoDe(c) !== permiso) throw Object.assign(new HttpError(403, 'Esa clave no tiene permiso para esto.'), { rechazo: { id: c.id, motivo: 'sin_permiso' } });
  try {
    const uso = await getJSON(`consulta-uso/${c.id}`, {});
    if (!uso.ultimoUso || Date.now() - Date.parse(uso.ultimoUso) >= USO_CADA_MS) {
      await setJSON(`consulta-uso/${c.id}`, { ultimoUso: new Date().toISOString() });
    }
  } catch { /* no poder anotar el uso no impide consultar */ }
  return { id: c.id, nombre: c.nombre, vence: c.vence, ...(c.permiso ? { permiso: c.permiso, objetivo: c.objetivo, creado: c.creado } : {}) };
}
