import type { ApiFetch } from "@js-stack/api";

/** One request the fake fetch got. */
export interface SeenRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
  signal: AbortSignal;
}

/** What a route answers: a Response, a promise of one, or `"hang"` (no answer until aborted). */
export type Answer = Response | Promise<Response> | "hang";

/**
 * A `fetch` that answers from `route` and records every request. Like the real one, it rejects
 * with an `AbortError` when the request's signal aborts before the answer.
 */
export function fakeFetch(route: (req: SeenRequest) => Answer) {
  const requests: SeenRequest[] = [];
  const fetch: ApiFetch = (url, init) => {
    const req: SeenRequest = {
      url,
      method: String(init.method),
      headers: { ...(init.headers as Record<string, string>) },
      body: init.body,
      signal: init.signal as AbortSignal,
    };
    requests.push(req);
    return new Promise<Response>((resolve, reject) => {
      const abort = () => reject(new DOMException("The operation was aborted.", "AbortError"));
      if (req.signal.aborted) return abort();
      req.signal.addEventListener("abort", abort);
      const answer = route(req);
      if (answer !== "hang") Promise.resolve(answer).then(resolve, reject);
    });
  };
  return { fetch, requests };
}

/** A JSON response. */
export const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
