// Tickets de asistencia de las sucursales: reglas compartidas por el navegador y las Netlify Functions.
// Una sucursal levanta un pedido (cambio de PC, heladera descompuesta, alarma, auditoría…) para un área;
// el responsable del área lo toma, cambia el estado y comenta; el gerente ve el tablero de todas.

// Áreas iniciales: se editan desde el portal (Tickets → Configurar áreas). Cada área numera sus tickets
// en forma correlativa con su prefijo (ELE-0001, ELE-0002…). Dos áreas tienen datos propios:
//   rrhh      → solicitud de vacaciones: persona, desde, hasta y aviso de los 15 días de anticipación
//               (en el código sigue llamándose "permiso": así los tickets viejos se leen igual)
//   heladeras → marca y código de la heladera (lista de marcas que se va agregando desde Tickets → Marcas)
export const AREA_PERMISO = 'rrhh';
export const AREA_MARCA = 'heladeras';
const DESC_RRHH = 'Solicitud de vacaciones (con 15 días de anticipación)';
const HERRERIA = { id: 'herreria', prefijo: 'HER', nombre: 'Herrería', descripcion: 'Rejas, portones, cortinas metálicas, soldaduras', activa: true };
export const AREAS_INICIALES = [
  { id: 'electricidad', prefijo: 'ELE', nombre: 'Electricidad', descripcion: 'Luces, enchufes, tablero, cortes de luz', activa: true },
  { id: 'plomeria', prefijo: 'PLO', nombre: 'Plomería', descripcion: 'Pérdidas de agua, baños, cañerías, desagües', activa: true },
  { id: 'rrhh', prefijo: 'RRHH', nombre: 'RRHH', descripcion: DESC_RRHH, activa: true },
  { id: 'albanileria', prefijo: 'ALB', nombre: 'Albañilería', descripcion: 'Paredes, pisos, techos, goteras, pintura', activa: true },
  HERRERIA,
  { id: 'informatica', prefijo: 'INF', nombre: 'Informática', descripcion: 'PC, impresora, internet, sistema', activa: true },
  { id: 'auditoria', prefijo: 'AUD', nombre: 'Auditoría', descripcion: 'Problemas de auditoría, inventario, diferencias', activa: true },
  { id: 'pos', prefijo: 'POS', nombre: 'POS Dinelco o Bancard', descripcion: 'Terminales de cobro con tarjeta o QR', activa: true },
  { id: 'heladeras', prefijo: 'HEL', nombre: 'Heladeras', descripcion: 'Heladeras y exhibidoras de frío (marca y código)', activa: true },
];
export const DIAS_ANTICIPACION = 15; // las vacaciones se piden con al menos estos días de anticipación
// Versión de la configuración guardada. Al leer una de antes de la 2 se agrega Herrería y RRHH pasa a
// "Solicitud de vacaciones" (una sola vez: si después el admin quita Herrería, no vuelve a aparecer).
export const CONFIG_VERSION = 2;
export const MAX_MARCAS = 40;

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

// Prefijo del número de tickets de un área: 2 a 5 letras o números en mayúscula.
const prefijoDe = (p, nombre) => {
  const limpio = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const x = limpio(p).slice(0, 5);
  return x.length >= 2 ? x : (limpio(nombre).slice(0, 3).padEnd(2, 'X'));
};
export const limpiarMarca = (s) => limpiar(s, 30);
// Código de la heladera (el de su etiqueta): hasta 20 caracteres, en mayúscula.
export const MAX_CODIGO = 20;
export const limpiarCodigo = (s) => limpiar(s, MAX_CODIGO).toUpperCase();

// Configuración válida: áreas (id y prefijo únicos, nombre obligatorio), plazos en horas (1 a 720) y marcas de heladeras.
export function normalizarConfig(src = {}) {
  const usados = new Set();
  const prefijos = new Set();
  const areas = [];
  let origen = Array.isArray(src.areas) ? src.areas : AREAS_INICIALES;
  if (Array.isArray(src.areas) && (Number(src.version) || 1) < 2) {
    origen = origen.map((a) => (a?.id === AREA_PERMISO && /permiso/i.test(a.descripcion || '') ? { ...a, descripcion: DESC_RRHH } : a));
    if (!origen.some((a) => a?.id === HERRERIA.id) && origen.length < MAX_AREAS) origen = [...origen, HERRERIA];
  }
  for (const a of origen) {
    const nombre = limpiar(a?.nombre, 30);
    if (!nombre) continue;
    let id = idDeNombre(a?.id || nombre) || 'area';
    if (usados.has(id)) { let n = 2; while (usados.has(`${id}-${n}`)) n++; id = `${id}-${n}`; }
    usados.add(id);
    let prefijo = prefijoDe(a?.prefijo || AREAS_INICIALES.find((x) => x.id === id)?.prefijo, nombre);
    if (prefijos.has(prefijo)) { let n = 2; while (prefijos.has(`${prefijo.slice(0, 4)}${n}`)) n++; prefijo = `${prefijo.slice(0, 4)}${n}`; }
    prefijos.add(prefijo);
    areas.push({ id, prefijo, nombre, descripcion: limpiar(a?.descripcion, 100), activa: a?.activa !== false });
    if (areas.length >= MAX_AREAS) break;
  }
  const plazos = {};
  for (const p of PRIORIDADES) {
    const h = Math.round(Number(src.plazos?.[p.id]));
    plazos[p.id] = Number.isFinite(h) && h >= 1 && h <= 720 ? h : PLAZOS_INICIALES[p.id];
  }
  const marcas = normalizarMarcas(src.marcas);
  return { version: CONFIG_VERSION, areas: areas.length ? areas : normalizarConfig({ areas: AREAS_INICIALES, version: CONFIG_VERSION }).areas, plazos, marcas };
}

// Marcas de heladeras: sin repetir (sin importar mayúsculas), en orden alfabético.
export function normalizarMarcas(lista) {
  const vistas = new Set();
  const out = [];
  for (const m of Array.isArray(lista) ? lista : []) {
    const x = limpiarMarca(m);
    const k = x.toLowerCase();
    if (!x || vistas.has(k)) continue;
    vistas.add(k);
    out.push(x);
  }
  return out.sort((a, b) => a.localeCompare(b, 'es')).slice(0, MAX_MARCAS);
}

// Días entre dos fechas AAAA-MM-DD (b − a).
export const diasEntre = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5);
const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;

// Anticipación de unas vacaciones pedidas hoy para la fecha "desde": { diasAntes, cumple }.
export function anticipacion(hoy, desde) {
  const diasAntes = diasEntre(hoy, desde);
  return { diasAntes, cumple: diasAntes >= DIAS_ANTICIPACION };
}

// Título del ticket a partir de la descripción: la primera línea, cortada en una palabra entera.
export function tituloDe(descripcion) {
  const linea = String(descripcion || '').split('\n').map((l) => l.trim()).find(Boolean) || '';
  const limpio = linea.replace(/\s+/g, ' ');
  if (limpio.length <= MAX_TITULO) return limpio;
  const corte = limpio.slice(0, MAX_TITULO - 1);
  const espacio = corte.lastIndexOf(' ');
  return `${(espacio > 40 ? corte.slice(0, espacio) : corte).replace(/[\s,.;:]+$/, '')}…`;
}

// Datos de un ticket nuevo que manda la sucursal. Devuelve { error } o { datos }.
// La sucursal solo escribe la descripción (y adjunta fotos): el título sale de la descripción, la urgencia
// arranca en "media" (el responsable la cambia) y quien lo levanta es la sucursal.
// hoy: fecha de Asunción (AAAA-MM-DD), para la anticipación de las vacaciones.
export function validarNuevo(body, config, hoy) {
  const area = config.areas.find((a) => a.id === body?.area && a.activa);
  if (!area) return { error: 'Elegí el área que tiene que atender el pedido.' };
  const extra = {};
  const descripcion = limpiarTexto(body?.descripcion, MAX_TEXTO);
  let titulo = limpiar(body?.titulo, MAX_TITULO) || tituloDe(descripcion);
  if (area.id === AREA_PERMISO) {
    const persona = limpiar(body?.permiso?.persona, MAX_NOMBRE);
    const desde = String(body?.permiso?.desde || '');
    const hasta = String(body?.permiso?.hasta || '') || desde;
    if (!persona) return { error: 'Poné el nombre de quien pide las vacaciones.' };
    if (!FECHA_RE.test(desde) || Number.isNaN(Date.parse(desde))) return { error: 'Elegí desde qué día son las vacaciones.' };
    if (!FECHA_RE.test(hasta) || Number.isNaN(Date.parse(hasta)) || hasta < desde) return { error: 'El día "hasta" no puede ser antes del día "desde".' };
    if (desde < hoy) return { error: 'Las vacaciones no pueden empezar antes de hoy.' };
    if (diasEntre(desde, hasta) > 90) return { error: 'Las vacaciones no pueden pasar de 90 días.' };
    extra.permiso = { persona, desde, hasta, dias: diasEntre(desde, hasta) + 1, ...anticipacion(hoy, desde), pedido: hoy };
    titulo = limpiar(`Vacaciones de ${persona}`, MAX_TITULO);
  } else if (titulo.length < 4) {
    return { error: 'Contá qué pasa (ej.: La heladera de lácteos no enfría desde ayer).' };
  }
  if (area.id === AREA_MARCA) {
    if (config.marcas.length) {
      const marca = config.marcas.find((m) => m.toLowerCase() === limpiarMarca(body?.marca).toLowerCase());
      if (!marca) return { error: 'Elegí la marca de la heladera.' };
      extra.marca = marca;
    }
    const codigo = limpiarCodigo(body?.codigo);
    if (!codigo) return { error: 'Poné el código de la heladera (está en su etiqueta).' };
    extra.codigo = codigo;
  }
  const prioridad = PRIORIDAD[body?.prioridad] ? body.prioridad : 'media';
  const reporta = limpiar(body?.reporta, MAX_NOMBRE) || 'Sucursal';
  return { datos: { area: area.id, titulo, descripcion, prioridad, reporta, contacto: limpiar(body?.contacto, 30), ...extra } };
}

export const textoComentario = (s) => limpiarTexto(s, MAX_TEXTO);
export const nombreCorto = (s) => limpiar(s, MAX_NOMBRE);

// Número visible del ticket: prefijo del área + correlativo de esa área (ELE-0001).
export const formatoNumero = (prefijo, n) => `${prefijo}-${String(n).padStart(4, '0')}`;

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

// Quién trabaja con tickets en el portal interno: el administrador (ve todo) y el moderador de tickets,
// que ve solo las áreas que tiene asignadas ('*' = todas, como un gerente). El comercial no ve tickets.
// El de solo lectura los ve todos, pero no los gestiona ni se le pueden asignar.
export const gestionaTickets = (user) => user?.rol === 'admin' || user?.rol === 'moderador';
export const usaTickets = (user) => gestionaTickets(user) || user?.rol === 'lectura';
export const areasDe = (user) => (user?.rol === 'moderador' ? user.areas || [] : []);
export function veTodo(user) {
  return user?.rol === 'admin' || user?.rol === 'lectura' || areasDe(user).includes('*');
}
export function puedeVer(user, t) {
  return veTodo(user) || areasDe(user).includes(t.area);
}
// Las marcas de heladeras las carga solo el administrador.
export const editaMarcas = (user) => user?.rol === 'admin';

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
