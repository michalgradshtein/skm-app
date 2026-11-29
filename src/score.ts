// Group score (PRD 5.14, ADR 26). Pure logic: the same answer every time, for the group only.
// Points come from the map as it is now. POIs can't leave the map and accepted causeways stay accepted,
// so in practice the score only grows.
import { findLoops, starred, type GEdge } from './graph.ts';

export interface ScorePoi { id: string; name: string; measure?: string }
export interface ScoreEdge { id: string; from: string; to: string; sign: '+' | '-'; status: string; hasExternal?: boolean }

export const POINTS = { poi: 1, measure: 1, accepted: 1, external: 1, star: 2, ribbon: 10 } as const;
/** A blue ribbon: a loop of at least this many POIs (accepted causeways only). */
export const RIBBON_MIN = 4;

export interface Score {
  total: number;
  pois: number; measured: number; accepted: number; external: number; stars: number; ribbons: number;
  /** POIs with a gold star, and a key per ribbon loop: used to notice what was just earned */
  starIds: string[]; ribbonKeys: string[]; ribbonSizes: Record<string, number>;
}

export function groupScore(pois: ScorePoi[], causeways: ScoreEdge[]): Score {
  const ids = new Set(pois.map((p) => p.id));
  const edges: GEdge[] = causeways.filter((c) => ids.has(c.from) && ids.has(c.to))
    .map((c) => ({ id: c.id, from: c.from, to: c.to, sign: c.sign, status: c.status }));
  const accepted = causeways.filter((c) => c.status === 'accepted' && ids.has(c.from) && ids.has(c.to));
  const measured = pois.filter((p) => (p.measure || '').trim().length > 0).length;
  const external = accepted.filter((c) => c.hasExternal).length;
  const starIds = [...starred(edges)].filter((id) => ids.has(id));
  const ribbonLoops = findLoops(pois.map((p) => ({ id: p.id, name: p.name })), edges).filter((l) => l.ids.length >= RIBBON_MIN);
  const ribbonKeys = ribbonLoops.map((l) => [...l.edgeIds].sort().join('|'));
  const ribbonSizes = Object.fromEntries(ribbonLoops.map((l, i) => [ribbonKeys[i], l.ids.length]));
  const total = pois.length * POINTS.poi + measured * POINTS.measure + accepted.length * POINTS.accepted
    + external * POINTS.external + starIds.length * POINTS.star + ribbonLoops.length * POINTS.ribbon;
  return { total, pois: pois.length, measured, accepted: accepted.length, external, stars: starIds.length, ribbons: ribbonLoops.length, starIds, ribbonKeys, ribbonSizes };
}

/** Rank with ties: 1 + how many groups have more points. */
export function rankOf(score: number, all: number[]): number {
  return 1 + all.filter((s) => s > score).length;
}
