import * as money from "@convex/lib/money";
import type { ProfitPlan } from "./types";

export function calculatePriceFromPlan(cost: number, percentage: number, rounding: ProfitPlan["rounding"]) {
  const raw = money.markup(cost, percentage);
  const value =
    rounding === "up"
      ? Math.ceil(raw)
      : rounding === "down"
        ? Math.floor(raw)
        : rounding === "nearest"
          ? Math.round(raw)
          : raw;
  return money.round(value);
}

export const lineTotal = (quantity: number | string, unitPrice: number | string) =>
  money.mul(money.parse(unitPrice), Number(quantity) || 0);
