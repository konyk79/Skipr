export type CommandType = "DELAY" | "HTTP_GET_JSON";

export type ServerCommand =
  | { commandId: string; type: "DELAY"; payload: { ms: number } }
  | { commandId: string; type: "HTTP_GET_JSON"; payload: { url: string } };

export type AgentState =
  | {
      phase: 1 | 2 | 3;
      agentId: string;
      command: ServerCommand;

      // marker2
      startedAtMs?: number;

      // DELAY resume
      delayTargetEndMs?: number;

      // marker3 stored result for resume->report
      httpResponse?: unknown;

      completedAtMs?: number;
      lastError?: string;
    }
  | null;

