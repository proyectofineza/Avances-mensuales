// Pruebas de pantallas: abre el portal en un Chrome sin ventana, con datos inventados, y recorre todas las
// pantallas y pestañas como administrador y como comercial, en computadora y en celular.
// Falla si alguna pantalla tira un error, queda vacía o se sale de ancho en el celular.
// Uso: npm run test:pantallas  (si no hay Chrome ni Edge instalado, se omite).
import assert from 'node:assert/strict';
import { abrirChrome, buscarChrome } from './pantallas/chrome.mjs';
import { arrancarServidor, USUARIOS } from './pantallas/servidor.mjs';

const chromePath = buscarChrome();
if (!chromePath) {
  console.log('pantallas: se omiten (no se encontró Chrome ni Edge; se puede indicar con CHROME_PATH)');
  process.exit(0);
}

const SUBS = ['resumen', 'informe', 'ranking', 'matriz', 'supervisores', 'zonas', 'calor', 'comparar', 'alertas', 'lupa'];
const servidor = await arrancarServidor();
const chrome = await abrirChrome(chromePath);
const fallas = [];
let pruebas = 0;

// Corre una prueba; los errores de la página durante la prueba también la hacen fallar.
// Cada prueba tiene 20 s como máximo. Con DETALLE=1 se muestra cada paso.
async function prueba(pestana, nombre, fn) {
  pruebas++;
  pestana.errores.length = 0;
  const inicio = Date.now();
  if (process.env.DETALLE) console.log(`  … ${nombre}`);
  try {
    let reloj;
    await Promise.race([fn(), new Promise((_, mal) => { reloj = setTimeout(() => mal(new Error('tardó más de 20 s')), 20000); })]).finally(() => clearTimeout(reloj));
    if (process.env.DETALLE) console.log(`    ok (${Date.now() - inicio} ms)`);
    assert.deepEqual(pestana.errores, [], 'la página mostró errores');
  } catch (err) {
    fallas.push(`${nombre}: ${err.message}${pestana.errores.length ? `\n      ${pestana.errores.join('\n      ')}` : ''}`);
  }
}

async function ingresar(pestana, quien) {
  await pestana.ir(`${servidor.url}/index.html`);
  const r = await pestana.eval(`fetch('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(${JSON.stringify(USUARIOS[quien])}) }).then((r) => r.status)`);
  assert.equal(r, 200, `no se pudo ingresar como ${quien}`);
  pestana.errores.length = 0; // el 401 de /api/me antes de ingresar es esperado
}

// Si el elemento todavía está vacío (la pantalla sigue cargando en una PC lenta), espera hasta 5 s a que tenga texto.
async function textoDe(pestana, sel) {
  const leer = () => pestana.eval(`(document.querySelector(${JSON.stringify(sel)})?.innerText || '').trim()`);
  const fin = Date.now() + 5000;
  let t = await leer();
  while (!t && Date.now() < fin) { await new Promise((ok) => setTimeout(ok, 100)); t = await leer(); }
  return t;
}
const visible = (pestana, sel) => pestana.eval(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); return !!e && !e.closest('[hidden]') && e.getClientRects().length > 0; })()`);
const anchoSobra = (pestana) => pestana.eval('document.documentElement.scrollWidth - document.documentElement.clientWidth');
const barraInferior = (pestana) => pestana.eval(`[...document.querySelectorAll('.nav-inferior .tab')].filter((t) => t.getClientRects().length).map((t) => t.querySelector('span').textContent.trim())`);

async function irA(pestana, hash) {
  await pestana.eval(`location.hash = ${JSON.stringify(hash)}`);
  await pestana.quieta();
}

try {
  // ---------- Administrador en la computadora ----------
  const admin = await chrome.nuevaPestana();
  await admin.tamano(1366, 900);
  await ingresar(admin, 'admin');
  await admin.ir(`${servidor.url}/app.html#dashboard`);

  await prueba(admin, 'admin · Dashboard', async () => {
    assert.match(await textoDe(admin, '#dash'), /Avance de ventas/);
    assert.ok(await visible(admin, '.rapido'), 'falta la vista rápida');
  });
  await prueba(admin, 'admin · atajo del Dashboard a Sucursales', async () => {
    await admin.eval(`document.querySelector('.u-ir').click()`);
    await admin.quieta();
    assert.equal(await admin.eval('location.hash'), '#sucursales/ranking');
  });
  for (const sub of SUBS) {
    await prueba(admin, `admin · Sucursales → ${sub}`, async () => {
      await irA(admin, `#sucursales/${sub}`);
      assert.equal(await admin.eval(`document.querySelector('#suc-subtabs .active')?.dataset.sub`), sub);
      assert.ok((await textoDe(admin, '#suc-contenido')).length > 40, 'la pestaña quedó vacía');
    });
  }
  await prueba(admin, 'admin · panel de una sucursal', async () => {
    await irA(admin, '#sucursales/ranking');
    await admin.eval(`document.querySelector('#suc-contenido [data-suc]').click()`);
    await admin.quieta();
    assert.ok(await visible(admin, '#suc-panel'), 'no se abrió el panel');
    assert.match(await textoDe(admin, '#suc-panel-body'), /Venta del mes/);
    await admin.tecla('Escape');
    assert.equal(await visible(admin, '#suc-panel'), false, 'Esc no cerró el panel');
  });
  await prueba(admin, 'admin · bajo la lupa: piso, historial y panel', async () => {
    await irA(admin, '#sucursales/lupa');
    // Con un piso de 1 M ninguna queda abajo, sea cual sea la fecha de hoy (los datos de prueba dependen del día).
    await admin.eval(`(() => { const i = document.getElementById('lupa-piso'); i.value = '1'; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await admin.quieta();
    assert.match(await textoDe(admin, '#suc-contenido'), /Ninguna sucursal proyecta cerrar por debajo de Gs\. 1 M/);
    await admin.eval(`(() => { const i = document.getElementById('lupa-piso'); i.value = '150'; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await admin.quieta();
    const n = await admin.eval(`document.querySelectorAll('.lupa-tabla tbody tr[data-suc]').length`);
    assert.ok(n > 0, 'con un piso de 150 M debería haber sucursales');
    assert.equal(await textoDe(admin, '#suc-lupa-n'), String(n), 'el número de la pestaña no coincide');
    assert.match(await textoDe(admin, '.lupa-tabla thead'), /\p{L}{3} · \p{L}{3} · \p{L}{3}/iu, 'faltan los 3 meses anteriores');
    await admin.eval(`document.querySelector('.lupa-tabla tbody tr[data-suc]').click()`);
    await admin.quieta();
    assert.match(await textoDe(admin, '#suc-panel-body'), /Bajo la lupa: proyecta Gs\. \d+ M, menos de Gs\. 150 M/);
    await admin.tecla('Escape');
    await admin.eval(`localStorage.removeItem('suc-piso')`);
  });
  await prueba(admin, 'admin · botón Administrar', async () => {
    assert.equal(await visible(admin, '#suc-carga'), false, 'las cajas de administración deberían empezar ocultas');
    await admin.eval(`document.getElementById('suc-admin-btn').click()`);
    assert.ok(await visible(admin, '#suc-carga'), 'Administrar no mostró las cajas');
    await admin.eval(`document.getElementById('suc-admin-btn').click()`);
    assert.equal(await visible(admin, '#suc-carga'), false);
  });
  await prueba(admin, 'admin · buscador (Ctrl+K, buscar, Enter)', async () => {
    await irA(admin, '#dashboard');
    await admin.tecla('k', { ctrl: true });
    assert.equal(await admin.eval(`document.getElementById('buscador').open`), true, 'Ctrl+K no abrió el buscador');
    await admin.escribir('lambare');
    const n = await admin.eval(`document.querySelectorAll('#buscador-lista [data-i]').length`);
    assert.ok(n > 0, 'sin resultados para "lambare" (sin tilde)');
    const primero = await admin.eval(`document.querySelector('#buscador-lista [data-i]').dataset.buscarSuc`);
    await admin.tecla('Enter');
    assert.equal(await admin.eval(`document.getElementById('buscador').open`), false);
    assert.equal(await textoDe(admin, '#suc-panel-titulo'), primero, 'Enter no abrió la sucursal elegida');
    assert.equal(await admin.eval('location.hash'), '#dashboard', 'el buscador no debería cambiar de pantalla');
    await admin.tecla('Escape');
  });
  await prueba(admin, 'admin · tecla "/" abre el buscador', async () => {
    await admin.eval('document.activeElement?.blur()');
    await admin.tecla('/', { code: 'Slash' });
    assert.equal(await admin.eval(`document.getElementById('buscador').open`), true);
    await admin.tecla('Escape');
    assert.equal(await admin.eval(`document.getElementById('buscador').open`), false);
  });
  await prueba(admin, 'admin · teclas 1 a 7', async () => {
    await admin.eval('document.activeElement?.blur()');
    await admin.tecla('2');
    assert.match(await admin.eval('location.hash'), /^#sucursales/);
    await admin.tecla('4');
    assert.equal(await admin.eval('location.hash'), '#cierre');
    await admin.tecla('1');
    assert.equal(await admin.eval('location.hash'), '#dashboard');
  });
  for (const [hash, sel] of [['#cierre', '#cierre-contenido'], ['#anual', '#view-anual'], ['#ventas', '#view-ventas'], ['#objetivos', '#view-objetivos'], ['#usuarios', '#view-usuarios']]) {
    await prueba(admin, `admin · ${hash.slice(1)}`, async () => {
      await irA(admin, hash);
      assert.ok(await visible(admin, `#view-${hash.slice(1)}`), 'la pantalla no se mostró');
      assert.ok((await textoDe(admin, sel)).length > 40, 'la pantalla quedó vacía');
    });
  }
  await prueba(admin, 'admin · ingresos fijos en Cargar ventas y en el Dashboard', async () => {
    // Los datos de prueba son del mes en curso e incluyen dos ingresos fijos inventados.
    await irA(admin, '#ventas');
    assert.equal(await admin.eval(`document.querySelectorAll('#fijos-lista tbody tr').length`), 2);
    assert.ok(await visible(admin, '#fila-fijos-tot'), 'falta la fila del total con ingresos fijos');
    const real = Number((await textoDe(admin, '#tot-real')).replace(/\D/g, ''));
    const conFijos = Number((await textoDe(admin, '#tot-real-f')).replace(/\D/g, ''));
    assert.equal(conFijos - real, 150000000);
    assert.equal(await textoDe(admin, '#tot-obj-f'), await textoDe(admin, '#tot-obj'), 'el objetivo no tiene que cambiar');
    await admin.eval(`document.getElementById('btn-fijo-agregar').click()`);
    assert.equal(await admin.eval(`document.querySelectorAll('#fijos-lista tbody tr').length`), 3);
    await admin.eval(`document.querySelector('[data-fijo-borrar="2"]').click()`);
    assert.equal(await admin.eval(`document.querySelectorAll('#fijos-lista tbody tr').length`), 2);
    await irA(admin, '#dashboard');
    assert.match(await textoDe(admin, '#dash .kpis'), /Ingreso acumulado/i);
    assert.match(await textoDe(admin, '.proy-fijos'), /ingresos fijos Gs\. 150 M \(Fijo Uno, Fijo Dos\)/);
    assert.match(await textoDe(admin, '.donut-legend'), /Ingresos fijos/);
  });
  await prueba(admin, 'admin · objetivo anual: guardar el crecimiento', async () => {
    await irA(admin, '#anual');
    assert.match(await textoDe(admin, '.an-meta'), /Objetivo anual \d{4}/);
    assert.ok(await admin.eval(`document.querySelectorAll('.an-meta tbody tr').length`) >= 4, 'faltan filas por unidad');
    await admin.eval(`document.getElementById('meta-crec').value = '12'; document.querySelector('[data-meta-guardar]').click()`);
    await admin.quieta();
    assert.match(await textoDe(admin, '.an-meta'), /\+12%/);
    assert.match(await textoDe(admin, '#meta-msg'), /guardado/i);
  });
  await prueba(admin, 'admin · objetivo sugerido: año anterior + %', async () => {
    await irA(admin, '#objetivos');
    await admin.eval(`document.querySelector('[data-obj="anioant"]').click()`);
    const v = await admin.eval(`document.querySelector('#obj-contenido input[data-neg="may"]').value`);
    assert.ok(v.replace(/\D/g, '').length >= 7, `no se completó el sugerido (${v})`);
  });
  await prueba(admin, 'admin · marcar a un usuario como supervisor', async () => {
    await irA(admin, '#usuarios');
    await admin.eval(`document.querySelector('[data-accion="supervisor"][data-ci="${USUARIOS.comercial.ci}"]').click()`);
    await admin.quieta();
    assert.ok(await admin.eval(`document.querySelectorAll('#sup-lista option').length`) > 0, 'no sugiere los supervisores del listado');
    await admin.eval(`document.getElementById('sup-input').value = 'Supervisor Dos'; document.querySelector('[data-accion="guardar-sup"]').click()`);
    await admin.quieta();
    assert.match(await textoDe(admin, '#users-body'), /Supervisor: Supervisor Dos/);
  });
  await prueba(admin, 'admin · mismo mes entre Sucursales y Cierre', async () => {
    await irA(admin, '#cierre');
    await admin.eval(`(() => { const s = document.getElementById('cierre-mes'); s.value = ${JSON.stringify(servidor.datos.previo)}; s.dispatchEvent(new Event('change')); })()`);
    await admin.quieta();
    await irA(admin, '#sucursales/resumen');
    assert.equal(await admin.eval(`document.getElementById('suc-mes').value`), servidor.datos.previo);
  });
  await prueba(admin, 'admin · abre en la última pantalla usada', async () => {
    await irA(admin, '#anual');
    await admin.ir(`${servidor.url}/app.html`);
    assert.equal(await admin.eval('location.hash'), '#anual');
  });
  await prueba(admin, 'admin · la vista de sucursal tiene los pedidos', async () => {
    await admin.ir(`${servidor.url}/sucursal.html?ver=${encodeURIComponent(servidor.datos.sucursales[0])}`);
    await admin.quieta();
    assert.ok(await visible(admin, '#ps-secciones'));
    await admin.ir(`${servidor.url}/app.html#dashboard`);
    await admin.quieta();
  });

  // ---------- Tickets de sucursales: la sucursal levanta un pedido, el responsable lo resuelve ----------
  await prueba(admin, 'admin · Tickets sin tickets todavía', async () => {
    await irA(admin, '#tickets');
    assert.ok(await visible(admin, '#tk-marcas-btn'), 'el administrador carga las marcas de heladeras');
    assert.ok(await visible(admin, '#view-tickets'), 'no se mostró la pantalla de Tickets');
    assert.match(await textoDe(admin, '#tk-contenido'), /Todavía no hay tickets/);
  });
  await prueba(admin, 'admin · configurar áreas de tickets', async () => {
    await admin.eval(`document.getElementById('tk-config-btn').click()`);
    assert.equal(await admin.eval(`document.querySelectorAll('.tk-areas-tabla tbody tr').length`), 9);
    assert.equal(await admin.eval(`[...document.querySelectorAll('.tk-areas-tabla [data-cfg="nombre"]')].some((i) => i.value === 'Herrería')`), true, 'falta Herrería');
    assert.equal(await admin.eval(`[...document.querySelectorAll('.tk-areas-tabla [data-cfg="descripcion"]')].some((i) => /vacaciones/.test(i.value))`), true, 'RRHH no dice vacaciones');
    await admin.eval(`document.querySelector('[data-cfg-agregar]').click()`);
    await admin.eval(`(() => { const i = document.querySelector('.tk-areas-tabla tbody tr:last-child [data-cfg="nombre"]'); i.value = 'Compras'; })()`);
    await admin.eval(`document.querySelector('[data-cfg-guardar]').click()`);
    await admin.quieta();
    assert.match(await textoDe(admin, '#tk-config-msg'), /Guardado/);
    await admin.eval(`document.getElementById('tk-config-btn').click()`);
  });
  await prueba(admin, 'admin · hacer a un usuario moderador de tickets de Informática', async () => {
    await irA(admin, '#usuarios');
    await admin.eval(`document.querySelector('[data-accion="rol"][data-ci="${USUARIOS.moderador.ci}"]').click()`);
    await admin.quieta();
    assert.equal(await visible(admin, '#areas-tk .rol-areas'), false, 'las áreas solo se eligen para el moderador');
    await admin.eval(`(() => { const r = document.querySelector('#areas-tk input[name="rol"][value="moderador"]'); r.click(); r.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    assert.ok(await visible(admin, '#areas-tk .rol-areas'), 'no aparecieron las áreas');
    assert.equal(await admin.eval(`document.querySelectorAll('#areas-tk input[data-area]').length`), 11, 'faltan las áreas (Todas + 9 + Compras)');
    // Sin áreas no se puede.
    await admin.eval(`document.querySelector('[data-accion="guardar-rol"]').click()`);
    await admin.quieta();
    assert.match(await textoDe(admin, '#users-msg'), /al menos un área/);
    admin.errores.length = 0; // el 400 esperado
    await admin.eval(`document.querySelector('#areas-tk input[value="informatica"]').click(); document.querySelector('[data-accion="guardar-rol"]').click()`);
    await admin.quieta();
    assert.match(await textoDe(admin, '#users-body'), /Moderador de tickets\s*Áreas: Informática/);
  });

  const SUC = servidor.datos.sucursales[0];
  const crearCodigo = (pestana) => pestana.eval(`(async () => {
    const h = { 'content-type': 'application/json' };
    await fetch('/api/suc-admin', { method: 'POST', headers: h, body: JSON.stringify({ tipo: 'pin', sucursal: ${JSON.stringify(SUC)}, pin: '4321' }) });
    return (await fetch('/api/suc-admin', { method: 'POST', headers: h, body: JSON.stringify({ tipo: 'codigo', sucursal: ${JSON.stringify(SUC)} }) }).then((r) => r.json())).codigo;
  })()`);
  // GPS simulado: cuenta cuántas veces se pide y responde con la posición dada (el local, o lejos).
  const gpsEn = (lat, lng) => `window.__gps = 0; navigator.geolocation.getCurrentPosition = (ok) => { window.__gps++; ok({ coords: { latitude: ${lat}, longitude: ${lng}, accuracy: 12 } }); }`;
  const autorizarEIngresar = async (pestana, codigo, nombre) => {
    await pestana.eval(`document.getElementById('ps-codigo').value = '${codigo}'; document.getElementById('ps-equipo-nombre').value = '${nombre}'; document.getElementById('ps-aut-btn').click()`);
    await pestana.quieta();
    await pestana.eval(`document.getElementById('ps-pin').value = '4321'; document.getElementById('ps-login-btn').click()`);
    await pestana.quieta();
  };

  // En la computadora del local: entra con PIN y equipo, sin pedir la ubicación.
  const pc = await chrome.nuevaPestana();
  await pc.tamano(1366, 900);
  await ingresar(pc, 'admin'); // para crear el PIN de la sucursal y el código del equipo
  const codigoPc = await crearCodigo(pc);
  await prueba(pc, 'sucursal · en la computadora entra sin pedir ubicación', async () => {
    await pc.ir(`${servidor.url}/sucursal.html`);
    await pc.eval(gpsEn(0, 0));
    await autorizarEIngresar(pc, codigoPc, 'PC del local');
    assert.equal(await textoDe(pc, '#ps-nombre'), SUC);
    assert.equal(await pc.eval('window.__gps'), 0, 'la computadora pidió la ubicación');
  });
  await pc.cerrar();

  // En el celular: pide la ubicación al autorizar (queda la del local) y al entrar; desde lejos no entra.
  const suc = await chrome.nuevaPestana();
  await suc.cmd('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36' });
  await suc.tamano(375, 812, true);
  await ingresar(suc, 'admin');
  const codigo = await crearCodigo(suc);
  await prueba(suc, 'sucursal · en el celular valida la ubicación (GPS)', async () => {
    await suc.ir(`${servidor.url}/sucursal.html`);
    await suc.eval(gpsEn(-25.2637, -57.5759));
    await autorizarEIngresar(suc, codigo, 'Celular de prueba');
    assert.equal(await textoDe(suc, '#ps-nombre'), SUC);
    assert.ok(await visible(suc, '#ps-secciones'), 'faltan las pestañas Mis ventas / Pedidos de asistencia');
    assert.equal(await suc.eval('window.__gps'), 2, 'el celular tiene que pedir la ubicación al autorizar y al entrar');
    // Sale y prueba desde 3 km: no entra y explica por qué.
    await suc.eval(`document.getElementById('ps-salir').click()`);
    await suc.quieta();
    assert.match(await textoDe(suc, '#ps-login-sub'), /se pide la ubicación/);
    await suc.eval(gpsEn(-25.2907, -57.5759));
    await suc.eval(`document.getElementById('ps-pin').value = '4321'; document.getElementById('ps-login-btn').click()`);
    await suc.quieta();
    assert.match(await textoDe(suc, '#ps-login-error'), /Estás a 3 km de la sucursal/);
    suc.errores.length = 0; // el 403 esperado
    await suc.eval(gpsEn(-25.2637, -57.5759));
    await suc.eval(`document.getElementById('ps-pin').value = '4321'; document.getElementById('ps-login-btn').click()`);
    await suc.quieta();
    assert.equal(await textoDe(suc, '#ps-nombre'), SUC);
    assert.ok(await anchoSobra(suc) <= 1, 'el portal se sale de ancho en el celular');
  });
  await prueba(suc, 'sucursal · levantar un pedido con foto', async () => {
    await suc.eval(`document.querySelector('[data-ps-seccion="asistencia"]').click()`);
    await suc.quieta();
    assert.match(await textoDe(suc, '#ps-tickets'), /No tenés pedidos abiertos/);
    await suc.eval(`document.querySelector('[data-tk-nuevo]').click()`);
    // Sin área: avisa.
    await suc.eval(`document.getElementById('tk-enviar').click()`);
    assert.match(await textoDe(suc, '#tk-nuevo-error'), /Elegí el área/);
    // RRHH: pide persona y fechas, y avisa si no se cumplen los 15 días de anticipación.
    const dia = (n) => `new Date(Date.now() + ${n} * 864e5).toISOString().slice(0, 10)`;
    await suc.eval(`(() => {
      const f = document.getElementById('tk-nuevo-form');
      f.querySelector('input[name="area"][value="rrhh"]').click();
      f.persona.value = 'Carla Ruiz';
      f.desde.value = ${dia(3)}; f.desde.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    assert.ok(await visible(suc, '[data-extra="rrhh"]'), 'faltan los datos de las vacaciones');
    assert.match(await textoDe(suc, '[data-extra="rrhh"]'), /quién pide las vacaciones/i);
    assert.match(await textoDe(suc, '#tk-permiso-aviso'), /No cumple los 15 días/);
    await suc.eval(`(() => { const f = document.getElementById('tk-nuevo-form'); f.desde.value = ${dia(20)}; f.desde.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    assert.match(await textoDe(suc, '#tk-permiso-aviso'), /Cumple los 15 días/);
    // Heladeras: pide el código de la heladera (obligatorio).
    await suc.eval(`document.querySelector('#tk-nuevo-form input[name="area"][value="heladeras"]').click()`);
    assert.ok(await visible(suc, '[data-extra="heladeras"] input[name="codigo"]'), 'falta el código de la heladera');
    assert.equal(await visible(suc, '[data-extra="rrhh"]'), false, 'los datos del permiso siguen a la vista');
    await suc.eval(`(async () => {
      const f = document.getElementById('tk-nuevo-form');
      f.querySelector('input[name="area"][value="informatica"]').click();
      f.descripcion.value = 'PC de caja no prende\\nDesde la mañana no arranca';
      const c = document.createElement('canvas'); c.width = 40; c.height = 30; c.getContext('2d').fillRect(0, 0, 20, 20);
      const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
      const dt = new DataTransfer(); dt.items.add(new File([blob], 'foto.png', { type: 'image/png' }));
      const input = f.querySelector('[data-tk-foto]'); input.files = dt.files; input.dispatchEvent(new Event('change'));
      await new Promise((r) => setTimeout(r, 300));
    })()`);
    assert.equal(await suc.eval(`document.querySelectorAll('#tk-nuevo-form .tk-mini').length`), 1, 'no se mostró la foto');
    // El formulario es solo descripción e imagen: ni título, ni urgencia, ni nombre.
    assert.deepEqual(await suc.eval(`['titulo', 'prioridad', 'reporta', 'contacto'].filter((n) => document.querySelector('#tk-nuevo-form [name="' + n + '"]'))`), []);
    await suc.eval(`document.getElementById('tk-enviar').click()`);
    await suc.quieta();
    assert.equal(await visible(suc, '[data-extra="rrhh"]'), false, 'los datos del permiso siguen a la vista');
    assert.match(await textoDe(suc, '.tk-aviso'), /Listo: se envió el pedido INF-0001\./);
    assert.match(await textoDe(suc, '.tk-lista'), /PC de caja no prende/);
    assert.equal(await suc.eval(`document.querySelectorAll('.tk-fotos img').length`), 1, 'falta la foto en el historial');
    assert.equal(await suc.eval(`document.querySelector('.tk-fotos img').naturalWidth > 0`), true, 'la foto no carga');
    assert.ok(await anchoSobra(suc) <= 1, 'la página se sale de ancho');
  });

  await prueba(admin, 'admin · resumen de instalación del portal de sucursales', async () => {
    await irA(admin, '#sucursales');
    await admin.eval(`document.getElementById('suc-admin-btn').click()`);
    await admin.quieta();
    try {
    // El estado se ve en el título de la tarjeta, sin abrirla.
    assert.match(await textoDe(admin, '#sa-estado'), /\d+ pueden entrar\s*\d+ no pueden entrar/);
    await admin.eval(`document.getElementById('sa-card').open = true`);
    await admin.quieta();
    const txt = await textoDe(admin, '#sa-resumen');
    assert.match(txt, /Instalación en las sucursales/);
    assert.match(txt, /Pueden entrar[\s\S]*No pueden entrar[\s\S]*Con problemas/);
    assert.match(txt, /Pueden entrar \(\d+\)/, 'falta la lista de las que pueden entrar');
    assert.match(txt, /No pueden entrar \(\d+\)[\s\S]*Sin PIN \(\d+\)/, 'faltan las sucursales sin acceso');
    // Tocar una sin PIN la deja elegida para asignarle el PIN.
    const nombre = await admin.eval(`(() => { const b = [...document.querySelectorAll('#sa-resumen [data-sa-grupo="sin-pin"] [data-sa-ir]')].at(-1); b.click(); return b.dataset.saIr; })()`);
    assert.equal(await admin.eval(`document.getElementById('sa-suc').value`), nombre);
    } finally {
      await admin.eval(`document.getElementById('sa-card').open = false; if (!document.getElementById('suc-admin').hidden) document.getElementById('suc-admin-btn').click()`);
    }
  });

  let idTicket = '';
  await prueba(admin, 'admin · ve el ticket en el tablero y lo toma', async () => {
    await irA(admin, '#tickets');
    await admin.eval('document.getElementById("tk-recargar").click()');
    await admin.quieta();
    assert.match(await textoDe(admin, '.tk-tablero'), new RegExp(SUC));
    assert.match(await textoDe(admin, '#tk-lista'), /PC de caja no prende/);
    assert.equal(await textoDe(admin, '#tk-badge'), '1', 'el menú no avisa del ticket sin tomar');
    // Exportar los pendientes: Excel (CSV) y PDF (documento aparte para imprimir).
    const csv = await admin.eval(`(async () => {
      const real = URL.createObjectURL;
      let blob = null;
      URL.createObjectURL = (b) => { blob = b; return real.call(URL, b); };
      document.querySelector('[data-tk-exportar="excel"]').click();
      URL.createObjectURL = real;
      return blob ? await blob.text() : '';
    })()`);
    assert.match(csv, /^\uFEFF?Área;Número;Sucursal;Pedido;Descripción/);
    assert.match(csv, /Informática;INF-0001;[^;]+;PC de caja no prende;/);
    const pdf = await admin.eval(`(async () => {
      document.querySelector('[data-tk-exportar="pdf"]').click();
      await new Promise((r) => setTimeout(r, 50));
      const f = [...document.querySelectorAll('iframe')].at(-1);
      const w = f?.contentWindow;
      if (w) w.print = () => {}; // en la prueba no se abre el diálogo de imprimir
      return f?.contentDocument?.body?.innerText || '';
    })()`);
    assert.match(pdf, /Tareas pendientes · Tickets de asistencia/);
    assert.match(pdf, /Informática · 1 pendiente/);
    assert.match(pdf, /INF-0001/);
    idTicket = await admin.eval(`document.querySelector('[data-tk-abrir]').dataset.tkAbrir`);
    await admin.eval(`document.querySelector('[data-tk-abrir]').click()`);
    assert.ok(await visible(admin, '#tk-panel'), 'no se abrió el panel del ticket');
    assert.equal(await admin.eval('location.hash'), `#tickets/${idTicket}`);
    await admin.eval(`document.querySelector('[data-tk-tomar]').click()`);
    await admin.quieta();
    assert.match(await textoDe(admin, '#tk-panel-body'), /En curso/);
    assert.match(await textoDe(admin, '#tk-panel-body'), /Admin Prueba/);
  });
  await prueba(admin, 'admin · resolver pide contar qué se hizo', async () => {
    await admin.eval(`(() => { const f = document.getElementById('tk-gestion'); f.estado.value = 'resuelto'; f.estado.dispatchEvent(new Event('change')); document.getElementById('tk-guardar').click(); })()`);
    await admin.quieta();
    assert.match(await textoDe(admin, '#tk-gestion-msg'), /qué se hizo/);
    admin.errores.length = 0; // el 400 esperado
    await admin.eval(`(() => { const f = document.getElementById('tk-gestion'); f.estado.value = 'resuelto'; f.texto.value = 'Se cambió la fuente de la PC'; document.getElementById('tk-guardar').click(); })()`);
    await admin.quieta();
    assert.match(await textoDe(admin, '#tk-panel-body .tk-historial'), /Se cambió la fuente/);
    await admin.tecla('Escape');
    assert.equal(await visible(admin, '#tk-panel'), false);
  });
  await prueba(admin, 'admin · enlace directo a un ticket', async () => {
    await admin.ir(`${servidor.url}/app.html#tickets/${idTicket}`);
    assert.ok(await visible(admin, '#tk-panel'), 'el enlace no abrió el ticket');
    await admin.tecla('Escape');
  });
  await prueba(suc, 'sucursal · ve la respuesta y reabre', async () => {
    await suc.eval('location.reload()'); // vuelve a entrar: ve lo que respondieron
    await suc.quieta();
    assert.match(await textoDe(suc, '#ps-tk-n'), /1 nueva/);
    assert.match(await textoDe(suc, '.tk-lista'), /Respuesta nueva/);
    await suc.eval(`document.querySelector('[data-tk-abrir]').click()`);
    assert.match(await textoDe(suc, '.tk-historial'), /Se cambió la fuente/);
    await suc.eval(`(() => { const f = document.querySelector('[data-tk-comentar]'); f.texto.value = 'Volvió a apagarse'; f.nombre.value = 'Ana Encargada'; f.querySelector('[data-reabrir]').click(); })()`);
    await suc.quieta();
    assert.match(await textoDe(suc, '.tk-aviso'), /Se reabrió/);
    assert.match(await textoDe(suc, '.tk-item'), /Abierto/);
  });
  await suc.cerrar();

  // ---------- Administrador en el celular ----------
  await admin.tamano(375, 812, true);
  await admin.ir(`${servidor.url}/app.html#dashboard`);
  await prueba(admin, 'admin celular · barra inferior', async () => {
    assert.deepEqual(await barraInferior(admin), ['Inicio', 'Sucursales', 'Cargar', 'Cierre', 'Más']);
    assert.equal(await textoDe(admin, '#tab-badge-inf'), '1', 'falta el aviso de la solicitud pendiente sobre "Más"');
  });
  for (const hash of ['#dashboard', '#sucursales/ranking', '#sucursales/matriz', '#sucursales/calor', '#sucursales/lupa', '#cierre', '#anual', '#ventas', '#objetivos', '#usuarios', '#tickets']) {
    await prueba(admin, `admin celular · ${hash} entra a lo ancho`, async () => {
      await irA(admin, hash);
      assert.ok(await anchoSobra(admin) <= 1, `la página se sale ${await anchoSobra(admin)} px de ancho`);
    });
  }
  await prueba(admin, 'admin celular · "Más" marcado en Usuarios', async () => {
    await irA(admin, '#usuarios');
    assert.equal(await admin.eval(`document.getElementById('nav-mas').classList.contains('active')`), true);
  });
  await prueba(admin, 'admin celular · lupa abre el buscador', async () => {
    await admin.eval(`document.querySelector('.topbar-buscar').click()`);
    await admin.quieta();
    assert.equal(await admin.eval(`document.getElementById('buscador').open`), true);
    await admin.tecla('Escape');
  });
  await admin.cerrar();

  // ---------- Comercial ----------
  const com = await chrome.nuevaPestana();
  await com.tamano(375, 812, true);
  await ingresar(com, 'comercial');
  await com.ir(`${servidor.url}/app.html#dashboard`);
  await com.quieta(); // que el portal termine de aplicar el rol antes de mirar la barra
  await prueba(com, 'comercial celular · barra inferior', async () => {
    assert.deepEqual(await barraInferior(com), ['Inicio', 'Sucursales', 'Cierre', 'Anual', 'Más']);
  });
  await prueba(com, 'comercial · la vista de sucursal muestra ventas, no pedidos', async () => {
    await com.ir(`${servidor.url}/sucursal.html?ver=${encodeURIComponent(servidor.datos.sucursales[0])}#asistencia`);
    await com.quieta();
    assert.ok((await textoDe(com, '#ps-contenido')).length > 40, 'no se ven las ventas');
    assert.equal(await visible(com, '#ps-secciones'), false);
    assert.equal(await visible(com, '#ps-tickets'), false);
    await com.ir(`${servidor.url}/app.html#dashboard`);
    await com.quieta();
  });
  await prueba(com, 'comercial · no entra a pantallas de admin', async () => {
    await irA(com, '#ventas');
    assert.equal(await com.eval('location.hash'), '#dashboard');
    assert.equal(await visible(com, '#suc-admin-btn'), false);
  });
  await prueba(com, 'comercial supervisor · ve primero sus sucursales', async () => {
    await irA(com, '#dashboard');
    assert.match(await textoDe(com, '.rapido-lista'), /Tus \d+ sucursales/);
    await irA(com, '#sucursales/ranking');
    assert.equal(await com.eval(`document.getElementById('suc-supervisor')?.value`), 'Supervisor Dos');
  });
  await prueba(com, 'comercial · ve el objetivo anual pero no lo cambia', async () => {
    await irA(com, '#anual');
    assert.match(await textoDe(com, '.an-meta'), /Objetivo anual/);
    assert.equal(await com.eval(`!!document.getElementById('meta-crec')`), false);
  });
  await prueba(com, 'comercial · no ve Tickets', async () => {
    assert.ok(await com.eval(`document.querySelector('.tab[data-view="tickets"]').hidden`), 'el comercial no debería ver Tickets');
    await irA(com, '#tickets');
    assert.equal(await com.eval('location.hash'), '#dashboard');
  });
  for (const hash of ['#sucursales/resumen', '#sucursales/ranking', '#cierre', '#anual']) {
    await prueba(com, `comercial · ${hash}`, async () => {
      await irA(com, hash);
      assert.ok(await anchoSobra(com) <= 1, 'la página se sale de ancho');
    });
  }
  await com.cerrar();

  // ---------- Solo lectura: todos los tableros y los tickets, sin cambiar nada ----------
  const adm = await chrome.nuevaPestana();
  await adm.tamano(1366, 900);
  await ingresar(adm, 'admin');
  await adm.ir(`${servidor.url}/app.html#usuarios`);
  await prueba(adm, 'admin · dar acceso de solo lectura', async () => {
    await adm.eval(`document.querySelector('[data-accion="rol"][data-ci="${USUARIOS.lectura.ci}"]').click()`);
    await adm.quieta();
    await adm.eval(`(() => { const r = document.querySelector('#areas-tk input[name="rol"][value="lectura"]'); r.click(); r.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    assert.equal(await visible(adm, '#areas-tk .rol-areas'), false);
    await adm.eval(`document.querySelector('[data-accion="guardar-rol"]').click()`);
    await adm.quieta();
    assert.match(await textoDe(adm, '#users-msg'), /acceso de solo lectura/);
  });
  await prueba(adm, 'admin · clave del asistente: se ve una vez y se revoca', async () => {
    await irA(adm, '#consulta');
    await adm.quieta();
    await adm.eval(`(() => { document.getElementById('ce-clave-nombre').value = 'Asistente'; document.querySelector('#ce-clave-form button').click(); })()`);
    await adm.quieta();
    const clave = await textoDe(adm, '#ce-clave-valor');
    assert.match(clave, /^fza_/);
    const estado = () => adm.eval(`fetch('/api/consulta/resumen', { credentials: 'omit', headers: { authorization: 'Bearer ${clave}' } }).then((r) => r.text().then(() => r.status))`);
    assert.equal(await estado(), 200);
    await adm.eval(`document.querySelector('[data-ce-clave="ocultar"]').click()`);
    await adm.quieta();
    assert.equal(await adm.eval(`document.body.innerHTML.includes('${clave}')`), false);
    await adm.eval(`(() => { window.confirm = () => true; document.querySelector('[data-ce-clave="revocar"]').click(); })()`);
    await adm.quieta();
    assert.equal(await estado(), 401);
    adm.errores.length = 0; // el 401 esperado
  });
  await prueba(adm, 'admin · vincular el navegador del asistente, consultar y desvincular', async () => {
    await irA(adm, '#consulta');
    await adm.quieta();
    await adm.eval(`(() => { document.getElementById('ce-clave-nombre').value = 'Asistente Dot'; document.querySelector('#ce-clave-form button').click(); })()`);
    await adm.quieta();
    const clave = await textoDe(adm, '#ce-clave-valor');
    const cruda = (cookie) => fetch(`${servidor.url}/api/consulta/dashboard`, { headers: { cookie } }).then((r) => r.status);
    await adm.eval(`fetch('/api/logout', { method: 'POST' }).then((r) => r.text())`);
    // El formulario común del navegador, sin JavaScript de la página, en computadora y en celular.
    await adm.ir(`${servidor.url}/vincular`);
    assert.match(await textoDe(adm, 'h1'), /Vincular este navegador/);
    const esperar = async (re) => { const fin = Date.now() + 8000; let t = ''; while (Date.now() < fin) { try { t = await textoDe(adm, 'main'); if (re.test(t)) return t; } catch { /* está cambiando de página */ } await new Promise((ok) => setTimeout(ok, 100)); } throw new Error(`no apareció ${re}: ${t.slice(0, 200)}`); };
    await adm.eval(`(() => { document.getElementById('clave').value = 'fza_mala'; document.querySelector('form button').click(); })()`);
    await esperar(/inválida, vencida o revocada/);
    await adm.eval(`(() => { document.getElementById('clave').value = ${JSON.stringify(clave)}; document.querySelector('form button').click(); })()`);
    await esperar(/está vinculado como «Asistente Dot»/);
    assert.equal(await adm.eval('location.pathname + location.search'), '/vincular');
    assert.equal(await adm.eval('document.cookie'), '', 'la cookie no se ve desde la página');
    // Se abre una consulta desde la lista y se filtra con su formulario.
    await adm.eval(`document.querySelector('a[href^="/api/consulta/cierre?"]').click()`);
    await esperar(/qué es/i);
    assert.match(await textoDe(adm, 'h1'), /^cierre$/);
    for (const r of ['dashboard', 'cierre', 'lupa', 'tickets', 'catalogo']) {
      await adm.ir(`${servidor.url}/api/consulta/${r}?formato=html`);
      for (const [w, h] of [[390, 800], [1366, 900]]) { await adm.tamano(w, h); assert.ok(await anchoSobra(adm) <= 1, `${r} se sale de ancho en ${w}`); }
    }
    await adm.ir(`${servidor.url}/api/dashboard`);
    assert.match(await textoDe(adm, 'body'), /Sesión vencida/, 'no abre el resto del portal');
    adm.errores.length = 0; // los 401 esperados
    await ingresar(adm, 'admin');
    await adm.ir(`${servidor.url}/app.html#consulta`);
    await adm.quieta();
    assert.match(await textoDe(adm, '#ce-admin'), /Navegadores vinculados[\s\S]*Asistente Dot/);
    await adm.eval(`(() => { window.confirm = () => true; document.querySelector('[data-ce-clave="desvincular"]').click(); })()`);
    await adm.quieta();
    assert.match(await textoDe(adm, '#ce-clave-msg'), /Navegador desvinculado/);
    await adm.eval(`fetch('/api/logout', { method: 'POST' }).then((r) => r.text())`);
    await adm.ir(`${servidor.url}/vincular`);
    assert.match(await textoDe(adm, 'h1'), /Vincular este navegador/);
    assert.equal(await cruda(''), 401);
    await ingresar(adm, 'admin');
    await adm.ir(`${servidor.url}/app.html#consulta`);
    adm.errores.length = 0;
  });
  await prueba(adm, 'admin · actividad por clave y clave de auditoría', async () => {
    await irA(adm, '#consulta');
    await adm.eval(`(() => { document.getElementById('ce-clave-nombre').value = 'Directorio'; document.querySelector('#ce-clave-form button').click(); })()`);
    await adm.quieta();
    const pedir = (clave, ruta) => fetch(`${servidor.url}${ruta}`, { headers: { authorization: `Bearer ${clave}` } }).then(async (r) => ({ status: r.status, texto: await r.text() }));
    const directorio = await textoDe(adm, '#ce-clave-valor');
    assert.equal((await pedir(directorio, '/api/consulta/cierre')).status, 200);
    await adm.eval(`(() => { const s = document.getElementById('ce-seg-clave'); s.value = [...s.options].find((o) => o.textContent === 'Directorio').value; document.querySelector('#ce-seg-form button').click(); })()`);
    await adm.quieta();
    assert.match(await textoDe(adm, '#ce-clave-msg'), /Clave de auditoría creada/);
    const kipi = await textoDe(adm, '#ce-clave-valor');
    const r = await pedir(kipi, '/api/auditoria/directorio');
    assert.equal(r.status, 200);
    assert.equal(JSON.parse(r.texto).ultima_exitosa.recurso, 'cierre');
    assert.equal((await pedir(kipi, '/api/consulta/cierre')).status, 403);
    const t = await textoDe(adm, '#ce-actividad');
    assert.match(t, /Directorio[\s\S]*HTTP 200 · cierre · clave directa/);
    assert.match(t, /Último rechazo|ÚLTIMO RECHAZO/);
    for (const [w, h] of [[390, 800], [1366, 900]]) { await adm.tamano(w, h); assert.ok(await anchoSobra(adm) <= 1, `se sale de ancho en ${w}`); }
    if (process.env.FOTO) (await import('node:fs')).writeFileSync(process.env.FOTO, Buffer.from((await adm.cmd('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { ...JSON.parse(await adm.eval(`JSON.stringify((({ x, y, width, height }) => ({ x: x + scrollX, y: y + scrollY, width, height }))(document.getElementById('ce-actividad').getBoundingClientRect()))`)), scale: 1 } })).data, 'base64'));
  });
  await prueba(adm, 'admin · feriados de Fineglass en Cargar ventas', async () => {
    await irA(adm, '#ventas');
    const poner = (f) => adm.eval(`(() => { const x = document.getElementById('corte'); x.value = '${f}'; x.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    const antes = await adm.eval(`document.getElementById('corte').value`);
    await poner('2026-12-23');
    assert.match(await textoDe(adm, '#fer-lista'), /día 15 de 20/);
    // Con el corte en hoy, Minorista queda en ayer y las demás siguen en hoy.
    const hoy = await adm.eval(`import('/js/calc.js').then((m) => m.hoyAsuncion())`);
    const ayer = new Date(new Date(`${hoy}T12:00:00Z`) - 864e5).toISOString().slice(0, 10);
    await poner(hoy);
    assert.equal(await adm.eval(`document.getElementById('corte-min').value`), ayer);
    if (hoy.slice(8) !== '01') assert.deepEqual(await adm.eval(`['may', 'min'].map((u) => Number(document.querySelector('[data-dias="curso"][data-id="' + u + '"]').value))`), [Number(hoy.slice(8)), Number(ayer.slice(8))]);
    await poner('2026-12-23');
    await adm.eval(`(() => { document.getElementById('fer-fecha').value = '2026-12-31'; document.getElementById('btn-fer-agregar').click(); })()`);
    assert.match(await textoDe(adm, '#fer-lista'), /31\/12\/2026[\s\S]*día 15 de 19/);
    await adm.eval(`document.querySelector('[data-fer-borrar="2026-12-31"]').click()`);
    assert.match(await textoDe(adm, '#fer-lista'), /día 15 de 20/);
    await poner(antes);
    await adm.quieta();
    await irA(adm, '#consulta');
    await adm.quieta();
  });
  await prueba(adm, 'admin · feriado de Fineglass desde Días operativos', async () => {
    await adm.eval(`(() => { document.getElementById('ce-cierre-fecha').value = '2026-12-08'; document.querySelectorAll('[name="ce-cierre-u"]').forEach((x) => { x.checked = x.value === 'fgl'; }); document.querySelector('#ce-reglas-form button[value="cierre"]').click(); })()`);
    await adm.quieta();
    assert.match(await textoDe(adm, '#ce-admin'), /08\/12\/2026[\s\S]*Fineglass/);
  });
  await adm.cerrar();
  const lec = await chrome.nuevaPestana();
  await lec.tamano(1366, 900);
  await ingresar(lec, 'lectura');
  await lec.ir(`${servidor.url}/app.html`);
  await lec.quieta();
  await prueba(lec, 'solo lectura · ve los tableros y Tickets, sin Administración', async () => {
    assert.equal(await textoDe(lec, '#user-rol').then((t) => t.toLowerCase()), 'solo lectura');
    assert.deepEqual(await lec.eval(`[...document.querySelectorAll('#tabs .tab')].filter((t) => !t.hidden).map((t) => t.dataset.view)`), ['dashboard', 'sucursales', 'anual', 'cierre', 'tickets', 'consulta']);
    await irA(lec, '#usuarios');
    assert.equal(await lec.eval('location.hash'), '#dashboard');
  });
  for (const hash of ['#dashboard', '#sucursales/resumen', '#cierre', '#anual']) {
    await prueba(lec, `solo lectura · ${hash}`, async () => {
      await irA(lec, hash);
      assert.equal(await lec.eval('location.hash.split("/")[0]'), hash.split('/')[0]);
      assert.equal(await visible(lec, '#suc-admin-btn'), false);
    });
  }
  await prueba(lec, 'solo lectura · abre un ticket sin poder gestionarlo', async () => {
    await irA(lec, '#tickets');
    assert.match(await textoDe(lec, '#tk-sub'), /solo lectura/);
    assert.equal(await visible(lec, '#tk-config-btn'), false);
    assert.equal(await visible(lec, '#tk-marcas-btn'), false);
    assert.equal(await lec.eval(`!!document.querySelector('.tk-mios')`), false);
    assert.ok(await visible(lec, '[data-tk-exportar="pdf"]'), 'puede exportar el resumen');
    await lec.eval(`document.querySelector('[data-tk-abrir]').click()`);
    assert.match(await textoDe(lec, '#tk-panel-body .tk-historial'), /Se cambió la fuente/);
    assert.equal(await lec.eval(`!!document.querySelector('#tk-gestion, [data-tk-tomar]')`), false, 'no debería poder gestionar');
    await lec.tecla('Escape');
    assert.equal(await visible(lec, '#tk-panel'), false);
  });
  await prueba(lec, 'solo lectura · Consulta ejecutiva con tablas, filtros y exportación', async () => {
    await irA(lec, '#consulta');
    await lec.quieta();
    assert.deepEqual(await lec.eval(`['empresa', 'analisis', 'ranking', 'sucursales', 'historico', 'alertas', 'tickets'].filter((x) => !document.querySelector('#ce-' + x + ' table caption'))`), []);
    assert.match(await textoDe(lec, '#ce-sub'), /Publicación/);
    assert.equal(await visible(lec, '#ce-admin'), false, 'las claves son solo del administrador');
    await lec.eval(`(() => { const i = document.getElementById('ce-buscar'); i.value = 'capiata 1'; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await lec.quieta();
    assert.match(await textoDe(lec, '#ce-ficha h2'), /CAPIATÁ 1/);
    await lec.eval(`(() => { const s = document.getElementById('ce-ciudad'); s.value = 'LUQUE'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await lec.quieta();
    assert.deepEqual(await lec.eval(`[...new Set([...document.querySelectorAll('#ce-sucursales tbody tr td:nth-child(2)')].map((x) => x.textContent))]`), ['LUQUE']);
    assert.equal(await lec.eval(`fetch(document.querySelector('#ce-sucursales a').href).then((r) => r.text().then(() => r.status + r.headers.get('content-type')))`), '200text/csv; charset=utf-8');
  });
  await prueba(lec, 'solo lectura · exporta los datos para IA y abre la página', async () => {
    await lec.eval(`(() => { window.__bajado = null; const o = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) window.__bajado = this.download; else o.call(this); }; document.getElementById('ce-exp-formato').value = 'xlsx'; document.getElementById('ce-exportar').click(); })()`);
    await lec.quieta();
    assert.match(await lec.eval('window.__bajado'), /^fineza-resumen-.*\.xlsx$/);
    assert.match(await textoDe(lec, '#ce-exp-msg'), /Listo/);
    assert.equal(await lec.eval(`fetch(document.getElementById('ce-ver').href).then((r) => r.text()).then((t) => new DOMParser().parseFromString(t, 'text/html').querySelectorAll('table thead').length > 10)`), true);
  });
  await prueba(lec, 'solo lectura · período desde y hasta', async () => {
    await lec.eval(`(() => { document.getElementById('ce-buscar').value = ''; for (const [id, v] of [['ce-buscar', ''], ['ce-ciudad', '']]) { const x = document.getElementById(id); x.value = v; x.dispatchEvent(new Event('change', { bubbles: true })); } const s = document.getElementById('ce-mes'); s.value = 'rango'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await lec.quieta();
    assert.ok(await visible(lec, '#ce-desde'));
    assert.deepEqual(await lec.eval(`['empresa', 'analisis', 'sucursales', 'historico'].filter((x) => !document.querySelector('#ce-' + x + ' table caption'))`), []);
    assert.match(await textoDe(lec, '#ce-ranking'), /Ninguna tiene todos los datos/, 'sin año anterior lo explica');
    await lec.eval(`(() => { const s = document.getElementById('ce-tipo'); s.value = 'ventas'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await lec.quieta();
    assert.ok(await lec.eval(`!!document.querySelector('#ce-ranking table caption')`));
  });
  // ---------- Preguntas del Directorio: lo que contesta la API es lo que se ve en la pantalla ----------
  {
    // Casos para que haya de todo: una sin venta reciente, una que cae, una que crece, una chica, un informe y otro corte.
    const { getJSON, setJSON } = await import('../netlify/lib/store.mjs');
    const mesD = servidor.datos.mes, d = await getJSON(`sucursales/${mesD}`), ultimo = Number(d.filas.reduce((a, f) => (f.fecha > a ? f.fecha : a), '').slice(8));
    const [frena, cae, crece, chica] = servidor.datos.sucursales, dia = (f) => Number(f.fecha.slice(8));
    d.filas = d.filas.filter((f) => !(f.sucursal === frena && dia(f) > ultimo - 5)).map((f) => ({ ...f, monto: Math.round(f.monto * (f.sucursal === chica ? 0.1 : f.sucursal === cae && dia(f) > ultimo - 7 ? 0.3 : f.sucursal === crece && dia(f) > ultimo - 7 ? 2.5 : 1)) }));
    d.actualizado = new Date().toISOString();
    await setJSON(`sucursales/${mesD}`, d);
    await setJSON(`informes/${mesD}`, { mes: mesD, texto: '## Resumen\nTexto de prueba del informe.\n\n## Recomendaciones\nRevisar la zona.', publicado: new Date().toISOString(), por: 'Admin Prueba', basadoEn: d.actualizado });
    await lec.ir(`${servidor.url}/app.html#dashboard`);
    await lec.quieta();
    // Espera a que la pantalla muestre todo lo que contestó la API (los números se animan al aparecer).
    const igual = async (pregunta, hash, sel, ruta, esperado) => prueba(lec, `Directorio · ${pregunta}`, async () => {
      await irA(lec, hash);
      const datos = await lec.eval(`fetch('/api/consulta/${ruta}').then((r) => r.json()).then((r) => r.datos)`);
      assert.ok(datos, 'la API no contestó');
      const buscar = esperado(datos).map((x) => [x].flat().map((y) => String(y).replace(/\s+/g, ' ').toLowerCase()));
      assert.ok(buscar.length, 'nada para comparar');
      const fin = Date.now() + 6000;
      let faltan;
      do {
        const t = (await lec.eval(`(document.querySelector(${JSON.stringify(sel)})?.textContent || '')`)).replace(/\s+/g, ' ').toLowerCase();
        faltan = buscar.filter((x) => !x.some((y) => t.includes(y)));
        if (faltan.length) await new Promise((ok) => setTimeout(ok, 100));
      } while (faltan.length && Date.now() < fin);
      assert.deepEqual(faltan, [], 'la API dice esto y la pantalla no lo muestra');
    });
    const { fmtMillones, fmtPct } = await import('../public/js/calc.js');
    const enM = (dec) => (v) => (v / 1e6).toLocaleString('es-PY', { minimumFractionDigits: dec, maximumFractionDigits: dec }), M0 = enM(0), M1 = enM(1);
    const M = fmtMillones, P = (v) => [v, v - 0.005, v + 0.005].map((x) => fmtPct(x / 100)); // la API da dos decimales y la pantalla uno: el redondeo puede caer a cualquiera de los dos lados
    await igual('¿cuánto vendimos?', '#dashboard', '#dash', 'dashboard', ({ total: t, unidades }) => [P(t.avance_pct), P(t.proyeccion_pct), M(t.venta_mas_ingresos_fijos), M(t.proyeccion), ...unidades.flatMap((u) => [M(u.venta), P(u.proyeccion_pct)])]);
    await igual('¿cuánto hay que vender por día?', '#dashboard', '#dash', 'plan', (x) => (x.disponible ? [M(x.resumen.falta_para_la_meta), M1(x.resumen.venta_diaria_necesaria), ...x.dias.flatMap((d) => (d.vender ? [M1(d.vender), M1(d.acumulado)] : []))] : ['plan']));
    await igual('¿cómo cerró el mes anterior?', '#cierre', '#cierre-contenido', 'cierre', (x) => x.resultado_por_unidad.flatMap((u) => [M(u.resultado), P(u.cumplimiento_pct)]).concat(x.sucursales.las_que_mas_vendieron.map((s) => s.sucursal), M(x.sucursales.venta_minorista)));
    await igual('¿cuál fue el mejor mes?', '#anual', '#anual-contenido', 'anual', (x) => [M(x.acumulado.venta), M0(x.mejor_mes.venta), M(x.proyeccion_anual.monto), ...x.para_igualar_anio_anterior.flatMap((u) => [M0(u.venta), M0(u.venta_anio_anterior), M0(u.falta)])]);
    await igual('¿cuánto vende Minorista?', '#sucursales/resumen', '#suc-contenido', 'sucursales-resumen', (x) => [M(x.venta_minorista), M(x.mejor_dia.venta), M(x.avance_acumulado.proyeccion), P(x.avance_acumulado.proyeccion_pct), ...x.las_que_mas_venden.map((s) => s.sucursal)]);
    await igual('¿qué dice el Informe IA?', '#sucursales/informe', '#suc-contenido', 'informe', (x) => x.secciones.flatMap((s) => [s.titulo, s.texto]));
    await igual('¿cuál vende más?', '#sucursales/ranking', '#suc-contenido', 'ranking-portal', (x) => x.sucursales.flatMap((s) => [s.sucursal, M(s.venta), P(s.avance_pct), P(s.proyeccion_pct)]));
    await igual('¿cuáles cumplen y crecen?', '#sucursales/matriz', '#suc-contenido', 'matriz', (x) => x.cuadrantes.flatMap((k) => [k.titulo, ...k.sucursales.slice(0, 3).map((s) => s.sucursal)]));
    await igual('¿cómo va cada supervisor?', '#sucursales/supervisores', '#suc-contenido', 'supervisores', (x) => x.supervisores.flatMap((g) => [g.supervisor, M(g.venta), M(g.objetivo), P(g.proyeccion_pct)]));
    await igual('¿cuánto vende cada ciudad?', '#sucursales/zonas', '#suc-contenido', 'ciudades', (x) => x.ciudades.flatMap((g) => [g.ciudad, M(g.venta), M(g.objetivo), P(g.proyeccion_pct)]));
    await igual('mapa de calor', '#sucursales/calor', '#suc-contenido', 'calor', (x) => x.sucursales.map((s) => s.sucursal));
    await igual('¿cómo fue ayer contra la semana pasada?', '#sucursales/comparar', '#suc-contenido', 'comparar', (x) => (x.total.venta_contra ? [M(x.total.venta), M(x.total.venta_contra), ...x.sucursales.map((s) => s.sucursal)] : [M(x.total.venta)]));
    await igual('¿qué sucursales están en alerta?', '#sucursales/alertas', '#suc-contenido', 'alertas-portal', (x) => ['Sin venta en los últimos días', ...[...x.sin_venta_reciente, ...x.vienen_vendiendo_menos, ...x.vienen_creciendo, ...x.varios_dias_sin_venta.slice(0, 15)].map((s) => s.sucursal), ...x.vienen_vendiendo_menos.map((s) => P(Math.abs(s.variacion_de_participacion_pct)))]);
    await igual('el número de alertas del globito', '#sucursales/alertas', '#suc-subtabs [data-sub="alertas"]', 'alertas-portal', (x) => [`Alertas${x.total_alertas || ''}`]);
    await igual('¿cuáles venden menos de 50 millones?', '#sucursales/lupa', '#suc-contenido', 'lupa', (x) => [`${x.por_debajo} de ${x.sucursales_abiertas} sucursales`, M(x.venta_de_las_que_estan_por_debajo), P(x.parte_de_la_venta_minorista_pct), ...x.proyectan_por_debajo.map((s) => s.sucursal)]);
    await igual('¿cuántos tickets hay por área?', '#tickets', '#tk-contenido', 'tickets', (x) => x.departamentos.filter((a) => a.abiertos).map((a) => a.departamento));
    await prueba(lec, 'Directorio · la ficha de una sucursal', async () => {
      await irA(lec, '#sucursales/ranking');
      await lec.eval(`document.querySelector('#suc-contenido [data-suc="${cae}"]')?.click() ?? document.querySelector('#suc-contenido [data-suc]').click()`);
      await lec.quieta();
      const titulo = await textoDe(lec, '#suc-panel-titulo, #suc-panel h2');
      const f = await lec.eval(`fetch('/api/consulta/ficha?buscar=' + encodeURIComponent(${JSON.stringify(titulo)})).then((r) => r.json()).then((r) => r.datos)`);
      const cuerpo = (await lec.eval(`document.querySelector('#suc-panel-body').textContent`)).replace(/\s+/g, ' ');
      for (const x of [M(f.venta), P(f.proyeccion_pct), P(f.avance_pct)]) assert.ok([x].flat().some((y) => cuerpo.includes(y.replace(/\s+/g, ' '))), `${titulo}: falta ${x}`);
      await lec.tecla('Escape');
    });
  }
  await prueba(lec, 'solo lectura celular · Consulta ejecutiva sin desborde', async () => {
    await lec.tamano(375, 812, true);
    await irA(lec, '#consulta');
    await lec.quieta();
    assert.ok(await anchoSobra(lec) <= 1, 'la página se sale de ancho');
  });
  await prueba(lec, 'solo lectura celular · llega a Tickets desde el menú', async () => {
    await lec.tamano(375, 812, true);
    await irA(lec, '#tickets');
    assert.deepEqual(await barraInferior(lec), ['Inicio', 'Sucursales', 'Cierre', 'Anual', 'Más']);
    assert.ok(await anchoSobra(lec) <= 1, 'la página se sale de ancho');
  });
  await lec.cerrar();

  // ---------- Moderador de tickets: solo Tickets, solo su área ----------
  const mod = await chrome.nuevaPestana();
  await mod.tamano(1366, 900);
  await ingresar(mod, 'moderador');
  await mod.ir(`${servidor.url}/app.html`);
  await mod.quieta(); // que el portal termine de aplicar el rol
  await prueba(mod, 'moderador · entra directo a Tickets y solo ve esa pestaña', async () => {
    assert.equal(await mod.eval('location.hash'), '#tickets');
    assert.deepEqual(await mod.eval(`[...document.querySelectorAll('#tabs .tab')].filter((t) => !t.hidden).map((t) => t.dataset.view)`), ['tickets']);
    assert.match(await textoDe(mod, '#tk-sub'), /para Informática/);
    assert.match(await textoDe(mod, '#tk-lista'), /PC de caja no prende/);
    assert.equal(await visible(mod, '#tk-config-btn'), false, 'no debería poder configurar las áreas');
    assert.equal(await visible(mod, '#tk-marcas-btn'), false, 'las marcas de heladeras son solo del administrador');
  });
  await prueba(mod, 'moderador · no entra a las ventas', async () => {
    await irA(mod, '#dashboard');
    assert.equal(await mod.eval('location.hash'), '#tickets');
    assert.equal(await mod.eval(`fetch('/api/dashboard').then((r) => r.status)`), 403);
    mod.errores.length = 0; // el 403 esperado
  });
  await prueba(mod, 'moderador celular · sin barra inferior, con menú', async () => {
    await mod.tamano(375, 812, true);
    await mod.ir(`${servidor.url}/app.html#tickets`);
    await mod.quieta();
    assert.equal(await visible(mod, '.nav-inferior'), false);
    assert.ok(await visible(mod, '#menu-btn'), 'sin el botón de menú no puede salir');
    assert.ok(await anchoSobra(mod) <= 1, 'la página se sale de ancho');
  });
  await mod.cerrar();
} finally {
  await chrome.cerrar();
  await servidor.cerrar();
}

if (fallas.length) {
  console.error(`pantallas: ${fallas.length} de ${pruebas} pruebas fallaron\n  - ${fallas.join('\n  - ')}`);
  process.exit(1);
}
console.log(`pantallas: las ${pruebas} pruebas pasaron`);
process.exit(0);
