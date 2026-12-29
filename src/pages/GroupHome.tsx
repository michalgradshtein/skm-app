import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { arrayUnion, collection, doc, onSnapshot, query, serverTimestamp, Timestamp, updateDoc, where } from 'firebase/firestore';
import { db } from '../firebase';
import { coursePath, useSession } from '../session';
import { Dialog, initials, TopBar, useDemoInvite } from '../ui';
import { groupTitle } from './Groups';
import { feedbackWaits } from '../feedback';
import { useMyPresence, usePresence } from '../presence';
import { GROUP_SIZE, type Member, type ZonePoi } from '../types';
import { ScoreDialog, useGroupScore } from '../ScoreParts';

/** S3 · דף הקבוצה */
export function GroupHome() {
  const { group, user, course, workOpen } = useSession();
  const invited = useDemoInvite();
  const [members, setMembers] = useState<Member[]>([]);
  const [pois, setPois] = useState<ZonePoi[]>([]);
  const [editName, setEditName] = useState(false);
  const [editQ, setEditQ] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showScore, setShowScore] = useState(false);
  const score = useGroupScore(course?.scoreOn ? group?.id : undefined);
  const [draft, setDraft] = useState('');
  // who is editing what: shown to the others, and their edit button waits (released on save, cancel or disconnect)
  useMyPresence(user?.uid, group?.id, editQ ? 'group:question' : editName ? 'group:name' : 'group');
  const presence = usePresence();

  useEffect(() => {
    if (!group) return;
    return onSnapshot(query(collection(db, coursePath, 'members'), where('groupId', '==', group.id)), (s) =>
      setMembers(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Member, 'id'>) })).filter((m) => !m.removed)));
  }, [group?.id]);

  useEffect(() => {
    if (!user) return;
    return onSnapshot(collection(db, coursePath, 'zones', user.uid, 'pois'), (s) =>
      setPois(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ZonePoi, 'id'>) }))));
  }, [user?.uid]);

  if (!group || !user) return null;
  const gRef = doc(db, coursePath, 'groups', group.id);
  const newNote = pois.some((p) => p.instructorNote && (!p.noteSeenAt || (p.noteAt && p.noteAt.toMillis() > p.noteSeenAt.toMillis())));
  const ready = pois.length;
  const open = course?.groupPlay === 'open';
  const size = members.length || group.memberCount;
  const tooSmall = size < GROUP_SIZE.min && !group.smallApproved;
  const askSmall = async () => { await updateDoc(gRef, { smallRequest: { byUid: user.uid, byName: members.find((m) => m.id === user.uid)?.name || '', size, at: Date.now() } }); };

  const saveName = async () => { await updateDoc(gRef, { name: draft.trim().slice(0, 40) }); setEditName(false); };
  const saveQuestion = async () => {
    const text = draft.trim();
    if (!text || text === group.question) { setEditQ(false); return; }
    const upd: Record<string, unknown> = { question: text, questionUpdatedAt: serverTimestamp() };
    if (group.question) upd.questionHistory = arrayUnion({ text: group.question, at: Timestamp.now(), byUid: user.uid });
    await updateDoc(gRef, upd);
    setEditQ(false);
  };
  const editorOf = (field: 'name' | 'question') => {
    const hit = Object.entries(presence).find(([id, p]) => id !== user.uid && p.online && p.groupId === group.id && p.view === `group:${field}`);
    return hit ? members.find((m) => m.id === hit[0])?.name || 'מישהו מהקבוצה' : null;
  };
  const nameEditor = editorOf('name');
  const qEditor = editorOf('question');
  const history = [...(group.questionHistory || [])].sort((a, b) => b.at.toMillis() - a.at.toMillis());

  return (
    <>
      <TopBar />
      <main className="page">
        <div className="row">
          <h1 style={{ fontSize: 32 }}>{groupTitle(group)}</h1>
          {workOpen && <button className="btn quiet" disabled={!!nameEditor} onClick={() => { setDraft(group.name || ''); setEditName(true); }}>עריכת השם</button>}
        </div>
        {workOpen && nameEditor && <p className="muted" role="status">שם הקבוצה בעריכה עכשיו אצל {nameEditor}.</p>}
        {!workOpen && <p className="voice">שם הקבוצה, שאלת החקר והאזור האישי ייפתחו במפגש. בינתיים אפשר לראות מי בקבוצה.</p>}

        <section className="card" aria-labelledby="q-label" style={{ padding: '24px 26px', gap: 12 }}>
          <span id="q-label" className="label">שאלת החקר שלנו</span>
          {group.question ? (
            <p dir="auto" style={{ fontSize: 22, lineHeight: 1.45, fontWeight: 600, color: 'var(--ink)' }}>{group.question}</p>
          ) : (
            <p>עוד אין שאלת חקר. כדאי לנסח אותה יחד, בתוך הנושא של הקורס.</p>
          )}
          {workOpen && <div className="row">
            <button className={group.question ? 'btn quiet' : 'btn'} disabled={!!qEditor} onClick={() => { setDraft(group.question || ''); setEditQ(true); }}>
              {group.question ? 'עריכה' : 'כתיבת שאלת החקר'}
            </button>
            {history.length > 0 && <button className="btn quiet" onClick={() => setShowHistory(true)}>גרסאות קודמות ({history.length})</button>}
          </div>}
          {workOpen && qEditor && <p className="muted" role="status">שאלת החקר בעריכה עכשיו אצל {qEditor}. אפשר לעזור בזום.</p>}
        </section>

        <div className="row">
          <span className="label">בקבוצה:</span>
          {members.map((m) => (
            <span key={m.id} className="row" style={{ gap: 6, padding: '4px 10px 4px 4px', borderRadius: 999, background: 'var(--surface)', boxShadow: '0 0 0 1px var(--divider)', fontSize: 14 }}>
              <span aria-hidden="true" className="avatar" style={{ width: 24, height: 24, fontSize: 11, cursor: 'default' }}>{initials(m.name)}</span>{m.name}
            </span>
          ))}
        </div>

        {invited && (
          <section className="card primary" aria-labelledby="demo-inv-h">
            <h2 id="demo-inv-h" style={{ margin: 0 }}>הוזמנת למפת התרגול</h2>
            <p>מפה קטנה לתרגול המשחק. מה שקורה בה לא משנה את המפה של הקבוצה, וגם לא את האזור האישי.</p>
            <div className="row"><Link className="btn" to="/demo">כניסה למפת התרגול</Link></div>
          </section>
        )}

        <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2>מה פתוח עכשיו</h2>
          <div className="grid3">
            <article className={open ? 'card primary' : 'card'}>
              <h3>בניית המפה הקבוצתית</h3>
              <p>{open ? 'בניית המפה פתוחה.' : 'בניית המפה סגורה כרגע. היא נפתחת במפגש.'}</p>
              {tooSmall && <>
                <p className="voice small" role="status">המפה נפתחת כשיש בקבוצה לפחות {GROUP_SIZE.min}. עכשיו יש {size}.</p>
                {group.smallRequest
                  ? <p className="muted small">ביקשתם מהמנחה לאשר קבוצה של {group.smallRequest.size}. הבקשה ממתינה.</p>
                  : <button className="btn quiet" onClick={askSmall}>בקשה מהמנחה לאשר קבוצה של {size}</button>}
              </>}
              {workOpen && ready < 2 && <p className="muted">צריך לפחות 2 נקודות עניין לפני בניית המפה. יש לך {ready}.</p>}
              <Link to="/map" className={open ? 'btn' : 'btn secondary'} style={{ marginTop: 'auto' }}>כניסה למפה</Link>
            </article>
            <article className="card">
              <h3>האזור האישי</h3>
              {workOpen ? <>
                <p>{ready} נקודות עניין {newNote && <> · <span className="badge-note">הערה חדשה מהמנחה</span></>}</p>
                {feedbackWaits(course, group.id) && <p><span className="badge-note">המשוב שלך להצגות פתוח</span></p>}
                <Link to="/me" className="btn secondary" style={{ marginTop: 'auto' }}>לאזור האישי</Link>
              </> : <p>האזור האישי ייפתח במפגש.</p>}
            </article>
            {course?.scoreOn && score && (
              <article className="card" style={{ borderTop: '3px solid var(--gold)' }}>
                <h3>הניקוד של הקבוצה</h3>
                <p><strong style={{ fontSize: 30, color: 'var(--ink)', lineHeight: 1 }}>{score.total}</strong> נקודות</p>
                <p className="muted small">{score.stars > 0 ? `כוכבי זהב: ${score.stars}` : 'עוד אין כוכבי זהב'} · {score.ribbons > 0 ? `סרטים כחולים: ${score.ribbons}` : 'עוד אין סרטים כחולים'}</p>
                <button className="btn secondary" style={{ marginTop: 'auto' }} onClick={() => setShowScore(true)}>{course.leaderboardOn ? 'פירוט וטבלת הניקוד' : 'פירוט הניקוד'}</button>
              </article>
            )}
            {course?.reportOn ? (
              <article className="card">
                <h3>דוח הניתוח</h3>
                <p>מה המפה שלכם אומרת, ואיפה אפשר לפעול. הדוח מתעדכן עם המפה.</p>
                <Link to="/report" className="btn secondary" style={{ marginTop: 'auto' }}>לדוח הניתוח</Link>
              </article>
            ) : (
              <article className="card dashed">
                <h3>דוח הניתוח</h3>
                <p>דוח הניתוח עוד לא פורסם. הוא יפורסם כשיהיה מוכן.</p>
              </article>
            )}
          </div>
        </section>
      </main>

      {editName && (
        <Dialog title="שם הקבוצה" onClose={() => setEditName(false)}>
          <label className="field">שם (לא חובה)<input value={draft} maxLength={40} onChange={(e) => setDraft(e.target.value)} /></label>
          <div className="row"><button className="btn" onClick={saveName}>שמירה</button><button className="btn quiet" onClick={() => setEditName(false)}>ביטול</button></div>
        </Dialog>
      )}
      {editQ && (
        <Dialog title="שאלת החקר שלנו" onClose={() => setEditQ(false)}>
          <p className="muted">מה שמשנים כאן, כל הקבוצה רואה. הגרסה הקודמת נשמרת.</p>
          <label className="field"><span className="sr-only">שאלת החקר</span><textarea dir="auto" rows={3} value={draft} onChange={(e) => setDraft(e.target.value)} /></label>
          <div className="row"><button className="btn" onClick={saveQuestion}>שמירה</button><button className="btn quiet" onClick={() => setEditQ(false)}>ביטול</button></div>
        </Dialog>
      )}
      {showScore && score && <ScoreDialog score={score} groupId={group.id} onClose={() => setShowScore(false)} />}
      {showHistory && (
        <Dialog title="גרסאות קודמות" onClose={() => setShowHistory(false)}>
          <ol style={{ margin: 0, paddingInlineStart: 20, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {history.map((h) => <li key={h.at.toMillis()}><p>{h.text}</p><span className="muted small">{h.at.toDate().toLocaleDateString('he-IL')}</span></li>)}
          </ol>
          <button className="btn quiet" style={{ alignSelf: 'flex-start' }} onClick={() => setShowHistory(false)}>סגירה</button>
        </Dialog>
      )}
    </>
  );
}
