// Logic tests (not shipped): vote rule, loop finder, gold star. Run: npm run test:logic
import { decide } from '../src/discussion.ts';
import { findLoops, starred, loopClosedBy } from '../src/graph.ts';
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
console.log(fail ? `\n${fail} FAILED` : '\nALL PASS');
