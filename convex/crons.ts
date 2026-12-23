import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();
crons.interval("countelseg facturas", { minutes: 1 }, internal.countelseg.facturas.procesarVencidas, {});
crons.interval("countelseg notas de credito", { minutes: 1 }, internal.countelseg.notas.procesarVencidas, {});
export default crons;
