import { store, onChange, Ts } from './store';
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
export { Ts as Timestamp };
export type DocumentData = Json;
const join = (parts: string[]) => parts.join('/').split('/').filter(Boolean).join('/');
let auto = 0;
const newId = () => 'm' + Date.now().toString(36) + (auto++).toString(36);
class Sentinel { constructor(public kind: string, public v?: Json) {} }
export const increment = (n: number) => new Sentinel('inc', n);
export const serverTimestamp = () => new Sentinel('ts');
export const arrayUnion = (...v: Json[]) => new Sentinel('union', v);
export const deleteField = () => new Sentinel('del');
export function initializeFirestore() { return { mock: true }; }
export function getFirestore() { return { mock: true }; }
export const persistentLocalCache = () => ({});
export const persistentMultipleTabManager = () => ({});
export function doc(a: Json, ...rest: string[]) {
  if (a && a.type === 'coll') { const id = rest[0] || newId(); return { type: 'doc', path: `${a.path}/${id}`, id }; }
  const path = join(rest); return { type: 'doc', path, id: path.split('/').pop() };
}
export function collection(_db: Json, ...rest: string[]) { return { type: 'coll', path: join(rest) }; }
export function where(field: string, op: string, value: Json) { return { field, op, value }; }
export function query(coll: Json, ...filters: Json[]) { return { type: 'coll', path: coll.path, filters }; }
const clean = (o: Json): Json => o === undefined ? undefined : o instanceof Ts || o instanceof Sentinel ? o : Array.isArray(o) ? o.map(clean) : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => [k, clean(v)])) : o;
function resolve(prev: Json, v: Json): Json {
  if (v instanceof Sentinel) {
    if (v.kind === 'inc') return (typeof prev === 'number' ? prev : 0) + v.v;
    if (v.kind === 'ts') return Ts.now();
    if (v.kind === 'union') return [...(Array.isArray(prev) ? prev : []), ...v.v.filter((x: Json) => !(prev || []).some((p: Json) => JSON.stringify(p) === JSON.stringify(x)))];
  }
  if (v && typeof v === 'object' && !(v instanceof Ts) && !Array.isArray(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolve(prev?.[k], x)]));
  return v;
}
function applyUpdate(path: string, data: Json) {
  const cur = structuredCloneTs(store.get(path));
  if (cur === undefined) throw new Error(`No document to update: ${path}`);
  for (const [k, v] of Object.entries(clean(data))) {
    const parts = k.split('.'); let o = cur;
    for (let i = 0; i < parts.length - 1; i++) o = o[parts[i]] = o[parts[i]] && typeof o[parts[i]] === 'object' ? o[parts[i]] : {};
    const last = parts[parts.length - 1];
    if (v instanceof Sentinel && v.kind === 'del') delete o[last]; else o[last] = resolve(o[last], v);
  }
  store.set(path, cur);
}
function structuredCloneTs(v: Json): Json { return v instanceof Ts ? new Ts(v.ms) : Array.isArray(v) ? v.map(structuredCloneTs) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, structuredCloneTs(x)])) : v; }
function applySet(path: string, data: Json, opts?: Json) {
  const base = opts?.merge ? structuredCloneTs(store.get(path) || {}) : {};
  store.set(path, { ...base, ...resolve(base, clean(data)) });
}
const meta = { fromCache: false, hasPendingWrites: false };
function docSnap(path: string) { const d = store.get(path); return { id: path.split('/').pop(), ref: { type: 'doc', path, id: path.split('/').pop() }, exists: () => d !== undefined, data: () => structuredCloneTs(d), metadata: meta }; }
function collSnap(q: Json) {
  const depth = q.path.split('/').length + 1;
  const paths = Object.keys(store.all()).filter((p) => p.startsWith(q.path + '/') && p.split('/').length === depth)
    .filter((p) => (q.filters || []).every((f: Json) => f.op === '==' ? store.get(p)?.[f.field] === f.value : true));
  const docs = paths.map(docSnap);
  return { docs, empty: docs.length === 0, size: docs.length, metadata: meta, forEach: (fn: Json) => docs.forEach(fn) };
}
export function onSnapshot(ref: Json, a: Json, b?: Json) {
  const cb = typeof a === 'function' ? a : b; // (ref, opts, cb) or (ref, cb, err)
  const fire = () => { try { cb(ref.type === 'doc' ? docSnap(ref.path) : collSnap(ref)); } catch (e) { console.error(e); } };
  let last = '';
  const check = () => { const s = ref.type === 'doc' ? JSON.stringify(store.get(ref.path) ?? null) : JSON.stringify(collSnap(ref).docs.map((d) => [d.id, d.data()])); if (s !== last) { last = s; fire(); } };
  queueMicrotask(check);
  return onChange(check);
}
export async function getDoc(ref: Json) { return docSnap(ref.path); }
export async function getDocs(q: Json) { return collSnap(q); }
export async function setDoc(ref: Json, data: Json, opts?: Json) { applySet(ref.path, data, opts); }
export async function updateDoc(ref: Json, data: Json) { applyUpdate(ref.path, data); }
export async function addDoc(coll: Json, data: Json) { const r = doc(coll); applySet(r.path, data); return r; }
export async function deleteDoc(ref: Json) { store.del(ref.path); }
export function writeBatch() {
  const ops: (() => void)[] = [];
  return {
    set(ref: Json, data: Json, opts?: Json) { ops.push(() => applySet(ref.path, data, opts)); return this; },
    update(ref: Json, data: Json) { ops.push(() => applyUpdate(ref.path, data)); return this; },
    delete(ref: Json) { ops.push(() => store.del(ref.path)); return this; },
    async commit() { ops.forEach((o) => o()); },
  };
}
export async function runTransaction(_db: Json, fn: Json) {
  const ops: (() => void)[] = [];
  const tx = {
    get: async (ref: Json) => docSnap(ref.path),
    set(ref: Json, data: Json, opts?: Json) { ops.push(() => applySet(ref.path, data, opts)); return tx; },
    update(ref: Json, data: Json) { ops.push(() => applyUpdate(ref.path, data)); return tx; },
    delete(ref: Json) { ops.push(() => store.del(ref.path)); return tx; },
  };
  const r = await fn(tx); ops.forEach((o) => o()); return r;
}
