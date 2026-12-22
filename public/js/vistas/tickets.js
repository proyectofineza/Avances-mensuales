// Vista "Tickets": tablero del gerente (qué sucursales tienen más pendientes, vencidos, por área) y bandeja
// de los responsables de área para tomar los tickets, cambiar el estado, derivarlos y comentar.
import * as API from '../api.js';
import {
  PRIORIDADES, ESTADOS, ESTADO, PRIORIDAD, MAX_FOTOS, MAX_TEXTO, MAX_AREAS, MAX_MARCAS, PLAZOS_INICIALES, AREA_MARCA, AREA_PERMISO, DIAS_ANTICIPACION,
  estaAbierto, estaVencido, venceEn, duracion, usaTickets as usaTicketsRol, gestionaTickets, normalizarMarcas, limpiarMarca,
} from '../tickets.js';
import { nombreArea, chipEstado, chipPrioridad, chipArea, plazoHtml, historialHtml, datosAreaHtml, hace, hayNovedad, marcarVisto, fechaCorta } from '../tickets-vista.js';
import { selectorFotos } from '../fotos.js';
import { $, esc, handleError, showMsg, showNotice, descargarCsv, state, partesHash, leerPref, guardarPref } from './comun.js';
import { fmtFechaHora, hoyAsuncion } from '../calc.js';

export const tkv = { datos: null, abierto: null };
const FILTROS_INICIALES = { estado: 'abiertos', area: '', sucursal: '', prio: '', marca: '', mios: false, q: '' };
let filtros = { ...FILTROS_INICIALES };

// ¿Este usuario ve los tickets? (admin, moderador de tickets o solo lectura)
export const usaTickets = () => usaTicketsRol(state.user);

export function setupTickets() {
  try { filtros = { ...FILTROS_INICIALES, ...JSON.parse(leerPref('tk-filtros', '{}')) }; } catch { /* filtros por defecto */ }
  if (!gestionaTickets(state.user)) filtros.mios = false; // solo lectura: no tiene tickets propios
  $('tk-recargar').addEventListener('click', () => loadTickets());
  $('tk-config-btn').addEventListener('click', () => {
    const c = $('tk-config');
    c.hidden = !c.hidden;
    $('tk-config-btn').setAttribute('aria-expanded', String(!c.hidden));
    if (!c.hidden) pintarConfig();
  });
  $('tk-config').addEventListener('click', onConfigClick);
  $('tk-marcas-btn').addEventListener('click', () => {
    const c = $('tk-marcas');
    c.hidden = !c.hidden;
    $('tk-marcas-btn').setAttribute('aria-expanded', String(!c.hidden));
    if (!c.hidden) pintarMarcas();
  });
  $('tk-marcas').addEventListener('click', onMarcasClick);
  $('tk-marcas').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'tk-marca-nueva') { e.preventDefault(); $('tk-marca-agregar').click(); } });
  $('tk-contenido').addEventListener('click', onClick);
  $('tk-contenido').addEventListener('input', onFiltro);
  $('tk-contenido').addEventListener('change', onFiltro);
  $('tk-panel-cerrar').addEventListener('click', cerrarTicket);
  $('tk-panel-fondo').addEventListener('click', cerrarTicket);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('tk-panel').hidden) cerrarTicket(); });
  $('tk-panel-body').addEventListener('click', onPanelClick);
  // Número en el menú: tickets abiertos que nadie tomó todavía (en las áreas que ve).
  API.getTickets().then((d) => { tkv.datos = d; pintarBadge(); }).catch(() => {});
}

function pintarBadge() {
  const n = tkv.datos?.resumen?.sinTomar || 0;
  $('tk-badge').textContent = n;
  $('tk-badge').hidden = !n;
  $('tk-badge').title = n ? `${n} ticket${n === 1 ? '' : 's'} sin tomar` : '';
}

export async function loadTickets() {
  const el = $('tk-contenido');
  if (!tkv.datos) el.innerHTML = '<div class="card empty">Cargando los tickets…</div>';
  try {
    tkv.datos = await API.getTickets();
  } catch (err) {
    el.innerHTML = `<div class="card empty">${esc(err.message)}</div>`;
    if (err.status === 401) handleError(err);
    return;
  }
  pintarBadge();
  const y = tkv.datos.yo;
  $('tk-marcas-btn').hidden = !y.editaMarcas;
  $('tk-sub').textContent = !y.gestiona
    ? 'Pedidos de asistencia que levantan las sucursales desde su portal. Ves todas las áreas, en modo solo lectura.'
    : y.veTodo ? 'Pedidos de asistencia que levantan las sucursales desde su portal. Ves todas las áreas.'
    : `Pedidos de asistencia de las sucursales para ${y.areas.map((a) => nombreArea(tkv.datos.config, a)).join(', ')}.`;
  render();
  if (!$('tk-config').hidden) pintarConfig();
  // #tickets/<id>: abre ese ticket (enlace del aviso de Teams).
  const { sub } = partesHash();
  if (sub && tkv.datos.tickets.some((t) => t.id === sub)) abrirTicket(sub, false);
  else if (tkv.abierto) abrirTicket(tkv.abierto, false);
}

// ---------- Tablero y lista ----------

function filtrar(tickets) {
  const q = filtros.q.trim().toLowerCase();
  const yo = tkv.datos.yo.ci;
  return tickets.filter((t) => {
    if (filtros.estado === 'abiertos' && !estaAbierto(t)) return false;
    if (filtros.estado === 'vencidos' && !estaVencido(t, tkv.datos.config.plazos)) return false;
    if (filtros.estado === 'sin_tomar' && !(t.estado === 'abierto' && !t.asignado)) return false;
    if (filtros.estado === 'cerrados' && estaAbierto(t)) return false;
    if (filtros.area && t.area !== filtros.area) return false;
    if (filtros.sucursal && t.sucursal !== filtros.sucursal) return false;
    if (filtros.prio && t.prioridad !== filtros.prio) return false;
    if (filtros.marca && t.marca !== filtros.marca) return false;
    if (filtros.mios && t.asignado?.ci !== yo) return false;
    if (q && !`${t.numero} ${t.titulo} ${t.sucursal} ${t.reporta} ${t.descripcion} ${t.marca || ''} ${t.codigo || ''} ${t.permiso?.persona || ''}`.toLowerCase().includes(q)) return false;
    return true;
  });
}

function render() {
  const d = tkv.datos;
  const r = d.resumen;
  const kpi = (label, valor, sub, clase = '', filtro = '') => `
    <button type="button" class="card kpi tk-kpi ${clase}"${filtro ? ` data-tk-kpi="${filtro}"` : ' disabled'}>
      <span class="kpi-label">${label}</span><span class="kpi-value">${valor}</span>${sub ? `<span class="kpi-sub">${sub}</span>` : ''}
    </button>`;
  const sucursales = [...new Set(d.tickets.map((t) => t.sucursal))].sort((a, b) => a.localeCompare(b, 'es'));
  const lista = filtrar(d.tickets);
  $('tk-contenido').innerHTML = `
    <div class="kpis tk-kpis">
      ${kpi('Abiertos', r.abiertos, `${r.sinTomar} sin tomar`, '', 'abiertos')}
      ${kpi('Vencidos', r.vencidos, 'pasaron su plazo', r.vencidos ? 'tk-kpi-risk' : '', 'vencidos')}
      ${kpi('Urgentes abiertos', r.urgentes, 'frenan la venta o son un riesgo', r.urgentes ? 'tk-kpi-warn' : '', r.urgentes ? 'urgentes' : '')}
      ${kpi('Resueltos', r.resueltos30, r.promedioResolucion !== null ? `en 30 días · en ${duracion(r.promedioResolucion)} promedio` : 'en los últimos 30 días', '', 'cerrados')}
    </div>
    ${d.tickets.length ? `
    <div class="tk-tablero">
      <div class="card">
        <h2>Sucursales con más pendientes</h2>
        ${r.porSucursal.length ? `<div class="table-wrap"><table class="suc-tabla tk-tabla">
          <thead><tr><th>Sucursal</th><th class="r">Abiertos</th><th class="r">Vencidos</th><th class="r">Urgentes</th><th class="r opc">El más viejo</th></tr></thead>
          <tbody>${r.porSucursal.slice(0, 12).map((s) => `
            <tr class="tk-fila-link" data-tk-suc="${esc(s.sucursal)}" tabindex="0">
              <td><b>${esc(s.sucursal)}</b></td><td class="r">${s.abiertos}</td>
              <td class="r ${s.vencidos ? 'tk-num-risk' : 'muted'}">${s.vencidos}</td>
              <td class="r ${s.urgentes ? 'tk-num-warn' : 'muted'}">${s.urgentes}</td>
              <td class="r opc muted">${hace(s.masViejo)}</td>
            </tr>`).join('')}</tbody>
        </table></div>${r.porSucursal.length > 12 ? `<p class="muted small" style="margin:8px 0 0">Y ${r.porSucursal.length - 12} sucursales más con pendientes.</p>` : ''}`
        : '<p class="muted" style="margin:8px 0 0">Ninguna sucursal tiene pedidos abiertos.</p>'}
      </div>
      <div class="card">
        <h2>Por área</h2>
        <div class="table-wrap"><table class="suc-tabla tk-tabla">
          <thead><tr><th>Área</th><th class="r">Abiertos</th><th class="r">Vencidos</th><th class="r">Resueltos 30 d</th></tr></thead>
          <tbody>${r.porArea.filter((a) => a.abiertos || a.resueltos30 || d.yo.veTodo || d.yo.areas.includes(a.id)).map((a) => `
            <tr class="tk-fila-link" data-tk-area="${esc(a.id)}" tabindex="0">
              <td><b>${esc(a.nombre)}</b></td><td class="r">${a.abiertos}</td>
              <td class="r ${a.vencidos ? 'tk-num-risk' : 'muted'}">${a.vencidos}</td><td class="r">${a.resueltos30}</td>
            </tr>`).join('')}</tbody>
        </table></div>
        <p class="muted small" style="margin:8px 0 0">Plazos: urgente ${d.config.plazos.urgente} h · media ${d.config.plazos.media} h · baja ${d.config.plazos.baja} h desde que se levanta.</p>
      </div>
    </div>` : ''}
    <div class="card">
      <div class="tk-filtros">
        <div class="seg-btns" role="group" aria-label="Estado">${[['abiertos', 'Abiertos'], ['sin_tomar', 'Sin tomar'], ['vencidos', 'Vencidos'], ['cerrados', 'Cerrados'], ['todos', 'Todos']].map(([k, n]) => `<button type="button" data-tk-estado="${k}" class="${filtros.estado === k ? 'active' : ''}">${n}</button>`).join('')}</div>
        <select data-tk-filtro="area" aria-label="Área"><option value="">Todas las áreas</option>${d.config.areas.filter((a) => d.yo.veTodo || d.yo.areas.includes(a.id)).map((a) => `<option value="${esc(a.id)}"${filtros.area === a.id ? ' selected' : ''}>${esc(a.nombre)}</option>`).join('')}</select>
        <select data-tk-filtro="sucursal" aria-label="Sucursal"><option value="">Todas las sucursales</option>${sucursales.map((s) => `<option${filtros.sucursal === s ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select>
        <select data-tk-filtro="prio" aria-label="Urgencia"><option value="">Toda urgencia</option>${PRIORIDADES.map((p) => `<option value="${p.id}"${filtros.prio === p.id ? ' selected' : ''}>${esc(p.nombre)}</option>`).join('')}</select>
        ${d.config.marcas.length && (d.yo.veTodo || d.yo.areas.includes(AREA_MARCA)) ? `<select data-tk-filtro="marca" aria-label="Marca de heladera"><option value="">Toda marca</option>${d.config.marcas.map((m) => `<option${filtros.marca === m ? ' selected' : ''}>${esc(m)}</option>`).join('')}</select>` : ''}
        ${d.yo.gestiona ? `<label class="tk-mios"><input type="checkbox" data-tk-filtro="mios"${filtros.mios ? ' checked' : ''}> Solo los míos</label>` : ''}
        <input type="search" data-tk-filtro="q" value="${esc(filtros.q)}" placeholder="Buscar número, texto o persona" aria-label="Buscar">
      </div>
      <div class="tk-exportar">
        <span class="muted small">Resumen de pendientes (con los filtros de área, sucursal, urgencia y búsqueda):</span>
        <div class="exportar" role="group" aria-label="Exportar pendientes">
          <button class="btn btn-sm" type="button" data-tk-exportar="excel" title="Descargar para Excel">Excel</button>
          <button class="btn btn-sm" type="button" data-tk-exportar="pdf" title="Imprimir o guardar como PDF">PDF</button>
        </div>
      </div>
      <div id="tk-lista">${listaHtml(lista)}</div>
    </div>`;
}

function listaHtml(lista) {
  const d = tkv.datos;
  if (!d.tickets.length) return '<p class="muted" style="margin:12px 0 0">Todavía no hay tickets. Las sucursales los levantan desde su portal, en <b>Pedidos de asistencia</b>.</p>';
  if (!lista.length) return `<p class="muted" style="margin:12px 0 0">No hay tickets con estos filtros. <button type="button" class="btn btn-sm" data-tk-limpiar>Quitar filtros</button></p>`;
  return `
    <div class="table-wrap"><table class="suc-tabla tk-tabla tk-lista-tabla tarjetas">
      <thead><tr><th>Ticket</th><th>Sucursal</th><th>Área</th><th>Urgencia</th><th>Estado</th><th>Responsable</th><th class="r tk-col-plazo">Plazo</th></tr></thead>
      <tbody>${lista.map((t) => `
        <tr class="tk-fila-link${estaVencido(t, d.config.plazos) ? ' tk-fila-vencida' : ''}" data-tk-abrir="${esc(t.id)}" tabindex="0">
          <td class="t-titulo"><b>${esc(t.titulo)}</b>${hayNovedad(t, 'interno') && estaAbierto(t) ? ' <span class="tk-nuevo">Nuevo</span>' : ''} ${chipArea(t)}<div class="muted small">${esc(t.numero)} · ${hace(t.creado)}${t.fotos?.length ? ` · ${t.fotos.length} foto${t.fotos.length === 1 ? '' : 's'}` : ''}</div></td>
          <td data-label="Sucursal">${esc(t.sucursal)}</td>
          <td data-label="Área">${esc(nombreArea(d.config, t.area))}</td>
          <td data-label="Urgencia">${chipPrioridad(t)}</td>
          <td data-label="Estado">${chipEstado(t)}<div class="tk-plazo-en-estado">${plazoHtml(t, d.config.plazos)}</div></td>
          <td data-label="Responsable">${t.asignado ? esc(t.asignado.nombre) : '<span class="muted">Sin tomar</span>'}</td>
          <td class="r tk-col-plazo" data-label="Plazo">${plazoHtml(t, d.config.plazos)}</td>
        </tr>`).join('')}</tbody>
    </table></div>
    <p class="muted small" style="margin:8px 0 0">${lista.length} ticket${lista.length === 1 ? '' : 's'}.</p>`;
}

function guardarFiltros() {
  guardarPref('tk-filtros', JSON.stringify({ ...filtros, q: '' }));
}

function onFiltro(e) {
  const k = e.target.dataset?.tkFiltro;
  if (!k) return;
  filtros[k] = k === 'mios' ? e.target.checked : e.target.value;
  guardarFiltros();
  $('tk-lista').innerHTML = listaHtml(filtrar(tkv.datos.tickets));
}

function onClick(e) {
  const est = e.target.closest('[data-tk-estado]');
  if (est) { filtros.estado = est.dataset.tkEstado; guardarFiltros(); render(); return; }
  const k = e.target.closest('[data-tk-kpi]');
  if (k) {
    const v = k.dataset.tkKpi;
    filtros = { ...FILTROS_INICIALES, estado: v === 'urgentes' ? 'abiertos' : v, prio: v === 'urgentes' ? 'urgente' : '' };
    guardarFiltros(); render();
    $('tk-lista').scrollIntoView({ block: 'start', behavior: 'smooth' });
    return;
  }
  const s = e.target.closest('[data-tk-suc]');
  if (s) { filtros = { ...FILTROS_INICIALES, sucursal: s.dataset.tkSuc }; guardarFiltros(); render(); $('tk-lista').scrollIntoView({ block: 'start', behavior: 'smooth' }); return; }
  const a = e.target.closest('[data-tk-area]');
  if (a) { filtros = { ...FILTROS_INICIALES, area: a.dataset.tkArea === '?' ? '' : a.dataset.tkArea }; guardarFiltros(); render(); $('tk-lista').scrollIntoView({ block: 'start', behavior: 'smooth' }); return; }
  const x = e.target.closest('[data-tk-exportar]');
  if (x) { exportarPendientes(x.dataset.tkExportar); return; }
  if (e.target.closest('[data-tk-limpiar]')) { filtros = { ...FILTROS_INICIALES, estado: 'todos' }; guardarFiltros(); render(); return; }
  const t = e.target.closest('[data-tk-abrir]');
  if (t) abrirTicket(t.dataset.tkAbrir);
}
// Enter sobre una fila con foco hace lo mismo que el click.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || !e.target.classList?.contains('tk-fila-link')) return;
  e.preventDefault();
  e.target.click();
});

// ---------- Exportar el resumen de pendientes (Excel y PDF) ----------

// Pendientes = abiertos (abierto, en curso, en espera) con los filtros de la lista. Si el filtro de estado es
// "Vencidos" o "Sin tomar" se respeta; "Cerrados" o "Todos" se toman como "Abiertos".
function pendientesParaExportar() {
  const estado = ['vencidos', 'sin_tomar'].includes(filtros.estado) ? filtros.estado : 'abiertos';
  const previo = filtros.estado;
  filtros.estado = estado;
  try { return { lista: filtrar(tkv.datos.tickets), estado }; } finally { filtros.estado = previo; }
}

const fechaHoraCorta = (iso) => fmtFechaHora(iso);
// El título sale de la primera línea de la descripción: en el resumen no se repite.
function restoDescripcion(t) {
  const d = String(t.descripcion || '').trim();
  if (!d || d === t.titulo) return '';
  const [primera, ...resto] = d.split(/\r?\n/);
  return primera.replace(/\s+/g, ' ').trim() === t.titulo ? resto.join('\n').trim() : d;
}
const detalleExtra = (t) => (t.permiso
  ? `Vacaciones de ${t.permiso.persona}: ${fechaCorta(t.permiso.desde)}${t.permiso.hasta !== t.permiso.desde ? ` al ${fechaCorta(t.permiso.hasta)}` : ''} (${t.permiso.dias} día${t.permiso.dias === 1 ? '' : 's'}, ${t.permiso.cumple ? 'cumple' : 'no cumple'} los ${DIAS_ANTICIPACION} días)`
  : [t.marca && `Marca ${t.marca}`, t.codigo && `Código ${t.codigo}`].filter(Boolean).join(' · '));
const plazoTexto = (t, plazos, ahora) => {
  const v = venceEn(t, plazos);
  return estaVencido(t, plazos, ahora) ? `Vencido hace ${duracion(ahora - v)}` : `Vence en ${duracion(v - ahora)}`;
};
// Agrupado por área (en el orden de la configuración) y, dentro, en el orden de la bandeja (vencidos y urgentes arriba).
function porArea(lista, config) {
  const orden = new Map(config.areas.map((a, i) => [a.id, i]));
  const grupos = new Map();
  for (const t of lista) {
    if (!grupos.has(t.area)) grupos.set(t.area, []);
    grupos.get(t.area).push(t);
  }
  return [...grupos.entries()].sort((a, b) => (orden.get(a[0]) ?? 99) - (orden.get(b[0]) ?? 99))
    .map(([id, tickets]) => ({ id, nombre: nombreArea(config, id), tickets }));
}
function filtrosTexto(estado) {
  const d = tkv.datos;
  return [
    estado === 'vencidos' ? 'Solo vencidos' : estado === 'sin_tomar' ? 'Solo sin tomar' : '',
    filtros.area && `Área: ${nombreArea(d.config, filtros.area)}`,
    filtros.sucursal && `Sucursal: ${filtros.sucursal}`,
    filtros.prio && `Urgencia: ${PRIORIDADES.find((p) => p.id === filtros.prio)?.nombre}`,
    filtros.marca && `Marca: ${filtros.marca}`,
    filtros.mios && 'Solo los míos',
    filtros.q.trim() && `Búsqueda: "${filtros.q.trim()}"`,
  ].filter(Boolean).join(' · ');
}

export function exportarPendientes(formato) {
  const d = tkv.datos;
  if (!d) return;
  const { lista, estado } = pendientesParaExportar();
  if (!lista.length) { showNotice('No hay tareas pendientes con estos filtros.', true); return; }
  const ahora = Date.now();
  const hoy = hoyAsuncion();
  const plazos = d.config.plazos;
  if (formato === 'excel') {
    const filas = [['Área', 'Número', 'Sucursal', 'Pedido', 'Descripción', 'Datos del área', 'Urgencia', 'Estado', 'Responsable', 'Levantado', 'Días abierto', 'Plazo', 'Vencido', 'Fotos']];
    for (const g of porArea(lista, d.config)) {
      for (const t of g.tickets) {
        filas.push([
          g.nombre, t.numero, t.sucursal, t.titulo, restoDescripcion(t), detalleExtra(t),
          PRIORIDAD[t.prioridad]?.nombre || t.prioridad, ESTADO[t.estado]?.nombre || t.estado, t.asignado?.nombre || 'Sin tomar',
          fechaHoraCorta(t.creado), Math.floor((ahora - Date.parse(t.creado)) / 864e5), plazoTexto(t, plazos, ahora),
          estaVencido(t, plazos, ahora) ? 'Sí' : 'No', t.fotos?.length || 0,
        ]);
      }
    }
    descargarCsv(`tickets-pendientes-${hoy}.csv`, filas);
    return;
  }
  imprimirPendientes(lista, estado, ahora);
}

// PDF: un documento aparte (en un marco oculto) con el resumen y la tabla por área, y el diálogo de imprimir
// del navegador para "Guardar como PDF". Así no se imprime el portal con sus menús.
function imprimirPendientes(lista, estado, ahora) {
  const d = tkv.datos;
  const plazos = d.config.plazos;
  const vencidos = lista.filter((t) => estaVencido(t, plazos, ahora)).length;
  const urgentes = lista.filter((t) => t.prioridad === 'urgente').length;
  const sinTomar = lista.filter((t) => t.estado === 'abierto' && !t.asignado).length;
  const grupos = porArea(lista, d.config);
  const filtrosTxt = filtrosTexto(estado);
  const titulo = `Tickets pendientes ${hoyAsuncion()}`;
  const html = `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>${esc(titulo)}</title>
<style>
  @page { size: A4 landscape; margin: 12mm; }
  * { box-sizing: border-box; }
  body { font: 11px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif; color: #1b1f24; margin: 0; }
  h1 { font-size: 18px; margin: 0; }
  .sub { color: #5b6470; margin: 2px 0 10px; }
  .kpis { display: flex; gap: 8px; margin: 0 0 12px; }
  .kpi { border: 1px solid #d5dae1; border-radius: 8px; padding: 6px 12px; min-width: 110px; }
  .kpi b { display: block; font-size: 18px; }
  .kpi.rojo b { color: #b42318; } .kpi.ambar b { color: #a15c00; }
  h2 { font-size: 13px; margin: 14px 0 4px; padding: 4px 8px; background: #eef1f5; border-radius: 6px; }
  h2 small { font-weight: 400; color: #5b6470; }
  table { width: 100%; border-collapse: collapse; page-break-inside: auto; }
  tr { page-break-inside: avoid; }
  th { text-align: left; font-size: 10px; text-transform: uppercase; color: #5b6470; border-bottom: 1px solid #c4cad3; padding: 4px 5px; }
  td { border-bottom: 1px solid #e3e7ec; padding: 5px; vertical-align: top; }
  td.n { white-space: nowrap; }
  .desc { color: #3d4550; }
  .extra { color: #5b6470; font-style: italic; }
  .venc { color: #b42318; font-weight: 700; }
  .urg { color: #b42318; font-weight: 700; } .med { color: #a15c00; }
  .pie { margin-top: 14px; color: #8a929c; font-size: 10px; }
</style></head><body>
  <h1>Tareas pendientes · Tickets de asistencia</h1>
  <p class="sub">Emitido el ${esc(fmtFechaHora(new Date(ahora).toISOString()))} por ${esc(d.yo.nombre)}${filtrosTxt ? ` · ${esc(filtrosTxt)}` : ''}</p>
  <div class="kpis">
    <div class="kpi"><b>${lista.length}</b>pendientes</div>
    <div class="kpi${vencidos ? ' rojo' : ''}"><b>${vencidos}</b>vencidos</div>
    <div class="kpi${urgentes ? ' ambar' : ''}"><b>${urgentes}</b>urgentes</div>
    <div class="kpi"><b>${sinTomar}</b>sin tomar</div>
  </div>
  ${grupos.map((g) => `
  <h2>${esc(g.nombre)} <small>· ${g.tickets.length} pendiente${g.tickets.length === 1 ? '' : 's'}</small></h2>
  <table>
    <thead><tr><th>Número</th><th>Sucursal</th><th style="width:38%">Pedido</th><th>Urgencia</th><th>Estado</th><th>Responsable</th><th>Levantado</th><th>Plazo</th></tr></thead>
    <tbody>${g.tickets.map((t) => {
      const extra = detalleExtra(t);
      const desc = restoDescripcion(t);
      return `<tr>
        <td class="n"><b>${esc(t.numero)}</b></td>
        <td>${esc(t.sucursal)}</td>
        <td><b>${esc(t.titulo)}</b>${desc ? `<div class="desc">${esc(desc.length > 300 ? `${desc.slice(0, 299)}…` : desc)}</div>` : ''}${extra ? `<div class="extra">${esc(extra)}</div>` : ''}</td>
        <td class="${t.prioridad === 'urgente' ? 'urg' : t.prioridad === 'media' ? 'med' : ''}">${esc(PRIORIDAD[t.prioridad]?.nombre || t.prioridad)}</td>
        <td>${esc(ESTADO[t.estado]?.nombre || t.estado)}</td>
        <td>${t.asignado ? esc(t.asignado.nombre) : 'Sin tomar'}</td>
        <td class="n">${esc(fmtFechaHora(t.creado))}</td>
        <td class="n${estaVencido(t, plazos, ahora) ? ' venc' : ''}">${esc(plazoTexto(t, plazos, ahora))}</td>
      </tr>`;
    }).join('')}</tbody>
  </table>`).join('')}
  <p class="pie">Portal de avance de ventas · Fineza. Plazos: urgente ${plazos.urgente} h · media ${plazos.media} h · baja ${plazos.baja} h desde que se levanta el pedido.</p>
</body></html>`;
  const marco = document.createElement('iframe');
  marco.setAttribute('aria-hidden', 'true');
  marco.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.append(marco);
  const doc = marco.contentDocument;
  doc.open();
  doc.write(html);
  doc.close();
  const quitar = () => setTimeout(() => marco.remove(), 1000);
  marco.contentWindow.addEventListener('afterprint', quitar, { once: true });
  setTimeout(() => {
    marco.contentWindow.focus();
    marco.contentWindow.print();
    setTimeout(quitar, 60000); // por si el navegador no avisa al terminar
  }, 150);
}

// ---------- Panel de un ticket ----------

let fotosPanel = null;
function abrirTicket(id, cambiarHash = true) {
  const d = tkv.datos;
  const t = d.tickets.find((x) => x.id === id);
  if (!t) return;
  tkv.abierto = id;
  marcarVisto(t);
  if (cambiarHash) history.replaceState(null, '', `#tickets/${id}`);
  $('tk-panel-titulo').textContent = t.titulo;
  const areas = d.config.areas.filter((a) => a.activa || a.id === t.area);
  const responsables = d.responsables.filter((u) => u.areas.includes('*') || u.areas.includes(t.area));
  const abierto = estaAbierto(t);
  const yo = d.yo;
  $('tk-panel-body').innerHTML = `
    <div class="panel-marcas">${chipEstado(t)} ${chipPrioridad(t)} ${plazoHtml(t, d.config.plazos)}</div>
    <div class="panel-kpis tk-datos">
      <div><span>Sucursal</span><strong>${esc(t.sucursal)}</strong></div>
      <div><span>Área</span><strong>${esc(nombreArea(d.config, t.area))}</strong></div>
      <div><span>Reporta</span><strong>${esc(t.reporta)}</strong>${t.contacto ? `<small>${esc(t.contacto)}</small>` : ''}</div>
      <div><span>Responsable</span><strong>${t.asignado ? esc(t.asignado.nombre) : 'Sin tomar'}</strong></div>
      <div><span>Número</span><strong>${esc(t.numero)}</strong></div>
      <div><span>Levantado</span><strong>${esc(fmtFechaHora(t.creado))}</strong></div>
    </div>
    ${datosAreaHtml(t)}
    ${yo.gestiona ? `${abierto && t.asignado?.ci !== yo.ci ? `<button class="btn btn-primary tk-tomar" type="button" data-tk-tomar>${t.asignado ? 'Tomarlo yo' : 'Tomarlo'}</button>` : ''}
    <form class="tk-form tk-gestion" id="tk-gestion" novalidate>
      <h3>Actualizar</h3>
      <div class="tk-fila">
        <label>Estado
          <select name="estado">${ESTADOS.map((e) => `<option value="${e.id}"${e.id === t.estado ? ' selected' : ''}>${esc(e.nombre)}</option>`).join('')}</select>
        </label>
        <label>Urgencia
          <select name="prioridad">${PRIORIDADES.map((p) => `<option value="${p.id}"${p.id === t.prioridad ? ' selected' : ''}>${esc(p.nombre)}</option>`).join('')}</select>
        </label>
        <label>Área
          <select name="area">${areas.map((a) => `<option value="${esc(a.id)}"${a.id === t.area ? ' selected' : ''}>${esc(a.nombre)}</option>`).join('')}</select>
        </label>
        <label>Responsable
          <select name="asignar"><option value="">Sin responsable</option>${responsables.map((u) => `<option value="${esc(u.ci)}"${u.ci === t.asignado?.ci ? ' selected' : ''}>${esc(u.nombre)}</option>`).join('')}</select>
        </label>
      </div>
      <label>Comentario <span class="muted small" id="tk-coment-nota">(lo ve la sucursal)</span>
        <textarea name="texto" rows="3" maxlength="${MAX_TEXTO}" placeholder="Ej.: El técnico va mañana a la mañana"></textarea>
      </label>
      <div class="tk-fila">
        <label class="btn btn-sm tk-foto-btn">Adjuntar foto<input type="file" accept="image/*" multiple hidden data-tk-foto></label>
        <span class="muted small">Hasta ${MAX_FOTOS} fotos por ticket (lleva ${t.fotos?.length || 0}).</span>
      </div>
      <div class="tk-minis" data-tk-previa hidden></div>
      <div class="alert form-msg" id="tk-gestion-msg" hidden></div>
      <div class="tk-acciones"><button class="btn btn-primary" type="submit" id="tk-guardar">Guardar</button></div>
    </form>` : ''}
    <h3 class="tk-h3">Historial</h3>
    ${historialHtml(t)}`;
  $('tk-panel').hidden = false;
  $('tk-panel-fondo').hidden = false;
  document.body.classList.add('panel-abierto');
  $('tk-panel-cerrar').focus();
  if (!yo.gestiona) return; // solo lectura: datos e historial, sin formulario
  const f = $('tk-gestion');
  const msg = $('tk-gestion-msg');
  fotosPanel = selectorFotos(f.querySelector('[data-tk-foto]'), f.querySelector('[data-tk-previa]'), { max: MAX_FOTOS, yaTiene: () => t.fotos?.length || 0, alError: (m) => showMsg(msg, m, false) });
  f.elements.estado.addEventListener('change', () => {
    const cierra = ['resuelto', 'cancelado'].includes(f.elements.estado.value) && f.elements.estado.value !== t.estado;
    $('tk-coment-nota').textContent = cierra ? '(obligatorio: contá qué se hizo; lo ve la sucursal)' : '(lo ve la sucursal)';
  });
  f.elements.area.addEventListener('change', () => {
    // Al pasar a otra área, el responsable se elige allá.
    f.elements.asignar.disabled = f.elements.area.value !== t.area;
  });
  f.addEventListener('submit', (e) => { e.preventDefault(); guardarTicket(t, f); });
}

async function guardarTicket(t, f, extra = null) {
  const msg = $('tk-gestion-msg');
  const datos = extra || {
    estado: f.elements.estado.value,
    prioridad: f.elements.prioridad.value !== t.prioridad ? f.elements.prioridad.value : undefined,
    area: f.elements.area.value !== t.area ? f.elements.area.value : undefined,
    asignar: f.elements.area.value === t.area && f.elements.asignar.value !== (t.asignado?.ci || '') ? f.elements.asignar.value : undefined,
    texto: f.elements.texto.value,
    fotos: fotosPanel?.lista() || [],
  };
  const btn = $('tk-guardar');
  if (btn) btn.disabled = true;
  try {
    const { ticket } = await API.gestionarTicket({ sucursal: t.sucursal, id: t.id, ...datos });
    const i = tkv.datos.tickets.findIndex((x) => x.id === t.id);
    if (i >= 0) tkv.datos.tickets[i] = ticket;
    await loadTickets(); // vuelve a pedir todo: el tablero y los demás tickets también pueden haber cambiado
    if (!$('tk-panel').hidden) showMsg($('tk-gestion-msg'), 'Guardado. La sucursal ya lo ve en su portal.', true);
  } catch (err) {
    handleError(err, msg);
    if (btn) btn.disabled = false;
  }
}

function onPanelClick(e) {
  if (!e.target.closest('[data-tk-tomar]')) return;
  const t = tkv.datos.tickets.find((x) => x.id === tkv.abierto);
  if (t) guardarTicket(t, null, { estado: t.estado === 'abierto' ? 'en_curso' : undefined, asignar: 'yo' });
}

export function cerrarTicket() {
  if ($('tk-panel').hidden) return;
  $('tk-panel').hidden = true;
  $('tk-panel-fondo').hidden = true;
  document.body.classList.remove('panel-abierto');
  tkv.abierto = null;
  if (location.hash.startsWith('#tickets/')) history.replaceState(null, '', '#tickets');
  if (tkv.datos) $('tk-lista') && ($('tk-lista').innerHTML = listaHtml(filtrar(tkv.datos.tickets)));
}

// ---------- Configurar áreas y plazos (admin) ----------

let borrador = null;
function pintarConfig() {
  const c = tkv.datos?.config;
  if (!c) return;
  borrador = borrador || structuredClone(c);
  $('tk-config').innerHTML = `
    <h2>Áreas y plazos</h2>
    <p class="muted small" style="margin:4px 0 12px">Las áreas son las que la sucursal elige al levantar un pedido. Una área desactivada ya no se ofrece, pero sus tickets siguen visibles. El <b>prefijo</b> numera los tickets del área en forma correlativa (ELE-0001, ELE-0002…). Quién atiende cada área se marca en <a href="#usuarios">Usuarios → Rol</a> (moderador de tickets).</p>
    <div class="table-wrap"><table class="esp-tabla tk-areas-tabla">
      <thead><tr><th>Área</th><th>Prefijo</th><th>Qué entra (lo ve la sucursal)</th><th>Activa</th><th></th></tr></thead>
      <tbody>${borrador.areas.map((a, i) => `
        <tr>
          <td><input data-cfg="nombre" data-i="${i}" maxlength="30" value="${esc(a.nombre)}" aria-label="Nombre del área ${i + 1}"></td>
          <td><input class="tk-prefijo" data-cfg="prefijo" data-i="${i}" maxlength="5" value="${esc(a.prefijo || '')}" aria-label="Prefijo de ${esc(a.nombre)}"></td>
          <td><input data-cfg="descripcion" data-i="${i}" maxlength="100" value="${esc(a.descripcion)}" aria-label="Qué entra en ${esc(a.nombre)}"></td>
          <td><input type="checkbox" data-cfg="activa" data-i="${i}"${a.activa ? ' checked' : ''} aria-label="${esc(a.nombre)} activa"></td>
          <td class="r">${a.nueva ? `<button class="btn btn-sm" type="button" data-cfg-quitar="${i}">Quitar</button>` : ''}</td>
        </tr>`).join('')}</tbody>
    </table></div>
    <button class="btn btn-sm" type="button" data-cfg-agregar${borrador.areas.length >= MAX_AREAS ? ' disabled' : ''} style="margin-top:8px">Agregar área</button>
    <h3 style="margin:16px 0 8px">Plazo para resolver (horas desde que se levanta)</h3>
    <div class="tk-fila">${PRIORIDADES.map((p) => `<label>${esc(p.nombre)}<input class="num" inputmode="numeric" maxlength="3" data-cfg-plazo="${p.id}" value="${borrador.plazos[p.id] ?? PLAZOS_INICIALES[p.id]}"></label>`).join('')}</div>
    <div class="alert form-msg" id="tk-config-msg" hidden></div>
    <div class="tk-acciones"><button class="btn" type="button" data-cfg-descartar>Descartar</button><button class="btn btn-primary" type="button" data-cfg-guardar>Guardar</button></div>`;
}

function leerBorrador() {
  $('tk-config').querySelectorAll('[data-cfg]').forEach((el) => {
    const a = borrador.areas[Number(el.dataset.i)];
    if (a) a[el.dataset.cfg] = el.type === 'checkbox' ? el.checked : el.value;
  });
  $('tk-config').querySelectorAll('[data-cfg-plazo]').forEach((el) => { borrador.plazos[el.dataset.cfgPlazo] = Number(el.value.replace(/\D/g, '')); });
}

async function onConfigClick(e) {
  if (e.target.closest('[data-cfg-agregar]')) { leerBorrador(); borrador.areas.push({ id: '', prefijo: '', nombre: '', descripcion: '', activa: true, nueva: true }); pintarConfig(); return; }
  const q = e.target.closest('[data-cfg-quitar]');
  if (q) { leerBorrador(); borrador.areas.splice(Number(q.dataset.cfgQuitar), 1); pintarConfig(); return; }
  if (e.target.closest('[data-cfg-descartar]')) { borrador = null; pintarConfig(); return; }
  if (!e.target.closest('[data-cfg-guardar]')) return;
  leerBorrador();
  const msg = $('tk-config-msg');
  if (borrador.areas.some((a) => !a.nombre.trim())) return showMsg(msg, 'Toda área necesita un nombre (o quitala).', false);
  try {
    // Las áreas que ya existían mantienen su id aunque cambie el nombre (así sus tickets siguen asociados).
    const { config } = await API.saveConfigTickets({ areas: borrador.areas.map(({ nueva, ...a }) => (nueva ? { ...a, id: '' } : a)), plazos: borrador.plazos });
    tkv.datos.config = config;
    borrador = null;
    pintarConfig();
    showMsg($('tk-config-msg'), 'Guardado. Las sucursales ya ven las áreas nuevas.', true);
    render();
  } catch (err) {
    handleError(err, msg);
  }
}

// ---------- Marcas de heladeras (solo el administrador) ----------

function pintarMarcas() {
  const m = tkv.datos?.config?.marcas || [];
  $('tk-marcas').innerHTML = `
    <h2>Marcas de heladeras</h2>
    <p class="muted small" style="margin:4px 0 12px">La sucursal elige una de estas marcas al pedir asistencia para una heladera. Quitar una marca no cambia los tickets que ya la tienen.</p>
    <ul class="tk-marcas-lista">${m.length ? m.map((x) => `<li><span>${esc(x)}</span><button class="btn btn-sm" type="button" data-marca-quitar="${esc(x)}" aria-label="Quitar ${esc(x)}">Quitar</button></li>`).join('') : '<li class="muted">Todavía no hay marcas: mientras no haya, la sucursal no elige marca.</li>'}</ul>
    <div class="tk-fila" style="margin-top:12px">
      <label>Nueva marca<input id="tk-marca-nueva" maxlength="30" autocomplete="off" placeholder="Ej.: Fricon"></label>
      <button class="btn btn-primary" type="button" id="tk-marca-agregar"${m.length >= MAX_MARCAS ? ' disabled' : ''}>Agregar</button>
    </div>
    <div class="alert form-msg" id="tk-marcas-msg" hidden></div>`;
}

async function guardarMarcas(marcas, texto) {
  try {
    const { config } = await API.saveMarcasTickets(marcas);
    tkv.datos.config = config;
    pintarMarcas();
    showMsg($('tk-marcas-msg'), texto, true);
    render();
  } catch (err) {
    handleError(err, $('tk-marcas-msg'));
  }
}

function onMarcasClick(e) {
  const actuales = tkv.datos.config.marcas;
  const q = e.target.closest('[data-marca-quitar]');
  if (q) return guardarMarcas(actuales.filter((m) => m !== q.dataset.marcaQuitar), `Se quitó ${q.dataset.marcaQuitar}.`);
  if (!e.target.closest('#tk-marca-agregar')) return;
  const nueva = limpiarMarca($('tk-marca-nueva').value);
  if (!nueva) return showMsg($('tk-marcas-msg'), 'Escribí la marca.', false);
  if (actuales.some((m) => m.toLowerCase() === nueva.toLowerCase())) return showMsg($('tk-marcas-msg'), `${nueva} ya está en la lista.`, false);
  guardarMarcas(normalizarMarcas([...actuales, nueva]), `Se agregó ${nueva}.`);
}