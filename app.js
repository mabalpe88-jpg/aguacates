/* Aguacates: aplicación empaquetada por tools/build.mjs (no editar). */
(function () {
"use strict";
var defs = {};
defs["core/backup"] = function (module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.exportBackupJson = exports.backupCounts = exports.BACKUP_FORMAT = exports.BACKUP_APP = void 0;
exports.exportBackup = exportBackup;
exports.parseBackup = parseBackup;
exports.restoreBackup = restoreBackup;
const dates_js_1 = require("../domain/dates.js");
const status_js_1 = require("../domain/status.js");
const types_js_1 = require("./types.js");
exports.BACKUP_APP = 'aguacates';
exports.BACKUP_FORMAT = 1;
const backupCounts = (b) => ({
    campaigns: b.campaigns.length, customers: b.customers.length, orders: b.orders.length,
    deliveries: b.deliveries.length, payments: b.payments.length,
});
exports.backupCounts = backupCounts;
/** Copia completa de todos los datos. */
function exportBackup(repo) {
    const d = repo.snapshot();
    const sorted = (rows) => [...rows].sort((a, b) => a.id - b.id);
    return {
        app: exports.BACKUP_APP,
        format: exports.BACKUP_FORMAT,
        schemaVersion: types_js_1.SCHEMA_VERSION,
        exportedAt: new Date().toISOString(),
        campaigns: sorted(d.campaigns),
        customers: sorted(d.customers),
        orders: sorted(d.orders),
        deliveries: sorted(d.deliveries),
        payments: sorted(d.payments),
    };
}
const exportBackupJson = (repo) => JSON.stringify(exportBackup(repo), null, 2);
exports.exportBackupJson = exportBackupJson;
const bad = (msg) => new types_js_1.AppError('BACKUP_INVALID', `Copia de seguridad no válida: ${msg}`);
const isInt = (v, min = 0) => typeof v === 'number' && Number.isInteger(v) && v >= min;
const isStr = (v) => typeof v === 'string';
const isStrOrNull = (v) => v === null || v === undefined || typeof v === 'string';
/** Valida el texto de una copia ANTES de tocar nada. Devuelve la copia ya normalizada. */
function parseBackup(text) {
    let raw;
    try {
        raw = JSON.parse(text.replace(/^\uFEFF/, ''));
    }
    catch {
        throw bad('el archivo no es un JSON legible.');
    }
    if (!raw || raw.app !== exports.BACKUP_APP)
        throw bad('no es una copia de Aguacates.');
    if (!isInt(raw.format, 1) || raw.format > exports.BACKUP_FORMAT)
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
        if (!isStr(o.order_date) || !(0, dates_js_1.isValidIso)(o.order_date))
            throw bad(`fecha incorrecta en el pedido ${o.id}.`);
        if (!isInt(o.kg_ordered_g, 1) || !isInt(o.price_cents_per_kg) || !isInt(o.total_cents))
            throw bad(`cantidades incorrectas en el pedido ${o.id}.`);
        if (!isStrOrNull(o.notes))
            throw bad(`observaciones incorrectas en el pedido ${o.id}.`);
    }
    for (const d of b.deliveries) {
        if (!orderIds.has(d.order_id))
            throw bad(`la entrega ${d.id} apunta a un pedido que no existe.`);
        if (!isStr(d.delivered_at) || !(0, dates_js_1.isValidIso)(d.delivered_at) || !isInt(d.kg_g, 1))
            throw bad(`datos incorrectos en la entrega ${d.id}.`);
    }
    for (const p of b.payments) {
        if (!orderIds.has(p.order_id))
            throw bad(`el pago ${p.id} apunta a un pedido que no existe.`);
        if (!isStr(p.paid_at) || !(0, dates_js_1.isValidIso)(p.paid_at) || !isInt(p.amount_cents, 1))
            throw bad(`datos incorrectos en el pago ${p.id}.`);
        if (!status_js_1.PAYMENT_METHODS.includes(p.method))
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
async function restoreBackup(repo, backup) {
    await repo.replaceAll({
        campaigns: backup.campaigns, customers: backup.customers, orders: backup.orders,
        deliveries: backup.deliveries, payments: backup.payments,
    });
}

};
defs["core/csv"] = function (module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CSV_HEADERS = exports.CSV_SEPARATOR = void 0;
exports.buildOrdersCsv = buildOrdersCsv;
const dates_js_1 = require("../domain/dates.js");
const money_js_1 = require("../domain/money.js");
const status_js_1 = require("../domain/status.js");
/** Separador ";" y coma decimal: es lo que Excel espera en configuración regional española. */
exports.CSV_SEPARATOR = ';';
exports.CSV_HEADERS = [
    'Número de pedido', 'Cliente', 'Fecha', 'Kilos encargados', 'Kilos entregados', 'Kilos pendientes',
    'Precio por kilo', 'Importe total', 'Importe cobrado', 'Importe pendiente', 'Estado de pago', 'Estado de entrega',
];
function field(value) {
    // Evita que Excel interprete texto como fórmula.
    const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
    return /[";\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
/** CSV UTF-8 (con BOM para que Excel respete tildes y ñ), líneas CRLF. */
function buildOrdersCsv(orders) {
    const sorted = [...orders].sort((a, b) => a.id - b.id);
    const lines = [exports.CSV_HEADERS.map(field).join(exports.CSV_SEPARATOR)];
    for (const o of sorted) {
        lines.push([
            String(o.id), field(o.customerName), (0, dates_js_1.isoToDisplay)(o.orderDate), (0, money_js_1.formatKgPlain)(o.kgOrderedG),
            (0, money_js_1.formatKgPlain)(o.deliveredG), (0, money_js_1.formatKgPlain)(o.pendingG), (0, money_js_1.formatEurosPlain)(o.priceCentsPerKg),
            (0, money_js_1.formatEurosPlain)(o.totalCents), (0, money_js_1.formatEurosPlain)(o.paidCents), (0, money_js_1.formatEurosPlain)(o.pendingCents),
            status_js_1.PAYMENT_LABEL[o.paymentStatus], status_js_1.DELIVERY_LABEL[o.deliveryStatus],
        ].join(exports.CSV_SEPARATOR));
    }
    return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

};
defs["core/migrate"] = function (module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MIGRATIONS = void 0;
exports.emptyData = emptyData;
exports.fixSeq = fixSeq;
exports.migrateData = migrateData;
const types_js_1 = require("./types.js");
/**
 * Migraciones de los datos guardados. Reglas:
 *  - La clave es la versión de ORIGEN: MIGRATIONS[1] convierte de la versión 1 a la 2.
 *  - NUNCA modificar una migración ya publicada; añadir una nueva y subir SCHEMA_VERSION.
 *  - Al abrir la app, los datos antiguos se convierten solos y no se pierde nada.
 */
exports.MIGRATIONS = {};
function emptyData() {
    return {
        schemaVersion: types_js_1.SCHEMA_VERSION,
        campaigns: [], customers: [], orders: [], deliveries: [], payments: [],
        seq: { campaign: 0, customer: 0, order: 0, delivery: 0, payment: 0 },
    };
}
const maxId = (rows) => rows.reduce((m, r) => Math.max(m, r.id), 0);
/** Recalcula los contadores para que nunca sean menores que el mayor id existente. */
function fixSeq(d) {
    const s = d.seq ?? {};
    return {
        campaign: Math.max(s.campaign ?? 0, maxId(d.campaigns)),
        customer: Math.max(s.customer ?? 0, maxId(d.customers)),
        order: Math.max(s.order ?? 0, maxId(d.orders)),
        delivery: Math.max(s.delivery ?? 0, maxId(d.deliveries)),
        payment: Math.max(s.payment ?? 0, maxId(d.payments)),
    };
}
function migrateData(raw, steps = exports.MIGRATIONS, target = types_js_1.SCHEMA_VERSION) {
    if (!raw || typeof raw !== 'object')
        throw new types_js_1.AppError('BLOCKED', 'Los datos guardados en este navegador no se pueden leer.');
    const d = structuredClone(raw);
    let v = Number.isInteger(d.schemaVersion) ? d.schemaVersion : 1;
    if (v > target) {
        throw new types_js_1.AppError('BLOCKED', 'Los datos guardados pertenecen a una versión más nueva de la app. Actualiza la página.');
    }
    while (v < target) {
        const step = steps[v];
        if (!step)
            throw new types_js_1.AppError('BLOCKED', `No hay migración de la versión ${v} a la ${v + 1}.`);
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

};
defs["core/repo"] = function (module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Repo = void 0;
exports.buildViews = buildViews;
exports.matchesFilter = matchesFilter;
const dates_js_1 = require("../domain/dates.js");
const money_js_1 = require("../domain/money.js");
const status_js_1 = require("../domain/status.js");
const text_js_1 = require("../domain/text.js");
const migrate_js_1 = require("./migrate.js");
const types_js_1 = require("./types.js");
const nowIso = () => new Date().toISOString();
const sum = (xs, f) => xs.reduce((a, x) => a + f(x), 0);
/* ======================= Vistas calculadas ======================= */
/** Calcula, para cada pedido, lo entregado/cobrado y los estados. Nada de esto se guarda: siempre se deduce de los movimientos. */
function buildViews(d) {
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
            customerName: (0, text_js_1.fullName)(c.first_name, c.last_name),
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
            deliveryStatus: (0, status_js_1.deliveryStatus)(o.kg_ordered_g, deliveredG),
            paymentStatus: (0, status_js_1.paymentStatus)(o.total_cents, paidCents),
        };
    });
}
function matchesFilter(o, f) {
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
        throw new types_js_1.AppError('VALIDATION', 'Escribe el nombre del cliente.');
    const phoneNorm = (0, text_js_1.normalizePhone)(phone);
    if (phone && phoneNorm.length < 6)
        throw new types_js_1.AppError('VALIDATION', 'El teléfono no parece válido.');
    return { firstName, lastName, phone: phone || null, phoneNorm, notes: notes || null, nameKey: (0, text_js_1.normalizeText)((0, text_js_1.fullName)(firstName, lastName)) };
}
function findDuplicate(d, c, excludeId) {
    if (c.phoneNorm) {
        const r = d.customers.find((x) => x.id !== excludeId && (0, text_js_1.normalizePhone)(x.phone) === c.phoneNorm);
        if (r)
            return { kind: 'phone', existing: toCustomer(r) };
    }
    const r = d.customers.find((x) => x.id !== excludeId && (0, text_js_1.normalizeText)((0, text_js_1.fullName)(x.first_name, x.last_name)) === c.nameKey);
    if (r)
        return { kind: 'name', existing: toCustomer(r) };
    return null;
}
function duplicateError(dup) {
    const who = (0, text_js_1.fullName)(dup.existing.firstName, dup.existing.lastName);
    return new types_js_1.AppError('DUPLICATE_CUSTOMER', dup.kind === 'phone' ? `Ya existe un cliente con ese teléfono: ${who}.` : `Ya existe un cliente llamado ${who}.`, dup);
}
function validateOrder(d, i) {
    if (!Number.isInteger(i.customerId) || !d.customers.some((c) => c.id === i.customerId))
        throw new types_js_1.AppError('VALIDATION', 'Elige un cliente.');
    if (!d.campaigns.some((c) => c.id === i.campaignId))
        throw new types_js_1.AppError('VALIDATION', 'Elige una campaña.');
    if (!Number.isInteger(i.kgOrderedG) || i.kgOrderedG <= 0)
        throw new types_js_1.AppError('VALIDATION', 'Los kilos deben ser mayores que cero.');
    if (!Number.isInteger(i.priceCentsPerKg) || i.priceCentsPerKg < 0)
        throw new types_js_1.AppError('VALIDATION', 'El precio no es válido.');
    if (!(0, dates_js_1.isValidIso)(i.orderDate))
        throw new types_js_1.AppError('VALIDATION', 'La fecha no es válida (usa DD/MM/AAAA).');
}
/* ======================= Repositorio ======================= */
/**
 * Todos los datos viven en memoria y se guardan COMPLETOS y de forma atómica tras cada cambio.
 * Cada cambio se aplica a una copia: si el guardado falla, no cambia nada.
 * Los cambios se ejecutan de uno en uno (cola), así dos toques seguidos no se pisan.
 */
class Repo {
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
        const data = loaded ? (0, migrate_js_1.migrateData)(loaded) : (0, migrate_js_1.emptyData)();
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
            draft.seq = (0, migrate_js_1.fixSeq)(draft);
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
            d.campaigns.push({ id: Repo.nextId(d, 'campaign'), name: (0, dates_js_1.defaultCampaignName)(now), is_active: 1, created_at: nowIso() });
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
                throw new types_js_1.AppError('NOT_FOUND', 'La campaña no existe.');
            d.campaigns.forEach((c) => (c.is_active = c.id === id ? 1 : 0));
        });
    }
    /** Crea una campaña nueva y la deja activa. Nunca toca los pedidos anteriores. */
    createCampaign(name) {
        return this.tx((d) => {
            const clean = name.trim();
            if (!clean)
                throw new types_js_1.AppError('VALIDATION', 'Escribe el nombre de la campaña (por ejemplo 2027-2028).');
            if (d.campaigns.some((c) => c.name.toLowerCase() === clean.toLowerCase())) {
                throw new types_js_1.AppError('VALIDATION', `Ya existe la campaña ${clean}.`);
            }
            d.campaigns.forEach((c) => (c.is_active = 0));
            const row = { id: Repo.nextId(d, 'campaign'), name: clean, is_active: 1, created_at: nowIso() };
            d.campaigns.push(row);
            return toCampaign(row);
        });
    }
    suggestNextCampaignName() {
        return this.data.campaigns.map((c) => (0, dates_js_1.nextCampaignName)(c.name)).filter(Boolean).sort().pop() ?? '';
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
                throw new types_js_1.AppError('NOT_FOUND', 'El cliente no existe.');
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
                throw new types_js_1.AppError('BLOCKED', 'Este cliente tiene pedidos y no se puede borrar.');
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
        const q = (0, text_js_1.normalizeText)(search);
        const qPhone = (0, text_js_1.normalizePhone)(search);
        return this.data.customers
            .filter((c) => !q || (0, text_js_1.normalizeText)((0, text_js_1.fullName)(c.first_name, c.last_name)).includes(q) || (qPhone.length >= 3 && (0, text_js_1.normalizePhone)(c.phone).includes(qPhone)))
            .map((c) => ({
            ...toCustomer(c),
            fullName: (0, text_js_1.fullName)(c.first_name, c.last_name),
            debtCents: stats.get(c.id)?.debt ?? 0,
            orderCount: stats.get(c.id)?.n ?? 0,
        }))
            .sort((a, b) => (0, text_js_1.normalizeText)(a.fullName).localeCompare((0, text_js_1.normalizeText)(b.fullName)));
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
                total_cents: (0, money_js_1.calcTotalCents)(input.kgOrderedG, input.priceCentsPerKg), notes: (input.notes ?? '').trim() || null,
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
                throw new types_js_1.AppError('NOT_FOUND', 'El pedido no existe.');
            Object.assign(o, {
                customer_id: input.customerId, campaign_id: input.campaignId, order_date: input.orderDate,
                kg_ordered_g: input.kgOrderedG, price_cents_per_kg: input.priceCentsPerKg,
                total_cents: (0, money_js_1.calcTotalCents)(input.kgOrderedG, input.priceCentsPerKg), notes: (input.notes ?? '').trim() || null,
                updated_at: nowIso(),
            });
        });
    }
    /** Solo se puede borrar un pedido sin entregas ni pagos. */
    deleteOrder(id) {
        return this.tx((d) => {
            if (d.deliveries.some((x) => x.order_id === id) || d.payments.some((x) => x.order_id === id)) {
                throw new types_js_1.AppError('BLOCKED', 'El pedido tiene entregas o pagos registrados y no se puede borrar.');
            }
            d.orders = d.orders.filter((o) => o.id !== id);
        });
    }
    getOrder(id) {
        return buildViews(this.data).find((o) => o.id === id) ?? null;
    }
    listOrders(q = {}) {
        const search = (0, text_js_1.normalizeText)(q.search);
        return buildViews(this.data)
            .filter((o) => q.campaignId === undefined || o.campaignId === q.campaignId)
            .filter((o) => q.customerId === undefined || o.customerId === q.customerId)
            .filter((o) => matchesFilter(o, q.filter ?? 'todos'))
            .filter((o) => !search || (0, text_js_1.normalizeText)(o.customerName).includes(search))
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
                throw new types_js_1.AppError('VALIDATION', 'Los kilos entregados deben ser mayores que cero.');
            if (!(0, dates_js_1.isValidIso)(input.date))
                throw new types_js_1.AppError('VALIDATION', 'La fecha no es válida (usa DD/MM/AAAA).');
            const o = buildViews(d).find((x) => x.id === input.orderId);
            if (!o)
                throw new types_js_1.AppError('NOT_FOUND', 'El pedido no existe.');
            const excess = o.deliveredG + input.kgG - o.kgOrderedG;
            if (excess > 0 && !input.allowExcess)
                throw new types_js_1.AppError('EXCEEDS', 'La entrega supera los kilos encargados.', { excess });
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
                throw new types_js_1.AppError('VALIDATION', 'El importe debe ser mayor que cero.');
            if (!(0, dates_js_1.isValidIso)(input.date))
                throw new types_js_1.AppError('VALIDATION', 'La fecha no es válida (usa DD/MM/AAAA).');
            if (!status_js_1.PAYMENT_METHODS.includes(input.method))
                throw new types_js_1.AppError('VALIDATION', 'Método de pago no válido.');
            const o = buildViews(d).find((x) => x.id === input.orderId);
            if (!o)
                throw new types_js_1.AppError('NOT_FOUND', 'El pedido no existe.');
            const excess = o.paidCents + input.amountCents - o.totalCents;
            if (excess > 0 && !input.allowExcess)
                throw new types_js_1.AppError('EXCEEDS', 'El pago supera la deuda pendiente.', { excess });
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
exports.Repo = Repo;

};
defs["core/types"] = function (module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AppError = exports.SCHEMA_VERSION = void 0;
exports.isAppError = isAppError;
exports.errorMessage = errorMessage;
/** Versión del formato de los datos guardados en el navegador. Ver migrate.ts. */
exports.SCHEMA_VERSION = 1;
/** Errores controlados de la aplicación. Se identifican por `code`. */
class AppError extends Error {
    code;
    data;
    constructor(code, message, data) {
        super(message);
        this.name = 'AppError';
        this.code = code;
        this.data = data;
    }
}
exports.AppError = AppError;
function isAppError(e, code) {
    return !!e && typeof e === 'object' && e.name === 'AppError' && (code === undefined || e.code === code);
}
function errorMessage(e) {
    if (e && typeof e === 'object' && 'message' in e)
        return String(e.message);
    return String(e);
}

};
defs["domain/dates"] = function (module, exports, require) {
"use strict";
/** Las fechas se guardan como texto ISO "AAAA-MM-DD" y se muestran como DD/MM/AAAA. */
Object.defineProperty(exports, "__esModule", { value: true });
exports.todayIso = todayIso;
exports.isValidIso = isValidIso;
exports.isoToDisplay = isoToDisplay;
exports.displayToIso = displayToIso;
exports.defaultCampaignName = defaultCampaignName;
exports.nextCampaignName = nextCampaignName;
exports.daysSince = daysSince;
const pad = (n) => String(n).padStart(2, '0');
function todayIso(d = new Date()) {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function isValidIso(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    if (!m)
        return false;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    const dt = new Date(Date.UTC(y, mo - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}
function isoToDisplay(iso) {
    if (!isValidIso(iso))
        return iso;
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
}
/** "5/11/2026", "05-11-2026" o "05.11.2026" -> "2026-11-05". Devuelve null si no es válida. */
function displayToIso(text) {
    const m = /^\s*(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})\s*$/.exec(text);
    if (!m)
        return null;
    const iso = `${m[3]}-${pad(Number(m[2]))}-${pad(Number(m[1]))}`;
    return isValidIso(iso) ? iso : null;
}
/** De julio a diciembre -> "2026-2027"; de enero a junio -> "2025-2026". */
function defaultCampaignName(d = new Date()) {
    const y = d.getFullYear();
    return d.getMonth() >= 6 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
}
/** "2026-2027" -> "2027-2028". Devuelve '' si el formato no es reconocible. */
function nextCampaignName(name) {
    const m = /^(\d{4})\s*-\s*(\d{4})$/.exec(name.trim());
    if (!m)
        return '';
    return `${Number(m[1]) + 1}-${Number(m[2]) + 1}`;
}
/** Días enteros transcurridos desde una fecha ISO completa (para el aviso de copia de seguridad). */
function daysSince(isoDateTime, now = new Date()) {
    const t = Date.parse(isoDateTime);
    if (Number.isNaN(t))
        return Infinity;
    return Math.floor((now.getTime() - t) / 86_400_000);
}

};
defs["domain/money"] = function (module, exports, require) {
"use strict";
/**
 * Utilidades de dinero y peso.
 * - El dinero se guarda SIEMPRE en céntimos enteros.
 * - El peso se guarda SIEMPRE en gramos enteros (1 kg = 1000 g).
 * Así nunca hay errores de redondeo de coma flotante.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.centsToInput = exports.gramsToInput = exports.parseKgToGrams = exports.parseEurosToCents = void 0;
exports.parseDecimalToUnits = parseDecimalToUnits;
exports.formatEuros = formatEuros;
exports.formatEurosPlain = formatEurosPlain;
exports.formatKg = formatKg;
exports.formatKgPlain = formatKgPlain;
exports.calcTotalCents = calcTotalCents;
/** Convierte texto escrito por el usuario ("3,5", "3.50", "1.234,56") en unidades enteras. */
function parseDecimalToUnits(input, decimals) {
    let s = String(input ?? '').replace(/\s|€|kg/gi, '');
    if (!s)
        return null;
    if (s.includes(',')) {
        // Formato español: el punto es separador de miles y la coma el decimal.
        s = s.replace(/\./g, '').replace(',', '.');
    }
    else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
        // "1.500" => miles
        s = s.replace(/\./g, '');
    }
    if (s.startsWith('.'))
        s = '0' + s;
    const re = new RegExp(`^\\d+(\\.\\d{1,${decimals}})?$`);
    if (!re.test(s))
        return null;
    const [int, frac = ''] = s.split('.');
    const units = Number(int) * 10 ** decimals + Number(frac.padEnd(decimals, '0'));
    return Number.isSafeInteger(units) ? units : null;
}
/** Euros escritos por el usuario -> céntimos. */
const parseEurosToCents = (s) => parseDecimalToUnits(s, 2);
exports.parseEurosToCents = parseEurosToCents;
/** Kilos escritos por el usuario -> gramos (hasta 3 decimales). */
const parseKgToGrams = (s) => parseDecimalToUnits(s, 3);
exports.parseKgToGrams = parseKgToGrams;
function groupThousands(digits) {
    return digits.length >= 5 ? digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.') : digits;
}
/** 9000 -> "90,00 €" */
function formatEuros(cents) {
    const neg = cents < 0;
    const a = Math.abs(Math.round(cents));
    const euros = Math.floor(a / 100);
    const c = a % 100;
    return `${neg ? '-' : ''}${groupThousands(String(euros))},${String(c).padStart(2, '0')}\u00A0€`;
}
/** Número de euros sin símbolo, para CSV: 9000 -> "90,00" */
function formatEurosPlain(cents) {
    return formatEuros(cents).replace(/\u00A0€$/, '').replace(/\./g, '');
}
/** 12500 -> "12,5 kg" */
function formatKg(grams, withUnit = true) {
    const neg = grams < 0;
    const a = Math.abs(Math.round(grams));
    const kg = Math.floor(a / 1000);
    const frac = String(a % 1000).padStart(3, '0').replace(/0+$/, '');
    const txt = `${neg ? '-' : ''}${groupThousands(String(kg))}${frac ? ',' + frac : ''}`;
    return withUnit ? `${txt}\u00A0kg` : txt;
}
/** kg sin separador de miles ni unidad, para CSV. */
function formatKgPlain(grams) {
    return formatKg(grams, false).replace(/\./g, '');
}
/** Texto editable (sin unidad) de unidades enteras: 2500 g -> "2,5" */
const gramsToInput = (grams) => formatKgPlain(grams);
exports.gramsToInput = gramsToInput;
const centsToInput = (cents) => formatEurosPlain(cents);
exports.centsToInput = centsToInput;
/** Importe total = kilos × precio/kg, en céntimos enteros (redondeo al céntimo más cercano). */
function calcTotalCents(kgGrams, priceCentsPerKg) {
    return Math.floor((kgGrams * priceCentsPerKg + 500) / 1000);
}

};
defs["domain/status"] = function (module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PAYMENT_LABEL = exports.DELIVERY_LABEL = exports.METHOD_LABEL = exports.PAYMENT_METHODS = void 0;
exports.deliveryStatus = deliveryStatus;
exports.paymentStatus = paymentStatus;
exports.PAYMENT_METHODS = ['efectivo', 'bizum', 'transferencia', 'otro'];
exports.METHOD_LABEL = {
    efectivo: 'Efectivo',
    bizum: 'Bizum',
    transferencia: 'Transferencia',
    otro: 'Otro',
};
exports.DELIVERY_LABEL = {
    pendiente: 'Pendiente',
    parcial: 'Parcialmente entregado',
    entregado: 'Entregado',
};
exports.PAYMENT_LABEL = {
    no_pagado: 'No pagado',
    parcial: 'Pago parcial',
    pagado: 'Pagado',
};
/** Estado de entrega: depende SOLO de los kilos. */
function deliveryStatus(orderedG, deliveredG) {
    if (deliveredG <= 0)
        return 'pendiente';
    if (deliveredG >= orderedG)
        return 'entregado';
    return 'parcial';
}
/** Estado de pago: depende SOLO del dinero. Un pedido de 0 € cuenta como pagado. */
function paymentStatus(totalCents, paidCents) {
    if (totalCents <= 0)
        return 'pagado';
    if (paidCents <= 0)
        return 'no_pagado';
    if (paidCents >= totalCents)
        return 'pagado';
    return 'parcial';
}

};
defs["domain/text"] = function (module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizePhone = normalizePhone;
exports.normalizeText = normalizeText;
exports.fullName = fullName;
/** Teléfono normalizado: solo dígitos, sin 00 ni prefijo español 34. '' si no hay teléfono. */
function normalizePhone(phone) {
    let d = String(phone ?? '').replace(/\D/g, '');
    if (d.startsWith('00'))
        d = d.slice(2);
    if (d.startsWith('34') && d.length === 11)
        d = d.slice(2);
    return d;
}
/** Clave de comparación/búsqueda: minúsculas, sin tildes y sin espacios repetidos. */
function normalizeText(s) {
    return String(s ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
}
function fullName(firstName, lastName) {
    return `${firstName} ${lastName ?? ''}`.replace(/\s+/g, ' ').trim();
}

};
defs["main"] = function (module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const repo_js_1 = require("./core/repo.js");
const types_js_1 = require("./core/types.js");
const idb_js_1 = require("./storage/idb.js");
const app_js_1 = require("./ui/app.js");
const dom_js_1 = require("./ui/dom.js");
const env_js_1 = require("./ui/env.js");
/** Avisa al vigilante de index.html de que la app ya ha arrancado (o ha mostrado su propio error). */
const markHandled = () => { window.__aguaOk = true; };
window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    env_js_1.env.installEvent = e;
    env_js_1.env.onChange();
});
window.addEventListener('appinstalled', () => {
    env_js_1.env.installEvent = null;
    env_js_1.env.onChange();
});
function showFatal(msg) {
    markHandled();
    (0, dom_js_1.$)('#view').innerHTML = `<div class="page stack"><p class="empty"><strong>No se pudo abrir la base de datos.</strong><br>${(0, dom_js_1.esc)(msg)}<br><br>Si estás en una ventana privada o con el almacenamiento bloqueado, ábrela en una ventana normal.</p></div>`;
}
function showUpdateBanner(reg) {
    const b = (0, dom_js_1.$)('#banner');
    b.innerHTML = '<div class="notice update"><span><strong>Hay una versión nueva.</strong></span><button type="button" class="btn small" id="doupdate">Actualizar</button></div>';
    (0, dom_js_1.$)('#doupdate').addEventListener('click', () => reg.waiting?.postMessage('skipWaiting'));
}
function registerServiceWorker() {
    // El modo sin conexión solo funciona en una dirección web segura (https) o en localhost; abierta como archivo local, se omite.
    if (!('serviceWorker' in navigator))
        return;
    const secure = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if (!secure)
        return;
    // La primera vez que el service worker toma el control no hay que recargar; los cambios siguientes (versión nueva) sí.
    let controlled = !!navigator.serviceWorker.controller;
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!controlled) {
            controlled = true;
            return;
        }
        if (reloading)
            return;
        reloading = true;
        location.reload();
    });
    navigator.serviceWorker.register('./sw.js').then((reg) => {
        if (reg.waiting && navigator.serviceWorker.controller)
            showUpdateBanner(reg);
        reg.addEventListener('updatefound', () => {
            const nw = reg.installing;
            nw?.addEventListener('statechange', () => {
                if (nw.state === 'installed' && navigator.serviceWorker.controller)
                    showUpdateBanner(reg);
            });
        });
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible')
                reg.update().catch(() => undefined);
        });
    }).catch(() => undefined);
}
async function main() {
    try {
        const repo = await repo_js_1.Repo.open(new idb_js_1.IdbStore());
        (0, app_js_1.startApp)(repo);
        markHandled();
        // Pide al navegador que no borre los datos por falta de espacio (puede ignorarlo).
        (0, env_js_1.requestPersistence)();
        registerServiceWorker();
    }
    catch (e) {
        showFatal((0, types_js_1.errorMessage)(e));
    }
}
main();

};
defs["storage/idb"] = function (module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.IdbStore = void 0;
const DB_NAME = 'aguacates';
const STORE = 'kv';
const KEY = 'data';
const OPEN_TIMEOUT_MS = 10_000;
/**
 * Almacenamiento en IndexedDB del navegador (queda en este dispositivo, no se envía a ningún servidor).
 * Todo el conjunto de datos se escribe en UNA transacción: es atómico y se conserva al cerrar la app.
 */
class IdbStore {
    dbp = null;
    open() {
        if (!this.dbp) {
            this.dbp = new Promise((resolve, reject) => {
                if (typeof indexedDB === 'undefined') {
                    reject(new Error('Este navegador no permite guardar datos (IndexedDB no disponible).'));
                    return;
                }
                const fail = (e) => { this.dbp = null; reject(e); };
                // Si el navegador no responde nunca, avisamos en vez de quedarnos en «Cargando…».
                const timer = setTimeout(() => fail(new Error('El navegador no responde al abrir el almacenamiento (tiempo agotado).')), OPEN_TIMEOUT_MS);
                let req;
                try {
                    req = indexedDB.open(DB_NAME, 1);
                }
                catch (e) {
                    clearTimeout(timer);
                    fail(e);
                    return;
                }
                req.onupgradeneeded = () => {
                    if (!req.result.objectStoreNames.contains(STORE))
                        req.result.createObjectStore(STORE);
                };
                req.onsuccess = () => {
                    clearTimeout(timer);
                    const db = req.result;
                    db.onversionchange = () => db.close();
                    resolve(db);
                };
                req.onerror = () => { clearTimeout(timer); fail(req.error ?? new Error('No se pudo abrir el almacenamiento del navegador.')); };
                req.onblocked = () => { clearTimeout(timer); fail(new Error('El almacenamiento está bloqueado por otra pestaña de la app. Ciérrala y recarga.')); };
            });
        }
        return this.dbp;
    }
    async load() {
        const db = await this.open();
        return new Promise((resolve, reject) => {
            const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(KEY);
            req.onsuccess = () => resolve(req.result ?? null);
            req.onerror = () => reject(req.error);
        });
    }
    async save(data) {
        const db = await this.open();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE, 'readwrite', { durability: 'strict' });
            tx.objectStore(STORE).put(data, KEY);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error ?? new Error('No se pudo guardar.'));
            tx.onabort = () => reject(tx.error ?? new Error('No se pudo guardar (almacenamiento lleno o bloqueado).'));
        });
    }
}
exports.IdbStore = IdbStore;

};
defs["ui/app"] = function (module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.startApp = startApp;
const dom_js_1 = require("./dom.js");
const screens_js_1 = require("./screens.js");
/** Dibuja la pantalla según la dirección (#/...) y la vuelve a dibujar cuando cambian los datos. */
function startApp(repo) {
    const { build } = (0, screens_js_1.createScreens)(repo);
    const view = (0, dom_js_1.$)('#view');
    const title = (0, dom_js_1.$)('#title');
    const back = (0, dom_js_1.$)('#back');
    const right = (0, dom_js_1.$)('#right');
    let current = null;
    let lastHash = '';
    function render(scrollTop) {
        let screen;
        try {
            screen = build((0, screens_js_1.parseRoute)());
        }
        catch (e) {
            screen = { title: 'Error', tab: '', back: true, html: `<p class="empty">No se pudo mostrar la pantalla: ${(0, dom_js_1.esc)(e.message)}</p>` };
        }
        current = screen;
        title.textContent = screen.title;
        document.title = screen.title === 'Aguacates' ? 'Aguacates' : `${screen.title} · Aguacates`;
        back.hidden = !screen.back;
        right.innerHTML = screen.right ?? `<a class="icon-btn" href="#/ajustes" aria-label="Ajustes">${settingsIcon}</a>`;
        (0, dom_js_1.$$)('#tabs [data-tab]').forEach((t) => t.classList.toggle('on', t.dataset.tab === screen.tab));
        const container = document.createElement('div');
        container.className = 'stack page';
        container.innerHTML = screen.html;
        view.replaceChildren(container);
        screen.mount?.(container);
        if (scrollTop)
            window.scrollTo(0, 0);
    }
    back.addEventListener('click', () => {
        if (history.length > 1)
            history.back();
        else
            location.hash = '#/';
    });
    window.addEventListener('hashchange', () => {
        if (location.hash !== lastHash) {
            lastHash = location.hash;
            render(true);
        }
    });
    // Cualquier cambio de datos actualiza la pantalla (salvo formularios abiertos).
    repo.subscribe(() => {
        if (!current?.form)
            render(false);
    });
    lastHash = location.hash;
    render(true);
}
const settingsIcon = '<svg class="ic" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/></svg>';

};
defs["ui/dom"] = function (module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.$$ = exports.$ = exports.esc = void 0;
exports.icon = icon;
exports.openSheet = openSheet;
exports.choiceDialog = choiceDialog;
exports.confirmDialog = confirmDialog;
exports.alertDialog = alertDialog;
exports.toast = toast;
exports.saveFile = saveFile;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
exports.esc = esc;
const $ = (sel, root = document) => root.querySelector(sel);
exports.$ = $;
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
exports.$$ = $$;
const ICONS = {
    home: '<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
    list: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><circle cx="17" cy="9" r="2.5"/><path d="M17 14c2.8 0 4.5 1.9 4.5 5"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    sliders: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    chevron: '<path d="M9 5l7 7-7 7"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.5-4.5"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    download: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
    upload: '<path d="M12 16V5M7 9l5-5 5 5M5 20h14"/>',
    box: '<path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/>',
    cash: '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/>',
    person: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>',
    alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 16.5v.5"/>',
    tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.2"/>',
    phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1C10 20 4 14 4 5a1 1 0 0 1 1-1z"/>',
};
function icon(name, size = 22) {
    return `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
}
function openSheet(html) {
    const el = document.createElement('dialog');
    el.className = 'sheet';
    el.innerHTML = html;
    document.body.appendChild(el);
    el.addEventListener('close', () => el.remove());
    el.addEventListener('click', (e) => {
        if (e.target === el)
            el.close();
        else if (e.target.closest('[data-close]'))
            el.close();
    });
    el.showModal();
    return { el, close: () => el.close() };
}
function choiceDialog(title, message, choices, dismissValue) {
    return new Promise((resolve) => {
        const s = openSheet(`<h2>${(0, exports.esc)(title)}</h2><p class="pre">${(0, exports.esc)(message)}</p><div class="actions">${choices
            .map((c, i) => `<button type="button" class="btn ${c.style ?? 'secondary'}" data-i="${i}">${(0, exports.esc)(c.label)}</button>`)
            .join('')}</div>`);
        let result = dismissValue;
        s.el.addEventListener('click', (e) => {
            const b = e.target.closest('[data-i]');
            if (b) {
                result = choices[Number(b.dataset.i)].value;
                s.close();
            }
        });
        s.el.addEventListener('close', () => resolve(result));
    });
}
function confirmDialog(title, message, okLabel = 'Aceptar', danger = false) {
    return choiceDialog(title, message, [
        { label: 'Cancelar', value: false, style: 'secondary' },
        { label: okLabel, value: true, style: danger ? 'danger' : 'primary' },
    ], false);
}
function alertDialog(title, message) {
    return choiceDialog(title, message, [{ label: 'Entendido', value: undefined, style: 'primary' }], undefined);
}
let toastTimer;
function toast(msg) {
    const t = (0, exports.$)('#toast');
    if (!t)
        return;
    t.textContent = msg;
    t.classList.add('show');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => t.classList.remove('show'), 2400);
}
/* ---------- Archivos ---------- */
/** Descarga un archivo; en móvil usa el menú de compartir si existe. Devuelve false si el usuario cancela. */
async function saveFile(name, content, mime) {
    const blob = new Blob([content], { type: mime });
    const nav = navigator;
    if (matchMedia('(pointer: coarse)').matches && nav.canShare && typeof nav.share === 'function') {
        const file = new File([blob], name, { type: mime });
        if (nav.canShare({ files: [file] })) {
            try {
                await nav.share({ files: [file], title: name });
                return true;
            }
            catch (e) {
                if (e?.name === 'AbortError')
                    return false;
                // si falla el menú de compartir, se descarga normalmente
            }
        }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 15000);
    return true;
}

};
defs["ui/env"] = function (module, exports, require) {
"use strict";
/** Estado del navegador compartido por varias pantallas. */
Object.defineProperty(exports, "__esModule", { value: true });
exports.markBackupDone = exports.lastBackupAt = exports.env = void 0;
exports.isStandalone = isStandalone;
exports.requestPersistence = requestPersistence;
exports.persistenceStatus = persistenceStatus;
exports.env = {
    installEvent: null,
    onChange: () => { },
};
function isStandalone() {
    return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
}
async function requestPersistence() {
    try {
        if (!navigator.storage?.persist)
            return null;
        if (await navigator.storage.persisted())
            return true;
        return await navigator.storage.persist();
    }
    catch {
        return null;
    }
}
async function persistenceStatus() {
    try {
        if (!navigator.storage?.persisted)
            return null;
        return await navigator.storage.persisted();
    }
    catch {
        return null;
    }
}
const KEY_BACKUP = 'aguacates.ultimaCopia';
const lastBackupAt = () => {
    try {
        return localStorage.getItem(KEY_BACKUP);
    }
    catch {
        return null;
    }
};
exports.lastBackupAt = lastBackupAt;
const markBackupDone = () => {
    try {
        localStorage.setItem(KEY_BACKUP, new Date().toISOString());
    }
    catch { /* sin almacenamiento local */ }
};
exports.markBackupDone = markBackupDone;

};
defs["ui/screens"] = function (module, exports, require) {
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ui = exports.go = void 0;
exports.parseRoute = parseRoute;
exports.createScreens = createScreens;
const backup_js_1 = require("../core/backup.js");
const csv_js_1 = require("../core/csv.js");
const types_js_1 = require("../core/types.js");
const dates_js_1 = require("../domain/dates.js");
const money_js_1 = require("../domain/money.js");
const status_js_1 = require("../domain/status.js");
const text_js_1 = require("../domain/text.js");
const dom_js_1 = require("./dom.js");
const env_js_1 = require("./env.js");
function parseRoute(hash = location.hash) {
    const h = hash.replace(/^#\/?/, '');
    const [p, q = ''] = h.split('?');
    return { path: p.split('/').filter(Boolean).map(decodeURIComponent), query: new URLSearchParams(q) };
}
const go = (hash) => { location.hash = hash; };
exports.go = go;
/** Filtros y búsquedas: se recuerdan al volver atrás desde una ficha. */
exports.ui = {
    filter: 'todos',
    orderSearch: '',
    clientSearch: '',
    pendTab: 'entrega',
};
const FILTERS = [
    { key: 'todos', label: 'Todos' },
    { key: 'pend_entrega', label: 'Pendientes de entrega' },
    { key: 'parcial_entrega', label: 'Parcialmente entregados' },
    { key: 'entregados', label: 'Entregados' },
    { key: 'no_pagados', label: 'No pagados' },
    { key: 'pago_parcial', label: 'Pagos parciales' },
    { key: 'pagados', label: 'Pagados' },
];
const deliveryTone = (s) => (s === 'pendiente' ? 'red' : s === 'parcial' ? 'orange' : 'green');
const paymentTone = (s) => (s === 'no_pagado' ? 'red' : s === 'parcial' ? 'orange' : 'green');
const badge = (label, tone) => `<span class="badge ${tone}">${(0, dom_js_1.esc)(label)}</span>`;
const deliveryBadge = (s) => badge(status_js_1.DELIVERY_LABEL[s], deliveryTone(s));
const paymentBadge = (s) => badge(status_js_1.PAYMENT_LABEL[s], paymentTone(s));
const kv = (label, value, tone) => `<div class="kv"><span class="k">${(0, dom_js_1.esc)(label)}</span><span class="v ${tone ?? ''}">${(0, dom_js_1.esc)(value)}</span></div>`;
const stat = (label, value, tone, ic) => `<div class="stat"><div class="stat-l ${tone}">${(0, dom_js_1.icon)(ic, 16)}<span>${(0, dom_js_1.esc)(label)}</span></div><div class="stat-v ${tone}">${(0, dom_js_1.esc)(value)}</div></div>`;
const empty = (text) => `<p class="empty">${(0, dom_js_1.esc)(text)}</p>`;
const section = (title, right = '') => `<div class="section-title"><span>${(0, dom_js_1.esc)(title.toUpperCase())}</span>${right}</div>`;
const progress = (value, max, tone) => {
    const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 100;
    return `<div class="progress"><div class="${tone}" style="width:${pct}%"></div></div>`;
};
function orderCard(o, showCustomer = true) {
    return `<a class="card order" href="#/pedido/${o.id}">
    <div class="row between"><strong class="name">${(0, dom_js_1.esc)(showCustomer ? o.customerName : `Pedido ${o.id}`)}</strong>
      <span class="muted small">${showCustomer ? `#${o.id} · ` : `${(0, dom_js_1.esc)(o.campaignName)} · `}${(0, dates_js_1.isoToDisplay)(o.orderDate)}</span></div>
    <div class="kvs">${kv('Encargados', (0, money_js_1.formatKg)(o.kgOrderedG))}${kv('Entregados', (0, money_js_1.formatKg)(o.deliveredG))}${kv('Pendientes', (0, money_js_1.formatKg)(o.pendingG), o.pendingG > 0 ? 'red' : 'green')}</div>
    <div class="kvs">${kv('Importe total', (0, money_js_1.formatEuros)(o.totalCents))}${kv('Importe pendiente', (0, money_js_1.formatEuros)(o.pendingCents), o.pendingCents > 0 ? 'red' : 'green')}<span></span></div>
    <div class="badges">${deliveryBadge(o.deliveryStatus)}${paymentBadge(o.paymentStatus)}</div></a>`;
}
/** Enlaza botones con `data-act="nombre"` a funciones. */
function onAct(root, handlers) {
    root.addEventListener('click', (e) => {
        const el = e.target.closest('[data-act]');
        if (!el || !root.contains(el))
            return;
        const fn = handlers[el.dataset.act];
        if (fn) {
            e.preventDefault();
            Promise.resolve(fn(el)).catch((err) => (0, dom_js_1.alertDialog)('Ha ocurrido un error', (0, types_js_1.errorMessage)(err)));
        }
    });
}
const BACKUP_REMINDER_DAYS = 14;
/* ====================================================================== */
function createScreens(repo) {
    /* ---------- Hojas modales con lógica ---------- */
    async function saveCustomerFlow(input, editId) {
        try {
            if (editId) {
                await repo.updateCustomer(editId, input);
                return editId;
            }
            return await repo.createCustomer(input);
        }
        catch (e) {
            if (!(0, types_js_1.isAppError)(e, 'DUPLICATE_CUSTOMER'))
                throw e;
            const choice = await (0, dom_js_1.choiceDialog)('Posible cliente duplicado', e.message, [
                { label: 'Ver el cliente existente', value: 'ver', style: 'secondary' },
                { label: 'Guardar igualmente', value: 'guardar', style: 'primary' },
                { label: 'Cancelar', value: 'cancel', style: 'secondary' },
            ], 'cancel');
            if (choice === 'cancel')
                return null;
            if (choice === 'ver') {
                (0, exports.go)(`#/cliente/${e.data.existing.id}`);
                return 'ver';
            }
            return editId
                ? (await repo.updateCustomer(editId, input, { allowDuplicate: true }), editId)
                : repo.createCustomer(input, { allowDuplicate: true });
        }
    }
    function pickCustomer() {
        return new Promise((resolve) => {
            const s = (0, dom_js_1.openSheet)(`
        <div class="sheet-head"><h2>Elegir cliente</h2><button type="button" class="link" data-close>Cerrar</button></div>
        <button type="button" class="btn secondary" id="newc">${(0, dom_js_1.icon)('plus', 18)} Crear cliente nuevo</button>
        <form id="newform" class="stack card" hidden novalidate>
          <div class="field"><label for="nf">Nombre</label><input id="nf" autocomplete="off"></div>
          <div class="field"><label for="nl">Apellidos</label><input id="nl" autocomplete="off"></div>
          <div class="field"><label for="np">Teléfono (opcional)</label><input id="np" inputmode="tel" autocomplete="off"></div>
          <button type="submit" class="btn">Guardar y elegir</button>
        </form>
        <input id="q" class="search" type="search" placeholder="Buscar por nombre o apellidos" autocomplete="off">
        <div id="clist" class="stack"></div>`);
            let result = null;
            const list = (0, dom_js_1.$)('#clist', s.el);
            const draw = () => {
                const items = repo.listCustomers((0, dom_js_1.$)('#q', s.el).value);
                list.innerHTML = items.length
                    ? items.map((c) => `<button type="button" class="card pickitem" data-id="${c.id}"><strong>${(0, dom_js_1.esc)(c.fullName)}</strong>${c.phone ? `<span class="muted small">${(0, dom_js_1.esc)(c.phone)}</span>` : ''}</button>`).join('')
                    : empty('No hay clientes. Crea uno nuevo.');
            };
            draw();
            (0, dom_js_1.$)('#q', s.el).addEventListener('input', draw);
            list.addEventListener('click', (e) => {
                const b = e.target.closest('[data-id]');
                if (b) {
                    result = Number(b.dataset.id);
                    s.close();
                }
            });
            (0, dom_js_1.$)('#newc', s.el).addEventListener('click', () => {
                const f = (0, dom_js_1.$)('#newform', s.el);
                f.hidden = !f.hidden;
                if (!f.hidden)
                    (0, dom_js_1.$)('#nf', s.el).focus();
            });
            let saving = false;
            (0, dom_js_1.$)('#newform', s.el).addEventListener('submit', async (e) => {
                e.preventDefault();
                if (saving)
                    return;
                saving = true;
                try {
                    const v = (id) => (0, dom_js_1.$)(id, s.el).value;
                    const r = await saveCustomerFlow({ firstName: v('#nf'), lastName: v('#nl'), phone: v('#np'), notes: '' }, null);
                    if (typeof r === 'number') {
                        result = r;
                        s.close();
                    }
                    else if (r === 'ver')
                        s.close();
                }
                catch (err) {
                    await (0, dom_js_1.alertDialog)('No se pudo guardar', (0, types_js_1.errorMessage)(err));
                }
                finally {
                    saving = false;
                }
            });
            s.el.addEventListener('close', () => resolve(result));
        });
    }
    function openMovement(kind, o) {
        const isDel = kind === 'delivery';
        const def = isDel ? (o.pendingG > 0 ? (0, money_js_1.gramsToInput)(o.pendingG) : '') : (o.pendingCents > 0 ? (0, money_js_1.centsToInput)(o.pendingCents) : '');
        const s = (0, dom_js_1.openSheet)(`
      <h2>${isDel ? 'Registrar entrega' : 'Registrar pago'}</h2>
      <p class="muted">${(0, dom_js_1.esc)(o.customerName)} · Pedido ${o.id}</p>
      <form id="mf" class="stack" novalidate>
        <div class="field"><label for="amt">${isDel ? 'Kilos entregados (kg)' : 'Importe (€)'}</label>
          <input id="amt" inputmode="decimal" autocomplete="off" value="${(0, dom_js_1.esc)(def)}"></div>
        <div class="field"><label for="date">Fecha (DD/MM/AAAA)</label>
          <input id="date" inputmode="numeric" autocomplete="off" value="${(0, dates_js_1.isoToDisplay)((0, dates_js_1.todayIso)())}"></div>
        ${isDel ? '' : `<div class="field"><label>Método de pago</label><div class="chips wrap">${status_js_1.PAYMENT_METHODS.map((m, i) => `<label class="chip"><input type="radio" name="m" value="${m}" ${i === 0 ? 'checked' : ''}><span>${status_js_1.METHOD_LABEL[m]}</span></label>`).join('')}</div></div>`}
        <p class="error" id="err" hidden></p>
        <button type="submit" class="btn" id="save">${(0, dom_js_1.icon)('check', 18)} Guardar</button>
        <button type="button" class="btn secondary" data-close>Cancelar</button>
      </form>`);
        const amt = (0, dom_js_1.$)('#amt', s.el);
        amt.select();
        const err = (0, dom_js_1.$)('#err', s.el);
        const fail = (m) => { err.textContent = m; err.hidden = false; };
        let saving = false;
        (0, dom_js_1.$)('#mf', s.el).addEventListener('submit', async (e) => {
            e.preventDefault();
            if (saving)
                return;
            const units = isDel ? (0, money_js_1.parseKgToGrams)(amt.value) : (0, money_js_1.parseEurosToCents)(amt.value);
            if (units === null || units <= 0)
                return fail(isDel ? 'Introduce unos kilos válidos, mayores que cero.' : 'Introduce un importe válido, mayor que cero.');
            const date = (0, dates_js_1.displayToIso)((0, dom_js_1.$)('#date', s.el).value);
            if (!date)
                return fail('La fecha no es válida. Usa DD/MM/AAAA.');
            const method = ((0, dom_js_1.$)('input[name="m"]:checked', s.el)?.value ?? 'efectivo');
            err.hidden = true;
            saving = true;
            try {
                const run = (allowExcess) => isDel
                    ? repo.addDelivery({ orderId: o.id, kgG: units, date, allowExcess })
                    : repo.addPayment({ orderId: o.id, amountCents: units, date, method, allowExcess });
                try {
                    await run(false);
                }
                catch (ex) {
                    if (!(0, types_js_1.isAppError)(ex, 'EXCEEDS'))
                        throw ex;
                    const ok = await (0, dom_js_1.confirmDialog)(isDel ? 'Entrega superior a lo encargado' : 'Pago superior a la deuda', isDel
                        ? `Con esta entrega superas lo encargado en ${(0, money_js_1.formatKg)(ex.data.excess)}. ¿Registrarla igualmente?`
                        : `Con este pago superas la deuda pendiente en ${(0, money_js_1.formatEuros)(ex.data.excess)}. ¿Registrarlo igualmente?`, 'Registrar');
                    if (!ok)
                        return;
                    await run(true);
                }
                (0, dom_js_1.toast)(isDel ? 'Entrega registrada' : 'Pago registrado');
                s.close();
            }
            catch (ex) {
                fail((0, types_js_1.errorMessage)(ex));
            }
            finally {
                saving = false;
            }
        });
    }
    /* ---------- Pantallas ---------- */
    const notFound = (what) => ({ title: what, tab: '', back: true, html: empty(`${what}: no existe.`) });
    function inicio() {
        const camp = repo.activeCampaign();
        const campaigns = repo.listCampaigns();
        const d = repo.dashboard(camp.id);
        const days = (0, env_js_1.lastBackupAt)() ? (0, dates_js_1.daysSince)((0, env_js_1.lastBackupAt)()) : Infinity;
        const hasData = repo.snapshot().orders.length > 0;
        const reminder = hasData && days >= BACKUP_REMINDER_DAYS
            ? `<a class="notice" href="#/ajustes">${(0, dom_js_1.icon)('download', 20)}<span><strong>Haz una copia de seguridad.</strong> ${days === Infinity ? 'Todavía no has hecho ninguna.' : `Última hace ${days} días.`}</span></a>`
            : '';
        return {
            title: 'Aguacates', tab: 'inicio',
            html: `${reminder}
        <div><div class="label">CAMPAÑA</div><div class="chips scroll" id="campchips">${campaigns.map((c) => `<button type="button" class="chip-btn ${c.id === camp.id ? 'on' : ''}" data-act="campana" data-id="${c.id}">${(0, dom_js_1.esc)(c.name)}</button>`).join('')}</div></div>
        <div class="stats">
          ${stat('KG ENCARGADOS', (0, money_js_1.formatKg)(d.kgOrderedG), 'primary', 'box')}
          ${stat('KG ENTREGADOS', (0, money_js_1.formatKg)(d.kgDeliveredG), 'green', 'check')}
          ${stat('KG PENDIENTES', (0, money_js_1.formatKg)(d.kgPendingG), 'red', 'clock')}
          ${stat('VENTAS TOTALES', (0, money_js_1.formatEuros)(d.salesCents), 'primary', 'tag')}
          ${stat('DINERO COBRADO', (0, money_js_1.formatEuros)(d.collectedCents), 'green', 'cash')}
          ${stat('DINERO PENDIENTE', (0, money_js_1.formatEuros)(d.pendingCents), 'red', 'alert')}
        </div>
        <a class="btn" href="#/pedido/nuevo">${(0, dom_js_1.icon)('plus', 20)} Nuevo pedido</a>
        <div class="row gap"><a class="btn secondary grow" href="#/cliente/nuevo">${(0, dom_js_1.icon)('person', 18)} Nuevo cliente</a>
          <a class="btn secondary grow" href="#/pendientes">${(0, dom_js_1.icon)('clock', 18)} Ver pendientes</a></div>
        ${section('Últimos pedidos')}
        ${d.recent.length ? d.recent.map((o) => orderCard(o)).join('') : empty('Todavía no hay pedidos en esta campaña.')}
        ${section('Pedidos pendientes')}
        ${d.pendingOrders.length ? d.pendingOrders.map((o) => orderCard(o)).join('') : empty('No hay nada pendiente. ¡Todo al día!')}
        ${section('Clientes con deuda')}
        ${d.debtors.length ? d.debtors.map((c) => `<a class="card row between" href="#/cliente/${c.customerId}"><strong class="name">${(0, dom_js_1.esc)(c.name)}</strong><strong class="red">${(0, money_js_1.formatEuros)(c.debtCents)}</strong></a>`).join('') : empty('Ningún cliente te debe dinero.')}`,
            mount: (root) => onAct(root, { campana: async (el) => { await repo.setActiveCampaign(Number(el.dataset.id)); } }),
        };
    }
    function pedidos() {
        const camp = repo.activeCampaign();
        const list = () => {
            const orders = repo.listOrders({ campaignId: camp.id, filter: exports.ui.filter, search: exports.ui.orderSearch });
            return orders.length ? orders.map((o) => orderCard(o)).join('') : empty('No hay pedidos con estos criterios.');
        };
        return {
            title: 'Pedidos', tab: 'pedidos',
            html: `<div class="label">CAMPAÑA ${(0, dom_js_1.esc)(camp.name)}</div>
        <div class="searchbox">${(0, dom_js_1.icon)('search', 18)}<input id="q" type="search" placeholder="Buscar por nombre y apellidos" autocomplete="off" value="${(0, dom_js_1.esc)(exports.ui.orderSearch)}"></div>
        <div class="chips scroll">${FILTERS.map((f) => `<button type="button" class="chip-btn ${exports.ui.filter === f.key ? 'on' : ''}" data-act="filtro" data-id="${f.key}">${f.label}</button>`).join('')}</div>
        <div id="list" class="stack">${list()}</div>`,
            mount: (root) => {
                (0, dom_js_1.$)('#q', root).addEventListener('input', (e) => {
                    exports.ui.orderSearch = e.target.value;
                    (0, dom_js_1.$)('#list', root).innerHTML = list();
                });
                onAct(root, {
                    filtro: (el) => {
                        exports.ui.filter = el.dataset.id;
                        (0, dom_js_1.$$)('[data-act="filtro"]', root).forEach((b) => b.classList.toggle('on', b === el));
                        (0, dom_js_1.$)('#list', root).innerHTML = list();
                    },
                });
            },
        };
    }
    function clientes() {
        const list = () => {
            const items = repo.listCustomers(exports.ui.clientSearch);
            return items.length
                ? items.map((c) => `<a class="card row between" href="#/cliente/${c.id}">
            <span class="grow"><strong class="name">${(0, dom_js_1.esc)(c.fullName)}</strong><br><span class="muted small">${(0, dom_js_1.esc)(c.phone ?? 'Sin teléfono')} · ${c.orderCount} ${c.orderCount === 1 ? 'pedido' : 'pedidos'}</span></span>
            ${c.debtCents > 0 ? `<strong class="red">${(0, money_js_1.formatEuros)(c.debtCents)}</strong>` : `<span class="green">${(0, dom_js_1.icon)('check', 22)}</span>`}</a>`).join('')
                : empty('Todavía no hay clientes. Crea el primero con «Nuevo cliente».');
        };
        return {
            title: 'Clientes', tab: 'clientes',
            html: `<a class="btn" href="#/cliente/nuevo">${(0, dom_js_1.icon)('person', 18)} Nuevo cliente</a>
        <div class="searchbox">${(0, dom_js_1.icon)('search', 18)}<input id="q" type="search" placeholder="Buscar cliente" autocomplete="off" value="${(0, dom_js_1.esc)(exports.ui.clientSearch)}"></div>
        <div id="list" class="stack">${list()}</div>`,
            mount: (root) => (0, dom_js_1.$)('#q', root).addEventListener('input', (e) => {
                exports.ui.clientSearch = e.target.value;
                (0, dom_js_1.$)('#list', root).innerHTML = list();
            }),
        };
    }
    function pendientes() {
        const camp = repo.activeCampaign();
        const p = repo.pendings(camp.id);
        const entrega = `<div class="card total red-bg"><span class="muted small">TOTAL PENDIENTE DE ENTREGAR</span><strong class="big red">${(0, money_js_1.formatKg)(p.totalPendingG)}</strong></div>
      ${p.deliveries.length ? p.deliveries.map((o) => `<a class="card order" href="#/pedido/${o.id}">
        <div class="row between"><strong class="name">${(0, dom_js_1.esc)(o.customerName)}</strong><span class="muted">Pedido #${o.id}</span></div>
        <div class="kvs">${kv('Encargados', (0, money_js_1.formatKg)(o.kgOrderedG))}${kv('Entregados', (0, money_js_1.formatKg)(o.deliveredG))}${kv('Pendientes', (0, money_js_1.formatKg)(o.pendingG), 'red')}</div></a>`).join('') : empty('No hay entregas pendientes.')}`;
        const cobro = `<div class="card total red-bg"><span class="muted small">TOTAL PENDIENTE DE COBRAR</span><strong class="big red">${(0, money_js_1.formatEuros)(p.totalPendingCents)}</strong></div>
      ${p.collections.length ? p.collections.map((o) => `<a class="card order" href="#/pedido/${o.id}">
        <div class="row between"><strong class="name">${(0, dom_js_1.esc)(o.customerName)}</strong><span class="muted">Pedido #${o.id}</span></div>
        <div class="kvs">${kv('Importe total', (0, money_js_1.formatEuros)(o.totalCents))}${kv('Cobrado', (0, money_js_1.formatEuros)(o.paidCents), 'green')}${kv('Pendiente', (0, money_js_1.formatEuros)(o.pendingCents), 'red')}</div></a>`).join('') : empty('No te debe nadie. ¡Todo cobrado!')}`;
        return {
            title: 'Pendientes', tab: 'pendientes',
            html: `<div class="label">CAMPAÑA ${(0, dom_js_1.esc)(camp.name)}</div>
        <div class="segment">
          <button type="button" class="${exports.ui.pendTab === 'entrega' ? 'on' : ''}" data-act="ptab" data-id="entrega">DE ENTREGA (${p.deliveries.length})</button>
          <button type="button" class="${exports.ui.pendTab === 'cobro' ? 'on' : ''}" data-act="ptab" data-id="cobro">DE COBRO (${p.collections.length})</button>
        </div>
        <div id="pbody" class="stack">${exports.ui.pendTab === 'entrega' ? entrega : cobro}</div>`,
            mount: (root) => onAct(root, {
                ptab: (el) => {
                    exports.ui.pendTab = el.dataset.id;
                    (0, dom_js_1.$$)('[data-act="ptab"]', root).forEach((b) => b.classList.toggle('on', b === el));
                    (0, dom_js_1.$)('#pbody', root).innerHTML = exports.ui.pendTab === 'entrega' ? entrega : cobro;
                },
            }),
        };
    }
    function clienteFicha(id) {
        const c = repo.getCustomer(id);
        if (!c)
            return notFound('Cliente');
        const s = repo.customerSummary(id);
        const name = (0, text_js_1.fullName)(c.firstName, c.lastName);
        return {
            title: name, tab: 'clientes', back: true,
            html: `<div class="card stack-s"><h2 class="h2">${(0, dom_js_1.esc)(name)}</h2>
          <div class="muted">${(0, dom_js_1.icon)('phone', 16)} ${(0, dom_js_1.esc)(c.phone ?? 'Sin teléfono')}</div>
          ${c.notes ? `<p class="pre">${(0, dom_js_1.esc)(c.notes)}</p>` : ''}</div>
        <div class="stats">
          ${stat('KG ENCARGADOS', (0, money_js_1.formatKg)(s.kgOrderedG), 'primary', 'box')}
          ${stat('KG ENTREGADOS', (0, money_js_1.formatKg)(s.kgDeliveredG), 'green', 'check')}
          ${stat('TOTAL COMPRADO', (0, money_js_1.formatEuros)(s.totalCents), 'primary', 'tag')}
          ${stat('DEUDA PENDIENTE', (0, money_js_1.formatEuros)(s.debtCents), s.debtCents > 0 ? 'red' : 'green', 'alert')}
        </div>
        <a class="btn" href="#/pedido/nuevo?cliente=${id}">${(0, dom_js_1.icon)('plus', 20)} Nuevo pedido para este cliente</a>
        <a class="btn secondary" href="#/cliente/${id}/editar">${(0, dom_js_1.icon)('edit', 18)} Editar cliente</a>
        ${section('Histórico de pedidos')}
        ${s.orders.length ? s.orders.map((o) => orderCard(o, false)).join('') : empty('Este cliente todavía no tiene pedidos.')}
        ${s.orders.length === 0 ? `<button type="button" class="btn danger" data-act="borrar">${(0, dom_js_1.icon)('trash', 18)} Borrar cliente</button>` : ''}`,
            mount: (root) => onAct(root, {
                borrar: async () => {
                    if (!(await (0, dom_js_1.confirmDialog)('Borrar cliente', `¿Borrar a ${name}?`, 'Borrar', true)))
                        return;
                    await repo.deleteCustomer(id);
                    (0, dom_js_1.toast)('Cliente borrado');
                    (0, exports.go)('#/clientes');
                },
            }),
        };
    }
    function clienteForm(editId) {
        const c = editId ? repo.getCustomer(editId) : null;
        if (editId && !c)
            return notFound('Cliente');
        return {
            title: editId ? 'Editar cliente' : 'Nuevo cliente', tab: 'clientes', back: true, form: true,
            html: `<form id="f" class="stack" novalidate>
        <div class="field"><label for="nombre">Nombre</label><input id="nombre" autocomplete="off" autocapitalize="words" value="${(0, dom_js_1.esc)(c?.firstName)}"></div>
        <div class="field"><label for="apellidos">Apellidos</label><input id="apellidos" autocomplete="off" autocapitalize="words" value="${(0, dom_js_1.esc)(c?.lastName)}"></div>
        <div class="field"><label for="tel">Teléfono (opcional)</label><input id="tel" inputmode="tel" autocomplete="off" value="${(0, dom_js_1.esc)(c?.phone)}"></div>
        <div class="field"><label for="obs">Observaciones (opcional)</label><textarea id="obs" rows="3">${(0, dom_js_1.esc)(c?.notes)}</textarea></div>
        <button class="btn" type="submit">${(0, dom_js_1.icon)('check', 18)} Guardar cliente</button></form>`,
            mount: (root) => {
                let saving = false;
                (0, dom_js_1.$)('#f', root).addEventListener('submit', async (e) => {
                    e.preventDefault();
                    if (saving)
                        return;
                    saving = true;
                    try {
                        const v = (id) => (0, dom_js_1.$)(id, root).value;
                        const r = await saveCustomerFlow({ firstName: v('#nombre'), lastName: v('#apellidos'), phone: v('#tel'), notes: v('#obs') }, editId);
                        if (typeof r === 'number') {
                            (0, dom_js_1.toast)('Cliente guardado');
                            if (!editId)
                                location.replace(`#/cliente/${r}`);
                            else
                                history.back();
                        }
                    }
                    catch (err) {
                        await (0, dom_js_1.alertDialog)('No se pudo guardar', (0, types_js_1.errorMessage)(err));
                    }
                    finally {
                        saving = false;
                    }
                });
            },
        };
    }
    function pedidoFicha(id) {
        const o = repo.getOrder(id);
        if (!o)
            return notFound('Pedido');
        const deliveries = repo.listDeliveries(id);
        const payments = repo.listPayments(id);
        const canDelete = deliveries.length === 0 && payments.length === 0;
        return {
            title: `Pedido ${o.id}`, tab: '', back: true,
            right: `<a class="icon-btn" href="#/pedido/${o.id}/editar" aria-label="Editar pedido">${(0, dom_js_1.icon)('edit')}</a>`,
            html: `<div class="card stack-s">
          <a class="h2 link-strong" href="#/cliente/${o.customerId}">${(0, dom_js_1.esc)(o.customerName)}</a>
          <div class="muted small">Pedido nº ${o.id} · ${(0, dates_js_1.isoToDisplay)(o.orderDate)} · Campaña ${(0, dom_js_1.esc)(o.campaignName)}</div>
          <div class="kvs">${kv('Kilos encargados', (0, money_js_1.formatKg)(o.kgOrderedG))}${kv('Precio por kg', (0, money_js_1.formatEuros)(o.priceCentsPerKg))}${kv('Importe total', (0, money_js_1.formatEuros)(o.totalCents))}</div>
          ${o.notes ? `<p class="pre">${(0, dom_js_1.esc)(o.notes)}</p>` : ''}</div>
        ${section('Entregas', deliveryBadge(o.deliveryStatus))}
        <div class="card stack-s">
          <div class="kvs">${kv('Encargados', (0, money_js_1.formatKg)(o.kgOrderedG))}${kv('Entregados', (0, money_js_1.formatKg)(o.deliveredG), 'green')}${kv('Pendientes', (0, money_js_1.formatKg)(o.pendingG), o.pendingG > 0 ? 'red' : 'green')}</div>
          ${progress(o.deliveredG, o.kgOrderedG, o.deliveryStatus === 'entregado' ? 'green' : 'orange')}
          ${deliveries.length ? deliveries.map((d) => `<div class="move"><span class="muted">${(0, dates_js_1.isoToDisplay)(d.deliveredAt)}</span><strong>${(0, money_js_1.formatKg)(d.kgG)}</strong>
            <button type="button" class="icon-btn quiet" data-act="del-entrega" data-id="${d.id}" data-kg="${d.kgG}" aria-label="Borrar entrega">${(0, dom_js_1.icon)('trash', 20)}</button></div>`).join('') : '<p class="muted">Todavía no hay entregas.</p>'}
        </div>
        <button type="button" class="btn" data-act="entrega">${(0, dom_js_1.icon)('box', 18)} Registrar entrega</button>
        ${section('Pagos', paymentBadge(o.paymentStatus))}
        <div class="card stack-s">
          <div class="kvs">${kv('Importe total', (0, money_js_1.formatEuros)(o.totalCents))}${kv('Cobrado', (0, money_js_1.formatEuros)(o.paidCents), 'green')}${kv('Pendiente', (0, money_js_1.formatEuros)(o.pendingCents), o.pendingCents > 0 ? 'red' : 'green')}</div>
          ${progress(o.paidCents, o.totalCents, o.paymentStatus === 'pagado' ? 'green' : 'orange')}
          ${payments.length ? payments.map((p) => `<div class="move"><span class="muted">${(0, dates_js_1.isoToDisplay)(p.paidAt)}</span><strong>${(0, money_js_1.formatEuros)(p.amountCents)} <span class="muted normal">· ${status_js_1.METHOD_LABEL[p.method]}</span></strong>
            <button type="button" class="icon-btn quiet" data-act="del-pago" data-id="${p.id}" data-cents="${p.amountCents}" aria-label="Borrar pago">${(0, dom_js_1.icon)('trash', 20)}</button></div>`).join('') : '<p class="muted">Todavía no hay pagos.</p>'}
        </div>
        <button type="button" class="btn" data-act="pago">${(0, dom_js_1.icon)('cash', 18)} Registrar pago</button>
        ${canDelete ? `<button type="button" class="btn danger" data-act="borrar">${(0, dom_js_1.icon)('trash', 18)} Borrar pedido</button>` : ''}`,
            mount: (root) => onAct(root, {
                entrega: () => openMovement('delivery', repo.getOrder(id)),
                pago: () => openMovement('payment', repo.getOrder(id)),
                'del-entrega': async (el) => {
                    if (!(await (0, dom_js_1.confirmDialog)('Borrar entrega', `¿Borrar la entrega de ${(0, money_js_1.formatKg)(Number(el.dataset.kg))}? Hazlo solo si te equivocaste al anotarla.`, 'Borrar', true)))
                        return;
                    await repo.deleteDelivery(Number(el.dataset.id));
                },
                'del-pago': async (el) => {
                    if (!(await (0, dom_js_1.confirmDialog)('Borrar pago', `¿Borrar el pago de ${(0, money_js_1.formatEuros)(Number(el.dataset.cents))}? Hazlo solo si te equivocaste al anotarlo.`, 'Borrar', true)))
                        return;
                    await repo.deletePayment(Number(el.dataset.id));
                },
                borrar: async () => {
                    if (!(await (0, dom_js_1.confirmDialog)('Borrar pedido', `¿Borrar el pedido ${id}?`, 'Borrar', true)))
                        return;
                    await repo.deleteOrder(id);
                    (0, dom_js_1.toast)('Pedido borrado');
                    (0, exports.go)('#/pedidos');
                },
            }),
        };
    }
    function pedidoForm(editId, preCustomer) {
        const existing = editId ? repo.getOrder(editId) : null;
        if (editId && !existing)
            return notFound('Pedido');
        let customerId = existing?.customerId ?? preCustomer;
        const campaigns = repo.listCampaigns();
        const campId = existing?.campaignId ?? repo.activeCampaign().id;
        const last = repo.lastPriceCents();
        const priceVal = existing ? (0, money_js_1.centsToInput)(existing.priceCentsPerKg) : last !== null ? (0, money_js_1.centsToInput)(last) : '';
        return {
            title: editId ? `Editar pedido ${editId}` : 'Nuevo pedido', tab: '', back: true, form: true,
            html: `<form id="f" class="stack" novalidate>
        <div class="field"><label>Cliente</label>
          <button type="button" class="card pick" id="pick"><span id="cname" class="muted">Elegir cliente</span>${(0, dom_js_1.icon)('chevron', 20)}</button></div>
        <div class="field"><label for="camp">Campaña</label>
          <select id="camp">${campaigns.map((c) => `<option value="${c.id}" ${c.id === campId ? 'selected' : ''}>${(0, dom_js_1.esc)(c.name)}</option>`).join('')}</select></div>
        <div class="field"><label for="fecha">Fecha del pedido (DD/MM/AAAA)</label>
          <input id="fecha" inputmode="numeric" autocomplete="off" value="${(0, dates_js_1.isoToDisplay)(existing?.orderDate ?? (0, dates_js_1.todayIso)())}"></div>
        <div class="field"><label for="kg">Kilos encargados (kg)</label>
          <input id="kg" inputmode="decimal" autocomplete="off" placeholder="30" value="${existing ? (0, dom_js_1.esc)((0, money_js_1.gramsToInput)(existing.kgOrderedG)) : ''}"></div>
        <div class="field"><label for="precio">Precio por kilogramo (€/kg)</label>
          <input id="precio" inputmode="decimal" autocomplete="off" placeholder="3,00" value="${(0, dom_js_1.esc)(priceVal)}"></div>
        <div class="card total green-bg"><span class="muted small">IMPORTE TOTAL</span><strong class="big" id="total">—</strong></div>
        <div class="field"><label for="obs">Observaciones (opcional)</label><textarea id="obs" rows="3">${(0, dom_js_1.esc)(existing?.notes)}</textarea></div>
        <button class="btn" type="submit" id="save">${(0, dom_js_1.icon)('check', 18)} ${editId ? 'Guardar cambios' : 'Crear pedido'}</button></form>`,
            mount: (root) => {
                const kgEl = (0, dom_js_1.$)('#kg', root);
                const prEl = (0, dom_js_1.$)('#precio', root);
                const showCustomer = () => {
                    const c = customerId ? repo.getCustomer(customerId) : null;
                    const el = (0, dom_js_1.$)('#cname', root);
                    el.textContent = c ? (0, text_js_1.fullName)(c.firstName, c.lastName) : 'Elegir cliente';
                    el.className = c ? 'strong' : 'muted';
                };
                const showTotal = () => {
                    const kg = (0, money_js_1.parseKgToGrams)(kgEl.value);
                    const pr = (0, money_js_1.parseEurosToCents)(prEl.value);
                    (0, dom_js_1.$)('#total', root).textContent = kg && kg > 0 && pr !== null ? (0, money_js_1.formatEuros)((0, money_js_1.calcTotalCents)(kg, pr)) : '—';
                };
                showCustomer();
                showTotal();
                kgEl.addEventListener('input', showTotal);
                prEl.addEventListener('input', showTotal);
                (0, dom_js_1.$)('#pick', root).addEventListener('click', async () => {
                    const picked = await pickCustomer();
                    if (picked) {
                        customerId = picked;
                        showCustomer();
                    }
                });
                let saving = false;
                (0, dom_js_1.$)('#f', root).addEventListener('submit', async (e) => {
                    e.preventDefault();
                    if (saving)
                        return;
                    if (!customerId)
                        return void (0, dom_js_1.alertDialog)('Falta el cliente', 'Elige un cliente para el pedido.');
                    const kg = (0, money_js_1.parseKgToGrams)(kgEl.value);
                    if (!kg || kg <= 0)
                        return void (0, dom_js_1.alertDialog)('Kilos no válidos', 'Introduce los kilos encargados (mayores que cero).');
                    const pr = (0, money_js_1.parseEurosToCents)(prEl.value);
                    if (pr === null)
                        return void (0, dom_js_1.alertDialog)('Precio no válido', 'Introduce el precio por kilo, por ejemplo 3,50.');
                    const date = (0, dates_js_1.displayToIso)((0, dom_js_1.$)('#fecha', root).value);
                    if (!date)
                        return void (0, dom_js_1.alertDialog)('Fecha no válida', 'Usa el formato DD/MM/AAAA.');
                    const input = {
                        customerId, campaignId: Number((0, dom_js_1.$)('#camp', root).value), orderDate: date,
                        kgOrderedG: kg, priceCentsPerKg: pr, notes: (0, dom_js_1.$)('#obs', root).value,
                    };
                    saving = true;
                    try {
                        if (editId) {
                            await repo.updateOrder(editId, input);
                            (0, dom_js_1.toast)('Pedido actualizado');
                            history.back();
                        }
                        else {
                            const id = await repo.createOrder(input);
                            (0, dom_js_1.toast)(`Pedido ${id} creado`);
                            location.replace(`#/pedido/${id}`);
                        }
                    }
                    catch (err) {
                        await (0, dom_js_1.alertDialog)('No se pudo guardar', (0, types_js_1.errorMessage)(err));
                    }
                    finally {
                        saving = false;
                    }
                });
            },
        };
    }
    function ajustes() {
        const camp = repo.activeCampaign();
        const campaigns = repo.listCampaigns();
        const lb = (0, env_js_1.lastBackupAt)();
        return {
            title: 'Ajustes', tab: '', back: true, right: ' ',
            html: `${section('Campañas')}
        <div class="card stack">
          <div>Campaña activa: <strong>${(0, dom_js_1.esc)(camp.name)}</strong></div>
          <div class="chips wrap">${campaigns.map((c) => `<button type="button" class="chip-btn ${c.id === camp.id ? 'on' : ''}" data-act="campana" data-id="${c.id}">${(0, dom_js_1.esc)(c.name)}</button>`).join('')}</div>
          <div class="field"><input id="newcamp" placeholder="Nombre de la nueva campaña (ej. ${(0, dom_js_1.esc)(repo.suggestNextCampaignName() || '2027-2028')})" autocomplete="off"></div>
          <button type="button" class="btn" data-act="nueva-campana">${(0, dom_js_1.icon)('plus', 18)} Crear campaña nueva</button>
        </div>
        ${section('Exportar a Excel')}
        <div class="card stack"><p class="muted">Pedidos de la campaña ${(0, dom_js_1.esc)(camp.name)} en un archivo CSV que se abre con Excel.</p>
          <button type="button" class="btn" data-act="csv">${(0, dom_js_1.icon)('download', 18)} Exportar pedidos (CSV)</button></div>
        ${section('Copia de seguridad')}
        <div class="card stack"><p class="muted">Tus datos están solo en este navegador. Guarda de vez en cuando una copia (clientes, campañas, pedidos, entregas y pagos) en Drive, Archivos o el correo.</p>
          <p class="small" id="lastbk">${lb ? `Última copia: ${(0, dates_js_1.isoToDisplay)(lb.slice(0, 10))}` : 'Todavía no has hecho ninguna copia.'}</p>
          <button type="button" class="btn" data-act="backup">${(0, dom_js_1.icon)('download', 18)} Exportar copia de seguridad</button>
          <button type="button" class="btn secondary" data-act="restore">${(0, dom_js_1.icon)('upload', 18)} Restaurar copia de seguridad</button>
          <input type="file" id="file" accept=".json,application/json" hidden></div>
        ${section('Esta aplicación')}
        <div class="card stack"><p class="small" id="persist">Comprobando almacenamiento…</p>
          <div id="installbox"></div>
          <p class="muted small">Funciona sin conexión. No se envía ningún dato a Internet.</p></div>`,
            mount: (root) => {
                const refreshInstall = () => {
                    const box = (0, dom_js_1.$)('#installbox', root);
                    if (!box)
                        return;
                    box.innerHTML = (0, env_js_1.isStandalone)() ? '<p class="small green">Instalada como aplicación.</p>'
                        : env_js_1.env.installEvent ? `<button type="button" class="btn secondary" data-act="instalar">${(0, dom_js_1.icon)('download', 18)} Instalar Aguacates</button>`
                            : location.protocol === 'file:' ? '<p class="muted small">Estás usando la app desde un archivo local. Para instalarla como aplicación, publícala en una dirección web (ver LEEME).</p>'
                                : '<p class="muted small">Para instalarla en Chrome: icono de instalar en la barra de direcciones, o menú ⋮ → Enviar, guardar y compartir → Instalar página como aplicación. En iPhone: Safari → Compartir → Añadir a pantalla de inicio.</p>';
                };
                refreshInstall();
                env_js_1.env.onChange = refreshInstall;
                (0, env_js_1.persistenceStatus)().then((p) => {
                    const el = (0, dom_js_1.$)('#persist', root);
                    if (!el)
                        return;
                    el.textContent = p === true ? 'Almacenamiento protegido: el navegador no borrará tus datos por falta de espacio.'
                        : p === false ? 'Almacenamiento normal: el navegador podría borrarlo si va justo de espacio. Instala la app y haz copias de seguridad.'
                            : 'Este navegador no informa del estado del almacenamiento.';
                });
                const file = (0, dom_js_1.$)('#file', root);
                file.addEventListener('change', async () => {
                    const f = file.files?.[0];
                    file.value = '';
                    if (!f)
                        return;
                    try {
                        const backup = (0, backup_js_1.parseBackup)(await f.text()); // valida antes de tocar nada
                        const n = (0, backup_js_1.backupCounts)(backup);
                        const ok = await (0, dom_js_1.confirmDialog)('Restaurar copia de seguridad', `Se SUSTITUIRÁN todos los datos actuales por los de la copia:\n\n${n.customers} clientes\n${n.campaigns} campañas\n${n.orders} pedidos\n${n.deliveries} entregas\n${n.payments} pagos\n\nEsta acción no se puede deshacer. Te recomendamos exportar antes una copia de lo actual.`, 'Restaurar', true);
                        if (!ok)
                            return;
                        await (0, backup_js_1.restoreBackup)(repo, backup);
                        await (0, dom_js_1.alertDialog)('Copia restaurada', 'Los datos se han recuperado correctamente.');
                    }
                    catch (err) {
                        await (0, dom_js_1.alertDialog)('No se pudo restaurar', (0, types_js_1.errorMessage)(err));
                    }
                });
                onAct(root, {
                    campana: async (el) => { await repo.setActiveCampaign(Number(el.dataset.id)); },
                    'nueva-campana': async () => {
                        const name = (0, dom_js_1.$)('#newcamp', root).value.trim() || repo.suggestNextCampaignName();
                        if (!name)
                            return void (0, dom_js_1.alertDialog)('Falta el nombre', 'Escribe el nombre de la campaña, por ejemplo 2027-2028.');
                        if (!(await (0, dom_js_1.confirmDialog)('Nueva campaña', `Se creará la campaña ${name} y pasará a ser la activa. Tus pedidos anteriores se conservan.`, 'Crear')))
                            return;
                        await repo.createCampaign(name);
                        (0, dom_js_1.toast)(`Campaña ${name} creada`);
                    },
                    csv: async () => {
                        const c = repo.activeCampaign();
                        const orders = repo.listOrders({ campaignId: c.id });
                        if (!orders.length)
                            return void (0, dom_js_1.alertDialog)('Sin pedidos', `La campaña ${c.name} todavía no tiene pedidos.`);
                        await (0, dom_js_1.saveFile)(`aguacates-pedidos-${c.name}.csv`, (0, csv_js_1.buildOrdersCsv)(orders), 'text/csv;charset=utf-8');
                    },
                    backup: async () => {
                        const name = `aguacates-copia-${(0, dates_js_1.todayIso)()}.json`;
                        if (await (0, dom_js_1.saveFile)(name, (0, backup_js_1.exportBackupJson)(repo), 'application/json')) {
                            (0, env_js_1.markBackupDone)();
                            const el = (0, dom_js_1.$)('#lastbk', root);
                            if (el)
                                el.textContent = `Última copia: ${(0, dates_js_1.isoToDisplay)((0, dates_js_1.todayIso)())}`;
                            (0, dom_js_1.toast)('Copia de seguridad guardada');
                        }
                    },
                    restore: () => file.click(),
                    instalar: async () => {
                        const ev = env_js_1.env.installEvent;
                        if (!ev)
                            return;
                        await ev.prompt();
                        await ev.userChoice;
                        env_js_1.env.installEvent = null;
                        refreshInstall();
                    },
                });
            },
        };
    }
    function build(route) {
        const [a, b, c] = route.path;
        switch (a) {
            case 'pedidos': return pedidos();
            case 'clientes': return clientes();
            case 'pendientes': return pendientes();
            case 'ajustes': return ajustes();
            case 'cliente':
                if (b === 'nuevo')
                    return clienteForm(null);
                if (b && c === 'editar')
                    return clienteForm(Number(b));
                return b ? clienteFicha(Number(b)) : clientes();
            case 'pedido':
                if (b === 'nuevo')
                    return pedidoForm(null, route.query.get('cliente') ? Number(route.query.get('cliente')) : null);
                if (b && c === 'editar')
                    return pedidoForm(Number(b), null);
                return b ? pedidoFicha(Number(b)) : pedidos();
            default: return inicio();
        }
    }
    return { build };
}

};
var cache = {};
function norm(p) {
  var out = [];
  p.split('/').forEach(function (s) { if (s === '' || s === '.') return; if (s === '..') out.pop(); else out.push(s); });
  return out.join('/');
}
function load(key) {
  if (cache[key]) return cache[key].exports;
  var d = defs[key];
  if (!d) throw new Error('Módulo no encontrado: ' + key);
  var m = { exports: {} };
  cache[key] = m;
  var base = key.split('/').slice(0, -1).join('/');
  d(m, m.exports, function (spec) { return load(norm(base + '/' + spec.replace(/\.js$/, ''))); });
  return m.exports;
}
load('main');
})();
