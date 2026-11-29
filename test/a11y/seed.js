// Test data: one course, group 1 with three students, a small map with a loop and a fog causeway.
window.__seed = function () {
  const ts = (ms) => ({ __ts: ms });
  const now = Date.now();
  const C = 'courses/test-course';
  const docs = {};
  docs[C] = { topic: 'השלכות הבינה המלאכותית על תקשורת בארגונים', expiresAt: ts(now + 864e8), groupPlay: 'open', playSessionId: 1, workOpen: true };
  docs[`${C}/groups/g1`] = { number: 1, name: 'המתווכים', memberCount: 3, isDemo: false, question: 'איך בינה מלאכותית משפיעה על האמון בצוות?', questionHistory: [], firstRoundDone: true };
  docs[`${C}/groups/g2`] = { number: 2, name: '', memberCount: 0, isDemo: false, question: '', questionHistory: [] };
  const people = { u1: 'נוי לוי', u2: 'איתי ברק', u3: 'הדס נחום', u4: 'רון דהן' };
  for (const [id, name] of Object.entries(people)) docs[`${C}/members/${id}`] = { name, email: `${id}@test.example`, groupId: id === 'u4' ? null : 'g1', privacyAckAt: ts(now), removed: false };
  for (const id of Object.keys(people)) docs[`${C}/private/${id}`] = { idNumber: '123456782' };
  docs[`${C}/groups/g1`].roster = { u1: 'נוי לוי', u2: 'איתי ברק', u3: 'הדס נחום' };
  docs[`${C}/groups/g1`].smallApproved = true;
  const pois = [['p1', 'עומס קוגניטיבי', 'down', 0, 0], ['p2', 'שימוש בבינה בכתיבה', null, 220, -90], ['p3', 'אמון בצוות', 'up', 220, 120], ['p4', 'תחושת אותנטיות', 'up', 440, 0], ['p5', 'מהירות התגובה', null, -220, 120]];
  for (const [id, name, dir, x, y] of pois) docs[`${C}/groups/g1/pois/${id}`] = { name, explanation: `הסבר על ${name}`, tags: ['תקשורת וקשרים'], measure: '', desiredDirection: dir, ownerUid: 'u1', ownerName: 'נוי לוי', zonePoiId: 'z_' + id, x, y, createdAt: ts(now) };
  const T = (o) => ({ yes: 0, no: 0, undecided: 0, personal: 0, external: 0, voters: 2, ...o });
  const cw = [['c1', 'p1', 'p2', '+', 'accepted'], ['c2', 'p2', 'p4', '-', 'accepted'], ['c3', 'p4', 'p3', '+', 'accepted'], ['c4', 'p3', 'p1', '-', 'accepted'], ['c5', 'p5', 'p3', '+', 'fog'], ['c6', 'p2', 'p3', '-', 'accepted']];
  for (const [id, from, to, sign, status] of cw) docs[`${C}/groups/g1/causeways/${id}`] = { from, to, sign, why: 'כי ראינו את זה בצוות', proposerUid: 'u2', proposerName: 'איתי ברק', proposerEvidence: { kind: 'personal' }, status, round: 1, tally: T({}), hasExternal: id === 'c3', zoneCausewayId: null };
  docs[`${C}/groups/g1/play/state`] = { sessionId: 1, order: ['u1', 'u2', 'u3'], currentUid: 'u1', phase: 'turn', actionDone: false, lastAction: null, causewayId: null, discussion: null, latestDiscussion: null, relayout: null };
  docs[`${C}/zones/u1/pois/z_new`] = { name: 'שחיקה', explanation: 'כמה עייפים בסוף שבוע', tags: ['רגשות'], measure: '', desiredDirection: 'down', mapPoiId: null, instructorNote: 'אולי כדאי לנסח בלי שיפוט?', noteAt: ts(now), noteSeenAt: null, createdAt: ts(now) };
  docs[`${C}/zones/u1/pois/z_p1`] = { name: 'עומס קוגניטיבי', explanation: '', tags: [], measure: '', desiredDirection: 'down', mapPoiId: 'p1', createdAt: ts(now - 1000) };
  docs[`${C}/zones/u1/causeways/zc1`] = { from: { kind: 'zone', id: 'z_new' }, to: { kind: 'map', id: 'p3' }, sign: '-', why: 'שחיקה פוגעת באמון', mapCausewayId: null, createdAt: ts(now) };
  const rt = { presence: { 'test-course': { u1: { online: true, groupId: 'g1', view: 'map', lastChanged: now }, u2: { online: true, groupId: 'g1', view: 'map', lastChanged: now }, u3: { online: true, groupId: 'g1', view: 'map', lastChanged: now } } } };
  localStorage.setItem('skm-mockdb', JSON.stringify({ docs, rt }));
  localStorage.setItem('skm-mockusers', JSON.stringify({
    u1: { email: 'u1@test.example', displayName: 'נוי לוי' }, u2: { email: 'u2@test.example', displayName: 'איתי ברק' },
    u3: { email: 'u3@test.example', displayName: 'הדס נחום' }, u4: { email: 'u4@test.example', displayName: 'רון דהן' },
    teacher: { email: 'michal.gradshtein@gmail.com', displayName: 'Michal Gradshtein' },
  }));
};
