// What a causeway is based on. Pure logic, used by the vote, the new-causeway form and editing the source later.
import type { Evidence } from './play';

export interface CausewayFields { from: string; to: string; sign: '+' | '-'; why: string; evidence: Evidence }

/** A web address typed without https:// would open inside our own site: complete it. Anything else (a reference) stays as typed. */
export function fixLink(link: string): string {
  const l = link.trim();
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+([/?#:]\S*)?$/i.test(l) ? `https://${l}` : l;
}

/** Keep only what was filled in: no empty link or note goes to the database. */
export function cleanEvidence(e: Evidence): Evidence {
  if (e.kind === 'personal') return { kind: 'personal' };
  const out: Evidence = { kind: 'external', source: e.source || 'public' };
  if (e.link?.trim()) out.link = fixLink(e.link);
  if (e.note?.trim()) out.note = e.note.trim();
  return out;
}

/** The thick line after the proposer changes the source. A voter's external evidence keeps the line thick. */
export function externalAfterEdit(c: { status: string; hasExternal?: boolean; proposerEvidence?: Evidence; lastResult?: { external: number } | null }, next: Evidence): boolean {
  // parked: not on the map, so the next vote decides (same rule as closing a vote)
  if (next.kind === 'external') return c.status !== 'parked' || !!c.hasExternal;
  const fromVoters = (c.lastResult?.external || 0) > 0 || c.proposerEvidence?.kind !== 'external';
  return !!c.hasExternal && fromVoters;
}

/** The claim itself: which POIs, and strengthens or weakens. This is what the group voted on. */
export function claimChanged(c: { from: string; to: string; sign: string }, f: { from: string; to: string; sign: string }): boolean {
  return c.from !== f.from || c.to !== f.to || c.sign !== f.sign;
}

/** What to save after an edit. The why and the source change at once.
 *  A new claim was never voted on: the old result goes, and the causeway waits for a new vote (FOG on the map, or still parked). */
export function causewayEdit(c: { from: string; to: string; sign: string; status: string; hasExternal?: boolean; proposerEvidence?: Evidence; lastResult?: { external: number } | null }, f: CausewayFields) {
  const base = { from: f.from, to: f.to, sign: f.sign, why: f.why, proposerEvidence: f.evidence };
  if (!claimChanged(c, f)) return { ...base, hasExternal: externalAfterEdit(c, f.evidence) };
  const status = c.status === 'parked' ? 'parked' as const : 'fog' as const;
  return { ...base, status, lastResult: null, hasExternal: status === 'fog' && f.evidence.kind === 'external' };
}
