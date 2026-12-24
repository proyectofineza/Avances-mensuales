// Una vez por día borra del registro de la Consulta ejecutiva lo que tiene más de 90 días, y las vinculaciones que ya no sirven.
import { limpiarRegistro } from '../lib/registro.mjs';
import { limpiarAuditoria } from '../lib/auditoria.mjs';
import { limpiarVinculos } from '../lib/vinculos.mjs';

export default async () => { await limpiarRegistro(); await limpiarVinculos(); await limpiarAuditoria(); };

export const config = { schedule: '0 6 * * *' };
