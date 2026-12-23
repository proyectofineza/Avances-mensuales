// Tickets de asistencia de las sucursales.
// Sucursal (sesión del portal de sucursales):
//   GET  /api/tickets/sucursal                 → { sucursal, config, tickets }
//   POST /api/tickets/nuevo    { area, descripcion, fotos: [dataURL], permiso?, marca?, codigo? }  (título, urgencia y quién reporta salen solos)
//   POST /api/tickets/comentar { id, texto, nombre, fotos, reabrir }
// Portal interno (responsables de área, administradores y quien ve todas las áreas):
//   GET  /api/tickets/sucursal?ver=SUC         → los de una sucursal (vista interna: admin y solo lectura)
//   GET  /api/tickets/lista                    → { config, tickets, resumen, yo, responsables }
//   POST /api/tickets/gestionar { sucursal, id, estado?, prioridad?, area?, asignar?, texto?, fotos? }
//   PUT  /api/tickets/config   { areas, plazos }   (admin)
//   PUT  /api/tickets/marcas   { marcas }          (solo admin)
// Usuarios internos: el admin ve todo; el moderador de tickets, solo sus áreas ('*' = todas); el de solo
// lectura ve todo pero no cambia nada.
// Las dos:
//   GET  /api/tickets/foto?suc=&id=&f=         → la imagen
import { handler, json, readBody, requireUser, HttpError } from '../lib/auth.mjs';
import { getUsers } from '../lib/store.mjs';
import { requireSucursal } from '../lib/sucursal-acceso.mjs';
import {
  leerConfig, guardarConfig, ticketsDe, todosLosTickets, modificarTickets, nuevoId, leerFotos, guardarFotos, leerFoto, siguienteNumero,
} from '../lib/tickets.mjs';
import { teamsConfigurado, enviarTarjeta, tarjetaTicket } from '../lib/teams.mjs';
import {
  validarNuevo, textoComentario, nombreCorto, formatoNumero, ESTADO, PRIORIDAD, puedeReabrir, puedeVer, veTodo, resumenTickets,
  ordenarTickets, estaAbierto, areasDe, editaMarcas, gestionaTickets,
} from '../../public/js/tickets.js';
import { hoyAsuncion } from '../../public/js/calc.js';

const ROLES_TICKETS = ['admin', 'moderador']; // los que los gestionan
const ROLES_VEN = [...ROLES_TICKETS, 'lectura']; // los que los ven

const ahoraIso = () => new Date().toISOString();

// Sesión de sucursal, o null si no hay (sin lanzar).
async function sucursalDe(req) {
  try { return (await requireSucursal(req)).sucursal; } catch { return null; }
}

// Usuario del portal interno que trabaja con tickets: admin, o moderador con al menos un área.
// Con soloVer entra también el usuario de solo lectura.
async function requireResponsable(req, soloVer = false) {
  const user = await requireUser(req, soloVer ? ROLES_VEN : ROLES_TICKETS);
  if (!veTodo(user) && !areasDe(user).length) throw new HttpError(403, 'No tenés áreas de tickets asignadas. Pedíselo al administrador.');
  return user;
}

const avisarTeams = async (t, config, origen, reabierto = false) => {
  if (!teamsConfigurado()) return;
  const area = config.areas.find((a) => a.id === t.area)?.nombre;
  await enviarTarjeta(tarjetaTicket(t, { area, reabierto, origen })).catch(() => {});
};

const buscar = (tickets, id) => {
  const t = tickets.find((x) => x.id === id);
  if (!t) throw new HttpError(404, 'No se encontró el ticket.');
  return t;
};

export default handler(async (req, context) => {
  const url = new URL(req.url);
  const accion = context?.params?.accion || url.pathname.split('/').pop();
  const origen = url.origin;

  // ---------- Sucursal ----------
  if (req.method === 'GET' && accion === 'sucursal') {
    const ver = String(url.searchParams.get('ver') || '').trim().toUpperCase().slice(0, 80);
    let sucursal;
    // Vista interna: el comercial ve las ventas de la sucursal, no sus tickets.
    if (ver) { await requireUser(req, ['admin', 'lectura']); sucursal = ver; } else sucursal = (await requireSucursal(req)).sucursal;
    const [config, tickets] = await Promise.all([leerConfig(), ticketsDe(sucursal)]);
    return json({ sucursal, config, tickets: ordenarTickets(tickets, config.plazos), soloLectura: Boolean(ver) });
  }

  if (req.method === 'POST' && accion === 'nuevo') {
    const { sucursal } = await requireSucursal(req);
    const body = await readBody(req);
    const config = await leerConfig();
    const { error, datos } = validarNuevo(body, config, hoyAsuncion());
    if (error) throw new HttpError(400, error);
    const fotos = leerFotos(body.fotos);
    const area = config.areas.find((a) => a.id === datos.area);
    const numero = formatoNumero(area.prefijo, await siguienteNumero(area.id));
    const id = nuevoId();
    const ahora = ahoraIso();
    const fotoIds = await guardarFotos(id, fotos);
    const t = {
      id, numero, sucursal, ...datos,
      estado: 'abierto', creado: ahora, actualizado: ahora, cerrado: null, asignado: null,
      fotos: fotoIds.map((f) => ({ id: f, por: datos.reporta, fecha: ahora })),
      historial: [{ fecha: ahora, tipo: 'alta', quien: 'sucursal', por: datos.reporta, texto: datos.descripcion, fotos: fotoIds }],
    };
    await modificarTickets(sucursal, (lista) => { lista.push(t); });
    await avisarTeams(t, config, origen);
    return json({ ticket: t }, 201);
  }

  if (req.method === 'POST' && accion === 'comentar') {
    const { sucursal } = await requireSucursal(req);
    const body = await readBody(req);
    const texto = textoComentario(body.texto);
    const nombre = nombreCorto(body.nombre);
    const reabrir = body.reabrir === true;
    if (!nombre) throw new HttpError(400, 'Poné tu nombre.');
    if (!texto && !(body.fotos || []).length) throw new HttpError(400, reabrir ? 'Contá por qué lo reabrís.' : 'Escribí el comentario.');
    const actuales = (await ticketsDe(sucursal)).find((x) => x.id === body.id);
    if (!actuales) throw new HttpError(404, 'No se encontró el ticket.');
    const fotos = leerFotos(body.fotos, actuales.fotos?.length || 0);
    const fotoIds = await guardarFotos(actuales.id, fotos);
    const config = await leerConfig();
    const t = await modificarTickets(sucursal, (lista) => {
      const x = buscar(lista, body.id);
      const ahora = ahoraIso();
      if (reabrir) {
        if (!puedeReabrir(x)) throw new HttpError(400, 'Este ticket ya no se puede reabrir: levantá uno nuevo.');
        x.historial.push({ fecha: ahora, tipo: 'estado', quien: 'sucursal', por: nombre, de: x.estado, a: 'abierto', texto, fotos: fotoIds });
        x.estado = 'abierto';
        x.cerrado = null;
      } else {
        if (!estaAbierto(x) && x.estado !== 'resuelto') throw new HttpError(400, 'El ticket está cancelado.');
        x.historial.push({ fecha: ahora, tipo: 'comentario', quien: 'sucursal', por: nombre, texto, fotos: fotoIds });
      }
      x.fotos = [...(x.fotos || []), ...fotoIds.map((f) => ({ id: f, por: nombre, fecha: ahora }))];
      x.actualizado = ahora;
      return x;
    });
    if (reabrir) await avisarTeams(t, config, origen, true);
    return json({ ticket: t });
  }

  // ---------- Foto (sucursal dueña del ticket o usuario interno que puede verlo) ----------
  if (req.method === 'GET' && accion === 'foto') {
    const suc = String(url.searchParams.get('suc') || '');
    const id = String(url.searchParams.get('id') || '');
    const f = String(url.searchParams.get('f') || '');
    const mia = await sucursalDe(req);
    if (mia !== suc) {
      const user = await requireUser(req, ROLES_VEN);
      const t = (await ticketsDe(suc)).find((x) => x.id === id);
      if (!t || !puedeVer(user, t)) throw new HttpError(404, 'No se encontró la foto.');
    }
    const t = (await ticketsDe(suc)).find((x) => x.id === id);
    if (!t || !(t.fotos || []).some((x) => x.id === f)) throw new HttpError(404, 'No se encontró la foto.');
    const foto = await leerFoto(id, f);
    if (!foto) throw new HttpError(404, 'No se encontró la foto.');
    return new Response(Buffer.from(foto.datos, 'base64'), {
      status: 200,
      headers: { 'content-type': foto.tipo, 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff' },
    });
  }

  // ---------- Portal interno ----------
  if (req.method === 'GET' && accion === 'lista') {
    const user = await requireResponsable(req, true);
    const [config, todos, users] = await Promise.all([leerConfig(), todosLosTickets(), getUsers()]);
    const visibles = todos.filter((t) => puedeVer(user, t));
    const responsables = users.filter((u) => u.activo && !u.pendiente && (u.rol === 'admin' || areasDe(u).length))
      .map((u) => ({ ci: u.ci, nombre: u.nombre, areas: u.rol === 'admin' ? ['*'] : areasDe(u) }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre));
    return json({
      config,
      tickets: ordenarTickets(visibles, config.plazos),
      resumen: resumenTickets(visibles, config),
      yo: { ci: user.ci, nombre: user.nombre, areas: areasDe(user), veTodo: veTodo(user), admin: user.rol === 'admin', editaMarcas: editaMarcas(user), gestiona: gestionaTickets(user) },
      responsables,
    });
  }

  if (req.method === 'POST' && accion === 'gestionar') {
    const user = await requireResponsable(req);
    const body = await readBody(req);
    const sucursal = String(body.sucursal || '');
    const config = await leerConfig();
    const actual = (await ticketsDe(sucursal)).find((x) => x.id === body.id);
    if (!actual || !puedeVer(user, actual)) throw new HttpError(404, 'No se encontró el ticket.');
    const fotos = leerFotos(body.fotos, actual.fotos?.length || 0);
    const fotoIds = await guardarFotos(actual.id, fotos);
    const users = body.asignar ? await getUsers() : [];
    const t = await modificarTickets(sucursal, (lista) => {
      const x = buscar(lista, body.id);
      if (!puedeVer(user, x)) throw new HttpError(404, 'No se encontró el ticket.');
      const ahora = ahoraIso();
      const por = user.nombre;
      const texto = textoComentario(body.texto);
      let cambio = false;
      if (body.estado && body.estado !== x.estado) {
        if (!ESTADO[body.estado]) throw new HttpError(400, 'Estado desconocido.');
        if (['resuelto', 'cancelado'].includes(body.estado) && !texto) throw new HttpError(400, body.estado === 'resuelto' ? 'Contá qué se hizo para resolverlo.' : 'Contá por qué se cancela.');
        x.historial.push({ fecha: ahora, tipo: 'estado', quien: 'interno', por, de: x.estado, a: body.estado, texto, fotos: fotoIds });
        x.estado = body.estado;
        x.cerrado = ESTADO[body.estado].abierto ? null : ahora;
        // Al tomarlo (pasar a "En curso") sin responsable, queda asignado a quien lo tomó.
        if (body.estado === 'en_curso' && !x.asignado) x.asignado = { ci: user.ci, nombre: user.nombre };
        cambio = true;
      }
      if (body.prioridad && body.prioridad !== x.prioridad) {
        if (!PRIORIDAD[body.prioridad]) throw new HttpError(400, 'Urgencia desconocida.');
        x.historial.push({ fecha: ahora, tipo: 'prioridad', quien: 'interno', por, de: PRIORIDAD[x.prioridad]?.nombre || x.prioridad, a: PRIORIDAD[body.prioridad].nombre });
        x.prioridad = body.prioridad;
        cambio = true;
      }
      if (body.area && body.area !== x.area) {
        const a = config.areas.find((z) => z.id === body.area && z.activa);
        if (!a) throw new HttpError(400, 'Área desconocida.');
        const deNombre = config.areas.find((z) => z.id === x.area)?.nombre || x.area;
        x.historial.push({ fecha: ahora, tipo: 'area', quien: 'interno', por, de: deNombre, a: a.nombre, texto: cambio ? '' : texto });
        x.area = a.id;
        x.asignado = null; // pasa a otra área: la toma alguien de ahí
        cambio = true;
      }
      if (body.asignar !== undefined && body.asignar !== null && !body.area) {
        const ci = body.asignar === 'yo' ? user.ci : String(body.asignar);
        const u = ci ? users.find((z) => z.ci === ci && z.activo && gestionaTickets(z) && puedeVer(z, x)) : null;
        if (ci && !u) throw new HttpError(400, 'Responsable desconocido.');
        const antes = x.asignado?.nombre || '';
        x.asignado = u ? { ci: u.ci, nombre: u.nombre } : null;
        if ((x.asignado?.nombre || '') !== antes) {
          x.historial.push({ fecha: ahora, tipo: 'asignado', quien: 'interno', por, de: antes, a: x.asignado?.nombre || '' });
          cambio = true;
        }
      }
      if (!cambio) {
        if (!texto && !fotoIds.length) throw new HttpError(400, 'No hay cambios para guardar.');
        x.historial.push({ fecha: ahora, tipo: 'comentario', quien: 'interno', por, texto, fotos: fotoIds });
      }
      if (fotoIds.length) x.fotos = [...(x.fotos || []), ...fotoIds.map((f) => ({ id: f, por, fecha: ahora }))];
      x.actualizado = ahora;
      return x;
    });
    return json({ ticket: t });
  }

  if (req.method === 'GET' && accion === 'config') {
    await requireUser(req, ROLES_VEN);
    return json({ config: await leerConfig() });
  }

  if (req.method === 'PUT' && accion === 'config') {
    await requireUser(req, ['admin']);
    const body = await readBody(req);
    const config = await guardarConfig({ areas: body.areas, plazos: body.plazos });
    return json({ config });
  }

  if (req.method === 'PUT' && accion === 'marcas') {
    const user = await requireUser(req, ROLES_TICKETS);
    if (!editaMarcas(user)) throw new HttpError(403, 'Las marcas de heladeras las carga solo el administrador.');
    const body = await readBody(req);
    if (!Array.isArray(body.marcas)) throw new HttpError(400, 'Mandá la lista de marcas.');
    const config = await guardarConfig({ marcas: body.marcas });
    return json({ config });
  }

  throw new HttpError(405, 'Método no permitido.');
});

export const config = { path: '/api/tickets/:accion' };
