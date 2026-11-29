import { store, onChange } from './store';
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
export function getDatabase() { return { mock: true }; }
export function ref(_db: Json, path: string) { return { path }; }
export const serverTimestamp = () => Date.now();
const read = (path: string) => path.split('/').filter(Boolean).reduce((o: Json, k) => (o == null ? undefined : o[k]), store.rtGet());
export function onValue(r: Json, cb: Json) {
  const snap = () => ({ val: () => (r.path === '.info/connected' ? localStorage.getItem('skm-offline') !== '1' : read(r.path) ?? null) });
  let last = '';
  const check = () => { const s = JSON.stringify(snap().val()); if (s !== last) { last = s; cb(snap()); } };
  queueMicrotask(check);
  const off = onChange(check);
  const st = (e: StorageEvent) => { if (e.key === 'skm-offline') check(); };
  window.addEventListener('storage', st);
  return () => { off(); window.removeEventListener('storage', st); };
}
export async function set(r: Json, val: Json) { store.rtSet(r.path, val); }
export function onDisconnect() { return { set: async () => {} }; }
