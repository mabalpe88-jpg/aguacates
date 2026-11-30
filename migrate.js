import { SCHEMA_VERSION, AppError } from './types.js';
/**
 * Migraciones de los datos guardados. Reglas:
 *  - La clave es la versión de ORIGEN: MIGRATIONS[1] convierte de la versión 1 a la 2.
 *  - NUNCA modificar una migración ya publicada; añadir una nueva y subir SCHEMA_VERSION.
 *  - Al abrir la app, los datos antiguos se convierten solos y no se pierde nada.
 */
export const MIGRATIONS = {};
export function emptyData() {
    return {
        schemaVersion: SCHEMA_VERSION,
        campaigns: [], customers: [], orders: [], deliveries: [], payments: [],
        seq: { campaign: 0, customer: 0, order: 0, delivery: 0, payment: 0 },
    };
}
const maxId = (rows) => rows.reduce((m, r) => Math.max(m, r.id), 0);
/** Recalcula los contadores para que nunca sean menores que el mayor id existente. */
export function fixSeq(d) {
    const s = d.seq ?? {};
    return {
        campaign: Math.max(s.campaign ?? 0, maxId(d.campaigns)),
        customer: Math.max(s.customer ?? 0, maxId(d.customers)),
        order: Math.max(s.order ?? 0, maxId(d.orders)),
        delivery: Math.max(s.delivery ?? 0, maxId(d.deliveries)),
        payment: Math.max(s.payment ?? 0, maxId(d.payments)),
    };
}
export function migrateData(raw, steps = MIGRATIONS, target = SCHEMA_VERSION) {
    if (!raw || typeof raw !== 'object')
        throw new AppError('BLOCKED', 'Los datos guardados en este navegador no se pueden leer.');
    const d = structuredClone(raw);
    let v = Number.isInteger(d.schemaVersion) ? d.schemaVersion : 1;
    if (v > target) {
        throw new AppError('BLOCKED', 'Los datos guardados pertenecen a una versión más nueva de la app. Actualiza la página.');
    }
    while (v < target) {
        const step = steps[v];
        if (!step)
            throw new AppError('BLOCKED', `No hay migración de la versión ${v} a la ${v + 1}.`);
        step(d);
        v += 1;
    }
    d.schemaVersion = target;
    for (const k of ['campaigns', 'customers', 'orders', 'deliveries', 'payments'])
        if (!Array.isArray(d[k]))
            d[k] = [];
    d.seq = fixSeq(d);
    return d;
}
