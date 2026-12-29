import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { collection, doc, onSnapshot, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';
import { db } from '../firebase';
import { coursePath, useSession } from '../session';
import { Dialog, TopBar } from '../ui';
import { groupTitle } from './Groups';
import type { Group } from '../types';
import { addAnswered, deadlineText, emptyMaps, feedbackClosed, FEEDBACK_PARTS, GIVING, givingGrade, givingPoints, meetAnswered, PART_RANGES, readMaps, round1, ITEM_COUNT, type MapAnswers, type Rating } from '../feedback';
import { emptyScores, FeedbackForm, firstMissing, scrollToItem, useSlowNotice } from '../FeedbackForm';
import { BothMaps, MapAnswersView, MapQuestions, MapViewer, useTeamMap } from '../FeedbackMaps';

export const rosterNames = (g: Group) => Object.values(g.roster || {}).sort((a, b) => a.localeCompare(b, 'he'));
/** a team counts as "presenting now" for this long after it was opened */
const NOW_MS = 25 * 60 * 1000;

interface Draft { scores: (number | null)[]; note: string; maps: MapAnswers; returned?: boolean }
const refs = (gid: string, uid: string) => ({ rating: doc(db, coursePath, 'feedback', gid, 'ratings', uid), draft: doc(db, coursePath, 'feedback', gid, 'drafts', uid) });

/** the maps sit beside the questions from this width (index.css) */
function useWide() {
  const q = '(min-width: 1080px)';
  const [w, setW] = useState(() => window.matchMedia(q).matches);
  useEffect(() => { const m = window.matchMedia(q); const f = () => setW(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, []);
  return w;
}

function useGroups() {
  const [groups, setGroups] = useState<Group[] | null>(null);
  useEffect(() => onSnapshot(collection(db, coursePath, 'groups'), (s) =>
    setGroups(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Group, 'id'>) })))), []);
  return groups;
}

/** re-render now and then, so "presenting now" and the deadline change without a refresh */
function useTick(ms = 30000) { const [, t] = useState(0); useEffect(() => { const i = setInterval(() => t((x) => x + 1), ms); return () => clearInterval(i); }, [ms]); }

/** S · המשוב להצגות: every team that presented, and where I stand with each */
export function Feedback() {
  const { course, member, user } = useSession();
  const groups = useGroups();
  useTick();
  const own = member?.groupId || null;
  const open = course?.feedbackOpen || [], opened = course?.feedbackOpened || [];
  const ids = opened.filter((g) => g !== own);
  const [ratings, setRatings] = useState<Record<string, Rating | null>>({});
  const [drafts, setDrafts] = useState<Record<string, Draft | null>>({});
  const key = ids.join(',');
  useEffect(() => {
    if (!user) return;
    const subs = ids.flatMap((g) => { const r = refs(g, user.uid); return [
      onSnapshot(r.rating, (s) => setRatings((x) => ({ ...x, [g]: s.exists() ? { uid: user.uid, ...(s.data() as Omit<Rating, 'uid'>) } : null })), () => {}),
      onSnapshot(r.draft, (s) => setDrafts((x) => ({ ...x, [g]: s.exists() ? (s.data() as Draft) : null })), () => {}),
    ]; });
    return () => subs.forEach((u) => u());
  }, [key, user?.uid]); // eslint-disable-line react-hooks/exhaustive-deps

  const closed = feedbackClosed(course);
  const now = course?.feedbackNow && Date.now() - course.feedbackNow.at < NOW_MS && open.includes(course.feedbackNow.id) ? course.feedbackNow.id : null;
  const order = [...ids].sort((a, b) => (b === now ? 1 : 0) - (a === now ? 1 : 0));
  const points = Object.fromEntries(ids.flatMap((g) => { const r = ratings[g]; return r ? [[g, givingPoints(readMaps(r.maps), !!own, { meet: r.voidMeet, add: r.voidAdd })]] : []; }));
  const mine = givingGrade(own, opened, points);

  return (
    <>
      <TopBar />
      <main className="page narrow">
        <h1>משוב להצגות</h1>
        {closed ? <p>ההגשה נסגרה.</p> : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <p>אפשר לתת משוב בשיעור, או אחרי צפייה בהקלטה.</p>
            <p>המשובים שממלאים נשמרים בחשבון שלך.<br />אפשר לעצור, לערוך ולהמשיך, עד ההגשה.</p>
            <p><strong>יש ללחוץ על כפתור ההגשה כדי שהמשוב שלך יעבור ממצב טיוטה להגשה שתיחשב לציון.</strong></p>
            <p>ההגשה עד <strong>{deadlineText(course)}</strong>.</p>
          </div>
        )}
        {now === own && own && <p className="voice" role="status">הצוות שלך מציג עכשיו. בהצלחה!</p>}
        {!groups ? <p className="muted" role="status">טוען…</p> : order.length === 0 ? (
          <section className="card"><p>המשוב ייפתח כשהצוות הבא יתחיל להציג. אפשר להשאיר את הדף פתוח, והוא יתעדכן לבד.</p></section>
        ) : <>
          <h2 style={{ fontSize: 21, margin: '6px 0 -8px' }}>{closed ? 'הצוותים שהציגו' : 'צוותים פתוחים למשוב'}</h2>
          {order.map((id) => {
            const g = groups.find((x) => x.id === id); if (!g) return null;
            const r = ratings[id], d = drafts[id], can = open.includes(id) && !closed;
            const st = r ? ['הוגש', 'on'] : d ? [d.returned ? 'הוחזר לעריכה' : 'טיוטה', 'draft'] : ['עוד לא התחלתי', ''];
            return (
              <article key={id} className="fb-team" style={id === now ? { boxShadow: '0 0 0 2px var(--action)' } : undefined}>
                <div style={{ flex: 1, minWidth: 200 }}>
                  {id === now && <span className="fb-now">הצוות שמציג עכשיו</span>}
                  <h3 style={{ margin: 0, fontSize: 19 }}>{groupTitle(g)}</h3>
                  <p className="muted small"><bdi>{rosterNames(g).join(', ')}</bdi></p>
                  <p className="small"><span className={`fb-status ${st[1]}`}>{st[0]}</span>{r && <> · {points[id]} נקודות</>}</p>
                </div>
                {r || can ? <Link className={r ? 'btn quiet' : 'btn'} to={`/feedback/${id}`}>{r ? 'מה הגשתי' : d ? 'המשך' : 'למשוב'}</Link> : <span className="muted small">סגור</span>}
              </article>
            );
          })}
          <section className="card" aria-labelledby="fb-mine">
            <h2 id="fb-mine">הציון שלך על מתן משוב, עד עכשיו</h2>
            <p><strong className="big">{round1(mine.grade) || '0'}</strong> מתוך 100 · הוגש ל־{mine.rated} צוותים מתוך {mine.of} צוותים שהציגו</p>
          </section>
        </>}
      </main>
    </>
  );
}

/** S · המשוב לצוות אחד: the form, the draft, the submission, and what was submitted */
export function FeedbackForTeam() {
  const { gid = '' } = useParams();
  const { course, member, user } = useSession();
  const groups = useGroups();
  useTick();
  const own = member?.groupId || null;
  const team = groups?.find((g) => g.id === gid);
  const [rating, setRating] = useState<Rating | null | undefined>(undefined);
  useEffect(() => { setRating(undefined); if (!user) return; return onSnapshot(refs(gid, user.uid).rating, (s) => setRating(s.exists() ? { uid: s.id, ...(s.data() as Omit<Rating, 'uid'>) } : null), () => setRating(null)); }, [gid, user?.uid]);
  const back = <Link className="btn quiet" to="/feedback">כל הצוותים</Link>;
  const can = (course?.feedbackOpen || []).includes(gid) && gid !== own && !feedbackClosed(course);
  if (!groups || rating === undefined || !user) return <><TopBar /><main className="page"><p className="muted" role="status">טוען…</p></main></>;
  if (!team || (!rating && !can)) return <><TopBar /><main className="page narrow"><h1>משוב להצגות</h1><p>{gid === own && team ? 'זה הצוות שלך. המשוב הוא לצוותים האחרים.' : feedbackClosed(course) ? 'ההגשה נסגרה. מה שנשאר בטיוטה לא הוגש.' : 'המשוב לצוות הזה לא פתוח עכשיו. מה שכתבת נשאר בטיוטה.'}</p>{back}</main></>;
  if (rating) return (
    <><TopBar /><main className="page narrow">
      <h1>{groupTitle(team)}</h1>
      <p className="fb-done" role="status">המשוב הוגש. תודה!</p>
      <div className="row"><Link className="btn" to="/feedback">לצוותים האחרים</Link></div>
      <Submitted r={rating} hasTeam={!!own} />
    </main></>
  );
  return <Write key={gid} team={team} uid={user.uid} raterName={member?.name || user.displayName || ''} own={own} />;
}

function Submitted({ r, hasTeam }: { r: Rating; hasTeam: boolean }) {
  return (
    <section className="card">
      {FEEDBACK_PARTS.map((p, i) => <div key={p.title} className="fb-answer"><strong>{p.title}</strong>
        {p.items.map((t, k) => <span key={t} className="fb-given"><span>{t}</span><b>{r.scores[PART_RANGES[i][0] + k]}</b></span>)}</div>)}
      <MapAnswersView m={readMaps(r.maps)} hasTeam={hasTeam} />
      {(r.voidMeet || r.voidAdd) && <p className="muted">המנחה סימנה {r.voidMeet && r.voidAdd ? 'ששתי התשובות על המפות לא נספרות' : 'שתשובה אחת על המפות לא נספרת'} בציון.</p>}
      {r.note && <div className="fb-answer"><strong>הערות לצוות</strong><span dir="auto" style={{ whiteSpace: 'pre-wrap' }}>{r.note}</span></div>}
      <p className="muted small">נפלה טעות? אפשר לבקש מהמנחה להחזיר את המשוב לעריכה.</p>
    </section>
  );
}

function Write({ team, uid, raterName, own }: { team: Group; uid: string; raterName: string; own: string | null }) {
  const { group } = useSession();
  const wide = useWide();
  const nav = useNavigate();
  // two steps: the ratings, then the maps. In the address, so the phone's back button goes from the maps to the ratings.
  const [params, setParams] = useSearchParams();
  const step = params.get('step') === '2' ? 2 : 1;
  const { state } = useLocation() as { state: { inForm?: boolean } | null };
  // going back inside the form uses the history, so the phone's back button never leads forward again
  const toRatings = () => { if (state?.inForm) nav(-1); else setParams({}, { replace: true }); };
  const goTo = (n: 1 | 2) => { void flush(); setErr(''); if (n === 2) setParams({ step: '2' }, { state: { inForm: true } }); else toRatings(); window.scrollTo(0, 0); };
  // the full-screen map is in the address too: the phone's back button closes it and stays in the questions
  const mapParam = params.get('map');
  const mapOpen = step === 2 && !wide && (mapParam === 'theirs' || mapParam === 'ours') ? mapParam : null;
  const setMapOpen = (m: 'theirs' | 'ours') => setParams({ step: '2', map: m }, { state: { inForm: true } });
  const closeMap = () => { if (state?.inForm) nav(-1); else setParams({ step: '2' }, { replace: true }); };
  const [d, setD] = useState<Draft>(() => ({ scores: emptyScores(), note: '', maps: emptyMaps() }));
  const [loaded, setLoaded] = useState(false);
  const [saveState, setSaveState] = useState<'' | 'saving' | 'saved' | 'failed'>('');
  const [showMissing, setShowMissing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const slow = useSlowNotice(busy);
  const theirMap = useTeamMap(team.id);
  const ownMap = useTeamMap(own);
  const theirs = { map: theirMap, name: groupTitle(team) };
  const ours = own && group ? { map: ownMap, name: groupTitle(group) } : null;

  // the draft lives in the account, so it continues on another device. Changes not saved yet win over what arrives.
  const latest = useRef(d); const dirty = useRef(false); const sent = useRef(false); const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => onSnapshot(refs(team.id, uid).draft, (s) => {
    if (s.exists() && !dirty.current) {
      const x = s.data() as Partial<Draft>;
      const next = { scores: Array.isArray(x.scores) && x.scores.length === ITEM_COUNT ? x.scores : emptyScores(), note: x.note || '', maps: readMaps(x.maps), returned: x.returned };
      latest.current = next; setD(next);
    }
    setLoaded(true);
  }, () => setLoaded(true)), [team.id, uid]);
  const flush = useCallback(() => {
    clearTimeout(timer.current);
    if (!dirty.current || sent.current) return Promise.resolve(true);
    dirty.current = false; setSaveState('saving');
    const { scores, note, maps, returned } = latest.current;
    return setDoc(refs(team.id, uid).draft, { scores, note, maps, ...(returned ? { returned: true } : {}), updatedAt: serverTimestamp() })
      .then(() => { if (!dirty.current) setSaveState('saved'); return true; }, () => { dirty.current = true; setSaveState('failed'); return false; });
  }, [team.id, uid]);
  useEffect(() => {
    const hide = () => { if (document.visibilityState === 'hidden') flush(); };
    document.addEventListener('visibilitychange', hide);
    return () => { document.removeEventListener('visibilitychange', hide); void flush(); };
  }, [flush]);
  const change = (x: Partial<Draft>) => {
    const next = { ...latest.current, ...x }; latest.current = next; setD(next); setErr('');
    dirty.current = true; setSaveState('saving'); clearTimeout(timer.current); timer.current = setTimeout(flush, 800);
  };

  // save as a draft and go back to the list. With no connection the draft waits on the device, so don't wait for it forever.
  const saveDraft = async () => {
    setErr('');
    const ok = await Promise.race([flush(), new Promise<boolean>((done) => setTimeout(() => done(true), 3000))]);
    if (ok) nav('/feedback'); else { setConfirm(false); setErr('הטיוטה לא נשמרה. התשובות נשארו כאן. אפשר לבדוק את החיבור ולנסות שוב.'); }
  };
  const left = d.scores.filter((x) => x == null).length;
  const ask = () => {
    const miss = firstMissing(d.scores);
    if (miss >= 0) { setShowMissing(true); setErr(left === 1 ? 'חסר עוד מספר אחד. הוא מסומן למעלה.' : `חסרים עוד ${left} מספרים. הם מסומנים למעלה.`); toRatings(); setTimeout(() => scrollToItem(miss), 150); return; }
    setErr(''); setConfirm(true);
  };
  const submit = async () => {
    setBusy(true); setErr(''); clearTimeout(timer.current); sent.current = true;
    try {
      const b = writeBatch(db); const r = refs(team.id, uid); const { scores, note, maps } = latest.current;
      b.set(r.rating, { scores, note: note.trim(), maps, raterName, raterGroupId: own, submittedAt: serverTimestamp() });
      b.delete(r.draft);
      await b.commit();
      if (state?.inForm) nav(-1);
    } catch { sent.current = false; dirty.current = true; setConfirm(false); setErr('המשוב לא הוגש. התשובות נשארו כאן. אפשר לבדוק את החיבור ולנסות שוב.'); setBusy(false); }
  };
  const closeConfirm = useCallback(() => setConfirm(false), []);
  useEffect(() => { if (step === 1) setConfirm(false); }, [step]);
  const pts = givingPoints(d.maps, !!own);
  const lacks = [own && !meetAnswered(d.maps) && `"איפה המפות נפגשות" (${GIVING.meet} נקודות)`, !addAnswered(d.maps) && `"מה יכול להעשיר את המפה" (${own ? GIVING.add : GIVING.meet + GIVING.add} נקודות)`].filter(Boolean) as string[];
  if (!loaded) return <><TopBar /><main className="page"><p className="muted" role="status">טוען…</p></main></>;
  const names = rosterNames(team);
  return (
    <>
      <TopBar />
      <main className="page fb-write">
        <div className="fb-col">
          <div className="row between"><h1>{groupTitle(team)}</h1><Link className="btn quiet" to="/feedback">כל הצוותים</Link></div>
          {names.length > 0 && <p className="muted"><bdi>{names.join(', ')}</bdi></p>}
          {d.returned && <p className="voice" role="status">המנחה החזירה את המשוב הזה לעריכה. אחרי התיקון צריך להגיש שוב.</p>}
          <div className="row between">
            <p className="fb-step">דף {step} מתוך 2: {step === 1 ? 'דירוג ההצגה' : own ? 'שתי שאלות על המפות' : 'שאלה על המפה'}</p>
            {step === 1 && <span className="muted small">דורגו {ITEM_COUNT - left} מתוך {ITEM_COUNT}</span>}
            {step === 2 && <button className="link-btn" onClick={() => goTo(1)}><span aria-hidden="true">→</span> לדף הקודם</button>}
          </div>
          {step === 1
            ? <FeedbackForm question={team.question} scores={d.scores} note={d.note} showMissing={showMissing} onScores={(scores) => change({ scores })} onNote={(note) => change({ note })}
                noteLabel="הערות לצוות: מה היה חזק, ומה נשאר לך פתוח" />
            : <MapQuestions value={d.maps} onChange={(maps) => change({ maps })} theirs={theirs} ours={ours} onOpen={wide ? undefined : setMapOpen} />}
          <div className="fb-actions">
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              {/* like turning a page: saving on the right and quiet, going on at the left */}
              <button className="btn quiet fb-draftbtn" onClick={saveDraft}>שמירה כטיוטה</button>
              {step === 2 && <button className="btn quiet fb-mapbtn" onClick={() => setMapOpen('theirs')}>המפות</button>}
              {step === 1 ? <button className="btn fb-next" onClick={() => goTo(2)}>לדף הבא <span aria-hidden="true">←</span></button>
                : <button className="btn fb-next" onClick={ask}>הגשת המשוב</button>}
            </div>
            {err && <p className="error" role="alert">{err}</p>}
            <p className={saveState === 'failed' ? 'error' : 'muted small'} role="status">{saveState === 'saving' ? 'שומר טיוטה…' : saveState === 'saved' ? 'הטיוטה נשמרה' : saveState === 'failed' ? 'הטיוטה לא נשמרה. כדאי להשאיר את הדף פתוח ולבדוק את החיבור.' : step === 1 ? 'רק המנחה רואה את הדירוג ואת ההערות.' : 'התשובות על המפות יעברו גם לצוות, בלי שמות.'}</p>
          </div>
        </div>
        {wide && <aside className="fb-side" aria-label="המפות"><BothMaps theirs={theirs} ours={ours} /></aside>}
      </main>
      {mapOpen && <div className="fb-full" role="dialog" aria-modal="true" aria-label="המפות"><div className="row between"><strong>המפות</strong><button className="btn" autoFocus onClick={closeMap}>חזרה לשאלות</button></div><MapViewer theirs={theirs} ours={ours} start={mapOpen} /></div>}
      {confirm && (
        <Dialog title={`להגיש את המשוב ל${groupTitle(team)}?`} onClose={closeConfirm}>
          <p>הניקוד על המשוב הזה: <strong>{pts} מתוך 100</strong>.</p>
          {lacks.length > 0 && <p>עוד לא ענית על {lacks.join(' ועל ')}. אפשר לחזור ולהשלים.</p>}
          <p>אחרי ההגשה אי אפשר לשנות.</p>
          {busy && slow && <p className="muted" role="status">החיבור איטי. כדאי להשאיר את הדף פתוח עוד רגע.</p>}
          <div className="row"><button className="btn" disabled={busy} onClick={submit}>{busy ? 'מגיש…' : 'הגשה'}</button><button className="btn secondary" disabled={busy} onClick={saveDraft}>שמירה כטיוטה</button><button className="btn quiet" disabled={busy} onClick={closeConfirm}>חזרה לשאלות</button></div>
        </Dialog>
      )}
    </>
  );
}
