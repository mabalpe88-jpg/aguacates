import { isoToDisplay } from '../domain/dates.js';
import { formatEurosPlain, formatKgPlain } from '../domain/money.js';
import { DELIVERY_LABEL, PAYMENT_LABEL } from '../domain/status.js';
/** Separador ";" y coma decimal: es lo que Excel espera en configuración regional española. */
export const CSV_SEPARATOR = ';';
export const CSV_HEADERS = [
    'Número de pedido', 'Cliente', 'Fecha', 'Kilos encargados', 'Kilos entregados', 'Kilos pendientes',
    'Precio por kilo', 'Importe total', 'Importe cobrado', 'Importe pendiente', 'Estado de pago', 'Estado de entrega',
];
function field(value) {
    // Evita que Excel interprete texto como fórmula.
    const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
    return /[";\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
/** CSV UTF-8 (con BOM para que Excel respete tildes y ñ), líneas CRLF. */
export function buildOrdersCsv(orders) {
    const sorted = [...orders].sort((a, b) => a.id - b.id);
    const lines = [CSV_HEADERS.map(field).join(CSV_SEPARATOR)];
    for (const o of sorted) {
        lines.push([
            String(o.id), field(o.customerName), isoToDisplay(o.orderDate), formatKgPlain(o.kgOrderedG),
            formatKgPlain(o.deliveredG), formatKgPlain(o.pendingG), formatEurosPlain(o.priceCentsPerKg),
            formatEurosPlain(o.totalCents), formatEurosPlain(o.paidCents), formatEurosPlain(o.pendingCents),
            PAYMENT_LABEL[o.paymentStatus], DELIVERY_LABEL[o.deliveryStatus],
        ].join(CSV_SEPARATOR));
    }
    return '\uFEFF' + lines.join('\r\n') + '\r\n';
}
