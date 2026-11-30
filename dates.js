/** Las fechas se guardan como texto ISO "AAAA-MM-DD" y se muestran como DD/MM/AAAA. */
const pad = (n) => String(n).padStart(2, '0');
export function todayIso(d = new Date()) {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function isValidIso(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    if (!m)
        return false;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    const dt = new Date(Date.UTC(y, mo - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}
export function isoToDisplay(iso) {
    if (!isValidIso(iso))
        return iso;
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
}
/** "5/11/2026", "05-11-2026" o "05.11.2026" -> "2026-11-05". Devuelve null si no es válida. */
export function displayToIso(text) {
    const m = /^\s*(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})\s*$/.exec(text);
    if (!m)
        return null;
    const iso = `${m[3]}-${pad(Number(m[2]))}-${pad(Number(m[1]))}`;
    return isValidIso(iso) ? iso : null;
}
/** De julio a diciembre -> "2026-2027"; de enero a junio -> "2025-2026". */
export function defaultCampaignName(d = new Date()) {
    const y = d.getFullYear();
    return d.getMonth() >= 6 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
}
/** "2026-2027" -> "2027-2028". Devuelve '' si el formato no es reconocible. */
export function nextCampaignName(name) {
    const m = /^(\d{4})\s*-\s*(\d{4})$/.exec(name.trim());
    if (!m)
        return '';
    return `${Number(m[1]) + 1}-${Number(m[2]) + 1}`;
}
/** Días enteros transcurridos desde una fecha ISO completa (para el aviso de copia de seguridad). */
export function daysSince(isoDateTime, now = new Date()) {
    const t = Date.parse(isoDateTime);
    if (Number.isNaN(t))
        return Infinity;
    return Math.floor((now.getTime() - t) / 86_400_000);
}
