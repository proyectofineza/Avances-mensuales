// Consultas de pantallas (/api/consulta/dashboard, cierre, lupa…): los números se comparan con los que arma cada
// pantalla a partir de sus propias rutas (/api/dashboard, /api/sucursales…), con una empresa inventada. También el
// OpenAPI, los permisos, el tamaño y el tiempo con 150 sucursales. La comparación con lo que se ve en el navegador
// está en pantallas.test.mjs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { HOY, MES, PREVIO, abrirApi, getJSON, imp, sembrar, setJSON } from './mundo-ficticio.mjs';
import { CASOS, casosDe, ruta as dir } from '../docs/consultas-de-ejemplo.mjs';

const archivo = (p) => new URL(`../${p}`, import.meta.url);
const revision = promisify(execFile)(process.execPath, [fileURLToPath(archivo('docs/generar-openapi.mjs')), '--revisar']); // corre a la par
revision.catch(() => {});
const C = await imp('public/js/calc.js'), S = await imp('public/js/sucursales.js'), R = await imp('public/js/reportes.js'), A = await imp('public/js/anual.js');
const { armarContexto } = await imp('public/js/informe.js');
const { PANTALLAS, TODAS, PREGUNTAS } = await imp('netlify/lib/consulta-pantallas.mjs');
const w = await sembrar(40);
const { pedir, consultar } = await abrirApi();
const datos = async (p, estado = 200) => { const r = await consultar(encodeURI(p)); assert.equal(r.status, estado, `${p}: ${r.texto.slice(0, 200)}`); return r.data.datos; };
const portal = async (f, q = '') => { const r = await pedir(f, `/api/${f}${q}`); assert.equal(r.status, 200, `${f}: ${r.texto.slice(0, 200)}`); return r.data; };
const pct = (v) => (v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v * 10000) / 100);
const gs = Math.round;
const nombres = (l) => l.map((s) => s.sucursal);

// ---------- Dashboard ----------
{
  const { published: p, history } = await portal('dashboard'), r = C.calcularReporte(p), d = await datos('dashboard');
  assert.deepEqual([d.corte, d.corte_minorista], ['2026-12-22', '2026-12-21']);
  assert.deepEqual([d.total.venta, d.total.ingresos_fijos, d.total.venta_mas_ingresos_fijos, d.total.objetivo, d.total.avance_pct], [r.total.ventas, 150e6, r.total.ventas + 150e6, r.total.objetivo, pct(r.total.avance)]);
  assert.deepEqual([d.total.proyeccion, d.total.proyeccion_mas_ingresos_fijos, d.total.proyeccion_pct, d.total.falta_para_objetivo], [gs(r.total.proyeccionVentas), gs(r.total.proyeccion), pct(r.total.proyeccionPct), gs(r.total.faltante)]);
  for (const u of d.unidades) {
    const k = u.unidad === 'bar' ? r.baratote : r.unidades[u.unidad];
    assert.deepEqual([u.venta, u.objetivo, u.avance_pct, u.proyeccion, u.proyeccion_pct, u.dias_operados, u.dias_mes, u.dias_restantes, u.variacion_anual_pct, u.variacion_mensual_pct, u.situacion, u.venta_diaria_necesaria],
      [k.real, k.objetivo, pct(k.avance), gs(k.proyeccion), pct(k.proyeccionPct), k.diasOperados, k.diasMes, k.diasRestantes, pct(k.varAa), pct(k.varAnt), C.estado(k.proyeccionPct).texto, gs(k.necesarioDia)], u.unidad);
  }
  // Los fijos entran una sola vez, y Baratote no se suma aparte.
  const comp = d.composicion.filter((x) => !x.dentro_de_baratote);
  assert.equal(comp.reduce((s, x) => s + x.monto, 0), d.total.venta_mas_ingresos_fijos);
  assert.equal(d.evolucion_por_publicacion.length, 8);
  assert.equal(d.evolucion_por_publicacion.at(-1).avance_total_pct, d.total.avance_pct);
  assert.deepEqual(d.evolucion_por_publicacion.map((x) => x.corte), history.slice(-8).map((h) => h.corte));
  const clima = await portal('clima'), aj = C.proyeccionLluvia(p, clima.dias);
  assert.deepEqual([d.clima.ajuste_por_lluvia.proyeccion_minorista_ajustada, d.clima.ajuste_por_lluvia.dias_con_lluvia], [gs(aj.proyeccion), aj.conLluvia]);
  // Plan: cada unidad y meta.
  for (const [u, elegir] of [['total', (x) => x.total], ['bar', (x) => x.baratote], ['min', (x) => x.unidades.min], ['fgl', (x) => x.unidades.fgl]]) for (const meta of [95, 100, 105]) {
    const y = await datos(`plan?unidad=${u}&meta=${meta}`), x = elegir(C.planRestante(p, { meta: meta / 100, pronostico: clima.dias }));
    assert.equal(y.resumen.falta_para_la_meta, gs(x.faltante));
    assert.ok(Math.abs(y.dias.reduce((s, z) => s + z.vender, 0) - x.faltante) <= y.dias.length, `plan ${u} ${meta}`);
  }
  assert.equal((await datos('plan')).plan_contra_vendido.tramos.length, 7);
}

// ---------- Cargar ventas: solo lo publicado ----------
{
  const d = await datos('publicacion');
  assert.deepEqual([d.publicado.corte, d.publicado.corte_minorista, d.cortes_del_mes.length], ['2026-12-22', '2026-12-21', 9]);
  assert.equal(d.publicado.ventas_mas_ingresos_fijos, d.publicado.ventas_total + 150e6);
  assert.ok(d.publicado.unidades.every((u) => u.venta > 1e6), 'el borrador no se ve');
  assert.deepEqual(d.publicado.feriados_fineglass, ['2026-12-08', '2026-12-25']);
}

// ---------- Comparativo anual ----------
{
  const x = await portal('anual');
  for (const u of ['total', 'bar', 'min', 'may', 'fgl', 'fbt']) {
    const r = A.resumenAnual(x.meses, x.enCurso, u), d = await datos(`anual?unidad=${u}`);
    assert.deepEqual([d.acumulado.venta, d.acumulado.variacion_anual_pct, d.mejor_mes.mes, d.mejor_mes.venta, d.proyeccion_anual?.monto ?? null], [r.ytd.y, pct(r.varYtd1), `2026-${String(r.mejor.mes).padStart(2, '0')}`, r.mejor.valor, r.proyeccion ? gs(r.proyeccion.total) : null], u);
    assert.deepEqual(d.meses.map((m) => m.venta), r.series[r.anio].map((v) => v ?? null));
  }
  for (const [cmp, a, b] of [['anterior', 0, 1], ['dos_anios_antes', 0, 2], ['entre_anteriores', 1, 2]]) {
    const r = A.resumenAnual(x.meses, x.enCurso, 'total'), t = A.tablaVariaciones(x.meses, 2026 - a, a === 0 ? r.n : 12, 2026 - b), d = await datos(`anual?comparar=${cmp}`);
    assert.deepEqual(d.variaciones_por_unidad.unidades.map((f) => f.acumulado_pct), t.map((f) => pct(f.acumulado)));
  }
  const d = await datos('anual'), m = A.metaAnual(x.meses, x.enCurso, 2026, 0.08);
  assert.deepEqual([d.objetivo_anual[0].confirmado, d.objetivo_anual[1].confirmado, d.objetivo_anual[0].unidades[0].objetivo_anual], [true, false, gs(m[0].meta)]);
}

// ---------- Cierre de mes ----------
for (const mes of [null, MES, '2026-10']) {
  const x = await portal('cierre', mes ? `?mes=${mes}` : ''), d = await datos(`cierre${mes ? `?mes=${mes}` : ''}`), r = C.calcularReporte(x.reporte);
  assert.equal(d.mes, mes || PREVIO); assert.equal(d.completo, !mes);
  const t = d.resultado_por_unidad.at(-1), v = d.completo ? r.total.real : r.total.proyeccion;
  assert.deepEqual([t.unidad, t.resultado, t.cumplimiento_pct, t.diferencia], ['total', gs(v), pct(v / r.total.objetivo), gs(v - r.total.objetivo)]);
  assert.equal(t.ventas + t.ingresos_fijos, t.resultado);
  assert.equal(d.evolucion_de_la_proyeccion.length, x.history.length);
}
assert.equal((await datos('cierre')).resultado_por_unidad.at(-1).situacion, 'Cerca');
assert.equal((await consultar('cierre?mes=2025-01')).status, 404);

// ---------- Sucursales ----------
for (const mes of [MES, PREVIO]) {
  const suc = await portal('sucursales', `?mes=${mes}`), cfg = await portal('sucursales-config', `?mes=${mes}`), { published } = await portal('dashboard');
  const conf = { maestro: cfg.maestro.filas, objetivos: cfg.objetivos.filas, cerradas: cfg.cerradas };
  const cerradas = new Set(conf.cerradas.map((x) => x.sucursal)), res = S.resumirMes(suc.filas);
  const pesos = published.corte.startsWith(mes) ? published.pesos : C.PESOS_MINORISTA, especiales = published.especiales;
  const objetivos = conf.objetivos.filter((o) => !cerradas.has(o.sucursal)), hasta = S.ultimoDiaCompleto(res.dias).fecha;
  const avance = S.avanceSucursales(res, objetivos, hasta, pesos, especiales), alertas = S.alertasSucursales(res, { cerradas });
  const mensual = await (await imp('netlify/lib/sucursal-acceso.mjs')).mensualTodas();
  const q = `mes=${mes}`;

  const re = await datos(`sucursales-resumen?${q}`);
  assert.deepEqual([re.venta_minorista, re.venta_central_mayorista_no_incluida, re.sucursales_con_venta, re.corte], [res.total, res.totalExcluido, res.sucursales.length, hasta]);
  assert.deepEqual(re.serie_diaria.filter((d) => d.venta !== null).map((d) => d.venta), res.dias.map((d) => d.monto));
  if (mes === MES) assert.equal(re.dia_incompleto, HOY);

  // Ranking: las cinco vistas.
  const rk = async (v, extra = '') => (await datos(`ranking-portal?${q}&vista=${v}${extra}`)).sucursales;
  assert.deepEqual(nombres(await rk('top')), nombres(res.sucursales.slice(0, 10)));
  assert.deepEqual(nombres(await rk('bottom')), nombres([...res.sucursales].reverse().slice(0, 10)));
  assert.deepEqual((await rk('riesgo')).map((s) => s.proyeccion_pct), res.sucursales.filter((s) => avance.has(s.sucursal)).map((s) => avance.get(s.sucursal).proyeccionPct).sort((a, b) => a - b).slice(0, 10).map(pct));
  assert.deepEqual(nombres(await rk('mejoran')), nombres(R.mejorasSucursales(res, objetivos, { dias: 7, pesos, especiales }).slice(0, 10)));
  assert.equal((await rk('todas')).length, res.sucursales.length);
  const filtradas = await rk('todas', '&ciudad=ciudad b&supervisor=Supervisor 2');
  assert.ok(filtradas.length && filtradas.every((s) => s.ciudad === 'CIUDAD B' && s.supervisor === 'Supervisor 2'));
  assert.ok(filtradas.every((s) => res.sucursales[s.puesto_en_venta - 1].sucursal === s.sucursal), 'el puesto es el general');

  // Matriz, supervisores y ciudades.
  const cob = R.coberturaMatriz(avance, mensual, mes);
  for (const base of ['anio', 'mes'].filter((b) => cob[b])) {
    const m = R.matrizSucursales(avance, mensual, mes, base), d = await datos(`matriz?${q}&contra=${base}`);
    for (const k of d.cuadrantes) assert.deepEqual(new Set(nombres(k.sucursales)), new Set(nombres(m.filter((p) => p.crecimiento !== null && p.cuadrante === k.cuadrante))), `${mes} ${base} ${k.cuadrante}`);
  }
  assert.deepEqual((await datos(`supervisores?${q}`)).supervisores.map((g) => [g.supervisor, g.venta, g.en_camino, g.ajustadas, g.en_riesgo, g.sin_objetivo, g.proyeccion_pct]),
    R.resumenSupervisores(res, avance, conf.maestro).map((g) => [g.supervisor, g.total, g.verdes, g.amarillas, g.rojas, g.sinObjetivo, pct(g.pct)]));
  assert.deepEqual((await datos(`ciudades?${q}`)).ciudades.map((z) => [z.ciudad, z.venta, z.sucursales]), S.resumenZonas(res, conf.maestro).map((z) => [z.zona, z.total, z.sucursales.length]));

  // Alertas operativas: el número del globito, y distintas de las analíticas.
  const al = await datos(`alertas-portal?${q}`);
  assert.equal(al.total_alertas, alertas.sinVentaReciente.length + alertas.caidas.length);
  assert.deepEqual([nombres(al.sin_venta_reciente), nombres(al.vienen_vendiendo_menos), nombres(al.vienen_creciendo), nombres(al.varios_dias_sin_venta)], [alertas.sinVentaReciente, alertas.caidas, alertas.crecen, alertas.conDiasSinVenta].map(nombres));
  if (mes === MES) { assert.ok(nombres(al.sin_venta_reciente).includes(w.FRENADA) && nombres(al.vienen_vendiendo_menos).includes(w.CAE) && nombres(al.varios_dias_sin_venta).includes(w.SALTEA)); assert.ok(!al.sin_venta_reciente.some((s) => s.sucursal === w.CERRADA)); }

  // Bajo la lupa: mismo alcance y criterio, con el piso de la pantalla y con otro.
  for (const piso of [50, 100]) {
    const L = S.bajoLaLupa(res, { piso: piso * 1e6, mes, hasta, pesos, especiales, cerradas: [...cerradas], nombres: conf.maestro.map((m) => m.sucursal), mensual }), d = await datos(`lupa?${q}&piso=${piso}`);
    assert.deepEqual([nombres(d.proyectan_por_debajo), d.por_debajo, d.siempre_por_debajo, d.sucursales_abiertas], [nombres(L.proyectanBajo), L.proyectanBajo.length, L.proyectanBajo.filter((s) => s.mesesConDato >= 2 && s.mesesBajo === s.mesesConDato).length, L.total]);
    if (!L.cerrado) assert.deepEqual(nombres(d.por_debajo_pero_llegan), nombres(L.soloAcumulado));
  }

  // Ficha de varias, y mapa de calor completo por partes.
  for (const s of res.sucursales.slice(0, 12)) {
    const d = await datos(`ficha?${q}&buscar=${s.sucursal}`), a = avance.get(s.sucursal);
    assert.deepEqual([d.venta, d.dias_con_venta, d.proyeccion_pct, d.ventas_diarias.reduce((t, x) => t + x.venta, 0)], [s.total, s.diasConVenta, a ? pct(a.proyeccionPct) : null, s.total]);
    assert.equal(d.marcas.vende_menos_pct !== null, alertas.caidas.some((x) => x.sucursal === s.sucursal));
  }
  let fila = 1, visto = 0;
  while (fila) { const d = await datos(`calor?${q}&limite=15&desde_fila=${fila}`); for (const s of d.sucursales) { visto += s.ventas.reduce((a, b) => a + b, 0); assert.equal(s.ventas.length, d.fechas.length); } fila = d.siguiente_fila; }
  assert.equal(visto, res.total);
}

// Comparar días: los tres modos, y un mes contra otro.
{
  const suc = await portal('sucursales', `?mes=${MES}`), ant = await portal('sucursales', `?mes=${PREVIO}`);
  const par = S.compararDias(suc.filas, '2026-12-22', suc.filas, '2026-12-15'), d = await datos('comparar');
  assert.deepEqual([d.total.fecha, d.total.contra, d.total.venta, d.total.venta_contra, d.total.variacion_pct], ['2026-12-22', '2026-12-15', par.total.a, par.total.b, pct(par.total.variacion)]);
  const otro = S.compararDias(suc.filas, '2026-12-05', ant.filas, '2026-11-07');
  assert.equal((await datos('comparar?fecha=2026-12-05&contra=2026-11-07')).total.variacion_pct, pct(otro.total.variacion));
  const sab = S.mismoDiaSemana(suc.filas, 6);
  assert.deepEqual((await datos('comparar?modo=mismo_dia&dia=sábado')).total.fechas.map((f) => f.venta), sab.totales);
  const sem = S.ultimasSemanas([...ant.filas, ...suc.filas], '2026-12-22', 4);
  assert.deepEqual((await datos('comparar?modo=semanas')).total.semanas.map((s) => [s.desde, s.venta, s.variacion_pct]), sem.semanas.map((s) => [s.desde, s.total, pct(s.variacion)]));
  assert.deepEqual((await datos('comparar?fecha=2026-12-22&contra=2026-09-01')).total.sin_datos, ['2026-09-01']);
}

// Informe IA: el texto publicado tal cual, los indicadores que arma el portal y si quedó viejo.
{
  const { informe, desactualizado } = await portal('informe', `?mes=${MES}`), d = await datos('informe');
  assert.ok(desactualizado && d.desactualizado && d.aviso);
  for (const linea of informe.texto.split('\n').map((l) => l.replace(/^#+\s*/, '').trim()).filter(Boolean)) assert.ok(d.secciones.some((s) => s.titulo === linea || s.texto.includes(linea)), linea);
  const suc = await portal('sucursales', `?mes=${MES}`), { published } = await portal('dashboard'), clima = await portal('clima', `?mes=${MES}`);
  const prev = await portal('sucursales', `?mes=${PREVIO}`);
  assert.deepEqual(d.indicadores, JSON.parse(JSON.stringify(armarContexto({ mes: MES, filas: suc.filas, published, clima, filasSemanas: [...prev.filas, ...suc.filas] }))));
  assert.equal((await datos(`informe?mes=${PREVIO}`)).desactualizado, false);
  const sin = await datos('informe?mes=2026-10');
  assert.deepEqual([sin.disponible, sin.secciones.length], [false, 0]); assert.deepEqual(sin.meses_con_informe, [PREVIO, MES]);
}

// Tickets: los mismos números de la pantalla, y los filtros.
{
  const { resumenTickets } = await imp('public/js/tickets.js'), { leerConfig, todosLosTickets } = await imp('netlify/lib/tickets.mjs');
  const r = resumenTickets(await todosLosTickets(), await leerConfig()), d = await datos('tickets');
  assert.deepEqual([d.abiertos, d.vencidos, d.urgentes, d.sin_tomar, d.resueltos_30_dias, d.promedio_resolucion_horas], [r.abiertos, r.vencidos, r.urgentes, r.sinTomar, r.resueltos30, 24]);
  for (const a of r.porArea) assert.equal(d.departamentos.find((x) => x.departamento === a.nombre).abiertos, a.abiertos);
  assert.deepEqual([(await datos('tickets?departamento=informática')).total, (await datos('tickets?estado=en_curso')).total, (await datos('tickets?urgencia=baja&estado=en_espera')).total], [4, 1, 1]);
  assert.equal((await consultar('tickets?departamento=nada')).status, 400);
}

// ---------- Catálogo y OpenAPI ----------
const doc = JSON.parse(readFileSync(archivo('docs/consulta-ejecutiva.openapi.json'), 'utf8'));
{
  const d = await datos('catalogo');
  assert.deepEqual(d.consultas.map((x) => x.ruta), Object.keys(TODAS).map((r) => `/api/consulta/${r}`));
  assert.ok(d.consultas.every((x) => x.preguntas.length && x.modulo && x.disponible));
  assert.deepEqual(Object.keys(doc.paths), d.consultas.map((x) => x.ruta));
  assert.deepEqual(Object.keys(PREGUNTAS).sort(), Object.keys(TODAS).sort());
  const ops = Object.values(doc.paths).map((p) => p.get);
  assert.ok(ops.length <= 30, 'ChatGPT acepta hasta 30 consultas');
  assert.equal(new Set(ops.map((o) => o.operationId)).size, ops.length);
  for (const o of ops) { assert.match(o.operationId, /^[A-Za-z]+$/); assert.ok(o.summary.length <= 300 && o.description.length <= 300 && o.parameters.every((p) => p.description.length <= 700), o.operationId); }
  assert.ok(JSON.stringify(doc).length < 9e5);
  assert.ok(!/fza_|Bearer |token=|Privad/.test(JSON.stringify(doc)), 'sin claves ni datos personales');
}
// Toda respuesta cumple su esquema: ningún campo sin describir, ningún tipo ni valor fuera de lo declarado.
function cumple(e, v, donde) {
  const tipos = e.anyOf ? null : [].concat(e.type);
  const tipo = v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v;
  if (e.anyOf) { const x = e.anyOf.find((y) => [].concat(y.type).includes(tipo)); assert.ok(x, `${donde}: ${tipo} no está en el esquema`); return cumple(x, v, donde); }
  assert.ok(tipos.includes(tipo) || (tipo === 'number' && Number.isInteger(v) && tipos.includes('integer')), `${donde}: es ${tipo} y el esquema dice ${tipos}`);
  if (e.enum) assert.ok(e.enum.includes(v), `${donde}: "${v}" no está entre los valores declarados`);
  if (tipo === 'array') for (const x of v) cumple(e.items, x, `${donde}[]`);
  if (tipo === 'object') for (const [k, x] of Object.entries(v)) { const y = e.properties?.[k] || e.additionalProperties; assert.ok(y, `${donde}.${k}: falta en el esquema`); cumple(y, x, `${donde}.${k}`); }
}
// Los casos de ejemplo más cada valor posible de cada parámetro con lista.
const todos = Object.keys(TODAS).flatMap((r) => casosDe(r, doc.paths[`/api/consulta/${r}`].get.parameters));
async function revisarTodo(conCsv) {
  for (const p of todos) {
    const r = p.split('?')[0], x = await consultar(p);
    assert.ok([200, 404].includes(x.status), `${p}: ${x.status} ${x.texto.slice(0, 200)}`);
    assert.ok(x.texto.length < 1e5, `${p}: ${x.texto.length} caracteres`);
    assert.doesNotMatch(x.texto, /Privad|0981000000|"por":"Pers|pinHash|fza_/, p);
    if (x.data.datos) cumple(doc.paths[`/api/consulta/${r}`].get.responses[200].content['application/json'].schema, x.data, r);
    if (conCsv && x.status === 200) { const y = await consultar(`${p}${p.includes('?') ? '&' : '?'}formato=csv`); assert.equal(y.status, 200, p); assert.match(y.headers.get('content-type'), /csv/); assert.doesNotMatch(y.texto, /Privad|0981000000|\[object/, p); }
  }
}
await revisarTodo(true);

// ---------- Permisos y pedidos mal hechos ----------
for (const r of Object.keys(PANTALLAS)) {
  assert.equal((await consultar(r, { ci: null })).status, 401, r);
  assert.equal((await consultar(r, { headers: { authorization: 'Bearer fza_mala' } })).status, 401, r);
  assert.equal((await consultar(`${r}?cuidad=x`)).status, 400, r);
}
for (const p of ['plan?meta=120', 'plan?unidad=xx', 'ranking-portal?vista=__proto__', 'matriz?contra=x', 'lupa?piso=0', 'comparar?fecha=2026-13-01', 'comparar?modo=semanas&fecha=2026-12-01', 'anual?comparar=constructor', 'calor?limite=500', 'ficha', 'lupa?mes=2026-13']) assert.equal((await consultar(p)).status, 400, p);
for (const p of ['lupa?mes=2020-01', 'supervisores?supervisor=nadie', 'calor?ciudad=nada', 'publicacion?mes=2020-01', 'ficha?buscar=zzz']) assert.equal((await consultar(p)).status, 404, p);

// Consultar no cambia nada del portal, y lo leído es siempre de una misma publicación.
{
  const mem = globalThis.__blobsPrueba, foto = () => JSON.stringify([...mem].filter(([k]) => !k.startsWith('consulta-')));
  const antes = foto(); for (const r of Object.keys(PANTALLAS)) await consultar(r === 'ficha' ? 'ficha?buscar=sucursal 3' : r); assert.equal(foto(), antes);
  globalThis.__demoraBlobs = 30;
  const saliendo = consultar('dashboard');
  await new Promise((ok) => setTimeout(ok, 100));
  const p = await getJSON('published'), nuevo = { ...p, real: { ...p.real, may: 7777e6 } };
  await setJSON('published', nuevo);
  const x = (await saliendo).data; globalThis.__demoraBlobs = 0;
  assert.equal(x.datos.unidades.find((u) => u.unidad === 'may').venta, 7777e6);
  assert.equal(x.version, (await consultar('resumen')).data.version);
  assert.equal((await consultar('resumen')).data.datos.empresa.unidades.find((u) => u.unidad === 'may').venta, 7777e6);
}
// Recién instalado, sin datos: mensajes claros, nunca un error interno.
{
  const mem = globalThis.__blobsPrueba, copia = new Map(mem), users = mem.get('users');
  mem.clear(); mem.set('users', users); await setJSON('consulta-sello', { rev: 'vacio' });
  for (const r of Object.keys(TODAS)) { const x = await consultar(['ficha', 'sucursal'].includes(r) ? `${r}?buscar=x` : r); assert.ok([200, 404].includes(x.status), `${r} sin datos: ${x.status} ${x.texto.slice(0, 160)}`); }
  mem.clear(); for (const [k, v] of copia) mem.set(k, v); await setJSON('consulta-sello', { rev: 'de vuelta' });
}

// ---------- Tamaño y tiempo: 150 sucursales, 80 ms por lectura de Blobs ----------
await sembrar(150);
await revisarTodo(false);
{
  globalThis.__demoraBlobs = 80;
  const tiempos = {};
  for (const r of Object.keys(TODAS)) {
    const t = performance.now(), x = await consultar(r + dir(CASOS[r][0]));
    tiempos[r] = { ms: Math.round(performance.now() - t), caracteres: x.texto.length };
    assert.ok(tiempos[r].ms < 2000, `${r}: ${tiempos[r].ms} ms`);
  }
  globalThis.__demoraBlobs = 0;
  if (process.env.TIEMPOS) console.table(tiempos);
}
await revision.catch((err) => assert.fail(err.stderr || err.message));
console.log(`consultas de pantallas: todas las pruebas pasaron (${todos.length} consultas contra su esquema)`);
