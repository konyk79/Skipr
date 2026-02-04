import { SqliteDb } from "../db";
import { claimNextCommandForAgent, saveCommandResult } from "../commandsRepo";
import { AgentNextResponse, AgentReportRequest } from "../types";

export class AgentService {
  constructor(private readonly db: SqliteDb) {}

  async next(agentId: string): Promise<AgentNextResponse> {
    const command = await claimNextCommandForAgent(this.db, agentId);
    if (!command) return { command: null };
    return { command: { commandId: command.id, type: command.type, payload: command.payload } };
  }

  async report(report: AgentReportRequest): Promise<{ ok: true } | { ok: false; error: string; status: 404 | 409 }> {
    const r = await saveCommandResult(this.db, report);
    if (r === "NOT_FOUND") return { ok: false, error: "Command not found", status: 404 };
    if (r === "ALREADY_DONE") return { ok: false, error: "Command already completed", status: 409 };
    return { ok: true };
  }
}

