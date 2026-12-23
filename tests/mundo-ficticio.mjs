// Empresa inventada, con la fecha detenida en el 23/12/2026, para las pruebas de las consultas de pantallas y los
// ejemplos del OpenAPI. Nombres y montos ficticios. Los Blobs quedan en memoria: nunca toca datos reales.
import { register } from 'node:module';
register(new URL('./pantallas/hooks.mjs', import.meta.url));
process.env.SESSION_SECRET = 'prueba-'.repeat(8);

export const AHORA = Date.parse('2026-12-23T15:00:00Z');
const Real = Date;
globalThis.Date = class extends Real { constructor(...a) { super(...(a.length ? a : [AHORA])); } static now() { return AHORA; } };

const imp = (p) => import(new URL(`../${p}`, import.meta.url).href);
const { normalizarReporte, IDS, PESOS_MINORISTA, DIAS_SEMANA } = await imp('public/js/calc.js');
const { getJSON, setJSON } = await imp('netlify/lib/store.mjs');

export const HOY = '2026-12-23', MES = '2026-12', PREVIO = '2026-11', CORTE = '2026-12-22';
const dias = (m) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate();
const mas = (m, n) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + n, 1)).toISOString().slice(0, 7);
const f2 = (m, d) => `${m}-${String(d).padStart(2, '0')}`;
const wd = (f) => new Date(`${f}T12:00:00Z`).getUTCDay();
const PESO = Object.fromEntries(DIAS_SEMANA.map((d) => [d.wd, PESOS_MINORISTA[d.k]]));

// Escribe todo el mundo con n sucursales (150 para medir tamaños y tiempos) y devuelve lo que hace falta para comparar.
export async function sembrar(n = 40) {
  let semilla = 7;
  const azar = () => { semilla = (semilla * 16807) % 2147483647; return semilla / 2147483647; };
  const nombres = Array.from({ length: n }, (_, i) => `SUCURSAL ${i + 1}`);
  const base = Object.fromEntries(nombres.map((x, i) => [x, Math.round((i >= n - 6 ? 25 + azar() * 20 : 60 + azar() * 300) * 1e6)]));
  // Casos especiales: 1 cerrada, 2 sin venta reciente, 3 cae, 4 crece, 5 con días sin venta, 6 apertura del mes, 7 sin objetivo.
  const [CERRADA, FRENADA, CAE, CRECE, SALTEA, NUEVA, SIN_OBJETIVO] = nombres;
  const historia = {};
  for (let i = 36; i >= 3; i--) { const m = mas(MES, -i); historia[m] = { CENTRAL: 900e6 }; for (const x of nombres) if (x !== NUEVA) historia[m][x] = Math.round(base[x] * (0.85 + azar() * 0.3)); }
  const diarios = {};
  for (const m of ['2026-10', PREVIO, MES]) {
    const total = Array.from({ length: dias(m) }, (_, d) => PESO[wd(f2(m, d + 1))]).reduce((a, b) => a + b, 0);
    const hasta = m === MES ? 23 : dias(m), filas = [];
    for (const x of [...nombres, 'CENTRAL']) {
      if ((x === CERRADA && m === MES) || (x === NUEVA && m !== MES)) continue;
      const ritmo = 0.75 + azar() * 0.5;
      for (let d = 1; d <= hasta; d++) {
        const f = f2(m, d);
        let k = ritmo * (0.8 + azar() * 0.4);
        if (m === MES && x === FRENADA && d > 18) continue;
        if (m === MES && x === CAE && d > 8) k *= 0.4;
        if (m === MES && x === CRECE && d > 8) k *= 2.2;
        if (x === SALTEA && d % 3 === 0) continue;
        if (x === NUEVA && d < 8) continue;
        if (m === MES && d === 23) k *= 0.05; // último día a medio cargar
        filas.push({ sucursal: x, fecha: f, monto: Math.round((base[x] || 5e8) * k * PESO[wd(f)] / total) });
      }
    }
    diarios[m] = { mes: m, filas, actualizado: `${m === MES ? HOY : f2(m, dias(m))}T12:00:00.000Z`, por: 'Persona Privada' };
  }
  const objetivos = nombres.filter((x) => x !== SIN_OBJETIVO).map((sucursal) => ({ sucursal, objetivo: base[sucursal] }));
  const maestro = nombres.map((sucursal, i) => ({ sucursal, zona: i === n - 1 ? '' : `CIUDAD ${'ABCDE'[i % 5]}`, encargado: 'Encargada Privada', supervisor: i === n - 1 ? '' : `Supervisor ${i % 4 + 1}` }));

  const obj = { may: 9000e6, min: 6000e6, fgl: 3000e6, fbt: 1500e6 };
  const extra = { especiales: [{ fecha: '2026-12-24', factor: 1.8, motivo: 'Motivo Privado' }, { fecha: '2026-12-25', factor: 0 }], feriados: ['2026-12-08', '2026-12-25'] };
  const rep = (corte, f, x = {}) => ({ ...normalizarReporte({ corte, obj, real: Object.fromEntries(IDS.map((k, i) => [k, Math.round(obj[k] * f * (0.94 + i * 0.03))])), fijos: [{ nombre: 'Alquiler', monto: 100e6 }, { nombre: 'Servicios', monto: 50e6 }], ...x }), publicadoEn: `${corte}T21:00:00.000Z`, por: 'Persona Privada' });
  const history = [3, 6, 8, 10, 12, 15, 17, 19, 22].map((d) => rep(f2(MES, d), d / 31 * 0.97, { ...extra, ...(d > 10 ? { corteMin: f2(MES, d - 1) } : {}) }));
  const published = history.at(-1);
  const hPrevio = [10, 20, 30].map((d) => rep(f2(PREVIO, d), d / 30 * 1.02));
  const hOctubre = [rep('2026-10-20', 0.6)]; // mes que nunca se cerró
  const planilla = {};
  for (let i = 35; i >= 2; i--) if (mas(MES, -i) !== '2026-10') planilla[mas(MES, -i)] = Object.fromEntries(IDS.map((k) => [k, Math.round(obj[k] * (0.8 + azar() * 0.3))]));

  const guardar = {
    'sucursales/index': ['2026-10', PREVIO, MES], 'suc-historia': historia, 'sucursales-maestro': { filas: maestro }, 'sucursales-cerradas': { filas: [{ sucursal: CERRADA, fecha: '2026-11-30', por: 'Persona Privada' }] },
    'historia-mensual': planilla, published, [`history/${MES}`]: history, [`history/${PREVIO}`]: hPrevio, 'history/2026-10': hOctubre, [`cierre/${PREVIO}`]: hPrevio.at(-1), draft: { ...published, real: { may: 1, min: 1, fgl: 1, fbt: 1 } },
    'metas-anuales': { 2026: { crecimiento: 0.08, por: 'Persona Privada' } }, 'consulta-reglas': { fgl: { desde: '07:00', hasta: '17:00' }, cierres: [{ fecha: '2026-12-08', unidades: ['fgl'], motivo: 'Motivo Privado' }] },
    [`informes/${MES}`]: { mes: MES, texto: 'Informe de ejemplo.\n\n## Resumen\nTexto **ficticio** del informe.\n\n## Recomendaciones\n- Una recomendación ficticia.', publicado: '2026-12-20T12:00:00.000Z', por: 'Persona Privada', basadoEn: '2026-12-20T10:00:00.000Z' },
    [`informes/${PREVIO}`]: { mes: PREVIO, texto: '## Resumen\nCierre ficticio.', publicado: '2026-12-01T12:00:00.000Z', por: 'Persona Privada', basadoEn: diarios[PREVIO].actualizado },
    clima: { actualizado: '2026-12-23T13:00:00.000Z', fuente: 'MET Norway', dias: Array.from({ length: 7 }, (_, i) => ({ fecha: f2(MES, 23 + i), tmax: 33, tmin: 22, lluvia: i === 2 ? 14 : 0, simbolo: 'fair_day' })) },
    'clima-historial': { dias: Object.fromEntries(Array.from({ length: 22 }, (_, i) => [f2(MES, i + 1), { tmax: 32, tmin: 21, lluvia: i % 9 ? 0 : 8, simbolo: 'fair_day', hechoEn: '2026-12-01T00:00:00.000Z' }])) },
  };
  for (const [m, d] of Object.entries(diarios)) { guardar[`sucursales/${m}`] = d; guardar[`sucursales-objetivos/${m}`] = { mes: m, filas: objetivos }; }
  const T = (sucursal, area, estado, prioridad, hace, x = {}) => ({ id: 'x', sucursal, area, estado, prioridad, titulo: 'Título Privado', descripcion: 'Texto Privado', reporta: 'Persona Privada', contacto: '0981000000', creado: new Date(AHORA - hace * 36e5).toISOString(), historial: [], ...x });
  const cerrado = new Date(AHORA - 5 * 36e5).toISOString();
  guardar['tickets/SUCURSAL%202'] = { tickets: [T('SUCURSAL 2', 'informatica', 'abierto', 'urgente', 200), T('SUCURSAL 2', 'informatica', 'resuelto', 'media', 29, { cerrado }), T('SUCURSAL 2', 'rrhh', 'en_curso', 'media', 3, { asignado: 'Persona Privada' })] };
  guardar['tickets/SUCURSAL%203'] = { tickets: [T('SUCURSAL 3', 'informatica', 'en_espera', 'baja', 2), T('SUCURSAL 3', 'informatica', 'cancelado', 'baja', 50, { cerrado })] };
  for (const [k, v] of Object.entries(guardar)) await setJSON(k, v);
  return { nombres, CERRADA, FRENADA, CAE, CRECE, SALTEA, NUEVA, SIN_OBJETIVO, historia, diarios, objetivos, maestro, published, history, guardar };
}

// Pide a la API de verdad (con todas sus validaciones) como un usuario de solo lectura.
export async function abrirApi() {
  const { cookieDe } = await imp('tests/sesion.mjs');
  await setJSON('users', [{ ci: '400', nombre: 'Lectura', rol: 'lectura', activo: true, pinHash: 'x', pinSalt: 'x' }, { ci: '100', nombre: 'Admin', rol: 'admin', activo: true, pinHash: 'x', pinSalt: 'x' }]);
  const fn = {};
  const pedir = async (funcion, ruta, { ci = '400', headers = {}, params = {} } = {}) => {
    fn[funcion] ||= (await imp(`netlify/functions/${funcion}.mjs`)).default;
    const r = await fn[funcion](new Request(`http://localhost${ruta}`, { headers: ci ? { cookie: cookieDe(ci), ...headers } : headers }), { params });
    const texto = await r.text();
    let data = null; try { data = JSON.parse(texto); } catch { /* csv */ }
    return { status: r.status, texto, data, headers: r.headers };
  };
  return { pedir, consultar: (p, o) => pedir('consulta', `/api/consulta/${p}`, { ...o, params: { recurso: p.split('?')[0] } }) };
}
export { imp, getJSON, setJSON };
