// PIN con scrypt, sesiones firmadas con HMAC-SHA256 y helpers HTTP.
import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt);
const COOKIE = 'pav_session';
const SESSION_HOURS = 12;

export async function hashPin(pin, salt = crypto.randomBytes(16).toString('hex')) {
  const buf = await scrypt(String(pin), salt, 64);
  return { hash: buf.toString('hex'), salt };
}

export async function verifyPin(pin, hash, salt) {
  const buf = await scrypt(String(pin), salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return expected.length === buf.length && crypto.timingSafeEqual(buf, expected);
}

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s) throw new HttpError(500, 'Falta configurar SESSION_SECRET en Netlify.');
  return s;
}

function sign(data) {
  return crypto.createHmac('sha256', secret()).update(data).digest('base64url');
}

// Marca del PIN dentro de la sesión: al cambiar el PIN deja de coincidir y las sesiones abiertas se cierran.
export const marcaPin = (user) => crypto.createHash('sha256').update(`sesion|${user.pinSalt}`).digest('base64url').slice(0, 12);

export function createSessionCookie(user) {
  const payload = Buffer.from(JSON.stringify({ ci: user.ci, v: marcaPin(user), exp: Date.now() + SESSION_HOURS * 3600e3 })).toString('base64url');
  const token = `${payload}.${sign(payload)}`;
  return `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_HOURS * 3600}`;
}

// Tokens firmados para otros usos (portal de sucursales). El tipo entra en la firma, así un token
// de un tipo no sirve como otro ni como sesión del portal.
export function crearToken(tipo, datos, horas) {
  const payload = Buffer.from(JSON.stringify({ ...datos, t: tipo, exp: Date.now() + horas * 3600e3 })).toString('base64url');
  return `${payload}.${sign(`${tipo}:${payload}`)}`;
}

export function leerToken(tipo, valor) {
  const [payload, sig] = String(valor || '').split('.');
  if (!payload || !sig) return null;
  const a = Buffer.from(sig);
  const b = Buffer.from(sign(`${tipo}:${payload}`));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (data.t !== tipo || !data.exp || data.exp < Date.now()) return null;
    return data;
  } catch {
    return null;
  }
}

export function leerCookie(req, nombre) {
  const m = (req.headers.get('cookie') || '').match(new RegExp(`(?:^|;\\s*)${nombre}=([^;]+)`));
  return m ? m[1] : null;
}

export function clearSessionCookie() {
  return `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

function readSession(req) {
  const cookies = req.headers.get('cookie') || '';
  const m = cookies.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  if (!m) return null;
  const [payload, sig] = m[1].split('.');
  if (!payload || !sig) return null;
  const a = Buffer.from(sig);
  const b = Buffer.from(sign(payload));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (!data.exp || data.exp < Date.now() || data.t) return null;
    return data;
  } catch {
    return null;
  }
}

// Verifica la sesión contra el usuario guardado (rol y estado actuales).
// roles: lista de roles permitidos. Sin lista = los que ven las ventas (admin, comercial y solo lectura): el
// moderador de tickets solo entra a lo que lo nombra (tickets y /api/me). Por eso, todo lo que guarda algo
// tiene que nombrar sus roles: sin lista es solo para consultar.
export const ROLES = ['admin', 'comercial', 'moderador', 'lectura'];
export async function requireUser(req, roles = ['admin', 'comercial', 'lectura']) {
  const { getUsers } = await import('./store.mjs');
  const session = readSession(req);
  if (!session) throw new HttpError(401, 'Sesión vencida. Ingresá de nuevo.');
  const users = await getUsers();
  const user = users.find((u) => u.ci === session.ci);
  if (!user || !user.activo) throw new HttpError(401, 'Sesión vencida. Ingresá de nuevo.');
  if (session.v !== marcaPin(user)) throw new HttpError(401, 'Sesión vencida. Ingresá de nuevo.');
  if (roles.length && !roles.includes(user.rol)) throw new HttpError(403, 'No tenés permiso para esta acción.');
  return user;
}

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers },
  });
}

// Envuelve un handler: convierte HttpError en respuestas JSON y no deja que otro sitio mande cambios.
export function handler(fn) {
  return async (req, context) => {
    try {
      if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) mismoSitio(req);
      return await fn(req, context);
    } catch (err) {
      if (err instanceof HttpError) return json({ error: err.message }, err.status);
      console.error(err);
      return json({ error: 'Error interno del servidor.' }, 500);
    }
  };
}

// Rechaza un pedido que el navegador marca como venido de otro sitio o subdominio (la cookie viaja entre subdominios).
function mismoSitio(req) {
  const de = req.headers.get('sec-fetch-site');
  if (de && de !== 'same-origin' && de !== 'none') throw new HttpError(403, 'Pedido de otro sitio.');
}

export async function readBody(req) {
  try {
    return await req.json();
  } catch {
    throw new HttpError(400, 'Solicitud inválida.');
  }
}
