// Portal de cada sucursal: estado de la instalación, historial mensual por sucursal y la vista
// que ve la sucursal (solo sus datos y su puesto). Módulo ES sin dependencias del navegador.
// El ingreso es PIN de la sucursal + equipo autorizado. Desde un celular, además, hay que estar en el local
// (GPS): las computadoras del local no tienen GPS y entran solo con PIN y equipo autorizado.

import { normalizarSucursal, parseMonto, resumirMes, ultimoDiaCompleto, avanceSucursales } from './sucursales.js';
import { PESOS_MINORISTA, repartirMinorista, fraccionPonderada, hoyAsuncion } from './calc.js';

// ---- Ubicación: solo para celulares ----

export const RADIO_DEFECTO = 300;      // metros alrededor del local
export const PRECISION_MAXIMA = 1000;  // una ubicación menos precisa que esto no sirve para validar
export const PRECISION_GPS = 150;      // con esta precisión o mejor, la ubicación es del GPS del celular

// ¿Es un teléfono? Por el navegador (user agent) y, si lo manda, el aviso "Sec-CH-UA-Mobile: ?1".
// Las tablets y las computadoras no cuentan como teléfono.
export function uaEsCelular(ua = '', chMobile = '') {
  if (String(chMobile).trim() === '?1') return true;
  return /iPhone|iPod|Windows Phone|Android.+Mobile|\bMobi/i.test(String(ua)) && !/iPad|Tablet/i.test(String(ua));
}

// Distancia en metros entre dos puntos { lat, lng } (haversine).
export function distanciaMetros(a, b) {
  const rad = (g) => (g * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

// Posición enviada por el navegador → { lat, lng, precision } o null si no es válida.
export function leerPosicion(p) {
  const lat = Number(p?.lat), lng = Number(p?.lng), precision = Number(p?.precision);
  if (p?.lat === undefined || p?.lng === undefined || p?.lat === null || p?.lng === null) return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng, precision: Number.isFinite(precision) && precision > 0 ? Math.round(precision) : null };
}

export const fmtDistancia = (m) => (m >= 1000 ? `${(m / 1000).toLocaleString('es-PY', { maximumFractionDigits: 1 })} km` : `${Math.round(m)} m`);

// ¿La posición está en el local? ref = ubicación de la sucursal { lat, lng }.
// Se descuenta la imprecisión del GPS (hasta PRECISION_GPS) para no rechazar a quien está en la puerta.
export function revisarUbicacion(ref, radio, pos) {
  if (!ref) return { ok: false, motivo: 'La sucursal todavía no tiene su ubicación cargada. Avisá al administrador.' };
  if (!pos) return { ok: false, motivo: 'Desde el celular tenés que permitir la ubicación para ingresar.' };
  if (!pos.precision || pos.precision > PRECISION_MAXIMA) {
    return { ok: false, motivo: 'La ubicación del celular es muy imprecisa. Activá el GPS (ubicación precisa) y probá de nuevo.' };
  }
  const distancia = Math.round(distanciaMetros(ref, pos));
  const margen = Math.min(pos.precision, PRECISION_GPS);
  if (distancia - margen > (radio || RADIO_DEFECTO)) {
    return { ok: false, distancia, motivo: `Estás a ${fmtDistancia(distancia)} de la sucursal. Desde el celular solo se puede ingresar en el local.` };
  }
  return { ok: true, distancia };
}

// ---- Estado de la instalación del portal en cada sucursal (resumen del admin) ----

export const DIAS_RECHAZOS = 7;   // ventana para contar ingresos rechazados
export const RECHAZOS_ALERTA = 3; // desde cuántos rechazos en la ventana se avisa

// Rechazos por ubicación (celular fuera del local, sin GPS): no son errores de instalación.
const porUbicacion = (i) => /ubicaci|desde el local|en el local|de la sucursal\./i.test(i?.motivo || '');

// Estado de una sucursal: 'lista' | 'pendiente' | 'problema'.
//   acceso: lo que devuelve accesoPublico (o null si la sucursal no tiene acceso todavía).
//   faltan:    pasos que faltan para que quede lista (PIN, equipo).
//   problemas: algo anda mal y hay que revisarlo.
//   avisos:    no impide entrar, pero conviene saberlo.
export function estadoInstalacion(acceso, ahora = Date.now()) {
  if (!acceso) return { estado: 'pendiente', faltan: ['PIN', 'equipo'], problemas: [], avisos: [], sinEmpezar: true, puedeEntrar: false };
  const equipos = acceso.equipos || [];
  const faltan = [];
  if (!acceso.conPin) faltan.push('PIN');
  if (!equipos.length) faltan.push('equipo');
  const problemas = [];
  const desactivada = acceso.activo === false;
  const bloqueada = !!acceso.bloqueadoHasta && Date.parse(acceso.bloqueadoHasta) > ahora;
  // Puede entrar hoy: tiene PIN, al menos un equipo autorizado, y no está desactivada ni bloqueada.
  const puedeEntrar = !faltan.length && !desactivada && !bloqueada;
  if (desactivada) problemas.push('Acceso desactivado: la sucursal no puede entrar.');
  if (bloqueada) problemas.push('Bloqueada por PIN equivocado varias veces (se desbloquea sola en unos minutos).');
  const desde = ahora - DIAS_RECHAZOS * 864e5;
  const ingresos = (acceso.ingresos || []).filter((i) => Date.parse(i.fecha) >= desde && !porUbicacion(i));
  const rechazos = ingresos.filter((i) => !i.ok);
  const ult = ingresos[0];
  if (ult && !ult.ok) problemas.push(`Último ingreso rechazado (${ult.equipo || 'equipo'}): ${ult.motivo || 'sin motivo'}`);
  else if (rechazos.length >= RECHAZOS_ALERTA) problemas.push(`${rechazos.length} ingresos rechazados en los últimos ${DIAS_RECHAZOS} días.`);
  const celulares = equipos.filter((e) => e.movil);
  if (celulares.length && !acceso.ubicacion) problemas.push('Tiene un celular autorizado pero falta la ubicación del local: desde el celular no va a poder entrar. Cargala con el botón Ubicación.');
  const avisos = [];
  if (equipos.length && !equipos.some((e) => e.ultimoIngreso)) avisos.push('Todavía nadie ingresó con el equipo autorizado.');
  if (acceso.ubicacion?.fuente === 'equipo') avisos.push('Ubicación del local tomada del celular al autorizarlo: conviene revisarla en el mapa.');
  const estado = problemas.length ? 'problema' : faltan.length ? 'pendiente' : 'lista';
  return { estado, faltan, problemas, avisos, sinEmpezar: false, puedeEntrar };
}

// Resumen de todas: las sucursales con acceso más las que deberían tenerlo (conocidas), sin repetir.
// Devuelve { total, lista, pendiente, problema, sinEmpezar, pueden, noPueden, conAvisos, filas: [{ sucursal, ...estado }] }.
export function resumenInstalacion(accesos = [], conocidas = [], ahora = Date.now()) {
  const porSuc = new Map(accesos.map((a) => [a.sucursal, a]));
  const nombres = [...new Set([...conocidas, ...porSuc.keys()])].sort((a, b) => a.localeCompare(b, 'es'));
  const filas = nombres.map((sucursal) => ({ sucursal, ...estadoInstalacion(porSuc.get(sucursal) || null, ahora) }));
  const cuenta = (f) => filas.filter(f).length;
  return {
    total: filas.length,
    lista: cuenta((f) => f.estado === 'lista'),
    pendiente: cuenta((f) => f.estado === 'pendiente'),
    problema: cuenta((f) => f.estado === 'problema'),
    sinEmpezar: cuenta((f) => f.sinEmpezar),
    pueden: cuenta((f) => f.puedeEntrar),
    noPueden: cuenta((f) => !f.puedeEntrar),
    conAvisos: cuenta((f) => f.avisos.length),
    filas,
  };
}

// ---- Historial mensual por sucursal (planilla) ----

const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
function numeroMes(v) {
  const s = String(v ?? '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (/^\d{1,2}$/.test(s) && +s >= 1 && +s <= 12) return +s;
  const i = MESES_CORTOS.findIndex((m) => s.startsWith(m) || (m === 'sep' && s.startsWith('set')));
  return i >= 0 ? i + 1 : null;
}

function separar(texto) {
  const lineas = String(texto).replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  const muestra = lineas.slice(0, 5).join('\n');
  const sep = muestra.includes('\t') ? '\t' : (muestra.split(';').length > muestra.split(',').length ? ';' : ',');
  return lineas.map((l) => l.split(sep).map((c) => c.trim().replace(/^"|"$/g, '')));
}

// Dos formatos (con títulos):
//   largo: Sucursal | Año | Mes | Venta        (una fila por sucursal y mes; sin Año, se usa `anio`)
//   ancho: Sucursal | Año | Enero | … | Diciembre  (una fila por sucursal y año; sin Año, se usa `anio`)
// → { registros: { 'AAAA-MM': { SUCURSAL: monto } }, errores: [{ linea, motivo }], formato, necesitaAnio }
export function leerHistorialSucursales(texto, anio) {
  const rows = separar(texto);
  if (rows.length < 2) return { registros: {}, errores: [{ linea: 0, motivo: 'Pegá la planilla con la fila de títulos.' }] };
  const cab = rows[0].map((c) => c.toLowerCase());
  const iSuc = cab.findIndex((c) => /sucursal|local|tienda/.test(c));
  const iAnio = cab.findIndex((c) => /^a[ñn]o$|year/.test(c));
  const iMes = cab.findIndex((c) => /^mes$/.test(c));
  const iVenta = cab.findIndex((c) => /venta|monto|importe|total/.test(c));
  const colMeses = cab.map((c, i) => (i !== iMes && i !== iSuc && numeroMes(c) && !/^\d+$/.test(c) ? [i, numeroMes(c)] : null)).filter(Boolean);
  if (iSuc < 0) return { registros: {}, errores: [{ linea: 1, motivo: 'No encontré la columna Sucursal.' }] };

  const ancho = iMes < 0 && colMeses.length > 0;
  if (!ancho && (iMes < 0 || iVenta < 0)) {
    return { registros: {}, errores: [{ linea: 1, motivo: 'La planilla tiene que tener Sucursal, Mes y Venta (y Año, o se indica abajo), o Sucursal y una columna por mes (Enero … Diciembre).' }] };
  }
  if (iAnio < 0 && !anio) return { registros: {}, errores: [], formato: ancho ? 'ancho' : 'largo', necesitaAnio: true };

  const registros = {}, errores = [];
  const poner = (y, m, suc, monto) => {
    const k = `${y}-${String(m).padStart(2, '0')}`;
    (registros[k] ||= {})[suc] = monto;
  };
  rows.slice(1).forEach((r, k) => {
    const linea = k + 2;
    const suc = normalizarSucursal(r[iSuc]);
    if (!suc) return errores.push({ linea, motivo: 'Falta el nombre de la sucursal.' });
    const y = Number(iAnio >= 0 ? r[iAnio] : anio);
    if (!(y >= 2000 && y <= 2100)) return errores.push({ linea, motivo: `Año inválido: "${r[iAnio] ?? ''}".` });
    if (ancho) {
      for (const [i, m] of colMeses) {
        if (!String(r[i] ?? '').trim()) continue; // mes vacío: no se carga
        const monto = parseMonto(r[i]);
        if (monto === null) errores.push({ linea, motivo: `Monto inválido en ${rows[0][i]}: "${r[i]}".` });
        else poner(y, m, suc, monto);
      }
    } else {
      const m = numeroMes(r[iMes]);
      if (!m) return errores.push({ linea, motivo: `Mes inválido: "${r[iMes] ?? ''}".` });
      const monto = parseMonto(r[iVenta]);
      if (monto === null) return errores.push({ linea, motivo: `Monto inválido: "${r[iVenta] ?? ''}".` });
      poner(y, m, suc, monto);
    }
  });
  return { registros, errores, formato: ancho ? 'ancho' : 'largo', necesitaAnio: false };
}

// Totales por sucursal de un mes cargado en el portal: { SUCURSAL: monto }.
export function totalesPorSucursal(filas) {
  const out = {};
  for (const f of filas) out[f.sucursal] = (out[f.sucursal] || 0) + f.monto;
  return out;
}

// ---- Vista de la sucursal ----

const diasDelMes = (mes) => { const [y, m] = mes.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
const variacion = (a, b) => (a !== null && a !== undefined && b > 0 ? a / b - 1 : null);

// Todo lo que ve una sucursal, sin datos de otras (solo su puesto entre todas).
//   filasMes:   filas de todas las sucursales del mes (sucursales/AAAA-MM)
//   objetivos:  [{ sucursal, objetivo }] del mes
//   mensual:    { 'AAAA-MM': monto } de esta sucursal (historial + portal)
//   cerradas:   nombres de sucursales cerradas (no cuentan en el ranking)
//   pesos, especiales: del reporte publicado del mes (peso de cada día y fechas especiales)
// Meta de cada día: el objetivo del mes repartido según el peso de cada día (fin de semana pide más).
// Racha: días seguidos, hasta el último día completo, vendiendo al menos la meta de ese día.
//   dias: [{ fecha, monto }] del mes (todos los días cargados); hasta: último día completo.
export function metaDiaria({ objetivo, mes, dias, hasta, pesos = PESOS_MINORISTA, especiales = [] }) {
  if (!objetivo || !hasta) return { dias: [], racha: 0, mejorRacha: 0, cumplidos: 0 };
  const inicio = `${mes}-01`;
  const anterior = (f) => { const d = new Date(`${f}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };
  const fr = (f) => (f < inicio ? 0 : fraccionPonderada(f, pesos, especiales) || 0);
  const lista = dias.filter((d) => d.fecha <= hasta).map((d) => {
    const meta = objetivo * (fr(d.fecha) - fr(anterior(d.fecha)));
    return { fecha: d.fecha, venta: d.monto, meta, cumple: meta > 0 && d.monto >= meta };
  });
  let racha = 0, mejorRacha = 0, corrida = 0;
  for (const d of lista) { corrida = d.cumple ? corrida + 1 : 0; mejorRacha = Math.max(mejorRacha, corrida); }
  for (let i = lista.length - 1; i >= 0 && lista[i].cumple; i--) racha++;
  return { dias: lista, racha, mejorRacha, cumplidos: lista.filter((d) => d.cumple).length };
}

export function vistaSucursal({ sucursal, mes, filasMes = [], objetivos = [], mensual = {}, cerradas = [], pesos = PESOS_MINORISTA, especiales = [], hoy = hoyAsuncion() }) {
  const res = resumirMes(filasMes);
  const fuera = new Set(cerradas);
  const propia = res.sucursales.find((s) => s.sucursal === sucursal) || null;
  const ultimaFecha = res.dias.at(-1)?.fecha || null;
  const hasta = ultimoDiaCompleto(res.dias).fecha;
  const total = diasDelMes(mes);
  const diaUltimo = ultimaFecha ? Number(ultimaFecha.slice(8)) : 0;
  const completo = diaUltimo >= total;

  // Avance contra el objetivo del mes.
  const av = avanceSucursales(res, objetivos, hasta, pesos, especiales);
  // Sin objetivo propio, la proyección se calcula igual (con un objetivo cualquiera).
  const mio = av.get(sucursal) || (propia ? avanceSucursales(res, [{ sucursal, objetivo: 1 }], hasta, pesos, especiales).get(sucursal) : null);
  const vendido = propia?.total || 0;
  const objetivo = objetivos.find((o) => o.sucursal === sucursal)?.objetivo || null;
  const diasRestantes = Math.max(total - diaUltimo, 0);
  const falta = objetivo ? Math.max(objetivo - vendido, 0) : null;
  const avance = {
    objetivo, vendido, ultimaFecha, hasta, completo, diasMes: total, diasRestantes,
    pct: objetivo ? vendido / objetivo : null,
    proyeccion: completo ? vendido : mio?.proyeccion ?? null,
    proyeccionPct: objetivo ? (completo ? vendido / objetivo : mio?.proyeccionPct ?? null) : null,
    falta,
    necesarioDia: falta !== null && diasRestantes > 0 ? falta / diasRestantes : null,
    promedioDia: diaUltimo ? vendido / diaUltimo : 0,
    // Cuánto vender cada día que queda, según el peso de cada día (el fin de semana pide más).
    plan: falta && !completo ? repartirMinorista(ultimaFecha, falta, pesos, especiales) : [],
  };

  // Puesto entre las sucursales abiertas: por venta del mes y por cumplimiento proyectado.
  const abiertas = res.sucursales.filter((s) => !fuera.has(s.sucursal));
  const iVenta = abiertas.findIndex((s) => s.sucursal === sucursal);
  const porCumpl = [...av.entries()].filter(([n]) => !fuera.has(n)).sort((a, b) => b[1].proyeccionPct - a[1].proyeccionPct);
  const iCumpl = porCumpl.findIndex(([n]) => n === sucursal);
  const ranking = {
    venta: iVenta >= 0 ? { puesto: iVenta + 1, de: abiertas.length } : null,
    cumplimiento: iCumpl >= 0 ? { puesto: iCumpl + 1, de: porCumpl.length } : null,
  };

  // Venta diaria del mes (sin días futuros).
  const dias = res.dias.map((d) => ({ fecha: d.fecha, monto: propia?.dias[d.fecha] || 0 }));

  // Meta de hoy (del plan de lo que falta) y racha de días cumpliendo la meta diaria.
  const delPlanHoy = avance.plan.find((p) => p.fecha === hoy);
  avance.metaHoy = delPlanHoy
    ? { fecha: hoy, monto: delPlanHoy.monto, esHoy: true }
    : avance.plan[0] ? { fecha: avance.plan[0].fecha, monto: avance.plan[0].monto, esHoy: false } : null;
  avance.metaDiaria = metaDiaria({ objetivo, mes, dias, hasta, pesos, especiales });

  // Historial: el año del mes y los dos anteriores, mes a mes.
  const anio = Number(mes.slice(0, 4));
  const mensualConMes = { ...mensual, [mes]: vendido || mensual[mes] || null };
  const serie = (y) => Array.from({ length: 12 }, (_, i) => {
    const v = mensualConMes[`${y}-${String(i + 1).padStart(2, '0')}`];
    return v === undefined || v === null ? null : v;
  });
  const series = { [anio]: serie(anio), [anio - 1]: serie(anio - 1), [anio - 2]: serie(anio - 2) };
  const nMes = Number(mes.slice(5));
  const variaciones = series[anio].map((v, i) => variacion(v, series[anio - 1][i]));
  // Acumulado del año: meses cerrados (antes del mes en curso, o hasta él si ya terminó) con los dos años.
  const hastaMes = completo ? nMes : nMes - 1;
  const pares = series[anio].slice(0, hastaMes).map((v, i) => [v, series[anio - 1][i]]).filter(([a, b]) => a !== null && b !== null);
  const acumulado = pares.length ? {
    meses: pares.length,
    actual: pares.reduce((s, [a]) => s + a, 0),
    anterior: pares.reduce((s, [, b]) => s + b, 0),
  } : null;
  if (acumulado) acumulado.variacion = variacion(acumulado.actual, acumulado.anterior);
  const mismoMesAnterior = series[anio - 1][nMes - 1];

  return {
    sucursal, mes, abierta: !fuera.has(sucursal), conVentas: Boolean(propia),
    avance, ranking, dias,
    historial: { anio, series, variaciones, acumulado, mesEnCurso: completo ? null : nMes },
    vsAnioAnterior: {
      anterior: mismoMesAnterior,
      // Proyección del mes contra el mismo mes del año anterior (si el mes no terminó).
      variacion: variacion(completo ? vendido : avance.proyeccion, mismoMesAnterior),
    },
  };
}
