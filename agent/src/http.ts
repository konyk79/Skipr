export async function fetchJsonWithTruncation(
    url: string,
    timeoutMs = 15000,
    maxBytes = 64 * 1024
  ) {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), timeoutMs);
  
    let status = 0;
    let bytesReturned = 0;
    let truncated = false;
    let body: any = null;
    let error: string | null = null;
  
    try {
      const res = await fetch(url, { signal: controller.signal, headers: { connection: "close" } });
      status = res.status;
  
      const buf = Buffer.from(await res.arrayBuffer());
      bytesReturned = buf.byteLength;
  
      let outBuf = buf;
      if (buf.byteLength > maxBytes) {
        outBuf = buf.subarray(0, maxBytes);
        truncated = true;
      }
  
      const text = outBuf.toString("utf-8");
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }

      // правило: якщо status != 200 і fetch не кинув помилку -> це теж FAILED,
      // тому додаємо дефолтну помилку (якщо її нема)
      if (status !== 200 && (error == null || error === "")) {
        error = `HTTP status ${status} (expected 200)`;
      }
    } catch (e: any) {
      error = e?.name === "AbortError" ? `timeout after ${timeoutMs}ms` : String(e?.message ?? e);
    } finally {
      clearTimeout(t);
    }
  
    return { status, body, truncated, bytesReturned, error };
  }
  