// Vista "Tickets": tablero del gerente (qué sucursales tienen más pendientes, vencidos, por área) y bandeja
// de los responsables de área para tomar los tickets, cambiar el estado, derivarlos y comentar.
import * as API from '../api.js';
import {
  PRIORIDADES, ESTADOS, MAX_FOTOS, MAX_TEXTO, MAX_AREAS, MAX_MARCAS, PLAZOS_INICIALES, AREA_MARCA, AREA_PERMISO, DIAS_ANTICIPACION,
  estaAbierto, estaVencido, duracion, usaTickets as usaTicketsRol, normalizarMarcas, limpiarMarca,
} from '../tickets.js';
import { nombreArea, chipEstado, chipPrioridad, chipArea, plazoHtml, historialHtml, datosAreaHtml, hace, hayNovedad, marcarVisto } from '../tickets-vista.js';
import { selectorFotos } from '../fotos.js';
import { $, esc, handleError, showMsg, state, partesHash, leerPref, guardarPref } from './comun.js';
import { fmtFechaHora } from '../calc.js';

export const tkv = { datos: null, abierto: null };
const FILTROS_INICIALES = { estado: 'abiertos', area: '', sucursal: '', prio: '', marca: '', mios: false, q: '' };
let filtros = { ...FILTROS_INICIALES };

// ¿Este usuario trabaja con tickets? (admin o moderador de tickets)
export const usaTickets = () => usaTicketsRol(state.user);

export function setupTickets() {
  try { filtros = { ...FILTROS_INICIALES, ...JSON.parse(leerPref('tk-filtros', '{}')) }; } catch { /* filtros por defecto */ }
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
  $('tk-sub').textContent = y.veTodo
    ? 'Pedidos de asistencia que levantan las sucursales desde su portal. Ves todas las áreas.'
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
        <label class="tk-mios"><input type="checkbox" data-tk-filtro="mios"${filtros.mios ? ' checked' : ''}> Solo los míos</label>
        <input type="search" data-tk-filtro="q" value="${esc(filtros.q)}" placeholder="Buscar número, texto o persona" aria-label="Buscar">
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
      <thead><tr><th>Ticket</th><th>Sucursal</th><th>Área</th><th>Urgencia</th><th>Estado</th><th>Responsable</th><th class="r">Plazo</th></tr></thead>
      <tbody>${lista.map((t) => `
        <tr class="tk-fila-link${estaVencido(t, d.config.plazos) ? ' tk-fila-vencida' : ''}" data-tk-abrir="${esc(t.id)}" tabindex="0">
          <td class="t-titulo"><b>${esc(t.titulo)}</b>${hayNovedad(t, 'interno') && estaAbierto(t) ? ' <span class="tk-nuevo">Nuevo</span>' : ''} ${chipArea(t)}<div class="muted small">${esc(t.numero)} · ${hace(t.creado)}${t.fotos?.length ? ` · ${t.fotos.length} foto${t.fotos.length === 1 ? '' : 's'}` : ''}</div></td>
          <td data-label="Sucursal">${esc(t.sucursal)}</td>
          <td data-label="Área">${esc(nombreArea(d.config, t.area))}</td>
          <td data-label="Urgencia">${chipPrioridad(t)}</td>
          <td data-label="Estado">${chipEstado(t)}</td>
          <td data-label="Responsable">${t.asignado ? esc(t.asignado.nombre) : '<span class="muted">Sin tomar</span>'}</td>
          <td class="r" data-label="Plazo">${plazoHtml(t, d.config.plazos)}</td>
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
    ${abierto && t.asignado?.ci !== yo.ci ? `<button class="btn btn-primary tk-tomar" type="button" data-tk-tomar>${t.asignado ? 'Tomarlo yo' : 'Tomarlo'}</button>` : ''}
    <form class="tk-form tk-gestion" id="tk-gestion" novalidate>
      <h3>Actualizar</h3>
      <div class="tk-fila">
        <label>Estado
          <select name="estado">${ESTADOS.map((e) => `<option value="${e.id}"${e.id === t.estado ? ' selected' : ''}>${esc(e.nombre)}</option>`).join('')}</select>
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
    </form>
    <h3 class="tk-h3">Historial</h3>
    ${historialHtml(t)}`;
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
  $('tk-panel').hidden = false;
  $('tk-panel-fondo').hidden = false;
  document.body.classList.add('panel-abierto');
  $('tk-panel-cerrar').focus();
}

async function guardarTicket(t, f, extra = null) {
  const msg = $('tk-gestion-msg');
  const datos = extra || {
    estado: f.elements.estado.value,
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