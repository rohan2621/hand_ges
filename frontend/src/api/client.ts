import type {
  AlphabetEntry,
  DictionarySign,
  EngineSettings,
  SystemStatus,
  TextToSignResponse,
} from '../types';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    ...init,
  });
  if (!res.ok) {
    const msg = await res.text();
    throw new Error(msg || `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getStatus: () => requestJson<SystemStatus>('/api/status'),
  updateSettings: (patch: Partial<EngineSettings>) =>
    requestJson<EngineSettings>('/api/settings', {
      method: 'POST',
      body: JSON.stringify(patch),
    }),
  resetSession: () =>
    requestJson<{ status: string }>('/api/session/reset', { method: 'POST' }),
  recordManualSign: (sign: string, confidence = 1.0, source_type = 'manual') =>
    requestJson('/api/signs/record', {
      method: 'POST',
      body: JSON.stringify({ sign, confidence, source_type }),
    }),
  getDictionary: (q = '') =>
    requestJson<{
      total: number;
      filtered: number;
      disclaimer: string;
      signs: DictionarySign[];
      alphabet: AlphabetEntry[];
    }>(`/api/dictionary?q=${encodeURIComponent(q)}`),
  translateText: (text: string) =>
    requestJson<TextToSignResponse>('/api/dictionary/translate', {
      method: 'POST',
      body: JSON.stringify({ text }),
    }),
};

export function getRecognizeWsUrl(): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/api/ws/recognize`;
}
