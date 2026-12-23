// Parámetros de cada consulta, con su descripción y valores posibles: los usan el OpenAPI y la vista HTML.
import { LIMITES, TIPOS_ALERTA, TIPOS_RANKING } from './consulta-datos.mjs';
import { COMPARAR_ANIOS, DIAS_PARAM, MODOS_COMPARAR, TODAS, VISTAS_RANKING } from './consulta-pantallas.mjs';
import { ESTADOS, PRIORIDADES } from '../../public/js/tickets.js';

const mes = { type: 'string', pattern: '^\\d{4}-(0[1-9]|1[0-2])$', example: '2026-11' };
const fecha = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', example: '2026-12-15' };
const lista = (...valores) => ({ type: 'string', enum: valores });
export const UNIDADES = ['total', 'bar', 'min', 'may', 'fgl', 'fbt'];
const P = {
  buscar: ['Nombre de la sucursal o su sucursal_id', { type: 'string' }],
  mes: ['Mes AAAA-MM. Sin indicarlo, el último con datos', mes],
  anio: ['Año AAAA', { type: 'string', pattern: '^\\d{4}$' }],
  desde: ['Primer mes AAAA-MM (junto con hasta)', mes],
  hasta: ['Último mes AAAA-MM (junto con desde)', mes],
  ciudad: ['Ciudad, como figura en filtros', { type: 'string' }],
  supervisor: ['Supervisor, como figura en filtros', { type: 'string' }],
  estado: ['Estado de la sucursal. Sin indicarlo, activas (en historico, todas)', lista('activa', 'cerrada', 'sin_movimiento', 'nueva', 'todas')],
  unidad: ['Unidad de negocio. bar = Baratote (Mayorista + Minorista)', lista(...UNIDADES)],
  por: ['Agrupar por', lista('sucursal', 'ciudad', 'supervisor')],
  desde_fila: ['Primera fila de la parte (ver siguiente_fila)', { type: 'integer', minimum: 1 }],
  detalle: ['mensual o diario (un mes)', lista('mensual', 'diario')],
  diario: ['"no" para omitir la venta día por día', lista('no')],
  nivel: ['Nivel de la alerta', lista('alto', 'medio', 'bajo')],
  meta: ['Meta, en por ciento del objetivo (100 si no se indica)', lista('95', '100', '105')],
  comparar: ['Años de la tabla de variaciones: este contra el anterior, contra dos antes, o los dos anteriores entre sí', lista(...Object.keys(COMPARAR_ANIOS))],
  vista: ['top: más venden; bottom: menos venden; riesgo: más lejos del objetivo; mejoran: más mejoraron en 7 días; todas', lista(...VISTAS_RANKING)],
  modo: ['par: una fecha contra otra; mismo_dia: el mismo día de la semana a lo largo del mes; semanas: últimas 4 semanas', lista(...MODOS_COMPARAR)],
  fecha: ['modo=par: fecha a mirar. Sin indicarla, el último día completo', fecha],
  dia: ['modo=mismo_dia: día de la semana', lista(...DIAS_PARAM)],
  orden: ['caidas: las que más cayeron; subas: las que más subieron; todas', lista('caidas', 'subas', 'todas')],
  piso: ['Piso de venta mensual en millones de guaraníes (50 si no se indica, como el portal)', { type: 'integer', minimum: 1, maximum: 10000, default: 50 }],
  departamento: ['Departamento o área, como figura en la respuesta', { type: 'string' }],
  urgencia: ['Urgencia del ticket', lista(...PRIORIDADES.map((p) => p.id))],
};
const PROPIOS = {
  'ranking.tipo': ['Orden del ranking. Para "quién cayó": caida_interanual o caida_mensual', lista(...TIPOS_RANKING)], 'alertas.tipo': ['Tipo de alerta', lista(...TIPOS_ALERTA)],
  'ranking.estado': ['Solo activas, o solo las nuevas', lista('activa', 'nueva')], 'tickets.estado': ['Estado del ticket', lista(...ESTADOS.map((e) => e.id))],
  'cierre.mes': ['Mes AAAA-MM. Sin indicarlo, el anterior al actual', mes], 'publicacion.mes': ['Mes AAAA-MM. Sin indicarlo, el publicado', mes],
  'comparar.contra': ['modo=par: fecha de referencia. Sin indicarla, 7 días antes', fecha], 'matriz.contra': ['Crecimiento contra el mismo mes del año anterior (anio) o contra el mes anterior (mes)', lista('anio', 'mes')],
};
const LIMITE = { ...LIMITES, 'ranking-portal': [10, 200], calor: [30, 100], comparar: [10, 200] };
// Lo que en esa ruta no aporta o da respuestas demasiado largas.
const OMITIR = { sucursales: ['campos', 'unidad'], ranking: ['unidad'], historico: ['unidad'] };
function parametro(r, p) {
  if (p === 'limite') { const [def, max] = LIMITE[r]; return [`Cantidad de filas (${def} si no se indica, ${max} como máximo)`, { type: 'integer', minimum: 1, maximum: max, default: def }]; }
  return PROPIOS[`${r}.${p}`] || P[p];
}

export const parametros = (r) => TODAS[r].params.filter((p) => !OMITIR[r]?.includes(p)).map((p) => {
  const [description, schema] = parametro(r, p);
  return { name: p, in: 'query', required: ['sucursal', 'ficha'].includes(r) && p === 'buscar', description, schema };
});
