import { useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, Link, useSearchParams } from 'react-router-dom';
import {
  arrayUnion, collection, doc, getDoc, increment, onSnapshot, runTransaction, serverTimestamp, updateDoc, writeBatch,
} from 'firebase/firestore';
import { db, INSTRUCTOR_NAME } from '../firebase';
import { sameName } from '../names';
import { coursePath, useSession } from '../session';
import { useMyPresence, usePresence } from '../presence';
import { EMPTY_TALLY, useGroupMap, type Evidence, type MapCauseway, type MapPoi, type PlayState } from '../play';
import { MapCanvas, type MapCanvasHandle } from '../MapCanvas';
import { findLoops, loopClosedBy, loopTypeHe, starred as starOf, type GEdge } from '../graph';
import { decide, OUTCOME_HE, Q, questionAfterResult } from '../discussion';
import { needsTidy, placeNewPoi, relayout, tidy } from '../layout';
import { Dialog, Mark, QuestionDialog, Sentence, sentenceText, SignBadge } from '../ui';
import { HelpCard, HelpLink, type HELP } from '../helpCards';
import { GROUP_SIZE, type Group, type Sign } from '../types';
import { groupTitle } from './Groups';
import { groupScore, POINTS } from '../score';
import { ScoreDialog } from '../ScoreParts';
import { closeRename, PoiEditDialog, RenameCard, type PoiWithRename } from '../poiEdit';
import { causewayEdit, claimChanged, cleanEvidence, type CausewayFields } from '../evidence';
import { countHe, GOAL, pickSurprise, sessionRecap, teamGoal, type Recap } from '../game';

type Panel =
  | { kind: 'turn' } | { kind: 'addPoi' } | { kind: 'addCause' } | { kind: 'revote' }
  | { kind: 'newCause'; preset?: { from?: string; to?: string; sign?: Sign; why?: string; zoneId?: string } }
  | { kind: 'poi'; id: string } | { kind: 'edge'; id: string };

const DIR_HE = { up: 'נרצה יותר', down: 'נרצה פחות', depends: 'תלוי במצב' } as const;
const SOURCE_HE = { public: 'מקור ציבורי', academic: 'מחקר אקדמי', ourData: 'נתונים שאספנו' } as const;
const evidenceHe = (e?: Evidence) => !e ? '' : e.kind === 'personal' ? 'ניסיון אישי' : `ראיה חיצונית${e.source ? ` (${SOURCE_HE[e.source]})` : ''}`;
const STATUS_HE: Record<string, string> = { accepted: 'במפה', fog: 'ערפל', parked: 'בהמתנה', listening: 'מוצע', voting: 'בהצבעה', returning: 'חוזר להצבעה' };

export function MapPage({ demo = false, groupIdProp }: { demo?: boolean; groupIdProp?: string }) {
  const s = useSession();
  const { user, member, course, isInstructor } = s;
  const groupId = groupIdProp || (demo ? course?.demoGroupId : s.group?.id);
  const [otherGroup, setOtherGroup] = useState<Group | null>(null);
  useEffect(() => {
    if (!groupId || groupId === s.group?.id) { setOtherGroup(null); return; }
    return onSnapshot(doc(db, coursePath, 'groups', groupId), (x) => setOtherGroup(x.exists() ? ({ id: x.id, ...(x.data() as Omit<Group, 'id'>) }) : null));
  }, [groupId, s.group?.id]);
  const group = groupId === s.group?.id ? s.group : otherGroup;
  const uid = user?.uid || '';
  const d = useGroupMap(groupId, uid);
  const connected = useMyPresence(uid, groupId, 'map');
  const presence = usePresence();
  const canvas = useRef<MapCanvasHandle>(null);

  const [panel, setPanel] = useState<Panel>({ kind: 'turn' });
  const [view, setView] = useState<'map' | 'list'>('map');
  const [full, setFull] = useState(false);
  const [legend, setLegend] = useState(false);
  const [help, setHelp] = useState<keyof typeof HELP | null>(null);
  const [selectedPoi, setSelectedPoi] = useState<string | null>(null);
  // the report can open the map focused on one POI: /map?poi=<id>
  const [params, setParams] = useSearchParams();
  const focusPoi = params.get('poi');
  const [loopShown, setLoopShown] = useState<number | null>(null);
  const [mapLoop, setMapLoop] = useState<number | null>(null);
  const [panelOpen, setPanelOpen] = useState(true);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmEndEmpty, setConfirmEndEmpty] = useState(false);
  const [editQ, setEditQ] = useState(false);
  const [editPoi, setEditPoi] = useState<string | null>(null);
  const [editNotice, setEditNotice] = useState('');
  const closing = useRef<Set<string>>(new Set());
  const [confirmClose, setConfirmClose] = useState(false);
  const [backOnline, setBackOnline] = useState(false);
  const wasOffline = useRef(false);

  const gPath = groupId ? `${coursePath}/groups/${groupId}` : '';
  const stateRef = groupId ? doc(db, gPath, 'play', 'state') : null;
  // a group under the minimum size plays only after the instructor approves it
  const tooSmall = !demo && !!group && (group.memberCount || 0) < GROUP_SIZE.min && !group.smallApproved;
  const playOpen = demo || (course?.groupPlay === 'open' && !tooSmall);
  const st = d.state;
  const sessionOk = !!st && !!course && (demo || st.sessionId === course.playSessionId);

  // ---------- presence ----------
  const onlineIds = useMemo(() => new Set(Object.entries(presence).filter(([, p]) => p.online && p.groupId === groupId && p.view === 'map').map(([id]) => id)), [presence, groupId]);
  const myName = isInstructor ? INSTRUCTOR_NAME : member?.name || user?.displayName || '';
  const nameOf = (id: string | null | undefined) => d.members.find((m) => m.id === id)?.name || group?.demoPlayers?.find((p) => p.uid === id)?.name || (id && st?.names?.[id]) || (id === uid ? myName : '');
  const order = sessionOk ? st!.order : [];
  const present = order.filter((id) => onlineIds.has(id));
  const isMyTurn = sessionOk && st!.currentUid === uid;
  const currentOnline = !!st?.currentUid && onlineIds.has(st.currentUid);

  useEffect(() => {
    if (!connected) wasOffline.current = true;
    else if (wasOffline.current) { wasOffline.current = false; setBackOnline(true); const t = setTimeout(() => setBackOnline(false), 4000); return () => clearTimeout(t); }
  }, [connected]);

  // ---------- join today's turn order ----------
  useEffect(() => {
    if (!stateRef || !course || !playOpen || !uid || (isInstructor && !demo) || !d.stateLoaded) return;
    // practice map: when the instructor invited players, only they take turns (everyone else watches)
    if (demo && !isInstructor && group?.demoPlayers?.length && !group.demoPlayers.some((p) => p.uid === uid)) return;
    runTransaction(db, async (tx) => {
      const snap = await tx.get(stateRef);
      const cur = snap.exists() ? (snap.data() as PlayState) : null;
      const sid = demo ? (cur?.sessionId ?? 0) : course.playSessionId;
      if (!cur || cur.sessionId !== sid) {
        const fresh: PlayState = { sessionId: sid, order: [uid], currentUid: uid, phase: 'turn', actionDone: false, lastAction: null, causewayId: null, discussion: null, latestDiscussion: cur?.latestDiscussion || null, relayout: null };
        tx.set(stateRef, demo ? { ...fresh, firstRoundDone: false, names: { [uid]: myName }, ...(isInstructor ? { host: uid } : {}) } : fresh);
      } else if (demo && isInstructor) {
        // the instructor plays first: at the head of the order, and takes the turn if nothing happened yet
        const order = [uid, ...cur.order.filter((id) => id !== uid)];
        const fresh = !cur.firstRoundDone && cur.phase === 'turn' && !cur.actionDone && d.pois.length === 0;
        if (cur.order[0] !== uid || cur.host !== uid || (fresh && cur.currentUid !== uid))
          tx.update(stateRef, { order, host: uid, [`names.${uid}`]: myName, ...(fresh ? { currentUid: uid } : {}) });
      } else if (demo) {
        // practice map: once the instructor invited players, anyone else drops out of the turn order
        const invited = group?.demoPlayers?.length ? new Set(group.demoPlayers.map((p) => p.uid)) : null;
        const kept = cur.order.filter((id) => !invited || invited.has(id) || id === cur.currentUid || id === cur.host);
        const order = kept.includes(uid) ? kept : [...kept, uid];
        if (order.length !== cur.order.length || !cur.names?.[uid]) tx.update(stateRef, { order, [`names.${uid}`]: myName });
      } else if (!cur.order.includes(uid)) {
        tx.update(stateRef, { order: [...cur.order, uid] });
      }
    }).catch(() => {});
  }, [stateRef?.path, course?.playSessionId, playOpen, uid, d.stateLoaded, group?.demoPlayers?.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- derived map ----------
  const gnodes = d.pois.map((p) => ({ id: p.id, name: p.name }));
  const gedges: GEdge[] = d.causeways.map((c) => ({ id: c.id, from: c.from, to: c.to, sign: c.sign, status: c.status }));
  const loops = useMemo(() => findLoops(gnodes, gedges), [d.pois, d.causeways]); // eslint-disable-line react-hooks/exhaustive-deps
  const stars = useMemo(() => starOf(gedges), [d.causeways]); // eslint-disable-line react-hooks/exhaustive-deps
  // ---------- group score and moments (PRD 5.14) ----------
  const scoreOn = !!course?.scoreOn;
  const score = useMemo(() => groupScore(d.pois, d.causeways), [d.pois, d.causeways]);
  const [showScore, setShowScore] = useState(false);
  const [moments, setMoments] = useState<{ kind: 'star' | 'ribbon'; name?: string; size?: number }[]>([]);
  const seenScore = useRef<{ stars: Set<string>; ribbons: Set<string> } | null>(null);
  const mountedAt = useRef(Date.now());
  useEffect(() => {
    const now = { stars: new Set(score.starIds), ribbons: new Set(score.ribbonKeys) };
    // the first seconds load the map as it is: nothing there is "just earned"
    if (!seenScore.current || Date.now() - mountedAt.current < 2500) { seenScore.current = now; return; }
    const got: { kind: 'star' | 'ribbon'; name?: string; size?: number }[] = [];
    for (const id of now.stars) if (!seenScore.current.stars.has(id)) got.push({ kind: 'star', name: d.pois.find((p) => p.id === id)?.name || '' });
    for (const k of now.ribbons) if (!seenScore.current.ribbons.has(k)) got.push({ kind: 'ribbon', size: score.ribbonSizes[k] });
    seenScore.current = now;
    if (got.length) setMoments(got);
  }, [score]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!moments.length) return; const t = setTimeout(() => setMoments([]), 12000); return () => clearTimeout(t); }, [moments]);
  // ---------- game: the team goal, the session recap, the surprise card ----------
  const goal = teamGoal(score.pois, score.stars);
  const [won, setWon] = useState(false);
  const wasReached = useRef<boolean | null>(null);
  useEffect(() => {
    if (wasReached.current === null || Date.now() - mountedAt.current < 2500) { wasReached.current = goal.reached; return; }
    if (goal.reached && !wasReached.current) setWon(true);
    wasReached.current = goal.reached;
  }, [goal.reached]);
  useEffect(() => { if (!won) return; const t = setTimeout(() => setWon(false), 15000); return () => clearTimeout(t); }, [won]);
  const recap = useMemo(() => {
    if (!course?.recapOn || !course.playOpenedAt || course.groupPlay === 'open' || demo) return null;
    return sessionRecap(
      d.pois.map((p) => ({ id: p.id, name: p.name, measure: p.measure, createdAt: p.createdAt?.toMillis() })),
      d.causeways.map((c) => ({ id: c.id, from: c.from, to: c.to, sign: c.sign, status: c.status, hasExternal: c.hasExternal, round: c.round, createdAt: c.createdAt?.toMillis(), resultAt: c.lastResult?.at })),
      course.playOpenedAt.toMillis());
  }, [course?.recapOn, course?.playOpenedAt, course?.groupPlay, demo, d.pois, d.causeways]);
  const poiName = (id: string) => d.pois.find((p) => p.id === id)?.name || '';
  const visibleEdges = d.causeways.filter((c) => c.status !== 'parked' && c.status !== 'returning');
  const proposal = st?.causewayId ? d.causeways.find((c) => c.id === st.causewayId) || null : null;
  // someone who joins during a vote becomes a voter too (the count only grows; a dropped voter counts as undecided)
  const liveVoters = proposal && st?.phase === 'voting' ? present.filter((id) => id !== proposal.proposerUid).length : 0;
  useEffect(() => {
    if (!proposal || st?.phase !== 'voting' || proposal.proposerUid !== uid) return;
    const cur = proposal.tally?.voters ?? 0;
    if (liveVoters > cur) updateDoc(doc(db, gPath, 'causeways', proposal.id), { 'tally.voters': liveVoters }).catch(() => {});
  }, [liveVoters, proposal?.tally?.voters, st?.phase]); // eslint-disable-line react-hooks/exhaustive-deps

  const inFocus = sessionOk && (st!.phase === 'listening' || st!.phase === 'voting') && proposal;
  const isProposer = !!proposal && proposal.proposerUid === uid;
  const firstRoundDone = demo ? !!st?.firstRoundDone : !!group?.firstRoundDone;
  const myOnMapIds = new Set(d.pois.filter((p) => p.ownerUid === uid).map((p) => p.zonePoiId));
  // practice map: a POI counts as placed only if it is on this map (the Individual Zone is never marked)
  // a POI whose name is already on the map can't be added again (it would be a second, identical point)
  const nameOnMap = (name: string) => d.pois.find((p) => sameName(p.name, name)) || null;
  const notPlaced = demo ? d.myPois.filter((p) => !myOnMapIds.has(p.id)) : d.myPois.filter((p) => !p.mapPoiId);
  const myReadyPois = notPlaced.filter((p) => !nameOnMap(p.name));
  const mySameAsMap = notPlaced.filter((p) => nameOnMap(p.name));
  const renames = (d.pois as PoiWithRename[]).filter((p) => !!p.rename);
  const pendingKey = renames.map((p) => p.id).join(',');
  const pendingIds = useMemo(() => new Set(pendingKey ? pendingKey.split(',') : []), [pendingKey]);
  // the proposer's client closes a name vote once every vote is in
  useEffect(() => {
    for (const p of renames) {
      const r = p.rename!;
      if (r.byUid !== uid || closing.current.has(p.id + r.at) || r.tally.yes + r.tally.no < r.voters) continue;
      closing.current.add(p.id + r.at);
      closeRename(p, gPath, uid, demo, d.pois).then((o) => o && setEditNotice(o === 'changed' ? `השם השתנה ל״${r.to}״.` : 'השם לא השתנה: אין רוב בעד.')).catch(() => closing.current.delete(p.id + r.at));
    }
  }, [renames.map((p) => `${p.id}:${p.rename!.tally.yes}:${p.rename!.tally.no}`).join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!editNotice) return; const t = setTimeout(() => setEditNotice(''), 5000); return () => clearTimeout(t); }, [editNotice]);
  const resolveEnd = (r: { kind: 'zone' | 'map'; id: string } | null) => {
    if (!r) return null;
    if (r.kind === 'map') return d.pois.some((p) => p.id === r.id) ? r.id : null;
    const zp = d.myPois.find((p) => p.id === r.id);
    const placed = demo ? d.pois.find((p) => p.zonePoiId === r.id && p.ownerUid === uid)?.id || null
      : zp?.mapPoiId && d.pois.some((p) => p.id === zp.mapPoiId) ? zp.mapPoiId : null;
    // the same name already on the map (placed by someone else) counts as the same point
    return placed || (zp ? nameOnMap(zp.name)?.id || null : null);
  };
  const drafts = demo ? d.myCauseways : d.myCauseways.filter((c) => !c.mapCausewayId);
  const readyDrafts = drafts.filter((c) => resolveEnd(c.from) && resolveEnd(c.to));
  const revotable = d.causeways.filter((c) => c.status === 'parked' || c.status === 'fog');
  const canAct = isMyTurn && st!.phase === 'turn' && !st!.actionDone && connected && playOpen;
  const canArrange = (isMyTurn || isInstructor) && sessionOk && st!.phase === 'turn' && playOpen;
  // anyone in the group may move a POI by hand, at any time while the map is open (shared with everyone)
  const canMove = (isInstructor || (sessionOk && playOpen && !!st?.order.includes(uid))) && connected;

  // focus the map on the proposal
  useEffect(() => {
    if (!focusPoi || !d.pois.some((p) => p.id === focusPoi)) return;
    setSelectedPoi(focusPoi); setPanel({ kind: 'poi', id: focusPoi }); setPanelOpen(true);
    setTimeout(() => canvas.current?.focusOn([focusPoi]), 200);
    setParams({}, { replace: true });
  }, [focusPoi, d.pois.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (inFocus && proposal) { setFull(false); canvas.current?.focusOn([proposal.from, proposal.to]); } }, [inFocus ? proposal?.id : null]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (st?.discussion) setFull(false); }, [st?.discussion?.key]);
  // the map is drawn anew when entering or leaving full screen: show all of it
  useEffect(() => { const t = setTimeout(() => canvas.current?.fit(), 120); return () => clearTimeout(t); }, [full]);
  useEffect(() => { if (!isMyTurn && (panel.kind === 'addPoi' || panel.kind === 'addCause' || panel.kind === 'newCause' || panel.kind === 'revote')) setPanel({ kind: 'turn' }); }, [isMyTurn]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (st?.relayout && st.relayout.byUid !== uid) { setNotice('המפה סודרה מחדש.'); setTimeout(() => canvas.current?.fit(), 1000); } }, [st?.relayout?.at]); // eslint-disable-line react-hooks/exhaustive-deps

  // proposer closes automatically when every voter has voted
  useEffect(() => {
    if (!proposal || !isProposer || st?.phase !== 'voting') return;
    const t = proposal.tally || EMPTY_TALLY;
    if (t.voters > 0 && t.yes + t.no + t.undecided >= t.voters) closeVote();
  }, [proposal?.tally?.yes, proposal?.tally?.no, proposal?.tally?.undecided, st?.phase]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!groupId) return <MapShell title=""><main className="page narrow"><p>מפת התרגול עוד לא נפתחה.</p></main></MapShell>;

  // ---------- actions ----------
  const guard = async (fn: () => Promise<void>) => { if (busy) return; setBusy(true); try { await fn(); } catch (e) { console.error(e); setNotice('הפעולה לא הצליחה. אפשר לנסות שוב.'); } finally { setBusy(false); } };

  const addPoi = (zid: string) => guard(async () => {
    const zp = d.myPois.find((p) => p.id === zid);
    if (!zp || !stateRef || nameOnMap(zp.name)) return;
    const linked = d.myCauseways.filter((c) => (c.from?.kind === 'zone' && c.from.id === zid) || (c.to?.kind === 'zone' && c.to.id === zid))
      .map((c) => (c.from?.id === zid ? resolveEnd(c.to) : resolveEnd(c.from))).filter(Boolean) as string[];
    const ref = doc(collection(db, gPath, 'pois'));
    const pos = await placeNewPoi(d.pois.map((p) => ({ id: p.id, name: p.name, x: p.x, y: p.y, tag: p.tags?.[0] })),
      d.causeways.map((c) => ({ id: c.id, from: c.from, to: c.to })), { id: ref.id, name: zp.name, tag: zp.tags?.[0] }, linked);
    const b = writeBatch(db);
    b.set(ref, { name: zp.name, explanation: zp.explanation, tags: zp.tags || [], measure: zp.measure || '', desiredDirection: zp.desiredDirection ?? null,
      ownerUid: uid, ownerName: myName, zonePoiId: zid, x: pos.x, y: pos.y, createdAt: serverTimestamp() });
    if (!demo) b.update(doc(db, coursePath, 'zones', uid, 'pois', zid), { mapPoiId: ref.id });
    b.update(stateRef, { actionDone: true, lastAction: { kind: 'poi', id: ref.id } });
    await b.commit();
    setPanel({ kind: 'turn' });
    setNotice(`״${zp.name}״ במפה עכשיו.`);
  });

  const addDirectPoi = (name: string, explanation: string) => guard(async () => {
    if (!stateRef || !name.trim() || nameOnMap(name)) return;
    const ref = doc(collection(db, gPath, 'pois'));
    const pos = await placeNewPoi(d.pois.map((p) => ({ id: p.id, name: p.name, x: p.x, y: p.y, tag: p.tags?.[0] })),
      d.causeways.map((c) => ({ id: c.id, from: c.from, to: c.to })), { id: ref.id, name: name.trim() }, []);
    const b = writeBatch(db);
    b.set(ref, { name: name.trim(), explanation: explanation.trim(), tags: [], measure: '', desiredDirection: null,
      ownerUid: uid, ownerName: myName, zonePoiId: null, x: pos.x, y: pos.y, createdAt: serverTimestamp() });
    b.update(stateRef, { actionDone: true, lastAction: { kind: 'poi', id: ref.id } });
    await b.commit();
    setPanel({ kind: 'turn' });
    setNotice(`״${name.trim()}״ במפה עכשיו.`);
  });

  const undoAction = () => guard(async () => {
    if (!st?.lastAction || !stateRef) return;
    const b = writeBatch(db);
    if (st.lastAction.kind === 'poi') {
      const mp = d.pois.find((p) => p.id === st.lastAction!.id);
      if (mp) { b.delete(doc(db, gPath, 'pois', mp.id)); if (!demo) b.update(doc(db, coursePath, 'zones', uid, 'pois', mp.zonePoiId), { mapPoiId: null }); }
    }
    b.update(stateRef, { actionDone: false, lastAction: null });
    await b.commit();
    setNotice('');
  });

  const propose = (f: { from: string; to: string; sign: Sign; why: string; evidence: Evidence; zoneId?: string }) => guard(async () => {
    if (!stateRef) return;
    const ref = doc(collection(db, gPath, 'causeways'));
    const b = writeBatch(db);
    b.set(ref, { from: f.from, to: f.to, sign: f.sign, why: f.why, proposerUid: uid, proposerName: myName, proposerEvidence: f.evidence,
      status: 'listening', round: 1, tally: EMPTY_TALLY, hasExternal: false, zoneCausewayId: f.zoneId || null, createdAt: serverTimestamp() });
    if (f.zoneId && !demo) b.update(doc(db, coursePath, 'zones', uid, 'causeways', f.zoneId), { mapCausewayId: ref.id });
    b.update(stateRef, { phase: 'listening', causewayId: ref.id, actionDone: true, lastAction: { kind: 'causeway', id: ref.id }, timerAt: Date.now() });
    await b.commit();
    setPanel({ kind: 'turn' });
  });

  const cancelProposal = () => guard(async () => {
    if (!proposal || !stateRef) return;
    const b = writeBatch(db);
    if (proposal.round > 1 || proposal.previousStatus) {
      b.update(doc(db, gPath, 'causeways', proposal.id), { status: proposal.previousStatus || 'fog', round: Math.max(1, proposal.round - 1), proposerUid: (proposal as MapCauseway & { originalProposerUid?: string }).originalProposerUid || proposal.proposerUid });
    } else {
      b.delete(doc(db, gPath, 'causeways', proposal.id));
      if (proposal.zoneCausewayId) b.update(doc(db, coursePath, 'zones', uid, 'causeways', proposal.zoneCausewayId), { mapCausewayId: null });
    }
    b.update(stateRef, { phase: 'turn', causewayId: null, actionDone: false, lastAction: null });
    await b.commit();
  });

  const openVote = () => guard(async () => {
    if (!proposal || !stateRef) return;
    const voters = present.filter((id) => id !== uid).length;
    const b = writeBatch(db);
    b.update(doc(db, gPath, 'causeways', proposal.id), { status: 'voting', tally: { ...EMPTY_TALLY, voters } });
    b.update(stateRef, { phase: 'voting' });
    await b.commit();
  });

  async function closeVote() {
    await guard(async () => {
      if (!proposal || !stateRef) return;
      const t0 = proposal.tally || EMPTY_TALLY;
      const t = { ...t0, voters: Math.max(t0.voters, t0.yes + t0.no + t0.undecided) };
      const { outcome, final } = decide(t);
      const others = gedges.filter((e) => e.id !== proposal.id);
      const closed = outcome === 'accepted' ? loopClosedBy(gnodes, others, proposal.from, proposal.to, proposal.sign) : null;
      const external = proposal.proposerEvidence?.kind === 'external' || final.external > 0;
      const q = questionAfterResult(outcome, final, closed?.type || null);
      const b = writeBatch(db);
      // secret ballot: delete every ballot of this round, only counts remain
      // (the practice map has no member list, so the turn order counts too)
      for (const id of new Set([...d.members.map((m) => m.id), ...(st?.order || [])])) b.delete(doc(db, gPath, 'causeways', proposal.id, 'votes', id));
      b.update(doc(db, gPath, 'causeways', proposal.id), {
        status: outcome, lastResult: { outcome, yes: final.yes, no: final.no, undecided: final.undecided, personal: final.personal, external: final.external, at: Date.now() },
        hasExternal: proposal.hasExternal || (outcome !== 'parked' && external),
      });
      b.update(stateRef, { phase: q ? 'discussion' : 'result', discussion: q, resultFor: proposal.id, ...(q ? { latestDiscussion: { text: q.text, at: Date.now() } } : {}) });
      await b.commit();
    });
  }

  const castVote = (decision: 'yes' | 'no' | 'undecided', evidence: Evidence) => guard(async () => {
    if (!proposal) return;
    const cRef = doc(db, gPath, 'causeways', proposal.id);
    const vRef = doc(db, gPath, 'causeways', proposal.id, 'votes', uid);
    await runTransaction(db, async (tx) => {
      const c = await tx.get(cRef);
      const v = await tx.get(vRef);
      if (c.data()?.status !== 'voting') throw new Error('closed');
      const prev = v.exists() && v.data().round === proposal.round ? (v.data() as { decision: string; evidence: Evidence }) : null;
      const upd: Record<string, unknown> = {};
      if (!prev) { upd[`tally.${decision}`] = increment(1); upd[`tally.${evidence.kind}`] = increment(1); }
      else {
        if (prev.decision !== decision) { upd[`tally.${prev.decision}`] = increment(-1); upd[`tally.${decision}`] = increment(1); }
        if (prev.evidence.kind !== evidence.kind) { upd[`tally.${prev.evidence.kind}`] = increment(-1); upd[`tally.${evidence.kind}`] = increment(1); }
      }
      tx.set(vRef, { decision, evidence, round: proposal.round });
      if (Object.keys(upd).length) tx.update(cRef, upd);
    });
  });

  /** The proposer edits an existing causeway. No turn. A new claim (POIs or sign) goes back for a vote; the rest changes at once. */
  const saveCauseway = async (cid: string, f: CausewayFields): Promise<boolean> => {
    try {
      const zoneId = await runTransaction(db, async (tx) => {
        const ref = doc(db, gPath, 'causeways', cid);
        const cur = (await tx.get(ref)).data() as MapCauseway | undefined;
        if (!cur || !canEditCauseway(cur, uid)) throw new Error('not editable now');
        tx.update(ref, causewayEdit(cur, f));
        return cur.zoneCausewayId || null;
      });
      // keep the student's own copy in the Individual Zone in step (it exists only for whoever proposed it first)
      if (zoneId && !demo && d.myCauseways.some((x) => x.id === zoneId))
        updateDoc(doc(db, coursePath, 'zones', uid, 'causeways', zoneId), { from: { kind: 'map', id: f.from }, to: { kind: 'map', id: f.to }, sign: f.sign, why: f.why }).catch(() => {});
      return true;
    } catch (e) { console.error(e); return false; }
  };

  const discussed = () => guard(async () => {
    if (!st || !stateRef) return;
    if (st.discussion?.then === 'listen' && proposal) {
      const b = writeBatch(db);
      b.update(doc(db, gPath, 'causeways', proposal.id), { status: 'listening', previousStatus: proposal.status === 'returning' ? (proposal.previousStatus || 'fog') : proposal.status, round: proposal.round + 1, originalProposerUid: proposal.proposerUid, proposerUid: st.currentUid, proposerName: nameOf(st.currentUid), tally: EMPTY_TALLY });
      b.update(stateRef, { phase: 'listening', discussion: null, timerAt: Date.now() });
      await b.commit();
    } else {
      await updateDoc(stateRef, { phase: 'result', discussion: null });
    }
  });

  const startRevote = (cid: string) => guard(async () => {
    if (!stateRef) return;
    const c = d.causeways.find((x) => x.id === cid);
    if (!c) return;
    const b = writeBatch(db);
    b.update(doc(db, gPath, 'causeways', cid), { status: 'returning', previousStatus: c.status });
    b.update(stateRef, { phase: 'discussion', causewayId: cid, actionDone: true, lastAction: { kind: 'revote', id: cid },
      discussion: { key: 'revote', text: Q.revote, then: 'listen' }, latestDiscussion: { text: Q.revote, at: Date.now() } });
    await b.commit();
    setPanel({ kind: 'turn' });
  });

  const nextTurn = (passing = false) => guard(async () => {
    if (!stateRef || !st) return;
    const ord = st.order;
    const i = Math.max(0, ord.indexOf(st.currentUid || ''));
    let next = st.currentUid; let wrapped = false;
    for (let k = 1; k <= ord.length; k++) {
      const j = (i + k) % ord.length;
      if (j <= i) wrapped = true;
      if (onlineIds.has(ord[j]) && (ord[j] !== st.currentUid || ord.length === 1)) { next = ord[j]; break; }
    }
    const b = writeBatch(db);
    b.update(stateRef, { currentUid: next, phase: 'turn', actionDone: false, lastAction: null, causewayId: null, discussion: null, resultFor: null });
    // end-of-turn tidy: if the map got messy, re-arrange it for everyone (POIs glide to their new places)
    const ln = d.pois.map((p) => ({ id: p.id, name: p.name, x: p.x, y: p.y, pinned: !!p.pinned }));
    const le = d.causeways.map((c) => ({ id: c.id, from: c.from, to: c.to }));
    if (needsTidy(ln, le)) {
      try {
        const pos = await tidy(ln, le);
        const moved = Object.entries(pos).filter(([id, xy]) => { const p0 = d.pois.find((p) => p.id === id); return p0 && Math.hypot(p0.x - xy.x, p0.y - xy.y) > 2; });
        moved.forEach(([id, xy]) => b.update(doc(db, gPath, 'pois', id), xy));
        if (moved.length) b.update(stateRef, { relayout: { byUid: 'auto', at: Date.now(), previous: {} } });
      } catch { /* the turn still passes */ }
    }
    if (wrapped && !firstRoundDone && !demo && group) b.update(doc(db, coursePath, 'groups', group.id), { firstRoundDone: true });
    if (wrapped && !firstRoundDone && demo) b.update(stateRef, { firstRoundDone: true });
    if (wrapped && course?.surpriseOn && st.surprise?.sessionId !== st.sessionId) {
      const card = pickSurprise(st.surprisesUsed || []);
      b.update(stateRef, { surprise: { ...card, sessionId: st.sessionId, done: false }, surprisesUsed: arrayUnion(card.key) });
    }
    await b.commit();
    setNotice(passing ? '' : '');
    setPanel({ kind: 'turn' });
  });

  const doRelayout = () => guard(async () => {
    if (!stateRef) return;
    const prev: Record<string, { x: number; y: number }> = {};
    d.pois.forEach((p) => { prev[p.id] = { x: p.x, y: p.y }; });
    const pos = await relayout(d.pois.map((p) => ({ id: p.id, name: p.name, x: p.x, y: p.y })), d.causeways.map((c) => ({ id: c.id, from: c.from, to: c.to })));
    const b = writeBatch(db);
    Object.entries(pos).forEach(([id, xy]) => b.update(doc(db, gPath, 'pois', id), { ...xy, pinned: false }));
    b.update(stateRef, { relayout: { byUid: uid, at: Date.now(), previous: prev } });
    await b.commit();
    setNotice('המפה סודרה מחדש.');
    setTimeout(() => canvas.current?.fit(), 1000);
  });
  const undoRelayout = () => guard(async () => {
    if (!st?.relayout || !stateRef) return;
    const b = writeBatch(db);
    Object.entries(st.relayout.previous).forEach(([id, xy]) => { if (d.pois.some((p) => p.id === id)) b.update(doc(db, gPath, 'pois', id), xy); });
    b.update(stateRef, { relayout: null });
    await b.commit();
    setNotice('');
  });

  const onDragEnd = (id: string, x: number, y: number) => { if (canMove) updateDoc(doc(db, gPath, 'pois', id), { x, y, pinned: true }).catch(() => {}); };

  // ---------- pieces ----------
  const selected = selectedPoi ? d.pois.find((p) => p.id === selectedPoi) : null;
  const loopsOf = (pid: string) => loops.filter((l) => l.ids.includes(pid));
  const poiLoop = loopShown !== null && selected ? loopsOf(selected.id)[loopShown] : null;
  const shownLoop = poiLoop || (mapLoop !== null ? loops[mapLoop] || null : null);
  const shownLoopNo = poiLoop ? (loopShown ?? 0) + 1 : (mapLoop ?? 0) + 1;

  const turnTitle = !sessionOk ? 'אין תור כרגע' : isMyTurn ? 'התור שלך' : `התור של ${nameOf(st!.currentUid)}`;
  const nextNames = (() => {
    if (!sessionOk) return [];
    const i = order.indexOf(st!.currentUid || '');
    const rest = [...order.slice(i + 1), ...order.slice(0, Math.max(0, i))].filter((id) => onlineIds.has(id));
    return rest.slice(0, 2).map(nameOf);
  })();

  const discussionCard = st?.discussion && sessionOk ? (
    <section role="dialog" aria-labelledby="q1" style={{ position: 'absolute', left: '50%', top: 14, transform: 'translateX(-50%)', width: 420, maxWidth: 'calc(100% - 28px)', zIndex: 20,
      background: 'var(--lilac)', border: '1.5px solid var(--purple-border)', borderRadius: 8, boxShadow: '0 8px 24px rgba(29,62,69,0.14)', padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
      <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--purple)' }}>שאלה לדיון · לכל הקבוצה</span>
      <strong id="q1" style={{ fontSize: 18, lineHeight: 1.4, fontWeight: 600, color: 'var(--purple)' }}>{st.discussion.text}</strong>
      <span style={{ fontSize: 14 }}>מדברים על זה בזום, ואז:</span>
      <button className="btn" style={{ alignSelf: 'flex-start' }} disabled={!connected || busy} onClick={discussed}>דיברנו על זה</button>
      <span className="muted small">לחיצה אחת מספיקה לכל הקבוצה.</span>
    </section>
  ) : null;

  const resultProposal = st?.resultFor ? d.causeways.find((c) => c.id === st.resultFor) : null;

  const panelBody = () => {
    if (!playOpen) return tooSmall && course?.groupPlay === 'open' ? <SmallPanel /> : <PausedPanel paused={course?.groupPlay === 'paused'} />;
    if (!connected) return <div className="card" style={{ gap: 6 }}><strong className="error">אין חיבור</strong><span className="small">הצבעה · לא בלי חיבור</span></div>;
    if (inFocus && proposal) {
      if (st!.phase === 'listening') return <ListenPanel c={proposal} isProposer={isProposer} poiName={poiName} proposerName={proposal.proposerName} onOpen={openVote} onCancel={cancelProposal} busy={busy} />;
      if (isProposer) return <WaitPanel c={proposal} poiName={poiName} onClose={() => setConfirmClose(true)} />;
      return <VotePanel c={proposal} poiName={poiName} onVote={castVote} busy={busy} onHelp={setHelp} uid={uid} gPath={gPath} />;
    }
    if (panel.kind === 'poi' && selected) {
      const outs = d.causeways.filter((c) => c.from === selected.id && c.status !== 'parked').length;
      const ins = d.causeways.filter((c) => c.to === selected.id && c.status !== 'parked').length;
      const ls = loopsOf(selected.id);
      return (
        <section className="card" style={{ gap: 6, fontSize: 13, boxShadow: '0 0 0 2px var(--ink)' }} aria-label="פרטי נקודת עניין">
          <strong style={{ fontSize: 16, color: 'var(--ink)' }}>{selected.name}</strong>
          {selected.explanation && <span dir="auto">{selected.explanation}</span>}
          {selected.desiredDirection && <span className="row" style={{ gap: 6 }}><DirSwatch dir={selected.desiredDirection} />כיוון רצוי: {DIR_HE[selected.desiredDirection]}</span>}
          <span>{selected.tags?.length ? `תגית: ${selected.tags.join(', ')} · ` : ''}של: {selected.ownerName}</span>
          <span>{outs} קשרים יוצאים · {ins} נכנסים</span>
          {stars.has(selected.id) && <span>כוכב: לפחות שני קשרים סיבתיים נכנסים.</span>}
          {(selected as PoiWithRename).rename && <span style={{ color: 'var(--purple)', fontWeight: 700 }}>שם חדש מוצע: ״<bdi>{(selected as PoiWithRename).rename!.to}</bdi>״ · מחכה להצבעה</span>}
          {selected.ownerUid === uid && playOpen && connected && !inFocus && <button className="btn quiet" style={{ alignSelf: 'flex-start' }} onClick={() => setEditPoi(selected.id)}>עריכה</button>}
          {ls.length > 0 && <>
            <span>חלק מ־{ls.length} לולאות <button className="link-btn" onClick={() => setHelp('loop')} aria-label="מה זו לולאה?">?</button></span>
            {ls.map((l, i) => (
              <button key={i} className="btn quiet" style={{ justifyContent: 'flex-start', ...(loopShown === i ? { borderColor: 'var(--loop)', borderWidth: 2 } : {}) }}
                aria-pressed={loopShown === i} onClick={() => setLoopShown(loopShown === i ? null : i)}>
                לולאה {i + 1} · {loopTypeHe(l.type)} · {l.ids.length} נקודות
              </button>
            ))}
          </>}
          {canAct && firstRoundDone && <div className="row">
            <button className="btn quiet" onClick={() => setPanel({ kind: 'newCause', preset: { from: selected.id } })}>קשר סיבתי יוצא</button>
            <button className="btn quiet" onClick={() => setPanel({ kind: 'newCause', preset: { to: selected.id } })}>קשר סיבתי נכנס</button>
          </div>}
          <button className="link-btn" style={{ alignSelf: 'flex-start' }} onClick={() => { setSelectedPoi(null); setLoopShown(null); setPanel({ kind: 'turn' }); }}>סגירה</button>
        </section>
      );
    }
    if (panel.kind === 'edge') {
      const c = d.causeways.find((x) => x.id === panel.id);
      if (c) return <EdgeDetails key={c.id} c={c} canEdit={canEditCauseway(c, uid)} onSave={(f) => saveCauseway(c.id, f)} pois={d.pois} existing={d.causeways} poiName={poiName} onClose={() => setPanel({ kind: 'turn' })} onHelp={setHelp} />;
    }
    if (panel.kind === 'addPoi' && canAct) return (
      <section className="card" style={{ gap: 8, fontSize: 13 }}>
        {/* practice map: everyone writes a new POI straight on the map (the Individual Zone may be locked); zone POIs still show if there are any */}
        {!demo && <strong>נקודות העניין שלי ({myReadyPois.length})</strong>}
        {demo && myReadyPois.length > 0 && <strong>מהאזור האישי ({myReadyPois.length})</strong>}
        {myReadyPois.length === 0 && mySameAsMap.length === 0 && !demo && <span>כל נקודות העניין שלך כבר במפה. אפשר לכתוב חדשה.</span>}
        {myReadyPois.map((p) => (
          <div key={p.id} className="row between" style={{ gap: 6 }}>
            <span style={{ fontWeight: 600, color: 'var(--ink)' }}>{p.name}</span>
            <button className="btn quiet" disabled={busy} onClick={() => addPoi(p.id)}>הוספה למפה</button>
          </div>
        ))}
        {mySameAsMap.map((p) => (
          <div key={p.id} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span style={{ fontWeight: 600, color: 'var(--ink)' }}>{p.name}</span>
            <span className="muted small">כבר במפה. אפשר לחבר אליה קשרים סיבתיים.</span>
          </div>
        ))}
        {demo ? <QuickPoi busy={busy} onAdd={addDirectPoi} taken={(n) => !!nameOnMap(n)} /> : <Link className="btn quiet" to="/me/poi/new?from=map">+ נקודת עניין חדשה</Link>}
        <button className="link-btn" style={{ alignSelf: 'flex-start' }} onClick={() => setPanel({ kind: 'turn' })}>חזרה</button>
      </section>
    );
    if (panel.kind === 'addCause' && canAct) return (
      <section className="card" style={{ gap: 8, fontSize: 13 }}>
        <strong>הקשרים הסיבתיים שלי</strong>
        {drafts.map((c) => {
          const from = resolveEnd(c.from); const to = resolveEnd(c.to);
          const missing = !from ? c.from : !to ? c.to : null;
          const missingZone = missing?.kind === 'zone' ? d.myPois.find((p) => p.id === missing.id) : null;
          const fn = from ? poiName(from) : (c.from?.kind === 'zone' ? d.myPois.find((p) => p.id === c.from!.id)?.name : '') || '';
          const tn = to ? poiName(to) : (c.to?.kind === 'zone' ? d.myPois.find((p) => p.id === c.to!.id)?.name : '') || '';
          return (
            <div key={c.id} style={{ display: 'flex', flexDirection: 'column', gap: 4, borderTop: '1px solid var(--divider)', paddingTop: 6 }}>
              <span className="row" style={{ gap: 6, fontWeight: 600, color: 'var(--ink)' }}><SignBadge sign={c.sign} /><span><Sentence from={fn} to={tn} sign={c.sign} /></span></span>
              {from && to ? <>
                <span className="muted small">מוכן: שתי נקודות העניין במפה.</span>
                <button className="btn quiet" onClick={() => setPanel({ kind: 'newCause', preset: { from, to, sign: c.sign, why: c.why, zoneId: c.id } })}>הוספה למפה</button>
              </> : <>
                <span className="muted small">מחכה ל״{missingZone?.name || ''}״, שעוד לא במפה.</span>
                {missingZone && !myOnMapIds.has(missingZone.id) && <button className="btn quiet" disabled={busy} onClick={() => addPoi(missingZone.id)}>קודם: הוספת ״{missingZone.name}״ למפה</button>}
              </>}
            </div>
          );
        })}
        <button className="btn quiet" onClick={() => setPanel({ kind: 'newCause' })}>+ קשר סיבתי חדש</button>
        <button className="link-btn" style={{ alignSelf: 'flex-start' }} onClick={() => setPanel({ kind: 'turn' })}>חזרה</button>
      </section>
    );
    if (panel.kind === 'newCause' && canAct) return (
      <NewCausePanel pois={d.pois} preset={panel.preset} onCancel={() => setPanel({ kind: 'turn' })} onHelp={setHelp} busy={busy}
        existing={d.causeways} loopCheck={(f, t, sg) => loopClosedBy(gnodes, gedges, f, t, sg)} onSubmit={propose} />
    );
    if (panel.kind === 'revote' && canAct) return (
      <section className="card" style={{ gap: 8, fontSize: 13 }}>
        <strong>להצבעה חוזרת: בהמתנה ({revotable.filter((c) => c.status === 'parked').length}) · בערפל ({revotable.filter((c) => c.status === 'fog').length})</strong>
        {revotable.map((c) => (
          <div key={c.id} style={{ display: 'flex', flexDirection: 'column', gap: 4, borderTop: '1px solid var(--divider)', paddingTop: 6 }}>
            <span className="row" style={{ gap: 6 }}><SignBadge sign={c.sign} /><span><Sentence from={poiName(c.from)} to={poiName(c.to)} sign={c.sign} /></span></span>
            <span className="muted small">{STATUS_HE[c.status]}</span>
            <button className="btn quiet" disabled={busy} onClick={() => startRevote(c.id)}>הצבעה חוזרת</button>
          </div>
        ))}
        <button className="link-btn" style={{ alignSelf: 'flex-start' }} onClick={() => setPanel({ kind: 'turn' })}>חזרה</button>
      </section>
    );
    return null;
  };

  const turnCard = (
    <section aria-label="התור" style={{ border: isMyTurn ? '2px solid var(--action)' : '1.5px solid var(--ink)', borderRadius: 8,
      background: isMyTurn ? 'var(--mint)' : 'var(--sand)', padding: inFocus ? '6px 10px' : 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
      <span style={{ fontSize: inFocus ? 15 : 19, fontWeight: 700, color: 'var(--ink)' }}>{turnTitle}</span>
      {sessionOk && !currentOnline && !isMyTurn && st!.currentUid && <span className="error small">אין חיבור</span>}
      {!inFocus && sessionOk && nextNames.length > 0 && <span className="small" style={{ color: 'var(--text-2)' }}>התור הבא: {nextNames[0]}{nextNames[1] ? ` · ואז: ${nextNames[1]}` : ''}</span>}
      {!sessionOk && <span className="small">כשבניית המפה תיפתח, התור יתחיל ממי שנמצא.</span>}
      {isMyTurn && playOpen && st!.phase === 'turn' && !st!.actionDone && <>
        {!firstRoundDone && <span className="small">סבב ראשון: נקודת עניין אחת לכל מי שכאן.</span>}
        <TurnBtn active={panel.kind === 'addPoi'} onClick={() => setPanel({ kind: 'addPoi' })} disabled={!connected}>{demo ? '+ נקודת עניין' : `+ נקודת עניין · ${myReadyPois.length} מוכנות`}</TurnBtn>
        <TurnBtn active={panel.kind === 'addCause' || panel.kind === 'newCause'} onClick={() => setPanel({ kind: 'addCause' })} disabled={!firstRoundDone || !connected || d.pois.length < 2}>{firstRoundDone ? `+ קשר סיבתי · ${readyDrafts.length} מוכן` : '+ קשר סיבתי · אחרי הסבב הראשון'}</TurnBtn>
        <TurnBtn active={panel.kind === 'revote'} onClick={() => setPanel({ kind: 'revote' })} disabled={!firstRoundDone || revotable.length === 0 || !connected}>הצבעה חוזרת · {revotable.length} קשרים</TurnBtn>
        <TurnBtn onClick={() => setConfirmEndEmpty(true)} quiet>סיימתי</TurnBtn>
      </>}
      {isMyTurn && playOpen && (st!.phase === 'result' || (st!.phase === 'turn' && st!.actionDone)) && <>
        {notice && <span className="small" role="status" style={{ fontWeight: 700, color: 'var(--ink)' }}>{notice}</span>}
        <span className="small">בכל תור פעולה אחת.</span>
        <TurnBtn disabled>+ נקודת עניין · בתור הבא</TurnBtn>
        <TurnBtn disabled>+ קשר סיבתי · בתור הבא</TurnBtn>
        <button className="btn" onClick={() => nextTurn()} disabled={busy || !connected}>סיימתי</button>
        {st!.phase === 'turn' && st!.lastAction?.kind === 'poi' && <button className="link-btn" onClick={undoAction}>ביטול ההוספה</button>}
      </>}
      {isMyTurn && st!.phase === 'discussion' && <button className="btn" disabled style={{ fontWeight: 400 }}>סיימתי · אחרי השאלה לדיון</button>}
      {!isMyTurn && sessionOk && st!.phase === 'turn' && currentOnline && <span className="small">מחכים לפעולה של {nameOf(st!.currentUid)}.</span>}
      {!isMyTurn && sessionOk && !currentOnline && st!.currentUid && playOpen && <>
        <span className="small">החיבור של {nameOf(st!.currentUid)} נותק. אפשר לחכות שהחיבור יחזור, או להעביר את התור הלאה. בסבב הבא התור יגיע שוב ל{nameOf(st!.currentUid)}.</span>
        <button className="btn secondary" onClick={() => nextTurn(true)} disabled={busy}>העברת התור הלאה</button>
      </>}
      {!inFocus && <span className="small" style={{ color: 'var(--text-2)' }}>נמצאים עכשיו: {present.length || onlineIds.size}</span>}
    </section>
  );

  const resultCard = resultProposal?.lastResult && (st?.phase === 'result' || st?.phase === 'discussion') ? (
    <section className="card" style={{ gap: 4, fontSize: 13 }} role="status">
      <strong style={{ fontSize: 17, color: 'var(--ink)' }}>{OUTCOME_HE[resultProposal.lastResult.outcome].head}</strong>
      <span>{OUTCOME_HE[resultProposal.lastResult.outcome].line}</span>
      <span>השתכנעתי: {resultProposal.lastResult.yes} · לא השתכנעתי: {resultProposal.lastResult.no} · עוד לא הכרעתי: {resultProposal.lastResult.undecided}</span>
      <span>על מה זה מבוסס: ניסיון אישי: {resultProposal.lastResult.personal} · ראיה חיצונית: {resultProposal.lastResult.external}</span>
      <span className="muted small">רואים כמה, לא מי.</span>
    </section>
  ) : null;

  const statusLine = !connected ? <span className="status-line offline" role="alert"><span className="dot" />אין חיבור</span>
    : <span className="status-line"><span className="dot" />{d.synced ? 'נשמר' : 'שומרים…'}</span>;

  const toolbar = (
    <div className="row between" style={{ height: 40 }}>
      <div role="group" aria-label="מפה או רשימה" className="row" style={{ gap: 0, border: '1px solid var(--ink)', borderRadius: 4, overflow: 'hidden' }}>
        {(['map', 'list'] as const).map((v) => (
          <button key={v} aria-pressed={view === v} onClick={() => setView(v)} style={{ height: 34, padding: '0 14px', border: 0, cursor: 'pointer', fontWeight: view === v ? 700 : 400,
            background: view === v ? 'var(--action)' : 'var(--surface)', color: view === v ? '#fff' : 'var(--text)' }}>{v === 'map' ? 'מפה' : 'רשימה'}</button>
        ))}
      </div>
      <div role="group" aria-label="גודל ותצוגה" className="row" style={{ gap: 4 }}>
        <ToolBtn label="הגדלה" onClick={() => canvas.current?.zoomIn()}>+</ToolBtn>
        <ToolBtn label="הקטנה" onClick={() => canvas.current?.zoomOut()}>−</ToolBtn>
        <ToolBtn title="הצגת כל המפה במסך אחד" onClick={() => canvas.current?.fit()}>כל המפה</ToolBtn>
        <ToolBtn title={canArrange ? undefined : 'רק בתור שלך · לא בזמן הצבעה'} disabled={!canArrange || busy || d.pois.length < 2} onClick={doRelayout}>סידור המפה</ToolBtn>
        <ToolBtn onClick={() => setFull(true)}>מסך מלא</ToolBtn>
        <ToolBtn label="מקרא" onClick={() => setLegend(true)}>?</ToolBtn>
      </div>
    </div>
  );

  const mapArea = (
    <div style={{ position: 'relative', flex: 1, minHeight: 0, border: full ? 0 : '1px solid var(--divider)', borderRadius: full ? 0 : 8, background: 'var(--cream)', overflow: 'hidden' }}>
      {view === 'map' ? <>
        <MapCanvas ref={canvas} pois={d.pois.map((p) => ({ id: p.id, name: p.name, x: p.x, y: p.y, dir: p.desiredDirection }))}
          edges={visibleEdges.concat(proposal && (proposal.status === 'listening' || proposal.status === 'voting') && !visibleEdges.includes(proposal) ? [proposal] : [])
            .map((c) => ({ id: c.id, from: c.from, to: c.to, sign: c.sign, status: c.status, thick: c.hasExternal }))}
          starred={stars} selectedPoi={selectedPoi} loop={shownLoop ? { nodes: shownLoop.ids, edges: shownLoop.edgeIds } : null}
          proposedEdge={inFocus && proposal ? proposal.id : null} canDrag={canMove} faded={!connected} pending={pendingIds}
          onSelectPoi={(id) => { setSelectedPoi(id); setLoopShown(null); setMapLoop(null); setPanel(id ? { kind: 'poi', id } : { kind: 'turn' }); setPanelOpen(true); }}
          onSelectEdge={(id) => { setSelectedPoi(null); setPanel({ kind: 'edge', id }); setPanelOpen(true); }}
          onDragEnd={onDragEnd} />
        {/* keyboard and screen-reader mirror of the map (spec 9) */}
        <ul className="sr-only">
          {d.pois.map((p) => <li key={p.id}><button onClick={() => { setSelectedPoi(p.id); setPanel({ kind: 'poi', id: p.id }); }}>{p.name}{p.desiredDirection && p.desiredDirection !== 'depends' ? ` · ${DIR_HE[p.desiredDirection]}` : ''}</button></li>)}
          {visibleEdges.map((c) => <li key={c.id}><button onClick={() => setPanel({ kind: 'edge', id: c.id })}>{sentenceText(poiName(c.from), poiName(c.to), c.sign)} ראיות: {c.hasExternal ? 'ראיה חיצונית' : 'ניסיון אישי'}{c.status === 'fog' ? ', ערפל' : ''}</button></li>)}
        </ul>
        {d.pois.length === 0 && (
          <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: 24 }}>
            <div><h2>המפה עוד ריקה</h2><p className="muted">כאן תיבנה המפה של הקבוצה. כל נקודת עניין שתתווסף תופיע כאן, אצל כל הקבוצה.</p></div>
          </div>
        )}
        {shownLoop && (selected || mapLoop !== null) && (
          <div role="status" style={{ position: 'absolute', right: 10, top: 10, background: '#fff', border: '1.5px solid var(--loop)', borderRadius: 8, padding: '6px 10px', fontSize: 13, fontWeight: 600, color: 'var(--ink)', maxWidth: '70%' }}>
            לולאה {shownLoopNo} · {loopTypeHe(shownLoop.type)}: {shownLoop.ids.map(poiName).map((n, i) => <span key={i}><bdi>{n}</bdi>{i < shownLoop.ids.length - 1 ? ', ' : ''}</span>)} וחוזר ל<bdi>{poiName(shownLoop.ids[0])}</bdi>
          </div>
        )}
        {course?.timerOn && inFocus && proposal && st?.timerAt && <SandTimer startAt={st.timerAt} key={st.timerAt} />}
        {inFocus && proposal && st!.phase === 'listening' && !isProposer && (
          <div role="status" style={{ position: 'absolute', right: 10, top: 10, background: '#fff', borderRadius: 8, boxShadow: 'var(--shadow-float)', padding: '6px 12px', fontWeight: 700, color: 'var(--ink)' }}>
            מקשיבים · ההסבר של {proposal.proposerName} בזום
          </div>
        )}
      </> : <ListView pois={d.pois} causeways={d.causeways} poiName={poiName} onDetails={(id) => setPanel({ kind: 'edge', id })} />}
      {discussionCard}
      {course?.surpriseOn && st?.surprise && !st.surprise.done && st.surprise.sessionId === st.sessionId && sessionOk && (
        <section aria-labelledby="surprise-h" style={{ position: 'absolute', left: '50%', bottom: 14, transform: 'translateX(-50%)', width: 420, maxWidth: 'calc(100% - 28px)', zIndex: 19,
          background: '#fff', border: '2px solid var(--gold)', borderRadius: 8, boxShadow: '0 8px 24px rgba(29,62,69,0.14)', padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink)', display: 'flex', alignItems: 'center', gap: 6 }}>
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24"><path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3 6.1 20.6l1.3-6.6-4.9-4.6 6.6-.8z" fill="#CAA16C" stroke="#1D3E45" strokeWidth="1.4" strokeLinejoin="round" /></svg>
            קלף הפתעה · לכל הקבוצה</span>
          <strong id="surprise-h" style={{ fontSize: 18, lineHeight: 1.4, fontWeight: 600, color: 'var(--ink)' }}>{st.surprise.text}</strong>
          <span style={{ fontSize: 14 }}>מדברים על זה בזום, בלי לעצור את התורות. ואז:</span>
          <button className="btn secondary" style={{ alignSelf: 'flex-start' }} disabled={!connected} onClick={() => stateRef && updateDoc(stateRef, { 'surprise.done': true }).catch(() => {})}>דיברנו על זה</button>
        </section>
      )}
      {!connected && (
        <div role="alert" style={{ position: 'absolute', right: 10, top: 10, left: 10, background: '#fff', border: '2px solid var(--alert)', borderRadius: 8, padding: '10px 14px', display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', zIndex: 30 }}>
          <strong style={{ color: 'var(--alert)' }}>החיבור נותק. מנסים להתחבר שוב…</strong>
          <span style={{ flex: 1, fontSize: 14 }}>כל מה שנשמר לפני הניתוק נשאר במפה. כשהחיבור יחזור, המפה תתעדכן לבד.</span>
          <button className="btn quiet" onClick={() => window.location.reload()}>ניסיון נוסף</button>
        </div>
      )}
      {backOnline && <div role="status" style={{ position: 'absolute', bottom: 12, right: 12, background: '#fff', borderRadius: 8, boxShadow: 'var(--shadow-float)', padding: '6px 12px' }}>החיבור חזר. המפה מעודכנת.</div>}
      {st?.relayout && notice === 'המפה סודרה מחדש.' && (
        <div role="status" style={{ position: 'absolute', bottom: 12, left: 12, background: '#fff', borderRadius: 8, boxShadow: 'var(--shadow-float)', padding: '6px 12px', display: 'flex', gap: 10, alignItems: 'center' }}>
          המפה סודרה מחדש.
          {st.relayout.byUid === uid && <button className="link-btn" onClick={undoRelayout}>ביטול</button>}
          <button className="link-btn" onClick={() => setNotice('')} aria-label="סגירה">×</button>
        </div>
      )}
    </div>
  );

  // ---------- full screen ----------
  if (full) {
    return (
      <div style={{ position: 'fixed', inset: 0, display: 'flex', flexDirection: 'column', background: 'var(--paper)' }} onKeyDown={(e) => { if (e.key === 'Escape') setFull(false); }}>
        <div className="row between" style={{ height: 36, padding: '0 14px', borderBottom: '1px solid var(--divider)', fontSize: 14 }}>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}><strong style={{ color: 'var(--text-2)' }}>שאלת החקר:</strong> {group?.question}</span>
          <button className="btn quiet" autoFocus onClick={() => setFull(false)}>יציאה ממסך מלא</button>
        </div>
        <main style={{ position: 'relative', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          <h1 className="sr-only">{demo ? 'מפת תרגול' : 'המפה במסך מלא'}</h1>
          {mapArea}
          <div style={{ position: 'absolute', right: 14, top: 14, width: 230, boxShadow: 'var(--shadow-float)', borderRadius: 8 }}>{turnCard}</div>
          <div style={{ position: 'absolute', left: 14, top: 14 }} className="row">
            <ToolBtn label="הגדלה" onClick={() => canvas.current?.zoomIn()}>+</ToolBtn>
            <ToolBtn label="הקטנה" onClick={() => canvas.current?.zoomOut()}>−</ToolBtn>
            <ToolBtn label="מקרא" onClick={() => setLegend(true)}>?</ToolBtn>
          </div>
        </main>
        {legend && <Legend onClose={() => setLegend(false)} onHelp={(h) => { setLegend(false); setHelp(h); }} />}
      </div>
    );
  }

  return (
    <MapShell title={group?.question || ''} status={statusLine} demo={demo} onSkip={() => setView('list')} onEditQuestion={demo && isInstructor && group ? () => setEditQ(true) : undefined}>
      {editQ && group && <QuestionDialog groupId={group.id} current={group.question || ''} onClose={() => setEditQ(false)} />}
      {editPoi && d.pois.find((p) => p.id === editPoi) && <PoiEditDialog poi={d.pois.find((p) => p.id === editPoi) as PoiWithRename} gPath={gPath} demo={demo} uid={uid} myName={myName}
        linked={d.causeways.filter((c) => c.from === editPoi || c.to === editPoi).length} voterIds={present.filter((id) => id !== uid)} allPois={d.pois}
        onClose={() => setEditPoi(null)} onNotice={setEditNotice} />}
      <main style={{ flex: 1, minHeight: 0, display: 'flex' }}>
        <h1 className="sr-only">{demo ? 'מפת תרגול' : `המפה של ${group ? groupTitle(group) : 'הקבוצה'}`}</h1>
        <aside id="panel" style={{ flex: panelOpen ? '0 0 230px' : '0 0 44px', width: panelOpen ? 230 : 44, borderLeft: '1px solid var(--divider)', background: 'var(--surface)', padding: 10, display: 'flex', flexDirection: 'column', gap: 10, overflowY: 'auto' }}>
          <button className="btn quiet" aria-expanded={panelOpen} aria-controls="panel" style={{ alignSelf: 'flex-start', minHeight: 32 }} onClick={() => setPanelOpen(!panelOpen)}>{panelOpen ? 'צמצום ›' : '‹'}</button>
          {panelOpen && <>
            {playOpen && turnCard}
            {editNotice && <section className="card" role="status" style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink)' }}>{editNotice}</section>}
            {playOpen && renames.map((p) => <RenameCard key={p.id + p.rename!.at} poi={p} gPath={gPath} uid={uid} demo={demo} allPois={d.pois} connected={connected}
              onShow={() => { setSelectedPoi(p.id); setPanel({ kind: 'poi', id: p.id }); canvas.current?.focusOn([p.id]); }} />)}
            {recap && <RecapCard r={recap} showPoints={scoreOn} />}
            {scoreOn && !inFocus && panel.kind === 'turn' && (
              <section className="card row between" style={{ flexDirection: 'row', gap: 6, fontSize: 13, padding: '10px 12px', borderTop: '3px solid var(--gold)' }}>
                <span>ניקוד הקבוצה: <strong style={{ fontSize: 16, color: 'var(--ink)' }}>{score.total}</strong></span>
                <button className="link-btn" onClick={() => setShowScore(true)}>פירוט</button>
              </section>
            )}
            {course?.goalOn && !inFocus && panel.kind === 'turn' && <GoalCard g={goal} won={won} />}
            {scoreOn && moments.length > 0 && (
              <section className="card" role="status" style={{ gap: 4, fontSize: 13, boxShadow: '0 0 0 2px var(--gold)' }}>
                {moments.map((m, i) => m.kind === 'star'
                  ? <span key={i}><strong style={{ color: 'var(--ink)' }}>כוכב זהב</strong> ל״<bdi>{m.name}</bdi>״. עוד {POINTS.star} נקודות לקבוצה.</span>
                  : <span key={i}><strong style={{ color: 'var(--ink)' }}>סרט כחול</strong>: לולאה של {m.size} נקודות עניין. עוד {POINTS.ribbon} נקודות לקבוצה.</span>)}
              </section>
            )}
            {resultCard}
            {panelBody()}
            {!inFocus && panel.kind === 'turn' && loops.length > 0 && (
              <section className="card" style={{ gap: 6, fontSize: 13 }} aria-label="לולאות במפה">
                <strong>לולאות במפה ({loops.length}) <button className="link-btn" onClick={() => setHelp('loop')} aria-label="מה זו לולאה?">?</button></strong>
                {loops.map((l, i) => (
                  <button key={i} className="btn quiet" aria-label={`לולאה ${i + 1} · ${loopTypeHe(l.type)} · ${l.ids.length} נקודות`}
                    style={{ justifyContent: 'flex-start', textAlign: 'right', whiteSpace: 'nowrap', minHeight: 36, padding: '0 10px', borderInlineStart: '4px solid var(--loop)',
                      ...(mapLoop === i ? { background: 'rgba(44,93,133,.12)', borderColor: 'var(--loop)', borderInlineStartWidth: 4 } : {}) }}
                    aria-pressed={mapLoop === i} onClick={() => { setSelectedPoi(null); setLoopShown(null); setMapLoop(mapLoop === i ? null : i); }}>
                    <span aria-hidden="true" style={{ color: 'var(--loop)', fontWeight: 700 }}>↻</span> {i + 1} · {loopTypeHe(l.type)} · {l.ids.length} נקודות
                  </button>
                ))}
              </section>
            )}
            {!inFocus && panel.kind === 'turn' && revotable.length > 0 && (
              <section className="card" style={{ gap: 4, fontSize: 13 }}><strong>להצבעה חוזרת ({revotable.length})</strong>
                <span>בהמתנה: {revotable.filter((c) => c.status === 'parked').length} · בערפל: {revotable.filter((c) => c.status === 'fog').length}</span></section>
            )}
          </>}
        </aside>
        <section style={{ flex: 1, minWidth: 0, padding: '8px 12px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          {toolbar}
          {mapArea}
        </section>
      </main>
      {legend && <Legend onClose={() => setLegend(false)} onHelp={(h) => { setLegend(false); setHelp(h); }} />}
      {help && <HelpCard id={help} onClose={() => setHelp(null)} />}
      {confirmEndEmpty && (
        <Dialog title="לסיים את התור בלי להוסיף?" onClose={() => setConfirmEndEmpty(false)}>
          <div className="row"><button className="btn" onClick={() => { setConfirmEndEmpty(false); nextTurn(); }}>סיום התור</button><button className="btn quiet" onClick={() => setConfirmEndEmpty(false)}>חזרה</button></div>
        </Dialog>
      )}
      {confirmClose && (
        <Dialog title="לסגור עכשיו?" onClose={() => setConfirmClose(false)}>
          <p>קול שחסר ייספר כ״עוד לא הכרעתי״.</p>
          <div className="row"><button className="btn" onClick={() => { setConfirmClose(false); closeVote(); }}>סגירה</button><button className="btn quiet" onClick={() => setConfirmClose(false)}>חזרה</button></div>
        </Dialog>
      )}
      {showScore && <ScoreDialog score={score} groupId={groupId} demo={demo} onClose={() => setShowScore(false)} />}
      <div aria-live="polite" className="sr-only">{turnTitle}. {st?.phase === 'voting' ? 'נפתחה הצבעה.' : ''} {st?.discussion?.text || ''} {course?.surpriseOn && st?.surprise && !st.surprise.done && st.surprise.sessionId === st.sessionId ? `קלף הפתעה: ${st.surprise.text}` : ''} {won ? 'הקבוצה ניצחה! חצי מהנקודות במפה עם כוכב זהב.' : ''}</div>
    </MapShell>
  );
}

// ---------- small parts ----------
/** game: the team goal, the original ASK MATT win (depth 0.50) */
function GoalCard({ g, won }: { g: ReturnType<typeof teamGoal>; won: boolean }) {
  const left = Math.max(0, g.needed - g.stars);
  return (
    <section className="card" aria-labelledby="goal-h" style={{ gap: 6, fontSize: 13, padding: '10px 12px', boxShadow: g.reached ? '0 0 0 2px var(--gold)' : undefined }}>
      <strong id="goal-h" style={{ color: 'var(--ink)' }}>{g.reached ? 'הקבוצה ניצחה!' : 'המטרה של הקבוצה'}</strong>
      <span>{g.reached ? 'חצי מהנקודות במפה, ויותר, עם כוכב זהב.' : 'חצי מהנקודות במפה עם כוכב זהב.'}</span>
      {g.counting ? <>
        <span aria-hidden="true" style={{ height: 8, borderRadius: 4, background: 'var(--cream)', boxShadow: 'inset 0 0 0 1px var(--divider)', overflow: 'hidden' }}>
          <span style={{ display: 'block', height: '100%', width: `${g.progress * 100}%`, background: 'var(--gold)' }} /></span>
        <span>{g.stars} מתוך {g.needed} כוכבים{!g.reached && left ? ` · עוד ${countHe(left, 'כוכב', 'כוכבים', false)}` : ''}</span>
      </> : <span className="muted small">המטרה נספרת מ־{GOAL.minPois} נקודות עניין במפה. עכשיו יש {g.pois}.</span>}
      {won && <span role="status" style={{ fontWeight: 700, color: 'var(--ink)' }}>כל הכבוד!</span>}
    </section>
  );
}

/** game: "מה עשינו היום", when group play is paused or closed */
function RecapCard({ r, showPoints }: { r: Recap; showPoints: boolean }) {
  const lines: string[] = [];
  if (r.pois) lines.push(r.pois === 1 ? 'נוספה למפה נקודת עניין אחת.' : `נוספו למפה ${countHe(r.pois, 'נקודת עניין', 'נקודות עניין', true)}.`);
  if (r.accepted) lines.push(r.accepted === 1 ? 'התקבל קשר סיבתי אחד.' : `התקבלו ${countHe(r.accepted, 'קשר סיבתי', 'קשרים סיבתיים', false)}.`);
  if (r.fogCleared) lines.push(r.fogCleared === 1 ? 'הערפל התפזר מעל קשר אחד.' : `הערפל התפזר מעל ${countHe(r.fogCleared, 'קשר', 'קשרים', false)}.`);
  if (r.stars) lines.push(r.stars === 1 ? 'נוסף כוכב זהב אחד.' : `נוספו ${countHe(r.stars, 'כוכב זהב', 'כוכבי זהב', false)}.`);
  if (r.loops) lines.push(r.loops === 1 ? 'נסגרה לולאה אחת.' : `נסגרו ${countHe(r.loops, 'לולאה', 'לולאות', true)}.`);
  if (showPoints && r.points) lines.push(`הקבוצה צברה ${r.points} נקודות.`);
  return (
    <section className="card" aria-labelledby="recap-h" style={{ gap: 6, fontSize: 14, borderTop: '3px solid var(--gold)' }}>
      <strong id="recap-h" style={{ color: 'var(--ink)', fontSize: 16 }}>מה עשינו היום</strong>
      {r.any ? <>
        <ul style={{ margin: 0, paddingInlineStart: 18, display: 'flex', flexDirection: 'column', gap: 2 }}>{lines.map((l) => <li key={l}>{l}</li>)}</ul>
        <span className="muted small">המפה שלכם התקדמה היום.</span>
      </> : <span className="muted">היום עוד לא נוסף דבר למפה.</span>}
    </section>
  );
}

/** A soft two-minute timer for a causeway proposal (original game: two minutes of conversation per piece). It never stops anyone. */
const TIMER_SECONDS = 120;
function SandTimer({ startAt }: { startAt: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const left = Math.max(0, Math.min(TIMER_SECONDS, TIMER_SECONDS - Math.floor((now - startAt) / 1000)));
  const done = left === 0;
  const mm = Math.floor(left / 60), ss = String(left % 60).padStart(2, '0');
  return (
    <div style={{ position: 'absolute', left: 10, top: 10, zIndex: 20, background: done ? 'var(--sand)' : '#fff', border: `1.5px solid ${done ? '#B88A2E' : 'var(--action)'}`, borderRadius: 8, boxShadow: 'var(--shadow-float)', padding: '6px 12px', display: 'flex', flexDirection: 'column', gap: 4, minWidth: 120, maxWidth: 230 }}>
      <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, color: done ? '#7A5200' : 'var(--ink)' }}>
        <svg aria-hidden="true" width="16" height="18" viewBox="0 0 16 18"><path d="M2 1h12M2 17h12M3 1c0 5 10 5 10 8s-10 3-10 8M13 1c0 5-10 5-10 8s10 3 10 8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
        <span className="sr-only">שעון חול: </span>{done ? 'שתי הדקות עברו' : <span dir="ltr">{mm}:{ss}</span>}
      </span>
      {done ? <span role="status" style={{ fontSize: 13, color: '#7A5200' }}>ממשיכים רק אם צריך.</span>
        : <span aria-hidden="true" style={{ height: 4, borderRadius: 2, background: 'var(--cream)', overflow: 'hidden' }}><span style={{ display: 'block', height: '100%', width: `${left / TIMER_SECONDS * 100}%`, background: 'var(--action)' }} /></span>}
    </div>
  );
}

function QuickPoi({ busy, onAdd, taken }: { busy: boolean; onAdd: (name: string, explanation: string) => void; taken: (name: string) => boolean }) {
  const [name, setName] = useState('');
  const [expl, setExpl] = useState('');
  const dup = !!name.trim() && taken(name);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, borderTop: '1px solid var(--divider)', paddingTop: 6 }}>
      <label className="field" style={{ fontSize: 13 }}>נקודת עניין חדשה<input dir="auto" value={name} maxLength={40} aria-invalid={dup} aria-describedby="quick-poi-err" onChange={(e) => setName(e.target.value)} /></label>
      {dup && <span className="error" id="quick-poi-err" role="alert">נקודת עניין בשם הזה כבר במפה.</span>}
      <label className="field" style={{ fontSize: 13 }}>הסבר קצר (לא חובה)<input dir="auto" value={expl} maxLength={200} onChange={(e) => setExpl(e.target.value)} /></label>
      <button className="btn quiet" disabled={busy || !name.trim() || dup} onClick={() => onAdd(name, expl)}>הוספה למפה</button>
    </div>
  );
}

function MapShell({ children, title, status, demo, onSkip, onEditQuestion }: { children: React.ReactNode; title: string; status?: React.ReactNode; demo?: boolean; onSkip?: () => void; onEditQuestion?: () => void }) {
  const { isInstructor, workOpen, course } = useSession();
  return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <header className="topbar slim">
        {onSkip && <button className="skip-link" onClick={() => { onSkip(); setTimeout(() => document.getElementById('list-view')?.focus(), 80); }}>מעבר לתצוגת רשימה</button>}
        <Link to="/" className="brand" style={{ fontSize: 16, whiteSpace: 'nowrap' }}><Mark />מיפוי ידע אסטרטגי</Link>
        <nav className="nav" aria-label="ניווט" style={{ fontSize: 14, whiteSpace: 'nowrap' }}>
          {isInstructor ? <NavLink to="/admin">ניהול</NavLink> : <>
            <NavLink to="/group">דף הקבוצה</NavLink>{workOpen && <NavLink to="/me">האזור האישי</NavLink>}<NavLink to="/map">המפה</NavLink>{course?.reportOn ? <NavLink to="/report">הדוח</NavLink> : <span aria-disabled="true">הדוח</span>}
            {(course?.feedbackOpened || []).length > 0 && <NavLink to="/feedback">משוב</NavLink>}
          </>}
        </nav>
        <span style={{ flex: 1, minWidth: 0, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {title && <><strong style={{ color: 'var(--text-2)' }}>שאלת החקר:</strong> {title}</>}
        </span>
        {onEditQuestion && <button className="btn quiet" style={{ minHeight: 32, padding: '0 10px', fontSize: 13 }} onClick={onEditQuestion}>{title ? 'עריכת השאלה' : 'כתיבת שאלת החקר'}</button>}
        {status}
      </header>
      {demo && <div style={{ background: 'var(--sand)', padding: '6px 16px', fontWeight: 700, color: 'var(--ink)', fontSize: 14 }}>מפת תרגול · כאן מתאמנים. שום דבר לא נשמר בקבוצה.</div>}
      {children}
    </div>
  );
}

function TurnBtn({ children, onClick, disabled, quiet, active }: { children: React.ReactNode; onClick?: () => void; disabled?: boolean; quiet?: boolean; active?: boolean }) {
  const on = active && !disabled;
  return (
    <button onClick={onClick} disabled={disabled} aria-pressed={active === undefined ? undefined : on} style={{ minHeight: 44, width: '100%', padding: '0 10px', borderRadius: 4, textAlign: 'right', cursor: disabled ? 'default' : 'pointer',
      border: disabled ? '1px solid var(--divider)' : '1.5px solid var(--action)', background: disabled ? 'var(--sand)' : on ? 'var(--action)' : 'var(--surface)', color: disabled ? 'var(--faded-text)' : on ? '#FFFFFF' : 'var(--action)',
      fontWeight: quiet ? 400 : 700, fontSize: 14 }}>{children}</button>
  );
}

function ToolBtn({ children, onClick, disabled, label, title }: { children: React.ReactNode; onClick?: () => void; disabled?: boolean; label?: string; title?: string }) {
  return <button className="btn quiet" style={{ minHeight: 36, minWidth: 36, padding: '0 9px', fontSize: 13 }} aria-label={label} title={title} disabled={disabled} onClick={onClick}>{children}</button>;
}

function DirSwatch({ dir }: { dir: 'up' | 'down' | 'depends' }) {
  if (dir === 'depends') return null;
  return <span aria-hidden="true" style={{ width: 12, height: 12, borderRadius: 4, background: dir === 'up' ? 'var(--plus-tint)' : 'var(--minus-tint)', boxShadow: `inset 0 0 0 1.5px ${dir === 'up' ? 'var(--plus)' : 'var(--minus)'}` }} />;
}

function SmallPanel() {
  return (
    <section className="card" style={{ gap: 6 }}>
      <strong style={{ color: 'var(--ink)' }}>המפה נפתחת כשיש בקבוצה לפחות {GROUP_SIZE.min}</strong>
      <span className="small">קבוצה קטנה יותר? בדף הקבוצה אפשר לבקש מהמנחה לאשר אותה.</span>
      <Link className="btn secondary" to="/group">לדף הקבוצה</Link>
    </section>
  );
}

function PausedPanel({ paused }: { paused: boolean }) {
  return (
    <section className="card" style={{ gap: 6 }}>
      <strong style={{ color: 'var(--ink)' }}>{paused ? 'בניית המפה מושהית כרגע' : 'בניית המפה עוד לא נפתחה היום'}</strong>
      <span className="small">המפה שמורה בדיוק איפה שעצרנו. אפשר לעבור עליה, אבל לא לשנות.</span>
      <Link className="btn secondary" to="/me">המשך באזור האישי</Link>
    </section>
  );
}

function ProposalBlock({ c, poiName, title }: { c: MapCauseway; poiName: (id: string) => string; title: string }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <span className="small" style={{ fontWeight: 700, color: 'var(--text-2)' }}>{title}</span>
      <span className="row" style={{ gap: 6, fontWeight: 700, color: 'var(--ink)' }}><SignBadge sign={c.sign} /><span><Sentence from={poiName(c.from)} to={poiName(c.to)} sign={c.sign} /></span></span>
      {c.why && <span className="small">למה: <bdi>{c.why}</bdi></span>}
      <span className="small">על מה זה מבוסס: {evidenceHe(c.proposerEvidence)}{c.proposerEvidence?.link ? <> · <a href={c.proposerEvidence.link} target="_blank" rel="noreferrer">קישור</a></> : ''}{c.proposerEvidence?.note ? ` · ${c.proposerEvidence.note}` : ''}</span>
    </div>
  );
}

function ListenPanel({ c, isProposer, poiName, proposerName, onOpen, onCancel, busy }: { c: MapCauseway; isProposer: boolean; poiName: (id: string) => string; proposerName: string; onOpen: () => void; onCancel: () => void; busy: boolean }) {
  return (
    <section className="card" style={{ gap: 8, fontSize: 13 }}>
      <ProposalBlock c={c} poiName={poiName} title={isProposer ? 'ההצעה שלך' : `ההצעה של ${proposerName}`} />
      {isProposer ? <>
        <span>תורך להסביר בזום: למה זה ככה? כשכל הקבוצה שמעה ושאלה, פותחים את ההצבעה.</span>
        <button className="btn" disabled={busy} onClick={onOpen}>פתיחת ההצבעה</button>
        <button className="link-btn" onClick={onCancel}>ביטול ההצעה</button>
      </> : <span>ההצבעה תיפתח אחרי ההסבר.</span>}
    </section>
  );
}

function WaitPanel({ c, poiName, onClose }: { c: MapCauseway; poiName: (id: string) => string; onClose: () => void }) {
  const t = c.tally || EMPTY_TALLY;
  const got = t.yes + t.no + t.undecided;
  return (
    <section className="card" style={{ gap: 8, fontSize: 13 }}>
      <ProposalBlock c={c} poiName={poiName} title="ההצעה שלך בהצבעה" />
      <strong role="status">קולות שהגיעו: {got} מתוך {t.voters}</strong>
      {got < t.voters && <span>חסרים עוד קולות. אפשר לבדוק בזום אם צריך עוד רגע.</span>}
      <button className="btn secondary" onClick={onClose}>סגירת ההצבעה</button>
    </section>
  );
}

function EvidencePicker({ value, onChange, idp, label }: { value: Evidence | null; onChange: (e: Evidence) => void; idp: string; label: string }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <label className="field" htmlFor={`${idp}-ev`} style={{ fontSize: 13 }}>
        <select id={`${idp}-ev`} aria-label={label} value={value ? (value.kind === 'personal' ? 'personal' : value.source || 'public') : ''}
          onChange={(e) => { const v = e.target.value; if (v === 'personal') onChange({ kind: 'personal' }); else if (v) onChange({ kind: 'external', source: v as Evidence['source'], link: value?.link, note: value?.note }); }}>
          <option value="">בחירה…</option>
          <option value="personal">ניסיון אישי</option>
          <optgroup label="ראיה חיצונית">
            <option value="public">מקור ציבורי</option><option value="academic">מחקר אקדמי</option><option value="ourData">נתונים שאספנו</option>
          </optgroup>
        </select>
      </label>
      {value?.kind === 'external' && <>
        <label className="field" style={{ fontSize: 13 }}>קישור (לא חובה)<input dir="ltr" value={value.link || ''} onChange={(e) => onChange({ ...value, link: e.target.value })} /></label>
        <label className="field" style={{ fontSize: 13 }}>או הערה קצרה<input value={value.note || ''} onChange={(e) => onChange({ ...value, note: e.target.value })} /></label>
      </>}
    </div>
  );
}

function VotePanel({ c, poiName, onVote, busy, onHelp, uid, gPath }: { c: MapCauseway; poiName: (id: string) => string; onVote: (d: 'yes' | 'no' | 'undecided', e: Evidence) => void; busy: boolean; onHelp: (h: keyof typeof HELP) => void; uid: string; gPath: string }) {
  const [ev, setEv] = useState<Evidence | null>(null);
  const [dec, setDec] = useState<'yes' | 'no' | 'undecided' | null>(null);
  const [sent, setSent] = useState(false);
  const [editing, setEditing] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    getDoc(doc(db, gPath, 'causeways', c.id, 'votes', uid)).then((s) => {
      if (s.exists() && s.data().round === c.round) { setSent(true); setDec(s.data().decision); setEv(s.data().evidence); }
    }).catch(() => {});
  }, [c.id, c.round]); // eslint-disable-line react-hooks/exhaustive-deps
  const t = c.tally || EMPTY_TALLY;
  const submit = () => {
    if (!dec) { setErr('חסרה ההחלטה שלך.'); return; }
    if (!ev) { setErr('חסר: על מה ההחלטה מבוססת.'); return; }
    if (ev.kind === 'external' && !ev.link?.trim() && !ev.note?.trim()) { setErr('לראיה חיצונית צריך קישור או הערה קצרה.'); return; }
    setErr(''); onVote(dec, cleanEvidence(ev)); setSent(true); setEditing(false);
  };
  return (
    <section className="card" style={{ gap: 8, fontSize: 13 }} aria-label="הצבעה">
      <strong style={{ fontSize: 16, color: 'var(--ink)' }}>הצבעה <button className="link-btn" onClick={() => onHelp('vote')} aria-label="איך מצביעים?">?</button></strong>
      <ProposalBlock c={c} poiName={poiName} title={`ההצעה של ${c.proposerName}`} />
      {sent && !editing ? <>
        <span role="status">ההצבעה שלך נשלחה. אפשר לשנות עד הקול האחרון.</span>
        <button className="btn quiet" onClick={() => setEditing(true)}>שינוי</button>
      </> : <>
        <span style={{ fontWeight: 700 }} id="vote-dec-label">1. ההחלטה שלי</span>
        <div role="radiogroup" aria-labelledby="vote-dec-label" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {([['yes', 'השתכנעתי'], ['no', 'לא השתכנעתי'], ['undecided', 'עוד לא הכרעתי']] as const).map(([k, l]) => (
            <label key={k} className="row" style={{ gap: 6, cursor: 'pointer' }}><input type="radio" name="decision" checked={dec === k} onChange={() => { setDec(k); setErr(''); }} />{l}</label>
          ))}
        </div>
        <span style={{ fontWeight: 700 }}>2. על מה ההחלטה שלי מבוססת? <button className="link-btn" onClick={() => onHelp('evidence')} aria-label="על מה זה מבוסס?">?</button></span>
        <EvidencePicker value={ev} onChange={(e) => { setEv(e); setErr(''); }} idp="vote" label="על מה ההחלטה שלי מבוססת?" />
        {/* pinned to the bottom of the side panel: always in view, even on a small window */}
        <div style={{ position: 'sticky', bottom: -10, background: '#FFFFFF', padding: '8px 0 10px', display: 'flex', flexDirection: 'column', gap: 6, boxShadow: '0 -6px 8px -6px rgba(29,62,69,.18)' }}>
          {err && <span className="error" role="alert">{err}</span>}
          <button className="btn" disabled={busy} onClick={submit}>שליחת ההצבעה</button>
          <span role="status">קולות שהגיעו: {t.yes + t.no + t.undecided} מתוך {t.voters}</span>
        </div>
      </>}
      {sent && !editing && <span role="status">קולות שהגיעו: {t.yes + t.no + t.undecided} מתוך {t.voters}</span>}
    </section>
  );
}

function NewCausePanel({ pois, preset, edit, failed, onCancel, onSubmit, onHelp, busy, existing, loopCheck }: {
  /** editing a causeway that already exists */
  edit?: MapCauseway; failed?: boolean;
  pois: MapPoi[]; preset?: { from?: string; to?: string; sign?: Sign; why?: string; zoneId?: string }; onCancel: () => void; busy: boolean;
  onSubmit: (f: { from: string; to: string; sign: Sign; why: string; evidence: Evidence; zoneId?: string }) => void; onHelp: (h: keyof typeof HELP) => void;
  existing: MapCauseway[]; loopCheck: (f: string, t: string, s: Sign) => { ids: string[]; type: 'reinforcing' | 'balancing' } | null;
}) {
  const [from, setFrom] = useState(edit?.from || preset?.from || '');
  const [to, setTo] = useState(edit?.to || preset?.to || '');
  const [sign, setSign] = useState<Sign>(edit?.sign || preset?.sign || '+');
  const [why, setWhy] = useState(edit?.why || preset?.why || '');
  const [ev, setEv] = useState<Evidence | null>(edit?.proposerEvidence || null);
  const [err, setErr] = useState('');
  const sorted = [...pois].sort((a, b) => a.name.localeCompare(b.name, 'he'));
  const name = (id: string) => pois.find((p) => p.id === id)?.name || '';
  const same = from && to ? existing.find((c) => c.from === from && c.to === to) : undefined;
  const dup = !!same;
  // a parked causeway isn't drawn on the map: say where it is
  const dupText = same?.status === 'parked' ? 'הקשר הזה כבר קיים, והוא בהמתנה. אפשר להחזיר אותו ב״הצבעה חוזרת״.' : 'הקשר הזה כבר במפה.';
  const revote = !!edit && !!from && !!to && claimChanged(edit, { from, to, sign });
  const loop = from && to && from !== to ? loopCheck(from, to, sign) : null;
  const submit = () => {
    if (!from || !to || from === to) { setErr('קשר סיבתי מחבר שתי נקודות עניין שונות.'); return; }
    if (dup) { setErr(dupText); return; }
    if (!ev) { setErr('חסר: על מה זה מבוסס.'); return; }
    if (ev.kind === 'external' && !ev.link?.trim() && !ev.note?.trim()) { setErr('לראיה חיצונית צריך קישור או הערה קצרה.'); return; }
    if (why.length > 140) { setErr('משפט אחד מספיק, עד 140 תווים.'); return; }
    setErr(''); onSubmit({ from, to, sign, why: why.trim(), evidence: cleanEvidence(ev), zoneId: preset?.zoneId });
  };
  return (
    <section className="card" style={{ gap: 8, fontSize: 13 }} aria-label={edit ? 'עריכת הקשר' : 'קשר סיבתי חדש'}>
      <strong style={{ fontSize: 15, color: 'var(--ink)' }}>{edit ? 'עריכת הקשר' : 'קשר סיבתי חדש'}</strong>
      <label className="field" style={{ fontSize: 13 }}>מה משפיע?
        <select value={from} onChange={(e) => { setFrom(e.target.value); setErr(''); }}><option value="">בחירה…</option>{sorted.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <div role="group" aria-label="איך?" className="row" style={{ gap: 6 }}>
        <span style={{ fontWeight: 600 }}>איך?</span>
        <button type="button" className="chip" aria-pressed={sign === '+'} onClick={() => setSign('+')}>מגביר</button>
        <button type="button" className="chip" aria-pressed={sign === '-'} onClick={() => setSign('-')}>מחליש</button>
      </div>
      <label className="field" style={{ fontSize: 13 }}>על מה?
        <select value={to} onChange={(e) => { setTo(e.target.value); setErr(''); }}><option value="">בחירה…</option>{sorted.filter((p) => p.id !== from).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      {from && to && <span aria-live="polite" className="row" style={{ gap: 6, fontWeight: 700, color: 'var(--ink)' }}><SignBadge sign={sign} /><span><Sentence from={name(from)} to={name(to)} sign={sign} /></span></span>}
      {dup && !err && <span className="error">{dupText}</span>}
      {revote && !dup && <span role="status" style={{ background: 'var(--sand)', borderRadius: 4, padding: '6px 8px' }}>זה כבר קשר אחר, אז הוא חוזר להצבעה של הקבוצה.{edit.status === 'parked' ? '' : ' עד אז הוא מסומן במפה כערפל.'}</span>}
      {loop && <span style={{ color: 'var(--loop)', fontWeight: 700 }}>הקשר הזה סוגר לולאה {loopTypeHe(loop.type)} של {loop.ids.length} נקודות עניין. אחרי ההוספה אפשר לראות אותה במפה.</span>}
      <label className="field" style={{ fontSize: 13 }}>למה? (משפט אחד)<textarea dir="auto" rows={2} value={why} onChange={(e) => setWhy(e.target.value)} /></label>
      <span style={{ fontWeight: 600 }}>על מה זה מבוסס? <button className="link-btn" onClick={() => onHelp('evidence')} aria-label="על מה זה מבוסס?">?</button></span>
      <EvidencePicker value={ev} onChange={(e) => { setEv(e); setErr(''); }} idp="new" label="על מה זה מבוסס?" />
      {failed && !err && <span className="error" role="alert">השמירה לא הצליחה. אפשר לנסות שוב.</span>}
      {err && <span className="error" role="alert">{err}</span>}
      <div className="row"><button className="btn" disabled={busy} onClick={submit}>{edit ? 'שמירה' : 'הוספה למפה'}</button><button className="link-btn" onClick={onCancel}>ביטול</button></div>
      {edit && <span className="muted small">העריכה לא לוקחת תור.</span>}
      <HelpLink id="causeway">מה זה קשר סיבתי טוב?</HelpLink>
    </section>
  );
}

/** Whoever proposed it (first, or in a re-vote) can edit it, as long as no vote on it is open. */
function canEditCauseway(c: MapCauseway, uid: string) {
  const first = (c as MapCauseway & { originalProposerUid?: string }).originalProposerUid;
  return !!uid && (c.proposerUid === uid || first === uid) && ['accepted', 'fog', 'parked'].includes(c.status);
}

function EdgeDetails({ c, canEdit, onSave, pois, existing, poiName, onClose, onHelp }: { c: MapCauseway; canEdit: boolean; onSave: (f: CausewayFields) => Promise<boolean>;
  pois: MapPoi[]; existing: MapCauseway[]; poiName: (id: string) => string; onClose: () => void; onHelp: (h: keyof typeof HELP) => void }) {
  const r = c.lastResult;
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [saved, setSaved] = useState('');
  if (editing && canEdit) return (
    <NewCausePanel edit={c} failed={failed} pois={pois} busy={saving} existing={existing.filter((x) => x.id !== c.id)} loopCheck={() => null} onHelp={onHelp} onCancel={() => setEditing(false)}
      onSubmit={async (f) => {
        const revote = claimChanged(c, f);
        setSaving(true); setFailed(false);
        const ok = await onSave(f);
        setSaving(false);
        if (ok) { setSaved(revote ? 'השינוי נשמר. הקשר מחכה להצבעה חוזרת.' : 'השינוי נשמר.'); setEditing(false); } else setFailed(true);
      }} />
  );
  return (
    <section className="card" style={{ gap: 6, fontSize: 13 }} aria-label="פרטי קשר סיבתי">
      <ProposalBlock c={c} poiName={poiName} title={`ההצעה של ${c.proposerName}`} />
      {saved && <strong role="status" style={{ color: 'var(--ink)' }}>{saved}</strong>}
      {canEdit ? <button className="btn quiet" style={{ alignSelf: 'flex-start' }} onClick={() => { setSaved(''); setFailed(false); setEditing(true); }}>עריכת הקשר</button>
        : <span className="muted small">מי שהציע את הקשר יכול לערוך אותו.</span>}
      <span>מצב: {STATUS_HE[c.status]} {c.status === 'fog' && <button className="link-btn" onClick={() => onHelp('fog')} aria-label="מה זה ערפל?">?</button>}{c.status === 'parked' && <button className="link-btn" onClick={() => onHelp('parked')} aria-label="מה זה קשרים בהמתנה?">?</button>}</span>
      {r && <span>השתכנעתי: {r.yes} · לא השתכנעתי: {r.no} · עוד לא הכרעתי: {r.undecided}<br />ניסיון אישי: {r.personal} · ראיה חיצונית: {r.external}</span>}
      <span>{c.hasExternal ? 'קו עבה: יש ראיה חיצונית.' : 'קו רגיל: ניסיון אישי.'}</span>
      <button className="link-btn" style={{ alignSelf: 'flex-start' }} onClick={onClose}>סגירה</button>
    </section>
  );
}

function Legend({ onClose, onHelp }: { onClose: () => void; onHelp: (h: keyof typeof HELP) => void }) {
  return (
    <Dialog title="מקרא" onClose={onClose}>
      <span><b style={{ color: 'var(--plus)' }}>קו ירוק</b> עם <b>+</b>: מגביר · <b style={{ color: 'var(--alert)' }}>קו אדום</b> עם <b>−</b>: מחליש</span>
      <span>קו רגיל: ניסיון אישי · קו עבה: יש ראיה חיצונית. הפרטים בלחיצה על הקשר.</span>
      <span>קו מקווקו עם <b>?</b>: ערפל, הקבוצה עוד לא הכריעה.</span>
      <span>כוכב: לפחות שני קשרים סיבתיים נכנסים.</span>
      <span className="row" style={{ gap: 6 }}><DirSwatch dir="up" /> נקודה ירוקה: נרצה יותר · <DirSwatch dir="down" /> נקודה אדומה: נרצה פחות</span>
      <span><b style={{ color: 'var(--purple)' }}>מסגרת סגולה מקווקוות</b>: הצעה לשם חדש מחכה להצבעה.</span>
      <span><b>לולאה מעצימה:</b> כל סיבוב מחזק את עצמו. <b>לולאה מאזנת:</b> הלולאה מרסנת את עצמה.</span>
      <span className="small">עוד הסברים:{' '}
        {(['fog', 'loop', 'parked', 'evidence', 'vote'] as const).map((h, i) => <span key={h}>{i > 0 && ' · '}<button className="link-btn" onClick={() => onHelp(h)}>{{ fog: 'מה זה ערפל?', loop: 'מה זו לולאה?', parked: 'מה זה קשרים בהמתנה?', evidence: 'על מה זה מבוסס?', vote: 'איך מצביעים?' }[h]}</button></span>)}
      </span>
      <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={onClose}>הבנתי</button>
    </Dialog>
  );
}

function ListView({ pois, causeways, poiName, onDetails }: { pois: MapPoi[]; causeways: MapCauseway[]; poiName: (id: string) => string; onDetails: (id: string) => void }) {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<string | null>(null);
  const shown = pois.filter((p) => !q || p.name.includes(q)).sort((a, b) => a.name.localeCompare(b.name, 'he'));
  const cws = causeways.filter((c) => !filter || c.from === filter || c.to === filter);
  const links = (id: string) => causeways.filter((c) => (c.from === id || c.to === id) && c.status !== 'parked').length;
  const th: React.CSSProperties = { textAlign: 'right', padding: '6px 8px', borderBottom: '1px solid var(--divider)', fontSize: 13, color: 'var(--text-2)' };
  const td: React.CSSProperties = { padding: '6px 8px', borderBottom: '1px solid var(--divider)', fontSize: 14 };
  return (
    <div id="list-view" tabIndex={-1} aria-label="תצוגת רשימה" style={{ position: 'absolute', inset: 0, overflow: 'auto', padding: 14, display: 'flex', flexDirection: 'column', gap: 14 }}>
      <label className="field" style={{ maxWidth: 320 }}>חיפוש<input placeholder="שם של נקודת עניין" value={q} onChange={(e) => setQ(e.target.value)} /></label>
      {q && shown.length === 0 && <p>לא נמצא ״{q}״. אולי בשם אחר?</p>}
      <h2>נקודות העניין ({pois.length})</h2>
      <table style={{ borderCollapse: 'collapse', background: '#fff' }}>
        <thead><tr><th style={th}>שם</th><th style={th}>תגית</th><th style={th}>כיוון רצוי</th><th style={th}>קשרים</th></tr></thead>
        <tbody>{shown.map((p) => (
          <tr key={p.id}><td style={td}><button className="link-btn" style={{ fontSize: 14 }} onClick={() => setFilter(p.id)}>{p.name}</button></td>
            <td style={td}>{p.tags?.join(', ')}</td><td style={td}>{p.desiredDirection ? DIR_HE[p.desiredDirection] : ''}</td><td style={td}>{links(p.id)}</td></tr>
        ))}</tbody>
      </table>
      <h2>קשרים סיבתיים ({causeways.length})</h2>
      {filter && <p className="row">מסונן: {poiName(filter)} · <button className="link-btn" onClick={() => setFilter(null)}>ניקוי הסינון</button></p>}
      <table style={{ borderCollapse: 'collapse', background: '#fff' }}>
        <thead><tr><th style={th}>הקשר</th><th style={th}>ראיות</th><th style={th}>מצב</th><th style={th}>פרטים</th></tr></thead>
        <tbody>{cws.map((c) => (
          <tr key={c.id}><td style={td}><Sentence from={poiName(c.from)} to={poiName(c.to)} sign={c.sign} /></td>
            <td style={td}>{c.hasExternal ? 'ראיה חיצונית' : 'ניסיון אישי'}</td><td style={td}>{STATUS_HE[c.status]}</td>
            <td style={td}><button className="link-btn" onClick={() => onDetails(c.id)}>פרטים</button></td></tr>
        ))}</tbody>
      </table>
    </div>
  );
}

