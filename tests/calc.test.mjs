// Pruebas de las reglas de cálculo: node tests/calc.test.mjs
import assert from 'node:assert/strict';
import {
  diasOperativos, calcUnidad, calcularReporte, planRestante, estado, normalizarReporte, validarReporte,
  mesAnterior, mismoMesAnioAnterior, fmtVar, fmtMillones, fmtPct, fmtFecha, fmtCI, nombreMes,
} from '../public/js/calc.js';

// Octubre 2026: 31 días, 22 hábiles (lun a vie). El 1/10 es jueves.
assert.deepEqual(diasOperativos('2026-10-22', 'lun-dom'), { operados: 22, mes: 31 });
assert.deepEqual(diasOperativos('2026-10-22', 'lun-vie'), { operados: 16, mes: 22 });
assert.deepEqual(diasOperativos('2026-10-03', 'lun-vie'), { operados: 2, mes: 22 }); // sábado
assert.deepEqual(diasOperativos('2026-02-28', 'lun-dom'), { operados: 28, mes: 28 });

// Unidad lun a lun
const u = calcUnidad(1_100_000_000, 1_550_000_000, diasOperativos('2026-10-22', 'lun-dom'));
assert.equal(u.proyeccion, 1_100_000_000 / 22 * 31);
assert.equal(u.faltante, 450_000_000);
assert.equal(u.diasRestantes, 9);
assert.equal(u.necesarioDia, 50_000_000);
assert.equal(u.promedioDia, 50_000_000);

// Fineglass solo cuenta lun a vie
const fg = calcUnidad(320_000_000, 500_000_000, diasOperativos('2026-10-22', 'lun-vie'));
assert.equal(fg.proyeccion, 320_000_000 / 16 * 22);
assert.equal(fg.diasRestantes, 6);

// Último día: no quedan días
const fin = calcUnidad(100, 200, diasOperativos('2026-10-31', 'lun-dom'));
assert.equal(fin.necesarioDia, 0);
assert.equal(fin.proyeccion, 100);

// Totales: proyección total = suma de proyecciones
const base = {
  corte: '2026-10-22',
  obj: { may: 1_000e6, min: 550e6, fgl: 500e6, fbt: 300e6 },
  real: { may: 700e6, min: 400e6, fgl: 320e6, fbt: 230e6 },
};
const r = calcularReporte(base);
const suma = ['may', 'min', 'fgl', 'fbt'].reduce((s, id) => s + r.unidades[id].proyeccion, 0);
assert.equal(r.total.proyeccion, suma);
assert.equal(r.total.objetivo, 2_350e6);
assert.equal(r.baratote.real, 1_100e6);
assert.equal(r.total.ritmoIdeal, 22 / 31);
// Baratote = suma de canales, con su propio ritmo necesario
assert.equal(r.baratote.objetivo, 1_550e6);
assert.equal(r.baratote.faltante, 450e6);
assert.equal(r.baratote.necesarioDia, 50e6);
assert.equal(r.baratote.promedioDia, 50e6);
// Sin datos de comparación: variaciones nulas
assert.equal(r.total.varAnt, null);

// Días manuales: reemplazan al calendario
const man = calcularReporte({
  ...base,
  dias: { modo: 'manual', may: { mes: 26, curso: 20 }, min: { mes: 26, curso: 20 }, fgl: { mes: 20, curso: 15 }, fbt: { mes: 30, curso: 22 } },
});
assert.equal(man.unidades.may.proyeccion, 700e6 / 20 * 26);
assert.equal(man.unidades.fgl.proyeccion, 320e6 / 15 * 20);
assert.equal(man.unidades.fgl.diasRestantes, 5);
assert.equal(man.baratote.diasMes, 26);
const ponderado = (1_000e6 * 20 / 26 + 550e6 * 20 / 26 + 500e6 * 15 / 20 + 300e6 * 22 / 30) / 2_350e6;
assert.ok(Math.abs(man.total.ritmoIdeal - ponderado) < 1e-12);
// Modo automático ignora los días cargados
const auto = calcularReporte({ ...base, dias: { modo: 'auto', may: { mes: 5, curso: 1 } } });
assert.equal(auto.unidades.may.proyeccion, r.unidades.may.proyeccion);

// Comparativa: proyección vs mes anterior y año anterior
const cmp = calcularReporte({
  ...base,
  comp: { ant: { may: 900e6, min: 500e6, fgl: 400e6, fbt: 0 }, aa: { may: 800e6, min: 450e6, fgl: 380e6, fbt: 250e6 } },
});
assert.equal(cmp.unidades.may.varAnt, cmp.unidades.may.proyeccion / 900e6 - 1);
assert.equal(cmp.unidades.fbt.varAnt, null);
assert.equal(cmp.baratote.ant, 1_400e6);
assert.equal(cmp.total.aa, 1_880e6);
assert.equal(cmp.total.varAa, cmp.total.proyeccion / 1_880e6 - 1);

// Minorista ponderado por día de la semana (solo en automático)
import { fraccionPonderada, PESOS_MINORISTA } from '../public/js/calc.js';
const f22 = fraccionPonderada('2026-10-22', PESOS_MINORISTA);
assert.equal(r.unidades.min.proyeccion, 400e6 / f22);
assert.equal(r.unidades.min.ritmoIdeal, f22);
assert.equal(r.unidades.min.ponderada, true);
assert.equal(r.unidades.may.ponderada, false);
assert.equal(fraccionPonderada('2026-10-31', PESOS_MINORISTA), 1);
// Pesos iguales = proyección lineal
const iguales = { lun: 1, mar: 1, mie: 1, jue: 1, vie: 1, sab: 1, dom: 1 };
const lin = calcularReporte({ ...base, pesos: iguales });
assert.ok(Math.abs(lin.unidades.min.proyeccion - 400e6 / 22 * 31) < 1e-3);
// En manual se usan los días cargados, sin ponderar
assert.equal(man.unidades.min.proyeccion, 400e6 / 20 * 26);
// Cortar un sábado proyecta menos que lineal (ya pasó un día fuerte)
const sab = calcularReporte({ ...base, corte: '2026-10-03' });
assert.ok(sab.unidades.min.proyeccion < 400e6 / 3 * 31);

// Proyección de Minorista ajustada por lluvia (referencial)
import { proyeccionLluvia } from '../public/js/calc.js';
const sinPron = proyeccionLluvia(base, []);
assert.ok(Math.abs(sinPron.proyeccion - r.unidades.min.proyeccion) < 1e-3); // sin pronóstico = ponderada
assert.equal(sinPron.diasRestantes, 9);
const pron = [
  { fecha: '2026-10-23', lluvia: 16 }, { fecha: '2026-10-24', lluvia: 12 },
  ...[25, 26, 27, 28, 29, 30, 31].map((d) => ({ fecha: `2026-10-${d}`, lluvia: 0 })),
];
const conLluvia = proyeccionLluvia(base, pron);
assert.equal(conLluvia.conPronostico, 9);
assert.equal(conLluvia.conLluvia, 2);
assert.ok(Math.abs(conLluvia.base - r.unidades.min.proyeccion) < 1e-3);
const todoLluvia = proyeccionLluvia(base, pron.map((p) => ({ ...p, lluvia: 20 })));
assert.ok(todoLluvia.proyeccion < sinPron.proyeccion);
const restoPond = sinPron.proyeccion - 400e6;
assert.ok(Math.abs(todoLluvia.proyeccion - (400e6 + restoPond * 0.89)) < 1);
assert.equal(proyeccionLluvia({ ...base, dias: { modo: 'manual' } }, pron), null); // manual: no aplica

// Normalización y validación
const n = normalizarReporte({ corte: '2026-10-22', obj: { may: '5' }, dias: { modo: 'manual', fgl: { mes: 40, curso: -2 } } });
assert.equal(n.obj.may, 5);
assert.equal(n.obj.fgl, 0);
assert.deepEqual(n.dias.fgl, { mes: 31, curso: 0 });
assert.deepEqual(n.pesos, PESOS_MINORISTA);
assert.equal(normalizarReporte({ pesos: { sab: 150, dom: 20.04 } }).pesos.sab, 100);
assert.equal(validarReporte(normalizarReporte({ ...base, corte: '' })), 'Indicá la fecha de corte.');
assert.equal(validarReporte(normalizarReporte(base)), null);
const malDias = normalizarReporte({ ...base, dias: { modo: 'manual', may: { mes: 26, curso: 30 }, min: { mes: 26, curso: 20 }, fgl: { mes: 20, curso: 15 }, fbt: { mes: 30, curso: 22 } } });
assert.equal(validarReporte(malDias), 'Revisá el día en curso de Mayorista: tiene que estar entre 1 y 26.');

// Meses de comparación
assert.equal(mesAnterior('2026-10-22'), 'Septiembre 2026');
assert.equal(mesAnterior('2026-01-10'), 'Diciembre 2025');
assert.equal(mismoMesAnioAnterior('2026-10-22'), 'Octubre 2025');

// Estados
assert.equal(estado(1).texto, 'En camino');
assert.equal(estado(0.95).texto, 'Ajustado');
assert.equal(estado(0.9).texto, 'Ajustado');
assert.equal(estado(0.899).texto, 'En riesgo');

// Formato
assert.equal(fmtMillones(1_930_400_000), 'Gs. 1.930 M');
assert.equal(fmtPct(0.704), '70,4%');
assert.equal(fmtVar(0.052), '+5,2%');
assert.equal(fmtVar(-0.1), '−10,0%');
assert.equal(fmtVar(null), '—');
assert.equal(fmtFecha('2026-10-05'), '05/10/2026');
assert.equal(fmtCI('4567890'), '4.567.890');
assert.equal(nombreMes('2026-10-22'), 'Octubre 2026');

// Último día del mes (cierre)
import { ultimoDiaDelMes, esUltimoDiaDelMes } from '../public/js/calc.js';
assert.equal(ultimoDiaDelMes('2026-10-05'), '2026-10-31');
assert.equal(ultimoDiaDelMes('2026-11-30'), '2026-11-30');
assert.equal(ultimoDiaDelMes('2028-02-10'), '2028-02-29'); // bisiesto
assert.equal(ultimoDiaDelMes('mal'), null);
assert.equal(esUltimoDiaDelMes('2026-10-31'), true);
assert.equal(esUltimoDiaDelMes('2026-10-30'), false);
assert.equal(esUltimoDiaDelMes(''), false);
// Con el corte el último día, la proyección es lo vendido (todas las unidades, también Fineglass y Minorista)
const cierreOct = calcularReporte({ corte: '2026-10-31', obj: { may: 100, min: 100, fgl: 100, fbt: 100 }, real: { may: 90, min: 110, fgl: 95, fbt: 50 } });
for (const id of ['may', 'min', 'fgl', 'fbt']) assert.equal(Math.round(cierreOct.unidades[id].proyeccion), cierreOct.unidades[id].real);
assert.equal(cierreOct.unidades.fgl.diasOperados, 22); assert.equal(cierreOct.unidades.fgl.diasMes, 22);

// Ingresos fijos: suman al total (real, avance, proyección) pero no al objetivo ni a las unidades.
import { normalizarFijos, sumaFijos } from '../public/js/calc.js';
assert.deepEqual(normalizarFijos(undefined), []); // los montos están solo en los datos, nunca en el código
assert.equal(sumaFijos([{ monto: 100 }, { monto: 50 }]), 150);
assert.deepEqual(normalizarFijos([]), []);
assert.deepEqual(normalizarFijos([{ nombre: '  Fijo  S.A. ', monto: '50000000.4' }, { nombre: 'Vacío', monto: 0 }, { nombre: 'Neg', monto: -5 }]),
  [{ nombre: 'Fijo S.A.', monto: 50_000_000 }]);
assert.deepEqual(normalizarReporte({ corte: '2026-12-02' }).fijos, []);
assert.deepEqual(normalizarReporte({ corte: '2026-12-02', fijos: [{ nombre: 'X', monto: 10 }] }).fijos, [{ nombre: 'X', monto: 10 }]);
{
  const base = { corte: '2026-12-15', obj: { may: 1000e6, min: 1000e6, fgl: 500e6, fbt: 500e6 }, real: { may: 400e6, min: 400e6, fgl: 200e6, fbt: 200e6 }, comp: { ant: { may: 1e9, min: 1e9, fgl: 5e8, fbt: 5e8 } } };
  const sin = calcularReporte({ ...base, fijos: [] });
  const con = calcularReporte({ ...base, fijos: [{ nombre: 'Fijo Uno', monto: 100e6 }, { nombre: 'Fijo Dos', monto: 50e6 }] });
  assert.equal(con.total.fijos, 150e6);
  assert.equal(con.total.objetivo, sin.total.objetivo);
  assert.equal(con.total.real, sin.total.real + 150e6);
  assert.equal(con.total.ventas, sin.total.real);
  assert.equal(con.total.proyeccion, sin.total.proyeccion + 150e6); // completos, no se proyectan por días
  assert.equal(con.total.proyeccionVentas, sin.total.proyeccion);
  assert.equal(con.total.avance, (1200e6 + 150e6) / 3000e6);
  assert.equal(con.total.faltante, 3000e6 - 1350e6);
  assert.equal(con.total.promedioDia, sin.total.promedioDia); // promedio por día: solo ventas
  assert.ok(con.total.necesarioDia < sin.total.necesarioDia);
  assert.equal(con.total.varAnt, sin.total.varAnt); // la comparativa con meses anteriores es solo de ventas
  assert.equal(con.baratote.real, sin.baratote.real);
  assert.equal(con.unidades.fgl.real, sin.unidades.fgl.real);
  assert.equal(calcularReporte(base).total.fijos, 0); // sin la lista no se inventan
}

// Feriados de Fineglass: diciembre 2026 tiene 20 días hábiles (sin el 7, el 8 y el 25) y el 23 es el 15.
{
  const rep = (corte, extra = {}) => calcularReporte({ corte, obj: { may: 100, min: 100, fgl: 300, fbt: 100 }, real: { may: 50, min: 50, fgl: 150, fbt: 50 }, ...extra });
  const dias = (x) => [x.unidades.fgl.diasOperados, x.unidades.fgl.diasMes];
  assert.deepEqual(dias(rep('2026-12-23')), [15, 20]);
  assert.deepEqual(dias(rep('2026-12-22')), [14, 20]);
  assert.equal(rep('2026-12-23').unidades.fgl.proyeccion, 150 / 15 * 20);
  assert.deepEqual(dias(rep('2026-12-23', { feriados: [] })), [17, 23], 'la lista del reporte manda');
  assert.deepEqual(dias(rep('2026-11-30')), [21, 21], 'los otros meses no cambian');
  for (const id of ['may', 'min', 'fbt']) assert.deepEqual(rep('2026-12-23').unidades[id], rep('2026-12-23', { feriados: [] }).unidades[id], `${id} no cambia`);
  // Con fechas especiales en el mes también se saltean, y el plan no les pide venta.
  assert.equal(rep('2026-12-23', { especiales: [{ fecha: '2026-12-24', factor: 1 }] }).unidades.fgl.ritmoIdeal, 0.75);
  const plan = planRestante({ corte: '2026-12-23', obj: { fgl: 300 }, real: { fgl: 150 } }).unidades.fgl.dias;
  assert.equal(plan.find((d) => d.fecha === '2026-12-25').monto, 0); assert.equal(plan.filter((d) => d.monto > 0).length, 5);
  assert.deepEqual(normalizarReporte({ corte: '2026-12-23' }).feriados, ['2026-12-07', '2026-12-08', '2026-12-25']);
  assert.deepEqual(normalizarReporte({ feriados: ['2027-01-01', 'x', 5, '2027-01-01'] }).feriados, ['2027-01-01']);
}
// Minorista a día cerrado: cada unidad proyecta con su fecha.
{
  const M = await import('../public/js/calc.js');
  const base = { corte: '2026-12-23', obj: { may: 310, min: 1000, fgl: 200, fbt: 310 }, real: { may: 230, min: 500, fgl: 150, fbt: 230 } };
  const sep = { ...base, corteMin: '2026-12-22' }, r = calcularReporte(sep), junto = calcularReporte(base);
  assert.deepEqual(['may', 'min', 'fgl', 'fbt'].map((id) => [r.unidades[id].diasOperados, r.unidades[id].diasMes]), [[23, 31], [22, 31], [15, 20], [23, 31]]);
  assert.equal(r.unidades.may.proyeccion, 310); assert.equal(r.unidades.fgl.proyeccion, 200);
  assert.deepEqual(r.unidades.min, calcularReporte({ ...base, corte: '2026-12-22' }).unidades.min, 'Minorista igual que con todo al 22');
  for (const id of ['may', 'fgl', 'fbt']) assert.deepEqual(r.unidades[id], junto.unidades[id]);
  assert.ok(Math.abs(r.total.proyeccion - ['may', 'min', 'fgl', 'fbt'].reduce((s, id) => s + r.unidades[id].proyeccion, 0)) < 1e-6);
  assert.ok(Math.abs(r.total.ritmoIdeal - (820 * 23 + 1000 * 22) / 31 / 1820) < 1e-12);
  assert.equal(junto.total.ritmoIdeal, 23 / 31, 'sin separar, como siempre');
  // Un reporte viejo o una fecha inválida o posterior: el mismo corte para todas.
  assert.deepEqual(calcularReporte({ ...base, corteMin: '2026-12-30' }), junto); assert.equal(normalizarReporte(base).corteMin, '2026-12-23');
  assert.equal(normalizarReporte(sep).corteMin, '2026-12-22'); assert.equal(M.textoCorte(sep), '23/12/2026 (Minorista al 22/12)'); assert.equal(M.textoCorte(base), '23/12/2026');
  // El plan le pide el 23 solo a Minorista, y cada unidad reparte todo lo que le falta.
  const plan = planRestante(sep);
  assert.equal(plan.fechas[0], '2026-12-23'); assert.ok(plan.unidades.min.dias[0].monto > 0);
  for (const id of ['may', 'fgl', 'fbt']) assert.equal(plan.unidades[id].dias[0].monto, 0);
  for (const id of ['may', 'min', 'fgl', 'fbt']) assert.ok(Math.abs(plan.unidades[id].dias.reduce((s, d) => s + d.monto, 0) - plan.unidades[id].faltante) < 1e-6);
  assert.equal(planRestante(base).fechas[0], '2026-12-24');
  // Plan contra lo vendido: a Minorista se le mide hasta su día cerrado.
  const [tramo] = M.cumplimientoPlan([sep, { ...sep, corte: '2026-12-24', corteMin: '2026-12-23', real: { may: 240, min: 520, fgl: 160, fbt: 240 } }]);
  assert.deepEqual([tramo.desde, tramo.hasta, tramo.dias, tramo.unidades.min.vendido], ['2026-12-24', '2026-12-24', 1, 20]);
  assert.equal(tramo.unidades.min.plan, plan.unidades.min.dias[0].monto); assert.equal(tramo.unidades.may.plan, plan.unidades.may.dias[1].monto);
  // Primer día del mes: Minorista no cerró ninguno y no rompe nada.
  const uno = calcularReporte({ ...base, corte: '2026-12-01', corteMin: '2026-11-30', real: { may: 10, min: 0, fgl: 10, fbt: 10 } });
  assert.deepEqual([uno.unidades.min.diasOperados, uno.unidades.min.proyeccion, uno.unidades.may.proyeccion], [0, 0, 310]);
  assert.equal(M.proyeccionLluvia({ ...base, corte: '2026-12-01', corteMin: '2026-11-30' }), null);
  assert.equal(M.proyeccionLluvia(sep).diasRestantes, 9);
  // El mes se cierra cuando también Minorista llega al último día.
  assert.equal(M.mesCompleto({ corte: '2026-12-31', corteMin: '2026-12-30' }), false); assert.equal(M.mesCompleto({ corte: '2026-12-31' }), true);
}
console.log('calc: todas las pruebas pasaron');
