// Pruebas de los tickets de sucursales: reglas (public/js/tickets.js) y la API completa con Blobs en memoria.
// node tests/tickets.test.mjs
import assert from 'node:assert/strict';
import { register } from 'node:module';

register(new URL('./pantallas/hooks.mjs', import.meta.url));
process.env.SESSION_SECRET = 'prueba-tickets-'.repeat(4);
delete process.env.TEAMS_WEBHOOK_URL;

const T = await import('../public/js/tickets.js');
const { hoyAsuncion } = await import('../public/js/calc.js');
const masDias = (fecha, n) => new Date(Date.parse(`${fecha}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

// ---------- Reglas ----------
{
  const c = T.normalizarConfig({});
  assert.deepEqual(c.areas.map((a) => `${a.id}:${a.prefijo}`), ['electricidad:ELE', 'plomeria:PLO', 'rrhh:RRHH', 'albanileria:ALB', 'herreria:HER', 'informatica:INF', 'auditoria:AUD', 'pos:POS', 'heladeras:HEL']);
  assert.match(c.areas.find((a) => a.id === 'rrhh').descripcion, /vacaciones/);
  // Configuración guardada antes de la versión 2: se agrega Herrería y RRHH pasa a vacaciones (una sola vez).
  const vieja = T.normalizarConfig({ areas: [{ id: 'rrhh', nombre: 'RRHH', descripcion: 'Solicitud de permiso (con 15 días de anticipación)' }, { id: 'informatica', nombre: 'Sistemas', descripcion: 'PC' }] });
  assert.deepEqual(vieja.areas.map((a) => a.id), ['rrhh', 'informatica', 'herreria']);
  assert.equal(vieja.areas[0].descripcion, 'Solicitud de vacaciones (con 15 días de anticipación)');
  assert.equal(vieja.version, T.CONFIG_VERSION);
  assert.deepEqual(T.normalizarConfig(vieja).areas.map((a) => a.id), ['rrhh', 'informatica', 'herreria']);
  // Si el admin ya guardó con la versión nueva y quitó Herrería, no vuelve.
  assert.deepEqual(T.normalizarConfig({ version: 2, areas: [{ id: 'rrhh', nombre: 'RRHH', descripcion: 'Permisos' }] }).areas.map((a) => [a.id, a.descripcion]), [['rrhh', 'Permisos']]);
  assert.deepEqual(c.plazos, { urgente: 24, media: 72, baja: 168 });
  assert.deepEqual(c.marcas, []);
  // Ids y prefijos únicos, nombre obligatorio, plazos fuera de rango vuelven al inicial, el id se conserva al renombrar.
  const c2 = T.normalizarConfig({ version: 2, areas: [{ id: 'informatica', nombre: 'Sistemas' }, { nombre: 'Compras' }, { nombre: 'Compras' }, { nombre: '  ' }], plazos: { urgente: 4, media: 0, baja: 9999 }, marcas: ['Fricon', ' fricon ', 'Imbera', ''] });
  assert.deepEqual(c2.areas.map((a) => [a.id, a.prefijo, a.nombre]), [['informatica', 'INF', 'Sistemas'], ['compras', 'COM', 'Compras'], ['compras-2', 'COM2', 'Compras']]);
  assert.deepEqual(c2.plazos, { urgente: 4, media: 72, baja: 168 });
  assert.deepEqual(c2.marcas, ['Fricon', 'Imbera']);
  assert.equal(T.idDeNombre('Auditoría y Stock'), 'auditoria-y-stock');
  assert.equal(T.formatoNumero('ELE', 7), 'ELE-0007');

  const cfg = T.normalizarConfig({});
  const hoy = '2026-12-15';
  assert.match(T.validarNuevo({}, cfg, hoy).error, /área/);
  assert.match(T.validarNuevo({ area: 'informatica' }, cfg, hoy).error, /Contá qué pasa/);
  assert.match(T.validarNuevo({ area: 'informatica', descripcion: 'pc' }, cfg, hoy).error, /Contá qué pasa/);
  // La sucursal solo manda la descripción: el título sale de la primera línea, urgencia media, reporta "Sucursal".
  const solo = T.validarNuevo({ area: 'informatica', descripcion: '  PC   no prende\r\n\n\n\nDesde la mañana' }, cfg, hoy).datos;
  assert.deepEqual(solo, { area: 'informatica', titulo: 'PC no prende', descripcion: 'PC no prende\n\nDesde la mañana', prioridad: 'media', reporta: 'Sucursal', contacto: '' });
  // Lo que manden de más (versiones anteriores del portal) se respeta.
  const ok = T.validarNuevo({ area: 'informatica', titulo: '  PC   no prende ', prioridad: 'urgente', reporta: 'Ana', descripcion: 'a\r\n\n\n\nb' }, cfg, hoy).datos;
  assert.deepEqual(ok, { area: 'informatica', titulo: 'PC no prende', descripcion: 'a\n\nb', prioridad: 'urgente', reporta: 'Ana', contacto: '' });
  // Título de una descripción larga: se corta en una palabra entera.
  const largo = T.tituloDe(`La heladera grande de lácteos del fondo del salón no enfría desde ayer a la tarde y ya se perdió mercadería`);
  assert.ok(largo.length <= T.MAX_TITULO && largo.endsWith('…') && !/\s…$/.test(largo), largo);
  assert.equal(T.tituloDe('\n\n  Pierde agua el baño  \notra línea'), 'Pierde agua el baño');

  // RRHH: solicitud de vacaciones con persona y fechas; el título se arma solo; aviso de los 15 días.
  const base = { area: 'rrhh' };
  assert.match(T.validarNuevo({ ...base, permiso: { desde: '2027-01-10' } }, cfg, hoy).error, /quien pide/);
  assert.match(T.validarNuevo({ ...base, permiso: { persona: 'Beto' } }, cfg, hoy).error, /desde qué día/);
  assert.match(T.validarNuevo({ ...base, permiso: { persona: 'Beto', desde: '2027-01-10', hasta: '2027-01-05' } }, cfg, hoy).error, /antes/);
  assert.match(T.validarNuevo({ ...base, permiso: { persona: 'Beto', desde: '2026-12-10' } }, cfg, hoy).error, /antes de hoy/);
  let p = T.validarNuevo({ ...base, permiso: { persona: 'Beto Gómez', desde: '2026-12-30', hasta: '2027-01-02' } }, cfg, hoy).datos;
  assert.equal(p.titulo, 'Vacaciones de Beto Gómez');
  assert.equal(p.descripcion, ''); // el comentario es opcional
  assert.deepEqual(p.permiso, { persona: 'Beto Gómez', desde: '2026-12-30', hasta: '2027-01-02', dias: 4, diasAntes: 15, cumple: true, pedido: hoy });
  p = T.validarNuevo({ ...base, descripcion: 'Viaje familiar', permiso: { persona: 'Beto', desde: '2026-12-29' } }, cfg, hoy).datos;
  assert.deepEqual([p.titulo, p.descripcion], ['Vacaciones de Beto', 'Viaje familiar']);
  assert.deepEqual([p.permiso.hasta, p.permiso.dias, p.permiso.diasAntes, p.permiso.cumple], ['2026-12-29', 1, 14, false]);
  // Heladeras: sin marcas cargadas no se pide; con marcas, es obligatoria.
  // El código de la heladera es obligatorio siempre (con o sin marcas cargadas).
  assert.match(T.validarNuevo({ area: 'heladeras', titulo: 'No enfría', prioridad: 'urgente', reporta: 'Ana' }, cfg, hoy).error, /código/);
  assert.match(T.validarNuevo({ area: 'heladeras', titulo: 'No enfría', prioridad: 'urgente', reporta: 'Ana', codigo: '   ' }, cfg, hoy).error, /código/);
  const sinMarca = T.validarNuevo({ area: 'heladeras', titulo: 'No enfría', prioridad: 'urgente', reporta: 'Ana', codigo: ' hel-0457 ' }, cfg, hoy).datos;
  assert.deepEqual([sinMarca.marca, sinMarca.codigo], [undefined, 'HEL-0457']);
  assert.equal(T.validarNuevo({ area: 'heladeras', titulo: 'No enfría', prioridad: 'urgente', reporta: 'Ana', codigo: 'x'.repeat(40) }, cfg, hoy).datos.codigo.length, T.MAX_CODIGO);
  // Otras áreas no guardan código aunque lo manden.
  assert.equal(T.validarNuevo({ area: 'plomeria', titulo: 'Pierde agua', prioridad: 'media', reporta: 'Ana', codigo: 'HEL-1' }, cfg, hoy).datos.codigo, undefined);
  const cfgM = T.normalizarConfig({ marcas: ['Fricon', 'Imbera'] });
  assert.match(T.validarNuevo({ area: 'heladeras', titulo: 'No enfría', prioridad: 'urgente', reporta: 'Ana', codigo: 'H1' }, cfgM, hoy).error, /marca/);
  assert.match(T.validarNuevo({ area: 'heladeras', titulo: 'No enfría', prioridad: 'urgente', reporta: 'Ana', marca: 'imbera' }, cfgM, hoy).error, /código/);
  const conMarca = T.validarNuevo({ area: 'heladeras', titulo: 'No enfría', prioridad: 'urgente', reporta: 'Ana', marca: 'imbera', codigo: 'h1' }, cfgM, hoy).datos;
  assert.deepEqual([conMarca.marca, conMarca.codigo], ['Imbera', 'H1']);

  const ahora = Date.parse('2026-12-15T12:00:00Z');
  const t = (o) => ({ id: Math.random().toString(36).slice(2), sucursal: 'A', area: 'informatica', prioridad: 'media', estado: 'abierto', creado: '2026-12-15T10:00:00Z', historial: [], ...o });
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
    t({ sucursal: 'B', area: 'plomeria', estado: 'en_curso', asignado: { ci: '1', nombre: 'X' } }),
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
  assert.equal(r.porArea.find((a) => a.id === 'informatica').abiertos, 2);
  assert.equal(r.porArea.at(-1).nombre, 'Área eliminada'); // los de un área borrada no se pierden
  const orden = T.ordenarTickets(lista, cfg.plazos, ahora).map((x) => `${x.sucursal}-${x.prioridad}-${x.estado}`);
  assert.equal(orden[0], 'B-urgente-abierto'); // vencido primero
  assert.equal(orden.at(-1), 'C-media-resuelto'); // cerrados al final

  // Solo el admin y el moderador de tickets ven tickets; el moderador, solo sus áreas; el comercial, ninguno.
  const mod = (areas) => ({ rol: 'moderador', areas });
  assert.equal(T.puedeVer(mod(['informatica']), { area: 'informatica' }), true);
  assert.equal(T.puedeVer(mod(['informatica']), { area: 'plomeria' }), false);
  assert.equal(T.puedeVer(mod(['*']), { area: 'plomeria' }), true);
  assert.equal(T.puedeVer({ rol: 'admin' }, { area: 'plomeria' }), true);
  assert.equal(T.puedeVer({ rol: 'comercial', areas: ['*'] }, { area: 'plomeria' }), false);
  assert.equal(T.usaTickets({ rol: 'comercial' }), false);
// Solo lectura: ve todos, no gestiona.
assert.equal(T.usaTickets({ rol: 'lectura' }), true);
assert.equal(T.puedeVer({ rol: 'lectura' }, { area: 'plomeria' }), true);
assert.equal(T.gestionaTickets({ rol: 'lectura' }), false);
assert.equal(T.editaMarcas({ rol: 'lectura' }), false);
  assert.equal(T.editaMarcas(mod(['heladeras'])), false); // solo el administrador
  assert.equal(T.editaMarcas(mod(['*'])), false);
  assert.equal(T.editaMarcas({ rol: 'admin' }), true);
  assert.equal(T.editaMarcas(mod(['plomeria'])), false);
}

// ---------- API ----------
const { setJSON, getJSON } = await import('../netlify/lib/store.mjs');
const { hashPin, crearToken, createSessionCookie, requireUser } = await import('../netlify/lib/auth.mjs');
const api = (await import('../netlify/functions/tickets.mjs')).default;
const usersApi = (await import('../netlify/functions/users.mjs')).default;
const meApi = (await import('../netlify/functions/me.mjs')).default;

const usuario = async (ci, nombre, rol, extra = {}) => ({ ci, nombre, rol, activo: true, ...(await hashPin('1111').then(({ hash, salt }) => ({ pinHash: hash, pinSalt: salt }))), ...extra });
await setJSON('users', [
  await usuario('100', 'Admin', 'admin'),
  await usuario('200', 'Info Uno', 'moderador', { areas: ['informatica'] }),
  await usuario('300', 'Plomero Uno', 'moderador', { areas: ['plomeria'] }),
  await usuario('400', 'Gerente', 'moderador', { areas: ['*'] }),
  await usuario('500', 'Comercial', 'comercial', { areas: ['*'] }), // áreas viejas: no le dan tickets
  await usuario('600', 'Heladeras Uno', 'moderador', { areas: ['heladeras'] }),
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

// El moderador no entra a las ventas (todo lo que no lo nombra), pero sí a /api/me.
const reqDe = (ci) => new Request('http://localhost/api/dashboard', { headers: { cookie: cookieUser(ci) } });
await assert.rejects(requireUser(reqDe('200')), (e) => e.status === 403);
assert.equal((await requireUser(reqDe('500'))).ci, '500');
let r = await llamar(meApi, 'GET', 'me', { cookie: cookieUser('200') });
assert.deepEqual([r.status, r.data.rol, r.data.areas], [200, 'moderador', ['informatica']]);
assert.deepEqual((await llamar(meApi, 'GET', 'me', { cookie: cookieUser('500') })).data.areas, []);

// PNG de 1×1 para la foto.
const FOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

r = await suc('GET', 'sucursal');
assert.equal(r.status, 200);
assert.equal(r.data.sucursal, 'LUQUE 1');
assert.equal(r.data.tickets.length, 0);
assert.equal(r.data.config.areas.length, 9);
assert.ok(r.data.config.areas.some((a) => a.nombre === 'Herrería'));

assert.equal((await llamar(api, 'GET', 'tickets/sucursal')).status, 401); // sin sesión
assert.equal((await suc('POST', 'nuevo', { titulo: 'Algo' })).status, 400);
assert.equal((await suc('POST', 'nuevo', { area: 'informatica', titulo: 'PC no prende', prioridad: 'urgente', reporta: 'Ana', fotos: ['data:text/html;base64,PGI+'] })).status, 400);

r = await suc('POST', 'nuevo', { area: 'informatica', titulo: 'PC de caja no prende', descripcion: 'Desde la mañana', prioridad: 'urgente', reporta: 'Ana', contacto: '0981 000', fotos: [FOTO] });
assert.equal(r.status, 201);
const t1 = r.data.ticket;
assert.equal(t1.numero, 'INF-0001');
assert.equal(t1.estado, 'abierto');
assert.equal(t1.fotos.length, 1);
r = await suc('POST', 'nuevo', { area: 'plomeria', titulo: 'Pérdida de agua en el baño', prioridad: 'media', reporta: 'Ana' });
const t2 = r.data.ticket;
assert.equal(t2.numero, 'PLO-0001');
// El correlativo es por área, sin importar la sucursal.
r = await suc('POST', 'nuevo', { area: 'informatica', titulo: 'Impresora sin tinta', prioridad: 'baja', reporta: 'Beto' }, 'CAPIATA 2');
assert.equal(r.data.ticket.numero, 'INF-0002');
// RRHH: el permiso queda con el aviso de la anticipación.
const hoy = hoyAsuncion();
r = await suc('POST', 'nuevo', { area: 'rrhh', prioridad: 'media', reporta: 'Beto', permiso: { persona: 'Carla Ruiz', desde: masDias(hoy, 5) } }, 'CAPIATA 2');
assert.equal(r.status, 201);
assert.equal(r.data.ticket.numero, 'RRHH-0001');
assert.deepEqual([r.data.ticket.titulo, r.data.ticket.permiso.diasAntes, r.data.ticket.permiso.cumple], ['Vacaciones de Carla Ruiz', 5, false]);
// Herrería, como lo manda el portal nuevo: solo descripción y foto.
r = await suc('POST', 'nuevo', { area: 'herreria', descripcion: 'El portón de atrás no cierra\nSe trabó la cerradura', fotos: [FOTO] }, 'CAPIATA 2');
assert.equal(r.status, 201);
const tHer = r.data.ticket;
assert.deepEqual([tHer.numero, tHer.titulo, tHer.prioridad, tHer.reporta, tHer.fotos.length], ['HER-0001', 'El portón de atrás no cierra', 'media', 'Sucursal', 1]);

// Cada sucursal ve solo los suyos.
assert.deepEqual((await suc('GET', 'sucursal')).data.tickets.map((t) => t.numero).sort(), ['INF-0001', 'PLO-0001']);
assert.deepEqual((await suc('GET', 'sucursal', null, 'CAPIATA 2')).data.tickets.map((t) => t.numero).sort(), ['HER-0001', 'INF-0002', 'RRHH-0001']);
// El responsable cambia la urgencia (la sucursal ya no la elige) y queda en el historial.
r = await int('100', 'POST', 'gestionar', { sucursal: 'CAPIATA 2', id: tHer.id, prioridad: 'urgente' });
assert.deepEqual([r.status, r.data.ticket.prioridad, r.data.ticket.historial.at(-1).tipo, r.data.ticket.historial.at(-1).a], [200, 'urgente', 'prioridad', 'Urgente']);
assert.equal((await int('100', 'POST', 'gestionar', { sucursal: 'CAPIATA 2', id: tHer.id, prioridad: 'altisima' })).status, 400);
// Se cierra para que no cambien las cuentas de abajo.
await int('100', 'POST', 'gestionar', { sucursal: 'CAPIATA 2', id: tHer.id, estado: 'cancelado', texto: 'Prueba' });

// Cada moderador ve lo de su área; el que tiene "todas" y el admin, todo; el comercial, nada.
r = await int('200', 'GET', 'lista');
assert.deepEqual(r.data.tickets.map((t) => t.numero).sort(), ['INF-0001', 'INF-0002']);
assert.equal(r.data.yo.veTodo, false);
r = await int('300', 'GET', 'lista');
assert.deepEqual(r.data.tickets.map((t) => t.titulo), ['Pérdida de agua en el baño']);
r = await int('400', 'GET', 'lista');
assert.equal(r.data.tickets.length, 5); // 4 abiertos y el de Herrería cancelado
assert.equal(r.data.resumen.sinTomar, 4);
assert.equal((await int('100', 'GET', 'lista')).data.tickets.length, 5);
assert.equal((await int('500', 'GET', 'lista')).status, 403);
// Los responsables que se pueden asignar: admin y moderadores (el comercial no).
assert.deepEqual(r.data.responsables.map((u) => u.nombre), ['Admin', 'Gerente', 'Heladeras Uno', 'Info Uno', 'Plomero Uno']);

// Informática no puede tocar el de Plomería.
assert.equal((await int('200', 'POST', 'gestionar', { sucursal: 'LUQUE 1', id: t2.id, estado: 'en_curso' })).status, 404);
// Tomarlo: pasa a En curso y queda asignado.
r = await int('200', 'POST', 'gestionar', { sucursal: 'LUQUE 1', id: t1.id, estado: 'en_curso' });
assert.equal(r.status, 200);
assert.equal(r.data.ticket.estado, 'en_curso');
assert.deepEqual(r.data.ticket.asignado, { ci: '200', nombre: 'Info Uno' });
// No se puede asignar a alguien que no atiende esa área.
assert.equal((await int('400', 'POST', 'gestionar', { sucursal: 'LUQUE 1', id: t1.id, asignar: '300' })).status, 400);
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

// Derivar a Plomería: se va el responsable, conserva el número e Informática deja de verlo.
r = await int('400', 'POST', 'gestionar', { sucursal: 'LUQUE 1', id: t1.id, area: 'plomeria' });
assert.deepEqual([r.data.ticket.area, r.data.ticket.asignado, r.data.ticket.numero], ['plomeria', null, 'INF-0001']);
assert.equal((await int('200', 'GET', 'lista')).data.tickets.length, 1);
r = await int('400', 'POST', 'gestionar', { sucursal: 'LUQUE 1', id: t1.id, asignar: '300' });
assert.equal(r.data.ticket.asignado.nombre, 'Plomero Uno');
assert.equal(r.data.ticket.historial.at(-1).tipo, 'asignado');

// Foto: la ve la sucursal dueña y quien puede ver el ticket; otra sucursal o el comercial, no.
const fotoQ = `tickets/foto?suc=${encodeURIComponent('LUQUE 1')}&id=${t1.id}&f=${t1.fotos[0].id}`;
r = await llamar(api, 'GET', fotoQ, { cookie: cookieSuc('LUQUE 1') });
assert.equal(r.status, 200);
assert.equal(r.tipo, 'image/png');
assert.equal((await llamar(api, 'GET', fotoQ, { cookie: cookieSuc('CAPIATA 2') })).status, 401);
assert.equal((await llamar(api, 'GET', fotoQ, { cookie: cookieUser('300') })).status, 200);
assert.equal((await llamar(api, 'GET', fotoQ, { cookie: cookieUser('200') })).status, 404); // ya no es de su área
assert.equal((await llamar(api, 'GET', fotoQ, { cookie: cookieUser('500') })).status, 403);

// Marcas de heladeras: las carga solo el administrador (ni quien modera Heladeras ni el que ve todas).
assert.equal((await int('300', 'PUT', 'marcas', { marcas: ['Fricon'] })).status, 403);
assert.equal((await int('600', 'PUT', 'marcas', { marcas: ['Fricon'] })).status, 403);
assert.equal((await int('400', 'PUT', 'marcas', { marcas: ['Fricon'] })).status, 403);
assert.equal((await int('600', 'GET', 'lista')).data.yo.editaMarcas, false);
r = await int('100', 'PUT', 'marcas', { marcas: ['Imbera', 'Fricon', 'fricon'] });
assert.deepEqual(r.data.config.marcas, ['Fricon', 'Imbera']);
assert.equal((await suc('POST', 'nuevo', { area: 'heladeras', titulo: 'Exhibidora no enfría', prioridad: 'urgente', reporta: 'Ana' })).status, 400);
assert.equal((await suc('POST', 'nuevo', { area: 'heladeras', titulo: 'Exhibidora no enfría', prioridad: 'urgente', reporta: 'Ana', marca: 'Imbera' })).status, 400); // sin código
r = await suc('POST', 'nuevo', { area: 'heladeras', titulo: 'Exhibidora no enfría', prioridad: 'urgente', reporta: 'Ana', marca: 'Imbera', codigo: 'hel-0457' });
assert.deepEqual([r.data.ticket.numero, r.data.ticket.marca, r.data.ticket.codigo], ['HEL-0001', 'Imbera', 'HEL-0457']);
assert.deepEqual((await int('600', 'GET', 'lista')).data.tickets.map((t) => t.marca), ['Imbera']);

// Configuración: solo el admin; renombrar mantiene el id y no borra las marcas.
assert.equal((await int('400', 'PUT', 'config', { areas: [] })).status, 403);
r = await int('100', 'PUT', 'config', { areas: [{ id: 'informatica', prefijo: 'SIS', nombre: 'Sistemas', activa: true }, { id: 'plomeria', prefijo: 'PLO', nombre: 'Plomería' }, { id: 'heladeras', prefijo: 'HEL', nombre: 'Heladeras' }, { nombre: 'Compras', descripcion: 'Insumos' }], plazos: { urgente: 8 } });
assert.deepEqual(r.data.config.areas.map((a) => `${a.id}:${a.prefijo}`), ['informatica:SIS', 'plomeria:PLO', 'heladeras:HEL', 'compras:COM']);
assert.equal(r.data.config.plazos.urgente, 8);
assert.deepEqual(r.data.config.marcas, ['Fricon', 'Imbera']);
assert.equal((await getJSON('tickets-config')).areas[0].nombre, 'Sistemas');
// Con el prefijo nuevo el correlativo sigue: SIS-0003.
r = await suc('POST', 'nuevo', { area: 'informatica', titulo: 'Sin internet', prioridad: 'urgente', reporta: 'Ana' });
assert.equal(r.data.ticket.numero, 'SIS-0003');
// El permiso quedó en un área que ya no existe: el que ve todas lo sigue viendo, agrupado aparte.
r = await int('400', 'GET', 'lista');
assert.equal(r.data.resumen.porArea.at(-1).nombre, 'Área eliminada');
// Una sucursal no puede levantar tickets para un área que no existe o está desactivada.
assert.equal((await suc('POST', 'nuevo', { area: 'electricidad', titulo: 'Sin luz', prioridad: 'media', reporta: 'Ana' })).status, 400);

// Usuarios: el admin elige el rol; el moderador necesita al menos un área ('*' = todas).
const pu = (ci, body) => llamar(usersApi, 'PATCH', `users/${ci}`, { cookie: cookieUser('100'), body });
assert.match((await pu('500', { rol: 'moderador', areas: [] })).data.error, /al menos un área/);
r = await pu('500', { rol: 'moderador', areas: ['compras', 'inventada'] });
assert.deepEqual([r.status, r.data.user.rol, r.data.user.areas], [200, 'moderador', ['compras']]);
r = await pu('500', { rol: 'moderador', areas: ['compras', '*'] });
assert.deepEqual(r.data.user.areas, ['*']);
r = await pu('500', { rol: 'comercial' });
assert.deepEqual([r.data.user.rol, r.data.user.areas || []], ['comercial', []]);
assert.equal((await pu('100', { rol: 'comercial' })).status, 400); // no se cambia su propio rol
assert.equal((await pu('500', { rol: 'jefe' })).status, 400);
r = await llamar(usersApi, 'POST', 'users', { cookie: cookieUser('100'), body: { ci: '700000', nombre: 'Nuevo Moderador', pin: '1234', rol: 'moderador' } });
assert.equal(r.data.user.rol, 'moderador');
assert.match(r.data.mensaje, /elegir las áreas/);

// Solo lectura: consulta todo (tableros y tickets) y el servidor rechaza cualquier cambio.
r = await pu('500', { rol: 'lectura', areas: ['*'] });
assert.deepEqual([r.status, r.data.user.rol, r.data.user.areas], [200, 'lectura', []]);
const lectura = { cookie: cookieUser('500') };
r = await llamar(api, 'GET', 'tickets/lista', lectura);
assert.equal(r.status, 200);
assert.deepEqual([r.data.yo.gestiona, r.data.yo.veTodo, r.data.yo.admin], [false, true, false]);
const delAdmin = await llamar(api, 'GET', 'tickets/lista', { cookie: cookieUser('100') });
assert.equal(delAdmin.data.yo.gestiona, true);
assert.equal(r.data.tickets.length, delAdmin.data.tickets.length);
assert.equal(delAdmin.data.responsables.some((u) => u.ci === '500'), false); // no se le asignan tickets
const tk = r.data.tickets[0];
const antesLec = JSON.stringify(tk);
for (const cambio of [{ texto: 'hola' }, { estado: 'en_curso' }, { asignar: 'yo' }, { prioridad: 'baja' }]) {
  assert.equal((await llamar(api, 'POST', 'tickets/gestionar', { ...lectura, body: { sucursal: tk.sucursal, id: tk.id, ...cambio } })).status, 403);
}
assert.equal((await llamar(api, 'PUT', 'tickets/config', { ...lectura, body: { areas: [] } })).status, 403);
assert.equal((await llamar(api, 'PUT', 'tickets/marcas', { ...lectura, body: { marcas: [] } })).status, 403);
r = await llamar(api, 'POST', 'tickets/gestionar', { cookie: cookieUser('100'), body: { sucursal: tk.sucursal, id: tk.id, asignar: '500' } });
assert.equal(r.status, 400);
assert.equal(JSON.stringify((await llamar(api, 'GET', 'tickets/lista', lectura)).data.tickets.find((x) => x.id === tk.id)), antesLec);
// Todas las demás funciones que guardan algo: 403.
for (const [archivo, metodo, ruta] of [
  ['anual', 'POST', 'anual'], ['draft', 'GET', 'draft'], ['draft', 'PUT', 'draft'], ['informe', 'DELETE', 'informe'], ['informe', 'POST', 'informe'],
  ['objetivos', 'GET', 'objetivos'], ['objetivos', 'POST', 'objetivos'], ['publish', 'POST', 'publish'], ['sucursal-admin', 'GET', 'suc-admin'], ['sucursal-admin', 'POST', 'suc-admin'],
  ['sucursales-config', 'POST', 'sucursales-config'], ['sucursales', 'POST', 'sucursales'], ['sucursales', 'DELETE', 'sucursales'], ['teams', 'PUT', 'teams'], ['teams', 'POST', 'teams'],
  ['users', 'GET', 'users'], ['users', 'POST', 'users'], ['users', 'PATCH', 'users/100'], ['users', 'DELETE', 'users/100'],
]) {
  const fn = (await import(`../netlify/functions/${archivo}.mjs`)).default;
  const res = await llamar(fn, metodo, ruta, { ...lectura, ...(metodo === 'GET' || metodo === 'DELETE' ? {} : { body: {} }) });
  assert.equal(res.status, 403, `${metodo} ${ruta} tendría que rechazarse y dio ${res.status}`);
}
// Y las consultas de los tableros, sí.
for (const archivo of ['sucursales', 'anual', 'sucursales-config']) {
  const fn = (await import(`../netlify/functions/${archivo}.mjs`)).default;
  assert.notEqual((await llamar(fn, 'GET', archivo, lectura)).status, 403, archivo);
}

console.log('tickets: todas las pruebas pasaron');
