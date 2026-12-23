// Vinculación del navegador del asistente (/vincular): ingreso con clave o usuario, cookie, permisos idénticos a la
// clave Bearer, aislamiento, vencimiento, revocación, y la página HTML de cada consulta con todos los datos del JSON.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MES, getJSON, imp, sembrar, setJSON } from './mundo-ficticio.mjs';
import { CASOS } from '../docs/consultas-de-ejemplo.mjs';

// Reloj que se puede adelantar.
const Base = Object.getPrototypeOf(Date);
let ahora = Date.now();
globalThis.Date = class extends Base { constructor(...a) { super(...(a.length ? a : [ahora])); } static now() { return ahora; } };
const DIA = 864e5;

const w = await sembrar(40);
const { hashPin } = await imp('netlify/lib/auth.mjs');
const { cookieDe } = await imp('tests/sesion.mjs');
const { crearCredencial, renovarCredencial, revocarCredencial } = await imp('netlify/lib/credenciales.mjs');
const { limpiarVinculos } = await imp('netlify/lib/vinculos.mjs');
const { TODAS } = await imp('netlify/lib/consulta-pantallas.mjs');
const fn = async (f) => (await import(`../netlify/functions/${f}.mjs`)).default;
const nombresFn = fs.readdirSync('netlify/functions').map((f) => f.replace('.mjs', ''));
const [vincular, consulta, claves, users] = await Promise.all(['vincular', 'consulta', 'consulta-claves', 'users'].map(fn));

const persona = async (ci, rol, pin, mas = {}) => { const { hash, salt } = await hashPin(pin); return { ci, nombre: `Persona ${rol}`, rol, activo: true, pinHash: hash, pinSalt: salt, ...mas }; };
await setJSON('users', await Promise.all([persona('100100', 'admin', '1111'), persona('200200', 'comercial', '2222'), persona('300300', 'moderador', '3333'), persona('400400', 'lectura', '4444'), persona('500500', 'lectura', '5555'), persona('600600', 'lectura', '6666', { activo: false })]));
const admin = cookieDe('100100');

const registros = []; // todo lo que las funciones escriben en la consola
for (const k of ['log', 'warn', 'error', 'info']) { const o = console[k]; console[k] = (...a) => { registros.push(a.map(String).join(' ')); o(...a); }; }

const llamar = async (f, metodo, dir, { cookie = '', h = {}, body, params = {} } = {}) => {
  const r = await f(new Request(`https://avance.ejemplo.test${dir}`, { method: metodo, redirect: 'manual', headers: { ...(cookie ? { cookie } : {}), ...h }, body }), { params });
  return { status: r.status, texto: await r.text(), h: r.headers, puesta: r.headers.get('set-cookie') || '' };
};
const FORM = { 'content-type': 'application/x-www-form-urlencoded', 'sec-fetch-site': 'same-origin' };
const enviar = (campos, o = {}) => llamar(vincular, 'POST', '/vincular', { ...o, h: { ...FORM, ...o.h }, body: new URLSearchParams(campos).toString() });
const leer = (ruta, o = {}) => llamar(consulta, 'GET', `/api/consulta/${ruta}`, { ...o, params: { recurso: ruta.split('?')[0] } });
const con = (r) => r.puesta.split(';')[0];
const vinculada = async (campos, o) => { const r = await enviar(campos, o); assert.equal(r.status, 303, r.texto.slice(0, 300)); return con(r); };

// ---------- Sin autorización ----------
for (const r of [...Object.keys(TODAS), 'exportar', 'ver', '']) for (const cookie of ['', '__Host-fza_consulta=x', `__Host-fza_consulta=${'a'.repeat(24)}.${'b'.repeat(43)}`]) assert.equal((await leer(r, { cookie })).status, 401, r);
{
  const r = await leer('dashboard?formato=html');
  assert.equal(r.status, 401);
  assert.match(r.texto, /href="\/vincular"/);
  assert.doesNotMatch(r.texto, /<table/);
}

// ---------- Formulario ----------
{
  const g = await llamar(vincular, 'GET', '/vincular');
  assert.equal(g.status, 200);
  assert.equal(g.puesta, '');
  assert.doesNotMatch(g.texto, /<script|fza_[a-f0-9]/);
  assert.match(g.texto, /method="post" action="\/vincular"/);
  for (const [k, v] of [['cache-control', 'no-store'], ['referrer-policy', 'same-origin'], ['x-content-type-options', 'nosniff']]) assert.equal(g.h.get(k), v);
  assert.match(g.h.get('content-security-policy'), /default-src 'none'.*form-action 'self'; frame-ancestors 'none'/);
}
const { token, credencial } = await crearCredencial({ nombre: 'Asistente <b>Uno</b>', dias: 90, por: 'Admin' });
// Una clave en la dirección no sirve ni se repite en la página; los agregados de ChatGPT no molestan.
{
  const g = await llamar(vincular, 'GET', `/vincular?clave=${token}`);
  assert.deepEqual([g.status, g.h.get('location'), g.puesta], [200, null, '']);
  assert.match(g.texto, /Vincular este navegador/);
  assert.ok(!g.texto.includes(token));
  assert.equal((await leer(`dashboard?clave=${token}`)).status, 401);
}
for (const campos of [{ con: 'clave', clave: '' }, { con: 'clave', clave: `${token.slice(0, -1)}${token.endsWith('A') ? 'B' : 'A'}` }, { con: 'usuario', ci: '400400', pin: '9999' }, { con: 'usuario', ci: '999999', pin: '4444' }]) {
  const r = await enviar(campos);
  assert.deepEqual([r.status, r.puesta], [401, '']);
  assert.match(r.texto, /role="alert"/);
  for (const v of [campos.clave, campos.pin].filter(Boolean)) assert.ok(!r.texto.includes(v), 'no repite lo escrito');
}
assert.equal((await enviar({ con: 'otra' })).status, 400);
assert.equal((await llamar(vincular, 'POST', '/vincular', { h: { 'content-type': 'application/json' }, body: JSON.stringify({ con: 'clave', clave: token }) })).status, 400);
for (const sitio of ['cross-site', 'same-site']) assert.equal((await enviar({ con: 'clave', clave: token }, { h: { 'sec-fetch-site': sitio } })).status, 403);
// Quién puede con usuario: solo administrador y solo lectura, activos.
for (const [ci, pin] of [['200200', '2222'], ['300300', '3333'], ['600600', '6666']]) { const r = await enviar({ con: 'usuario', ci, pin }); assert.deepEqual([r.status, r.puesta], [403, '']); }
// Los PIN equivocados se cuentan junto con los del ingreso al portal.
{
  const login = await fn('login');
  const probar = (pin) => llamar(login, 'POST', '/api/login', { body: JSON.stringify({ ci: '500500', pin }) });
  for (let i = 0; i < 3; i++) assert.equal((await enviar({ con: 'usuario', ci: '500500', pin: '0000' })).status, 401);
  assert.equal((await probar('0000')).status, 401);
  assert.equal((await probar('0000')).status, 429);
  assert.equal((await enviar({ con: 'usuario', ci: '500500', pin: '5555' })).status, 429);
  ahora += 16 * 60e3;
}

// ---------- Cookie ----------
const alta = await enviar({ con: 'clave', clave: ` ${token} ` });
assert.deepEqual([alta.status, alta.h.get('location'), alta.texto], [303, '/vincular', '']);
assert.match(alta.puesta, /^__Host-fza_consulta=[a-f0-9]{24}\.[\w-]{43}; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=(\d+)$/);
assert.ok(+/Max-Age=(\d+)/.exec(alta.puesta)[1] <= 90 * 86400);
const uno = con(alta), secreto = token.split('_')[2], secretoUno = uno.split('.')[1];
assert.ok(!alta.puesta.includes(secreto) && !alta.puesta.includes(credencial.id));
const dos = await vinculada({ con: 'usuario', ci: '400400', pin: '4444' });
{
  const g = await llamar(vincular, 'GET', '/vincular', { cookie: uno });
  assert.match(g.texto, /Asistente &lt;b&gt;Uno&lt;\/b&gt;/);
  for (const r of Object.keys(TODAS)) assert.ok(g.texto.includes(`/api/consulta/${r}?formato=html`), r);
  assert.ok(!g.texto.includes(secretoUno));
}

assert.equal((await llamar(vincular, 'GET', '/vincular?utm_source=chatgpt.com', { cookie: uno })).status, 200);
for (const f of ['html', 'json']) assert.equal((await leer(`cierre?formato=${f}&utm_source=chatgpt.com`, { cookie: uno })).status, 200);
assert.equal((await leer('cierre?inventado=1', { cookie: uno })).status, 400);

// ---------- Mismos datos y permisos que la clave ----------
const bearer = { h: { authorization: `Bearer ${token}` } };
const sinHora = (t) => t.replace(/"generado":"[^"]+"/, '');
assert.deepEqual(Object.keys(CASOS).sort(), Object.keys(TODAS).sort());
for (const [r, caso] of Object.entries(CASOS).flatMap(([k, l]) => l.map((x) => [k, x]))) {
  const ruta = `${r}?${new URLSearchParams(caso)}`;
  const [a, b, c, h, j] = await Promise.all([leer(ruta, bearer), leer(ruta, { cookie: uno }), leer(ruta, { cookie: dos }), leer(`${ruta}&formato=html`, { cookie: uno }), leer(`${ruta}&formato=json`, { cookie: uno })]);
  assert.deepEqual([a.status, b.status, c.status, h.status, j.status], Array(5).fill(a.status), ruta);
  assert.ok(a.status === 200 || /buscar=sucursal$/.test(ruta), `${ruta}: ${a.status}`); // un nombre ambiguo devuelve las opciones
  assert.equal(sinHora(b.texto), sinHora(a.texto), ruta);
  assert.equal(sinHora(c.texto), sinHora(a.texto), ruta);
  assert.deepEqual(JSON.parse(j.texto).datos, JSON.parse(a.texto).datos);
  assert.match(h.h.get('content-type'), /^text\/html/);
  assert.doesNotMatch(h.texto, /<script|\[object Object\]|undefined|NaN/, ruta);
  // La página trae todos los textos y números del JSON.
  const plano = h.texto.replace(/<[^>]+>/g, '\n').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  const num = new Intl.NumberFormat('es-PY', { maximumFractionDigits: 2, useGrouping: 'always' });
  (function ver(v) {
    if (v === null) return;
    if (typeof v === 'object') return Object.values(v).forEach(ver);
    if (typeof v === 'boolean') return;
    assert.ok(plano.includes(String(v)) || (typeof v === 'number' && plano.includes(num.format(v))), `${ruta}: falta ${v} en la página`);
  })(JSON.parse(a.texto).datos);
}
// Un administrador vinculado también queda en solo lectura.
const deAdmin = await vinculada({ con: 'usuario', ci: '100100', pin: '1111' });
assert.equal((await leer('registro', { cookie: deAdmin })).status, 401);
assert.equal(sinHora((await leer('filtros', { cookie: deAdmin })).texto), sinHora((await leer('filtros', bearer)).texto));
// Un error se explica en la misma página, sin ejecutar lo que venga en la dirección.
{
  const e = await leer(`cierre?mes=${encodeURIComponent('"><script>x</script>')}&formato=html`, { cookie: uno });
  assert.equal(e.status, 400);
  assert.doesNotMatch(e.texto, /<script/);
  const n = await leer(`${encodeURIComponent('<img>')}?formato=html`, { cookie: uno });
  assert.equal(n.status, 404); assert.doesNotMatch(n.texto, /<img/);
}

// ---------- Nada de escritura ni del resto del portal ----------
const antes = JSON.stringify([...globalThis.__blobsPrueba].filter(([k]) => !/^consulta-(vinculo-uso|uso|registro)|^intentos/.test(k)));
for (const metodo of ['POST', 'PUT', 'PATCH', 'DELETE']) for (const r of ['reglas', 'dashboard', 'cierre']) {
  const s = await llamar(consulta, metodo, `/api/consulta/${r}`, { cookie: deAdmin, params: { recurso: r }, body: '{}' });
  assert.ok([401, 405].includes(s.status), `${metodo} ${r}: ${s.status}`);
}
for (const f of nombresFn.filter((x) => !['consulta', 'vincular', 'login', 'logout', 'solicitud'].includes(x) && /requireUser/.test(fs.readFileSync(`netlify/functions/${x}.mjs`, 'utf8')))) {
  for (const metodo of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) {
    const s = await llamar(await fn(f), metodo, `/api/${f}`, { cookie: deAdmin, body: metodo === 'GET' ? undefined : '{}' });
    assert.ok(s.status >= 400 && s.status < 500, `${metodo} ${f}: ${s.status}`);
  }
}
assert.equal(JSON.stringify([...globalThis.__blobsPrueba].filter(([k]) => !/^consulta-(vinculo-uso|uso|registro)|^intentos/.test(k))), antes, 'no se guardó nada');
// Una clave mala en el encabezado no cae en la cookie.
assert.equal((await leer('dashboard', { cookie: uno, h: { authorization: 'Bearer mala' } })).status, 401);
// La sesión del portal de un rol sin permiso no se saltea con la vinculación.
assert.equal((await leer('dashboard', { cookie: `${cookieDe('200200')}; ${uno}` })).status, 403);

// ---------- Aislamiento y revocación ----------
const estado = async (cookie) => (await leer('dashboard', { cookie })).status;
const cruzada = `${uno.split('.')[0]}.${dos.split('.')[1]}`;
assert.equal(await estado(cruzada), 401);
const lista = async () => JSON.parse((await llamar(claves, 'GET', '/api/consulta-claves', { cookie: admin })).texto).vinculaciones;
const accion = (body, cookie = admin) => llamar(claves, 'POST', '/api/consulta-claves', { cookie, body: JSON.stringify(body) });
{
  const l = await lista();
  assert.deepEqual(l.map((x) => [x.con, x.estado]).sort(), [['clave', 'activa'], ['usuario', 'activa'], ['usuario', 'activa']]);
  assert.doesNotMatch(JSON.stringify(l), /hash|400400|marca/);
  const id = dos.split('=')[1].split('.')[0];
  for (const c of [cookieDe('400400'), uno, dos, '']) assert.ok([401, 403].includes((await accion({ accion: 'desvincular', id }, c)).status));
  assert.equal(await estado(dos), 200);
  assert.equal((await accion({ accion: 'desvincular', id })).status, 200);
  assert.deepEqual([await estado(dos), await estado(uno), await estado(deAdmin)], [401, 200, 200]);
  assert.equal((await accion({ accion: 'desvincular', id: '../users' })).status, 404);
}
// Desvincular desde el propio navegador: la cookie vieja, aunque se copie, deja de servir.
{
  const r = await enviar({ con: 'salir' }, { cookie: deAdmin });
  assert.match(r.puesta, /^__Host-fza_consulta=; .*Max-Age=0$/);
  assert.equal(await estado(deAdmin), 401);
}
// Vincular de nuevo el mismo navegador corta la vinculación anterior.
const tres = await vinculada({ con: 'clave', clave: token }, { cookie: uno });
assert.deepEqual([await estado(uno), await estado(tres)], [401, 200]);
// Revocar la clave corta todo lo que se vinculó con ella, y nada más.
const otra = await crearCredencial({ nombre: 'Asistente Dos', dias: 30, por: 'Admin' });
const cuatro = await vinculada({ con: 'clave', clave: otra.token });
await revocarCredencial(credencial.id, 'Admin');
assert.deepEqual([await estado(tres), await estado(cuatro)], [401, 200]);
assert.equal((await enviar({ con: 'clave', clave: token })).status, 401);
// Con usuario: cambiar el PIN, el rol o desactivarlo corta en el acto.
for (const cambio of [{ pin: '7777' }, { rol: 'comercial' }, { activo: false }]) {
  const { hash, salt } = await hashPin('4444');
  await setJSON('users', (await getJSON('users')).map((u) => (u.ci === '400400' ? { ...u, rol: 'lectura', activo: true, pinHash: hash, pinSalt: salt } : u)));
  const c = await vinculada({ con: 'usuario', ci: '400400', pin: '4444' });
  assert.equal(await estado(c), 200);
  const r = await llamar(users, 'PATCH', '/api/users/400400', { cookie: admin, params: { ci: '400400' }, body: JSON.stringify(cambio) });
  assert.equal(r.status, 200, r.texto);
  assert.equal(await estado(c), 401, JSON.stringify(cambio));
}

// ---------- Vencimiento y renovación ----------
const inicio = ahora;
{
  const { token: t } = await crearCredencial({ nombre: 'Larga', dias: 200, por: 'Admin' });
  const usada = await vinculada({ con: 'clave', clave: t }), quieta = await vinculada({ con: 'clave', clave: t });
  const { hash, salt } = await hashPin('4444');
  await setJSON('users', (await getJSON('users')).map((u) => (u.ci === '400400' ? { ...u, rol: 'lectura', activo: true, pinHash: hash, pinSalt: salt } : u)));
  const deUsuario = await vinculada({ con: 'usuario', ci: '400400', pin: '4444' });
  ahora = inicio + 31 * DIA; assert.equal(await estado(cuatro), 401, 'la clave de 30 días venció');
  ahora = inicio + 59 * DIA; assert.deepEqual([await estado(usada), await estado(deUsuario)], [200, 200]);
  ahora = inicio + 61 * DIA; assert.deepEqual([await estado(usada), await estado(quieta)], [200, 401], 'usarla la renueva; sin uso, vence');
  ahora = inicio + 89 * DIA; assert.equal(await estado(deUsuario), 200);
  ahora = inicio + 91 * DIA; assert.deepEqual([await estado(usada), await estado(deUsuario)], [200, 401], 'con usuario, 90 días como máximo');
  ahora = inicio + 150 * DIA; assert.equal(await estado(usada), 200);
  ahora = inicio + 199 * DIA; assert.equal(await estado(usada), 200);
  ahora = inicio + 201 * DIA; assert.equal(await estado(usada), 401, 'nunca pasa el vencimiento de la clave');
}
// Renovar la clave deja 24 horas para volver a vincular.
{
  const a = await crearCredencial({ nombre: 'Renovable', dias: 90, por: 'Admin' });
  const c = await vinculada({ con: 'clave', clave: a.token });
  await renovarCredencial(a.credencial.id, { por: 'Admin' });
  assert.equal(await estado(c), 200);
  ahora += 25 * 3600e3;
  assert.equal(await estado(c), 401);
}
// La limpieza borra lo que venció hace más de una semana y deja lo que sirve.
{
  const a = await crearCredencial({ nombre: 'Vigente', dias: 90, por: 'Admin' });
  const c = await vinculada({ con: 'clave', clave: a.token });
  ahora += 8 * DIA;
  assert.ok(await limpiarVinculos() >= 5);
  assert.equal(await estado(c), 200);
  const quedan = [...globalThis.__blobsPrueba.keys()].filter((k) => k.startsWith('consulta-vinculo'));
  for (const k of quedan) assert.ok(await getJSON(`consulta-vinculo/${k.split('/')[1]}`), k);
}

// ---------- Ni la clave, ni el PIN, ni la cookie quedan guardados o escritos en ningún lado ----------
const guardado = JSON.stringify([...globalThis.__blobsPrueba]);
for (const s of [secreto, secretoUno, tres.split('.')[1], cuatro.split('.')[1]]) assert.ok(!guardado.includes(s) && !registros.join('\n').includes(s));
assert.ok([...globalThis.__blobsPrueba].some(([k, v]) => k.startsWith('consulta-registro/') && v.includes('Vinculó un navegador')));

console.log('vincular: todas las pruebas pasaron');
