import { CreateCommandRequest } from "../types";

export type CreateCommandDto = CreateCommandRequest;

export function parseCreateCommandDto(value: unknown): CreateCommandDto | null {
  if (!value || typeof value !== "object") return null;
  const v = value as any;
  if (v.type !== "DELAY" && v.type !== "HTTP_GET_JSON") return null;
  if (!v.payload || typeof v.payload !== "object") return null;

  if (v.type === "DELAY") {
    if (typeof v.payload.ms !== "number" || !Number.isFinite(v.payload.ms) || v.payload.ms < 0) return null;
    return { type: "DELAY", payload: { ms: v.payload.ms } };
  }

  if (v.type === "HTTP_GET_JSON") {
    if (typeof v.payload.url !== "string" || v.payload.url.length === 0) return null;
    return { type: "HTTP_GET_JSON", payload: { url: v.payload.url } };
  }

  return null;
}

