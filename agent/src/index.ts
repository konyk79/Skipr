import { makeControlApi } from "./controlApi.js";
import { runCycle } from "./runner.js";
import { withRetry, type Clock } from "./retry.js";
import { loadState, saveState, clearState } from "./state.js";
import { executeCommand } from "./executor.js";

function env(name: string, fallback?: string) {
  const v = process.env[name];
  return v === undefined || v === "" ? fallback : v;
}

const cfg = {
  // підтримуємо стару і нову назву env, щоб не чіпати докер/енв файли
  serverUrl: env("SERVER_URL", env("CONTROL_SERVER_URL", "http://localhost:3005"))!,
  agentId: env("AGENT_ID", "agent-1")!,
  pollMs: Number(env("POLL_MS", "1000")),
  statePath: env("STATE_PATH", "./data/agent_state.json")!,
  requestTimeoutMs: Number(env("REQ_TIMEOUT_MS", "3000")),
  connectTimeoutMs: Number(env("CONNECT_TIMEOUT_MS", "1000")),
  randomFailures: env("RANDOM_FAILURES", "false") === "true"
};

const clock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms))
};

const api = makeControlApi({
  baseUrl: cfg.serverUrl,
  requestTimeoutMs: cfg.requestTimeoutMs,
  connectTimeoutMs: cfg.connectTimeoutMs
});

const store = {
  load: () => loadState(cfg.statePath),
  save: (s: any) => saveState(cfg.statePath, s),
  clear: () => clearState(cfg.statePath)
};

const executor = {
  run: (cmd: any, onProgress: any) =>
    executeCommand(cmd, onProgress, { randomFailures: cfg.randomFailures })
};

let stopping = false;

async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  console.log(`[agent] ${signal} received -> shutting down...`);
  await api.close();
  // важливо: завершуємо процес, щоб tsx міг рестартнути
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

async function main() {
  console.log(`[agent] server=${cfg.serverUrl} agentId=${cfg.agentId}`);
  console.log(`[agent] pollMs=${cfg.pollMs} state=${cfg.statePath}`);
  console.log(`[agent] timeouts: connect=${cfg.connectTimeoutMs}ms request=${cfg.requestTimeoutMs}ms`);

  for (;;) {
    if (stopping) break;

    await withRetry(
      async () => {
        if (stopping) return;
        await runCycle({ api, clock, store, executor, agentId: cfg.agentId });
      },
      clock,
      {
        baseDelayMs: 500,
        maxDelayMs: 5000,
        jitter: 0.2,
        onError: (err, attempt, nextDelayMs) => {
          // тепер ти завжди бачитимеш, що агент НЕ "висить", а ретраїться
          console.log(`[agent] retry#${attempt} in ${nextDelayMs}ms -> ${String((err as any)?.message ?? err)}`);
        }
      }
    );

    await clock.sleep(cfg.pollMs);
  }
}

main().catch(async (e) => {
  console.error(e);
  await api.close();
  process.exit(1);
});
