// Pruebas de la Consulta ejecutiva: cuentas contra los módulos de las pantallas, permisos, claves de servicio,
// actualización al publicar y tiempo de respuesta con 152 sucursales y 36 meses. Datos inventados.
import assert from 'node:assert/strict';
import { register } from 'node:module';
register(new URL('./pantallas/hooks.mjs', import.meta.url));
process.env.SESSION_SECRET = 'prueba-'.repeat(8);

const imp = (p) => import(new URL(`../${p}`, import.meta.url).href);
const D = await imp('netlify/lib/consulta-datos.mjs');
const { hoyAsuncion, calcularReporte, normalizarReporte, IDS, PESOS_MINORISTA } = await imp('public/js/calc.js');
const S = await imp('public/js/sucursales.js');
const R = await imp('public/js/reportes.js');
const { vistaSucursal } = await imp('public/js/portal-sucursal.js');
const { resumenAnual } = await imp('public/js/anual.js');
const { getJSON, setJSON } = await imp('netlify/lib/store.mjs');
const { hashPin } = await imp('netlify/lib/auth.mjs');
const { cookieDe } = await imp('tests/sesion.mjs');

// ---------- Datos ----------
const dias = (m) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate();
const mas = (m, n) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + n, 1)).toISOString().slice(0, 7);
const PESO = [24, 2, 9, 10, 9, 19, 27];
let semilla = 7;
const azar = () => { semilla = (semilla * 16807) % 2147483647; return semilla / 2147483647; };

const CIUDADES = ['ASUNCIÓN', 'LUQUE', 'CAPIATÁ', 'LAMBARÉ', 'ÑEMBY'];
const NOMBRES = ['CAPIATA 1', 'CAPIATA 2', 'CAPIATA-RUTA 1', 'BARRIO OBRERO', 'NUEVA APERTURA', 'CAIDA FUERTE', ...Array.from({ length: 146 }, (_, i) => `LOCAL ${i + 1}`)];

// Mundo al día `hoy`: 36 meses de historia, noviembre y diciembre cargados por día (corte ayer).
function mundo(hoy) {
  semilla = 7;
  const mes = hoy.slice(0, 7), previo = mas(mes, -1);
  const corte = +hoy.slice(8) > 1 ? `${mes}-${String(+hoy.slice(8) - 1).padStart(2, '0')}` : hoy;
  const base = Object.fromEntries(NOMBRES.map((n) => [n, Math.round((80 + azar() * 200) * 1e6)]));
  const historia = {};
  for (let i = 36; i >= 2; i--) {
    const m = mas(mes, -i);
    historia[m] = {};
    for (const n of NOMBRES) {
      if (n === 'NUEVA APERTURA' && i > 3) continue;
      const caida = n === 'CAIDA FUERTE' && m > mas(mes, -12) ? 0.4 : 1;
      historia[m][n] = Math.round(base[n] * caida * (0.9 + azar() * 0.2));
    }
    historia[m].CENTRAL = 999e6;
  }
  const porDia = (m, hasta) => {
    const total = Array.from({ length: dias(m) }, (_, d) => PESO[new Date(`${m}-${String(d + 1).padStart(2, '0')}T12:00:00Z`).getUTCDay()]).reduce((a, b) => a + b, 0);
    return NOMBRES.filter((n) => n !== 'BARRIO OBRERO').concat('CENTRAL').flatMap((n) => {
      const f = n === 'CAIDA FUERTE' ? 0.35 : 0.9 + azar() * 0.2;
      return Array.from({ length: hasta }, (_, d) => {
        const fecha = `${m}-${String(d + 1).padStart(2, '0')}`;
        return { sucursal: n, fecha, monto: Math.round((base[n] || 5e8) * f * PESO[new Date(`${fecha}T12:00:00Z`).getUTCDay()] / total) };
      });
    });
  };
  const obj = { may: 9000e6, min: 6000e6, fgl: 3000e6, fbt: 1500e6 };
  const rep = (c, f, extra = {}) => ({ ...normalizarReporte({ corte: c, obj, real: Object.fromEntries(IDS.map((k) => [k, Math.round(obj[k] * f)])), ...extra }), publicadoEn: `${hoy}T12:00:00.000Z`, por: 'Persona Privada' });
  const finPrevio = `${previo}-${dias(previo)}`;
  const publicado = rep(corte, 0.6, { fijos: [{ nombre: 'Fijo Uno', monto: 100e6 }, { nombre: 'Fijo Dos', monto: 50e6 }] });
  const planilla = {};
  for (let i = 30; i >= 2; i--) planilla[mas(mes, -i)] = Object.fromEntries(IDS.map((k) => [k, Math.round(obj[k] * (0.8 + azar() * 0.3))]));
  return {
    hoy, mes, previo, corte, historia, planilla, publicado, cierrePrevio: rep(finPrevio, 1.02),
    diarios: { [previo]: { filas: porDia(previo, dias(previo)) }, [mes]: { filas: porDia(mes, +corte.slice(8)) } },
    maestro: NOMBRES.map((sucursal, i) => ({ sucursal, zona: sucursal.startsWith('CAPIATA') ? 'CAPIATÁ' : CIUDADES[i % 5], encargado: 'Encargada Privada', supervisor: `Supervisor ${i % 4}` })),
    objetivos: NOMBRES.map((sucursal) => ({ sucursal, objetivo: base[sucursal] })),
  };
}
const fuentes = (w, extra = {}) => ({
  hoy: w.hoy, published: w.publicado, cerrados: { meses: { ...w.planilla, [w.previo]: w.cierrePrevio.real }, fuentes: { ...Object.fromEntries(Object.keys(w.planilla).map((m) => [m, 'planilla'])), [w.previo]: 'portal' } },
  cierres: { [w.previo]: w.cierrePrevio }, histories: { [w.mes]: [w.publicado] }, metas: {}, diarios: w.diarios, historia: w.historia, maestro: w.maestro, cerradas: [],
  objetivos: { [w.mes]: w.objetivos, [w.previo]: w.objetivos }, reglas: null, ...extra,
});
const casi = (a, b, msg) => assert.ok(Math.abs(a - b) <= 1, `${msg}: ${a} y ${b}`);
const pct = (v) => Math.round(v * 10000) / 100;

// ---------- Cuentas, contra los módulos de las pantallas ----------
const w = mundo('2026-12-23');
const c = D.construir(fuentes(w));
const ruta = (r, q = {}, extra = {}) => { D.validarParametros(r, q); return D.RUTAS[r].fn(c, q, extra).datos; };
const res = S.resumirMes(w.diarios['2026-12'].filas);
const hasta = S.ultimoDiaCompleto(res.dias).fecha;
const avance = S.avanceSucursales(res, w.objetivos, hasta, PESOS_MINORISTA, []);
const mensual = { ...w.historia, '2026-11': Object.fromEntries(S.resumirMes(w.diarios['2026-11'].filas).sucursales.map((s) => [s.sucursal, s.total])) };

// Capiatá 1 vs 2025 (acento y mayúsculas no importan; nunca se confunde con Capiatá-Ruta 1).
{
  const x = ruta('sucursal', { buscar: 'Capiatá 1' });
  const a = avance.get('CAPIATA 1');
  assert.equal(x.sucursal, 'CAPIATA 1');
  assert.equal(x.venta, a.vendido);
  casi(x.proyeccion, a.proyeccion, 'proyección');
  assert.equal(x.avance_pct, pct(a.avance));
  assert.equal(x.proyeccion_pct, pct(a.proyeccionPct));
  assert.equal(x.venta_anio_anterior, w.historia['2025-12']['CAPIATA 1']);
  const mz = R.matrizSucursales(avance, mensual, '2026-12', 'anio').find((m) => m.sucursal === 'CAPIATA 1');
  assert.ok(Math.abs(x.variacion_anual_pct - pct(mz.crecimiento)) <= 0.01);
  const v = vistaSucursal({ sucursal: 'CAPIATA 1', mes: '2026-12', filasMes: w.diarios['2026-12'].filas, objetivos: w.objetivos, mensual: Object.fromEntries(Object.entries(mensual).map(([m, o]) => [m, o['CAPIATA 1']])), hoy: w.hoy });
  casi(x.proyeccion, v.avance.proyeccion, 'proyección del portal de la sucursal');
  assert.equal(x.falta_para_objetivo, v.avance.falta);
  assert.equal(x.acumulado_anual.venta, v.historial.acumulado.actual);
  assert.equal(x.acumulado_anual.venta_anio_anterior, v.historial.acumulado.anterior);
  assert.equal(x.tipo_venta, 'parcial');
  assert.equal(x.base_comparacion, 'proyeccion');
  assert.equal(x.historico_mensual.at(-1).variacion_anual_pct, null, 'el mes en curso no muestra variación como si fuera cierre');
  assert.ok(x.mejor_mes.venta >= x.peor_mes.venta);
  // Un mes cerrado: venta real, sin proyección.
  const n = ruta('sucursal', { buscar: 'capiata-1', mes: '2026-11' });
  assert.deepEqual([n.tipo_venta, n.proyeccion, n.venta], ['cierre', null, mensual['2026-11']['CAPIATA 1']]);
  assert.equal(ruta('sucursal', { buscar: 'capiata-1', anio: '2025' }).mes, '2025-12');
}
// Búsqueda ambigua: candidatas, sin elegir por su cuenta.
{
  const x = D.RUTAS.sucursal.fn(c, { buscar: 'capiata' }, {});
  assert.equal(x.estado, 404);
  assert.deepEqual(x.datos.candidatas.map((s) => s.sucursal).sort(), ['CAPIATA 1', 'CAPIATA 2', 'CAPIATA-RUTA 1']);
  assert.equal(D.RUTAS.sucursal.fn(c, { buscar: 'no existe' }, {}).datos.candidatas.length, 0);
}
// Mayor caída interanual enero–noviembre, calculada aparte.
{
  const suma = (n, a) => Array.from({ length: 11 }, (_, i) => mensual[`${a}-${String(i + 1).padStart(2, '0')}`][n]).reduce((x, y) => x + y, 0);
  const mano = NOMBRES.filter((n) => !['BARRIO OBRERO', 'NUEVA APERTURA'].includes(n)).map((n) => [n, suma(n, 2026) / suma(n, 2025) - 1]).sort((a, b) => a[1] - b[1]);
  const x = ruta('ranking', { tipo: 'caida_interanual', desde: '2026-01', hasta: '2026-11' });
  assert.equal(x.ranking[0].sucursal, 'CAIDA FUERTE');
  assert.equal(x.ranking[0].variacion_anual_pct, pct(mano[0][1]));
  assert.deepEqual(x.ranking.map((r) => r.sucursal), mano.filter((m) => m[1] < 0).slice(0, 10).map((m) => m[0]));
  assert.ok(x.sin_dato.nombres.includes('NUEVA APERTURA'), 'una nueva no entra en la comparación interanual');
  assert.equal(x.estado_periodo, 'cerrado');
  // "anio=2026" son sus meses cerrados: da lo mismo.
  assert.deepEqual(ruta('ranking', { tipo: 'caida_interanual', anio: '2026' }).ranking, x.ranking);
}
// Mayor proyección de caída de diciembre: igual que la matriz.
{
  const mz = R.matrizSucursales(avance, mensual, '2026-12', 'anio').filter((m) => m.crecimiento < 0 && m.sucursal !== 'BARRIO OBRERO').sort((a, b) => a.crecimiento - b.crecimiento);
  const x = ruta('ranking', { tipo: 'caida_interanual', mes: '2026-12', limite: '5' });
  assert.deepEqual(x.ranking.map((r) => r.sucursal), mz.slice(0, 5).map((m) => m.sucursal));
  assert.match(x.criterio, /proyección/);
}
// Mejores ventas por ciudad y por supervisor, sin la cerrada.
for (const [por, campo] of [['ciudad', 'zona'], ['supervisor', 'supervisor']]) {
  const x = ruta('ranking', { tipo: 'ventas', por });
  const grupos = {};
  for (const m of w.maestro) if (m.sucursal !== 'BARRIO OBRERO') grupos[m[campo]] = (grupos[m[campo]] || 0) + (avance.get(m.sucursal).vendido);
  assert.deepEqual(x.ranking.map((r) => [r[por], r.venta]), Object.entries(grupos).sort((a, b) => b[1] - a[1]));
}
// Brecha de objetivo.
{
  const mano = [...avance].filter(([n]) => n !== 'BARRIO OBRERO').map(([n, a]) => [n, a.proyeccion - a.objetivo]).sort((a, b) => a[1] - b[1]);
  const x = ruta('ranking', { tipo: 'brecha' });
  assert.equal(x.ranking[0].sucursal, mano[0][0]);
  casi(x.ranking[0].brecha, mano[0][1], 'brecha');
}
// Barrio Obrero: cerrada aunque nadie la haya marcado, fuera de todo ranking, con aviso, y consultable.
{
  for (const tipo of D.TIPOS_RANKING) assert.ok(!ruta('ranking', { tipo, limite: '200' }).ranking.some((r) => r.sucursal === 'BARRIO OBRERO'), tipo);
  assert.ok(c.alertas.some((a) => a.tipo === 'cierre_sin_marcar' && a.sucursal === 'BARRIO OBRERO'));
  assert.equal(ruta('sucursal', { buscar: 'barrio obrero' }).estado, 'cerrada');
  assert.throws(() => ruta('ranking', { estado: 'cerrada' }), /solo de sucursales activas/);
  const marcada = D.construir(fuentes(w, { cerradas: [{ sucursal: 'BARRIO OBRERO', fecha: '2026-10-31' }] }));
  assert.ok(!marcada.alertas.some((a) => a.tipo === 'cierre_sin_marcar'));
  assert.equal(marcada.sucursales.find((s) => s.id === 'barrio-obrero').fecha_cierre, '2026-10-31');
}
// Nueva, y CENTRAL (Mayorista) fuera de las sucursales.
assert.deepEqual(c.sucursales.filter((s) => s.nueva).map((s) => s.nombre), ['NUEVA APERTURA']);
assert.ok(!c.sucursales.some((s) => s.nombre === 'CENTRAL'));

// Empresa: lo mismo que el dashboard y el Comparativo anual; ingresos fijos aparte.
{
  const x = ruta('empresa', { anio: '2026' });
  const f = fuentes(w);
  const { conComparativa } = await imp('netlify/lib/meses.mjs');
  const r = calcularReporte(conComparativa(w.publicado, f.cerrados.meses));
  const t = x.actual;
  assert.equal(t.total_ventas.venta, r.total.ventas);
  assert.equal(t.total_con_ingresos_fijos.monto, r.total.ventas + t.ingresos_fijos.total);
  assert.equal(t.ingresos_fijos.total, 150e6);
  casi(t.total_ventas.proyeccion, r.total.proyeccionVentas, 'proyección sin fijos');
  assert.equal(t.total_ventas.variacion_anual_pct, pct(r.total.varAa));
  for (const id of IDS) casi(t.unidades.find((u) => u.unidad === id).proyeccion, r.unidades[id].proyeccion, id);
  assert.equal(t.unidades.find((u) => u.unidad === 'fbt').referencial, true);
  const an = resumenAnual(f.cerrados.meses, null, 'total');
  const tot = x.resumen.find((u) => u.unidad === 'total');
  assert.equal(tot.acumulado_cerrado.venta, an.ytd.y);
  assert.equal(tot.mejor_mes.venta, an.mejor.valor);
  assert.equal(tot.acumulado_cerrado.meses, 11);
  assert.ok(!x.meses.some((m) => m.mes === '2026-12' && m.tipo_venta === 'cierre'));
  assert.equal(ruta('empresa', { unidad: 'Fineglass', mes: '2026-11' }).meses[0].objetivo, 3000e6);
  assert.throws(() => ruta('empresa', { unidad: 'otra' }), /unidad puede ser/);
}
// Un cierre que no llegó a fin de mes no se usa como referencia ni como mejor o peor mes.
{
  const f = fuentes(w); f.cerrados.fuentes['2026-11'] = 'parcial';
  const x = D.RUTAS.empresa.fn(D.construir(f), { anio: '2026', unidad: 'total' }).datos;
  const n = x.meses.find((m) => m.mes === '2026-11');
  assert.deepEqual([n.estado_mes, n.tipo_venta, n.variacion_anual_pct], ['parcial', 'parcial', null]);
}
// Mes de sucursales cargado a medias: parcial, no cierre, y no entra al acumulado.
{
  const f = fuentes(w); f.diarios = { ...w.diarios, '2026-11': { filas: w.diarios['2026-11'].filas.filter((x) => x.fecha <= '2026-11-20') } };
  const x = D.construir(f);
  assert.equal(x.meses['2026-11'].estado, 'parcial');
  const y = D.RUTAS.sucursal.fn(x, { buscar: 'capiata 1', mes: '2026-11' }, {}).datos;
  assert.equal(y.tipo_venta, 'parcial');
  assert.equal(y.acumulado_anual.hasta, '2026-10');
  assert.ok(D.RUTAS.ranking.fn(x, { tipo: 'caida_interanual', desde: '2026-01', hasta: '2026-11' }).datos.sin_dato.cantidad >= 151);
}
// Una planilla que trae solo algunas sucursales no convierte en cierre el mes a medias de las demás.
{
  const f = fuentes(w);
  f.diarios = { ...w.diarios, '2026-11': { filas: w.diarios['2026-11'].filas.filter((x) => x.fecha <= '2026-11-10') } };
  f.historia = { ...w.historia, '2026-11': { 'CAPIATA 1': 111e6 } };
  const x = D.construir(f), de = (b) => D.RUTAS.sucursal.fn(x, { buscar: b, mes: '2026-11' }, {}).datos;
  assert.deepEqual([de('capiata 1').tipo_venta, de('capiata 1').venta], ['cierre', 111e6]);
  assert.deepEqual([de('capiata 2').tipo_venta, de('capiata 2').estado_mes, de('capiata 2').corte], ['parcial', 'parcial', '2026-11-10']);
}
// Faltan días en el medio aunque esté el último: no es cierre.
{
  const f = fuentes(w); f.diarios = { ...w.diarios, '2026-11': { filas: w.diarios['2026-11'].filas.filter((x) => x.fecha >= '2026-11-28') } };
  const x = D.construir(f);
  assert.equal(x.meses['2026-11'].estado, 'parcial');
  assert.ok(x.alertas.some((a) => a.tipo === 'dias_sin_cargar'));
}
// Un período que incluye el mes en curso se declara incompleto.
{
  const x = ruta('ranking', { tipo: 'ventas', por: 'ciudad', desde: '2026-01', hasta: '2026-12' });
  assert.deepEqual([x.estado_periodo, x.meses_sin_cierre], ['incompleto', ['2026-12']]);
  assert.ok(x.ranking.every((r) => r.sucursales_sin_datos_completos === r.sucursales));
}
// El último día del mes, mientras corre, no es un cierre; al día siguiente sí.
{
  const u = mundo('2026-12-31');
  u.diarios['2026-12'].filas.push(...u.diarios['2026-12'].filas.filter((x) => x.fecha === '2026-12-30').map((x) => ({ ...x, fecha: '2026-12-31' })));
  u.publicado = { ...u.publicado, corte: '2026-12-31', corteMin: '2026-12-31', publicadoEn: '2026-12-31T13:00:00.000Z' };
  const estados = (x) => [D.RUTAS.sucursal.fn(x, { buscar: 'capiata 1' }, {}).datos.tipo_venta, D.RUTAS.empresa.fn(x, { mes: '2026-12', unidad: 'may' }, {}).datos.meses[0].tipo_venta];
  assert.deepEqual(estados(D.construir(fuentes(u))), ['parcial', 'parcial']);
  assert.deepEqual(estados(D.construir({ ...fuentes(u), hoy: '2027-01-01' })), ['cierre', 'cierre']);
  // Si Minorista quedó en el 30, el mes todavía no está cerrado y cada unidad muestra su fecha.
  const falta = D.construir({ ...fuentes({ ...u, publicado: { ...u.publicado, corteMin: '2026-12-30' } }), hoy: '2027-01-01' });
  assert.equal(estados(falta)[1], 'parcial'); assert.equal(falta.corte_minorista, '2026-12-30');
  assert.deepEqual(['may', 'min'].map((unidad) => D.RUTAS.empresa.fn(falta, { mes: '2026-12', unidad }, {}).datos.meses[0].corte), ['2026-12-31', '2026-12-30']);
  // Corte escrito por error en el futuro: se avisa.
  u.publicado.publicadoEn = '2026-12-23T13:00:00.000Z';
  assert.ok(D.construir({ ...fuentes(u), hoy: '2026-12-23' }).alertas.some((a) => a.tipo === 'corte_adelantado' && a.nivel === 'alto'));
}
// Las fechas especiales publicadas valen también si el mes publicado es el anterior, como en la pantalla.
{
  const esp = [{ fecha: '2026-12-24', factor: 2 }, { fecha: '2026-12-31', factor: 2 }];
  const x = D.construir(fuentes(w, { published: { ...w.cierrePrevio, especiales: esp } }));
  casi(D.RUTAS.sucursal.fn(x, { buscar: 'capiata 1' }, {}).datos.proyeccion, S.avanceSucursales(res, w.objetivos, hasta, PESOS_MINORISTA, esp).get('CAPIATA 1').proyeccion, 'proyección con fechas especiales');
}
// Con objetivo y sin ventas recientes: sigue en los totales y avisa en alto.
{
  const sin = (l) => l.filter((x) => x.sucursal !== 'LOCAL 9');
  const f = fuentes(w); f.diarios = Object.fromEntries(Object.entries(w.diarios).map(([m, d]) => [m, { filas: sin(d.filas) }]));
  const x = D.construir(f), l = x.sucursales.find((s) => s.nombre === 'LOCAL 9');
  assert.equal(l.estado, 'activa');
  assert.ok(x.alertas.some((a) => a.tipo === 'sin_movimiento' && a.nivel === 'alto' && a.sucursal === 'LOCAL 9'));
}
// Totales: se dice qué sucursales incluyen y cuánto suman todas.
{
  const x = D.construir(fuentes(w, { cerradas: [{ sucursal: 'LOCAL 3', fecha: '2026-12-15' }] }));
  const y = D.RUTAS.sucursales.fn(x, { mes: '2026-11' }, {}).datos;
  assert.equal(y.estado_filtrado, 'activa');
  assert.equal(y.total_venta_todas - y.total_venta, mensual['2026-11']['LOCAL 3']);
}
// Un cierre parcial no sirve de mes anterior para las unidades, tampoco desde la comparativa publicada.
{
  const f = fuentes(w); f.cerrados.fuentes['2026-11'] = 'parcial';
  const x = D.RUTAS.empresa.fn(D.construir(f), { anio: '2026' }).datos;
  const dic = x.meses.find((m) => m.mes === '2026-12' && m.unidad === 'total');
  assert.equal(dic.variacion_mensual_pct, null);
  assert.equal(dic.variacion_anual_pct, x.actual.total_ventas.variacion_anual_pct, 'un solo número para la misma comparación');
  assert.equal(x.resumen.find((u) => u.unidad === 'total').acumulado_cerrado.incluye_mes_parcial, true);
}
// Buscar una que no existe no devuelve otra parecida.
{
  const sin = (o) => Object.fromEntries(Object.entries(o).filter(([n]) => n !== 'CAPIATA 1'));
  const f = fuentes(w); f.maestro = w.maestro.filter((m) => m.sucursal !== 'CAPIATA 1'); f.historia = Object.fromEntries(Object.entries(w.historia).map(([m, o]) => [m, sin(o)]));
  f.diarios = Object.fromEntries(Object.entries(w.diarios).map(([m, d]) => [m, { filas: d.filas.filter((x) => x.sucursal !== 'CAPIATA 1') }])); f.objetivos = {};
  const x = D.RUTAS.sucursal.fn(D.construir(f), { buscar: 'Capiatá 1' }, {});
  assert.deepEqual([x.estado, x.datos.candidatas.map((s) => s.sucursal)], [404, ['CAPIATA-RUTA 1']]);
}
assert.throws(() => ruta('alertas', { tipo: 'riesgo' }), /tipo de alerta/);
assert.throws(() => ruta('alertas', { nivel: 'constructor' }));
assert.throws(() => ruta('empresa', { anio: '2' }), /cuatro números/);
for (const a of c.alertas) assert.ok(D.TIPOS_ALERTA.includes(a.tipo), a.tipo);
// Todo lo que no es un cierre lo dice, también en las unidades y en el CSV.
{
  const a = ruta('resumen').empresa;
  for (const x of [a, ...a.unidades, a.baratote, a.total_ventas, a.total_con_ingresos_fijos]) assert.equal(x.tipo_venta, 'parcial');
  const f = fuentes(w, { published: w.cierrePrevio });
  assert.ok(D.RUTAS.resumen.fn(D.construir(f), {}, {}).tabla.every((x) => x.tipo_venta === 'cierre'));
  // Corte que no llegó a fin de mes, mirado al mes siguiente: parcial, no en curso.
  assert.equal(D.RUTAS.empresa.fn(D.construir({ ...fuentes(w), hoy: '2027-01-05' }), { mes: '2026-12', unidad: 'may' }, {}).datos.meses[0].estado_mes, 'parcial');
  assert.ok(ruta('sucursales', { estado: 'todas' }).sucursales.every((x) => x.estado && 'tipo_venta' in x));
}
// Cerrada a mitad del mes en curso: lo vendido, sin proyectar.
{
  const f = fuentes(w, { cerradas: [{ sucursal: 'LOCAL 3', fecha: '2026-12-10' }] });
  f.diarios = { ...w.diarios, '2026-12': { filas: w.diarios['2026-12'].filas.filter((x) => x.sucursal !== 'LOCAL 3' || x.fecha <= '2026-12-10') } };
  const x = D.RUTAS.sucursal.fn(D.construir(f), { buscar: 'local 3' }, {}).datos;
  assert.equal(x.venta, f.diarios['2026-12'].filas.filter((y) => y.sucursal === 'LOCAL 3').reduce((t, y) => t + y.monto, 0));
  assert.deepEqual([x.proyeccion, x.brecha, x.situacion, x.variacion_anual_pct, x.falta_para_objetivo], [null, null, null, null, null]);
}
// Con objetivo y sin vender en un mes cerrado: 0 en todos lados, y encabeza la caída.
{
  const f = fuentes(w); f.diarios = { ...w.diarios, '2026-11': { filas: w.diarios['2026-11'].filas.filter((x) => x.sucursal !== 'LOCAL 5') } };
  const x = D.construir(f);
  for (const q of [{ mes: '2026-11' }, { desde: '2026-11', hasta: '2026-11' }]) { const r = D.RUTAS.ranking.fn(x, { tipo: 'caida_interanual', ...q }).datos.ranking[0]; assert.deepEqual([r.sucursal, r.venta, r.variacion_anual_pct], ['LOCAL 5', 0, -100]); }
  const s = D.RUTAS.sucursal.fn(x, { buscar: 'local 5' }, {}).datos;
  assert.deepEqual([s.venta_mes_anterior, s.acumulado_anual.meses_sin_dato, s.historico_mensual.find((h) => h.mes === '2026-11').venta], [0, [], 0]);
}
// Parámetros que se pisan: error, nunca otro período.
for (const [r, q] of [['historico', { detalle: 'diario', desde: '2025-03', hasta: '2025-03' }], ['ranking', { mes: '2026-12', desde: '2026-01', hasta: '2026-02' }], ['empresa', { anio: '2025', desde: '2026-01', hasta: '2026-02' }]]) assert.throws(() => ruta(r, q), (e) => e.status === 400);
// Otro período no trae el mes de hoy; un año pasado tiene su acumulado; lo que no existe es null, no 0.
{
  const x = ruta('empresa', { anio: '2025', unidad: 'min' });
  assert.equal(x.actual, null);
  assert.deepEqual([x.resumen[0].acumulado_cerrado.meses, x.resumen[0].acumulado_cerrado.venta], [12, x.meses.reduce((t, m) => t + m.venta, 0)]);
  assert.ok(ruta('empresa', { anio: '2026' }).actual);
  const n = ruta('sucursales', { mes: '2030-01' });
  assert.deepEqual([n.total_venta, n.total_venta_todas, n.total_objetivo], [null, null, null]);
}
// CSV completo; JSON dentro de lo que acepta ChatGPT aun con los topes.
{
  const t = D.RUTAS.sucursal.fn(c, { buscar: 'capiata 1' }, {}), y = t.tabla.at(-1);
  assert.deepEqual([y.proyeccion, y.brecha, y.tipo_venta], [t.datos.proyeccion, t.datos.brecha, 'parcial']);
  const al = D.RUTAS.alertas.fn(c, { limite: '1' });
  assert.deepEqual([al.datos.mostradas, al.tabla.length], [1, al.datos.total]);
  assert.throws(() => ruta('empresa', { desde: '2024-01', hasta: '2026-12' }), /demasiados meses/);
  for (const [r, q] of [['historico', { limite: '300' }], ['ranking', { limite: '200' }], ['alertas', { limite: '300' }], ['empresa', { desde: '2025-01', hasta: '2026-12' }], ['empresa', { desde: '2024-01', hasta: '2026-12', unidad: 'min' }], ['sucursales', { estado: 'todas' }], ['filtros', {}]]) { const n = JSON.stringify(ruta(r, q)).length; assert.ok(n < 95e3, `${r} pesa ${n}`); }
}
// El esquema para ChatGPT es el que sale de las rutas actuales, y todo lo que ofrece se acepta.
{
  const { readFileSync } = await import('node:fs');
  const doc = JSON.parse(readFileSync(new URL('../docs/consulta-ejecutiva.openapi.json', import.meta.url), 'utf8'));
  for (const [p, { get: g }] of Object.entries(doc.paths)) {
    const r = p.split('/').at(-1);
    if (r === 'tickets' || !D.RUTAS[r]) continue; // las de pantallas: consulta-pantallas.test.mjs
    const fijo = r === 'sucursal' ? { buscar: 'capiata 1' } : {};
    for (const x of g.parameters) for (const val of [...(x.schema.enum || []), ...(x.schema.maximum ? [x.schema.maximum] : [])]) ruta(r, { ...fijo, [x.name]: String(val) });
  }
}
// Filtros y parámetros mal escritos: error, nunca el total.
assert.ok(ruta('sucursales', { ciudad: 'capiata' }).sucursales.every((s) => s.ciudad === 'CAPIATÁ'));
assert.throws(() => ruta('sucursales', { ciudad: 'ninguna' }), /No hay sucursales/);
assert.throws(() => ruta('sucursales', { cuidad: 'LUQUE' }), /no reconocido/);
assert.throws(() => ruta('ranking', { tipo: 'constructor' }), /tipo puede ser/);
assert.throws(() => ruta('sucursales', { mes: '2026-13' }), /AAAA-MM/);
assert.throws(() => ruta('sucursales', { unidad: 'fgl' }), /Minorista/);

// Reglas operativas: solo avisan.
{
  const dia = (corte, publicadoEn, extra = {}) => ({ ...normalizarReporte({ corte, obj: { may: 1e9, min: 1e9, fgl: 1e9, fbt: 1e9 }, real: { may: 5e8, min: 5e8, fgl: 5e8, fbt: 5e8 }, feriados: [], ...extra }), publicadoEn });
  const rg = D.normalizarReglas(null);
  assert.deepEqual(rg, { fgl: { desde: '07:00', hasta: '17:00' }, cierres: [] });
  // Martes 22/12 publicado el miércoles: todo coincide.
  assert.deepEqual(D.revisarDias(dia('2026-12-22', '2026-12-23T12:00:00Z'), [], rg).alertas, []);
  // Publicado el mismo martes a las 14:00 (17:00Z): Fineglass todavía atendía; a las 18:00 ya no.
  const temprano = D.revisarDias(dia('2026-12-22', '2026-12-22T17:00:00Z'), [], rg);
  assert.deepEqual([temprano.unidades.fgl.dias_operados_portal, temprano.unidades.fgl.dias_operados_reglas], [16, 15]);
  assert.equal(D.revisarDias(dia('2026-12-22', '2026-12-22T21:00:00Z'), [], rg).unidades.fgl.dias_operados_reglas, 16);
  // Feriado configurado solo para Fineglass.
  const fer = D.revisarDias(dia('2026-12-22', '2026-12-23T12:00:00Z'), [], D.normalizarReglas({ cierres: [{ fecha: '2026-12-08', unidades: ['fgl'], motivo: 'Virgen' }] }));
  assert.deepEqual([fer.unidades.fgl.dias_operados_reglas, fer.unidades.fgl.dias_mes_reglas, fer.unidades.may.dias_operados_reglas], [15, 22, 22]);
  assert.equal(fer.alertas.length, 1);
  // Venta que no cambia desde el corte anterior: ese día no cuenta como incorporado (Fineboats no avisa: es referencial).
  // Minorista a día cerrado y el resto cargado hoy mismo: es a propósito, sin aviso.
  const cerrado = D.revisarDias(dia('2026-12-23', '2026-12-23T16:00:00Z', { corteMin: '2026-12-22', feriados: undefined }), [], rg);
  assert.deepEqual(['may', 'min', 'fgl'].map((u) => [cerrado.unidades[u].dias_operados_portal, cerrado.unidades[u].dias_operados_reglas]), [[23, 23], [22, 22], [15, 15]]);
  assert.ok(!cerrado.alertas.some((a) => a.tipo === 'dias_incoherentes'));
  // Los feriados de Fineglass del reporte cuentan igual en el portal y en las reglas: sin aviso.
  const conF = D.revisarDias(dia('2026-12-23', '2026-12-24T12:00:00Z', { feriados: undefined }), [], rg);
  assert.deepEqual([conF.unidades.fgl.dias_operados_portal, conF.unidades.fgl.dias_mes_portal, conF.unidades.fgl.dias_operados_reglas, conF.unidades.fgl.dias_mes_reglas], [15, 20, 15, 20]);
  assert.ok(!conF.alertas.some((a) => a.unidad === 'fgl' && a.tipo === 'dias_incoherentes'));
  const quieta = D.revisarDias(dia('2026-12-22', '2026-12-23T12:00:00Z'), [{ corte: '2026-12-21', real: { may: 5e8, min: 4e8, fgl: 4e8, fbt: 5e8 } }], rg);
  assert.equal(quieta.unidades.may.ventas_incorporadas_hasta, '2026-12-21');
  assert.deepEqual(quieta.alertas.map((a) => a.unidad), ['may']);
  // Días a mano que no coinciden: se avisa y la proyección oficial sigue siendo la del portal.
  const manual = dia('2026-12-22', '2026-12-23T12:00:00Z', { dias: { modo: 'manual', may: { mes: 31, curso: 10 }, min: { mes: 31, curso: 22 }, fgl: { mes: 23, curso: 16 }, fbt: { mes: 31, curso: 22 } } });
  const antes = JSON.stringify(manual);
  assert.match(D.revisarDias(manual, [], rg).alertas[0].detalle, /cargados a mano/);
  assert.equal(JSON.stringify(manual), antes);
}
// Listas largas por partes en JSON; compactas para el asistente.
{
  const a = ruta('historico', { limite: '200' }), b = ruta('historico', { limite: '200', desde_fila: String(a.siguiente_fila) });
  assert.deepEqual([a.filas.length, a.siguiente_fila], [200, 201]);
  assert.notDeepEqual(a.filas[0], b.filas[0]);
  assert.equal(D.RUTAS.historico.fn(c, {}, {}).tabla.length, a.cantidad);
  assert.equal(ruta('historico', { buscar: 'capiata 1' }).siguiente_fila, null);
  for (const [r, q] of [['sucursales', {}], ['historico', {}], ['resumen', {}], ['empresa', {}], ['alertas', {}], ['sucursal', { buscar: 'capiata 1' }], ['ranking', { limite: '50' }]]) assert.ok(JSON.stringify(ruta(r, q)).length < 90e3, `${r} pesa demasiado`);
}
// Cambio de mes y de año: el 1 y el 2 de enero todavía no hay ventas del mes nuevo.
for (const hoy of ['2027-01-01', '2027-01-02', '2027-03-01', '2028-02-29']) {
  const f = fuentes(w); f.hoy = hoy;
  f.cerrados.meses['2026-12'] = w.publicado.real; f.cerrados.fuentes['2026-12'] = 'parcial';
  const x = D.construir(f);
  assert.equal(x.mes_sucursales, '2026-12');
  assert.equal(x.meses['2026-12'].estado, 'parcial');
  for (const r of ['resumen', 'sucursales', 'ranking', 'empresa', 'alertas', 'filtros']) D.RUTAS[r].fn(x, {}, {});
}
// Portal vacío: responde sin romperse.
{
  const x = D.construir({ hoy: '2026-12-23' });
  for (const r of ['resumen', 'alertas', 'filtros', 'historico']) assert.ok(D.RUTAS[r].fn(x, {}, {}).datos);
  assert.throws(() => D.RUTAS.sucursales.fn(x, {}, {}), /Todavía no hay/);
}
// CSV: coma decimal, sin fórmulas.
assert.equal(D.aCsv([{ a: '=1+1', b: 1.5, c: -3, d: 'x;y' }]), '\ufeffa;b;c;d\r\n\'=1+1;1,5;-3;"x;y"');

// ---------- Análisis y exportación, contra cuentas hechas aparte ----------
{
  const suma = (n, a, l = Array.from({ length: 11 }, (_, i) => i + 1)) => l.reduce((t, i) => t + (mensual[`${a}-${String(i).padStart(2, '0')}`][n] || 0), 0);
  const comparables = NOMBRES.filter((n) => !['BARRIO OBRERO', 'NUEVA APERTURA'].includes(n));
  const dif = comparables.map((n) => [n, suma(n, 2026) - suma(n, 2025)]).sort((a, b) => a[1] - b[1]);
  const caidas = dif.filter((x) => x[1] < 0), perdida = -caidas.reduce((t, x) => t + x[1], 0);
  let acum = 0, n80 = 0;
  for (const [, d] of caidas) { if (acum >= perdida * 0.8) break; acum -= d; n80++; }
  const p = { desde: '2026-01', hasta: '2026-11' };
  const a = ruta('analisis', p);
  // 1 a 3: las que más caen, cuánto es y cuáles explican el 80%.
  assert.deepEqual([a.perdida.total, a.perdida.sucursales_en_caida, a.perdida.sucursales_que_explican_80], [perdida, caidas.length, n80]);
  assert.deepEqual(a.perdida.detalle.map((x) => x.sucursal), caidas.slice(0, n80).map((x) => x[0]));
  assert.ok(a.perdida.detalle.at(-1).acumulado_pct >= 80);
  const r = D.RUTAS.ranking.fn(c, { tipo: 'caida_monto', limite: '20', ...p }, {});
  assert.deepEqual(r.datos.ranking.map((x) => [x.sucursal, x.diferencia_anual]), caidas.slice(0, 20));
  assert.equal(r.tabla.length, caidas.length, 'el CSV del ranking va completo');
  // Mismas sucursales: la apertura y la cerrada van aparte, y los grupos suman el total.
  const g = Object.fromEntries(a.mismas_sucursales.grupos.map((x) => [x.grupo, x]));
  assert.deepEqual([g.mismas_sucursales.sucursales, g.aperturas.sucursales, g.mismas_sucursales.diferencia], [comparables.length, 1, dif.reduce((t, x) => t + x[1], 0)]);
  assert.equal(a.mismas_sucursales.grupos.reduce((t, x) => t + x.diferencia, 0), a.mismas_sucursales.total.diferencia);
  // 6 y 7: rachas, contadas a mano.
  const val = (n, m) => mensual[m]?.[n] ?? null;
  const cuenta = (n, base, signo) => { let k = 0; for (let m = '2026-11'; val(n, m) !== null && val(n, base(m)) !== null && signo * (val(n, m) - val(n, base(m))) > 0 && !(n === 'NUEVA APERTURA' && base(m) === '2026-09'); m = mas(m, -1)) k++; return k; };
  const activas = NOMBRES.filter((n) => n !== 'BARRIO OBRERO');
  assert.deepEqual(a.tres_meses_en_caida.map((x) => x.sucursal).sort(), activas.filter((n) => cuenta(n, (m) => mas(m, -1), -1) >= 3).sort());
  assert.deepEqual(a.en_recuperacion.map((x) => x.sucursal).sort(), activas.filter((n) => { const k = cuenta(n, (m) => mas(m, -12), 1); return k >= 2 && val(n, mas(`2026-11`, -k - 12)) !== null; }).sort());
  // Pedido solo por el mes en curso: se compara hasta el último cierre y lo dice.
  const enCurso = ruta('analisis', { mes: '2026-12' });
  assert.deepEqual([enCurso.periodo.hasta, enCurso.perdida.total], ['2026-11', perdida]);
  assert.match(enCurso.aviso, /2026-11/);

  // Exportación: cada tabla sale de la misma versión y coincide con las consultas.
  const X = await imp('netlify/lib/consulta-exportar.mjs');
  const diarios = Object.fromEntries(Object.entries(w.diarios).map(([m, x]) => [m, x.filas]));
  const gc = { c, version: 'v1', generado: '2026-12-23T12:00:00.000Z' };
  const comp = X.armar(gc, { modo: 'completo', diarios });
  const t = (id) => comp.tablas.find((x) => x.id === id).filas;
  const dato = (k) => t('resumen_ejecutivo').find((x) => x.indicador.startsWith(k)).valor;
  const calc = calcularReporte(w.publicado);
  assert.deepEqual([dato('Objetivo general'), dato('Ingresos acumulados'), dato('Ventas acumuladas')], [19500e6, 11700e6 + 150e6, 11700e6], 'los ingresos fijos no se cuentan como ventas');
  casi(dato('Proyección general'), calc.total.proyeccion, 'proyección general'); casi(dato('Venta diaria necesaria'), calc.total.necesarioDia, '8: venta diaria para el objetivo');
  assert.ok(dato('Cierre anual estimado') > 0, '9: cierre anual');
  // 4 y 5: supervisor que más cae y ciudades que crecen.
  const grupo = (k) => { const o = new Map(); for (const [n, d] of dif) { const m = w.maestro.find((x) => x.sucursal === n); const clave = k === 'ciudad' ? m.zona : m.supervisor; o.set(clave, (o.get(clave) || 0) + d); } return o; };
  assert.equal(t('supervisores')[0].supervisor, [...grupo('supervisor')].sort((x, y) => x[1] - y[1])[0][0]);
  for (const x of t('ciudades')) assert.equal(x.acumulado_diferencia, grupo('ciudad').get(x.ciudad));
  // 11: tres años por unidad. Totales de control: la suma de las filas es la venta del mes, sin CENTRAL.
  assert.ok(new Set(t('unidades_historico_mensual').map((x) => x.mes.slice(0, 4))).size >= 3);
  const nov = t('ventas_mensuales').filter((x) => x.mes === '2026-11').reduce((s, x) => s + x.venta, 0);
  assert.equal(nov, activas.reduce((s, n) => s + mensual['2026-11'][n], 0));
  assert.equal(t('ventas_diarias').filter((x) => x.fecha.startsWith('2026-11')).reduce((s, x) => s + x.venta, 0), nov, 'los días suman el mes');
  const suc = t('sucursales'), cap = suc.find((x) => x.sucursal === 'CAPIATA 1'), capDias = w.diarios['2026-12'].filas.filter((x) => x.sucursal === 'CAPIATA 1' && x.fecha <= hasta);
  assert.equal(suc.length, NOMBRES.length);
  assert.deepEqual([cap.venta_dia, cap.mejor_dia_venta, cap.dias_con_venta], [capDias.at(-1).monto, Math.max(...capDias.map((x) => x.monto)), capDias.length]);
  casi(suc.reduce((s, x) => s + (x.participacion_pct || 0), 0), 100, 'participación');
  assert.equal(cap.venta_diaria_necesaria, Math.round((cap.objetivo - cap.venta) / (31 - Number(hasta.slice(8)))));
  const bo = suc.find((x) => x.sucursal === 'BARRIO OBRERO');
  assert.ok(!t('rankings').some((x) => x.sucursal === 'BARRIO OBRERO') && t('ventas_mensuales').some((x) => x.sucursal_id === bo.sucursal_id), 'una cerrada no entra en rankings y conserva su historial');
  assert.ok(t('calidad_datos').some((x) => x.control === 'Rentabilidad y costos' && x.estado === 'no disponible'), '12: no se supone rentabilidad');
  // Las causas de la diferencia entre el Dashboard y Sucursales suman la diferencia.
  casi(c.conciliacion.causas.reduce((s, x) => s + x.puntos, 0) * 100, c.conciliacion.diferencia_puntos * 100, 'conciliación');
  assert.equal(c.conciliacion.dashboard.proyeccion_pct, pct(calc.unidades.min.proyeccionPct));
  assert.deepEqual([comp.metadata.generado, comp.metadata.publicado_en], ['2026-12-23T09:00:00-03:00', '2026-12-23T09:00:00-03:00'], 'hora de Asunción');
  // JSON: todas las tablas y sus columnas; si no entra, el índice dice dónde está el resto.
  const j = JSON.parse(X.aJson(comp));
  for (const id of ['metadata', 'resumen_ejecutivo', 'unidades_negocio', 'sucursales', 'ventas_mensuales', 'ventas_diarias', 'comparativos_interanuales', 'objetivos', 'proyecciones', 'supervisores', 'ciudades', 'rankings', 'alertas', 'calidad_datos', 'diccionario_indicadores']) assert.ok(j[id], id);
  for (const x of j.metadata.indice) if (x.incluida) assert.equal(j[x.tabla].filas.length, x.registros);
  const muchos = Object.fromEntries(Array.from({ length: 24 }, (_, i) => mas('2026-12', -i)).map((m) => [m, diarios['2026-11'].filter((x) => +x.fecha.slice(8) <= dias(m)).map((x) => ({ ...x, fecha: `${m}${x.fecha.slice(7)}` }))]));
  const grande = X.aJson(X.armar({ ...gc, c: { ...c, dia_semana: Object.fromEntries(Object.keys(muchos).map((m) => [m, c.dia_semana['2026-11']])), meses: c.meses } }, { modo: 'completo', diarios: muchos }));
  assert.ok(Buffer.byteLength(grande) < 5.5e6, `${Buffer.byteLength(grande)} bytes`);
  const ind = JSON.parse(grande).metadata.indice.filter((x) => !x.incluida);
  assert.ok(ind.length && ind.every((x) => x.ruta.includes('detalle=diario')), 'el índice dice dónde está lo que no entró');
  // Excel y ZIP: archivos válidos; el texto que parece fórmula queda como texto.
  assert.equal(X.aExcel(comp).readUInt32LE(0), 0x04034b50); assert.equal(X.aZip(comp).readUInt32LE(0), 0x04034b50);
  assert.ok(!/<script/i.test(X.aHtml(comp)) && X.aHtml(comp).includes('<th scope="col">'));
  // ---- Meses incompletos: nunca se resta un período corto contra uno largo ----
  const T2 = (g2) => (id) => X.armar({ ...gc, c: g2 }, {}).tablas.find((x) => x.id === id).filas;
  {
    // A una sucursal le falta marzo: no se compara. Una que abrió en el primer mes del año base es apertura.
    const h = structuredClone(w.historia); delete h['2026-03']['LOCAL 1'];
    for (const m of Object.keys(h)) if (m < '2025-01') delete h[m]['LOCAL 2'];
    const t2 = T2(D.construir(fuentes(w, { historia: h })))('comparativos_interanuales');
    assert.deepEqual([t2.find((x) => x.sucursal === 'LOCAL 1').grupo, t2.find((x) => x.sucursal === 'LOCAL 1').diferencia, t2.find((x) => x.sucursal === 'LOCAL 2').grupo], ['datos_incompletos', null, 'aperturas']);
  }
  {
    // En enero, con noviembre cargado a medias y diciembre cerrado: noviembre se saca de los dos años y se avisa.
    const z = mundo('2027-01-15');
    const nov27 = { filas: w.diarios['2026-11'].filas.filter((x) => x.fecha <= '2026-11-20') }, hist = structuredClone(z.historia); delete hist['2026-11'];
    const c2 = D.construir(fuentes(z, { historia: hist, diarios: { ...z.diarios, '2026-11': nov27 } }));
    const a2 = D.RUTAS.analisis.fn(c2, {}, {}).datos;
    assert.equal(a2.meses_comparados, 11); assert.match(a2.aviso, /2026-11/);
    assert.ok(a2.perdida.sucursales_en_caida > 0 && a2.mismas_sucursales.grupos[0].sucursales >= 149);
    assert.ok(T2(c2)('unidades_contribucion').length === 6, 'en enero se muestra el año que cerró');
  }
  {
    // Sin ningún año anterior: sin dato, no "cero pérdida".
    const h = Object.fromEntries(Object.entries(w.historia).filter(([m]) => m >= '2026-01'));
    const x = D.RUTAS.analisis.fn(D.construir(fuentes(w, { historia: h })), {}, {}).datos;
    assert.deepEqual([x.perdida.total, x.perdida.sucursales_que_explican_80], [null, null]);
  }
  {
    // Un cierre parcial de las unidades, o una unidad sin cargar, no se cuenta como caída; las partes suman el total.
    const f1 = fuentes(w); f1.cerrados = structuredClone(f1.cerrados); delete f1.cerrados.meses['2026-03'].may; f1.cerrados.fuentes['2026-11'] = 'parcial';
    const u = T2(D.construir(f1))('unidades_contribucion'), de = (id) => u.find((x) => x.unidad === id);
    assert.deepEqual([de('total').meses_comparados, de('total').meses_excluidos], [9, '2026-03']);
    casi(de('min').diferencia + de('may').diferencia + de('fgl').diferencia + de('fbt').diferencia, de('total').diferencia, 'contribución');
  }
  {
    // Sucursales cargadas hasta antes del corte: con lo publicado a esa fecha, la venta coincide y la causa es la fecha.
    const filas = w.diarios['2026-12'].filas.filter((x) => x.fecha <= '2026-12-19'), hastaEl = (d) => S.resumirMes(w.diarios['2026-12'].filas.filter((x) => x.fecha <= d)).total;
    const pub = (d) => ({ ...w.publicado, corte: d, real: { ...w.publicado.real, min: hastaEl(d) } });
    const con = D.construir(fuentes(w, { published: pub('2026-12-22'), histories: { '2026-12': [pub('2026-12-19'), pub('2026-12-22')] }, diarios: { ...w.diarios, '2026-12': { filas } } })).conciliacion;
    assert.equal(con.causas.find((x) => /^Venta/.test(x.causa)).puntos, 0);
    casi(con.causas.reduce((s, x) => s + x.puntos, 0) * 100, con.diferencia_puntos * 100, 'conciliación');
    const sin = D.construir(fuentes(w, { published: pub('2026-12-22'), histories: {}, diarios: { ...w.diarios, '2026-12': { filas } } })).conciliacion;
    assert.equal(sin.causas.length, 2); assert.match(sin.causas[1].causa, /Puede incluir/);
  }
  assert.deepEqual(ruta('analisis', { ciudad: 'LUQUE' }).dia_de_la_semana, [], 'el día de la semana es del total');
  // Sin nada cargado también exporta.
  const vacio = X.armar({ c: D.construir({ hoy: '2026-12-23' }), version: 'v0', generado: gc.generado }, {});
  assert.ok(X.aJson(vacio) && X.aHtml(vacio) && X.aExcel(vacio).length);
}

// ---------- API: permisos, claves, actualización ----------
const mem = globalThis.__blobsPrueba;
const v = mundo(hoyAsuncion());
await setJSON('sucursales/index', [v.previo, v.mes]);
for (const m of [v.previo, v.mes]) { await setJSON(`sucursales/${m}`, { mes: m, ...v.diarios[m], por: 'Persona Privada' }); await setJSON(`sucursales-objetivos/${m}`, { mes: m, filas: v.objetivos }); }
await setJSON('suc-historia', v.historia);
await setJSON('sucursales-maestro', { filas: v.maestro });
await setJSON('sucursales-cerradas', { filas: [{ sucursal: 'BARRIO OBRERO', fecha: `${v.previo}-01`, por: 'Persona Privada' }] });
await setJSON('historia-mensual', v.planilla);
await setJSON('published', v.publicado);
await setJSON(`history/${v.mes}`, [v.publicado]);
await setJSON(`cierre/${v.previo}`, v.cierrePrevio);
const T = (area, estado, prioridad, extra = {}) => ({ id: 'x', sucursal: 'LOCAL 1', area, estado, prioridad, titulo: 'Vacaciones de Persona Privada', descripcion: 'texto privado', reporta: 'Persona Privada', contacto: '0981000000', creado: new Date().toISOString(), historial: [], ...extra });
await setJSON('tickets/LOCAL%201', { tickets: [T('rrhh', 'abierto', 'media'), T('informatica', 'abierto', 'urgente'), T('informatica', 'resuelto', 'baja', { cerrado: new Date().toISOString() })] });
const usuario = async (ci, rol) => { const { hash, salt } = await hashPin('1111'); return { ci, nombre: `U ${rol}`, rol, activo: true, pinHash: hash, pinSalt: salt }; };
await setJSON('users', await Promise.all([['100', 'admin'], ['200', 'comercial'], ['300', 'moderador'], ['400', 'lectura']].map((x) => usuario(...x))));

const fn = async (p) => (await imp(`netlify/functions/${p}.mjs`)).default;
const consulta = await fn('consulta'), claves = await fn('consulta-claves'), publicar = await fn('publish'), sucursales = await fn('sucursales'), sucConfig = await fn('sucursales-config');
const pedir = async (f, metodo, path, { ci, clave, body, ctx = {} } = {}) => {
  const headers = {};
  if (ci) headers.cookie = cookieDe(ci);
  if (clave !== undefined) headers.authorization = `Bearer ${clave}`;
  const m = /^\/api\/consulta\/([^?]+)/.exec(path);
  const r = await f(new Request(`http://localhost${path}`, { method: metodo, headers, body: body ? JSON.stringify(body) : undefined }), { params: m ? { recurso: m[1] } : {}, ...ctx });
  const texto = await r.text();
  let data = null; try { data = JSON.parse(texto); } catch { /* csv */ }
  return { status: r.status, data, texto, headers: r.headers };
};
const get = (path, o) => pedir(consulta, 'GET', path, o);

// Permisos.
assert.equal((await get('/api/consulta/resumen')).status, 401);
for (const [ci, est] of [['100', 200], ['400', 200], ['200', 403], ['300', 403]]) for (const r of ['resumen', 'tickets', 'filtros', 'analisis', 'exportar', 'exportar?formato=xlsx', 'ver']) assert.equal((await get(`/api/consulta/${r}`, { ci })).status, est, `${ci} ${r}`);
for (const m of ['POST', 'PUT', 'DELETE', 'PATCH']) assert.equal((await pedir(consulta, m, '/api/consulta/resumen', { ci: '400', body: m === 'DELETE' ? undefined : {} })).status, 405);
assert.equal((await pedir(consulta, 'PUT', '/api/consulta/reglas', { ci: '400', body: {} })).status, 403);

// La página sin sesión no muestra datos; el registro es solo del administrador.
{
  const r = await get('/api/consulta/ver');
  assert.equal(r.status, 401); assert.ok(!r.texto.includes('<table'));
  assert.match((await get('/api/consulta/ver', { ci: '400' })).headers.get('content-security-policy'), /default-src 'none'/);
  for (const ci of ['200', '300', '400']) assert.equal((await get('/api/consulta/registro', { ci })).status, 403);
  const { registro } = (await get('/api/consulta/registro', { ci: '100' })).data;
  assert.ok(registro.some((x) => x.accion === 'exportación' && x.detalle === 'resumen, json' && x.quien === 'U lectura'));
  assert.equal(registro.filter((x) => x.detalle === 'resumen' && x.quien === 'U lectura').length, 1, 'una consulta repetida se anota una vez por hora');
  for (const p of ['exportar?modo=x', 'exportar?formato=pdf', 'exportar?clave=1', 'ver?mes=2020-01', 'ver?modo=__proto__']) assert.ok([400, 404].includes((await get(`/api/consulta/${p}`, { ci: '400' })).status), p);
}

// El registro no se llena repitiendo pedidos, y lo vencido se borra solo (y nada más que eso).
{
  const { limpiarRegistro } = await imp('netlify/lib/registro.mjs');
  const claves_ = () => [...mem.keys()].filter((k) => k.startsWith('consulta-registro/'));
  await get('/api/consulta/exportar', { ci: '400' }); const n = claves_().length;
  for (let i = 0; i < 5; i++) await get('/api/consulta/exportar', { ci: '400' });
  assert.ok(claves_().length <= n + 1);
  for (let i = 0; i < 120; i++) await setJSON(`consulta-registro/2020-01-01/0000-${i}`, { fecha: '2020-01-01T00:00:00.000Z' });
  const resto = mem.size - 120;
  assert.equal(await limpiarRegistro(), 120); assert.equal(mem.size, resto);
}
// Claves: solo admin las maneja; se ven una vez; se guarda solo el hash.
for (const ci of ['200', '300', '400']) for (const m of ['GET', 'POST']) assert.equal((await pedir(claves, m, '/api/consulta-claves', { ci, body: m === 'POST' ? { accion: 'crear', nombre: 'Otra' } : undefined })).status, 403);
const alta = await pedir(claves, 'POST', '/api/consulta-claves', { ci: '100', body: { accion: 'crear', nombre: 'Asistente Directorio' } });
const clave = alta.data.token, id = alta.data.credencial.id;
assert.match(clave, /^fza_[a-f0-9]{16}_[\w-]{43}$/);
assert.ok(![...mem.values()].some((x) => x.includes(clave.split('_').slice(2).join('_'))), 'el secreto no se guarda');
const lista = await pedir(claves, 'GET', '/api/consulta-claves', { ci: '100' });
assert.ok(!lista.texto.includes('hash') && !lista.texto.includes(clave));
assert.equal(Math.round((Date.parse(lista.data.claves[0].vence) - Date.now()) / 864e5), 90);
assert.equal((await pedir(claves, 'POST', '/api/consulta-claves', { ci: '100', body: { accion: 'crear', nombre: 'Eterna', dias: 9999 } })).status, 400);

// La clave consulta, no escribe y no abre nada más.
assert.equal((await get('/api/consulta/sucursal?buscar=capiata%201', { clave })).status, 200);
assert.equal((await pedir(consulta, 'PUT', '/api/consulta/reglas', { clave, body: {} })).status, 401);
assert.equal((await get('/api/consulta/exportar', { clave })).status, 200);
assert.equal((await get('/api/consulta/registro', { clave })).status, 401);
assert.ok(![...mem].some(([k, x]) => k.startsWith('consulta-registro/') && x.includes('fza_')), 'la clave no queda en el registro');
assert.equal((await pedir(claves, 'GET', '/api/consulta-claves', { clave })).status, 401);
for (const p of ['dashboard', 'sucursales', 'anual', 'cierre', 'users', 'me']) assert.equal((await pedir(await fn(p), 'GET', `/api/${p}`, { clave })).status, 401, p);
assert.equal((await pedir(await fn('tickets'), 'GET', '/api/tickets/lista', { clave, ctx: { params: { accion: 'lista' } } })).status, 401);
// Mala, vacía o en la dirección: no entra, aunque haya una sesión válida al lado.
for (const mala of ['', 'x', clave.slice(0, -1) + (clave.endsWith('A') ? 'B' : 'A'), clave.replace(id, '0'.repeat(16)), cookieDe('100').split('=')[1]]) assert.equal((await get('/api/consulta/resumen', { clave: mala, ci: '100' })).status, 401);
assert.equal((await get(`/api/consulta/resumen?token=${clave}`)).status, 401);
// Renovar: conviven 24 h. Revocar: en el acto. Vencida: no entra.
const nueva = await pedir(claves, 'POST', '/api/consulta-claves', { ci: '100', body: { accion: 'renovar', id } });
for (const k of [clave, nueva.data.token]) assert.equal((await get('/api/consulta/resumen', { clave: k })).status, 200);
assert.ok(Date.parse((await getJSON(`consulta-cred/${id}`)).vence) - Date.now() <= 24 * 3600e3);
await pedir(claves, 'POST', '/api/consulta-claves', { ci: '100', body: { accion: 'revocar', id } });
assert.equal((await get('/api/consulta/resumen', { clave })).status, 401);
const id2 = nueva.data.credencial.id;
await setJSON(`consulta-cred/${id2}`, { ...(await getJSON(`consulta-cred/${id2}`)), vence: new Date(Date.now() - 1000).toISOString() });
assert.equal((await get('/api/consulta/resumen', { clave: nueva.data.token })).status, 401);

// Revocar mientras se renueva: gana la revocación, y la clave nueva tampoco queda.
{
  const { data: { token, credencial } } = await pedir(claves, 'POST', '/api/consulta-claves', { ci: '100', body: { accion: 'crear', nombre: 'Carrera' } });
  globalThis.__demoraBlobs = 100; // la revocación se guarda entre la lectura y el final de la renovación
  const renovando = pedir(claves, 'POST', '/api/consulta-claves', { ci: '100', body: { accion: 'renovar', id: credencial.id } });
  await new Promise((r) => setTimeout(r, 60));
  assert.equal((await pedir(claves, 'POST', '/api/consulta-claves', { ci: '100', body: { accion: 'revocar', id: credencial.id } })).status, 200);
  const r = await renovando;
  globalThis.__demoraBlobs = 0;
  assert.equal((await get('/api/consulta/resumen', { clave: token })).status, 401);
  if (r.data.token) assert.fail('la renovación siguió después de revocar');
  assert.equal(r.status, 409);
}
// El motivo de un feriado (texto libre) lo ve solo el administrador.
{
  await pedir(consulta, 'PUT', '/api/consulta/reglas', { ci: '100', body: { cierres: [{ fecha: '2026-12-08', unidades: ['fgl'], motivo: 'Licencia Privada' }] } });
  assert.match((await get('/api/consulta/filtros', { ci: '100' })).texto, /Licencia Privada/);
  assert.doesNotMatch((await get('/api/consulta/filtros', { ci: '400' })).texto, /Licencia/);
}
// Si algo impide rehacer el consolidado, responde con el último y lo avisa.
{
  await get('/api/consulta/resumen', { ci: '400' });
  const buena = await getJSON('suc-historia'), callar = console.error; console.error = () => {};
  await setJSON('suc-historia', { ...buena, '2025-01': null });
  const r = await get('/api/consulta/resumen', { ci: '400' });
  console.error = callar;
  assert.equal(r.status, 200);
  await setJSON('suc-historia', buena);
  assert.equal((await get('/api/consulta/resumen', { ci: '400' })).data.desactualizado, undefined);
}
// Una clave ya renovada no se renueva otra vez, y un pedido de otro subdominio no toca nada.
{
  const pedirClave = (body) => pedir(claves, 'POST', '/api/consulta-claves', { ci: '100', body });
  const { data } = await pedirClave({ accion: 'crear', nombre: 'Doble' });
  assert.equal((await pedirClave({ accion: 'renovar', id: data.credencial.id })).status, 200);
  assert.equal((await pedirClave({ accion: 'renovar', id: data.credencial.id })).status, 409);
  const ajeno = { method: 'POST', headers: { cookie: cookieDe('100'), 'sec-fetch-site': 'same-site' }, body: JSON.stringify({ accion: 'crear', nombre: 'Ajena' }) };
  assert.equal((await claves(new Request('http://localhost/api/consulta-claves', ajeno), {})).status, 403);
}
// Reglas: lo que no se manda queda; lo inválido es un error.
{
  const put = (body) => pedir(consulta, 'PUT', '/api/consulta/reglas', { ci: '100', body });
  await put({ cierres: [{ fecha: '2026-12-08', unidades: ['fgl'] }] });
  assert.deepEqual([(await put({ fgl: { desde: '08:00', hasta: '16:00' } })).data.reglas.cierres.length], [1]);
  for (const b of [{ fgl: { desde: '18:00', hasta: '08:00' } }, { cierres: [{ fecha: 'x', unidades: ['fgl'] }] }, { cierres: [{ fecha: '2026-12-08', unidades: ['zzz'] }] }]) assert.equal((await put(b)).status, 400);
  await put({ fgl: { desde: '07:00', hasta: '17:00' }, cierres: [] });
}
// Nada personal en ninguna respuesta (ni JSON ni CSV).
for (const p of ['resumen', 'sucursal?buscar=capiata%201', 'sucursales', 'ranking', 'empresa', 'historico', 'historico?detalle=diario', 'alertas', 'tickets', 'filtros']) {
  for (const f of ['', 'csv']) {
    const r = await get(`/api/consulta/${p}${f ? `${p.includes('?') ? '&' : '?'}formato=csv` : ''}`, { ci: '400' });
    assert.equal(r.status, 200, `${p} ${f}`);
    assert.ok(!/Privad|privad|0981000000|Vacaciones|"_|pinHash/.test(r.texto), `${p} ${f}`);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    if (f) assert.match(r.headers.get('content-type'), /csv/);
  }
}
for (const p of ['exportar?modo=completo', 'ver?modo=completo', 'ver', 'analisis']) assert.ok(!/Privad|privad|"_|pinHash/.test((await get(`/api/consulta/${p}`, { ci: '400' })).texto), p);
// Si se carga algo mientras se arma, el archivo sale entero de la versión nueva, nunca mezclado.
{
  globalThis.__demoraBlobs = 40;
  const saliendo = get('/api/consulta/exportar?modo=completo', { ci: '400' });
  await new Promise((r) => setTimeout(r, 130));
  await setJSON(`sucursales/${v.mes}`, { mes: v.mes, filas: v.diarios[v.mes].filas.map((x) => ({ ...x, monto: x.monto * 2 })) });
  const j = (await saliendo).data;
  globalThis.__demoraBlobs = 0;
  const col = (t, k) => t.filas.map((x) => x[t.columnas.indexOf(k)]);
  const corte = j.metadata.corte_sucursales;
  const diario = j.ventas_diarias.filas.filter((x) => x[0].startsWith(v.mes) && x[0] <= corte).reduce((s, x) => s + x[2], 0);
  assert.equal(diario, col(j.sucursales, 'venta').reduce((s, x) => s + (x || 0), 0), 'los días y las sucursales son de la misma versión');
  await setJSON(`sucursales/${v.mes}`, { mes: v.mes, ...v.diarios[v.mes], por: 'Persona Privada' });
}
// Tickets por departamento.
{
  const t = (await get('/api/consulta/tickets', { ci: '400' })).data.datos;
  const inf = t.departamentos.find((d) => d.departamento === 'Informática');
  assert.deepEqual([t.abiertos, inf.abiertos, inf.por_estado.resuelto, inf.abiertos_por_urgencia.urgente], [2, 1, 1, 1]);
}

// Publicar y cargar actualizan la consulta solas, y la versión cambia.
{
  const ver = async () => (await get('/api/consulta/resumen', { ci: '400' })).data;
  const a = await ver();
  assert.equal((await ver()).version, a.version, 'sin cambios, la misma versión');
  await setJSON('draft', { ...v.publicado, real: { ...v.publicado.real, may: 8888e6 } });
  assert.equal((await ver()).version, a.version, 'un borrador sin publicar no se ve');
  let segundoPlano = null;
  assert.equal((await pedir(publicar, 'POST', '/api/publish', { ci: '100', body: {}, ctx: { waitUntil: (p) => { segundoPlano = p; } } })).status, 200);
  assert.ok(segundoPlano, 'se adelanta en segundo plano'); await segundoPlano;
  const b = await ver();
  assert.notEqual(b.version, a.version);
  assert.equal(b.datos.empresa.unidades.find((u) => u.unidad === 'may').venta, 8888e6);
  const venta = async () => (await get('/api/consulta/sucursal?buscar=local%201', { ci: '400' })).data.datos;
  const antes = await venta();
  assert.equal((await pedir(sucursales, 'POST', '/api/sucursales', { ci: '100', body: { filas: [{ sucursal: 'LOCAL 1', fecha: `${v.mes}-01`, monto: 77e6 }] } })).status, 200);
  assert.notEqual((await venta()).ventas_diarias[0].venta, antes.ventas_diarias[0].venta);
  await pedir(sucConfig, 'POST', '/api/sucursales-config', { ci: '100', body: { tipo: 'cerrada', sucursal: 'LOCAL 2', fecha: v.hoy } });
  assert.equal((await get('/api/consulta/sucursal?buscar=local%202', { ci: '400' })).data.datos.estado, 'cerrada');
  // Consultar no cambia ninguna fuente.
  const foto = () => JSON.stringify([...mem].filter(([k]) => !k.startsWith('consulta-')));
  const f0 = foto(); await setJSON('consulta-sello', { rev: 'otro' }); await get('/api/consulta/ranking', { ci: '400' }); assert.equal(foto(), f0);
}

// ---------- Tiempo: cada lectura de Blobs con 80 ms de demora, 152 sucursales y 36 meses ----------
{
  const { getStore } = await import('@netlify/blobs');
  assert.equal(typeof getStore().get, 'function');
  globalThis.__demoraBlobs = 80;
  const medir = async (p) => { const t = performance.now(); const r = await get(p, { ci: '400' }); return { ms: Math.round(performance.now() - t), kb: Math.round(r.texto.length / 1024), status: r.status }; };
  await setJSON('consulta-sello', { rev: 'medicion' });
  const tiempos = { 'primera después de un cambio': await medir('/api/consulta/sucursal?buscar=capiata%201') };
  for (const p of ['sucursal?buscar=capiata%201', 'ranking?tipo=caida_interanual&desde=' + v.previo.slice(0, 4) + '-01&hasta=' + v.previo, 'ranking?por=ciudad', 'empresa', 'sucursales', 'tickets', 'historico', 'analisis', 'exportar', 'exportar?modo=completo', 'exportar?modo=completo&formato=xlsx', 'ver', 'ver?modo=completo']) tiempos[p] = await medir(`/api/consulta/${p}`);
  globalThis.__demoraBlobs = 0;
  for (const [p, t] of Object.entries(tiempos)) { assert.equal(t.status, 200, p); assert.ok(t.ms <= 2000, `${p}: ${t.ms} ms`); }
  if (process.env.TIEMPOS) console.table(tiempos);
}
console.log('consulta: todas las pruebas pasaron');
