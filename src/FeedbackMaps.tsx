import { useEffect, useMemo, useRef, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from './firebase';
import { coursePath } from './session';
import type { MapCauseway, MapPoi } from './play';
import { MapCanvas, type MapCanvasHandle } from './MapCanvas';
import { starred as starOf, type GEdge } from './graph';
import { Sentence } from './ui';
import { LIMITS } from './types';
import { addParts, meetParts, type MapAnswers } from './feedback';

export interface TeamMap { pois: MapPoi[]; causeways: MapCauseway[]; state: 'loading' | 'ready' | 'blocked' }
/** a team's map for reading only: its POIs and causeways, nothing about turns or votes */
export function useTeamMap(gid: string | null | undefined): TeamMap {
  const [pois, setPois] = useState<MapPoi[] | null>(null);
  const [causeways, setCauseways] = useState<MapCauseway[] | null>(null);
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    setPois(null); setCauseways(null); setBlocked(false);
    if (!gid) return;
    const g = `${coursePath}/groups/${gid}`;
    const a = onSnapshot(collection(db, g, 'pois'), (s) => setPois(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MapPoi, 'id'>) }))), () => setBlocked(true));
    const b = onSnapshot(collection(db, g, 'causeways'), (s) => setCauseways(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MapCauseway, 'id'>) }))), () => setBlocked(true));
    return () => { a(); b(); };
  }, [gid]);
  return useMemo(() => ({ pois: pois || [], causeways: (causeways || []).filter((c) => c.status === 'accepted' || c.status === 'fog'), state: blocked ? 'blocked' : pois && causeways ? 'ready' : 'loading' }), [pois, causeways, blocked]);
}

/** The presenting team's map beside the questions, with a switch to the writer's own map. */
export function MapViewer({ theirs, ours, theirTitle }: { theirs: TeamMap; ours: TeamMap | null; theirTitle: string }) {
  const [which, setWhich] = useState<'theirs' | 'ours'>('theirs');
  const m = which === 'ours' && ours ? ours : theirs;
  return (
    <div className="fb-map">
      <div className="row" role="group" aria-label="איזו מפה?">
        <button type="button" className="chip" aria-pressed={which === 'theirs'} onClick={() => setWhich('theirs')}>{ours ? 'המפה שלהם' : theirTitle}</button>
        {ours && <button type="button" className="chip" aria-pressed={which === 'ours'} onClick={() => setWhich('ours')}>המפה שלנו</button>}
      </div>
      {m.state === 'loading' ? <p className="muted" role="status">טוען את המפה…</p>
        : m.state === 'blocked' ? <p className="muted">המפה לא נפתחת כרגע. אפשר לענות לפי ההצגה או ההקלטה.</p>
        : m.pois.length === 0 ? <p className="muted">אין עדיין נקודות עניין במפה הזו.</p>
        : <ReadMap key={which} map={m} />}
    </div>
  );
}

function ReadMap({ map }: { map: TeamMap }) {
  const canvas = useRef<MapCanvasHandle>(null);
  const [poi, setPoi] = useState<string | null>(null);
  const [edge, setEdge] = useState<string | null>(null);
  const pois = useMemo(() => map.pois.map((p) => ({ id: p.id, name: p.name, x: p.x, y: p.y, dir: p.desiredDirection })), [map.pois]);
  const edges = useMemo(() => map.causeways.map((c) => ({ id: c.id, from: c.from, to: c.to, sign: c.sign, status: c.status, thick: !!c.hasExternal })), [map.causeways]);
  const stars = useMemo(() => starOf(map.causeways as GEdge[]), [map.causeways]);
  const name = (id: string) => map.pois.find((p) => p.id === id)?.name || '';
  const P = map.pois.find((p) => p.id === poi); const E = map.causeways.find((c) => c.id === edge);
  const focus = useMemo(() => (E ? { nodes: [E.from, E.to], edges: [E.id] } : null), [E]);
  return (
    <>
      <div className="fb-map-box">
        <MapCanvas ref={canvas} pois={pois} edges={edges} starred={stars} selectedPoi={poi} loop={null} focus={focus} proposedEdge={null} canDrag={false}
          onSelectPoi={(id) => { setPoi(id); setEdge(null); }} onSelectEdge={(id) => { setEdge(id); setPoi(null); }} onDragEnd={() => {}} />
        <div className="fb-map-tools">
          <button type="button" className="btn quiet" aria-label="הגדלה" onClick={() => canvas.current?.zoomIn()}>+</button>
          <button type="button" className="btn quiet" aria-label="הקטנה" onClick={() => canvas.current?.zoomOut()}>−</button>
          <button type="button" className="btn quiet" onClick={() => canvas.current?.fit()}>כל המפה</button>
        </div>
      </div>
      <div className="fb-map-info" aria-live="polite">
        {P ? <><strong><bdi>{P.name}</bdi></strong>{P.explanation && <span>{P.explanation}</span>}{P.measure && <span className="muted">איך מודדים: {P.measure}</span>}</>
          : E ? <><strong><Sentence from={name(E.from)} to={name(E.to)} sign={E.sign} /></strong>{E.why && <span>{E.why}</span>}{E.status === 'fog' && <span className="muted">בערפל: הקבוצה עוד לא הכריעה.</span>}</>
          : <span className="muted">לחיצה על נקודת עניין או על חץ מציגה את ההסבר.</span>}
      </div>
      <details className="sr-map"><summary className="small">המפה כרשימה</summary>
        <ul className="small">{map.causeways.map((c) => <li key={c.id}><Sentence from={name(c.from)} to={name(c.to)} sign={c.sign} /></li>)}
          {map.pois.filter((p) => !map.causeways.some((c) => c.from === p.id || c.to === p.id)).map((p) => <li key={p.id}><bdi>{p.name}</bdi>, בלי קשרים</li>)}</ul>
      </details>
    </>
  );
}

function Parts({ parts }: { parts: { label: string; done: boolean }[] }) {
  return (
    <ul className="fb-parts" aria-label="מה כבר מולא">
      {parts.map((p) => <li key={p.label} className={p.done ? 'done' : ''}><span aria-hidden="true">{p.done ? '✓' : '○'}</span>{p.label}<span className="sr-only">{p.done ? ', מולא' : ', עוד לא'}</span></li>)}
    </ul>
  );
}

/** a POI list from a map; the saved value is the name, and a name no longer on the map stays selectable */
function PoiSelect({ label, value, pois, onChange }: { label: string; value: string; pois: MapPoi[]; onChange: (v: string) => void }) {
  const names = [...new Set(pois.map((p) => p.name).concat(value ? [value] : []))].sort((a, b) => a.localeCompare(b, 'he'));
  return names.length === 0
    ? <label className="field">{label}<input dir="auto" maxLength={LIMITS.name} value={value} onChange={(e) => onChange(e.target.value)} /></label>
    : <label className="field">{label}<select value={value} onChange={(e) => onChange(e.target.value)}><option value="">בחירה מהרשימה</option>{names.map((n) => <option key={n} value={n}>{n}</option>)}</select></label>;
}

/** The two open questions about the maps. A student with no team answers only the second. */
export function MapQuestions({ value: m, onChange, theirs, ours }: { value: MapAnswers; onChange: (m: MapAnswers) => void; theirs: TeamMap; ours: TeamMap | null }) {
  const set = (x: Partial<MapAnswers>) => onChange({ ...m, ...x });
  const a = m.linkDir === 'out' ? m.addPoi.trim() : m.linkPoi, b = m.linkDir === 'out' ? m.linkPoi : m.addPoi.trim();
  return (
    <section className="fb-part" aria-labelledby="fb-maps">
      <h3 id="fb-maps" className="fb-part-title">{ours ? 'המפות נפגשות' : 'המפה שלהם'}</h3>
      {ours && (
        <div className="fb-item">
          <h4 className="fb-q">איפה המפות נפגשות?</h4>
          <p className="muted">מחפשים נקודת עניין שיש בשתי המפות, אולי בשם אחר. לא מצאת? גם זו תשובה טובה: איפה הן היו יכולות להיפגש?</p>
          <div className="row" role="radiogroup" aria-label="האם המפות נפגשות?">
            {([['yes', 'הן נפגשות'], ['no', 'הן עוד לא נפגשות']] as const).map(([v, t]) => (
              <button type="button" key={v} role="radio" aria-checked={m.meet === v} aria-pressed={m.meet === v} className="chip" onClick={() => set({ meet: v })}>{t}</button>))}
          </div>
          {m.meet && <>
            <PoiSelect label={m.meet === 'yes' ? 'הנקודה במפה שלנו' : 'נקודה במפה שלנו שיכולה להתחבר'} value={m.ownPoi} pois={ours.pois} onChange={(v) => set({ ownPoi: v })} />
            <PoiSelect label={m.meet === 'yes' ? 'הנקודה במפה שלהם' : 'הנקודה במפה שלהם שהיא תתחבר אליה'} value={m.theirPoi} pois={theirs.pois} onChange={(v) => set({ theirPoi: v })} />
            <label className="field">{m.meet === 'yes' ? 'למה זו אותה נקודה?' : 'איך הן היו מתחברות, ולמה?'}
              <textarea dir="auto" rows={3} maxLength={600} value={m.meetWhy} onChange={(e) => set({ meetWhy: e.target.value })} /></label>
            <Parts parts={meetParts(m)} />
          </>}
        </div>
      )}
      <div className="fb-item">
        <h4 className="fb-q">מה יכול להעשיר את המפה שלהם?</h4>
        <p className="muted">נקודת עניין אחת שכדאי להוסיף, והקשר שלה למפה.</p>
        <details><summary className="small">דוגמה</summary><p className="small" style={{ marginTop: 6 }}>נקודת עניין: מספר ההודעות ביום. מדידה: ספירה במערכת ההודעות. קשר: כש־מספר ההודעות ביום עולה, יש ירידה ב־זמן לשיחה. הסבר: כשעסוקים בלענות, נשאר פחות זמן לדבר.</p></details>
        <label className="field">נקודת עניין<input dir="auto" maxLength={LIMITS.name} value={m.addPoi} onChange={(e) => set({ addPoi: e.target.value })} /><span className="hint">משהו שיכול לעלות או לרדת.</span></label>
        <label className="field">איך מודדים אותה?<input dir="auto" maxLength={LIMITS.sentence} value={m.addMeasure} onChange={(e) => set({ addMeasure: e.target.value })} /></label>
        <fieldset className="fb-link"><legend>הקשר שלה למפה</legend>
          <div className="row">
            <button type="button" className="chip" aria-pressed={m.linkDir === 'out'} onClick={() => set({ linkDir: 'out' })}>היא משפיעה על</button>
            <button type="button" className="chip" aria-pressed={m.linkDir === 'in'} onClick={() => set({ linkDir: 'in' })}>היא מושפעת מ</button>
          </div>
          <PoiSelect label="נקודה במפה שלהם" value={m.linkPoi} pois={theirs.pois} onChange={(v) => set({ linkPoi: v })} />
          <div className="row">
            <button type="button" className="chip up" aria-pressed={m.linkSign === '+'} onClick={() => set({ linkSign: '+' })}>מגביר</button>
            <button type="button" className="chip down" aria-pressed={m.linkSign === '-'} onClick={() => set({ linkSign: '-' })}>מחליש</button>
          </div>
          {a && b && <p className="fb-sentence" aria-live="polite"><Sentence from={a} to={b} sign={m.linkSign} /></p>}
        </fieldset>
        <label className="field">למה?<textarea dir="auto" rows={3} maxLength={600} value={m.addWhy} onChange={(e) => set({ addWhy: e.target.value })} /></label>
        <Parts parts={addParts(m)} />
      </div>
    </section>
  );
}

/** the map answers as text: for the student after submitting, and for the instructor */
export function MapAnswersView({ m, hasTeam }: { m: MapAnswers; hasTeam: boolean }) {
  return <>{hasTeam && <MeetText m={m} />}<AddText m={m} /></>;
}
export function MeetText({ m }: { m: MapAnswers }) {
  const any = m.ownPoi || m.theirPoi || m.meetWhy;
  return <div className="fb-answer"><strong>איפה המפות נפגשות</strong>{!any ? <span className="muted">אין תשובה</span> : <>
    <span>{m.meet === 'no' ? 'עוד לא נפגשות, ויכולות להיפגש: ' : 'נפגשות: '}<bdi>{m.ownPoi || '·'}</bdi> (המפה שלנו), <bdi>{m.theirPoi || '·'}</bdi> (המפה שלהם)</span>
    {m.meetWhy && <span dir="auto" style={{ whiteSpace: 'pre-wrap' }}>{m.meetWhy}</span>}</>}</div>;
}
export function AddText({ m }: { m: MapAnswers }) {
  const any = m.addPoi || m.addMeasure || m.linkPoi || m.addWhy; const x = m.addPoi.trim() || 'הנקודה החדשה';
  return <div className="fb-answer"><strong>מה יכול להעשיר את המפה</strong>{!any ? <span className="muted">אין תשובה</span> : <>
    {m.addPoi && <span>להוסיף: <bdi>{m.addPoi}</bdi></span>}
    {m.addMeasure && <span>מדידה: <bdi>{m.addMeasure}</bdi></span>}
    {m.linkPoi && <span><Sentence from={m.linkDir === 'out' ? x : m.linkPoi} to={m.linkDir === 'out' ? m.linkPoi : x} sign={m.linkSign} /></span>}
    {m.addWhy && <span dir="auto" style={{ whiteSpace: 'pre-wrap' }}>{m.addWhy}</span>}</>}</div>;
}
