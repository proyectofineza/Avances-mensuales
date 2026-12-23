// Exportación para inteligencia artificial: todas las tablas de la Consulta ejecutiva juntas, de una misma versión.
// armar() devuelve { metadata, tablas }; de ahí salen el JSON, el Excel, los CSV y la página HTML. Funciones puras.
import { RUTAS, aCsv, fila, pct, ultimoCerrado } from './consulta-datos.mjs';
import { comparar, concentracion, porDiaSemana, porUnidad, tendencia } from './consulta-analisis.mjs';
import { xlsx, zip } from './planilla.mjs';

export const MODOS = ['resumen', 'completo'];
const MAX_JSON = 4.2e6; // una respuesta de Netlify Functions admite 6 MB: margen para el resto del archivo
const suma = (l, k) => l.reduce((t, x) => t + (x[k] || 0), 0);
// Fecha y hora ISO 8601 con el huso de Asunción.
const local = (iso) => {
  if (!iso) return null;
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Asuncion', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZoneName: 'longOffset' }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}${p.timeZoneName.replace('GMT', '') || 'Z'}`;
};
const limpia = (o, ...fuera) => Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith('_') && !fuera.includes(k)));

export const NO_DISPONIBLES = ['Cantidad de transacciones', 'Ticket promedio', 'Unidades vendidas', 'Margen bruto', 'Rentabilidad y costos', 'Ventas por categoría', 'Ventas por producto', 'Fecha de apertura (se informa el primer mes con venta)', 'Ventas diarias de Mayorista, Fineglass y Fineboats'];

const DICCIONARIO = [
  ['venta', 'Venta en guaraníes exactos. En un mes sin cerrar llega hasta el último día completo.', 'Suma de las ventas diarias, o planilla mensual'],
  ['tipo_venta', '"cierre" si el mes terminó; "parcial" si falta. Una parcial no se compara con un mes completo.', ''],
  ['objetivo', 'Objetivo del mes cargado en el portal', ''],
  ['avance_pct', 'Venta sobre objetivo', 'venta / objetivo × 100'],
  ['proyeccion', 'Estimación al cierre del mes, con la fórmula del portal', 'Minorista y sucursales: venta / peso de los días transcurridos (cada día de la semana y fecha especial pesa distinto). Resto: venta / días operados × días del mes'],
  ['proyeccion_pct', 'Cumplimiento proyectado', 'proyeccion / objetivo × 100'],
  ['brecha', 'Diferencia con el objetivo; negativa = falta', '(proyección, o venta si cerró) − objetivo'],
  ['falta_para_objetivo', 'Lo que falta vender desde hoy', 'objetivo − venta, mínimo 0'],
  ['venta_diaria_necesaria', 'Lo que hay que vender por día para llegar', 'falta_para_objetivo / días restantes'],
  ['variacion_anual_pct', 'Contra el mismo mes, completo, del año anterior', '(proyección, o venta si cerró) / venta del año anterior − 1'],
  ['diferencia', 'Impacto en guaraníes contra el mismo período del año anterior', 'venta − venta_anio_anterior'],
  ['acumulado_*', 'Meses cerrados del año contra los mismos del año anterior', 'Vacío si falta algún mes de un lado'],
  ['parte_de_la_perdida_pct', 'Cuánto de la pérdida total de las mismas sucursales es de esta', 'diferencia / suma de diferencias negativas × 100'],
  ['explica_el_80', 'Entra en el grupo que junta el 80% de la pérdida (Pareto)', 'De mayor a menor pérdida, hasta pasar 80%'],
  ['mismas_sucursales', 'Same Store Sales: solo las abiertas y con venta completa en los dos períodos', 'Aperturas y cierres van aparte'],
  ['meses_seguidos_en_caida', 'Meses cerrados seguidos vendiendo menos que el mes anterior', 'Influye la temporada: mirarlo junto con meses_seguidos_bajo_anio_anterior'],
  ['en_recuperacion', 'Dos o más meses cerrados seguidos sobre el año anterior, después de haber estado por debajo', ''],
  ['tendencia', 'crecimiento, caida o estable', 'Últimos 3 meses cerrados contra los mismos del año anterior; hasta 2% es estable'],
  ['contra_promedio_pct', 'Últimos 3 meses cerrados contra su promedio anterior', 'promedio de 3 / promedio de los 12 anteriores − 1 (al menos 6)'],
  ['participacion_pct', 'Parte de la venta de todas las sucursales del mes', 'venta / total × 100'],
  ['referencial', 'Fineboats: su proyección es solo orientativa', ''],
  ['estado', 'activa, cerrada o sin_movimiento. Las cerradas no entran en los rankings y conservan su historial', ''],
].map(([indicador, definicion, formula]) => ({ indicador, definicion, formula }));

function pedir(c, r, q) {
  try { return RUTAS[r].fn(c, q, {}); } catch { return null; } // sin datos para esa consulta: la tabla queda vacía
}

export function armar(g, { modo = 'resumen', diarios = {} } = {}) {
  const { c } = g;
  const completo = modo === 'completo';
  const mes = c.mes_sucursales, tope = ultimoCerrado(c);
  const anio = (tope || c.mes_en_curso).slice(0, 4);
  const p = tope ? { desde: `${anio}-01`, hasta: tope } : null;
  const empresa = pedir(c, 'resumen', {}).datos.empresa;
  const analisis = p ? pedir(c, 'analisis', { ...p }) : null;
  const tablas = [];
  const tabla = (id, titulo, filas, nota = '') => tablas.push({ id, titulo, nota, filas });

  // Sucursales: identificación, mes, día a día, acumulado y tendencia en una sola fila.
  const filasMes = mes ? c.sucursales.map((s) => fila(c, s, mes)) : [];
  const totalMes = suma(filasMes, 'venta');
  const comp = p ? comparar(c, p, c.sucursales) : [];
  const porId = new Map(comp.map((x) => [x.sucursal_id, x]));
  const perdida = concentracion(comp.filter((x) => x.grupo === 'mismas_sucursales'), (x) => -x.diferencia);
  const parte = new Map(perdida.filas.map((f) => [f.x.sucursal_id, f]));
  const sucursales = c.sucursales.map((s, i) => {
    const f = filasMes[i], a = porId.get(s.id), t = tendencia(c, s);
    return {
      ...(f ? limpia(f, 'avisos', 'mes', 'tipo_venta', 'base_comparacion', 'situacion', 'venta_cargada') : { sucursal_id: s.id, sucursal: s.nombre, estado: s.estado, ciudad: s.ciudad, supervisor: s.supervisor }),
      unidad: 'Baratote Minorista', canal: s.canal, primer_mes_con_venta: s.primer_mes, fecha_cierre: s.fecha_cierre, participacion_pct: f?.venta != null && totalMes ? pct(f.venta / totalMes) : null,
      ...(s.dia && s.estado !== 'cerrada' ? limpia(s.dia, 'dia') : {}),
      acumulado_anio: a?.venta ?? null, acumulado_anio_anterior: a?.venta_anio_anterior ?? null, acumulado_diferencia: a?.diferencia ?? null, acumulado_variacion_pct: a?.variacion_pct ?? null,
      ...limpia(t, 'hasta_mes'),
    };
  });

  // ---- Resumen ejecutivo ----
  const an = analisis?.datos;
  const anual = pedir(c, 'empresa', { anio: c.mes_en_curso.slice(0, 4) })?.datos.resumen || [];
  const cierreAnual = anual.find((x) => x.unidad === 'total')?.proyeccion_anual;
  const r = [];
  const dato = (indicador, valor, unidad = 'Gs.', detalle = '') => r.push({ indicador, valor: valor ?? null, unidad, detalle });
  if (empresa) {
    const t = empresa.total_con_ingresos_fijos, v = empresa.total_ventas, al = `Mes ${empresa.mes}, corte ${empresa.corte}`;
    dato('Objetivo general del mes', t.objetivo, 'Gs.', al);
    dato('Ingresos acumulados (ventas + ingresos fijos)', t.monto, 'Gs.', al);
    dato('Ventas acumuladas (sin ingresos fijos)', v.venta, 'Gs.', al);
    dato('Ingresos fijos (no son ventas)', empresa.ingresos_fijos.total);
    dato('Proyección general al cierre (con ingresos fijos)', t.proyeccion);
    dato('Cumplimiento proyectado general', t.proyeccion_pct, '%');
    dato('Brecha proyectada general', t.brecha_proyectada, 'Gs.', 'Negativa: falta para el objetivo');
    dato('Venta diaria necesaria para llegar al objetivo', t.venta_diaria_necesaria, 'Gs. por día', `Faltan ${t.dias_restantes} días. Descuenta los ingresos fijos`);
    for (const u of [...empresa.unidades, empresa.baratote]) dato(`Cumplimiento proyectado de ${u.nombre}`, u.proyeccion_pct, '%', u.referencial ? 'Referencial' : '');
  }
  dato('Cierre anual estimado (ventas)', cierreAnual?.monto, 'Gs.', cierreAnual?.variacion_anual_pct != null ? `${cierreAnual.variacion_anual_pct}% contra el año anterior` : '');
  if (an) {
    dato('Pérdida de las mismas sucursales en el año', an.perdida.total === null ? null : -an.perdida.total || 0, 'Gs.', `${p.desde} a ${p.hasta}${an.perdida.total === null ? '' : `, ${an.perdida.sucursales_en_caida} sucursales en caída`}. ${an.aviso || ''}`.trim());
    dato('Sucursales que explican el 80% de la pérdida', an.perdida.sucursales_que_explican_80, 'sucursales');
    dato('Variación de las mismas sucursales', an.mismas_sucursales.grupos[0].variacion_pct, '%', 'Sin aperturas ni cierres');
    dato('Sucursales con tres meses o más en caída', an.tres_meses_en_caida.length, 'sucursales');
    dato('Sucursales en recuperación', an.en_recuperacion.length, 'sucursales');
  }
  for (const [e, n] of [['activa', 'activas'], ['cerrada', 'cerradas'], ['sin_movimiento', 'sin movimiento']]) dato(`Sucursales ${n}`, c.sucursales.filter((s) => s.estado === e).length, 'sucursales');
  tabla('resumen_ejecutivo', 'Resumen ejecutivo', r);

  // ---- Unidades ----
  const actual = empresa ? [...empresa.unidades, empresa.baratote, empresa.total_ventas].map((x) => ({ mes: empresa.mes, corte: empresa.corte, concepto: 'ventas', ...x })) : [];
  if (empresa) {
    const t = empresa.total_con_ingresos_fijos;
    actual.push(...empresa.ingresos_fijos.detalle.map((x) => ({ mes: empresa.mes, corte: empresa.corte, concepto: 'ingreso fijo', unidad: null, nombre: x.nombre, venta: x.monto })));
    actual.push({ mes: empresa.mes, corte: empresa.corte, concepto: 'ventas + ingresos fijos', unidad: null, nombre: 'Fineza consolidado', venta: t.monto, tipo_venta: t.tipo_venta, objetivo: t.objetivo, avance_pct: t.avance_pct, proyeccion: t.proyeccion, proyeccion_pct: t.proyeccion_pct, brecha_proyectada: t.brecha_proyectada, falta_para_objetivo: t.falta_para_objetivo, dias_restantes: t.dias_restantes, venta_diaria_necesaria: t.venta_diaria_necesaria });
  }
  tabla('unidades_negocio', 'Unidades de negocio, mes publicado', actual, 'Baratote es Mayorista más Minorista, y Total las incluye: no sumarlos otra vez. Los ingresos fijos no son ventas.');
  const mesesU = [...new Set([...Object.keys(c.empresa.cerrados), ...(empresa ? [empresa.mes] : [])])].sort();
  const historicoU = [];
  // La consulta de unidades acepta hasta 60 meses juntos: se pide por año.
  for (const a of [...new Set(mesesU.map((m) => m.slice(0, 4)))].slice(completo ? 0 : -3)) historicoU.push(...(pedir(c, 'empresa', { anio: a, formato: 'csv' })?.tabla || []));
  tabla('unidades_historico_mensual', `Unidades de negocio, mes por mes${completo ? '' : ' (últimos tres años)'}`, historicoU.map((x) => limpia(x, 'corte')));
  tabla('unidades_contribucion', 'Contribución de cada unidad al crecimiento o la caída del año', porUnidad(c), 'Solo meses cerrados y completos en los dos años; los que no, figuran en meses_excluidos. El aporte está en puntos de la variación total.');

  // ---- Sucursales y su historia ----
  tabla('sucursales', `Sucursales, todas${mes ? `, mes ${mes}` : ''}`, sucursales, 'Una fila por sucursal: mes, día a día, acumulado del año (meses cerrados) y tendencia.');
  const meses = Object.keys(c.meses).sort();
  if (completo) tabla('ventas_mensuales', 'Ventas mensuales por sucursal, toda la historia', (pedir(c, 'historico', {})?.tabla || []).map((x) => limpia(x, 'ciudad', 'supervisor', 'estado')), 'La ciudad y el supervisor de cada sucursal_id están en la tabla sucursales.');
  else {
    const ult = meses.slice(-13);
    tabla('ventas_mensuales', 'Ventas mensuales por sucursal, últimos 13 meses', c.sucursales.map((s) => ({ sucursal_id: s.id, sucursal: s.nombre, ...Object.fromEntries(ult.map((m) => [m, fila(c, s, m).venta])) })), `Una columna por mes. ${mes && c.meses[mes].estado !== 'cerrado' ? `${mes} es parcial.` : ''}`);
  }
  tabla('ventas_diarias', '', []); // se completa abajo: es la más grande
  tabla('comparativos_interanuales', p ? `Cada sucursal, ${p.desde} a ${p.hasta} contra el año anterior` : 'Comparativo interanual', comp.map((x) => { const f = parte.get(x.sucursal_id); return { ...x, parte_de_la_perdida_pct: f ? pct(f.parte) : null, acumulado_perdida_pct: f ? pct(f.acumulado) : null, explica_el_80: f?.en80 ?? false }; }).sort((a, b) => (a.diferencia ?? 0) - (b.diferencia ?? 0)), `De la mayor pérdida al mayor crecimiento en guaraníes. Solo meses cerrados. ${an?.aviso || ''}`.trim());
  tabla('mismas_sucursales', 'Mismas sucursales (Same Store Sales), aperturas y cierres', an ? an.mismas_sucursales.grupos.map((x) => ({ desde: p.desde, hasta: p.hasta, ...x })) : []);

  // ---- Objetivos y proyecciones ----
  const objS = (m) => c.sucursales.map((s) => fila(c, s, m)).filter((x) => x.objetivo).map((x) => ({ mes: m, ambito: 'sucursal', id: x.sucursal_id, nombre: x.sucursal, estado_mes: x.estado_mes, venta: x.venta, objetivo: x.objetivo, cumplimiento_pct: x.estado_mes === 'cerrado' ? x.avance_pct : x.proyeccion_pct, brecha: x.brecha }));
  tabla('objetivos', 'Cumplimiento de objetivos', [
    ...historicoU.filter((x) => x.objetivo).map((x) => ({ mes: x.mes, ambito: 'unidad', id: x.unidad, nombre: x.nombre, estado_mes: x.estado_mes, venta: x.venta, objetivo: x.objetivo, cumplimiento_pct: x.estado_mes === 'cerrado' ? x.avance_pct : x.proyeccion_pct, brecha: x.brecha })),
    ...(completo ? meses : mes ? [mes] : []).flatMap(objS),
  ], 'En un mes sin cerrar, el cumplimiento y la brecha usan la proyección.');
  tabla('proyecciones', 'Proyecciones al cierre', [
    ...(empresa ? [...empresa.unidades, empresa.baratote, empresa.total_ventas].map((x) => ({ periodo: empresa.mes, ambito: 'unidad', nombre: x.nombre, corte: x.corte, vendido: x.venta, proyeccion: x.proyeccion, objetivo: x.objetivo, proyeccion_pct: x.proyeccion_pct, brecha: x.brecha_proyectada, venta_diaria_necesaria: x.venta_diaria_necesaria })) : []),
    ...anual.filter((x) => x.proyeccion_anual).map((x) => ({ periodo: c.mes_en_curso.slice(0, 4), ambito: 'unidad, cierre anual', nombre: x.nombre, corte: c.corte_empresa, vendido: x.acumulado_cerrado?.venta ?? null, proyeccion: x.proyeccion_anual.monto, objetivo: null, proyeccion_pct: null, brecha: null, venta_diaria_necesaria: null })),
    ...filasMes.filter((x) => x.proyeccion !== null).map((x) => ({ periodo: x.mes, ambito: 'sucursal', nombre: x.sucursal, corte: x.corte, vendido: x.venta, proyeccion: x.proyeccion, objetivo: x.objetivo, proyeccion_pct: x.proyeccion_pct, brecha: x.brecha, venta_diaria_necesaria: x.venta_diaria_necesaria })),
  ], 'En el cierre anual, "vendido" son los meses cerrados.');

  // ---- Supervisores y ciudades: el mes y el acumulado del año ----
  for (const [id, por] of [['supervisores', 'supervisor'], ['ciudades', 'ciudad']]) {
    const m = mes ? pedir(c, 'ranking', { tipo: 'ventas', por, mes })?.tabla || [] : [];
    const a = new Map();
    for (const x of comp.filter((y) => y.estado === 'activa')) {
      const g = a.get(x[por]) || a.set(x[por], { sucursales: 0, comparables: 0, venta: 0, diferencia: 0, anterior: 0 }).get(x[por]);
      g.sucursales++; g.venta += x.venta || 0;
      if (x.grupo === 'mismas_sucursales') { g.comparables++; g.diferencia += x.diferencia; g.anterior += x.venta_anio_anterior; }
    }
    const nombres = [...new Set([...m.map((x) => x[por]), ...a.keys()])];
    tabla(id, `${id === 'ciudades' ? 'Ciudades' : 'Supervisores'}, solo sucursales activas`, nombres.map((n) => {
      const x = m.find((y) => y[por] === n), y = a.get(n);
      return {
        [por]: n, sucursales: (x || y).sucursales, mes, venta: x?.venta ?? null, proyeccion: x?.proyeccion ?? null, objetivo: x?.objetivo ?? null, cumplimiento_pct: x?.cumplimiento_pct ?? null, brecha: x?.brecha ?? null, variacion_anual_pct: x?.variacion_anual_pct ?? null,
        acumulado_anio: y?.venta ?? null, acumulado_diferencia: y?.comparables ? y.diferencia : null, acumulado_variacion_pct: y?.anterior > 0 ? pct(y.diferencia / y.anterior) : null, sucursales_comparables: y?.comparables ?? null,
      };
    }).sort((x, y) => (x.acumulado_diferencia ?? 0) - (y.acumulado_diferencia ?? 0)), 'De la mayor pérdida al mayor crecimiento acumulado. La variación usa solo sucursales con los dos años completos.');
  }

  // ---- Rankings ----
  const rk = [];
  const poner = (ranking, periodo, l, valor, unidad) => l.slice(0, completo ? undefined : 20).forEach((x, i) => rk.push({ ranking, periodo, puesto: i + 1, sucursal_id: x.sucursal_id, sucursal: x.sucursal, ciudad: x.ciudad, supervisor: x.supervisor, valor: x[valor], unidad }));
  const deRanking = (tipo, titulo, campo, unidad, q, periodo) => poner(titulo, periodo, pedir(c, 'ranking', { tipo, ...q })?.tabla || [], campo, unidad);
  if (mes) {
    const cerrado = c.meses[mes].estado === 'cerrado', v = cerrado ? 'venta' : 'proyeccion', q = { mes };
    deRanking('ventas', 'Mayores ventas del mes', 'venta', 'Gs.', q, mes); deRanking('menor_venta', 'Menores ventas del mes', 'venta', 'Gs.', q, mes);
    deRanking('cumplimiento', `Mejor cumplimiento del objetivo${v === 'venta' ? '' : ' (proyectado)'}`, 'cumplimiento_pct', '%', q, mes); deRanking('menor_cumplimiento', `Menor cumplimiento del objetivo${v === 'venta' ? '' : ' (proyectado)'}`, 'cumplimiento_pct', '%', q, mes);
    deRanking('brecha', 'Mayor brecha con el objetivo', 'brecha', 'Gs.', q, mes);
    poner('Sin venta en el mes', mes, filasMes.filter((x) => x.estado === 'activa' && !x.venta).map((x) => ({ ...x, venta: 0 })), 'venta', 'Gs.');
  }
  if (p) {
    const per = `${p.desde} a ${p.hasta}`;
    const mismas = comp.filter((x) => x.grupo === 'mismas_sucursales');
    for (const [campo, unidad, como] of [['diferencia', 'Gs.', 'en guaraníes'], ['variacion_pct', '%', 'porcentual']]) {
      poner(`Mayor caída ${como}`, per, mismas.filter((x) => x[campo] < 0).sort((a, b) => a[campo] - b[campo]), campo, unidad);
      poner(`Mayor crecimiento ${como}`, per, mismas.filter((x) => x[campo] > 0).sort((a, b) => b[campo] - a[campo]), campo, unidad);
    }
    const act = sucursales.filter((x) => x.estado === 'activa');
    const top = (k, f, d = -1) => act.filter(f).sort((a, b) => d * (a[k] - b[k]));
    poner('Meses seguidos en caída (3 o más)', `hasta ${tope}`, top('meses_seguidos_en_caida', (x) => x.meses_seguidos_en_caida >= 3), 'meses_seguidos_en_caida', 'meses');
    poner('En recuperación sostenida', `hasta ${tope}`, top('meses_seguidos_sobre_anio_anterior', (x) => x.en_recuperacion), 'meses_seguidos_sobre_anio_anterior', 'meses');
    poner('Por debajo de su promedio histórico', `hasta ${tope}`, top('contra_promedio_pct', (x) => x.contra_promedio_pct < 0, 1), 'contra_promedio_pct', '%');
  }
  tabla('rankings', `Rankings de sucursales activas${completo ? ', completos' : ', primeros 20 puestos'}`, rk);
  tabla('dias_de_la_semana', 'Venta por día de la semana, total de sucursales', porDiaSemana(c, Object.keys(c.dia_semana).sort().slice(-3)), `Días completos de ${Object.keys(c.dia_semana).sort().slice(-3).join(', ') || 'ningún mes'}.`);
  tabla('alertas', 'Alertas comerciales y de datos', pedir(c, 'alertas', {})?.tabla || []);

  // ---- Calidad de los datos ----
  const ESTADO = { cerrado: 'Mes cerrado', en_curso: 'Mes en curso', parcial: 'Carga incompleta' };
  const cal = [];
  const control = (que, estado, detalle) => cal.push({ control: que, estado, detalle });
  control('Corte de las unidades', c.corte_empresa ? 'ok' : 'sin datos', c.corte_empresa ? `${c.corte_empresa}${c.corte_minorista !== c.corte_empresa ? `. Minorista, a día cerrado: ${c.corte_minorista}` : ''}` : 'No hay nada publicado');
  control('Corte de las sucursales', c.corte_sucursales ? 'ok' : 'sin datos', `${c.corte_sucursales || 'Sin datos'}${mes && c.meses[mes].dia_incompleto ? `. El ${c.meses[mes].dia_incompleto} es un día parcial y no se cuenta` : ''}`);
  if (c.corte_minorista && c.corte_sucursales && c.corte_minorista !== c.corte_sucursales) control('Fechas de corte', 'revisar', `Minorista al ${c.corte_minorista} y sucursales al ${c.corte_sucursales}`);
  const k = c.conciliacion;
  if (k) {
    control('Minorista: Dashboard contra Sucursales', Math.abs(k.diferencia_puntos) >= 0.1 ? 'revisar' : 'ok', `Dashboard proyecta ${k.dashboard.proyeccion_pct}% (corte ${k.dashboard.corte}, venta ${k.dashboard.venta}) y Sucursales ${k.sucursales.proyeccion_pct}% (corte ${k.sucursales.corte}, venta ${k.sucursales.venta}): ${k.diferencia_puntos} puntos`);
    k.causas.forEach((x) => control('Causa de esa diferencia', x.puntos ? 'explica' : 'no influye', `${x.causa}: ${x.puntos} puntos`));
  }
  for (const m of (completo ? meses : meses.slice(-13)).slice().reverse()) control(`Sucursales ${m}`, ESTADO[c.meses[m].estado] || c.meses[m].estado, `Fuente: ${c.meses[m].fuente}${c.meses[m].dias_cargados ? `, ${c.meses[m].dias_cargados} de ${c.meses[m].dias_mes} días cargados` : ''}`);
  NO_DISPONIBLES.forEach((x) => control(x, 'no disponible', 'El portal no tiene este dato. No se estima.'));
  tabla('calidad_datos', 'Calidad e integridad de los datos', cal);
  tabla('diccionario_indicadores', 'Diccionario de indicadores', DICCIONARIO);
  tabla('guia_de_preguntas', 'Dónde está cada respuesta', [
    ['Sucursales que más cayeron, cuánto dinero es y cuáles explican el 80%', 'comparativos_interanuales'], ['Supervisor con mayor deterioro', 'supervisores (acumulado_diferencia)'], ['Ciudades que crecen', 'ciudades (acumulado_variacion_pct)'],
    ['Tres meses seguidos en caída y sucursales en recuperación', 'rankings'], ['Cuánto vender por día para el objetivo y cierre anual estimado', 'resumen_ejecutivo y proyecciones'],
    ['Qué sucursales requieren intervención', 'alertas (nivel alto) y sucursales (proyeccion_pct, acumulado_diferencia, tendencia)'], ['Evolución de cada unidad en tres años', 'unidades_historico_mensual'], ['Bajo desempeño', 'sucursales y rankings. No hay costos: no se puede hablar de rentabilidad'],
  ].map(([pregunta, tabla_]) => ({ pregunta, tabla: tabla_ })));

  // ---- Ventas diarias ----
  const diaria = tablas.find((t) => t.id === 'ventas_diarias');
  const ids = new Map(c.sucursales.map((s) => [s.nombre, s.id]));
  const mesesD = Object.keys(c.dia_semana).sort();
  if (completo) {
    const partes = [];
    for (const m of mesesD.slice().reverse()) {
      const l = (diarios[m] || []).filter((x) => ids.has(x.sucursal)).map((x) => ({ fecha: x.fecha, sucursal_id: ids.get(x.sucursal), venta: x.monto })).sort((a, b) => a.fecha.localeCompare(b.fecha) || a.sucursal_id.localeCompare(b.sucursal_id));
      partes.unshift(l);
    }
    diaria.titulo = 'Ventas diarias por sucursal, todos los meses cargados por día';
    diaria.nota = `El nombre de cada sucursal_id está en la tabla sucursales. Días parciales: ${mesesD.map((m) => c.meses[m].dia_incompleto).filter(Boolean).join(', ') || 'ninguno'}.`;
    diaria.filas = partes.flat();
  } else {
    diaria.titulo = `Venta total por día de las sucursales${mes ? `, ${mes}` : ''}`;
    diaria.nota = 'Resumen: el detalle de cada sucursal está en el consolidado completo.';
    const dias = new Map();
    for (const x of diarios[mes] || []) if (ids.has(x.sucursal)) { const d = dias.get(x.fecha) || { fecha: x.fecha, venta: 0, sucursales_con_venta: 0 }; d.venta += x.monto; if (x.monto > 0) d.sucursales_con_venta++; dias.set(x.fecha, d); }
    diaria.filas = [...dias.values()].sort((a, b) => a.fecha.localeCompare(b.fecha)).map((d) => ({ ...d, dia_completo: d.fecha <= (c.meses[mes].corte_diario || '') }));
  }

  const metadata = {
    empresa: 'FINEZA S.A.', contenido: 'Consulta ejecutiva: información comercial consolidada', modo, publicacion: g.version, publicado_en: local(c.publicado_en), generado: local(g.generado), zona_horaria: 'America/Asuncion', moneda: 'PYG', montos: 'Guaraníes enteros, sin redondear',
    corte_empresa: c.corte_empresa, corte_minorista: c.corte_minorista, corte_sucursales: c.corte_sucursales, mes_en_curso: c.mes_en_curso, ...(g.desactualizado ? { desactualizado: true } : {}),
    periodos: { sucursales_mensual: meses.length ? { desde: meses[0], hasta: meses.at(-1) } : null, sucursales_diario: mesesD, unidades: mesesU.length ? { desde: mesesU[0], hasta: mesesU.at(-1) } : null },
    integridad: cal.some((x) => x.estado === 'revisar') ? 'con observaciones (ver calidad_datos)' : 'sin observaciones',
    aclaraciones: ['Un dato vacío (null) significa sin dato, no cero.', 'Un mes en curso nunca es un cierre: sus comparaciones usan la proyección.', 'Los ingresos fijos no son ventas.', 'No hay costos: estos datos no permiten hablar de rentabilidad.'],
  };
  return { metadata, tablas };
}

const columnasDe = (t) => [...new Set(t.filas.flatMap((f) => Object.keys(f)))];
const enFilas = (t, cols) => t.filas.map((f) => cols.map((k) => f[k] ?? null));

// Todas las tablas como { columnas, filas }: ocupa la mitad que repetir el nombre de cada campo.
export function aJson({ metadata, tablas }) {
  const out = { metadata: { ...metadata, formato: 'Cada tabla trae "columnas" y "filas" (cada fila en el mismo orden que las columnas).', indice: null } };
  const indice = [];
  for (const t of tablas) {
    const columnas = columnasDe(t);
    let filas = enFilas(t, columnas);
    let nota = t.nota;
    if (t.id === 'ventas_diarias') {
      // Si no entra en una respuesta, quedan los meses más nuevos y el índice dice de dónde bajar el resto.
      const otras = tablas.filter((x) => x !== t).reduce((n, x) => n + JSON.stringify(enFilas(x, columnasDe(x))).length, 0);
      const porFila = filas.length ? JSON.stringify(filas.slice(0, 500)).length / Math.min(filas.length, 500) : 0;
      const entran = Math.floor((MAX_JSON - otras) / (porFila * 1.05));
      if (filas.length > entran) {
        const mesesT = [...new Set(t.filas.map((f) => f.fecha.slice(0, 7)))].sort().reverse();
        let n = 0; const van = [];
        for (const m of mesesT) { const x = t.filas.filter((f) => f.fecha.startsWith(m)).length; if (n + x > entran) break; n += x; van.push(m); }
        filas = filas.filter((f) => van.includes(f[0].slice(0, 7)));
        mesesT.filter((m) => !van.includes(m)).forEach((m) => indice.push({ tabla: `ventas_diarias ${m}`, registros: t.filas.filter((f) => f.fecha.startsWith(m)).length, incluida: false, ruta: `/api/consulta/historico?detalle=diario&mes=${m}&formato=csv` }));
        nota = `${nota} Por tamaño, acá van solo ${van.at(-1) || 'ninguno'} en adelante; el Excel y el CSV los traen todos.`;
      }
    }
    indice.push({ tabla: t.id, registros: filas.length, incluida: true });
    out[t.id] = { titulo: t.titulo, ...(nota ? { nota: nota.trim() } : {}), registros: filas.length, columnas, filas };
  }
  out.metadata.indice = indice;
  return JSON.stringify(out);
}

export const textoDe = (v) => (Array.isArray(v) ? v.map((x) => (typeof x === 'object' ? JSON.stringify(x) : x)).join(' · ') : v && typeof v === 'object' ? Object.entries(v).map(([k, x]) => `${k}: ${textoDe(x)}`).join(', ') : v);
const portada = ({ metadata, tablas }) => [...Object.entries(metadata).map(([dato, valor]) => ({ dato, valor: textoDe(valor) })), ...tablas.map((t) => ({ dato: `tabla ${t.id}`, valor: `${t.titulo} · ${t.filas.length} registros${t.nota ? ` · ${t.nota}` : ''}` }))];

export function aExcel(x) {
  const hojas = [{ id: 'metadata', filas: portada(x) }, ...x.tablas].map((t) => { const columnas = columnasDe(t); return { nombre: t.id, columnas: columnas.length ? columnas : ['sin datos'], filas: enFilas(t, columnas) }; });
  return xlsx(hojas, new Date(x.metadata.generado));
}
export const aZip = (x) => zip([['00-metadata.csv', aCsv(portada(x))], ...x.tablas.map((t, i) => [`${String(i + 1).padStart(2, '0')}-${t.id}.csv`, aCsv(t.filas)])], new Date(x.metadata.generado));

// ---- Página HTML: tablas simples, sin scripts, para leerla entera ----
export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const num = new Intl.NumberFormat('es-PY', { maximumFractionDigits: 2, useGrouping: 'always' });
export const celda = (v) => (v === null || v === undefined || v === '' ? '<td>—</td>' : typeof v === 'number' ? `<td class="n">${num.format(v)}</td>` : `<td>${esc(typeof v === 'boolean' ? (v ? 'sí' : 'no') : v)}</td>`);
const ESTILO_FORM = `form{border:1px solid var(--b);border-radius:8px;padding:16px;margin:16px 0}form h2{margin-top:0}.f{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:12px;margin-bottom:14px}label{display:block;font-weight:600}small{color:var(--s)}input,select{width:100%;padding:9px;font:inherit;color:inherit;background:var(--f);border:1px solid var(--s);border-radius:6px}button{padding:10px 16px;font:inherit;font-weight:600;color:#fff;background:#1d4ed8;border:0;border-radius:6px;cursor:pointer}button.sec{color:var(--t);background:var(--c);border:1px solid var(--s)}:focus-visible{outline:3px solid var(--a);outline-offset:2px}.mal,.bien{padding:10px 14px;border-left:4px solid #c2410c;background:var(--c);color:var(--t)}.bien{border-color:#15803d}td ul{margin:0;padding-left:16px}`;
const ESTILO = `:root{color-scheme:light dark;--t:#172033;--s:#5b6577;--b:#d9dfe8;--f:#fff;--c:#eef2f8;--a:#1d4ed8}@media(prefers-color-scheme:dark){:root{--t:#e8ecf4;--s:#a3adbd;--b:#2d3647;--f:#0f1523;--c:#1a2233;--a:#8fb4ff}}
*{box-sizing:border-box}body{margin:0;padding:24px;font:15px/1.5 system-ui,"Segoe UI",sans-serif;color:var(--t);background:var(--f)}main{max-width:1400px;margin:0 auto}h1{font-size:26px;margin:0 0 4px}h2{font-size:19px;margin:36px 0 4px;scroll-margin-top:12px}p{margin:4px 0 12px;color:var(--s);max-width:90ch}a{color:var(--a)}nav ul{columns:3 240px;padding-left:18px}
.t{overflow-x:auto;border:1px solid var(--b);border-radius:8px}table{border-collapse:collapse;width:100%;font-size:13px}th,td{padding:6px 10px;border-bottom:1px solid var(--b);text-align:left;vertical-align:top}thead th{background:var(--c);white-space:nowrap}.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}caption{text-align:left;padding:8px 10px;color:var(--s)}@media(max-width:600px){body{padding:16px}}`;
export const documento = (titulo, cuerpo) => `<!doctype html><html lang="es-PY"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${esc(titulo)}</title><style>${ESTILO}${ESTILO_FORM}</style></head><body><main>${cuerpo}</main></body></html>`;

export function aHtml(x, { mes = '' } = {}) {
  const { metadata: m } = x;
  const meses = m.periodos.sucursales_diario;
  const enlace = (h, t) => `<a href="${esc(h)}">${esc(t)}</a>`;
  const lista = x.tablas.filter((t) => t.id !== 'ventas_diarias' || m.modo === 'resumen' || mes);
  const tablaHtml = (t) => {
    const cols = columnasDe(t);
    const pie = t.nota ? `<p>${esc(t.nota)}</p>` : '';
    if (!t.filas.length) return `<section><h2 id="${t.id}">${esc(t.titulo || t.id)}</h2>${pie}<p>Sin datos.</p></section>`;
    return `<section aria-labelledby="${t.id}"><h2 id="${t.id}">${esc(t.titulo)}</h2>${pie}<div class="t" tabindex="0" role="region" aria-label="${esc(t.titulo)}"><table><caption>${t.id} · ${t.filas.length} registros</caption><thead><tr>${cols.map((k) => `<th scope="col">${esc(k)}</th>`).join('')}</tr></thead><tbody>${t.filas.map((f) => `<tr>${cols.map((k) => celda(f[k])).join('')}</tr>`).join('')}</tbody></table></div></section>`;
  };
  const diario = meses.length ? `<section><h2 id="${m.modo === 'completo' && !mes ? 'ventas_diarias' : 'detalle_diario'}">Ventas diarias de cada sucursal</h2><p>Una página por mes: ${meses.slice().reverse().map((d) => enlace(`/api/consulta/ver?mes=${d}`, d)).join(' · ')}</p></section>` : '';
  const datos = Object.entries(m).map(([k, v]) => `<tr><th scope="row">${esc(k)}</th><td>${esc(textoDe(v) ?? '—')}</td></tr>`).join('');
  return documento(`Datos consolidados para IA · FINEZA`, `<h1>Datos consolidados para IA</h1>
    <p>FINEZA S.A. · publicación ${esc(m.publicacion)} · unidades al ${esc(m.corte_empresa || 'sin dato')} · sucursales al ${esc(m.corte_sucursales || 'sin dato')}. En los números, el punto separa miles y la coma, decimales. «—» es sin dato.</p>
    <p>${m.modo === 'resumen' && !mes ? `<b>Resumen</b> · ${enlace('/api/consulta/ver?modo=completo', 'Ver el consolidado completo')}` : `${enlace('/api/consulta/ver', 'Ver el resumen')}${mes ? ` · ${enlace('/api/consulta/ver?modo=completo', 'Ver el consolidado completo')}` : ' · <b>Completo</b>'}`} · ${enlace('/app.html#consulta', 'Volver al portal')}</p>
    <nav aria-label="Contenido"><ul>${lista.map((t) => `<li>${enlace(`#${t.id}`, t.titulo || t.id)}</li>`).join('')}</ul></nav>
    <section><h2 id="metadata">Sobre estos datos</h2><div class="t"><table><tbody>${datos}</tbody></table></div></section>
    ${lista.map(tablaHtml).join('\n')}${mes ? '' : diario}`);
}
export const htmlError = (mensaje) => documento('Consulta ejecutiva · FINEZA', `<h1>Consulta ejecutiva</h1><p>${esc(mensaje)}</p><p><a href="/">Ingresar al portal</a> · <a href="/vincular">Vincular un asistente</a></p>`);

// Página sin JavaScript ni nada de afuera. referrer-policy same-origin: con no-referrer, el navegador manda los formularios sin origen.
export const pagina = (html, status = 200) => new Response(html, { status, headers: { 'x-content-type-options': 'nosniff', vary: 'Authorization, Cookie', 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'same-origin', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'" } });
