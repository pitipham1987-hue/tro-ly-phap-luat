// Cầu nối tối thiểu giữa giao diện và tiến trình chính (contextIsolation).
import { contextBridge, ipcRenderer } from 'electron';

const inv = (ch: string, ...a: unknown[]) => ipcRenderer.invoke(ch, ...a);
const on = (ch: string, cb: (p: any) => void) => {
  const f = (_e: unknown, p: any) => cb(p);
  ipcRenderer.on(ch, f);
  return () => ipcRenderer.removeListener(ch, f);
};

contextBridge.exposeInMainWorld('api', {
  info: () => inv('app:info'),
  dashboard: () => inv('dash:get'),
  listCases: (f: unknown) => inv('cases:list', f),
  getCase: (id: number) => inv('cases:get', id),
  listLaws: (q: string) => inv('laws:list', q),
  getLaw: (id: number) => inv('laws:get', id),
  runs: () => inv('runs:get'),
  runIngest: () => inv('ingest:run'),
  openExternal: (url: string) => inv('shell:open', url),
  getSettings: () => inv('settings:get'),
  setSettings: (p: unknown) => inv('settings:set', p),
  setApiKey: (provider: string, key: string) => inv('settings:setApiKey', provider, key),
  listConversations: (q?: string) => inv('conv:list', q),
  getConversation: (id: number) => inv('conv:get', id),
  deleteConversation: (id: number) => inv('conv:delete', id),
  suggestions: () => inv('suggestions:get'),
  ask: (reqId: string, convId: number | null, q: string, scope: string) => inv('chat:ask', reqId, convId, q, scope),
  onDelta: (cb: (p: any) => void) => on('chat:delta', cb),
  onDone: (cb: (p: any) => void) => on('chat:done', cb),
  onIngest: (cb: (p: any) => void) => on('ingest:status', cb),
});
