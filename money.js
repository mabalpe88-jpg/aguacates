/**
 * Utilidades de dinero y peso.
 * - El dinero se guarda SIEMPRE en céntimos enteros.
 * - El peso se guarda SIEMPRE en gramos enteros (1 kg = 1000 g).
 * Así nunca hay errores de redondeo de coma flotante.
 */
/** Convierte texto escrito por el usuario ("3,5", "3.50", "1.234,56") en unidades enteras. */
export function parseDecimalToUnits(input, decimals) {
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
export const parseEurosToCents = (s) => parseDecimalToUnits(s, 2);
/** Kilos escritos por el usuario -> gramos (hasta 3 decimales). */
export const parseKgToGrams = (s) => parseDecimalToUnits(s, 3);
function groupThousands(digits) {
    return digits.length >= 5 ? digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.') : digits;
}
/** 9000 -> "90,00 €" */
export function formatEuros(cents) {
    const neg = cents < 0;
    const a = Math.abs(Math.round(cents));
    const euros = Math.floor(a / 100);
    const c = a % 100;
    return `${neg ? '-' : ''}${groupThousands(String(euros))},${String(c).padStart(2, '0')}\u00A0€`;
}
/** Número de euros sin símbolo, para CSV: 9000 -> "90,00" */
export function formatEurosPlain(cents) {
    return formatEuros(cents).replace(/\u00A0€$/, '').replace(/\./g, '');
}
/** 12500 -> "12,5 kg" */
export function formatKg(grams, withUnit = true) {
    const neg = grams < 0;
    const a = Math.abs(Math.round(grams));
    const kg = Math.floor(a / 1000);
    const frac = String(a % 1000).padStart(3, '0').replace(/0+$/, '');
    const txt = `${neg ? '-' : ''}${groupThousands(String(kg))}${frac ? ',' + frac : ''}`;
    return withUnit ? `${txt}\u00A0kg` : txt;
}
/** kg sin separador de miles ni unidad, para CSV. */
export function formatKgPlain(grams) {
    return formatKg(grams, false).replace(/\./g, '');
}
/** Texto editable (sin unidad) de unidades enteras: 2500 g -> "2,5" */
export const gramsToInput = (grams) => formatKgPlain(grams);
export const centsToInput = (cents) => formatEurosPlain(cents);
/** Importe total = kilos × precio/kg, en céntimos enteros (redondeo al céntimo más cercano). */
export function calcTotalCents(kgGrams, priceCentsPerKg) {
    return Math.floor((kgGrams * priceCentsPerKg + 500) / 1000);
}
