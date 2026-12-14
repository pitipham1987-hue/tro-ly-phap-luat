// API key lưu trong Windows Credential Manager (qua @napi-rs/keyring). Không lưu trong file hay SQLite.
const SERVICE = 'TroLyPhapLuat';

function entry(provider: string) {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { Entry } = require('@napi-rs/keyring');
  return new Entry(SERVICE, `llm-api-key:${provider}`);
}

export function setApiKey(provider: string, key: string) {
  if (!key) { try { entry(provider).deletePassword(); } catch { /* chưa có */ } return; }
  entry(provider).setPassword(key);
}
export function getApiKey(provider: string): string | null {
  try { return entry(provider).getPassword() || null; } catch { return null; }
}
export function hasApiKey(provider: string): boolean { return !!getApiKey(provider); }
