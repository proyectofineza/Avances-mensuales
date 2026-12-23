// Consulta ejecutiva: lo que muestra cada pantalla del portal al perfil de solo lectura, en números.
// Cada consulta lee las mismas fuentes que su pantalla y usa las mismas funciones de public/js/*: acá no hay
// fórmulas nuevas. "leer" trae los datos (io: ver consulta.mjs) y "fn" es pura: { datos, tabla }.
// La diferencia con las consultas de consulta-datos.mjs: aquellas miran solo sucursales activas y hasta el último
// día completo; estas siguen el criterio de la pantalla, así los números coinciden con lo que se ve.
// No salen: usuarios, encargados, quién publicó ni acciones de carga.
import { HttpError } from './auth.mjs';
import { conComparativa, conFijos } from './meses.mjs';
import { RUTAS, buscarSucursal, mesPedido, pct, plano } from './consulta-datos.mjs';
import {
  UNIDADES, IDS, DIAS_SEMANA, PESOS_MINORISTA, AJUSTE_LLUVIA, calcularReporte, corteDe, cumplimientoPlan, estado, fraccionPonderada,
  normalizarFeriados, normalizarFijos, parseCorte, planRestante, proyeccionLluvia, ultimoDiaDelMes,
} from '../../public/js/calc.js';
import {
  alertasSucursales, avanceSucursales, bajoLaLupa, compararDias, mismoDiaSemana, pesoSemana, resumenZonas, resumirMes, ultimasSemanas, ultimoDiaCompleto, zonaSugerida,
} from '../../public/js/sucursales.js';
import { SIN_SUPERVISOR, coberturaMatriz, matrizSucursales, mejorasSucursales, mesAnioAnterior, mesPrevio, resumenSupervisores, sumarDias } from '../../public/js/reportes.js';
import { VISTAS_UNIDAD, faltaParaIgualar, metaAnual, resumenAnual, tablaVariaciones, valorUnidad } from '../../public/js/anual.js';
import { armarContexto } from '../../public/js/informe.js';

const gs = (v) => (v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v));
const wdDe = (f) => new Date(`${f}T12:00:00Z`).getUTCDay();
const diaNombre = (f) => DIAS_SEMANA.find((d) => d.wd === wdDe(f)).nombre.toLowerCase();
const suma = (l) => l.reduce((a, b) => a + b, 0);
const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;
const uno = (q, k, valores, def) => {
  if (q[k] === undefined) return def;
  const v = plano(q[k]).replace(/-/g, '_');
  if (!valores.includes(v)) throw new HttpError(400, `"${k}" puede ser: ${valores.join(', ')}.`);
  return v;
};
const entero = (q, k, def, max) => {
  if (q[k] === undefined) return def;
  const n = Number(q[k]);
  if (!Number.isInteger(n) || n < 1 || n > max) throw new HttpError(400, `"${k}" va de 1 a ${max}.`);
  return n;
};

// ---------- Unidades de negocio ----------

const NOMBRE_U = Object.fromEntries(VISTAS_UNIDAD.map((u) => [u.id, u.nombre]));
export const IDS_UNIDAD = VISTAS_UNIDAD.map((u) => u.id);
function unidadDe(q, def = null) {
  if (!q.unidad) return def;
  const u = VISTAS_UNIDAD.find((x) => x.id === plano(q.unidad) || plano(x.nombre) === plano(q.unidad));
  if (!u) throw new HttpError(400, `La unidad puede ser: ${IDS_UNIDAD.join(', ')}.`);
  return u.id;
}
const de = (r, u) => (u === 'total' ? r.total : u === 'bar' ? r.baratote : r.unidades[u]);

// Una unidad como la muestra el Dashboard. En "total", las ventas y los ingresos fijos van separados y también sumados.
function unidadDash(r, u) {
  const k = de(r, u);
  const esTotal = u === 'total';
  return {
    unidad: u, nombre: NOMBRE_U[u], corte: u === 'min' ? r.corteMin : r.corte,
    venta: gs(k.ventas ?? k.real), ...(esTotal ? { ingresos_fijos: gs(k.fijos), venta_mas_ingresos_fijos: gs(k.real) } : {}),
    objetivo: gs(k.objetivo), avance_pct: pct(k.avance), falta_para_objetivo: gs(k.faltante),
    proyeccion: gs(k.proyeccionVentas ?? k.proyeccion), ...(esTotal ? { proyeccion_mas_ingresos_fijos: gs(k.proyeccion) } : {}),
    proyeccion_pct: pct(k.proyeccionPct), brecha_proyectada: gs(k.proyeccion - k.objetivo), situacion: estado(k.proyeccionPct).texto,
    dias_operados: k.diasOperados, dias_mes: k.diasMes, dias_restantes: k.diasRestantes, ritmo_ideal_pct: pct(k.ritmoIdeal),
    venta_diaria_promedio: gs(k.promedioDia), venta_diaria_ideal: gs(k.promedioIdeal), venta_diaria_necesaria: gs(k.necesarioDia),
    venta_mes_anterior: k.ant > 0 ? gs(k.ant) : null, variacion_mensual_pct: pct(k.varAnt), venta_anio_anterior: k.aa > 0 ? gs(k.aa) : null, variacion_anual_pct: pct(k.varAa),
    referencial: u === 'fbt', proyeccion_ponderada: Boolean(k.ponderada),
  };
}
const ORDEN_U = ['bar', 'may', 'min', 'fgl', 'fbt'];
const NOTA_FIJOS = 'En el total, avance_pct, proyeccion_pct, falta_para_objetivo, brecha_proyectada y venta_diaria_necesaria incluyen los ingresos fijos una sola vez, como el Dashboard. Las variaciones comparan solo ventas. "bar" es Mayorista + Minorista: no sumarlo otra vez.';

async function leerPublicado(io, c) {
  const crudo = await io.getJSON('published');
  if (!crudo?.corte) throw new HttpError(404, 'Todavía no hay datos publicados.');
  const p = conComparativa(crudo, c.empresa.cerrados);
  return { p, history: conFijos(await io.getJSON(`history/${p.corte.slice(0, 7)}`, []), p) };
}

// Clima para lo que queda del mes: pronóstico, parte de la venta de Minorista que se espera cada día y ajuste por lluvia.
function climaDash(r, p, clima) {
  const c = parseCorte(p.corte);
  const desde = r.corteMin.slice(0, 7) === p.corte.slice(0, 7) ? Number(r.corteMin.slice(8)) : 0;
  const ultimo = Number(ultimoDiaDelMes(p.corte).slice(8));
  const mes = p.corte.slice(0, 7), fecha = (d) => `${mes}-${String(d).padStart(2, '0')}`;
  const porWd = Object.fromEntries(DIAS_SEMANA.map((d) => [d.wd, Number((p.pesos || PESOS_MINORISTA)[d.k]) || 0]));
  const esp = new Map((p.especiales || []).map((e) => [e.fecha, e.factor]));
  const peso = (d) => porWd[new Date(Date.UTC(c.y, c.m - 1, d)).getUTCDay()] * (esp.get(fecha(d)) ?? 1);
  const total = suma(Array.from({ length: ultimo }, (_, i) => peso(i + 1)));
  const porFecha = new Map((clima?.dias || []).map((d) => [d.fecha, d]));
  const dias = [];
  for (let d = desde + 1; d <= ultimo; d++) {
    const x = porFecha.get(fecha(d));
    dias.push({ fecha: fecha(d), dia: diaNombre(fecha(d)), temperatura_maxima: x?.tmax ?? null, temperatura_minima: x?.tmin ?? null, lluvia_mm: x?.lluvia ?? null, llueve: x ? x.lluvia >= AJUSTE_LLUVIA.umbralMm : null, parte_de_la_venta_del_mes_pct: total > 0 ? pct(peso(d) / total) : null });
  }
  const aj = proyeccionLluvia(p, clima?.dias || []);
  return {
    zona: 'Área central de Paraguay (Asunción)', fuente: 'MET Norway', actualizado: clima?.actualizado || null, vencido: Boolean(clima?.vencido), dias,
    ajuste_por_lluvia: aj?.conPronostico ? {
      referencial: true, proyeccion_minorista: gs(r.unidades.min.proyeccion), proyeccion_minorista_ajustada: gs(aj.proyeccion), proyeccion_ajustada_pct: pct(aj.proyeccionPct), variacion_pct: pct(aj.variacion),
      dias_restantes: aj.diasRestantes, dias_con_lluvia: aj.conLluvia, dias_secos: aj.conPronostico - aj.conLluvia, dias_sin_pronostico: aj.diasRestantes - aj.conPronostico,
    } : null,
  };
}

function consultaDashboard(c, q, { p, history, clima, suc }) {
  const r = calcularReporte(p);
  const t = r.total;
  const unidades = ORDEN_U.map((u) => unidadDash(r, u));
  const total = unidadDash(r, 'total');
  const puntos = history.slice(-8).map((h) => ({ h, r: calcularReporte(h) }));
  const x = suc ? pantallaSuc(suc) : null;
  const mismoMes = x?.mes === p.corte.slice(0, 7);
  const finde = (clima?.dias || []).filter((d) => d.fecha > p.corte && [0, 5, 6].includes(wdDe(d.fecha))).slice(0, 3);
  const parte = (v) => (t.real > 0 ? pct(v / t.real) : null);
  return {
    datos: {
      mes: p.corte.slice(0, 7), corte: r.corte, corte_minorista: r.corteMin, publicado_en: p.publicadoEn || null, mes_publicado_es_el_actual: p.corte.slice(0, 7) === c.mes_en_curso, dias_cargados_a_mano: r.manual,
      vista_rapida: {
        proyeccion_pct: total.proyeccion_pct, situacion: total.situacion, avance_pct: total.avance_pct, diferencia_con_ritmo_ideal_puntos: pct(t.avance - t.ritmoIdeal),
        unidades_en_riesgo: unidades.filter((u) => ['bar', 'fgl', 'fbt'].includes(u.unidad) && de(r, u.unidad).proyeccionPct < 0.9).map(({ unidad, nombre, proyeccion_pct }) => ({ unidad, nombre, proyeccion_pct })),
        sucursales_sin_venta_reciente: mismoMes ? x.alertas.sinVentaReciente.length : null, sucursales_vendiendo_menos: mismoMes ? x.alertas.caidas.length : null,
        proximo_fin_de_semana: finde.map((d) => ({ fecha: d.fecha, dia: diaNombre(d.fecha), lluvia_mm: d.lluvia, llueve: d.lluvia >= AJUSTE_LLUVIA.umbralMm, temperatura_maxima: d.tmax })),
      },
      total, unidades, ingresos_fijos: r.fijos.map(({ nombre, monto }) => ({ nombre, monto })),
      composicion: [...ORDEN_U.map((u) => ({ concepto: NOMBRE_U[u], unidad: u, dentro_de_baratote: u === 'may' || u === 'min', monto: gs(de(r, u).real), parte_del_total_pct: parte(de(r, u).real) })),
        ...(t.fijos > 0 ? [{ concepto: 'Ingresos fijos', unidad: null, dentro_de_baratote: false, monto: gs(t.fijos), parte_del_total_pct: parte(t.fijos) }] : [])],
      evolucion_por_publicacion: puntos.map(({ h, r: y }) => ({
        corte: h.corte, corte_minorista: y.corteMin, avance_total_pct: pct(y.total.avance), ritmo_ideal_pct: pct(y.total.ritmoIdeal), proyeccion_total_pct: pct(y.total.proyeccionPct), ventas_total: gs(y.total.ventas), ingresos_fijos: gs(y.total.fijos),
        unidades: ORDEN_U.map((u) => ({ unidad: u, venta: gs(de(y, u).real), avance_pct: pct(de(y, u).avance) })),
      })),
      clima: climaDash(r, p, clima),
      nota: NOTA_FIJOS,
    },
    tabla: [...unidades, total].map((u) => ({ corte_empresa: r.corte, ...u })),
  };
}

const METAS = { 95: 0.95, 100: 1, 105: 1.05 };
function consultaPlan(c, q, { p, history, clima }) {
  const u = unidadDe(q, 'total');
  const metaPct = q.meta === undefined ? '100' : String(q.meta).replace('%', '');
  if (!Object.hasOwn(METAS, metaPct)) throw new HttpError(400, 'La meta puede ser 95, 100 o 105 (por ciento del objetivo).');
  const meta = METAS[metaPct];
  const r = calcularReporte(p);
  const k = de(r, u);
  const elegir = (x) => (u === 'total' ? x.total : u === 'bar' ? x.baratote : (x.unidades[u]));
  const tramos = cumplimientoPlan(history).slice(-7).map((t) => { const { plan, vendido } = elegir(t); return { desde: t.desde, hasta: t.hasta, dias: t.dias, plan: gs(plan), vendido: gs(vendido), diferencia: gs(vendido - plan), cumplido_pct: plan > 0 ? pct(vendido / plan) : null }; });
  const plan = planRestante(p, { meta, pronostico: clima?.dias || [] });
  const base = { unidad: u, nombre: NOMBRE_U[u], corte: r.corte, corte_minorista: r.corteMin, meta_pct: Number(metaPct) };
  const cumplimiento = { tramos, plan_total: suma(tramos.map((t) => t.plan)), vendido_total: suma(tramos.map((t) => t.vendido)), nota: 'Entre cada publicación y la anterior: lo que pedía el plan (meta 100 %, sin clima) y lo que se vendió.' };
  if (!plan) return { datos: { ...base, disponible: false, mensaje: 'Con los días cargados a mano no se puede armar el plan por fecha.', resumen: null, dias: [], plan_contra_vendido: cumplimiento }, tabla: [] };
  const x = elegir(plan);
  const esp = new Map((p.especiales || []).map((e) => [e.fecha, e]));
  const lista = u === 'min' ? x.dias : x.dias.filter((d) => d.fecha > p.corte || d.monto > 0);
  const soloMin = u === 'min' ? 0 : lista.filter((d) => d.fecha <= p.corte).length;
  const quedan = lista.length ? Math.max(lista.length - soloMin, 1) : 0;
  const dias = lista.map((d) => ({
    fecha: d.fecha, dia: diaNombre(d.fecha), vender: gs(d.monto), parte_de_lo_que_falta_pct: x.faltante > 0 ? pct(d.monto / x.faltante) : null, acumulado: gs(d.acumulado), acumulado_de_la_meta_pct: x.objetivo > 0 ? pct(d.acumulado / x.objetivo) : null,
    lluvia: d.lluvia ?? null, fecha_especial_factor: esp.get(d.fecha)?.factor ?? null, solo_minorista: u !== 'min' && d.fecha <= p.corte,
  }));
  return {
    datos: {
      ...base, disponible: lista.length > 0, mensaje: lista.length ? null : 'El corte es el último día del mes: no quedan días por vender.',
      resumen: { venta: gs(x.real), meta: gs(x.objetivo), venta_de_la_meta_pct: x.objetivo > 0 ? pct(x.real / x.objetivo) : null, falta_para_la_meta: gs(x.faltante), dias_que_quedan: quedan, venta_diaria_promedio: gs(k.promedioDia), venta_diaria_ideal: gs(k.promedioIdeal * meta), venta_diaria_necesaria: quedan ? gs(x.faltante / quedan) : null },
      dias, plan_contra_vendido: cumplimiento, nota: 'Montos solo de ventas, sin ingresos fijos, como la tarjeta "Cuánto vender cada día que queda". Minorista se reparte por el peso de cada día; Fineglass, entre sus días hábiles; el resto, en partes iguales.',
    },
    tabla: dias.map((d) => ({ unidad: u, meta_pct: Number(metaPct), ...d })),
  };
}

// Lo publicado desde Cargar ventas y cada corte del mes: sin borradores ni nada para editar.
function consultaPublicacion(c, q, { mes, p, history }) {
  const cortes = history.map((h) => ({ corte: h.corte, corte_minorista: corteDe(h), publicado_en: h.publicadoEn || null, ...Object.fromEntries(IDS.map((id) => [`venta_${id}`, gs(Number(h.real?.[id]) || 0)])), venta_total: gs(suma(IDS.map((id) => Number(h.real?.[id]) || 0))) }));
  const r = p ? calcularReporte(p) : null;
  return {
    datos: {
      mes, meses_disponibles: Object.keys(c.empresa.series).sort(),
      publicado: r ? {
        corte: r.corte, corte_minorista: r.corteMin, publicado_en: p.publicadoEn || null, dias_cargados_a_mano: r.manual,
        unidades: UNIDADES.map((u) => ({ unidad: u.id, nombre: u.nombre, corte: corteDe(p, u.id), venta: gs(r.unidades[u.id].real), objetivo: gs(r.unidades[u.id].objetivo), dias_operados: r.unidades[u.id].diasOperados, dias_mes: r.unidades[u.id].diasMes })),
        ventas_total: gs(r.total.ventas), objetivo_total: gs(r.total.objetivo), ingresos_fijos: normalizarFijos(p.fijos), ventas_mas_ingresos_fijos: gs(r.total.real),
        pesos_minorista: DIAS_SEMANA.map((d) => ({ dia: d.nombre.toLowerCase(), peso: Number((p.pesos || PESOS_MINORISTA)[d.k]) || 0 })),
        fechas_especiales: (p.especiales || []).filter((e) => e.fecha.startsWith(mes)).map(({ fecha, factor }) => ({ fecha, factor })), feriados_fineglass: normalizarFeriados(p.feriados).filter((f) => f.startsWith(mes)),
      } : null,
      cortes_del_mes: cortes, nota: 'Solo lo publicado. Un borrador sin publicar no aparece.',
    },
    tabla: cortes,
  };
}

// ---------- Comparativo anual ----------

const COMPARAR_ANIOS = { anterior: [0, 1], dos_anios_antes: [0, 2], entre_anteriores: [1, 2] };
function consultaAnual(c, q) {
  const e = c.empresa;
  const u = unidadDe(q, 'total');
  const cmp = uno(q, 'comparar', Object.keys(COMPARAR_ANIOS), 'anterior');
  // Igual que /api/anual: el mes en curso es lo publicado, si es de este mes.
  let curso = null;
  if (e.publicado?.corte?.startsWith(c.mes_en_curso)) {
    const rep = calcularReporte(e.publicado);
    curso = { mes: c.mes_en_curso, corte: e.publicado.corte, real: e.publicado.real, proyeccion: Object.fromEntries(IDS.map((id) => [id, Math.round(rep.unidades[id].proyeccion)])) };
  }
  const r = resumenAnual(e.cerrados, curso, u);
  if (!r) throw new HttpError(404, 'Todavía no hay meses cerrados para comparar.');
  const Y = r.anio;
  const acum = (s) => { let t = 0; return s.map((v) => (v === null || v === undefined ? null : (t += v))); };
  const s0 = r.series[Y], s1 = r.series[Y - 1], s2 = r.series[Y - 2], a0 = acum(s0), a1 = acum(s1), a2 = acum(s2);
  const sp = r.proyeccion?.serie || Array(12).fill(null);
  let t = suma(s0.map((v) => v || 0));
  const meses = s0.map((v, i) => ({
    mes: `${Y}-${String(i + 1).padStart(2, '0')}`, venta: gs(v), venta_anio_anterior: gs(s1[i]), venta_dos_anios_antes: gs(s2[i]), variacion_anual_pct: pct(r.variaciones[i]), proyeccion: gs(sp[i]),
    acumulado: gs(a0[i]), acumulado_anio_anterior: gs(a1[i]), acumulado_dos_anios_antes: gs(a2[i]), acumulado_proyectado: sp[i] === null ? null : gs(t += sp[i]), mes_parcial: e.fuentes[`${Y}-${String(i + 1).padStart(2, '0')}`] === 'parcial',
  }));
  const [ka, kb] = COMPARAR_ANIOS[cmp];
  const variaciones = tablaVariaciones(e.cerrados, Y - ka, ka === 0 ? r.n : 12, Y - kb).map((f) => ({
    unidad: f.id, nombre: f.nombre, acumulado_pct: pct(f.acumulado), acumulado_diferencia: gs(f.diferencia), meses: f.celdas.map((x, i) => ({ mes: i + 1, variacion_pct: pct(x.variacion), diferencia: gs(x.diferencia) })),
  }));
  const hoyA = Number(c.hoy.slice(0, 4));
  const objetivos = [hoyA, hoyA + 1].map((anio) => {
    const guardado = e.metas[anio];
    const crecimiento = guardado ?? 0.1;
    return {
      anio, crecimiento_pct: pct(crecimiento), confirmado: guardado !== undefined,
      unidades: metaAnual(e.cerrados, curso, anio, crecimiento).map((f) => ({
        unidad: f.id, nombre: f.nombre, venta_anio_base: gs(f.base), objetivo_anual: gs(f.meta), estimado: f.estimado, venta: gs(f.vendido), objetivo_a_la_fecha: gs(f.metaALaFecha), cumplido_a_la_fecha_pct: pct(f.cumplido), avance_pct: pct(f.avance), falta: gs(f.falta),
        proyeccion: gs(f.proyeccion), proyeccion_pct: pct(f.proyeccionPct), objetivo_por_mes: f.metaMes.map(gs),
      })),
    };
  });
  const k = r.ultimoMes, m = (n) => `${Y}-${String(n).padStart(2, '0')}`;
  return {
    datos: {
      unidad: u, nombre: NOMBRE_U[u], anio: Y, ultimo_mes_cerrado: r.n ? m(r.n) : null, mes_en_curso: curso ? { mes: curso.mes, corte: curso.corte, venta_parcial: valorUnidad(curso.real, u), proyeccion: valorUnidad(curso.proyeccion, u) } : null,
      acumulado: { meses: r.n, venta: gs(r.ytd.y), venta_anio_anterior: gs(r.ytd.y1), variacion_anual_pct: pct(r.varYtd1), venta_dos_anios_antes: gs(r.ytd.y2), variacion_dos_anios_pct: pct(r.varYtd2), ventaja_contra_anio_anterior: gs(r.ventaja), racha: r.racha ? { tipo: r.racha.sube ? 'mejora' : 'empeora', meses: r.racha.meses } : null },
      ultimo_mes: k ? { mes: m(k.mes), venta: gs(k.valor), contra_mes_anterior_pct: pct(k.vsAnterior), contra_anio_anterior_pct: pct(k.vsAnioAnterior) } : null,
      mejor_mes: r.mejor ? { mes: m(r.mejor.mes), venta: gs(r.mejor.valor) } : null, mayor_caida: r.peor ? { mes: m(r.peor.mes), variacion_anual_pct: pct(r.peor.variacion) } : null,
      proyeccion_anual: r.proyeccion ? { monto: gs(r.proyeccion.total), variacion_anual_pct: pct(r.proyeccion.vsAnioAnterior), tendencia_pct: pct(r.proyeccion.tendencia), usa_mes_en_curso: r.proyeccion.enCurso } : null,
      meses, variaciones_por_unidad: { comparar: cmp, anio: Y - ka, contra: Y - kb, unidades: variaciones }, objetivo_anual: objetivos,
      para_igualar_anio_anterior: faltaParaIgualar(e.cerrados, curso).map((f) => ({ unidad: f.id, nombre: f.nombre, venta: gs(f.vendido), venta_anio_anterior: gs(f.totalAnterior), falta: gs(f.falta), por_mes: gs(f.porMes), meses_que_quedan: f.mesesQuedan, crecimiento_necesario_pct: pct(f.crecimientoNecesario), la_proyeccion_alcanza: f.alcanza })),
      meses_parciales: Object.keys(e.fuentes).filter((x) => e.fuentes[x] === 'parcial').sort(), nota: 'Meses cerrados, solo ventas (sin ingresos fijos). El mes en curso entra únicamente como proyección. Objetivo no confirmado = el 10 % sugerido por el portal.',
    },
    tabla: meses.map((x) => ({ unidad: u, ...x })),
  };
}

// ---------- Cierre de mes ----------

const situacionCierre = (p, completo) => (!completo ? estado(p).texto : p >= 1 ? 'Cumplido' : p >= 0.9 ? 'Cerca' : 'No cumplido');
function consultaCierre(c, q, { d, suc, informe }) {
  const rep = d.reporte;
  if (!rep) throw new HttpError(404, d.meses.length ? `No hay un cierre de ese mes. Meses disponibles: ${d.meses.join(', ')}.` : 'Todavía no hay meses publicados.');
  const r = calcularReporte(rep);
  const fin = ultimoDiaDelMes(`${d.mes}-01`);
  const completo = corteDe(rep) >= fin;
  const filas = [...ORDEN_U, 'total'].map((u) => {
    const k = de(r, u), v = completo ? k.real : k.proyeccion, p = k.objetivo > 0 ? v / k.objetivo : 0;
    return {
      unidad: u, nombre: NOMBRE_U[u], objetivo: gs(k.objetivo), resultado: gs(v), ...(u === 'total' ? { ventas: gs(completo ? k.ventas : k.proyeccionVentas), ingresos_fijos: gs(k.fijos) } : {}), cumplimiento_pct: pct(p), diferencia: gs(v - k.objetivo), situacion: situacionCierre(p, completo),
      venta_mes_anterior: k.ant > 0 ? gs(k.ant) : null, variacion_mensual_pct: pct(k.varAnt), venta_anio_anterior: k.aa > 0 ? gs(k.aa) : null, variacion_anual_pct: pct(k.varAa),
    };
  });
  let sucursales = null;
  if (suc?.filas?.length) {
    // Las mismas cuentas de la tarjeta "Sucursales · Baratote Minorista" del Cierre.
    const ids = idsDe(c);
    const cerradas = new Set(suc.cerradas.map((x) => x.sucursal));
    const res = resumirMes(suc.filas);
    const abiertas = res.sucursales.filter((s) => !cerradas.has(s.sucursal));
    const hasta = res.dias.at(-1).fecha;
    const avance = avanceSucursales(res, suc.objetivos.filter((o) => !cerradas.has(o.sucursal)), hasta, rep.pesos || PESOS_MINORISTA, rep.especiales || []);
    const conObj = [...avance.values()];
    const venta = (s) => ({ sucursal_id: ids(s.sucursal), sucursal: s.sucursal, venta: gs(s.total) });
    sucursales = {
      corte: hasta, venta_minorista: gs(res.total), con_venta: abiertas.length, cerradas: cerradas.size, promedio_por_sucursal: gs(res.total / Math.max(res.sucursales.length, 1)),
      con_objetivo: conObj.length, cumplieron_objetivo: conObj.filter((a) => a.avance >= 1).length,
      las_que_mas_vendieron: abiertas.slice(0, 5).map(venta), las_que_menos_vendieron: abiertas.slice(-5).reverse().map(venta),
      mas_lejos_del_objetivo: [...avance.entries()].sort((a, b) => a[1].avance - b[1].avance).slice(0, 8).map(([n, a]) => ({ sucursal_id: ids(n), sucursal: n, venta: gs(a.vendido), objetivo: gs(a.objetivo), avance_pct: pct(a.avance) })),
      por_ciudad: suc.maestro.length ? resumenZonas(res, suc.maestro).map((z) => ({ ciudad: z.zona, sucursales: z.sucursales.length, venta: gs(z.total) })) : [],
    };
  }
  const serie = d.history.map((h) => ({ corte: h.corte, proyeccion_total_pct: pct(calcularReporte(h).total.proyeccionPct) }));
  return {
    datos: {
      mes: d.mes, meses_disponibles: d.meses, completo, tipo_resultado: completo ? 'venta_final' : 'proyeccion', corte: rep.corte, corte_minorista: corteDe(rep), ultimo_dia_del_mes: fin, publicado_en: rep.publicadoEn || null,
      sin_comparativa: Boolean(rep.sinComparativa), resultado_por_unidad: filas, evolucion_de_la_proyeccion: serie, sucursales, informe_disponible: Boolean(informe),
      nota: `${completo ? 'Mes completo: "resultado" es la venta final.' : 'El mes no está completo: "resultado" es la proyección al cierre.'} En el total, el resultado incluye los ingresos fijos una sola vez.`,
    },
    tabla: filas.map((f) => ({ mes: d.mes, ...f })),
  };
}

// ---------- Sucursales ----------

const idsDe = (c) => { const m = new Map(c.sucursales.map((s) => [s.nombre, s.id])); return (n) => m.get(n) || plano(n); };
const mesesSuc = (c) => Object.keys(c.dia_semana).sort();
function mesSuc(c, q) {
  const mes = mesPedido(c, q);
  const hay = mesesSuc(c);
  if (!hay.length) throw new HttpError(404, 'Todavía no hay ventas por sucursal.');
  if (!hay.includes(mes)) throw new HttpError(404, `No hay ventas diarias por sucursal de ${mes}. Meses disponibles: ${hay.join(', ')}. Los totales de otros meses están en /api/consulta/historico.`);
  return mes;
}
async function leerSuc(io, c, q, { mensual = false } = {}) {
  const mes = mesSuc(c, q);
  const [d, published, maestro, cerradas, objetivos, meses] = await Promise.all([
    io.getJSON(`sucursales/${mes}`), io.getJSON('published'), io.getJSON('sucursales-maestro'), io.getJSON('sucursales-cerradas'), io.getJSON(`sucursales-objetivos/${mes}`), mensual ? io.mensual() : null,
  ]);
  if (!d?.filas?.length) throw new HttpError(404, 'No hay ventas por sucursal de ese mes.');
  return { mes, filas: d.filas, actualizado: d.actualizado || null, published, maestro: maestro?.filas || [], cerradas: cerradas?.filas || [], objetivos: objetivos?.filas || [], mensual: meses };
}

// Lo que arma la pantalla de Sucursales al abrir un mes (renderSucursales).
function pantallaSuc(f) {
  const res = resumirMes(f.filas);
  const cerradas = new Map(f.cerradas.map((x) => [x.sucursal, x.fecha]));
  const info = new Map(f.maestro.map((m) => [m.sucursal, m]));
  const pesos = (f.published?.corte?.startsWith(f.mes) && f.published.pesos) || PESOS_MINORISTA;
  const especiales = f.published?.especiales || [];
  const objetivos = f.objetivos.filter((o) => !cerradas.has(o.sucursal));
  const { fecha: hasta, incompleto } = ultimoDiaCompleto(res.dias);
  const hayCiudades = f.maestro.some((m) => m.zona);
  return {
    mes: f.mes, res, cerradas, info, pesos, especiales, objetivos, hasta, incompleto, hayCiudades,
    alertas: alertasSucursales(res, { cerradas: cerradas.keys() }), avance: avanceSucursales(res, objetivos, hasta, pesos, especiales),
    ciudad: (n) => info.get(n)?.zona || (hayCiudades ? 'SIN CIUDAD' : zonaSugerida(n)), supervisor: (n) => info.get(n)?.supervisor || SIN_SUPERVISOR,
    lupa: (piso) => bajoLaLupa(res, { piso, mes: f.mes, hasta, pesos, especiales, cerradas: [...cerradas.keys()], nombres: [...info.keys()], mensual: f.mensual || {} }),
  };
}
const cabeza = (x, q) => ({
  mes: x.mes, corte: x.hasta, ultimo_dia_cargado: x.res.dias.at(-1).fecha, dia_incompleto: x.incompleto?.fecha || null, dias_cargados: x.res.dias.length,
  filtros: Object.fromEntries(['ciudad', 'supervisor', 'buscar'].filter((k) => q[k]).map((k) => [k, q[k]])),
});
// Filtros de ciudad, supervisor y sucursal: se aplican sobre el resultado de la pantalla, sin recalcular los totales.
function filtroSuc(c, x, q) {
  const nombres = new Set([...x.res.sucursales.map((s) => s.sucursal), ...x.info.keys()]);
  for (const k of ['ciudad', 'supervisor']) if (q[k] && ![...nombres].some((n) => plano(x[k](n)) === plano(q[k]))) throw new HttpError(404, `No hay sucursales con ${k} "${String(q[k]).slice(0, 60)}". Los valores posibles están en /api/consulta/filtros.`);
  let elegidas = null;
  if (q.buscar) {
    const { sucursal, candidatas } = buscarSucursal(c, q.buscar);
    elegidas = new Set((sucursal ? [sucursal] : candidatas).map((s) => s.nombre));
    if (!elegidas.size) throw new HttpError(404, 'No hay ninguna sucursal con ese nombre.');
  }
  const activo = Boolean(q.ciudad || q.supervisor || q.buscar);
  return { activo, ok: (n) => (!q.ciudad || plano(x.ciudad(n)) === plano(q.ciudad)) && (!q.supervisor || plano(x.supervisor(n)) === plano(q.supervisor)) && (!elegidas || elegidas.has(n)) };
}
const quien = (ids, x, n) => ({ sucursal_id: ids(n), sucursal: n, ciudad: x.ciudad(n), supervisor: x.supervisor(n) });
const contraObjetivo = (a) => ({ objetivo: a ? gs(a.objetivo) : null, avance_pct: a ? pct(a.avance) : null, proyeccion: a ? gs(a.proyeccion) : null, proyeccion_pct: a ? pct(a.proyeccionPct) : null, situacion: a ? estado(a.proyeccionPct).texto : null });
const pesosDe = (dias) => { const { peso, cuenta } = pesoSemana(dias); return DIAS_SEMANA.map((d) => ({ dia: d.nombre.toLowerCase(), peso_pct: cuenta[d.wd] ? pct(peso[d.wd]) : null, dias_contados: cuenta[d.wd] })); };

function consultaSucResumen(c, q, f) {
  const x = pantallaSuc(f), { res } = x, ids = idsDe(c);
  const pub = f.published?.corte?.startsWith(f.mes) ? f.published : null;
  const objetivo = pub ? Number(pub.obj?.min) || 0 : 0;
  const ultimo = Number(ultimoDiaDelMes(`${f.mes}-01`).slice(8));
  const porDia = new Map(res.dias.map((d) => [d.fecha, d.monto]));
  const fecha = (d) => `${f.mes}-${String(d).padStart(2, '0')}`;
  const frac = (d) => fraccionPonderada(fecha(d), x.pesos, x.especiales) || 0;
  const dHasta = Number(x.hasta.slice(8)), fHasta = frac(dHasta);
  const total = suma(res.dias.filter((d) => d.fecha <= x.hasta).map((d) => d.monto));
  const proy = fHasta > 0 ? total / fHasta : total;
  let acum = 0;
  const serie = Array.from({ length: ultimo }, (_, i) => {
    const d = i + 1, v = porDia.get(fecha(d));
    if (d <= dHasta) acum += v || 0;
    return { fecha: fecha(d), dia: diaNombre(fecha(d)), venta: v ?? null, acumulado: d <= dHasta ? gs(acum) : null, ritmo_para_el_objetivo: objetivo ? gs(objetivo * frac(d)) : null, acumulado_proyectado: d >= dHasta ? gs(fHasta > 0 ? proy * frac(d) : total) : null };
  });
  const mejor = res.dias.reduce((a, b) => (b.monto > a.monto ? b : a), res.dias[0]);
  const pesos = pesosDe(res.dias), { peso } = pesoSemana(res.dias);
  return {
    datos: {
      ...cabeza(x, {}), venta_minorista: gs(res.total), venta_central_mayorista_no_incluida: gs(res.totalExcluido), sucursales_con_venta: res.sucursales.length, promedio_por_sucursal: gs(res.total / Math.max(res.sucursales.length, 1)), promedio_por_dia: gs(res.total / Math.max(res.dias.length, 1)),
      mejor_dia: { fecha: mejor.fecha, dia: diaNombre(mejor.fecha), venta: gs(mejor.monto) },
      avance_acumulado: { venta: gs(total), objetivo: objetivo || null, deberia_tener_a_hoy: objetivo ? gs(objetivo * fHasta) : null, diferencia_con_el_ritmo: objetivo ? gs(total - objetivo * fHasta) : null, proyeccion: gs(proy), proyeccion_pct: objetivo ? pct(proy / objetivo) : null },
      serie_diaria: serie, peso_por_dia_de_la_semana: pesos, viernes_a_domingo_pct: pct(peso[5] + peso[6] + peso[0]),
      las_que_mas_venden: res.sucursales.slice(0, 5).map((s, i) => ({ puesto: i + 1, sucursal_id: ids(s.sucursal), sucursal: s.sucursal, venta: gs(s.total) })),
    },
    tabla: serie,
  };
}

export const VISTAS_RANKING = ['top', 'bottom', 'riesgo', 'mejoran', 'todas'];
function consultaRankingPortal(c, q, f) {
  const x = pantallaSuc(f), { res, avance } = x, ids = idsDe(c);
  const vista = uno(q, 'vista', VISTAS_RANKING, 'top');
  const filtro = filtroSuc(c, x, q);
  const base = res.sucursales.map((s, i) => ({ ...s, puesto: i + 1 })).filter((s) => filtro.ok(s.sucursal));
  if ((vista === 'riesgo' || vista === 'mejoran') && !avance.size) throw new HttpError(404, 'No hay objetivos por sucursal cargados en ese mes.');
  let todas;
  if (vista === 'mejoran') {
    const puesto = new Map(base.map((s) => [s.sucursal, s.puesto]));
    todas = mejorasSucursales(res, x.objetivos, { dias: 7, pesos: x.pesos, especiales: x.especiales }).filter((m) => puesto.has(m.sucursal))
      .map((m) => ({ puesto_en_venta: puesto.get(m.sucursal), ...quien(ids, x, m.sucursal), proyeccion_hace_7_dias_pct: pct(m.antes), proyeccion_pct: pct(m.ahora), cambio_puntos: pct(m.cambio), venta_ultimos_7_dias: gs(m.ventaPeriodo) }));
  } else {
    let l = base;
    if (vista === 'riesgo') l = base.filter((s) => avance.has(s.sucursal)).sort((a, b) => avance.get(a.sucursal).proyeccionPct - avance.get(b.sucursal).proyeccionPct);
    if (vista === 'bottom') l = [...base].reverse();
    todas = l.map((s) => ({ puesto_en_venta: s.puesto, ...quien(ids, x, s.sucursal), cerrada: x.cerradas.has(s.sucursal), venta: gs(s.total), ...contraObjetivo(avance.get(s.sucursal)), parte_del_total_pct: pct(s.total / (res.total || 1)), promedio_por_dia_con_venta: gs(s.total / Math.max(s.diasConVenta, 1)), dias_con_venta: s.diasConVenta }));
  }
  const filas = todas.slice(0, entero(q, 'limite', filtro.activo || vista === 'todas' ? 200 : 10, 200));
  return { datos: { ...cabeza(x, q), vista, venta_minorista: gs(res.total), sucursales_en_el_mes: res.sucursales.length, cantidad: todas.length, mostradas: filas.length, sucursales: filas, nota: 'Como la pestaña Ranking: incluye las cerradas que vendieron en el mes. "venta" es todo lo cargado; avance y proyección usan hasta el último día completo.' }, tabla: todas };
}

const CUADRANTES = { estrella: 'Cumplen y crecen', facil: 'Cumplen pero no crecen', empuje: 'Crecen pero no llegan', atencion: 'Ni cumplen ni crecen' };
function consultaMatriz(c, q, f) {
  const x = pantallaSuc(f), ids = idsDe(c);
  if (!x.avance.size) throw new HttpError(404, 'La matriz necesita los objetivos del mes por sucursal y no están cargados.');
  const cob = coberturaMatriz(x.avance, f.mensual, x.mes);
  if (!cob.anio && !cob.mes) throw new HttpError(404, 'No hay venta de cada sucursal del mes anterior ni del mismo mes del año anterior para medir el crecimiento.');
  const base = uno(q, 'contra', ['anio', 'mes'], cob.anio >= cob.total / 2 || !cob.mes ? 'anio' : 'mes');
  if (!cob[base]) throw new HttpError(404, 'No hay datos de ese período para comparar. Probá con el otro valor de "contra".');
  const filtro = filtroSuc(c, x, q);
  const puntos = matrizSucursales(x.avance, f.mensual, x.mes, base).filter((p) => filtro.ok(p.sucursal));
  const con = puntos.filter((p) => p.crecimiento !== null);
  const fila = (p) => ({ ...quien(ids, x, p.sucursal), cuadrante: p.cuadrante, cumplimiento_pct: pct(p.cumplimiento), crecimiento_pct: pct(p.crecimiento), proyeccion: gs(p.proyeccion), venta_de_referencia: gs(p.referencia) });
  const lista = (k) => con.filter((p) => p.cuadrante === k).sort((a, b) => (k === 'atencion' ? a.cumplimiento - b.cumplimiento : b.cumplimiento - a.cumplimiento)).map(fila);
  return {
    datos: {
      ...cabeza(x, q), contra: base, mes_de_referencia: base === 'anio' ? mesAnioAnterior(x.mes) : mesPrevio(x.mes), comparadas: con.length, sin_referencia: puntos.filter((p) => p.crecimiento === null).map((p) => p.sucursal),
      cuadrantes: Object.entries(CUADRANTES).map(([k, titulo]) => { const l = lista(k); return { cuadrante: k, titulo, cantidad: l.length, sucursales: l.map(({ cuadrante, ...s }) => s) }; }),
      nota: 'Cumplimiento: proyección contra el objetivo. Crecimiento: proyección del mes contra el mes de referencia completo.',
    },
    tabla: Object.keys(CUADRANTES).flatMap(lista),
  };
}

function consultaSupervisores(c, q, f) {
  const x = pantallaSuc(f), ids = idsDe(c);
  if (!f.maestro.some((m) => m.supervisor)) throw new HttpError(404, 'Todavía no hay supervisores asignados.');
  if (q.supervisor) filtroSuc(c, x, { supervisor: q.supervisor });
  const grupos = resumenSupervisores(x.res, x.avance, f.maestro).filter((g) => !q.supervisor || plano(g.supervisor) === plano(q.supervisor));
  const cab = (g) => ({ supervisor: g.supervisor, sucursales: g.sucursales.length, en_camino: g.verdes, ajustadas: g.amarillas, en_riesgo: g.rojas, sin_objetivo: g.sinObjetivo, venta: gs(g.total), objetivo: g.objetivo ? gs(g.objetivo) : null, proyeccion: g.objetivo ? gs(g.proyeccion) : null, proyeccion_pct: pct(g.pct) });
  return {
    datos: { ...cabeza(x, q), supervisores: grupos.map((g) => ({ ...cab(g), detalle: g.sucursales.map((s) => ({ sucursal_id: ids(s.sucursal), sucursal: s.sucursal, venta: gs(s.total), objetivo: s.avance ? gs(s.avance.objetivo) : null, proyeccion_pct: s.avance ? pct(s.avance.proyeccionPct) : null, situacion: s.avance ? estado(s.avance.proyeccionPct).texto : null })) })), nota: 'En camino: proyecta 100 % o más; ajustada: 90 a 100 %; en riesgo: menos de 90 %. Para la caída de un supervisor contra otro período usá /api/consulta/ranking con por=supervisor.' },
    tabla: grupos.map(cab),
  };
}

function consultaCiudades(c, q, f) {
  const x = pantallaSuc(f), ids = idsDe(c), { res } = x;
  if (q.ciudad) filtroSuc(c, x, { ciudad: q.ciudad });
  const maestro = x.hayCiudades ? f.maestro : res.sucursales.map((s) => ({ sucursal: s.sucursal, zona: zonaSugerida(s.sucursal) }));
  const zonas = resumenZonas(res, maestro).filter((z) => !q.ciudad || plano(z.zona) === plano(q.ciudad)).map((z) => {
    const av = z.sucursales.map((s) => x.avance.get(s.sucursal)).filter(Boolean);
    const objetivo = suma(av.map((a) => a.objetivo)), proyeccion = suma(av.map((a) => a.proyeccion));
    return {
      ciudad: z.zona, sucursales: z.sucursales.length, venta: gs(z.total), parte_del_total_pct: pct(z.total / (res.total || 1)), objetivo: objetivo ? gs(objetivo) : null, proyeccion: objetivo ? gs(proyeccion) : null, proyeccion_pct: objetivo ? pct(proyeccion / objetivo) : null, situacion: objetivo ? estado(proyeccion / objetivo).texto : null,
      detalle: z.sucursales.map((s) => { const a = x.avance.get(s.sucursal); return { sucursal_id: ids(s.sucursal), sucursal: s.sucursal, venta: gs(s.total), objetivo: a ? gs(a.objetivo) : null, proyeccion_pct: a ? pct(a.proyeccionPct) : null }; }),
    };
  });
  return { datos: { ...cabeza(x, q), ciudades_sugeridas_por_nombre: !x.hayCiudades, venta_minorista: gs(res.total), ciudades: zonas }, tabla: zonas.map(({ detalle, ...z }) => z) };
}

// Promedio de una sucursal por día de la semana, solo días con venta (referencia del mapa de calor).
function habitual(s) {
  const t = Array(7).fill(0), n = Array(7).fill(0);
  for (const [f, v] of Object.entries(s.dias)) if (v) { t[wdDe(f)] += v; n[wdDe(f)]++; }
  return t.map((v, i) => (n[i] ? v / n[i] : 0));
}
function consultaCalor(c, q, f) {
  const x = pantallaSuc(f), ids = idsDe(c), { res } = x;
  const filtro = filtroSuc(c, x, q);
  const lista = res.sucursales.filter((s) => filtro.ok(s.sucursal));
  const fechas = res.dias.map((d) => d.fecha);
  const limite = entero(q, 'limite', 30, 100), inicio = entero(q, 'desde_fila', 1, 1e6);
  const hoja = lista.slice(inicio - 1, inicio - 1 + limite);
  const celdas = (s) => { const h = habitual(s); return fechas.map((fe) => { const v = s.dias[fe] || 0, p = h[wdDe(fe)]; return { fecha: fe, venta: v, habitual: gs(p), contra_lo_habitual_pct: v && p ? pct(v / p - 1) : null }; }); };
  return {
    datos: {
      ...cabeza(x, q), fechas, cantidad: lista.length, siguiente_fila: inicio - 1 + hoja.length < lista.length && hoja.length ? inicio + hoja.length : null,
      sucursales: hoja.map((s) => { const l = celdas(s); return { sucursal_id: ids(s.sucursal), sucursal: s.sucursal, venta_del_mes: gs(s.total), ventas: l.map((d) => d.venta), contra_lo_habitual_pct: l.map((d) => d.contra_lo_habitual_pct) }; }),
      nota: '"ventas" y "contra_lo_habitual_pct" siguen el orden de "fechas". Venta 0 = sin venta. Lo habitual es el promedio de esa sucursal en ese día de la semana, contando los días con venta del mes.',
    },
    tabla: lista.flatMap((s) => celdas(s).map((d) => ({ sucursal_id: ids(s.sucursal), sucursal: s.sucursal, ...d }))),
  };
}

export const MODOS_COMPARAR = ['par', 'mismo_dia', 'semanas'];
const DIAS_PARAM = DIAS_SEMANA.map((d) => plano(d.nombre));
const fechaDe = (q, k, def) => { if (!q[k]) return def; if (!FECHA_RE.test(q[k]) || !parseCorte(q[k])) throw new HttpError(400, `"${k}" va como AAAA-MM-DD.`); return q[k]; };
async function leerComparar(io, c, q) {
  const modo = uno(q, 'modo', MODOS_COMPARAR, 'par');
  if (modo !== 'par' && (q.fecha || q.contra)) throw new HttpError(400, '"fecha" y "contra" son para modo=par.');
  if (modo !== 'mismo_dia' && q.dia) throw new HttpError(400, '"dia" es para modo=mismo_dia.');
  const fecha = fechaDe(q, 'fecha', null);
  if (fecha && (q.mes || q.anio)) throw new HttpError(400, 'Con "fecha" no hace falta "mes".');
  const f = await leerSuc(io, c, fecha ? { mes: fecha.slice(0, 7) } : q);
  const hasta = ultimoDiaCompleto(resumirMes(f.filas).dias).fecha;
  const a = fecha || hasta, b = fechaDe(q, 'contra', sumarDias(a, -7));
  const lunes = sumarDias(hasta, -((wdDe(hasta) + 6) % 7) - 21);
  const otros = [...new Set(modo === 'par' ? [b.slice(0, 7)] : modo === 'semanas' ? [lunes.slice(0, 7)] : [])].filter((m) => m !== f.mes);
  const leidos = await Promise.all(otros.map((m) => io.getJSON(`sucursales/${m}`)));
  return { ...f, modo, a, b, hasta, otras: Object.fromEntries(otros.map((m, i) => [m, leidos[i]?.filas || []])) };
}
function consultaComparar(c, q, f) {
  const x = pantallaSuc(f), ids = idsDe(c), { modo } = f;
  const orden = uno(q, 'orden', ['caidas', 'subas', 'todas'], 'caidas');
  const filtro = filtroSuc(c, x, q);
  const limite = entero(q, 'limite', filtro.activo || orden === 'todas' ? 200 : 10, 200);
  // Las que más cayeron o subieron, igual que los botones de la pantalla (con filtro, todas las que cumplen).
  const elegir = (l, k) => {
    const y = l.filter((s) => filtro.ok(s.sucursal));
    if (orden === 'todas') return y;
    return y.filter((s) => s[k] !== null).sort((p, r) => (orden === 'caidas' ? p[k] - r[k] : r[k] - p[k]));
  };
  let total, filas;
  if (modo === 'par') {
    const de_ = (fe) => (fe.startsWith(f.mes) ? f.filas : f.otras[fe.slice(0, 7)] || []);
    const r = compararDias(de_(f.a), f.a, de_(f.b), f.b);
    total = {
      fecha: f.a, dia: diaNombre(f.a), contra: f.b, dia_contra: diaNombre(f.b), venta: gs(r.total.a), venta_contra: gs(r.total.b), diferencia: gs(r.total.diferencia), variacion_pct: pct(r.total.variacion), sucursales_con_venta: r.conVentaA, sucursales_con_venta_contra: r.conVentaB,
      dejaron_de_vender: r.sucursales.filter((s) => s.b > 0 && !s.a).map((s) => s.sucursal), volvieron_a_vender: r.sucursales.filter((s) => s.a > 0 && !s.b).map((s) => s.sucursal), sin_datos: [r.total.a ? null : f.a, r.total.b ? null : f.b].filter(Boolean),
    };
    filas = elegir(r.sucursales, 'variacion').map((s) => ({ ...quien(ids, x, s.sucursal), venta: gs(s.a), venta_contra: gs(s.b), diferencia: gs(s.diferencia), variacion_pct: pct(s.variacion) }));
  } else if (modo === 'semanas') {
    const r = ultimasSemanas([...Object.values(f.otras).flat(), ...f.filas], f.hasta, 4);
    total = {
      semanas: r.semanas.map((s) => ({ desde: s.desde, hasta: s.hasta, venta: gs(s.total), dias_cargados: s.diasCargados, completa: s.completa, variacion_pct: pct(s.variacion), comparada_con_los_mismos_dias: !s.completa && s.variacion !== null })),
      sucursales_comparan: r.comparacionSucursales ? { semana_del: r.comparacionSucursales.desde, contra_la_del: r.comparacionSucursales.contra } : null,
    };
    filas = elegir(r.sucursales, 'variacion').map((s) => ({ ...quien(ids, x, s.sucursal), ventas: s.valores.map(gs), variacion_pct: pct(s.variacion) }));
  } else {
    if (q.dia && !DIAS_PARAM.includes(plano(q.dia))) throw new HttpError(400, `"dia" puede ser: ${DIAS_PARAM.join(', ')}.`);
    const wd = q.dia ? DIAS_SEMANA[DIAS_PARAM.indexOf(plano(q.dia))].wd : wdDe(f.a);
    const r = mismoDiaSemana(f.filas, wd);
    total = { dia: DIAS_SEMANA.find((d) => d.wd === wd).nombre.toLowerCase(), fechas: r.fechas.map((fe, i) => ({ fecha: fe, venta: gs(r.totales[i]), variacion_pct: pct(r.variaciones[i]) })) };
    filas = elegir(r.sucursales, 'ultimaVariacion').map((s) => ({ ...quien(ids, x, s.sucursal), ventas: s.valores.map(gs), variacion_pct: pct(s.ultimaVariacion) }));
  }
  return { datos: { ...cabeza(x, q), modo, orden, total, cantidad: filas.length, sucursales: filas.slice(0, limite), nota: 'Total y sucursales de Minorista, sin CENTRAL. Los filtros afectan la lista de sucursales, no el total. En "semanas" y "mismo_dia", "ventas" sigue el orden de las semanas o fechas del total.' }, tabla: filas };
}

// Las alertas operativas de la pestaña Alertas (y el número de su globito). Son otras que las analíticas de /alertas.
function consultaAlertasPortal(c, q, f) {
  const x = pantallaSuc(f), ids = idsDe(c), a = x.alertas;
  const { ok } = filtroSuc(c, x, q);
  const lista = (tipo, l, extra) => l.filter((s) => ok(s.sucursal)).map((s) => ({ ...quien(ids, x, s.sucursal), alerta: tipo, ...extra(s) }));
  const variacion = (s) => ({ variacion_de_participacion_pct: pct(s.variacion), promedio_diario_previo: gs(s.promPrevio), promedio_diario_reciente: gs(s.promReciente) });
  const sin = lista('sin_venta_reciente', a.sinVentaReciente, (s) => ({ ultima_venta: s.ultimaVenta }));
  const caen = lista('vende_menos', a.caidas, variacion), crecen = lista('crece', a.crecen, variacion);
  const dias = lista('varios_dias_sin_venta', a.conDiasSinVenta, (s) => ({ dias_sin_venta: s.diasSinVenta }));
  const corta = (l) => l.map(({ alerta, ...s }) => s);
  return {
    datos: {
      ...cabeza(x, q), total_alertas: sin.length + caen.length, ultimos_dias_mirados: a.ultimas, periodo_reciente: a.reciente, periodo_previo: a.previo,
      sin_venta_reciente: corta(sin), vienen_vendiendo_menos: corta(caen), vienen_creciendo: corta(crecen), varios_dias_sin_venta: corta(dias), varios_dias_sin_venta_mostradas_en_pantalla: Math.min(a.conDiasSinVenta.length, 15),
      nota: 'Alertas operativas de Sucursales → Alertas. "total_alertas" es el número del globito: sin venta reciente + vienen vendiendo menos (hasta 10, caída de 20 % o más en su participación, no en su monto). Las otras dos listas informan y no suman. Las cerradas no entran. No confundir con /api/consulta/alertas, que son analíticas.',
    },
    tabla: [...sin, ...caen, ...crecen, ...dias],
  };
}

const PISO_LUPA = 50;
function consultaLupa(c, q, f) {
  const x = pantallaSuc(f), ids = idsDe(c);
  const piso = (q.piso === undefined ? PISO_LUPA : entero(q, 'piso', PISO_LUPA, 10000)) * 1e6;
  const { ok } = filtroSuc(c, x, q);
  const L = x.lupa(piso);
  const fila = (s) => ({
    ...quien(ids, x, s.sucursal), venta: gs(s.vendido), proyeccion: gs(s.proyeccion), proyeccion_del_piso_pct: pct(s.pctPiso), falta_para_el_piso: gs(s.falta), dias_con_venta: s.diasConVenta, primera_venta_del_mes: s.primeraVenta, posible_apertura_en_el_mes: Boolean(s.primeraVenta && Number(s.primeraVenta.slice(8)) > 3 && !s.mesesConDato),
    meses_anteriores: s.historia.map((h) => ({ mes: h.mes, venta: gs(h.monto) })), meses_con_dato: s.mesesConDato, meses_bajo_el_piso: s.mesesBajo,
  });
  const bajo = L.proyectanBajo.filter((s) => ok(s.sucursal)), casi = L.soloAcumulado.filter((s) => ok(s.sucursal));
  const vendido = suma(bajo.map((s) => s.vendido));
  return {
    datos: {
      ...cabeza(x, q), piso, mes_cerrado: L.cerrado, sucursales_abiertas: L.total, por_debajo: bajo.length, siempre_por_debajo: bajo.filter((s) => s.mesesConDato >= 2 && s.mesesBajo === s.mesesConDato).length, venta_de_las_que_estan_por_debajo: gs(vendido), parte_de_la_venta_minorista_pct: pct(vendido / (x.res.total || 1)),
      proyectan_por_debajo: bajo.map(fila), por_debajo_pero_llegan: L.cerrado ? [] : casi.map((s) => ({ ...quien(ids, x, s.sucursal), venta: gs(s.vendido), proyeccion: gs(s.proyeccion), falta_para_el_piso: gs(s.falta) })),
      nota: 'Como la pestaña Bajo la lupa: sucursales abiertas cuya proyección (o venta, si el mes cerró) no llega al piso, sin importar su objetivo. El piso de la pantalla se guarda en cada navegador; sin indicarlo son 50 millones. No hay costos ni gastos: no alcanza para decidir un cierre.',
    },
    tabla: bajo.map((s) => { const { meses_anteriores, ...r } = fila(s); return { ...r, ...Object.fromEntries(meses_anteriores.map((m) => [`venta_${m.mes}`, m.venta])) }; }),
  };
}

// El panel que se abre al tocar una sucursal.
function consultaFicha(c, q, f) {
  const { sucursal, candidatas } = buscarSucursal(c, q.buscar);
  if (!sucursal) {
    const l = candidatas.slice(0, 20).map((s) => ({ sucursal_id: s.id, sucursal: s.nombre, estado: s.estado }));
    return { estado: 404, datos: { encontrada: false, mensaje: l.length ? 'Hay varias parecidas: repetí la consulta con el sucursal_id.' : 'No hay ninguna sucursal con ese nombre.', candidatas: l }, tabla: l };
  }
  const x = pantallaSuc(f), n = sucursal.nombre, { res } = x;
  const i = res.sucursales.findIndex((s) => s.sucursal === n);
  if (i < 0) throw new HttpError(404, `${n} no tiene ventas cargadas en ${x.mes}, así que el portal no muestra su ficha. Su historia está en /api/consulta/sucursal.`);
  const s = res.sucursales[i], prom = res.total / res.sucursales.length;
  const cerrada = x.cerradas.has(n);
  const buscar = (l) => l.find((y) => y.sucursal === n);
  const caida = buscar(x.alertas.caidas), sube = buscar(x.alertas.crecen), lupa = cerrada ? null : buscar(x.lupa(PISO_LUPA * 1e6).proyectanBajo);
  const h = habitual(s), dias = res.dias.map((d) => { const v = s.dias[d.fecha] || 0, p = h[wdDe(d.fecha)]; return { fecha: d.fecha, dia: diaNombre(d.fecha), venta: v, contra_lo_habitual_pct: v && p ? pct(v / p - 1) : null }; });
  return {
    datos: {
      encontrada: true, ...cabeza(x, {}), ...quien(idsDe(c), x, n), cerrada_desde: x.cerradas.get(n) || null, puesto_en_venta: i + 1, sucursales_en_el_mes: res.sucursales.length, venta: gs(s.total), ...contraObjetivo(x.avance.get(n)),
      parte_del_total_pct: pct(s.total / (res.total || 1)), promedio_por_dia_con_venta: gs(s.total / Math.max(s.diasConVenta, 1)), dias_con_venta: s.diasConVenta, promedio_de_las_sucursales: gs(prom), contra_el_promedio_pct: pct(s.total / prom - 1),
      marcas: { cerrada, sin_venta_reciente: Boolean(buscar(x.alertas.sinVentaReciente)), vende_menos_pct: caida ? pct(caida.variacion) : null, crece_pct: sube ? pct(sube.variacion) : null, bajo_la_lupa: Boolean(lupa) },
      ventas_diarias: dias, peso_por_dia_de_la_semana: pesosDe(res.dias.map((d) => ({ fecha: d.fecha, monto: s.dias[d.fecha] || 0 }))),
    },
    tabla: dias.map((d) => ({ sucursal_id: sucursal.id, sucursal: n, ...d })),
  };
}

// ---------- Informe IA ----------

async function leerInforme(io, c, q) {
  const con = (await io.list('informes/')).filter((m) => /^\d{4}-\d{2}$/.test(m)).sort();
  const mes = q.mes || q.anio ? mesPedido(c, q) : c.mes_sucursales;
  const [informe, d, crudo, clima] = await Promise.all([io.getJSON(`informes/${mes}`), io.getJSON(`sucursales/${mes}`), io.getJSON('published'), io.clima(mes)]);
  const f = { con, mes, informe, filas: d?.filas || [], actualizado: d?.actualizado || null, published: crudo ? conComparativa(crudo, c.empresa.cerrados) : null, clima };
  if (f.filas.length) {
    const hasta = ultimoDiaCompleto(resumirMes(f.filas).dias).fecha;
    const m = sumarDias(hasta, -((wdDe(hasta) + 6) % 7) - 21).slice(0, 7);
    f.filasSemanas = m === mes ? f.filas : [...((await io.getJSON(`sucursales/${m}`))?.filas || []), ...f.filas];
  }
  return f;
}
function consultaInforme(c, q, f) {
  const desactualizado = Boolean(f.informe && f.actualizado && f.informe.basadoEn !== f.actualizado);
  const indicadores = f.filas.length ? armarContexto({ mes: f.mes, filas: f.filas, published: f.published, clima: f.clima, filasSemanas: f.filasSemanas }) : null;
  const secciones = [];
  for (const linea of (f.informe?.texto || '').split('\n')) {
    const t = /^#{1,4}\s+(.*)$/.exec(linea.trim());
    if (t) secciones.push({ titulo: t[1].replace(/\*\*/g, ''), texto: '' });
    else { if (!secciones.length && linea.trim()) secciones.push({ titulo: null, texto: '' }); if (secciones.length) secciones.at(-1).texto += `${linea}\n`; }
  }
  secciones.forEach((s) => { s.texto = s.texto.trim(); });
  return {
    datos: {
      mes: f.mes, disponible: Boolean(f.informe), mensaje: f.informe ? null : `Todavía no hay un análisis publicado de ${f.mes}.`, meses_con_informe: f.con, publicado_en: f.informe?.publicado || null, desactualizado,
      aviso: desactualizado ? 'Se cargaron datos nuevos después de este análisis: el texto es de antes y los indicadores son los actuales, así que pueden no coincidir.' : null,
      secciones, indicadores, unidad_de_los_indicadores: 'millones de guaraníes, con un decimal; porcentajes con un decimal',
      nota: 'El texto es exactamente el publicado en Sucursales → Informe IA, preparado con IA por el administrador: citarlo como opinión del informe y verificar las cifras. Los indicadores son los que el portal arma para ese informe. No se genera nada nuevo al consultar.',
    },
    tabla: secciones.map((s, i) => ({ mes: f.mes, orden: i + 1, ...s })),
  };
}

// ---------- Rutas ----------

const SUC = ['mes', 'anio', 'ciudad', 'supervisor', 'buscar'];
const leerMes = (o) => (io, c, q) => leerSuc(io, c, q, o);
export const PANTALLAS = {
  dashboard: {
    modulo: 'Dashboard', params: [], que: 'Dashboard del mes en curso: total con y sin ingresos fijos, unidades, proyección, ritmo, composición, evolución por publicación, comparativa y clima.', fn: consultaDashboard,
    leer: async (io, c) => {
      const [pub, clima, suc] = await Promise.all([leerPublicado(io, c), io.clima(), c.mes_sucursales && mesesSuc(c).includes(c.mes_sucursales) ? leerSuc(io, c, {}) : null]);
      return { ...pub, clima, suc };
    },
  },
  plan: { modulo: 'Dashboard', params: ['unidad', 'meta'], que: 'Cuánto vender cada día que queda para llegar a la meta, y plan contra lo vendido entre publicaciones.', fn: consultaPlan, leer: async (io, c) => { const [pub, clima] = await Promise.all([leerPublicado(io, c), io.clima()]); return { ...pub, clima }; } },
  publicacion: {
    modulo: 'Carga de ventas (solo lo publicado)', params: ['mes'], que: 'Datos publicados: ventas, objetivos, días, ingresos fijos, pesos, feriados y cada corte del mes. Sin borradores ni edición.', fn: consultaPublicacion,
    leer: async (io, c, q) => {
      const crudo = await io.getJSON('published');
      const mes = q.mes ? mesPedido(c, q) : crudo?.corte?.slice(0, 7) || null;
      if (!mes) throw new HttpError(404, 'Todavía no hay datos publicados.');
      if (!c.empresa.series[mes] && !crudo?.corte?.startsWith(mes)) throw new HttpError(404, `No hay publicaciones de ${mes}. Meses disponibles: ${Object.keys(c.empresa.series).sort().join(', ')}.`);
      const [history, cierre] = await Promise.all([io.getJSON(`history/${mes}`, []), crudo?.corte?.startsWith(mes) ? null : io.getJSON(`cierre/${mes}`)]);
      return { mes, p: crudo?.corte?.startsWith(mes) ? crudo : cierre || history.at(-1) || null, history };
    },
  },
  anual: { modulo: 'Comparativo anual', params: ['unidad', 'comparar'], que: 'Comparativo anual: meses del año contra los dos anteriores, acumulado, mejor mes, proyección, variaciones por unidad, objetivo anual y qué falta para igualar el año anterior.', fn: consultaAnual, leer: async () => ({}) },
  cierre: {
    modulo: 'Cierre de mes', params: ['mes'], que: 'Cómo cerró un mes (sin indicarlo, el anterior): resultado por unidad, comparación, evolución de la proyección y sucursales.', fn: consultaCierre,
    leer: async (io, c, q) => {
      const d = await io.cierre(q.mes ? mesPedido(c, q) : null);
      if (!d.mes) return { d };
      const [s, maestro, cerradas, objetivos, informe] = await Promise.all([`sucursales/${d.mes}`, 'sucursales-maestro', 'sucursales-cerradas', `sucursales-objetivos/${d.mes}`, `informes/${d.mes}`].map((k) => io.getJSON(k)));
      return { d, informe, suc: { filas: s?.filas || [], maestro: maestro?.filas || [], cerradas: cerradas?.filas || [], objetivos: objetivos?.filas || [] } };
    },
  },
  'sucursales-resumen': { modulo: 'Sucursales → Resumen', params: ['mes', 'anio'], que: 'Minorista del mes por sucursales: total, promedio, mejor día, venta y acumulado día por día contra el ritmo del objetivo, peso por día de la semana y las 5 que más venden.', fn: consultaSucResumen, leer: leerMes() },
  informe: { modulo: 'Sucursales → Informe IA', params: ['mes', 'anio'], que: 'Texto del Informe IA publicado, por secciones, y los indicadores con los que se arma.', fn: consultaInforme, leer: leerInforme },
  'ranking-portal': { modulo: 'Sucursales → Ranking', params: ['vista', ...SUC, 'limite'], que: 'Pestaña Ranking: más venden, menos venden, lejos del objetivo, más mejoraron o todas, con objetivo, avance y proyección.', fn: consultaRankingPortal, leer: leerMes() },
  matriz: { modulo: 'Sucursales → Matriz', params: ['contra', ...SUC], que: 'Matriz de cumplimiento contra crecimiento: sucursales por cuadrante.', fn: consultaMatriz, leer: leerMes({ mensual: true }) },
  supervisores: { modulo: 'Sucursales → Supervisores', params: ['mes', 'anio', 'supervisor'], que: 'Cada supervisor: venta, objetivo, proyección, semáforo y sus sucursales.', fn: consultaSupervisores, leer: leerMes() },
  ciudades: { modulo: 'Sucursales → Ciudades', params: ['mes', 'anio', 'ciudad'], que: 'Cada ciudad: venta, parte del total, objetivo, proyección y sus sucursales.', fn: consultaCiudades, leer: leerMes() },
  calor: { modulo: 'Sucursales → Mapa de calor', params: [...SUC, 'limite', 'desde_fila'], que: 'Mapa de calor en números: venta de cada sucursal por día y su diferencia contra lo habitual de ese día de la semana.', fn: consultaCalor, leer: leerMes() },
  comparar: { modulo: 'Sucursales → Comparar días', params: ['modo', 'fecha', 'contra', 'dia', 'orden', ...SUC, 'limite'], que: 'Comparar días: un día contra otro, todos los mismos días de la semana del mes, o las últimas 4 semanas.', fn: consultaComparar, leer: leerComparar },
  'alertas-portal': { modulo: 'Sucursales → Alertas', params: SUC, que: 'Alertas operativas de la pestaña Alertas: sin venta reciente, venden menos, crecen y varios días sin venta. Es la respuesta a "qué sucursales están en alerta".', fn: consultaAlertasPortal, leer: leerMes() },
  lupa: { modulo: 'Sucursales → Bajo la lupa', params: ['piso', ...SUC], que: 'Bajo la lupa: sucursales que proyectan cerrar por debajo del piso de venta mensual, con sus meses anteriores.', fn: consultaLupa, leer: leerMes({ mensual: true }) },
  ficha: { modulo: 'Sucursales → ficha individual', params: ['buscar', 'mes', 'anio'], que: 'Ficha de una sucursal como en el portal: puesto, objetivo, proyección, marcas, venta día por día y peso por día de la semana.', fn: consultaFicha, leer: async (io, c, q) => (buscarSucursal(c, q.buscar).sucursal ? leerSuc(io, c, q, { mensual: true }) : null) },
  catalogo: { modulo: 'Índice', params: [], que: 'Índice de consultas: qué responde cada una, filtros, preguntas de ejemplo, significado de los campos y qué meses hay. Empezar por acá si no está claro qué ruta usar.', fn: consultaCatalogo, leer: async (io) => ({ informes: (await io.list('informes/')).sort(), clima: Boolean(await io.getJSON('clima')) }) },
};
export const TODAS = { ...RUTAS, ...PANTALLAS };

// Pregunta → consulta. Lo usan el catálogo y la descripción de cada ruta en el OpenAPI.
export const PREGUNTAS = {
  resumen: ['Dame una foto general de la empresa', '¿Por qué Minorista da distinto en Dashboard y en Sucursales?'], dashboard: ['¿Cuánto vendimos?', '¿Cómo va el mes?', '¿Llegamos al objetivo?', '¿Cuánto pesa cada unidad?', '¿Cómo viene el clima?'],
  plan: ['¿Cuánto hay que vender por día?', '¿Vamos cumpliendo el plan?'], publicacion: ['¿Hasta qué día están cargadas las ventas?', '¿Qué feriados tiene Fineglass?'],
  anual: ['¿Cuál fue el mejor mes?', '¿Cómo venimos contra el año pasado?', '¿Cuál es el objetivo anual?'], cierre: ['¿Cómo cerró el mes anterior?', '¿Cómo cerró octubre?'],
  empresa: ['¿Cuál fue el mejor y el peor mes de cada unidad?', '¿Cuánto vendió Fineglass en marzo?'], 'sucursales-resumen': ['¿Qué día se vendió más?', '¿Cuánto vende Minorista por día?', '¿Qué pesa el fin de semana?'],
  informe: ['¿Qué dice el Informe IA?', '¿Qué recomienda el informe?'], 'ranking-portal': ['¿Cuál sucursal vende más?', '¿Cuál vende menos?', '¿Cuáles mejoraron más?', '¿Cuáles están lejos del objetivo?'],
  ranking: ['¿Qué supervisor cayó? (por=supervisor, tipo=caida_interanual o caida_mensual)', '¿Qué ciudad creció más?', '¿Qué sucursal cayó más contra el año pasado?'], matriz: ['¿Cuáles cumplen y crecen?', '¿Cuáles ni cumplen ni crecen?'],
  supervisores: ['¿Cómo va cada supervisor?', '¿Qué sucursales tiene un supervisor?'], ciudades: ['¿Cuánto vende cada ciudad?'], calor: ['¿Qué días vendió por debajo de lo habitual?'], comparar: ['¿Cómo fue ayer contra la semana pasada?', '¿Cómo vienen los sábados?', '¿Cómo fueron las últimas 4 semanas?'],
  'alertas-portal': ['¿Qué sucursales están en alerta y por qué?', '¿Cuáles no vendieron estos días?'], alertas: ['¿Qué riesgos o datos incompletos hay?', '¿Qué sucursales no tienen movimiento?'], lupa: ['¿Qué sucursales venden menos de 50 millones?'],
  ficha: ['¿Cómo va una sucursal este mes, día por día?'], sucursal: ['Dame la historia y la tendencia de una sucursal', '¿Cómo va una sucursal contra el año pasado?'], sucursales: ['Tabla de sucursales de un mes con objetivo y proyección'],
  analisis: ['¿Qué sucursales explican la caída?', '¿Cuáles llevan tres meses en caída?'], historico: ['Ventas de una sucursal mes por mes', 'Ventas diarias de un mes'], tickets: ['¿Cuántos tickets hay por área?', '¿Cuántos están vencidos o son urgentes?'],
  filtros: ['¿Qué ciudades, supervisores y sucursales hay?'], catalogo: ['¿Qué se puede consultar?'],
};
const MODULO = { resumen: 'Consulta ejecutiva', sucursal: 'Consulta ejecutiva', sucursales: 'Consulta ejecutiva', ranking: 'Consulta ejecutiva', analisis: 'Consulta ejecutiva', empresa: 'Consulta ejecutiva', historico: 'Consulta ejecutiva', alertas: 'Consulta ejecutiva', tickets: 'Tickets', filtros: 'Índice' };
export const CAMPOS_CLAVE = {
  corte: 'Hasta qué día hay ventas. Minorista puede ir un día atrás (corte_minorista) porque se carga a día cerrado.', venta: 'Guaraníes enteros, solo ventas. Mientras el mes no cerró es parcial.', ingresos_fijos: 'No son ventas. En el total ya vienen sumados una sola vez.',
  avance_pct: 'Vendido sobre el objetivo del mes.', proyeccion: 'Cuánto cerraría el mes al ritmo actual, con la fórmula del portal.', proyeccion_pct: 'Proyección sobre el objetivo.', situacion: 'En camino: 100 % o más; Ajustado: 90 a 100 %; En riesgo: menos de 90 %. En un cierre: Cumplido, Cerca o No cumplido.',
  variacion_anual_pct: 'Contra el mismo mes del año anterior completo; en un mes sin cerrar se compara la proyección.', variacion_mensual_pct: 'Contra el mes anterior completo.', _pct: 'Los campos terminados en _pct son porcentajes: 95.31 = 95,31 %.', null: 'Sin dato. No es cero.',
};
function consultaCatalogo(c, q, f) {
  const suc = mesesSuc(c), emp = Object.keys(c.empresa.cerrados).sort();
  const hay = (r) => {
    if (r === 'tickets' || r === 'catalogo' || r === 'filtros') return { disponible: true, meses: null };
    if (r === 'informe') return { disponible: f.informes.length > 0, meses: f.informes };
    if (['dashboard', 'plan'].includes(r)) return { disponible: Boolean(c.corte_empresa), meses: c.corte_empresa ? [c.corte_empresa.slice(0, 7)] : [] };
    if (['cierre', 'publicacion'].includes(r)) return { disponible: Object.keys(c.empresa.series).length > 0, meses: Object.keys(c.empresa.series).sort() };
    if (['anual', 'empresa'].includes(r)) return { disponible: emp.length > 0, meses: emp.length ? [emp[0], emp.at(-1)] : [] };
    if (PANTALLAS[r]) return { disponible: suc.length > 0, meses: suc };
    const m = Object.keys(c.meses).sort();
    return { disponible: m.length > 0, meses: m.length ? [m[0], m.at(-1)] : [] };
  };
  const consultas = Object.entries(TODAS).map(([r, x]) => ({ ruta: `/api/consulta/${r}`, modulo: x.modulo || MODULO[r], que: x.que, filtros: x.params, preguntas: PREGUNTAS[r] || [], ...hay(r) }));
  return {
    datos: {
      corte_empresa: c.corte_empresa, corte_minorista: c.corte_minorista, corte_sucursales: c.corte_sucursales, consultas, campos: Object.entries(CAMPOS_CLAVE).map(([campo, significado]) => ({ campo, significado })),
      no_disponible: ['Productos, marcas, proveedores y cantidades', 'Costos, gastos, márgenes y punto de equilibrio', 'Textos, personas y teléfonos de los tickets', 'Usuarios, encargados y quién cargó cada dato', 'Cargar, editar o publicar'],
      nota: '"meses": lista exacta de los meses con datos; en las consultas con historia larga son el primero y el último.',
    },
    tabla: consultas.map(({ filtros, preguntas, meses, ...x }) => ({ ...x, filtros: filtros.join(', '), preguntas: preguntas.join(' ') })),
  };
}
export { COMPARAR_ANIOS, DIAS_PARAM };
