// Consulta ejecutiva: arma el consolidado y responde las consultas. Funciones puras (sin Blobs ni red): lo que
// se guarda y se lee está en consulta.mjs. Las cuentas son las mismas de las pantallas (public/js/*): acá no
// se inventa ninguna fórmula de avance, proyección ni días.
// Convenciones: guaraníes enteros; *_pct = porcentaje con dos decimales (95.31 = 95,31%); null = sin dato (no es 0).
// Nunca salen de acá: nombres de usuarios, cédulas, encargados, quién cargó cada cosa ni textos libres.
import { HttpError } from './auth.mjs';
import { conComparativa } from './meses.mjs';
import {
  UNIDADES, IDS, PESOS_MINORISTA, calcularReporte, corteDe, mesCompleto, fmtFecha, estado, mapaEspeciales, normalizarFeriados, parseCorte, sumaFijos, fraccionPonderada,
} from '../../public/js/calc.js';
import { NO_MINORISTA, normalizarSucursal, resumirMes, ultimoDiaCompleto, avanceSucursales, alertasSucursales, bajoLaLupa, zonaSugerida } from '../../public/js/sucursales.js';
import { mesPrevio, mesAnioAnterior, SIN_SUPERVISOR } from '../../public/js/reportes.js';
import { VISTAS_UNIDAD, valorUnidad, resumenAnual, metaAnual } from '../../public/js/anual.js';
import { consultaAnalisis, tendencia } from './consulta-analisis.mjs';
import { PRIORIDADES, ESTADOS, estaAbierto, estaVencido, resumenTickets } from '../../public/js/tickets.js';

export const ESQUEMA = 4;
const SIN_CIUDAD = 'SIN CIUDAD';
const DIAS_SIN_CARGA_MAX = 3; // con más días sin cargar, un mes pasado no se toma como cierre (hasta 3 pueden ser feriados)
const MES_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

// Cerradas informadas por la empresa: si todavía no están marcadas en Sucursales, acá se toman como cerradas
// igual y queda una alerta para que un administrador las marque.
export const CERRADAS_INFORMADAS = ['BARRIO OBRERO'];

export const pct = (v) => (v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v * 10000) / 100);
const entero = (v) => (v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v));
const variacion = (a, b) => (a !== null && a !== undefined && b > 0 ? a / b - 1 : null);
const diasDe = (mes) => new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).getUTCDate();
const finDe = (mes) => `${mes}-${String(diasDe(mes)).padStart(2, '0')}`;
const sumarMes = (mes, n) => new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 7);
export const rango = (a, b) => { const out = []; for (let m = a; m <= b && out.length < 240; m = sumarMes(m, 1)) out.push(m); return out; };
export const plano = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// ---- Reglas operativas (blob consulta-reglas): horario de Fineglass y feriados o cierres por unidad ----
export const REGLAS_INICIALES = { fgl: { desde: '07:00', hasta: '17:00' }, cierres: [] };
const HORA_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
export function normalizarReglas(src) {
  const h = src?.fgl || {};
  const ok = HORA_RE.test(h.desde) && HORA_RE.test(h.hasta) && h.desde < h.hasta;
  const cierres = new Map();
  for (const c of Array.isArray(src?.cierres) ? src.cierres : []) {
    const unidades = [...new Set(Array.isArray(c?.unidades) ? c.unidades : [])].filter((u) => IDS.includes(u));
    if (!parseCorte(c?.fecha) || !unidades.length) continue;
    cierres.set(c.fecha, { fecha: c.fecha, unidades, motivo: String(c.motivo ?? '').replace(/\s+/g, ' ').trim().slice(0, 40) });
  }
  return {
    fgl: ok ? { desde: h.desde, hasta: h.hasta } : { ...REGLAS_INICIALES.fgl },
    cierres: [...cierres.values()].sort((a, b) => a.fecha.localeCompare(b.fecha)).slice(-200),
  };
}

const enAsuncion = (iso) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Asuncion', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return { fecha: `${p.year}-${p.month}-${p.day}`, hora: `${p.hour}:${p.minute}` };
};

// Días que usa el portal contra los que corresponden por las reglas. Solo informa: la proyección oficial sigue
// siendo la del portal y nunca se cambia lo cargado a mano.
export function revisarDias(rep, history, reglas) {
  const r = calcularReporte(rep);
  const especiales = mapaEspeciales(rep.especiales);
  const feriados = normalizarFeriados(rep.feriados);
  const mes = rep.corte.slice(0, 7);
  const pub = rep.publicadoEn ? enAsuncion(rep.publicadoEn) : null;
  const previos = (history || []).filter((h) => h.corte < rep.corte).sort((a, b) => b.corte.localeCompare(a.corte));
  const alertas = [];
  if (pub && rep.corte > pub.fecha) alertas.push({ tipo: 'corte_adelantado', nivel: 'alto', sucursal_id: null, detalle: `El corte publicado (${fmtFecha(rep.corte)}) es posterior al día en que se publicó (${fmtFecha(pub.fecha)}): revisar la fecha, porque cambia la proyección.` });
  const unidades = {};
  for (const u of UNIDADES) {
    const real = Number(rep.real?.[u.id]) || 0;
    // Hasta cuándo hay ventas incorporadas: la primera publicación que ya tenía este mismo acumulado.
    const corte = corteDe(rep, u.id);
    let hasta = real > 0 ? corte : null;
    if (!u.referencial && hasta) for (const h of previos) { if ((Number(h.real?.[u.id]) || 0) !== real) break; hasta = corteDe(h, u.id); }
    const cerrado = (f) => especiales.get(f) === 0 || (u.calendario === 'lun-vie' && feriados.includes(f)) || reglas.cierres.some((c) => c.fecha === f && c.unidades.includes(u.id));
    const opera = (f) => {
      const wd = new Date(`${f}T12:00:00Z`).getUTCDay();
      return !(u.calendario === 'lun-vie' && (wd === 0 || wd === 6)) && !cerrado(f);
    };
    const fechas = Array.from({ length: diasDe(mes) }, (_, i) => `${mes}-${String(i + 1).padStart(2, '0')}`).filter(opera);
    // El día publicado mientras Fineglass todavía atendía (o el mismo día, en el resto) no está completo.
    // Con Minorista a día cerrado, las demás se cargan al día de hoy a propósito: ese día cuenta.
    const mismoDia = pub && pub.fecha === corte && corteDe(rep) === rep.corte;
    const enCurso = mismoDia && (u.id !== 'fgl' || pub.hora < reglas.fgl.hasta);
    const operados = fechas.filter((f) => hasta && f <= hasta && !(enCurso && f === corte)).length;
    const c = r.unidades[u.id];
    unidades[u.id] = { ventas_incorporadas_hasta: hasta, dias_operados_portal: c.diasOperados, dias_mes_portal: c.diasMes, dias_operados_reglas: operados, dias_mes_reglas: fechas.length };
    if (u.referencial) continue;
    if (c.diasOperados !== operados || c.diasMes !== fechas.length) {
      const motivos = [];
      if (r.manual) motivos.push('los días están cargados a mano');
      if (enCurso && fechas.includes(corte)) motivos.push(u.id === 'fgl' ? `se publicó antes de las ${reglas.fgl.hasta} del mismo día` : 'se publicó el mismo día del corte');
      if (hasta && hasta < corte && fechas.some((f) => f > hasta && f <= corte)) motivos.push(`la venta no cambia desde el corte ${hasta}`);
      if (Array.from({ length: diasDe(mes) }, (_, i) => `${mes}-${String(i + 1).padStart(2, '0')}`).some(cerrado)) motivos.push('hay feriados o cierres en el mes');
      alertas.push({
        tipo: 'dias_incoherentes', nivel: 'medio', unidad: u.id, sucursal_id: null,
        detalle: `${u.nombre}: el portal usa ${c.diasOperados} de ${c.diasMes} días y por las reglas serían ${operados} de ${fechas.length}${motivos.length ? ` (${motivos.join('; ')})` : ''}. No se modificó nada.`,
      });
    }
  }
  return { unidades, alertas };
}

// ---- Consolidado ----

// f: { hoy, published, cerrados: { meses, fuentes }, cierres: { mes: reporte }, histories: { mes: [] }, metas, diarios: { mes: { filas } },
//      historia, maestro: [], cerradas: [{ sucursal, fecha }], objetivos: { mes: [] }, reglas }
export function construir(f) {
  const mesHoy = f.hoy.slice(0, 7);
  const reglas = normalizarReglas(f.reglas);
  const alertas = [];
  const diarios = Object.fromEntries(Object.entries(f.diarios || {}).filter(([m, d]) => MES_RE.test(m) && m <= mesHoy && d?.filas?.length));
  const historia = Object.fromEntries(Object.entries(f.historia || {}).filter(([m]) => MES_RE.test(m) && m < mesHoy));
  const mesRef = Object.keys(diarios).sort().at(-1) || Object.keys(historia).sort().at(-1) || null;

  // Sucursales cerradas: las marcadas en el portal y las informadas por la empresa.
  const cerradas = new Map((f.cerradas || []).map((c) => [normalizarSucursal(c.sucursal), c.fecha || null]));
  const nombres = new Set();
  const maestro = new Map((f.maestro || []).map((m) => [normalizarSucursal(m.sucursal), m]));
  maestro.forEach((_, n) => nombres.add(n));
  Object.values(historia).forEach((o) => Object.keys(o).forEach((n) => nombres.add(normalizarSucursal(n))));
  Object.values(diarios).forEach((d) => d.filas.forEach((x) => nombres.add(x.sucursal)));
  if (mesRef) (f.objetivos?.[mesRef] || []).forEach((o) => nombres.add(o.sucursal));
  NO_MINORISTA.forEach((n) => nombres.delete(n));
  for (const n of nombres) {
    if (!cerradas.has(n) && CERRADAS_INFORMADAS.some((c) => plano(c) === plano(n))) {
      cerradas.set(n, null);
      alertas.push({ tipo: 'cierre_sin_marcar', nivel: 'medio', sucursal: n, detalle: `${n} está informada como cerrada pero no está marcada en Sucursales → Marcar como cerrada. Acá se la excluye igual de los rankings.` });
    }
  }

  // Ventas por mes de cada sucursal: la planilla de meses anteriores manda; si no, lo cargado día por día.
  const ventas = new Map([...nombres].map((n) => [n, {}]));
  const proyecciones = new Map([...nombres].map((n) => [n, {}]));
  const abiertos = new Map([...nombres].map((n) => [n, {}])); // meses que para esa sucursal no son un cierre
  const meses = {};
  const resumenes = {};
  for (const m of [...new Set([...Object.keys(historia), ...Object.keys(diarios)])].sort()) {
    const planilla = historia[m] || {};
    const enPlanilla = new Set(Object.entries(planilla).filter(([, v]) => Number.isFinite(Number(v)) && v !== null).map(([n]) => normalizarSucursal(n)));
    const conPlanilla = enPlanilla.size > 0;
    const info = { fuente: conPlanilla ? (diarios[m] ? 'planilla y diario' : 'planilla') : 'diario', estado: 'cerrado', ultimo_dia_cargado: null, dias_cargados: null, dias_mes: diasDe(m), corte: finDe(m) };
    if (diarios[m]) {
      const res = resumirMes(diarios[m].filas);
      resumenes[m] = res;
      const ultimo = res.dias.at(-1)?.fecha || null;
      const completo = ultimoDiaCompleto(res.dias);
      Object.assign(info, { ultimo_dia_cargado: ultimo, dias_cargados: res.dias.length });
      info.dias_sin_carga = m === mesHoy ? null : info.dias_mes - res.dias.length;
      // El mes en curso nunca es un cierre, aunque ya esté cargado su último día. La planilla cierra solo a las que trae.
      const termino = m < mesHoy && ultimo === finDe(m) && info.dias_sin_carga <= DIAS_SIN_CARGA_MAX;
      const estadoDiario = termino ? 'cerrado' : m === mesHoy ? 'en_curso' : 'parcial';
      if (!termino) for (const n of nombres) if (!enPlanilla.has(n)) abiertos.get(n)[m] = estadoDiario;
      if (!termino && res.sucursales.some((s) => !enPlanilla.has(s.sucursal))) info.estado = estadoDiario;
      info.corte_diario = completo.fecha;
      if (info.estado !== 'cerrado') info.corte = completo.fecha;
      if (completo.incompleto) info.dia_incompleto = completo.incompleto.fecha;
      for (const s of res.sucursales) ventas.get(s.sucursal)[m] = s.total;
      if (info.estado !== 'cerrado' && completo.fecha) {
        // Igual que la pantalla: los pesos publicados si son de ese mes (si no, los de siempre) y las fechas especiales siempre.
        const pub = f.published?.corte?.startsWith(m) ? f.published : null;
        const av = avanceSucursales(res, [...nombres].map((sucursal) => ({ sucursal, objetivo: 1 })), completo.fecha, pub?.pesos || PESOS_MINORISTA, f.published?.especiales || []);
        av.forEach((a, n) => { if (res.sucursales.length) proyecciones.get(n)[m] = { vendido: a.vendido, proyeccion: Math.round(a.proyeccion) }; });
      }
    }
    for (const [n0, v] of Object.entries(planilla)) { const n = normalizarSucursal(n0); if (ventas.has(n) && enPlanilla.has(n)) ventas.get(n)[m] = Math.round(Number(v)); }
    meses[m] = info;
  }
  const inicio = Object.keys(meses).sort()[0] || null;
  // Total por día de la semana de cada mes, solo con días completos.
  const dia_semana = {};
  for (const [m, res] of Object.entries(resumenes)) {
    const l = Array.from({ length: 7 }, () => ({ venta: 0, dias: 0 }));
    for (const d of res.dias) if (d.fecha <= meses[m].corte_diario && d.monto > 0) { const x = l[new Date(`${d.fecha}T12:00:00Z`).getUTCDay()]; x.venta += d.monto; x.dias++; }
    dia_semana[m] = l;
  }

  // Objetivos: una cerrada conserva los de antes de su cierre y no tiene los de después.
  const objetivos = new Map([...nombres].map((n) => [n, {}]));
  for (const [m, filas] of Object.entries(f.objetivos || {})) {
    if (!MES_RE.test(m)) continue;
    for (const o of filas || []) {
      const n = normalizarSucursal(o.sucursal);
      if (!objetivos.has(n) || !(o.objetivo > 0)) continue;
      if (cerradas.has(n) && (cerradas.get(n) ? cerradas.get(n) <= `${m}-01` : !(ventas.get(n)[m] > 0))) continue;
      objetivos.get(n)[m] = o.objetivo;
    }
  }

  const hayCiudades = [...maestro.values()].some((m) => m.zona);
  const supervisores = new Map(); // "Juan Pérez" y "JUAN PEREZ" son la misma persona: queda la primera forma
  const usados = new Set();
  const porId = new Map();
  const sucursales = [...nombres].sort((a, b) => a.localeCompare(b, 'es')).map((nombre) => {
    let id = plano(nombre) || 'sucursal';
    if (usados.has(id)) {
      const otra = porId.get(id);
      for (const [a, b] of [[nombre, otra], [otra, nombre]]) alertas.push({ tipo: 'nombre_duplicado', nivel: 'medio', sucursal: a, detalle: `${a} se escribe casi igual que ${b}: puede ser la misma cargada con dos nombres, con la venta repartida.` });
      let n = 2; while (usados.has(`${id}--${n}`)) n++; id = `${id}--${n}`;
    }
    usados.add(id);
    porId.set(id, nombre);
    const m = maestro.get(nombre);
    const sup = m?.supervisor || SIN_SUPERVISOR;
    if (!supervisores.has(plano(sup))) supervisores.set(plano(sup), sup);
    const v = ventas.get(nombre);
    const conVenta = Object.keys(v).filter((x) => v[x] > 0).sort();
    const primero = conVenta[0] || null, ultimo = conVenta.at(-1) || null;
    const est = cerradas.has(nombre) ? 'cerrada' : mesRef && !objetivos.get(nombre)[mesRef] && (!ultimo || ultimo < mesPrevio(mesRef)) ? 'sin_movimiento' : 'activa';
    // Nueva: su primera venta es de los últimos 12 meses y ya había datos de otras un año antes.
    const nueva = Boolean(est === 'activa' && primero && primero > inicio && primero > mesAnioAnterior(mesRef) && meses[mesAnioAnterior(mesRef)]);
    return {
      id, nombre, estado: est, fecha_cierre: cerradas.get(nombre) || null, canal: 'Minorista',
      ciudad: m?.zona || (hayCiudades ? SIN_CIUDAD : zonaSugerida(nombre)), ciudad_derivada: !m?.zona && !hayCiudades,
      supervisor: supervisores.get(plano(sup)), nueva, primer_mes: primero, ultimo_mes: ultimo,
      dia: diaDe(resumenes[mesRef], nombre, meses[mesRef]?.corte_diario), ventas: v, objetivos: objetivos.get(nombre), proyecciones: proyecciones.get(nombre), abiertos: abiertos.get(nombre),
    };
  });

  // Empresa: lo publicado, con la misma comparativa del dashboard, y los meses cerrados del Comparativo anual.
  const { meses: cerradosU = {}, fuentes = {} } = f.cerrados || {};
  const empresa = { mes_en_curso: mesHoy, cerrados: cerradosU, fuentes, objetivos: {}, series: {}, metas: {}, publicado: null, dias: null };
  for (const [m, c] of Object.entries(f.cierres || {})) if (c?.obj) empresa.objetivos[m] = Object.fromEntries(IDS.map((id) => [id, Number(c.obj[id]) || 0]));
  for (const [m, h] of Object.entries(f.histories || {})) empresa.series[m] = (h || []).map((x) => ({ corte: x.corte, real: Object.fromEntries(IDS.map((id) => [id, Number(x.real?.[id]) || 0])) }));
  for (const [a, m] of Object.entries(f.metas || {})) if (Number.isFinite(m?.crecimiento)) empresa.metas[a] = m.crecimiento;
  if (f.published?.corte) {
    const p = conComparativa(f.published, cerradosU);
    const { corte, real, obj, dias, pesos, especiales, feriados, comp, fijos, publicadoEn } = p;
    empresa.publicado = { corte, corteMin: corteDe(p), real, obj, dias, pesos, especiales: (especiales || []).map(({ fecha, factor }) => ({ fecha, factor })), feriados: normalizarFeriados(feriados), comp, fijos, publicadoEn };
    const rev = revisarDias(p, f.histories?.[corte.slice(0, 7)], reglas);
    empresa.dias = rev.unidades;
    alertas.push(...rev.alertas);
    for (const [m, x] of Object.entries(fuentes)) if (x === 'parcial') alertas.push({ tipo: 'mes_parcial', nivel: 'medio', sucursal_id: null, detalle: `El cierre de ${m} de las unidades no llega al último día del mes: es una venta parcial.` });
  }

  const c = {
    esquema: ESQUEMA, hoy: f.hoy, mes_en_curso: mesHoy, mes_sucursales: mesRef, inicio_sucursales: inicio,
    publicado_en: f.published?.publicadoEn || null, corte_empresa: f.published?.corte || null, corte_minorista: f.published?.corte ? corteDe(f.published) : null, corte_sucursales: mesRef ? meses[mesRef].corte : null,
    reglas, meses, dia_semana, conciliacion: conciliar(f.published, resumenes[mesRef], mesRef, f.histories?.[mesRef]), empresa, sucursales, alertas: [],
  };
  c.alertas = [...alertas, ...alertasDe(c, resumenes[mesRef], f)].map((a) => {
    const s = a.sucursal ? sucursales.find((x) => x.nombre === a.sucursal) : null;
    return { tipo: a.tipo, nivel: a.nivel, sucursal_id: s?.id || null, sucursal: s?.nombre || null, unidad: a.unidad || null, detalle: a.detalle };
  });
  return c;
}

// La venta día por día de una sucursal en el mes de referencia, hasta el último día completo.
function diaDe(res, nombre, corte) {
  const s = res?.sucursales.find((x) => x.sucursal === nombre);
  if (!res || !corte) return null;
  const fechas = res.dias.map((d) => d.fecha).filter((x) => x <= corte);
  const con = fechas.map((fecha) => ({ fecha, venta: s?.dias[fecha] || 0 }));
  const pos = con.filter((x) => x.venta > 0);
  const extremo = (f) => (pos.length ? pos.reduce((a, x) => (f(x.venta, a.venta) ? x : a)) : null);
  const mejor = extremo((a, b) => a > b), peor = extremo((a, b) => a < b);
  return {
    dia: corte, venta_dia: con.at(-1)?.venta ?? null, venta_dia_anterior: con.at(-2)?.venta ?? null, dias_operados: con.length, dias_con_venta: pos.length, dias_sin_venta: con.length - pos.length,
    venta_diaria_promedio: con.length ? Math.round(con.reduce((t, x) => t + x.venta, 0) / con.length) : null,
    mejor_dia: mejor?.fecha ?? null, mejor_dia_venta: mejor?.venta ?? null, peor_dia: peor?.fecha ?? null, peor_dia_venta: peor?.venta ?? null, ultima_fecha_con_venta: pos.at(-1)?.fecha ?? null,
  };
}

// Por qué la proyección de Minorista del Dashboard y la del gráfico de Sucursales no dan igual: se pasa de una a la
// otra cambiando una cosa por vez. Las dos usan el mismo objetivo y los mismos pesos por día.
function conciliar(pub, res, mes, publicaciones) {
  const objetivo = Number(pub?.obj?.min) || 0;
  const corte = corteDe(pub);
  if (!res || !corte?.startsWith(mes) || !objetivo) return null;
  const r = calcularReporte(pub).unidades.min;
  const frac = (f) => fraccionPonderada(f, pub.pesos || PESOS_MINORISTA, pub.especiales || []) || 0;
  const hasta = ultimoDiaCompleto(res.dias).fecha;
  const suma = (f) => res.dias.filter((d) => d.fecha <= f).reduce((t, d) => t + d.monto, 0);
  const proy = (venta, f) => (frac(f) > 0 ? venta / frac(f) : venta) / objetivo;
  // Las ventas se comparan a la misma fecha. Si las sucursales están cargadas hasta antes del corte publicado, se usa lo
  // que estaba publicado a esa fecha; si no hay, las dos causas quedan juntas.
  const cargado = res.dias.at(-1).fecha;
  const atrasada = cargado < corte;
  const enEsaFecha = atrasada ? (publicaciones || []).find((h) => corteDe(h) === hasta) : null;
  const inicio = r.proyeccionPct, ponderada = proy(r.real, corte), fin = proy(suma(hasta), hasta);
  const medio = !atrasada ? proy(suma(corte), corte) : enEsaFecha ? proy(Number(enEsaFecha.real?.min) || 0, hasta) : null;
  const causa = (de, a, que) => ({ causa: que, puntos: Math.round((a - de) * 10000) / 100 });
  const textoFecha = `Fecha de corte distinta: ${corte} en el Dashboard y ${hasta} en Sucursales`, textoVenta = (f) => `Venta distinta a la misma fecha (${f}): lo publicado contra la suma de sucursales`;
  const resto = medio === null ? [causa(ponderada, fin, `${textoFecha}. Puede incluir también ventas distintas: no hay una publicación con ese corte para separarlo`)]
    : atrasada ? [causa(ponderada, medio, textoFecha), causa(medio, fin, textoVenta(hasta))] : [causa(ponderada, medio, textoVenta(corte)), causa(medio, fin, textoFecha)];
  return {
    mes, objetivo, dashboard: { corte, venta: r.real, proyeccion_pct: pct(inicio) }, sucursales: { corte: hasta, venta: suma(hasta), proyeccion_pct: pct(fin) }, diferencia_puntos: Math.round((fin - inicio) * 10000) / 100,
    causas: [causa(inicio, ponderada, 'Días cargados a mano en Cargar ventas (el Dashboard proyecta con esos días y no con el peso de cada día)'), ...resto],
  };
}

const RANGO_NIVEL = { alto: 0, medio: 1, bajo: 2 };
const gs = (v) => `Gs. ${Math.round(v).toLocaleString('es-PY')}`;
const pc = (v) => `${(v * 100).toFixed(1).replace('.', ',')}%`;

// Alertas de riesgo y de datos incompletos del mes de referencia (mismas reglas de las pestañas Alertas y Bajo la lupa).
function alertasDe(c, res, f) {
  const out = [];
  const mes = c.mes_sucursales;
  if (!mes) return out;
  const info = c.meses[mes];
  const activas = c.sucursales.filter((s) => s.estado === 'activa');
  const fuera = c.sucursales.filter((s) => s.estado !== 'activa').map((s) => s.nombre);
  if (info.estado !== 'cerrado') {
    for (const s of activas) {
      const x = fila(c, s, mes);
      if (x.proyeccion_pct !== null && x._cumplimiento < 0.9) out.push({ tipo: 'riesgo_objetivo', nivel: x._cumplimiento < 0.75 ? 'alto' : 'medio', sucursal: s.nombre, detalle: `Proyecta ${pc(x._cumplimiento)} del objetivo de ${mes} (faltarían ${gs(-x.brecha)}).` });
      if (x._anual !== null && x._anual <= -0.2) out.push({ tipo: 'caida_interanual', nivel: x._anual <= -0.35 ? 'alto' : 'medio', sucursal: s.nombre, detalle: `Proyecta ${pc(x._anual)} contra ${mesAnioAnterior(mes)} completo.` });
    }
  }
  if (res) {
    const a = alertasSucursales(res, { cerradas: fuera });
    a.sinVentaReciente.forEach((s) => out.push({ tipo: 'sin_venta_reciente', nivel: 'alto', sucursal: s.sucursal, detalle: `Sin venta en los dos últimos días cargados (última: ${s.ultimaVenta || 'ninguna en el mes'}).` }));
    a.caidas.forEach((s) => out.push({ tipo: 'pierde_participacion', nivel: 'medio', sucursal: s.sucursal, detalle: `Su participación en la venta de la última semana bajó ${pc(Math.abs(s.variacion))} (es participación, no monto).` }));
    const mensual = Object.fromEntries(Object.keys(c.meses).map((m) => [m, Object.fromEntries(c.sucursales.filter((s) => s.ventas[m] !== undefined).map((s) => [s.nombre, s.ventas[m]]))]));
    const pub = f.published?.corte?.startsWith(mes) ? f.published : null;
    const lupa = bajoLaLupa(res, { hasta: ultimoDiaCompleto(res.dias).fecha, mes, pesos: pub?.pesos || PESOS_MINORISTA, especiales: f.published?.especiales || [], cerradas: fuera, nombres: activas.map((s) => s.nombre), mensual });
    lupa.proyectanBajo.forEach((s) => out.push({ tipo: 'bajo_piso', nivel: 'medio', sucursal: s.sucursal, detalle: `${info.estado === 'cerrado' ? 'Cerró' : 'Proyecta cerrar'} ${mes} en ${gs(s.proyeccion)}, por debajo del piso de ${gs(lupa.piso)}.` }));
    if (info.dia_incompleto) out.push({ tipo: 'dia_incompleto', nivel: 'medio', detalle: `El ${info.dia_incompleto} parece cargado a medias${info.estado === 'cerrado' ? '' : `: la proyección usa hasta el ${ultimoDiaCompleto(res.dias).fecha}`}.` });
    // Minorista publicado contra la suma de sucursales al mismo corte.
    const corteM = corteDe(pub);
    if (corteM?.startsWith(mes) && info.ultimo_dia_cargado >= corteM) {
      const suma = res.dias.filter((d) => d.fecha <= corteM).reduce((t, d) => t + d.monto, 0);
      const real = Number(pub.real?.min) || 0;
      if (real > 0 && Math.abs(suma / real - 1) > 0.01) out.push({ tipo: 'minorista_no_coincide', nivel: 'medio', unidad: 'min', detalle: `Al ${corteM}, Minorista publicado es ${gs(real)} y la suma de sucursales da ${gs(suma)}.` });
    }
  }
  for (const [m, x] of Object.entries(c.meses)) if (x.dias_sin_carga > 0 && Object.values(c.sucursales).some((s) => s.ventas[m] !== undefined) && x.fuente === 'diario') out.push({ tipo: 'dias_sin_cargar', nivel: x.estado === 'cerrado' ? 'bajo' : 'medio', detalle: `En ${m} hay ${x.dias_sin_carga} días sin ventas cargadas${x.estado === 'cerrado' ? '' : ': no se toma como cierre'}.` });
  for (const s of c.sucursales) {
    if (s.estado === 'cerrada') {
      if (s.fecha_cierre && s.ultimo_mes && s.ultimo_mes > s.fecha_cierre.slice(0, 7)) out.push({ tipo: 'cerrada_con_ventas', nivel: 'medio', sucursal: s.nombre, detalle: `Figura cerrada desde ${s.fecha_cierre} y tiene ventas en ${s.ultimo_mes}.` });
      continue;
    }
    if (s.estado === 'sin_movimiento') { out.push({ tipo: 'sin_movimiento', nivel: 'medio', sucursal: s.nombre, detalle: `Sin ventas desde ${s.ultimo_mes || 'que hay datos'} y no está marcada como cerrada.` }); continue; }
    if (!s.ultimo_mes || s.ultimo_mes < mesPrevio(mes)) out.push({ tipo: 'sin_movimiento', nivel: 'alto', sucursal: s.nombre, detalle: `Tiene objetivo y no registra ventas desde ${s.ultimo_mes || 'que hay datos'}.` });
    if (s.nueva) out.push({ tipo: 'sucursal_nueva', nivel: 'bajo', sucursal: s.nombre, detalle: `Primera venta en ${s.primer_mes}: todavía no tiene un año para comparar.` });
    const falta = [!s.objetivos[mes] && `objetivo de ${mes}`, (s.ciudad === SIN_CIUDAD || s.ciudad_derivada) && 'ciudad', s.supervisor === SIN_SUPERVISOR && 'supervisor'].filter(Boolean);
    if (falta.length) out.push({ tipo: 'datos_incompletos', nivel: 'bajo', sucursal: s.nombre, detalle: `Falta cargar: ${falta.join(', ')}.` });
  }
  return out.sort((a, b) => RANGO_NIVEL[a.nivel] - RANGO_NIVEL[b.nivel] || a.tipo.localeCompare(b.tipo));
}

// ---- Una sucursal en un mes ----

export const estadoMes = (c, s, m) => (!c.meses[m] ? 'sin_datos' : s.abiertos[m] || 'cerrado');

// Valor con el que se compara un mes: la venta real si cerró; si no, la proyección (nunca la venta parcial).
function valorMes(c, s, m) {
  const info = c.meses[m];
  if (!info) return null;
  if (estadoMes(c, s, m) === 'cerrado') return s.ventas[m] ?? (s.objetivos[m] && c.meses[m].fuente === 'diario' && s.primer_mes && s.primer_mes < m ? 0 : null);
  return s.proyecciones[m] && (s.ventas[m] !== undefined || s.objetivos[m]) ? s.proyecciones[m].proyeccion : null;
}
export const referencia = (c, s, m) => (estadoMes(c, s, m) === 'cerrado' ? valorMes(c, s, m) : null); // solo cierres; 0 si tenía objetivo y no vendió
const conHistoria = (c, s, m) => s.ventas[m] !== undefined || referencia(c, s, m) !== null;

export function fila(c, s, m) {
  const info = c.meses[m];
  const est = estadoMes(c, s, m);
  const cerrado = est === 'cerrado';
  const corte = !info ? null : cerrado ? finDe(m) : info.corte_diario;
  const yaCerro = s.estado === 'cerrada' && !cerrado; // no va a vender más: no se proyecta ni se mide contra el objetivo
  const valor = yaCerro ? null : valorMes(c, s, m);
  const p = cerrado ? null : s.proyecciones[m];
  const vendido = cerrado ? valor : yaCerro ? (s.ventas[m] !== undefined ? p?.vendido ?? null : null) : valor === null ? null : p.vendido;
  const objetivo = s.objetivos[m] ?? null;
  const cumpl = objetivo && valor !== null ? valor / objetivo : null;
  const aa = referencia(c, s, mesAnioAnterior(m)), ma = referencia(c, s, mesPrevio(m));
  const anual = variacion(valor, aa), mensual = variacion(valor, ma);
  const avisos = [];
  if (!info) avisos.push('No hay datos de ese mes.');
  else if (est === 'en_curso') avisos.push(`Mes en curso: la venta es parcial, hasta el ${fmtFecha(corte)}.`);
  else if (est === 'parcial') avisos.push(`Mes con carga incompleta (hasta el ${fmtFecha(corte)}, ${info.dias_sin_carga} días sin cargar): no es el cierre.`);
  else if (info.fuente === 'diario' && (info.dias_sin_carga > 0 || info.dia_incompleto)) avisos.push(`Cierre a revisar: ${[info.dias_sin_carga > 0 && `${info.dias_sin_carga} días sin cargar`, info.dia_incompleto && `el ${fmtFecha(info.dia_incompleto)} parece cargado a medias`].filter(Boolean).join(' y ')}.`);
  if (yaCerro) avisos.push('Sucursal cerrada: se muestra lo vendido, sin proyección ni comparación.');
  if (info && vendido === null) avisos.push('Sin ventas cargadas en ese mes.');
  if (info && !objetivo && s.estado === 'activa') avisos.push('Sin objetivo cargado.');
  if (valor !== null && aa === null) avisos.push('Sin venta cerrada del mismo mes del año anterior.');
  else if (aa !== null && s.primer_mes === mesAnioAnterior(m) && s.primer_mes > c.inicio_sucursales) avisos.push('El mes de comparación fue el de su apertura.');
  const e = cumpl === null ? null : estado(cumpl);
  return {
    sucursal_id: s.id, sucursal: s.nombre, estado: s.estado, nueva: s.nueva, ciudad: s.ciudad, supervisor: s.supervisor,
    mes: m, estado_mes: est, corte,
    venta: vendido, tipo_venta: vendido === null ? null : cerrado ? 'cierre' : 'parcial',
    venta_cargada: cerrado ? vendido : s.ventas[m] ?? (vendido === null ? null : 0),
    objetivo, avance_pct: objetivo && vendido !== null ? pct(vendido / objetivo) : null,
    falta_para_objetivo: objetivo && vendido !== null && !yaCerro ? Math.max(objetivo - vendido, 0) : null,
    venta_diaria_necesaria: est === 'en_curso' && objetivo && vendido !== null && !yaCerro && corte < finDe(m) ? entero(Math.max(objetivo - vendido, 0) / (diasDe(m) - Number(corte.slice(8)))) : null,
    proyeccion: cerrado ? null : valor, proyeccion_pct: cerrado ? null : pct(cumpl),
    brecha: objetivo && valor !== null ? valor - objetivo : null,
    situacion: e ? (cerrado ? (cumpl >= 1 ? 'Cumplido' : 'No cumplido') : e.texto) : null,
    base_comparacion: valor === null ? null : cerrado ? 'cierre' : 'proyeccion',
    venta_anio_anterior: aa, variacion_anual_pct: pct(anual), venta_mes_anterior: ma, variacion_mensual_pct: pct(mensual),
    avisos,
    // Sin redondear, para ordenar: no salen en las respuestas.
    _valor: valor, _cumplimiento: cumpl, _anual: anual, _mensual: mensual,
  };
}
const limpia = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith('_')));

// Meses cerrados de un rango contra los mismos del año anterior. Solo vale si están todos, de los dos lados.
export function acumulado(c, s, desde, hasta) {
  const ms = rango(desde, hasta);
  const faltan = [];
  let venta = 0, anterior = 0;
  for (const m of ms) {
    const a = referencia(c, s, m), b = referencia(c, s, mesAnioAnterior(m));
    if (a === null || b === null) { faltan.push(m); continue; }
    venta += a; anterior += b;
  }
  const completo = !faltan.length && anterior > 0;
  return { desde, hasta, meses: ms.length, meses_comparados: ms.length - faltan.length, completo, venta: faltan.length === ms.length ? null : venta, venta_anio_anterior: faltan.length === ms.length ? null : anterior, variacion: completo ? venta / anterior - 1 : null, meses_sin_dato: faltan };
}

export const ultimoCerrado = (c) => Object.keys(c.meses).filter((m) => c.meses[m].estado === 'cerrado').sort().at(-1) || null;

function mejorPeor(c, s, meses) {
  // El mes de apertura no cuenta como peor: casi siempre es un mes incompleto.
  const con = meses.map((m) => ({ mes: m, venta: referencia(c, s, m) })).filter((x) => x.venta !== null);
  const paraPeor = con.filter((x) => !(x.mes === s.primer_mes && s.primer_mes > c.inicio_sucursales) && x.venta > 0);
  const mejor = con.reduce((a, x) => (!a || x.venta > a.venta ? x : a), null);
  const peor = paraPeor.reduce((a, x) => (!a || x.venta < a.venta ? x : a), null);
  return { mejor_mes: mejor?.venta > 0 ? mejor : null, peor_mes: peor && peor.mes !== mejor.mes ? peor : null };
}

// ---- Parámetros ----

export function buscarSucursal(c, texto) {
  const q = plano(texto);
  if (!q) throw new HttpError(400, 'Indicá la sucursal en "buscar" (nombre o identificador).');
  const exacta = c.sucursales.find((s) => s.id === q);
  if (exacta) return { sucursal: exacta, candidatas: [] };
  const partes = q.split('-');
  const parecidas = c.sucursales.filter((s) => { const p = s.id.split('-'); return partes.every((x) => p.some((y) => (/^\d+$/.test(x) ? y === x : y.startsWith(x)))); });
  // Se elige sola únicamente si es la única y las palabras van seguidas: "capiata 1" no es "capiata-ruta 1".
  const seguidas = (s) => (/^\d+$/.test(partes.at(-1)) ? `-${s.id}-`.includes(`-${q}-`) : `-${s.id}`.includes(`-${q}`));
  return parecidas.length === 1 && seguidas(parecidas[0]) ? { sucursal: parecidas[0], candidatas: [] } : { sucursal: null, candidatas: parecidas };
}

// Con solo el año: el último mes de ese año con ventas por sucursal.
function mesDe(q, c) {
  if (!q.mes && !q.anio) return c?.mes_sucursales;
  if (!q.mes) {
    const m = /^\d{4}$/.test(q.anio) ? Object.keys(c?.meses || {}).filter((x) => x.startsWith(q.anio)).sort().at(-1) : null;
    if (!m) throw new HttpError(404, 'No hay ventas por sucursal de ese año.');
    return m;
  }
  const m = /^\d{1,2}$/.test(q.mes) && /^\d{4}$/.test(q.anio || '') ? `${q.anio}-${q.mes.padStart(2, '0')}` : q.mes;
  if (!MES_RE.test(m) || (q.anio && !m.startsWith(q.anio))) throw new HttpError(400, 'El mes va como AAAA-MM (por ejemplo 2026-11), o anio=2026 y mes=11.');
  return m;
}
// Reglas mandadas por un administrador: lo que no viene queda como estaba y lo inválido es un error, no se descarta.
export function reglasDe(body, actuales) {
  const r = { ...normalizarReglas(actuales) };
  if (body?.fgl !== undefined) {
    const n = normalizarReglas({ fgl: body.fgl }).fgl;
    if (n.desde !== body.fgl?.desde || n.hasta !== body.fgl?.hasta) throw new HttpError(400, 'El horario de Fineglass no es válido: la salida tiene que ser después de la entrada (HH:MM).');
    r.fgl = n;
  }
  if (body?.cierres !== undefined) {
    if (!Array.isArray(body.cierres) || body.cierres.length > 200) throw new HttpError(400, 'Los cierres van en una lista de hasta 200.');
    for (const x of body.cierres) if (normalizarReglas({ cierres: [x] }).cierres[0]?.unidades.length !== x?.unidades?.length) throw new HttpError(400, 'Hay un cierre con la fecha o las unidades mal.');
    r.cierres = normalizarReglas({ cierres: body.cierres }).cierres;
  }
  return r;
}

// Rango de meses: desde/hasta, un mes, o un año (sus meses cerrados).
export function periodo(c, q) {
  const tope = ultimoCerrado(c);
  if (q.desde || q.hasta) {
    if (![q.desde, q.hasta].every((m) => MES_RE.test(m || '')) || q.desde > q.hasta) throw new HttpError(400, 'Indicá "desde" y "hasta" como AAAA-MM.');
    if (rango(q.desde, q.hasta).length > 60) throw new HttpError(400, 'El período puede ser de hasta 60 meses.');
    return { desde: q.desde, hasta: q.hasta };
  }
  if (q.mes) { const m = mesDe(q); return { desde: m, hasta: m }; }
  const anio = q.anio || (tope || c.mes_en_curso).slice(0, 4);
  if (!/^\d{4}$/.test(anio)) throw new HttpError(400, 'El año va con cuatro números.');
  const fin = tope && tope.startsWith(anio) ? tope : `${anio}-12`;
  return { desde: `${anio}-01`, hasta: fin };
}

const ESTADOS_SUC = ['activa', 'cerrada', 'sin_movimiento', 'nueva', 'todas'];
export function filtrar(c, q, porDefecto = 'activa') {
  if (q.unidad && !['min', 'minorista'].includes(plano(q.unidad))) throw new HttpError(400, 'Las sucursales son todas de Minorista. Para otra unidad usá /api/consulta/empresa.');
  const est = q.estado || porDefecto;
  if (!ESTADOS_SUC.includes(est)) throw new HttpError(400, `El estado puede ser: ${ESTADOS_SUC.join(', ')}.`);
  for (const k of ['ciudad', 'supervisor']) {
    if (q[k] && !c.sucursales.some((s) => plano(s[k]) === plano(q[k]))) {
      throw new HttpError(404, `No hay sucursales con ${k} "${String(q[k]).slice(0, 60)}". Los valores posibles están en /api/consulta/filtros.`);
    }
  }
  return c.sucursales.filter((s) => (est === 'todas' || (est === 'nueva' ? s.nueva : s.estado === est))
    && (!q.ciudad || plano(s.ciudad) === plano(q.ciudad)) && (!q.supervisor || plano(s.supervisor) === plano(q.supervisor)));
}
const limiteDe = (q, def, max) => {
  if (q.limite === undefined) return def;
  const n = Number(q.limite);
  if (!Number.isInteger(n) || n < 1 || n > max) throw new HttpError(400, `El límite va de 1 a ${max}.`);
  return n;
};

// ---- Consultas: cada una devuelve { datos, tabla } (tabla = filas planas para CSV) ----

function consultaSucursal(c, q, extra) {
  const { sucursal: s, candidatas } = buscarSucursal(c, q.buscar);
  if (!s) {
    const lista = candidatas.slice(0, 20).map((x) => ({ sucursal_id: x.id, sucursal: x.nombre, estado: x.estado }));
    return { estado: 404, datos: { encontrada: false, mensaje: lista.length ? 'Hay varias parecidas: repetí la consulta con el sucursal_id.' : 'No hay ninguna sucursal con ese nombre.', candidatas: lista }, tabla: lista };
  }
  const mes = mesDe(q, c);
  if (!mes) throw new HttpError(404, 'Todavía no hay ventas por sucursal.');
  const f = fila(c, s, mes);
  const anio = mes.slice(0, 4);
  const cerradosAnio = Object.keys(c.meses).filter((m) => m.startsWith(anio) && m <= mes && estadoMes(c, s, m) === 'cerrado').sort();
  const ac = cerradosAnio.length ? acumulado(c, s, `${anio}-01`, cerradosAnio.at(-1)) : null;
  const filas = Object.keys(c.meses).filter((m) => conHistoria(c, s, m)).sort().map((m) => fila(c, s, m));
  const historico = filas.map((x) => {
    const m = x.mes;
    return { mes: m, venta: x.venta, tipo_venta: x.tipo_venta, objetivo: x.objetivo, avance_pct: x.avance_pct, variacion_anual_pct: x.base_comparacion === 'cierre' ? x.variacion_anual_pct : null };
  });
  const activas = c.sucursales.filter((x) => x.estado === 'activa').map((x) => fila(c, x, mes));
  const puesto = (k) => {
    if (s.estado !== 'activa' || f[k] === null) return null;
    const con = activas.filter((x) => x[k] !== null);
    return { puesto: con.filter((x) => x[k] > f[k]).length + 1, de: con.length };
  };
  const { variacion: v, ...acu } = ac || {};
  return {
    datos: {
      encontrada: true, ...limpia(f), canal: s.canal, fecha_cierre: s.fecha_cierre, primer_mes_con_venta: s.primer_mes,
      acumulado_anual: ac ? { ...acu, variacion_pct: pct(v) } : null,
      ...mejorPeor(c, s, cerradosAnio), dia_a_dia: mes === c.mes_sucursales ? s.dia : null, tendencia: tendencia(c, s), puesto_venta: puesto('_valor'), puesto_cumplimiento: puesto('_cumplimiento'),
      historico_mensual: historico, ventas_diarias: extra.diarias ?? null,
      alertas: c.alertas.filter((a) => a.sucursal_id === s.id).map(({ tipo, nivel, detalle }) => ({ tipo, nivel, detalle })),
    },
    tabla: filas.map((x) => ({
      sucursal_id: s.id, sucursal: s.nombre, estado: s.estado, mes: x.mes, estado_mes: x.estado_mes, corte: x.corte, venta: x.venta, tipo_venta: x.tipo_venta, objetivo: x.objetivo, avance_pct: x.avance_pct, proyeccion: x.proyeccion,
      proyeccion_pct: x.proyeccion_pct, brecha: x.brecha, base_comparacion: x.base_comparacion, venta_anio_anterior: x.venta_anio_anterior, variacion_anual_pct: x.variacion_anual_pct, venta_mes_anterior: x.venta_mes_anterior, variacion_mensual_pct: x.variacion_mensual_pct,
    })),
  };
}

// Versión compacta de la fila: lo que más se pregunta. Con campos=todos va completa (el CSV siempre va completo).
const corta = (x) => ({
  sucursal_id: x.sucursal_id, sucursal: x.sucursal, ciudad: x.ciudad, supervisor: x.supervisor, estado: x.estado, venta: x.venta, tipo_venta: x.tipo_venta, objetivo: x.objetivo, avance_pct: x.avance_pct,
  proyeccion: x.proyeccion, brecha: x.brecha, variacion_anual_pct: x.variacion_anual_pct, ...(x.nueva ? { nueva: true } : {}),
});
// Una lista larga en JSON va por partes (limite y desde_fila); el CSV la lleva entera. Los topes mantienen la
// respuesta por debajo de los 100.000 caracteres que acepta una Acción de ChatGPT.
export const LIMITES = { ranking: [10, 200], historico: [250, 300], alertas: [100, 300] };
const MAX_FILAS_EMPRESA = 150;
function parte(filas, q) {
  const limite = limiteDe(q, ...LIMITES.historico);
  const inicio = q.desde_fila === undefined ? 1 : Number(q.desde_fila);
  if (!Number.isInteger(inicio) || inicio < 1) throw new HttpError(400, '"desde_fila" es un número desde 1.');
  const hoja = filas.slice(inicio - 1, inicio - 1 + limite);
  return { cantidad: filas.length, siguiente_fila: inicio - 1 + hoja.length < filas.length && hoja.length ? inicio + hoja.length : null, filas: hoja };
}

function consultaSucursales(c, q) {
  if (q.campos && q.campos !== 'todos') throw new HttpError(400, '"campos" solo acepta: todos.');
  const mes = mesDe(q, c);
  if (!mes) throw new HttpError(404, 'Todavía no hay ventas por sucursal.');
  const filas = filtrar(c, q).map((s) => fila(c, s, mes)).sort((a, b) => (b._valor ?? -1) - (a._valor ?? -1)).map(limpia);
  const sumar = (l, k) => { const con = l.filter((x) => x[k] !== null); return con.length ? con.reduce((t, x) => t + x[k], 0) : null; };
  const todas = sumar(filtrar(c, { ...q, estado: 'todas' }).map((s) => fila(c, s, mes)), 'venta');
  const suma = (k) => sumar(filas, k);
  return { datos: { mes, estado_mes: c.meses[mes]?.estado || 'sin_datos', corte: c.meses[mes]?.corte || null, estado_filtrado: q.estado || 'activa', cantidad: filas.length, total_venta: suma('venta'), total_venta_todas: todas, total_objetivo: suma('objetivo'), sucursales: q.campos === 'todos' ? filas : filas.map(corta) }, tabla: filas };
}

// Rankings: por venta, caída o crecimiento interanual o mensual, cumplimiento y brecha; de sucursales, ciudades o supervisores.
const TIPOS = {
  ventas: { campo: 'venta', dir: -1 },
  menor_venta: { campo: 'venta', dir: 1 },
  caida_monto: { campo: 'diferencia', dir: 1, solo: (v) => v < 0 },
  crecimiento_monto: { campo: 'diferencia', dir: -1, solo: (v) => v > 0 },
  caida_interanual: { campo: 'anual', dir: 1, solo: (v) => v < 0 },
  crecimiento_interanual: { campo: 'anual', dir: -1, solo: (v) => v > 0 },
  caida_mensual: { campo: 'mensual', dir: 1, solo: (v) => v < 0 },
  crecimiento_mensual: { campo: 'mensual', dir: -1, solo: (v) => v > 0 },
  cumplimiento: { campo: 'cumplimiento', dir: -1 },
  menor_cumplimiento: { campo: 'cumplimiento', dir: 1 },
  brecha: { campo: 'brecha', dir: 1 },
};
export const TIPOS_RANKING = Object.keys(TIPOS);

function consultaRanking(c, q) {
  const tipo = q.tipo || 'ventas';
  const t = Object.hasOwn(TIPOS, tipo) ? TIPOS[tipo] : null;
  if (!t) throw new HttpError(400, `El tipo puede ser: ${TIPOS_RANKING.join(', ')}.`);
  const por = q.por || 'sucursal';
  if (!['sucursal', 'ciudad', 'supervisor'].includes(por)) throw new HttpError(400, '"por" puede ser: sucursal, ciudad o supervisor.');
  if (q.estado && q.estado !== 'activa' && q.estado !== 'nueva') throw new HttpError(400, 'Los rankings son solo de sucursales activas.');
  const unMes = !q.desde && !q.hasta && !(q.anio && !q.mes);
  const p = unMes ? null : periodo(c, q);
  const mes = unMes ? mesDe(q, c) : null;
  if (!unMes && ['mensual'].includes(t.campo)) throw new HttpError(400, 'La variación mensual se consulta de un mes: indicá "mes".');
  if (unMes && !mes) throw new HttpError(404, 'Todavía no hay ventas por sucursal.');

  // Cada sucursal con lo que hace falta: valor (cierre o proyección), venta, objetivo y sus referencias.
  const base = filtrar(c, q).map((s) => {
    if (unMes) {
      const f = fila(c, s, mes);
      return { s, venta: f.venta, valor: f._valor, objetivo: f.objetivo, refAnual: f.venta_anio_anterior, refMensual: f.venta_mes_anterior, avisos: f.avisos };
    }
    const ms = rango(p.desde, p.hasta);
    const a = acumulado(c, s, p.desde, p.hasta);
    const cerrados = ms.map((m) => referencia(c, s, m)).filter((x) => x !== null);
    const venta = cerrados.length ? cerrados.reduce((x, y) => x + y, 0) : null;
    const objs = ms.map((m) => s.objetivos[m]);
    const completa = cerrados.length === ms.length;
    const conObjetivo = completa && objs.every((o) => o > 0);
    return {
      s, venta, valor: venta, objetivo: conObjetivo ? objs.reduce((x, y) => x + y, 0) : null, refAnual: a.completo ? a.venta_anio_anterior : null, refMensual: null, incompleta: !completa,
      avisos: completa ? [] : [`Solo ${cerrados.length} de ${ms.length} meses cerrados con venta.`],
    };
  });
  const medir = (xs) => {
    // Comparables: solo las que tienen los dos lados; así una apertura no parece crecimiento.
    const sum = (l, k) => l.reduce((n, x) => n + x[k], 0);
    const conV = xs.filter((x) => x.valor !== null);
    const conO = conV.filter((x) => x.objetivo), conA = conV.filter((x) => x.refAnual > 0), conM = conV.filter((x) => x.refMensual > 0);
    return {
      venta: conV.length ? sum(conV, 'venta') : null, valor: conV.length ? sum(conV, 'valor') : null,
      objetivo: conO.length ? sum(conO, 'objetivo') : null, cumplimiento: conO.length ? sum(conO, 'valor') / sum(conO, 'objetivo') : null,
      brecha: conO.length ? sum(conO, 'valor') - sum(conO, 'objetivo') : null,
      refAnual: conA.length ? sum(conA, 'refAnual') : null, anual: conA.length ? sum(conA, 'valor') / sum(conA, 'refAnual') - 1 : null,
      diferencia: conA.length ? sum(conA, 'valor') - sum(conA, 'refAnual') : null,
      refMensual: conM.length ? sum(conM, 'refMensual') : null, mensual: conM.length ? sum(conM, 'valor') / sum(conM, 'refMensual') - 1 : null,
      comparables: conA.length, valorComparable: conA.length ? sum(conA, 'valor') : null, conObjetivo: conO.length, valorConObjetivo: conO.length ? sum(conO, 'valor') : null, incompletas: xs.filter((x) => x.incompleta || x.valor === null).length,
    };
  };
  const grupos = new Map();
  for (const x of base) { const k = por === 'sucursal' ? x.s.id : plano(x.s[por]); if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(x); }
  const medidos = [...grupos.values()].map((xs) => ({ xs, m: medir(xs) }));
  const sirve = (g) => g.m[t.campo] !== null;
  const orden = medidos.filter((g) => sirve(g) && (!t.solo || t.solo(g.m[t.campo]))).sort((a, b) => t.dir * (a.m[t.campo] - b.m[t.campo]) || b.m.valor - a.m.valor);
  const sinCierre = unMes ? [] : rango(p.desde, p.hasta).filter((m) => c.meses[m]?.estado !== 'cerrado');
  const estadoP = unMes ? c.meses[mes]?.estado || 'sin_datos' : sinCierre.length ? 'incompleto' : 'cerrado';
  const parcial = unMes && estadoP !== 'cerrado';
  const todas = orden.map(({ xs, m }, i) => ({
    puesto: i + 1,
    ...(por === 'sucursal' ? { sucursal_id: xs[0].s.id, sucursal: xs[0].s.nombre, ciudad: xs[0].s.ciudad, supervisor: xs[0].s.supervisor, nueva: xs[0].s.nueva } : { [por]: xs[0].s[por], sucursales: xs.length, sucursales_sin_datos_completos: m.incompletas, sucursales_con_objetivo: m.conObjetivo, monto_con_objetivo: entero(m.valorConObjetivo), sucursales_comparables: m.comparables, monto_comparable: entero(m.valorComparable) }),
    venta: m.venta, proyeccion: parcial ? entero(m.valor) : null, objetivo: m.objetivo, cumplimiento_pct: pct(m.cumplimiento), brecha: entero(m.brecha),
    venta_anio_anterior: m.refAnual, diferencia_anual: entero(m.diferencia), variacion_anual_pct: pct(m.anual), venta_mes_anterior: m.refMensual, variacion_mensual_pct: pct(m.mensual),
    ...(por === 'sucursal' ? { avisos: xs[0].avisos } : {}),
  }));
  const filas = todas.slice(0, limiteDe(q, ...LIMITES.ranking));
  const sinDato = medidos.filter((g) => !sirve(g)).map((g) => (por === 'sucursal' ? g.xs[0].s.nombre : g.xs[0].s[por]));
  return {
    datos: {
      tipo, por, periodo: unMes ? { desde: mes, hasta: mes } : p, estado_periodo: estadoP, ...(sinCierre.length ? { meses_sin_cierre: sinCierre } : {}), corte: unMes ? c.meses[mes]?.corte || null : null,
      criterio: estadoP === 'cerrado' ? 'Meses cerrados: venta real contra venta real.' : estadoP === 'incompleto' ? `El período incluye meses sin cierre (${sinCierre.join(', ')}): "venta" suma solo los cerrados y no hay comparación.` : 'Mes sin cerrar: "venta" es parcial; cumplimiento, brecha y variaciones usan la proyección al cierre.',
      solo_activas: true, evaluadas: orden.length, sin_dato: { cantidad: sinDato.length, nombres: sinDato.slice(0, 200) }, ranking: filas,
    },
    tabla: todas, // el CSV va completo aunque el JSON lleve un límite
  };
}

const NOMBRE_U = Object.fromEntries(VISTAS_UNIDAD.map((u) => [u.id, u.nombre]));
function unidadDe(q) {
  if (!q.unidad) return null;
  const u = VISTAS_UNIDAD.find((x) => x.id === plano(q.unidad) || plano(x.nombre) === plano(q.unidad));
  if (!u) throw new HttpError(400, `La unidad puede ser: ${VISTAS_UNIDAD.map((x) => x.nombre).join(', ')}.`);
  return u.id;
}
const enCursoDe = (e) => {
  if (!e.publicado || e.cerrados[e.publicado.corte.slice(0, 7)]) return null;
  const r = calcularReporte(e.publicado);
  return { mes: e.publicado.corte.slice(0, 7), corte: e.publicado.corte, corteMin: r.corteMin, r, real: e.publicado.real, proyeccion: Object.fromEntries(IDS.map((id) => [id, Math.round(r.unidades[id].proyeccion)])) };
};

// Una unidad (o Baratote / Total) en un mes. Sin ingresos fijos: van aparte.
function filaUnidad(e, curso, m, u) {
  const esCurso = curso?.mes === m;
  const completoCurso = esCurso && m < e.mes_en_curso && mesCompleto(curso); // el mes en curso nunca es un cierre
  const est = esCurso ? (completoCurso ? 'cerrado' : 'en_curso') : e.cerrados[m] ? (e.fuentes[m] === 'parcial' ? 'parcial' : 'cerrado') : 'sin_datos';
  const venta = valorUnidad(esCurso ? curso.real : e.cerrados[m], u);
  const proyeccion = est === 'en_curso' ? valorUnidad(curso.proyeccion, u) : null;
  const objetivo = valorUnidad(esCurso ? e.publicado.obj : e.objetivos[m], u) || null;
  const valor = proyeccion ?? venta;
  const ref = (x) => (e.cerrados[x] && e.fuentes[x] !== 'parcial' ? valorUnidad(e.cerrados[x], u) : null);
  // Mes en curso: la misma comparativa del dashboard (meses cerrados y, si falta alguna unidad, lo cargado a mano).
  const comp = (x, k) => (e.fuentes[x] === 'parcial' ? null : valorUnidad(e.publicado.comp?.[k], u) || null);
  const aa = esCurso ? comp(mesAnioAnterior(m), 'aa') : ref(mesAnioAnterior(m)), ma = esCurso ? comp(mesPrevio(m), 'ant') : ref(mesPrevio(m));
  return {
    mes: m, unidad: u, nombre: NOMBRE_U[u], estado_mes: est === 'en_curso' && m < e.mes_en_curso ? 'parcial' : est, corte: esCurso ? corteDe(curso, u) : null, venta, tipo_venta: venta === null ? null : est === 'cerrado' ? 'cierre' : 'parcial',
    objetivo, avance_pct: objetivo && venta !== null ? pct(venta / objetivo) : null, proyeccion,
    proyeccion_pct: proyeccion !== null && objetivo ? pct(proyeccion / objetivo) : null, brecha: objetivo && valor !== null && est !== 'parcial' ? valor - objetivo : null,
    base_comparacion: est === 'parcial' || valor === null ? null : proyeccion !== null ? 'proyeccion' : 'cierre',
    venta_anio_anterior: aa, variacion_anual_pct: est === 'parcial' ? null : pct(variacion(valor, aa)),
    venta_mes_anterior: ma, variacion_mensual_pct: est === 'parcial' ? null : pct(variacion(valor, ma)),
    referencial: u === 'fbt',
  };
}

function actualEmpresa(c) {
  const e = c.empresa;
  if (!e.publicado) return null;
  const r = calcularReporte(e.publicado);
  const esParcial = (f) => e.fuentes[f(r.corte.slice(0, 7))] === 'parcial'; // un mes parcial no sirve para comparar
  const mes = r.corte.slice(0, 7);
  const est = mes >= e.mes_en_curso ? 'en_curso' : mesCompleto(r) ? 'cerrado' : 'parcial';
  const tipo = est === 'cerrado' ? 'cierre' : 'parcial';
  const x = (u, k) => ({
    unidad: u, nombre: NOMBRE_U[u], corte: corteDe(r, u), venta: k.ventas ?? k.real, tipo_venta: tipo, objetivo: k.objetivo, avance_pct: pct((k.ventas ?? k.real) / (k.objetivo || NaN)),
    proyeccion: entero(k.proyeccionVentas ?? k.proyeccion), proyeccion_pct: pct((k.proyeccionVentas ?? k.proyeccion) / (k.objetivo || NaN)), brecha_proyectada: entero((k.proyeccionVentas ?? k.proyeccion) - k.objetivo),
    variacion_anual_pct: esParcial(mesAnioAnterior) ? null : pct(k.varAa), variacion_mensual_pct: esParcial(mesPrevio) ? null : pct(k.varAnt), dias_operados: k.diasOperados, dias_mes: k.diasMes, dias_restantes: k.diasRestantes, venta_diaria_promedio: entero(k.promedioDia), falta_para_objetivo: Math.max(k.objetivo - (k.ventas ?? k.real), 0),
    venta_diaria_necesaria: k.diasRestantes > 0 ? entero(Math.max(k.objetivo - (k.ventas ?? k.real), 0) / k.diasRestantes) : null, referencial: u === 'fbt',
    ...(e.dias?.[u] ? { ventas_incorporadas_hasta: e.dias[u].ventas_incorporadas_hasta, dias_operados_segun_reglas: e.dias[u].dias_operados_reglas, dias_mes_segun_reglas: e.dias[u].dias_mes_reglas } : {}),
  });
  const t = r.total;
  return {
    mes, estado_mes: est, tipo_venta: tipo, corte: r.corte, corte_minorista: r.corteMin, dias_cargados_a_mano: r.manual, unidades: UNIDADES.map((u) => x(u.id, r.unidades[u.id])), baratote: x('bar', r.baratote), total_ventas: x('total', t),
    ingresos_fijos: { total: sumaFijos(r.fijos), detalle: r.fijos.map(({ nombre, monto }) => ({ nombre, monto })), nota: 'No son ventas. Ya están sumados en total_con_ingresos_fijos: no volver a sumarlos.' },
    total_con_ingresos_fijos: { monto: t.real, tipo_venta: tipo, objetivo: t.objetivo, falta_para_objetivo: t.faltante, dias_restantes: t.diasRestantes, venta_diaria_necesaria: t.diasRestantes > 0 ? entero(t.necesarioDia) : null, brecha_proyectada: entero(t.proyeccion - t.objetivo), avance_pct: pct(t.avance), proyeccion: entero(t.proyeccion), proyeccion_pct: pct(t.proyeccionPct), situacion: estado(t.proyeccionPct).texto },
  };
}

// Acumulado de los meses cerrados de un año anterior; la comparación, solo si están todos del otro lado.
function acumuladoDe(l) {
  const venta = l.reduce((t, f) => t + f.venta, 0);
  const antes = l.every((f) => f.venta_anio_anterior !== null) ? l.reduce((t, f) => t + f.venta_anio_anterior, 0) : null;
  return { meses: l.length, incluye_mes_parcial: false, venta, venta_anio_anterior: antes, variacion_anual_pct: pct(variacion(venta, antes)) };
}

function consultaEmpresa(c, q) {
  const e = c.empresa;
  const curso = enCursoDe(e);
  const u = unidadDe(q);
  const conocidos = [...new Set([...Object.keys(e.cerrados), ...(curso ? [curso.mes] : [])])].sort();
  if (!conocidos.length) throw new HttpError(404, 'Todavía no hay datos publicados.');
  const mes = q.mes ? mesDe(q) : null;
  const anio = q.anio || (mes || conocidos.at(-1)).slice(0, 4);
  if (!/^\d{4}$/.test(anio)) throw new HttpError(400, 'El año va con cuatro números.');
  const ms = q.desde || q.hasta ? (() => { const p = periodo(c, q); return conocidos.filter((m) => m >= p.desde && m <= p.hasta); })() : mes ? [mes] : conocidos.filter((m) => m.startsWith(anio));
  const us = u ? [u] : VISTAS_UNIDAD.map((x) => x.id);
  if (ms.length * us.length > MAX_FILAS_EMPRESA && q.formato !== 'csv') throw new HttpError(400, 'Son demasiados meses para todas las unidades juntas: indicá una "unidad" o un período de hasta 24 meses.');
  const filas = ms.flatMap((m) => us.map((x) => filaUnidad(e, curso, m, x)));
  const enCursoAnual = curso ? { mes: curso.mes, real: curso.real, proyeccion: curso.proyeccion } : null;
  const cerradosAnio = (x) => filas.filter((f) => f.unidad === x && f.estado_mes === 'cerrado' && f.venta !== null);
  const anual = resumenAnual(e.cerrados, enCursoAnual, 'total');
  const resumen = us.map((x) => {
    const l = cerradosAnio(x);
    const r = !q.desde && !mes && anual?.anio === Number(anio) ? resumenAnual(e.cerrados, enCursoAnual, x) : null;
    const varios = l.length > 1;
    const mejor = varios ? l.reduce((a, f) => (f.venta > a.venta ? f : a)) : null, peor = varios ? l.reduce((a, f) => (f.venta < a.venta ? f : a)) : null;
    return {
      unidad: x, nombre: NOMBRE_U[x], mejor_mes: mejor && { mes: mejor.mes, venta: mejor.venta }, peor_mes: peor && { mes: peor.mes, venta: peor.venta },
      acumulado_cerrado: r ? { meses: r.n, incluye_mes_parcial: Array.from({ length: r.n }, (_, i) => e.fuentes[`${anio}-${String(i + 1).padStart(2, '0')}`]).includes('parcial'), venta: r.ytd.y, venta_anio_anterior: r.ytd.y1, variacion_anual_pct: pct(r.varYtd1) } : !q.desde && !mes && l.length ? acumuladoDe(l) : null,
      proyeccion_anual: r?.proyeccion ? { monto: entero(r.proyeccion.total), variacion_anual_pct: pct(r.proyeccion.vsAnioAnterior) } : null,
    };
  });
  const crecimiento = e.metas[anio];
  const meta = crecimiento === undefined ? null : metaAnual(e.cerrados, enCursoAnual, Number(anio), crecimiento)
    .filter((x) => us.includes(x.id)).map((x) => ({ unidad: x.id, objetivo_anual: entero(x.meta), estimado: x.estimado, avance_pct: pct(x.avance ?? null) }));
  const series = mes && e.series[mes] ? e.series[mes].map((h, i, l) => ({
    corte: h.corte, ...Object.fromEntries(us.map((x) => [`${x}_acumulado`, valorUnidad(h.real, x)])),
    ...Object.fromEntries(us.map((x) => [`${x}_desde_corte_anterior`, i ? valorUnidad(h.real, x) - valorUnidad(l[i - 1].real, x) : valorUnidad(h.real, x)])),
  })) : null;
  return {
    datos: {
      periodo: { desde: ms[0] || null, hasta: ms.at(-1) || null }, actual: ms.includes(c.corte_empresa?.slice(0, 7)) ? actualEmpresa(c) : null, resumen,
      crecimiento_objetivo_anual_pct: crecimiento === undefined ? null : pct(crecimiento), objetivo_anual: meta, meses: filas, serie_por_corte: series,
      nota: 'Las ventas no incluyen ingresos fijos. Fineboats es referencial. "bar" es Mayorista + Minorista: no sumarlo otra vez.',
    },
    tabla: filas,
  };
}

// Ventas de cada sucursal mes por mes, para análisis o exportar.
function consultaHistorico(c, q, extra) {
  if (q.detalle && !['mensual', 'diario'].includes(q.detalle)) throw new HttpError(400, 'El detalle puede ser mensual o diario.');
  let lista = filtrar(c, q, 'todas');
  if (q.buscar) {
    const { sucursal: s } = buscarSucursal(c, q.buscar);
    if (!s) throw new HttpError(404, 'No encontré una única sucursal con ese nombre. Probá con /api/consulta/sucursal.');
    lista = lista.filter((x) => x.id === s.id);
  }
  if (q.detalle === 'diario') {
    const mes = mesDe(q, c);
    const ids = new Map(lista.map((s) => [s.nombre, s]));
    const filas = (extra.filas || []).filter((x) => ids.has(x.sucursal)).map((x) => ({ fecha: x.fecha, sucursal_id: ids.get(x.sucursal).id, sucursal: x.sucursal, venta: x.monto }))
      .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.sucursal.localeCompare(b.sucursal));
    return { datos: { detalle: 'diario', mes, dia_incompleto: c.meses[mes]?.dia_incompleto || null, ...parte(filas, q) }, tabla: filas };
  }
  const p = q.desde || q.hasta || q.mes || q.anio ? periodo(c, q) : { desde: c.inicio_sucursales, hasta: c.mes_sucursales };
  if (q.anio && !q.mes && !q.desde) p.hasta = `${q.anio}-12`;
  const ms = Object.keys(c.meses).filter((m) => m >= p.desde && m <= p.hasta).sort();
  const filas = lista.flatMap((s) => ms.filter((m) => conHistoria(c, s, m)).map((m) => {
    const x = fila(c, s, m);
    return { mes: m, sucursal_id: s.id, sucursal: s.nombre, estado: s.estado, ciudad: s.ciudad, supervisor: s.supervisor, venta: x.venta, tipo_venta: x.tipo_venta, objetivo: x.objetivo, proyeccion: x.proyeccion, variacion_anual_pct: x.variacion_anual_pct, base_comparacion: x.base_comparacion };
  }));
  return { datos: { detalle: 'mensual', periodo: p, ...parte(filas, q) }, tabla: filas };
}

export const TIPOS_ALERTA = ['riesgo_objetivo', 'caida_interanual', 'sin_venta_reciente', 'sin_movimiento', 'pierde_participacion', 'bajo_piso', 'dias_incoherentes', 'corte_adelantado', 'minorista_no_coincide',
  'dia_incompleto', 'dias_sin_cargar', 'mes_parcial', 'cierre_sin_marcar', 'cerrada_con_ventas', 'sucursal_nueva', 'datos_incompletos', 'nombre_duplicado'];
function consultaAlertas(c, q) {
  let l = c.alertas;
  if (q.nivel) { if (!Object.hasOwn(RANGO_NIVEL, q.nivel)) throw new HttpError(400, 'El nivel puede ser: alto, medio o bajo.'); l = l.filter((a) => a.nivel === q.nivel); }
  if (q.tipo && !TIPOS_ALERTA.includes(q.tipo)) throw new HttpError(400, `El tipo de alerta puede ser: ${TIPOS_ALERTA.join(', ')}.`);
  if (q.tipo) l = l.filter((a) => a.tipo === q.tipo);
  if (q.buscar) { const { sucursal: s } = buscarSucursal(c, q.buscar); if (!s) throw new HttpError(404, 'No encontré una única sucursal con ese nombre.'); l = l.filter((a) => a.sucursal_id === s.id); }
  const cuenta = {};
  l.forEach((a) => { cuenta[a.tipo] = (cuenta[a.tipo] || 0) + 1; });
  const filas = l.slice(0, limiteDe(q, ...LIMITES.alertas));
  return { datos: { mes: c.mes_sucursales, total: l.length, mostradas: filas.length, por_tipo: cuenta, alertas: filas }, tabla: l };
}

function consultaResumen(c) {
  const activas = c.sucursales.filter((s) => s.estado === 'activa');
  const mes = c.mes_sucursales;
  const fs = mes ? activas.map((s) => fila(c, s, mes)) : [];
  const sum = (k) => fs.reduce((t, x) => t + (x[k] || 0), 0);
  const conO = fs.filter((x) => x.objetivo && x._valor !== null);
  const cuenta = (x) => c.sucursales.filter((s) => s.estado === x).length;
  const datos = {
    empresa: actualEmpresa(c),
    sucursales: mes ? {
      mes, estado_mes: c.meses[mes].estado, corte: c.meses[mes].corte, activas: activas.length, cerradas: cuenta('cerrada'), sin_movimiento: cuenta('sin_movimiento'), nuevas: activas.filter((s) => s.nueva).length,
      venta: sum('venta'), venta_todas: c.sucursales.reduce((t, s) => t + (fila(c, s, mes).venta || 0), 0), objetivo: sum('objetivo'), proyeccion_pct: conO.length ? pct(conO.reduce((t, x) => t + x._valor, 0) / conO.reduce((t, x) => t + x.objetivo, 0)) : null,
      en_camino: conO.filter((x) => x._cumplimiento >= 1).length, ajustadas: conO.filter((x) => x._cumplimiento >= 0.9 && x._cumplimiento < 1).length, en_riesgo: conO.filter((x) => x._cumplimiento < 0.9).length,
    } : null,
    conciliacion_minorista: c.conciliacion,
    alertas_altas: c.alertas.filter((a) => a.nivel === 'alto').length, alertas_total: c.alertas.length,
  };
  return { datos, tabla: datos.empresa ? [...datos.empresa.unidades, datos.empresa.baratote, datos.empresa.total_ventas].map((x) => ({ corte: datos.empresa.corte, ...x })) : [] };
}

function consultaFiltros(c) {
  const unicos = (k) => [...new Set(c.sucursales.map((s) => s[k]))].sort((a, b) => a.localeCompare(b, 'es'));
  const datos = {
    sucursales: c.sucursales.map((s) => ({ sucursal_id: s.id, sucursal: s.nombre, estado: s.estado, nueva: s.nueva })), ciudades: unicos('ciudad'), supervisores: unicos('supervisor'),
    unidades: VISTAS_UNIDAD.map(({ id, nombre }) => ({ id, nombre })), meses_sucursales: c.meses, meses_empresa: [...Object.keys(c.empresa.cerrados), ...(c.corte_empresa ? [c.corte_empresa.slice(0, 7)] : [])].filter((m, i, l) => l.indexOf(m) === i).sort(),
    tipos_ranking: TIPOS_RANKING, reglas: c.reglas,
  };
  return { datos, tabla: datos.sucursales };
}

// Tickets: solo cantidades por departamento, estado y urgencia. Sin títulos, textos, personas ni sucursales.
export function consultaTickets(todos, config, ahora = Date.now(), q = {}) {
  const areas = new Map(config.areas.map((a) => [a.id, a.nombre]));
  const hace30 = ahora - 30 * 864e5;
  const nombre = (t) => areas.get(t.area) || 'Área eliminada';
  const elegir = (k, lista, texto) => {
    if (!q[k]) return null;
    const x = lista.find((y) => plano(y.id) === plano(q[k]) || plano(y.nombre) === plano(q[k]));
    if (!x) throw new HttpError(400, `${texto} puede ser: ${lista.map((y) => y.nombre).join(', ')}.`);
    return x;
  };
  const todas = [...new Set([...areas.values(), ...todos.map(nombre)])];
  const dep = elegir('departamento', todas.map((n) => ({ id: n, nombre: n })), 'El departamento');
  const est = elegir('estado', ESTADOS, 'El estado'), urg = elegir('urgencia', PRIORIDADES, 'La urgencia');
  const tickets = todos.filter((t) => (!dep || nombre(t) === dep.nombre) && (!est || t.estado === est.id) && (!urg || t.prioridad === urg.id));
  const deps = dep ? [dep.nombre] : todas;
  const horas = (ms) => (ms === null ? null : Math.round(ms / 36e4) / 10);
  const cuenta = (l) => ({
    abiertos: l.filter(estaAbierto).length, vencidos: l.filter((t) => estaVencido(t, config.plazos, ahora)).length, urgentes: l.filter((t) => estaAbierto(t) && t.prioridad === 'urgente').length, sin_tomar: l.filter((t) => t.estado === 'abierto' && !t.asignado).length,
    por_estado: Object.fromEntries(ESTADOS.map((e) => [e.id, l.filter((t) => t.estado === e.id).length])),
    abiertos_por_urgencia: Object.fromEntries(PRIORIDADES.map((p) => [p.id, l.filter((t) => estaAbierto(t) && t.prioridad === p.id).length])),
    resueltos_30_dias: l.filter((t) => t.estado === 'resuelto' && t.cerrado && Date.parse(t.cerrado) >= hace30).length,
    promedio_resolucion_horas: horas(resumenTickets(l, config, ahora).promedioResolucion),
  });
  const tabla = [];
  for (const d of deps) for (const e of ESTADOS) for (const p of PRIORIDADES) {
    const n = tickets.filter((t) => nombre(t) === d && t.estado === e.id && t.prioridad === p.id).length;
    if (n) tabla.push({ departamento: d, estado: e.nombre, urgencia: p.nombre, cantidad: n });
  }
  const filtros = { ...(dep && { departamento: dep.nombre }), ...(est && { estado: est.nombre }), ...(urg && { urgencia: urg.nombre }) };
  const sucursales = resumenTickets(tickets, config, ahora).porSucursal.map((s) => ({ sucursal: s.sucursal, abiertos: s.abiertos, vencidos: s.vencidos, urgentes: s.urgentes, mas_viejo: s.masViejo }));
  return { datos: { total: tickets.length, filtros, ...cuenta(tickets), departamentos: deps.map((d) => ({ departamento: d, ...cuenta(tickets.filter((t) => nombre(t) === d)) })), detalle: tabla, sucursales_con_abiertos: sucursales }, tabla };
}

// Rutas y parámetros que acepta cada una. Un parámetro desconocido se rechaza: así un filtro mal escrito
// nunca devuelve el total como si fuera lo filtrado.
export const RUTAS = {
  resumen: { fn: consultaResumen, params: [], que: 'Empresa por unidad, sucursales y alertas del mes.' },
  sucursal: { fn: consultaSucursal, params: ['buscar', 'mes', 'anio', 'diario'], que: 'Todo de una sucursal: venta, objetivo, avance, proyección, brecha, comparación, histórico y alertas.' },
  sucursales: { fn: consultaSucursales, params: ['mes', 'anio', 'ciudad', 'supervisor', 'estado', 'unidad', 'campos'], que: 'Tabla de sucursales de un mes.' },
  ranking: { fn: consultaRanking, params: ['tipo', 'por', 'mes', 'anio', 'desde', 'hasta', 'ciudad', 'supervisor', 'estado', 'unidad', 'limite'], que: 'Ranking de sucursales activas, ciudades o supervisores.' },
  analisis: { fn: consultaAnalisis, params: ['mes', 'anio', 'desde', 'hasta', 'ciudad', 'supervisor'], que: 'Sucursales que explican el 80% de la pérdida, tres meses en caída, en recuperación, mismas sucursales (sin aperturas ni cierres) y venta por día de la semana. Solo meses cerrados.' },
  empresa: { fn: consultaEmpresa, params: ['unidad', 'mes', 'anio', 'desde', 'hasta'], que: 'Unidades de negocio: meses, acumulado, mejor y peor mes, objetivo anual e ingresos fijos.' },
  historico: { fn: consultaHistorico, params: ['buscar', 'mes', 'anio', 'desde', 'hasta', 'detalle', 'ciudad', 'supervisor', 'estado', 'unidad', 'limite', 'desde_fila'], que: 'Ventas por sucursal, mes por mes o día por día (detalle=diario, un mes).' },
  alertas: { fn: consultaAlertas, params: ['tipo', 'nivel', 'buscar', 'limite'], que: 'Alertas de riesgo y de datos incompletos (analíticas). Las que muestra la pestaña Alertas están en alertas-portal.' },
  tickets: { params: ['departamento', 'estado', 'urgencia'], que: 'Cantidad de tickets por departamento, estado y urgencia: abiertos, vencidos, sin tomar, resueltos y tiempo promedio (en vivo).' },
  filtros: { fn: consultaFiltros, params: [], que: 'Valores posibles de cada filtro, meses disponibles y reglas operativas.' },
};

export function validarParametros(recurso, q, rutas = RUTAS) {
  const ok = [...rutas[recurso].params, 'formato'];
  const mal = Object.keys(q).filter((k) => !ok.includes(k));
  if (mal.length) throw new HttpError(400, `Parámetro no reconocido: ${mal.map((x) => x.slice(0, 30)).join(', ')}. Esta consulta acepta: ${ok.join(', ')}.`);
  if (q.formato && !['json', 'csv', 'html'].includes(q.formato)) throw new HttpError(400, 'El formato puede ser json, html o csv.');
  if (q.desde || q.hasta) {
    if (q.mes || q.anio) throw new HttpError(400, 'Usá "desde" y "hasta", o "mes" / "anio", pero no juntos.');
    if (q.detalle === 'diario') throw new HttpError(400, 'El detalle diario es de un solo mes: indicá "mes" en lugar de "desde" y "hasta".');
  }
}
export const mesPedido = (c, q) => mesDe(q, c);

// CSV para Excel en español (; y coma decimal). Un texto que empieza como fórmula se neutraliza.
export function aCsv(filas) {
  if (!filas.length) return '\ufeff';
  const cols = [...new Set(filas.flatMap((f) => Object.keys(f)))];
  const celda = (v) => {
    if (typeof v === 'number') return String(v).replace('.', ',');
    if (typeof v === 'boolean') return v ? 'sí' : 'no';
    let s = Array.isArray(v) ? v.join(' ') : v && typeof v === 'object' ? JSON.stringify(v) : String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '\ufeff' + [cols, ...filas.map((f) => cols.map((k) => f[k]))].map((r) => r.map(celda).join(';')).join('\r\n');
}
