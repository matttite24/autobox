import { Barcode } from "@/components/plantillas/barcode";

/** Etiqueta de producto de 62 × 29 mm (60 × 26,5 útiles: los márgenes de la página son de 1 mm). */
export function LabelDocument({ workshop, name, sku, location, price }: { workshop: string; name: string; sku: string; location?: string; price: string }) {
  return (
    <div style={{ width: "60mm", height: "26.5mm", margin: "0 auto", background: "#fff", color: "#000", overflow: "hidden", textAlign: "center", padding: "1mm", fontSize: 9, lineHeight: 1.2 }}>
      <div style={{ fontSize: 8 }}>{workshop}</div>
      <div style={{ fontWeight: 700, fontSize: 11 }}>{name}</div>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 4 }}>
        <span>{location}</span>
        <span style={{ fontWeight: 700, fontSize: 13 }}>{price}</span>
      </div>
      {sku && (
        <>
          <Barcode value={sku} format="CODE128" />
          <div style={{ fontSize: 8, lineHeight: 1 }}>{sku}</div>
        </>
      )}
    </div>
  );
}
