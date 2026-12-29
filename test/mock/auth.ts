// Signed-in user = ?as=<uid> in the address (kept for the tab), from the seeded test users.
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
export type User = Json;
const ss = (k: string) => { try { return sessionStorage.getItem(k); } catch { return null; } };
const as = new URLSearchParams(location.search).get('as') || ss('as') || 'u1';
try { sessionStorage.setItem('as', as); } catch { /* no storage */ }
const users: Record<string, Json> = (() => { try { return JSON.parse(localStorage.getItem('skm-mockusers') || '{}'); } catch { return {}; } })();
const me = users[as] ? { uid: as, emailVerified: true, ...users[as] } : null;
export function getAuth() { return { currentUser: me }; }
export class GoogleAuthProvider { setCustomParameters() {} }
export function onAuthStateChanged(_a: Json, cb: Json) { setTimeout(() => cb(me), 0); return () => {}; }
export async function signInWithPopup() { return { user: me }; }
export async function signInWithRedirect() {}
export async function signOut() {}
