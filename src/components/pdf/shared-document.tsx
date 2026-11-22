"use client";

import type { ReactNode } from "react";
import * as money from "@convex/lib/money";

type LineItem = {
  id: string;
  type: "part" | "labor" | "service";
  description: string;
  quantity: number;
  unitPrice: number;
  total: number;
};

type Payment = {
  id: string;
  amount: number;
  method: "Efectivo" | "Tarjeta" | "Transferencia";
  date: number;
  reference?: string;
};

export function PdfDocumentShell({
  title,
  subtitle,
  organizationLines,
  documentLines,
  headingRight,
  sections,
  items,
  payments,
  totals,
  footerLeft,
  footerRight,
}: {
  title: string;
  subtitle: string;
  organizationLines: Array<{ label: string; value: string }>;
  documentLines: Array<{ label: string; value: string }>;
  headingRight?: { top: string; bottom: string };
  sections: ReactNode;
  items: LineItem[];
  payments?: Payment[];
  totals: Array<{ label: string; value: string; strong?: boolean }>;
  footerLeft: string;
  footerRight: string;
}) {
  return (
    <div className="print-document mx-auto max-w-[800px] bg-white p-8 text-[#111827]" style={{ fontFamily: "Helvetica, Arial, sans-serif", fontSize: 10, lineHeight: 1.35 }}>
      <div className="mb-[18px] flex justify-between gap-3 border-b border-[#d1d5db] pb-3">
        <div className="flex-1">
          <div className="text-base font-bold">{title}</div>
          <div className="mt-1 text-[9px] text-[#6b7280]">{subtitle}</div>
          <div className="mt-2">
            {organizationLines.map((line) => (
              <div key={line.label || line.value} className="mb-0.5 text-3xs font-medium">
                {line.value}
              </div>
            ))}
          </div>
        </div>
        {headingRight && (
          <div className="items-end text-right">
            <div className="mt-2 text-2xs font-bold uppercase">{headingRight.top}</div>
            <div className="text-[9px] uppercase text-[#6b7280]">{headingRight.bottom}</div>
          </div>
        )}
      </div>

      <div className="mb-0.5 rounded-[10px] border border-[#e5e7eb] p-2.5">
        <div className="mb-1.5 text-2xs font-bold uppercase tracking-wide">Documento</div>
        <div className="flex gap-2.5">
          {documentLines.map((line) => (
            <div key={line.label} className="flex-1">
              <div className="mb-0.5 text-[8px] text-[#6b7280]">{line.label}</div>
              <div className="text-3xs font-medium">{line.value}</div>
            </div>
          ))}
        </div>
      </div>

      {sections}

      <div className="mt-3 pt-2.5">
        <div className="mb-1.5 text-2xs font-bold uppercase tracking-wide">Detalle</div>
        <div className="overflow-hidden rounded-[10px] border border-[#e5e7eb]">
          <div className="flex border-b border-[#e5e7eb] bg-[#f9fafb]">
            <div className="basis-[0.9] py-2 px-2 text-[8px] font-bold text-[#374151]">Tipo</div>
            <div className="basis-3 py-2 px-2 text-[8px] font-bold text-[#374151]">Descripción</div>
            <div className="basis-[0.8] py-2 px-2 text-right text-[8px] font-bold text-[#374151]">Cant.</div>
            <div className="basis-1 py-2 px-2 text-right text-[8px] font-bold text-[#374151]">P. Unit.</div>
            <div className="basis-1 py-2 px-2 text-right text-[8px] font-bold text-[#374151]">Total</div>
          </div>
          {items.length === 0 ? (
            <div className="flex border-b border-[#f3f4f6]">
              <div className="py-1.5 px-2 text-[9px] text-[#6b7280]">Sin ítems registrados</div>
            </div>
          ) : (
            items.map((item) => (
              <div key={item.id} className="flex border-b border-[#f3f4f6]">
                <div className="basis-[0.9] py-1.5 px-2 text-[9px]">
                  {item.type === "part" ? "Repuesto" : item.type === "service" ? "Servicio" : "Mano de obra"}
                </div>
                <div className="basis-3 py-1.5 px-2 text-[9px]">{item.description}</div>
                <div className="basis-[0.8] py-1.5 px-2 text-right text-[9px]">{item.quantity}</div>
                <div className="basis-1 py-1.5 px-2 text-right text-[9px]">{money.formatPlain(item.unitPrice)}</div>
                <div className="basis-1 py-1.5 px-2 text-right text-[9px]">{money.formatPlain(item.total)}</div>
              </div>
            ))
          )}
        </div>
      </div>

      {payments && payments.length > 0 && (
        <div className="mt-3 pt-2.5">
          <div className="mb-1.5 text-2xs font-bold uppercase tracking-wide">Pagos</div>
          <div className="overflow-hidden rounded-[10px] border border-[#e5e7eb]">
            <div className="flex border-b border-[#e5e7eb] bg-[#f9fafb]">
              <div className="flex-1 py-2 px-2 text-[8px] font-bold text-[#374151]">Método</div>
              <div className="flex-1 py-2 px-2 text-right text-[8px] font-bold text-[#374151]">Monto</div>
              <div className="flex-[2] py-2 px-2 text-[8px] font-bold text-[#374151]">Referencia</div>
            </div>
            {payments.map((payment) => (
              <div key={payment.id} className="flex border-b border-[#f3f4f6]">
                <div className="flex-1 py-1.5 px-2 text-[9px]">{payment.method}</div>
                <div className="flex-1 py-1.5 px-2 text-right text-[9px]">{money.formatPlain(payment.amount)}</div>
                <div className="flex-[2] py-1.5 px-2 text-[9px]">{payment.reference || "—"}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="ml-auto mt-3 w-[190px] rounded-[10px] border border-[#e5e7eb] p-2.5">
        {totals.map((row) => (
          <div key={row.label} className="mb-1 flex justify-between">
            <span className={row.strong ? "mt-1.5 border-t border-[#e5e7eb] pt-1.5 text-2xs font-bold" : "text-[#6b7280]"}>
              {row.label}
            </span>
            <span className={row.strong ? "mt-1.5 border-t border-[#e5e7eb] pt-1.5 text-2xs font-bold" : undefined}>
              {row.value}
            </span>
          </div>
        ))}
      </div>

      <div className="mt-4 flex justify-between border-t border-[#e5e7eb] pt-2 text-[8px] text-[#6b7280]">
        <span>{footerLeft}</span>
        <span>{footerRight}</span>
      </div>
    </div>
  );
}
