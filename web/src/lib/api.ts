import type {
  CvUploadResponse,
  DraftDto,
  DraftGeneratePayload,
  DraftPatchPayload,
  DraftResponse,
  FounderResponse,
  MatchListResponse,
  MetaResponse,
  OutreachPatchPayload,
  OutreachRecord,
  OutreachResponse,
  Profile,
  TestSendResponse,
} from './types';

const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:8787').replace(/\/+$/, '');
const SESSION_KEY = 'chitthi_client_id';
const REQUEST_TIMEOUT_MS = 65_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class ApiRequestError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly fields?: Record<string, string>,
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }

  get isNetworkError(): boolean {
    return this.status === 0;
  }
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiRequestError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return 'Something went wrong. Please try again.';
}

function generateClientId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Anonymous per-browser session id: lives in localStorage, sent as X-Client-Id. */
export function getSessionId(): string {
  try {
    const existing = window.localStorage.getItem(SESSION_KEY);
    if (existing && UUID_RE.test(existing)) return existing;
    const next = generateClientId();
    window.localStorage.setItem(SESSION_KEY, next);
    return next;
  } catch {
    // Storage blocked (rare): fall back to a per-tab id.
    return generateClientId();
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH';
  body?: unknown;
  formData?: FormData;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const headers: Record<string, string> = { 'x-client-id': getSessionId() };
  let payload: BodyInit | undefined;
  if (options.formData) payload = options.formData;
  else if (options.body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(options.body);
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: payload,
      signal: controller.signal,
    });
  } catch (error) {
    window.clearTimeout(timer);
    const aborted = error instanceof DOMException && error.name === 'AbortError';
    throw new ApiRequestError(
      0,
      'network_error',
      aborted
        ? 'The server took too long to respond. It may still be waking up — please try again.'
        : "Couldn't reach Chitthi's server. Check your connection and try again.",
    );
  }
  window.clearTimeout(timer);

  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!response.ok) {
    const detail = (data as { error?: { code?: string; message?: string; fields?: Record<string, string> } } | null)?.error;
    throw new ApiRequestError(
      response.status,
      detail?.code ?? 'request_failed',
      detail?.message ?? 'Something went wrong. Please try again.',
      detail?.fields,
    );
  }
  return data as T;
}

export interface MatchQuery {
  limit?: number;
  offset?: number;
  sector?: string;
  city?: string;
  hiring?: boolean;
  band?: string;
}

export const api = {
  getMeta: () => request<MetaResponse>('/api/meta'),
  getProfile: () => request<{ profile: Profile | null }>('/api/profile'),
  saveProfile: (profile: Profile) => request<{ profile: Profile }>('/api/profile', { method: 'PUT', body: profile }),
  loadSample: () => request<{ profile: Profile }>('/api/profile/sample', { method: 'POST' }),
  uploadCv: (file: File) => {
    const form = new FormData();
    form.append('file', file, file.name);
    return request<CvUploadResponse>('/api/profile/cv', { method: 'POST', formData: form });
  },
  getMatches: (query: MatchQuery = {}) => {
    const params = new URLSearchParams();
    if (query.limit !== undefined) params.set('limit', String(query.limit));
    if (query.offset !== undefined) params.set('offset', String(query.offset));
    if (query.sector) params.set('sector', query.sector);
    if (query.city) params.set('city', query.city);
    if (query.hiring) params.set('hiring', '1');
    if (query.band) params.set('band', query.band);
    const suffix = params.toString();
    return request<MatchListResponse>(`/api/matches${suffix ? `?${suffix}` : ''}`);
  },
  getFounder: (id: string) => request<FounderResponse>(`/api/founders/${encodeURIComponent(id)}`),
  generateDraft: (payload: DraftGeneratePayload) => request<DraftResponse>('/api/drafts', { method: 'POST', body: payload }),
  getDraft: (founderId: string) => request<{ draft: DraftDto }>(`/api/drafts/${encodeURIComponent(founderId)}`),
  patchDraft: (id: string, payload: DraftPatchPayload) =>
    request<{ draft: DraftDto }>(`/api/drafts/${encodeURIComponent(id)}`, { method: 'PATCH', body: payload }),
  testSend: (draftId: string, recipient: string) =>
    request<TestSendResponse>('/api/outreach/test-send', { method: 'POST', body: { draftId, recipient } }),
  getOutreach: () => request<OutreachResponse>('/api/outreach'),
  patchOutreach: (founderId: string, payload: OutreachPatchPayload) =>
    request<{ outreach: OutreachRecord }>(`/api/outreach/${encodeURIComponent(founderId)}`, { method: 'PATCH', body: payload }),
};
