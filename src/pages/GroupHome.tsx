import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { arrayUnion, collection, doc, onSnapshot, query, serverTimestamp, Timestamp, updateDoc, where } from 'firebase/firestore';
import { db } from '../firebase';
import { coursePath, useSession } from '../session';
import { Dialog, initials, TopBar } from '../ui';
import { groupTitle } from './Groups';
import type { Member, ZonePoi } from '../types';

/** S3 · דף הקבוצה */
export function GroupHome() {
  const { group, user, course, workOpen } = useSession();
  const [members, setMembers] = useState<Member[]>([]);
  const [pois, setPois] = useState<ZonePoi[]>([]);
  const [editName, setEditName] = useState(false);
  const [editQ, setEditQ] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [draft, setDraft] = useState('');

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

  const saveName = async () => { await updateDoc(gRef, { name: draft.trim().slice(0, 40) }); setEditName(false); };
  const saveQuestion = async () => {
    const text = draft.trim();
    if (!text || text === group.question) { setEditQ(false); return; }
    const upd: Record<string, unknown> = { question: text, questionUpdatedAt: serverTimestamp() };
    if (group.question) upd.questionHistory = arrayUnion({ text: group.question, at: Timestamp.now(), byUid: user.uid });
    await updateDoc(gRef, upd);
    setEditQ(false);
  };
  const history = [...(group.questionHistory || [])].sort((a, b) => b.at.toMillis() - a.at.toMillis());

  return (
    <>
      <TopBar />
      <main className="page">
        <div className="row">
          <h1 style={{ fontSize: 32 }}>{groupTitle(group)}</h1>
          {workOpen && <button className="btn quiet" onClick={() => { setDraft(group.name || ''); setEditName(true); }}>עריכת השם</button>}
        </div>
        {!workOpen && <p className="voice">שם הקבוצה, שאלת החקר והאזור האישי ייפתחו במפגש. בינתיים אפשר לראות מי בקבוצה.</p>}

        <section className="card" aria-labelledby="q-label" style={{ padding: '24px 26px', gap: 12 }}>
          <span id="q-label" className="label">שאלת החקר שלנו</span>
          {group.question ? (
            <p dir="auto" style={{ fontSize: 22, lineHeight: 1.45, fontWeight: 600, color: 'var(--ink)' }}>{group.question}</p>
          ) : (
            <p>עוד אין שאלת חקר. כדאי לנסח אותה יחד, בתוך הנושא של הקורס.</p>
          )}
          {workOpen && <div className="row">
            <button className={group.question ? 'btn quiet' : 'btn'} onClick={() => { setDraft(group.question || ''); setEditQ(true); }}>
              {group.question ? 'עריכה' : 'כתיבת שאלת החקר'}
            </button>
            {history.length > 0 && <button className="btn quiet" onClick={() => setShowHistory(true)}>גרסאות קודמות ({history.length})</button>}
          </div>}
        </section>

        <div className="row">
          <span className="label">בקבוצה:</span>
          {members.map((m) => (
            <span key={m.id} className="row" style={{ gap: 6, padding: '4px 10px 4px 4px', borderRadius: 999, background: 'var(--surface)', boxShadow: '0 0 0 1px var(--divider)', fontSize: 14 }}>
              <span aria-hidden="true" className="avatar" style={{ width: 24, height: 24, fontSize: 11, cursor: 'default' }}>{initials(m.name)}</span>{m.name}
            </span>
          ))}
        </div>

        <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2>מה פתוח עכשיו</h2>
          <div className="grid3">
            <article className={open ? 'card primary' : 'card'}>
              <h3>בניית המפה הקבוצתית</h3>
              <p>{open ? 'בניית המפה פתוחה.' : 'בניית המפה סגורה כרגע. היא נפתחת במפגש.'}</p>
              {workOpen && ready < 2 && <p className="muted">צריך לפחות 2 נקודות עניין לפני בניית המפה. יש לך {ready}.</p>}
              <Link to="/map" className={open ? 'btn' : 'btn secondary'} style={{ marginTop: 'auto' }}>כניסה למפה</Link>
            </article>
            <article className="card">
              <h3>האזור האישי</h3>
              {workOpen ? <>
                <p>{ready} נקודות עניין {newNote && <> · <span className="badge-note">הערה חדשה מהמרצה</span></>}</p>
                <Link to="/me" className="btn secondary" style={{ marginTop: 'auto' }}>לאזור האישי</Link>
              </> : <p>האזור האישי ייפתח במפגש.</p>}
            </article>
            <article className="card dashed">
              <h3>דוח הניתוח</h3>
              <p>דוח הניתוח עוד לא פורסם. הוא יפורסם כשיהיה מוכן.</p>
            </article>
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
