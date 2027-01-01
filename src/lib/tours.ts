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
  { target: "buscar", title: "Buscar", text: "Busca por cliente, placa o número. Las órdenes cerradas están en Órdenes." },
];

export const ORDER_TOUR: TourStep[] = [
  { target: "orden-fases", title: "Fase actual", text: "Muestra en qué va la orden. Selecciona una fase anterior para regresar la orden." },
  { target: "orden-editar", title: "Editar", text: "Cambia cliente, vehículo o datos del ingreso." },
  { target: "orden-pestanas", title: "Secciones", text: "Trabajos, ingreso, kilometraje, cobros e historial de cambios." },
  { target: "orden-items", title: "Repuestos y servicios", text: "Busca aquí para agregarlos. Los repuestos se descuentan al iniciar la reparación." },
  { target: "orden-cobros", title: "Cobros", text: "Registra los pagos. Si queda saldo al entregar, puedes cerrar la orden a crédito." },
  { target: "orden-pie", title: "Total y siguiente paso", text: "Revisa el total y el saldo, y avanza la orden a la fase siguiente." },
];

export const CASH_TOUR: TourStep[] = [
  { target: "caja-estado", title: "Apertura y cierre", text: "Abre la caja cada día con el fondo inicial. Al cerrar, ingresa el efectivo contado y se registra la diferencia." },
  { target: "caja-movimiento", title: "Movimiento", text: "Registra ingresos, egresos y anticipos en efectivo que no vienen de una orden o venta." },
  { target: "caja-saldos", title: "Saldos por método", text: "Efectivo esperado en caja y lo cobrado por transferencia y tarjeta." },
  { target: "lista", title: "Movimientos de caja", text: "Solo muestra la caja abierta. Selecciona una fila para ver su detalle." },
  { target: "secciones", title: "Cierres", text: "Las cajas cerradas quedan en «Cierres», con su arqueo y sus movimientos." },
  { target: "buscar", title: "Buscar", text: "Filtra los movimientos por descripción, origen o medio." },
];

export const CLOSINGS_TOUR: TourStep[] = [
  { target: "cierres-lista", title: "Cierres guardados", text: "Selecciona un cierre para ver el arqueo, los cobros por banco y sus movimientos, o imprimirlo." },
  { target: "secciones", title: "Caja de hoy", text: "Vuelve a la caja abierta." },
];

export const BANK_TOUR: TourStep[] = [
  { target: "banco-cuentas", title: "Cuentas y redes", text: "Selecciona una cuenta o red para ver solo sus movimientos. «Todas las cuentas» quita el filtro." },
  { target: "banco-movimiento", title: "Movimiento", text: "Depósitos (de cajas cerradas u otros), egresos, traspasos entre cuentas y liquidaciones de tarjeta." },
  { target: "fechas", title: "Periodo", text: "Cambia el rango de fechas que se muestra." },
  { target: "lista", title: "Movimientos", text: "La columna Saldo indica cómo quedó la cuenta tras cada movimiento." },
  { target: "secciones", title: "Conciliación", text: "Compara cada cuenta con su estado de cuenta." },
  { target: "buscar", title: "Buscar", text: "Filtra por descripción, origen o medio." },
];

export const RECONCILIATION_TOUR: TourStep[] = [
  { target: "conciliacion-nueva", title: "Nueva conciliación", text: "Elige la cuenta y el mes, e ingresa los saldos de tu estado de cuenta." },
  { target: "conciliacion-lista", title: "Conciliaciones", text: "Abre una para marcar los movimientos que aparecen en el banco. Se cierra cuando no queda diferencia." },
];

export const EXPENSES_TOUR: TourStep[] = [
  { target: "gasto-nuevo", title: "Nuevo gasto", text: "Vivienda, alimentación, transporte, combustible u otros. Se paga desde la caja o una cuenta bancaria." },
  { target: "filtros", title: "Categoría y fechas", text: "Filtra los gastos que quieres revisar." },
  { target: "gasto-lista", title: "Gastos", text: "Muestra el documento, el origen del dinero y permite anular." },
  { target: "buscar", title: "Buscar", text: "Busca por detalle o número de documento." },
];

export const PAYROLL_TOUR: TourStep[] = [
  { target: "nomina-nuevo", title: "Crear lote", text: "Elige año y mes, y crea el lote con los trabajadores activos." },
  { target: "nomina-lotes", title: "Lotes", text: "Cada lote es un periodo. Selecciónalo para ver su detalle." },
  { target: "nomina-detalle", title: "Detalle del lote", text: "Los anticipos pendientes se cargan solos. Ajusta sueldos y descuentos, confirma y registra cada pago." },
];

export const PURCHASES_TOUR: TourStep[] = [
  { target: "compra-nueva", title: "Nueva compra", text: "Elige el proveedor y el documento. Se crea en borrador." },
  { target: "compra-xml", title: "Factura XML", text: "Carga el XML del SRI y la compra se llena sola." },
  { target: "compra-resumen", title: "Resumen", text: "Borradores, saldos y vencimientos. Selecciona una tarjeta para filtrar." },
  { target: "filtros", title: "Vistas", text: "Compras, deuda por proveedor y agenda de pagos." },
  { target: "buscar", title: "Buscar", text: "Busca por proveedor o número de documento." },
];

export const PURCHASE_ITEMS_TOUR: TourStep[] = [
  { target: "pasos", title: "Pasos", text: "Productos, Revisar y Completar. Todo se guarda solo." },
  { target: "compra-buscador", title: "Agregar productos", text: "Busca por nombre, código o número de parte. Para un servicio, escribe la descripción y pulsa Agregar." },
  { target: "compra-lineas", title: "Ítems", text: "Edita código, cantidad y costo, o consulta la ficha del producto." },
  { target: "compra-totales", title: "Totales y pagos", text: "Total de la compra, plan de cuotas y pagos." },
];

export const PURCHASE_REVIEW_TOUR: TourStep[] = [
  { target: "carga-margen", title: "Ganancia", text: "Porcentaje para proponer el precio de venta de los productos nuevos." },
  { target: "carga-tabla", title: "Revisar líneas", text: "«Entra» decide qué suma al inventario. Un servicio queda fuera y puedes guardarlo en Servicios para cobrarlo en una orden." },
  { target: "pasos", title: "Completar", text: "Elige «Cargar y pagar» o «Solo cargar», si queda pendiente con el proveedor." },
];

export const XML_TOUR: TourStep[] = [
  { target: "xml-zona", title: "Factura XML", text: "Arrastra el XML, revisa proveedor y líneas, y se crea la compra en borrador." },
];

export const SALES_TOUR: TourStep[] = [
  { target: "venta-nueva", title: "Nueva venta", text: "Venta de mostrador, sin orden de trabajo." },
  { target: "filtros", title: "Estado y fechas", text: "Filtra las ventas." },
  { target: "lista", title: "Ventas", text: "Selecciona una para agregar productos, cobrar o facturar." },
  { target: "buscar", title: "Buscar", text: "Busca por número, cliente o producto." },
];

export const STOCK_TOUR: TourStep[] = [
  { target: "producto-nuevo", title: "Nuevo producto", text: "Registra código, precios, stock mínimo y ubicación." },
  { target: "categorias", title: "Categorías y proveedores", text: "Filtra el catálogo y organiza las categorías." },
  { target: "lista", title: "Productos", text: "Selecciona uno para ver su ficha. Marca varios para ajustar el stock." },
  { target: "ajustes-historial", title: "Historial de ajustes", text: "Cambios de stock con usuario, fecha y motivo." },
  { target: "buscar", title: "Buscar", text: "Busca por nombre, código o número de parte." },
];

export const ADJUSTMENTS_TOUR: TourStep[] = [
  { target: "ajuste-lista", title: "Ajustes registrados", text: "Cada ajuste es permanente. Puedes imprimir su reporte." },
];

export const PEOPLE_TOUR: TourStep[] = [
  { target: "persona-nueva", title: "Nueva persona", text: "Clientes, proveedores y trabajadores; una persona puede tener varios roles." },
  { target: "filtros", title: "Tipo", text: "Muestra solo un rol." },
  { target: "lista", title: "Personas", text: "Selecciona una para ver su actividad, sus vehículos o sus compras." },
  { target: "buscar", title: "Buscar", text: "Busca por nombre, cédula o teléfono." },
];

export const VEHICLES_TOUR: TourStep[] = [
  { target: "vehiculo-nuevo", title: "Nuevo registro", text: "Se vincula a su propietario." },
  { target: "filtros", title: "Filtros", text: "En taller, sin visita reciente y otros." },
  { target: "lista", title: "Listado", text: "Selecciona uno para ver su historial de órdenes." },
  { target: "buscar", title: "Buscar", text: "Busca por placa, marca o propietario." },
];

export const SERVICES_TOUR: TourStep[] = [
  { target: "servicio-nuevo", title: "Nuevo servicio", text: "Define precio y si se cobra por unidad o por hora." },
  { target: "filtros", title: "Filtros", text: "Por forma de cobro y estado." },
  { target: "lista", title: "Catálogo", text: "Estos servicios se agregan a órdenes y cotizaciones." },
  { target: "buscar", title: "Buscar", text: "Busca por nombre." },
];

export const HISTORY_TOUR: TourStep[] = [
  { target: "filtros", title: "Filtros", text: "Por estado y fechas. Arriba se cambia entre órdenes, cotizaciones e históricas." },
  { target: "lista", title: "Órdenes", text: "Selecciona una para ver su detalle." },
  { target: "buscar", title: "Buscar", text: "Busca por número, placa o cliente." },
];

export const QUOTES_TOUR: TourStep[] = [
  { target: "filtros", title: "Filtros", text: "Por fechas. Arriba se cambia entre órdenes, cotizaciones e históricas." },
  { target: "lista", title: "Cotizaciones", text: "Selecciona una para editarla, imprimirla o convertirla en orden de trabajo." },
  { target: "buscar", title: "Buscar", text: "Busca por cliente o placa." },
];

export const HOME_TOUR: TourStep[] = [
  { target: "inicio-citas", title: "Citas de hoy", text: "Los vehículos que se esperan hoy. «Ver citas» abre la semana completa." },
  { target: "inicio-resumen", title: "Inicio", text: "Accesos a los módulos y el estado de la caja del día." },
];

export const SETTINGS_TOUR: TourStep[] = [
  { target: "ajustes-menu", title: "Secciones", text: "Datos del taller, operación y tu cuenta." },
  { target: "ajustes-contenido", title: "Ajustes", text: "Edita la sección elegida y pulsa «Guardar» cuando aparezca arriba." },
];

export const CITAS_TOUR: TourStep[] = [
  { target: "cita-nueva", title: "Nueva cita", text: "Anota cuándo viene o debe volver un vehículo. El cliente puede no estar registrado todavía." },
  { target: "cita-semana", title: "Semana", text: "Avanza o retrocede por semanas; «Hoy» vuelve a la actual." },
  { target: "cita-vencidas", title: "Sin atender", text: "Citas pendientes de días anteriores. Selecciona una para reprogramarla." },
  { target: "cita-dias", title: "Días", text: "Cuando llegue el vehículo, pulsa «Crear orden»: los datos pasan a la orden de trabajo." },
];
