import type { Doc } from "@convex/_generated/dataModel";

type Bank = Pick<Doc<"banks">, "_id" | "name" | "bankName" | "accountNumber">;

/** «Banco · número»: lo que distingue dos cuentas con un nombre parecido. */
export const bankDetail = (bank: Bank) => [bank.bankName, bank.accountNumber].filter(Boolean).join(" · ");

/** Opción de cuenta: `label` es lo que queda escrito en el campo; `name` y `detail`, las dos líneas de la lista. */
export function bankOption(bank: Bank) {
  const detail = bankDetail(bank);
  return { value: bank._id as string, label: detail ? `${bank.name} · ${detail}` : bank.name, name: bank.name, detail };
}

export function OptionText({ option }: { option: { label: string; name?: string; detail?: string } }) {
  if (!option.detail) return <>{option.name ?? option.label}</>;
  return (
    <span className="block min-w-0 py-0.5">
      <span className="block break-words">{option.name}</span>
      <span className="block text-xs text-muted-foreground tabular-nums">{option.detail}</span>
    </span>
  );
}
