/**
 * Recorridos de ayuda. Cada paso señala un elemento marcado con `data-tour="…"`;
 * si no está en pantalla (teléfono, sin órdenes, otro estado), el paso se salta.
 */
export type TourStep = { target: string; title: string; text: string };

export const BOARD_TOUR: TourStep[] = [
  { target: "nueva-orden", title: "Nueva orden", text: "Registra el ingreso: cliente, vehículo y motivo." },
  { target: "columnas", title: "Fases del trabajo", text: "Cada orden avanza por Recepción, En reparación, Terminado y Entregado." },
  { target: "tarjeta", title: "Tarjeta", text: "Selecciónala para ver el detalle, agregar repuestos y cobrar." },
  { target: "ordenar", title: "Ordenar", text: "Cambia el orden de las tarjetas: por antigüedad, entrega o monto." },
  { target: "buscar", title: "Buscar", text: "Busca por cliente, placa o número. Las órdenes cerradas están en Historial." },
];

export const ORDER_TOUR: TourStep[] = [
  { target: "orden-fases", title: "Fase actual", text: "Muestra en qué va la orden. Selecciona una fase anterior para regresar la orden." },
  { target: "orden-editar", title: "Editar", text: "Cambia cliente, vehículo o datos del ingreso." },
  { target: "orden-pestanas", title: "Secciones", text: "Trabajos, ingreso, kilometraje, cobros e historial de cambios." },
  { target: "orden-items", title: "Repuestos y servicios", text: "Busca aquí para agregarlos. Los repuestos se descuentan al iniciar la reparación." },
  { target: "orden-cobros", title: "Cobros", text: "Registra los pagos. Si queda saldo al entregar, puedes cerrar la orden a crédito." },
  { target: "orden-pie", title: "Total y siguiente paso", text: "Revisa el total y el saldo, y avanza la orden a la fase siguiente." },
];
