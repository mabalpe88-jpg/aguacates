import { Repo } from './core/repo.js';
import { errorMessage } from './core/types.js';
import { IdbStore } from './storage/idb.js';
import { startApp } from './ui/app.js';
import { $, esc } from './ui/dom.js';
import { env, requestPersistence } from './ui/env.js';
window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    env.installEvent = e;
    env.onChange();
});
window.addEventListener('appinstalled', () => {
    env.installEvent = null;
    env.onChange();
});
function showFatal(msg) {
    $('#view').innerHTML = `<div class="page stack"><p class="empty"><strong>No se pudo abrir la base de datos.</strong><br>${esc(msg)}<br><br>Si estás en una ventana privada o con el almacenamiento bloqueado, ábrela en una ventana normal.</p></div>`;
}
function showUpdateBanner(reg) {
    const b = $('#banner');
    b.innerHTML = '<div class="notice update"><span><strong>Hay una versión nueva.</strong></span><button type="button" class="btn small" id="doupdate">Actualizar</button></div>';
    $('#doupdate').addEventListener('click', () => reg.waiting?.postMessage('skipWaiting'));
}
function registerServiceWorker() {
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
        const repo = await Repo.open(new IdbStore());
        startApp(repo);
        // Pide al navegador que no borre los datos por falta de espacio (puede ignorarlo).
        requestPersistence();
        registerServiceWorker();
    }
    catch (e) {
        showFatal(errorMessage(e));
    }
}
main();
