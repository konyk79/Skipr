import "dotenv/config";
import express from "express";
import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { openDb } from "./db";
import { initSchema } from "./commandsRepo";
import { registerCommandsController } from "./controllers/commandsController";
import { registerAgentController } from "./controllers/agentController";
import { AgentService } from "./services/agentService";
import { CommandsService } from "./services/commandsService";

const app = express();
app.use(express.json());

const debugLogs = process.env.DEBUG_LOGS === "1";
if (debugLogs) {
  // Log ALL incoming HTTP requests to the server.
  app.use((req, res, next) => {
    const startedAt = Date.now();
    res.on("finish", () => {
      const tookMs = Date.now() - startedAt;
      console.log(`[http] ${req.method} ${req.originalUrl} -> ${res.statusCode} ${tookMs}ms`);
    });
    next();
  });
}

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

async function main() {
  const port = Number(process.env.PORT ?? 3005);
  const dbPath = process.env.DB_PATH ?? "./skipr.sqlite";

  // якщо DB_PATH містить папку (наприклад ./data/skipr.sqlite) — створюємо її автоматично
  await mkdir(dirname(dbPath), { recursive: true });

  const db = await openDb(dbPath);
  await initSchema(db);

  const commandsService = new CommandsService(db);
  registerCommandsController(app, commandsService);
  const agentService = new AgentService(db);
  registerAgentController(app, agentService);

  // Single catch-all handler for unexpected API errors.
  app.use(((err, _req, res, _next) => {
    // Invalid JSON body
    if (err instanceof SyntaxError) {
      res.status(400).json({ error: "Invalid JSON body" });
      return;
    }

    console.error("Unhandled error:", err);
    res.status(500).json({ error: "Internal server error" });
  }) as express.ErrorRequestHandler);

  app.listen(port, () => {
    console.log(`Control Server listening on :${port}`);
  });
}

main().catch((err) => {
  console.error("Fatal startup error:", err);
  process.exitCode = 1;
});

