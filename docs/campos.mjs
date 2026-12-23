// Qué significa cada campo de las respuestas. "campo" vale para todas las rutas; "ruta.campo", solo para esa.
// El generador del OpenAPI falla si aparece un campo sin explicar.
const T = `
empresa|Las unidades de negocio en el mes en curso
mes|Mes AAAA-MM
anual.mes|Mes AAAA-MM; en variaciones_por_unidad, número de mes
estado_mes|cerrado, en_curso, parcial (mes pasado con carga incompleta) o sin_datos
tipo_venta|cierre si el mes terminó; parcial si no. Una parcial no se compara con un mes completo
corte|Hasta qué día hay ventas en estos datos
corte_minorista|Hasta qué día hay ventas de Minorista (se carga a día cerrado, puede ir un día atrás)
corte_empresa|Hasta qué día hay ventas de Mayorista, Fineglass y Fineboats
corte_sucursales|Último día completo de ventas por sucursal
dias_cargados_a_mano|Los días operados se cargaron a mano en vez de salir del calendario
unidades|Detalle por unidad de negocio
unidad|total, bar (Baratote = may + min), may (Mayorista), min (Minorista), fgl (Fineglass) o fbt (Fineboats)
nombre|Nombre para mostrar
filtros.nombre|Nombre de la sucursal o unidad
venta|Venta en guaraníes, sin ingresos fijos. Parcial si el mes no cerró
objetivo|Objetivo del mes en guaraníes
avance_pct|Vendido sobre el objetivo
proyeccion|Cuánto cerraría el mes, con la fórmula del portal
proyeccion_pct|Proyección sobre el objetivo
brecha_proyectada|Proyección menos objetivo; negativa = falta
brecha|Venta de cierre (o proyección) menos objetivo; negativa = falta
variacion_anual_pct|Contra el mismo mes completo del año anterior; en un mes sin cerrar compara la proyección
variacion_mensual_pct|Contra el mes anterior completo; en un mes sin cerrar compara la proyección
dias_operados|Días con venta contados hasta el corte
dias_mes|Días de venta que tiene el mes
dias_restantes|Días de venta que quedan
venta_diaria_promedio|Lo que se viene vendiendo por día
falta_para_objetivo|Lo que falta vender para el objetivo
venta_diaria_necesaria|Lo que hay que vender por día para llegar
referencial|true en Fineboats: su proyección es solo orientativa
ventas_incorporadas_hasta|Estimado: desde qué corte no cambia el acumulado de la unidad
dias_operados_segun_reglas|Días operados según el horario y los feriados configurados
dias_mes_segun_reglas|Días del mes según los feriados configurados
baratote|Mayorista + Minorista. No sumarlo otra vez a ellas
total_ventas|Suma de las unidades, sin ingresos fijos
ingresos_fijos|Ingresos fijos en guaraníes: no son ventas. Ya están incluidos una sola vez en los totales que lo dicen
total|Total
resumen.total|Suma de los ingresos fijos
empresa.total|Suma de los ingresos fijos
dashboard.total|Total de la empresa: ventas e ingresos fijos, separados y sumados una sola vez
comparar.total|Resultado de la comparación para todo Minorista, sin filtros
tickets.total|Tickets que cumplen el filtro
detalle|Detalle
alertas.detalle|Explicación de la alerta, con sus números
tickets.detalle|Cantidad por departamento, estado y urgencia
monto|Guaraníes
nota|Cómo leer estos datos
total_con_ingresos_fijos|Total de la empresa con los ingresos fijos sumados una sola vez
situacion|En camino (100 % o más), Ajustado (90 a 100 %), En riesgo (menos de 90 %); en un cierre: Cumplido, Cerca o No cumplido
sucursales|Sucursales
resumen.sucursales|Resumen de las sucursales de Minorista
cierre.sucursales|Sucursales de Minorista ese mes; null si no hay ventas por sucursal cargadas
activas|Sucursales activas
cerradas|Sucursales marcadas como cerradas
sin_movimiento|Sucursales sin ventas recientes ni marca de cierre
nuevas|Sucursales con menos de un año de ventas
venta_todas|Venta de todas, incluidas las cerradas
en_camino|Cuántas proyectan 100 % o más del objetivo
ajustadas|Cuántas proyectan entre 90 y 100 %
en_riesgo|Cuántas proyectan menos de 90 %
sin_objetivo|Cuántas no tienen objetivo cargado
conciliacion_minorista|Por qué Minorista da distinto en Dashboard y en Sucursales
dashboard|Lo que muestra el Dashboard
diferencia_puntos|Diferencia en puntos porcentuales
causas|Qué explica la diferencia
causa|Motivo de la diferencia
puntos|Puntos porcentuales que explica
alertas_altas|Alertas analíticas de nivel alto
alertas_total|Total de alertas analíticas (no son las de la pestaña Alertas)
consultas|Una entrada por consulta disponible
ruta|Dirección de la consulta
modulo|Pantalla o pestaña del portal que responde
que|Qué trae
analisis.que|Qué se compara
filtros|Filtros aplicados
catalogo.filtros|Parámetros que acepta
preguntas|Preguntas que responde
disponible|Si hay datos en este momento
meses|Meses
catalogo.meses|Meses con datos; en las consultas de historia larga, el primero y el último. null si no depende del mes
anual.meses|Los 12 meses del año contra los dos anteriores; en acumulado, cuántos meses se comparan
empresa.meses|Una fila por mes y unidad
campos|Significado de los campos principales
campo|Nombre del campo
significado|Qué quiere decir
no_disponible|Lo que esta API no tiene
sucursal_id|Identificador de la sucursal; sirve en "buscar"
sucursal|Nombre de la sucursal
estado|activa, cerrada o sin_movimiento
tickets.estado|Estado del ticket
nueva|Menos de un año de ventas
ciudades|Ciudades
supervisores|Supervisores
id|Identificador
meses_sucursales|Por mes: de dónde sale la venta por sucursal y qué días faltan
fuente|De dónde sale el dato
ultimo_dia_cargado|Último día con ventas cargadas, aunque esté incompleto
dias_cargados|Cuántos días tienen ventas cargadas
dias_sin_carga|Cuántos días del mes no tienen ventas cargadas
corte_diario|Último día completo del mes en curso
dia_incompleto|Último día si está a medio cargar: no cuenta para avance ni proyección
meses_empresa|Meses con datos por unidad de negocio
tipos_ranking|Valores de "tipo" en ranking
reglas|Horario de Fineglass y cierres configurados
fgl|Horario de Fineglass
desde|Desde (fecha, mes u hora)
hasta|Hasta (fecha, mes u hora)
cierres|Feriados o cierres por unidad
fecha|Fecha AAAA-MM-DD
publicado_en|Cuándo se publicó
mes_publicado_es_el_actual|false: lo publicado es de un mes anterior
vista_rapida|Lo destacado, como el recuadro del Dashboard
diferencia_con_ritmo_ideal_puntos|Avance menos ritmo ideal, en puntos
unidades_en_riesgo|Unidades que proyectan menos de 90 %
sucursales_sin_venta_reciente|Cuántas no vendieron en los últimos días
sucursales_vendiendo_menos|Cuántas vienen perdiendo participación
proximo_fin_de_semana|Pronóstico del próximo fin de semana
dia|Día de la semana
lluvia_mm|Lluvia pronosticada, en milímetros
llueve|Si se espera lluvia que afecta la venta (5 mm o más)
temperatura_maxima|Grados Celsius
temperatura_minima|Grados Celsius
venta_mas_ingresos_fijos|Ventas más ingresos fijos (sumados una vez)
proyeccion_mas_ingresos_fijos|Proyección de ventas más ingresos fijos
ritmo_ideal_pct|Qué parte del objetivo debería estar vendida a la fecha
venta_diaria_ideal|Venta por día si el objetivo se repartiera en el mes
venta_mes_anterior|Venta del mes anterior completo
venta_anio_anterior|Venta del mismo período, completo, del año anterior
proyeccion_ponderada|La proyección pesa distinto cada día de la semana
composicion|Cuánto pesa cada unidad en el total
concepto|Unidad o ingreso fijo
dentro_de_baratote|Ya está contada dentro de Baratote
parte_del_total_pct|Parte del total
evolucion_por_publicacion|Últimas 8 publicaciones del mes
avance_total_pct|Avance del total en esa publicación
proyeccion_total_pct|Proyección del total sobre el objetivo en esa publicación
ventas_total|Suma de ventas, sin ingresos fijos
clima|Clima y su efecto en Minorista
zona|Zona del pronóstico
actualizado|Cuándo se actualizó el pronóstico
vencido|El pronóstico tiene más de 3 horas
dias|Días
alertas-portal.dias|Días sin venta
temperatura|Grados Celsius
parte_de_la_venta_del_mes_pct|Parte de la venta mensual de Minorista que se espera ese día
ajuste_por_lluvia|Proyección de Minorista si se cumple el pronóstico; null si no hay pronóstico útil
proyeccion_minorista|Proyección sin ajustar
proyeccion_minorista_ajustada|Proyección ajustada por clima, orientativa
proyeccion_ajustada_pct|Proyección ajustada sobre el objetivo
variacion_pct|Variación contra lo comparado
dias_con_lluvia|Días que quedan con lluvia
dias_secos|Días que quedan sin lluvia
dias_sin_pronostico|Días que quedan sin pronóstico
meta_pct|Meta usada: 95, 100 o 105 % del objetivo
mensaje|Aviso si no hay datos o falta precisar
resumen|Resumen
empresa.resumen|Por unidad: acumulado, mejor y peor mes, y objetivo anual
meta|Meta en guaraníes
venta_de_la_meta_pct|Vendido sobre la meta
falta_para_la_meta|Lo que falta vender para la meta
dias_que_quedan|Días de venta que quedan
vender|Lo que habría que vender ese día
parte_de_lo_que_falta_pct|Parte de lo que falta que toca ese día
acumulado|Acumulado hasta ahí
anual.acumulado|Acumulado del año: meses cerrados contra los mismos de los años anteriores
acumulado_de_la_meta_pct|Acumulado sobre la meta
lluvia|Si se espera lluvia ese día; null sin pronóstico
fecha_especial_factor|Cuánto pesa la fecha especial (1.8 = 80 % más; 0 = cerrado)
solo_minorista|Ese día solo le falta a Minorista
plan_contra_vendido|Lo que pedía el plan entre publicaciones y lo que se vendió
tramos|Un tramo por publicación
plan|Lo que pedía el plan
vendido|Lo que se vendió
diferencia|Diferencia en guaraníes contra lo comparado
plan.diferencia|Vendido menos plan
cierre.diferencia|Resultado menos objetivo
cumplido_pct|Vendido sobre el plan
plan_total|Suma de los tramos
vendido_total|Suma de los tramos
meses_disponibles|Meses que se pueden pedir
publicado|Lo último publicado de ese mes
objetivo_total|Suma de los objetivos
ventas_mas_ingresos_fijos|Ventas más ingresos fijos (sumados una vez)
pesos_minorista|Cuánto pesa cada día de la semana en Minorista
peso|Peso relativo del día
fechas_especiales|Fechas que pesan distinto
factor|Multiplica el peso del día (0 = cerrado)
feriados_fineglass|Feriados que no cuentan para Fineglass
cortes_del_mes|Cada corte publicado del mes, con el acumulado
venta_may|Acumulado de Mayorista
venta_min|Acumulado de Minorista
venta_fgl|Acumulado de Fineglass
venta_fbt|Acumulado de Fineboats
venta_total|Venta total
anio|Año
ultimo_mes_cerrado|Último mes completo
mes_en_curso|Venta parcial y proyección del mes en curso; null si no hay
venta_parcial|Vendido hasta el corte
venta_dos_anios_antes|Venta del mismo período de dos años antes
variacion_dos_anios_pct|Contra el mismo período de dos años antes
ventaja_contra_anio_anterior|Guaraníes por encima (o debajo) del año anterior
racha|Meses seguidos mejorando o empeorando contra el año anterior
tipo|Tipo
anual.tipo|mejora o empeora
ultimo_mes|Último mes cerrado
contra_mes_anterior_pct|Contra el mes anterior
contra_anio_anterior_pct|Contra el mismo mes del año anterior
mejor_mes|Mes de mayor venta
peor_mes|Mes de menor venta
mayor_caida|Mes que más cayó contra el año anterior
proyeccion_anual|Estimación del cierre del año
tendencia_pct|Tendencia que usa la proyección
usa_mes_en_curso|La proyección incluye la del mes en curso
acumulado_anio_anterior|Acumulado del año anterior al mismo mes
acumulado_dos_anios_antes|Acumulado de dos años antes al mismo mes
acumulado_proyectado|Acumulado si se cumple la proyección
mes_parcial|Mes pasado con carga incompleta
variaciones_por_unidad|Tabla de variación mes a mes por unidad
comparar|Qué años se comparan
contra|Contra qué se compara
matriz.contra|anio: mismo mes del año anterior; mes: mes anterior
anual.contra|Año de referencia
acumulado_pct|Variación del acumulado
acumulado_diferencia|Diferencia del acumulado en guaraníes
objetivo_anual|Objetivo del año
anual.objetivo_anual|Objetivo anual de este año y del próximo, por unidad; en cada unidad, el monto
crecimiento_pct|Crecimiento
anual.crecimiento_pct|Crecimiento pedido sobre el año anterior
matriz.crecimiento_pct|Proyección contra el mes de referencia
confirmado|false: es el 10 % sugerido, todavía sin confirmar
venta_anio_base|Venta del año que sirve de base
estimado|La base incluye meses proyectados
objetivo_a_la_fecha|Objetivo de los meses ya cerrados
cumplido_a_la_fecha_pct|Venta sobre el objetivo a la fecha
falta|Lo que falta
objetivo_por_mes|Objetivo de enero a diciembre
para_igualar_anio_anterior|Qué hace falta para igualar el año anterior
por_mes|Lo que hay que vender por mes
meses_que_quedan|Meses que faltan cerrar
crecimiento_necesario_pct|Cuánto deberían crecer los meses que quedan
la_proyeccion_alcanza|La proyección llega a igualar el año anterior
meses_parciales|Meses pasados con carga incompleta
completo|Está el mes completo
tipo_resultado|venta_final si el mes está completo; proyeccion si no
ultimo_dia_del_mes|Último día del mes
sin_comparativa|Ese cierre no guardó comparación
resultado_por_unidad|Resultado de cada unidad y del total
resultado|Venta final, o proyección si el mes no está completo. En el total incluye ingresos fijos
cumplimiento_pct|Resultado (o proyección) sobre el objetivo
ventas|Ventas, sin ingresos fijos
calor.ventas|Venta de cada día, en el orden de "fechas"
comparar.ventas|Venta de cada semana o fecha, en el orden del total
evolucion_de_la_proyeccion|Cómo fue cambiando la proyección en cada publicación
venta_minorista|Venta de Minorista por sucursales, todo lo cargado del mes, sin CENTRAL
con_venta|Sucursales abiertas con venta
promedio_por_sucursal|Venta promedio por sucursal
con_objetivo|Sucursales con objetivo
cumplieron_objetivo|Cuántas llegaron al objetivo
las_que_mas_vendieron|Las 5 de mayor venta
las_que_menos_vendieron|Las 5 de menor venta
mas_lejos_del_objetivo|Las 8 de menor avance
por_ciudad|Venta por ciudad
ciudad|Ciudad
informe_disponible|Hay Informe IA de ese mes (en /informe)
periodo|Meses que abarca
actual|Datos del mes en curso
acumulado_cerrado|Acumulado de meses cerrados contra los mismos del año anterior
incluye_mes_parcial|El acumulado tiene un mes con carga incompleta
crecimiento_objetivo_anual_pct|Crecimiento pedido para el año; null sin confirmar
base_comparacion|Con qué se calculan las variaciones: cierre o proyeccion
serie_por_corte|Acumulado en cada corte publicado del mes
min_acumulado|Acumulado de Minorista
min_desde_corte_anterior|Lo vendido por Minorista desde el corte anterior
may_acumulado|Acumulado de Mayorista
may_desde_corte_anterior|Lo vendido por Mayorista desde el corte anterior
fgl_acumulado|Acumulado de Fineglass
fgl_desde_corte_anterior|Lo vendido por Fineglass desde el corte anterior
fbt_acumulado|Acumulado de Fineboats
fbt_desde_corte_anterior|Lo vendido por Fineboats desde el corte anterior
venta_central_mayorista_no_incluida|Venta de CENTRAL: es Mayorista y no se suma
sucursales_con_venta|Sucursales con venta
promedio_por_dia|Venta promedio por día
mejor_dia|Día de mayor venta
avance_acumulado|Vendido hasta el último día completo contra el ritmo del objetivo
deberia_tener_a_hoy|Lo que debería estar vendido a la fecha para llegar
diferencia_con_el_ritmo|Vendido menos lo que debería estar vendido
serie_diaria|Un punto por día del mes
ritmo_para_el_objetivo|Acumulado ideal a ese día
peso_por_dia_de_la_semana|Qué parte de la semana vende cada día
peso_pct|Parte de la venta de una semana
dias_contados|Cuántos días de ese tipo se promediaron
viernes_a_domingo_pct|Parte de la semana que se vende de viernes a domingo
las_que_mas_venden|Las 5 de mayor venta
puesto|Puesto
meses_con_informe|Meses que tienen Informe IA publicado
desactualizado|Se cargaron ventas después de escribir el informe
aviso|Aclaración importante para contar
secciones|El texto del informe, por sección
titulo|Título
texto|Texto tal como se publicó
indicadores|Datos que el portal arma para el informe, en millones de guaraníes
unidad_de_los_indicadores|En qué unidad van los indicadores
diasCargados|Días con ventas cargadas
ultimoDiaCargado|Último día con ventas
ultimoDiaIncompleto|Último día si está a medio cargar
informe.unidad|Alcance de los indicadores
totalMes|Venta del mes
ventaExcluidaMayorista|Venta de CENTRAL, no incluida
sucursalesConVenta|Sucursales con venta
promedioPorDia|Venta promedio por día
ventaPorDia|Venta y clima de cada día
maxC|Temperatura máxima, °C
minC|Temperatura mínima, °C
lluviaMm|Lluvia en milímetros
pesoPorDiaDeLaSemana|Qué parte de la semana vende cada día, %
lunes|Porcentaje
martes|Porcentaje
miércoles|Porcentaje
jueves|Porcentaje
viernes|Porcentaje
sábado|Porcentaje
domingo|Porcentaje
top10|Las 10 de mayor venta
pctDelTotal|Parte del total, %
ultimas10|Las 10 de menor venta
diasConVenta|Días con venta
alertas|Alertas
informe.alertas|Alertas que se pasaron al informe
sucursal.alertas|Alertas analíticas de la sucursal
sinVentaEnLosUltimosDias|Sucursales sin venta en los últimos días
ultimaVenta|Fecha de la última venta
tendencia|Cómo viene en los últimos meses
vendiendoMenos|Sucursales que pierden participación
variacion|Variación, %
creciendo|Sucursales que ganan participación
variosDiasSinVenta|Sucursales con varios días sin venta
notas|Aclaraciones
criterio|Con qué criterio se armó
diasConDatoDeClima|Días con clima registrado
pronostico|Pronóstico de los próximos días
ultimasSemanas|Últimas 4 semanas
semana|Semana
variacionVsSemanaAnterior|Contra la semana anterior, %
sucursalesSemana|Sucursales que más cambiaron en la semana
compara|Qué semanas se comparan
mayoresCaidas|Las que más cayeron
mayoresSubas|Las que más subieron
ultimoDiaVsSemanaAnterior|Último día completo contra el mismo día de la semana anterior
ventaAntes|Venta del día de referencia
antes|Venta del día de referencia
mismosDiasDelMes|El mismo día de la semana a lo largo del mes
variacionVsAnterior|Contra el anterior, %
objetivosPublicados|Objetivo, avance y proyección publicados
corteMinorista|Corte de Minorista
minorista|Minorista
real|Vendido
avance|Vendido sobre el objetivo, %
proyeccionDelObjetivo|Proyección sobre el objetivo, %
totalEmpresa|Total de la empresa, con ingresos fijos
vsMesAnterior|Contra el mes anterior, %
vsMismoMesAnioAnterior|Contra el mismo mes del año anterior, %
comparaciones|Qué meses se comparan
vista|Vista de la pestaña Ranking
sucursales_en_el_mes|Sucursales con ventas ese mes
cantidad|Cantidad que cumple el filtro
sin_datos|Fechas sin ventas cargadas
mostradas|Cuántas vienen en esta respuesta
puesto_en_venta|Puesto por venta entre todas
supervisor|Supervisor
cerrada|Marcada como cerrada
promedio_por_dia_con_venta|Venta promedio de los días que vendió
dias_con_venta|Días con venta
proyeccion_hace_7_dias_pct|Proyección sobre el objetivo hace 7 días
cambio_puntos|Cuántos puntos mejoró
venta_ultimos_7_dias|Venta de los últimos 7 días
por|Agrupado por
estado_periodo|Si todos los meses del período están cerrados
meses_sin_cierre|Meses del período que no cerraron
solo_activas|Solo sucursales activas
evaluadas|Cuántas entraron en el ranking
sin_dato|Las que no se pudieron evaluar
nombres|Nombres
ranking|Filas en orden
sucursales_sin_datos_completos|A cuántas les falta algún mes
sucursales_con_objetivo|Cuántas tienen objetivo
monto_con_objetivo|Base del cumplimiento: solo las que tienen objetivo
sucursales_comparables|Cuántas tienen datos de los dos períodos
monto_comparable|Base de la variación: solo las comparables
diferencia_anual|Diferencia en guaraníes contra el año anterior
diferencia_mensual|Diferencia en guaraníes contra el mes anterior
avisos|Aclaraciones sobre los datos
mes_de_referencia|Mes contra el que se mide el crecimiento
comparadas|Cuántas entraron en la matriz
sin_referencia|Sucursales sin venta en el mes de referencia
cuadrantes|Los cuatro grupos
cuadrante|estrella (cumplen y crecen), facil (cumplen pero no crecen), empuje (crecen pero no llegan) o atencion (ni cumplen ni crecen)
venta_de_referencia|Venta del mes de referencia
ciudades_sugeridas_por_nombre|No hay ciudades cargadas y se dedujeron del nombre
fechas|Fechas
siguiente_fila|Valor de desde_fila para pedir lo que sigue; null si no hay más
venta_del_mes|Venta de todo el mes
habitual|Promedio de esa sucursal en ese día de la semana
contra_lo_habitual_pct|Contra el promedio de esa sucursal en ese día de la semana
buscar|Búsqueda aplicada
modo|par, mismo_dia o semanas
orden|Orden de la lista
dia_contra|Día de la semana de la fecha de referencia
venta_contra|Venta de la fecha de referencia
sucursales_con_venta_contra|Sucursales con venta en la fecha de referencia
dejaron_de_vender|Vendieron en la fecha de referencia y en esta no
volvieron_a_vender|Vendieron en esta fecha y en la de referencia no
semanas|Últimas 4 semanas, de lunes a domingo
completa|La semana tiene los 7 días cargados
comparada_con_los_mismos_dias|La semana está incompleta y se comparó solo con los mismos días
sucursales_comparan|Qué dos semanas compara la lista de sucursales
semana_del|Lunes de la semana comparada
contra_la_del|Lunes de la semana de referencia
total_alertas|Número del globito de la pestaña Alertas: sin venta reciente + vienen vendiendo menos
ultimos_dias_mirados|Días en los que se buscó venta
periodo_reciente|Período reciente de la comparación; null si faltan días
periodo_previo|Período previo de la comparación; null si faltan días
sin_venta_reciente|No vendió en los últimos días
ultima_venta|Fecha de la última venta
vienen_vendiendo_menos|Perdieron 20 % o más de participación (hasta 10)
variacion_de_participacion_pct|Cambio de su parte en la venta total, no de su monto
promedio_diario_previo|Venta por día en el período previo
promedio_diario_reciente|Venta por día en el período reciente
vienen_creciendo|Las que más participación ganaron; no son un problema
varios_dias_sin_venta|Tuvieron varios días sin venta en el mes
dias_sin_venta|Días sin venta
varios_dias_sin_venta_mostradas_en_pantalla|La pantalla muestra hasta 15
por_tipo|Cantidad por tipo de alerta
nivel|alto, medio o bajo
piso|Piso de venta mensual usado, en guaraníes
mes_cerrado|El mes ya cerró
sucursales_abiertas|Sucursales abiertas evaluadas
por_debajo|Cuántas no llegan al piso
siempre_por_debajo|Cuántas tampoco llegaron en ningún mes anterior con dato
venta_de_las_que_estan_por_debajo|Lo que venden entre todas
parte_de_la_venta_minorista_pct|Parte de la venta de Minorista
proyectan_por_debajo|Las que proyectan no llegar al piso
proyeccion_del_piso_pct|Proyección sobre el piso
falta_para_el_piso|Lo que falta para el piso
primera_venta_del_mes|Primera venta del mes
posible_apertura_en_el_mes|Empezó a vender este mes: puede ser una apertura
meses_anteriores|Venta de los meses anteriores
meses_con_dato|Meses anteriores con datos
meses_bajo_el_piso|Meses anteriores por debajo del piso
por_debajo_pero_llegan|Todavía no llegaron al piso, pero proyectan llegar
encontrada|Se encontró una sola sucursal
cerrada_desde|Fecha de cierre
promedio_de_las_sucursales|Venta promedio de todas
contra_el_promedio_pct|Contra el promedio de todas
marcas|Marcas que muestra la ficha
vende_menos_pct|Cuánto perdió de participación, si tiene esa marca
crece_pct|Cuánto ganó de participación, si tiene esa marca
bajo_la_lupa|Proyecta menos de 50 millones
ventas_diarias|Venta de cada día
candidatas|Sucursales parecidas: repetir con el sucursal_id
venta_cargada|Todo lo cargado, incluido un último día incompleto
canal|Canal de venta
fecha_cierre|Fecha en que se marcó como cerrada
primer_mes_con_venta|Primer mes con ventas registradas
acumulado_anual|Meses cerrados del año contra los mismos del anterior
meses_comparados|Cuántos meses se compararon
meses_excluidos|Meses que quedaron afuera por falta de datos
meses_sin_dato|Meses sin datos
dia_a_dia|Lectura del último día y del mes
venta_dia|Venta del último día completo
venta_dia_anterior|Venta del día anterior
mejor_dia_venta|Venta del mejor día
peor_dia|Día de menor venta
peor_dia_venta|Venta del peor día
ultima_fecha_con_venta|Última fecha con venta
hasta_mes|Hasta qué mes llega la tendencia
meses_seguidos_en_caida|Meses seguidos vendiendo menos que el mes anterior
meses_seguidos_en_crecimiento|Meses seguidos vendiendo más que el mes anterior
meses_seguidos_bajo_anio_anterior|Meses seguidos por debajo del año anterior
meses_seguidos_sobre_anio_anterior|Meses seguidos por encima del año anterior
en_recuperacion|Dos meses o más sobre el año anterior después de estar por debajo
variacion_3_meses_pct|Últimos 3 meses cerrados contra los mismos del año anterior
variacion_6_meses_pct|Últimos 6 meses cerrados contra los mismos del año anterior
variacion_12_meses_pct|Últimos 12 meses cerrados contra los 12 anteriores
promedio_ultimos_3|Promedio de los últimos 3 meses cerrados
promedio_historico|Promedio de los 12 meses previos a esos 3
contra_promedio_pct|Últimos 3 meses contra ese promedio
puesto_venta|Puesto por venta entre las activas
de|Entre cuántas
puesto_cumplimiento|Puesto por cumplimiento entre las activas
historico_mensual|Venta mes por mes
estado_filtrado|Qué sucursales se incluyeron
total_venta|Venta de las sucursales filtradas
total_venta_todas|Venta de todas, incluidas las cerradas
total_objetivo|Objetivo de las sucursales filtradas
comparado_con|Período de referencia
perdida|Mismas sucursales que vendieron menos
sucursales_en_caida|Cuántas vendieron menos
sucursales_que_explican_80|Cuántas juntan el 80 % de la pérdida
sucursales_que_crecen|Cuántas vendieron más
parte_de_la_perdida_pct|Parte de la pérdida total
parte_del_crecimiento_pct|Parte del crecimiento total
explica_el_80|Está en el grupo que junta el 80 %
crecimiento|Mismas sucursales que vendieron más
concentracion_de_ventas|En cuántas sucursales se junta la venta
sucursales_que_hacen_80|Cuántas juntan el 80 % de la venta
mismas_sucursales|Comparación sin aperturas ni cierres
anterior|Venta del período de referencia
grupos|Mismas sucursales, aperturas, cierres y sin datos completos
grupo|Grupo de sucursales
tendencias_hasta|Último mes de las tendencias
tres_meses_en_caida|Tres meses o más vendiendo menos que el mes anterior
bajo_su_promedio|Venden menos que su propio promedio
dia_de_la_semana|Venta promedio por día de la semana
venta_promedio|Venta promedio de ese día
peso_en_la_semana_pct|Parte de la venta de la semana
filas|Filas
abiertos|Tickets sin cerrar (abiertos, en curso o en espera)
vencidos|Abiertos que pasaron el plazo de su urgencia
urgentes|Abiertos con urgencia urgente
sin_tomar|Abiertos que nadie tomó
por_estado|Cantidad por estado
abierto|Cantidad
en_curso|Cantidad
en_espera|Cantidad
resuelto|Cantidad
cancelado|Cantidad
abiertos_por_urgencia|Tickets sin cerrar por urgencia
urgente|Cantidad
media|Cantidad
baja|Cantidad
resueltos_30_dias|Resueltos en los últimos 30 días
promedio_resolucion_horas|Horas promedio para resolver, últimos 30 días; null si no hubo
departamentos|Los mismos indicadores por departamento
departamento|Departamento o área
urgencia|Urgencia
sucursales_con_abiertos|Sucursales con tickets sin cerrar
mas_viejo|Cuándo se creó el más viejo sin cerrar
`;
export const CAMPOS = new Map(T.trim().split('\n').map((l) => { const i = l.indexOf('|'); return [l.slice(0, i), l.slice(i + 1)]; }));
export const significado = (ruta, campo) => CAMPOS.get(`${ruta}.${campo}`) || CAMPOS.get(campo);
