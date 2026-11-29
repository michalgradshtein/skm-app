// Release 2 report: pure analysis of one group map (PRD 5.9). Plain code, no AI: the same answer every time.
// Sources: Wallis, Integrative Propositional Analysis (Complexity, Systemicity); the SKM Level One report;
// Michal's decisions of Nov 29, 2026 (leverage = reach; accepted causeways only; grid lines at 20 POIs and 0.30).
import { findLoops, starred, type GEdge, type Loop } from './graph.ts';

export interface RPoi { id: string; name: string; measure?: string; desiredDirection?: 'up' | 'down' | 'depends' | null }
export interface RCauseway {
  id: string; from: string; to: string; sign: '+' | '-'; status: string; hasExternal?: boolean;
  why?: string; lastResult?: { yes: number; no: number; undecided: number } | null;
}

/** Knowledge grid lines. Wallis: typical models have Complexity under 20 and Systemicity under 0.30. */
export const GRID = { complexity: 20, systemicity: 0.3 } as const;

export type Quadrant = 1 | 2 | 3 | 4;
export type LoopReading = 'both-ways' | 'trade-off' | 'no-direction';

export interface LoopInfo {
  ids: string[]; edgeIds: string[]; type: Loop['type'];
  /** reinforcing loops only: with the first POI going up, which POIs with a desired direction improve or suffer */
  reading: LoopReading | null; improves: string[]; suffers: string[];
}
export interface Leverage { id: string; reach: number; reached: string[]; directed: number; outDegree: number }

export interface Report {
  complexity: number; stars: number; systemicity: number; quadrant: Quadrant;
  /** POIs with exactly one accepted causeway coming in: one more cause gives them a star */
  almostStars: string[];
  loops: LoopInfo[];
  /** when there are no loops: chains that might close (from a POI with no causes to a POI with no effects) */
  loopHints: { from: string; to: string }[];
  leverage: Leverage[];
  fog: RCauseway[]; parked: RCauseway[];
  evidence: { onMap: number; external: number; share: number };
  measures: { measured: string[]; notMeasured: string[] };
  directions: { up: string[]; down: string[] };
  /** POIs the group wants more or less of, with no accepted causeway coming in: no known lever yet */
  blindSpots: string[];
}

export function quadrantOf(complexity: number, systemicity: number): Quadrant {
  const wide = complexity >= GRID.complexity;
  const deep = systemicity >= GRID.systemicity;
  return wide ? (deep ? 4 : 3) : (deep ? 2 : 1);
}

export function analyzeMap(pois: RPoi[], causeways: RCauseway[]): Report {
  const ids = new Set(pois.map((p) => p.id));
  const valid = causeways.filter((c) => ids.has(c.from) && ids.has(c.to));
  const accepted = valid.filter((c) => c.status === 'accepted');
  const gedges: GEdge[] = valid.map((c) => ({ id: c.id, from: c.from, to: c.to, sign: c.sign, status: c.status }));
  const dir = new Map(pois.map((p) => [p.id, p.desiredDirection || null]));

  // ---- breadth and depth (IPA) ----
  const complexity = pois.length;
  const starSet = starred(gedges);
  const stars = [...starSet].filter((id) => ids.has(id)).length;
  const systemicity = complexity ? stars / complexity : 0;
  const inCount = new Map<string, number>();
  for (const c of accepted) inCount.set(c.to, (inCount.get(c.to) || 0) + 1);
  const almostStars = pois.filter((p) => inCount.get(p.id) === 1).map((p) => p.id);

  // ---- loops ----
  const out = new Map<string, RCauseway[]>();
  for (const c of accepted) out.set(c.from, [...(out.get(c.from) || []), c]);
  const loops: LoopInfo[] = findLoops(pois.map((p) => ({ id: p.id, name: p.name })), gedges).map((l) => {
    if (l.type !== 'reinforcing') return { ids: l.ids, edgeIds: l.edgeIds, type: l.type, reading: null, improves: [], suffers: [] };
    // walk the loop with the first POI going up; a "-" flips the direction
    const moves = new Map<string, 1 | -1>([[l.ids[0], 1]]);
    l.edgeIds.forEach((eid, i) => {
      const e = valid.find((c) => c.id === eid)!;
      const next = l.ids[(i + 1) % l.ids.length];
      if (!moves.has(next)) moves.set(next, (moves.get(e.from)! * (e.sign === '+' ? 1 : -1)) as 1 | -1);
    });
    const improves: string[] = [], suffers: string[] = [];
    for (const id of l.ids) {
      const d = dir.get(id);
      if (d !== 'up' && d !== 'down') continue;
      const good = (d === 'up') === (moves.get(id) === 1);
      (good ? improves : suffers).push(id);
    }
    const reading: LoopReading = improves.length + suffers.length === 0 ? 'no-direction' : (improves.length && suffers.length ? 'trade-off' : 'both-ways');
    return { ids: l.ids, edgeIds: l.edgeIds, type: l.type, reading, improves, suffers };
  });

  // ---- leverage: reach down the chain of accepted causeways ----
  const reachOf = (start: string) => {
    const seen = new Set<string>(); const queue = [start];
    while (queue.length) for (const c of out.get(queue.shift()!) || []) if (c.to !== start && !seen.has(c.to)) { seen.add(c.to); queue.push(c.to); }
    return [...seen];
  };
  const leverage = pois.map((p) => {
    const reached = reachOf(p.id);
    return { id: p.id, reach: reached.length, reached, directed: reached.filter((id) => dir.get(id) === 'up' || dir.get(id) === 'down').length, outDegree: (out.get(p.id) || []).length };
  }).filter((l) => l.reach > 0)
    .sort((a, b) => b.reach - a.reach || b.directed - a.directed || b.outDegree - a.outDegree)
    .slice(0, 3);

  // ---- loop hints, when there are no loops ----
  const loopHints: { from: string; to: string }[] = [];
  if (!loops.length) {
    const hasIn = new Set(accepted.map((c) => c.to));
    const sources = pois.filter((p) => !hasIn.has(p.id) && (out.get(p.id) || []).length);
    const chains = sources.flatMap((s) => reachOf(s.id).filter((id) => !(out.get(id) || []).length).map((end) => ({ from: end, to: s.id, len: reachOf(s.id).length })));
    chains.sort((a, b) => b.len - a.len);
    for (const c of chains) if (loopHints.length < 2 && !loopHints.some((h) => h.from === c.from || h.to === c.to)) loopHints.push({ from: c.from, to: c.to });
  }

  // ---- contested knowledge, evidence, measures, directions ----
  const fog = valid.filter((c) => c.status === 'fog');
  const parked = valid.filter((c) => c.status === 'parked');
  const onMap = accepted.length + fog.length;
  const external = [...accepted, ...fog].filter((c) => c.hasExternal).length;
  const measured = pois.filter((p) => (p.measure || '').trim()).map((p) => p.id);
  const notMeasured = pois.filter((p) => !(p.measure || '').trim()).map((p) => p.id);
  const up = pois.filter((p) => p.desiredDirection === 'up').map((p) => p.id);
  const down = pois.filter((p) => p.desiredDirection === 'down').map((p) => p.id);
  const blindSpots = [...up, ...down].filter((id) => !inCount.get(id));

  return {
    complexity, stars, systemicity, quadrant: quadrantOf(complexity, systemicity), almostStars,
    loops, loopHints, leverage, fog, parked,
    evidence: { onMap, external, share: onMap ? external / onMap : 0 },
    measures: { measured, notMeasured }, directions: { up, down }, blindSpots,
  };
}
