import { deadlineText, feedbackWaits } from './feedback';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, Link } from 'react-router-dom';
import { doc, onSnapshot, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from './firebase';
import { coursePath, useSession } from './session';
import type { Sign } from './types';

export function Mark({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 18 L12 6 L19 18 Z" fill="none" stroke="#1D3E45" strokeWidth={size > 30 ? 0.9 : 1.2} />
      <circle cx="12" cy="6" r="2.6" fill="#1D3E45" />
      <circle cx="5" cy="18" r="2.6" fill="#1D3E45" />
      <circle cx="19" cy="18" r="2.6" fill="#CAA16C" />
    </svg>
  );
}

export function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return parts.length > 1 ? `${parts[0][0]}״${parts[parts.length - 1][0]}` : (parts[0] || '?').slice(0, 2);
}

/** Am I invited to the practice map? (the instructor's list on the practice map's card) */
export function useDemoInvite(): boolean {
  const { course, user, isInstructor } = useSession();
  const [invited, setInvited] = useState(false);
  useEffect(() => {
    if (!course?.demoGroupId || !user || isInstructor) { setInvited(false); return; }
    return onSnapshot(doc(db, coursePath, 'groups', course.demoGroupId), (x) => setInvited(!!(x.data()?.demoPlayers as { uid: string }[] | undefined)?.some((p) => p.uid === user.uid)), () => setInvited(false));
  }, [course?.demoGroupId, user?.uid, isInstructor]);
  return invited;
}

export function TopBar({ minimal = false }: { minimal?: boolean }) {
  const { member, user, logOut, isInstructor, group, workOpen, course } = useSession();
  const invited = useDemoInvite();
  return (
    <header className="topbar">
      <Link to="/" className="brand"><Mark /><span className="brand-name">מיפוי ידע אסטרטגי</span></Link>
      {minimal ? (
        <span className="muted">השלכות הבינה המלאכותית על תקשורת בארגונים</span>
      ) : (
        <nav className="nav" aria-label="ניווט">
          {group && <NavLink to="/group">דף הקבוצה</NavLink>}
          {group && workOpen && <NavLink to="/me">האזור האישי</NavLink>}
          {/* from the first presentation on, also after the deadline: what I submitted and my grade stay reachable */}
          {!isInstructor && member && (course?.feedbackOpened || []).length > 0 && <NavLink to="/feedback">משוב</NavLink>}
          {group && <NavLink to="/map">המפה</NavLink>}
          {group && (course?.reportOn ? <NavLink to="/report">הדוח</NavLink> : <span aria-disabled="true">הדוח</span>)}
          {invited && <NavLink to="/demo">מפת תרגול</NavLink>}
          {!isInstructor && member && !member.groupId && <NavLink to="/groups">הקבוצות</NavLink>}
          {isInstructor && <NavLink to="/admin">ניהול</NavLink>}
        </nav>
      )}
      {user && !minimal && (
        <span className="row" style={{ gap: 12 }}>
        {!isInstructor && member && <NavLink to="/details" style={{ fontSize: 14 }}>הפרטים שלי</NavLink>}
        <button className="avatar" onClick={logOut} title="יציאה" aria-label={`${initials(member?.name || '')} · ${member?.name || ''} · יציאה`}>
          {initials(member?.name || user.displayName || '')}
        </button>
        </span>
      )}
    </header>
  );
}

/** "כש־X עולה, Y עולה." / "כש־X עולה, יש ירידה ב־Y." (copy deck, rule 5) */
export function Sentence({ from, to, sign }: { from: string; to: string; sign: Sign }) {
  return sign === '+'
    ? <>כש־<bdi>{from}</bdi> עולה, <bdi>{to}</bdi> עולה.</>
    : <>כש־<bdi>{from}</bdi> עולה, יש ירידה ב־<bdi>{to}</bdi>.</>;
}
export const sentenceText = (from: string, to: string, sign: Sign) =>
  sign === '+' ? `כש־${from} עולה, ${to} עולה.` : `כש־${from} עולה, יש ירידה ב־${to}.`;

export function SignBadge({ sign }: { sign: Sign }) {
  const plus = sign === '+';
  return (
    <span aria-hidden="true" style={{
      width: 18, height: 18, borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flex: '0 0 18px',
      fontSize: 13, fontWeight: 700, background: plus ? '#fff' : 'var(--minus)', color: plus ? 'var(--plus)' : '#fff',
      border: plus ? '1.5px solid var(--plus)' : 0,
    }}>{plus ? '+' : '−'}</span>
  );
}

/** Modal dialog: focus moves in, Escape closes, focus returns (spec 9). */
export function Dialog({ title, children, onClose, labelId = 'dlg-title' }: { title: ReactNode; children: ReactNode; onClose?: () => void; labelId?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const first = ref.current?.querySelector<HTMLElement>('button, a, input, textarea, select');
    first?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && onClose) onClose(); };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); prev?.focus(); };
  }, [onClose]);
  return (
    <div className="overlay">
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby={labelId} ref={ref}>
        <h2 id={labelId}>{title}</h2>
        {children}
      </div>
    </div>
  );
}

export function Loading() {
  return <div className="center-screen"><span className="muted" role="status">טוען…</span></div>;
}

/** The practice map's research question: the instructor writes or changes it. */
export function QuestionDialog({ groupId, current, onClose }: { groupId: string; current: string; onClose: () => void }) {
  const [q, setQ] = useState(current);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await updateDoc(doc(db, coursePath, 'groups', groupId), { question: q.trim(), questionUpdatedAt: serverTimestamp() }); onClose(); } finally { setBusy(false); }
  };
  return (
    <Dialog title="שאלת החקר של מפת התרגול" onClose={onClose} labelId="demo-q-h">
      <label className="field">שאלת החקר<textarea dir="auto" rows={3} maxLength={200} value={q} onChange={(e) => setQ(e.target.value)} /></label>
      <div className="row"><button className="btn" disabled={busy} onClick={save}>שמירה</button><button className="btn quiet" onClick={onClose}>ביטול</button></div>
    </Dialog>
  );
}

/** Peer feedback is each student's own, so its card is in the Individual Zone (and on the groups board for a student with no team), until the deadline. */
export function FeedbackBanner() {
  const { course, member } = useSession();
  if (!member || !feedbackWaits(course, member.groupId)) return null;
  return (
    <section className="card primary" aria-labelledby="fb-banner-h">
      <h2 id="fb-banner-h" style={{ margin: 0 }}>המשוב שלך להצגות</h2>
      <p>אפשר לתת משוב בשיעור או אחרי צפייה בהקלטה. מגישים עד {deadlineText(course)}.</p>
      <div className="row"><Link className="btn" to="/feedback">למשוב</Link></div>
    </section>
  );
}
