import { $, $$, esc } from './dom.js';
import { createScreens, parseRoute } from './screens.js';
/** Dibuja la pantalla según la dirección (#/...) y la vuelve a dibujar cuando cambian los datos. */
export function startApp(repo) {
    const { build } = createScreens(repo);
    const view = $('#view');
    const title = $('#title');
    const back = $('#back');
    const right = $('#right');
    let current = null;
    let lastHash = '';
    function render(scrollTop) {
        let screen;
        try {
            screen = build(parseRoute());
        }
        catch (e) {
            screen = { title: 'Error', tab: '', back: true, html: `<p class="empty">No se pudo mostrar la pantalla: ${esc(e.message)}</p>` };
        }
        current = screen;
        title.textContent = screen.title;
        document.title = screen.title === 'Aguacates' ? 'Aguacates' : `${screen.title} · Aguacates`;
        back.hidden = !screen.back;
        right.innerHTML = screen.right ?? `<a class="icon-btn" href="#/ajustes" aria-label="Ajustes">${settingsIcon}</a>`;
        $$('#tabs [data-tab]').forEach((t) => t.classList.toggle('on', t.dataset.tab === screen.tab));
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
