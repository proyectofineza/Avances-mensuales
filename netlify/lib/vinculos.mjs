// Vinculación de un navegador (el del asistente del Directorio) con la Consulta ejecutiva. Una sola vez se ingresa
// en /vincular con una clave de consulta o con cédula y PIN; queda una cookie que solo sirve para GET /api/consulta/*.
//   consulta-vinculo/<id>          → { id, hash, nombre, credencial | ci + marca, creado, limite }
//   consulta-vinculo-uso/<id>      → { ultimoUso }  cada uso corre el vencimiento por inactividad
//   consulta-vinculo-revocado/<id> → { fecha, por } aparte: nada la vuelve a escribir, así usarla no deshace la revocación
// La cookie lleva un secreto al azar propio, nunca la clave ni el PIN; se guarda solo su SHA-256.
// En cada pedido se vuelve a mirar el origen: si la clave se revocó o venció, o si el usuario se desactivó, cambió de
// rol o de PIN, la vinculación deja de servir en el acto.
import crypto from 'node:crypto';
import { HttpError, leerCookie, marcaPin } from './auth.mjs';
import { credencialActiva } from './credenciales.mjs';
import { getJSON, getUsers, setJSON, store } from './store.mjs';

const COOKIE = '__Host-fza_consulta'; // __Host-: el navegador exige Secure, este dominio exacto y Path=/
export const DIAS_INACTIVA = 60;      // sin usarla este tiempo, vence
export const DIAS_USUARIO = 90;       // tope con cédula y PIN; con clave, el tope es el vencimiento de la clave
export const ROLES_VINCULO = ['admin', 'lectura'];
const DIA = 864e5, USO_CADA_MS = 10 * 60e3;
const VALOR_RE = /^([a-f0-9]{24})\.([A-Za-z0-9_-]{43})$/;
const huella = (s) => crypto.createHash('sha256').update(s).digest('hex');
const K = (id) => `consulta-vinculo/${id}`, KU = (id) => `consulta-vinculo-uso/${id}`, KR = (id) => `consulta-vinculo-revocado/${id}`;

const galleta = (valor, segundos) => `${COOKIE}=${valor}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${segundos}`;
export const borrarCookie = () => galleta('', 0);

// origen: { credencial } (de comprobarClave) o { usuario } (de comprobarUsuario). → { cookie }
export async function crearVinculo({ credencial, usuario }) {
  if (usuario && !ROLES_VINCULO.includes(usuario.rol)) throw new HttpError(403, 'Tu usuario no tiene permiso para la Consulta ejecutiva.');
  const id = crypto.randomBytes(12).toString('hex'), secreto = crypto.randomBytes(32).toString('base64url');
  const ahora = Date.now();
  const limite = credencial ? Date.parse(credencial.vence) : ahora + DIAS_USUARIO * DIA;
  await setJSON(K(id), {
    id, hash: huella(secreto), creado: new Date(ahora).toISOString(), limite: new Date(limite).toISOString(),
    ...(credencial ? { nombre: credencial.nombre, credencial: credencial.id } : { nombre: usuario.nombre, ci: usuario.ci, marca: marcaPin(usuario) }),
  });
  return { cookie: galleta(`${id}.${secreto}`, Math.max(Math.floor((limite - ahora) / 1000), 1)) };
}

const venceEl = (v, uso) => Math.min(Date.parse(v.limite), Date.parse(uso?.ultimoUso || v.creado) + DIAS_INACTIVA * DIA);

// El vínculo con su estado de este momento, mirando también la clave o el usuario del que salió.
async function mirar(id, users) {
  const [v, uso, revocado] = await Promise.all([getJSON(K(id)), getJSON(KU(id)), getJSON(KR(id))]);
  if (!v) return null;
  const vence = venceEl(v, uso);
  let estado = revocado ? 'revocada' : vence <= Date.now() ? 'vencida' : 'activa';
  if (estado === 'activa') {
    if (v.credencial) { if (!(await credencialActiva(v.credencial))) estado = 'sin clave'; }
    else {
      const u = (users || await getUsers()).find((x) => x.ci === v.ci);
      if (!u?.activo || !ROLES_VINCULO.includes(u.rol) || marcaPin(u) !== v.marca) estado = 'sin usuario';
    }
  }
  return { v, uso, vence, estado };
}

// Quién consulta con este navegador, o null. Siempre como solo lectura, aunque se haya vinculado un administrador.
export async function leerVinculo(req) {
  const m = VALOR_RE.exec(leerCookie(req, COOKIE) || '');
  if (!m) return null;
  const x = await mirar(m[1]);
  if (!x) return null;
  const a = Buffer.from(huella(m[2]), 'hex'), b = Buffer.from(x.v.hash, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b) || x.estado !== 'activa') return null;
  try {
    if (!x.uso?.ultimoUso || Date.now() - Date.parse(x.uso.ultimoUso) >= USO_CADA_MS) await setJSON(KU(x.v.id), { ultimoUso: new Date().toISOString() });
  } catch { /* no poder anotar el uso no impide consultar */ }
  return { vinculo: x.v.id, nombre: x.v.nombre, rol: 'lectura', limite: x.v.limite };
}

export async function revocarVinculo(id, por) {
  if (!/^[a-f0-9]{24}$/.test(String(id)) || !(await getJSON(K(id)))) throw new HttpError(404, 'Esa vinculación no existe.');
  if (!(await getJSON(KR(id)))) await setJSON(KR(id), { fecha: new Date().toISOString(), por });
}

const ids = async () => (await store().list({ prefix: 'consulta-vinculo/' })).blobs.map((b) => b.key.slice('consulta-vinculo/'.length));

// Para el administrador: sin la huella ni la cédula.
export async function listarVinculos() {
  const users = await getUsers();
  return (await Promise.all((await ids()).map((id) => mirar(id, users)))).filter(Boolean)
    .map(({ v, uso, vence, estado }) => ({ id: v.id, nombre: v.nombre, con: v.credencial ? 'clave' : 'usuario', estado, creado: v.creado, vence: new Date(vence).toISOString(), ultimoUso: uso?.ultimoUso || null }))
    .sort((a, b) => b.creado.localeCompare(a.creado));
}

// Borra lo que ya no puede volver a servir: vencido o revocado hace más de una semana.
export async function limpiarVinculos() {
  let n = 0;
  for (const id of await ids()) {
    const [v, uso, r] = await Promise.all([getJSON(K(id)), getJSON(KU(id)), getJSON(KR(id))]);
    if (!v || Math.min(venceEl(v, uso), r ? Date.parse(r.fecha) : Infinity) > Date.now() - 7 * DIA) continue;
    // Primero el vínculo: si esto se corta, nunca queda uno revocado sin su marca.
    await store().delete(K(id)); await store().delete(KU(id)); await store().delete(KR(id)); n++;
  }
  return n;
}
