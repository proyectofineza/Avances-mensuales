# Portal de Avance de Ventas — FINEZA S.A.

Especificación para construir la versión real a partir del prototipo aprobado en el canvas de diseño. Este documento es la fuente de verdad: si algo no está acá, preguntar antes de inventarlo.

---

## 1. Objetivo

Portal web interno donde:

- El **administrador** carga los objetivos mensuales y la venta acumulada de cada unidad de negocio, y pulsa **Publicar**.
- Al publicar, el **dashboard de los comerciales** se actualiza automáticamente y (opcional) se envía un **aviso a un canal de Microsoft Teams**.
- Los **comerciales** solo pueden ver el dashboard.

Ingreso con **cédula de identidad (CI) + PIN numérico**.

## 2. Restricciones del proyecto

- **Hosting: solo Netlify, plan gratis.** Nada de Supabase ni otra base externa.
- Cuidar minutos de build y créditos: **sin paso de build** (HTML + CSS + JS vanilla, sin React/Vite). Deploy con Netlify CLI desde la PC (`netlify deploy --prod`), que empaqueta las funciones localmente.
- Persistencia con **Netlify Blobs** (`@netlify/blobs`), lógica de servidor con **Netlify Functions** (Node 18+, ESM).
- Entregables de cada iteración: **un único zip** con todo lo que hay que subir.
- Todo el texto de la interfaz en **español (Paraguay)**, voseo ("Ingresá", "Usá", "Indicá").
- Moneda: guaraníes. Formato `Gs. 1.930 M` (millones, separador de miles con punto, `toLocaleString('es-PY')`). Porcentajes con coma decimal: `70,4%`.

## 3. Unidades de negocio

| id    | Nombre visible     | Grupo     | Días operativos        |
|-------|--------------------|-----------|------------------------|
| `may` | Mayorista          | Baratote  | Lunes a domingo        |
| `min` | Minorista          | Baratote  | Lunes a domingo        |
| `fgl` | Fineglass          | —         | Lunes a viernes, sin feriados |
| `fbt` | Fineboats          | —         | Lunes a domingo        |

Baratote se muestra como **general** (suma de Mayorista + Minorista) y **por canal**. Cada canal tiene su propio objetivo; el objetivo general de Baratote es la suma de ambos.

En todas las tablas (Cargar ventas, Ritmo necesario) Baratote figura como **unidad de negocio** con sus totales, y Mayorista y Minorista debajo como **subcategorías**. La fila de Baratote es de solo lectura: se calcula sumando los canales.

## 4. Roles

| Rol           | Puede                                                                 |
|---------------|-----------------------------------------------------------------------|
| `admin`       | Cargar ventas y publicar; alta/activar/desactivar usuarios; ver dashboard |
| `comercial`   | Solo ver el dashboard                                                  |
| `moderador`   | Moderador de tickets: solo la pestaña Tickets, con los tickets de sus áreas (`areas`, `'*'` = todas). No ve las ventas (el servidor le niega todo lo que no lo nombra: `requireUser` sin lista = admin, comercial y lectura) |
| `lectura`     | Solo lectura: Dashboard, Sucursales, Comparativo anual, Cierre de mes, Consulta ejecutiva y **todos** los tickets (con exportar a Excel/PDF), sin cambiar nada. Todo lo que guarda algo le da 403 y no se le pueden asignar tickets |

- Las **sucursales** no son usuarios: entran a su propio portal (sucursal.html) con PIN + equipo autorizado y solo ven sus ventas y sus pedidos de asistencia.

- Un usuario **inactivo** no puede ingresar (mensaje: "Tu usuario está desactivado. Consultá con el administrador.").
- Un admin **no puede desactivarse a sí mismo** (en su fila se muestra "Sesión actual").
- Debe existir siempre al menos un admin activo (validar en servidor).

## 5. Reglas de cálculo

Para cada unidad, con `corte` = fecha de corte publicada (YYYY-MM-DD):

```
diasOperados  = días operativos del mes desde el 1 hasta 'corte' inclusive
diasMes       = días operativos totales del mes
avance        = real / objetivo
proyeccion    = real / diasOperados * diasMes
proyeccionPct = proyeccion / objetivo
ritmoIdeal    = diasOperados / diasMes
faltante      = max(objetivo - real, 0)
diasRestantes = diasMes - diasOperados
necesarioDia  = faltante / diasRestantes      (0 si no quedan días)
promedioDia   = real / diasOperados
```

"Días operativos" depende de la unidad (tabla de la sección 3). Fineglass solo cuenta lunes a viernes, sin los feriados del reporte (`feriados`, se cargan en Cargar ventas; si el reporte no trae la lista valen `FERIADOS_INICIALES`).

**Totales**: real total = suma de las 4 unidades; objetivo total = suma; proyección total = **suma de las proyecciones de cada unidad** (no recalcular con días, porque Fineglass tiene otro calendario). El "ritmo ideal a hoy" del KPI total usa calendario lunes a domingo.

**Estado** (según `proyeccionPct`):

| Condición      | Texto       | Fondo     | Texto color |
|----------------|-------------|-----------|-------------|
| ≥ 100%         | En camino   | `#DCFCE7` | `#166534`   |
| ≥ 90% y < 100% | Ajustado    | `#FDF0DC` | `#92400E`   |
| < 90%          | En riesgo   | `#FBE4E8` | `#9F1239`   |

En la tabla de ritmo, "Necesario/día" va en naranja `#92400E` si es mayor al promedio actual; si no, azul `#1E3A8A`.

## 6. Pantallas

Layout fluido, contenedor `max-width: 1280px`, padding 24px, todo usable en celular (los paneles laterales pasan abajo, las tablas anchas scrollean horizontalmente dentro de su caja).

### 6.1 Inicio de sesión
- Fondo blanco, centrado, ancho máx. 420px.
- Arriba: logo **Fineza** (200px de ancho) y debajo "Portal de avance de ventas".
- Tarjeta con: título "Ingresar", subtítulo "Usá tu número de cédula y tu PIN de acceso.", campo **Cédula de identidad** (solo dígitos), campo **PIN de acceso** (password, numérico, 4–6 dígitos), botón **Ingresar**.
- Error: "Cédula o PIN incorrectos." en caja rosa.
- Debajo: "NUESTRAS UNIDADES DE NEGOCIO" y los logos **Baratote** (alto 24px), **Fine Glass Solutions** (44px) y **Fine Boats** (48px), en fila, centrados, con wrap.
- Quitar la caja de "usuarios de prueba" del prototipo.

### 6.2 Encabezado (todas las pantallas internas)
- Fondo gris `#E4E7EC`, borde inferior `#CDD2DA`.
- Izquierda: **solo el logo Fineza** (alto 42px), sin texto al lado.
- Centro (solo admin): pestañas **Cargar ventas · Usuarios · Dashboard**. Activa: fondo `#0B3F86`, texto blanco. Inactiva: transparente, texto `#374151`. Alto 40px.
- Derecha: nombre del usuario, chip de rol (fondo blanco, texto `#0B3F86`), botón **Salir** (blanco, borde `#B4BBC6`).
- Debajo del encabezado, aviso azul descartable cuando se publica: "Reporte publicado con corte al DD/MM/AAAA. Aviso enviado al canal de Teams [nombre]." o "... Sin aviso a Teams."

### 6.3 Admin · Cargar ventas
- Panel principal: título "Cargar ventas", subtítulo "Actualizá la venta acumulada del mes y publicá. Los comerciales ven el cambio al instante."
- Chip de estado: "Cambios sin publicar" (naranja) / "Al día con lo publicado" (azul).
- Campo **Fecha de corte** (date), para Mayorista, Fineglass y Fineboats, y **Minorista hasta (día cerrado)** (`corteMin`). Al cambiar el corte, Minorista queda en ese día si ya terminó o en ayer si el corte es hoy; se puede cambiar a mano. Cada unidad proyecta con su fecha; Baratote y Total suman las proyecciones y su ritmo ideal pondera los días de cada unidad por su objetivo. El plan día a día arranca en el primer día que Minorista no cerró. Un reporte sin `corteMin` usa el mismo corte para todas. Un mes está completo solo si las dos fechas llegan al último día.
- Tabla: Unidad (con grupo y "lun a lun" / "lun a vie") · Objetivo mensual (Gs.) · Venta acumulada (Gs.) · Avance (calculado en vivo). Inputs con separador de miles, solo dígitos.
- Checkbox **"Avisar en el canal de Teams al publicar"** (marcado por defecto).
- Botones **Descartar cambios** (vuelve a lo publicado) y **Publicar** (primario).
- Validación: fecha obligatoria; objetivo > 0 en todas las unidades. Mensaje: "Falta el objetivo mensual de X."
- Panel lateral "Última publicación": corte, fecha/hora de publicación, quién publicó, avance total, botón **Ver como comercial** (va al Dashboard).
- Panel lateral "Cómo se proyecta" con la fórmula en una línea y la aclaración de calendarios.
- El borrador se guarda en el servidor (para no perderlo si se cierra el navegador), separado de lo publicado. Los comerciales nunca ven el borrador.

### 6.4 Admin · Usuarios
- Formulario "Alta de usuario": Cédula, Nombre y apellido, PIN (4 a 6 dígitos), Rol (Comercial por defecto / Administrador), botón **Dar de alta**.
- Validaciones: cédula ≥ 5 dígitos y no repetida; nombre obligatorio; PIN 4–6 dígitos. Éxito: "X fue dado de alta como Comercial."
- Lista: Cédula (con puntos) · Nombre · Rol · Estado (chip Activo/Inactivo) · acción **Activar/Desactivar**. Encabezado con "N usuarios · M activos".
- Agregar (no estaba en el prototipo): acción **Restablecer PIN** por usuario.

### 6.5 Dashboard (comercial y admin)
1. Título "Avance de ventas · Octubre 2026" (mes del corte) + "Corte al DD/MM/AAAA · Publicado DD/MM/AAAA HH:MM por Nombre".
2. **4 KPIs** en grilla (`auto-fit, minmax(230px, 1fr)`):
   - Venta acumulada (al corte)
   - Objetivo del mes ("Faltan Gs. X M")
   - Avance sobre objetivo ("Ritmo ideal a hoy X%")
   - Proyección al cierre — tarjeta oscura `#111827`, texto blanco: monto, "% del objetivo · Estado"
3. **Tarjetas por unidad** (`auto-fit, minmax(340px, 1fr)`): Baratote, Fineglass, Fineboats.
   - Título, "Opera lunes a lunes · día X de Y", chip de estado.
   - % de avance grande (34px) + "de avance · proyecta X%".
   - **Barra de avance** (alto 14px, escala 0–120%): fondo `#EEF0F3`, proyección en `#BFD0F7`, real en `#1D4ED8` encima, línea vertical negra del objetivo (100%) en la posición 83,3%.
   - Fila Real · Proyección · Objetivo.
   - Baratote además muestra los canales Mayorista y Minorista con barra fina (8px) y "X% · proy. Y% · real de objetivo".
   - Leyenda debajo de las tarjetas: Venta real / Proyección al cierre / Objetivo (100%).
4. Fila inferior con dos paneles:
   - **Evolución del avance total**: columnas, una por publicación del mes (máx. 8 últimas), alto 200px, la última en `#1D4ED8` y las anteriores en `#93A9E8`, % arriba de cada columna, fecha DD/MM abajo, y una **línea naranja `#B45309`** en cada columna marcando el ritmo ideal a esa fecha. Escala: 100% del objetivo = 82% del alto.
   - **Ritmo necesario para llegar**: tabla Unidad · Faltante · Días · Prom./día · Necesario/día (montos en millones). Nota al pie explicando el color naranja.

Los gráficos se dibujan con HTML/CSS (divs con alto/ancho en %), sin librería de gráficos.

## 7. Sistema visual

- Tipografía: **IBM Plex Sans** (Google Fonts, 400/500/600/700), `font-variant-numeric: tabular-nums`.
- Colores:

| Uso                     | Color     |
|-------------------------|-----------|
| Fondo de página         | `#F3F4F6` |
| Superficie / tarjetas   | `#FFFFFF` |
| Bordes                  | `#E2E5EA` |
| Bordes de inputs        | `#C9CED6` |
| Texto principal         | `#111827` |
| Texto secundario        | `#5B6472` |
| Azul primario (botones, barras) | `#1D4ED8` |
| Azul Fineza (pestaña activa) | `#0B3F86` |
| Proyección (barra clara) | `#BFD0F7` |
| Ritmo ideal             | `#B45309` |
| Encabezado              | `#E4E7EC` |

- Radios: tarjetas 12px, inputs/botones 8px, chips 999px.
- Inputs y botones de 44–46px de alto (táctil).
- Sin emojis, sin degradados.

## 8. Logos

En la carpeta `logos/` de este paquete (PNG recortados, fondo transparente o blanco):

- `fineza.png` — encabezado y login
- `baratote.png`, `fineglass.png`, `fineboats.png` — fila de unidades del login

Copiarlos a `public/img/`.

## 9. Arquitectura

```
portal-avance-ventas/
├── netlify.toml
├── package.json            # dependencias: @netlify/blobs
├── public/                 # se publica tal cual, sin build
│   ├── index.html          # login
│   ├── app.html            # app (encabezado + vistas por hash: #ventas, #usuarios, #dashboard)
│   ├── css/styles.css
│   ├── js/api.js           # fetch a /api/*
│   ├── js/calc.js          # reglas de la sección 5 (reutilizable)
│   ├── js/app.js           # entrada: sesión, menú y ruteo por hash (ver 12.32)
│   ├── js/vistas/          # un módulo por vista + comun.js (ver 12.32)
│   └── img/                # logos
└── netlify/functions/
    ├── login.mjs
    ├── logout.mjs
    ├── me.mjs
    ├── dashboard.mjs       # GET datos publicados + historial del mes
    ├── draft.mjs           # GET/PUT borrador (admin)
    ├── publish.mjs         # POST publicar (admin) + aviso Teams
    └── users.mjs           # GET/POST/PATCH usuarios (admin)
```

`netlify.toml`:
```toml
[build]
  publish = "public"
  functions = "netlify/functions"

[[redirects]]
  from = "/api/*"
  to = "/.netlify/functions/:splat"
  status = 200
```

### 9.1 Datos (Netlify Blobs, store `ventas`)

| Clave             | Contenido |
|-------------------|-----------|
| `users`           | `[{ ci, nombre, rol, activo, pinHash, pinSalt, creado, intentosFallidos, bloqueadoHasta }]` |
| `draft`           | `{ corte, obj: {may,min,fgl,fbt}, real: {...}, actualizado, por }` |
| `published`       | `{ corte, obj, real, publicadoEn, por }` |
| `history/AAAA-MM` | `[{ corte, real, obj }]` — una entrada por fecha de corte; si se republica el mismo corte, se reemplaza |

Montos como enteros en guaraníes.

### 9.2 API

| Método | Ruta              | Rol    | Descripción |
|--------|-------------------|--------|-------------|
| POST   | `/api/login`      | —      | `{ci, pin}` → cookie de sesión |
| POST   | `/api/logout`     | todos  | borra cookie |
| GET    | `/api/me`         | todos  | `{ci, nombre, rol}` |
| GET    | `/api/dashboard`  | todos  | `published` + `history` del mes del corte |
| GET    | `/api/draft`      | admin  | borrador (si no hay, copia de publicado) |
| PUT    | `/api/draft`      | admin  | guarda borrador |
| POST   | `/api/publish`    | admin  | `{avisarTeams}` → copia borrador a publicado, actualiza historial, envía aviso |
| GET    | `/api/users`      | admin  | lista (sin hashes) |
| POST   | `/api/users`      | admin  | alta |
| PATCH  | `/api/users/:ci`  | admin  | `{activo}` o `{pin}` |
| GET    | `/api/sucursales-config` | todos | listado maestro y objetivos del mes (ver 12.18) |
| POST   | `/api/sucursales-config` | admin | reemplaza listado u objetivos del mes |

El dashboard del comercial refresca solo cada 60 s (y al volver a la pestaña) para ver publicaciones nuevas sin recargar.

### 9.3 Seguridad
- Cambiar el PIN de un usuario cierra sus sesiones abiertas (la sesión lleva una marca del PIN vigente).
- `handler` rechaza todo cambio (POST, PUT, PATCH, DELETE) que el navegador marque como venido de otro sitio o subdominio.
- Cabeceras de seguridad de las páginas en `netlify.toml` (CSP, sin marcos de otros sitios). Si se agrega un recurso externo, sumarlo ahí: las pruebas de pantallas usan las mismas.
- PIN guardado con `crypto.scrypt` + salt aleatorio; comparación con `timingSafeEqual`.
- Sesión: cookie `HttpOnly; Secure; SameSite=Lax`, token firmado con HMAC-SHA256 (`SESSION_SECRET`), expira en 12 h. El rol se verifica en **cada** función, nunca solo en el front.
- Hasta 5 PIN equivocados por cada ventana de 15 minutos, en el portal y en el de sucursales (`netlify/lib/intentos.mjs`, blobs `intentos/<id>/<ventana>-<lugar>`). Cada intento se anota **antes** de comprobar el PIN y con escritura condicional (`onlyIfNew`, `@netlify/blobs` 10 o posterior): mandar muchos a la vez no lo evita. Restablecer el PIN destraba en el momento.
- Primer admin: se crea desde variables de entorno si `users` está vacío.

### 9.4 Variables de entorno (Netlify → Site settings → Environment variables)

| Variable              | Uso |
|-----------------------|-----|
| `SESSION_SECRET`      | firma de sesiones (cadena larga aleatoria) |
| `ADMIN_CI`            | cédula del primer administrador |
| `ADMIN_PIN`           | PIN inicial del primer administrador |
| `ADMIN_NOMBRE`        | nombre del primer administrador |
| `TEAMS_WEBHOOK_URL`   | URL del flujo de Teams (si falta, no se envía aviso) |
| `TEAMS_CANAL`         | nombre del canal para el mensaje de confirmación |
| `PORTAL_URL`          | URL pública del sitio para el botón del aviso |
### 9.5 Aviso a Teams
- Crear en Teams, en el canal elegido: **Workflows → "Publicar en un canal cuando se recibe una solicitud de webhook"**, copiar la URL → `TEAMS_WEBHOOK_URL`. (Los conectores clásicos "Incoming Webhook" de Office 365 están siendo retirados; usar Workflows.)
- `publish.mjs` hace `POST` con una **Adaptive Card**:
  - Título: "Reporte de ventas actualizado"
  - "Corte al DD/MM/AAAA · publicado por Nombre"
  - Dos datos: Avance total X% · Proyección al cierre Y%
  - Línea: "Baratote X% · Fineglass Y% · Fineboats Z%"
  - Botón "Abrir dashboard" → `PORTAL_URL`
- Si el envío falla, la publicación igual queda hecha y el aviso de la app dice "Publicado, pero no se pudo enviar el aviso a Teams."

## 10. Criterios de aceptación

1. Un comercial no puede acceder a `/api/draft`, `/api/publish` ni `/api/users` (403), aunque manipule el front.
2. Al publicar, otro navegador con un comercial ve los datos nuevos en ≤ 60 s sin recargar.
3. La proyección de Fineglass usa solo lunes a viernes; Baratote y Fineboats, todos los días.
4. Republicar la misma fecha de corte reemplaza el punto del historial, no lo duplica.
5. Usuario inactivo o PIN incorrecto no ingresa; 5 fallos bloquean 15 min.
6. Todo funciona en celular (≥ 360px) sin scroll horizontal de la página.
7. Sin paso de build: `public/` se sirve tal cual.

## 11. Deploy

```bash
npm install
npm i -g netlify-cli
netlify login
netlify init            # o netlify link si el sitio ya existe
netlify deploy --prod
```

Cargar las variables de entorno antes del primer deploy. Probar localmente con `netlify dev`.

## 12. Agregados posteriores

### 12.1 Días para la proyección (automático o manual)
- En Cargar ventas, tarjeta "Días para la proyección" con selector **Automático / Manual**.
- Automático: días según calendario de cada unidad (sección 5).
- Manual: el admin carga por unidad **Días del mes** y **Día en curso** (días operados hasta el corte). Al pasar a manual se precargan los del calendario.
- Validación manual: días del mes ≥ 1 y día en curso entre 1 y los días del mes.
- En manual, Baratote y el total usan los días de la unidad con mayor objetivo, y el ritmo ideal total es el promedio de cada unidad ponderado por objetivo.
- Se guarda en `draft`/`published`/`history` como `dias: { modo, may: {mes, curso}, ... }`.

### 12.2 Comparativa
- El admin carga por unidad la venta de cierre del **mes anterior** y del **mismo mes del año anterior** (`comp: { ant: {...}, aa: {...} }`). Vacío = sin dato.
- El dashboard compara la **proyección al cierre** del mes actual contra ambos: variación % por unidad, Baratote (con sus canales) y total, con barras. La tarjeta de Proyección y el aviso de Teams muestran la variación total.

### 12.3 Colores y torta
- Color por unidad: Mayorista `#DC2626`, Minorista `#F59E0B`, Fineglass `#0D9488`, Fineboats `#1D4ED8` (Baratote usa el rojo). Tono claro para la proyección.
- Evolución: columnas apiladas por unidad.
- "Composición de la venta": torta (dona) con la venta acumulada por canal, hecha con CSS `conic-gradient`.

### 12.4 Proyección al cierre destacada
- Reemplaza la tarjeta oscura de KPIs por una sección oscura de ancho completo, arriba del dashboard: monto proyectado grande, estado, brecha contra el objetivo, venta necesaria por día vs promedio actual, medidor semicircular (0–120%, marca blanca en 100%) y variación vs mes anterior y año anterior.
- Debajo, una mini tarjeta por unidad (Baratote, sus canales, Fineglass, Fineboats) con proyección, % del objetivo y variación vs mes anterior.

### 12.5 Prueba del aviso a Teams
- `GET /api/teams` (admin): si `TEAMS_WEBHOOK_URL` está configurado y el canal.
- `POST /api/teams` (admin): envía la tarjeta con lo publicado, marcada "AVISO DE PRUEBA".
- Panel "Aviso a Teams" en Cargar ventas con el estado y el botón **Enviar aviso de prueba**.

### 12.6 Minorista ponderado por día de la semana
- La venta minorista se concentra de viernes a domingo, así que en modo automático su proyección es `real / fracción`, donde `fracción` = suma de pesos de los días ya transcurridos ÷ suma de pesos de todos los días del mes. El ritmo ideal de Minorista es esa misma fracción.
- Pesos iniciales (% de la semana), del análisis de ventas por sucursal de octubre 2026, sin CENTRAL: lun 1,4 · mar 9,3 · mié 9,8 · jue 8,8 · vie 18,8 · sáb 27,7 · dom 24,2 (viernes a domingo ≈ 70,7%).
- Prueba con esos datos (proyectar el acumulado al día 22 desde cada corte): error promedio lineal 10,6% vs ponderado 2,7%.
- El admin edita los pesos en Cargar ventas ("Peso por día de la semana · Minorista"); si no suman 100 se reparten en proporción. Se guardan como `pesos` en draft/published/history.
- En modo manual de días no se pondera: se usan los días cargados.

### 12.7 Fineboats referencial
- Fineboats mantiene la proyección lineal, pero marcada como **Referencial** en todo el dashboard, porque sus ventas no siguen un ritmo diario. Igual suma en la proyección total.

### 12.8 Clima y Minorista ajustada por lluvia (referencial)
- `GET /api/clima` (cualquier usuario): pronóstico diario del área central (Asunción, -25,30 / -57,60) desde **MET Norway** (`api.met.no`, gratuito también para uso comercial; pide User-Agent identificado). Se guarda en Blobs (`clima`) y se renueva cada 3 h; si falla, sirve el último guardado.
- Dashboard: tarjeta "Clima para lo que queda del mes" con un recuadro por día (máxima, lluvia, peso del día en el mes de Minorista), los viernes a domingo resaltados y los días con lluvia ≥ 5 mm en azul.
- Proyección de Minorista **ajustada por lluvia**, marcada **Referencial**: a lo que falta del mes (según la ponderación) se le aplica ×0,89 en días con lluvia ≥ 5 mm y ×1,08 en días secos; días sin pronóstico quedan igual. Factores del análisis de octubre 2026 (lluvia vs venta por sucursal, cada día contra el promedio de su día de la semana, 19 días sin lunes: r = −0,50). No reemplaza la proyección principal ni suma en el total. No aplica con días en manual.

### 12.9 Solicitud de acceso con aprobación
- En el ingreso, "¿No tenés usuario? Solicitá acceso": el comercial carga cédula, nombre y apellido y PIN (dos veces). `POST /api/solicitud` (público) crea el usuario con `pendiente: true`, `activo: false`, rol Comercial.
- Mientras está pendiente no puede ingresar: "Tu solicitud todavía está pendiente…".
- Admin · Usuarios: tarjeta "Solicitudes pendientes" con **Aprobar** (`PATCH /api/users/:ci {aprobar: true}`) y **Rechazar** (`DELETE /api/users/:ci`, solo para pendientes). La pestaña Usuarios muestra el número de pendientes.
- Protección: máximo 5 solicitudes por hora por conexión (IP) y 100 pendientes en total. Si la cédula ya tiene usuario o una solicitud, se avisa sin crear otra.

### 12.10 Auditoría de conexiones
- Por usuario, en Blobs `actividad/<ci>`: `ultimoIngreso` (login con PIN), `ultimaActividad` (abrir el portal o ver el dashboard; se registra como mucho cada 10 min) e `ingresos` (cantidad de logins).
- Clave separada por usuario para no reescribir la lista `users` en cada visita.
- Admin · Usuarios: columna **Última conexión** ("recién", "hace 3 h", "ayer 14:20" o fecha y hora; en naranja si pasaron más de 7 días; "Nunca ingresó"), con la cantidad de ingresos y el detalle al pasar el mouse.
- Al eliminar un usuario se borra también su registro de actividad.

### 12.11 Ventas por sucursal (Baratote Minorista)
- Menú **Sucursales** (admin y comerciales). Los comerciales ven las pestañas Dashboard · Sucursales.
- Carga (solo admin): archivo CSV o filas pegadas de Excel con **sucursal, fecha, monto**, con o sin títulos. Acepta tabulado, `;` o `,`; fechas `AAAA-MM-DD`, `DD/MM/AAAA`, `DD/MM/AA`, número de serie de Excel, o solo el día eligiendo el mes (formato `SUCURSAL, Suma de MONTO, Día`). Montos en guaraníes con o sin puntos. Se revisa antes de guardar y se listan las líneas con problemas.
- Guardado en Blobs por mes: `sucursales/AAAA-MM` → `{ mes, filas: [{ sucursal, fecha, monto }], actualizado, por }`, índice `sucursales/index`. Al cargar, se **reemplazan completas las fechas incluidas** y se conserva el resto del mes. El admin puede borrar un mes.
- Vista: venta Minorista del mes, sucursales con venta, promedio por día y mejor día; gráfico de venta por día (viernes a domingo resaltados); peso por día de la semana del mes; ranking de sucursales con buscador y detalle día por día al tocar una fila.
- **CENTRAL** (Mayorista) se muestra aparte y no suma en Minorista (`NO_MINORISTA` en `public/js/sucursales.js`).
- Organización de la vista (para no tener que bajar tanto):
  - La tarjeta de carga empieza **plegada** (se abre sola si no hay datos).
  - Pestañas internas **Resumen · Ranking · Mapa de calor · Alertas** (se recuerda la última elegida en el navegador).
  - Resumen: indicadores, venta por día, peso por día de la semana y las 5 que más venden.
  - Ranking: 10 que más venden / 10 que menos / todas; el buscador busca en todas.
  - Mapa de calor: sucursales × días, cada sucursal en su propia escala (más oscuro = su mejor día; gris = sin venta).
  - Alertas: sin venta en los 2 últimos días cargados sin contar lunes; caídas y subas de 20% o más comparando la participación en los últimos 7 días contra los días anteriores del mes (desde 10 días cargados); 3 o más días sin venta en el mes sin contar lunes. El número de alertas se muestra en la pestaña.
  - **Comparar días** (`compararDias` y `mismoDiaSemana` en `public/js/sucursales.js`), sin CENTRAL:
    - *Un día contra otro*: dos fechas cualesquiera (pueden ser de meses distintos; el otro mes se pide al servidor). Total de cada día, sucursales con venta, diferencia y variación; tabla por sucursal con las 10 que más cayeron, las 10 que más subieron o todas, y buscador. Por defecto compara el último día completo contra el mismo día de la semana anterior; si el último cargado vendió menos del 30% de lo normal para ese día de la semana, se lo toma como incompleto y se avisa.
    - *Mismo día de la semana*: todos los lunes, martes… del mes, con el total y la variación contra el anterior, y la tabla por sucursal con cada fecha y la variación entre los dos últimos.
  - El detalle de una sucursal se abre en un **panel lateral** (pantalla completa en celular): puesto, venta, % del total, promedio por día, días con venta, comparación con el promedio de sucursales, venta por día, peso por día de la semana y sus alertas.
- La forma de fila `{ sucursal, fecha, monto }` es la que se va a migrar a una tabla en Supabase (etapa 5), donde se sumarán artículo, proveedor y marca.

### 12.12 Análisis del mes con IA (sin costo de API)
- Pestaña **Informe IA** en Sucursales. El portal **no llama a ninguna IA**: el administrador usa su propia suscripción de chat.
- Paso 1 (admin): **Copiar para Claude** copia al portapapeles las instrucciones del informe y un resumen del mes en JSON (`public/js/informe.js` → `armarContexto` + `textoParaCopiar`): totales, venta por día, peso por día de la semana, top y últimas 10, alertas, último día contra la semana anterior, mismos días del mes y, si son del mismo mes, los objetivos y la proyección publicados. No incluye las planillas completas. Botón **Abrir Claude** (claude.ai).
- Paso 2 (admin): pega la respuesta, ve la vista previa y la **publica**; puede reemplazarla o borrarla.
- Comerciales: ven el análisis publicado con formato (títulos `#`, viñetas `-` o `1.`, **negrita**), quién y cuándo lo publicó, y un aviso si se cargaron datos después.
- `GET /api/informe?mes=AAAA-MM` (todos), `POST /api/informe { mes, texto }` y `DELETE /api/informe?mes=` (admin). Blobs `informes/AAAA-MM` → `{ mes, texto, publicado, por, basadoEn }`. Máximo 20.000 caracteres.

### 12.13 Diseño oscuro "vidrio" con animaciones
- Reemplaza el sistema visual de la sección 7. Tema **oscuro por defecto** con tarjetas translúcidas (fondo con brillo suave, borde fino, desenfoque), radios de 20 px y tipografía **Plus Jakarta Sans**. **Tema claro** opcional con el botón del menú; se guarda en el navegador (`localStorage` `tema`) y se aplica antes de pintar.
- Todos los colores salen de variables CSS (`--vidrio`, `--text`, `--c-may`, `--c-min`, `--c-fgl`, `--c-fbt`, `--calor-*`, etc.) definidas para `:root` (oscuro) y `html[data-tema="claro"]`.
- **Menú lateral** (reemplaza las pestañas del encabezado): logo, grupos *Tableros* (Dashboard, Sucursales) y *Administración* (Cargar ventas, Usuarios, solo admin), botón de tema y tarjeta de usuario con iniciales y botón de salir. En pantallas de hasta 900 px se esconde y se abre con ☰ desde una barra superior.
- Indicadores con ícono en un recuadro del color de la unidad y un brillo suave.
- **Animaciones**: tarjetas que aparecen con un leve desplazamiento escalonado; barras que crecen; columnas que suben; la dona se dibuja en círculo; el medidor de la proyección se llena; los números grandes cuentan hasta su valor; el panel de detalle entra desde el costado; elevación al pasar el mouse por tarjetas y filas. Todo se desactiva con "reducir movimiento" del sistema.

### 12.14 Clima registrado y comparativa por semanas
- **Historial de clima propio** (no hay una fuente gratuita y de uso comercial con el clima ya ocurrido en Paraguay): cada vez que se renueva el pronóstico, el portal guarda en Blobs `clima-historial` el último pronóstico hecho antes de que empiece cada día (menos de 24 h de anticipación). Las fechas futuras se actualizan; las de hoy y pasadas quedan fijas (`netlify/lib/clima.mjs` → `mezclarHistorial`).
- Tarea programada `clima-diario` (02:00 y 14:00 UTC = 23:00 y 11:00 en Asunción) para que el historial se complete aunque nadie abra el portal. `GET /api/clima?mes=AAAA-MM` devuelve además el clima registrado del mes.
- **Comparar días → Últimas 4 semanas** (lunes a domingo), cruzando meses si hace falta: total de cada semana, días cargados y variación contra la semana anterior; la semana en curso se compara contra los mismos días de la semana anterior. Tabla por sucursal con cada semana y la variación entre las dos últimas semanas completas (`ultimasSemanas` en `public/js/sucursales.js`). Se cuenta hasta el último día completo.
- El **resumen para la IA** suma el clima de cada día con venta (máxima, mínima, lluvia), el pronóstico de los próximos días, el criterio del negocio (bebidas: sol y calor favorecen; lluvia y frío bajan la venta) y las últimas 4 semanas con las sucursales que más cambiaron. Nueva sección del informe: **Clima y próximos días**.

### 12.15 Optimización para celular
- Hasta 900 px: **barra de navegación inferior** (Inicio, Sucursales, Cargar y Usuarios para admin, **Más** abre el menú con tema y salir), respetando la zona segura del iPhone. La barra superior queda con logo y título de la sección.
- Dashboard: **saltos a secciones** fijos debajo de la barra superior (Proyección, Unidades, Clima, Gráficos, Comparativa, Ritmo). Pestañas de Sucursales fijas al hacer scroll, con aviso de que hay más a la derecha.
- Hasta 600 px: las tablas de **Cargar ventas** y **Usuarios** se muestran como **tarjetas** (rótulo + valor, campos a lo ancho); las tablas de análisis ocultan columnas secundarias (`.opc`): ranking sin % / prom. / días, comparar sin diferencia, semanas y mismos días con las dos últimas columnas, ritmo sin días. Indicadores en dos columnas.
- Objetivo: nada se sale de la pantalla a 375 px (verificado en todas las vistas).

### 12.16 Mapa de calor más claro
- Dos escalas a elegir: **Vs. lo habitual** (por defecto: cada día contra lo que esa sucursal vende normalmente ese día de la semana; verde = mejor, rojo = peor, gris = normal, ±40% ya es el color más fuerte) y **Monto vendido** (todas en la misma escala).
- Leyenda arriba, encabezado con letra del día y número, separación entre semanas, columna de total. Al pasar el mouse o tocar un cuadrito, la barra de arriba explica el dato (monto y variación contra sus días iguales). El nombre abre el panel de la sucursal. Muestra 30 sucursales y un botón para ver todas.

### 12.17 Dashboard y resumen
- **Avance acumulado del mes** (Sucursales → Resumen): venta acumulada de Minorista día a día contra el ritmo para llegar al objetivo publicado (ponderado por día de la semana) y la proyección hasta fin de mes, con una frase de si va adelantada o atrasada.
- **Mini gráfico** en cada tarjeta de unidad (Baratote, Fineglass, Fineboats) con el avance de las últimas publicaciones del mes.
- **Vista rápida** para comerciales: proyección al cierre, avance contra el ritmo ideal, unidades en riesgo, sucursales sin venta reciente o que caen, y el clima del próximo fin de semana. Botón **Ver detalle** para el dashboard completo (se recuerda la elección).

### 12.18 Listado de sucursales, zonas y objetivos
- **Configurar sucursales** (admin, en Sucursales): planilla `sucursal, zona, encargado` (Blob `sucursales-maestro`) y planilla `sucursal, objetivo` por mes (Blob `sucursales-objetivos/AAAA-MM`). CSV o pegado de Excel; **Descargar planilla base** arma el CSV con las sucursales conocidas (la zona viene sugerida por el nombre sin el número final; los objetivos vacíos no se cargan). Antes de guardar se muestra un resumen y las sucursales que no coinciden con ninguna con ventas.
- La planilla de objetivos acepta la columna con el nombre del mes ("Noviembre") en lugar de "Objetivo"; otras columnas (como el %) se ignoran y la fila TOTAL se saltea.
- **Repartir un objetivo general** (en Objetivo por sucursal): objetivo total del mes + "según el peso de" otro mes (por defecto el anterior). Cada sucursal recibe el total × su peso % en los objetivos de ese mes; las cerradas antes del mes quedan afuera y su parte se reparte entre las demás. Redondeo al millón con la suma exacta (restos mayores). El resultado queda en el cuadro de pegado para revisarlo y guardarlo con "Revisar y guardar" (`repartirObjetivo` en `public/js/sucursales.js`).
- API: `GET /api/sucursales-config?mes=AAAA-MM` (todos) → `{ maestro, objetivos }`; `POST { tipo: 'maestro', filas }` o `{ tipo: 'objetivos', mes, filas }` (admin) reemplaza todo.
- **Zonas** (nueva pestaña): total por zona, % del total, encargados y proyección contra el objetivo de la zona; se abre cada zona para ver sus sucursales. Sin listado cargado usa las zonas sugeridas y lo avisa.
- **Ranking**: filtros por zona y encargado, columna de zona, y con objetivos cargados **Avance** (vendido hasta el último día completo / objetivo) y **Proyección** (ponderada por día de la semana, con color de estado) más el orden **Lejos del objetivo**. El panel de la sucursal muestra zona, encargado y su objetivo.
- Al revisar una planilla de ventas, si hay listado, avisa qué sucursales del listado **faltan el último día** de la planilla (aclara si es lunes) y cuáles **no figuran** en el listado.

### 12.18.1 Sucursales cerradas
- En el panel de la sucursal (admin): **Marcar como cerrada** con fecha (sugiere el día después de su última venta) o **Volver a abrir**. Se guarda en el Blob `sucursales-cerradas`; `POST /api/sucursales-config { tipo: 'cerrada', sucursal, fecha | null }`, y el `GET` devuelve `cerradas`.
- Lo que vendió sigue contando en los totales del mes. Deja de aparecer en las alertas (pantalla, vista rápida y aviso a Teams), no se mide contra objetivo y no se avisa si falta en la planilla. En el ranking, las zonas y el panel lleva la etiqueta **Cerrada**.

### 12.19 Aviso de alertas por Teams
- Al guardar la planilla de ventas por sucursal, la casilla **Avisar por Teams las alertas de sucursales** (aparece solo si Teams está configurado) manda una tarjeta con las sin venta reciente, las que caen y las que crecen del mes cargado, y botón a Sucursales (`PORTAL_URL`). `POST /api/sucursales` acepta `avisarTeams` y devuelve `teams: { ok, detalle }`.
- Las notificaciones push en el teléfono quedan para más adelante.

### 12.20 Exportar
- Botones **Excel**, **PDF** y **Compartir** en Ranking, Zonas y Comparar días (Informe IA: PDF y Compartir).
- Excel: CSV con `;` y BOM, que Excel en español abre directo; exporta todas las sucursales del filtro actual con zona, encargado y objetivo. PDF: el diálogo de imprimir del navegador ("Guardar como PDF"), en tema claro y sin menús ni botones. Compartir: el menú del teléfono (WhatsApp, Teams, correo) con un resumen en texto; en la compu se copia al portapapeles.

### 12.21 Fecha de corte cuidada
- Al abrir **Cargar ventas**, si la fecha de corte quedó de una carga anterior (antes de ayer), se cambia sola a **ayer** (o a **hoy**, si la última publicación tenía a Minorista a día cerrado) y se avisa debajo del campo. No cruza de mes: si ayer es de un mes nuevo, solo avisa.
- Antes de publicar se pide confirmar si la fecha de corte es anterior a ayer o posterior a hoy, o si las ventas son iguales a las de la publicación anterior con otra fecha.
- La tarjeta de Teams dice **"Ventas hasta el DD/MM/AAAA · publicado el DD/MM/AAAA HH:MM por …"**, para no confundir la fecha de corte con el día de publicación.

### 12.22 Link al reporte en Teams
- Las tarjetas de Teams traen el link **"Ver el reporte"** (al dashboard) o **"Ver sucursales"**, como texto en la tarjeta y como botón. La dirección sale de `PORTAL_URL` si está cargada; si no, de la dirección principal del sitio que da Netlify (`URL`) o de la del pedido, así que funciona sin configurar nada (`enlacePortal` en `netlify/lib/teams.mjs`).
- Si quien abre el link no tiene sesión, después de ingresar vuelve a esa sección (`index.html#sección`).

### 12.23 Cierre de mes
- Nuevo menú **Cierre de mes** (todos los usuarios; en el celular, botón **Cierre** en la barra de abajo). Por defecto muestra el mes anterior al actual y se puede elegir cualquier mes publicado.
- Muestra: venta final del mes contra el objetivo (cumplimiento, diferencia, estado **Cumplido / Cerca / No cumplido**), comparación con el mes anterior y el mismo mes del año anterior, resultado por unidad, cómo se movió la proyección en cada publicación, resumen de sucursales (total, las 5 que más y menos vendieron, cumplimiento de objetivos por sucursal y zonas) y el análisis de IA del mes si se publicó. Exporta a Excel, PDF y Compartir.
- Si el último reporte del mes no llega al último día, avisa que el cierre está incompleto y muestra la proyección; el admin tiene el botón **Cargar el cierre**.
- **Cargar ventas** al empezar un mes: si la fecha de corte es de un mes anterior y no es su último día, la cambia al último día del mes ("Falta cerrar octubre"). Con el cierre ya cargado, avisa que hay que cambiar la fecha para empezar el mes nuevo. Publicar el cierre no pide confirmación por la fecha.
- Datos: cada publicación guarda en `cierre/AAAA-MM` el reporte completo con la fecha de corte más alta del mes (comparativa incluida); antes de pasar a otro mes se guarda el último publicado del mes que termina. Publicar el cierre de un mes ya pasado (con el mes nuevo ya publicado) no mueve el dashboard hacia atrás. `GET /api/cierre?mes=AAAA-MM` → `{ mes, meses, reporte, history }`.
- Teams: con fecha de corte el último día del mes la tarjeta se titula **"Cierre de Octubre 2026"** y el link lleva al cierre.
- Dashboard: aviso con link al cierre los primeros 10 días del mes, o mientras el mes nuevo no se publicó.

### 12.24 Objetivo sugerido
- Nuevo menú de admin **Objetivo sugerido**. Tabla con Baratote (Minorista + Mayorista), Minorista, Mayorista, Fineglass, Fineboats y General: el mismo mes de los dos años anteriores (con su variación), el mes anterior, lo **calculado** por el portal y el **sugerido** editable, más la variación del sugerido contra el año anterior.
- **Cálculo según el movimiento** (`calcularSugerido` en `public/js/objetivos.js`), por unidad: el mismo mes del año anterior × la tendencia de los últimos meses cerrados (hasta 3) contra los mismos meses del año anterior (suma de esos meses, así pesan más los meses grandes). La tendencia se limita a ±50% y el resultado se redondea al millón. Un recuadro "Cómo se calculó" muestra la cuenta de cada unidad. Si no hay sugerido guardado, el sugerido arranca con lo calculado.
- Para la tendencia solo se usan meses completos: de la planilla o cierres del portal con fecha de corte el último día del mes.
- **Usar lo calculado con un ajuste de X%**: pone lo calculado en el sugerido, con un ajuste opcional (por ejemplo +3%).
- **Pegar planilla**: se pega la tabla de Excel desde la fila AÑO hasta GENERAL (uno o varios meses). Los meses ya terminados se guardan como historia (`historia-mensual`); si trae el mes en curso o uno que viene, se toma como sugerido (`sugerido/AAAA-MM`). Baratote y General se calculan con la suma; si los de la planilla no coinciden, se avisa cuáles y por cuánto. **Evento y Plástico no se usan** (el General de la planilla los incluye: se tienen en cuenta solo para ese control).
- Si un mes no está en la planilla, se usa el cierre publicado en el portal (marcado "portal").
- **Confirmar como objetivo** (solo el mes en curso): copia Minorista, Mayorista, Fineglass y Fineboats como objetivo en Cargar ventas y completa la comparativa (mes anterior y mismo mes del año anterior). Si la carga estaba en otro mes, pasa al mes en curso con las ventas en cero (y avisa si el mes anterior todavía no tiene cierre). Queda marcado "Confirmado" con fecha y usuario; si se edita el sugerido, hay que confirmarlo de nuevo.
- API (admin): `GET /api/objetivos?mes=AAAA-MM`, `POST { tipo: 'planilla' | 'sugerido' | 'confirmar' }`.

### 12.25 Comparativo anual
- Nuevo menú **Comparativo anual** (todos los usuarios): el año en curso contra los dos anteriores, por unidad (Total, Baratote, Minorista, Mayorista, Fineglass, Fineboats).
- Indicadores: acumulado del año (enero al último mes cerrado) contra los mismos meses de los dos años anteriores; ventaja o atraso en guaraníes contra el año anterior y si viene creciendo o achicándose (meses seguidos); último mes contra el anterior y contra el mismo mes del año anterior; proyección del año (lo cerrado + lo publicado del mes en curso + el resto como el año anterior movido por la tendencia de los últimos 3 meses, limitada a ±50%).
- Gráfico de líneas animado (SVG): el año en curso resaltado con área y puntos, los anteriores en gris, la proyección punteada. Vista **Mes a mes** (el eje arranca cerca del mínimo para ver las diferencias) o **Acumulado**. Anotaciones automáticas: mejor mes y mayor caída contra el año anterior, ventaja acumulada, cierre proyectado. Al pasar el mouse o tocar un mes, el detalle de los tres años con su variación.
- Barras animadas de la variación de cada mes contra el año anterior (verdes y rojas) y tabla de calor por unidad y mes con el acumulado; tocar una unidad la muestra en el gráfico. PDF y Compartir.
- En el celular los gráficos se dibujan a su ancho (360) para que el texto se lea.
- Datos (`GET /api/anual`): la planilla cargada (`historia-mensual`) manda; si un mes no está, el cierre del portal (`cierre/AAAA-MM`), marcado "parcial" si no llega al último día. El mes en curso es lo publicado. Cálculos en `public/js/anual.js`.
- **Cargar meses cerrados** (admin, en la misma pantalla): se pega una tabla con una fila por mes (Año, Mes, Minorista, Mayorista, Fineglass, Fineboats; el mes por nombre o número; Evento, Plástico y totales se ignoran). También acepta el formato de bloques del objetivo sugerido. Va al mismo historial que usa el Objetivo sugerido. Desde que el portal tiene el cierre de cada mes, los meses se suman solos.

### 12.26 Comparativo anual: colores, años a comparar y "qué falta"
- Cada año con su color en el gráfico: el año en curso en azul (área y puntos), el anterior en ámbar (puntos llenos), el de hace dos años en violeta (línea cortada, puntos huecos); el año se lee al final de cada línea anterior y en el detalle.
- Si el mes en curso todavía no tiene ventas publicadas (proyección en 0), la proyección de ese mes sale de la tendencia, como los meses siguientes.
- Tabla por unidad con selector de años: **año en curso vs anterior**, **vs dos años antes** y **anterior vs dos años antes** (año completo), en **%** o en **diferencia en millones de Gs.** (`tablaVariaciones(meses, anio, hasta, base)`).
- Cuadro **Qué falta para igualar** el año anterior, por unidad: vendido en el año, total del año anterior, lo que falta, cuánto por mes y cuánto hay que crecer en los meses que quedan contra esos meses del año anterior; si la proyección alcanza o no (`faltaParaIgualar`).
- Celular: los comerciales tienen **Anual** en la barra de abajo (en el lugar de Cargar y Usuarios del admin).

### 12.27 Comparativa del dashboard con los datos del Comparativo anual
- La comparativa de la proyección (mes anterior y mismo mes del año anterior) del dashboard, del Cierre de mes y del aviso de Teams sale de los mismos meses cerrados que el Comparativo anual: la planilla (`historia-mensual`) y, si un mes no está, el cierre del portal (`netlify/lib/meses.mjs`: `mesesCerrados`, `conComparativa`).
- Lo cargado a mano en la tabla de comparativa de Cargar ventas queda solo para las unidades que esos meses no tienen. Se aplica al leer: lo guardado no cambia.

### 12.28 Portal de sucursales
- Página aparte **`/sucursal.html`**: cada sucursal de Baratote Minorista ve solo lo suyo: venta del mes, avance contra su objetivo (con la marca de dónde debería estar hoy), proyección al cierre, cuánto tiene que vender por día para llegar, el mes contra el mismo mes del año anterior, su **puesto** (en cumplimiento del objetivo y en venta, sin ver datos de otras), venta por día y **crecimiento interanual** (el año y los dos anteriores, mes a mes, y el acumulado de los meses cerrados). Cálculos en `public/js/portal-sucursal.js` (`vistaSucursal`).
- **Acceso**: PIN de la sucursal + **equipo autorizado**; desde un **celular**, además, la **ubicación (GPS)**. Desde una computadora no se pide la ubicación (casi todos los locales usan PC de escritorio sin GPS y el equipo autorizado ya ata el ingreso al local).
  - El admin asigna el PIN y genera un **código de 8 dígitos** (30 minutos, un solo uso). En el local, el equipo abre `/sucursal.html`, carga el código y queda autorizado (cookie firmada `pav_equipo` en ese navegador, 400 días). Si se borran las cookies, o se usa otro navegador o una ventana privada, hay que autorizarlo de nuevo con otro código.
  - **Celular** (diciembre 2026): se reconoce por el navegador (`uaEsCelular`: user agent de teléfono o `Sec-CH-UA-Mobile: ?1`; las tablets no cuentan) y queda marcado en el equipo (`movil`), así que cambiar a "versión de escritorio" no lo saltea. Al ingresar se pide la ubicación y tiene que estar a menos del **radio** (300 m por defecto, se descuenta hasta 150 m de imprecisión; con más de 1 km de imprecisión se rechaza). Motivos: "Estás a X de la sucursal…", "tenés que permitir la ubicación", "la sucursal todavía no tiene su ubicación cargada".
  - **Ubicación del local**: se toma sola la primera vez que se autoriza un celular en el local con GPS preciso (≤ 150 m; queda como "tomada del celular · revisala") o el admin la carga con el botón **Ubicación** (coordenadas copiadas de Google Maps y radio de 50 a 5000 m). La columna *Ubicación* muestra el enlace al mapa; *Restablecer* la conserva. Un celular autorizado en una sucursal sin ubicación aparece en *Con problemas*.
  - Desde otro equipo o navegador se rechaza aunque se sepa el PIN: sin el equipo autorizado no hay forma de entrar.
  - Sesión de 10 horas (`pav_suc`). Se cierra si se cambia el PIN, se quita el equipo o se desactiva la sucursal. 5 PIN equivocados bloquean 15 minutos; 10 códigos equivocados por conexión, también.
  - Las sesiones de sucursal no sirven en el portal interno ni al revés: otras cookies y tokens firmados con otro tipo (`crearToken`/`leerToken` en `auth.mjs`), y `readSession` rechaza tokens con tipo.
  - Cada intento queda registrado (fecha, equipo, si entró, motivo); el admin ve el último.
- **Resumen de instalación** (admin, arriba de *Portal de sucursales*; `estadoInstalacion` y `resumenInstalacion` en `public/js/portal-sucursal.js`): en el título de la tarjeta, chips con cuántas **pueden entrar**, cuántas **no pueden entrar** y cuántas están **con problemas**; al abrirla, los tres números y la lista de nombres de cada grupo (diciembre 2026: antes eran "listas/pendientes" y no se veían los nombres de las listas). Se cuentan las sucursales con ventas o del listado (sin las cerradas ni CENTRAL) más las que ya tienen acceso.
  - **Pueden entrar** (`puedeEntrar`): PIN + al menos un equipo autorizado, y no está desactivada ni bloqueada. Un PIN mal tipeado no se lo impide (aparece igual en *Con problemas*, con "igual puede entrar").
  - **No pueden entrar**, en tres grupos: *Les falta autorizar el equipo* (tienen PIN), *Sin PIN* (al tocarla queda elegida para asignarle el PIN) y *Desactivadas o bloqueadas*.
  - **Con problemas**: acceso desactivado, bloqueada por PIN equivocado, celular autorizado sin ubicación del local, último ingreso rechazado en los últimos 7 días (con el motivo), 3 o más rechazos en 7 días. Los rechazos por ubicación (un celular fuera del local) no cuentan como error de instalación.
  - **Para revisar** (no impide entrar): nadie ingresó todavía con el equipo autorizado.
- **Administración**: Sucursales → *Portal de sucursales* (admin): asignar o cambiar PIN, código para equipo, quitar equipos, activar/desactivar, y **historial por sucursal** (planilla de meses anteriores: Sucursal, Año, Mes, Venta, o Sucursal + una columna por mes).
- Datos: `suc-acceso/<SUCURSAL>`, `suc-codigo/<código>`, `suc-historia` (planilla, manda) y `suc-mensual` (totales por sucursal de lo cargado en el portal; se actualiza al cargar o borrar un mes). Funciones `/api/suc/:accion` y `/api/suc-admin`.
- *Restablecer* (borra PIN, equipos e intentos, cierra sesiones y anula códigos) y *Eliminar* (borra el acceso; el historial de ventas no se toca).
- **Vista interna** (`/sucursal.html?ver=SUCURSAL&mes=AAAA-MM`; los pedidos de asistencia, solo admin y solo lectura): cualquier usuario con sesión del portal interno ve el portal de una sucursal tal como lo ve ella, sin PIN ni equipo, con un aviso arriba y un selector para pasar a otra sucursal. Se abre con **Ver como la sucursal ↗** en el detalle de la sucursal. `GET /api/suc/datos?ver=` usa `requireUser` y devuelve además `interna: true` y `sucursales` (las del mes). La sesión de sucursal no sirve para `?ver=`.

### 12.29 Día comercial (planillas con hora)
- **Regla**: una venta del día calendario C a la hora H cuenta para C−1 si H es anterior al cierre de madrugada del día comercial C−1; si no, para C. Cada venta entra en un solo día (sin pérdidas ni duplicados). Ej.: el lunes trae del lunes 16:00 al martes 00:29:59; el martes 00:30 ya es del martes. La apertura no descarta ventas: lo vendido fuera de horario se cuenta en su día y se informa al revisar.
- **Horario** (Sucursales → Configurar sucursales → *Horario comercial*): general por día de la semana (sugerido: lun–mié 16:00–00:30, jue 16:00–01:30, vie 16:00–02:30, sáb 11:00–04:00, dom 10:00–23:00; si el cierre es ≤ apertura, es del día siguiente) y horarios propios por sucursal (`Sucursal;Día;Apertura;Cierre`, o `Todos`). Blob `horario-comercial`. Se aplica al cargar; lo ya cargado no cambia hasta volver a cargar esos días.
- **Carga**: si la planilla trae hora (columna `HORA`, o la fecha con hora) se lee con `leerPlanillaHoras` (`public/js/dia-comercial.js`), por ejemplo `SUCURSAL, HORA, Día, Suma de MONTO` eligiendo el mes. Se guarda igual que siempre (`{ sucursal, fecha, monto }` con `fecha` = día comercial), así que ranking, comparaciones, alertas, informe, portal de sucursales y totales mensuales usan el día comercial sin cambios. Las planillas sin hora siguen funcionando (día calendario); si pisan días cargados con hora, se pide confirmar.
- **Granularidad**: con hora exacta (segundos o minutos) el corte de 00:30 es exacto. Si la planilla viene agrupada por hora en punto se avisa que la franja del cierre va completa al día anterior.
- **Madrugada del día anterior al archivo** (ej.: el archivo de noviembre empieza el domingo 1 y su 00:00–04:00 es del sábado 31/10): se **suma** a ese día sin reemplazarlo y se registra en `madrugada[fecha]` del mes; al volver a cargar se reemplaza esa parte (no se duplica). Si después se recarga el día con su propio archivo, la madrugada guardada se vuelve a sumar; si el archivo ya trae el día siguiente, queda incluida en el día y `madrugada[fecha]` anota cuánto es (de las franjas ≥ 48), para que una carga posterior del día siguiente solo la reemplace en vez de sumarla de nuevo (`fusionarMes`).
- **Carga diaria**: se puede subir solo el día en curso las veces que haga falta; reemplaza ese día, suma/actualiza la madrugada del día anterior y deja el resto del mes igual. Verificado con `data.csv` real: cargar día por día (y recargar a medias y completo) da exactamente lo mismo que cargar el archivo entero.
- **Detalle por hora** (auditoría): `sucursales-horas/AAAA-MM` → `{ horas: { fecha: { SUC: { franja: monto } } } }`, franjas de 30 minutos desde las 00:00 del día comercial (48 = 00:00 del día siguiente). `GET /api/sucursales?mes=AAAA-MM&horas=1`. El detalle venta por venta queda en el archivo original.
- `sucursales/AAAA-MM` guarda además `comerciales` (días cargados con hora) y `madrugada`. La vista Sucursales indica "por día comercial del … al …".
- **Pestaña Por hora**: se sacó a pedido (no se cargan planillas con hora). El detalle por hora se sigue guardando si alguna vez se carga una planilla con hora, pero no se muestra.
- Zona horaria: la hora del archivo es la del reloj de la sucursal (America/Asuncion, UTC−3 fijo); no se convierte.
- Límites: los meses anteriores cargados sin hora (y las planillas mensuales de historial) siguen por día calendario; el total del mes solo cambia por la noche del último día. El dashboard por unidad se carga a mano.

### 12.30 Ritmo y plan día a día (dashboard)
- **Ritmo necesario para llegar**: columnas Actual/día (venta ÷ días vendidos), Ideal/día (objetivo ÷ días del mes, `promedioIdeal` en `calcUnidad`/`agregado`) y Necesario/día (faltante ÷ días que quedan).
- **Cuánto vender cada día que queda** (`#s-plan`, salto "Día a día"): `planRestante(data)` en `calc.js` reparte el faltante de cada unidad entre los días posteriores al corte. Minorista según los pesos de cada día de la semana (si los días que quedan pesan 0, en partes iguales); Fineglass solo lunes a viernes; Mayorista y Fineboats en partes iguales. Baratote y Total suman sus unidades día por día; su faltante es la suma de lo que falta en cada unidad (lo que sobra en una no tapa a otra). Tabla: día, peso, vender, acumulado y % del objetivo; selector de unidad guardado en `localStorage` (`plan-u`). En modo manual de días no hay plan por fecha. Pruebas: `tests/plan.test.mjs`.
- **Meta** (95% / Objetivo / 105%): `planRestante(data, { meta })` multiplica los objetivos; preferencia `plan-meta`.
- **Clima**: `planRestante(data, { pronostico })` ajusta solo Minorista con `AJUSTE_LLUVIA` (lluvia × 0,89, seco × 1,08; sin pronóstico, igual). El día con lluvia se marca en la tabla.
- **Fechas especiales** (Cargar ventas → Días para la proyección): `especiales: [{ fecha, factor 0–5, nota }]` en el reporte (`normalizarEspeciales`, se guardan en el historial). El factor multiplica el peso del día para todas las unidades (`pesador`). Si el mes tiene alguna, todas las unidades se proyectan ponderadas (`diasUnidad` → `fraccion`) y el ritmo ideal de Baratote/Total es el de cada unidad ponderado por objetivo; sin fechas especiales, todo igual que antes. También se aplican a Minorista por sucursal (`avanceSucursales`, plan de Mi sucursal) y al clima (peso del día).
- **Plan contra lo vendido**: `cumplimientoPlan(history)` compara, entre publicaciones seguidas del mes, lo que pedía el plan de la anterior (100%, sin clima) con la diferencia de acumulados. Se muestran los últimos 7 tramos.
- **Pesos sugeridos de Minorista**: en Cargar ventas, con la venta por sucursal (`resumirMes`, sin CENTRAL) de las últimas 8 semanas hasta el último día completo, sin fechas especiales (`pesoSemana`); se necesitan 3 días de cada día de la semana. Botón "Usar los sugeridos".
- **Mi sucursal**: `vistaSucursal(..., pesos, especiales)` agrega `avance.plan` (`repartirMinorista`): lo que falta repartido en los días que quedan; se muestran los próximos 7. La Function toma pesos y fechas del reporte publicado.
- **Aviso diario por Teams**: `plan-diario.mjs` (programada `0 11 * * *` = 08:00 Asunción) manda `tarjetaPlanDiario` (plan del día por unidad con clima, unidades atrasadas y el último tramo contra el plan) si está activado en el blob `teams-aviso-diario` `{ activo, ultimo }` y una vez por día. Se activa en Cargar ventas → Aviso a Teams (`PUT /api/teams { avisoDiario }`); "Probar el aviso diario" = `POST /api/teams { tipo: 'plan' }` (si hoy no está en el plan, usa el primer día que queda).

### 12.31 Reportería de sucursales (matriz, supervisores, mejoras, modo pantalla, resumen semanal)
- Cálculos en `public/js/reportes.js` (puros; los usan el portal, `tv.html` y el servidor). Pruebas en `tests/reportes.test.mjs`.
- **Supervisor**: columna nueva del listado maestro (`supervisor`, título "Supervisor"; "Encargado" sigue aparte). Se carga con la planilla (Descargar planilla base trae Sucursal, Ciudad, Encargado, Supervisor) o de a una desde el detalle de la sucursal (admin: campo Supervisor + Guardar → `POST /api/sucursales-config { tipo: 'supervisor', sucursal, supervisor }`, agrega la sucursal al listado si no estaba). Una planilla con solo **Sucursal y Supervisor** (en cualquier orden, con o sin el código al final del nombre: `PARAGUARI 1 - 72`) actualiza solo el supervisor y no toca ciudad ni encargado (`POST { tipo: 'supervisores', filas }`). Si el listado no tiene ninguna ciudad, se siguen usando las ciudades sugeridas (`hayCiudades()`).
- **Pestaña Supervisores**: por supervisor, cantidad de sucursales en verde/amarillo/rojo, venta, objetivo y proyección del grupo contra la suma de sus objetivos (`resumenSupervisores`); se abre para ver sus sucursales de la mejor a la peor. Exporta a Excel/PDF/Compartir. Filtro "Todos los supervisores" en el Ranking.
- **Pestaña Matriz**: un punto por sucursal con objetivo; horizontal = proyección/objetivo (50%–150%), vertical = crecimiento de la proyección contra el mismo mes del año anterior o el mes anterior (botones; por defecto el año anterior si al menos la mitad tiene dato). Cuatro grupos debajo (cumplen y crecen, cumplen sin crecer, crecen pero no llegan, ni cumplen ni crecen). Datos: `GET /api/sucursales?mensual=1` → `mensualTodas()` (historial `suc-historia` manda sobre lo cargado, igual que `mensualDe`).
- **Ranking → Más mejoraron**: cuánto subió la proyección contra el objetivo en los últimos 7 días (en puntos), sin importar cuánto venden (`mejorasSucursales`). Aparece desde que el mes tiene 8 días cargados.
- **Portal de la sucursal → Meta de hoy y racha**: lo que tiene que vender hoy (el día de hoy del plan de lo que falta; si hoy ya está cargado, el próximo día) y la racha de días seguidos vendiendo al menos la meta del día (objetivo repartido por el peso de cada día, `metaDiaria`), con los últimos 14 días en puntos.
- **Modo pantalla** (`/tv.html`, botón en Sucursales): pantallas grandes que rotan cada 15 s y se actualizan cada 10 min: avance del mes (lo publicado), semáforo de sucursales, las 10 que mejor van, las que más mejoraron, supervisores (de a 12), ciudades y las 10 más lejos del objetivo. Flechas, barra espaciadora (pausa) y F (pantalla completa). Usa la sesión del portal.
- **Resumen semanal por Teams** (Cargar ventas → Aviso a Teams): casilla para activarlo y botón de prueba. Tarea `resumen-semanal` los lunes 11:00 UTC (08:00 Asunción), una vez por día (`teams-resumen-semanal`). Semana = los 7 días que terminan en el último día completo cargado hasta ayer, dentro del mes; plan de la semana = objetivo × peso de esos días. Trae venta de la semana contra el plan, avance y proyección del mes, semáforo, 5 mejores y 5 peores, las que pasaron de verde a amarillo/rojo y las que subieron a verde (contra una semana antes), las 3 que más mejoraron y una línea por supervisor. No manda si lo cargado tiene más de 3 días de atraso (la prueba sí).
- Color: la barra de avance del portal de la sucursal también va en verde cuando proyecta llegar.

### 12.32 Estructura del front y enlaces directos
- `public/js/app.js` quedó solo como entrada (sesión, tema, menú, `route()`); cada vista vive en `public/js/vistas/`: `ventas`, `usuarios`, `dashboard`, `sucursales` (resumen, ranking, matriz, supervisores, zonas, alertas, panel), `suc-admin` (carga de planilla, listado y objetivos, horario comercial, portal de sucursales), `suc-analisis` (mapa de calor, informe IA, comparar días), `cierre`, `objetivos`, `anual`. Lo compartido (estado de la sesión `state`, `$`, `esc`, avisos y errores, preferencias, exportar CSV/PDF/compartir, barras, medidor, formatos) está en `vistas/comun.js`, que no importa de ninguna vista (así ningún módulo usa algo antes de que esté cargado). Sigue sin build: módulos ES nativos.
- **Enlaces directos**: el hash es `#vista` o `#vista/pestaña`. En Sucursales cada pestaña queda en la barra de direcciones (`#sucursales/matriz`, `#sucursales/ranking`, …): se puede compartir el enlace, al recargar se abre la misma pestaña y "atrás" vuelve a la pestaña anterior sin volver a pedir los datos (`elegirSubSucursal`). Una pestaña que no existe se ignora. Si el enlace llega sin sesión, el login conserva el hash y después de ingresar abre esa pestaña.

### 12.33 Navegación más rápida
- **Buscador de sucursal** (`vistas/buscador.js`): botón "Buscar sucursal" en el menú lateral, lupa en la barra superior del celular, **Ctrl+K** (⌘K en Mac) o **/** desde cualquier pantalla. Busca por nombre o ciudad sin importar tildes (primero las que empiezan con lo escrito, después las que lo contienen y al final las de esa ciudad), muestra puesto, ciudad, venta del mes y estado contra el objetivo, y abre el panel de detalle encima de la pantalla actual, sin salir de ella. Flechas para moverse, Enter para abrir, Esc para cerrar. Si Sucursales todavía no se abrió, carga el mes actual.
- **Sucursales**: las tres cajas de administración (Cargar planilla, Configurar sucursales, Portal de sucursales) quedan detrás del botón **Administrar** del encabezado (solo admin; se recuerda abierto/cerrado en el navegador y se abre solo si no hay ventas cargadas). Las pestañas quedan primero y fijas arriba al bajar, también en la computadora. En el celular la pestaña abierta se centra en la barra y el degradé de la derecha desaparece al llegar al final.
- **Barra inferior del celular**: Inicio, Sucursales, Cargar (admin) o Anual (comercial), Cierre y Más. Usuarios, Objetivo sugerido y Comparativo anual (admin) están en "Más", que muestra el número de solicitudes de acceso pendientes y queda marcado cuando la pantalla abierta no está en la barra.
- **Atajos del Dashboard**: en la vista rápida, las alertas de sucursales llevan a Sucursales → Alertas ("Ver alertas →"); en la tarjeta de Baratote, "Minorista por sucursal →" lleva al ranking.
- **Última pantalla**: si se entra sin enlace (`app.html` sin `#`), se abre la última pantalla usada en ese navegador (preferencia `ultima-vista`), si el rol la puede ver.
- **Teclas 1 a 9** (computadora): abren las pantallas en el orden del menú lateral visible (el título de cada una lo indica). No actúan dentro de campos de texto ni con el buscador o el panel abiertos.
- **Mismo mes**: el mes elegido a mano en Sucursales o en Cierre (`state.mesElegido`) se abre también en la otra, si esa pantalla lo tiene.

### 12.34 Pruebas de pantallas
- `npm run test:pantallas` (`tests/pantallas.test.mjs`): levanta el portal con las funciones reales, Blobs en memoria y datos inventados (`tests/pantallas/servidor.mjs`: 36 sucursales con ciudad y supervisor, reporte publicado, cierre del mes anterior, dos años de meses cerrados, pronóstico guardado, un admin, un comercial y una solicitud pendiente; sin salida a internet) y lo recorre con Chrome o Edge sin ventana por el protocolo de DevTools (`tests/pantallas/chrome.mjs`, sin dependencias). Prueba como admin y como comercial, en computadora y en celular: cada pantalla y pestaña de Sucursales (sin errores en la consola, sin quedar vacía, sin salirse de ancho en el celular), panel, Administrar, buscador (Ctrl+K, "/", Enter), teclas, atajos, última pantalla, mismo mes, barra inferior y aviso de solicitudes, objetivo anual, objetivo sugerido y supervisor. Con `DETALLE=1` muestra cada paso. Si no hay Chrome ni Edge, se omite (o se indica con `CHROME_PATH`).
- `node tests/pantallas/servidor.mjs` deja ese portal de prueba andando para mirarlo (usuarios solo de prueba: admin 1234567 / 1111, comercial 7654321 / 2222).
- `npm run test:todo` corre las pruebas de cálculo y las de pantallas. Antes de publicar se corren las dos.

### 12.35 Orden de styles.css
- El archivo empieza con un índice de secciones (títulos `/* ---------- X ---------- */`). Cada pantalla tiene su sección (Cargar ventas, Usuarios, Dashboard, Ventas por sucursal con todas sus pestañas y el panel, Buscador, Cierre, Objetivo sugerido, Comparativo anual); después van "Responsive" y "Celular" (para que ganen sobre las reglas de cada pantalla), Imprimir, el portal de cada sucursal y el modo pantalla.
- El reordenamiento se verificó comparando posición, tamaño y estilos clave de cada elemento en 57 vistas (computadora, tablet y celular) antes y después: idénticos. Dos reglas subieron de especificidad para conservar el resultado (`.card.zona`, `.seg-btns.an-unidades button`).

### 12.36 Objetivo anual
- Comparativo anual → **Objetivo anual AAAA**: el año anterior completo × (1 + crecimiento), por unidad (Total, Baratote, Minorista, Mayorista, Fineglass, Fineboats). Se elige entre el año en curso y el que viene (desde octubre arranca en el que viene). Si el año base todavía no cerró, los meses que faltan salen de la proyección del Comparativo (lo publicado del mes en curso y la tendencia) y el objetivo se marca *estimado* hasta que cierre.
- El objetivo de cada mes es el mismo mes del año base × (1 + crecimiento). Para el año en curso se ve lo vendido (enero al último mes cerrado), el objetivo de esos mismos meses, el % cumplido y la proyección del año contra el objetivo (semáforo). Para el año que viene, el promedio por mes y el objetivo de enero.
- El crecimiento lo define el admin (sugerido +10%, "Sin confirmar" hasta guardarlo); blob `metas-anuales` = `{ 'AAAA': { crecimiento, actualizado, por } }`, `POST /api/anual { anio, crecimiento }` (año en curso ±1, entre −50% y +100%). `GET /api/anual` lo devuelve en `metas`. Cálculo en `metaAnual` (`public/js/anual.js`).
- **Objetivo sugerido**: además de "lo calculado con un ajuste", **"O usar {mes} {año anterior} más X%"** pone en el sugerido el mismo mes del año anterior con ese crecimiento (por defecto, el del objetivo anual de ese año), redondeado al millón.

### 12.37 Supervisor de sucursales
- Usuarios → **Supervisor**: se marca a un usuario como supervisor con el nombre como figura en el listado de sucursales (sugiere los cargados). `PATCH /api/users/:ci { supervisor }` (vacío lo quita); `/api/me` y la lista de usuarios lo devuelven.
- Al entrar, ese usuario ve primero lo suyo: en la vista rápida del Dashboard, **"Tus N sucursales: X en verde, Y en amarillo, Z en rojo · proyectan …"** (mismo cálculo que la pestaña Supervisores) con enlace al ranking, y el ranking de Sucursales arranca filtrado por su supervisor (una vez por sesión; después puede cambiar el filtro). No restringe lo que puede ver: sigue viendo todas las sucursales como cualquier comercial.

### 12.38 Bajo la lupa (sucursales por debajo de un piso de venta)
- Sucursales → pestaña **Bajo la lupa**: las sucursales que proyectan cerrar el mes (o ya cerraron) por debajo de un **piso fijo por mes**, sin importar su objetivo, para evaluar si conviene seguir abiertas. Piso por defecto **50 M** (`PISO_LUPA`); se cambia en la misma pestaña (en millones) y queda guardado en ese navegador (pref `suc-piso`).
- Por sucursal: lo vendido hasta el último día completo, la proyección al cierre (mismo cálculo ponderado por día de la semana que el avance contra objetivo), % del piso, la venta de los **3 meses inmediatamente anteriores** (historial por sucursal + meses cargados en el portal; si falta un mes queda "—") y cuántos de esos meses cerró por debajo del piso ("3 de 3" en rojo = siempre por debajo).
- Aparte (desplegable): las que todavía no llegan al piso en lo vendido pero al ritmo que van lo pasan. Incluye las sucursales del listado maestro sin venta en el mes solo si vendieron el mes anterior (las que tampoco vendieron el mes anterior se toman como cerradas aunque no estén marcadas); no incluye las marcadas como cerradas ni CENTRAL. Si la primera venta del mes es después del día 3 y no tiene historial, se marca "Desde el dd/mm" (la proyección la subestima).
- El número de la pestaña es la cantidad que proyecta cerrar por debajo; el panel de la sucursal muestra "Bajo la lupa: proyecta …". Exporta a Excel, PDF y Compartir. Cálculo en `bajoLaLupa` (`public/js/sucursales.js`).

### 12.39 Ingresos fijos del mes
- Cobros mensuales de valor fijo que no son venta de ninguna unidad (desde diciembre 2026). Se cargan en Cargar ventas → **Ingresos fijos del mes** (agregar, cambiar monto, quitar; hasta 20) y forman parte del reporte (`fijos: [{ nombre, monto }]`), así que pasan solos al mes siguiente.
- Suman al **total** (ingreso acumulado, avance, proyección al cierre, faltante y necesario por día), **completos desde el día 1** (no se proyectan por días). **No suman al objetivo** ni a Baratote, Fineglass o Fineboats. El promedio por día sigue siendo solo de ventas.
- La comparativa con el mes anterior y el año anterior es **solo de ventas** (esos meses no tenían los fijos); el Comparativo anual y el objetivo anual también siguen solo con ventas.
- Los nombres y montos están **solo en los datos guardados**, nunca en el código, que se descarga sin iniciar sesión. Un reporte sin la lista no tiene fijos; los puntos del historial guardados sin ella toman los del reporte de ese mes (`conFijos`). Dashboard: KPI "Ingreso acumulado" (ventas + fijos), línea debajo de la proyección y tramo gris en la composición y la evolución. Cálculo en `calcularReporte` (`public/js/calc.js`).

### 12.40 Tickets de sucursales (pedidos de asistencia)
- **Sucursal** (sucursal.html → pestaña **Pedidos de asistencia**): levanta un pedido eligiendo el **área**, una **descripción** y, si quiere, una **imagen** (hasta 4 fotos, se achican en el navegador a JPEG ≤ 650 KB; se guardan en Netlify Blobs, no hace falta otra base de datos). Desde diciembre 2026 no se piden título, urgencia, nombre ni contacto: el título es la primera línea de la descripción (`tituloDe`), la urgencia arranca en **media** y la cambia el responsable, y "reporta" queda "Sucursal". En el celular las áreas van en dos columnas, los botones a lo ancho y al elegir el área baja sola a la descripción. Ve sus pedidos abiertos y los últimos 20 cerrados con todo el historial, puede comentar y **reabrir** uno resuelto durante 7 días. La pestaña avisa "N nueva(s)" cuando le respondieron (marca de leído en el equipo, `localStorage`).
- Cada sucursal ve **solo sus** pedidos (un blob por sucursal y la sesión del portal de la sucursal).
- **Responsables**: en Usuarios → **Rol** el admin elige Comercial, Administrador, **Solo lectura** (ve todos los tickets sin gestionarlos: el panel muestra datos e historial, sin formulario) o **Moderador de tickets** y, para el moderador, qué áreas atiende o **Todas** (`areas: ['*']`, para el gerente). El moderador entra directo a Tickets y no ve las ventas; el comercial no ve Tickets. Admin ve todo. El número de la pestaña Tickets = sin tomar. Solo se puede asignar un ticket a alguien que atiende esa área.
- **Tickets** (app.html#tickets): KPIs (abiertos, vencidos, urgentes, resueltos en 30 días con tiempo promedio), **Sucursales con más pendientes**, **Por área**, filtros (estado, área, sucursal, urgencia, solo los míos, búsqueda) y la lista. El panel del ticket permite **Tomarlo**, cambiar la **urgencia** (queda en el historial), cambiar estado (abierto, en curso, en espera, resuelto, cancelado), derivar a otra área (se va el responsable), asignar responsable, comentar y adjuntar fotos. Resolver o cancelar pide contar qué se hizo. Enlace directo `#tickets/<id>`.
- **Resumen de pendientes** (debajo de los filtros): **Excel** (CSV con `;` y BOM, `tickets-pendientes-<fecha>.csv`: área, número, sucursal, pedido, descripción, datos del área, urgencia, estado, responsable, levantado, días abierto, plazo, vencido, fotos) y **PDF** (documento A4 apaisado agrupado por área, con totales de pendientes, vencidos, urgentes y sin tomar; se abre el diálogo de imprimir → "Guardar como PDF"). Respeta los filtros de área, sucursal, urgencia, marca, "solo los míos" y búsqueda; con *Vencidos* o *Sin tomar* exporta solo esos, y con cualquier otro estado exporta los abiertos.
- **Plazos** desde que se levanta: urgente 24 h, media 72 h, baja 168 h (editables). Un ticket abierto que pasó su plazo cuenta como **vencido**.
- **Áreas** iniciales (con su prefijo): Electricidad (ELE), Plomería (PLO), RRHH (RRHH), Albañilería (ALB), **Herrería (HER)**, Informática (INF), Auditoría (AUD), POS Dinelco o Bancard (POS), Heladeras (HEL). El admin las edita en Tickets → **Configurar áreas** (nombre, prefijo, qué entra, activa); al renombrar se conserva el id y los tickets siguen asociados. Los tickets de un área borrada aparecen como "Área eliminada". Configuración con `version`: al pasar a la versión 2 (diciembre 2026) se agrega Herrería y RRHH pasa a "Solicitud de vacaciones" una sola vez, sin tocar lo demás que haya configurado el admin.
- **Número correlativo por área**: prefijo + número (ELE-0001, ELE-0002…), sin importar la sucursal (`tickets-numeros`). El número no cambia si el ticket se deriva a otra área; si se cambia el prefijo, el correlativo sigue.
- **RRHH (solicitud de vacaciones)**: la sucursal indica quién pide las vacaciones, desde y hasta (máx. 90 días, no antes de hoy); el comentario es opcional (el título queda "Vacaciones de …"; internamente el campo sigue llamándose `permiso`). Aviso al pedirlo y en el ticket: **cumple / no cumple los 15 días de anticipación** (días entre hoy y "desde", hora de Asunción). No cumple no bloquea: RRHH decide. En las listas, chip "Con 15 días" / "Sin 15 días".
- **Heladeras por marca**: Tickets → **Marcas de heladeras** (solo el administrador) para ir agregando o quitando marcas. Con marcas cargadas, la sucursal tiene que elegir una; filtro "Toda marca" en la lista. Además la sucursal carga siempre el **código de la heladera** (el de su etiqueta, obligatorio, hasta 20 caracteres, se guarda en mayúscula): se ve en el chip de la lista (Marca · Código), en el detalle, en la tarjeta de Teams y entra en la búsqueda.
- **Teams**: aviso al levantar un ticket y al reabrirlo (si `TEAMS_WEBHOOK_URL` está configurado), con enlace al ticket.
- Datos en Blobs: `tickets/<SUCURSAL>` (`{ sucursal, rev, tickets }`, escritura con verificación de `rev` y reintentos), `tickets-config` (`areas`, `plazos`, `marcas`), `tickets-numeros`, `ticket-foto/<ticket>-<foto>`. API `/api/tickets/:accion` (`netlify/functions/tickets.mjs`); reglas en `public/js/tickets.js`; pruebas en `tests/tickets.test.mjs`.

### 12.41 Consulta ejecutiva (asistente del Directorio)
- Pestaña para `admin` y `lectura` (`public/js/vistas/consulta.js`) y API de solo lectura `/api/consulta/<recurso>`. Guía de rutas, campos y autenticación: `docs/consulta-ejecutiva.md`; esquema para el asistente: `docs/consulta-ejecutiva.openapi.json` (se regenera con `node docs/generar-openapi.mjs`).
- **Consolidado:** `netlify/lib/consulta-datos.mjs` arma todo con las funciones de las pantallas (nada de fórmulas nuevas) y `consulta.mjs` lo guarda en `consulta-consolidado`. Es una copia: si se borra, se rehace. Consultar nunca escribe una fuente.
- **Actualización:** `store.mjs` cambia `consulta-sello` cada vez que se escribe una fuente (lista en `FUENTES`); la consulta siguiente rehace la copia. También al cambiar el día o pasada una hora. **Si se agrega un blob que el consolidado lea, sumarlo a esa lista.**
- **Acceso:** sesión de `admin`/`lectura`, o clave de servicio en `Authorization: Bearer`. Si viene ese encabezado solo vale la clave. Las claves no sirven en ningún otro endpoint. Blobs: `consulta-cred/<id>` (con el SHA-256, nunca la clave), `consulta-revocada/<id>` (aparte, para que nada pise una revocación) y `consulta-uso/<id>`.
- **Días operativos** (`consulta-reglas`): horario de Fineglass y feriados o cierres por unidad. Solo generan alertas; no cambian la proyección.
- La sesión de las personas sigue en 12 horas fijas.
- **Exportación para IA:** `consulta-exportar.mjs` arma todas las tablas una sola vez (`armar`) y de ahí salen JSON, Excel, ZIP de CSV y la página `/api/consulta/ver`. Lee las ventas diarias y vuelve a mirar la versión: si cambió, empieza de nuevo. `planilla.mjs` escribe el ZIP y el Excel sin dependencias.
- **Análisis** (`consulta-analisis.mjs`): Pareto de la pérdida, rachas, recuperación, mismas sucursales y contribución. Un mes incompleto se saca de los dos años y se avisa; nunca se restan períodos de distinto largo.
- **Registro:** `consulta-registro/<día>/…` (`registro.mjs`). Lo ve el administrador en la misma pantalla; `registro-diario.mjs` borra lo que pasó de 90 días.
- **67,1% contra 65,8% de Minorista:** ver «Diferencias entre Dashboard y Sucursales» en la guía. `conciliar()` lo mide en cada consolidado, sin cambiar ninguna fórmula.

## 13. Fuera de alcance (por ahora)
- Integración automática con el sistema de ventas (la carga es manual).
- Objetivos por comercial individual.
- Historial de meses anteriores en el dashboard (se guarda, pero no se muestra).
