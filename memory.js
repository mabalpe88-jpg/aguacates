/** Almacén en memoria que serializa como el navegador; sirve para las pruebas ("cerrar y abrir" = nuevo Repo sobre el mismo almacén). */
export class MemoryStore {
    json = null;
    saves = 0;
    failNext = false;
    async load() {
        return this.json ? JSON.parse(this.json) : null;
    }
    async save(data) {
        if (this.failNext) {
            this.failNext = false;
            throw new Error('fallo simulado de guardado');
        }
        this.json = JSON.stringify(data);
        this.saves += 1;
    }
}
