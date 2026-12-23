// Genera docs/consulta-ejecutiva.openapi.json: node docs/generar-openapi.mjs   (con --revisar solo compara)
// Rutas y filtros salen del código; los esquemas y ejemplos, de las respuestas reales de la API con una empresa
// inventada (tests/mundo-ficticio.mjs). Los significados, de netlify/lib/consulta-campos.mjs. Así nunca queda distinto de lo que responde.
import fs from 'node:fs';
import { abrirApi, sembrar } from '../tests/mundo-ficticio.mjs';
import { casosDe } from './consultas-de-ejemplo.mjs';
import { significado } from '../netlify/lib/consulta-campos.mjs';
const { TIPOS_ALERTA, TIPOS_RANKING } = await import('../netlify/lib/consulta-datos.mjs');
const { UNIDADES, parametros } = await import('../netlify/lib/consulta-parametros.mjs');
const { COMPARAR_ANIOS, MODOS_COMPARAR, PREGUNTAS, TODAS, VISTAS_RANKING } = await import('../netlify/lib/consulta-pantallas.mjs');
const { ESTADOS, PRIORIDADES } = await import('../public/js/tickets.js');

// ---------- Esquemas de respuesta ----------
const ENUM = {
  unidad: [...UNIDADES, null], estado_mes: ['cerrado', 'en_curso', 'parcial', 'sin_datos'], tipo_venta: ['cierre', 'parcial', null], base_comparacion: ['cierre', 'proyeccion', null], nivel: ['alto', 'medio', 'bajo'],
  situacion: ['En camino', 'Ajustado', 'En riesgo', 'Cumplido', 'Cerca', 'No cumplido', null], tipo_resultado: ['venta_final', 'proyeccion'], cuadrante: ['estrella', 'facil', 'empuje', 'atencion'], modo: MODOS_COMPARAR, orden: ['caidas', 'subas', 'todas'],
  vista: VISTAS_RANKING, comparar: Object.keys(COMPARAR_ANIOS), 'matriz.contra': ['anio', 'mes'], 'anual.tipo': ['mejora', 'empeora'], 'alertas.tipo': TIPOS_ALERTA, 'sucursal.tipo': TIPOS_ALERTA, 'ranking.tipo': TIPOS_RANKING, 'ranking.por': ['sucursal', 'ciudad', 'supervisor'],
  'tickets.estado': ESTADOS.map((e) => e.nombre), 'tickets.urgencia': PRIORIDADES.map((p) => p.nombre), estado: ['activa', 'cerrada', 'sin_movimiento'],
};
const SIN_ENUM = new Set(['informe.unidad', 'filtros.estado']);
const enumDe = (r, k) => (SIN_ENUM.has(`${r}.${k}`) ? null : ENUM[`${r}.${k}`] || (k === 'tipo' ? null : ENUM[k]));
const FECHA = /^\d{4}-\d{2}(-\d{2})?$/;

// Junta la forma de todos los valores vistos en un mismo lugar.
function mirar(f, v) {
  if (v === null || v === undefined) { f.nulo = true; return f; }
  if (Array.isArray(v)) { f.lista ||= {}; for (const x of v) mirar(f.lista, x); return f; }
  if (typeof v === 'object') {
    f.objeto ||= new Map();
    for (const [k, x] of Object.entries(v)) { const c = FECHA.test(k) ? '*' : k; if (!f.objeto.has(c)) f.objeto.set(c, {}); mirar(f.objeto.get(c), x); }
    return f;
  }
  (f.tipos ||= new Set()).add(typeof v);
  return f;
}
const sinExplicar = new Set(), sinTipo = new Set();
function esquema(f, r, k) {
  const partes = [];
  if (f.objeto) {
    const props = [...f.objeto].filter(([c]) => c !== '*');
    const e = { type: 'object', properties: Object.fromEntries(props.map(([c, x]) => [c, esquema(x, r, c)])) };
    if (f.objeto.has('*')) e.additionalProperties = esquema(f.objeto.get('*'), r, null);
    if (k === 'por_tipo') { e.properties = Object.fromEntries(TIPOS_ALERTA.map((t) => [t, { type: 'integer' }])); }
    partes.push(e);
  }
  if (f.lista) partes.push({ type: 'array', items: Object.keys(f.lista).length ? esquema(f.lista, r, null) : { type: 'string' } });
  if (f.tipos) {
    const t = [...f.tipos];
    const e = { type: t[0] };
    const valores = k && e.type === 'string' && enumDe(r, k);
    if (valores) e.enum = [...valores];
    if (e.type === 'number') f.nulo = true; // cualquier número puede faltar: null es "sin dato"
    partes.push(e);
  }
  if (!partes.length) { sinTipo.add(`${r}.${k}`); partes.push(/_pct$/.test(k) ? { type: 'number' } : { type: 'string' }); }
  if (f.tipos && !f.nulo && partes.at(-1).enum) partes.at(-1).enum = partes.at(-1).enum.filter((x) => x !== null);
  // Un campo que a veces es lista y a veces número (según dónde esté) se separa por lugar: acá solo queda "o null".
  const e = partes.length === 1 ? partes[0] : { anyOf: partes };
  if (f.nulo) { if (e.anyOf) e.anyOf.push({ type: 'null' }); else e.type = [e.type, 'null']; if (e.enum && !e.enum.includes(null)) e.enum.push(null); }
  if (k) { const d = k === '*' ? null : significado(r, k); if (d) e.description = d; else if (!TIPOS_ALERTA.includes(k)) sinExplicar.add(`${r}.${k}`); }
  return e;
}
// Ejemplo corto: una fila de cada lista.
const corto = (v) => (Array.isArray(v) ? v.slice(0, 1).map(corto) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k], i, l) => !FECHA.test(k) || l.findIndex(([x]) => FECHA.test(x)) === i).map(([k, x]) => [k, corto(x)])) : v);

await sembrar(40);
const api = await abrirApi();
const formas = {}, ejemplos = {}, sobre = {};
for (const r of Object.keys(TODAS)) {
  formas[r] = {};
  for (const caso of casosDe(r, parametros(r))) {
    const x = await api.consultar(caso);
    if (x.status !== 200 && !(x.status === 404 && x.data.datos)) throw new Error(`${caso}: ${x.status} ${x.texto.slice(0, 200)}`);
    const { datos, ...base } = x.data;
    mirar(formas[r], datos);
    if (r !== 'tickets') Object.assign(sobre, base);
    ejemplos[r] ||= { ...(r === 'tickets' ? { esquema: 1, generado: base.generado } : base), datos: corto(datos) };
  }
}

const SOBRE = {
  esquema: 'Versión del formato', version: 'Identifica la publicación: dos respuestas con la misma versión son de los mismos datos', generado: 'Cuándo se armó', publicado_en: 'Última publicación de ventas', corte_empresa: significado('', 'corte_empresa'),
  corte_minorista: significado('', 'corte_minorista'), corte_sucursales: significado('', 'corte_sucursales'), moneda: 'Guaraníes',
};
const nombre = (r) => (r === 'sucursal' ? 'fichaDeSucursal' : r.replace(/-(\w)/g, (_, l) => l.toUpperCase()));
const respuesta = (r) => ({
  type: 'object',
  properties: {
    ...Object.fromEntries(Object.entries(SOBRE).filter(([k]) => r !== 'tickets' || ['esquema', 'generado'].includes(k)).map(([k, d]) => [k, { type: k === 'esquema' ? 'integer' : ['string', 'null'], description: d }])),
    ...(r === 'tickets' ? {} : { desactualizado: { type: 'boolean', description: 'true: no se pudo actualizar y son datos anteriores. Avisarlo' } }),
    datos: esquema(formas[r], r, null),
  },
});
const recortar = (t, n) => (t.length <= n ? t : `${t.slice(0, n - 1).replace(/\s+\S*$/, '')}…`);
const error = (description, ejemplo) => ({ description, content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' }, example: { error: ejemplo } } } });

const operacion = ([r, x]) => [`/api/consulta/${r}`, {
  get: {
    operationId: nombre(r),
    summary: recortar(x.que, 300),
    description: recortar(`Responde: ${PREGUNTAS[r].join(' ')}`, 300),
    'x-openai-isConsequential': false,
    parameters: parametros(r),
    responses: {
      200: { description: 'Datos', content: { 'application/json': { schema: respuesta(r), example: ejemplos[r] } } },
      400: error('Parámetro inválido', 'Parámetro no reconocido: cuidad.'), 401: error('Clave inválida, vencida o revocada', 'Clave no válida.'), 404: error('Sin datos, o nombre ambiguo con candidatas en datos', 'No hay ninguna sucursal con ese nombre.'),
    },
  },
}];

const doc = {
  openapi: '3.1.0',
  info: { title: 'Consulta ejecutiva FINEZA', version: '2.0.0', description: 'Todo lo que el portal muestra al perfil de solo lectura: ventas, objetivos, proyecciones, sucursales, Informe IA y tickets agregados. Solo lectura. Guaraníes enteros; los campos _pct van en porcentaje; null es sin dato. Los ejemplos son ficticios. Si no está claro qué consulta usar, empezar por /api/consulta/catalogo.' },
  servers: [{ url: 'https://avance.fineza.com.py' }],
  security: [{ clave: [] }],
  paths: Object.fromEntries(Object.entries(TODAS).map(operacion)),
  components: { schemas: { Error: { type: 'object', properties: { error: { type: 'string', description: 'Qué corregir' } } } }, securitySchemes: { clave: { type: 'http', scheme: 'bearer' } } },
};
if (sinExplicar.size) throw new Error(`Falta explicar en netlify/lib/consulta-campos.mjs: ${[...sinExplicar].join(', ')}`);
if (sinTipo.size && process.env.DETALLE) console.log(`Siempre vacíos en los ejemplos: ${[...sinTipo].join(', ')}`);
const archivo = new URL('./consulta-ejecutiva.openapi.json', import.meta.url);
const texto = `${JSON.stringify(doc)}\n`;
if (process.argv.includes('--revisar')) {
  if (fs.readFileSync(archivo, 'utf8').replace(/\r\n/g, '\n') !== texto) { console.error('El OpenAPI no coincide con la API: corré node docs/generar-openapi.mjs'); process.exit(1); }
} else fs.writeFileSync(archivo, texto);
console.log(`openapi: ${Object.keys(doc.paths).length} consultas, ${Math.round(texto.length / 1024)} KB`);
