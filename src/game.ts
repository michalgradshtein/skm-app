// Game elements (Nov 29, 2026; skill: michal-gamification-design). Pure logic, tested in test/logic.test.ts.
// Each element is behind its own admin switch, off by default.
import { findLoops, starred, type GEdge } from './graph.ts';
import { groupScore, type ScoreEdge, type ScorePoi } from './score.ts';

// ---------- counts in Hebrew words, for sentences ----------
const F = ['', 'אחת', 'שתי', 'שלוש', 'ארבע', 'חמש', 'שש', 'שבע', 'שמונה', 'תשע', 'עשר'];
const M = ['', 'אחד', 'שני', 'שלושה', 'ארבעה', 'חמישה', 'שישה', 'שבעה', 'שמונה', 'תשעה', 'עשרה'];
/** "נקודת עניין אחת", "שתי נקודות עניין", "12 נקודות עניין" */
export const countHe = (n: number, one: string, many: string, fem: boolean) =>
  n === 1 ? `${one} ${fem ? F[1] : M[1]}` : n <= 10 ? `${(fem ? F : M)[n]} ${many}` : `${n} ${many}`;

// ---------- 1. session recap: what changed since group play opened ----------
export interface RecapPoi extends ScorePoi { createdAt?: number }
export interface RecapEdge extends ScoreEdge { round?: number; createdAt?: number; resultAt?: number }
export interface Recap { pois: number; proposed: number; accepted: number; fogCleared: number; stars: number; loops: number; points: number; any: boolean }

export function sessionRecap(pois: RecapPoi[], edges: RecapEdge[], since: number): Recap {
  const isNew = (t?: number) => t !== undefined && t >= since;
  // the map as it was when the session opened: POIs placed before, causeways accepted before
  const poisBefore = pois.filter((p) => !isNew(p.createdAt));
  const ids = new Set(poisBefore.map((p) => p.id));
  const edgesBefore = edges.filter((e) => !isNew(e.createdAt) && ids.has(e.from) && ids.has(e.to))
    .map((e) => (e.status === 'accepted' && isNew(e.resultAt) ? { ...e, status: (e.round || 1) > 1 ? 'fog' : 'listening' } : e));
  const g = (es: RecapEdge[]): GEdge[] => es.map((e) => ({ id: e.id, from: e.from, to: e.to, sign: e.sign, status: e.status }));
  const loopKeys = (ps: ScorePoi[], es: RecapEdge[]) => new Set(findLoops(ps.map((p) => ({ id: p.id, name: p.name })), g(es)).map((l) => [...l.edgeIds].sort().join('|')));
  const before = loopKeys(poisBefore, edgesBefore), now = loopKeys(pois, edges);
  const acceptedNow = edges.filter((e) => e.status === 'accepted' && isNew(e.resultAt));
  const r: Recap = {
    pois: pois.length - poisBefore.length,
    proposed: edges.filter((e) => isNew(e.createdAt)).length,
    accepted: acceptedNow.length,
    fogCleared: acceptedNow.filter((e) => (e.round || 1) > 1).length,
    stars: Math.max(0, starred(g(edges)).size - starred(g(edgesBefore)).size),
    loops: [...now].filter((k) => !before.has(k)).length,
    points: Math.max(0, groupScore(pois, edges).total - groupScore(poisBefore, edgesBefore).total),
    any: false,
  };
  r.any = r.pois + r.proposed + r.accepted > 0;
  return r;
}

// ---------- 2. the team goal: the original game's win, depth 0.50 ----------
/** ASK MATT basic rules: "The team wins when half or more of the POIs have Gold Stars (Depth is at 0.50 or better)." */
export const GOAL = { depth: 0.5, minPois: 8 } as const;
export interface Goal { pois: number; stars: number; needed: number; reached: boolean; counting: boolean; progress: number }
export function teamGoal(pois: number, stars: number): Goal {
  const counting = pois >= GOAL.minPois;
  const needed = Math.ceil(pois * GOAL.depth);
  const reached = counting && stars >= needed;
  return { pois, stars, needed, reached, counting, progress: needed ? Math.min(1, stars / needed) : 0 };
}

// ---------- 3. the surprise card: one per session, after the first full round ----------
/** Wording drafts (★ for Michal's approval): prompts that point at the method. */
export const SURPRISES: { key: string; text: string }[] = [
  { key: 'no-cause', text: 'מצאו נקודת עניין שאין לה עדיין אף סיבה. מה יכול להשפיע עליה?' },
  { key: 'doubt', text: 'בחרו קשר אחד שכולם מסכימים עליו. מה היה גורם לכם לפקפק בו?' },
  { key: 'measure', text: 'איזו נקודה במפה הכי קשה למדוד? איך בכל זאת אפשר?' },
  { key: 'manager', text: 'מה חסר במפה, שמנהל בארגון היה מוסיף מיד?' },
  { key: 'chain', text: 'מצאו שרשרת של שלושה קשרים. האם היא יכולה לחזור להתחלה?' },
  { key: 'grow', text: 'איזו נקודה הייתם רוצים להגביר? מה מגביר אותה עכשיו במפה?' },
  { key: 'outside', text: 'מי מחוץ לחדר יודע משהו שחסר למפה הזו?' },
  { key: 'evidence', text: 'איזה קשר במפה נשען רק על ניסיון אישי, וכדאי לחפש לו ראיה?' },
];
/** A card the group hasn't had yet (the deck starts over when all were used). */
export function pickSurprise(used: string[], rand = Math.random): { key: string; text: string } {
  const fresh = SURPRISES.filter((s) => !used.includes(s.key));
  const pool = fresh.length ? fresh : SURPRISES;
  return pool[Math.floor(rand() * pool.length) % pool.length];
}
