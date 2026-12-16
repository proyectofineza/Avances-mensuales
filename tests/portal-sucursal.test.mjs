// Portal de sucursales: ubicación, historial por sucursal y la vista de una sucursal.
import assert from 'node:assert/strict';
import {
  distanciaMetros, leerPosicion, revisarUbicacion, leerHistorialSucursales, totalesPorSucursal, vistaSucursal,
} from '../public/js/portal-sucursal.js';

// Distancias: Asunción centro → San Lorenzo ≈ 13 km; 0,001° de latitud ≈ 111 m
const asu = { lat: -25.2822, lng: -57.6351 }, slo = { lat: -25.3397, lng: -57.5089 };
assert.ok(Math.abs(distanciaMetros(asu, slo) - 14100) < 600);
assert.ok(Math.abs(distanciaMetros(asu, { lat: asu.lat + 0.001, lng: asu.lng }) - 111) < 2);

assert.equal(leerPosicion({ lat: 'x', lng: 1 }), null);
assert.equal(leerPosicion({ lat: 100, lng: 1 }), null);
assert.deepEqual(leerPosicion({ lat: -25.1, lng: -57.2, precision: 12.6 }), { lat: -25.1, lng: -57.2, precision: 13 });

// En el local, en la puerta (con la imprecisión), lejos, impreciso, sin ubicación
assert.equal(revisarUbicacion(asu, 300, { ...asu, precision: 10 }).ok, true);
const puerta = { lat: asu.lat + 0.0035, lng: asu.lng, precision: 100 }; // ≈ 390 m, menos 100 de margen
assert.equal(revisarUbicacion(asu, 300, puerta).ok, true);
const lejos = revisarUbicacion(asu, 300, { ...slo, precision: 20 });
assert.equal(lejos.ok, false); assert.match(lejos.motivo, /km de la sucursal/);
assert.equal(revisarUbicacion(asu, 300, { ...asu, precision: 3000 }).ok, false);
assert.equal(revisarUbicacion(asu, 300, null).ok, false);
assert.equal(revisarUbicacion(null, 300, { ...asu, precision: 5 }).ok, false);
// La imprecisión se descuenta hasta 150 m: a 600 m con precisión 900 no pasa
assert.equal(revisarUbicacion(asu, 300, { lat: asu.lat + 0.0054, lng: asu.lng, precision: 900 }).ok, false);

// Historial: formato largo
const largo = leerHistorialSucursales('Sucursal\tAño\tMes\tVenta\nAtyra\t2025\tEnero\t85.000.000\nATYRA\t2025\t2\t79.500.000\nSAN LORENZO 1\t2025\tsetiembre\t120.000.000\nX\t2025\tFoo\t1');
assert.equal(largo.formato, 'largo');
assert.deepEqual(largo.registros, { '2025-01': { ATYRA: 85000000 }, '2025-02': { ATYRA: 79500000 }, '2025-09': { 'SAN LORENZO 1': 120000000 } });
assert.equal(largo.errores.length, 1); assert.equal(largo.errores[0].linea, 5);
// Formato ancho, con y sin año
const ancho = 'Sucursal;Enero;Febrero;Marzo\nATYRA;10;;30\nLUQUE 1;5;6;7';
assert.equal(leerHistorialSucursales(ancho).necesitaAnio, true);
const a25 = leerHistorialSucursales(ancho, 2025);
assert.equal(a25.formato, 'ancho');
assert.deepEqual(a25.registros['2025-01'], { ATYRA: 10, 'LUQUE 1': 5 });
assert.deepEqual(a25.registros['2025-02'], { 'LUQUE 1': 6 });
const conAnio = leerHistorialSucursales('Sucursal\tAño\tEne\tDic\nATYRA\t2024\t1.000\t2.000');
assert.deepEqual(conAnio.registros, { '2024-01': { ATYRA: 1000 }, '2024-12': { ATYRA: 2000 } });
assert.equal(leerHistorialSucursales('Sucursal\tVenta\nA\t1').errores.length, 1);
// Largo sin Año (como sale de la tabla dinámica): pide el año
const sinAnio = 'SUCURSAL,Mes,Suma de MONTO\n10 DE AGOSTO,enero,62552486\n10 DE AGOSTO,diciembre,86226286';
assert.equal(leerHistorialSucursales(sinAnio).necesitaAnio, true);
assert.deepEqual(leerHistorialSucursales(sinAnio, 2025).registros, { '2025-01': { '10 DE AGOSTO': 62552486 }, '2025-12': { '10 DE AGOSTO': 86226286 } });

assert.deepEqual(totalesPorSucursal([{ sucursal: 'A', monto: 1 }, { sucursal: 'A', monto: 2 }, { sucursal: 'B', monto: 5 }]), { A: 3, B: 5 });

// Vista de una sucursal: noviembre 2026 con 10 días cargados, tres sucursales
const filas = [];
for (let d = 1; d <= 10; d++) {
  const f = `2026-11-${String(d).padStart(2, '0')}`;
  filas.push({ sucursal: 'ATYRA', fecha: f, monto: 3e6 }, { sucursal: 'SAN LORENZO 1', fecha: f, monto: 5e6 }, { sucursal: 'LUQUE 1', fecha: f, monto: 1e6 });
}
const objetivos = [{ sucursal: 'ATYRA', objetivo: 80e6 }, { sucursal: 'SAN LORENZO 1', objetivo: 200e6 }, { sucursal: 'LUQUE 1', objetivo: 60e6 }];
const mensual = { '2025-10': 70e6, '2025-11': 75e6, '2026-10': 84e6, '2024-11': 60e6 };
const v = vistaSucursal({ sucursal: 'ATYRA', mes: '2026-11', filasMes: filas, objetivos, mensual, cerradas: [] });
assert.equal(v.conVentas, true);
assert.equal(v.avance.vendido, 30e6); assert.equal(v.avance.objetivo, 80e6);
assert.equal(v.avance.pct, 30e6 / 80e6);
assert.equal(v.avance.diasRestantes, 20); assert.equal(v.avance.falta, 50e6);
assert.equal(v.avance.necesarioDia, 50e6 / 20);
assert.equal(v.avance.promedioDia, 3e6);
assert.ok(v.avance.proyeccion > 30e6);
// Puesto: 2.º en venta (SL 50, ATYRA 30, LUQUE 10); en cumplimiento ATYRA 37,5% vs SL 25% y LUQUE 16,7% → 1.º
assert.deepEqual(v.ranking.venta, { puesto: 2, de: 3 });
assert.deepEqual(v.ranking.cumplimiento, { puesto: 1, de: 3 });
// Solo sus días: ningún monto de otra sucursal
assert.equal(v.dias.length, 10); assert.ok(v.dias.every((d) => d.monto === 3e6));
assert.equal(JSON.stringify(v).includes('SAN LORENZO'), false);
// Historial: oct 2026 vs oct 2025 = +20%; acumulado del año = solo octubre (meses cerrados con los dos años)
assert.equal(v.historial.series[2026][9], 84e6); assert.equal(v.historial.series[2026][10], 30e6);
assert.ok(Math.abs(v.historial.variaciones[9] - 0.2) < 1e-12);
assert.equal(v.historial.mesEnCurso, 11);
assert.deepEqual([v.historial.acumulado.meses, v.historial.acumulado.actual, v.historial.acumulado.anterior], [1, 84e6, 70e6]);
assert.equal(v.historial.series[2024][10], 60e6);
assert.equal(v.vsAnioAnterior.anterior, 75e6);
assert.ok(Math.abs(v.vsAnioAnterior.variacion - (v.avance.proyeccion / 75e6 - 1)) < 1e-12);
// Una sucursal cerrada no cuenta en el ranking
const sinSL = vistaSucursal({ sucursal: 'ATYRA', mes: '2026-11', filasMes: filas, objetivos, mensual, cerradas: ['SAN LORENZO 1'] });
assert.deepEqual(sinSL.ranking.venta, { puesto: 1, de: 2 });
// Sin objetivo: igual hay proyección y puesto en venta
const sinObj = vistaSucursal({ sucursal: 'ATYRA', mes: '2026-11', filasMes: filas, objetivos: [], mensual });
assert.equal(sinObj.avance.objetivo, null); assert.ok(sinObj.avance.proyeccion > 0); assert.equal(sinObj.ranking.cumplimiento, null);
// Sucursal sin ventas en el mes
assert.equal(vistaSucursal({ sucursal: 'NUEVA', mes: '2026-11', filasMes: filas, objetivos, mensual: {} }).conVentas, false);

// ---- Estado de la instalación del portal (resumen del admin) ----
{
  const { estadoInstalacion, resumenInstalacion } = await import('../public/js/portal-sucursal.js');
  const ahora = Date.parse('2026-12-16T12:00:00Z');
  const hace = (h) => new Date(ahora - h * 3600e3).toISOString();
  const ubic = { lat: -25.28, lng: -57.63, fuente: 'manual' };
  const eq = (x = {}) => ({ id: 'e1', nombre: 'Celular', exigeGps: true, distanciaAlta: 20, ultimoIngreso: hace(2), ...x });
  const lista = { sucursal: 'ATYRA', activo: true, conPin: true, radio: 300, ubicacion: ubic, equipos: [eq()], ingresos: [{ fecha: hace(2), equipo: 'Celular', ok: true }] };

  // Sin acceso: pendiente, sin empezar.
  assert.deepEqual(estadoInstalacion(null, ahora), { estado: 'pendiente', faltan: ['PIN', 'equipo', 'ubicación'], problemas: [], avisos: [], sinEmpezar: true });
  // Completa y sin errores.
  const ok = estadoInstalacion(lista, ahora);
  assert.deepEqual([ok.estado, ok.faltan, ok.problemas, ok.avisos], ['lista', [], [], []]);
  // A medio configurar: PIN sin equipo ni ubicación.
  assert.deepEqual(estadoInstalacion({ ...lista, ubicacion: null, equipos: [], ingresos: [] }, ahora).faltan, ['equipo', 'ubicación']);
  assert.equal(estadoInstalacion({ ...lista, conPin: false }, ahora).estado, 'pendiente');
  // Problemas: desactivada, bloqueada, último ingreso rechazado, equipo autorizado lejos.
  assert.match(estadoInstalacion({ ...lista, activo: false }, ahora).problemas[0], /desactivado/);
  assert.match(estadoInstalacion({ ...lista, bloqueadoHasta: new Date(ahora + 5 * 60e3).toISOString() }, ahora).problemas[0], /Bloqueada/);
  assert.equal(estadoInstalacion({ ...lista, bloqueadoHasta: hace(1) }, ahora).estado, 'lista'); // el bloqueo ya pasó
  const rech = estadoInstalacion({ ...lista, ingresos: [{ fecha: hace(1), equipo: 'Celular', ok: false, motivo: 'Estás a 2,3 km de la sucursal.' }, ...lista.ingresos] }, ahora);
  assert.equal(rech.estado, 'problema');
  assert.match(rech.problemas[0], /Último ingreso rechazado \(Celular\): Estás a 2,3 km/);
  // Un rechazo viejo (más de 7 días) no cuenta.
  assert.equal(estadoInstalacion({ ...lista, ingresos: [{ fecha: hace(24 * 9), ok: false, motivo: 'x' }] }, ahora).estado, 'lista');
  // Varios rechazos recientes aunque el último haya entrado.
  const varios = [{ fecha: hace(1), ok: true }, ...[2, 3, 4].map((h) => ({ fecha: hace(h), ok: false, motivo: 'PIN incorrecto.' }))];
  assert.match(estadoInstalacion({ ...lista, ingresos: varios }, ahora).problemas[0], /3 ingresos rechazados/);
  assert.match(estadoInstalacion({ ...lista, equipos: [eq({ distanciaAlta: 4200 })] }, ahora).problemas[0], /se autorizó a 4,2 km/);
  // Avisos: sin validar ubicación, ubicación tomada del equipo, nadie ingresó todavía.
  const av = estadoInstalacion({ ...lista, ubicacion: { ...ubic, fuente: 'equipo' }, equipos: [eq({ exigeGps: false, ultimoIngreso: null })] }, ahora);
  assert.equal(av.estado, 'lista');
  assert.equal(av.avisos.length, 3);

  // Resumen: conocidas sin acceso cuentan como sin empezar; las que tienen acceso entran aunque no sean conocidas.
  const r = resumenInstalacion([lista, { ...lista, sucursal: 'LUQUE 1', activo: false }, { ...lista, sucursal: 'ZETA', equipos: [] }], ['ATYRA', 'LUQUE 1', 'CAPIATA', 'AREGUA'], ahora);
  assert.deepEqual([r.total, r.lista, r.pendiente, r.problema, r.sinEmpezar], [5, 1, 3, 1, 2]);
  assert.deepEqual(r.filas.map((f) => `${f.sucursal}:${f.estado}`), ['AREGUA:pendiente', 'ATYRA:lista', 'CAPIATA:pendiente', 'LUQUE 1:problema', 'ZETA:pendiente']);
  assert.equal(resumenInstalacion([], [], ahora).total, 0);
}

console.log('portal-sucursal: todas las pruebas pasaron');
