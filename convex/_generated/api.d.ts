/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as access from "../access.js";
import type * as activity from "../activity.js";
import type * as appointments from "../appointments.js";
import type * as auth from "../auth.js";
import type * as banks from "../banks.js";
import type * as cashSessions from "../cashSessions.js";
import type * as categories from "../categories.js";
import type * as clients from "../clients.js";
import type * as countelseg_calculo from "../countelseg/calculo.js";
import type * as countelseg_cliente from "../countelseg/cliente.js";
import type * as countelseg_facturas from "../countelseg/facturas.js";
import type * as countelseg_notas from "../countelseg/notas.js";
import type * as countelseg_privado from "../countelseg/privado.js";
import type * as countelseg_publico from "../countelseg/publico.js";
import type * as crons from "../crons.js";
import type * as debug from "../debug.js";
import type * as expenses from "../expenses.js";
import type * as finances from "../finances.js";
import type * as http from "../http.js";
import type * as inventory from "../inventory.js";
import type * as inventory_adjustments from "../inventory_adjustments.js";
import type * as legacyMigration from "../legacyMigration.js";
import type * as legacyOrders from "../legacyOrders.js";
import type * as lib_activity from "../lib/activity.js";
import type * as lib_cash from "../lib/cash.js";
import type * as lib_credit from "../lib/credit.js";
import type * as lib_dates from "../lib/dates.js";
import type * as lib_expenses from "../lib/expenses.js";
import type * as lib_importInventory from "../lib/importInventory.js";
import type * as lib_importPeople from "../lib/importPeople.js";
import type * as lib_importShared from "../lib/importShared.js";
import type * as lib_importVehicles from "../lib/importVehicles.js";
import type * as lib_installments from "../lib/installments.js";
import type * as lib_inventoryCount from "../lib/inventoryCount.js";
import type * as lib_inventorySearch from "../lib/inventorySearch.js";
import type * as lib_invitations from "../lib/invitations.js";
import type * as lib_items from "../lib/items.js";
import type * as lib_legacyMigration from "../lib/legacyMigration.js";
import type * as lib_legacyOrders from "../lib/legacyOrders.js";
import type * as lib_legacySummary from "../lib/legacySummary.js";
import type * as lib_limits from "../lib/limits.js";
import type * as lib_lots from "../lib/lots.js";
import type * as lib_mcpGuide from "../lib/mcpGuide.js";
import type * as lib_money from "../lib/money.js";
import type * as lib_orderLog from "../lib/orderLog.js";
import type * as lib_passwordHash from "../lib/passwordHash.js";
import type * as lib_payments from "../lib/payments.js";
import type * as lib_people from "../lib/people.js";
import type * as lib_peopleIndex from "../lib/peopleIndex.js";
import type * as lib_purchaseProducts from "../lib/purchaseProducts.js";
import type * as lib_purchaseServices from "../lib/purchaseServices.js";
import type * as lib_purchaseTax from "../lib/purchaseTax.js";
import type * as lib_purchaseView from "../lib/purchaseView.js";
import type * as lib_revenue from "../lib/revenue.js";
import type * as lib_roles from "../lib/roles.js";
import type * as lib_searchText from "../lib/searchText.js";
import type * as lib_stock from "../lib/stock.js";
import type * as lib_stockLevel from "../lib/stockLevel.js";
import type * as lib_stockMovement from "../lib/stockMovement.js";
import type * as lib_symptoms from "../lib/symptoms.js";
import type * as lib_taxes from "../lib/taxes.js";
import type * as lib_transactions from "../lib/transactions.js";
import type * as lib_units from "../lib/units.js";
import type * as maintenance from "../maintenance.js";
import type * as mcp from "../mcp.js";
import type * as mcpAccess from "../mcpAccess.js";
import type * as mcpLog from "../mcpLog.js";
import type * as mcpMoney from "../mcpMoney.js";
import type * as mcpRead from "../mcpRead.js";
import type * as mcpReadMore from "../mcpReadMore.js";
import type * as mcpWrite from "../mcpWrite.js";
import type * as notifications from "../notifications.js";
import type * as onboarding from "../onboarding.js";
import type * as orderHistory from "../orderHistory.js";
import type * as organizations from "../organizations.js";
import type * as passwords from "../passwords.js";
import type * as payment_networks from "../payment_networks.js";
import type * as payroll from "../payroll.js";
import type * as purchases from "../purchases.js";
import type * as reconciliations from "../reconciliations.js";
import type * as reports from "../reports.js";
import type * as sales from "../sales.js";
import type * as services from "../services.js";
import type * as setup from "../setup.js";
import type * as team from "../team.js";
import type * as users from "../users.js";
import type * as vehicles from "../vehicles.js";
import type * as work_orders from "../work_orders.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  access: typeof access;
  activity: typeof activity;
  appointments: typeof appointments;
  auth: typeof auth;
  banks: typeof banks;
  cashSessions: typeof cashSessions;
  categories: typeof categories;
  clients: typeof clients;
  "countelseg/calculo": typeof countelseg_calculo;
  "countelseg/cliente": typeof countelseg_cliente;
  "countelseg/facturas": typeof countelseg_facturas;
  "countelseg/notas": typeof countelseg_notas;
  "countelseg/privado": typeof countelseg_privado;
  "countelseg/publico": typeof countelseg_publico;
  crons: typeof crons;
  debug: typeof debug;
  expenses: typeof expenses;
  finances: typeof finances;
  http: typeof http;
  inventory: typeof inventory;
  inventory_adjustments: typeof inventory_adjustments;
  legacyMigration: typeof legacyMigration;
  legacyOrders: typeof legacyOrders;
  "lib/activity": typeof lib_activity;
  "lib/cash": typeof lib_cash;
  "lib/credit": typeof lib_credit;
  "lib/dates": typeof lib_dates;
  "lib/expenses": typeof lib_expenses;
  "lib/importInventory": typeof lib_importInventory;
  "lib/importPeople": typeof lib_importPeople;
  "lib/importShared": typeof lib_importShared;
  "lib/importVehicles": typeof lib_importVehicles;
  "lib/installments": typeof lib_installments;
  "lib/inventoryCount": typeof lib_inventoryCount;
  "lib/inventorySearch": typeof lib_inventorySearch;
  "lib/invitations": typeof lib_invitations;
  "lib/items": typeof lib_items;
  "lib/legacyMigration": typeof lib_legacyMigration;
  "lib/legacyOrders": typeof lib_legacyOrders;
  "lib/legacySummary": typeof lib_legacySummary;
  "lib/limits": typeof lib_limits;
  "lib/lots": typeof lib_lots;
  "lib/mcpGuide": typeof lib_mcpGuide;
  "lib/money": typeof lib_money;
  "lib/orderLog": typeof lib_orderLog;
  "lib/passwordHash": typeof lib_passwordHash;
  "lib/payments": typeof lib_payments;
  "lib/people": typeof lib_people;
  "lib/peopleIndex": typeof lib_peopleIndex;
  "lib/purchaseProducts": typeof lib_purchaseProducts;
  "lib/purchaseServices": typeof lib_purchaseServices;
  "lib/purchaseTax": typeof lib_purchaseTax;
  "lib/purchaseView": typeof lib_purchaseView;
  "lib/revenue": typeof lib_revenue;
  "lib/roles": typeof lib_roles;
  "lib/searchText": typeof lib_searchText;
  "lib/stock": typeof lib_stock;
  "lib/stockLevel": typeof lib_stockLevel;
  "lib/stockMovement": typeof lib_stockMovement;
  "lib/symptoms": typeof lib_symptoms;
  "lib/taxes": typeof lib_taxes;
  "lib/transactions": typeof lib_transactions;
  "lib/units": typeof lib_units;
  maintenance: typeof maintenance;
  mcp: typeof mcp;
  mcpAccess: typeof mcpAccess;
  mcpLog: typeof mcpLog;
  mcpMoney: typeof mcpMoney;
  mcpRead: typeof mcpRead;
  mcpReadMore: typeof mcpReadMore;
  mcpWrite: typeof mcpWrite;
  notifications: typeof notifications;
  onboarding: typeof onboarding;
  orderHistory: typeof orderHistory;
  organizations: typeof organizations;
  passwords: typeof passwords;
  payment_networks: typeof payment_networks;
  payroll: typeof payroll;
  purchases: typeof purchases;
  reconciliations: typeof reconciliations;
  reports: typeof reports;
  sales: typeof sales;
  services: typeof services;
  setup: typeof setup;
  team: typeof team;
  users: typeof users;
  vehicles: typeof vehicles;
  work_orders: typeof work_orders;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  mcp: import("@convex-dev/mcp/_generated/component.js").ComponentApi<"mcp">;
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
};
