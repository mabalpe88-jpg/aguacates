import { isValidIso } from '../domain/dates.js';
import { PAYMENT_METHODS } from '../domain/status.js';
import { SCHEMA_VERSION, AppError } from './types.js';
export const BACKUP_APP = 'aguacates';
export const BACKUP_FORMAT = 1;
export const backupCounts = (b) => ({
    campaigns: b.campaigns.length, customers: b.customers.length, orders: b.orders.length,
    deliveries: b.deliveries.length, payments: b.payments.length,
});
/** Copia completa de todos los datos. */
export function exportBackup(repo) {
    const d = repo.snapshot();
    const sorted = (rows) => [...rows].sort((a, b) => a.id - b.id);
    return {
        app: BACKUP_APP,
        format: BACKUP_FORMAT,
        schemaVersion: SCHEMA_VERSION,
        exportedAt: new Date().toISOString(),
        campaigns: sorted(d.campaigns),
        customers: sorted(d.customers),
        orders: sorted(d.orders),
        deliveries: sorted(d.deliveries),
        payments: sorted(d.payments),
    };
}
export const exportBackupJson = (repo) => JSON.stringify(exportBackup(repo), null, 2);
const bad = (msg) => new AppError('BACKUP_INVALID', `Copia de seguridad no válida: ${msg}`);
const isInt = (v, min = 0) => typeof v === 'number' && Number.isInteger(v) && v >= min;
const isStr = (v) => typeof v === 'string';
const isStrOrNull = (v) => v === null || v === undefined || typeof v === 'string';
/** Valida el texto de una copia ANTES de tocar nada. Devuelve la copia ya normalizada. */
export function parseBackup(text) {
    let raw;
    try {
        raw = JSON.parse(text.replace(/^\uFEFF/, ''));
    }
    catch {
        throw bad('el archivo no es un JSON legible.');
    }
    if (!raw || raw.app !== BACKUP_APP)
        throw bad('no es una copia de Aguacates.');
    if (!isInt(raw.format, 1) || raw.format > BACKUP_FORMAT)
        throw bad('versión de copia desconocida; actualiza la app.');
    for (const k of ['campaigns', 'customers', 'orders', 'deliveries', 'payments']) {
        if (!Array.isArray(raw[k]))
            throw bad(`falta la sección «${k}».`);
    }
    const b = raw;
    const ids = (rows, name) => {
        const s = new Set();
        for (const r of rows) {
            if (!r || !isInt(r.id, 1))
                throw bad(`identificador incorrecto en «${name}».`);
            if (s.has(r.id))
                throw bad(`identificador repetido en «${name}».`);
            s.add(r.id);
        }
        return s;
    };
    const campaignIds = ids(b.campaigns, 'campañas');
    const customerIds = ids(b.customers, 'clientes');
    const orderIds = ids(b.orders, 'pedidos');
    ids(b.deliveries, 'entregas');
    ids(b.payments, 'pagos');
    const names = new Set();
    for (const c of b.campaigns) {
        if (!isStr(c.name) || !c.name.trim())
            throw bad('campaña sin nombre.');
        const key = c.name.trim().toLowerCase();
        if (names.has(key))
            throw bad(`campaña repetida: ${c.name}.`);
        names.add(key);
        if (c.is_active !== 0 && c.is_active !== 1)
            throw bad('estado de campaña incorrecto.');
        if (!isStr(c.created_at))
            throw bad('campaña sin fecha de creación.');
    }
    for (const c of b.customers) {
        if (!isStr(c.first_name) || !c.first_name.trim())
            throw bad('cliente sin nombre.');
        if (!isStr(c.last_name ?? '') || !isStrOrNull(c.phone) || !isStrOrNull(c.notes))
            throw bad('datos de cliente incorrectos.');
    }
    for (const o of b.orders) {
        if (!customerIds.has(o.customer_id))
            throw bad(`el pedido ${o.id} apunta a un cliente que no existe.`);
        if (!campaignIds.has(o.campaign_id))
            throw bad(`el pedido ${o.id} apunta a una campaña que no existe.`);
        if (!isStr(o.order_date) || !isValidIso(o.order_date))
            throw bad(`fecha incorrecta en el pedido ${o.id}.`);
        if (!isInt(o.kg_ordered_g, 1) || !isInt(o.price_cents_per_kg) || !isInt(o.total_cents))
            throw bad(`cantidades incorrectas en el pedido ${o.id}.`);
        if (!isStrOrNull(o.notes))
            throw bad(`observaciones incorrectas en el pedido ${o.id}.`);
    }
    for (const d of b.deliveries) {
        if (!orderIds.has(d.order_id))
            throw bad(`la entrega ${d.id} apunta a un pedido que no existe.`);
        if (!isStr(d.delivered_at) || !isValidIso(d.delivered_at) || !isInt(d.kg_g, 1))
            throw bad(`datos incorrectos en la entrega ${d.id}.`);
    }
    for (const p of b.payments) {
        if (!orderIds.has(p.order_id))
            throw bad(`el pago ${p.id} apunta a un pedido que no existe.`);
        if (!isStr(p.paid_at) || !isValidIso(p.paid_at) || !isInt(p.amount_cents, 1))
            throw bad(`datos incorrectos en el pago ${p.id}.`);
        if (!PAYMENT_METHODS.includes(p.method))
            throw bad(`método de pago incorrecto en el pago ${p.id}.`);
    }
    // Normalización de campos opcionales
    const now = new Date().toISOString();
    b.customers = b.customers.map((c) => ({
        ...c, first_name: c.first_name.trim(), last_name: c.last_name ?? '', phone: c.phone ?? null, notes: c.notes ?? null,
        updated_at: c.updated_at ?? c.created_at,
    }));
    b.campaigns = b.campaigns.map((c) => ({ ...c, name: c.name.trim() }));
    b.orders = b.orders.map((o) => ({ ...o, notes: o.notes ?? null, updated_at: o.updated_at ?? o.created_at }));
    b.deliveries = b.deliveries.map((d) => ({ ...d, created_at: d.created_at ?? now }));
    b.payments = b.payments.map((p) => ({ ...p, created_at: p.created_at ?? now }));
    return b;
}
/** Sustituye TODOS los datos actuales por los de la copia. Llamar a la confirmación ANTES. */
export async function restoreBackup(repo, backup) {
    await repo.replaceAll({
        campaigns: backup.campaigns, customers: backup.customers, orders: backup.orders,
        deliveries: backup.deliveries, payments: backup.payments,
    });
}
