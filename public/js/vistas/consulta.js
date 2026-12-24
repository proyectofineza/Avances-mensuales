// Vista "Consulta ejecutiva" (admin y solo lectura): muestra en tablas lo mismo que responde /api/consulta.
// No calcula nada: todas las cuentas vienen del servidor (netlify/lib/consulta-datos.mjs).
import * as API from '../api.js';
import { textoCorte, fmtFecha, fmtFechaHora, fmtMiles, hoyAsuncion } from '../calc.js';
import { $, MES_CORTO, MES_LARGO, esc, handleError, isAdmin, showMsg } from './comun.js';

const f = { anio: '', mes: '', ciudad: '', supervisor: '', unidad: '', estado: '', buscar: '', desde: '', hasta: '', tipo: 'caida_monto', por: 'sucursal', detalle: 'mensual', parte: '1' };
let opciones = null;
let pedido = 0;
let claveNueva = null; // la clave recién creada: solo en memoria, hasta salir de la pantalla

const TIPOS = {
  ventas: 'Mayor venta', menor_venta: 'Menor venta', caida_monto: 'Mayor caída en guaraníes', crecimiento_monto: 'Mayor crecimiento en guaraníes', caida_interanual: 'Mayor caída porcentual', crecimiento_interanual: 'Mayor crecimiento porcentual', caida_mensual: 'Mayor caída contra el mes anterior',
  crecimiento_mensual: 'Mayor crecimiento contra el mes anterior', cumplimiento: 'Mejor cumplimiento', menor_cumplimiento: 'Menor cumplimiento', brecha: 'Mayor brecha con el objetivo',
};
const ESTADO_MES = { cerrado: 'Cierre', en_curso: 'Parcial', parcial: 'Parcial', sin_datos: 'Sin datos' };
const TIPO_ALERTA = {
  riesgo_objetivo: 'Riesgo de objetivo', caida_interanual: 'Caída interanual', sin_venta_reciente: 'Sin venta reciente', pierde_participacion: 'Pierde participación', bajo_piso: 'Bajo el piso', dias_incoherentes: 'Días incoherentes',
  minorista_no_coincide: 'Minorista no coincide', dia_incompleto: 'Día incompleto', mes_parcial: 'Mes parcial', cierre_sin_marcar: 'Cierre sin marcar', cerrada_con_ventas: 'Cerrada con ventas',
  sin_movimiento: 'Sin movimiento', corte_adelantado: 'Fecha de corte', dias_sin_cargar: 'Días sin cargar', sucursal_nueva: 'Sucursal nueva', datos_incompletos: 'Datos incompletos', nombre_duplicado: 'Nombre parecido',
};
const NIVEL = { alto: 'risk', medio: 'warn', bajo: 'off' };

const nombreMes = (m) => (m ? `${MES_LARGO[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}` : '—');
const mesCorto = (m) => `<span style="white-space:nowrap">${MES_CORTO[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}</span>`;
const gs = (v) => (v === null || v === undefined ? '<span class="muted">sin dato</span>' : v < 0 ? `−${fmtMiles(-v)}` : fmtMiles(v));
const pc = (v) => (v === null || v === undefined ? '<span class="muted">—</span>' : `${v.toLocaleString('es-PY', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`);
const va = (v) => (v === null || v === undefined ? '<span class="muted">—</span>' : `<b class="${v >= 0 ? 'var-pos' : 'var-neg'}">${v >= 0 ? '+' : '−'}${pc(Math.abs(v))}</b>`);

// cols: [[título, fila → html, numérica?]]
function tabla(titulo, cols, filas, vacio = 'No hay datos con estos filtros.') {
  if (!filas.length) return `<p class="muted">${vacio}</p>`;
  return `<div class="table-wrap ce-tabla" tabindex="0" role="region" aria-label="${esc(titulo)}"><table>
    <caption class="ce-caption">${esc(titulo)}</caption>
    <thead><tr>${cols.map(([t, , n]) => `<th scope="col"${n ? ' class="r"' : ''}>${esc(t)}</th>`).join('')}</tr></thead>
    <tbody>${filas.map((x) => `<tr>${cols.map(([, fn, n], i) => (i ? `<td${n ? ' class="r"' : ''}>${fn(x)}</td>` : `<th scope="row">${fn(x)}</th>`)).join('')}</tr>`).join('')}</tbody>
  </table></div>`;
}
function tarjeta(id, titulo, sub, cuerpo, recurso, params, extra = '') {
  const url = (formato) => `/api/${API.rutaConsulta(recurso, { ...params, formato })}`;
  return `<section class="card" id="ce-${id}" aria-labelledby="ce-${id}-t">
    <div class="card-head"><div><h2 id="ce-${id}-t">${titulo}</h2><p class="muted small">${sub}</p></div>
      <div class="exportar"><a class="btn btn-sm" href="${esc(url('csv'))}" download>CSV</a><a class="btn btn-sm" href="${esc(url())}" download="consulta-${recurso}.json">JSON</a></div></div>
    ${extra}${cuerpo}</section>`;
}

const opcion = (v, t, sel) => `<option value="${esc(v)}"${v === sel ? ' selected' : ''}>${esc(t)}</option>`;
function pintarFiltros() {
  const o = opciones;
  const meses = [...new Set([...Object.keys(o.meses_sucursales), ...o.meses_empresa])].sort();
  if (!f.anio) { const m = Object.keys(o.meses_sucursales).sort().at(-1) || meses.at(-1) || hoyAsuncion(); f.anio = m.slice(0, 4); f.mes = m.slice(5, 7); }
  const delAnio = meses.filter((m) => m.startsWith(f.anio)).map((m) => m.slice(5));
  if (f.mes && f.mes !== 'rango' && !delAnio.includes(f.mes)) f.mes = delAnio.at(-1) || '';
  if (f.mes === 'rango' && !f.desde) { f.desde = delAnio.length ? `${f.anio}-${delAnio[0]}` : meses[0]; const cerrados = delAnio.filter((m) => o.meses_sucursales[`${f.anio}-${m}`]?.estado === 'cerrado'); f.hasta = cerrados.length ? `${f.anio}-${cerrados.at(-1)}` : f.desde; }
  $('ce-filtros').innerHTML = `
    <div><label for="ce-anio">Año</label><select id="ce-anio" data-ce="anio">${[...new Set(meses.map((m) => m.slice(0, 4)))].reverse().map((a) => opcion(a, a, f.anio)).join('')}</select></div>
    <div><label for="ce-mes">Mes</label><select id="ce-mes" data-ce="mes">${opcion('', 'Todo el año (meses cerrados)', f.mes)}${delAnio.map((m) => opcion(m, MES_LARGO[Number(m) - 1], f.mes)).join('')}${opcion('rango', 'Elegir desde y hasta', f.mes)}</select></div>
    ${f.mes === 'rango' ? ['desde', 'hasta'].map((k) => `<div><label for="ce-${k}">${k === 'desde' ? 'Desde' : 'Hasta'}</label><select id="ce-${k}" data-ce="${k}">${meses.slice().reverse().map((m) => opcion(m, nombreMes(m), f[k])).join('')}</select></div>`).join('') : ''}
    <div><label for="ce-unidad">Unidad</label><select id="ce-unidad" data-ce="unidad">${opcion('', 'Todas', f.unidad)}${o.unidades.map((u) => opcion(u.id, u.nombre, f.unidad)).join('')}</select></div>
    <div><label for="ce-ciudad">Ciudad</label><select id="ce-ciudad" data-ce="ciudad">${opcion('', 'Todas', f.ciudad)}${o.ciudades.map((x) => opcion(x, x, f.ciudad)).join('')}</select></div>
    <div><label for="ce-supervisor">Supervisor</label><select id="ce-supervisor" data-ce="supervisor">${opcion('', 'Todos', f.supervisor)}${o.supervisores.map((x) => opcion(x, x, f.supervisor)).join('')}</select></div>
    <div><label for="ce-estado">Estado</label><select id="ce-estado" data-ce="estado">${[['', 'Todas'], ['activa', 'Activas'], ['nueva', 'Nuevas'], ['cerrada', 'Cerradas'], ['sin_movimiento', 'Sin movimiento']].map(([k, t]) => opcion(k, t, f.estado)).join('')}</select></div>
    <div><label for="ce-buscar">Sucursal</label><input id="ce-buscar" data-ce="buscar" type="search" list="ce-sucursales" value="${esc(f.buscar)}" placeholder="Todas" autocomplete="off">
      <datalist id="ce-sucursales">${o.sucursales.map((s) => `<option value="${esc(s.sucursal)}">`).join('')}</datalist></div>`;
}

const mesElegido = () => (f.mes === 'rango' ? '' : f.mes ? `${f.anio}-${f.mes}` : '');

export function setupConsulta() {
  $('ce-recargar').addEventListener('click', () => { opciones = null; loadConsulta(); });
  $('ce-filtros').addEventListener('submit', (e) => e.preventDefault());
  const cambio = (e) => { const k = e.target.dataset.ce; if (!k) return; f[k] = e.target.value.trim();
    if (k !== 'parte') f.parte = '1';
    if (k === 'desde' && f.hasta < f.desde) f.hasta = f.desde;
    if (k === 'hasta' && f.desde > f.hasta) f.desde = f.hasta;
    loadConsulta();
  };
  $('ce-filtros').addEventListener('change', cambio);
  $('ce-contenido').addEventListener('change', cambio);
  $('ce-contenido').addEventListener('click', (e) => { const b = e.target.closest('[data-ce-suc]'); if (b) { f.buscar = b.dataset.ceSuc; loadConsulta().then(() => $('ce-ficha')?.scrollIntoView({ block: 'start' })); } });
  $('ce-exportar').addEventListener('click', exportar);
  $('ce-exp-modo').addEventListener('change', (e) => { $('ce-ver').href = `/api/consulta/ver${e.target.value === 'completo' ? '?modo=completo' : ''}`; });
  // La clave recién creada no queda en la página al salir de la pantalla.
  window.addEventListener('hashchange', () => { if (claveNueva && !location.hash.startsWith('#consulta')) { claveNueva = null; document.querySelector('.ce-clave')?.remove(); } });
  if (isAdmin()) { $('ce-admin').addEventListener('click', onAdmin); $('ce-admin').addEventListener('submit', onAdminSubmit); }
}

async function exportar() {
  const b = $('ce-exportar'), texto = b.textContent;
  b.disabled = true; b.textContent = 'Preparando…'; $('ce-exp-msg').hidden = true;
  try {
    const { nombre, blob } = await API.exportarConsulta({ modo: $('ce-exp-modo').value, formato: $('ce-exp-formato').value });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: nombre });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60e3);
    showMsg($('ce-exp-msg'), `Listo: ${nombre}`, true);
  } catch (err) { handleError(err, $('ce-exp-msg')); } finally { b.disabled = false; b.textContent = texto; }
}

export async function loadConsulta() {
  const n = ++pedido;
  $('ce-msg').hidden = true;
  try {
    if (!opciones) { const r = await API.getConsulta('filtros'); if (n !== pedido) return; opciones = r.datos; if (isAdmin()) pintarAdmin(); }
    pintarFiltros();
    const mes = mesElegido();
    const periodo = f.mes === 'rango' ? { desde: f.desde, hasta: f.hasta } : mes ? { mes } : { anio: f.anio };
    const unMes = f.mes === 'rango' ? { mes: f.hasta } : periodo; // la ficha y la tabla de sucursales son de un mes
    const suc = { ciudad: f.ciudad, supervisor: f.supervisor };
    const hayMes = f.mes === 'rango' ? Boolean(opciones.meses_sucursales[f.hasta]) : mes ? Boolean(opciones.meses_sucursales[mes]) : Object.keys(opciones.meses_sucursales).some((m) => m.startsWith(f.anio));
    const pRank = { tipo: mes || !f.tipo.includes('mensual') ? f.tipo : 'ventas', por: f.por, ...periodo, ...suc, estado: f.estado === 'nueva' ? 'nueva' : '', limite: 200 };
    const pSuc = { ...unMes, ...suc, estado: f.estado || 'todas' };
    const pHist = { ...(f.detalle === 'diario' ? unMes : periodo), ...suc, estado: f.estado || 'todas', buscar: f.buscar, detalle: f.detalle, desde_fila: f.parte };
    const pedir = (r, p) => API.getConsulta(r, p).then((x) => x, (err) => { if (err.status === 401) throw err; return { error: err.message }; });
    const [empresa, lista, ranking, ficha, alertas, tickets, analisis, historico] = await Promise.all([
      pedir('empresa', { ...periodo, unidad: f.unidad }), hayMes ? pedir('sucursales', { ...pSuc, campos: 'todos' }) : null, hayMes ? pedir('ranking', pRank) : null,
      f.buscar ? pedir('sucursal', { buscar: f.buscar, ...unMes }) : null, pedir('alertas', { limite: 200 }), pedir('tickets', {}),
      hayMes ? pedir('analisis', { ...periodo, ...suc }) : null, hayMes ? pedir('historico', pHist) : null,
    ]);
    if (n !== pedido) return;
    const g = [empresa, lista, alertas].find((x) => x?.version);
    if (g) $('ce-sub').textContent = `Publicación ${g.version} · unidades al ${g.corte_empresa ? textoCorte({ corte: g.corte_empresa, corteMin: g.corte_minorista }) : 'sin dato'} · sucursales al ${fmtFecha(g.corte_sucursales) || 'sin dato'} · publicado el ${fmtFechaHora(g.publicado_en) || 'sin dato'}`;
    $('ce-contenido').innerHTML = [
      f.buscar && fichaHtml(ficha, unMes), empresaHtml(empresa, periodo), hayMes && analisisHtml(analisis, { ...periodo, ...suc }), hayMes && rankingHtml(ranking, pRank), hayMes && sucursalesHtml(lista, pSuc), hayMes && historicoHtml(historico, pHist), alertasHtml(alertas), ticketsHtml(tickets),
    ].filter(Boolean).join('');
  } catch (err) {
    if (n === pedido) { handleError(err, $('ce-msg')); if (!opciones) $('ce-contenido').innerHTML = ''; }
  }
}

const error = (r) => `<p class="muted">${esc(r?.error || 'No se pudo cargar.')}</p>`;

function fichaHtml(r, periodo) {
  const p = { buscar: f.buscar, ...periodo };
  const d = r?.datos;
  if (!d) return tarjeta('ficha', esc(f.buscar), 'Ficha de la sucursal', error(r), 'sucursal', p);
  const dato = (t, v) => `<div><dt>${t}</dt><dd>${v}</dd></div>`;
  const chip = d.estado === 'cerrada' ? '<span class="chip off">Cerrada</span>' : d.nueva ? '<span class="chip warn">Nueva</span>' : '';
  const resumen = `<dl class="ce-datos">
    ${dato(d.tipo_venta === 'cierre' ? 'Venta del mes (cierre)' : `Venta parcial al ${fmtFecha(d.corte)}`, gs(d.venta))}${dato('Objetivo', gs(d.objetivo))}${dato('Avance', pc(d.avance_pct))}
    ${d.tipo_venta === 'cierre' ? '' : dato('Proyección al cierre', gs(d.proyeccion))}${dato('Brecha con el objetivo', gs(d.brecha))}
    ${dato(`${d.base_comparacion === 'proyeccion' ? 'Proyección' : 'Venta'} contra ${nombreMes(`${Number(d.mes.slice(0, 4)) - 1}${d.mes.slice(4)}`)}`, `${va(d.variacion_anual_pct)} <small>(${gs(d.venta_anio_anterior)})</small>`)}
    ${dato('Mejor mes del año', d.mejor_mes ? `${nombreMes(d.mejor_mes.mes)} <small>(${gs(d.mejor_mes.venta)})</small>` : '—')}${dato('Peor mes del año', d.peor_mes ? `${nombreMes(d.peor_mes.mes)} <small>(${gs(d.peor_mes.venta)})</small>` : '—')}
    ${dato('Acumulado comparable (meses cerrados)', d.acumulado_anual ? `${gs(d.acumulado_anual.venta)} ${va(d.acumulado_anual.variacion_pct)}` : '—')}
  ${d.venta_diaria_necesaria != null ? dato('Falta vender por día', gs(d.venta_diaria_necesaria)) : ''}
    ${d.dia_a_dia ? `${dato(`Venta del ${fmtFecha(d.dia_a_dia.dia)}`, `${gs(d.dia_a_dia.venta_dia)} <small>(día anterior ${gs(d.dia_a_dia.venta_dia_anterior)})</small>`)}${dato('Promedio por día', gs(d.dia_a_dia.venta_diaria_promedio))}${dato('Días con venta', `${d.dia_a_dia.dias_con_venta} de ${d.dia_a_dia.dias_operados}`)}
    ${d.dia_a_dia.mejor_dia ? dato('Mejor día del mes', `${fmtFecha(d.dia_a_dia.mejor_dia)} <small>(${gs(d.dia_a_dia.mejor_dia_venta)})</small>`) + dato('Peor día con venta', `${fmtFecha(d.dia_a_dia.peor_dia)} <small>(${gs(d.dia_a_dia.peor_dia_venta)})</small>`) : ''}` : ''}
    ${d.tendencia?.hasta_mes ? dato('Últimos 3, 6 y 12 meses cerrados vs. año ant.', [3, 6, 12].map((k) => va(d.tendencia[`variacion_${k}_meses_pct`])).join(' · ')) : ''}
  </dl>${d.avisos.length ? `<p class="muted small">${d.avisos.map(esc).join(' ')}</p>` : ''}`;
  const hist = tabla(`Histórico mensual de ${d.sucursal}`, [['Mes', (x) => nombreMes(x.mes)], ['Dato', (x) => (x.tipo_venta === 'cierre' ? 'Cierre' : 'Parcial')], ['Venta (Gs.)', (x) => gs(x.venta), 1], ['Objetivo (Gs.)', (x) => gs(x.objetivo), 1], ['Avance', (x) => pc(x.avance_pct), 1], ['vs. año ant.', (x) => va(x.variacion_anual_pct), 1]], [...d.historico_mensual].reverse());
  const dia = d.ventas_diarias?.length ? `<details><summary>Venta día por día de ${nombreMes(d.mes)}</summary>${tabla(`Venta diaria de ${d.sucursal}`, [['Fecha', (x) => fmtFecha(x.fecha)], ['Venta (Gs.)', (x) => gs(x.venta), 1]], d.ventas_diarias)}</details>` : '';
  return tarjeta('ficha', `${esc(d.sucursal)} ${chip}`, `${esc(d.ciudad)} · ${esc(d.supervisor)} · ${nombreMes(d.mes)}`, resumen + hist + dia, 'sucursal', p);
}

function empresaHtml(r, periodo) {
  const p = { ...periodo, unidad: f.unidad };
  const d = r?.datos;
  if (!d) return tarjeta('empresa', 'Unidades de negocio', '', error(r), 'empresa', p);
  const cuerpo = tabla('Ventas por unidad y mes', [
    ['Unidad', (x) => `${esc(x.nombre)}${x.referencial ? ' <span class="chip off">Referencial</span>' : ''}`], ['Mes', (x) => mesCorto(x.mes)], ['Dato', (x) => `${ESTADO_MES[x.estado_mes]}${x.corte && x.estado_mes !== 'cerrado' ? ` al ${fmtFecha(x.corte)}` : ''}`],
    ['Venta (Gs.)', (x) => gs(x.venta), 1], ['Objetivo (Gs.)', (x) => gs(x.objetivo), 1], ['Avance', (x) => pc(x.avance_pct), 1], ['Proyección (Gs.)', (x) => (x.proyeccion === null ? '—' : gs(x.proyeccion)), 1], ['Brecha (Gs.)', (x) => gs(x.brecha), 1],
    ['vs. año ant.', (x) => va(x.variacion_anual_pct), 1], ['vs. mes ant.', (x) => va(x.variacion_mensual_pct), 1],
  ], d.meses);
  const extremos = !f.mes && d.resumen.some((x) => x.mejor_mes) ? tabla('Mejor y peor mes cerrado del año', [['Unidad', (x) => esc(x.nombre)], ['Mejor mes', (x) => (x.mejor_mes ? nombreMes(x.mejor_mes.mes) : '—')], ['Venta (Gs.)', (x) => gs(x.mejor_mes?.venta), 1], ['Peor mes', (x) => (x.peor_mes ? nombreMes(x.peor_mes.mes) : '—')], ['Venta (Gs.)', (x) => gs(x.peor_mes?.venta), 1], ['Acumulado contra el año anterior', (x) => va(x.acumulado_cerrado?.variacion_anual_pct), 1]], d.resumen) : '';
  const a = d.actual;
  const dias = a ? `<details><summary>Días operativos, venta diaria necesaria e ingresos fijos al ${fmtFecha(a.corte)}</summary>
    ${tabla('Días operativos por unidad', [['Unidad', (x) => esc(x.nombre)], ['Días que usa el portal', (x) => `${x.dias_operados} de ${x.dias_mes}`, 1], ['Días según las reglas', (x) => `${x.dias_operados_segun_reglas} de ${x.dias_mes_segun_reglas}`, 1], ['Falta vender por día (Gs.)', (x) => (x.venta_diaria_necesaria === null ? '—' : gs(x.venta_diaria_necesaria)), 1], ['Ventas incorporadas hasta', (x) => fmtFecha(x.ventas_incorporadas_hasta) || '—', 1]], a.unidades)}
    <p>Ingresos fijos (no son ventas): <b>${gs(a.ingresos_fijos.total)}</b>. Total con ingresos fijos: <b>${gs(a.total_con_ingresos_fijos.monto)}</b>, ${pc(a.total_con_ingresos_fijos.avance_pct)} del objetivo.</p></details>` : '';
  return tarjeta('empresa', 'Unidades de negocio', 'Ventas sin ingresos fijos. Baratote es Mayorista más Minorista. En un mes sin cerrar, las comparaciones usan la proyección.', cuerpo + extremos + dias, 'empresa', p);
}

const botonSuc = (x) => `<button type="button" class="btn-link" data-ce-suc="${esc(x.sucursal)}">${esc(x.sucursal)}</button>${x.nueva ? ' <span class="chip warn">Nueva</span>' : ''}${x.estado === 'cerrada' ? ' <span class="chip off">Cerrada</span>' : x.estado === 'sin_movimiento' ? ' <span class="chip off">Sin movimiento</span>' : ''}`;

function rankingHtml(r, p) {
  const controles = `<div class="ce-filtros ce-ranking">
    <div><label for="ce-tipo">Ordenar por</label><select id="ce-tipo" data-ce="tipo">${Object.entries(TIPOS).filter(([k]) => f.mes || !k.includes('mensual')).map(([k, t]) => opcion(k, t, p.tipo)).join('')}</select></div>
    <div><label for="ce-por">Agrupar por</label><select id="ce-por" data-ce="por">${[['sucursal', 'Sucursal'], ['ciudad', 'Ciudad'], ['supervisor', 'Supervisor']].map(([k, t]) => opcion(k, t, f.por)).join('')}</select></div></div>`;
  const d = r?.datos;
  if (!d) return tarjeta('ranking', 'Ranking', '', error(r), 'ranking', p, controles);
  const parcial = d.estado_periodo !== 'cerrado';
  const cuerpo = tabla(TIPOS[d.tipo], [
    ['Puesto', (x) => x.puesto], [{ sucursal: 'Sucursal', ciudad: 'Ciudad', supervisor: 'Supervisor' }[d.por], (x) => (d.por === 'sucursal' ? botonSuc(x) : esc(x[d.por]))],
    [parcial ? 'Venta parcial (Gs.)' : 'Venta (Gs.)', (x) => gs(x.venta), 1], ...(parcial ? [['Proyección (Gs.)', (x) => gs(x.proyeccion), 1]] : []), ['Objetivo (Gs.)', (x) => gs(x.objetivo), 1], ['Cumplimiento', (x) => pc(x.cumplimiento_pct), 1], ['Brecha (Gs.)', (x) => gs(x.brecha), 1], ['Diferencia con el año ant. (Gs.)', (x) => gs(x.diferencia_anual), 1], ['vs. año ant.', (x) => va(x.variacion_anual_pct), 1],
  ], d.ranking, d.sin_dato.cantidad ? 'Ninguna tiene todos los datos que hacen falta para este orden. Para comparar varios meses, elegí meses cerrados.' : undefined);
  const desde = nombreMes(d.periodo.desde), hasta = nombreMes(d.periodo.hasta);
  return tarjeta('ranking', 'Ranking', `${desde === hasta ? desde : `${desde} a ${hasta}`}, solo activas. ${esc(d.criterio)}${d.sin_dato.cantidad ? ` ${d.sin_dato.cantidad} sin dato para este orden.` : ''}`, cuerpo, 'ranking', p, controles);
}

function sucursalesHtml(r, params) {
  const p = { ...params, campos: 'todos' };
  const d = r?.datos;
  if (!d) return tarjeta('sucursales', 'Sucursales', '', error(r), 'sucursales', p);
  const cerrado = d.estado_mes === 'cerrado';
  return tarjeta('sucursales', 'Sucursales', `${d.cantidad} sucursales · ${f.mes && f.mes !== 'rango' ? '' : 'último mes con datos: '}${nombreMes(d.mes)} · ${cerrado ? 'cierre del mes' : `venta parcial al ${fmtFecha(d.corte)}; brecha y comparaciones con la proyección`}`, tabla(`Sucursales en ${nombreMes(d.mes)}`, [
    ['Sucursal', botonSuc], ['Ciudad', (x) => esc(x.ciudad)], ['Supervisor', (x) => esc(x.supervisor)], ['Venta (Gs.)', (x) => gs(x.venta), 1], ['Objetivo (Gs.)', (x) => gs(x.objetivo), 1], ['Avance', (x) => pc(x.avance_pct), 1],
    ...(cerrado ? [] : [['Proyección (Gs.)', (x) => gs(x.proyeccion), 1], ['Falta vender por día (Gs.)', (x) => (x.venta_diaria_necesaria === null ? '—' : gs(x.venta_diaria_necesaria)), 1]]), ['Brecha (Gs.)', (x) => gs(x.brecha), 1], ['vs. año ant.', (x) => va(x.variacion_anual_pct), 1], ['vs. mes ant.', (x) => va(x.variacion_mensual_pct), 1],
  ], d.sucursales), 'sucursales', p);
}

const GRUPO = { mismas_sucursales: 'Mismas sucursales', aperturas: 'Aperturas', cierres: 'Cierres', datos_incompletos: 'Con meses sin dato' };
function analisisHtml(r, p) {
  const d = r?.datos;
  if (!d) return tarjeta('analisis', 'Qué explica el resultado', '', error(r), 'analisis', p);
  const { perdida: x, mismas_sucursales: m } = d;
  const frase = x.total === null ? '<p class="muted">No hay meses completos en los dos años para comparar.</p>' : x.sucursales_en_caida
    ? `<p>${x.sucursales_en_caida} sucursales vendieron menos que el año anterior: <b class="var-neg">Gs. ${gs(-x.total)}</b> en total. <b>${x.sucursales_que_explican_80}</b> explican el 80% de esa pérdida. Las que crecieron sumaron <b class="var-pos">Gs. ${gs(d.crecimiento.total)}</b>.</p>` : '<p>Ninguna sucursal comparable vendió menos que el año anterior.</p>';
  const donde = [['Sucursal', botonSuc], ['Ciudad', (s) => esc(s.ciudad)], ['Supervisor', (s) => esc(s.supervisor)]];
  const lista = (titulo, l, cols) => `<details><summary>${titulo}: ${l.length}</summary>${tabla(titulo, [...donde, ...cols], l, 'Ninguna.')}</details>`;
  const cuerpo = frase + tabla('Sucursales que explican el 80% de la pérdida', [['Puesto', (s) => s.puesto], ...donde, ['Diferencia (Gs.)', (s) => gs(s.diferencia), 1], ['Variación', (s) => va(s.variacion_pct), 1], ['Parte de la pérdida', (s) => pc(s.parte_de_la_perdida_pct), 1], ['Acumulado', (s) => pc(s.acumulado_pct), 1]], x.detalle, 'No hay pérdida que repartir.')
    + `<details><summary>Mismas sucursales, aperturas y cierres${m.grupos[0].variacion_pct === null ? '' : `: ${va(m.grupos[0].variacion_pct)}`}</summary>${tabla('Mismas sucursales, aperturas y cierres', [['Grupo', (g) => `${GRUPO[g.grupo]} <small class="muted">${esc(g.que)}</small>`], ['Sucursales', (g) => g.sucursales, 1], ['Venta (Gs.)', (g) => gs(g.venta), 1], ['Año anterior (Gs.)', (g) => gs(g.venta_anio_anterior), 1], ['Diferencia (Gs.)', (g) => gs(g.diferencia), 1]], m.grupos)}</details>`
    + `<p class="muted small" style="margin:18px 0 0">Tendencias a ${nombreMes(d.tendencias_hasta)}, el último mes cerrado:</p>`
    + lista('Tres meses o más seguidos en caída', d.tres_meses_en_caida, [['Meses seguidos', (s) => s.meses, 1], ['Últimos 3 meses vs. año ant.', (s) => va(s.variacion_3_meses_pct), 1]])
    + lista('En recuperación', d.en_recuperacion, [['Meses sobre el año ant.', (s) => s.meses, 1], ['Últimos 3 meses vs. año ant.', (s) => va(s.variacion_3_meses_pct), 1]])
    + lista('Por debajo de su promedio', d.bajo_su_promedio, [['Promedio últimos 3 (Gs.)', (s) => gs(s.promedio_ultimos_3), 1], ['Su promedio (Gs.)', (s) => gs(s.promedio_historico), 1], ['Diferencia', (s) => va(s.contra_promedio_pct), 1]])
    + `<details><summary>Venta por día de la semana</summary>${tabla('Venta por día de la semana', [['Día', (s) => esc(s.dia)], ['Días contados', (s) => s.dias_contados, 1], ['Venta promedio (Gs.)', (s) => gs(s.venta_promedio), 1], ['Peso en la semana', (s) => pc(s.peso_en_la_semana_pct), 1]], d.dia_de_la_semana, 'Solo para el total de sucursales: quitá los filtros de ciudad y supervisor.')}</details>`;
  return tarjeta('analisis', 'Qué explica el resultado', `${nombreMes(d.periodo.desde)} a ${nombreMes(d.periodo.hasta)}, contra los mismos meses del año anterior. ${esc(d.aviso || 'Solo meses cerrados.')}`, cuerpo, 'analisis', p);
}

function historicoHtml(r, p) {
  const controles = `<div class="ce-filtros ce-ranking"><div><label for="ce-detalle">Ver</label><select id="ce-detalle" data-ce="detalle">${opcion('mensual', 'Mes por mes', f.detalle)}${opcion('diario', 'Día por día (un mes)', f.detalle)}</select></div>
    ${r?.datos?.cantidad > r?.datos?.filas?.length ? `<div><label for="ce-parte">Filas</label><select id="ce-parte" data-ce="parte">${Array.from({ length: Math.ceil(r.datos.cantidad / 250) }, (_, i) => opcion(String(i * 250 + 1), `${i * 250 + 1} a ${Math.min((i + 1) * 250, r.datos.cantidad)}`, f.parte)).join('')}</select></div>` : ''}</div>`;
  const d = r?.datos;
  const { desde_fila, ...todo } = p; // el archivo va completo
  if (!d) return tarjeta('historico', 'Histórico por sucursal', '', error(r), 'historico', todo, controles);
  const diario = d.detalle === 'diario';
  const cols = diario ? [['Fecha', (x) => fmtFecha(x.fecha)], ['Sucursal', botonSuc], ['Venta (Gs.)', (x) => gs(x.venta), 1]]
    : [['Mes', (x) => mesCorto(x.mes)], ['Sucursal', botonSuc], ['Dato', (x) => (x.tipo_venta === 'cierre' ? 'Cierre' : 'Parcial')], ['Venta (Gs.)', (x) => gs(x.venta), 1], ['Objetivo (Gs.)', (x) => gs(x.objetivo), 1], ['vs. año ant.', (x) => va(x.variacion_anual_pct), 1]];
  return tarjeta('historico', 'Histórico por sucursal', `${fmtMiles(d.cantidad)} registros. ${diario ? nombreMes(d.mes) : `${nombreMes(d.periodo.desde)} a ${nombreMes(d.periodo.hasta)}`}. El CSV los trae todos.`, tabla('Histórico por sucursal', cols, d.filas), 'historico', todo, controles);
}

function alertasHtml(r) {
  const d = r?.datos;
  if (!d) return tarjeta('alertas', 'Alertas', '', error(r), 'alertas', {});
  return tarjeta('alertas', 'Alertas de riesgo y datos', `${d.total} en total. Solo avisan: no cambian ningún dato cargado.`, tabla('Alertas', [
    ['Alerta', (x) => esc(TIPO_ALERTA[x.tipo] || x.tipo)], ['Nivel', (x) => `<span class="chip ${NIVEL[x.nivel]}">${esc(x.nivel)}</span>`], ['Dónde', (x) => (x.sucursal ? botonSuc(x) : esc(opciones.unidades.find((u) => u.id === x.unidad)?.nombre || 'General'))], ['Detalle', (x) => esc(x.detalle)],
  ], d.alertas, 'No hay alertas.'), 'alertas', { limite: 300 });
}

function ticketsHtml(r) {
  const d = r?.datos;
  if (!d) return tarjeta('tickets', 'Tickets por departamento', '', error(r), 'tickets', {});
  return tarjeta('tickets', 'Tickets por departamento', `${d.abiertos} abiertos, ${d.vencidos} vencidos. Solo cantidades, aparte de las ventas.`, tabla('Tickets por departamento, estado y urgencia', [
    ['Departamento', (x) => esc(x.departamento)], ['Abiertos', (x) => x.por_estado.abierto, 1], ['En curso', (x) => x.por_estado.en_curso, 1], ['En espera', (x) => x.por_estado.en_espera, 1], ['Vencidos', (x) => x.vencidos, 1],
    ['Urgentes', (x) => x.abiertos_por_urgencia.urgente, 1], ['Media', (x) => x.abiertos_por_urgencia.media, 1], ['Baja', (x) => x.abiertos_por_urgencia.baja, 1], ['Resueltos en 30 días', (x) => x.resueltos_30_dias, 1],
  ], d.departamentos), 'tickets', {});
}

// ---------- Administración: claves del asistente y reglas operativas ----------

let claves = [], vinculaciones = [], registro = [];
const MOTIVO = { clave_vencida: 'clave vencida', clave_revocada: 'clave revocada', vinculacion_vencida: 'vinculación vencida', vinculacion_revocada: 'navegador desvinculado', usuario_sin_acceso: 'usuario sin acceso', sin_permiso: 'sin permiso para eso' };
const evento = (e, vacio = 'Sin registro') => (e ? `${fmtFechaHora(e.fecha)}<br><span class="muted small">HTTP ${esc(e.http)} · ${esc(e.recurso)}${e.motivo ? ` · ${esc(MOTIVO[e.motivo] || e.motivo)}` : ''} · ${e.via === 'navegador' ? 'navegador vinculado' : 'clave directa'}</span>` : vacio);
const ESTADO_VINCULO = { activa: 'activo', vencida: 'vencido', revocada: 'desvinculado', 'sin clave': 'clave vencida o revocada', 'sin usuario': 'usuario sin acceso' };
async function pintarAdmin() {
  try { const [a, b] = await Promise.all([API.getClaves(), API.getRegistroConsulta().catch(() => ({ registro: [] }))]); claves = a.claves; vinculaciones = a.vinculaciones; registro = b.registro; } catch (err) { handleError(err, $('ce-msg')); return; }
  const est = { activa: 'ok', vencida: 'warn', revocada: 'off' };
  const seguibles = claves.filter((x) => x.permiso === 'consulta' && x.estado === 'activa' && !x.reemplazadaPor);
  const rg = opciones.reglas;
  const uns = opciones.unidades.filter((u) => ['may', 'min', 'fgl', 'fbt'].includes(u.id));
  $('ce-admin').innerHTML = `
    <section class="card" aria-labelledby="ce-claves-t">
      <div class="card-head"><div><h2 id="ce-claves-t">Claves para el asistente</h2><p class="muted small">Permiten consultar estos datos sin usuario ni PIN. No cambian nada y no abren el resto del portal.</p></div></div>
      ${claveNueva ? `<div class="alert alert-ok ce-clave"><p><b>Copiala ahora: no se vuelve a mostrar.</b> Guardala en la autenticación del asistente, nunca en una instrucción ni en una dirección.</p>
        <code id="ce-clave-valor">${esc(claveNueva)}</code><div class="exportar"><button class="btn btn-sm" type="button" data-ce-clave="copiar">Copiar</button><button class="btn btn-sm" type="button" data-ce-clave="ocultar">Ya la guardé</button></div></div>` : ''}
      <form class="ce-filtros" id="ce-clave-form"><div><label for="ce-clave-nombre">Para quién es</label><input id="ce-clave-nombre" maxlength="40" placeholder="Asistente del Directorio" autocomplete="off"></div>
        <div><label for="ce-clave-dias">Vence en</label><select id="ce-clave-dias"><option value="30">30 días</option><option value="90" selected>90 días</option><option value="180">180 días</option><option value="365">1 año</option></select></div>
        <div><button class="btn btn-primary" type="submit">Crear clave</button></div></form>
      <div class="alert form-msg" id="ce-clave-msg" hidden></div>
      ${tabla('Claves de acceso', [['Nombre', (x) => `${esc(x.nombre)}${x.permiso === 'auditoria' ? ' <span class="chip off">Auditoría</span>' : ''}`], ['Estado', (x) => `<span class="chip ${est[x.estado]}">${esc(x.estado)}</span>`], ['Creada', (x) => `${fmtFechaHora(x.creado)} por ${esc(x.por)}`], ['Vence', (x) => fmtFechaHora(x.vence)], ['Último uso', (x) => fmtFechaHora(x.ultimoUso) || 'Sin usar'],
        ['Acciones', (x) => (x.estado === 'revocada' ? '' : `${x.reemplazadaPor ? '' : `<button class="btn btn-sm" type="button" data-ce-clave="renovar" data-id="${esc(x.id)}">Renovar</button> `}<button class="btn btn-sm btn-danger" type="button" data-ce-clave="revocar" data-id="${esc(x.id)}">Revocar</button>`)]], claves, 'Todavía no hay claves.')}
      <h3 style="margin-top:20px">Navegadores vinculados</h3>
      <p class="muted small">Para asistentes que consultan con su propio navegador. Se vinculan una sola vez en <a href="/vincular" target="_blank" rel="noopener">${esc(location.host)}/vincular</a>. Si revocás la clave con la que se vincularon, también dejan de tener acceso.</p>
      ${tabla('Navegadores vinculados', [['Nombre', (x) => esc(x.nombre)], ['Con', (x) => (x.con === 'clave' ? 'Clave' : 'Usuario')], ['Estado', (x) => `<span class="chip ${x.estado === 'activa' ? 'ok' : 'off'}">${esc(ESTADO_VINCULO[x.estado])}</span>`], ['Vinculado', (x) => fmtFechaHora(x.creado)], ['Vence', (x) => fmtFechaHora(x.vence)], ['Último uso', (x) => fmtFechaHora(x.ultimoUso) || 'Sin usar'],
        ['Acciones', (x) => (x.estado === 'activa' ? `<button class="btn btn-sm btn-danger" type="button" data-ce-clave="desvincular" data-id="${esc(x.id)}">Desvincular</button>` : '')]], vinculaciones, 'Todavía no hay navegadores vinculados.')}
    </section>
    <section class="card" id="ce-actividad" aria-labelledby="ce-actividad-t">
      <div class="card-head"><div><h2 id="ce-actividad-t">Actividad por clave</h2><p class="muted small">Incluye los navegadores vinculados con cada clave. Hora de Paraguay. «Sin registro» quiere decir que nadie consultó desde que existe esta auditoría, no que la clave falle. Un intento con una clave mal escrita no se puede atribuir a nadie y no aparece.</p></div></div>
      ${tabla('Actividad por clave', [['Clave', (x) => `${esc(x.nombre)}<br><span class="muted small">${esc(x.id)}</span>`], ['Estado', (x) => `<span class="chip ${x.con ? (x.estado === 'activa' ? 'ok' : 'off') : est[x.estado]}">${esc(x.con ? ESTADO_VINCULO[x.estado] : x.estado)}</span>`],
        ['Última consulta exitosa', (x) => evento(x.actividad.ultima_exitosa)], ['Último rechazo', (x) => evento(x.actividad.ultimo_rechazo, 'Ninguno')],
        ['Errores recientes', (x) => (x.actividad.errores_recientes.length ? `<details><summary>${x.actividad.errores_recientes.length === 5 ? 'Últimos 5' : x.actividad.errores_recientes.length}</summary><ul>${x.actividad.errores_recientes.map((e) => `<li>${evento(e)}</li>`).join('')}</ul></details>` : 'Ninguno')]],
        [...claves, ...vinculaciones.filter((v) => v.con === 'usuario')], 'Todavía no hay claves.')}
      <h3 style="margin-top:20px">Seguimiento de una clave</h3>
      <p class="muted small">Crea una clave que solo permite ver si otra funciona: no muestra ventas ni secretos. Se usa en <a href="/auditoria" target="_blank" rel="noopener">${esc(location.host)}/auditoria</a>.</p>
      <form class="ce-filtros" id="ce-seg-form"><div><label for="ce-seg-nombre">Para quién es</label><input id="ce-seg-nombre" maxlength="40" value="Kipi" autocomplete="off"></div>
        <div><label for="ce-seg-clave">Clave a seguir</label><select id="ce-seg-clave" required><option value="">Elegí una</option>${seguibles.map((x) => `<option value="${esc(x.id)}">${esc(x.nombre)}</option>`).join('')}</select></div>
        <div><button class="btn" type="submit"${seguibles.length ? '' : ' disabled'}>Crear clave de auditoría</button></div></form>
    </section>
    <section class="card" aria-labelledby="ce-reglas-t">
      <div class="card-head"><div><h2 id="ce-reglas-t">Días operativos</h2><p class="muted small">Sirven para avisar cuando los días del portal no coinciden. No cambian la proyección: los feriados de Fineglass que sí la cambian se cargan en Cargar ventas.</p></div></div>
      <form id="ce-reglas-form"><div class="ce-filtros"><div><label for="ce-fgl-desde">Fineglass abre</label><input id="ce-fgl-desde" type="time" value="${esc(rg.fgl.desde)}" required></div><div><label for="ce-fgl-hasta">Fineglass cierra</label><input id="ce-fgl-hasta" type="time" value="${esc(rg.fgl.hasta)}" required></div><div><button class="btn" type="submit" value="horario">Guardar horario</button></div></div>
        <fieldset class="ce-cierre"><legend>Agregar un feriado o cierre</legend><div class="ce-filtros"><div><label for="ce-cierre-fecha">Fecha</label><input id="ce-cierre-fecha" type="date"></div><div><label for="ce-cierre-motivo">Motivo</label><input id="ce-cierre-motivo" maxlength="40" autocomplete="off"></div><div><button class="btn" type="submit" value="cierre">Agregar</button></div></div>
        <div class="ce-unidades">${uns.map((u) => `<label><input type="checkbox" name="ce-cierre-u" value="${u.id}" checked> ${esc(u.nombre)}</label>`).join('')}</div></fieldset></form>
      <div class="alert form-msg" id="ce-reglas-msg" hidden></div>
      ${tabla('Feriados y cierres', [['Fecha', (x) => fmtFecha(x.fecha)], ['Unidades', (x) => x.unidades.map((u) => esc(uns.find((y) => y.id === u)?.nombre || u)).join(', ')], ['Motivo', (x) => esc(x.motivo) || '—'], ['Acciones', (x) => `<button class="btn btn-sm" type="button" data-ce-quitar="${esc(x.fecha)}">Quitar</button>`]], rg.cierres, 'No hay feriados ni cierres cargados.')}
    </section>
    <section class="card" id="ce-registro" aria-labelledby="ce-registro-t">
      <div class="card-head"><div><h2 id="ce-registro-t">Consultas y exportaciones</h2><p class="muted small">Quién usó esta información. Cada exportación se anota; las consultas repetidas, una vez por hora. Se guarda 90 días.</p></div></div>
      ${tabla('Registro de consultas y exportaciones', [['Fecha', (x) => fmtFechaHora(x.fecha)], ['Quién', (x) => `${esc(x.quien)}${x.con === 'usuario' ? '' : ` <span class="chip off">${x.con === 'clave' ? 'Clave' : 'Vinculado'}</span>`}`], ['Qué hizo', (x) => (x.accion === 'exportación' ? '<b>Exportó</b>' : 'Consultó')], ['Detalle', (x) => esc(x.detalle)]], registro, 'Todavía no hay movimientos.')}
    </section>`;
}

async function guardarReglas(reglas, texto) {
  try {
    opciones.reglas = (await API.guardarReglas(reglas)).reglas;
    await pintarAdmin();
    showMsg($('ce-reglas-msg'), texto, true);
    loadConsulta();
  } catch (err) { handleError(err, $('ce-reglas-msg')); }
}

async function onAdminSubmit(e) {
  e.preventDefault();
  if (e.target.id === 'ce-clave-form') return accionClave({ accion: 'crear', nombre: $('ce-clave-nombre').value, dias: Number($('ce-clave-dias').value) }, 'Clave creada.');
  if (e.target.id === 'ce-seg-form') return accionClave({ accion: 'crear-auditoria', nombre: $('ce-seg-nombre').value, objetivo: $('ce-seg-clave').value, dias: 180 }, 'Clave de auditoría creada. Vence en 180 días.');
  const fgl = { desde: $('ce-fgl-desde').value, hasta: $('ce-fgl-hasta').value };
  if (!(fgl.desde < fgl.hasta)) return showMsg($('ce-reglas-msg'), 'La hora de cierre tiene que ser después de la apertura.', false);
  if (e.submitter?.value !== 'cierre') return guardarReglas({ ...opciones.reglas, fgl }, 'Horario guardado.');
  const fecha = $('ce-cierre-fecha').value;
  const unidades = [...document.querySelectorAll('[name="ce-cierre-u"]:checked')].map((x) => x.value);
  if (!fecha || !unidades.length) return showMsg($('ce-reglas-msg'), 'Elegí la fecha y al menos una unidad.', false);
  return guardarReglas({ fgl, cierres: [...opciones.reglas.cierres.filter((x) => x.fecha !== fecha), { fecha, unidades, motivo: $('ce-cierre-motivo').value }] }, 'Cierre agregado.');
}

async function accionClave(datos, texto) {
  const trabar = (si) => $('ce-admin').querySelectorAll('button').forEach((b) => { b.disabled = si; }); // un doble clic no crea dos claves
  trabar(true);
  try {
    const r = await API.accionClave(datos);
    if (r.token) claveNueva = r.token;
    await pintarAdmin();
    showMsg($('ce-clave-msg'), texto, true);
    if (r.token) $('ce-claves-t').scrollIntoView({ block: 'start' }); // que se vea la clave nueva
  } catch (err) { handleError(err, $('ce-clave-msg')); } finally { trabar(false); }
}

async function onAdmin(e) {
  const q = e.target.closest('[data-ce-quitar]');
  if (q) return guardarReglas({ ...opciones.reglas, cierres: opciones.reglas.cierres.filter((x) => x.fecha !== q.dataset.ceQuitar) }, 'Cierre quitado.');
  const b = e.target.closest('[data-ce-clave]');
  if (!b) return undefined;
  const { ceClave: accion, id } = b.dataset;
  if (accion === 'copiar') { try { await navigator.clipboard.writeText(claveNueva); showMsg($('ce-clave-msg'), 'Clave copiada.', true); } catch { showMsg($('ce-clave-msg'), 'No se pudo copiar: seleccionala y copiala a mano.', false); } return undefined; }
  if (accion === 'ocultar') { claveNueva = null; return pintarAdmin(); }
  const nombre = claves.find((x) => x.id === id)?.nombre;
  if (accion === 'revocar' && !window.confirm(`¿Revocar la clave "${nombre}"? El asistente que la use deja de tener acceso en el acto.`)) return undefined;
  if (accion === 'desvincular' && !window.confirm('¿Desvincular ese navegador? Deja de tener acceso en el acto.')) return undefined;
  return accionClave({ accion, id }, accion === 'desvincular' ? 'Navegador desvinculado.' : accion === 'renovar' ? 'Clave renovada: la anterior sirve hasta 24 horas más. Los navegadores vinculados con ella hay que vincularlos de nuevo con la nueva.' : 'Clave revocada.');
}
