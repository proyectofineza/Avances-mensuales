// Auditoría de accesos: qué se anota de cada clave y navegador, permiso de auditoría (Kipi), diferencia entre falta de
// actividad y rechazo, comprobaciones omitidas, contrato OpenAPI y ausencia de secretos. Todo en memoria, datos inventados.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { getJSON, imp, sembrar, setJSON } from './mundo-ficticio.mjs';

const Base = Object.getPrototypeOf(Date);
let ahora = Date.now();
globalThis.Date = class extends Base { constructor(...a) { super(...(a.length ? a : [ahora])); } static now() { return ahora; } };
const py = (dia, hora) => Base.parse(`2026-12-${dia}T${hora}:00-03:00`);
const MIN = 60e3, DIA = 864e5;
ahora = py(23, '09:30');

await sembrar(40);
const { hashPin } = await imp('netlify/lib/auth.mjs');
const { cookieDe } = await imp('tests/sesion.mjs');
const { crearCredencial, renovarCredencial, revocarCredencial } = await imp('netlify/lib/credenciales.mjs');
const { limpiarAuditoria, omitidas } = await imp('netlify/lib/auditoria.mjs');
const fn = async (f) => (await import(`../netlify/functions/${f}.mjs`)).default;
const [vincular, consulta, claves, auditoria] = await Promise.all(['vincular', 'consulta', 'consulta-claves', 'auditoria'].map(fn));
await setJSON('users', await Promise.all([['100100', 'admin', '1111'], ['200200', 'comercial', '2222'], ['400400', 'lectura', '4444']].map(async ([ci, rol, pin]) => { const { hash, salt } = await hashPin(pin); return { ci, nombre: `Persona ${rol}`, rol, activo: true, pinHash: hash, pinSalt: salt }; })));
const admin = () => cookieDe('100100'); // de cada momento: la sesión dura 12 horas

const consola = [], salidas = [];
for (const k of ['log', 'warn', 'error', 'info']) { const o = console[k]; console[k] = (...a) => { consola.push(a.map(String).join(' ')); o(...a); }; }
const llamar = async (f, metodo, dir, { cookie = '', token, h = {}, body, params = {} } = {}) => {
  const r = await f(new Request(`https://avance.ejemplo.test${dir}`, { method: metodo, headers: { ...(cookie ? { cookie } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), ...h }, body }), { params });
  const texto = await r.text(); let data = null; try { data = JSON.parse(texto); } catch { /* página */ }
  return { status: r.status, texto, data, cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
};
const FORM = { 'content-type': 'application/x-www-form-urlencoded', 'sec-fetch-site': 'same-origin' };
const enviar = (f, dir, campos, o = {}) => llamar(f, 'POST', dir, { ...o, h: FORM, body: new URLSearchParams(campos).toString() });
const leer = (ruta, o) => llamar(consulta, 'GET', `/api/consulta/${ruta}`, { ...o, params: { recurso: ruta.split('?')[0] } });
const accion = (body, cookie = admin()) => llamar(claves, 'POST', '/api/consulta-claves', { cookie, body: JSON.stringify(body) });

// ---------- Contrato ----------
const doc = JSON.parse(fs.readFileSync('docs/auditoria-directorio.openapi.json', 'utf8'));
function validar(v, s, donde = '$') {
  if (s.$ref) return validar(v, doc.components.schemas[s.$ref.split('/').at(-1)], donde);
  if (s.oneOf) return v === null ? undefined : validar(v, s.oneOf[0], donde);
  const tipo = v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v;
  assert.ok([s.type].flat().includes(tipo), `${donde}: ${tipo} en vez de ${s.type}`);
  if (s.enum) assert.ok(s.enum.includes(v), `${donde}: ${v}`);
  if (s.format === 'date-time' && v) assert.match(v, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d-03:00$/, donde);
  if (tipo === 'array') { assert.ok(v.length <= (s.maxItems ?? Infinity)); v.forEach((x, i) => validar(x, s.items, `${donde}[${i}]`)); }
  if (tipo === 'object') {
    for (const k of s.required) assert.ok(k in v, `${donde}: falta ${k}`);
    for (const k of Object.keys(v)) { assert.ok(s.properties[k], `${donde}: sobra ${k}`); validar(v[k], s.properties[k], `${donde}.${k}`); }
  }
}
assert.deepEqual(Object.keys(doc.paths), ['/api/auditoria/directorio']);
assert.doesNotMatch(fs.readFileSync('docs/consulta-ejecutiva.openapi.json', 'utf8'), /auditoria/, 'el esquema del Directorio no la muestra');

// ---------- Alta: solo un administrador da el permiso ----------
const dir = await crearCredencial({ nombre: 'Directorio', dias: 30, por: 'Admin' });
const ajena = await crearCredencial({ nombre: 'Otra', dias: 90, por: 'Admin' });
const pedido = { accion: 'crear-auditoria', nombre: 'Kipi', dias: 180, objetivo: dir.credencial.id };
for (const c of [cookieDe('200200'), cookieDe('400400'), '']) assert.ok([401, 403].includes((await accion(pedido, c)).status));
for (const objetivo of ['', '../users', 'f'.repeat(16)]) assert.equal((await accion({ ...pedido, objetivo })).status, 404);
const alta = await accion(pedido);
assert.equal(alta.status, 200, alta.texto);
const kipi = alta.data.token;
assert.equal((await accion({ ...pedido, objetivo: alta.data.credencial.id })).status, 400, 'no se sigue a otra clave de auditoría');
const RUTA = '/api/auditoria/directorio';
const ver = async (o = { token: kipi }) => { const r = await llamar(auditoria, 'GET', RUTA, o); assert.equal(r.status, 200, r.texto); salidas.push(r.texto); validar(r.data, doc.components.schemas.Estado); return r.data; };
const estado = async () => { const d = await ver(); return [d.diagnostico.estado, d.diagnostico.alerta, d.comprobaciones.omitidas_consecutivas]; };

// ---------- Permisos ----------
for (const o of [{}, { token: 'mala' }, { cookie: admin() }, { cookie: cookieDe('400400') }, { cookie: `__Host-fza_auditoria=${'a'.repeat(24)}.${'b'.repeat(43)}` }]) assert.equal((await llamar(auditoria, 'GET', RUTA, o)).status, 401);
for (const t of [dir.token, ajena.token]) assert.equal((await llamar(auditoria, 'GET', RUTA, { token: t })).status, 403);
for (const r of ['dashboard', 'cierre', 'tickets', 'exportar', 'ver', 'catalogo', '']) assert.equal((await leer(r, { token: kipi })).status, 403, r);
assert.equal((await enviar(vincular, '/vincular', { con: 'clave', clave: kipi })).status, 403);
assert.equal((await enviar(auditoria, '/auditoria', { con: 'clave', clave: dir.token })).status, 403);
for (const m of ['POST', 'PUT', 'PATCH', 'DELETE']) assert.equal((await llamar(auditoria, m, RUTA, { token: kipi, body: '{}' })).status, 405);
// Probar la clave del Directorio donde no corresponde no cuenta como falla suya, ni como comprobación.
{
  const d = await ver();
  assert.deepEqual([d.diagnostico.estado, d.ultimo_rechazo, d.ultima_exitosa, d.comprobaciones.ultimo_contacto], ['sin_actividad', null, null, null]);
  assert.ok(d.errores_recientes.every((e) => e.motivo === 'sin_permiso'));
}

// ---------- Sin actividad no es rechazo ----------
ahora = py(23, '10:59'); assert.deepEqual(await estado(), ['sin_actividad', false, 0]);
ahora = py(23, '11:30'); assert.deepEqual(await estado(), ['sin_actividad', false, 1]);
// Una clave mal escrita o un navegador sin cookie no se atribuyen a nadie.
const errada = `${dir.token.slice(0, -2)}${dir.token.endsWith('AA') ? 'BB' : 'AA'}`;
assert.equal((await leer('dashboard', { token: errada })).status, 401);
assert.equal((await leer('dashboard', {})).status, 401);
assert.equal((await ver()).ultimo_rechazo, null);

// ---------- Acceso exitoso con la clave ----------
assert.equal((await leer('cierre?mes=2026-11', { token: dir.token })).status, 200);
{
  const d = await ver();
  assert.deepEqual([d.diagnostico.estado, d.clave.nombre, d.clave.estado, d.clave.id], ['en_orden', 'Directorio', 'activa', dir.credencial.id]);
  assert.deepEqual(d.ultima_exitosa, { fecha: '2026-12-23T11:30:00-03:00', http: 200, recurso: 'cierre', via: 'clave', vinculacion: null });
}
// Entró, pero la consulta estaba mal: es un error de consulta, no un rechazo. No se guarda lo que se escribió.
ahora += MIN;
assert.equal((await leer('cierre?mes=pregunta-secreta', { token: dir.token })).status, 400);
assert.equal((await leer('pregunta-secreta', { token: dir.token })).status, 404);
{
  const d = await ver();
  assert.deepEqual([d.diagnostico.estado, d.ultimo_rechazo], ['en_orden', null]);
  assert.deepEqual(d.errores_recientes.filter((e) => !e.motivo).map((e) => [e.tipo, e.http, e.recurso]).sort(), [['error_consulta', 400, 'cierre'], ['error_consulta', 404, 'desconocida']]);
}
// La actividad de otra clave no aparece.
ahora += MIN;
await leer('dashboard', { token: ajena.token });
assert.equal((await ver()).ultima_exitosa.recurso, 'cierre');

// ---------- Navegador vinculado: cuenta en su clave ----------
const dot = (await enviar(vincular, '/vincular', { con: 'clave', clave: dir.token })).cookie;
ahora = py(23, '12:05');
for (const f of ['', '&formato=html', '&formato=json']) assert.equal((await leer(`dashboard?${f}`, { cookie: dot })).status, 200);
{
  const d = await ver();
  assert.deepEqual([d.ultima_exitosa.recurso, d.ultima_exitosa.via, d.ultima_exitosa.fecha], ['dashboard', 'navegador', '2026-12-23T12:05:00-03:00']);
  assert.deepEqual(d.vinculaciones.map((v) => [v.id, v.estado]), [[d.ultima_exitosa.vinculacion, 'activa']]);
}

// ---------- Comprobaciones omitidas ----------
ahora = py(23, '13:59'); assert.deepEqual(await estado(), ['en_orden', false, 0]);
ahora = py(23, '14:01'); assert.deepEqual(await estado(), ['en_orden', false, 1]);
ahora = py(23, '15:00'); assert.deepEqual(await estado(), ['sin_comprobaciones', true, 2]);
assert.equal((await leer('dashboard', { cookie: dot })).status, 200);
assert.deepEqual(await estado(), ['en_orden', false, 0], 'se recupera sola');
// De noche no se espera nada: de 22:00 a 08:00 no suma.
ahora = py(23, '22:10'); await leer('dashboard', { cookie: dot });
ahora = py(24, '08:59'); assert.deepEqual(await estado(), ['en_orden', false, 0]);
ahora = py(24, '09:00'); assert.equal((await ver()).comprobaciones.omitidas_consecutivas, 1);
ahora = py(24, '10:00'); assert.deepEqual(await estado(), ['sin_comprobaciones', true, 2]);
assert.equal(omitidas(py(23, '22:10'), py(24, '23:59')), 15, 'un día entero son 15 horas de control');

// ---------- Rechazos atribuibles ----------
// Renovar: el seguimiento pasa a la clave nueva, y el navegador que quedó con la vieja se detecta.
await leer('dashboard', { cookie: dot });
const nueva = await renovarCredencial(dir.credencial.id, { dias: 30, por: 'Admin' });
{ const d = await ver(); assert.deepEqual([d.clave.id, d.clave.renovaciones, d.clave.estado, d.diagnostico.estado], [nueva.credencial.id, 1, 'activa', 'en_orden']); }
ahora += 25 * 60 * MIN;
// Dot empieza por /vincular: el rechazo se anota aunque no abra ninguna consulta.
assert.match((await llamar(vincular, 'GET', '/vincular', { cookie: dot })).texto, /Vincular este navegador/);
{
  const d = await ver();
  assert.deepEqual([d.diagnostico.estado, d.diagnostico.alerta, d.ultimo_rechazo.motivo, d.ultimo_rechazo.http, d.ultimo_rechazo.via], ['acceso_rechazado', true, 'clave_vencida', 401, 'navegador']);
  assert.equal(d.clave.estado, 'activa');
}
assert.equal((await leer('dashboard', { token: dir.token })).status, 401);
ahora += MIN;
const dot2 = (await enviar(vincular, '/vincular', { con: 'clave', clave: nueva.token })).cookie;
assert.equal((await leer('dashboard', { cookie: dot2 })).status, 200);
assert.equal((await ver()).diagnostico.estado, 'en_orden');
// Desvincular el navegador.
ahora += MIN;
const id2 = (await ver()).ultima_exitosa.vinculacion;
assert.equal((await accion({ accion: 'desvincular', id: id2 })).status, 200);
assert.equal((await ver()).diagnostico.estado, 'en_orden', 'desvincular solo no es un rechazo');
assert.equal((await leer('dashboard', { cookie: dot2 })).status, 401);
assert.equal((await ver()).ultimo_rechazo.motivo, 'vinculacion_revocada');
// Revocar la clave: primero no vigente; con un intento, rechazo confirmado.
ahora += MIN;
assert.equal((await leer('dashboard', { token: nueva.token })).status, 200);
ahora += MIN;
await revocarCredencial(nueva.credencial.id, 'Admin');
{ const d = await ver(); assert.deepEqual([d.diagnostico.estado, d.diagnostico.alerta, d.clave.estado], ['clave_no_vigente', true, 'revocada']); assert.ok(d.clave.revocada); }
assert.equal((await leer('dashboard', { token: nueva.token })).status, 401);
assert.deepEqual([(await ver()).diagnostico.estado, (await ver()).ultimo_rechazo.motivo], ['acceso_rechazado', 'clave_revocada']);
assert.equal((await enviar(vincular, '/vincular', { con: 'clave', clave: nueva.token })).status, 401);

// ---------- Vinculado con cédula y PIN: se anota en su propia vinculación ----------
const conPin = (await enviar(vincular, '/vincular', { con: 'usuario', ci: '400400', pin: '4444' })).cookie;
await leer('resumen', { cookie: conPin });
const lista = async () => (await llamar(claves, 'GET', '/api/consulta-claves', { cookie: admin() })).data;
{
  const l = await lista(), v = l.vinculaciones.find((x) => x.con === 'usuario');
  assert.equal(v.actividad.ultima_exitosa.recurso, 'resumen');
  const de = (n) => l.claves.filter((c) => c.nombre === n);
  assert.deepEqual(de('Directorio').map((c) => c.actividad.ultimo_rechazo.motivo).sort(), ['clave_revocada', 'clave_vencida']);
  assert.equal(de('Otra')[0].actividad.ultimo_rechazo, null);
  assert.equal(de('Kipi')[0].permiso, 'auditoria');
  salidas.push(JSON.stringify(l));
}
for (const c of [cookieDe('200200'), cookieDe('400400'), conPin, '']) assert.ok([401, 403].includes((await llamar(claves, 'GET', '/api/consulta-claves', { cookie: c })).status), 'la vista es solo del administrador');
// Las personas con su sesión del portal no entran en esta auditoría.
const antes = [...globalThis.__blobsPrueba.keys()].filter((k) => k.startsWith('consulta-auditoria/')).length;
await leer('dashboard', { cookie: admin() });
assert.equal([...globalThis.__blobsPrueba.keys()].filter((k) => k.startsWith('consulta-auditoria/')).length, antes);

// ---------- Kipi con su navegador: /auditoria ----------
assert.match((await llamar(auditoria, 'GET', '/auditoria')).texto, /Clave de auditoría/);
const nav = (await enviar(auditoria, '/auditoria', { con: 'clave', clave: kipi })).cookie;
assert.match(nav, /^__Host-fza_auditoria=/);
{
  const p = await llamar(auditoria, 'GET', '/auditoria?utm_source=chatgpt.com', { cookie: nav });
  assert.equal(p.status, 200); assert.match(p.texto, /acceso_rechazado/); assert.doesNotMatch(p.texto, /<script|undefined|\[object/);
  salidas.push(p.texto);
  assert.equal((await ver({ cookie: nav })).clave.nombre, 'Directorio');
  assert.equal((await llamar(auditoria, 'GET', `${RUTA}?formato=html`, { cookie: nav })).status, 200);
  // Ni esa cookie, ni pasada a la otra, abre las ventas; y la de consulta no abre la auditoría.
  for (const c of [nav, nav.replace('auditoria', 'consulta')]) assert.equal((await leer('dashboard', { cookie: c })).status, 401);
  assert.equal((await llamar(auditoria, 'GET', RUTA, { cookie: conPin.replace('consulta', 'auditoria') })).status, 401);
  // Las dos conviven en un navegador.
  assert.equal((await leer('dashboard', { cookie: `${nav}; ${conPin}` })).status, 200);
}
// Renovar la clave de auditoría conserva el permiso limitado y lo que sigue.
const k2 = (await accion({ accion: 'renovar', id: alta.data.credencial.id })).data;
assert.equal((await ver({ token: k2.token })).clave.nombre, 'Directorio');
assert.equal((await leer('dashboard', { token: k2.token })).status, 403);
await enviar(auditoria, '/auditoria', { con: 'salir' }, { cookie: nav });
assert.equal((await llamar(auditoria, 'GET', RUTA, { cookie: nav })).status, 401);
await revocarCredencial(k2.credencial.id, 'Admin');
assert.equal((await llamar(auditoria, 'GET', RUTA, { token: k2.token })).status, 401);

// ---------- Sin secretos en datos, respuestas ni consola ----------
const secretos = [...[dir, nueva, ajena, k2].map((x) => x.token.split('_').slice(2).join('_')), kipi.split('_').slice(2).join('_'), ...[dot, dot2, conPin, nav].map((c) => c.split('.')[1]), 'pregunta-secreta', '4444"'];
const guardado = JSON.stringify([...globalThis.__blobsPrueba].filter(([k]) => k.startsWith('consulta-'))), todo = [guardado, ...salidas, ...consola].join('\n');
for (const s of secretos) assert.ok(!todo.includes(s), 'aparece un secreto o lo que se escribió');
assert.doesNotMatch(salidas.join('\n'), /"hash"|[a-f0-9]{64}|400400/);

// ---------- Limpieza ----------
ahora += 91 * DIA;
assert.ok(await limpiarAuditoria() > 0);
const quedan = [...globalThis.__blobsPrueba.keys()].filter((k) => k.startsWith('consulta-auditoria/'));
assert.ok(quedan.length && quedan.every((k) => k.endsWith('/ok')));

console.log('auditoría: todas las pruebas pasaron');
