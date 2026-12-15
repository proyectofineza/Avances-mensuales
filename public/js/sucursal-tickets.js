// Portal de la sucursal · Pedidos de asistencia: levantar un ticket para un área (Sistemas, Mantenimiento…)
// con foto y urgencia, y seguir lo que responde el responsable.
import { api } from './api.js';
import {
  PRIORIDADES, MAX_FOTOS, MAX_TITULO, MAX_TEXTO, estaAbierto, puedeReabrir, DIAS_REABRIR, AREA_PERMISO, AREA_MARCA, MAX_CODIGO, DIAS_ANTICIPACION, anticipacion,
} from './tickets.js';
import { esc, nombreArea, chipEstado, chipPrioridad, chipArea, plazoHtml, historialHtml, datosAreaHtml, avisoPermisoHtml, hace, hayNovedad, marcarVisto } from './tickets-vista.js';
import { hoyAsuncion } from './calc.js';
import { selectorFotos } from './fotos.js';

const $ = (id) => document.getElementById(id);
const leer = (k) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };
const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch { /* sin almacenamiento */ } };

const tk = { datos: null, abierto: null, form: false, ver: '' };

// Cantidad de pedidos abiertos (para la pestaña).
export const abiertosDe = () => (tk.datos?.tickets || []).filter(estaAbierto).length;
export const novedadesDe = () => (tk.datos?.tickets || []).filter((t) => hayNovedad(t, 'sucursal')).length;

export async function cargarTickets(raiz, { ver = '' } = {}) {
  tk.ver = ver;
  raiz.innerHTML = '<div class="card empty">Cargando los pedidos…</div>';
  try {
    tk.datos = await api('GET', `tickets/sucursal${ver ? `?ver=${encodeURIComponent(ver)}` : ''}`);
  } catch (err) {
    raiz.innerHTML = `<div class="card empty">${esc(err.message)}</div>`;
    throw err;
  }
  pintar(raiz);
}

function pintar(raiz) {
  const d = tk.datos;
  const abiertos = d.tickets.filter(estaAbierto);
  const cerrados = d.tickets.filter((t) => !estaAbierto(t)).slice(0, 20);
  const lista = (arr) => arr.map((t) => tarjeta(t, d)).join('');
  raiz.innerHTML = `
    <div class="card ps-card tk-intro">
      <div class="card-head">
        <div>
          <h2>Pedidos de asistencia</h2>
          <p class="muted small" style="margin:2px 0 0">¿Algo no funciona en el local? Levantá un pedido y el responsable del área lo atiende. Acá ves en qué estado está.</p>
        </div>
        ${d.soloLectura ? '' : `<button class="btn btn-primary" type="button" data-tk-nuevo${tk.form ? ' hidden' : ''}>Nuevo pedido</button>`}
      </div>
      ${tk.form && !d.soloLectura ? formHtml(d) : ''}
    </div>
    <div class="card ps-card">
      <div class="card-head"><h2>Abiertos</h2><span class="muted small">${abiertos.length ? `${abiertos.length} pedido${abiertos.length === 1 ? '' : 's'}` : ''}</span></div>
      ${abiertos.length ? `<ul class="tk-lista">${lista(abiertos)}</ul>` : '<p class="muted" style="margin:0">No tenés pedidos abiertos.</p>'}
    </div>
    ${cerrados.length ? `
    <div class="card ps-card">
      <div class="card-head"><h2>Resueltos y cancelados</h2><span class="muted small">los últimos ${cerrados.length}</span></div>
      <ul class="tk-lista">${lista(cerrados)}</ul>
      <p class="muted small" style="margin:10px 0 0">Si un pedido resuelto vuelve a fallar, abrilo y tocá <b>Reabrir</b> (hasta ${DIAS_REABRIR} días después).</p>
    </div>` : ''}`;
  if (tk.form) prepararForm(raiz);
  if (tk.abierto) prepararDetalle(raiz);
}

function tarjeta(t, d) {
  const abierto = tk.abierto === t.id;
  const nuevo = !abierto && hayNovedad(t, 'sucursal');
  return `
    <li class="tk-item${abierto ? ' abierto' : ''}" data-tk-id="${esc(t.id)}">
      <button type="button" class="tk-item-cab" data-tk-abrir="${esc(t.id)}" aria-expanded="${abierto}">
        <span class="tk-item-titulo"><b>${esc(t.titulo)}</b>${nuevo ? ' <span class="tk-nuevo">Respuesta nueva</span>' : ''}</span>
        <span class="tk-item-meta">${chipEstado(t)} ${chipPrioridad(t)} ${chipArea(t)} <span class="muted small">${esc(nombreArea(d.config, t.area))} · ${esc(t.numero)} · ${hace(t.creado)}</span></span>
        <span class="tk-item-meta small">${t.asignado ? `Lo atiende <b>${esc(t.asignado.nombre)}</b>` : estaAbierto(t) ? '<span class="muted">Todavía nadie lo tomó</span>' : ''} ${plazoHtml(t, d.config.plazos)}</span>
      </button>
      ${abierto ? detalleHtml(t, d) : ''}
    </li>`;
}

function detalleHtml(t, d) {
  const reabrible = puedeReabrir(t);
  const comentable = !d.soloLectura && (estaAbierto(t) || reabrible);
  return `
    <div class="tk-detalle">
      ${datosAreaHtml(t)}
      ${historialHtml(t)}
      ${comentable ? `
      <form class="tk-form tk-comentar" data-tk-comentar="${esc(t.id)}" novalidate>
        <label>Agregar un comentario${reabrible ? ' o reabrir' : ''}
          <textarea rows="2" maxlength="${MAX_TEXTO}" name="texto" placeholder="${reabrible ? 'Si volvió a fallar, contá qué pasa' : 'Ej.: sigue igual, el técnico todavía no vino'}"></textarea>
        </label>
        <div class="tk-fila">
          <label>Tu nombre <input name="nombre" maxlength="40" value="${esc(leer('tk-nombre'))}" autocomplete="name"></label>
          <label class="btn btn-sm tk-foto-btn">Agregar foto<input type="file" accept="image/*" multiple hidden data-tk-foto></label>
        </div>
        <div class="tk-minis" data-tk-previa hidden></div>
        <div class="alert alert-error" data-tk-error hidden></div>
        <div class="tk-acciones">
          ${estaAbierto(t) ? '<button class="btn btn-sm btn-primary" type="submit">Comentar</button>' : ''}
          ${reabrible ? '<button class="btn btn-sm btn-primary" type="submit" data-reabrir>Reabrir el pedido</button><button class="btn btn-sm" type="submit">Solo comentar</button>' : ''}
        </div>
      </form>` : ''}
    </div>`;
}

function formHtml(d) {
  const areas = d.config.areas.filter((a) => a.activa);
  return `
    <form class="tk-form tk-nuevo-form" id="tk-nuevo-form" novalidate>
      <fieldset>
        <legend>¿Quién tiene que atenderlo?</legend>
        <div class="tk-opciones">${areas.map((a, i) => `
          <label class="tk-opcion"><input type="radio" name="area" value="${esc(a.id)}"${i === 0 && areas.length === 1 ? ' checked' : ''}><span><b>${esc(a.nombre)}</b><small>${esc(a.descripcion)}</small></span></label>`).join('')}
        </div>
      </fieldset>
      <div class="tk-extra-campos" data-extra="${AREA_PERMISO}" hidden>
        <div class="tk-fila">
          <label>¿Quién pide el permiso? <input name="persona" maxlength="40" autocomplete="off" placeholder="Nombre y apellido"></label>
        </div>
        <div class="tk-fila">
          <label>Desde <input type="date" name="desde" min="${hoyAsuncion()}"></label>
          <label>Hasta <span class="muted small">(si es un solo día, dejalo vacío)</span><input type="date" name="hasta" min="${hoyAsuncion()}"></label>
        </div>
        <p class="muted small" style="margin:0">Los permisos se piden con al menos ${DIAS_ANTICIPACION} días de anticipación.</p>
        <div id="tk-permiso-aviso"></div>
      </div>
      <div class="tk-extra-campos" data-extra="${AREA_MARCA}" hidden>
        <div class="tk-fila">${d.config.marcas.length ? `
          <label>Marca de la heladera
            <select name="marca"><option value="">Elegí la marca</option>${d.config.marcas.map((m) => `<option>${esc(m)}</option>`).join('')}</select>
          </label>` : ''}
          <label>Código de la heladera <span class="muted small">(está en su etiqueta)</span>
            <input name="codigo" maxlength="${MAX_CODIGO}" autocomplete="off" autocapitalize="characters" placeholder="Ej.: HEL-0457">
          </label>
        </div>
      </div>
      <label><span data-titulo-txt>¿Qué pasa?</span> <span class="muted small" data-titulo-ayuda>(en pocas palabras)</span>
        <input name="titulo" maxlength="${MAX_TITULO}" placeholder="Ej.: Heladera de lácteos no enfría" autocomplete="off">
      </label>
      <label>Detalle <span class="muted small">(opcional)</span>
        <textarea name="descripcion" rows="3" maxlength="${MAX_TEXTO}" placeholder="Desde cuándo pasa, qué probaste, qué se necesita"></textarea>
      </label>
      <fieldset>
        <legend>Urgencia</legend>
        <div class="tk-opciones tk-opciones-prio">${PRIORIDADES.map((p) => `
          <label class="tk-opcion tk-op-${p.id}"><input type="radio" name="prioridad" value="${p.id}"${p.id === 'media' ? ' checked' : ''}><span><b>${esc(p.nombre)}</b><small>${esc(p.descripcion)}</small></span></label>`).join('')}
        </div>
      </fieldset>
      <div class="tk-fila">
        <label>Tu nombre <input name="reporta" maxlength="40" value="${esc(leer('tk-nombre'))}" autocomplete="name"></label>
        <label>Teléfono o interno <span class="muted small">(opcional)</span><input name="contacto" maxlength="30" inputmode="tel" value="${esc(leer('tk-contacto'))}"></label>
      </div>
      <div class="tk-fila">
        <label class="btn btn-sm tk-foto-btn">Sacar o adjuntar foto<input type="file" accept="image/*" multiple hidden data-tk-foto></label>
        <span class="muted small">Hasta ${MAX_FOTOS} fotos. Ayuda mucho al responsable.</span>
      </div>
      <div class="tk-minis" data-tk-previa hidden></div>
      <div class="alert alert-error" id="tk-nuevo-error" hidden></div>
      <div class="tk-acciones">
        <button class="btn" type="button" data-tk-cancelar>Cancelar</button>
        <button class="btn btn-primary" type="submit" id="tk-enviar">Enviar pedido</button>
      </div>
    </form>`;
}

let fotosNuevo = null;
function prepararForm(raiz) {
  const f = $('tk-nuevo-form');
  const err = $('tk-nuevo-error');
  const mostrarError = (m) => { err.textContent = m; err.hidden = !m; };
  fotosNuevo = selectorFotos(f.querySelector('[data-tk-foto]'), f.querySelector('[data-tk-previa]'), { max: MAX_FOTOS, alError: mostrarError });
  // Campos propios del área elegida (permiso de RRHH, marca y código de la heladera) y aviso de los 15 días.
  const actualizar = () => {
    const area = f.elements.area.value;
    f.querySelectorAll('[data-extra]').forEach((el) => { el.hidden = el.dataset.extra !== area; });
    const permiso = area === AREA_PERMISO;
    f.querySelector('[data-titulo-txt]').textContent = permiso ? 'Motivo' : '¿Qué pasa?';
    f.querySelector('[data-titulo-ayuda]').textContent = permiso ? '(opcional, ej.: trámite personal)' : '(en pocas palabras)';
    f.elements.titulo.placeholder = permiso ? 'Ej.: Trámite en el banco' : 'Ej.: Heladera de lácteos no enfría';
    const desde = f.elements.desde.value;
    $('tk-permiso-aviso').innerHTML = permiso && desde ? avisoPermisoHtml(anticipacion(hoyAsuncion(), desde), 'Lo estás pidiendo') : '';
  };
  f.addEventListener('change', actualizar);
  actualizar();
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const { persona, desde, hasta, ...datos } = Object.fromEntries(new FormData(f));
    if (!datos.area) return mostrarError('Elegí el área que tiene que atender el pedido.');
    if (datos.area === AREA_PERMISO) datos.permiso = { persona, desde, hasta };
    mostrarError('');
    const btn = $('tk-enviar');
    btn.disabled = true;
    btn.textContent = 'Enviando…';
    try {
      const { ticket } = await api('POST', 'tickets/nuevo', { ...datos, fotos: fotosNuevo.lista() });
      guardar('tk-nombre', datos.reporta.trim());
      guardar('tk-contacto', (datos.contacto || '').trim());
      marcarVisto(ticket);
      tk.form = false;
      tk.abierto = ticket.id;
      await cargarTickets(raiz, { ver: tk.ver });
      avisar(raiz, `Listo: se envió el pedido ${ticket.numero}. Te avisamos acá cuando lo tomen.`);
    } catch (e2) {
      mostrarError(e2.message);
      btn.disabled = false;
      btn.textContent = 'Enviar pedido';
    }
  });
  f.querySelector('[name="titulo"]').focus();
}

let fotosComentario = null;
function prepararDetalle(raiz) {
  const t = tk.datos.tickets.find((x) => x.id === tk.abierto);
  if (t) marcarVisto(t);
  const f = raiz.querySelector('[data-tk-comentar]');
  if (!f) return;
  const err = f.querySelector('[data-tk-error]');
  const mostrarError = (m) => { err.textContent = m; err.hidden = !m; };
  fotosComentario = selectorFotos(f.querySelector('[data-tk-foto]'), f.querySelector('[data-tk-previa]'), { max: MAX_FOTOS, yaTiene: () => t?.fotos?.length || 0, alError: mostrarError });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const reabrir = Boolean(e.submitter?.hasAttribute('data-reabrir'));
    const datos = Object.fromEntries(new FormData(f));
    mostrarError('');
    f.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    try {
      const { ticket } = await api('POST', 'tickets/comentar', { id: f.dataset.tkComentar, texto: datos.texto, nombre: datos.nombre, fotos: fotosComentario.lista(), reabrir });
      guardar('tk-nombre', datos.nombre.trim());
      marcarVisto(ticket);
      await cargarTickets(raiz, { ver: tk.ver });
      if (reabrir) avisar(raiz, `Se reabrió el pedido ${ticket.numero}.`);
    } catch (e2) {
      mostrarError(e2.message);
      f.querySelectorAll('button').forEach((b) => { b.disabled = false; });
    }
  });
}

function avisar(raiz, texto) {
  const el = document.createElement('div');
  el.className = 'alert alert-ok tk-aviso';
  el.setAttribute('role', 'status');
  el.textContent = texto;
  raiz.prepend(el);
}

// Clicks de la pestaña (un solo listener sobre la raíz).
export function prepararTickets(raiz) {
  raiz.addEventListener('click', (e) => {
    if (e.target.closest('[data-tk-nuevo]')) { tk.form = true; tk.abierto = null; pintar(raiz); return; }
    if (e.target.closest('[data-tk-cancelar]')) { tk.form = false; pintar(raiz); return; }
    const a = e.target.closest('[data-tk-abrir]');
    if (a) {
      tk.abierto = tk.abierto === a.dataset.tkAbrir ? null : a.dataset.tkAbrir;
      pintar(raiz);
      raiz.querySelector(`[data-tk-id="${CSS.escape(a.dataset.tkAbrir)}"]`)?.scrollIntoView({ block: 'nearest' });
    }
  });
}
