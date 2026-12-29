import { useEffect, useMemo, useRef, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from './firebase';
import { coursePath } from './session';
import type { MapCauseway, MapPoi } from './play';
import { MapCanvas, type MapCanvasHandle } from './MapCanvas';
import { starred as starOf, type GEdge } from './graph';
import { Sentence } from './ui';
import { LIMITS } from './types';
import { SOURCE_HE, addLink, addAnswered, addParts, meetAnswered, meetParts, type MapAnswers } from './feedback';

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

/** a map with the name of the team it belongs to */
export interface NamedMap { map: TeamMap; name: string }
const roleOf = (which: 'theirs' | 'ours') => (which === 'theirs' ? 'הצוות שהציג' : 'הצוות שלך');
const Waiting = ({ map }: { map: TeamMap }) => map.state === 'loading' ? <p className="muted" role="status">טוען את המפה…</p>
  : map.state === 'blocked' ? <p className="muted">המפה לא נפתחת כרגע. אפשר לענות לפי ההצגה או ההקלטה.</p>
  : <p className="muted">אין עדיין נקודות עניין במפה הזו.</p>;
const canShow = (m: TeamMap) => m.state === 'ready' && m.pois.length > 0;

/** Computer: both maps, one above the other, beside the questions. */
export function BothMaps({ theirs, ours }: { theirs: NamedMap; ours: NamedMap | null }) {
  return <>{([['theirs', theirs], ['ours', ours]] as const).map(([k, m]) => m && (
    <section key={k} className="fb-map" aria-label={`המפה של ${m.name}`}>
      <MapTitle which={k} name={m.name} />
      {canShow(m.map) ? <ReadMap map={m.map} /> : <Waiting map={m.map} />}
    </section>))}</>;
}
function MapTitle({ which, name }: { which: 'theirs' | 'ours'; name: string }) {
  return <h4 className="fb-map-title"><span>המפה של <bdi>{name}</bdi></span><span className="muted">{roleOf(which)}</span></h4>;
}

/** Phone, full screen: one map at a time, with a switch by team name. */
export function MapViewer({ theirs, ours, start }: { theirs: NamedMap; ours: NamedMap | null; start: 'theirs' | 'ours' }) {
  const [which, setWhich] = useState(start);
  const m = which === 'ours' && ours ? ours : theirs;
  return (
    <div className="fb-map">
      <div className="row" role="group" aria-label="איזו מפה?">
        <button type="button" className="chip" aria-pressed={m === theirs} onClick={() => setWhich('theirs')}>{theirs.name} · {roleOf('theirs')}</button>
        {ours && <button type="button" className="chip" aria-pressed={m === ours} onClick={() => setWhich('ours')}>{ours.name} · {roleOf('ours')}</button>}
      </div>
      {canShow(m.map) ? <ReadMap key={which} map={m.map} /> : <Waiting map={m.map} />}
    </div>
  );
}

/** Phone, inside the questions: a picture of the map. It does not catch the finger, so the page still scrolls; a tap opens it large. */
function MiniMap({ which, m, onOpen }: { which: 'theirs' | 'ours'; m: NamedMap; onOpen: (w: 'theirs' | 'ours') => void }) {
  const pois = useMemo(() => m.map.pois.map((p) => ({ id: p.id, name: p.name, x: p.x, y: p.y, dir: p.desiredDirection })), [m.map.pois]);
  const edges = useMemo(() => m.map.causeways.map((c) => ({ id: c.id, from: c.from, to: c.to, sign: c.sign, status: c.status, thick: !!c.hasExternal })), [m.map.causeways]);
  const stars = useMemo(() => starOf(m.map.causeways as GEdge[]), [m.map.causeways]);
  return (
    <div className="fb-mini">
      <MapTitle which={which} name={m.name} />
      {canShow(m.map) ? <div className="fb-map-box">
        <MapCanvas pois={pois} edges={edges} starred={stars} selectedPoi={null} loop={null} proposedEdge={null} canDrag={false} onSelectPoi={() => {}} onSelectEdge={() => {}} onDragEnd={() => {}} />
        <button type="button" className="fb-mini-open" aria-label={`הגדלת המפה של ${m.name}`} onClick={() => onOpen(which)}><span>הגדלה</span></button>
      </div> : <Waiting map={m.map} />}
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

function Parts({ parts, counts, need }: { parts: { label: string; done: boolean }[]; counts: boolean; need: string }) {
  return (
    <div className={counts ? 'fb-counts yes' : 'fb-counts'} aria-live="polite">
    <strong>{counts ? 'התשובה נספרת' : need}</strong>
    <ul className="fb-parts" aria-label="מה כבר מולא">
      {parts.map((p) => <li key={p.label} className={p.done ? 'done' : ''}><span aria-hidden="true">{p.done ? '✓' : '○'}</span>{p.label}<span className="sr-only">{p.done ? ', מולא' : ', עוד לא'}</span></li>)}
    </ul>
    </div>
  );
}

/** a POI list from a map; the saved value is the name, and a name no longer on the map stays selectable */
function PoiSelect({ label, value, pois, onChange }: { label: string; value: string; pois: MapPoi[]; onChange: (v: string) => void }) {
  const names = [...new Set(pois.map((p) => p.name).concat(value ? [value] : []))].sort((a, b) => a.localeCompare(b, 'he'));
  return names.length === 0
    ? <label className="field">{label}<input dir="auto" maxLength={LIMITS.name} value={value} onChange={(e) => onChange(e.target.value)} /></label>
    : <label className="field">{label}<select value={value} onChange={(e) => onChange(e.target.value)}><option value="">בחירה מהרשימה</option>{names.map((n) => <option key={n} value={n}>{n}</option>)}</select></label>;
}

function SignPick({ m, set }: { m: MapAnswers; set: (x: Partial<MapAnswers>) => void }) {
  return (
    <div className="row" role="group" aria-label="סוג הקשר">
      <button type="button" className="chip up" aria-pressed={m.linkSign === '+'} onClick={() => set({ linkSign: '+' })}>מגביר</button>
      <button type="button" className="chip down" aria-pressed={m.linkSign === '-'} onClick={() => set({ linkSign: '-' })}>מחליש</button>
    </div>
  );
}

function SourcePick({ m, set }: { m: MapAnswers; set: (x: Partial<MapAnswers>) => void }) {
  return (
    <div className="field" role="group" aria-label="על מה זה מבוסס?">על מה זה מבוסס?
      <div className="row">{(['personal', 'external'] as const).map((k) => (
        <button type="button" key={k} className="chip" aria-pressed={m.linkSource === k} onClick={() => set({ linkSource: k })}>{SOURCE_HE[k]}</button>))}</div>
    </div>
  );
}

/** The two open questions about the maps. A student with no team answers only the second. */
export function MapQuestions({ value: m, onChange, theirs: T, ours: O, onOpen }: {
  value: MapAnswers; onChange: (m: MapAnswers) => void; theirs: NamedMap; ours: NamedMap | null;
  /** phone: show both maps here and open one large. Missing on a computer, where they are beside the questions. */
  onOpen?: (w: 'theirs' | 'ours') => void;
}) {
  const theirs = T.map, ours = O?.map;
  const set = (x: Partial<MapAnswers>) => onChange({ ...m, ...x });
  const a = m.linkDir === 'out' ? m.addPoi.trim() : m.linkPoi, b = m.linkDir === 'out' ? m.linkPoi : m.addPoi.trim();
  return (
    <section className="fb-part" aria-labelledby="fb-maps">
      <h3 id="fb-maps" className="fb-part-title">{O ? <>שתי המפות: <bdi>{T.name}</bdi> ו<bdi>{O.name}</bdi></> : <>המפה של <bdi>{T.name}</bdi></>}</h3>
      {onOpen && <MiniMap which="theirs" m={T} onOpen={onOpen} />}
      {onOpen && O && <MiniMap which="ours" m={O} onOpen={onOpen} />}
      {ours && O && (
        <div className="fb-item">
          <h4 className="fb-q">איפה המפות נפגשות?</h4>
          <p className="muted">מחפשים נקודת עניין שיש בשתי המפות, אולי בשם אחר. לא מצאת? גם זו תשובה טובה: איפה הן היו יכולות להיפגש?</p>
          <details><summary className="small">דוגמה</summary><p className="small" style={{ marginTop: 6 }}>במפה אחת: עומס. במפה השנייה: לחץ בזמן. הסבר: בשני המקרים אנשים מרגישים שאין להם זמן לחשוב.</p></details>
          <div className="row" role="radiogroup" aria-label="האם המפות נפגשות?">
            {([['yes', 'הן נפגשות'], ['no', 'הן עוד לא נפגשות']] as const).map(([v, t]) => (
              <button type="button" key={v} role="radio" aria-checked={m.meet === v} aria-pressed={m.meet === v} className="chip" onClick={() => set({ meet: v })}>{t}</button>))}
          </div>
          {m.meet && <>
            <PoiSelect label={m.meet === 'yes' ? `הנקודה במפה של ${O.name} (הצוות שלך)` : `נקודה במפה של ${O.name} (הצוות שלך) שיכולה להתחבר`} value={m.ownPoi} pois={ours.pois} onChange={(v) => set({ ownPoi: v })} />
            <PoiSelect label={m.meet === 'yes' ? `הנקודה במפה של ${T.name} (הצוות שהציג)` : `הנקודה במפה של ${T.name} (הצוות שהציג) שהיא תתחבר אליה`} value={m.theirPoi} pois={theirs.pois} onChange={(v) => set({ theirPoi: v })} />
            <label className="field">{m.meet === 'yes' ? 'למה זו אותה נקודה?' : 'איך הן היו מתחברות, ולמה?'}
              <textarea dir="auto" rows={3} maxLength={600} value={m.meetWhy} onChange={(e) => set({ meetWhy: e.target.value })} /></label>
            <Parts parts={meetParts(m)} counts={meetAnswered(m)} need="כדי שהתשובה תיספר: נקודה מכל מפה, או נקודה אחת עם הסבר" />
          </>}
        </div>
      )}
      <div className="fb-item">
        <h4 className="fb-q">מה יכול להעשיר את המפה של <bdi>{T.name}</bdi>?</h4>
        <p className="muted">מספיק דבר אחד: נקודת עניין חדשה עם הסבר או מדידה, או קשר חדש.</p>
        <div className="row" role="radiogroup" aria-label="מה להוסיף?">
          {([['poi', 'נקודת עניין חדשה'], ['link', 'קשר חדש']] as const).map(([v, t]) => (
            <button type="button" key={v} role="radio" aria-checked={m.addKind === v} aria-pressed={m.addKind === v} className="chip" onClick={() => { if (v !== m.addKind) set({ addKind: v, linkFrom: '', linkPoi: '', linkSource: '' }); }}>{t}</button>))}
        </div>
        {m.addKind === 'poi' ? <>
          <details><summary className="small">דוגמה</summary><p className="small" style={{ marginTop: 6 }}>נקודת עניין: מספר ההודעות ביום. הסבר: כשעסוקים בלענות, נשאר פחות זמן לדבר. מדידה: ספירה במערכת ההודעות.</p></details>
          <label className="field">נקודת עניין<input dir="auto" maxLength={LIMITS.name} value={m.addPoi} onChange={(e) => set({ addPoi: e.target.value })} /><span className="hint">משהו שיכול לעלות או לרדת.</span></label>
          <label className="field">למה כדאי להוסיף אותה?<textarea dir="auto" rows={3} maxLength={600} value={m.addWhy} onChange={(e) => set({ addWhy: e.target.value })} /></label>
          <label className="field">איך מודדים אותה?<input dir="auto" maxLength={LIMITS.sentence} value={m.addMeasure} onChange={(e) => set({ addMeasure: e.target.value })} /></label>
          <details className="fb-more" open={!!m.linkPoi || undefined}><summary>לחבר אותה למפה (רשות)</summary>
            <div className="fb-link">
              <div className="row">
                <button type="button" className="chip" aria-pressed={m.linkDir === 'out'} onClick={() => set({ linkDir: 'out' })}>היא משפיעה על</button>
                <button type="button" className="chip" aria-pressed={m.linkDir === 'in'} onClick={() => set({ linkDir: 'in' })}>היא מושפעת מ</button>
              </div>
              <PoiSelect label={`נקודה במפה של ${T.name}`} value={m.linkPoi} pois={theirs.pois} onChange={(v) => set({ linkPoi: v })} />
              <SignPick m={m} set={set} />
              <SourcePick m={m} set={set} />
              {a && b && <p className="fb-sentence" aria-live="polite"><Sentence from={a} to={b} sign={m.linkSign} /></p>}
            </div>
          </details>
        </> : <>
          <details><summary className="small">דוגמה</summary><p className="small" style={{ marginTop: 6 }}>כש־מספר ההודעות ביום עולה, יש ירידה ב־זמן לשיחה.</p></details>
          <PoiSelect label="כשהנקודה הזו עולה" value={m.linkFrom} pois={theirs.pois} onChange={(v) => set({ linkFrom: v })} />
          <SignPick m={m} set={set} />
          <PoiSelect label="מה קורה לנקודה הזו?" value={m.linkPoi} pois={theirs.pois} onChange={(v) => set({ linkPoi: v })} />
          {m.linkFrom && m.linkPoi && (m.linkFrom === m.linkPoi ? <p className="error">צריך שתי נקודות שונות.</p> : <p className="fb-sentence" aria-live="polite"><Sentence from={m.linkFrom} to={m.linkPoi} sign={m.linkSign} /></p>)}
          <SourcePick m={m} set={set} />
        </>}
        <Parts parts={addParts(m)} counts={addAnswered(m)} need={m.addKind === 'poi' ? 'כדי שהתשובה תיספר: נקודת עניין, ועוד הסבר, מדידה או קשר' : 'כדי שהתשובה תיספר: שתי נקודות ומקור'} />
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
    <span>{m.meet === 'no' ? 'עוד לא נפגשות, ויכולות להיפגש: ' : 'נפגשות: '}<bdi>{m.ownPoi || '·'}</bdi> (המפה של מי שכתב), <bdi>{m.theirPoi || '·'}</bdi> (המפה של הצוות שהציג)</span>
    {m.meetWhy && <span dir="auto" style={{ whiteSpace: 'pre-wrap' }}>{m.meetWhy}</span>}</>}</div>;
}
export function AddText({ m }: { m: MapAnswers }) {
  const x = m.addPoi.trim() || 'הנקודה החדשה'; const poi = m.addKind === 'poi';
  const [from, to] = addLink(m, x);
  const any = m.linkPoi || (poi ? m.addPoi || m.addMeasure || m.addWhy : m.linkFrom);
  return <div className="fb-answer"><strong>מה יכול להעשיר את המפה</strong>{!any ? <span className="muted">אין תשובה</span> : <>
    {poi && m.addPoi && <span>להוסיף: <bdi>{m.addPoi}</bdi></span>}
    {poi && m.addWhy && <span dir="auto" style={{ whiteSpace: 'pre-wrap' }}>{m.addWhy}</span>}
    {poi && m.addMeasure && <span>מדידה: <bdi>{m.addMeasure}</bdi></span>}
    {from && to && <span>קשר: <Sentence from={from} to={to} sign={m.linkSign} />{m.linkSource && <> <span className="muted">({SOURCE_HE[m.linkSource]})</span></>}</span>}</>}</div>;
}
