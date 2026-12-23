// Seguridad general: pedidos de otros sitios, sesiones tras cambiar el PIN, tickets que ve cada rol
// en la vista de sucursal e ingresos fijos fuera del código público.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
register(new URL('./pantallas/hooks.mjs', import.meta.url));
process.env.SESSION_SECRET = 'prueba-'.repeat(8);

const { setJSON, getJSON } = await import('../netlify/lib/store.mjs');
const { hashPin, handler, json } = await import('../netlify/lib/auth.mjs');
const { cookieDe } = await import('./sesion.mjs');
const { normalizarReporte } = await import('../public/js/calc.js');
const fn = async (f) => (await import(`../netlify/functions/${f}.mjs`)).default;
const [login, me, users, tickets, portal, draft, dashboard] = await Promise.all(['login', 'me', 'users', 'tickets', 'sucursal-portal', 'draft', 'dashboard'].map(fn));

await setJSON('users', await Promise.all([['100100', 'admin'], ['200200', 'comercial'], ['400400', 'lectura']].map(async ([ci, rol]) => {
  const { hash, salt } = await hashPin('1111');
  return { ci, nombre: rol, rol, activo: true, pinHash: hash, pinSalt: salt };
})));
const pedir = async (f, metodo, ruta, { cookie = '', body, sitio, params = {} } = {}) => {
  const r = await f(new Request(`http://localhost/api/${ruta}`, { method: metodo, headers: { cookie, ...(sitio ? { 'sec-fetch-site': sitio } : {}) }, body: body && JSON.stringify(body) }), { params });
  return { status: r.status, data: await r.json(), cookie: (r.headers.get('set-cookie') || '').split(';')[0], h: r.headers };
};

// Otro sitio o subdominio no puede mandar cambios, en ninguna función; leer y usar el portal, sí.
const admin = cookieDe('100100');
for (const sitio of ['same-site', 'cross-site']) {
  for (const metodo of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    let entro = false;
    const r = await pedir(handler(async () => { entro = true; return json({}); }), metodo, 'x', { sitio });
    assert.deepEqual([r.status, entro], [403, false], `${metodo} ${sitio}`);
  }
}
const nuevo = { corte: '2026-12-10' };
assert.equal((await pedir(draft, 'PUT', 'draft', { cookie: admin, body: nuevo, sitio: 'same-site' })).status, 403);
assert.equal(await getJSON('draft'), null);
for (const sitio of ['same-origin', 'none', undefined]) assert.equal((await pedir(draft, 'PUT', 'draft', { cookie: admin, body: nuevo, sitio })).status, 200);
assert.equal((await pedir(me, 'GET', 'me', { cookie: admin, sitio: 'cross-site' })).status, 200); // abrir un enlace al portal
assert.equal((await pedir(me, 'GET', 'me', { cookie: admin })).h.get('x-content-type-options'), 'nosniff');
// Todas las funciones con ruta propia pasan por handler.
for (const f of fs.readdirSync('netlify/functions')) {
  const c = fs.readFileSync(`netlify/functions/${f}`, 'utf8');
  if (/path:/.test(c)) assert.match(c, /export default handler\(/, f);
}

// Cambiar el PIN cierra las sesiones abiertas de ese usuario, y solo las de él.
const entrar = (ci, pin) => pedir(login, 'POST', 'login', { body: { ci, pin } });
const vieja = (await entrar('200200', '1111')).cookie;
assert.equal((await pedir(me, 'GET', 'me', { cookie: vieja })).status, 200);
assert.equal((await pedir(users, 'PATCH', 'users/200200', { cookie: admin, params: { ci: '200200' }, body: { pin: '2222' } })).status, 200);
assert.equal((await pedir(me, 'GET', 'me', { cookie: vieja })).status, 401);
assert.equal((await pedir(me, 'GET', 'me', { cookie: (await entrar('200200', '2222')).cookie })).status, 200);
assert.equal((await pedir(me, 'GET', 'me', { cookie: admin })).status, 200);
// El que cambia su propio PIN sigue adentro en ese equipo; en los demás, no.
const propio = await pedir(users, 'PATCH', 'users/100100', { cookie: admin, params: { ci: '100100' }, body: { pin: '333333' } });
assert.equal((await pedir(me, 'GET', 'me', { cookie: propio.cookie })).status, 200);
assert.equal((await pedir(me, 'GET', 'me', { cookie: admin })).status, 401);
// Otros cambios no cierran la sesión.
const com = cookieDe('200200');
await pedir(users, 'PATCH', 'users/200200', { cookie: propio.cookie, params: { ci: '200200' }, body: { supervisor: 'Uno' } });
assert.equal((await pedir(me, 'GET', 'me', { cookie: com })).status, 200);

// Vista interna de una sucursal: el comercial ve las ventas, no los tickets.
await setJSON('sucursales/index', ['2026-12']);
await setJSON('sucursales/2026-12', { filas: [{ sucursal: 'LUQUE 1', fecha: '2026-12-01', monto: 5 }] });
await setJSON('tickets/LUQUE%201', { tickets: [{ id: 'a', sucursal: 'LUQUE 1', area: 'rrhh', estado: 'abierto', prioridad: 'media', titulo: 'privado', creado: '2026-12-01T10:00:00Z', historial: [], fotos: [] }] });
for (const [ci, ve] of [['200200', false], ['400400', true], ['100100', true]]) {
  const cookie = cookieDe(ci);
  const d = await pedir(portal, 'GET', 'suc/datos?ver=LUQUE%201', { cookie, params: { accion: 'datos' } });
  assert.deepEqual([d.status, d.data.pedidos], [200, ve], ci);
  const t = await pedir(tickets, 'GET', 'tickets/sucursal?ver=LUQUE%201', { cookie, params: { accion: 'sucursal' } });
  assert.equal(t.status, ve ? 200 : 403, ci);
  if (ve) assert.equal(t.data.tickets.length, 1);
}

// Ingresos fijos: salen de los datos. Un punto viejo del mes sin la lista toma los del publicado.
const fijos = [{ nombre: 'Fijo Uno', monto: 7 }];
const { fijos: _, ...viejo } = normalizarReporte({ corte: '2026-12-01' });
await setJSON('published', normalizarReporte({ corte: '2026-12-10', fijos }));
await setJSON('history/2026-12', [viejo, normalizarReporte({ corte: '2026-12-05', fijos: [] })]);
const dash = (await pedir(dashboard, 'GET', 'dashboard', { cookie: com })).data;
assert.deepEqual([dash.published.fijos, dash.history[0].fijos, dash.history[1].fijos], [fijos, fijos, []]);

console.log('seguridad: todas las pruebas pasaron');
