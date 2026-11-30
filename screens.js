import { backupCounts, exportBackupJson, parseBackup, restoreBackup } from '../core/backup.js';
import { buildOrdersCsv } from '../core/csv.js';
import { errorMessage, isAppError } from '../core/types.js';
import { daysSince, displayToIso, isoToDisplay, todayIso } from '../domain/dates.js';
import { calcTotalCents, centsToInput, formatEuros, formatKg, gramsToInput, parseEurosToCents, parseKgToGrams } from '../domain/money.js';
import { DELIVERY_LABEL, METHOD_LABEL, PAYMENT_LABEL, PAYMENT_METHODS } from '../domain/status.js';
import { fullName } from '../domain/text.js';
import { $, $$, alertDialog, choiceDialog, confirmDialog, esc, icon, openSheet, saveFile, toast } from './dom.js';
import { env, isStandalone, lastBackupAt, markBackupDone, persistenceStatus } from './env.js';
export function parseRoute(hash = location.hash) {
    const h = hash.replace(/^#\/?/, '');
    const [p, q = ''] = h.split('?');
    return { path: p.split('/').filter(Boolean).map(decodeURIComponent), query: new URLSearchParams(q) };
}
export const go = (hash) => { location.hash = hash; };
/** Filtros y búsquedas: se recuerdan al volver atrás desde una ficha. */
export const ui = {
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
const badge = (label, tone) => `<span class="badge ${tone}">${esc(label)}</span>`;
const deliveryBadge = (s) => badge(DELIVERY_LABEL[s], deliveryTone(s));
const paymentBadge = (s) => badge(PAYMENT_LABEL[s], paymentTone(s));
const kv = (label, value, tone) => `<div class="kv"><span class="k">${esc(label)}</span><span class="v ${tone ?? ''}">${esc(value)}</span></div>`;
const stat = (label, value, tone, ic) => `<div class="stat"><div class="stat-l ${tone}">${icon(ic, 16)}<span>${esc(label)}</span></div><div class="stat-v ${tone}">${esc(value)}</div></div>`;
const empty = (text) => `<p class="empty">${esc(text)}</p>`;
const section = (title, right = '') => `<div class="section-title"><span>${esc(title.toUpperCase())}</span>${right}</div>`;
const progress = (value, max, tone) => {
    const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 100;
    return `<div class="progress"><div class="${tone}" style="width:${pct}%"></div></div>`;
};
function orderCard(o, showCustomer = true) {
    return `<a class="card order" href="#/pedido/${o.id}">
    <div class="row between"><strong class="name">${esc(showCustomer ? o.customerName : `Pedido ${o.id}`)}</strong>
      <span class="muted small">${showCustomer ? `#${o.id} · ` : `${esc(o.campaignName)} · `}${isoToDisplay(o.orderDate)}</span></div>
    <div class="kvs">${kv('Encargados', formatKg(o.kgOrderedG))}${kv('Entregados', formatKg(o.deliveredG))}${kv('Pendientes', formatKg(o.pendingG), o.pendingG > 0 ? 'red' : 'green')}</div>
    <div class="kvs">${kv('Importe total', formatEuros(o.totalCents))}${kv('Importe pendiente', formatEuros(o.pendingCents), o.pendingCents > 0 ? 'red' : 'green')}<span></span></div>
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
            Promise.resolve(fn(el)).catch((err) => alertDialog('Ha ocurrido un error', errorMessage(err)));
        }
    });
}
const BACKUP_REMINDER_DAYS = 14;
/* ====================================================================== */
export function createScreens(repo) {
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
            if (!isAppError(e, 'DUPLICATE_CUSTOMER'))
                throw e;
            const choice = await choiceDialog('Posible cliente duplicado', e.message, [
                { label: 'Ver el cliente existente', value: 'ver', style: 'secondary' },
                { label: 'Guardar igualmente', value: 'guardar', style: 'primary' },
                { label: 'Cancelar', value: 'cancel', style: 'secondary' },
            ], 'cancel');
            if (choice === 'cancel')
                return null;
            if (choice === 'ver') {
                go(`#/cliente/${e.data.existing.id}`);
                return 'ver';
            }
            return editId
                ? (await repo.updateCustomer(editId, input, { allowDuplicate: true }), editId)
                : repo.createCustomer(input, { allowDuplicate: true });
        }
    }
    function pickCustomer() {
        return new Promise((resolve) => {
            const s = openSheet(`
        <div class="sheet-head"><h2>Elegir cliente</h2><button type="button" class="link" data-close>Cerrar</button></div>
        <button type="button" class="btn secondary" id="newc">${icon('plus', 18)} Crear cliente nuevo</button>
        <form id="newform" class="stack card" hidden novalidate>
          <div class="field"><label for="nf">Nombre</label><input id="nf" autocomplete="off"></div>
          <div class="field"><label for="nl">Apellidos</label><input id="nl" autocomplete="off"></div>
          <div class="field"><label for="np">Teléfono (opcional)</label><input id="np" inputmode="tel" autocomplete="off"></div>
          <button type="submit" class="btn">Guardar y elegir</button>
        </form>
        <input id="q" class="search" type="search" placeholder="Buscar por nombre o apellidos" autocomplete="off">
        <div id="clist" class="stack"></div>`);
            let result = null;
            const list = $('#clist', s.el);
            const draw = () => {
                const items = repo.listCustomers($('#q', s.el).value);
                list.innerHTML = items.length
                    ? items.map((c) => `<button type="button" class="card pickitem" data-id="${c.id}"><strong>${esc(c.fullName)}</strong>${c.phone ? `<span class="muted small">${esc(c.phone)}</span>` : ''}</button>`).join('')
                    : empty('No hay clientes. Crea uno nuevo.');
            };
            draw();
            $('#q', s.el).addEventListener('input', draw);
            list.addEventListener('click', (e) => {
                const b = e.target.closest('[data-id]');
                if (b) {
                    result = Number(b.dataset.id);
                    s.close();
                }
            });
            $('#newc', s.el).addEventListener('click', () => {
                const f = $('#newform', s.el);
                f.hidden = !f.hidden;
                if (!f.hidden)
                    $('#nf', s.el).focus();
            });
            let saving = false;
            $('#newform', s.el).addEventListener('submit', async (e) => {
                e.preventDefault();
                if (saving)
                    return;
                saving = true;
                try {
                    const v = (id) => $(id, s.el).value;
                    const r = await saveCustomerFlow({ firstName: v('#nf'), lastName: v('#nl'), phone: v('#np'), notes: '' }, null);
                    if (typeof r === 'number') {
                        result = r;
                        s.close();
                    }
                    else if (r === 'ver')
                        s.close();
                }
                catch (err) {
                    await alertDialog('No se pudo guardar', errorMessage(err));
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
        const def = isDel ? (o.pendingG > 0 ? gramsToInput(o.pendingG) : '') : (o.pendingCents > 0 ? centsToInput(o.pendingCents) : '');
        const s = openSheet(`
      <h2>${isDel ? 'Registrar entrega' : 'Registrar pago'}</h2>
      <p class="muted">${esc(o.customerName)} · Pedido ${o.id}</p>
      <form id="mf" class="stack" novalidate>
        <div class="field"><label for="amt">${isDel ? 'Kilos entregados (kg)' : 'Importe (€)'}</label>
          <input id="amt" inputmode="decimal" autocomplete="off" value="${esc(def)}"></div>
        <div class="field"><label for="date">Fecha (DD/MM/AAAA)</label>
          <input id="date" inputmode="numeric" autocomplete="off" value="${isoToDisplay(todayIso())}"></div>
        ${isDel ? '' : `<div class="field"><label>Método de pago</label><div class="chips wrap">${PAYMENT_METHODS.map((m, i) => `<label class="chip"><input type="radio" name="m" value="${m}" ${i === 0 ? 'checked' : ''}><span>${METHOD_LABEL[m]}</span></label>`).join('')}</div></div>`}
        <p class="error" id="err" hidden></p>
        <button type="submit" class="btn" id="save">${icon('check', 18)} Guardar</button>
        <button type="button" class="btn secondary" data-close>Cancelar</button>
      </form>`);
        const amt = $('#amt', s.el);
        amt.select();
        const err = $('#err', s.el);
        const fail = (m) => { err.textContent = m; err.hidden = false; };
        let saving = false;
        $('#mf', s.el).addEventListener('submit', async (e) => {
            e.preventDefault();
            if (saving)
                return;
            const units = isDel ? parseKgToGrams(amt.value) : parseEurosToCents(amt.value);
            if (units === null || units <= 0)
                return fail(isDel ? 'Introduce unos kilos válidos, mayores que cero.' : 'Introduce un importe válido, mayor que cero.');
            const date = displayToIso($('#date', s.el).value);
            if (!date)
                return fail('La fecha no es válida. Usa DD/MM/AAAA.');
            const method = ($('input[name="m"]:checked', s.el)?.value ?? 'efectivo');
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
                    if (!isAppError(ex, 'EXCEEDS'))
                        throw ex;
                    const ok = await confirmDialog(isDel ? 'Entrega superior a lo encargado' : 'Pago superior a la deuda', isDel
                        ? `Con esta entrega superas lo encargado en ${formatKg(ex.data.excess)}. ¿Registrarla igualmente?`
                        : `Con este pago superas la deuda pendiente en ${formatEuros(ex.data.excess)}. ¿Registrarlo igualmente?`, 'Registrar');
                    if (!ok)
                        return;
                    await run(true);
                }
                toast(isDel ? 'Entrega registrada' : 'Pago registrado');
                s.close();
            }
            catch (ex) {
                fail(errorMessage(ex));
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
        const days = lastBackupAt() ? daysSince(lastBackupAt()) : Infinity;
        const hasData = repo.snapshot().orders.length > 0;
        const reminder = hasData && days >= BACKUP_REMINDER_DAYS
            ? `<a class="notice" href="#/ajustes">${icon('download', 20)}<span><strong>Haz una copia de seguridad.</strong> ${days === Infinity ? 'Todavía no has hecho ninguna.' : `Última hace ${days} días.`}</span></a>`
            : '';
        return {
            title: 'Aguacates', tab: 'inicio',
            html: `${reminder}
        <div><div class="label">CAMPAÑA</div><div class="chips scroll" id="campchips">${campaigns.map((c) => `<button type="button" class="chip-btn ${c.id === camp.id ? 'on' : ''}" data-act="campana" data-id="${c.id}">${esc(c.name)}</button>`).join('')}</div></div>
        <div class="stats">
          ${stat('KG ENCARGADOS', formatKg(d.kgOrderedG), 'primary', 'box')}
          ${stat('KG ENTREGADOS', formatKg(d.kgDeliveredG), 'green', 'check')}
          ${stat('KG PENDIENTES', formatKg(d.kgPendingG), 'red', 'clock')}
          ${stat('VENTAS TOTALES', formatEuros(d.salesCents), 'primary', 'tag')}
          ${stat('DINERO COBRADO', formatEuros(d.collectedCents), 'green', 'cash')}
          ${stat('DINERO PENDIENTE', formatEuros(d.pendingCents), 'red', 'alert')}
        </div>
        <a class="btn" href="#/pedido/nuevo">${icon('plus', 20)} Nuevo pedido</a>
        <div class="row gap"><a class="btn secondary grow" href="#/cliente/nuevo">${icon('person', 18)} Nuevo cliente</a>
          <a class="btn secondary grow" href="#/pendientes">${icon('clock', 18)} Ver pendientes</a></div>
        ${section('Últimos pedidos')}
        ${d.recent.length ? d.recent.map((o) => orderCard(o)).join('') : empty('Todavía no hay pedidos en esta campaña.')}
        ${section('Pedidos pendientes')}
        ${d.pendingOrders.length ? d.pendingOrders.map((o) => orderCard(o)).join('') : empty('No hay nada pendiente. ¡Todo al día!')}
        ${section('Clientes con deuda')}
        ${d.debtors.length ? d.debtors.map((c) => `<a class="card row between" href="#/cliente/${c.customerId}"><strong class="name">${esc(c.name)}</strong><strong class="red">${formatEuros(c.debtCents)}</strong></a>`).join('') : empty('Ningún cliente te debe dinero.')}`,
            mount: (root) => onAct(root, { campana: async (el) => { await repo.setActiveCampaign(Number(el.dataset.id)); } }),
        };
    }
    function pedidos() {
        const camp = repo.activeCampaign();
        const list = () => {
            const orders = repo.listOrders({ campaignId: camp.id, filter: ui.filter, search: ui.orderSearch });
            return orders.length ? orders.map((o) => orderCard(o)).join('') : empty('No hay pedidos con estos criterios.');
        };
        return {
            title: 'Pedidos', tab: 'pedidos',
            html: `<div class="label">CAMPAÑA ${esc(camp.name)}</div>
        <div class="searchbox">${icon('search', 18)}<input id="q" type="search" placeholder="Buscar por nombre y apellidos" autocomplete="off" value="${esc(ui.orderSearch)}"></div>
        <div class="chips scroll">${FILTERS.map((f) => `<button type="button" class="chip-btn ${ui.filter === f.key ? 'on' : ''}" data-act="filtro" data-id="${f.key}">${f.label}</button>`).join('')}</div>
        <div id="list" class="stack">${list()}</div>`,
            mount: (root) => {
                $('#q', root).addEventListener('input', (e) => {
                    ui.orderSearch = e.target.value;
                    $('#list', root).innerHTML = list();
                });
                onAct(root, {
                    filtro: (el) => {
                        ui.filter = el.dataset.id;
                        $$('[data-act="filtro"]', root).forEach((b) => b.classList.toggle('on', b === el));
                        $('#list', root).innerHTML = list();
                    },
                });
            },
        };
    }
    function clientes() {
        const list = () => {
            const items = repo.listCustomers(ui.clientSearch);
            return items.length
                ? items.map((c) => `<a class="card row between" href="#/cliente/${c.id}">
            <span class="grow"><strong class="name">${esc(c.fullName)}</strong><br><span class="muted small">${esc(c.phone ?? 'Sin teléfono')} · ${c.orderCount} ${c.orderCount === 1 ? 'pedido' : 'pedidos'}</span></span>
            ${c.debtCents > 0 ? `<strong class="red">${formatEuros(c.debtCents)}</strong>` : `<span class="green">${icon('check', 22)}</span>`}</a>`).join('')
                : empty('Todavía no hay clientes. Crea el primero con «Nuevo cliente».');
        };
        return {
            title: 'Clientes', tab: 'clientes',
            html: `<a class="btn" href="#/cliente/nuevo">${icon('person', 18)} Nuevo cliente</a>
        <div class="searchbox">${icon('search', 18)}<input id="q" type="search" placeholder="Buscar cliente" autocomplete="off" value="${esc(ui.clientSearch)}"></div>
        <div id="list" class="stack">${list()}</div>`,
            mount: (root) => $('#q', root).addEventListener('input', (e) => {
                ui.clientSearch = e.target.value;
                $('#list', root).innerHTML = list();
            }),
        };
    }
    function pendientes() {
        const camp = repo.activeCampaign();
        const p = repo.pendings(camp.id);
        const entrega = `<div class="card total red-bg"><span class="muted small">TOTAL PENDIENTE DE ENTREGAR</span><strong class="big red">${formatKg(p.totalPendingG)}</strong></div>
      ${p.deliveries.length ? p.deliveries.map((o) => `<a class="card order" href="#/pedido/${o.id}">
        <div class="row between"><strong class="name">${esc(o.customerName)}</strong><span class="muted">Pedido #${o.id}</span></div>
        <div class="kvs">${kv('Encargados', formatKg(o.kgOrderedG))}${kv('Entregados', formatKg(o.deliveredG))}${kv('Pendientes', formatKg(o.pendingG), 'red')}</div></a>`).join('') : empty('No hay entregas pendientes.')}`;
        const cobro = `<div class="card total red-bg"><span class="muted small">TOTAL PENDIENTE DE COBRAR</span><strong class="big red">${formatEuros(p.totalPendingCents)}</strong></div>
      ${p.collections.length ? p.collections.map((o) => `<a class="card order" href="#/pedido/${o.id}">
        <div class="row between"><strong class="name">${esc(o.customerName)}</strong><span class="muted">Pedido #${o.id}</span></div>
        <div class="kvs">${kv('Importe total', formatEuros(o.totalCents))}${kv('Cobrado', formatEuros(o.paidCents), 'green')}${kv('Pendiente', formatEuros(o.pendingCents), 'red')}</div></a>`).join('') : empty('No te debe nadie. ¡Todo cobrado!')}`;
        return {
            title: 'Pendientes', tab: 'pendientes',
            html: `<div class="label">CAMPAÑA ${esc(camp.name)}</div>
        <div class="segment">
          <button type="button" class="${ui.pendTab === 'entrega' ? 'on' : ''}" data-act="ptab" data-id="entrega">DE ENTREGA (${p.deliveries.length})</button>
          <button type="button" class="${ui.pendTab === 'cobro' ? 'on' : ''}" data-act="ptab" data-id="cobro">DE COBRO (${p.collections.length})</button>
        </div>
        <div id="pbody" class="stack">${ui.pendTab === 'entrega' ? entrega : cobro}</div>`,
            mount: (root) => onAct(root, {
                ptab: (el) => {
                    ui.pendTab = el.dataset.id;
                    $$('[data-act="ptab"]', root).forEach((b) => b.classList.toggle('on', b === el));
                    $('#pbody', root).innerHTML = ui.pendTab === 'entrega' ? entrega : cobro;
                },
            }),
        };
    }
    function clienteFicha(id) {
        const c = repo.getCustomer(id);
        if (!c)
            return notFound('Cliente');
        const s = repo.customerSummary(id);
        const name = fullName(c.firstName, c.lastName);
        return {
            title: name, tab: 'clientes', back: true,
            html: `<div class="card stack-s"><h2 class="h2">${esc(name)}</h2>
          <div class="muted">${icon('phone', 16)} ${esc(c.phone ?? 'Sin teléfono')}</div>
          ${c.notes ? `<p class="pre">${esc(c.notes)}</p>` : ''}</div>
        <div class="stats">
          ${stat('KG ENCARGADOS', formatKg(s.kgOrderedG), 'primary', 'box')}
          ${stat('KG ENTREGADOS', formatKg(s.kgDeliveredG), 'green', 'check')}
          ${stat('TOTAL COMPRADO', formatEuros(s.totalCents), 'primary', 'tag')}
          ${stat('DEUDA PENDIENTE', formatEuros(s.debtCents), s.debtCents > 0 ? 'red' : 'green', 'alert')}
        </div>
        <a class="btn" href="#/pedido/nuevo?cliente=${id}">${icon('plus', 20)} Nuevo pedido para este cliente</a>
        <a class="btn secondary" href="#/cliente/${id}/editar">${icon('edit', 18)} Editar cliente</a>
        ${section('Histórico de pedidos')}
        ${s.orders.length ? s.orders.map((o) => orderCard(o, false)).join('') : empty('Este cliente todavía no tiene pedidos.')}
        ${s.orders.length === 0 ? `<button type="button" class="btn danger" data-act="borrar">${icon('trash', 18)} Borrar cliente</button>` : ''}`,
            mount: (root) => onAct(root, {
                borrar: async () => {
                    if (!(await confirmDialog('Borrar cliente', `¿Borrar a ${name}?`, 'Borrar', true)))
                        return;
                    await repo.deleteCustomer(id);
                    toast('Cliente borrado');
                    go('#/clientes');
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
        <div class="field"><label for="nombre">Nombre</label><input id="nombre" autocomplete="off" autocapitalize="words" value="${esc(c?.firstName)}"></div>
        <div class="field"><label for="apellidos">Apellidos</label><input id="apellidos" autocomplete="off" autocapitalize="words" value="${esc(c?.lastName)}"></div>
        <div class="field"><label for="tel">Teléfono (opcional)</label><input id="tel" inputmode="tel" autocomplete="off" value="${esc(c?.phone)}"></div>
        <div class="field"><label for="obs">Observaciones (opcional)</label><textarea id="obs" rows="3">${esc(c?.notes)}</textarea></div>
        <button class="btn" type="submit">${icon('check', 18)} Guardar cliente</button></form>`,
            mount: (root) => {
                let saving = false;
                $('#f', root).addEventListener('submit', async (e) => {
                    e.preventDefault();
                    if (saving)
                        return;
                    saving = true;
                    try {
                        const v = (id) => $(id, root).value;
                        const r = await saveCustomerFlow({ firstName: v('#nombre'), lastName: v('#apellidos'), phone: v('#tel'), notes: v('#obs') }, editId);
                        if (typeof r === 'number') {
                            toast('Cliente guardado');
                            if (!editId)
                                location.replace(`#/cliente/${r}`);
                            else
                                history.back();
                        }
                    }
                    catch (err) {
                        await alertDialog('No se pudo guardar', errorMessage(err));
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
            right: `<a class="icon-btn" href="#/pedido/${o.id}/editar" aria-label="Editar pedido">${icon('edit')}</a>`,
            html: `<div class="card stack-s">
          <a class="h2 link-strong" href="#/cliente/${o.customerId}">${esc(o.customerName)}</a>
          <div class="muted small">Pedido nº ${o.id} · ${isoToDisplay(o.orderDate)} · Campaña ${esc(o.campaignName)}</div>
          <div class="kvs">${kv('Kilos encargados', formatKg(o.kgOrderedG))}${kv('Precio por kg', formatEuros(o.priceCentsPerKg))}${kv('Importe total', formatEuros(o.totalCents))}</div>
          ${o.notes ? `<p class="pre">${esc(o.notes)}</p>` : ''}</div>
        ${section('Entregas', deliveryBadge(o.deliveryStatus))}
        <div class="card stack-s">
          <div class="kvs">${kv('Encargados', formatKg(o.kgOrderedG))}${kv('Entregados', formatKg(o.deliveredG), 'green')}${kv('Pendientes', formatKg(o.pendingG), o.pendingG > 0 ? 'red' : 'green')}</div>
          ${progress(o.deliveredG, o.kgOrderedG, o.deliveryStatus === 'entregado' ? 'green' : 'orange')}
          ${deliveries.length ? deliveries.map((d) => `<div class="move"><span class="muted">${isoToDisplay(d.deliveredAt)}</span><strong>${formatKg(d.kgG)}</strong>
            <button type="button" class="icon-btn quiet" data-act="del-entrega" data-id="${d.id}" data-kg="${d.kgG}" aria-label="Borrar entrega">${icon('trash', 20)}</button></div>`).join('') : '<p class="muted">Todavía no hay entregas.</p>'}
        </div>
        <button type="button" class="btn" data-act="entrega">${icon('box', 18)} Registrar entrega</button>
        ${section('Pagos', paymentBadge(o.paymentStatus))}
        <div class="card stack-s">
          <div class="kvs">${kv('Importe total', formatEuros(o.totalCents))}${kv('Cobrado', formatEuros(o.paidCents), 'green')}${kv('Pendiente', formatEuros(o.pendingCents), o.pendingCents > 0 ? 'red' : 'green')}</div>
          ${progress(o.paidCents, o.totalCents, o.paymentStatus === 'pagado' ? 'green' : 'orange')}
          ${payments.length ? payments.map((p) => `<div class="move"><span class="muted">${isoToDisplay(p.paidAt)}</span><strong>${formatEuros(p.amountCents)} <span class="muted normal">· ${METHOD_LABEL[p.method]}</span></strong>
            <button type="button" class="icon-btn quiet" data-act="del-pago" data-id="${p.id}" data-cents="${p.amountCents}" aria-label="Borrar pago">${icon('trash', 20)}</button></div>`).join('') : '<p class="muted">Todavía no hay pagos.</p>'}
        </div>
        <button type="button" class="btn" data-act="pago">${icon('cash', 18)} Registrar pago</button>
        ${canDelete ? `<button type="button" class="btn danger" data-act="borrar">${icon('trash', 18)} Borrar pedido</button>` : ''}`,
            mount: (root) => onAct(root, {
                entrega: () => openMovement('delivery', repo.getOrder(id)),
                pago: () => openMovement('payment', repo.getOrder(id)),
                'del-entrega': async (el) => {
                    if (!(await confirmDialog('Borrar entrega', `¿Borrar la entrega de ${formatKg(Number(el.dataset.kg))}? Hazlo solo si te equivocaste al anotarla.`, 'Borrar', true)))
                        return;
                    await repo.deleteDelivery(Number(el.dataset.id));
                },
                'del-pago': async (el) => {
                    if (!(await confirmDialog('Borrar pago', `¿Borrar el pago de ${formatEuros(Number(el.dataset.cents))}? Hazlo solo si te equivocaste al anotarlo.`, 'Borrar', true)))
                        return;
                    await repo.deletePayment(Number(el.dataset.id));
                },
                borrar: async () => {
                    if (!(await confirmDialog('Borrar pedido', `¿Borrar el pedido ${id}?`, 'Borrar', true)))
                        return;
                    await repo.deleteOrder(id);
                    toast('Pedido borrado');
                    go('#/pedidos');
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
        const priceVal = existing ? centsToInput(existing.priceCentsPerKg) : last !== null ? centsToInput(last) : '';
        return {
            title: editId ? `Editar pedido ${editId}` : 'Nuevo pedido', tab: '', back: true, form: true,
            html: `<form id="f" class="stack" novalidate>
        <div class="field"><label>Cliente</label>
          <button type="button" class="card pick" id="pick"><span id="cname" class="muted">Elegir cliente</span>${icon('chevron', 20)}</button></div>
        <div class="field"><label for="camp">Campaña</label>
          <select id="camp">${campaigns.map((c) => `<option value="${c.id}" ${c.id === campId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
        <div class="field"><label for="fecha">Fecha del pedido (DD/MM/AAAA)</label>
          <input id="fecha" inputmode="numeric" autocomplete="off" value="${isoToDisplay(existing?.orderDate ?? todayIso())}"></div>
        <div class="field"><label for="kg">Kilos encargados (kg)</label>
          <input id="kg" inputmode="decimal" autocomplete="off" placeholder="30" value="${existing ? esc(gramsToInput(existing.kgOrderedG)) : ''}"></div>
        <div class="field"><label for="precio">Precio por kilogramo (€/kg)</label>
          <input id="precio" inputmode="decimal" autocomplete="off" placeholder="3,00" value="${esc(priceVal)}"></div>
        <div class="card total green-bg"><span class="muted small">IMPORTE TOTAL</span><strong class="big" id="total">—</strong></div>
        <div class="field"><label for="obs">Observaciones (opcional)</label><textarea id="obs" rows="3">${esc(existing?.notes)}</textarea></div>
        <button class="btn" type="submit" id="save">${icon('check', 18)} ${editId ? 'Guardar cambios' : 'Crear pedido'}</button></form>`,
            mount: (root) => {
                const kgEl = $('#kg', root);
                const prEl = $('#precio', root);
                const showCustomer = () => {
                    const c = customerId ? repo.getCustomer(customerId) : null;
                    const el = $('#cname', root);
                    el.textContent = c ? fullName(c.firstName, c.lastName) : 'Elegir cliente';
                    el.className = c ? 'strong' : 'muted';
                };
                const showTotal = () => {
                    const kg = parseKgToGrams(kgEl.value);
                    const pr = parseEurosToCents(prEl.value);
                    $('#total', root).textContent = kg && kg > 0 && pr !== null ? formatEuros(calcTotalCents(kg, pr)) : '—';
                };
                showCustomer();
                showTotal();
                kgEl.addEventListener('input', showTotal);
                prEl.addEventListener('input', showTotal);
                $('#pick', root).addEventListener('click', async () => {
                    const picked = await pickCustomer();
                    if (picked) {
                        customerId = picked;
                        showCustomer();
                    }
                });
                let saving = false;
                $('#f', root).addEventListener('submit', async (e) => {
                    e.preventDefault();
                    if (saving)
                        return;
                    if (!customerId)
                        return void alertDialog('Falta el cliente', 'Elige un cliente para el pedido.');
                    const kg = parseKgToGrams(kgEl.value);
                    if (!kg || kg <= 0)
                        return void alertDialog('Kilos no válidos', 'Introduce los kilos encargados (mayores que cero).');
                    const pr = parseEurosToCents(prEl.value);
                    if (pr === null)
                        return void alertDialog('Precio no válido', 'Introduce el precio por kilo, por ejemplo 3,50.');
                    const date = displayToIso($('#fecha', root).value);
                    if (!date)
                        return void alertDialog('Fecha no válida', 'Usa el formato DD/MM/AAAA.');
                    const input = {
                        customerId, campaignId: Number($('#camp', root).value), orderDate: date,
                        kgOrderedG: kg, priceCentsPerKg: pr, notes: $('#obs', root).value,
                    };
                    saving = true;
                    try {
                        if (editId) {
                            await repo.updateOrder(editId, input);
                            toast('Pedido actualizado');
                            history.back();
                        }
                        else {
                            const id = await repo.createOrder(input);
                            toast(`Pedido ${id} creado`);
                            location.replace(`#/pedido/${id}`);
                        }
                    }
                    catch (err) {
                        await alertDialog('No se pudo guardar', errorMessage(err));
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
        const lb = lastBackupAt();
        return {
            title: 'Ajustes', tab: '', back: true, right: ' ',
            html: `${section('Campañas')}
        <div class="card stack">
          <div>Campaña activa: <strong>${esc(camp.name)}</strong></div>
          <div class="chips wrap">${campaigns.map((c) => `<button type="button" class="chip-btn ${c.id === camp.id ? 'on' : ''}" data-act="campana" data-id="${c.id}">${esc(c.name)}</button>`).join('')}</div>
          <div class="field"><input id="newcamp" placeholder="Nombre de la nueva campaña (ej. ${esc(repo.suggestNextCampaignName() || '2027-2028')})" autocomplete="off"></div>
          <button type="button" class="btn" data-act="nueva-campana">${icon('plus', 18)} Crear campaña nueva</button>
        </div>
        ${section('Exportar a Excel')}
        <div class="card stack"><p class="muted">Pedidos de la campaña ${esc(camp.name)} en un archivo CSV que se abre con Excel.</p>
          <button type="button" class="btn" data-act="csv">${icon('download', 18)} Exportar pedidos (CSV)</button></div>
        ${section('Copia de seguridad')}
        <div class="card stack"><p class="muted">Tus datos están solo en este navegador. Guarda de vez en cuando una copia (clientes, campañas, pedidos, entregas y pagos) en Drive, Archivos o el correo.</p>
          <p class="small" id="lastbk">${lb ? `Última copia: ${isoToDisplay(lb.slice(0, 10))}` : 'Todavía no has hecho ninguna copia.'}</p>
          <button type="button" class="btn" data-act="backup">${icon('download', 18)} Exportar copia de seguridad</button>
          <button type="button" class="btn secondary" data-act="restore">${icon('upload', 18)} Restaurar copia de seguridad</button>
          <input type="file" id="file" accept=".json,application/json" hidden></div>
        ${section('Esta aplicación')}
        <div class="card stack"><p class="small" id="persist">Comprobando almacenamiento…</p>
          <div id="installbox"></div>
          <p class="muted small">Funciona sin conexión. No se envía ningún dato a Internet.</p></div>`,
            mount: (root) => {
                const refreshInstall = () => {
                    const box = $('#installbox', root);
                    if (!box)
                        return;
                    box.innerHTML = isStandalone() ? '<p class="small green">Instalada como aplicación.</p>'
                        : env.installEvent ? `<button type="button" class="btn secondary" data-act="instalar">${icon('download', 18)} Instalar Aguacates</button>`
                            : '<p class="muted small">Para instalarla en Chrome: icono de instalar en la barra de direcciones, o menú ⋮ → Enviar, guardar y compartir → Instalar página como aplicación. En iPhone: Safari → Compartir → Añadir a pantalla de inicio.</p>';
                };
                refreshInstall();
                env.onChange = refreshInstall;
                persistenceStatus().then(async (p) => {
                    const el = $('#persist', root);
                    if (!el)
                        return;
                    el.textContent = p === true ? 'Almacenamiento protegido: el navegador no borrará tus datos por falta de espacio.'
                        : p === false ? 'Almacenamiento normal: el navegador podría borrarlo si va justo de espacio. Instala la app y haz copias de seguridad.'
                            : 'Este navegador no informa del estado del almacenamiento.';
                });
                const file = $('#file', root);
                file.addEventListener('change', async () => {
                    const f = file.files?.[0];
                    file.value = '';
                    if (!f)
                        return;
                    try {
                        const backup = parseBackup(await f.text()); // valida antes de tocar nada
                        const n = backupCounts(backup);
                        const ok = await confirmDialog('Restaurar copia de seguridad', `Se SUSTITUIRÁN todos los datos actuales por los de la copia:\n\n${n.customers} clientes\n${n.campaigns} campañas\n${n.orders} pedidos\n${n.deliveries} entregas\n${n.payments} pagos\n\nEsta acción no se puede deshacer. Te recomendamos exportar antes una copia de lo actual.`, 'Restaurar', true);
                        if (!ok)
                            return;
                        await restoreBackup(repo, backup);
                        await alertDialog('Copia restaurada', 'Los datos se han recuperado correctamente.');
                    }
                    catch (err) {
                        await alertDialog('No se pudo restaurar', errorMessage(err));
                    }
                });
                onAct(root, {
                    campana: async (el) => { await repo.setActiveCampaign(Number(el.dataset.id)); },
                    'nueva-campana': async () => {
                        const name = $('#newcamp', root).value.trim() || repo.suggestNextCampaignName();
                        if (!name)
                            return void alertDialog('Falta el nombre', 'Escribe el nombre de la campaña, por ejemplo 2027-2028.');
                        if (!(await confirmDialog('Nueva campaña', `Se creará la campaña ${name} y pasará a ser la activa. Tus pedidos anteriores se conservan.`, 'Crear')))
                            return;
                        await repo.createCampaign(name);
                        toast(`Campaña ${name} creada`);
                    },
                    csv: async () => {
                        const c = repo.activeCampaign();
                        const orders = repo.listOrders({ campaignId: c.id });
                        if (!orders.length)
                            return void alertDialog('Sin pedidos', `La campaña ${c.name} todavía no tiene pedidos.`);
                        await saveFile(`aguacates-pedidos-${c.name}.csv`, buildOrdersCsv(orders), 'text/csv;charset=utf-8');
                    },
                    backup: async () => {
                        const name = `aguacates-copia-${todayIso()}.json`;
                        if (await saveFile(name, exportBackupJson(repo), 'application/json')) {
                            markBackupDone();
                            const el = $('#lastbk', root);
                            if (el)
                                el.textContent = `Última copia: ${isoToDisplay(todayIso())}`;
                            toast('Copia de seguridad guardada');
                        }
                    },
                    restore: () => file.click(),
                    instalar: async () => {
                        const ev = env.installEvent;
                        if (!ev)
                            return;
                        await ev.prompt();
                        await ev.userChoice;
                        env.installEvent = null;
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
