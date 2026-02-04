export type Clock = {
    sleep(ms: number): Promise<void>;
    now(): number;
  };
  
  export type RetryOpts = {
    baseDelayMs: number;
    maxDelayMs: number;
    jitter: number;
    onError?: (err: unknown, attempt: number, nextDelayMs: number) => void;
  };
  
  export async function withRetry<T>(
    fn: () => Promise<T>,
    clock: Clock,
    opts: RetryOpts
  ): Promise<T> {
    let delay = opts.baseDelayMs;
    let attempt = 0;
  
    for (;;) {
      attempt++;
      try {
        return await fn();
      } catch (err) {
        const jitterMul = 1 + (Math.random() * 2 - 1) * opts.jitter;
        const wait = Math.min(opts.maxDelayMs, Math.max(50, Math.floor(delay * jitterMul)));
  
        opts.onError?.(err, attempt, wait);
  
        await clock.sleep(wait);
        delay = Math.min(opts.maxDelayMs, delay * 2);
      }
    }
  }
  