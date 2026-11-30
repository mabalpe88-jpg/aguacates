/** Versión del formato de los datos guardados en el navegador. Ver migrate.ts. */
export const SCHEMA_VERSION = 1;
/** Errores controlados de la aplicación. Se identifican por `code`. */
export class AppError extends Error {
    code;
    data;
    constructor(code, message, data) {
        super(message);
        this.name = 'AppError';
        this.code = code;
        this.data = data;
    }
}
export function isAppError(e, code) {
    return !!e && typeof e === 'object' && e.name === 'AppError' && (code === undefined || e.code === code);
}
export function errorMessage(e) {
    if (e && typeof e === 'object' && 'message' in e)
        return String(e.message);
    return String(e);
}
