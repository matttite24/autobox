"use client";

import { useEffect } from "react";
import type { ReactElement } from "react";

export function PdfTabLoader({
  pdfDocument,
  title,
}: {
  pdfDocument: ReactElement;
  title: string;
}) {
  useEffect(() => {
    window.document.title = title;
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => window.print());
    });
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
  }, [title]);

  return (
    <div className="print-tab min-h-screen bg-[#e9e9e6] p-6">
      <style jsx global>{`
        @page { size: A4; margin: 12mm; }
        @media print {
          html, body { background: #ffffff !important; }
          body * { visibility: hidden; }
          .print-tab, .print-tab * { visibility: visible; }
          .print-tab { position: absolute; inset: 0; padding: 0; background: white; display: block; }
          .print-document { box-shadow: none !important; max-width: none !important; }
        }
      `}</style>
      <div className="mx-auto max-w-[800px] shadow-[0_2px_12px_rgba(0,0,0,0.1)]">
        {pdfDocument}
      </div>
    </div>
  );
}
