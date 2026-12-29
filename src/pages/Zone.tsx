import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { addDoc, collection, deleteDoc, doc, getDoc, onSnapshot, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { coursePath, useSession } from '../session';
import { sameName } from '../names';
import { FeedbackBanner, Dialog, Sentence, SignBadge, TopBar } from '../ui';
import { HelpLink } from '../helpCards';
import { LIMITS, SUGGESTED_TAGS, type Direction, type EndRef, type Sign, type ZoneCauseway, type ZonePoi } from '../types';

interface MapPoiLite { id: string; name: string }

function useZone() {
  const { user, group } = useSession();
  const [pois, setPois] = useState<ZonePoi[]>([]);
  const [causeways, setCauseways] = useState<ZoneCauseway[]>([]);
  const [mapPois, setMapPois] = useState<MapPoiLite[]>([]);
  useEffect(() => {
    if (!user) return;
    const a = onSnapshot(collection(db, coursePath, 'zones', user.uid, 'pois'), (s) =>
      setPois(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ZonePoi, 'id'>) })).sort((x, y) => (x.createdAt?.toMillis() || 0) - (y.createdAt?.toMillis() || 0))));
    const b = onSnapshot(collection(db, coursePath, 'zones', user.uid, 'causeways'), (s) =>
      setCauseways(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ZoneCauseway, 'id'>) }))));
    return () => { a(); b(); };
  }, [user?.uid]);
  useEffect(() => {
    if (!group) return;
    return onSnapshot(collection(db, coursePath, 'groups', group.id, 'pois'), (s) =>
      setMapPois(s.docs.map((d) => ({ id: d.id, name: (d.data().name as string) || '' }))));
  }, [group?.id]);
  const nameOf = (r: EndRef | null) => {
    if (!r) return '';
    if (r.kind === 'zone') return pois.find((p) => p.id === r.id)?.name || '';
    return mapPois.find((p) => p.id === r.id)?.name || '';
  };
  return { pois, causeways, mapPois, nameOf };
}

const hasNewNote = (p: ZonePoi) => !!p.instructorNote && (!p.noteSeenAt || (!!p.noteAt && p.noteAt.toMillis() > p.noteSeenAt.toMillis()));

/** S4 · האזור האישי · הרשימה */
export function MyZone() {
  const { pois, causeways, nameOf, mapPois } = useZone();
  const choosable = pois.filter((p) => !p.mapPoiId).length + mapPois.length;
  return (
    <>
      <TopBar />
      <main className="page narrow" style={{ gap: 14 }}>
        <FeedbackBanner />
        <div className="row between">
          <h1>נקודות העניין שלי</h1>
          <Link className="btn" to="/me/poi/new">+ נקודת עניין חדשה</Link>
        </div>
        <p>{pois.length} מוכנות. צריך לפחות 2 לבניית המפה.</p>
        {pois.length === 0 && <p className="muted">עוד אין כאן נקודות עניין. אפשר להתחיל ממשהו שראית או שמעת בארגון.</p>}
        {pois.map((p) => (
          <Link key={p.id} className="item" to={`/me/poi/${p.id}`}
            style={p.desiredDirection === 'up' ? { background: 'var(--plus-tint)' } : p.desiredDirection === 'down' ? { background: 'var(--minus-tint)' } : undefined}>
            <span className="row between">
              <span className="item-title" dir="auto">{p.name}</span>
              <span className="row">
                {p.mapPoiId && <span className="muted small">במפה</span>}
                {hasNewNote(p) && <span className="badge-note">הערה חדשה מהמנחה</span>}
              </span>
            </span>
            {p.explanation && <span className="muted" dir="auto" style={{ fontSize: 15 }}>{p.explanation}</span>}
          </Link>
        ))}
        <HelpLink id="poi">מה זו נקודת עניין טובה?</HelpLink>

        <div className="row between" style={{ marginTop: 18 }}>
          <h1>הקשרים הסיבתיים שלי</h1>
          {choosable >= 2
            ? <Link className="btn secondary" to="/me/causeway/new">+ קשר סיבתי חדש</Link>
            : <span className="btn secondary" aria-disabled="true">+ קשר סיבתי חדש</span>}
        </div>
        {choosable < 2 && <p className="muted">קשר סיבתי מחבר שתי נקודות עניין. אפשר להוסיף אותו כשיש לפחות שתיים לבחור מהן.</p>}
        {causeways.length === 0 && choosable >= 2 && <p className="muted">קשר סיבתי מחבר שתי נקודות עניין: כשאחת עולה, מה קורה לשנייה? אפשר להכין אותו כאן, ולהוסיף למפה בתור שלך.</p>}
        {causeways.map((c) => (
          <Link key={c.id} className="item" to={`/me/causeway/${c.id}`}>
            <span className="item-title row" style={{ gap: 8 }}>
              <SignBadge sign={c.sign} /><span><Sentence from={nameOf(c.from)} to={nameOf(c.to)} sign={c.sign} /></span>
            </span>
            {c.why && <span className="muted" dir="auto" style={{ fontSize: 15 }}>{c.why}</span>}
            {c.mapCausewayId && <span className="muted small">במפה</span>}
          </Link>
        ))}
        <HelpLink id="causeway">מה זה קשר סיבתי טוב?</HelpLink>
      </main>
    </>
  );
}

/** S4 · נקודת עניין */
export function PoiEdit() {
  const { id } = useParams();
  const zone = useZone();
  const isNew = !id || id === 'new';
  const { user, isInstructor } = useSession();
  const nav = useNavigate();
  // opened from the map on my turn: go straight back to the map after saving
  const from = new URLSearchParams(useLocation().search).get('from');
  const back = from === 'map' ? '/map' : from === 'demo' ? '/demo' : '/me';
  const [p, setP] = useState<Partial<ZonePoi>>({ name: '', explanation: '', tags: [], measure: '', desiredDirection: null });
  const [loaded, setLoaded] = useState(isNew);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [ownTag, setOwnTag] = useState('');
  const [addingTag, setAddingTag] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const [onMapMsg, setOnMapMsg] = useState(false);
  const [saved, setSaved] = useState(false);
  const [noteOpen, setNoteOpen] = useState(true);

  const ref = user && !isNew ? doc(db, coursePath, 'zones', user.uid, 'pois', id!) : null;
  useEffect(() => {
    if (!ref) return;
    getDoc(ref).then((s) => {
      if (s.exists()) {
        const d = s.data() as ZonePoi;
        setP(d);
        if (hasNewNote(d) && !isInstructor) updateDoc(ref, { noteSeenAt: serverTimestamp() });
      }
      setLoaded(true);
    });
  }, [id, user?.uid]); // eslint-disable-line react-hooks/exhaustive-deps

  const sameOnMap = zone.mapPois.some((m) => sameName(m.name, p.name) && m.id !== p.mapPoiId);
  const tags = p.tags || [];
  const allTags = useMemo(() => Array.from(new Set([...SUGGESTED_TAGS, ...tags])), [tags]);
  const toggleTag = (t: string) => setP({ ...p, tags: tags.includes(t) ? tags.filter((x) => x !== t) : [...tags, t] });
  const setDir = (d: Direction) => setP({ ...p, desiredDirection: p.desiredDirection === d ? null : d });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const errs: Record<string, string> = {};
    const name = (p.name || '').trim();
    if (!name) errs.name = 'חסר שם קצר.';
    else if (name.length > LIMITS.name) errs.name = 'השם ארוך מדי: מושג אחד, עד 40 תווים.';
    else if (zone.pois.some((x) => x.id !== id && sameName(x.name, name))) errs.name = 'כבר יש לך נקודת עניין בשם הזה.';
    if ((p.explanation || '').length > LIMITS.sentence) errs.explanation = 'משפט אחד מספיק, עד 140 תווים.';
    setErrors(errs);
    if (Object.keys(errs).length) {
      document.getElementById(Object.keys(errs)[0] === 'name' ? 'poi-name' : 'poi-expl')?.focus();
      return;
    }
    const data = { name, explanation: (p.explanation || '').trim(), tags, measure: (p.measure || '').trim(), desiredDirection: p.desiredDirection ?? null };
    if (isNew) {
      await addDoc(collection(db, coursePath, 'zones', user.uid, 'pois'), { ...data, mapPoiId: null, createdAt: serverTimestamp() });
      nav(back);
    } else {
      await updateDoc(ref!, data);
      setSaved(true);
      setTimeout(() => nav('/me'), 500);
    }
  };

  const remove = async () => {
    if (p.mapPoiId) { setOnMapMsg(true); return; }
    setConfirmDel(true);
  };

  if (!loaded) return null;
  return (
    <>
      <TopBar />
      <main className="page" style={{ maxWidth: 560, gap: 18 }}>
        <Link to={back} style={{ textDecoration: 'none' }}>→ {back === '/me' ? 'חזרה לרשימה' : 'חזרה למפה'}</Link>
        <h1>{isNew ? 'נקודת עניין חדשה' : 'נקודת עניין'}</h1>
        {p.instructorNote && (noteOpen ? (
          <div className="voice" style={{ position: 'relative', paddingInlineEnd: 44 }}>
            <strong>הערה מהמנחה</strong><span dir="auto">{p.instructorNote}</span>
            <button type="button" aria-label="סגירת ההערה" onClick={() => setNoteOpen(false)}
              style={{ position: 'absolute', insetInlineEnd: 6, top: 6, width: 36, height: 36, border: 0, background: 'transparent', color: 'var(--purple)', fontSize: 22, cursor: 'pointer', borderRadius: 4 }}>×</button>
          </div>
        ) : (
          <button type="button" className="link-btn" style={{ alignSelf: 'flex-start', color: 'var(--purple)' }} onClick={() => setNoteOpen(true)}>הצגת ההערה מהמנחה</button>
        ))}
        <form onSubmit={submit} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <label className="field">שם קצר
            <input id="poi-name" dir="auto" value={p.name || ''} maxLength={60} aria-invalid={!!errors.name} aria-describedby="poi-name-hint poi-name-err" required
              onChange={(e) => setP({ ...p, name: e.target.value })} />
            <span className="hint" id="poi-name-hint">מושג אחד, שיכול לעלות או לרדת. בלי שיפוט. · עד 40 תווים</span>
            {errors.name && <span className="error" id="poi-name-err">{errors.name}</span>}
            {!errors.name && sameOnMap && <span className="hint" role="status">נקודת עניין בשם הזה כבר במפה הקבוצתית. אפשר לחבר אליה קשרים סיבתיים מכאן.</span>}
          </label>
          <label className="field">הסבר במשפט
            <textarea id="poi-expl" dir="auto" rows={2} value={p.explanation || ''} aria-invalid={!!errors.explanation} aria-describedby="poi-expl-hint poi-expl-err"
              onChange={(e) => setP({ ...p, explanation: e.target.value })} />
            <span className="hint" id="poi-expl-hint">מה בדיוק עולה או יורד?</span>
            {errors.explanation && <span className="error" id="poi-expl-err">{errors.explanation}</span>}
          </label>

          <fieldset style={{ border: 0, margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <legend style={{ padding: 0, fontWeight: 600 }}>כיוון רצוי <span className="hint">(לא חובה)</span></legend>
            <div className="row">
              <button type="button" className="chip up" aria-pressed={p.desiredDirection === 'up'} onClick={() => setDir('up')}>נרצה יותר</button>
              <button type="button" className="chip down" aria-pressed={p.desiredDirection === 'down'} onClick={() => setDir('down')}>נרצה פחות</button>
              <button type="button" className="chip" aria-pressed={p.desiredDirection === 'depends'} onClick={() => setDir('depends')}>תלוי במצב</button>
            </div>
            <span className="hint">למשל: מלכידות הצוות נרצה יותר. מעומס קוגניטיבי נרצה פחות. במפה, הנקודה תופיע בירוק או באדום. השם עצמו נשאר בלי שיפוט.</span>
          </fieldset>

          <fieldset style={{ border: 0, margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <legend style={{ padding: 0, fontWeight: 600 }}>תגיות <span className="hint">(אפשר לבחור כמה)</span></legend>
            <div className="row">
              {allTags.map((t) => <button type="button" key={t} className="chip" aria-pressed={tags.includes(t)} onClick={() => toggleTag(t)}>{t}</button>)}
              {addingTag ? (
                <span className="row">
                  <input aria-label="תגית משלי" value={ownTag} onChange={(e) => setOwnTag(e.target.value)} style={{ minHeight: 36, padding: '0 10px', border: '1px solid var(--faded-line)', borderRadius: 4 }} />
                  <button type="button" className="btn quiet" onClick={() => { const t = ownTag.trim(); if (t) setP({ ...p, tags: [...tags, t] }); setOwnTag(''); setAddingTag(false); }}>הוספה</button>
                </span>
              ) : (
                <button type="button" className="chip" style={{ borderStyle: 'dashed' }} onClick={() => setAddingTag(true)}>+ תגית משלי</button>
              )}
            </div>
          </fieldset>

          <details open={!!p.measure}>
            <summary style={{ cursor: 'pointer', fontWeight: 600 }}>איך מודדים? (לא חובה)</summary>
            <label className="field" style={{ marginTop: 8 }}>
              <span className="sr-only">איך מודדים?</span>
              <input value={p.measure || ''} onChange={(e) => setP({ ...p, measure: e.target.value })} />
              <span className="hint">סקר, מספר, תצפית. גם ניחוש טוב עוזר.</span>
            </label>
          </details>

          <div className="row between" style={{ paddingTop: 6 }}>
            <span className="row">
              <button className="btn" type="submit" style={{ padding: '0 28px' }}>שמירה</button>
              {saved && <span className="status-line" role="status"><span className="dot" />נשמר</span>}
            </span>
            {!isNew && <button type="button" className="link-btn" style={{ color: 'var(--text-2)' }} onClick={remove}>מחיקה</button>}
          </div>
          {onMapMsg && <p className="muted" role="status">״{p.name}״ כבר במפה הקבוצתית, ולכן אי אפשר למחוק אותה מכאן.</p>}
        </form>
      </main>
      {confirmDel && (
        <Dialog title={`למחוק את ״${p.name}״?`} onClose={() => setConfirmDel(false)}>
          <p>אי אפשר לבטל.</p>
          <div className="row">
            <button className="btn" onClick={async () => { await deleteDoc(ref!); nav('/me'); }}>מחיקה</button>
            <button className="btn quiet" onClick={() => setConfirmDel(false)}>ביטול</button>
          </div>
        </Dialog>
      )}
    </>
  );
}

/** Two groups of POIs: "שלי" and "במפה הקבוצתית", sorted by name. */
function PoiSelect({ id, label, value, onChange, exclude, zone }: {
  id: string; label: string; value: EndRef | null; onChange: (r: EndRef | null) => void; exclude: EndRef | null;
  zone: ReturnType<typeof useZone>;
}) {
  const key = (r: EndRef | null) => (r ? `${r.kind}:${r.id}` : '');
  const mine = zone.pois.filter((p) => !p.mapPoiId).sort((a, b) => a.name.localeCompare(b.name, 'he'));
  const onMap = [...zone.mapPois].sort((a, b) => a.name.localeCompare(b.name, 'he'));
  return (
    <label className="field" htmlFor={id}>{label}
      <select id={id} value={key(value)} onChange={(e) => {
        const [kind, rid] = e.target.value.split(':');
        onChange(rid ? { kind: kind as EndRef['kind'], id: rid } : null);
      }}>
        <option value="">בחירה…</option>
        <optgroup label="שלי">
          {mine.filter((p) => key(exclude) !== `zone:${p.id}`).map((p) => <option key={p.id} value={`zone:${p.id}`}>{p.name}</option>)}
        </optgroup>
        <optgroup label="במפה הקבוצתית">
          {onMap.filter((p) => key(exclude) !== `map:${p.id}`).map((p) => <option key={p.id} value={`map:${p.id}`}>{p.name}</option>)}
        </optgroup>
      </select>
    </label>
  );
}

/** S4 · קשר סיבתי */
export function CausewayEdit() {
  const { id } = useParams();
  const isNew = !id || id === 'new';
  const { user } = useSession();
  const nav = useNavigate();
  const zone = useZone();
  const [c, setC] = useState<Partial<ZoneCauseway>>({ from: null, to: null, sign: '+', why: '' });
  const [loaded, setLoaded] = useState(isNew);
  const [error, setError] = useState('');
  const [confirmDel, setConfirmDel] = useState(false);
  const ref = user && !isNew ? doc(db, coursePath, 'zones', user.uid, 'causeways', id!) : null;

  useEffect(() => {
    if (!ref) return;
    getDoc(ref).then((s) => { if (s.exists()) setC(s.data() as ZoneCauseway); setLoaded(true); });
  }, [id, user?.uid]); // eslint-disable-line react-hooks/exhaustive-deps

  const choosable = zone.pois.filter((p) => !p.mapPoiId).length + zone.mapPois.length;
  const fromName = zone.nameOf(c.from || null);
  const toName = zone.nameOf(c.to || null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!c.from || !c.to || (c.from.kind === c.to.kind && c.from.id === c.to.id)) { setError('קשר סיבתי מחבר שתי נקודות עניין שונות.'); return; }
    if ((c.why || '').length > LIMITS.sentence) { setError('משפט אחד מספיק, עד 140 תווים.'); return; }
    const dup = zone.causeways.some((x) => x.id !== id && x.from?.id === c.from!.id && x.to?.id === c.to!.id);
    if (dup) { setError('הקשר הזה כבר קיים.'); return; }
    const data = { from: c.from, to: c.to, sign: c.sign as Sign, why: (c.why || '').trim() };
    if (isNew) await addDoc(collection(db, coursePath, 'zones', user.uid, 'causeways'), { ...data, mapCausewayId: null, createdAt: serverTimestamp() });
    else await updateDoc(ref!, data);
    nav('/me');
  };

  if (!loaded) return null;
  return (
    <>
      <TopBar />
      <main className="page" style={{ maxWidth: 560, gap: 18 }}>
        <Link to="/me" style={{ textDecoration: 'none' }}>→ חזרה לרשימה</Link>
        <h1>{isNew ? 'קשר סיבתי חדש' : 'קשר סיבתי'}</h1>
        {isNew && choosable < 2 ? <p>קשר סיבתי מחבר שתי נקודות עניין. אפשר להוסיף אותו כשיש לפחות שתיים לבחור מהן. <Link to="/me/poi/new">+ נקודת עניין חדשה</Link></p> : <form onSubmit={submit} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <PoiSelect id="cw-from" label="מה משפיע?" value={c.from || null} onChange={(r) => setC({ ...c, from: r })} exclude={c.to || null} zone={zone} />
          <fieldset style={{ border: 0, margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <legend style={{ padding: 0, fontWeight: 600 }}>איך?</legend>
            <div className="row">
              <button type="button" className="chip" aria-pressed={c.sign === '+'} onClick={() => setC({ ...c, sign: '+' })}>מגביר</button>
              <button type="button" className="chip" aria-pressed={c.sign === '-'} onClick={() => setC({ ...c, sign: '-' })}>מחליש</button>
            </div>
          </fieldset>
          <PoiSelect id="cw-to" label="על מה?" value={c.to || null} onChange={(r) => setC({ ...c, to: r })} exclude={c.from || null} zone={zone} />
          {fromName && toName && (
            <p className="card row" aria-live="polite" style={{ fontSize: 17, fontWeight: 700, color: 'var(--ink)' }}>
              <SignBadge sign={c.sign as Sign} /><span><Sentence from={fromName} to={toName} sign={c.sign as Sign} /></span>
            </p>
          )}
          <label className="field">למה? (משפט אחד)
            <textarea dir="auto" rows={2} value={c.why || ''} onChange={(e) => setC({ ...c, why: e.target.value })} />
          </label>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="row between">
            <button className="btn" type="submit" style={{ padding: '0 28px' }}>שמירה</button>
            {!isNew && !c.mapCausewayId && <button type="button" className="link-btn" style={{ color: 'var(--text-2)' }} onClick={() => setConfirmDel(true)}>מחיקה</button>}
          </div>
          <HelpLink id="causeway">מה זה קשר סיבתי טוב?</HelpLink>
        </form>}
      </main>
      {confirmDel && (
        <Dialog title="למחוק את הקשר?" onClose={() => setConfirmDel(false)}>
          <p>אי אפשר לבטל.</p>
          <div className="row">
            <button className="btn" onClick={async () => { await deleteDoc(ref!); nav('/me'); }}>מחיקה</button>
            <button className="btn quiet" onClick={() => setConfirmDel(false)}>ביטול</button>
          </div>
        </Dialog>
      )}
    </>
  );
}
