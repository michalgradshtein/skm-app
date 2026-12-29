// Logic tests (not shipped): vote rule, loop finder, gold star. Run: npm run test:logic
import { causewayEdit, externalAfterEdit, fixLink } from '../src/evidence.ts';
import { decide } from '../src/discussion.ts';
import { findLoops, starred, loopClosedBy } from '../src/graph.ts';
import { groupScore, rankOf } from '../src/score.ts';
import { analyzeMap, quadrantOf } from '../src/report.ts';
import { teamResult, givingGrade, givingPoints, readMaps, meetAnswered, addAnswered, deadlineText, partMeans, pointsFromMeans, validScores, ITEM_COUNT, FEEDBACK_PARTS } from '../src/feedback.ts';
import { sessionRecap, teamGoal, pickSurprise, SURPRISES, countHe } from '../src/game.ts';
let fail = 0;
const ok = (name: string, cond: boolean) => { console.log((cond ? 'PASS ' : 'FAIL ') + name); if (!cond) fail++; };
const T = (yes: number, no: number, undecided: number, voters: number) => ({ yes, no, undecided, personal: 0, external: 0, voters });
// vote rule
ok('3 voters 1/1/1 -> fog', decide(T(1,1,1,3)).outcome === 'fog');
ok('3 voters 2/1/0 -> accepted', decide(T(2,1,0,3)).outcome === 'accepted');
ok('3 voters 0/2/1 -> parked', decide(T(0,2,1,3)).outcome === 'parked');
ok('4 voters 2/2/0 -> fog', decide(T(2,2,0,4)).outcome === 'fog');
ok('4 voters 2 yes, 2 missing -> fog', decide(T(2,0,0,4)).outcome === 'fog');
ok('missing votes counted as undecided', decide(T(2,0,0,4)).final.undecided === 2);
ok('1 voter yes -> accepted', decide(T(1,0,0,1)).outcome === 'accepted');
ok('0 voters -> fog (no crash)', decide(T(0,0,0,0)).outcome === 'fog');
// loops
const N = ['a','b','c','d','e'].map(id => ({ id, name: id }));
const E = (id: string, from: string, to: string, sign: '+'|'-', status = 'accepted') => ({ id, from, to, sign, status });
let L = findLoops(N, [E('1','a','b','+'), E('2','b','c','+'), E('3','c','a','+')]);
ok('one 3-loop found', L.length === 1 && L[0].ids.length === 3);
ok('0 minus -> reinforcing', L[0]?.type === 'reinforcing');
L = findLoops(N, [E('1','a','b','-'), E('2','b','a','+')]);
ok('odd minus -> balancing', L.length === 1 && L[0].type === 'balancing');
L = findLoops(N, [E('1','a','b','-'), E('2','b','a','-')]);
ok('two minus -> reinforcing', L[0]?.type === 'reinforcing');
L = findLoops(N, [E('1','a','b','+'), E('2','b','c','+','fog'), E('3','c','a','+')]);
ok('fog causeway excluded', L.length === 0);
L = findLoops(N, [E('1','a','b','+'), E('2','b','c','+','parked'), E('3','c','a','+')]);
ok('parked causeway excluded', L.length === 0);
L = findLoops(N, [E('1','a','b','+'), E('2','b','c','+'), E('3','c','a','+'), E('4','c','d','+'), E('5','d','a','+')]);
ok('two loops sharing edges, no duplicates', L.length === 2);
const N9 = Array.from({length: 9}, (_, i) => ({ id: 'n'+i, name: 'n'+i }));
const ring = (k: number) => Array.from({length: k}, (_, i) => E('r'+i, 'n'+i, 'n'+((i+1)%k), '+'));
ok('8-POI loop found', findLoops(N9, ring(8)).length === 1);
ok('9-POI loop not found (max 8)', findLoops(N9, ring(9)).length === 0);
ok('loopClosedBy detects closing', loopClosedBy(N, [E('1','a','b','+'), E('2','b','c','-')], 'c', 'a', '+')?.type === 'balancing');
// star
const S = starred([E('1','a','c','+'), E('2','b','c','-'), E('3','d','e','+'), E('4','a','e','+','fog')]);
ok('star with 2 accepted in', S.has('c'));
ok('no star when one is fog', !S.has('e'));
// group score (PRD 5.14)
{
  const P = [{ id: 'a', name: 'a', measure: 'סקר' }, { id: 'b', name: 'b' }, { id: 'c', name: 'c', measure: ' ' }, { id: 'd', name: 'd' }];
  const sc = groupScore(P, [
    { ...E('1','a','b','+'), hasExternal: true }, E('2','b','c','+'), E('3','c','d','-'), E('4','d','a','-'),
    E('5','a','c','+','fog'), { ...E('6','b','d','+','parked'), hasExternal: true },
  ]);
  ok('score: 4 POIs, 1 measured (blank measure not counted)', sc.pois === 4 && sc.measured === 1);
  ok('score: 4 accepted, 1 external (parked external not counted)', sc.accepted === 4 && sc.external === 1);
  ok('score: 1 ribbon (loop of 4), no star (fog in-edge not counted)', sc.ribbons === 1 && sc.stars === 0);
  ok('score: total 4+1+4+1+0+10 = 20', sc.total === 20);
  const sc2 = groupScore(P, [E('1','a','c','+'), E('2','b','c','+'), E('3','c','a','+')]);
  ok('score: star 2 points, 3-loop is no ribbon', sc2.stars === 1 && sc2.ribbons === 0 && sc2.total === 4 + 1 + 3 + 2);
  ok('score: empty map = 0', groupScore([], []).total === 0);
  ok('rank with ties', rankOf(30, [40, 30, 30, 10]) === 2 && rankOf(10, [40, 30, 30, 10]) === 4);
}
// report (Release 2)
{
  ok('grid: 8 POIs, 0.50 -> Q2; 22, 0.05 -> Q3; 25, 0.4 -> Q4; 5, 0.1 -> Q1', quadrantOf(8, 0.5) === 2 && quadrantOf(22, 0.05) === 3 && quadrantOf(25, 0.4) === 4 && quadrantOf(5, 0.1) === 1);
  // the sample map of the app's test data: 5 POIs, two loops, a fog causeway
  const P = [{ id: 'p1', name: 'עומס', desiredDirection: 'down' as const }, { id: 'p2', name: 'כתיבה' }, { id: 'p3', name: 'אמון', desiredDirection: 'up' as const }, { id: 'p4', name: 'אותנטיות', desiredDirection: 'up' as const }, { id: 'p5', name: 'מהירות', measure: 'דקות' }];
  const C = [E('c1','p1','p2','+'), E('c2','p2','p4','-'), { ...E('c3','p4','p3','+'), hasExternal: true }, E('c4','p3','p1','-'), E('c5','p5','p3','+','fog'), E('c6','p2','p3','-')];
  const r = analyzeMap(P, C);
  ok('report: complexity 5, 1 star (p3), systemicity 0.2', r.complexity === 5 && r.stars === 1 && Math.abs(r.systemicity - 0.2) < 1e-9);
  ok('report: two loops, both reinforcing', r.loops.length === 2 && r.loops.every((l) => l.type === 'reinforcing'));
  ok('report: 4-loop spins both ways (all three directed POIs move together)', r.loops.find((l) => l.ids.length === 4)?.reading === 'both-ways');
  ok('report: almost-star: p1, p2, p4 have one accepted cause', ['p1','p2','p4'].every((id) => r.almostStars.includes(id)) && !r.almostStars.includes('p3'));
  ok('report: fog listed, evidence 1 of 6', r.fog.length === 1 && r.evidence.onMap === 6 && r.evidence.external === 1);
  ok('report: leverage reach: p1..p4 all reach 3 others in the loop', r.leverage.length === 3 && r.leverage.every((l) => l.reach === 3));
  ok('report: measured p5 only; no blind spots (all directed POIs have a cause)', r.measures.measured.join() === 'p5' && r.blindSpots.length === 0);
  // a trade-off loop: A up -> B up (wanted up) -> C (wanted up) goes down -> A up
  const T = analyzeMap([{ id: 'a', name: 'a' }, { id: 'b', name: 'b', desiredDirection: 'up' }, { id: 'c', name: 'c', desiredDirection: 'up' }], [E('1','a','b','+'), E('2','b','c','-'), E('3','c','a','-')]);
  ok('report: reinforcing loop with one POI improving and one suffering = trade-off', T.loops[0]?.reading === 'trade-off');
  // no loops: a hint to close the longest chain
  const H = analyzeMap([{ id: 'a', name: 'a' }, { id: 'b', name: 'b' }, { id: 'c', name: 'c' }, { id: 'd', name: 'd' }], [E('1','a','b','+'), E('2','b','c','+'), E('3','d','c','+')]);
  ok('report: no loops -> hint "does c feed back into a?"', H.loops.length === 0 && H.loopHints[0]?.from === 'c' && H.loopHints[0]?.to === 'a');
  ok('report: blind spot = wanted direction with no cause', analyzeMap([{ id: 'a', name: 'a', desiredDirection: 'up' }], []).blindSpots[0] === 'a');
}
// game elements
{
  const T0 = 1000, NOW = 5000;
  const P = [{ id: 'a', name: 'a', createdAt: T0 }, { id: 'b', name: 'b', createdAt: T0 }, { id: 'c', name: 'c', createdAt: NOW }, { id: 'd', name: 'd', createdAt: NOW }];
  const E = [
    { id: '1', from: 'a', to: 'b', sign: '+' as const, status: 'accepted', createdAt: T0, resultAt: T0 },
    { id: '2', from: 'c', to: 'b', sign: '+' as const, status: 'accepted', createdAt: NOW, resultAt: NOW },
    { id: '3', from: 'b', to: 'a', sign: '+' as const, status: 'accepted', createdAt: T0, resultAt: NOW, round: 2 },
    { id: '4', from: 'd', to: 'a', sign: '-' as const, status: 'fog', createdAt: NOW, resultAt: NOW },
  ];
  const r = sessionRecap(P, E, 3000);
  ok('recap: 2 new POIs, 2 proposed today, 2 accepted today', r.pois === 2 && r.proposed === 2 && r.accepted === 2);
  ok('recap: 1 FOG cleared (re-vote accepted today)', r.fogCleared === 1);
  ok('recap: 1 new star (b now has 2 accepted in)', r.stars === 1);
  ok('recap: 1 new loop (a-b-a closed today)', r.loops === 1);
  ok('recap: points = score now - score then', r.points > 0 && r.any);
  ok('recap: nothing new -> any false', !sessionRecap(P, E, 9999).any);
  ok('goal: under 8 POIs does not count', !teamGoal(4, 2).counting && !teamGoal(4, 2).reached);
  ok('goal: 10 POIs needs 5 stars', teamGoal(10, 4).needed === 5 && !teamGoal(10, 4).reached && teamGoal(10, 5).reached);
  ok('goal: 9 POIs needs 5 stars (ceil)', teamGoal(9, 5).reached && !teamGoal(9, 4).reached);
  ok('surprise: never repeats until the deck is used up', pickSurprise(SURPRISES.slice(1).map((s) => s.key)).key === SURPRISES[0].key);
  { const k = pickSurprise(SURPRISES.map((x) => x.key)).key; ok('surprise: starts over after all were used', SURPRISES.some((s) => s.key === k)); }
  ok('countHe: Hebrew number words', countHe(1, 'כוכב', 'כוכבים', false) === 'כוכב אחד' && countHe(2, 'נקודה', 'נקודות', true) === 'שתי נקודות' && countHe(12, 'x', 'קשרים', false) === '12 קשרים');
}
// peer feedback on the final presentations (Dec 2026)
{
  const all = (v: number) => Array.from({ length: ITEM_COUNT }, () => v);
  ok('feedback: 11 items, weights sum to 100', ITEM_COUNT === 11 && FEEDBACK_PARTS.reduce((s, p) => s + p.weight, 0) === 100);
  ok('feedback: all 5 = 100 points, all 1 = 20', pointsFromMeans(partMeans(all(5))) === 100 && Math.abs(pointsFromMeans(partMeans(all(1))) - 20) < 1e-9);
  ok('feedback: valid scores', validScores(all(3)) && !validScores([...all(3).slice(0, 10)]) && !validScores([...all(3).slice(0, 10), 6]) && !validScores([...all(3).slice(0, 10), 2.5]));
  const team: Record<string, string | null> = { a: 'g2', b: 'g3', c: 'g1', d: null };
  const of = (u: string) => team[u];
  const R = [{ uid: 'a', scores: all(5), raterGroupId: 'g2' }, { uid: 'b', scores: all(3), raterGroupId: 'g3' }, { uid: 'c', scores: all(1), raterGroupId: 'g1' }, { uid: 'd', scores: all(4), raterGroupId: null }];
  const r = teamResult('g1', R, all(4), of);
  ok('feedback: own team left out, no-team rater counted', r.count === 3 && r.excluded === 1);
  ok('feedback: peers mean 4 -> 80 points', Math.abs((r.peerPoints ?? 0) - 80) < 1e-9);
  ok('feedback: final = 0.2*80 + 0.8*80 = 80', Math.abs((r.final ?? 0) - 80) < 1e-9);
  const r2 = teamResult('g1', [{ uid: 'a', scores: all(5), raterGroupId: 'g2' }], all(3), of);
  ok('feedback: final = 0.2*100 + 0.8*60 = 68', Math.abs((r2.final ?? 0) - 68) < 1e-9);
  ok('feedback: no instructor score -> no final', teamResult('g1', R, null, of).final === null);
  ok('feedback: no peers -> instructor alone', teamResult('g1', [], all(3), of).final === 60);
  team.a = 'g1';
  ok('feedback: rater who moved into the team is left out', teamResult('g1', R, null, of).count === 2);
  // a part counts by its own weight: 5 on insights only (40), 1 elsewhere -> 40 + 0.2*60 = 52
  const mixed = [1, 1, 1, 1, 5, 5, 5, 1, 1, 1, 1];
  ok('feedback: part weights', Math.abs(pointsFromMeans(partMeans(mixed)) - 52) < 1e-9);
  const full = readMaps({ meet: 'yes', ownPoi: 'a', theirPoi: 'b', addPoi: 'x', addMeasure: 'סקר' }), none = readMaps({});
  ok('giving: ratings only = 40, one part of each map question = 100', givingPoints(none, true) === 40 && givingPoints(full, true) === 100);
  const A = (x: object) => addAnswered(readMaps(x)), M = (x: object) => meetAnswered(readMaps(x));
  ok('giving: a word alone does not count', !A({ addPoi: 'אמון' }) && !A({ addPoi: 'אמון', addWhy: 'כי כן' }) && !A({ addMeasure: 'סקר' }) && !M({ meet: 'yes' }) && !M({ ownPoi: 'a' }) && !M({ meetWhy: 'הסבר בלי שום נקודה' }));
  ok('giving: a POI with an explanation, or a measure, or a causeway counts', A({ addPoi: 'אמון', addWhy: 'בלי זה לא מדברים' }) && A({ addPoi: 'אמון', addMeasure: 'סקר' }) && A({ addPoi: 'אמון', linkPoi: 'הקשבה', linkSource: 'personal' }));
  ok('giving: a causeway alone counts, with two different ends', A({ addKind: 'link', linkFrom: 'a', linkPoi: 'b', linkSource: 'external' }) && !A({ addKind: 'link', linkFrom: 'a', linkPoi: 'b' }) && !A({ addKind: 'link', linkFrom: 'a', linkPoi: 'a', linkSource: 'personal' }) && !A({ addKind: 'link', linkPoi: 'b' }));
  ok('giving: maps meet by two POIs, or one with an explanation', M({ ownPoi: 'a', theirPoi: 'b' }) && M({ ownPoi: 'a', meetWhy: 'אפשר לחבר דרך אמון' }));
  ok('map answers fit the rules (up to 14 fields)', Object.keys(readMaps({})).length <= 14);
  ok('giving: marked as not counted', givingPoints(full, true, { meet: true }) === 70 && givingPoints(full, true, { add: true }) === 70);
  ok('giving: no team, second question counts 60', givingPoints(readMaps({ addPoi: 'x', addMeasure: 'y' }), false) === 100 && givingPoints(none, false) === 40);
  const opened = ['g1', 'g2', 'g3', 'g4', 'g5', 'g6', 'g7', 'g8', 'g9'];
  const pts = Object.fromEntries(opened.slice(1).map((g, i) => [g, i < 6 ? 100 : 40]));
  ok('giving: the example in the spec = 85, own team left out', givingGrade('g1', opened, pts).grade === 85 && givingGrade('g1', opened, pts).of === 8);
  ok('giving: a team with no feedback counts 0', givingGrade(null, ['g1', 'g2'], { g1: 100 }).grade === 50 && givingGrade('g1', ['g1'], {}).grade === null);
  ok('deadline in Israel time', deadlineText(null).includes('20 בינואר') && /9:00/.test(deadlineText(null)));
}
console.log(fail ? `\n${fail} FAILED` : '\nALL PASS');

// ---- editing the source of an existing causeway ----
{
  const per = { kind: 'personal' } as const; const ext = { kind: 'external', source: 'public', link: 'https://a.org' } as const;
  const is = (got: unknown, want: unknown, what: string) => { if (got !== want) { console.error('FAIL', what, got); process.exit(1); } };
  is(externalAfterEdit({ status: 'accepted', hasExternal: false, proposerEvidence: per }, ext), true, 'personal → external: thick');
  is(externalAfterEdit({ status: 'accepted', hasExternal: true, proposerEvidence: ext, lastResult: { external: 0 } }, per), false, 'external → personal: regular');
  is(externalAfterEdit({ status: 'accepted', hasExternal: true, proposerEvidence: ext, lastResult: { external: 1 } }, per), true, 'a voter brought external evidence: stays thick');
  is(externalAfterEdit({ status: 'parked', hasExternal: false, proposerEvidence: per }, ext), false, 'parked: the next vote decides');
  is(fixLink(' www.hbr.org/a?b=1 '), 'https://www.hbr.org/a?b=1', 'link without https');
  is(fixLink('https://hbr.org'), 'https://hbr.org', 'full link');
  is(fixLink('Edmondson, 1999'), 'Edmondson, 1999', 'a reference');
  const base = { from: 'a', to: 'b', sign: '+', status: 'accepted', hasExternal: true, proposerEvidence: per, lastResult: { external: 1 } };
  const F = { from: 'a', to: 'b', sign: '+' as const, why: 'x', evidence: per };
  const w = causewayEdit(base, F) as Record<string, unknown>;
  is('status' in w, false, 'why only: status stays'); is('lastResult' in w, false, 'why only: vote stays'); is(w.hasExternal, true, 'why only: thick stays');
  const g = causewayEdit(base, { ...F, sign: '-' }) as Record<string, unknown>;
  is(g.status, 'fog', 'new sign: fog'); is(g.lastResult, null, 'new sign: old vote gone'); is(g.hasExternal, false, 'new sign: old voters evidence gone');
  is((causewayEdit({ ...base, status: 'parked' }, { ...F, to: 'c' }) as Record<string, unknown>).status, 'parked', 'parked stays parked');
  console.log('causeway edit: ok');
}

