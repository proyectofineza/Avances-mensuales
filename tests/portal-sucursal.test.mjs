// Portal de sucursales: estado de la instalación, historial por sucursal y la vista de una sucursal.
import assert from 'node:assert/strict';
import { leerHistorialSucursales, totalesPorSucursal, vistaSucursal } from '../public/js/portal-sucursal.js';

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
  const eq = (x = {}) => ({ id: 'e1', nombre: 'PC de caja', ultimoIngreso: hace(2), ...x });
  const lista = { sucursal: 'ATYRA', activo: true, conPin: true, equipos: [eq()], ingresos: [{ fecha: hace(2), equipo: 'PC de caja', ok: true }] };

  // Sin acceso: pendiente, sin empezar.
  assert.deepEqual(estadoInstalacion(null, ahora), { estado: 'pendiente', faltan: ['PIN', 'equipo'], problemas: [], avisos: [], sinEmpezar: true, puedeEntrar: false });
  // Puede entrar: PIN + equipo, ni desactivada ni bloqueada (un PIN mal tipeado no se lo impide).
  assert.equal(estadoInstalacion(lista, ahora).puedeEntrar, true);
  assert.equal(estadoInstalacion({ ...lista, equipos: [] }, ahora).puedeEntrar, false);
  assert.equal(estadoInstalacion({ ...lista, conPin: false }, ahora).puedeEntrar, false);
  assert.equal(estadoInstalacion({ ...lista, activo: false }, ahora).puedeEntrar, false);
  assert.equal(estadoInstalacion({ ...lista, bloqueadoHasta: new Date(ahora + 5 * 60e3).toISOString() }, ahora).puedeEntrar, false);
  assert.equal(estadoInstalacion({ ...lista, ingresos: [{ fecha: hace(1), ok: false, motivo: 'PIN incorrecto.' }] }, ahora).puedeEntrar, true);
  // PIN + equipo: lista (la ubicación ya no hace falta).
  const ok = estadoInstalacion(lista, ahora);
  assert.deepEqual([ok.estado, ok.faltan, ok.problemas, ok.avisos], ['lista', [], [], []]);
  // Un acceso viejo sin ubicación, con equipo sin GPS, también queda lista.
  assert.equal(estadoInstalacion({ ...lista, ubicacion: null, equipos: [eq({ exigeGps: false })] }, ahora).estado, 'lista');
  // A medio configurar: PIN sin equipo.
  assert.deepEqual(estadoInstalacion({ ...lista, equipos: [], ingresos: [] }, ahora).faltan, ['equipo']);
  assert.equal(estadoInstalacion({ ...lista, conPin: false }, ahora).estado, 'pendiente');
  // Problemas: desactivada, bloqueada, último ingreso rechazado.
  assert.match(estadoInstalacion({ ...lista, activo: false }, ahora).problemas[0], /desactivado/);
  assert.match(estadoInstalacion({ ...lista, bloqueadoHasta: new Date(ahora + 5 * 60e3).toISOString() }, ahora).problemas[0], /Bloqueada/);
  assert.equal(estadoInstalacion({ ...lista, bloqueadoHasta: hace(1) }, ahora).estado, 'lista'); // el bloqueo ya pasó
  const rech = estadoInstalacion({ ...lista, ingresos: [{ fecha: hace(1), equipo: 'PC de caja', ok: false, motivo: 'PIN incorrecto.' }, ...lista.ingresos] }, ahora);
  assert.equal(rech.estado, 'problema');
  assert.match(rech.problemas[0], /Último ingreso rechazado \(PC de caja\): PIN incorrecto/);
  // Los rechazos de cuando se validaba la ubicación ya no cuentan.
  const viejosGps = ['Estás a 2,3 km de la sucursal. Solo se puede ingresar desde el local.', 'Para ingresar tenés que permitir la ubicación en este equipo.']
    .map((motivo, i) => ({ fecha: hace(1 + i), equipo: 'Celular', ok: false, motivo }));
  assert.equal(estadoInstalacion({ ...lista, ingresos: [...viejosGps, { fecha: hace(4), ok: false, motivo: 'La ubicación de este equipo es muy imprecisa.' }, ...lista.ingresos] }, ahora).estado, 'lista');
  // Un rechazo viejo (más de 7 días) no cuenta.
  assert.equal(estadoInstalacion({ ...lista, ingresos: [{ fecha: hace(24 * 9), ok: false, motivo: 'x' }] }, ahora).estado, 'lista');
  // Varios rechazos recientes aunque el último haya entrado.
  const varios = [{ fecha: hace(1), ok: true }, ...[2, 3, 4].map((h) => ({ fecha: hace(h), ok: false, motivo: 'PIN incorrecto.' }))];
  assert.match(estadoInstalacion({ ...lista, ingresos: varios }, ahora).problemas[0], /3 ingresos rechazados/);
  // Aviso: nadie ingresó todavía (no impide estar lista).
  const av = estadoInstalacion({ ...lista, equipos: [eq({ ultimoIngreso: null })] }, ahora);
  assert.equal(av.estado, 'lista');
  assert.deepEqual(av.avisos, ['Todavía nadie ingresó con el equipo autorizado.']);

  // Resumen: conocidas sin acceso cuentan como sin empezar; las que tienen acceso entran aunque no sean conocidas.
  const r = resumenInstalacion([lista, { ...lista, sucursal: 'LUQUE 1', activo: false }, { ...lista, sucursal: 'ZETA', equipos: [] }], ['ATYRA', 'LUQUE 1', 'CAPIATA', 'AREGUA'], ahora);
  assert.deepEqual([r.total, r.lista, r.pendiente, r.problema, r.sinEmpezar], [5, 1, 3, 1, 2]);
  assert.deepEqual([r.pueden, r.noPueden], [1, 4]); // LUQUE 1 está desactivada: no puede entrar
  assert.deepEqual(r.filas.map((f) => `${f.sucursal}:${f.estado}`), ['AREGUA:pendiente', 'ATYRA:lista', 'CAPIATA:pendiente', 'LUQUE 1:problema', 'ZETA:pendiente']);
  assert.equal(resumenInstalacion([], [], ahora).total, 0);
}

console.log('portal-sucursal: todas las pruebas pasaron');
