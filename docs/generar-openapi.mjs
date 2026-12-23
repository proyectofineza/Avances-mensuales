// Genera docs/consulta-ejecutiva.openapi.json a partir de las rutas reales: node docs/generar-openapi.mjs
import fs from 'node:fs';
import { LIMITES, RUTAS, TIPOS_ALERTA, TIPOS_RANKING } from '../netlify/lib/consulta-datos.mjs';

const mes = { type: 'string', pattern: '^\\d{4}-(0[1-9]|1[0-2])$' };
const lista = (...valores) => ({ type: 'string', enum: valores });
const P = {
  buscar: ['Nombre de la sucursal o su sucursal_id', { type: 'string' }],
  mes: ['Mes AAAA-MM. Sin indicarlo, el último con datos', mes],
  anio: ['Año AAAA', { type: 'string', pattern: '^\\d{4}$' }],
  desde: ['Primer mes AAAA-MM (junto con hasta)', mes],
  hasta: ['Último mes AAAA-MM (junto con desde)', mes],
  ciudad: ['Ciudad, como figura en filtros', { type: 'string' }],
  supervisor: ['Supervisor, como figura en filtros', { type: 'string' }],
  estado: ['Estado de la sucursal. Sin indicarlo, activas (en historico, todas)', lista('activa', 'cerrada', 'sin_movimiento', 'nueva', 'todas')],
  unidad: ['Unidad de negocio. bar = Baratote (Mayorista + Minorista)', lista('total', 'bar', 'min', 'may', 'fgl', 'fbt')],
  por: ['Agrupar por', lista('sucursal', 'ciudad', 'supervisor')],
  desde_fila: ['Primera fila de la parte (ver siguiente_fila)', { type: 'integer', minimum: 1 }],
  detalle: ['mensual o diario (un mes)', lista('mensual', 'diario')],
  diario: ['"no" para omitir la venta día por día', lista('no')],
  nivel: ['Nivel de la alerta', lista('alto', 'medio', 'bajo')],
};
const TIPO = { ranking: ['Orden del ranking', lista(...TIPOS_RANKING)], alertas: ['Tipo de alerta', lista(...TIPOS_ALERTA)] };
// Lo que cambia según la ruta. Se omite lo que en esa ruta no aporta o da respuestas demasiado largas (el CSV y campos=todos).
const OMITIR = { sucursales: ['campos', 'unidad'], ranking: ['unidad'], historico: ['unidad'] };
function parametro(r, p) {
  if (p === 'tipo') return TIPO[r];
  if (p === 'limite') { const [def, max] = LIMITES[r]; return [`Cantidad de filas (${def} si no se indica, ${max} como máximo)`, { type: 'integer', minimum: 1, maximum: max, default: def }]; }
  if (p === 'estado' && r === 'ranking') return ['Solo activas, o solo las nuevas', lista('activa', 'nueva')];
  return P[p];
}
const texto = { type: ['string', 'null'] };

const ruta = ([r, x]) => [`/api/consulta/${r}`, {
  get: {
    operationId: r === 'sucursal' ? 'fichaDeSucursal' : r,
    summary: x.que,
    'x-openai-isConsequential': false,
    parameters: x.params.filter((p) => !OMITIR[r]?.includes(p)).map((p) => {
      const [description, schema] = parametro(r, p);
      return { name: p, in: 'query', required: r === 'sucursal' && p === 'buscar', description, schema };
    }),
    responses: {
      200: { description: 'Datos', content: { 'application/json': { schema: { type: 'object', properties: { version: { type: 'string' }, generado: { type: 'string' }, publicado_en: texto, moneda: { type: 'string' }, desactualizado: { type: 'boolean', description: 'true: no se pudo actualizar y son datos anteriores. Avisarlo.' }, corte_empresa: texto, corte_sucursales: texto, datos: { type: 'object', properties: {} } } } } } },
      400: { description: 'Parámetro inválido' },
      401: { description: 'Clave inválida, vencida o revocada' },
      404: { description: 'Sin datos, o nombre ambiguo con candidatas' },
    },
  },
}];

const doc = {
  openapi: '3.1.0',
  info: { title: 'Consulta ejecutiva FINEZA', version: '1.0.0', description: 'Ventas, objetivos, proyecciones y tickets agregados. Solo lectura. Guaraníes enteros; los campos _pct van en porcentaje; null es sin dato.' },
  servers: [{ url: 'https://avance.fineza.com.py' }],
  security: [{ clave: [] }],
  paths: Object.fromEntries(Object.entries(RUTAS).map(ruta)),
  components: { schemas: {}, securitySchemes: { clave: { type: 'http', scheme: 'bearer' } } },
};
fs.writeFileSync(new URL('./consulta-ejecutiva.openapi.json', import.meta.url), `${JSON.stringify(doc, null, 2)}\n`);
