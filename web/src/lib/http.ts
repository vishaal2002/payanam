/**
 * The single place that talks to the network: timeouts, retries with backoff on transient
 * failures, and one error type the UI can turn into a message.
 */

export type ApiErrorKind = 'network' | 'timeout' | 'rate_limited' | 'server' | 'client' | 'parse';

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status?: number;
  readonly service: string;

  constructor(service: string, kind: ApiErrorKind, message: string, status?: number) {
    super(message);
    this.name = 'ApiError';
    this.service = service;
    this.kind = kind;
    this.status = status;
  }

  get retryable(): boolean {
    return this.kind !== 'client' && this.kind !== 'parse';
  }
}

export interface RequestOptions {
  /** Shown in error messages, e.g. "Forecast". */
  service: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  retries?: number;
  /** Sends a form-encoded POST instead of a GET (Overpass queries are too long for a URL). */
  form?: URLSearchParams;
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const id = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(id);
      reject(signal.reason);
    });
  });

function classify(status: number): ApiErrorKind {
  if (status === 429) return 'rate_limited';
  if (status >= 500) return 'server';
  return 'client';
}

export async function getJson<T>(url: string, opts: RequestOptions): Promise<T> {
  const { service, signal, timeoutMs = 20_000, retries = 2, form } = opts;
  let lastError: ApiError | undefined;

  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) await sleep(600 * 2 ** (attempt - 1), signal);

    const timeout = AbortSignal.timeout(timeoutMs);
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;

    try {
      const res = await fetch(url, {
        signal: combined,
        method: form ? 'POST' : 'GET',
        body: form,
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        const reason = (body as { reason?: string; message?: string } | null)?.reason
          ?? (body as { message?: string } | null)?.message;
        lastError = new ApiError(
          service,
          classify(res.status),
          reason ? `${service}: ${reason}` : `${service} responded with HTTP ${res.status}.`,
          res.status,
        );
        if (!lastError.retryable) throw lastError;
        continue;
      }
      try {
        return (await res.json()) as T;
      } catch {
        throw new ApiError(service, 'parse', `${service} returned an unreadable response.`);
      }
    } catch (err) {
      if (err instanceof ApiError) {
        if (!err.retryable) throw err;
        lastError = err;
        continue;
      }
      if (signal?.aborted) throw signal.reason;
      lastError = timeout.aborted
        ? new ApiError(service, 'timeout', `${service} took too long to respond.`)
        : new ApiError(service, 'network', `Couldn't reach ${service}. Check your connection.`);
    }
  }
  throw lastError ?? new ApiError(service, 'network', `${service} request failed.`);
}

export function isAbort(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}
