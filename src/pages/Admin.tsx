import { useEffect, useState, type ReactNode } from 'react';
import { collection, deleteDoc, deleteField, doc, getDocs, onSnapshot, runTransaction, serverTimestamp, setDoc, Timestamp, updateDoc, increment, writeBatch } from 'firebase/firestore';
import { db, INSTRUCTOR_EMAIL } from '../firebase';
import { coursePath, useSession } from '../session';
import { Link } from 'react-router-dom';
import { Dialog, TopBar } from '../ui';
import { groupTitle } from './Groups';
import { GROUP_SIZE, type Group, type GroupPlay, type Member } from '../types';

const DEFAULT_TOPIC = 'השלכות הבינה המלאכותית על תקשורת בארגונים';
const PLAY_LABEL: Record<GroupPlay, string> = { open: 'פתוחה', paused: 'מושהית', closed: 'סגורה עד המפגש הבא' };
const PLAY_TONE: Record<GroupPlay, Tone> = { open: 'on', paused: 'wait', closed: 'off' };
type Tone = 'on' | 'off' | 'wait';
// Status at a glance: green = open or shown, red = closed or hidden, amber = paused. The word is always there too.
const TONES: Record<Tone, { bg: string; fg: string; border: string }> = {
  on: { bg: 'var(--plus-tint)', fg: 'var(--plus)', border: 'var(--plus)' },
  off: { bg: 'var(--minus-tint)', fg: 'var(--alert)', border: 'var(--minus)' },
  wait: { bg: 'var(--sand)', fg: '#7A5200', border: '#B88A2E' },
};
function Status({ tone, children }: { tone: Tone; children: ReactNode }) {
  const t = TONES[tone];
  return <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '2px 12px', borderRadius: 999, background: t.bg, color: t.fg, border: `1.5px solid ${t.border}`, fontSize: '0.8em', fontWeight: 700, verticalAlign: 'middle', marginInlineStart: 6 }}>
    <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: '50%', background: t.fg }} />{children}</span>;
}

/** I1 · הגדרת הקורס + קבוצות ומשתתפים + שליטה בבניית המפה */
export function Admin() {
  const { course, user } = useSession();
  const [groups, setGroups] = useState<Group[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [topic, setTopic] = useState(DEFAULT_TOPIC);
  const [expiry, setExpiry] = useState('2027-01-20');
  const [copied, setCopied] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [moving, setMoving] = useState<Member | null>(null);
  const [deleting, setDeleting] = useState<Group | null>(null);
  const [merging, setMerging] = useState<Group | null>(null);
  const [removing, setRemoving] = useState<Member | null>(null);
  const [ids, setIds] = useState<Record<string, string>>({});
  const [editTotal, setEditTotal] = useState(false);
  const [totalDraft, setTotalDraft] = useState('');

  useEffect(() => {
    if (!course) return;
    const a = onSnapshot(collection(db, coursePath, 'groups'), (s) =>
      setGroups(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Group, 'id'>) })).sort((x, y) => x.number - y.number)));
    const b = onSnapshot(collection(db, coursePath, 'members'), (s) =>
      setMembers(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Member, 'id'>) })).filter((m) => (m.email || '').toLowerCase() !== INSTRUCTOR_EMAIL).sort((x, y) => x.name.localeCompare(y.name, 'he'))));
    const c = onSnapshot(collection(db, coursePath, 'private'), (s) => setIds(Object.fromEntries(s.docs.map((d) => [d.id, (d.data().idNumber as string) || '']))));
    return () => { a(); b(); c(); };
  }, [!!course]); // eslint-disable-line react-hooks/exhaustive-deps

  // a group that asked to play small and has since reached the minimum: the request is no longer needed
  useEffect(() => {
    for (const g of groups) if (g.smallRequest && (g.memberCount || 0) >= GROUP_SIZE.min)
      updateDoc(doc(db, coursePath, 'groups', g.id), { smallRequest: null }).catch(() => {});
  }, [groups]);

  const createCourse = async () => {
    await setDoc(doc(db, coursePath), {
      topic, expiresAt: Timestamp.fromDate(new Date(`${expiry}T23:59:00+02:00`)), instructorUid: user!.uid,
      groupPlay: 'closed', playSessionId: 0, workOpen: false,
    });
  };

  const addGroup = async () => {
    const n = groups.filter((g) => !g.isDemo).reduce((m, g) => Math.max(m, g.number), 0) + 1;
    await setDoc(doc(collection(db, coursePath, 'groups')), { number: n, name: '', memberCount: 0, isDemo: false, question: '', questionHistory: [] });
  };

  const setPlay = async (p: GroupPlay) => {
    const upd: Record<string, unknown> = { groupPlay: p };
    if (p === 'open' && course?.groupPlay !== 'paused') { upd.playSessionId = increment(1); upd.playOpenedAt = serverTimestamp(); }
    await updateDoc(doc(db, coursePath), upd);
  };

  const moveTo = async (m: Member, gid: string | null) => {
    await runTransaction(db, async (tx) => {
      if (m.groupId) tx.update(doc(db, coursePath, 'groups', m.groupId), { memberCount: increment(-1), [`roster.${m.id}`]: deleteField() });
      if (gid) tx.update(doc(db, coursePath, 'groups', gid), { memberCount: increment(1), [`roster.${m.id}`]: m.name });
      tx.update(doc(db, coursePath, 'members', m.id), { groupId: gid });
    });
    setMoving(null);
  };

  const removeMember = async (m: Member) => {
    const b = writeBatch(db);
    if (m.groupId) b.update(doc(db, coursePath, 'groups', m.groupId), { memberCount: increment(-1), [`roster.${m.id}`]: deleteField() });
    b.update(doc(db, coursePath, 'members', m.id), { removed: true, groupId: null });
    await b.commit();
  };

  const deleteGroup = async (g: Group) => {
    // students in the group go back to "no group"; the group's map is deleted with it
    const b = writeBatch(db);
    members.filter((m) => m.groupId === g.id).forEach((m) => b.update(doc(db, coursePath, 'members', m.id), { groupId: null }));
    await b.commit();
    for (const sub of ['pois', 'causeways', 'play']) {
      const snap = await getDocs(collection(db, coursePath, 'groups', g.id, sub));
      await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
    }
    await deleteDoc(doc(db, coursePath, 'groups', g.id));
    setDeleting(null);
  };

  const link = window.location.origin;

  if (!course) {
    return (
      <>
        <TopBar />
        <main className="page narrow">
          <h1>הגדרת הקורס</h1>
          <label className="field">הנושא המשותף<input value={topic} onChange={(e) => setTopic(e.target.value)} />
            <span className="hint">כל קבוצה כותבת שאלת חקר משלה בתוך הנושא הזה.</span></label>
          <label className="field">תאריך סיום הגישה<input type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} />
            <span className="hint">אחרי התאריך הזה הקבוצות כבר לא נכנסות. המפות והדוחות עוברים לארכיון, בלי שמות.</span></label>
          <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={createCourse}>יצירת הקורס</button>
        </main>
      </>
    );
  }

  const real = groups.filter((g) => !g.isDemo);
  // sign-in progress: students only (testers in hidden groups are left out)
  const hiddenIds = new Set(groups.filter((g) => g.hidden).map((g) => g.id));
  const students = members.filter((m) => !m.removed && !(m.groupId && hiddenIds.has(m.groupId)));
  const withId = students.filter((m) => ids[m.id]).length;
  const inGroup = students.filter((m) => m.groupId).length;
  const total = course?.expectedStudents || 0;
  const pct = total ? Math.min(100, Math.round(students.length / total * 100)) : 0;
  const share = (n: number) => { const base = total || students.length; return base ? Math.min(100, Math.round(n / base * 100)) : 0; };
  // a request counts only while the group is still under the minimum (it may have grown since)
  const pending = real.filter((g) => g.smallRequest && !g.smallApproved && (g.memberCount || 0) < GROUP_SIZE.min);
  const goToRequest = () => {
    const card = pending[0] && document.getElementById(`group-card-${pending[0].id}`);
    if (!card) return;
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    card.querySelector<HTMLElement>('[data-approve]')?.focus({ preventScroll: true });
  };

  return (
    <>
      <TopBar />
      <main className="page">
        <div className="row between"><h1>ניהול הקורס</h1><div className="row"><a className="btn secondary" href="/admin/live">תצוגה חיה</a><a className="btn quiet" href="/admin/zones">האזורים האישיים</a></div></div>
        <section className="card" aria-labelledby="signin-h">
          <div className="row between">
            <h2 id="signin-h">מי נכנס</h2>
            {total > 0 && !editTotal && <button className="link-btn" onClick={() => { setTotalDraft(String(total)); setEditTotal(true); }}>שינוי מספר הסטודנטים</button>}
          </div>
          {total ? <>
            <p><strong style={{ fontSize: 32, color: 'var(--ink)' }}>{students.length}</strong> <span style={{ fontSize: 18 }}>מתוך {total} סטודנטים נכנסו ({pct}%)</span></p>
            <div role="img" aria-label={`${pct}% נכנסו`} style={{ height: 12, borderRadius: 999, background: 'var(--cream)', boxShadow: 'inset 0 0 0 1px var(--divider)', overflow: 'hidden' }}>
              <div style={{ width: `${pct}%`, height: '100%', background: 'var(--plus)' }} />
            </div>
          </> : <p><strong style={{ fontSize: 32, color: 'var(--ink)' }}>{students.length}</strong> <span style={{ fontSize: 18 }}>סטודנטים נכנסו</span></p>}
          <p className="muted">עם מספר תעודת זהות: {withId} ({share(withId)}%) · בקבוצה: {inGroup} ({share(inGroup)}%). {total ? 'האחוזים מתוך כל הסטודנטים בקורס.' : 'האחוזים מתוך מי שנכנסו.'} בלי קבוצות מוסתרות (בודקים).</p>
          {(editTotal || !total) && (
            <div className="row">
              <label className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>{total ? 'מספר הסטודנטים בקורס' : 'כמה סטודנטים יש בקורס? כך יופיע גם האחוז מכל הקורס.'}
                <input type="number" min={1} max={500} inputMode="numeric" value={totalDraft} onChange={(e) => setTotalDraft(e.target.value)} style={{ width: 100 }} /></label>
              <button className="btn" onClick={async () => { const n = parseInt(totalDraft, 10); if (n > 0) await updateDoc(doc(db, coursePath), { expectedStudents: n }); setEditTotal(false); }}>שמירה</button>
              {total > 0 && <button className="btn quiet" onClick={() => setEditTotal(false)}>ביטול</button>}
            </div>
          )}
        </section>

        <section className="card">
          <h2>קישור הצטרפות</h2>
          <div className="row">
            <code dir="ltr" style={{ padding: '6px 10px', background: 'var(--cream)', borderRadius: 4 }}>{link}</code>
            <button className="btn quiet" onClick={async () => { await navigator.clipboard.writeText(link); setCopied(true); }}>{copied ? 'הועתק' : 'העתקה'}</button>
          </div>
          <p className="muted">שולחים לסטודנטים. הם נכנסים עם הג׳ימייל ובוחרים קבוצה.</p>
        </section>

        <section className="card">
          <h2>משוב עמיתים: הצגה להנהלה{(course.feedbackOpen || []).length > 0 && <Status tone="on">{(course.feedbackOpen || []).length === 1 ? 'צוות אחד פתוח' : `${(course.feedbackOpen || []).length} צוותים פתוחים`}</Status>}</h2>
          <p className="muted">פותחים משוב לכל צוות כשהוא מציג. שם גם הציון שלך, ממוצע העמיתים וציון ההצגה.</p>
          <div className="row"><Link className="btn" to="/admin/feedback">למשוב העמיתים</Link></div>
        </section>

        <section className="card">
          <h2>עבודה בקבוצות: <Status tone={course.workOpen === false ? 'off' : 'on'}>{course.workOpen === false ? 'נעולה' : 'פתוחה'}</Status></h2>
          <p className="muted">כשהיא נעולה, סטודנטים רק נכנסים ובוחרים קבוצה. שם הקבוצה, שאלת החקר והאזור האישי נעולים עד שפותחים כאן.</p>
          <div className="row">
            {course.workOpen === false
              ? <button className="btn" onClick={() => updateDoc(doc(db, coursePath), { workOpen: true })}>פתיחת העבודה בקבוצות</button>
              : <button className="btn secondary" onClick={() => updateDoc(doc(db, coursePath), { workOpen: false })}>נעילת העבודה בקבוצות</button>}
          </div>
        </section>

        <section className="card">
          <h2>ניקוד הקבוצות: <Status tone={course.scoreOn ? 'on' : 'off'}>{course.scoreOn ? 'מוצג לסטודנטים' : 'מוסתר'}</Status></h2>
          <p className="muted">ניקוד לכל קבוצה, לפי המפה: נקודות עניין, דרכים למדוד, קשרים שהתקבלו, ראיות חיצוניות, כוכבי זהב וסרטים כחולים. את הניקוד של כל הקבוצות רואים תמיד כאן ובתצוגה החיה.</p>
          <div className="row">
            {course.scoreOn
              ? <button className="btn secondary" onClick={() => updateDoc(doc(db, coursePath), { scoreOn: false, leaderboardOn: false })}>הסתרה</button>
              : <button className="btn" onClick={() => updateDoc(doc(db, coursePath), { scoreOn: true })}>הצגה לסטודנטים</button>}
          </div>
          {course.scoreOn && <>
            <h3 style={{ marginTop: 6 }}>טבלת הניקוד: <Status tone={course.leaderboardOn ? 'on' : 'off'}>{course.leaderboardOn ? 'מוצגת לסטודנטים' : 'מוסתרת'}</Status></h3>
            <p className="muted">כשהיא מוצגת, סטודנטים יכולים לפתוח טבלה עם הניקוד של כל הקבוצות.</p>
            <div className="row">
              {course.leaderboardOn
                ? <button className="btn secondary" onClick={() => updateDoc(doc(db, coursePath), { leaderboardOn: false })}>הסתרת הטבלה</button>
                : <button className="btn" onClick={() => updateDoc(doc(db, coursePath), { leaderboardOn: true })}>הצגת הטבלה לסטודנטים</button>}
            </div>
          </>}
        </section>

        <section className="card">
          <h2>דוח הניתוח: <Status tone={course.reportOn ? 'on' : 'off'}>{course.reportOn ? 'מוצג לסטודנטים' : 'מוסתר'}</Status></h2>
          <p className="muted">כשהוא מוצג, כל קבוצה רואה את הדוח של המפה שלה, והוא מתעדכן עם המפה. את הדוח של כל קבוצה אפשר לראות תמיד מהתצוגה החיה (״הדוח״).</p>
          <div className="row">
            {course.reportOn
              ? <button className="btn secondary" onClick={() => updateDoc(doc(db, coursePath), { reportOn: false })}>הסתרת הדוח</button>
              : <button className="btn" onClick={() => updateDoc(doc(db, coursePath), { reportOn: true })}>הצגת הדוח לסטודנטים</button>}
          </div>
        </section>

        <section className="card" aria-labelledby="game-h">
          <h2 id="game-h">רכיבי משחק</h2>
          <p className="muted">כל רכיב נפתח ונסגר בנפרד. סטודנטים רואים רק רכיבים פועלים.</p>
          {([
            ['timerOn', 'שעון חול', 'שתי דקות לכל הצעה של קשר סיבתי, מההסבר ועד ההצבעה, כמו במשחק המקורי. רק מראה את הזמן, לא עוצר אף אחד.'],
            ['recapOn', 'מה עשינו היום', 'כשמשהים או סוגרים את בניית המפה, כל קבוצה רואה מה נוסף למפה במפגש: נקודות, קשרים, כוכבים, לולאות.'],
            ['goalOn', 'המטרה של הקבוצה', 'הניצחון מהמשחק המקורי: חצי מהנקודות במפה עם כוכב זהב (עומק 0.50). נספר מ־8 נקודות עניין.'],
            ['surpriseOn', 'קלף הפתעה', 'פעם במפגש, אחרי סבב שלם, שאלה מפתיעה לכל הקבוצה. לא עוצרת את התורות.'],
          ] as const).map(([key, title, text]) => (
            <div key={key} className="row between" style={{ borderTop: '1px solid var(--divider)', paddingTop: 12, alignItems: 'flex-start' }}>
              <div style={{ flex: 1, minWidth: 240 }}>
                <h3 style={{ margin: 0 }}>{title} <Status tone={course[key] ? 'on' : 'off'}>{course[key] ? 'פועל' : 'כבוי'}</Status></h3>
                <p className="muted" style={{ margin: '4px 0 0' }}>{text}</p>
              </div>
              {course[key]
                ? <button className="btn secondary" onClick={() => updateDoc(doc(db, coursePath), { [key]: false })}>כיבוי</button>
                : <button className="btn" onClick={() => updateDoc(doc(db, coursePath), { [key]: true })}>הפעלה</button>}
            </div>
          ))}
        </section>

        <section className="card">
          <h2>בניית המפה הקבוצתית: <Status tone={PLAY_TONE[course.groupPlay]}>{PLAY_LABEL[course.groupPlay]}</Status></h2>
          <div className="row">
            {course.groupPlay === 'closed' && <button className="btn" onClick={() => setPlay('open')}>התחלת מפגש חדש</button>}
            {course.groupPlay === 'paused' && <button className="btn" onClick={() => setPlay('open')}>המשך מאיפה שעצרנו</button>}
            {course.groupPlay === 'open' && <button className="btn secondary" onClick={() => setPlay('paused')}>השהיה</button>}
            {course.groupPlay !== 'closed' && <button className="btn quiet" onClick={() => setConfirmClose(true)}>סיום המפגש</button>}
          </div>
          <p className="muted small">
            {course.groupPlay === 'closed' && 'מפגש חדש: סדר התורות נבנה מחדש, לפי מי שנכנס. המפות ממשיכות מאיפה שנשארו.'}
            {course.groupPlay === 'open' && 'השהיה: עצירה קצרה. הכל נשאר במקום, גם התור והצבעה פתוחה. סיום המפגש: בסוף השיעור.'}
            {course.groupPlay === 'paused' && 'המשך: הכל חוזר בדיוק לאותו מקום, עם אותו תור. סיום המפגש: בסוף השיעור.'}
          </p>
        </section>

        <section className="card">
          <div className="row between"><h2>קבוצות ({real.length}){pending.length > 0 && <button className="chip" onClick={goToRequest} style={{ marginInlineStart: 10, background: 'var(--lilac)', borderColor: 'var(--purple-border)', color: 'var(--purple)', fontSize: 13, fontWeight: 700 }}>{pending.length === 1 ? 'בקשה אחת לאישור' : `${pending.length} בקשות לאישור`}</button>}</h2><button className="btn secondary" onClick={addGroup}>+ קבוצה חדשה</button></div>
          <div className="grid3">
            {real.map((g) => (
              <div key={g.id} id={`group-card-${g.id}`} className="card" style={{ boxShadow: '0 0 0 1px var(--divider)' }}>
                <div className="row between"><h3>{groupTitle(g)}</h3>{g.hidden && <span className="chip" style={{ fontSize: 12, cursor: 'default' }}>מוסתרת מהסטודנטים</span>}</div>
                <p className="muted">{g.memberCount} בקבוצה</p>
                <ul style={{ margin: 0, paddingInlineStart: 18 }}>
                  {members.filter((m) => m.groupId === g.id && !m.removed).map((m) => <li key={m.id}>{m.name}</li>)}
                </ul>
                {g.question && <p className="small muted" dir="auto">שאלת החקר: {g.question}</p>}
                {g.memberCount < GROUP_SIZE.min && !g.smallApproved && (
                  g.smallRequest
                    ? <div className="voice small" role="status" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <span>מבקשים לאשר קבוצה של {g.smallRequest.size}{g.smallRequest.byName ? ` (${g.smallRequest.byName})` : ''}.</span>
                        <span className="row" style={{ gap: 10 }}>
                          <button className="btn" data-approve style={{ minHeight: 34 }} onClick={() => updateDoc(doc(db, coursePath, 'groups', g.id), { smallApproved: true, smallRequest: null })}>אישור</button>
                          <button className="link-btn" onClick={() => updateDoc(doc(db, coursePath, 'groups', g.id), { smallRequest: null })}>דחייה</button>
                        </span>
                      </div>
                    : <span className="row" style={{ gap: 10 }}>
                        <span className="chip" style={{ background: 'var(--minus-tint)', borderColor: 'var(--minus)', color: 'var(--ink)', fontSize: 12, cursor: 'default' }}>פחות מ־{GROUP_SIZE.min}: המפה סגורה</span>
                        <button className="link-btn small" onClick={() => updateDoc(doc(db, coursePath, 'groups', g.id), { smallApproved: true, smallRequest: null })}>אישור בכל זאת</button>
                      </span>
                )}
                {g.memberCount < GROUP_SIZE.min && g.smallApproved && (
                  <span className="row" style={{ gap: 10 }}>
                    <span className="chip" style={{ background: 'var(--mint)', borderColor: 'var(--action)', color: 'var(--ink)', fontSize: 12 }}>קבוצה קטנה מאושרת</span>
                    <button className="link-btn small" onClick={() => updateDoc(doc(db, coursePath, 'groups', g.id), { smallApproved: false })}>ביטול האישור</button>
                  </span>
                )}
                <div className="row" style={{ marginTop: 'auto', gap: 14 }}>
                  <a className="btn quiet" href={`/admin/report/${g.id}`}>הדוח</a>
                  <button className="link-btn" style={{ color: 'var(--text-2)' }} onClick={() => updateDoc(doc(db, coursePath, 'groups', g.id), { hidden: !g.hidden })}>{g.hidden ? 'הצגה לסטודנטים' : 'הסתרה מהסטודנטים'}</button>
                  {g.memberCount > 0 && real.length > 1 && <button className="link-btn" style={{ color: 'var(--text-2)' }} onClick={() => setMerging(g)}>מיזוג לקבוצה אחרת</button>}
                  <button className="link-btn" style={{ color: 'var(--text-2)' }} onClick={() => setDeleting(g)}>מחיקת הקבוצה</button>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="card">
          <div className="row" style={{ gap: 12 }}>
            <h2>משתתפים ({members.filter((m) => !m.removed).length})</h2>
            {(() => { const none = members.filter((m) => !m.removed && !m.groupId).length; return none
              ? <span className="chip" style={{ background: 'var(--minus-tint)', borderColor: 'var(--minus)', color: 'var(--ink)' }}>{none} בלי קבוצה</span>
              : <span className="chip" style={{ background: 'var(--plus-tint)', borderColor: 'var(--plus)', color: 'var(--ink)' }}>כולם בקבוצות</span>; })()}
          </div>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
            <thead><tr style={{ textAlign: 'right' }}><th>שם</th><th>מייל</th><th>תעודת זהות</th><th>קבוצה</th><th><span className="sr-only">פעולות</span></th></tr></thead>
            <tbody>
              {members.filter((m) => !m.removed).map((m) => {
                const g = groups.find((x) => x.id === m.groupId);
                return (
                  <tr key={m.id} style={{ borderTop: '1px solid var(--divider)' }}>
                    <td style={{ padding: '6px 0' }}>{m.name}</td><td dir="ltr" style={{ textAlign: 'right' }}>{m.email}</td>
                    <td dir="ltr" style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{ids[m.id] || <span className="small" style={{ color: 'var(--alert)', fontWeight: 600 }} dir="rtl">חסר</span>}</td>
                    <td>{g ? <span className="chip" style={{ background: 'var(--plus-tint)', borderColor: 'var(--plus)', color: 'var(--ink)', fontSize: 13 }}>{groupTitle(g)}</span>
                      : <span className="chip" style={{ background: 'var(--minus-tint)', borderColor: 'var(--minus)', color: 'var(--ink)', fontSize: 13 }}>בלי קבוצה</span>}</td>
                    <td className="row" style={{ justifyContent: 'flex-end' }}>
                      <button className="btn quiet" onClick={() => setMoving(m)}>העברה</button>
                      <button className="link-btn" style={{ color: 'var(--alert)' }} onClick={() => setRemoving(m)}>הסרה</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      </main>

      {confirmClose && (
        <Dialog title="לסיים את המפגש לכל הקבוצות?" onClose={() => setConfirmClose(false)}>
          <p>המפות נשמרות. בפעם הבאה מתחילים מפגש חדש, וסדר התורות נבנה מחדש.</p>
          <div className="row">
            <button className="btn" onClick={async () => { await setPlay('closed'); setConfirmClose(false); }}>סיום המפגש</button>
            <button className="btn quiet" onClick={() => setConfirmClose(false)}>ביטול</button>
          </div>
        </Dialog>
      )}
      {removing && (
        <Dialog title={`להסיר את ${removing.name} מהקורס?`} onClose={() => setRemoving(null)}>
          <p>אחרי ההסרה, החשבון הזה לא ייכנס יותר לקורס. אי אפשר לבטל את זה מכאן.</p>
          <div className="row">
            <button className="btn" style={{ background: 'var(--alert)', borderColor: 'var(--alert)' }} onClick={async () => { await removeMember(removing); setRemoving(null); }}>הסרה</button>
            <button className="btn quiet" onClick={() => setRemoving(null)}>ביטול</button>
          </div>
        </Dialog>
      )}
      {merging && <MergeDialog src={merging} groups={real} members={members.filter((m) => !m.removed)} onClose={() => setMerging(null)} onDelete={(g) => { setMerging(null); setDeleting(g); }} />}
      {deleting && (
        <Dialog title={`למחוק את ${deleting.name?.trim() ? `הקבוצה ״${deleting.name.trim()}״` : `קבוצה ${deleting.number}`}?`} onClose={() => setDeleting(null)}>
          {members.some((m) => m.groupId === deleting.id)
            ? <p>יש בקבוצה {members.filter((m) => m.groupId === deleting.id).length} סטודנטים. הם יחזרו ללוח הקבוצות ויבחרו קבוצה מחדש. המפה של הקבוצה תימחק. אי אפשר לבטל.</p>
            : <p>הקבוצה ריקה. אי אפשר לבטל.</p>}
          <div className="row">
            <button className="btn" onClick={() => deleteGroup(deleting)}>מחיקה</button>
            <button className="btn quiet" onClick={() => setDeleting(null)}>ביטול</button>
          </div>
        </Dialog>
      )}
      {moving && (
        <Dialog title={`העברה של ${moving.name}`} onClose={() => setMoving(null)}>
          <div className="row">
            {real.map((g) => <button key={g.id} className="btn quiet" disabled={g.id === moving.groupId} onClick={() => moveTo(moving, g.id)}>{groupTitle(g)}</button>)}
            <button className="btn quiet" onClick={() => moveTo(moving, null)}>בלי קבוצה</button>
          </div>
        </Dialog>
      )}
    </>
  );
}

/** Merge a group into another: everyone moves at once. Their Individual Zones go with them; the group's question and map stay behind. */
function MergeDialog({ src, groups, members, onClose, onDelete }: { src: Group; groups: Group[]; members: Member[]; onClose: () => void; onDelete: (g: Group) => void }) {
  const [target, setTarget] = useState<Group | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState('');
  const moving = members.filter((m) => m.groupId === src.id);
  const n = moving.length;
  const merge = async () => {
    if (!target) return;
    setBusy(true); setErr('');
    try {
      await runTransaction(db, async (tx) => {
        const roster: Record<string, unknown> = {};
        for (const m of moving) roster[`roster.${m.id}`] = m.name;
        tx.update(doc(db, coursePath, 'groups', src.id), { memberCount: increment(-n), roster: {}, smallRequest: null });
        tx.update(doc(db, coursePath, 'groups', target.id), { memberCount: increment(n), ...roster });
        for (const m of moving) tx.update(doc(db, coursePath, 'members', m.id), { groupId: target.id });
      });
      setDone(true);
    } catch { setErr('המיזוג לא הצליח. אפשר לנסות שוב.'); } finally { setBusy(false); }
  };
  if (done) return (
    <Dialog title="המיזוג הושלם" onClose={onClose} labelId="merge-done-h">
      <p>{n === 1 ? 'משתתף אחד עבר' : `${n} משתתפים עברו`} ל{groupTitle(target!)}. {groupTitle(src)} ריקה עכשיו.</p>
      <div className="row"><button className="btn" onClick={() => onDelete({ ...src, memberCount: 0 })}>מחיקת הקבוצה הריקה</button><button className="btn quiet" onClick={onClose}>להשאיר אותה</button></div>
    </Dialog>
  );
  return (
    <Dialog title={`מיזוג ${groupTitle(src)}`} onClose={onClose} labelId="merge-h">
      <p>כל מי שבקבוצה עובר לקבוצה שבוחרים כאן: <bdi>{moving.map((m) => m.name).join(', ')}</bdi>.</p>
      <p className="muted">האזור האישי של כל אחד ואחת עובר איתם. שאלת החקר והמפה של {groupTitle(src)} לא עוברות.</p>
      {!target ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <strong>לאיזו קבוצה?</strong>
          {groups.filter((g) => g.id !== src.id).map((g) => {
            const after = (g.memberCount || 0) + n;
            const over = after > GROUP_SIZE.max;
            return (
              <button key={g.id} className="btn quiet" style={{ justifyContent: 'space-between', display: 'flex' }} disabled={over} onClick={() => setTarget(g)}>
                <span>{groupTitle(g)}</span><span className="muted small">{g.memberCount || 0} בקבוצה · {over ? `יהיו ${after}, יותר מ־${GROUP_SIZE.max}` : `יהיו ${after}`}</span>
              </button>
            );
          })}
        </div>
      ) : (
        <>
          <p><b>להעביר {n === 1 ? 'משתתף אחד' : `${n} משתתפים`} ל{groupTitle(target)}?</b> בקבוצה יהיו {(target.memberCount || 0) + n}.</p>
          {err && <span className="error" role="alert">{err}</span>}
          <div className="row"><button className="btn" disabled={busy} onClick={merge}>מיזוג</button><button className="btn quiet" onClick={() => setTarget(null)}>חזרה</button></div>
        </>
      )}
    </Dialog>
  );
}
