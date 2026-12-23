// Consulta ejecutiva: análisis sobre el consolidado (rachas, tendencia, concentración de la pérdida, mismas
// sucursales, día de la semana). Solo meses cerrados, contra los mismos meses del año anterior: nunca una venta
// parcial contra un mes completo. Las ventas de cada mes salen de consulta-datos.mjs.
// (consulta-datos.mjs también importa este archivo: acá solo se usan sus funciones al llamarlas, no al cargar.)
import { filtrar, periodo, pct, rango, referencia, ultimoCerrado } from './consulta-datos.mjs';
import { valorUnidad, VISTAS_UNIDAD } from '../../public/js/anual.js';
import { mesPrevio, mesAnioAnterior } from '../../public/js/reportes.js';
import { DIAS_SEMANA, IDS } from '../../public/js/calc.js';

const suma = (l) => l.reduce((a, b) => a + b, 0);
const ESTABLE = 0.02; // hasta 2% para arriba o para abajo se toma como estable

// Meses seguidos subiendo o bajando, terminando en el último mes cerrado. valor(m), base(m) → número o null.
function racha(meses, valor, base) {
  let tipo = null, n = 0;
  for (const m of meses) {
    const a = valor(m), b = base(m);
    if (a === null || b === null || a === b) break;
    const t = a > b ? 'crecimiento' : 'caida';
    if (tipo && t !== tipo) break;
    tipo = t; n++;
  }
  return { tipo, meses: n };
}

// Tendencia de una sucursal hasta su último mes cerrado.
export function tendencia(c, s) {
  const vacia = {
    hasta_mes: null, meses_seguidos_en_caida: null, meses_seguidos_en_crecimiento: null, meses_seguidos_bajo_anio_anterior: null, meses_seguidos_sobre_anio_anterior: null, en_recuperacion: null,
    variacion_3_meses_pct: null, variacion_6_meses_pct: null, variacion_12_meses_pct: null, tendencia: null, promedio_ultimos_3: null, promedio_historico: null, contra_promedio_pct: null,
  };
  const ultimo = ultimoCerrado(c);
  if (s.estado !== 'activa' || !ultimo || referencia(c, s, ultimo) === null) return vacia;
  // El mes de apertura casi siempre es incompleto: no sirve como base.
  const v = (m) => (m === s.primer_mes && m > c.inicio_sucursales ? null : referencia(c, s, m));
  const meses = [];
  for (let m = ultimo; v(m) !== null; m = mesPrevio(m)) meses.push(m); // del más nuevo al más viejo, sin huecos
  const mensual = racha(meses, v, (m) => v(mesPrevio(m)));
  const anual = racha(meses, v, (m) => v(mesAnioAnterior(m)));
  const previo = meses[anual.meses];
  const evol = (n) => {
    const l = meses.slice(0, n);
    const antes = l.map((m) => v(mesAnioAnterior(m)));
    return l.length === n && antes.every((x) => x !== null) && suma(antes) > 0 ? suma(l.map(v)) / suma(antes) - 1 : null;
  };
  const e3 = evol(3);
  const recientes = meses.slice(0, 3).map(v), viejos = meses.slice(3, 15).map(v);
  const alcanza = recientes.length === 3 && viejos.length >= 6 && suma(viejos) > 0;
  const prom3 = alcanza ? suma(recientes) / 3 : null, promH = alcanza ? suma(viejos) / viejos.length : null;
  const de = (r, t) => (r.tipo === t ? r.meses : 0);
  return {
    hasta_mes: ultimo,
    meses_seguidos_en_caida: de(mensual, 'caida'), meses_seguidos_en_crecimiento: de(mensual, 'crecimiento'),
    meses_seguidos_bajo_anio_anterior: de(anual, 'caida'), meses_seguidos_sobre_anio_anterior: de(anual, 'crecimiento'),
    en_recuperacion: de(anual, 'crecimiento') >= 2 && previo !== undefined && v(mesAnioAnterior(previo)) !== null && v(previo) < v(mesAnioAnterior(previo)),
    variacion_3_meses_pct: pct(e3), variacion_6_meses_pct: pct(evol(6)), variacion_12_meses_pct: pct(evol(12)),
    tendencia: e3 === null ? null : e3 > ESTABLE ? 'crecimiento' : e3 < -ESTABLE ? 'caida' : 'estable',
    promedio_ultimos_3: alcanza ? Math.round(prom3) : null, promedio_historico: alcanza ? Math.round(promH) : null, contra_promedio_pct: alcanza ? pct(prom3 / promH - 1) : null,
  };
}

// Meses del período que sirven para comparar: cerrados y completos de los dos lados. Si a un mes le faltan días,
// se saca de los dos años, así nunca se resta un período más corto contra uno más largo.
export function mesesComparables(c, p) {
  const cerrado = (m) => c.meses[m]?.estado === 'cerrado';
  const todos = rango(p.desde, p.hasta);
  const meses = todos.filter((m) => cerrado(m) && cerrado(mesAnioAnterior(m)));
  return { meses, excluidos: todos.filter((m) => !meses.includes(m)) };
}

// Cada sucursal en esos meses contra los mismos del año anterior, y a qué grupo pertenece.
export function comparar(c, p, lista) {
  const { meses } = mesesComparables(c, p);
  return lista.map((s) => {
    const a = meses.map((m) => referencia(c, s, m)), b = meses.map((m) => referencia(c, s, mesAnioAnterior(m)));
    const val = (l) => (l.some((x) => x !== null) ? suma(l) : null);
    const venta = val(a), anterior = val(b);
    const completo = meses.length > 0 && !a.includes(null) && !b.includes(null);
    // El mes de apertura es incompleto: si cae dentro de lo comparado, es una apertura.
    const abrio = s.primer_mes && s.primer_mes > c.inicio_sucursales && s.primer_mes >= mesAnioAnterior(p.desde);
    const grupo = s.estado !== 'activa' ? 'cierres' : abrio ? 'aperturas' : completo ? 'mismas_sucursales' : 'datos_incompletos';
    const nada = grupo === 'datos_incompletos' || (venta === null && anterior === null);
    return {
      sucursal_id: s.id, sucursal: s.nombre, ciudad: s.ciudad, supervisor: s.supervisor, estado: s.estado, grupo, desde: p.desde, hasta: p.hasta,
      venta, venta_anio_anterior: anterior, diferencia: nada ? null : (venta || 0) - (anterior || 0), variacion_pct: grupo === 'mismas_sucursales' && anterior > 0 ? pct(venta / anterior - 1) : null,
    };
  });
}

const GRUPOS = {
  mismas_sucursales: 'Abiertas y con venta completa en los dos períodos', aperturas: 'Abrieron durante los períodos comparados',
  cierres: 'Cerradas o sin movimiento', datos_incompletos: 'Activas a las que les falta algún mes: no se comparan',
};

// Concentración: qué sucursales explican el 80% de la pérdida, de mayor a menor.
export function concentracion(filas, valor) {
  const l = filas.filter((x) => valor(x) > 0).sort((a, b) => valor(b) - valor(a));
  const total = suma(l.map(valor));
  let acum = 0;
  return { total, filas: l.map((x) => { const antes = acum; acum += valor(x); return { x, parte: valor(x) / total, acumulado: acum / total, en80: antes < total * 0.8 }; }) };
}

// Las unidades en su último año con cierres. Un mes parcial, o con alguna unidad cargada de un solo lado, se saca
// de los dos años y para todas las unidades: así las partes suman el total.
export function porUnidad(c) {
  const { cerrados, fuentes } = c.empresa;
  const sirve = (m) => cerrados[m] && fuentes[m] !== 'parcial';
  const ultimo = Object.keys(cerrados).filter(sirve).sort().at(-1);
  if (!ultimo) return [];
  const todos = rango(`${ultimo.slice(0, 4)}-01`, ultimo);
  const hay = (m, u) => valorUnidad(cerrados[m], u) !== null;
  const meses = todos.filter((m) => sirve(m) && sirve(mesAnioAnterior(m)) && IDS.every((u) => hay(m, u) === hay(mesAnioAnterior(m), u)));
  const excluidos = todos.filter((m) => !meses.includes(m));
  const de = (l, u) => { const x = l.map((m) => valorUnidad(cerrados[m], u)).filter((y) => y !== null); return x.length ? suma(x) : null; };
  const base = de(meses.map(mesAnioAnterior), 'total');
  return VISTAS_UNIDAD.map((u) => {
    const venta = de(meses, u.id), antes = de(meses.map(mesAnioAnterior), u.id), ok = venta !== null && antes !== null;
    return {
      unidad: u.id, nombre: u.nombre, desde: todos[0], hasta: ultimo, meses_comparados: meses.length, meses_excluidos: excluidos.join(', ') || null, venta, venta_anio_anterior: antes,
      diferencia: ok ? venta - antes : null, variacion_pct: ok && antes > 0 ? pct(venta / antes - 1) : null, aporte_a_la_variacion_total_puntos: ok && base > 0 ? pct((venta - antes) / base) : null,
    };
  });
}

// Venta promedio por día de la semana, solo días completos, de los meses pedidos.
export function porDiaSemana(c, meses) {
  const acum = Array.from({ length: 7 }, () => ({ venta: 0, dias: 0 }));
  for (const m of meses) (c.dia_semana[m] || []).forEach((x, wd) => { acum[wd].venta += x.venta; acum[wd].dias += x.dias; });
  const prom = acum.map((x) => (x.dias ? x.venta / x.dias : null));
  const semana = suma(prom.map((x) => x || 0));
  return DIAS_SEMANA.map(({ wd, nombre }) => ({ dia: nombre, dias_contados: acum[wd].dias, venta_total: acum[wd].venta, venta_promedio: prom[wd] === null ? null : Math.round(prom[wd]), peso_en_la_semana_pct: prom[wd] === null || !semana ? null : pct(prom[wd] / semana) }));
}

const corta = (x) => ({ sucursal_id: x.sucursal_id, sucursal: x.sucursal, ciudad: x.ciudad, supervisor: x.supervisor });

export function consultaAnalisis(c, q) {
  const p = periodo(c, q);
  // Un período que incluye el mes en curso se compara hasta el último mes cerrado.
  const tope = ultimoCerrado(c);
  const recortado = Boolean(tope && p.hasta > tope && p.desde <= tope);
  if (recortado) p.hasta = tope;
  // Pedido solo por el mes en curso: todavía no hay con qué comparar, se muestra el año hasta el último cierre.
  const sinCerrar = Boolean(tope && p.desde > tope);
  if (sinCerrar) Object.assign(p, { desde: `${tope.slice(0, 4)}-01`, hasta: tope });
  const comp = comparar(c, p, filtrar(c, q, 'todas'));
  const mismas = comp.filter((x) => x.grupo === 'mismas_sucursales');
  const perdida = concentracion(mismas, (x) => -x.diferencia);
  const ventas = concentracion(comp.filter((x) => x.estado === 'activa' && x.venta !== null), (x) => x.venta);
  const conT = filtrar(c, q, 'activa').map((s) => ({ sucursal_id: s.id, sucursal: s.nombre, ciudad: s.ciudad, supervisor: s.supervisor, ...tendencia(c, s) }));
  const grupos = Object.entries(GRUPOS).map(([grupo, que]) => {
    const l = comp.filter((x) => x.grupo === grupo && (x.venta !== null || x.venta_anio_anterior !== null));
    const venta = suma(l.map((x) => x.venta || 0)), anterior = suma(l.map((x) => x.venta_anio_anterior || 0));
    return { grupo, que, sucursales: l.length, venta, venta_anio_anterior: anterior, diferencia: grupo === 'datos_incompletos' ? null : venta - anterior, variacion_pct: grupo === 'mismas_sucursales' && anterior > 0 ? pct(venta / anterior - 1) : null };
  });
  const medibles = grupos.filter((g) => g.grupo !== 'datos_incompletos');
  const total = { venta: suma(medibles.map((g) => g.venta)), anterior: suma(medibles.map((g) => g.venta_anio_anterior)) };
  const filasPerdida = perdida.filas.map(({ x, parte, acumulado: a, en80 }, i) => ({
    puesto: i + 1, ...corta(x), venta: x.venta, venta_anio_anterior: x.venta_anio_anterior, diferencia: x.diferencia, variacion_pct: x.variacion_pct, parte_de_la_perdida_pct: pct(parte), acumulado_pct: pct(a), explica_el_80: en80,
  }));
  const hay = mismas.length > 0;
  const { meses: usados, excluidos } = mesesComparables(c, p);
  const avisos = [
    recortado || sinCerrar ? `Se compara hasta ${tope}, el último mes cerrado.` : '',
    excluidos.length ? (usados.length ? `No se cuentan ${excluidos.join(', ')}, en ninguno de los dos años: les faltan datos de un lado.` : 'No hay meses completos en los dos años para comparar.') : '',
  ].filter(Boolean);
  return {
    datos: {
      periodo: p, ...(avisos.length ? { aviso: avisos.join(' ') } : {}), meses_comparados: usados.length, comparado_con: { desde: mesAnioAnterior(p.desde), hasta: mesAnioAnterior(p.hasta) },
      perdida: { total: hay ? perdida.total : null, sucursales_en_caida: hay ? filasPerdida.length : null, sucursales_que_explican_80: hay ? filasPerdida.filter((x) => x.explica_el_80).length : null, detalle: filasPerdida.filter((x) => x.explica_el_80) },
      crecimiento: { total: !hay ? null : suma(mismas.filter((x) => x.diferencia > 0).map((x) => x.diferencia)), sucursales: mismas.filter((x) => x.diferencia > 0).length },
      concentracion_de_ventas: { sucursales_con_venta: ventas.filas.length, sucursales_que_hacen_80: ventas.filas.filter((x) => x.en80).length },
      mismas_sucursales: { total: { ...total, diferencia: total.venta - total.anterior, variacion_pct: hay && total.anterior > 0 ? pct(total.venta / total.anterior - 1) : null }, grupos },
      tendencias_hasta: tope,
      tres_meses_en_caida: conT.filter((x) => x.meses_seguidos_en_caida >= 3).sort((a, b) => b.meses_seguidos_en_caida - a.meses_seguidos_en_caida).map((x) => ({ ...corta(x), meses: x.meses_seguidos_en_caida, variacion_3_meses_pct: x.variacion_3_meses_pct })),
      en_recuperacion: conT.filter((x) => x.en_recuperacion).sort((a, b) => b.meses_seguidos_sobre_anio_anterior - a.meses_seguidos_sobre_anio_anterior).map((x) => ({ ...corta(x), meses: x.meses_seguidos_sobre_anio_anterior, variacion_3_meses_pct: x.variacion_3_meses_pct })),
      bajo_su_promedio: conT.filter((x) => x.contra_promedio_pct < 0).sort((a, b) => a.contra_promedio_pct - b.contra_promedio_pct).map((x) => ({ ...corta(x), promedio_ultimos_3: x.promedio_ultimos_3, promedio_historico: x.promedio_historico, contra_promedio_pct: x.contra_promedio_pct })),
      dia_de_la_semana: q.ciudad || q.supervisor ? [] : porDiaSemana(c, rango(p.desde, p.hasta).concat(p.hasta === tope ? [c.mes_en_curso] : [])),
      criterio: 'Solo meses cerrados contra los mismos meses del año anterior. La pérdida y el crecimiento son de las mismas sucursales: aperturas y cierres van aparte. "En caída" es cada mes contra el anterior; "en recuperación" es vender más que el año anterior dos meses seguidos o más después de haber estado por debajo. "Bajo su promedio" compara los últimos 3 meses cerrados con los 12 anteriores. Esas tres listas son siempre a tendencias_hasta, no al período pedido. El día de la semana es del total de sucursales y no se informa con filtros.',
    },
    tabla: comp.map((x) => { const d = filasPerdida.find((y) => y.sucursal_id === x.sucursal_id); return { ...x, parte_de_la_perdida_pct: d?.parte_de_la_perdida_pct ?? null, acumulado_perdida_pct: d?.acumulado_pct ?? null, explica_el_80: d?.explica_el_80 ?? false }; })
      .sort((a, b) => (a.diferencia ?? 0) - (b.diferencia ?? 0)),
  };
}



