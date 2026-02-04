import { Agent, setGlobalDispatcher } from "undici";
import type { ServerCommand } from "./types.js";

export type ControlApi = {
  next(agentId: string): Promise<ServerCommand | null>;
  report(params: {
    agentId: string;
    commandId: string;
    status: "COMPLETED" | "FAILED";
    result: unknown;
  }): Promise<{ ok: true }>;
  close(): Promise<void>;
};

function describeErr(e: any) {
  const name = e?.name ? String(e.name) : "Error";
  const code = e?.code ? String(e.code) : "";
  const msg = e?.message ? String(e.message) : String(e);

  if (name === "AbortError") return "timeout (AbortError)";
  if (code) return `${code}: ${msg}`;
  return `${name}: ${msg}`;
}

export function makeControlApi(opts: {
  baseUrl: string;
  requestTimeoutMs: number;
  connectTimeoutMs: number;
}): ControlApi {
  const debugLogs = process.env.DEBUG_LOGS === "1";
  const undiciAgent = new Agent({
    // важливо: keep-alive може тримати event loop; робимо дуже коротким
    keepAliveTimeout: 1_000,
    keepAliveMaxTimeout: 2_000,
    connect: { timeout: opts.connectTimeoutMs }
  });

  setGlobalDispatcher(undiciAgent);

  async function postJson<T>(path: string, body: unknown): Promise<T> {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), opts.requestTimeoutMs);

    try {
      const startedAt = Date.now();
      const res = await fetch(`${opts.baseUrl}${path}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          // критично: не тримати підвішені keep-alive з'єднання
          "connection": "close"
        },
        body: JSON.stringify(body),
        signal: controller.signal
      });

      if (debugLogs) {
        const tookMs = Date.now() - startedAt;
        let preview = "";
        try {
          // clone() щоб не з'їсти body для res.json()
          preview = await res.clone().text();
        } catch {
          preview = "";
        }
        if (preview.length > 1200) preview = `${preview.slice(0, 1200)}…`;
        console.log(`[http] POST ${path} -> ${res.status} ${tookMs}ms ${preview}`);
      }

      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`HTTP ${res.status}: ${text}`);
      }

      return (await res.json()) as T;
    } catch (e: any) {
      const err = new Error(`[controlApi] ${path} failed: ${describeErr(e)}`);
      (err as any).cause = e;
      throw err;
    } finally {
      clearTimeout(t);
    }
  }

  return {
    async next(agentId) {
      const r = await postJson<{ command: ServerCommand | null }>("/agent/next", { agentId });
      return r.command ?? null;
    },

    async report({ agentId, commandId, status, result }) {
      await postJson("/agent/report", { agentId, commandId, status, result });
      return { ok: true as const };
    },

    async close() {
      // звільняємо всі сокети/таймери undici
      await undiciAgent.close().catch(() => {});
    }
  };
}
