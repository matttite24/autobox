/** Máximo de órdenes que el tablero trae por estado. El cliente avisa cuando una columna llega a este tope. */
export const MAX_ORDERS_PER_STATUS = 300;

/** Productos por tanda al importar un CSV (una mutación tiene tope de lecturas y escrituras). */
export const BULK_IMPORT_CHUNK = 300;
