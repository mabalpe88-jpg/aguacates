import { defaultCampaignName, isValidIso, nextCampaignName } from '../domain/dates.js';
import { calcTotalCents } from '../domain/money.js';
import { PAYMENT_METHODS, deliveryStatus, paymentStatus } from '../domain/status.js';
import { fullName, normalizePhone, normalizeText } from '../domain/text.js';
import { emptyData, fixSeq, migrateData } from './migrate.js';
import { AppError } from './types.js';
const nowIso = () => new Date().toISOString();
const sum = (xs, f) => xs.reduce((a, x) => a + f(x), 0);
/* ======================= Vistas calculadas ======================= */
/** Calcula, para cada pedido, lo entregado/cobrado y los estados. Nada de esto se guarda: siempre se deduce de los movimientos. */
export function buildViews(d) {
    const customers = new Map(d.customers.map((c) => [c.id, c]));
    const campaigns = new Map(d.campaigns.map((c) => [c.id, c]));
    const delivered = new Map();
    const paid = new Map();
    for (const x of d.deliveries)
        delivered.set(x.order_id, (delivered.get(x.order_id) ?? 0) + x.kg_g);
    for (const x of d.payments)
        paid.set(x.order_id, (paid.get(x.order_id) ?? 0) + x.amount_cents);
    return d.orders.map((o) => {
        const c = customers.get(o.customer_id);
        const camp = campaigns.get(o.campaign_id);
        const deliveredG = delivered.get(o.id) ?? 0;
        const paidCents = paid.get(o.id) ?? 0;
        return {
            id: o.id,
            customerId: o.customer_id,
            customerName: fullName(c.first_name, c.last_name),
            campaignId: o.campaign_id,
            campaignName: camp.name,
            orderDate: o.order_date,
            kgOrderedG: o.kg_ordered_g,
            priceCentsPerKg: o.price_cents_per_kg,
            totalCents: o.total_cents,
            notes: o.notes,
            deliveredG,
            paidCents,
            pendingG: Math.max(0, o.kg_ordered_g - deliveredG),
            pendingCents: Math.max(0, o.total_cents - paidCents),
            deliveryStatus: deliveryStatus(o.kg_ordered_g, deliveredG),
            paymentStatus: paymentStatus(o.total_cents, paidCents),
        };
    });
}
export function matchesFilter(o, f) {
    switch (f) {
        case 'todos': return true;
        case 'pend_entrega': return o.deliveryStatus === 'pendiente';
        case 'parcial_entrega': return o.deliveryStatus === 'parcial';
        case 'entregados': return o.deliveryStatus === 'entregado';
        case 'no_pagados': return o.paymentStatus === 'no_pagado';
        case 'pago_parcial': return o.paymentStatus === 'parcial';
        case 'pagados': return o.paymentStatus === 'pagado';
    }
}
const newestFirst = (a, b) => b.orderDate.localeCompare(a.orderDate) || b.id - a.id;
const oldestFirst = (a, b) => a.orderDate.localeCompare(b.orderDate) || a.id - b.id;
const toCampaign = (r) => ({ id: r.id, name: r.name, isActive: r.is_active === 1, createdAt: r.created_at });
const toCustomer = (r) => ({
    id: r.id, firstName: r.first_name, lastName: r.last_name, phone: r.phone, notes: r.notes, createdAt: r.created_at,
});
function cleanCustomer(input) {
    const firstName = (input.firstName ?? '').trim();
    const lastName = (input.lastName ?? '').trim();
    const phone = (input.phone ?? '').trim();
    const notes = (input.notes ?? '').trim();
    if (!firstName)
        throw new AppError('VALIDATION', 'Escribe el nombre del cliente.');
    const phoneNorm = normalizePhone(phone);
    if (phone && phoneNorm.length < 6)
        throw new AppError('VALIDATION', 'El teléfono no parece válido.');
    return { firstName, lastName, phone: phone || null, phoneNorm, notes: notes || null, nameKey: normalizeText(fullName(firstName, lastName)) };
}
function findDuplicate(d, c, excludeId) {
    if (c.phoneNorm) {
        const r = d.customers.find((x) => x.id !== excludeId && normalizePhone(x.phone) === c.phoneNorm);
        if (r)
            return { kind: 'phone', existing: toCustomer(r) };
    }
    const r = d.customers.find((x) => x.id !== excludeId && normalizeText(fullName(x.first_name, x.last_name)) === c.nameKey);
    if (r)
        return { kind: 'name', existing: toCustomer(r) };
    return null;
}
function duplicateError(dup) {
    const who = fullName(dup.existing.firstName, dup.existing.lastName);
    return new AppError('DUPLICATE_CUSTOMER', dup.kind === 'phone' ? `Ya existe un cliente con ese teléfono: ${who}.` : `Ya existe un cliente llamado ${who}.`, dup);
}
function validateOrder(d, i) {
    if (!Number.isInteger(i.customerId) || !d.customers.some((c) => c.id === i.customerId))
        throw new AppError('VALIDATION', 'Elige un cliente.');
    if (!d.campaigns.some((c) => c.id === i.campaignId))
        throw new AppError('VALIDATION', 'Elige una campaña.');
    if (!Number.isInteger(i.kgOrderedG) || i.kgOrderedG <= 0)
        throw new AppError('VALIDATION', 'Los kilos deben ser mayores que cero.');
    if (!Number.isInteger(i.priceCentsPerKg) || i.priceCentsPerKg < 0)
        throw new AppError('VALIDATION', 'El precio no es válido.');
    if (!isValidIso(i.orderDate))
        throw new AppError('VALIDATION', 'La fecha no es válida (usa DD/MM/AAAA).');
}
/* ======================= Repositorio ======================= */
/**
 * Todos los datos viven en memoria y se guardan COMPLETOS y de forma atómica tras cada cambio.
 * Cada cambio se aplica a una copia: si el guardado falla, no cambia nada.
 * Los cambios se ejecutan de uno en uno (cola), así dos toques seguidos no se pisan.
 */
export class Repo {
    store;
    data;
    chain = Promise.resolve();
    listeners = new Set();
    constructor(store, data) {
        this.store = store;
        this.data = data;
    }
    static async open(store, now = new Date()) {
        const loaded = await store.load();
        const data = loaded ? migrateData(loaded) : emptyData();
        const repo = new Repo(store, data);
        const fresh = !loaded || loaded.schemaVersion !== data.schemaVersion;
        if (fresh || repo.campaignsNeedFix())
            await repo.tx((d) => Repo.fixCampaigns(d, now));
        return repo;
    }
    subscribe(fn) {
        this.listeners.add(fn);
        return () => this.listeners.delete(fn);
    }
    tx(fn) {
        const run = async () => {
            const draft = structuredClone(this.data);
            const result = fn(draft);
            draft.seq = fixSeq(draft);
            await this.store.save(draft);
            this.data = draft;
            this.listeners.forEach((l) => l());
            return result;
        };
        const p = this.chain.then(run, run);
        this.chain = p.catch(() => undefined);
        return p;
    }
    static nextId(d, key) {
        d.seq[key] += 1;
        return d.seq[key];
    }
    /* ---------- Campañas ---------- */
    campaignsNeedFix() {
        const d = this.data;
        return d.campaigns.length === 0 || d.campaigns.filter((c) => c.is_active === 1).length !== 1;
    }
    /** Garantiza que exista al menos una campaña y que una (y solo una) esté activa. */
    static fixCampaigns(d, now) {
        if (d.campaigns.length === 0) {
            d.campaigns.push({ id: Repo.nextId(d, 'campaign'), name: defaultCampaignName(now), is_active: 1, created_at: nowIso() });
            return;
        }
        if (d.campaigns.filter((c) => c.is_active === 1).length !== 1) {
            const newest = d.campaigns.reduce((a, b) => (b.id > a.id ? b : a));
            d.campaigns.forEach((c) => (c.is_active = c.id === newest.id ? 1 : 0));
        }
    }
    listCampaigns() {
        return [...this.data.campaigns].sort((a, b) => b.name.localeCompare(a.name)).map(toCampaign);
    }
    activeCampaign() {
        return toCampaign(this.data.campaigns.find((c) => c.is_active === 1) ?? this.data.campaigns[0]);
    }
    setActiveCampaign(id) {
        return this.tx((d) => {
            if (!d.campaigns.some((c) => c.id === id))
                throw new AppError('NOT_FOUND', 'La campaña no existe.');
            d.campaigns.forEach((c) => (c.is_active = c.id === id ? 1 : 0));
        });
    }
    /** Crea una campaña nueva y la deja activa. Nunca toca los pedidos anteriores. */
    createCampaign(name) {
        return this.tx((d) => {
            const clean = name.trim();
            if (!clean)
                throw new AppError('VALIDATION', 'Escribe el nombre de la campaña (por ejemplo 2027-2028).');
            if (d.campaigns.some((c) => c.name.toLowerCase() === clean.toLowerCase())) {
                throw new AppError('VALIDATION', `Ya existe la campaña ${clean}.`);
            }
            d.campaigns.forEach((c) => (c.is_active = 0));
            const row = { id: Repo.nextId(d, 'campaign'), name: clean, is_active: 1, created_at: nowIso() };
            d.campaigns.push(row);
            return toCampaign(row);
        });
    }
    suggestNextCampaignName() {
        return this.data.campaigns.map((c) => nextCampaignName(c.name)).filter(Boolean).sort().pop() ?? '';
    }
    /* ---------- Clientes ---------- */
    createCustomer(input, opts = {}) {
        return this.tx((d) => {
            const c = cleanCustomer(input);
            if (!opts.allowDuplicate) {
                const dup = findDuplicate(d, c, 0);
                if (dup)
                    throw duplicateError(dup);
            }
            const now = nowIso();
            const id = Repo.nextId(d, 'customer');
            d.customers.push({ id, first_name: c.firstName, last_name: c.lastName, phone: c.phone, notes: c.notes, created_at: now, updated_at: now });
            return id;
        });
    }
    updateCustomer(id, input, opts = {}) {
        return this.tx((d) => {
            const c = cleanCustomer(input);
            const row = d.customers.find((x) => x.id === id);
            if (!row)
                throw new AppError('NOT_FOUND', 'El cliente no existe.');
            if (!opts.allowDuplicate) {
                const dup = findDuplicate(d, c, id);
                if (dup)
                    throw duplicateError(dup);
            }
            Object.assign(row, { first_name: c.firstName, last_name: c.lastName, phone: c.phone, notes: c.notes, updated_at: nowIso() });
        });
    }
    getCustomer(id) {
        const r = this.data.customers.find((x) => x.id === id);
        return r ? toCustomer(r) : null;
    }
    /** Solo se puede borrar un cliente que no tenga pedidos (el histórico nunca se pierde). */
    deleteCustomer(id) {
        return this.tx((d) => {
            if (d.orders.some((o) => o.customer_id === id))
                throw new AppError('BLOCKED', 'Este cliente tiene pedidos y no se puede borrar.');
            d.customers = d.customers.filter((c) => c.id !== id);
        });
    }
    /** Lista de clientes (todas las campañas) con su deuda total. */
    listCustomers(search = '') {
        const stats = new Map();
        for (const o of buildViews(this.data)) {
            const s = stats.get(o.customerId) ?? { debt: 0, n: 0 };
            s.debt += o.pendingCents;
            s.n += 1;
            stats.set(o.customerId, s);
        }
        const q = normalizeText(search);
        const qPhone = normalizePhone(search);
        return this.data.customers
            .filter((c) => !q || normalizeText(fullName(c.first_name, c.last_name)).includes(q) || (qPhone.length >= 3 && normalizePhone(c.phone).includes(qPhone)))
            .map((c) => ({
            ...toCustomer(c),
            fullName: fullName(c.first_name, c.last_name),
            debtCents: stats.get(c.id)?.debt ?? 0,
            orderCount: stats.get(c.id)?.n ?? 0,
        }))
            .sort((a, b) => normalizeText(a.fullName).localeCompare(normalizeText(b.fullName)));
    }
    customerSummary(customerId) {
        const orders = this.listOrders({ customerId });
        return {
            kgOrderedG: sum(orders, (o) => o.kgOrderedG),
            kgDeliveredG: sum(orders, (o) => o.deliveredG),
            totalCents: sum(orders, (o) => o.totalCents),
            paidCents: sum(orders, (o) => o.paidCents),
            debtCents: sum(orders, (o) => o.pendingCents),
            orders,
        };
    }
    /* ---------- Pedidos ---------- */
    createOrder(input) {
        return this.tx((d) => {
            validateOrder(d, input);
            const now = nowIso();
            const id = Repo.nextId(d, 'order');
            d.orders.push({
                id, customer_id: input.customerId, campaign_id: input.campaignId, order_date: input.orderDate,
                kg_ordered_g: input.kgOrderedG, price_cents_per_kg: input.priceCentsPerKg,
                total_cents: calcTotalCents(input.kgOrderedG, input.priceCentsPerKg), notes: (input.notes ?? '').trim() || null,
                created_at: now, updated_at: now,
            });
            return id;
        });
    }
    /** Edita SOLO este pedido. Las entregas y pagos registrados no se tocan. */
    updateOrder(id, input) {
        return this.tx((d) => {
            validateOrder(d, input);
            const o = d.orders.find((x) => x.id === id);
            if (!o)
                throw new AppError('NOT_FOUND', 'El pedido no existe.');
            Object.assign(o, {
                customer_id: input.customerId, campaign_id: input.campaignId, order_date: input.orderDate,
                kg_ordered_g: input.kgOrderedG, price_cents_per_kg: input.priceCentsPerKg,
                total_cents: calcTotalCents(input.kgOrderedG, input.priceCentsPerKg), notes: (input.notes ?? '').trim() || null,
                updated_at: nowIso(),
            });
        });
    }
    /** Solo se puede borrar un pedido sin entregas ni pagos. */
    deleteOrder(id) {
        return this.tx((d) => {
            if (d.deliveries.some((x) => x.order_id === id) || d.payments.some((x) => x.order_id === id)) {
                throw new AppError('BLOCKED', 'El pedido tiene entregas o pagos registrados y no se puede borrar.');
            }
            d.orders = d.orders.filter((o) => o.id !== id);
        });
    }
    getOrder(id) {
        return buildViews(this.data).find((o) => o.id === id) ?? null;
    }
    listOrders(q = {}) {
        const search = normalizeText(q.search);
        return buildViews(this.data)
            .filter((o) => q.campaignId === undefined || o.campaignId === q.campaignId)
            .filter((o) => q.customerId === undefined || o.customerId === q.customerId)
            .filter((o) => matchesFilter(o, q.filter ?? 'todos'))
            .filter((o) => !search || normalizeText(o.customerName).includes(search))
            .sort(newestFirst);
    }
    /** Último precio/kg usado, para proponerlo al crear un pedido (se puede cambiar). */
    lastPriceCents() {
        const last = this.data.orders.reduce((a, b) => (!a || b.id > a.id ? b : a), null);
        return last ? last.price_cents_per_kg : null;
    }
    /* ---------- Entregas ---------- */
    listDeliveries(orderId) {
        return this.data.deliveries
            .filter((x) => x.order_id === orderId)
            .sort((a, b) => b.delivered_at.localeCompare(a.delivered_at) || b.id - a.id)
            .map((r) => ({ id: r.id, orderId: r.order_id, deliveredAt: r.delivered_at, kgG: r.kg_g }));
    }
    /**
     * Registra una entrega (se SUMA a las anteriores, nunca las sobrescribe).
     * Si supera lo encargado lanza EXCEEDS; la pantalla pide confirmación y reintenta con allowExcess.
     */
    addDelivery(input) {
        return this.tx((d) => {
            if (!Number.isInteger(input.kgG) || input.kgG <= 0)
                throw new AppError('VALIDATION', 'Los kilos entregados deben ser mayores que cero.');
            if (!isValidIso(input.date))
                throw new AppError('VALIDATION', 'La fecha no es válida (usa DD/MM/AAAA).');
            const o = buildViews(d).find((x) => x.id === input.orderId);
            if (!o)
                throw new AppError('NOT_FOUND', 'El pedido no existe.');
            const excess = o.deliveredG + input.kgG - o.kgOrderedG;
            if (excess > 0 && !input.allowExcess)
                throw new AppError('EXCEEDS', 'La entrega supera los kilos encargados.', { excess });
            const id = Repo.nextId(d, 'delivery');
            d.deliveries.push({ id, order_id: input.orderId, delivered_at: input.date, kg_g: input.kgG, created_at: nowIso() });
            return id;
        });
    }
    /** Para corregir un error de anotación. */
    deleteDelivery(id) {
        return this.tx((d) => { d.deliveries = d.deliveries.filter((x) => x.id !== id); });
    }
    /* ---------- Pagos ---------- */
    listPayments(orderId) {
        return this.data.payments
            .filter((x) => x.order_id === orderId)
            .sort((a, b) => b.paid_at.localeCompare(a.paid_at) || b.id - a.id)
            .map((r) => ({ id: r.id, orderId: r.order_id, paidAt: r.paid_at, amountCents: r.amount_cents, method: r.method }));
    }
    addPayment(input) {
        return this.tx((d) => {
            if (!Number.isInteger(input.amountCents) || input.amountCents <= 0)
                throw new AppError('VALIDATION', 'El importe debe ser mayor que cero.');
            if (!isValidIso(input.date))
                throw new AppError('VALIDATION', 'La fecha no es válida (usa DD/MM/AAAA).');
            if (!PAYMENT_METHODS.includes(input.method))
                throw new AppError('VALIDATION', 'Método de pago no válido.');
            const o = buildViews(d).find((x) => x.id === input.orderId);
            if (!o)
                throw new AppError('NOT_FOUND', 'El pedido no existe.');
            const excess = o.paidCents + input.amountCents - o.totalCents;
            if (excess > 0 && !input.allowExcess)
                throw new AppError('EXCEEDS', 'El pago supera la deuda pendiente.', { excess });
            const id = Repo.nextId(d, 'payment');
            d.payments.push({ id, order_id: input.orderId, paid_at: input.date, amount_cents: input.amountCents, method: input.method, created_at: nowIso() });
            return id;
        });
    }
    deletePayment(id) {
        return this.tx((d) => { d.payments = d.payments.filter((x) => x.id !== id); });
    }
    /* ---------- Dashboard y pendientes ---------- */
    dashboard(campaignId) {
        const orders = this.listOrders({ campaignId });
        const byCustomer = new Map();
        for (const o of orders) {
            if (o.pendingCents <= 0)
                continue;
            const x = byCustomer.get(o.customerId) ?? { customerId: o.customerId, name: o.customerName, debtCents: 0 };
            x.debtCents += o.pendingCents;
            byCustomer.set(o.customerId, x);
        }
        return {
            kgOrderedG: sum(orders, (o) => o.kgOrderedG),
            kgDeliveredG: sum(orders, (o) => o.deliveredG),
            kgPendingG: sum(orders, (o) => o.pendingG),
            salesCents: sum(orders, (o) => o.totalCents),
            collectedCents: sum(orders, (o) => o.paidCents),
            pendingCents: sum(orders, (o) => o.pendingCents),
            orderCount: orders.length,
            recent: orders.slice(0, 5),
            pendingOrders: orders.filter((o) => o.pendingG > 0 || o.pendingCents > 0).sort(oldestFirst).slice(0, 5),
            debtors: [...byCustomer.values()].sort((a, b) => b.debtCents - a.debtCents).slice(0, 5),
        };
    }
    pendings(campaignId) {
        const orders = this.listOrders({ campaignId });
        const deliveries = orders.filter((o) => o.pendingG > 0).sort(oldestFirst);
        const collections = orders.filter((o) => o.pendingCents > 0).sort(oldestFirst);
        return {
            deliveries, collections,
            totalPendingCents: sum(collections, (o) => o.pendingCents),
            totalPendingG: sum(deliveries, (o) => o.pendingG),
        };
    }
    /* ---------- Copia de seguridad (ver backup.ts) ---------- */
    /** Datos crudos para exportar (copia superficial: no modificar). */
    snapshot() {
        return this.data;
    }
    /** Sustituye TODOS los datos de una sola vez. Si el guardado falla, no cambia nada. */
    replaceAll(next, now = new Date()) {
        return this.tx((d) => {
            d.campaigns = next.campaigns;
            d.customers = next.customers;
            d.orders = next.orders;
            d.deliveries = next.deliveries;
            d.payments = next.payments;
            Repo.fixCampaigns(d, now);
        });
    }
}
