import type { ServerCommand } from "./types.js";
import { fetchJsonWithTruncation } from "./http.js";

export async function executeCommand(
  cmd: ServerCommand,
  onProgress: (patch: any) => void,
  opts: { randomFailures?: boolean } = {}
): Promise<any> {
  if (opts.randomFailures && Math.random() < 0.05) {
    throw new Error("random failure (simulated)");
  }

  if (cmd.type !== "HTTP_GET_JSON") {
    throw new Error(`executor: unsupported command type: ${cmd.type}`);
  }

  onProgress({ startedAtMs: Date.now() });

  const url = (cmd.payload as any)?.url as string;
  const resp = await fetchJsonWithTruncation(url);

  // зберігаємо локально до репорту (для recovery)
  onProgress({ httpResponse: resp });
  onProgress({ completedAtMs: Date.now() });

  return resp;
}
