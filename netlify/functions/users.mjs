import { handler, json, readBody, requireUser, HttpError, hashPin, createSessionCookie } from '../lib/auth.mjs';
import { getUsers, saveUsers, publicUser, getActividades, deleteKey } from '../lib/store.mjs';
import { leerConfig } from '../lib/tickets.mjs';

const ROL_TEXTO = { admin: 'Administrador', comercial: 'Comercial', moderador: 'Moderador de tickets', lectura: 'Solo lectura' };

export default handler(async (req, context) => {
  const me = await requireUser(req, ['admin']);
  const users = await getUsers();

  if (req.method === 'GET') {
    const actividad = await getActividades(users.map((u) => u.ci));
    return json(users.map((u) => ({
      ...publicUser(u),
      ultimoIngreso: actividad[u.ci]?.ultimoIngreso || null,
      ultimaActividad: actividad[u.ci]?.ultimaActividad || null,
      ingresos: actividad[u.ci]?.ingresos || 0,
    })));
  }

  if (req.method === 'POST') {
    const body = await readBody(req);
    const ci = String(body.ci || '').replace(/\D/g, '');
    const nombre = String(body.nombre || '').trim();
    const pin = String(body.pin || '');
    const rol = ['admin', 'moderador', 'lectura'].includes(body.rol) ? body.rol : 'comercial';
    if (ci.length < 5) throw new HttpError(400, 'La cédula debe tener al menos 5 dígitos.');
    const existente = users.find((u) => u.ci === ci);
    if (existente?.pendiente) throw new HttpError(400, 'Hay una solicitud pendiente con esa cédula: aprobala en Solicitudes pendientes.');
    if (existente) throw new HttpError(400, 'Ya existe un usuario con esa cédula.');
    if (!nombre) throw new HttpError(400, 'Indicá el nombre y apellido.');
    if (!/^\d{4,6}$/.test(pin)) throw new HttpError(400, 'El PIN debe tener de 4 a 6 dígitos.');
    const { hash, salt } = await hashPin(pin);
    const user = {
      ci, nombre, rol, activo: true, pinHash: hash, pinSalt: salt,
      creado: new Date().toISOString(), intentosFallidos: 0, bloqueadoHasta: null,
    };
    users.push(user);
    await saveUsers(users);
    const falta = rol === 'moderador' ? ' Ahora tocá Rol en su fila para elegir las áreas que atiende.' : '';
    return json({ user: publicUser(user), mensaje: `${nombre} fue dado de alta como ${ROL_TEXTO[rol]}.${falta}` }, 201);
  }

  const ciRuta = () => String(context?.params?.ci || new URL(req.url).pathname.split('/').pop() || '').replace(/\D/g, '');

  // Eliminar un usuario o rechazar una solicitud pendiente.
  if (req.method === 'DELETE') {
    const ci = ciRuta();
    const user = users.find((u) => u.ci === ci);
    if (!user) throw new HttpError(404, 'Usuario no encontrado.');
    if (user.ci === me.ci) throw new HttpError(400, 'No podés eliminar tu propio usuario.');
    if (user.rol === 'admin' && user.activo && !users.some((u) => u.rol === 'admin' && u.activo && u.ci !== user.ci)) {
      throw new HttpError(400, 'Tiene que quedar al menos un administrador activo.');
    }
    await saveUsers(users.filter((u) => u.ci !== ci));
    await deleteKey(`actividad/${ci}`);
    return json({ mensaje: user.pendiente ? `Se rechazó la solicitud de ${user.nombre}.` : `${user.nombre} fue eliminado.` });
  }

  if (req.method === 'PATCH') {
    const ci = ciRuta();
    const user = users.find((u) => u.ci === ci);
    if (!user) throw new HttpError(404, 'Usuario no encontrado.');
    const body = await readBody(req);
    let mensaje = '';

    if (body.aprobar === true) {
      if (!user.pendiente) throw new HttpError(400, 'Ese usuario no tiene una solicitud pendiente.');
      user.pendiente = false;
      user.activo = true;
      user.aprobadoPor = me.nombre;
      user.aprobadoEn = new Date().toISOString();
      mensaje = `${user.nombre} ya puede ingresar como Comercial.`;
    } else if (user.pendiente) {
      throw new HttpError(400, 'Primero aprobá o rechazá la solicitud.');
    } else if (typeof body.activo === 'boolean') {
      if (!body.activo) {
        if (user.ci === me.ci) throw new HttpError(400, 'No podés desactivar tu propio usuario.');
        const adminsActivos = users.filter((u) => u.rol === 'admin' && u.activo && u.ci !== user.ci);
        if (user.rol === 'admin' && adminsActivos.length === 0) {
          throw new HttpError(400, 'Tiene que quedar al menos un administrador activo.');
        }
      }
      user.activo = body.activo;
      mensaje = `${user.nombre} fue ${body.activo ? 'activado' : 'desactivado'}.`;
    } else if (body.pin !== undefined) {
      const pin = String(body.pin);
      if (!/^\d{4,6}$/.test(pin)) throw new HttpError(400, 'El PIN debe tener de 4 a 6 dígitos.');
      const { hash, salt } = await hashPin(pin);
      user.pinHash = hash;
      user.pinSalt = salt;
      user.intentosFallidos = 0;
      user.bloqueadoHasta = null;
      mensaje = `Se restableció el PIN de ${user.nombre}.`;
    } else if (typeof body.supervisor === 'string') {
      // Supervisor de sucursales (el nombre como figura en el listado de sucursales): ve primero las suyas.
      const sup = body.supervisor.trim().replace(/\s+/g, ' ').slice(0, 60);
      if (sup) user.supervisor = sup; else delete user.supervisor;
      mensaje = sup ? `${user.nombre} quedó como supervisor de las sucursales de ${sup}.` : `${user.nombre} ya no está marcado como supervisor.`;
    } else if (body.rol !== undefined) {
      // Rol: comercial (ve las ventas), administrador, solo lectura (ve todos los tableros y todos los tickets,
      // sin cambiar nada), o moderador de tickets con las áreas que atiende
      // ('*' = todas, como un gerente). El moderador no ve las ventas.
      if (!ROL_TEXTO[body.rol]) throw new HttpError(400, 'Rol desconocido.');
      if (user.ci === me.ci && body.rol !== user.rol) throw new HttpError(400, 'No podés cambiar tu propio rol.');
      if (user.rol === 'admin' && body.rol !== 'admin' && user.activo && !users.some((u) => u.rol === 'admin' && u.activo && u.ci !== user.ci)) {
        throw new HttpError(400, 'Tiene que quedar al menos un administrador activo.');
      }
      let final = [];
      if (body.rol === 'moderador') {
        const config = await leerConfig();
        const validas = new Set(['*', ...config.areas.map((a) => a.id)]);
        const areas = [...new Set((Array.isArray(body.areas) ? body.areas : []).map(String).filter((a) => validas.has(a)))];
        final = areas.includes('*') ? ['*'] : areas;
        if (!final.length) throw new HttpError(400, 'Marcá al menos un área que atienda.');
        const nombres = final.includes('*') ? 'todas las áreas' : final.map((id) => config.areas.find((a) => a.id === id)?.nombre || id).join(', ');
        mensaje = `${user.nombre} es moderador de tickets de ${nombres}.`;
      } else {
        mensaje = body.rol === 'lectura'
          ? `${user.nombre} ahora tiene acceso de solo lectura: ve todos los tableros y todos los tickets.`
          : `${user.nombre} ahora es ${ROL_TEXTO[body.rol]}.`;
      }
      user.rol = body.rol;
      if (final.length) user.areas = final; else delete user.areas;
    } else {
      throw new HttpError(400, 'Solicitud inválida.');
    }

    await saveUsers(users);
    // Quien cambia su propio PIN sigue adentro en este equipo; las otras sesiones se cierran.
    const cookie = body.pin !== undefined && user.ci === me.ci ? { 'set-cookie': createSessionCookie(user) } : {};
    return json({ user: publicUser(user), mensaje }, 200, cookie);
  }

  throw new HttpError(405, 'Método no permitido.');
});

export const config = { path: ['/api/users', '/api/users/:ci'] };
