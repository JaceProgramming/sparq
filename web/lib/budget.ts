/** Local process limits. Counters never hold prompt data. */
export class Budget {
  private times: number[] = [];
  private active = 0;
  private limit: number;
  private concurrent: number;
  private window: number;
  constructor(limit: number, concurrent: number, window: number) {
    this.limit = limit;
    this.concurrent = concurrent;
    this.window = window;
  }
  take(now: number): (() => void) | null {
    this.times = this.times.filter((t) => t > now - this.window);
    if (this.active >= this.concurrent || this.times.length >= this.limit) return null;
    this.times.push(now);
    this.active++;
    let done = false;
    return () => {
      if (!done) this.active--;
      done = true;
    };
  }
}

const minute = new Budget(60, 4, 60000);
const hour = new Budget(360, 4, 3600000);

export async function limited(request: Request, maxBytes: number, serve: (bounded: Request) => Promise<Response>) {
  const reject = (status: number) =>
    Response.json(
      {
        ok: false,
        error: { retryable: status === 429, message: status === 429 ? "Request limit reached." : "Request size or format not accepted." },
      },
      { status },
    );
  if (Number(request.headers.get("content-length")) > maxBytes) return reject(413);
  const now = Date.now();
  const release = minute.take(now);
  if (!release) return reject(429);
  const finish = hour.take(now);
  if (!finish) {
    release();
    return reject(429);
  }
  try {
    const reader = request.body?.getReader();
    if (!reader) return reject(400);
    const buffer = new Uint8Array(maxBytes);
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.length > maxBytes) {
        void reader.cancel().catch(() => {});
        return reject(413);
      }
      buffer.set(value, size);
      size += value.length;
    }
    const response = await serve(new Request(request.url, { method: "POST", headers: request.headers, body: buffer.slice(0, size) }));
    response.headers.set("cache-control", "no-store");
    return response;
  } catch {
    return reject(400);
  } finally {
    release();
    finish();
  }
}
