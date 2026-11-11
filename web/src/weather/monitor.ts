/**
 * Per-provider health, usage and quota guard.
 *
 *  - Usage: requests and failures, counted per local day and kept in this browser (localStorage),
 *    so settings can show how much of a free quota this person has used.
 *  - Budgets: soft caps set below each provider's published limit. A request that would cross one
 *    goes to the next provider instead of risking a block.
 *  - Breaker: after a rate limit or an outage the provider rests for a while and the engine skips it.
 *
 * Open-Meteo's free limits are counted per IP address, and Payanam calls from each person's own
 * browser, so these budgets are per person. They exist to stay polite, not to share a pool.
 */
import type { ApiErrorKind } from '../lib/http';
import type { ProviderId } from './types';

export interface Budget {
  perMinute: number;
  perHour: number;
  perDay: number;
}

export interface ProviderStatus {
  id: ProviderId;
  /** Requests today (Open-Meteo counts each location in a batch as one). */
  today: number;
  failuresToday: number;
  lastOkMs: number | null;
  lastError: string | null;
  /** Skipped until then (epoch ms), after a rate limit or outage. */
  restingUntil: number;
}

/** Rest after a failure, by kind: a rate limit means "not now", a broken response may be a blip. */
const REST_MS: Partial<Record<ApiErrorKind, number>> = {
  rate_limited: 15 * 60_000,
  server: 3 * 60_000,
  network: 60_000,
  timeout: 2 * 60_000,
  parse: 10 * 60_000,
};

const STORE = 'payanam.weather.usage.v1';

interface Stored {
  day: string;
  counts: Partial<Record<ProviderId, { today: number; failuresToday: number }>>;
}

const dayKey = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};

export class WeatherMonitor {
  private readonly status = new Map<ProviderId, ProviderStatus>();
  /** Request timestamps per provider, one entry per unit of cost, for the minute and hour windows. */
  private readonly recent = new Map<ProviderId, number[]>();
  private readonly listeners = new Set<() => void>();
  private snapshot: ProviderStatus[] = [];
  private day: string;
  private readonly budgets: Partial<Record<ProviderId, Budget>>;
  private readonly now: () => number;
  private readonly persist: boolean;

  constructor(budgets: Partial<Record<ProviderId, Budget>>, now: () => number = Date.now, persist = true) {
    this.budgets = budgets;
    this.now = now;
    this.persist = persist;
    this.day = dayKey(this.now());
    if (persist) this.load();
  }

  get(id: ProviderId): ProviderStatus {
    this.rollDay();
    let s = this.status.get(id);
    if (!s) {
      s = { id, today: 0, failuresToday: 0, lastOkMs: null, lastError: null, restingUntil: 0 };
      this.status.set(id, s);
    }
    return s;
  }

  /** Why a provider can't take a request of this cost right now, or null if it can. */
  blocked(id: ProviderId, cost: number): string | null {
    const s = this.get(id);
    const t = this.now();
    if (s.restingUntil > t) return 'resting after an error';
    const b = this.budgets[id];
    if (!b) return null;
    const stamps = (this.recent.get(id) ?? []).filter((x) => t - x < 3_600_000);
    this.recent.set(id, stamps);
    const lastMinute = stamps.filter((x) => t - x < 60_000).length;
    if (s.today + cost > b.perDay) return 'daily budget used';
    if (stamps.length + cost > b.perHour) return 'hourly budget used';
    if (lastMinute + cost > b.perMinute) return 'per-minute budget used';
    return null;
  }

  /** Count a request against the budgets before sending it. */
  spend(id: ProviderId, cost: number) {
    const s = this.get(id);
    const t = this.now();
    const stamps = this.recent.get(id) ?? [];
    for (let i = 0; i < cost; i++) stamps.push(t);
    this.recent.set(id, stamps);
    s.today += cost;
    this.changed();
  }

  ok(id: ProviderId) {
    const s = this.get(id);
    s.lastOkMs = this.now();
    s.lastError = null;
    this.changed();
  }

  fail(id: ProviderId, kind: ApiErrorKind, message: string) {
    const s = this.get(id);
    s.failuresToday++;
    s.lastError = message;
    const rest = REST_MS[kind];
    if (rest) s.restingUntil = this.now() + rest;
    this.changed();
  }

  subscribe = (cb: () => void) => {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  };

  /** Stable between changes, for useSyncExternalStore. */
  getSnapshot = (): ProviderStatus[] => this.snapshot;

  private rollDay() {
    const d = dayKey(this.now());
    if (d === this.day) return;
    this.day = d;
    for (const s of this.status.values()) {
      s.today = 0;
      s.failuresToday = 0;
    }
  }

  private changed() {
    this.snapshot = [...this.status.values()].map((s) => ({ ...s }));
    if (this.persist) this.save();
    this.listeners.forEach((l) => l());
  }

  private load() {
    try {
      const raw = localStorage.getItem(STORE);
      const stored = raw ? (JSON.parse(raw) as Stored) : null;
      if (stored?.day !== this.day) return;
      for (const [id, c] of Object.entries(stored.counts)) {
        const s = this.get(id as ProviderId);
        s.today = c?.today ?? 0;
        s.failuresToday = c?.failuresToday ?? 0;
      }
      this.snapshot = [...this.status.values()].map((s) => ({ ...s }));
    } catch {
      /* storage unavailable: counts start at zero */
    }
  }

  private save() {
    try {
      const counts: Stored['counts'] = {};
      for (const s of this.status.values()) counts[s.id] = { today: s.today, failuresToday: s.failuresToday };
      localStorage.setItem(STORE, JSON.stringify({ day: this.day, counts } satisfies Stored));
    } catch {
      /* storage unavailable: usage just won't persist */
    }
  }
}
