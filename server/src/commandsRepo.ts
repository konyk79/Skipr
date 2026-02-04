import { get, run, SqliteDb, transaction } from "./db";
import { CommandRow, CommandStatus, CommandType, CreateCommandRequest } from "./types";

export async function initSchema(db: SqliteDb): Promise<void> {
  await run(
    db,
    `
CREATE TABLE IF NOT EXISTS commands (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL,
  result_json TEXT,
  agent_id TEXT,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL
);
`.trim(),
  );
}

export async function insertCommand(db: SqliteDb, command: {
  id: string;
  type: CommandType;
  payload: CreateCommandRequest["payload"];
  status: CommandStatus;
  createdAtMs: number;
}): Promise<void> {
  await run(
    db,
    `
INSERT INTO commands (id, type, payload_json, status, result_json, agent_id, created_at_ms, updated_at_ms)
VALUES (?, ?, ?, ?, NULL, NULL, ?, ?)
`.trim(),
    [command.id, command.type, JSON.stringify(command.payload), command.status, command.createdAtMs, command.createdAtMs],
  );
}

export async function getCommandById(db: SqliteDb, id: string): Promise<CommandRow | undefined> {
  return await get<CommandRow>(db, `SELECT * FROM commands WHERE id = ?`, [id]);
}

export async function claimNextCommandForAgent(
  db: SqliteDb,
  agentId: string,
): Promise<{ id: string; type: CommandType; payload: CreateCommandRequest["payload"] } | null> {
  return await transaction(db, async () => {
    // If this agent already has a RUNNING command, return it (sync after agent restart).
    const existing = await get<CommandRow>(
      db,
      `SELECT * FROM commands WHERE status = 'RUNNING' AND agent_id = ? ORDER BY created_at_ms ASC LIMIT 1`,
      [agentId],
    );
    if (existing) {
      return { id: existing.id, type: existing.type, payload: JSON.parse(existing.payload_json) };
    }

    // Claim the oldest PENDING command (FIFO) and move it to RUNNING.
    const next = await get<CommandRow>(
      db,
      `SELECT * FROM commands WHERE status = 'PENDING' ORDER BY created_at_ms ASC LIMIT 1`,
      [],
    );
    if (!next) return null;

    const nowMs = Date.now();
    await run(
      db,
      `UPDATE commands SET status = 'RUNNING', agent_id = ?, updated_at_ms = ? WHERE id = ? AND status = 'PENDING'`,
      [agentId, nowMs, next.id],
    );

    return { id: next.id, type: next.type, payload: JSON.parse(next.payload_json) };
  });
}

export async function saveCommandResult(
  db: SqliteDb,
  params: { commandId: string; agentId: string; status: "COMPLETED" | "FAILED"; result: Record<string, unknown> },
): Promise<"UPDATED" | "ALREADY_DONE" | "NOT_FOUND"> {
  const row = await getCommandById(db, params.commandId);
  if (!row) return "NOT_FOUND";
  if (row.status === "COMPLETED" || row.status === "FAILED") return "ALREADY_DONE";

  const nowMs = Date.now();
  await run(
    db,
    `UPDATE commands SET status = ?, result_json = ?, agent_id = ?, updated_at_ms = ? WHERE id = ?`,
    [params.status, JSON.stringify(params.result), params.agentId, nowMs, params.commandId],
  );

  return "UPDATED";
}

export async function listCommandsByStatus(
  db: SqliteDb,
  statuses: Array<"PENDING" | "RUNNING">,
): Promise<Array<Pick<CommandRow, "id" | "type" | "status" | "agent_id" | "created_at_ms" | "updated_at_ms">>> {
  const inList = statuses.map(() => "?").join(",");
  return await new Promise((resolve, reject) => {
    db.all(
      `SELECT id, type, status, agent_id, created_at_ms, updated_at_ms FROM commands WHERE status IN (${inList}) ORDER BY created_at_ms ASC`,
      statuses as any,
      (err, rows) => (err ? reject(err) : resolve(rows as any)),
    );
  });
}

