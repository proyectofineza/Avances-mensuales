// Límite de PIN equivocados: 5 por cada 15 minutos, también si los intentos llegan todos juntos.
// Vale para el ingreso al portal (cédula) y para el de cada sucursal.
import assert from 'node:assert/strict';
import { register } from 'node:module';
register(new URL('./pantallas/hooks.mjs', import.meta.url));
process.env.SESSION_SECRET = 'prueba-'.repeat(8);

const imp = (p) => import(new URL(`../${p}`, import.meta.url).href);
const { getJSON, setJSON } = await imp('netlify/lib/store.mjs');
const { cookieDe } = await imp('tests/sesion.mjs');
const { hashPin } = await imp('netlify/lib/auth.mjs');
const { cookieEquipo, setAcceso, getAcceso } = await imp('netlify/lib/sucursal-acceso.mjs');
const login = (await imp('netlify/functions/login.mjs')).default;
const users = (await imp('netlify/functions/users.mjs')).default;
const suc = (await imp('netlify/functions/sucursal-portal.mjs')).default;

// Reloj al comienzo de una ventana de 15 minutos: la prueba no depende de la hora a la que corre.
const real = Date.now, W = 15 * 60e3;
const base = Math.floor(real() / W) * W + 1000, t0 = real();
let corrido = 0;
Date.now = () => base + corrido + (real() - t0);

const usuario = async (ci, pin, rol = 'admin') => { const { hash, salt } = await hashPin(pin); return { ci, nombre: `U ${ci}`, rol, activo: true, pinHash: hash, pinSalt: salt }; };
await setJSON('users', [await usuario('100100', '0137'), await usuario('200200', '2222', 'comercial')]);
const { hash, salt } = await hashPin('0042');
await setAcceso('LOCAL 1', { sucursal: 'LOCAL 1', activo: true, pinHash: hash, pinSalt: salt, pinVer: 1, equipos: [{ id: 'eq1', nombre: 'Caja' }], ingresos: [] });
const cookieEq = cookieEquipo('LOCAL 1', 'eq1').split(';')[0];

const entrar = (ci, pin) => login(new Request('http://localhost/api/login', { method: 'POST', body: JSON.stringify({ ci, pin }) }), {}).then((r) => r.status);
const entrarSuc = (pin) => suc(new Request('http://localhost/api/suc/ingresar', { method: 'POST', headers: { cookie: cookieEq }, body: JSON.stringify({ pin }) }), { params: { accion: 'ingresar' } }).then((r) => r.status);
const cuantos = (l, s) => l.filter((x) => x === s).length;
const pin4 = (i) => String(i).padStart(4, '0');

// Muchos a la vez: como mucho 5 llegan a comprobar el PIN, y el bueno del montón no entra si no está entre ellos.
for (const [nombre, probar] of [['portal', (p) => entrar('100100', p)], ['sucursal', entrarSuc]]) {
  globalThis.__demoraBlobs = 5;
  const r = await Promise.all(Array.from({ length: 60 }, (_, i) => probar(pin4(5000 + i))));
  globalThis.__demoraBlobs = 0;
  assert.equal(cuantos(r, 401) <= 4, true, `${nombre}: ${cuantos(r, 401)} intentos fallidos aceptados`);
  assert.equal(cuantos(r, 401) + cuantos(r, 429), 60, nombre);
  assert.equal(await probar(nombre === 'portal' ? '0137' : '0042'), 429, `${nombre}: bloqueado aunque el PIN sea el bueno`);
}

// De a uno: cuatro equivocados no bloquean, y al entrar se vuelve a empezar.
for (let vuelta = 0; vuelta < 2; vuelta++) {
  for (let i = 0; i < 4; i++) assert.equal(await entrar('200200', '9999'), 401);
  assert.equal(await entrar('200200', '2222'), 200);
}
for (let i = 0; i < 4; i++) assert.equal(await entrar('200200', '9999'), 401);
assert.equal(await entrar('200200', '9999'), 429, 'el quinto bloquea');
assert.equal(await entrar('200200', '2222'), 429);

// El bloqueo de uno no toca a los demás, y pasados 15 minutos se puede de nuevo.
corrido = 14 * 60e3;
assert.equal(await entrar('200200', '2222'), 429);
corrido = W;
assert.equal(await entrar('200200', '2222'), 200);
assert.equal(await entrarSuc('0042'), 200);

// Restablecer el PIN destraba en el momento.
for (let i = 0; i < 5; i++) await entrar('200200', '9999');
assert.equal(await entrar('200200', '2222'), 429);
const admin = { cookie: cookieDe('100100') };
assert.equal((await users(new Request('http://localhost/api/users/200200', { method: 'PATCH', headers: admin, body: JSON.stringify({ pin: '3333' }) }), { params: { ci: '200200' } })).status, 200);
assert.equal(await entrar('200200', '3333'), 200);

// Si Blobs responde un error que la librería da por guardado, no se regala el intento.
{
  const { getStore } = await import('@netlify/blobs');
  assert.equal(typeof getStore().setJSON, 'function');
  globalThis.__fallaCondicional = true;
  assert.equal(await entrar('200200', '3333'), 429);
  globalThis.__fallaCondicional = false;
  assert.equal(await entrar('200200', '3333'), 200);
}

// Un ingreso fallido no reescribe la lista de usuarios (podía pisar un cambio del administrador).
const antes = JSON.stringify(await getJSON('users'));
await entrar('200200', '9999');
assert.equal(JSON.stringify(await getJSON('users')), antes);
assert.ok((await getAcceso('LOCAL 1')).ingresos.length > 0, 'la sucursal sigue anotando sus ingresos');
console.log('ingreso: todas las pruebas pasaron');
