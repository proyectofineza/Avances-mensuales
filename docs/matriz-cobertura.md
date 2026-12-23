# Matriz de cobertura: pantallas del portal y Consulta ejecutiva

Todo lo que ve el perfil **Solo lectura**, contrastado con `/api/consulta/*`.
**Antes**: con las 10 consultas originales. **Ahora**: con las 27 actuales.
«Pantalla» = la prueba compara la API con lo que muestra el navegador; «cálculo» = la compara con las mismas funciones y datos que usa la pantalla.

| Pantalla | Qué muestra | Antes | Ahora | Consulta | Prueba |
|---|---|---|---|---|---|
| Dashboard | Proyección, avance, ritmo, faltante, unidades, situación | Parcial | Disponible | `/dashboard` | Pantalla |
| Dashboard | Vista rápida (unidades en riesgo, sucursales, fin de semana) | Faltante | Disponible | `/dashboard` (`vista_rapida`) | Cálculo |
| Dashboard | Evolución por publicación (gráfico) | Faltante | Disponible | `/dashboard` (`evolucion_por_publicacion`) | Cálculo |
| Dashboard | Composición (gráfico) e ingresos fijos | Parcial | Disponible | `/dashboard` (`composicion`) | Cálculo |
| Dashboard | Comparativa con mes y año anterior | Disponible | Disponible | `/dashboard`, `/resumen`, `/empresa` | Cálculo |
| Dashboard | Clima y ajuste por lluvia | Faltante | Disponible | `/dashboard` (`clima`) | Cálculo |
| Dashboard | Cuánto vender cada día (unidad y meta) y plan contra lo vendido | Faltante | Disponible | `/plan` | Pantalla |
| Comparativo anual | Acumulado, mejor mes, mayor caída, racha, proyección, serie de tres años | Parcial | Disponible | `/anual` | Pantalla |
| Comparativo anual | Variaciones por unidad, objetivo anual, qué falta para igualar | Faltante | Disponible | `/anual` (`comparar`) | Pantalla y cálculo |
| Cierre de mes | Resultado por unidad, comparación, evolución de la proyección | Parcial | Disponible | `/cierre` | Pantalla |
| Cierre de mes | Sucursales: mejores, peores, lejos del objetivo, ciudades | Faltante | Disponible | `/cierre` (`sucursales`) | Pantalla |
| Sucursales → Resumen | Totales, mejor día, venta por día, avance acumulado, peso semanal | Parcial | Disponible | `/sucursales-resumen` | Pantalla |
| Sucursales → Informe IA | Texto publicado, si quedó desactualizado e indicadores | Faltante | Disponible | `/informe` | Pantalla |
| Sucursales → Ranking | Más y menos venden, lejos del objetivo, más mejoraron, todas | Parcial | Disponible | `/ranking-portal` | Pantalla |
| Sucursales → Matriz | Cuadrantes, contra el año o el mes anterior | Faltante | Disponible | `/matriz` | Pantalla |
| Sucursales → Supervisores | Semáforo, venta, objetivo, proyección y sucursales | Parcial | Disponible | `/supervisores` | Pantalla |
| Sucursales → Ciudades | Venta, objetivo, proyección y sucursales | Parcial | Disponible | `/ciudades` | Pantalla |
| Sucursales → Mapa de calor | Venta por día y contra lo habitual | Parcial | Disponible | `/calor` (por partes) | Pantalla y cálculo |
| Sucursales → Comparar días | Un día contra otro, mismo día de la semana, 4 semanas | Faltante | Disponible | `/comparar` | Pantalla |
| Sucursales → Alertas | Las alertas operativas y el número del globito | Faltante | Disponible | `/alertas-portal` | Pantalla |
| Sucursales → Bajo la lupa | Por debajo del piso, siempre por debajo, por debajo pero llegan | Parcial | Disponible | `/lupa` (`piso`) | Pantalla |
| Sucursales → ficha | Puesto, marcas, objetivo, venta por día, peso semanal | Parcial | Disponible | `/ficha`; historia en `/sucursal` | Pantalla |
| Tickets | Abiertos, vencidos, urgentes, sin tomar, resueltos, por área y estado | Parcial | Disponible | `/tickets` | Pantalla y cálculo |
| Tickets | Tiempo promedio y sucursales con abiertos | Faltante | Disponible | `/tickets` | Cálculo |
| Consulta ejecutiva | Todas sus tablas | Disponible | Disponible | Las 10 originales | Cálculo |
| Carga de ventas | Datos publicados y sus cortes (esta pantalla no la ve Solo lectura) | Parcial | Disponible | `/publicacion` | Cálculo |

## Filtros

| Filtro | Consultas |
|---|---|
| Mes | Todas las de Sucursales, `/cierre`, `/publicacion`, `/informe` y las originales |
| Unidad | `/plan`, `/anual`, `/empresa` (en `/dashboard` y `/cierre` vienen todas) |
| Ciudad, supervisor y sucursal | `/ranking-portal`, `/matriz`, `/calor`, `/comparar`, `/alertas-portal`, `/lupa` |
| Supervisor o ciudad | `/supervisores`, `/ciudades`, y las originales |
| Departamento, estado, urgencia | `/tickets` |

## Lo que queda afuera a propósito

- El filtro por **encargado** y los nombres de encargados, de quien publicó y de quien cargó: son datos personales.
- Títulos, textos, fotos, personas y teléfonos de los tickets.
- Motivos de feriados y fechas especiales: es texto libre. Salen la fecha y su peso.
- Cargar, editar, publicar, usuarios, claves y configuración.
- Productos, cantidades, costos y márgenes: el portal todavía no los tiene.

## Diferencias que conviene conocer

- **Piso de Bajo la lupa:** en la pantalla lo elige cada persona y queda en su navegador. La API usa 50 millones salvo que se indique `piso`.
- **Clima:** la API usa el último pronóstico guardado por el portal, que se renueva dos veces por día y cuando alguien abre el Dashboard. Si tiene más de 3 horas, `vencido` es `true`.
- **Informe IA:** el texto es el publicado. Los indicadores son los actuales; si hubo cargas después, `aviso` lo dice.
- **Decimales:** la API da dos y la pantalla uno.
