// Aviso a un canal de Teams (Workflows → "solicitud de webhook") con una Adaptive Card.
import {
  calcularReporte, mesAnterior, mismoMesAnioAnterior, fmtFecha, fmtFechaHora, fmtPct, fmtVar, nombreMes, esUltimoDiaDelMes,
  planRestante, cumplimientoPlan,
} from '../../public/js/calc.js';

export const teamsConfigurado = () => Boolean(process.env.TEAMS_WEBHOOK_URL);

// Link a una sección del portal. Base: PORTAL_URL si está cargada; si no, la dirección
// principal del sitio que da Netlify (URL) o la de la solicitud (origen).
export function enlacePortal(seccion, origen) {
  const base = process.env.PORTAL_URL || process.env.URL || origen;
  if (!base) return null;
  try { return new URL(`/app.html#${seccion}`, base).href; } catch { return null; }
}

// Link visible en el texto (por si la app de Teams no muestra los botones) y botón.
const conEnlace = (url, titulo) => (url ? {
  body: [{ type: 'TextBlock', text: `[${titulo} →](${url})`, wrap: true, spacing: 'Medium' }],
  actions: [{ type: 'Action.OpenUrl', title: titulo, url }],
} : { body: [], actions: [] });

export function armarTarjeta(published, { prueba = false, origen } = {}) {
  const r = calcularReporte(published);
  // Con corte el último día del mes, el aviso es el cierre y lleva a la pantalla de cierre.
  const cierre = esUltimoDiaDelMes(published.corte);
  const enlace = cierre
    ? conEnlace(enlacePortal('cierre', origen), `Ver el cierre de ${nombreMes(published.corte).split(' ')[0].toLowerCase()}`)
    : conEnlace(enlacePortal('dashboard', origen), 'Ver el reporte');
  return {
    $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
    type: 'AdaptiveCard',
    version: '1.4',
    body: [
      ...(prueba ? [{ type: 'TextBlock', text: 'AVISO DE PRUEBA', color: 'Attention', weight: 'Bolder', size: 'Small' }] : []),
      { type: 'TextBlock', text: cierre ? `Cierre de ${nombreMes(published.corte)}` : 'Reporte de ventas actualizado', weight: 'Bolder', size: 'Large', wrap: true },
      {
        type: 'TextBlock',
        text: `Ventas hasta el ${fmtFecha(published.corte)} · publicado${published.publicadoEn ? ` el ${fmtFechaHora(published.publicadoEn)}` : ''} por ${published.por}`,
        isSubtle: true, spacing: 'None', wrap: true,
      },
      {
        type: 'FactSet',
        facts: [
          { title: 'Avance total', value: fmtPct(r.total.avance) },
          { title: 'Proyección al cierre', value: fmtPct(r.total.proyeccionPct) },
        ],
      },
      {
        type: 'TextBlock',
        text: `Baratote ${fmtPct(r.baratote.avance)} · Fineglass ${fmtPct(r.unidades.fgl.avance)} · Fineboats ${fmtPct(r.unidades.fbt.avance)}`,
        wrap: true,
      },
      {
        type: 'TextBlock',
        text: `Baratote por canal: Mayorista ${fmtPct(r.unidades.may.avance)} · Minorista ${fmtPct(r.unidades.min.avance)}`,
        isSubtle: true,
        spacing: 'None',
        wrap: true,
      },
      ...(r.total.varAnt !== null || r.total.varAa !== null ? [{
        type: 'TextBlock',
        text: `Proyección vs ${mesAnterior(published.corte)}: ${fmtVar(r.total.varAnt)} · vs ${mismoMesAnioAnterior(published.corte)}: ${fmtVar(r.total.varAa)}`,
        wrap: true,
      }] : []),
      ...enlace.body,
    ],
    actions: enlace.actions,
  };
}

// Alertas de sucursales tras cargar la planilla (alertas = alertasSucursales()).
export function tarjetaAlertasSucursales(mes, alertas, por, origen) {
  const enlace = conEnlace(enlacePortal('sucursales', origen), 'Ver sucursales');
  const lista = (arr, fmt) => arr.slice(0, 8).map(fmt).join(' · ') + (arr.length > 8 ? ` y ${arr.length - 8} más` : '');
  const bloque = (titulo, arr, fmt, color) => (arr.length ? [
    { type: 'TextBlock', text: `${titulo} (${arr.length})`, weight: 'Bolder', color, wrap: true, spacing: 'Medium' },
    { type: 'TextBlock', text: lista(arr, fmt), wrap: true, spacing: 'None' },
  ] : []);
  const [y, m] = mes.split('-');
  const sinNada = !alertas.sinVentaReciente.length && !alertas.caidas.length;
  return {
    $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
    type: 'AdaptiveCard',
    version: '1.4',
    body: [
      { type: 'TextBlock', text: 'Ventas por sucursal actualizadas', weight: 'Bolder', size: 'Large', wrap: true },
      { type: 'TextBlock', text: `Baratote Minorista · ${m}/${y} · cargado por ${por}`, isSubtle: true, spacing: 'None', wrap: true },
      ...(sinNada ? [{ type: 'TextBlock', text: 'Sin alertas: todas las sucursales vendieron en los últimos días y ninguna viene cayendo.', wrap: true }] : []),
      ...bloque('Sin venta en los últimos días', alertas.sinVentaReciente, (s) => s.sucursal, 'Attention'),
      ...bloque('Vienen vendiendo menos', alertas.caidas, (s) => `${s.sucursal} ${fmtVar(s.variacion)}`, 'Warning'),
      ...bloque('Vienen creciendo', alertas.crecen, (s) => `${s.sucursal} ${fmtVar(s.variacion)}`, 'Good'),
      ...enlace.body,
    ],
    actions: enlace.actions,
  };
}

const M1 = (v) => `Gs. ${((Number(v) || 0) / 1e6).toLocaleString('es-PY', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} M`;
const DIA_LARGO = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

// Aviso de cada mañana: cuánto hay que vender hoy en cada unidad para llegar al objetivo, con el
// mismo plan del dashboard (Minorista ajustada por el pronóstico de lluvia), las unidades que
// vienen atrasadas y cómo fue el último tramo contra el plan.
//   fecha: el día del aviso (YYYY-MM-DD). Devuelve null si ese día no está en el plan.
export function tarjetaPlanDiario(published, { fecha, history = [], clima = [], prueba = false, origen } = {}) {
  const plan = planRestante(published, { pronostico: clima });
  const i = plan ? plan.fechas.indexOf(fecha) : -1;
  if (i < 0) return null;
  const r = calcularReporte(published);
  const filas = [
    ['Mayorista', plan.unidades.may], ['Minorista', plan.unidades.min], ['Baratote', plan.baratote],
    ['Fineglass', plan.unidades.fgl], ['Fineboats', plan.unidades.fbt], ['Total', plan.total],
  ];
  const facts = filas.map(([nombre, x]) => ({
    title: nombre,
    value: x.faltante <= 0 ? 'Objetivo cumplido' : x.dias[i].monto > 0 ? M1(x.dias[i].monto) : 'Sin venta prevista hoy',
  }));
  const atrasadas = [['Mayorista', r.unidades.may], ['Minorista', r.unidades.min], ['Fineglass', r.unidades.fgl], ['Fineboats', r.unidades.fbt]]
    .filter(([, c]) => c.faltante > 0 && c.necesarioDia > c.promedioDia * 1.05)
    .map(([n, c]) => `${n}: necesita ${M1(c.necesarioDia)} por día (viene haciendo ${M1(c.promedioDia)})`);
  const tramo = cumplimientoPlan(history).at(-1);
  const wd = new Date(`${fecha}T12:00:00Z`).getUTCDay();
  const lluviaHoy = plan.unidades.min.dias[i].lluvia;
  const enlace = conEnlace(enlacePortal('dashboard', origen), 'Ver el plan día a día');
  return {
    $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
    type: 'AdaptiveCard',
    version: '1.4',
    body: [
      ...(prueba ? [{ type: 'TextBlock', text: 'AVISO DE PRUEBA', color: 'Attention', weight: 'Bolder', size: 'Small' }] : []),
      { type: 'TextBlock', text: `Para llegar al objetivo: lo de hoy, ${DIA_LARGO[wd]} ${fmtFecha(fecha).slice(0, 5)}`, weight: 'Bolder', size: 'Large', wrap: true },
      { type: 'TextBlock', text: `Según lo publicado al ${fmtFecha(published.corte)} · avance total ${fmtPct(r.total.avance)}, proyección ${fmtPct(r.total.proyeccionPct)}`, isSubtle: true, spacing: 'None', wrap: true },
      { type: 'FactSet', facts },
      ...(lluviaHoy === true ? [{ type: 'TextBlock', text: 'Hay pronóstico de lluvia: a Minorista se le pide algo menos hoy y un poco más los días secos.', wrap: true, isSubtle: true }] : []),
      ...(atrasadas.length ? [
        { type: 'TextBlock', text: 'Vienen atrasadas', weight: 'Bolder', color: 'Warning', spacing: 'Medium', wrap: true },
        { type: 'TextBlock', text: atrasadas.join('\n\n'), wrap: true, spacing: 'None' },
      ] : []),
      ...(tramo ? [{
        type: 'TextBlock', spacing: 'Medium', wrap: true,
        text: `${tramo.desde === tramo.hasta ? `El ${fmtFecha(tramo.hasta).slice(0, 5)}` : `Del ${fmtFecha(tramo.desde).slice(0, 5)} al ${fmtFecha(tramo.hasta).slice(0, 5)}`} el plan pedía ${M1(tramo.total.plan)} y se vendieron ${M1(tramo.total.vendido)} (${tramo.total.vendido >= tramo.total.plan ? '+' : '−'}${M1(Math.abs(tramo.total.vendido - tramo.total.plan))}).`,
      }] : []),
      ...enlace.body,
    ],
    actions: enlace.actions,
  };
}

// Resumen de los lunes (r = resumenSemanal() de public/js/reportes.js).
export function tarjetaResumenSemanal(r, { prueba = false, origen } = {}) {
  const enlace = conEnlace(enlacePortal('sucursales', origen), 'Ver sucursales');
  const dm = (f) => fmtFecha(f).slice(0, 5);
  const pts = (v) => `${v >= 0 ? '+' : '−'}${(Math.abs(v) * 100).toFixed(1).replace('.', ',')} pts`;
  const lista = (arr, fmt) => arr.map((x, i) => `${i + 1}. ${fmt(x)}`).join('\n\n');
  const cambios = (arr) => arr.slice(0, 10).map((x) => `${x.sucursal} ${fmtPct(x.antes)} → ${fmtPct(x.ahora)}`).join(' · ') + (arr.length > 10 ? ` y ${arr.length - 10} más` : '');
  const bloque = (titulo, texto, color) => (texto ? [
    { type: 'TextBlock', text: titulo, weight: 'Bolder', color, wrap: true, spacing: 'Medium' },
    { type: 'TextBlock', text: texto, wrap: true, spacing: 'Small' },
  ] : []);
  const s = r.semana, m = r.mesActual;
  return {
    $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
    type: 'AdaptiveCard',
    version: '1.4',
    body: [
      ...(prueba ? [{ type: 'TextBlock', text: 'AVISO DE PRUEBA', color: 'Attention', weight: 'Bolder', size: 'Small' }] : []),
      { type: 'TextBlock', text: 'Resumen semanal de sucursales', weight: 'Bolder', size: 'Large', wrap: true },
      { type: 'TextBlock', text: `Baratote Minorista · del ${dm(r.desde)} al ${dm(r.hasta)} · ${r.conObjetivo} sucursales con objetivo`, isSubtle: true, spacing: 'None', wrap: true },
      {
        type: 'FactSet',
        facts: [
          { title: 'Venta de la semana', value: `${M1(s.venta)}${s.pct !== null ? ` · ${fmtPct(s.pct)} de lo que pedía el objetivo (${M1(s.plan)})` : ''}` },
          ...(m.avance !== null ? [{ title: 'Avance del mes', value: `${fmtPct(m.avance)} (${M1(m.vendido)} de ${M1(m.objetivo)})` }] : []),
          ...(m.proyeccionPct !== null ? [{ title: 'Proyección al cierre', value: `${fmtPct(m.proyeccionPct)} del objetivo` }] : []),
          { title: 'Sucursales', value: `${r.cuenta.ok} en verde · ${r.cuenta.warn} en amarillo · ${r.cuenta.risk} en rojo` },
        ],
      },
      ...bloque('Las 5 que mejor van', lista(r.mejores, (x) => `${x.sucursal}: proyecta ${fmtPct(x.proyeccionPct)}`), 'Good'),
      ...bloque('Las 5 más lejos del objetivo', lista(r.peores, (x) => `${x.sucursal}: proyecta ${fmtPct(x.proyeccionPct)}`), 'Attention'),
      ...bloque(`Pasaron de verde a amarillo o rojo (${r.bajaron.length})`, cambios(r.bajaron), 'Warning'),
      ...bloque(`Subieron a verde (${r.subieron.length})`, cambios(r.subieron), 'Good'),
      ...bloque('Las que más mejoraron', lista(r.mejoras, (x) => `${x.sucursal}: ${fmtPct(x.antes)} → ${fmtPct(x.ahora)} (${pts(x.cambio)})`)),
      ...bloque('Por supervisor', r.supervisores.map((g) => `**${g.supervisor}**: ${g.verdes} de ${g.verdes + g.amarillas + g.rojas} en verde · proyecta ${fmtPct(g.pct)}`).join('\n\n')),
      ...enlace.body,
    ],
    actions: enlace.actions,
  };
}

// Ticket nuevo de una sucursal (o reabierto): quién, qué área, urgencia y el link a la bandeja.
export function tarjetaTicket(t, { area, reabierto = false, origen } = {}) {
  const enlace = conEnlace(enlacePortal(`tickets/${t.id}`, origen), 'Ver el ticket');
  const urgente = t.prioridad === 'urgente';
  return {
    $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
    type: 'AdaptiveCard',
    version: '1.4',
    body: [
      { type: 'TextBlock', text: `${reabierto ? 'Ticket reabierto' : urgente ? 'Ticket URGENTE' : 'Ticket nuevo'} · ${t.sucursal}`, weight: 'Bolder', size: 'Large', color: urgente ? 'Attention' : 'Default', wrap: true },
      { type: 'TextBlock', text: t.titulo, wrap: true, spacing: 'Small' },
      {
        type: 'FactSet',
        facts: [
          { title: 'Área', value: area || t.area },
          { title: 'Urgencia', value: { urgente: 'Urgente', media: 'Media', baja: 'Baja' }[t.prioridad] || t.prioridad },
          { title: 'Reporta', value: `${t.reporta}${t.contacto ? ` · ${t.contacto}` : ''}` },
          { title: 'Número', value: t.numero },
          ...(t.marca ? [{ title: 'Marca', value: t.marca }] : []),
      ...(t.codigo ? [{ title: 'Código', value: t.codigo }] : []),
          ...(t.permiso ? [
            { title: 'Permiso para', value: `${t.permiso.persona} · ${t.permiso.desde.split('-').reverse().join('/')}${t.permiso.hasta !== t.permiso.desde ? ` al ${t.permiso.hasta.split('-').reverse().join('/')}` : ''}` },
            { title: 'Anticipación', value: `${t.permiso.diasAntes} días · ${t.permiso.cumple ? 'cumple' : 'NO cumple'} los 15 días` },
          ] : []),
        ],
      },
      ...(t.descripcion ? [{ type: 'TextBlock', text: t.descripcion.slice(0, 400), wrap: true, isSubtle: true }] : []),
      ...enlace.body,
    ],
    actions: enlace.actions,
  };
}

// Devuelve { ok, detalle } — detalle explica el fallo para mostrarlo al admin.
export function enviarTeams(published, opciones) {
  return enviarTarjeta(armarTarjeta(published, opciones));
}

export async function enviarTarjeta(tarjeta) {
  try {
    const res = await fetch(process.env.TEAMS_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        type: 'message',
        attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', contentUrl: null, content: tarjeta }],
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      const texto = await res.text().catch(() => '');
      console.error('Teams respondió', res.status, texto);
      return { ok: false, detalle: `Teams respondió con el código ${res.status}.` };
    }
    return { ok: true };
  } catch (err) {
    console.error('Error enviando a Teams', err);
    return { ok: false, detalle: 'No se pudo conectar con Teams. Revisá la URL del webhook.' };
  }
}
