# Diseño de Autobox

Cómo se arma una pantalla en este proyecto. El kit de componentes (`src/components/ui`, basado en coss/Base UI)
dice qué piezas hay; este documento dice cómo se usan juntas. Ante una duda, gana lo que ya hacen las
pantallas citadas como referencia.

## Principios

- Interfaz en español, limpia y sin adornos. Primero el dato que se busca; la explicación, en una línea.
- El teléfono es un uso real del taller: toda pantalla se diseña para 375 px y para escritorio.
- Antes de crear una pieza, buscar la que ya existe.

## Estructura de una pantalla

```tsx
<div className="flex h-full w-full min-w-0 flex-col overflow-hidden">
  <AppHeader title="…" mobileTitle="…" … />
  <main className="min-h-0 flex-1 overflow-auto p-4 sm:p-6">…</main>
</div>
```

- Encabezado: siempre `AppHeader` (`src/components/app-header.tsx`). Título,
  búsqueda y acciones van a la barra superior; `filters` y `view` quedan en la franja de abajo.
- `search` para la búsqueda, `filters` para chips, `view` para el botón principal («Nuevo …»), `actions` para el resto.
- Botones del encabezado: `size="sm"`. Nunca un botón a todo el ancho (`w-full`) en el encabezado.
- El botón principal lleva `PlusIcon` y en el teléfono se queda solo con el icono (`aria-label` obligatorio).
- Pantallas de detalle: página propia (no modal) con «Volver» (`ChevronLeftIcon`, `variant="ghost"`).
  Contenido centrado con `mx-auto max-w-6xl`. Referencia: `caja/cierres/[id]`, `compras/[id]`.
- Listas hermanas en una sola entrada del menú (Órdenes: cerradas, cotizaciones, históricas): control segmentado en
  `AppHeader tabs={…}`, visible también en el teléfono. Referencia: `ordenes/historial-view.tsx`.
- Módulos con secciones (Caja, Bancos): `ModuleTabs` bajo el encabezado; la acción principal de la pantalla va
  como `children`, al final de esa fila, no en la barra superior.

El buscador va en `search`, no en un campo propio. La barra superior (`app-shell.tsx`) va de lado a lado, con el
icono y el taller a la izquierda y las notificaciones a la derecha; comprimir el menú lateral no la mueve. El menú se abre y se
cierra con una sola animación (200 ms, sin esperas): nada de márgenes que cambien de golpe ni bloques que se desmonten al colapsar. Está siempre, también mientras carga: ninguna pantalla la
pone ni la quita. Lo que cambia entre teléfono y escritorio se decide con CSS (`md:`), no con `isMobile`, o se ve saltar al entrar.

## Cuándo usar cada contenedor

| Caso | Contenedor |
|---|---|
| Crear o editar | `Drawer position="right" variant="inset"` |
| Filtros en el teléfono | `Drawer position="bottom"` (lo hace `AppHeader`) |
| Ver un registro con poco contenido | `Sheet` |
| Ver un registro con tablas o muchos datos | página propia |
| Confirmar un borrado o anulación | `ConfirmDeleteButton` (dos toques) o `AlertDialog`. No usar `window.confirm` |

### Cajones: siempre montados

Un cajón que se crea ya abierto **no anima**. Se deja montado y se controla con `open`; el estado del
formulario vive en un componente dentro de `DrawerPopup`, que se desmonta al cerrar y así empieza vacío.

```tsx
// Mal: {creating && <Drawer open …/>}
// Bien:
<Drawer position="right" open={open} onOpenChange={(next) => !next && onClose()}>
  <DrawerPopup variant="inset">
    <Formulario onClose={onClose} />
  </DrawerPopup>
</Drawer>
```

Dentro: `DrawerHeader` (título y una línea de descripción), `form` con `DrawerPanel className="grid gap-4"`
y `DrawerFooter` con «Cancelar» (`outline`) y la acción. Referencia: `gastos/page.tsx`.

## Formularios

- Cada campo: `div.space-y-2` con `Label` y control. Campos cortos relacionados, en `grid grid-cols-2 gap-3`.
- Dinero: `MoneyInput`. Listas: `SelectField`. Fechas: `DateField` (`src/components/ui/date-field.tsx`), nunca `Input type="date"`.
- El botón de guardar se desactiva mientras falte algo y muestra `loading` al enviar.
- Errores del servidor: `toastManager.add({ type: "error", title, description: errorMessage(error, …) })`.
- Si algo bloquea la acción (caja cerrada), decirlo dentro del formulario.

## Listas y tablas

- Tabla dentro de `rounded-xl border bg-card`; montos a la derecha con `tabular-nums`.
- En el teléfono: `MobileList`/`MobileCard`, u ocultar columnas y resumirlas bajo el texto principal.
- Sin scroll horizontal: los textos largos (cliente, vehículo, estado) pasan a otra línea (`whitespace-normal break-words leading-snug`,
  porque `TableCell` no parte texto). Si aún no caben, las columnas secundarias se ocultan según el ancho del contenido
  (`@container`, no `md:`: el menú lateral resta espacio). Referencia: `ordenes/order-history-list.tsx`.
- Estado vacío con ilustración (orden sin ítems, cobros sin pagos, sin cambio de aceite programado; 96 px): dibujo de `public/Dummies/` centrado sobre la frase, `alt=""`.
- Estado vacío: una frase que diga qué hacer. Cargando: `Skeleton`, no «Cargando…» suelto en páginas.
- Mientras carga nunca se afirma nada: ni `$0.00`, ni «0 resultados», ni «no hay…», ni «caja cerrada». `undefined` (cargando) y vacío
  son casos distintos: importes y contadores con `Skeleton`; a `PaginationBar` se le pasa `total={result?.total}`, sin `?? 0`.
- Tabla con campos editables o muchas columnas: tabla si hay ancho y ficha apilada si no, con el mismo código (`@max-2xl:grid` en la fila y
  la etiqueta del dato con `@2xl:hidden`). Referencia: `compras/purchase-lines-table.tsx`.
- `Skeleton` es un `div`: no puede ir dentro de un `<p>`.
- Lo que solo aparece al pasar el ratón también debe verse en pantallas táctiles (`pointer-coarse:opacity-100`).
- Franja de filtros: si hay más de cuatro o cinco piezas (interruptor, estado, fecha), el estado va en un desplegable
  (`SelectField size="sm"`), todo a la misma altura y con las puntas redondas (`rounded-full`) como los chips, no en una fila de chips. Referencia: `ordenes/order-history-list.tsx`.
- Filtro activo: tiene que notarse. Chips con relleno sólido; en tarjetas seleccionables, relleno y check.
- Rango de fechas: junto al texto del rango, botón «Filtrar fechas».

## Color

Solo variables del tema (`src/app/globals.css`); ningún color suelto. Todo debe verse bien en claro y oscuro.

| Significado | Clases |
|---|---|
| Entra dinero, correcto | `text-success-foreground`, `bg-success/10` |
| Sale dinero, error, faltante | `text-destructive-foreground`, `bg-destructive/10` |
| Atención, sobrante | `text-warning-foreground`, `bg-warning/10` |
| Secundario | `text-muted-foreground`, `bg-muted` |

El color nunca es la única señal: acompañarlo con signo, texto o icono.

## Iconos

- Todos salen de `src/components/icons` (Invar, versión fija). Si falta uno, se añade ahí.
- No instalar `lucide-react`. `components.json` aún lo declara: al añadir un componente del registro, cambiar sus
  importaciones a `@/components/icons`.
- Tamaños: `size-4` en botones, 16 en filas, 18 en el menú. Sin animaciones.
- Relleno (`fill="filled"`) solo en la opción activa del menú y de la barra inferior.

## Dinero y fechas

- Formatear con `money.format` y calcular con `@convex/lib/money`; nunca sumar decimales a mano.
- Fechas en `es-EC`. En Caja, Bancos y Gastos con día de la semana: `formatDay` y `formatDayTime` (`@/lib/format-day`). El día del taller es el de Ecuador (`@convex/lib/dates`).

## Accesibilidad

- Botones de solo icono con `aria-label`. Filtros con `aria-pressed`. Foco visible (`focus-visible:ring-2`).

## Antes de dar por terminado

- Verlo a 375 px y en escritorio, en claro y oscuro.
- Abrir y cerrar cada cajón para comprobar la animación.

## Textos largos en diálogos

Un `grid` dentro de un diálogo o cajón lleva `grid-cols-1`: sin él la columna crece hasta el texto más largo y se
desborda. En una lista para elegir (proveedores, clientes, productos) el nombre pasa a otra línea (`break-words`), no se corta.

## Procesos por pasos

Si algo se completa en varias pantallas (una compra: productos → revisar → completar), las acciones del encabezado son
los pasos numerados (`components/compras/purchase-steps.tsx`). La decisión final va en un diálogo, no en más botones del encabezado.

## Volver

Una pantalla de detalle usa la flecha a la izquierda del título (`<AppHeader back={{ href, label }}>`), después del botón
de la barra lateral. No pongas botones «Volver» entre las acciones de la derecha.

## Fichas de detalle

Cada dato aparece una sola vez: si el título o el monto ya lo dicen, no se repite en una etiqueta ni en otra fila.
Orden: qué fue y cuándo → monto → quién → cómo se pagó → comprobante → enlace al documento, con su nombre («Ver orden»).

Ficha de un registro con historial (vehículo): contacto a un toque, datos en cuadrícula, lo que está en curso aparte y arriba, y
cada fila abre su documento; el detalle se despliega con un control propio debajo. Referencia: `vehiculos/vehicle-details-sheet.tsx`.
Si además hay datos e historia larga (producto), la acción va junto a su dato (ajustar, junto al stock) y el resto en pestañas.
Referencia: `inventario/inventory-details.tsx`.

## Listas en pantallas chicas

Un solo desplazamiento vertical: el de la página. La lista no lleva altura fija ni scroll propio (solo desde `xl`), y lo
que en escritorio es una columna lateral pasa a ser una fila que se desliza. La pantalla usa `h-full`, no `100dvh`.

## Elegir una cuenta bancaria

Siempre con `bankOption` (`components/finanzas/bank-option.tsx`): nombre y, debajo, banco y número.

## Ayudas en pantalla (recorridos)

- Cada pantalla pasa su recorrido a `AppHeader` con `tour={…}`; el botón «?» solo sale en PC.
- Los pasos viven en `src/lib/tours.ts` y apuntan a `data-tour="nombre"`. Un paso cuyo objetivo no está visible se omite.
- Al cambiar lo que hace una pantalla, revisa también el texto de su recorrido.

## Menús

- El menú lateral agrupa por tarea (Taller, Directorio, Inventario, Finanzas) y Ajustes va al fondo.
- Una pantalla con muchas secciones lleva su propio menú dentro (ver `settings-nav.tsx`), no subitems en el lateral. En el teléfono es una fila que se desliza.

## Búsqueda sin resultados

Si no hay coincidencias, se dice primero y debajo van los parecidos con «Quizás buscabas:». Van aparte de los resultados y solo se
eligen tocándolos: Enter y las flechas no llegan a ellos, para no meter un repuesto parecido por error.

## Precio y stock al buscar

- Al buscar para una orden o venta, el precio se muestra con IVA y la etiqueta «con IVA»; se guarda sin IVA. En compras se muestra el costo.
- Existencias: `StockText` (`components/inventario/stock-text.tsx`). Verde si hay, naranja si llegó al mínimo del producto, rojo si no queda.

## Elegir a una persona

Un cliente se busca en el servidor mientras se escribe: `usePeopleSearch` o `PersonSelect` (`components/clientes/person-select.tsx`).
`usePeople` es para proveedores y trabajadores, que son pocos. `useAllPeople` lee la lista entera: solo al importar un archivo.

## Si algo falla

`src/app/(app)/error.tsx` recoge cualquier fallo de una pantalla sin quitar el menú. Un id que llega por la URL se valida en el
servidor con `ctx.db.normalizeId` y devuelve `null`: la pantalla dice que no existe.
