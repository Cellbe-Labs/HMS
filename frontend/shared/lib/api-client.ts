// The one place the web app talks to the API. Feature api/ files call apiRequest; components
// never fetch directly. Requests go to this app's /api, which forwards to the Express API.

export interface ApiErrorBody {
  code: string;
  message: string;
  details: unknown;
}

// An unexpected server error carries a request reference in its details. It is added to the message, so
// whatever screen shows the error also shows the code staff give IT to find the failure in the logs.
function withReference(body: ApiErrorBody) {
  const ref = body.code === "INTERNAL_ERROR" && body.details && typeof body.details === "object" ? (body.details as { requestId?: unknown }).requestId : null;
  return typeof ref === "string" && ref ? `${body.message} Reference: ${ref.slice(0, 8)}` : body.message;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;

  constructor(status: number, body: ApiErrorBody) {
    super(withReference(body));
    this.status = status;
    this.code = body.code;
    this.details = body.details;
  }

  // Field errors from VALIDATION_ERROR (and some 400s), keyed by field path.
  fieldErrors(): Record<string, string> {
    if (!Array.isArray(this.details)) return {};
    return Object.fromEntries(
      this.details
        .filter((d): d is { path: string; message: string } => typeof d?.path === "string")
        .map((d) => [d.path, d.message]),
    );
  }
}

export interface Page<T> {
  data: T[];
  meta: { page: number; pageSize: number; total: number };
}

type Query = Record<string, string | number | boolean | null | undefined>;

interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  query?: Query;
  body?: unknown;
  // For create requests that may be retried; see shared/hooks/use-idempotency-key.ts.
  idempotencyKey?: string;
}

const API_BASE = "/api/v1";

// Several requests can hit an expired access token at once; they share one refresh.
// Resolves to null when it worked, or the API's reason when it did not (e.g. SESSION_IDLE).
let refreshing: Promise<ApiErrorBody | null> | null = null;

function refreshSession(): Promise<ApiErrorBody | null> {
  const fallback: ApiErrorBody = { code: "SESSION_EXPIRED", message: "Your session has ended. Log in again.", details: null };
  refreshing ??= fetch(`${API_BASE}/auth/refresh`, { method: "POST", credentials: "same-origin" })
    .then(async (res) => (res.ok ? null : ((await res.json().catch(() => null)) as ApiErrorBody | null) ?? fallback))
    .catch(() => fallback)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

function buildUrl(path: string, query?: Query) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== "") params.set(key, String(value));
  }
  const qs = params.toString();
  return `${API_BASE}${path}${qs ? `?${qs}` : ""}`;
}

async function send(path: string, { method = "GET", query, body, idempotencyKey }: RequestOptions) {
  // FormData (file uploads) sets its own multipart Content-Type.
  const isForm = body instanceof FormData;
  const headers: Record<string, string> = {};
  if (body !== undefined && !isForm) headers["Content-Type"] = "application/json";
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
  return fetch(buildUrl(path, query), {
    method,
    credentials: "same-origin",
    headers,
    body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
  });
}

const AUTH_PATHS_WITHOUT_REFRESH = ["/auth/login", "/auth/refresh", "/auth/logout"];

// Links that the browser opens directly (a document in a new tab) cannot refresh an expired
// session themselves, so refresh it first if needed.
export async function ensureSession() {
  await apiRequest("/auth/me");
}

export function apiUrl(path: string) {
  return `${API_BASE}${path}`;
}

function fallbackErrorBody(status: number, payload: unknown): ApiErrorBody {
  const maybeMessage =
    payload && typeof payload === "object" && "message" in payload && typeof payload.message === "string" ? payload.message : null;
  if (status === 429) {
    return { code: "TOO_MANY_REQUESTS", message: maybeMessage ?? "Too many requests. Wait a moment and try again.", details: null };
  }
  if (status === 502 || status === 503 || status === 504) {
    return {
      code: "SERVICE_UNAVAILABLE",
      message: maybeMessage ?? "The server is temporarily unavailable or starting up. Try again in a few seconds.",
      details: null,
    };
  }
  if (status >= 500) {
    return { code: "SERVER_ERROR", message: maybeMessage ?? "The server returned an error. Try again, and contact IT if it keeps happening.", details: null };
  }
  if (maybeMessage) {
    return { code: "REQUEST_ERROR", message: maybeMessage, details: null };
  }
  return { code: "NETWORK_ERROR", message: "The server could not be reached. Check your connection and try again.", details: null };
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  let res = await send(path, options);

  // Public endpoints (the website, the patient's shared link) have no staff session to refresh.
  if (res.status === 401 && !AUTH_PATHS_WITHOUT_REFRESH.includes(path) && !path.startsWith("/public/")) {
    const refreshFailure = await refreshSession();
    if (refreshFailure) throw new ApiError(401, refreshFailure);
    res = await send(path, options);
  }

  if (res.status === 204) return undefined as T;

  const payload = await res.json().catch(() => null);
  if (!res.ok) {
    const body: ApiErrorBody =
      payload && typeof payload === "object" && typeof payload.code === "string" && typeof payload.message === "string"
        ? (payload as ApiErrorBody)
        : fallbackErrorBody(res.status, payload);
    throw new ApiError(res.status, body);
  }
  return payload as T;
}
