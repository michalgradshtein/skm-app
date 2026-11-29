import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { collection, deleteDoc, doc, getDocs, onSnapshot, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db, INSTRUCTOR_EMAIL } from '../firebase';
import { coursePath, useSession } from '../session';
import { usePresence } from '../presence';
import { Dialog, TopBar } from '../ui';
import { groupTitle } from './Groups';
import { MapPage } from './MapPage';
import { ReportPage } from './Report';
import type { Group, Member, ZonePoi } from '../types';
import type { PlayState } from '../play';

function useGroups() {
  const [groups, setGroups] = useState<Group[]>([]);
  useEffect(() => onSnapshot(collection(db, coursePath, 'groups'), (s) =>
    setGroups(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Group, 'id'>) })).sort((a, b) => a.number - b.number))), []);
  return groups;
}
function useMembers() {
  const [members, setMembers] = useState<Member[]>([]);
  useEffect(() => onSnapshot(collection(db, coursePath, 'members'), (s) =>
    setMembers(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Member, 'id'>) })).filter((m) => !m.removed && (m.email || '').toLowerCase() !== INSTRUCTOR_EMAIL))), []);
  return members;
}

function GroupCard({ g, members, online }: { g: Group; members: Member[]; online: Set<string> }) {
  const [st, setSt] = useState<PlayState | null>(null);
  useEffect(() => onSnapshot(doc(db, coursePath, 'groups', g.id, 'play', 'state'), (s) => setSt(s.exists() ? (s.data() as PlayState) : null)), [g.id]);
  const mine = members.filter((m) => m.groupId === g.id);
  const here = mine.filter((m) => online.has(m.id)).length;
  const turn = mine.find((m) => m.id === st?.currentUid)?.name;
  return (
    <article className="card">
      <h2 style={{ fontSize: 18 }}>{groupTitle(g)}</h2>
      <span>כאן {here} מתוך {mine.length}{turn ? ` · התור של ${turn}` : ''}</span>
      <span className="small">ניקוד: <strong style={{ color: 'var(--ink)' }}>{g.score ?? 0}</strong></span>
      {st?.latestDiscussion && <div className="voice small"><span className="voice-title" style={{ fontWeight: 700 }}>שאלה אחרונה לדיון:</span>״{st.latestDiscussion.text}״</div>}
      <div className="row" style={{ marginTop: 'auto' }}><Link className="btn secondary" to={`/admin/map/${g.id}`}>פתיחת המפה</Link><Link className="btn quiet" to={`/admin/report/${g.id}`}>הדוח</Link></div>
    </article>
  );
}

/** I3 · תצוגה חיה */
export function Live() {
  const { course } = useSession();
  const groups = useGroups().filter((g) => !g.isDemo);
  const members = useMembers();
  const presence = usePresence();
  const online = new Set(Object.entries(presence).filter(([, p]) => p.online && p.view === 'map').map(([id]) => id));
  const [confirmReset, setConfirmReset] = useState(false);

  const openDemo = async () => {
    let id = course?.demoGroupId;
    if (!id) {
      const ref = doc(collection(db, coursePath, 'groups'));
      await setDoc(ref, { number: 0, name: 'מפת תרגול', memberCount: 0, isDemo: true, question: 'איך שימוש בבינה מלאכותית בכתיבת הודעות משנה את האמון בצוות?', questionHistory: [], firstRoundDone: true, createdAt: serverTimestamp() });
      id = ref.id;
      await updateDoc(doc(db, coursePath), { demoGroupId: id });
    }
    window.open('/demo', '_blank');
  };
  const resetDemo = async () => {
    const id = course?.demoGroupId; if (!id) return;
    for (const sub of ['pois', 'causeways', 'play']) {
      const snap = await getDocs(collection(db, coursePath, 'groups', id, sub));
      await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
    }
    setConfirmReset(false);
  };

  return (
    <>
      <TopBar />
      <main className="page" style={{ maxWidth: 1100 }}>
        <div className="row between">
          <h1>תצוגה חיה</h1>
          <div className="row"><Link className="btn quiet" to="/admin">ניהול הקורס</Link><Link className="btn quiet" to="/admin/zones">האזורים האישיים</Link></div>
        </div>
        <div className="row">
          <button className="btn secondary" onClick={openDemo}>פתיחת מפת תרגול</button>
          {course?.demoGroupId && <button className="btn quiet" onClick={() => setConfirmReset(true)}>איפוס מפת התרגול</button>}
        </div>
        <div className="grid3">{groups.map((g) => <GroupCard key={g.id} g={g} members={members} online={online} />)}</div>
        <p className="muted">כאן רק צופים. כדי לכוון קבוצה, נכנסים לחדר שלה בזום.</p>
      </main>
      {confirmReset && (
        <Dialog title="לאפס?" onClose={() => setConfirmReset(false)}>
          <p>כל מה שבמפת התרגול יימחק.</p>
          <div className="row"><button className="btn" onClick={resetDemo}>איפוס</button><button className="btn quiet" onClick={() => setConfirmReset(false)}>ביטול</button></div>
        </Dialog>
      )}
    </>
  );
}

export function InstructorReport() {
  const { gid } = useParams();
  return <ReportPage groupIdProp={gid} />;
}

export function InstructorMap() {
  const { gid } = useParams();
  return <MapPage groupIdProp={gid} />;
}

/** I4 · האזורים האישיים */
export function Zones() {
  const members = useMembers();
  const groups = useGroups();
  const [q, setQ] = useState('');
  const [who, setWho] = useState<Member | null>(null);
  const [pois, setPois] = useState<ZonePoi[]>([]);
  // drafts: only the notes you are writing now; everything else shows the saved note
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [sentId, setSentId] = useState<string | null>(null);
  useEffect(() => {
    if (!who) return;
    setDrafts({});
    return onSnapshot(collection(db, coursePath, 'zones', who.id, 'pois'), (s) =>
      setPois(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ZonePoi, 'id'>) }))));
  }, [who?.id]);
  const valueOf = (p: ZonePoi) => drafts[p.id] ?? (p.instructorNote || '');
  const dirty = (p: ZonePoi) => drafts[p.id] !== undefined && drafts[p.id].trim() !== (p.instructorNote || '');
  const send = async (p: ZonePoi) => {
    if (!who) return;
    await updateDoc(doc(db, coursePath, 'zones', who.id, 'pois', p.id), { instructorNote: valueOf(p).trim(), noteAt: serverTimestamp() });
    setDrafts((d) => { const n = { ...d }; delete n[p.id]; return n; });
    setSentId(p.id); setTimeout(() => setSentId((x) => (x === p.id ? null : x)), 2500);
  };
  const shown = members.filter((m) => !q || m.name.includes(q)).sort((a, b) => a.name.localeCompare(b.name, 'he'));
  return (
    <>
      <TopBar />
      <main className="page" style={{ maxWidth: 1100 }}>
        <div className="row between"><h1>האזורים האישיים</h1><Link className="btn quiet" to="/admin/live">תצוגה חיה</Link></div>
        <div style={{ display: 'grid', gridTemplateColumns: '260px 1fr', gap: 20 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <label className="field">חיפוש<input placeholder="שם של סטודנט או סטודנטית" value={q} onChange={(e) => setQ(e.target.value)} /></label>
            {shown.map((m) => (
              <button key={m.id} className="btn quiet" aria-pressed={who?.id === m.id} style={{ justifyContent: 'space-between', ...(who?.id === m.id ? { borderColor: 'var(--action)', borderWidth: 2 } : {}) }} onClick={() => setWho(m)}>
                <span>{m.name}</span>{(() => { const g = groups.find((x) => x.id === m.groupId); return g ? <span className="small" style={{ color: 'var(--plus)', fontWeight: 600 }}>{groupTitle(g)}</span> : <span className="small" style={{ color: 'var(--alert)', fontWeight: 600 }}>בלי קבוצה</span>; })()}
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {!who && <p className="muted">בוחרים סטודנט או סטודנטית מהרשימה.</p>}
            {who && <>
              <h2>{who.name}</h2>
              {pois.length === 0 && <p className="muted">עוד אין נקודות עניין.</p>}
              {pois.map((p) => (
                <div key={p.id} className="card">
                  <strong style={{ color: 'var(--ink)' }}>{p.name}</strong>
                  {p.explanation && <span className="muted">{p.explanation}</span>}
                  <span className="small">{p.tags?.join(' · ')}{p.measure ? ` · איך מודדים: ${p.measure}` : ''}</span>
                  <label className="field" style={{ fontSize: 13 }}>הערה שלך<textarea dir="auto" rows={2} value={valueOf(p)} onChange={(e) => setDrafts({ ...drafts, [p.id]: e.target.value })} /></label>
                  <div className="row">
                    <button className="btn" disabled={!dirty(p)} onClick={() => send(p)}>{p.instructorNote && !valueOf(p).trim() ? 'מחיקת ההערה' : 'שליחת ההערה'}</button>
                    {sentId === p.id ? <span className="status-line" role="status"><span className="dot" />נשלחה</span>
                      : !dirty(p) && p.instructorNote ? <span className="muted small">{p.noteSeenAt && p.noteAt && p.noteSeenAt.toMillis() >= p.noteAt.toMillis() ? 'נקראה' : 'נשלחה, עוד לא נקראה'}</span>
                      : dirty(p) ? <span className="muted small">לא נשלחה עדיין</span> : null}
                  </div>
                </div>
              ))}
              <p className="muted small">הסטודנטים רואים את ההערה באזור האישי, ומחליטים אם לשנות.</p>
            </>}
          </div>
        </div>
      </main>
    </>
  );
}
