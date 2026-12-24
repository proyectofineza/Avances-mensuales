// Cada consulta en una página HTML sin JavaScript, para el navegador del asistente: los mismos datos que el JSON, en
// tablas, con los filtros en un formulario común. También la página de vinculación. Funciones puras.
import { PREGUNTAS, TODAS } from './consulta-pantallas.mjs';
import { parametros } from './consulta-parametros.mjs';
import { significado } from './consulta-campos.mjs';
import { celda, documento, esc, textoDe } from './consulta-exportar.mjs';

const SEPARADOR = 'En los números, el punto separa miles y la coma, decimales. «—» es sin dato, no cero. Los campos terminados en _pct son porcentajes.';
const esObjeto = (v) => v && typeof v === 'object' && !Array.isArray(v);
const vacio = (v) => v === null || v === undefined || v === '';
const url = (r, q = {}) => `/api/consulta/${r}?${new URLSearchParams({ ...q, formato: 'html' })}`;

// Un objeto: sus valores sueltos en una tabla; lo que tenga adentro, en secciones propias.
function bloque(r, titulo, v, nivel) {
  const h = Math.min(nivel, 5), nota = titulo ? significado(r, titulo) : null;
  const cab = titulo ? `<h${h}>${esc(titulo)}</h${h}>${nota ? `<p>${esc(nota)}</p>` : ''}` : '';
  if (Array.isArray(v)) {
    if (!v.length) return `${cab}<p>Ninguno.</p>`;
    if (!v.some(esObjeto)) return `${cab}<p class="v">${v.map((x) => esc(vacio(x) ? '—' : x)).join(' · ')}</p>`;
    const cols = [...new Set(v.flatMap((f) => Object.keys(f)))];
    // Una lista dentro de una fila va en renglones, para que no se pierda ningún dato.
    const interno = (x) => (Array.isArray(x) && x.some(esObjeto) ? `<td><ul>${x.map((y) => `<li>${esc(textoDe(y))}</li>`).join('')}</ul></td>` : celda(x && typeof x === 'object' ? textoDe(x) : x));
    return `${cab}<div class="t"><table><caption>${v.length} filas</caption><thead><tr>${cols.map((c) => `<th scope="col">${esc(c)}</th>`).join('')}</tr></thead><tbody>${v.map((f) => `<tr>${cols.map((c) => interno(f[c])).join('')}</tr>`).join('')}</tbody></table></div>`;
  }
  const sueltos = Object.entries(v).filter(([, x]) => !x || typeof x !== 'object'), dentro = Object.entries(v).filter(([, x]) => x && typeof x === 'object');
  const tabla = sueltos.length ? `<div class="t"><table><thead><tr><th scope="col">Campo</th><th scope="col">Valor</th><th scope="col">Qué es</th></tr></thead><tbody>${sueltos.map(([k, x]) => `<tr><th scope="row">${esc(k)}</th>${celda(x)}<td>${esc(significado(r, k) || '')}</td></tr>`).join('')}</tbody></table></div>` : '';
  return `${cab}${tabla}${dentro.map(([k, x]) => bloque(r, k, x, nivel + 1)).join('')}`;
}

function filtros(r, q) {
  const ps = parametros(r);
  if (!ps.length) return '';
  const campo = ({ name, description, required, schema }) => {
    const v = q[name] ?? '';
    const control = schema.enum
      ? `<select id="f-${name}" name="${name}"><option value="">Sin indicar</option>${schema.enum.map((o) => `<option${o === v ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`
      : `<input id="f-${name}" name="${name}" value="${esc(v)}"${required ? ' required' : ''}${schema.example ? ` placeholder="${esc(schema.example)}"` : ''} autocomplete="off">`;
    return `<div><label for="f-${name}">${name}</label>${control}<small>${esc(description)}</small></div>`;
  };
  return `<form method="get" action="/api/consulta/${r}"><h2>Filtros</h2><div class="f">${ps.map(campo).join('')}</div><input type="hidden" name="formato" value="html"><button>Consultar</button></form>`;
}

const pie = (r, q) => `<p><a href="/vincular">Todas las consultas</a> · <a href="${esc(`/api/consulta/${r}?${new URLSearchParams({ ...q, formato: 'json' })}`)}">Ver en JSON</a></p>`;

export function paginaConsulta(r, q, { datos, ...base }) {
  const { formato, ...pedido } = q;
  const corte = base.version ? `Ventas al ${esc(base.corte_empresa || 'sin dato')} · Minorista al ${esc(base.corte_minorista || 'sin dato')} · sucursales al ${esc(base.corte_sucursales || 'sin dato')} · publicación ${esc(base.version)}. Montos en guaraníes.` : `Al ${esc(base.generado)}.`;
  return documento(`${r} · Consulta ejecutiva FINEZA`, `<h1>${esc(r)}</h1><p>${esc(TODAS[r].que)}</p><p><b>${corte}</b> ${SEPARADOR}</p>
    ${base.desactualizado ? '<p class="mal">Estos datos son anteriores: no se pudo actualizar.</p>' : ''}${pie(r, pedido)}${filtros(r, pedido)}<section><h2>Datos</h2>${bloque(r, null, datos, 2)}</section>`);
}
export function paginaError(r, q, mensaje, status) {
  const { formato, ...pedido } = q;
  if (status === 401) return documento('Sin autorización · FINEZA', `<h1>Este navegador no está vinculado</h1><p>${esc(mensaje)}</p><p><a href="/vincular">Vincular este navegador</a></p>`);
  const conocida = r && Object.hasOwn(TODAS, r);
  return documento('Consulta ejecutiva FINEZA', `<h1>${esc(conocida ? r : 'Consulta ejecutiva')}</h1><p class="mal" role="alert">${esc(mensaje)}</p>${conocida ? pie(r, pedido) + filtros(r, pedido) : '<p><a href="/vincular">Todas las consultas</a></p>'}`);
}

// ---------- Vinculación ----------

const formulario = (titulo, texto, con, campos, boton) => `<form method="post" action="/vincular"><h2>${titulo}</h2><p>${texto}</p><input type="hidden" name="con" value="${con}"><div class="f">${campos}</div><button>${boton}</button></form>`;
export function paginaVincular({ error = '', aviso = '' } = {}) {
  return documento('Vincular el asistente · FINEZA', `<h1>Vincular este navegador</h1>
    <p>Autoriza a este navegador a leer la Consulta ejecutiva de FINEZA. Es solo lectura: no puede cargar, cambiar ni publicar nada, ni entrar al resto del portal.</p>
    ${error ? `<p class="mal" role="alert">${esc(error)}</p>` : ''}${aviso ? `<p class="bien" role="status">${esc(aviso)}</p>` : ''}
    ${formulario('Con una clave de consulta', 'La crea el administrador en Consulta ejecutiva → Claves para el asistente.', 'clave', '<div><label for="clave">Clave de consulta</label><input id="clave" name="clave" type="password" required autocomplete="off" spellcheck="false"></div>', 'Vincular con la clave')}
    ${formulario('O con tu usuario del portal', 'Solo administradores y usuarios de Solo lectura.', 'usuario', '<div><label for="ci">Cédula</label><input id="ci" name="ci" inputmode="numeric" required autocomplete="username"></div><div><label for="pin">PIN</label><input id="pin" name="pin" type="password" inputmode="numeric" required autocomplete="current-password"></div>', 'Vincular con mi usuario')}
    <p>Escribí los datos vos mismo en este formulario. No los pases por el chat.</p>`);
}
export function paginaVinculado(v) {
  const filas = Object.entries(TODAS).map(([r, x]) => `<tr><th scope="row"><a href="${esc(url(r))}">${esc(r)}</a></th><td>${esc(PREGUNTAS[r].join(' '))}</td><td>${esc(x.que)}</td></tr>`).join('');
  return documento('Consulta ejecutiva FINEZA', `<h1>Consulta ejecutiva FINEZA</h1>
    <p class="bien" role="status">Este navegador está vinculado como «${esc(v.nombre)}», en solo lectura, hasta el ${esc(v.limite.slice(0, 10))} como máximo. Si pasa 60 días sin usarse, hay que vincularlo de nuevo.</p>
    <h2>Qué consulta usar</h2><p>Elegí por la pregunta y abrí el enlace. Cada página trae los datos y sus filtros; también se puede armar la dirección a mano, por ejemplo <code>/api/consulta/cierre?mes=2026-11&amp;formato=html</code>. Con <code>formato=json</code> salen los mismos datos en JSON.</p>
    <div class="t"><table><thead><tr><th scope="col">Consulta</th><th scope="col">Preguntas que responde</th><th scope="col">Qué trae</th></tr></thead><tbody>${filas}</tbody></table></div>
    <h2>Cómo leer los datos</h2><ul><li>Decir siempre la fecha de corte. Minorista puede ir un día atrás.</li><li>Los ingresos fijos no son ventas: ya están sumados una sola vez en los totales que lo dicen.</li><li>Una venta «parcial» no se compara con un mes completo: usar la proyección.</li><li>«Sucursales en alerta» son las de alertas-portal; las de alertas son analíticas.</li><li>${SEPARADOR}</li></ul>
    <form method="post" action="/vincular"><h2>Desvincular</h2><p>Este navegador deja de tener acceso en el acto.</p><input type="hidden" name="con" value="salir"><button class="sec">Desvincular este navegador</button></form>`);
}

// ---------- Auditoría de la clave Directorio (/auditoria) ----------

export const paginaVincularAuditoria = ({ error = '' } = {}) => documento('Seguimiento de acceso · FINEZA', `<h1>Seguimiento de acceso del Directorio</h1>
    <p>Autoriza a este navegador a ver si la clave del Directorio funciona. No muestra ventas ni claves, y no cambia nada.</p>
    ${error ? `<p class="mal" role="alert">${esc(error)}</p>` : ''}
    <form method="post" action="/auditoria"><h2>Vincular</h2><p>Hace falta una clave con permiso de auditoría. La crea el administrador en Consulta ejecutiva → Seguimiento de una clave.</p><input type="hidden" name="con" value="clave"><div class="f"><div><label for="clave">Clave de auditoría</label><input id="clave" name="clave" type="password" required autocomplete="off" spellcheck="false"></div></div><button>Vincular</button></form>
    <p>Escribí la clave vos mismo en este formulario. No la pases por el chat.</p>`);
export const paginaAuditoria = (x) => {
  const { diagnostico: d, ...resto } = x;
  return documento('Seguimiento de acceso · FINEZA', `<h1>Seguimiento de acceso del Directorio</h1>
    <p class="${d.alerta ? 'mal' : 'bien'}" role="status"><b>${esc(d.estado)}</b> · alerta: ${d.alerta ? 'sí' : 'no'}. ${esc(d.detalle)}</p>
    <p>Horas de Paraguay. «—» es sin dato. <a href="/api/auditoria/directorio">Ver en JSON</a></p>${bloque('auditoria', null, resto, 1)}
    <form method="post" action="/auditoria"><h2>Desvincular</h2><p>Este navegador deja de ver el seguimiento en el acto.</p><input type="hidden" name="con" value="salir"><button class="sec">Desvincular este navegador</button></form>`);
};
