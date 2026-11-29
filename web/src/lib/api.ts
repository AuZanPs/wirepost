/**
 * Typed client for the Wirepost HTTP API.
 * Types mirror the schemas in api/openapi.yaml; keep them in sync.
 */

// ---------- Schemas ----------

export type Plan = "free" | "starter" | "growth" | "enterprise";
export type StatsWindow = "1h" | "24h" | "7d" | "30d";
export type DeliveryStatus = "pending" | "sending" | "succeeded" | "failed" | "canceled";
export type AttemptTrigger = "scheduled" | "manual" | "recover";
export type StringMap = Record<string, string>;
export type JsonObject = Record<string, unknown>;

export interface Page<T> {
  data: T[];
  nextCursor: string | null;
}

export interface Me {
  org: {
    id: string;
    name: string;
    plan: Plan;
    region: string;
    createdAt: string;
  };
  key: {
    id: string;
    name: string;
    prefix: string;
  };
  usage: {
    messagesThisMonth: number;
    messageQuota: number;
  };
}

export interface StatsBucket {
  bucket: string;
  succeeded: number;
  failed: number;
  attempts: number;
}

export interface Stats {
  window: StatsWindow | string;
  totals: {
    messages: number;
    deliveries: number;
    succeeded: number;
    failed: number;
    pending: number;
  };
  successRate: number;
  latencyMs: { p50: number; p95: number; p99: number };
  series: StatsBucket[];
  topFailingEndpoints: Array<{ endpointId: string; appId: string; url: string; failed: number }>;
}

export interface AppInput {
  name?: string;
  uid?: string;
  metadata?: StringMap;
}

export interface App {
  id: string;
  uid: string | null;
  name: string;
  metadata: StringMap;
  endpointCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface PortalToken {
  token: string;
  url: string;
  expiresAt: string;
}

export interface EventTypeInput {
  name: string;
  description?: string;
  schemaExample?: JsonObject;
}

export interface EventType {
  name: string;
  description: string;
  schemaExample: JsonObject | null;
  archived: boolean;
  createdAt: string;
}

export interface EndpointInput {
  url?: string;
  description?: string;
  eventTypes?: string[];
  rateLimitPerSec?: number | null;
  headers?: StringMap;
  disabled?: boolean;
}

export interface Endpoint {
  id: string;
  appId: string;
  url: string;
  description: string;
  eventTypes: string[];
  rateLimitPerSec: number | null;
  headers: StringMap;
  disabled: boolean;
  disabledReason: string | null;
  failingSince: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Secret {
  secret: string;
  previousSecretExpiresAt: string | null;
}

export interface MessageInput {
  eventType: string;
  eventId?: string;
  payload: JsonObject;
}

export interface Message {
  id: string;
  appId: string;
  eventType: string;
  eventId: string | null;
  payload: JsonObject;
  deliveryCount: number;
  createdAt: string;
}

export interface MessageDetail extends Message {
  deliveries?: Delivery[];
}

export interface Delivery {
  id: string;
  appId: string;
  messageId: string;
  endpointId: string;
  endpointUrl: string;
  eventType: string;
  status: DeliveryStatus;
  attempts: number;
  nextAttemptAt: string | null;
  lastStatusCode: number | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Attempt {
  id: string;
  attemptNumber: number;
  statusCode: number | null;
  durationMs: number;
  responseBody: string;
  responseHeaders: StringMap;
  error: string | null;
  trigger: AttemptTrigger;
  createdAt: string;
}

export interface DeliveryDetail extends Delivery {
  payload?: JsonObject;
  requestHeaders?: StringMap;
  attemptLog?: Attempt[];
}

export type BillingInterval = "month" | "year";
export type PaidPlan = "starter" | "growth";

export interface Billing {
  plan: Plan;
  status: string;
  currentPeriodEnd: string | null;
  provider: string;
  testMode: boolean;
}

export interface SignupInput {
  orgName: string;
  email: string;
}

export interface SignupResult {
  org: Me["org"];
  secretKey: string;
}

// ---------- Errors ----------

export interface ErrorEnvelope {
  error: {
    code: string;
    message: string;
    requestId?: string;
    fields?: StringMap;
  };
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId?: string;
  readonly fields?: StringMap;

  constructor(status: number, code: string, message: string, requestId?: string, fields?: StringMap) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.fields = fields;
  }

  get isUnauthorized() {
    return this.status === 401;
  }
  get isNotFound() {
    return this.status === 404;
  }
  get isNotImplemented() {
    return this.status === 501;
  }
}

export function isApiError(err: unknown): err is ApiError {
  return err instanceof ApiError;
}

/** A readable one-line message for any thrown value. */
export function errorMessage(err: unknown): string {
  if (isApiError(err)) return err.message || err.code;
  if (err instanceof Error) return err.message;
  return "Something went wrong.";
}

function isEnvelope(value: unknown): value is ErrorEnvelope {
  if (!value || typeof value !== "object") return false;
  const e = (value as { error?: unknown }).error;
  return !!e && typeof e === "object" && typeof (e as { code?: unknown }).code === "string";
}

// ---------- Transport ----------

type Query = Record<string, string | number | boolean | null | undefined>;

export interface RequestOptions {
  query?: Query;
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

export interface ClientOptions {
  /** Returns the bearer token to send, or null for unauthenticated calls. */
  getToken: () => string | null;
  /** Called on any 401 response before the error is thrown. */
  onUnauthorized?: () => void;
  baseUrl?: string;
}

export interface HttpClient {
  request<T>(method: string, path: string, opts?: RequestOptions): Promise<T>;
}

function buildUrl(base: string, path: string, query?: Query): string {
  const qs = new URLSearchParams();
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v === undefined || v === null || v === "") continue;
      qs.set(k, String(v));
    }
  }
  const s = qs.toString();
  return `${base}${path}${s ? `?${s}` : ""}`;
}

export function createHttpClient(options: ClientOptions): HttpClient {
  const base = options.baseUrl ?? "";
  return {
    async request<T>(method: string, path: string, opts: RequestOptions = {}): Promise<T> {
      const headers: Record<string, string> = { Accept: "application/json", ...opts.headers };
      const token = options.getToken();
      if (token) headers.Authorization = `Bearer ${token}`;
      let body: BodyInit | undefined;
      if (opts.body !== undefined) {
        headers["Content-Type"] = "application/json";
        body = JSON.stringify(opts.body);
      }

      let res: Response;
      try {
        res = await fetch(buildUrl(base, path, opts.query), { method, headers, body, signal: opts.signal });
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") throw err;
        throw new ApiError(0, "network_error", "Could not reach the Wirepost API. Check your connection and try again.");
      }

      if (res.status === 204) return undefined as T;

      const text = await res.text();
      let parsed: unknown = undefined;
      if (text) {
        try {
          parsed = JSON.parse(text);
        } catch {
          parsed = undefined;
        }
      }

      if (!res.ok) {
        if (res.status === 401) options.onUnauthorized?.();
        if (isEnvelope(parsed)) {
          const e = parsed.error;
          throw new ApiError(res.status, e.code, e.message, e.requestId ?? res.headers.get("x-request-id") ?? undefined, e.fields);
        }
        throw new ApiError(
          res.status,
          res.status === 501 ? "not_implemented" : `http_${res.status}`,
          res.statusText || `Request failed with status ${res.status}`,
          res.headers.get("x-request-id") ?? undefined,
        );
      }
      return parsed as T;
    },
  };
}

const enc = encodeURIComponent;

export interface ListParams {
  cursor?: string;
  limit?: number;
}

export interface DeliveryListParams extends ListParams {
  status?: DeliveryStatus;
  endpointId?: string;
}

// ---------- Secret-key API (dashboard) ----------

export function createSecretApi(http: HttpClient) {
  return {
    me: (signal?: AbortSignal) => http.request<Me>("GET", "/v1/me", { signal }),
    stats: (window: StatsWindow, appId?: string) => http.request<Stats>("GET", "/v1/stats", { query: { window, appId } }),

    listApps: (p: ListParams = {}) => http.request<Page<App>>("GET", "/v1/apps", { query: { ...p } }),
    createApp: (input: AppInput) => http.request<App>("POST", "/v1/apps", { body: input }),
    getApp: (appId: string) => http.request<App>("GET", `/v1/apps/${enc(appId)}`),
    updateApp: (appId: string, input: AppInput) => http.request<App>("PATCH", `/v1/apps/${enc(appId)}`, { body: input }),
    deleteApp: (appId: string) => http.request<void>("DELETE", `/v1/apps/${enc(appId)}`),
    createPortalToken: (appId: string, ttlMinutes: number) =>
      http.request<PortalToken>("POST", `/v1/apps/${enc(appId)}/portal-tokens`, { body: { ttlMinutes } }),

    listEventTypes: (p: ListParams = {}) => http.request<Page<EventType>>("GET", "/v1/event-types", { query: { ...p } }),
    upsertEventType: (input: EventTypeInput) => http.request<EventType>("POST", "/v1/event-types", { body: input }),
    archiveEventType: (name: string) => http.request<void>("DELETE", `/v1/event-types/${enc(name)}`),

    listEndpoints: (appId: string, p: ListParams = {}) =>
      http.request<Page<Endpoint>>("GET", `/v1/apps/${enc(appId)}/endpoints`, { query: { ...p } }),
    createEndpoint: (appId: string, input: EndpointInput) =>
      http.request<Endpoint>("POST", `/v1/apps/${enc(appId)}/endpoints`, { body: input }),
    getEndpoint: (appId: string, id: string) => http.request<Endpoint>("GET", `/v1/apps/${enc(appId)}/endpoints/${enc(id)}`),
    updateEndpoint: (appId: string, id: string, input: EndpointInput) =>
      http.request<Endpoint>("PATCH", `/v1/apps/${enc(appId)}/endpoints/${enc(id)}`, { body: input }),
    deleteEndpoint: (appId: string, id: string) => http.request<void>("DELETE", `/v1/apps/${enc(appId)}/endpoints/${enc(id)}`),
    getSecret: (appId: string, id: string) => http.request<Secret>("GET", `/v1/apps/${enc(appId)}/endpoints/${enc(id)}/secret`),
    rotateSecret: (appId: string, id: string) =>
      http.request<Secret>("POST", `/v1/apps/${enc(appId)}/endpoints/${enc(id)}/secret/rotate`),
    testEndpoint: (appId: string, id: string, eventType?: string) =>
      http.request<Message>("POST", `/v1/apps/${enc(appId)}/endpoints/${enc(id)}/test`, { body: eventType ? { eventType } : {} }),
    recoverEndpoint: (appId: string, id: string, since: string) =>
      http.request<{ requeued: number }>("POST", `/v1/apps/${enc(appId)}/endpoints/${enc(id)}/recover`, { body: { since } }),
    endpointStats: (appId: string, id: string, window: StatsWindow) =>
      http.request<Stats>("GET", `/v1/apps/${enc(appId)}/endpoints/${enc(id)}/stats`, { query: { window } }),

    listMessages: (appId: string, p: ListParams & { eventType?: string } = {}) =>
      http.request<Page<Message>>("GET", `/v1/apps/${enc(appId)}/messages`, { query: { ...p } }),
    publishMessage: (appId: string, input: MessageInput, idempotencyKey?: string) =>
      http.request<Message>("POST", `/v1/apps/${enc(appId)}/messages`, {
        body: input,
        headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      }),
    getMessage: (appId: string, id: string) => http.request<MessageDetail>("GET", `/v1/apps/${enc(appId)}/messages/${enc(id)}`),

    listDeliveries: (appId: string, p: DeliveryListParams = {}) =>
      http.request<Page<Delivery>>("GET", `/v1/apps/${enc(appId)}/deliveries`, { query: { ...p } }),
    getDelivery: (id: string) => http.request<DeliveryDetail>("GET", `/v1/deliveries/${enc(id)}`),
    retryDelivery: (id: string) => http.request<Delivery>("POST", `/v1/deliveries/${enc(id)}/retry`),

    billing: () => http.request<Billing>("GET", "/v1/billing"),
    billingCheckout: (plan: PaidPlan, interval: BillingInterval) =>
      http.request<{ url: string }>("POST", "/v1/billing/checkout", { body: { plan, interval } }),
    billingPortal: () => http.request<{ url: string }>("POST", "/v1/billing/portal"),
  };
}

// ---------- Portal-token API (customer portal) ----------

export function createPortalApi(http: HttpClient) {
  return {
    app: () => http.request<App>("GET", "/v1/portal/app"),
    eventTypes: () => http.request<{ data: EventType[] }>("GET", "/v1/portal/event-types"),
    listEndpoints: (p: ListParams = {}) => http.request<Page<Endpoint>>("GET", "/v1/portal/endpoints", { query: { ...p } }),
    createEndpoint: (input: EndpointInput) => http.request<Endpoint>("POST", "/v1/portal/endpoints", { body: input }),
    getEndpoint: (id: string) => http.request<Endpoint>("GET", `/v1/portal/endpoints/${enc(id)}`),
    updateEndpoint: (id: string, input: EndpointInput) =>
      http.request<Endpoint>("PATCH", `/v1/portal/endpoints/${enc(id)}`, { body: input }),
    deleteEndpoint: (id: string) => http.request<void>("DELETE", `/v1/portal/endpoints/${enc(id)}`),
    getSecret: (id: string) => http.request<Secret>("GET", `/v1/portal/endpoints/${enc(id)}/secret`),
    rotateSecret: (id: string) => http.request<Secret>("POST", `/v1/portal/endpoints/${enc(id)}/secret/rotate`),
    testEndpoint: (id: string) => http.request<Message>("POST", `/v1/portal/endpoints/${enc(id)}/test`),
    listDeliveries: (p: DeliveryListParams = {}) =>
      http.request<Page<Delivery>>("GET", "/v1/portal/deliveries", { query: { ...p } }),
    getDelivery: (id: string) => http.request<DeliveryDetail>("GET", `/v1/portal/deliveries/${enc(id)}`),
    retryDelivery: (id: string) => http.request<Delivery>("POST", `/v1/portal/deliveries/${enc(id)}/retry`),
  };
}

// ---------- Public (unauthenticated) API ----------

export function createPublicApi(http: HttpClient) {
  return {
    signup: (input: SignupInput) => http.request<SignupResult>("POST", "/v1/signup", { body: input }),
  };
}

export type SecretApi = ReturnType<typeof createSecretApi>;
export type PortalApi = ReturnType<typeof createPortalApi>;
