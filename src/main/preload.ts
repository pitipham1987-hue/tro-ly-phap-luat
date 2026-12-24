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
  ask: (reqId: string, convId: number | null, q: string, scope: string, opts?: unknown) => inv('chat:ask', reqId, convId, q, scope, opts),
  setFeedback: (tinNhanId: number, danhGia: number, lyDo: string[]) => inv('feedback:set', tinNhanId, danhGia, lyDo),
  getFeedback: (convId: number) => inv('feedback:get', convId),
  quality: () => inv('quality:get'),
  exportDisliked: () => inv('feedback:exportTests'),
  checkCitations: (text: string) => inv('cite:check', text),
  exportAnswer: (tinNhanId: number, format: string) => inv('export:answer', tinNhanId, format),
  exportConversation: (convId: number, format: string) => inv('export:conv', convId, format),
  lawLinks: (id: number) => inv('graph:law', id),
  caseLinks: (id: number) => inv('graph:case', id),
  graphStats: () => inv('graph:stats'),
  findSimilar: (text: string, scope: string) => inv('similar:find', text, scope),
  analyzeDocument: (name: string, bytes: Uint8Array) => inv('doc:analyze', name, bytes),
  pickDocument: () => inv('doc:pick'),
  listDocuments: () => inv('doc:list'),
  getDocument: (id: number) => inv('doc:get', id),
  deleteDocument: (id: number) => inv('doc:delete', id),
  listHoSo: () => inv('hoso:list'),
  createHoSo: (ten: string, moTa?: string) => inv('hoso:create', ten, moTa),
  getHoSo: (id: number) => inv('hoso:get', id),
  renameHoSo: (id: number, ten: string, moTa?: string) => inv('hoso:rename', id, ten, moTa),
  deleteHoSo: (id: number) => inv('hoso:delete', id),
  addToHoSo: (id: number, loai: string, refId: number | null, noiDung?: string) => inv('hoso:add', id, loai, refId, noiDung),
  removeFromHoSo: (mucId: number) => inv('hoso:remove', mucId),
  updateNote: (mucId: number, noiDung: string) => inv('hoso:note', mucId, noiDung),
  hoSoOf: (loai: string, refId: number) => inv('hoso:of', loai, refId),
  exportHoSo: (id: number, format: string) => inv('hoso:export', id, format),
  onDelta: (cb: (p: any) => void) => on('chat:delta', cb),
  onDone: (cb: (p: any) => void) => on('chat:done', cb),
  onIngest: (cb: (p: any) => void) => on('ingest:status', cb),
});
