const DB_NAME = 'aguacates';
const STORE = 'kv';
const KEY = 'data';
/**
 * Almacenamiento en IndexedDB del navegador (queda en este dispositivo, no se envía a ningún servidor).
 * Todo el conjunto de datos se escribe en UNA transacción: es atómico y se conserva al cerrar la app.
 */
export class IdbStore {
    dbp = null;
    open() {
        if (!this.dbp) {
            this.dbp = new Promise((resolve, reject) => {
                const req = indexedDB.open(DB_NAME, 1);
                req.onupgradeneeded = () => {
                    if (!req.result.objectStoreNames.contains(STORE))
                        req.result.createObjectStore(STORE);
                };
                req.onsuccess = () => {
                    const db = req.result;
                    db.onversionchange = () => db.close();
                    resolve(db);
                };
                req.onerror = () => { this.dbp = null; reject(req.error ?? new Error('No se pudo abrir el almacenamiento del navegador.')); };
                req.onblocked = () => reject(new Error('El almacenamiento está bloqueado por otra pestaña de la app. Ciérrala y recarga.'));
            });
        }
        return this.dbp;
    }
    async load() {
        const db = await this.open();
        return new Promise((resolve, reject) => {
            const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(KEY);
            req.onsuccess = () => resolve(req.result ?? null);
            req.onerror = () => reject(req.error);
        });
    }
    async save(data) {
        const db = await this.open();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE, 'readwrite', { durability: 'strict' });
            tx.objectStore(STORE).put(data, KEY);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error ?? new Error('No se pudo guardar.'));
            tx.onabort = () => reject(tx.error ?? new Error('No se pudo guardar (almacenamiento lleno o bloqueado).'));
        });
    }
}
