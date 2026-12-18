// Piezas de HTML de los tickets que usan el portal de la sucursal y la bandeja interna.
import { ESTADO, PRIORIDAD, DIAS_ANTICIPACION, estaAbierto, estaVencido, venceEn, duracion } from './tickets.js';
import { fmtFechaHora } from './calc.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const conSaltos = (s) => esc(s).replace(/\n/g, '<br>');

export const nombreArea = (config, id) => config.areas.find((a) => a.id === id)?.nombre || 'Área eliminada';
export const fotoUrl = (t, f) => `/api/tickets/foto?suc=${encodeURIComponent(t.sucursal)}&id=${encodeURIComponent(t.id)}&f=${encodeURIComponent(f)}`;

export const chipEstado = (t) => `<span class="tk-estado tk-e-${t.estado}">${esc(ESTADO[t.estado]?.nombre || t.estado)}</span>`;
export const chipPrioridad = (t) => `<span class="tk-prio tk-p-${t.prioridad}">${esc(PRIORIDAD[t.prioridad]?.nombre || t.prioridad)}</span>`;

// "hace 3 h", "hace 2 d"
export const hace = (iso, ahora = Date.now()) => `hace ${duracion(ahora - Date.parse(iso))}`;

// Plazo: "Vencido hace 5 h" / "Vence en 20 h" / "Resuelto en 2 d 3 h".
export function plazoHtml(t, plazos, ahora = Date.now()) {
  if (!estaAbierto(t)) {
    return t.estado === 'resuelto' && t.cerrado ? `<span class="muted small tk-plazo">Resuelto en ${duracion(Date.parse(t.cerrado) - Date.parse(t.creado))}</span>` : '';
  }
  const v = venceEn(t, plazos);
  return estaVencido(t, plazos, ahora)
    ? `<span class="tk-vencido tk-plazo">Vencido hace ${duracion(ahora - v)}</span>`
    : `<span class="muted small tk-plazo">Vence en ${duracion(v - ahora)}</span>`;
}

// Fecha corta: 15/12/2026.
export const fechaCorta = (f) => f.split('-').reverse().join('/');

// Aviso de anticipación de una solicitud de vacaciones de RRHH (lo que se ve al pedirla y en el ticket).
// p: { diasAntes, cumple }. verbo: 'se pidió' (ticket) o 'lo estás pidiendo' (formulario).
export function avisoPermisoHtml(p, verbo = 'Se pidió') {
  if (!p) return '';
  const d = `${p.diasAntes} día${p.diasAntes === 1 ? '' : 's'}`;
  return p.cumple
    ? `<div class="tk-permiso-aviso ok" role="status"><b>Cumple</b> los ${DIAS_ANTICIPACION} días de anticipación: ${verbo.toLowerCase()} con ${d}.</div>`
    : `<div class="tk-permiso-aviso mal" role="status"><b>No cumple</b> los ${DIAS_ANTICIPACION} días de anticipación: ${verbo.toLowerCase()} con ${d}. RRHH lo revisa igual, pero puede no aprobarlo.</div>`;
}

// Datos propios del área: vacaciones (persona, fechas, anticipación) o marca y código de la heladera.
export function datosAreaHtml(t) {
  if (t.permiso) {
    const p = t.permiso;
    return `<div class="tk-extra"><div><span>Vacaciones de</span><strong>${esc(p.persona)}</strong></div>
      <div><span>Fechas</span><strong>${fechaCorta(p.desde)}${p.hasta !== p.desde ? ` al ${fechaCorta(p.hasta)}` : ''}</strong><small>${p.dias} día${p.dias === 1 ? '' : 's'}</small></div></div>
      ${avisoPermisoHtml(p)}`;
  }
  if (t.marca || t.codigo) {
    return `<div class="tk-extra">${t.marca ? `<div><span>Marca de la heladera</span><strong>${esc(t.marca)}</strong></div>` : ''}${t.codigo ? `<div><span>Código de la heladera</span><strong>${esc(t.codigo)}</strong></div>` : ''}</div>`;
  }
  return '';
}
// Chip corto para las listas.
export const chipArea = (t) => (t.permiso
  ? `<span class="tk-chip-permiso ${t.permiso.cumple ? 'ok' : 'mal'}" title="${t.permiso.cumple ? 'Cumple' : 'No cumple'} los ${DIAS_ANTICIPACION} días de anticipación">${t.permiso.cumple ? 'Con' : 'Sin'} ${DIAS_ANTICIPACION} días</span>`
  : t.marca || t.codigo ? `<span class="tk-chip-marca">${esc([t.marca, t.codigo].filter(Boolean).join(' · '))}</span>` : '');

const fotosHtml = (t, ids = []) => (ids.length
  ? `<div class="tk-fotos">${ids.map((f) => `<a href="${fotoUrl(t, f)}" target="_blank" rel="noopener"><img src="${fotoUrl(t, f)}" alt="Foto adjunta" loading="lazy"></a>`).join('')}</div>`
  : '');

// Línea de tiempo del ticket: alta, cambios de estado, de área, de responsable y comentarios.
export function historialHtml(t) {
  return `<ol class="tk-historial">${t.historial.map((h) => {
    let accion;
    if (h.tipo === 'alta') accion = 'levantó el ticket';
    else if (h.tipo === 'estado') accion = h.a === 'abierto' && h.quien === 'sucursal' ? '<b>reabrió</b> el ticket' : `cambió el estado a <b>${esc(ESTADO[h.a]?.nombre || h.a)}</b>`;
    else if (h.tipo === 'prioridad') accion = `cambió la urgencia a <b>${esc(h.a)}</b>`;
    else if (h.tipo === 'area') accion = `lo pasó de <b>${esc(h.de)}</b> a <b>${esc(h.a)}</b>`;
    else if (h.tipo === 'asignado') accion = h.a ? `lo asignó a <b>${esc(h.a)}</b>` : 'le quitó el responsable';
    else accion = 'comentó';
    return `<li class="tk-h tk-h-${h.quien}">
      <div class="tk-h-cab"><b>${esc(h.por)}</b>${h.quien === 'sucursal' && h.por !== 'Sucursal' ? ' <span class="muted small">(sucursal)</span>' : ''} ${accion} <span class="muted small">· ${esc(fmtFechaHora(h.fecha))}</span></div>
      ${h.texto ? `<div class="tk-h-texto">${conSaltos(h.texto)}</div>` : ''}
      ${fotosHtml(t, h.fotos)}
    </li>`;
  }).join('')}</ol>`;
}

// ¿Hay algo nuevo del otro lado desde la última vez que se abrió? (se recuerda en este navegador)
const claveVisto = (t) => `tk-visto-${t.id}`;
export function hayNovedad(t, lado) {
  let visto = 0;
  try { visto = Number(localStorage.getItem(claveVisto(t))) || 0; } catch { /* sin almacenamiento */ }
  return t.historial.slice(visto).some((h) => h.quien !== lado);
}
export function marcarVisto(t) {
  try { localStorage.setItem(claveVisto(t), String(t.historial.length)); } catch { /* sin almacenamiento */ }
}
