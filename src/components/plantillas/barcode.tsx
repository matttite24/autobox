"use client";

import { useEffect, useRef } from "react";

export function Barcode({ value, format = "CODE128" }: { value: string; format?: string }) {
  const ref = useRef<SVGSVGElement>(null);

  useEffect(() => {
    if (!ref.current || !value.trim()) return;
    let cancelled = false;
    import("jsbarcode").then(({ default: JsBarcode }) => {
      if (cancelled || !ref.current) return;
      try {
        JsBarcode(ref.current, value, {
          format,
          displayValue: false,
          margin: 2,
          width: 1.2,
          height: 30,
          background: "#ffffff",
          lineColor: "#000000",
        });
      } catch {
        // ignore invalid barcode chars
      }
    });
    return () => {
      cancelled = true;
    };
  }, [value, format]);

  return <svg ref={ref} className="mx-auto block max-w-full" />;
}
