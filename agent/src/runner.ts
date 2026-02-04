import type { ServerCommand } from "./types.js";

export type StateStore = {
  load(): any;
  save(s: any): void;
  clear(): void;
};

export type Executor = {
  run(cmd: ServerCommand, onProgress: (patch: any) => void): Promise<any>;
};

export type Clock = {
  now(): number;
  sleep(ms: number): Promise<void>;
};

export type ControlApi = {
  next(agentId: string): Promise<ServerCommand | null>;
  report(params: {
    agentId: string;
    commandId: string;
    status: "COMPLETED" | "FAILED";
    result: unknown;
  }): Promise<{ ok: true }>;
};

type Phase = 1 | 2 | 3;

type AgentState =
  | null
  | {
      agentId: string;
      phase: Phase;
      command: ServerCommand;

      // DELAY markers
      startedAtMs?: number;
      delayTargetEndMs?: number;

      // completion marker
      completedAtMs?: number;

      // results for recovery
      result?: any;
      httpResponse?: any;
    };

function delayCompletedResult(startedAtMs: number, completedAtMs: number) {
  return { ok: true, tookMs: completedAtMs - startedAtMs };
}

function delayExpiredResult(expiredByMs: number) {
  return { ok: false, error: "EXPIRED", expiredByMs };
}

// ✅ rule: success ONLY if status === 200 and no explicit error
function httpIsOk(resp: any): boolean {
  return (
    resp &&
    typeof resp.status === "number" &&
    resp.status === 200 &&
    (resp.error == null || resp.error === "")
  );
}

// ✅ preserve lower-level error if present; otherwise create meaningful error for non-200
function normalizeHttpFailure(resp: any) {
  const status = typeof resp?.status === "number" ? resp.status : 0;
  const error =
    resp?.error ??
    (status !== 200 ? `HTTP status ${status} (expected 200)` : "HTTP failed");

  return {
    status,
    body: resp?.body ?? null,
    truncated: Boolean(resp?.truncated),
    bytesReturned: typeof resp?.bytesReturned === "number" ? resp.bytesReturned : 0,
    error
  };
}

export async function runCycle(opts: {
  api: ControlApi;
  clock: Clock;
  store: StateStore;
  executor: Executor;
  agentId: string;
}) {
  const { api, clock, store, executor, agentId } = opts;

  let state: AgentState = store.load();

  // If no local state -> ask server
  if (!state) {
    const cmd = await api.next(agentId);
    if (!cmd) return;

    state = { agentId, phase: 1, command: cmd };
    store.save(state);
    console.log(`[markers] commandId=${cmd.commandId} marker1 received type=${cmd.type}`);
  }

  const cmd = state.command;

  // phase=3 => only report (no re-execution)
  if (state.phase === 3) {
    const saved = state.result ?? state.httpResponse ?? null;

    let statusToReport: "COMPLETED" | "FAILED" = "COMPLETED";
    let resultToReport: any = saved;

    if (cmd.type === "DELAY") {
      // DELAY uses {ok:true|false}
      statusToReport = saved?.ok === false ? "FAILED" : "COMPLETED";
    } else if (cmd.type === "HTTP_GET_JSON") {
      // ✅ always FAILED when status != 200
      statusToReport = httpIsOk(saved) ? "COMPLETED" : "FAILED";
      resultToReport = statusToReport === "FAILED" ? normalizeHttpFailure(saved) : saved;
    }

    console.log(
      `[markers] commandId=${cmd.commandId} marker4 resume -> report status=${statusToReport}`
    );

    await api.report({
      agentId,
      commandId: cmd.commandId,
      status: statusToReport,
      result: resultToReport
    });

    store.clear();
    console.log(`[markers] commandId=${cmd.commandId} marker4 confirmed -> clear local state`);
    return;
  }

  // -----------------------
  // DELAY (handled in runner)
  // -----------------------
  if (cmd.type === "DELAY") {
    const ms = Number((cmd.payload as any)?.ms ?? 0);

    // phase=1 -> start
    if (state.phase === 1) {
      const startedAtMs = clock.now();
      const delayTargetEndMs = startedAtMs + ms;

      state = { ...state, phase: 2, startedAtMs, delayTargetEndMs };
      store.save(state);

      console.log(
        `[markers] commandId=${cmd.commandId} marker2 start DELAY delayStartedAtMs=${startedAtMs}`
      );
    }

    // phase=2 -> resume/continue
    const now = clock.now();
    const target = state.delayTargetEndMs!;
    const remainingMs = target - now;

    // ✅ NEW RULE: if resumed after crash and already expired -> FAILED
    if (remainingMs < 0) {
      const expiredByMs = -remainingMs;
      const completedAtMs = now;

      const result = delayExpiredResult(expiredByMs);
      state = { ...state, phase: 3, completedAtMs, result };
      store.save(state);

      console.log(
        `[markers] commandId=${cmd.commandId} marker3 finished DELAY statusToReport=FAILED error=EXPIRED expiredByMs=${expiredByMs}`
      );

      await api.report({
        agentId,
        commandId: cmd.commandId,
        status: "FAILED",
        result
      });

      store.clear();
      console.log(`[markers] commandId=${cmd.commandId} marker4 confirmed -> clear local state`);
      return;
    }

    console.log(`[markers] commandId=${cmd.commandId} resume DELAY remainingMs=${remainingMs}`);

    await clock.sleep(remainingMs);

    const completedAtMs = clock.now();
    const result = delayCompletedResult(state.startedAtMs!, completedAtMs);

    state = { ...state, phase: 3, completedAtMs, result };
    store.save(state);

    console.log(
      `[markers] commandId=${cmd.commandId} marker3 finished DELAY statusToReport=COMPLETED tookMs=${result.tookMs}`
    );

    await api.report({
      agentId,
      commandId: cmd.commandId,
      status: "COMPLETED",
      result
    });

    store.clear();
    console.log(`[markers] commandId=${cmd.commandId} marker4 confirmed -> clear local state`);
    return;
  }

  // -----------------------
  // HTTP_GET_JSON (executor + runner decides status)
  // -----------------------
  if (cmd.type === "HTTP_GET_JSON") {
    // phase=1 -> mark started
    if (state.phase === 1) {
      state = { ...state, phase: 2 };
      store.save(state);

      // якщо хочеш — можеш логувати startedAtMs тут або з executor onProgress
      console.log(`[markers] commandId=${cmd.commandId} marker2 startedAtMs=${Date.now()}`);
    }

    // Avoid double request: if response already in state -> reuse
    let resp = state.httpResponse ?? state.result ?? null;

    if (!resp) {
      resp = await executor.run(cmd, (patch) => {
        state = { ...state, ...patch };
        store.save(state);
      });
    }

    const ok = httpIsOk(resp);

    const statusToReport: "COMPLETED" | "FAILED" = ok ? "COMPLETED" : "FAILED";
    const resultToReport = ok ? resp : normalizeHttpFailure(resp);

    state = {
      ...state,
      phase: 3,
      completedAtMs: state.completedAtMs ?? clock.now(),
      httpResponse: resp,
      result: resultToReport
    };
    store.save(state);

    console.log(
      `[markers] commandId=${cmd.commandId} marker3 finished HTTP_GET_JSON statusToReport=${statusToReport}`
    );

    await api.report({
      agentId,
      commandId: cmd.commandId,
      status: statusToReport,
      result: resultToReport
    });

    store.clear();
    console.log(`[markers] commandId=${cmd.commandId} marker4 confirmed -> clear local state`);
    return;
  }

  throw new Error(`runCycle: unsupported command type: ${(cmd as any).type}`);
}
