import { describe, it, expect, vi } from "vitest";
import { runCycle } from "../runner.js";
import type { ServerCommand } from "../types.js";

type Clock = { now(): number; sleep(ms: number): Promise<void> };
type StateStore = { load(): any; save(s: any): void; clear(): void };
type Executor = { run(cmd: ServerCommand, onProgress: (patch: any) => void): Promise<any> };
type ControlApi = {
  next(agentId: string): Promise<ServerCommand | null>;
  report(p: { agentId: string; commandId: string; status: "COMPLETED" | "FAILED"; result: any }): Promise<{ ok: true }>;
};

function makeFakeClock(startMs = 1_000_000) {
  let t = startMs;
  const sleepCalls: number[] = [];
  const clock: Clock & { sleepCalls: number[]; set(ms: number): void } = {
    now: () => t,
    sleep: async (ms) => {
      sleepCalls.push(ms);
      t += ms;
    },
    sleepCalls,
    set: (ms) => {
      t = ms;
    }
  };
  return clock;
}

function makeMemStore(initial: any = null) {
  let s: any = initial;
  return {
    load: () => s,
    save: (ns: any) => { s = ns; },
    clear: () => { s = null; },
    get: () => s
  };
}

describe("Agent правила: HTTP non-200 => FAILED, DELAY resume expired => FAILED", () => {
  it("HTTP_GET_JSON: status 404 => report FAILED (not COMPLETED) and has error", async () => {
    const cmd: ServerCommand = {
      commandId: "http-404",
      type: "HTTP_GET_JSON",
      payload: { url: "https://example.com/notfound" }
    };

    const api: ControlApi = {
      next: vi.fn(async () => cmd),
      report: vi.fn(async () => ({ ok: true as const }))
    };

    const clock = makeFakeClock(5000);
    const store = makeMemStore(null);

    const executor: Executor = {
      run: vi.fn(async (_cmd, onProgress) => {
        const resp = { status: 404, body: {}, truncated: false, bytesReturned: 2, error: null };
        onProgress({ httpResponse: resp });
        return resp;
      })
    };

    await runCycle({ api: api as any, clock: clock as any, store: store as any, executor: executor as any, agentId: "agent-1" });

    expect(api.report).toHaveBeenCalledTimes(1);
    const args = (api.report as any).mock.calls[0][0];

    expect(args.commandId).toBe("http-404");
    expect(args.status).toBe("FAILED");
    expect(args.result.status).toBe(404);
    expect(String(args.result.error)).toContain("HTTP status 404");
    expect(store.get()).toBeNull();
  });

  it("DELAY resume: if now > delayTargetEndMs => FAILED EXPIRED and no sleep", async () => {
    const cmd: ServerCommand = { commandId: "delay-exp", type: "DELAY", payload: { ms: 10_000 } };

    // state after crash on phase=2
    const state = {
      agentId: "agent-1",
      phase: 2,
      command: cmd,
      startedAtMs: 1000,
      delayTargetEndMs: 2000
    };

    const api: ControlApi = {
      next: vi.fn(async () => null),
      report: vi.fn(async () => ({ ok: true as const }))
    };

    const clock = makeFakeClock(10_000); // now >> target => expired
    const store = makeMemStore(state);

    const executor: Executor = { run: vi.fn(async () => null) };

    await runCycle({ api: api as any, clock: clock as any, store: store as any, executor: executor as any, agentId: "agent-1" });

    expect(api.report).toHaveBeenCalledTimes(1);
    const args = (api.report as any).mock.calls[0][0];

    expect(args.status).toBe("FAILED");
    expect(args.commandId).toBe("delay-exp");
    expect(args.result).toMatchObject({ ok: false, error: "EXPIRED" });
    expect(clock.sleepCalls.length).toBe(0);
    expect(store.get()).toBeNull();
  });

  it("DELAY resume: if not expired => sleeps remaining and COMPLETED", async () => {
    const cmd: ServerCommand = { commandId: "delay-ok", type: "DELAY", payload: { ms: 10_000 } };

    // crash on phase=2, but time not passed yet
    const state = {
      agentId: "agent-1",
      phase: 2,
      command: cmd,
      startedAtMs: 1000,
      delayTargetEndMs: 12_000 // target in future
    };

    const api: ControlApi = {
      next: vi.fn(async () => null),
      report: vi.fn(async () => ({ ok: true as const }))
    };

    const clock = makeFakeClock(10_000); // remaining=2000
    const store = makeMemStore(state);
    const executor: Executor = { run: vi.fn(async () => null) };

    await runCycle({ api: api as any, clock: clock as any, store: store as any, executor: executor as any, agentId: "agent-1" });

    expect(clock.sleepCalls).toEqual([2000]);
    const args = (api.report as any).mock.calls[0][0];
    expect(args.status).toBe("COMPLETED");
    expect(args.result.ok).toBe(true);
    expect(store.get()).toBeNull();
  });
});
