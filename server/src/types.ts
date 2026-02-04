export type CommandType = "DELAY" | "HTTP_GET_JSON";
export type CommandStatus = "PENDING" | "RUNNING" | "COMPLETED" | "FAILED";

export type CreateCommandRequest =
  | { type: "DELAY"; payload: { ms: number } }
  | { type: "HTTP_GET_JSON"; payload: { url: string } };

export type CommandRow = {
  id: string;
  type: CommandType;
  payload_json: string;
  status: CommandStatus;
  result_json: string | null;
  agent_id: string | null;
  created_at_ms: number;
  updated_at_ms: number;
};

export type AgentNextRequest = { agentId: string };

export type AgentNextResponse =
  | { command: null }
  | { command: { commandId: string; type: CommandType; payload: CreateCommandRequest["payload"] } };

export type AgentReportRequest = {
  agentId: string;
  commandId: string;
  status: "COMPLETED" | "FAILED";
  result: Record<string, unknown>;
};

