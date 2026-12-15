// Piezas de HTML de los tickets que usan el portal de la sucursal y la bandeja interna.
import { ESTADO, PRIORIDAD, estaAbierto, estaVencido, venceEn, duracion } from './tickets.js';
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
    return t.estado === 'resuelto' && t.cerrado ? `<span class="muted small">Resuelto en ${duracion(Date.parse(t.cerrado) - Date.parse(t.creado))}</span>` : '';
  }
  const v = venceEn(t, plazos);
  return estaVencido(t, plazos, ahora)
    ? `<span class="tk-vencido">Vencido hace ${duracion(ahora - v)}</span>`
    : `<span class="muted small">Vence en ${duracion(v - ahora)}</span>`;
}

const fotosHtml = (t, ids = []) => (ids.length
  ? `<div class="tk-fotos">${ids.map((f) => `<a href="${fotoUrl(t, f)}" target="_blank" rel="noopener"><img src="${fotoUrl(t, f)}" alt="Foto adjunta" loading="lazy"></a>`).join('')}</div>`
  : '');

// Línea de tiempo del ticket: alta, cambios de estado, de área, de responsable y comentarios.
export function historialHtml(t) {
  return `<ol class="tk-historial">${t.historial.map((h) => {
    let accion;
    if (h.tipo === 'alta') accion = 'levantó el ticket';
    else if (h.tipo === 'estado') accion = h.a === 'abierto' && h.quien === 'sucursal' ? '<b>reabrió</b> el ticket' : `cambió el estado a <b>${esc(ESTADO[h.a]?.nombre || h.a)}</b>`;
    else if (h.tipo === 'area') accion = `lo pasó de <b>${esc(h.de)}</b> a <b>${esc(h.a)}</b>`;
    else if (h.tipo === 'asignado') accion = h.a ? `lo asignó a <b>${esc(h.a)}</b>` : 'le quitó el responsable';
    else accion = 'comentó';
    return `<li class="tk-h tk-h-${h.quien}">
      <div class="tk-h-cab"><b>${esc(h.por)}</b>${h.quien === 'sucursal' ? ' <span class="muted small">(sucursal)</span>' : ''} ${accion} <span class="muted small">· ${esc(fmtFechaHora(h.fecha))}</span></div>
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
