/** Teléfono normalizado: solo dígitos, sin 00 ni prefijo español 34. '' si no hay teléfono. */
export function normalizePhone(phone) {
    let d = String(phone ?? '').replace(/\D/g, '');
    if (d.startsWith('00'))
        d = d.slice(2);
    if (d.startsWith('34') && d.length === 11)
        d = d.slice(2);
    return d;
}
/** Clave de comparación/búsqueda: minúsculas, sin tildes y sin espacios repetidos. */
export function normalizeText(s) {
    return String(s ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
}
export function fullName(firstName, lastName) {
    return `${firstName} ${lastName ?? ''}`.replace(/\s+/g, ' ').trim();
}
