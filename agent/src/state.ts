import fs from "node:fs";
import path from "node:path";
import type { AgentState } from "./types.js";

export function loadState(statePath: string): AgentState {
  try {
    if (!fs.existsSync(statePath)) return null;
    const raw = fs.readFileSync(statePath, "utf-8");
    return JSON.parse(raw) as AgentState;
  } catch {
    // якщо state битий — безпечніше “забути” його і синхронізуватись через сервер
    return null;
  }
}

export function saveState(statePath: string, state: AgentState) {
  const dir = path.dirname(statePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(statePath, JSON.stringify(state, null, 2));
}

export function clearState(statePath: string) {
  try {
    fs.unlinkSync(statePath);
  } catch {
    // ignore
  }
}
