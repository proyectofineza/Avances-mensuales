// Portal de sucursales: la ubicación (GPS) se pide solo cuando el equipo es un celular.
// Reglas (public/js/portal-sucursal.js) y la API real (/api/suc y /api/suc-admin) con Blobs en memoria.
// node tests/portal-gps.test.mjs
import assert from 'node:assert/strict';
import { register } from 'node:module';

register(new URL('./pantallas/hooks.mjs', import.meta.url));
process.env.SESSION_SECRET = 'prueba-gps-'.repeat(6);

const P = await import('../public/js/portal-sucursal.js');

// ---------- Reglas ----------
const UA_ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
const UA_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const UA_PC = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const UA_IPAD = 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const UA_TABLET = 'Mozilla/5.0 (Linux; Android 13; SM-X200) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
assert.equal(P.uaEsCelular(UA_ANDROID), true);
assert.equal(P.uaEsCelular(UA_IPHONE), true);
assert.equal(P.uaEsCelular(UA_PC), false);
assert.equal(P.uaEsCelular(UA_IPAD), false);   // tablet: no es teléfono
assert.equal(P.uaEsCelular(UA_TABLET), false);
assert.equal(P.uaEsCelular(UA_PC, '?1'), true);  // Sec-CH-UA-Mobile manda
assert.equal(P.uaEsCelular(UA_PC, '?0'), false);

const local = { lat: -25.2637, lng: -57.5759 };
assert.equal(Math.round(P.distanciaMetros(local, { lat: -25.2637, lng: -57.5759 })), 0);
assert.ok(Math.abs(P.distanciaMetros(local, { lat: -25.2727, lng: -57.5759 }) - 1000) < 10); // ~1 km al sur
assert.equal(P.leerPosicion(null), null);
assert.equal(P.leerPosicion({ lat: 'x', lng: 1 }), null);
assert.equal(P.leerPosicion({ lat: 95, lng: 1 }), null);
assert.deepEqual(P.leerPosicion({ lat: -25.1, lng: -57.2, precision: 12.4 }), { lat: -25.1, lng: -57.2, precision: 12 });
assert.match(P.revisarUbicacion(null, 300, local).motivo, /no tiene su ubicación/);
assert.match(P.revisarUbicacion(local, 300, null).motivo, /permitir la ubicación/);
assert.match(P.revisarUbicacion(local, 300, { ...local, precision: 5000 }).motivo, /imprecisa/);
assert.equal(P.revisarUbicacion(local, 300, { ...local, precision: 20 }).ok, true);
const lejos = P.revisarUbicacion(local, 300, { lat: -25.2727, lng: -57.5759, precision: 20 });
assert.equal(lejos.ok, false);
assert.match(lejos.motivo, /Estás a 1 km/);
// Se descuenta la imprecisión del GPS (hasta 150 m) para no rechazar a quien está en la puerta.
assert.equal(P.revisarUbicacion(local, 300, { lat: -25.2671, lng: -57.5759, precision: 100 }).ok, true); // ~380 m − 100 m

// Resumen del admin: celular autorizado sin ubicación del local = problema; ubicación tomada del celular = aviso.
const base = { sucursal: 'ATYRA', activo: true, conPin: true, ingresos: [] };
const pc = { id: 'e1', nombre: 'PC', movil: false, ultimoIngreso: '2026-12-16T10:00:00Z' };
const cel = { id: 'e2', nombre: 'Celular', movil: true, ultimoIngreso: '2026-12-16T10:00:00Z' };
const ahora = Date.parse('2026-12-16T12:00:00Z');
assert.equal(P.estadoInstalacion({ ...base, equipos: [pc] }, ahora).estado, 'lista'); // una PC no necesita ubicación
const sinUbic = P.estadoInstalacion({ ...base, equipos: [pc, cel] }, ahora);
assert.equal(sinUbic.estado, 'problema');
assert.match(sinUbic.problemas[0], /falta la ubicación del local/);
assert.equal(sinUbic.puedeEntrar, true); // la PC sigue entrando
const tomada = P.estadoInstalacion({ ...base, equipos: [cel], ubicacion: { ...local, fuente: 'equipo' } }, ahora);
assert.equal(tomada.estado, 'lista');
assert.match(tomada.avisos.join(' '), /revisarla en el mapa/);
// Un celular rechazado por estar fuera del local no es un error de instalación.
const fuera = { fecha: '2026-12-16T11:00:00Z', equipo: 'Celular', ok: false, motivo: 'Estás a 2 km de la sucursal. Desde el celular solo se puede ingresar en el local.' };
assert.equal(P.estadoInstalacion({ ...base, equipos: [cel], ubicacion: { ...local, fuente: 'manual' }, ingresos: [fuera] }, ahora).estado, 'lista');

// ---------- API ----------
const { setJSON, getJSON } = await import('../netlify/lib/store.mjs');
const { cookieDe } = await import('./sesion.mjs');
const { hashPin } = await import('../netlify/lib/auth.mjs');
const portal = (await import('../netlify/functions/sucursal-portal.mjs')).default;
const admin = (await import('../netlify/functions/sucursal-admin.mjs')).default;

await setJSON('users', [{ ci: '100', nombre: 'Admin', rol: 'admin', activo: true, ...(await hashPin('1111').then(({ hash, salt }) => ({ pinHash: hash, pinSalt: salt }))) }]);
const cookieAdmin = cookieDe('100');

let ip = 0;
async function llamar(fn, metodo, ruta, { cookie = '', ua = UA_PC, body } = {}) {
  const url = new URL(`http://localhost/api/${ruta}`);
  const req = new Request(url, { method: metodo, headers: { cookie, 'user-agent': ua, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const res = await fn(req, { params: { accion: url.pathname.split('/')[3] }, ip: `10.0.0.${++ip}` });
  const setCookie = res.headers.get('set-cookie') || '';
  return { status: res.status, data: await res.json(), cookie: setCookie.split(';')[0] };
}
const adm = (body) => llamar(admin, 'POST', 'suc-admin', { cookie: cookieAdmin, body });
const SUC = 'LUQUE 1';

let r = await adm({ tipo: 'pin', sucursal: SUC, pin: '2468' });
assert.equal(r.status, 200);
assert.equal(r.data.acceso.ubicacion, null);

// Equipo 1: una computadora. Se autoriza y entra solo con el PIN (no se le pide ubicación).
let cod = (await adm({ tipo: 'codigo', sucursal: SUC })).data.codigo;
r = await llamar(portal, 'POST', 'suc/autorizar', { body: { codigo: cod, nombre: 'PC del local' } });
assert.deepEqual([r.status, r.data.movil], [200, false]);
const cookiePc = r.cookie;
r = await llamar(portal, 'POST', 'suc/ingresar', { cookie: cookiePc, body: { pin: '2468' } });
assert.equal(r.status, 200);
assert.equal((await getJSON(`suc-acceso/${encodeURIComponent(SUC)}`)).ubicacion, undefined); // la PC no deja ubicación

// Equipo 2: un celular. Al autorizarlo con GPS preciso, la sucursal toma esa ubicación.
cod = (await adm({ tipo: 'codigo', sucursal: SUC })).data.codigo;
r = await llamar(portal, 'POST', 'suc/autorizar', { ua: UA_ANDROID, body: { codigo: cod, nombre: 'Celular de caja', movil: true, pos: { ...local, precision: 15 } } });
assert.deepEqual([r.status, r.data.movil], [200, true]);
const cookieCel = r.cookie;
let acc = await getJSON(`suc-acceso/${encodeURIComponent(SUC)}`);
assert.deepEqual([acc.ubicacion.lat, acc.ubicacion.fuente], [local.lat, 'equipo']);
assert.equal(acc.equipos.find((e) => e.nombre === 'Celular de caja').movil, true);
assert.equal((await llamar(portal, 'GET', 'suc/estado', { cookie: cookieCel, ua: UA_ANDROID })).data.equipo.movil, true);
assert.equal((await llamar(portal, 'GET', 'suc/estado', { cookie: cookiePc })).data.equipo.movil, false);

// El celular sin ubicación, lejos o impreciso no entra; en el local, sí.
r = await llamar(portal, 'POST', 'suc/ingresar', { cookie: cookieCel, ua: UA_ANDROID, body: { pin: '2468' } });
assert.equal(r.status, 403);
assert.match(r.data.error, /permitir la ubicación/);
r = await llamar(portal, 'POST', 'suc/ingresar', { cookie: cookieCel, ua: UA_ANDROID, body: { pin: '2468', pos: { lat: -25.30, lng: -57.5759, precision: 10 } } });
assert.equal(r.status, 403);
assert.match(r.data.error, /Estás a 4 km/);
// Aunque cambie el navegador a "versión de escritorio" (user agent de PC), el equipo sigue siendo celular.
r = await llamar(portal, 'POST', 'suc/ingresar', { cookie: cookieCel, ua: UA_PC, body: { pin: '2468' } });
assert.equal(r.status, 403);
// El PIN equivocado se rechaza antes que la ubicación.
r = await llamar(portal, 'POST', 'suc/ingresar', { cookie: cookieCel, ua: UA_ANDROID, body: { pin: '1111', pos: { ...local, precision: 10 } } });
assert.match(r.data.error, /PIN incorrecto/);
r = await llamar(portal, 'POST', 'suc/ingresar', { cookie: cookieCel, ua: UA_ANDROID, body: { pin: '2468', pos: { lat: -25.2645, lng: -57.5759, precision: 10 } } });
assert.equal(r.status, 200);
acc = await getJSON(`suc-acceso/${encodeURIComponent(SUC)}`);
assert.deepEqual([acc.ingresos[0].ok, acc.ingresos[0].distancia], [true, 89]);

// La PC autorizada, si la abren desde un celular (mismo navegador sincronizado), también pide ubicación.
r = await llamar(portal, 'POST', 'suc/ingresar', { cookie: cookiePc, ua: UA_IPHONE, body: { pin: '2468' } });
assert.equal(r.status, 403);
r = await llamar(portal, 'POST', 'suc/ingresar', { cookie: cookiePc, body: { pin: '2468' } });
assert.equal(r.status, 200);

// El admin corrige la ubicación a mano y el radio; la vista del admin muestra qué equipo es celular.
assert.equal((await adm({ tipo: 'ubicacion', sucursal: SUC, lat: 'x', lng: 1 })).status, 400);
assert.equal((await adm({ tipo: 'ubicacion', sucursal: SUC, lat: -25.30, lng: -57.5759, radio: 20 })).status, 400);
r = await adm({ tipo: 'ubicacion', sucursal: SUC, lat: -25.30, lng: -57.5759, radio: 500 });
assert.equal(r.status, 200);
assert.deepEqual([r.data.acceso.ubicacion.fuente, r.data.acceso.radio], ['manual', 500]);
assert.deepEqual(r.data.acceso.equipos.map((e) => [e.nombre, e.movil]), [['PC del local', false], ['Celular de caja', true]]);
// Con la ubicación nueva, el celular que antes estaba en el local ahora está lejos.
r = await llamar(portal, 'POST', 'suc/ingresar', { cookie: cookieCel, ua: UA_ANDROID, body: { pin: '2468', pos: { ...local, precision: 10 } } });
assert.equal(r.status, 403);
// Restablecer mantiene la ubicación.
await adm({ tipo: 'restablecer', sucursal: SUC });
assert.equal((await getJSON(`suc-acceso/${encodeURIComponent(SUC)}`)).ubicacion.fuente, 'manual');

// Un celular que se autoriza sin GPS preciso no deja ubicación: el resumen avisa que falta.
const SUC2 = 'CAPIATA 2';
await adm({ tipo: 'pin', sucursal: SUC2, pin: '1357' });
cod = (await adm({ tipo: 'codigo', sucursal: SUC2 })).data.codigo;
r = await llamar(portal, 'POST', 'suc/autorizar', { ua: UA_IPHONE, body: { codigo: cod, nombre: 'Celular', pos: { ...local, precision: 2000 } } });
assert.equal(r.data.movil, true);
const pub = (await llamar(admin, 'GET', 'suc-admin', { cookie: cookieAdmin })).data.accesos.find((a) => a.sucursal === SUC2);
assert.equal(pub.ubicacion, null);
assert.match(P.estadoInstalacion(pub).problemas.join(' '), /falta la ubicación del local/);

console.log('portal-gps: todas las pruebas pasaron');
