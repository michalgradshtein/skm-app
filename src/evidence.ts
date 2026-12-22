// What a causeway is based on. Pure logic, used by the vote, the new-causeway form and editing the source later.
import type { Evidence } from './play';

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
export function externalAfterEdit(c: { status: string; hasExternal?: boolean; proposerEvidence?: Evidence; lastResult?: { external: number } }, next: Evidence): boolean {
  // parked: not on the map, so the next vote decides (same rule as closing a vote)
  if (next.kind === 'external') return c.status !== 'parked' || !!c.hasExternal;
  const fromVoters = (c.lastResult?.external || 0) > 0 || c.proposerEvidence?.kind !== 'external';
  return !!c.hasExternal && fromVoters;
}
