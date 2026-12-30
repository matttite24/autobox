/**
 * Lo que puede hacer el asistente, contado a la persona. Alimenta la guía de Ajustes → Claude y el registro de
 * consultas. Al añadir o cambiar una herramienta en `mcp.ts`: actualizarla aquí y subir `MCP_VERSION`.
 */
export const MCP_VERSION = "0.10.0";
export const MCP_UPDATED = "31/12/2026";

type Tool = { name: string; can: string; example: string; log: string };

/** `needs`: el permiso de Ajustes → Claude sin el cual esas herramientas no hacen nada. */
type Group = { section: "Consultar" | "Hacer"; group: string; needs?: "money" | "invoicing"; tools: Tool[] };

export const MCP_GUIDE: Group[] = [
  {
    section: "Consultar",
    group: "Día a día",
    tools: [
      { name: "revisar_taller", can: "Lo pendiente de hoy", example: "¿Qué tengo pendiente hoy?", log: "Revisó los pendientes" },
      { name: "buscar", can: "Buscar clientes, placas, órdenes y productos", example: "Busca a Leonardo", log: "Buscó" },
      { name: "ver_citas", can: "Citas agendadas", example: "¿Quién viene esta semana?", log: "Consultó las citas" },
    ],
  },
  {
    section: "Consultar",
    group: "Órdenes y vehículos",
    tools: [
      { name: "listar_ordenes", can: "Órdenes, cotizaciones e historial anterior", example: "Órdenes completadas este mes", log: "Listó órdenes" },
      { name: "ver_orden", can: "Detalle de una orden con pagos y saldo", example: "Muéstrame la ORD-0012", log: "Abrió una orden" },
      { name: "ver_vehiculo", can: "Ficha e historial de un vehículo", example: "¿Qué se le hizo a la PCL1791?", log: "Abrió un vehículo" },
      { name: "listar_vehiculos", can: "Vehículos por revisar o sin volver", example: "¿Qué carros no vienen hace 6 meses?", log: "Listó vehículos" },
    ],
  },
  {
    section: "Consultar",
    group: "Clientes y proveedores",
    tools: [
      { name: "ver_cliente", can: "Datos, actividad y saldo de una persona", example: "¿Cuánto debe Leonardo?", log: "Abrió un cliente" },
      { name: "listar_personas", can: "Clientes, proveedores y trabajadores", example: "Lista mis proveedores", log: "Listó personas" },
    ],
  },
  {
    section: "Consultar",
    group: "Almacén y compras",
    tools: [
      { name: "ver_almacen", can: "Existencias, lotes y movimientos", example: "¿Qué repuestos están por acabarse?", log: "Consultó el almacén" },
      { name: "ver_servicios", can: "Precios de los servicios", example: "¿Cuánto cobramos por una alineación?", log: "Consultó los servicios" },
      { name: "ver_compras", can: "Compras a proveedores y lo que se les debe", example: "¿Qué compramos este mes?", log: "Consultó las compras" },
    ],
  },
  {
    section: "Consultar",
    group: "Dinero y ventas",
    tools: [
      { name: "resumen_ventas", can: "Ventas de un periodo", example: "¿Cuánto vendimos este mes?", log: "Consultó las ventas" },
      { name: "analizar_periodo", can: "Lo más vendido, mejores clientes y técnicos", example: "¿Quiénes fueron los mejores clientes del mes?", log: "Analizó un periodo" },
      { name: "ver_caja_y_bancos", can: "Caja, bancos, cuentas por cobrar y pagar", example: "¿Quién nos debe y cuánto debemos?", log: "Consultó caja y bancos" },
      { name: "ver_movimientos", can: "Entradas, salidas y gastos", example: "¿En qué gastamos este mes?", log: "Consultó movimientos de dinero" },
      { name: "ver_facturas", can: "Facturas electrónicas y notas de crédito", example: "¿Hay alguna factura rechazada?", log: "Consultó las facturas" },
    ],
  },
  {
    section: "Consultar",
    group: "Equipo y taller",
    tools: [
      { name: "ver_nomina", can: "Sueldos, nóminas y anticipos", example: "¿Qué anticipos están pendientes?", log: "Consultó la nómina" },
      { name: "ver_actividad", can: "Quién hizo qué", example: "¿Quién anuló ventas esta semana?", log: "Consultó la bitácora" },
      { name: "mi_taller", can: "Datos de la empresa y del equipo", example: "¿Quiénes están en el equipo?", log: "Consultó los datos del taller" },
    ],
  },
  {
    section: "Hacer",
    group: "Órdenes y citas",
    tools: [
      { name: "crear_orden", can: "Abrir una orden en Recepción", example: "Abre una orden para el Aveo de Ana: ruido al frenar", log: "Creó una orden" },
      { name: "crear_cotizacion", can: "Abrir una cotización, sin precios", example: "Cotiza cambio de pastillas para Ana", log: "Creó una cotización" },
      { name: "convertir_cotizacion", can: "Pasar una cotización a orden", example: "El cliente aprobó la COT-0003", log: "Convirtió una cotización" },
      { name: "agregar_a_orden", can: "Añadir repuestos, servicios y mano de obra", example: "Agrega 2 pastillas y el cambio de aceite a la ORD-0012", log: "Agregó a una orden" },
      { name: "corregir_linea", can: "Corregir o quitar una línea de una orden", example: "Quita el filtro de la ORD-0012", log: "Corrigió una línea" },
      { name: "anotar_orden", can: "Motivos, inspección y kilometraje", example: "En la ORD-0012 marca hecho el ruido y anota 50.000 km", log: "Anotó en una orden" },
      { name: "asignar_orden", can: "Poner técnico y fecha de entrega", example: "Asigna la ORD-0012 a Carlos para el viernes", log: "Asignó una orden" },
      { name: "cambiar_estado_orden", can: "Mover una orden en el tablero", example: "Pasa la ORD-0012 a en reparación", log: "Cambió el estado de una orden" },
      { name: "agendar_cita", can: "Agendar una cita", example: "Agenda a Ana el viernes a las 10", log: "Agendó una cita" },
      { name: "editar_cita", can: "Mover o cancelar una cita", example: "Pasa la cita de Ana al lunes", log: "Editó una cita" },
    ],
  },
  {
    section: "Hacer",
    group: "Clientes y vehículos",
    tools: [
      { name: "crear_cliente", can: "Registrar un cliente", example: "Registra a Ana Torres, 0991234567", log: "Creó un cliente" },
      { name: "crear_vehiculo", can: "Registrar un vehículo", example: "Añade a Ana un Aveo 2015, placa PCL1791", log: "Creó un vehículo" },
      { name: "actualizar_datos", can: "Completar datos de una persona o vehículo", example: "Cambia el teléfono de Leonardo", log: "Actualizó datos" },
    ],
  },
  {
    section: "Hacer",
    group: "Almacén y servicios",
    tools: [
      { name: "crear_producto", can: "Registrar un repuesto", example: "Crea el filtro de aceite, precio 8, categoría Filtros", log: "Creó un producto" },
      { name: "editar_producto", can: "Cambiar precio, mínimo o ubicación", example: "Sube las pastillas a 25", log: "Editó un producto" },
      { name: "ajustar_stock", can: "Corregir existencias tras un conteo", example: "Conté 7 filtros, ajusta el stock", log: "Ajustó existencias" },
      { name: "crear_servicio", can: "Añadir un servicio", example: "Crea el servicio de alineación a 15", log: "Creó un servicio" },
      { name: "editar_servicio", can: "Cambiar un servicio y su precio", example: "Sube la alineación a 18", log: "Editó un servicio" },
    ],
  },
  {
    section: "Hacer",
    group: "Compras",
    tools: [
      { name: "crear_proveedor", can: "Registrar un proveedor", example: "Registra a Repuestos Andinos como proveedor", log: "Creó un proveedor" },
      { name: "registrar_compra", can: "Guardar una factura de compra como borrador", example: "Registra esta factura (adjunta la foto)", log: "Registró una compra" },
      { name: "editar_compra", can: "Corregir una compra sin cargar", example: "La cantidad de filtros era 6", log: "Corrigió una compra" },
      { name: "cargar_compra", can: "Sumar la compra al almacén", example: "Carga esa compra al almacén", log: "Cargó una compra" },
    ],
  },
  {
    section: "Hacer",
    group: "Ventas",
    tools: [
      { name: "crear_venta", can: "Vender en mostrador", example: "Vende 2 filtros a Ana", log: "Creó una venta" },
    ],
  },
  {
    section: "Hacer",
    group: "Cobros, pagos y gastos",
    needs: "money",
    tools: [
      { name: "revisar_cobro", can: "Ver cómo quedaría un cobro, sin registrarlo", example: "Cobra 50 en efectivo de la ORD-0012", log: "Revisó un cobro" },
      { name: "registrar_cobro", can: "Anotarlo cuando lo confirmes", example: "Sí, regístralo", log: "Registró un cobro" },
      { name: "revisar_pago", can: "Ver un pago a proveedor antes de registrarlo", example: "Abona 100 a la factura 001-002", log: "Revisó un pago" },
      { name: "registrar_pago", can: "Anotarlo cuando lo confirmes", example: "Sí, regístralo", log: "Registró un pago" },
      { name: "revisar_gasto", can: "Ver un gasto antes de registrarlo", example: "Gasté 8 en transporte", log: "Revisó un gasto" },
      { name: "registrar_gasto", can: "Anotarlo cuando lo confirmes", example: "Sí, regístralo", log: "Registró un gasto" },
    ],
  },
  {
    section: "Hacer",
    group: "Caja",
    needs: "money",
    tools: [
      { name: "abrir_caja", can: "Abrir la caja del día", example: "Abre la caja con 50", log: "Abrió la caja" },
      { name: "revisar_cierre", can: "Comparar lo contado con lo esperado", example: "Cierra la caja, conté 180", log: "Revisó un cierre" },
      { name: "cerrar_caja", can: "Cerrarla cuando lo confirmes", example: "Sí, ciérrala", log: "Cerró la caja" },
    ],
  },
  {
    section: "Hacer",
    group: "Facturación",
    needs: "invoicing",
    tools: [
      { name: "revisar_factura", can: "Ver cómo saldría la factura, sin enviarla", example: "Factura la ORD-0012", log: "Revisó una factura" },
      { name: "enviar_factura", can: "Enviarla al SRI cuando la confirmes", example: "Sí, envíala", log: "Envió una factura" },
    ],
  },
];
