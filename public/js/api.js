// Cliente de /api/*. Lanza Error con .status y el mensaje del servidor.
export async function api(method, path, body) {
  const res = await fetch(`/api/${path}`, {
    method,
    credentials: 'same-origin',
    headers: body !== undefined ? { 'content-type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  });
  let data = null;
  try { data = await res.json(); } catch { /* sin cuerpo */ }
  if (!res.ok) {
    const err = new Error(data?.error || 'No se pudo conectar con el servidor.');
    err.status = res.status;
    throw err;
  }
  return data;
}

export const login = (ci, pin) => api('POST', 'login', { ci, pin });
export const logout = () => api('POST', 'logout');
export const solicitarAcceso = (datos) => api('POST', 'solicitud', datos);
export const me = () => api('GET', 'me');
export const getDashboard = () => api('GET', 'dashboard');
export const getDraft = () => api('GET', 'draft');
export const saveDraft = (draft) => api('PUT', 'draft', draft);
export const publish = (avisarTeams) => api('POST', 'publish', { avisarTeams });
export const getObjetivos = (mes) => api('GET', `objetivos${mes ? `?mes=${encodeURIComponent(mes)}` : ''}`);
export const guardarPlanillaObjetivos = (registros) => api('POST', 'objetivos', { tipo: 'planilla', registros });
export const guardarSugerido = (mes, valores) => api('POST', 'objetivos', { tipo: 'sugerido', mes, valores });
export const confirmarSugerido = (mes) => api('POST', 'objetivos', { tipo: 'confirmar', mes });
export const getAnual = () => api('GET', 'anual');
export const guardarMetaAnual = (anio, crecimiento) => api('POST', 'anual', { anio, crecimiento });
export const getCierre = (mes) => api('GET', `cierre${mes ? `?mes=${encodeURIComponent(mes)}` : ''}`);
// Consulta ejecutiva (solo lectura) y, para el administrador, sus claves de acceso y reglas operativas.
export const rutaConsulta = (recurso, params = {}) => {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null)).toString();
  return `consulta/${recurso}${q ? `?${q}` : ''}`;
};
export const getConsulta = (recurso, params) => api('GET', rutaConsulta(recurso, params));
export const getRegistroConsulta = () => api('GET', 'consulta/registro');
// Baja la exportación completa: { nombre, blob }. Va por fetch para poder avisar si algo falla.
export async function exportarConsulta(params) {
  const res = await fetch(`/api/${rutaConsulta('exportar', params)}`, { credentials: 'same-origin', cache: 'no-store' });
  if (!res.ok) throw Object.assign(new Error((await res.json().catch(() => null))?.error || 'No se pudo exportar. Probá de nuevo.'), { status: res.status });
  return { nombre: /filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '')?.[1] || `fineza-datos.${params.formato}`, blob: await res.blob() };
}
export const guardarReglas = (reglas) => api('PUT', 'consulta/reglas', reglas);
export const getClaves = () => api('GET', 'consulta-claves');
export const accionClave = (datos) => api('POST', 'consulta-claves', datos);
export const getClima = (mes) => api('GET', `clima${mes ? `?mes=${encodeURIComponent(mes)}` : ''}`);
export const getSucursales = (mes) => api('GET', `sucursales${mes ? `?mes=${encodeURIComponent(mes)}` : ''}`);
export const saveSucursales = (filas, avisarTeams = false, comercial = null) => api('POST', 'sucursales', { filas, avisarTeams, ...(comercial || {}) });
export const getInforme = (mes) => api('GET', `informe?mes=${encodeURIComponent(mes)}`);
export const publicarInforme = (mes, texto) => api('POST', 'informe', { mes, texto });
export const borrarInforme = (mes) => api('DELETE', `informe?mes=${encodeURIComponent(mes)}`);
export const getSucursalesConfig = (mes) => api('GET', `sucursales-config?mes=${encodeURIComponent(mes)}`);
export const saveMaestro = (filas) => api('POST', 'sucursales-config', { tipo: 'maestro', filas });
export const asignarSupervisor = (sucursal, supervisor) => api('POST', 'sucursales-config', { tipo: 'supervisor', sucursal, supervisor });
export const asignarSupervisores = (filas) => api('POST', 'sucursales-config', { tipo: 'supervisores', filas });
export const getMensualSucursales = () => api('GET', 'sucursales?mensual=1');
export const saveObjetivosSucursal = (mes, filas) => api('POST', 'sucursales-config', { tipo: 'objetivos', mes, filas });
export const marcarCerrada = (sucursal, fecha) => api('POST', 'sucursales-config', { tipo: 'cerrada', sucursal, fecha });
export const saveHorarioComercial = (general, sucursales) => api('POST', 'sucursales-config', { tipo: 'horario', general, sucursales });
export const deleteSucursalesMes = (mes) => api('DELETE', `sucursales?mes=${encodeURIComponent(mes)}`);
export const getAccesosSucursal = () => api('GET', 'suc-admin');
export const accionAccesoSucursal = (datos) => api('POST', 'suc-admin', datos);
export const getTeams =() => api('GET', 'teams');
export const testTeams = () => api('POST', 'teams');
export const testAvisoDiario = () => api('POST', 'teams', { tipo: 'plan' });
export const setAvisoDiario = (activo) => api('PUT', 'teams', { avisoDiario: activo });
export const testResumenSemanal = () => api('POST', 'teams', { tipo: 'semanal' });
export const setResumenSemanal = (activo) => api('PUT', 'teams', { resumenSemanal: activo });
export const getTickets = () => api('GET', 'tickets/lista');
export const gestionarTicket = (datos) => api('POST', 'tickets/gestionar', datos);
export const getConfigTickets = () => api('GET', 'tickets/config');
export const saveConfigTickets = (config) => api('PUT', 'tickets/config', config);
export const saveMarcasTickets = (marcas) => api('PUT', 'tickets/marcas', { marcas });
export const getUsers = () => api('GET', 'users');
export const createUser = (user) => api('POST', 'users', user);
export const updateUser = (ci, changes) => api('PATCH', `users/${encodeURIComponent(ci)}`, changes);
export const eliminarUsuario = (ci) => api('DELETE', `users/${encodeURIComponent(ci)}`);
export const rechazarSolicitud = eliminarUsuario;
