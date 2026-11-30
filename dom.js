export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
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
export function icon(name, size = 22) {
    return `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
}
export function openSheet(html) {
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
export function choiceDialog(title, message, choices, dismissValue) {
    return new Promise((resolve) => {
        const s = openSheet(`<h2>${esc(title)}</h2><p class="pre">${esc(message)}</p><div class="actions">${choices
            .map((c, i) => `<button type="button" class="btn ${c.style ?? 'secondary'}" data-i="${i}">${esc(c.label)}</button>`)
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
export function confirmDialog(title, message, okLabel = 'Aceptar', danger = false) {
    return choiceDialog(title, message, [
        { label: 'Cancelar', value: false, style: 'secondary' },
        { label: okLabel, value: true, style: danger ? 'danger' : 'primary' },
    ], false);
}
export function alertDialog(title, message) {
    return choiceDialog(title, message, [{ label: 'Entendido', value: undefined, style: 'primary' }], undefined);
}
let toastTimer;
export function toast(msg) {
    const t = $('#toast');
    if (!t)
        return;
    t.textContent = msg;
    t.classList.add('show');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => t.classList.remove('show'), 2400);
}
/* ---------- Archivos ---------- */
/** Descarga un archivo; en móvil usa el menú de compartir si existe. Devuelve false si el usuario cancela. */
export async function saveFile(name, content, mime) {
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
