export const PAYMENT_METHODS = ['efectivo', 'bizum', 'transferencia', 'otro'];
export const METHOD_LABEL = {
    efectivo: 'Efectivo',
    bizum: 'Bizum',
    transferencia: 'Transferencia',
    otro: 'Otro',
};
export const DELIVERY_LABEL = {
    pendiente: 'Pendiente',
    parcial: 'Parcialmente entregado',
    entregado: 'Entregado',
};
export const PAYMENT_LABEL = {
    no_pagado: 'No pagado',
    parcial: 'Pago parcial',
    pagado: 'Pagado',
};
/** Estado de entrega: depende SOLO de los kilos. */
export function deliveryStatus(orderedG, deliveredG) {
    if (deliveredG <= 0)
        return 'pendiente';
    if (deliveredG >= orderedG)
        return 'entregado';
    return 'parcial';
}
/** Estado de pago: depende SOLO del dinero. Un pedido de 0 € cuenta como pagado. */
export function paymentStatus(totalCents, paidCents) {
    if (totalCents <= 0)
        return 'pagado';
    if (paidCents <= 0)
        return 'no_pagado';
    if (paidCents >= totalCents)
        return 'pagado';
    return 'parcial';
}
