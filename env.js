/** Estado del navegador compartido por varias pantallas. */
export const env = {
    installEvent: null,
    onChange: () => { },
};
export function isStandalone() {
    return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
}
export async function requestPersistence() {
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
export async function persistenceStatus() {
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
export const lastBackupAt = () => {
    try {
        return localStorage.getItem(KEY_BACKUP);
    }
    catch {
        return null;
    }
};
export const markBackupDone = () => {
    try {
        localStorage.setItem(KEY_BACKUP, new Date().toISOString());
    }
    catch { /* sin almacenamiento local */ }
};
