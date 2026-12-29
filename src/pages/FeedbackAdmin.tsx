import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useLocation } from 'react-router-dom';
import { collection, doc, onSnapshot, serverTimestamp, setDoc, Timestamp, updateDoc, writeBatch } from 'firebase/firestore';
import { db, COURSE_ID, INSTRUCTOR_EMAIL } from '../firebase';
import { coursePath, useSession } from '../session';
import { sentenceText, TopBar } from '../ui';
import { groupTitle } from './Groups';
import { rosterNames } from './Feedback';
import type { Group, Member } from '../types';
import { FEEDBACK_PARTS, PEER_SHARE, SOURCE_HE, addAnswered, addLink, deadlineMs, deadlineText, feedbackClosed, givingGrade, givingPoints, meetAnswered, partMeans, presentDay, presentRank, PRESENTATIONS, presentTime, readMaps, round1, teamResult, validScores, type Rating, type TeamResult } from '../feedback';
import { AddText, MeetText } from '../FeedbackMaps';
import { clearDraft, emptyScores, FeedbackForm, firstMissing, readDraft, scrollToItem, writeDraft } from '../FeedbackForm';

interface Mine { scores: number[]; note: string }

/** groups, members, every team's ratings and the instructor's own scores, live */
function useFeedbackData() {
  const [groups, setGroups] = useState<Group[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [ratings, setRatings] = useState<Record<string, Rating[]>>({});
  const [mine, setMine] = useState<Record<string, Mine>>({});
  /** team -> students with an unsubmitted draft (who, not what) */
  const [drafts, setDrafts] = useState<Record<string, string[]>>({});
  useEffect(() => {
    const a = onSnapshot(collection(db, coursePath, 'groups'), (s) =>
      setGroups(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Group, 'id'>) })).filter((g) => !g.isDemo).sort((x, y) => x.number - y.number)));
    const b = onSnapshot(collection(db, coursePath, 'members'), (s) =>
      setMembers(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Member, 'id'>) })).filter((m) => !m.removed && (m.email || '').toLowerCase() !== INSTRUCTOR_EMAIL)));
    const c = onSnapshot(collection(db, coursePath, 'feedbackMine'), (s) =>
      setMine(Object.fromEntries(s.docs.map((d) => [d.id, { scores: d.data().scores, note: d.data().note || '' }]))));
    return () => { a(); b(); c(); };
  }, []);
  const ids = groups.map((g) => g.id).join(',');
  useEffect(() => {
    const subs = groups.map((g) => onSnapshot(collection(db, coursePath, 'feedback', g.id, 'ratings'), (s) =>
      setRatings((r) => ({ ...r, [g.id]: s.docs.map((d) => ({ uid: d.id, ...(d.data() as Omit<Rating, 'uid'>) })) }))))
      .concat(groups.map((g) => onSnapshot(collection(db, coursePath, 'feedback', g.id, 'drafts'), (s) => setDrafts((r) => ({ ...r, [g.id]: s.docs.map((d) => d.id) })))));
    return () => subs.forEach((u) => u());
  }, [ids]); // eslint-disable-line react-hooks/exhaustive-deps
  const teamOf = useMemo(() => { const m = new Map(members.map((x) => [x.id, x.groupId])); return (uid: string) => m.get(uid); }, [members]);
  const results = useMemo(() => Object.fromEntries(groups.map((g) => [g.id, teamResult(g.id, ratings[g.id] || [], mine[g.id]?.scores || null, teamOf)])) as Record<string, TeamResult>, [groups, ratings, mine, teamOf]);
  return { groups, members, ratings, drafts, mine, results, teamOf };
}

const teams = (groups: Group[]) => groups.filter((g) => !g.hidden && (g.memberCount || 0) > 0).sort((a, b) => presentRank(a.number) - presentRank(b.number));

function Status({ open }: { open: boolean }) {
  return <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '2px 12px', borderRadius: 999, fontSize: 13, fontWeight: 700,
    background: open ? 'var(--plus-tint)' : 'var(--cream)', color: open ? 'var(--plus)' : 'var(--text-2)', border: `1.5px solid ${open ? 'var(--plus)' : 'var(--divider)'}` }}>
    <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: '50%', background: open ? 'var(--plus)' : 'var(--faded-line)' }} />{open ? 'פתוח עכשיו' : 'סגור'}</span>;
}

function useToggle() {
  const { course } = useSession();
  const open = course?.feedbackOpen || [];
  const opened = course?.feedbackOpened || [];
  /** touched: someone already wrote about this team. A team opened by mistake leaves the grade when it is closed again. */
  const set = (gid: string, on: boolean, touched = true) => updateDoc(doc(db, coursePath), on
    ? { feedbackOpen: [...open.filter((x) => x !== gid), gid], feedbackOpened: opened.includes(gid) ? opened : [...opened, gid],
      feedbackNow: { id: gid, at: Date.now() }, feedbackDeadline: Timestamp.fromMillis(deadlineMs(course)) }
    : { feedbackOpen: open.filter((x) => x !== gid), ...(touched ? {} : { feedbackOpened: opened.filter((x) => x !== gid) }) });
  return { open, opened, set };
}

function download(name: string, rows: (string | number)[][]) {
  const csv = '\uFEFF' + rows.map((r) => r.map((c) => { const s = String(c ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(',')).join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** I · משוב עמיתים: opening per team, the grades and who gave feedback */
export function FeedbackAdmin() {
  const { groups, members, ratings, drafts, mine, results } = useFeedbackData();
  const { open, opened, set } = useToggle();
  const [copied, setCopied] = useState(false);
  const list = teams(groups);
  const hiddenIds = new Set(groups.filter((g) => g.hidden).map((g) => g.id));
  const students = members.filter((m) => !(m.groupId && hiddenIds.has(m.groupId))).sort((a, b) => a.name.localeCompare(b.name, 'he'));
  // the automatic grade for giving feedback, and each student's state per team
  const giving = (m: Member) => {
    const points: Record<string, number> = {};
    for (const g of opened) { const r = (ratings[g] || []).find((x) => x.uid === m.id); if (r && validScores(r.scores)) points[g] = givingPoints(readMaps(r.maps), !!m.groupId, { meet: r.voidMeet, add: r.voidAdd }); }
    const inDraft = opened.filter((g) => g !== m.groupId && points[g] === undefined && (drafts[g] || []).includes(m.id)).length;
    return { ...givingGrade(m.groupId, opened, points), inDraft };
  };
  const touched = (gid: string) => (ratings[gid] || []).length + (drafts[gid] || []).length > 0;
  const title = (gid: string | null) => { const g = groups.find((x) => x.id === gid); return g ? groupTitle(g) : ''; };
  const link = `${window.location.origin}/feedback`;

  const gradesCsv = () => download('ציוני-הצגה-להנהלה.csv', [
    ['צוות', 'חברי הצוות', 'מספר משובים', ...FEEDBACK_PARTS.map((p) => `עמיתים: ${p.title} (1 עד 5)`), 'עמיתים (מתוך 100)', ...FEEDBACK_PARTS.map((p) => `מיכל: ${p.title} (1 עד 5)`), 'מיכל (מתוך 100)', `ציון ההצגה (${PEER_SHARE * 100}% עמיתים)`],
    ...list.map((g) => { const r = results[g.id]; const m = mine[g.id]?.scores; const mm = m && validScores(m) ? partMeans(m) : null;
      return [groupTitle(g), rosterNames(g).join(', '), r.count, ...FEEDBACK_PARTS.map((_, i) => r.peerMeans ? round1(r.peerMeans[i]) : ''), round1(r.peerPoints), ...FEEDBACK_PARTS.map((_, i) => mm ? round1(mm[i]) : ''), round1(r.minePoints), round1(r.final)]; }),
  ]);
  const partCsv = () => download('ציון-מתן-משוב.csv', [
    ['שם', 'מייל', 'צוות', 'הוגש', 'מתוך', 'בטיוטה', 'ציון (מתוך 100)'],
    ...students.map((m) => { const p = giving(m); return [m.name, m.email, title(m.groupId) || 'בלי צוות', p.rated, p.of, p.inDraft, round1(p.grade)]; }),
  ]);
  const mapsCsv = () => download('חיבורים-בין-מפות.csv', [
    ['הצוות שהציג', 'מי כתב', 'הצוות של הכותב', 'המפות נפגשות?', 'נקודה במפה של הכותב', 'נקודה במפה של הצוות שהציג', 'הסבר', 'נקודה להוספה', 'למה', 'מדידה', 'עוד נקודה להוספה', 'למה', 'מדידה', 'הקשר', 'מקור הקשר'],
    ...list.flatMap((g) => (ratings[g.id] || []).map((r) => { const m = readMaps(r.maps); const [from, to] = addLink(m);
      return [groupTitle(g), r.raterName || '', title(r.raterGroupId || null) || 'בלי צוות', m.meet === 'yes' ? 'כן' : m.meet === 'no' ? 'עוד לא' : '', m.ownPoi, m.theirPoi, m.meetWhy, m.addPoi, m.addWhy, m.addMeasure, m.addPoi2, m.addWhy2, m.addMeasure2,
        from && to ? sentenceText(from, to, m.linkSign) : '', from && to && m.linkSource ? SOURCE_HE[m.linkSource] : '']; })),
  ]);
  const notesCsv = () => download('הערות-עמיתים.csv', [
    ['צוות', 'מי כתב', 'הצוות של הכותב', 'הערה'],
    ...list.flatMap((g) => (ratings[g.id] || []).filter((r) => r.note?.trim()).map((r) => [groupTitle(g), r.raterName || '', title(r.raterGroupId || null) || 'בלי צוות', r.note!.trim()])),
    ...list.filter((g) => mine[g.id]?.note?.trim()).map((g) => [groupTitle(g), 'מיכל', '', mine[g.id].note.trim()]),
  ]);

  return (
    <>
      <TopBar />
      <main className="page">
        <div className="row between"><h1>משוב עמיתים: הצגה להנהלה</h1><Link className="btn quiet" to="/admin">חזרה לניהול</Link></div>

        <section className="card">
          <h2>הקישור לסטודנטים</h2>
          <div className="row">
            <code dir="ltr" style={{ padding: '6px 10px', background: 'var(--cream)', borderRadius: 4 }}>{link}</code>
            <button className="btn quiet" onClick={async () => { await navigator.clipboard.writeText(link); setCopied(true); }}>{copied ? 'הועתק' : 'העתקה'}</button>
          </div>
          <p className="muted">כשצוות מתחיל להציג, פותחים לו משוב כאן, והוא מופיע ראשון אצל כולם. הוא נשאר פתוח עד תאריך ההגשה, ואין צורך לסגור. חברי הצוות עצמו לא יכולים לתת לו משוב.</p>
          <DeadlineEdit />
        </section>

        <section className="card" aria-labelledby="teams-h">
          <h2 id="teams-h">הצוותים</h2>
          {list.length === 0 && <p className="muted">עוד אין צוותים עם חברים.</p>}
          {list.map((g, k) => {
            const day = presentDay(g.number), time = presentTime(g.number);
            const isOpen = open.includes(g.id); const r = results[g.id];
            return (
              <Fragment key={g.id}>
              {(k === 0 || presentDay(list[k - 1].number) !== day) && <h3 style={{ margin: k ? '12px 0 0' : 0, fontSize: 17 }}>{PRESENTATIONS[day]?.title || 'עוד צוותים'}</h3>}
              <div className="fb-team" style={isOpen ? { boxShadow: '0 0 0 2px var(--plus)' } : undefined}>
                <div style={{ flex: 1, minWidth: 220 }}>
                  <h3 style={{ margin: 0 }}>{time && <span style={{ color: 'var(--action)' }}>{time} · </span>}{groupTitle(g)} <Status open={isOpen} /></h3>
                  <p className="muted small" style={{ margin: '2px 0 0' }}><bdi>{rosterNames(g).join(', ')}</bdi></p>
                  <p className="small" style={{ margin: '4px 0 0' }}>{r.count === 0 ? 'עוד אין משובים' : r.count === 1 ? 'הוגש משוב אחד' : `הוגשו ${r.count} משובים`}{(drafts[g.id] || []).length > 0 && ` · ${drafts[g.id].length} בטיוטה`} · {mine[g.id] ? <span style={{ color: 'var(--plus)', fontWeight: 700 }}>הציון שלך נשמר</span> : 'הציון שלך: עוד לא'}</p>
                </div>
                <div className="row">
                  {isOpen ? <button className="btn secondary" onClick={() => set(g.id, false, touched(g.id))}>סגירה</button>
                    : <button className="btn" onClick={() => set(g.id, true)}>{opened.includes(g.id) ? 'פתיחה מחדש' : 'פתיחת המשוב'}</button>}
                  {r.count ? <Link className="btn quiet" to={`/admin/feedback/${g.id}#peers`}>ציוני העמיתים</Link> : <button className="btn quiet" disabled>ציוני העמיתים</button>}
                  <Link className="btn quiet" to={`/admin/feedback/${g.id}`}>הציון שלי והפירוט</Link>
                </div>
              </div>
              </Fragment>
            );
          })}
        </section>

        <section className="card" aria-labelledby="grades-h">
          <div className="row between"><h2 id="grades-h">ציון ההצגה</h2><button className="btn quiet" onClick={gradesCsv}>הורדה לאקסל</button></div>
          <p className="muted">לכל חלק: הממוצע של השאלות שלו, מ־1 עד 5. הנקודות: הממוצע חלקי 5, כפול המשקל של החלק ({FEEDBACK_PARTS.map((p) => p.weight).join(', ')}). ציון ההצגה: {PEER_SHARE * 100}% ממוצע העמיתים ו־{100 - PEER_SHARE * 100}% הציון שלך. כל עוד אין משוב מעמיתים, מוצג הציון שלך בלבד.</p>
          <div style={{ overflowX: 'auto' }}>
            <table className="fb-table">
              <thead><tr><th>צוות</th><th>משובים</th><th>עמיתים</th><th>שלך</th><th>ציון ההצגה</th></tr></thead>
              <tbody>{list.map((g) => { const r = results[g.id]; return (
                <tr key={g.id}><td><Link to={`/admin/feedback/${g.id}`}>{groupTitle(g)}</Link></td><td>{r.count}</td><td>{round1(r.peerPoints) || '·'}</td><td>{round1(r.minePoints) || '·'}</td><td><strong>{round1(r.final) || '·'}</strong></td></tr>
              ); })}</tbody>
            </table>
          </div>
        </section>

        <section className="card" aria-labelledby="part-h">
          <div className="row between"><h2 id="part-h">הציון על מתן משוב</h2><div className="row"><button className="btn quiet" onClick={partCsv}>הורדה לאקסל</button><button className="btn quiet" onClick={mapsCsv}>התשובות על המפות</button><button className="btn quiet" onClick={notesCsv}>ההערות</button></div></div>
          <p className="muted">מחושב לבד: ממוצע על הצוותים שנפתחו עד עכשיו ({opened.length}), בלי הצוות של הסטודנט. צוות בלי משוב נספר כ־0, וטיוטה לא נספרת.{students.some((m) => !m.groupId) && ' סטודנטים בלי צוות מסומנים כאן.'}</p>
          <div style={{ overflowX: 'auto' }}>
            <table className="fb-table">
              <thead><tr><th>שם</th><th>צוות</th><th>הוגש</th><th>בטיוטה</th><th>ציון</th></tr></thead>
              <tbody>{students.map((m) => { const p = giving(m); return (
                <tr key={m.id}><td>{m.name}</td><td>{m.groupId ? title(m.groupId) : <span className="chip" style={{ background: 'var(--minus-tint)', borderColor: 'var(--minus)', fontSize: 12, minHeight: 0, padding: '1px 10px', cursor: 'default' }}>בלי צוות</span>}</td>
                  <td>{p.of ? `${p.rated} מתוך ${p.of}` : '·'}</td><td>{p.inDraft || '·'}</td><td><strong>{round1(p.grade) || '·'}</strong></td></tr>
              ); })}</tbody>
            </table>
          </div>
        </section>
      </main>
    </>
  );
}

function VoidButton({ on, onClick }: { on: boolean; onClick: () => void }) {
  return <button className="btn quiet" aria-pressed={on} onClick={onClick}>{on ? 'התשובה לא נספרת · ביטול' : 'לא לספור את התשובה'}</button>;
}

/** one deadline for all teams, in Israel time as the instructor's computer shows it */
function DeadlineEdit() {
  const { course } = useSession();
  const [edit, setEdit] = useState<string | null>(null);
  const local = (ms: number) => { const d = new Date(ms); return new Date(ms - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
  return (
    <div className="row" style={{ borderTop: '1px solid var(--divider)', paddingTop: 12 }}>
      <span>{feedbackClosed(course) ? 'ההגשה נסגרה ב' : 'מגישים עד '}<strong>{deadlineText(course)}</strong></span>
      {edit === null ? <button className="link-btn" onClick={() => setEdit(local(deadlineMs(course)))}>שינוי התאריך</button> : <>
        <input type="datetime-local" aria-label="תאריך ושעת ההגשה" value={edit} onChange={(e) => setEdit(e.target.value)} style={{ minHeight: 44, padding: '0 10px' }} />
        <button className="btn" disabled={!edit} onClick={async () => { await updateDoc(doc(db, coursePath), { feedbackDeadline: Timestamp.fromMillis(new Date(edit).getTime()) }); setEdit(null); }}>שמירה</button>
        <button className="btn quiet" onClick={() => setEdit(null)}>ביטול</button></>}
    </div>
  );
}

/** I · צוות אחד: פתיחה וסגירה, הציון שלי, וממוצע העמיתים עם ההערות */
export function FeedbackTeam() {
  const { gid = '' } = useParams();
  const { groups, ratings, drafts, mine, results, teamOf } = useFeedbackData();
  const { open, opened, set } = useToggle();
  const g = groups.find((x) => x.id === gid);
  const key = `skm-fb-mine-${COURSE_ID}-${gid}`;
  const [scores, setScores] = useState<(number | null)[]>(emptyScores);
  const [note, setNote] = useState('');
  const [dirty, setDirty] = useState(false);
  const [showMissing, setShowMissing] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  // the saved score, read once to fill the form (undefined = still loading)
  const [first, setFirst] = useState<Mine | null | undefined>(undefined);
  const init = useRef(false);

  useEffect(() => onSnapshot(doc(db, coursePath, 'feedbackMine', gid), (s) => {
    const d = s.data(); setFirst(d && validScores(d.scores) ? { scores: d.scores, note: d.note || '' } : null);
  }, () => setFirst(null)), [gid]);
  useEffect(() => {
    if (init.current || first === undefined) return;
    init.current = true;
    const d = readDraft(key);
    if (d) { setScores(d.s); setNote(d.n); setDirty(true); }
    else if (first) { setScores(first.scores); setNote(first.note); }
  }, [first, key]);

  // "ציוני העמיתים" in the teams list opens this page at the table
  const { hash } = useLocation(); const jumped = useRef(false);
  const some = (ratings[gid] || []).length > 0;
  useEffect(() => { if (hash === '#peers' && g && some && !jumped.current) { jumped.current = true; document.getElementById('peers')?.scrollIntoView(); } }, [hash, g, some]);

  if (!g) return <><TopBar /><main className="page"><p className="muted" role="status">טוען…</p></main></>;
  const r = results[g.id];
  const rs = (ratings[g.id] || []).filter((x) => validScores(x.scores));
  const isOpen = open.includes(g.id);
  const change = (s: (number | null)[], n: string) => { setScores(s); setNote(n); setDirty(true); setMsg(null); writeDraft(key, s, n); };
  const save = async () => {
    const miss = firstMissing(scores);
    if (miss >= 0) { setShowMissing(true); setMsg({ kind: 'err', text: 'חסרים מספרים. הם מסומנים למעלה.' }); scrollToItem(miss); return; }
    setBusy(true);
    try {
      await setDoc(doc(db, coursePath, 'feedbackMine', g.id), { scores, note: note.trim(), updatedAt: serverTimestamp() });
      clearDraft(key); setDirty(false); setShowMissing(false); setMsg({ kind: 'ok', text: 'הציון שלך נשמר.' });
    } catch { setMsg({ kind: 'err', text: 'הציון לא נשמר. אפשר לנסות שוב. התשובות נשארו כאן.' }); } finally { setBusy(false); }
  };
  const rref = (x: Rating) => doc(db, coursePath, 'feedback', g.id, 'ratings', x.uid);
  const mark = (x: Rating, v: { voidMeet?: boolean; voidAdd?: boolean }) => updateDoc(rref(x), v);
  const giveBack = async (x: Rating) => {
    const b = writeBatch(db);
    b.set(doc(db, coursePath, 'feedback', g.id, 'drafts', x.uid), { scores: x.scores, note: x.note || '', maps: readMaps(x.maps), returned: true, updatedAt: serverTimestamp() });
    b.delete(rref(x));
    await b.commit();
  };
  const mineMeans = mine[g.id] && validScores(mine[g.id].scores) ? partMeans(mine[g.id].scores) : null;
  const teamTitle = (id: string | null | undefined) => { const x = groups.find((y) => y.id === id); return x ? groupTitle(x) : 'בלי צוות'; };

  return (
    <>
      <TopBar />
      <main className="page narrow">
        <div className="row between"><h1 style={{ margin: 0 }}>{groupTitle(g)}</h1><Link className="btn quiet" to="/admin/feedback">כל הצוותים</Link></div>
        <p className="muted" style={{ margin: 0 }}><bdi>{rosterNames(g).join(', ')}</bdi></p>
        <section className="card">
          <div className="row between">
            <h2 style={{ margin: 0 }}>המשוב מהעמיתים <Status open={isOpen} /></h2>
            {isOpen ? <button className="btn secondary" onClick={() => set(g.id, false, (ratings[g.id] || []).length + (drafts[g.id] || []).length > 0)}>סגירה</button>
              : <button className="btn" onClick={() => set(g.id, true)}>{opened.includes(g.id) ? 'פתיחה מחדש' : 'פתיחת המשוב'}</button>}
          </div>
          <div className="row" style={{ gap: 24 }}>
            <div><span className="label">משובים</span><div className="big">{r.count}</div></div>
            <div><span className="label">עמיתים</span><div className="big">{round1(r.peerPoints) || '·'}</div></div>
            <div><span className="label">שלך</span><div className="big">{round1(r.minePoints) || '·'}</div></div>
            <div><span className="label">ציון ההצגה</span><div className="big" style={{ color: 'var(--action)' }}>{round1(r.final) || '·'}</div></div>
          </div>
          {r.excluded > 0 && <p className="muted small">{r.excluded === 1 ? 'משוב אחד לא נספר' : `${r.excluded} משובים לא נספרו`}: מי שנתן אותם נמצא עכשיו בצוות הזה.</p>}
          <table className="fb-table">
            <thead><tr><th>חלק (משקל)</th><th>עמיתים, 1 עד 5</th><th>שלך, 1 עד 5</th></tr></thead>
            <tbody>{FEEDBACK_PARTS.map((p, i) => <tr key={p.title}><td>{p.title} ({p.weight})</td><td>{r.peerMeans ? round1(r.peerMeans[i]) : '·'}</td><td>{mineMeans ? round1(mineMeans[i]) : '·'}</td></tr>)}</tbody>
          </table>
        </section>

        <section className="card" id="peers" aria-labelledby="peers-h">
          <h2 id="peers-h">ציוני העמיתים</h2>
          <p className="muted small">מה נתן כל סטודנט לצוות. לכל חלק: ממוצע השאלות שלו, מ־1 עד 5. רק את רואה את השמות.</p>
          {rs.length === 0 ? <p className="muted">עוד אין ציונים.</p> : <div style={{ overflowX: 'auto' }}><table className="fb-table">
            <thead><tr><th>שם</th>{FEEDBACK_PARTS.map((p) => <th key={p.title}>{p.title}</th>)}<th>ציון מתוך 100</th></tr></thead>
            <tbody>{[...rs].sort((a, b) => (a.raterName || '').localeCompare(b.raterName || '', 'he')).map((x) => { const pm = partMeans(x.scores); return (
              <tr key={x.uid}><td>{x.raterName || 'סטודנט'}</td>{pm.map((v, i) => <td key={i}>{round1(v)}</td>)}<td><strong>{round1(pm.reduce((t, v, i) => t + (v / 5) * FEEDBACK_PARTS[i].weight, 0))}</strong></td></tr>); })}</tbody>
          </table></div>}
        </section>

        <section className="card" aria-labelledby="notes-h">
          <h2 id="notes-h">הערות העמיתים</h2>
          <p className="muted small">רק את רואה אותן.</p>
          {rs.filter((x) => x.note?.trim()).length === 0 ? <p className="muted">עוד אין הערות.</p>
            : <ul className="fb-notes">{rs.filter((x) => x.note?.trim()).map((x) => (
              <li key={x.uid}><p dir="auto" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{x.note}</p><span className="muted small">{x.raterName || 'סטודנט'} · {teamTitle(teamOf(x.uid) ?? x.raterGroupId)}</span></li>
            ))}</ul>}
          {rs.length > 0 && <details><summary className="small">מי נתן משוב ({rs.length})</summary><p className="small"><bdi>{rs.map((x) => x.raterName || 'סטודנט').sort((a, b) => a.localeCompare(b, 'he')).join(', ')}</bdi></p></details>}
        </section>

        <section className="card" aria-labelledby="maps-h">
          <h2 id="maps-h">התשובות על המפות</h2>
          <p className="muted small">תשובה נספרת לבד כשיש בה נקודת עניין עם הסבר או מדידה, או קשר. אין בה תוכן אמיתי? "לא לספור את התשובה" מוריד את הנקודות שלה, והציון של מי שכתב מתעדכן.</p>
          {rs.length === 0 ? <p className="muted">עוד אין תשובות.</p> : <ul className="fb-notes">{rs.map((x) => { const m = readMaps(x.maps); return (
            <li key={x.uid}>
              <div className="row between"><strong>{x.raterName || 'סטודנט'} · {teamTitle(teamOf(x.uid) ?? x.raterGroupId)}</strong><button className="link-btn" onClick={() => giveBack(x)}>החזרה לעריכה</button></div>
              {x.raterGroupId && <div className={x.voidMeet ? 'fb-void' : ''}><MeetText m={m} />{meetAnswered(m) && <VoidButton on={!!x.voidMeet} onClick={() => mark(x, { voidMeet: !x.voidMeet })} />}</div>}
              <div className={x.voidAdd ? 'fb-void' : ''}><AddText m={m} />{addAnswered(m) && <VoidButton on={!!x.voidAdd} onClick={() => mark(x, { voidAdd: !x.voidAdd })} />}</div>
            </li>); })}</ul>}
        </section>

        <section className="card" aria-labelledby="mine-h">
          <h2 id="mine-h">הציון שלך</h2>
          <p className="muted small">אותן שאלות. הסטודנטים לא רואים את הציון שלך.</p>
          <FeedbackForm question={g.question} scores={scores} note={note} showMissing={showMissing} onScores={(s) => change(s, note)} onNote={(n) => change(scores, n)} noteLabel="הערות שלך לצוות" />
          <div className="fb-actions">
            <button className="btn" disabled={busy} onClick={save}>{busy ? 'שומר…' : 'שמירת הציון שלי'}</button>
            {dirty && !msg && mine[g.id] && <p className="muted small" style={{ margin: 0 }}>יש שינויים שעוד לא נשמרו.</p>}
            {msg && <p className={msg.kind === 'ok' ? 'small' : 'error'} role={msg.kind === 'ok' ? 'status' : 'alert'} style={msg.kind === 'ok' ? { color: 'var(--plus)', fontWeight: 700, margin: 0 } : { margin: 0 }}>{msg.text}</p>}
          </div>
        </section>
      </main>
    </>
  );
}
