// Sample data for the feedback screens: three teams that presented, invented names. Call after seed.js.
window.__seedFeedback = function () {
  const db = JSON.parse(localStorage.getItem('skm-mockdb')); const D = db.docs, C = 'courses/test-course', now = Date.now(), ts = (ms) => ({ __ts: ms });
  const P = { v1: ['דנה לוי', 'g2'], v2: ['עומר כהן', 'g2'], v3: ['יעל רז', 'g2'], v4: ['גיל שחר', 'g2'], w1: ['נועם פלד', 'g3'], w2: ['שירה גל', 'g3'], w3: ['אורי דן', 'g3'], w4: ['מאיה טל', 'g3'] };
  for (const [id, [name, groupId]] of Object.entries(P)) { D[`${C}/members/${id}`] = { name, email: `${id}@test.example`, groupId, privacyAckAt: ts(now), removed: false }; D[`${C}/private/${id}`] = { idNumber: '123456782' }; }
  const G = (id, number, name, q) => { D[`${C}/groups/${id}`] = { number, name, memberCount: 4, isDemo: false, question: q, questionHistory: [], firstRoundDone: true, roster: Object.fromEntries(Object.entries(P).filter(([, p]) => p[1] === id).map(([k, p]) => [k, p[0]])) }; };
  G('g2', 2, 'גשרים', 'איך בינה מלאכותית משנה פגישות צוות?'); G('g3', 3, 'קו פתוח', 'מה קורה למשוב כשבינה מלאכותית מנסחת אותו?');
  const map = (g, pois, cw) => { pois.forEach(([id, name, dir, x, y]) => { D[`${C}/groups/${g}/pois/${id}`] = { name, explanation: `כמה ${name} יש בצוות`, tags: [], measure: 'שאלון קצר', desiredDirection: dir, ownerUid: 'v1', ownerName: 'דנה לוי', zonePoiId: 'z' + id, x, y, createdAt: ts(now) }; });
    cw.forEach(([id, from, to, sign, status]) => { D[`${C}/groups/${g}/causeways/${id}`] = { from, to, sign, why: 'כי ראינו את זה בעבודה', proposerUid: 'v2', proposerName: 'עומר כהן', proposerEvidence: { kind: 'personal' }, status, round: 1, tally: { yes: 3, no: 0, undecided: 0, personal: 3, external: 0, voters: 3 }, hasExternal: id === 'k2' }; }); };
  map('g2', [['q1', 'אורך הפגישות', 'down', 0, 0], ['q2', 'הקשבה', 'up', 230, 110], ['q3', 'שימוש בסיכום אוטומטי', null, 0, 210], ['q4', 'אמון', 'up', 430, 0], ['q5', 'זמן לשיחה חופשית', 'up', 230, -110]], [['k1', 'q1', 'q2', '-', 'accepted'], ['k2', 'q2', 'q4', '+', 'accepted'], ['k3', 'q3', 'q1', '-', 'accepted'], ['k4', 'q5', 'q4', '+', 'accepted'], ['k5', 'q1', 'q5', '-', 'accepted'], ['k6', 'q3', 'q2', '-', 'fog']]);
  map('g3', [['r1', 'דיוק המשוב', 'up', 0, 0], ['r2', 'ביטחון פסיכולוגי', 'up', 230, 60], ['r3', 'תדירות המשוב', 'up', 0, 160]], [['m1', 'r1', 'r2', '+', 'accepted'], ['m2', 'r3', 'r2', '+', 'accepted']]);
  Object.assign(D[C], { feedbackOpen: ['g3', 'g2'], feedbackOpened: ['g3', 'g2'], feedbackNow: { id: 'g2', at: now }, feedbackDeadline: ts(Date.parse('2027-01-20T09:00:00+02:00')) });
  const maps = { meet: 'no', ownPoi: 'הקשבה', theirPoi: 'ביטחון פסיכולוגי', meetWhy: 'כשמקשיבים לי, קל לי יותר להגיד מה אני חושבת.', addPoi: 'זמן להכנת המשוב', addMeasure: 'דקות לכל משוב', linkDir: 'out', linkPoi: 'דיוק המשוב', linkSign: '+', addWhy: 'כשיש זמן, לא מסתפקים בניסוח הראשון.' };
  D[`${C}/feedback/g3/ratings/v1`] = { scores: [5, 4, 4, 4, 5, 4, 4, 3, 4, 5, 5], note: 'הדוגמאות מהעבודה היו חזקות.', maps, raterName: 'דנה לוי', raterGroupId: 'g2', submittedAt: ts(now) };
  D[`${C}/feedback/g3/ratings/v2`] = { scores: [4, 4, 3, 4, 4, 4, 3, 3, 3, 4, 4], note: '', maps: { ...maps, meet: '', ownPoi: '', theirPoi: '', meetWhy: '', addPoi: 'כן', addMeasure: '', linkPoi: '', addWhy: '' }, raterName: 'עומר כהן', raterGroupId: 'g2', submittedAt: ts(now) };
  D[`${C}/feedback/g2/drafts/w1`] = { scores: [4, 5, null, null, null, null, null, null, null, null, null], note: '', maps: {}, updatedAt: ts(now) };
  localStorage.setItem('skm-mockdb', JSON.stringify(db));
  const U = JSON.parse(localStorage.getItem('skm-mockusers')); for (const [id, [n]] of Object.entries(P)) U[id] = { email: `${id}@test.example`, displayName: n }; localStorage.setItem('skm-mockusers', JSON.stringify(U));
};
