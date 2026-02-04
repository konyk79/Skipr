import { randomUUID } from "node:crypto";
import { SqliteDb } from "../db";
import { getCommandById, insertCommand, listCommandsByStatus } from "../commandsRepo";
import { CreateCommandRequest } from "../types";

export type GetCommandStatusResponse = {
  status: "PENDING" | "RUNNING" | "COMPLETED" | "FAILED";
  result: Record<string, unknown>;
  agentId: string | null;
};

export class CommandsService {
  constructor(private readonly db: SqliteDb) {}

  async createCommand(dto: CreateCommandRequest): Promise<{ commandId: string }> {
    const commandId = randomUUID();
    const nowMs = Date.now();

    await insertCommand(this.db, {
      id: commandId,
      type: dto.type,
      payload: dto.payload,
      status: "PENDING",
      createdAtMs: nowMs,
    });

    return { commandId };
  }

  async getStatus(id: string): Promise<GetCommandStatusResponse | null> {
    const row = await getCommandById(this.db, id);
    if (!row) return null;

    return {
      status: row.status,
      result: row.result_json ? (JSON.parse(row.result_json) as Record<string, unknown>) : {},
      agentId: row.agent_id ?? null,
    };
  }

  async listPendingAndRunning(): Promise<
    Array<{
      commandId: string;
      type: "DELAY" | "HTTP_GET_JSON";
      status: "PENDING" | "RUNNING";
      agentId: string | null;
      createdAtMs: number;
      updatedAtMs: number;
    }>
  > {
    const rows = await listCommandsByStatus(this.db, ["PENDING", "RUNNING"]);
    return rows.map((r) => ({
      commandId: r.id,
      type: r.type,
      status: r.status as "PENDING" | "RUNNING",
      agentId: r.agent_id ?? null,
      createdAtMs: r.created_at_ms,
      updatedAtMs: r.updated_at_ms,
    }));
  }
}

