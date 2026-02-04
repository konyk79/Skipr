import { AgentNextRequest, AgentReportRequest } from "../types";

export function parseAgentNextRequest(value: unknown): AgentNextRequest | null {
  if (!value || typeof value !== "object") return null;
  const v = value as any;
  if (typeof v.agentId !== "string" || v.agentId.length === 0) return null;
  return { agentId: v.agentId };
}

export function parseAgentReportRequest(value: unknown): AgentReportRequest | null {
  if (!value || typeof value !== "object") return null;
  const v = value as any;
  if (typeof v.agentId !== "string" || v.agentId.length === 0) return null;
  if (typeof v.commandId !== "string" || v.commandId.length === 0) return null;
  if (v.status !== "COMPLETED" && v.status !== "FAILED") return null;
  if (!v.result || typeof v.result !== "object") return null;
  return { agentId: v.agentId, commandId: v.commandId, status: v.status, result: v.result };
}

