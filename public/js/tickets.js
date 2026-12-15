// Tickets de asistencia de las sucursales: reglas compartidas por el navegador y las Netlify Functions.
// Una sucursal levanta un pedido (cambio de PC, heladera descompuesta, alarma, auditoría…) para un área;
// el responsable del área lo toma, cambia el estado y comenta; el gerente ve el tablero de todas.

// Áreas iniciales: se editan desde el portal (Tickets → Configurar).
export const AREAS_INICIALES = [
  { id: 'sistemas', nombre: 'Sistemas', descripcion: 'PC, impresora, internet, POS, cámaras de la caja', activa: true },
  { id: 'mantenimiento', nombre: 'Mantenimiento', descripcion: 'Heladeras, aire, electricidad, edificio', activa: true },
  { id: 'seguridad', nombre: 'Seguridad', descripcion: 'Alarma, cámaras de seguridad, cerraduras', activa: true },
  { id: 'auditoria', nombre: 'Auditoría', descripcion: 'Problemas de auditoría, inventario, diferencias', activa: true },
  { id: 'otros', nombre: 'Otros', descripcion: 'Lo que no entra en las demás', activa: true },
];

export const PRIORIDADES = [
  { id: 'urgente', nombre: 'Urgente', descripcion: 'Frena la venta o es un riesgo (alarma, heladera de frío, sin sistema)' },
  { id: 'media', nombre: 'Media', descripcion: 'Molesta pero se puede seguir trabajando' },
  { id: 'baja', nombre: 'Baja', descripcion: 'Puede esperar' },
];
// Horas para resolver, por prioridad. Pasado el plazo el ticket figura como vencido.
export const PLAZOS_INICIALES = { urgente: 24, media: 72, baja: 168 };

export const ESTADOS = [
  { id: 'abierto', nombre: 'Abierto', abierto: true },
  { id: 'en_curso', nombre: 'En curso', abierto: true },
  { id: 'en_espera', nombre: 'En espera', abierto: true, descripcion: 'Esperando repuesto, un proveedor o a la sucursal' },
  { id: 'resuelto', nombre: 'Resuelto', abierto: false },
  { id: 'cancelado', nombre: 'Cancelado', abierto: false },
];
export const ESTADO = Object.fromEntries(ESTADOS.map((e) => [e.id, e]));
export const PRIORIDAD = Object.fromEntries(PRIORIDADES.map((p) => [p.id, p]));
export const estaAbierto = (t) => Boolean(ESTADO[t?.estado]?.abierto);

export const MAX_TITULO = 80;
export const MAX_TEXTO = 1500;
export const MAX_NOMBRE = 40;
export const MAX_FOTOS = 4;        // por ticket, sumando las de todos
export const MAX_FOTO_BYTES = 700 * 1024;
export const MAX_AREAS = 12;
export const DIAS_REABRIR = 7;     // la sucursal puede reabrir un ticket resuelto durante estos días

const limpiar = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const limpiarTexto = (s, max) => String(s ?? '').replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);

export const idDeNombre = (nombre) => String(nombre || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30);

// Configuración válida: áreas (id único, nombre obligatorio) y plazos en horas (1 a 720).
export function normalizarConfig(src = {}) {
  const usados = new Set();
  const areas = [];
  for (const a of Array.isArray(src.areas) ? src.areas : AREAS_INICIALES) {
    const nombre = limpiar(a?.nombre, 30);
    if (!nombre) continue;
    let id = idDeNombre(a?.id || nombre) || 'area';
    if (usados.has(id)) { let n = 2; while (usados.has(`${id}-${n}`)) n++; id = `${id}-${n}`; }
    usados.add(id);
    areas.push({ id, nombre, descripcion: limpiar(a?.descripcion, 100), activa: a?.activa !== false });
    if (areas.length >= MAX_AREAS) break;
  }
  const plazos = {};
  for (const p of PRIORIDADES) {
    const h = Math.round(Number(src.plazos?.[p.id]));
    plazos[p.id] = Number.isFinite(h) && h >= 1 && h <= 720 ? h : PLAZOS_INICIALES[p.id];
  }
  return { areas: areas.length ? areas : normalizarConfig({ areas: AREAS_INICIALES }).areas, plazos };
}

// Datos de un ticket nuevo que manda la sucursal. Devuelve { error } o { datos }.
export function validarNuevo(body, config) {
  const area = config.areas.find((a) => a.id === body?.area && a.activa);
  if (!area) return { error: 'Elegí el área que tiene que atender el pedido.' };
  const titulo = limpiar(body?.titulo, MAX_TITULO);
  if (titulo.length < 4) return { error: 'Escribí en pocas palabras qué pasa (ej.: Heladera de lácteos no enfría).' };
  const prioridad = PRIORIDAD[body?.prioridad] ? body.prioridad : null;
  if (!prioridad) return { error: 'Indicá la urgencia.' };
  const reporta = limpiar(body?.reporta, MAX_NOMBRE);
  if (!reporta) return { error: 'Poné tu nombre, para que el responsable sepa con quién hablar.' };
  return { datos: { area: area.id, titulo, descripcion: limpiarTexto(body?.descripcion, MAX_TEXTO), prioridad, reporta, contacto: limpiar(body?.contacto, 30) } };
}

export const textoComentario = (s) => limpiarTexto(s, MAX_TEXTO);
export const nombreCorto = (s) => limpiar(s, MAX_NOMBRE);

// Número visible del ticket: T-AAMMDD-XXXX (fecha de alta + 4 caracteres al azar).
export function nuevoNumero(fechaIso, azar) {
  const f = fechaIso.slice(2, 10).replace(/-/g, '');
  return `T-${f}-${String(azar).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4).padEnd(4, '0')}`;
}

// Vence: creado + plazo de su prioridad (en ms). Un ticket cerrado no vence.
export const venceEn = (t, plazos) => Date.parse(t.creado) + (plazos?.[t.prioridad] ?? PLAZOS_INICIALES[t.prioridad] ?? 72) * 3600e3;
export const estaVencido = (t, plazos, ahora = Date.now()) => estaAbierto(t) && ahora > venceEn(t, plazos);

// Tiempo legible: "3 h", "2 d 5 h", "15 min".
export function duracion(ms) {
  const min = Math.max(Math.round(ms / 60000), 0);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h`;
  const d = Math.floor(h / 24), r = h % 24;
  return r ? `${d} d ${r} h` : `${d} d`;
}

// ¿Puede la sucursal reabrir este ticket? Solo resueltos, dentro de DIAS_REABRIR desde que se resolvió.
export function puedeReabrir(t, ahora = Date.now()) {
  if (t.estado !== 'resuelto' || !t.cerrado) return false;
  return ahora - Date.parse(t.cerrado) <= DIAS_REABRIR * 864e5;
}

// Lo que un usuario del portal interno puede ver: admin y "todas" ven todo; el resto, sus áreas.
export function veTodo(user) {
  return user?.rol === 'admin' || (user?.areas || []).includes('*');
}
export function puedeVer(user, t) {
  return veTodo(user) || (user?.areas || []).includes(t.area);
}

// Tablero del gerente a partir de la lista de tickets (todos los estados).
//   { abiertos, vencidos, urgentes, sinTomar, resueltos30, promedioResolucion,
//     porArea: [{ id, nombre, abiertos, vencidos, resueltos30 }],
//     porSucursal: [{ sucursal, abiertos, vencidos, urgentes, masViejo }] (las que tienen pendientes, más pendientes primero) }
export function resumenTickets(tickets, config, ahora = Date.now()) {
  const plazos = config.plazos;
  const hace30 = ahora - 30 * 864e5;
  const abiertos = tickets.filter(estaAbierto);
  const resueltos30 = tickets.filter((t) => t.estado === 'resuelto' && t.cerrado && Date.parse(t.cerrado) >= hace30);
  const tiempos = resueltos30.map((t) => Date.parse(t.cerrado) - Date.parse(t.creado)).filter((x) => x >= 0);
  const vencido = (t) => estaVencido(t, plazos, ahora);
  const porArea = config.areas.map((a) => ({
    id: a.id, nombre: a.nombre,
    abiertos: abiertos.filter((t) => t.area === a.id).length,
    vencidos: abiertos.filter((t) => t.area === a.id && vencido(t)).length,
    resueltos30: resueltos30.filter((t) => t.area === a.id).length,
  }));
  // Tickets de un área que ya no existe: se agrupan aparte para que no se pierdan.
  const conocidas = new Set(config.areas.map((a) => a.id));
  const huerfanos = abiertos.filter((t) => !conocidas.has(t.area));
  if (huerfanos.length) porArea.push({ id: '?', nombre: 'Área eliminada', abiertos: huerfanos.length, vencidos: huerfanos.filter(vencido).length, resueltos30: 0 });

  const sucs = new Map();
  for (const t of abiertos) {
    const s = sucs.get(t.sucursal) || { sucursal: t.sucursal, abiertos: 0, vencidos: 0, urgentes: 0, masViejo: t.creado };
    s.abiertos++;
    if (vencido(t)) s.vencidos++;
    if (t.prioridad === 'urgente') s.urgentes++;
    if (t.creado < s.masViejo) s.masViejo = t.creado;
    sucs.set(t.sucursal, s);
  }
  const porSucursal = [...sucs.values()].sort((a, b) => b.abiertos - a.abiertos || b.vencidos - a.vencidos || b.urgentes - a.urgentes || a.masViejo.localeCompare(b.masViejo) || a.sucursal.localeCompare(b.sucursal));
  return {
    abiertos: abiertos.length,
    vencidos: abiertos.filter(vencido).length,
    urgentes: abiertos.filter((t) => t.prioridad === 'urgente').length,
    sinTomar: abiertos.filter((t) => t.estado === 'abierto' && !t.asignado).length,
    resueltos30: resueltos30.length,
    promedioResolucion: tiempos.length ? tiempos.reduce((s, x) => s + x, 0) / tiempos.length : null,
    porArea,
    porSucursal,
  };
}

// Orden de las listas: abiertos primero (urgentes y vencidos arriba, más viejos primero); luego los cerrados, más recientes primero.
export function ordenarTickets(tickets, plazos, ahora = Date.now()) {
  const rangoP = { urgente: 0, media: 1, baja: 2 };
  return [...tickets].sort((a, b) => {
    const aa = estaAbierto(a), ab = estaAbierto(b);
    if (aa !== ab) return aa ? -1 : 1;
    if (!aa) return (b.cerrado || b.actualizado || '').localeCompare(a.cerrado || a.actualizado || '');
    const va = estaVencido(a, plazos, ahora), vb = estaVencido(b, plazos, ahora);
    if (va !== vb) return va ? -1 : 1;
    return (rangoP[a.prioridad] - rangoP[b.prioridad]) || a.creado.localeCompare(b.creado);
  });
}
