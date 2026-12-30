import mcp from "@convex-dev/mcp/convex.config.js";
import { defineApp } from "convex/server";

const app = defineApp();
app.use(mcp);

export default app;
