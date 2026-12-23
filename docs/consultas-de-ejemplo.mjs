// Consultas con las que se arman los esquemas y ejemplos del OpenAPI y se prueba la API: juntas recorren todas las
// variantes de cada respuesta. La primera de cada ruta es la que se muestra como ejemplo.
export const CASOS = {
  resumen: [''], catalogo: [''], filtros: [''], dashboard: [''],
  plan: ['', '?unidad=min&meta=95', '?unidad=bar&meta=105'], publicacion: ['', '?mes=2026-11'],
  anual: ['', '?unidad=min&comparar=dos_anios_antes', '?unidad=bar&comparar=entre_anteriores'], cierre: ['', '?mes=2026-12', '?mes=2026-10'],
  empresa: ['?anio=2026', '?mes=2026-12&unidad=min'], 'sucursales-resumen': ['', '?mes=2026-11'], informe: ['', '?mes=2026-11', '?mes=2026-10'],
  'ranking-portal': ['', '?vista=riesgo', '?vista=mejoran', '?vista=bottom', '?vista=todas&ciudad=CIUDAD A'], ranking: ['?tipo=caida_interanual&por=supervisor', '', '?tipo=caida_mensual&mes=2026-11', '?tipo=ventas&por=ciudad', '?tipo=caida_monto&desde=2026-01&hasta=2026-11'],
  matriz: ['', '?contra=mes'], supervisores: [''], ciudades: [''], calor: ['?limite=5', '?buscar=sucursal 3'],
  comparar: ['', '?modo=semanas', '?modo=mismo_dia&dia=sabado', '?fecha=2026-12-22&contra=2026-11-24&orden=todas', '?fecha=2026-12-22&contra=2026-09-01'],
  'alertas-portal': ['', '?buscar=sucursal 5'], alertas: [''], lupa: ['', '?mes=2026-11', '?piso=100'],
  ficha: ['?buscar=sucursal 3', '?buscar=sucursal 4', '?buscar=sucursal 7', '?buscar=sucursal 1&mes=2026-11', '?buscar=sucursal'], sucursal: ['?buscar=sucursal 3', '?buscar=sucursal 1', '?buscar=sucursal 6', '?buscar=sucursal 8&mes=2026-11', '?buscar=sucursal'],
  sucursales: ['', '?estado=todas', '?mes=2026-10'], analisis: ['', '?desde=2026-01&hasta=2026-11'], historico: ['', '?detalle=diario', '?buscar=sucursal 3'], tickets: ['', '?departamento=informatica'],
};
export const ruta = (p) => encodeURI(p);

// Los casos de una ruta más cada valor posible de sus parámetros con lista o máximo. parametros: los del OpenAPI.
export function casosDe(r, parametros) {
  const fijo = ['sucursal', 'ficha'].includes(r) ? { buscar: 'sucursal 9' } : {};
  const sumar = (p) => ({ ...fijo, ...(r === 'comparar' && p.name === 'dia' ? { modo: 'mismo_dia' } : {}), ...(p.name === 'meta' ? { unidad: 'min' } : {}) });
  const valores = parametros.flatMap((p) => [...(p.schema.enum || []), ...(p.schema.maximum && p.name !== 'piso' ? [p.schema.maximum] : [])].map((v) => ({ ...sumar(p), [p.name]: v })));
  return [...CASOS[r].map((c) => r + ruta(c)), ...valores.map((q) => `${r}?${new URLSearchParams(q)}`)];
}
