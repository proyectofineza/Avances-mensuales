// Una vez por día borra del registro de la Consulta ejecutiva lo que tiene más de 90 días.
import { limpiarRegistro } from '../lib/registro.mjs';

export default async () => { await limpiarRegistro(); };

export const config = { schedule: '0 6 * * *' };
