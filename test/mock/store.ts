// A tiny in-memory stand-in for Firestore + Realtime Database, shared between tabs through localStorage.
// Used only by the accessibility and flow tests (vite.test.config.ts). Never shipped.
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const KEY = 'skm-mockdb';
export class Ts { constructor(public ms: number) {} toMillis() { return this.ms; } toDate() { return new Date(this.ms); }
  static now() { return new Ts(Date.now()); } static fromDate(d: Date) { return new Ts(d.getTime()); } static fromMillis(m: number) { return new Ts(m); } }
const enc = (v: Json): Json => v instanceof Ts ? { __ts: v.ms } : Array.isArray(v) ? v.map(enc) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) : v;
const dec = (v: Json): Json => v && typeof v === 'object' && '__ts' in v ? new Ts(v.__ts) : Array.isArray(v) ? v.map(dec) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, dec(x)])) : v;
let docs: Record<string, Json> = {};
let rt: Record<string, Json> = {};
function load() { try { const raw = JSON.parse(localStorage.getItem(KEY) || '{}'); docs = dec(raw.docs || {}); rt = raw.rt || {}; } catch { docs = {}; rt = {}; } }
function save() { try { localStorage.setItem(KEY, JSON.stringify({ docs: enc(docs), rt })); } catch { /* no storage: keep it in memory */ } }
load();
const listeners = new Set<() => void>();
export function onChange(fn: () => void) { listeners.add(fn); return () => listeners.delete(fn); }
function notify() { queueMicrotask(() => listeners.forEach((f) => f())); }
window.addEventListener('storage', (e) => { if (e.key === KEY) { load(); notify(); } });
export const store = {
  get: (path: string) => docs[path],
  all: () => docs,
  set: (path: string, data: Json) => { docs[path] = data; save(); notify(); },
  del: (path: string) => { delete docs[path]; save(); notify(); },
  rtGet: () => rt,
  rtSet: (path: string, val: Json) => { const parts = path.split('/').filter(Boolean); let o = rt; for (let i = 0; i < parts.length - 1; i++) o = o[parts[i]] = o[parts[i]] || {}; o[parts[parts.length - 1]] = val; save(); notify(); },
};
