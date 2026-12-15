// Pruebas de los tickets de sucursales: reglas (public/js/tickets.js) y la API completa con Blobs en memoria.
// node tests/tickets.test.mjs
import assert from 'node:assert/strict';
import { register } from 'node:module';

register(new URL('./pantallas/hooks.mjs', import.meta.url));
process.env.SESSION_SECRET = 'prueba-tickets-'.repeat(4);
delete process.env.TEAMS_WEBHOOK_URL;

const T = await import('../public/js/tickets.js');

// ---------- Reglas ----------
{
  const c = T.normalizarConfig({});
  assert.deepEqual(c.areas.map((a) => a.id), ['sistemas', 'mantenimiento', 'seguridad', 'auditoria', 'otros']);
  assert.deepEqual(c.plazos, { urgente: 24, media: 72, baja: 168 });
  // Ids únicos, nombre obligatorio, plazos fuera de rango vuelven al inicial, el id se conserva al renombrar.
  const c2 = T.normalizarConfig({ areas: [{ id: 'sistemas', nombre: 'Informática' }, { nombre: 'Compras' }, { nombre: 'Compras' }, { nombre: '  ' }], plazos: { urgente: 4, media: 0, baja: 9999 } });
  assert.deepEqual(c2.areas.map((a) => [a.id, a.nombre]), [['sistemas', 'Informática'], ['compras', 'Compras'], ['compras-2', 'Compras']]);
  assert.deepEqual(c2.plazos, { urgente: 4, media: 72, baja: 168 });
  assert.equal(T.idDeNombre('Auditoría y Stock'), 'auditoria-y-stock');

  const cfg = T.normalizarConfig({});
  assert.match(T.validarNuevo({}, cfg).error, /área/);
  assert.match(T.validarNuevo({ area: 'sistemas', titulo: 'pc' }, cfg).error, /pocas palabras/);
  assert.match(T.validarNuevo({ area: 'sistemas', titulo: 'PC no prende', prioridad: 'media' }, cfg).error, /nombre/);
  const ok = T.validarNuevo({ area: 'sistemas', titulo: '  PC   no prende ', prioridad: 'urgente', reporta: 'Ana', descripcion: 'a\r\n\n\n\nb' }, cfg).datos;
  assert.deepEqual(ok, { area: 'sistemas', titulo: 'PC no prende', descripcion: 'a\n\nb', prioridad: 'urgente', reporta: 'Ana', contacto: '' });
  assert.match(T.nuevoNumero('2026-12-15T10:00:00.000Z', 'ab-c9xyz'), /^T-261215-ABC9$/);

  const ahora = Date.parse('2026-12-15T12:00:00Z');
  const t = (o) => ({ id: Math.random().toString(36).slice(2), sucursal: 'A', area: 'sistemas', prioridad: 'media', estado: 'abierto', creado: '2026-12-15T10:00:00Z', historial: [], ...o });
  assert.equal(T.estaVencido(t({ prioridad: 'urgente', creado: '2026-12-14T11:00:00Z' }), cfg.plazos, ahora), true);  // 25 h > 24 h
  assert.equal(T.estaVencido(t({ prioridad: 'urgente', creado: '2026-12-14T13:00:00Z' }), cfg.plazos, ahora), false);
  assert.equal(T.estaVencido(t({ prioridad: 'urgente', creado: '2026-12-01T00:00:00Z', estado: 'resuelto' }), cfg.plazos, ahora), false);
  assert.equal(T.duracion(90 * 60e3), '1 h');
  assert.equal(T.duracion(26 * 3600e3), '1 d 2 h');
  assert.equal(T.puedeReabrir({ estado: 'resuelto', cerrado: '2026-12-10T00:00:00Z' }, ahora), true);
  assert.equal(T.puedeReabrir({ estado: 'resuelto', cerrado: '2026-12-01T00:00:00Z' }, ahora), false);
  assert.equal(T.puedeReabrir({ estado: 'cancelado', cerrado: '2026-12-14T00:00:00Z' }, ahora), false);

  const lista = [
    t({ sucursal: 'A', prioridad: 'baja' }),
    t({ sucursal: 'B', prioridad: 'urgente', creado: '2026-12-13T00:00:00Z' }), // vencido
    t({ sucursal: 'B', area: 'mantenimiento', estado: 'en_curso', asignado: { ci: '1', nombre: 'X' } }),
    t({ sucursal: 'C', estado: 'resuelto', creado: '2026-12-10T00:00:00Z', cerrado: '2026-12-11T00:00:00Z' }),
    t({ sucursal: 'D', area: 'borrada' }),
  ];
  const r = T.resumenTickets(lista, cfg, ahora);
  assert.equal(r.abiertos, 4);
  assert.equal(r.vencidos, 1);
  assert.equal(r.urgentes, 1);
  assert.equal(r.sinTomar, 3);
  assert.equal(r.resueltos30, 1);
  assert.equal(r.promedioResolucion, 864e5);
  assert.deepEqual(r.porSucursal.map((s) => [s.sucursal, s.abiertos, s.vencidos]), [['B', 2, 1], ['A', 1, 0], ['D', 1, 0]]);
  assert.equal(r.porArea.find((a) => a.id === 'sistemas').abiertos, 2);
  assert.equal(r.porArea.at(-1).nombre, 'Área eliminada'); // los de un área borrada no se pierden
  const orden = T.ordenarTickets(lista, cfg.plazos, ahora).map((x) => `${x.sucursal}-${x.prioridad}-${x.estado}`);
  assert.equal(orden[0], 'B-urgente-abierto'); // vencido primero
  assert.equal(orden.at(-1), 'C-media-resuelto'); // cerrados al final
  assert.equal(T.puedeVer({ rol: 'comercial', areas: ['sistemas'] }, { area: 'sistemas' }), true);
  assert.equal(T.puedeVer({ rol: 'comercial', areas: ['sistemas'] }, { area: 'seguridad' }), false);
  assert.equal(T.puedeVer({ rol: 'comercial', areas: ['*'] }, { area: 'seguridad' }), true);
  assert.equal(T.puedeVer({ rol: 'admin' }, { area: 'seguridad' }), true);
}

// ---------- API ----------
const { setJSON, getJSON } = await import('../netlify/lib/store.mjs');
const { hashPin, crearToken, createSessionCookie } = await import('../netlify/lib/auth.mjs');
const api = (await import('../netlify/functions/tickets.mjs')).default;
const usersApi = (await import('../netlify/functions/users.mjs')).default;

const usuario = async (ci, nombre, rol, extra = {}) => ({ ci, nombre, rol, activo: true, ...(await hashPin('1111').then(({ hash, salt }) => ({ pinHash: hash, pinSalt: salt }))), ...extra });
await setJSON('users', [
  await usuario('100', 'Admin', 'admin'),
  await usuario('200', 'Sistemas Uno', 'comercial', { areas: ['sistemas'] }),
  await usuario('300', 'Mante Uno', 'comercial', { areas: ['mantenimiento'] }),
  await usuario('400', 'Gerente', 'comercial', { areas: ['*'] }),
  await usuario('500', 'Sin Areas', 'comercial'),
]);
for (const suc of ['LUQUE 1', 'CAPIATA 2']) {
  await setJSON(`suc-acceso/${encodeURIComponent(suc)}`, { sucursal: suc, activo: true, pinVer: 1, equipos: [{ id: 'eq1' }] });
}
const cookieSuc = (suc) => `pav_equipo=${crearToken('equipo', { suc, id: 'eq1' }, 1)}; pav_suc=${crearToken('suc', { suc, id: 'eq1', pv: 1 }, 1)}`;
const cookieUser = (ci) => createSessionCookie(ci).split(';')[0];

async function llamar(fn, metodo, ruta, { cookie = '', body } = {}) {
  const url = new URL(`http://localhost/api/${ruta}`);
  const req = new Request(url, { method: metodo, headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const res = await fn(req, { params: { accion: url.pathname.split('/')[3], ci: url.pathname.split('/')[3] } });
  const tipo = res.headers.get('content-type') || '';
  return { status: res.status, data: tipo.includes('json') ? await res.json() : await res.arrayBuffer(), tipo };
}
const suc = (metodo, ruta, body, s = 'LUQUE 1') => llamar(api, metodo, `tickets/${ruta}`, { cookie: cookieSuc(s), body });
const int = (ci, metodo, ruta, body) => llamar(api, metodo, `tickets/${ruta}`, { cookie: cookieUser(ci), body });

// PNG de 1×1 para la foto.
const FOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

let r = await suc('GET', 'sucursal');
assert.equal(r.status, 200);
assert.equal(r.data.sucursal, 'LUQUE 1');
assert.equal(r.data.tickets.length, 0);
assert.equal(r.data.config.areas.length, 5);

assert.equal((await llamar(api, 'GET', 'tickets/sucursal')).status, 401); // sin sesión
assert.equal((await suc('POST', 'nuevo', { titulo: 'Algo' })).status, 400);
assert.equal((await suc('POST', 'nuevo', { area: 'sistemas', titulo: 'PC no prende', prioridad: 'urgente', reporta: 'Ana', fotos: ['data:text/html;base64,PGI+'] })).status, 400);

r = await suc('POST', 'nuevo', { area: 'sistemas', titulo: 'PC de caja no prende', descripcion: 'Desde la mañana', prioridad: 'urgente', reporta: 'Ana', contacto: '0981 000', fotos: [FOTO] });
assert.equal(r.status, 201);
const t1 = r.data.ticket;
assert.match(t1.numero, /^T-\d{6}-[A-Z0-9]{4}$/);
assert.equal(t1.estado, 'abierto');
assert.equal(t1.fotos.length, 1);
r = await suc('POST', 'nuevo', { area: 'mantenimiento', titulo: 'Heladera no enfría', prioridad: 'media', reporta: 'Ana' });
const t2 = r.data.ticket;
await suc('POST', 'nuevo', { area: 'seguridad', titulo: 'Alarma sin funcionar', prioridad: 'urgente', reporta: 'Beto' }, 'CAPIATA 2');

// Cada responsable ve lo de su área; el gerente y el admin, todo; sin áreas, nada.
r = await int('200', 'GET', 'lista');
assert.deepEqual(r.data.tickets.map((t) => t.titulo), ['PC de caja no prende']);
assert.equal(r.data.yo.veTodo, false);
r = await int('300', 'GET', 'lista');
assert.deepEqual(r.data.tickets.map((t) => t.titulo), ['Heladera no enfría']);
r = await int('400', 'GET', 'lista');
assert.equal(r.data.tickets.length, 3);
assert.equal(r.data.resumen.porSucursal[0].sucursal, 'LUQUE 1');
assert.equal(r.data.resumen.sinTomar, 3);
assert.equal((await int('100', 'GET', 'lista')).data.tickets.length, 3);
assert.equal((await int('500', 'GET', 'lista')).status, 403);
// Los responsables que se pueden asignar: admin (todas), gerente (todas) y los de cada área.
assert.deepEqual(r.data.responsables.map((u) => u.nombre), ['Admin', 'Gerente', 'Mante Uno', 'Sistemas Uno']);

// Sistemas no puede tocar el de Mantenimiento.
assert.equal((await int('200', 'POST', 'gestionar', { sucursal: 'LUQUE 1', id: t2.id, estado: 'en_curso' })).status, 404);
// Tomarlo: pasa a En curso y queda asignado.
r = await int('200', 'POST', 'gestionar', { sucursal: 'LUQUE 1', id: t1.id, estado: 'en_curso' });
assert.equal(r.status, 200);
assert.equal(r.data.ticket.estado, 'en_curso');
assert.deepEqual(r.data.ticket.asignado, { ci: '200', nombre: 'Sistemas Uno' });
// Sin cambios ni texto: error. Comentario solo: queda en el historial.
assert.equal((await int('200', 'POST', 'gestionar', { sucursal: 'LUQUE 1', id: t1.id, estado: 'en_curso' })).status, 400);
r = await int('200', 'POST', 'gestionar', { sucursal: 'LUQUE 1', id: t1.id, texto: 'Voy a las 15' });
assert.equal(r.data.ticket.historial.at(-1).tipo, 'comentario');
// Resolver pide contar qué se hizo.
assert.match((await int('200', 'POST', 'gestionar', { sucursal: 'LUQUE 1', id: t1.id, estado: 'resuelto' })).data.error, /qué se hizo/);
r = await int('200', 'POST', 'gestionar', { sucursal: 'LUQUE 1', id: t1.id, estado: 'resuelto', texto: 'Se cambió la fuente' });
assert.equal(r.data.ticket.estado, 'resuelto');
assert.ok(r.data.ticket.cerrado);

// La sucursal ve la respuesta y lo reabre.
r = await suc('GET', 'sucursal');
assert.equal(r.data.tickets.find((t) => t.id === t1.id).estado, 'resuelto');
assert.equal((await suc('POST', 'comentar', { id: t1.id, texto: 'Volvió a apagarse', reabrir: true })).status, 400); // falta el nombre
r = await suc('POST', 'comentar', { id: t1.id, texto: 'Volvió a apagarse', nombre: 'Ana', reabrir: true });
assert.equal(r.data.ticket.estado, 'abierto');
assert.equal(r.data.ticket.cerrado, null);
// Otra sucursal no puede comentar ni ver tickets ajenos.
assert.equal((await suc('POST', 'comentar', { id: t1.id, texto: 'hola', nombre: 'X' }, 'CAPIATA 2')).status, 404);

// Derivar a Mantenimiento: se va el responsable y Sistemas deja de verlo.
r = await int('400', 'POST', 'gestionar', { sucursal: 'LUQUE 1', id: t1.id, area: 'mantenimiento' });
assert.equal(r.data.ticket.area, 'mantenimiento');
assert.equal(r.data.ticket.asignado, null);
assert.equal((await int('200', 'GET', 'lista')).data.tickets.length, 0);
// Asignar a alguien en particular.
r = await int('400', 'POST', 'gestionar', { sucursal: 'LUQUE 1', id: t1.id, asignar: '300' });
assert.equal(r.data.ticket.asignado.nombre, 'Mante Uno');
assert.equal(r.data.ticket.historial.at(-1).tipo, 'asignado');

// Foto: la ve la sucursal dueña y quien puede ver el ticket; otra sucursal sin sesión interna, no.
const fotoQ = `tickets/foto?suc=${encodeURIComponent('LUQUE 1')}&id=${t1.id}&f=${t1.fotos[0].id}`;
r = await llamar(api, 'GET', fotoQ, { cookie: cookieSuc('LUQUE 1') });
assert.equal(r.status, 200);
assert.equal(r.tipo, 'image/png');
assert.equal((await llamar(api, 'GET', fotoQ, { cookie: cookieSuc('CAPIATA 2') })).status, 401);
assert.equal((await llamar(api, 'GET', fotoQ, { cookie: cookieUser('300') })).status, 200);
assert.equal((await llamar(api, 'GET', fotoQ, { cookie: cookieUser('200') })).status, 404); // ya no es de su área

// Configuración: solo el admin; renombrar mantiene el id (y los tickets siguen en su área).
assert.equal((await int('400', 'PUT', 'config', { areas: [] })).status, 403);
r = await int('100', 'PUT', 'config', { areas: [{ id: 'sistemas', nombre: 'Informática', activa: true }, { id: 'mantenimiento', nombre: 'Mantenimiento' }, { nombre: 'Compras', descripcion: 'Insumos' }], plazos: { urgente: 8 } });
assert.deepEqual(r.data.config.areas.map((a) => a.id), ['sistemas', 'mantenimiento', 'compras']);
assert.equal(r.data.config.plazos.urgente, 8);
assert.equal((await getJSON('tickets-config')).areas[0].nombre, 'Informática');
// La alarma quedó en un área que ya no existe: el gerente la sigue viendo, agrupada aparte.
r = await int('400', 'GET', 'lista');
assert.equal(r.data.resumen.porArea.at(-1).nombre, 'Área eliminada');
// Una sucursal no puede levantar tickets para un área que no existe o está desactivada.
assert.equal((await suc('POST', 'nuevo', { area: 'seguridad', titulo: 'Cámara rota', prioridad: 'media', reporta: 'Ana' })).status, 400);

// Usuarios: el admin asigna las áreas que atiende cada uno ('*' = todas).
const pu = (ci, body) => llamar(usersApi, 'PATCH', `users/${ci}`, { cookie: cookieUser('100'), body });
r = await pu('500', { areas: ['compras', 'inventada'] });
assert.equal(r.status, 200);
assert.deepEqual(r.data.user.areas, ['compras']);
r = await pu('500', { areas: ['compras', '*'] });
assert.deepEqual(r.data.user.areas, ['*']);
r = await pu('500', { areas: [] });
assert.deepEqual(r.data.user.areas, []);

console.log('tickets: todas las pruebas pasaron');
