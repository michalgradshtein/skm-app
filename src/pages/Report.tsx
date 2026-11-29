// S7 · דוח הניתוח (Release 2). The report reads the group's live map: it changes as the map changes.
// Analysis: src/report.ts (plain code, no AI). Decisions and wording: claude/SKM_report_R2.md.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { addDoc, collection, deleteDoc, doc, onSnapshot, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';
import { coursePath, useSession } from '../session';
import { useGroupMap, type MapCauseway } from '../play';
import { MapCanvas, type MapCanvasHandle } from '../MapCanvas';
import { starred as starOf, type GEdge } from '../graph';
import { analyzeMap, GRID, type Report } from '../report';
import { Dialog, TopBar } from '../ui';
import { HelpLink } from '../helpCards';
import { groupTitle } from './Groups';
import { LIMITS, type Group, type Intervention, type Sign } from '../types';

// ---------- words ----------
const QUAD = {
  1: { t: 'מעט נקודות, מעט קשרים', d: 'מפה בתחילת הדרך. קל להיות מופתעים.', next: 'להוסיף נקודות עניין, ולחפש לכל נקודה עוד סיבה.', tag: 'הכי קשה לנווט' },
  2: { t: 'מעט נקודות, הרבה קשרים', d: 'הבנה עמוקה של תחום צר. נראית מוצקה, אבל עלולה לפספס.', next: 'להרחיב: אילו נקודות חסרות? מי עוד יודע משהו על זה?', tag: 'מלכודת ידע' },
  3: { t: 'הרבה נקודות, מעט קשרים', d: 'הרבה רעיונות, מעט חיבורים ביניהם.', next: 'לחבר: לחפש עוד סיבה לנקודות שיש להן כבר סיבה אחת.', tag: 'מלכודת ידע' },
  4: { t: 'הרבה נקודות, הרבה קשרים', d: 'רחבה ועמוקה. המפה הכי שימושית לפעולה.', next: 'לבדוק עם ראיות, ולהתחיל לחשוב על פעולה.', tag: 'המטרה' },
} as const;
const QBG = { 1: 'var(--minus-tint)', 2: '#F7EEDC', 3: '#F7EEDC', 4: 'var(--plus-tint)' } as const;
const F = ['', 'אחת', 'שתי', 'שלוש', 'ארבע', 'חמש', 'שש', 'שבע', 'שמונה', 'תשע', 'עשר'];
const M = ['', 'אחד', 'שני', 'שלושה', 'ארבעה', 'חמישה', 'שישה', 'שבעה', 'שמונה', 'תשעה', 'עשרה'];
/** a count inside a sentence, in Hebrew words */
const count = (n: number, one: string, many: string, fem: boolean) => n === 1 ? `${one} ${fem ? F[1] : M[1]}` : n <= 10 ? `${(fem ? F : M)[n]} ${many}` : `${n} ${many}`;
function joinList(items: ReactNode[]): ReactNode[] {
  return items.flatMap((x, i) => i === 0 ? [x] : i === items.length - 1 ? [' ו', x] : [', ', x]);
}
const Q = ({ n }: { n: string }) => <>״<bdi>{n}</bdi>״</>;
const verb = (d: 'up' | 'down') => d === 'down' ? 'להפחית' : 'להגביר';

type Mode = 'lev' | 'all' | 'fog' | `loop${number}`;

// ---------- page ----------
export function ReportPage({ groupIdProp }: { groupIdProp?: string }) {
  const { user, member, group: myGroup, isInstructor } = useSession();
  const groupId = groupIdProp || myGroup?.id;
  const d = useGroupMap(groupId, user?.uid);
  const nav = useNavigate();
  const canvas = useRef<MapCanvasHandle>(null);
  const mapTop = useRef<HTMLHeadingElement>(null);
  const [group, setGroup] = useState<Group | null>(groupIdProp ? null : myGroup || null);
  const [mode, setMode] = useState<Mode>('lev');
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ from?: string; to?: string; suggest?: string[] } | null>(null);
  const [ideas, setIdeas] = useState<Intervention[]>([]);
  const [note, setNote] = useState('');

  useEffect(() => {
    if (!groupIdProp) { setGroup(myGroup || null); return; }
    return onSnapshot(doc(db, coursePath, 'groups', groupIdProp), (s) => setGroup(s.exists() ? ({ id: s.id, ...(s.data() as Omit<Group, 'id'>) }) : null));
  }, [groupIdProp, myGroup]);
  useEffect(() => {
    if (!groupId) return;
    return onSnapshot(collection(db, coursePath, 'groups', groupId, 'interventions'), (s) =>
      setIdeas(s.docs.map((x) => ({ id: x.id, ...(x.data() as Omit<Intervention, 'id'>) })).sort((a, b) => (a.createdAt?.toMillis() ?? Date.now()) - (b.createdAt?.toMillis() ?? Date.now()))), () => {});
  }, [groupId]);
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(''), 6000); return () => clearTimeout(t); }, [note]);

  // only settled knowledge is drawn: accepted and FOG (parked causeways live in the list below)
  const shown = useMemo(() => d.causeways.filter((c) => c.status === 'accepted' || c.status === 'fog'), [d.causeways]);
  const r: Report = useMemo(() => analyzeMap(
    d.pois.map((p) => ({ id: p.id, name: p.name, measure: p.measure, desiredDirection: p.desiredDirection })),
    d.causeways.map((c) => ({ id: c.id, from: c.from, to: c.to, sign: c.sign, status: c.status, hasExternal: c.hasExternal, lastResult: c.lastResult || null })),
  ), [d.pois, d.causeways]);
  const stars = useMemo(() => starOf(shown.map((c): GEdge => ({ id: c.id, from: c.from, to: c.to, sign: c.sign, status: c.status }))), [shown]);
  const canvasPois = useMemo(() => d.pois.map((p) => ({ id: p.id, name: p.name, x: p.x, y: p.y, dir: p.desiredDirection })), [d.pois]);
  const canvasEdges = useMemo(() => shown.map((c) => ({ id: c.id, from: c.from, to: c.to, sign: c.sign, status: c.status, thick: !!c.hasExternal })), [shown]);
  const marked = useMemo(() => new Set(mode === 'lev' ? r.leverage.map((l) => l.id) : []), [mode, r.leverage]);
  const loopIdx = mode.startsWith('loop') ? +mode.slice(4) : -1;
  const loop = useMemo(() => loopIdx >= 0 && r.loops[loopIdx] ? { nodes: r.loops[loopIdx].ids, edges: r.loops[loopIdx].edgeIds } : null, [loopIdx, r.loops]);
  const fogFocus = useMemo(() => mode === 'fog' ? { nodes: [...new Set(r.fog.flatMap((c) => [c.from, c.to]))], edges: r.fog.map((c) => c.id) } : null, [mode, r.fog]);

  const name = (id: string) => d.pois.find((p) => p.id === id)?.name || '';
  const canAct = !isInstructor;   // the instructor previews; ideas are the students'
  const openMap = (poi?: string) => nav(isInstructor ? `/admin/map/${groupId}${poi ? `?poi=${poi}` : ''}` : `/map${poi ? `?poi=${poi}` : ''}`);
  const showOnMap = (m: Mode) => { setMode(m); setSelected(null); mapTop.current?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); };
  const sentence = (c: { from: string; to: string; sign: Sign }) => c.sign === '+'
    ? <>כש־<Q n={name(c.from)} /> עולה, <Q n={name(c.to)} /> עולה.</> : <>כש־<Q n={name(c.from)} /> עולה, יש ירידה ב־<Q n={name(c.to)} />.</>;

  if (!groupId) return <><TopBar /><main className="page"><p>אין קבוצה.</p></main></>;
  const empty = d.pois.length === 0;
  const contested = [...r.fog, ...r.parked];
  const quad = QUAD[r.quadrant];
  const x = Math.min(r.systemicity / (GRID.systemicity * 2), 0.97) * 100, y = Math.min(r.complexity / (GRID.complexity * 2), 0.95) * 100;
  const modeLabel = mode === 'lev' ? 'מוארות: נקודות המינוף' : loopIdx >= 0 ? `מוארת: לולאה ${loopIdx + 1}` : mode === 'fog' ? 'מוארים: הקשרים בערפל' : 'כל המפה';

  return (
    <>
      <TopBar />
      <main className="page report">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <h1>דוח הניתוח{isInstructor && group ? ` · ${groupTitle(group)}` : ''}</h1>
          {group?.question && <p className="report-q" dir="auto">שאלת החקר: {group.question}</p>}
          <p className="muted">הדוח מתעדכן עם המפה: כל שינוי במפה הקבוצתית מופיע כאן.{isInstructor ? ' זו תצוגה מקדימה: כך הקבוצה רואה את הדוח.' : ''}</p>
        </div>

        {empty ? <section className="card"><p>המפה עוד ריקה. הדוח יתמלא כשיהיו במפה נקודות עניין וקשרים.</p></section> : <>
        <p className="report-lead"><strong>בשורה אחת:</strong> {quad.t}. {r.loops.length ? `יש במפה ${count(r.loops.length, 'לולאה', 'לולאות', true)}.` : 'עוד אין לולאות.'} {contested.length ? `${count(contested.length, 'קשר', 'קשרים', false)} עוד במחלוקת.` : ''} השלב הבא: {quad.next}</p>

        {/* the group's map */}
        <section className="card" aria-labelledby="rep-map">
          <div className="row between"><h2 id="rep-map" ref={mapTop}>המפה שלכם</h2><span className="muted" aria-live="polite">{modeLabel}</span></div>
          <div className="row" role="group" aria-label="מה להאיר במפה" style={{ gap: 6 }}>
            {([['lev', 'נקודות מינוף'], ...r.loops.map((_, k) => [`loop${k}`, `לולאה ${k + 1}`]), ...(r.fog.length ? [['fog', 'ערפל']] : []), ['all', 'בלי הדגשה']] as [Mode, string][])
              .map(([m, t]) => <button key={m} className="chip" aria-pressed={mode === m} onClick={() => { setMode(m); setSelected(null); }}>{t}</button>)}
          </div>
          <div className="report-map" role="img" aria-label="מפת הקבוצה. כל מה שמסומן במפה מופיע גם בכתב, בהמשך הדוח.">
            <MapCanvas ref={canvas} pois={canvasPois} edges={canvasEdges} starred={stars} selectedPoi={selected} loop={loop} focus={fogFocus} marked={marked}
              proposedEdge={null} canDrag onSelectPoi={(id) => { setSelected(id); if (id) setMode('all'); }} onSelectEdge={() => {}} onDragEnd={() => {}} />
          </div>
          {selected && (
            <div className="report-panel" aria-live="polite">
              <strong><bdi>{name(selected)}</bdi></strong>
              {canAct && <><button className="act" onClick={() => setDraft({ to: selected })}>+ רעיון לסיבה</button><button className="act" onClick={() => setDraft({ from: selected })}>+ רעיון להשפעה</button></>}
              <button className="act" onClick={() => openMap(selected)}>פתיחה במפה הקבוצתית</button>
            </div>
          )}
          <div className="row between">
            <p className="muted">לחיצה על נקודה פותחת אפשרויות. אפשר לגרור נקודות כדי לראות טוב יותר. כאן זה לא משנה את המפה של הקבוצה.</p>
            <button className="btn secondary" onClick={() => openMap()}>פתיחת המפה הקבוצתית</button>
          </div>
          <div className="row muted" aria-hidden="true" style={{ gap: 16 }}>
            <span><i className="sw" style={{ background: '#fff', boxShadow: 'inset 0 0 0 3px var(--action)' }} /> נקודת מינוף</span>
            <span><i className="sw" style={{ background: 'rgba(44,93,133,.35)' }} /> לולאה</span>
            <span><i className="sw" style={{ height: 3, background: 'repeating-linear-gradient(90deg,#4E5A57 0 6px,transparent 6px 10px)' }} /> ערפל</span>
            <span>⭐ כוכב זהב</span>
          </div>
          <p className="voice"><strong>לחשוב:</strong> מה מפתיע אתכם במפה? מה חסר בה?</p>
        </section>

        {/* breadth and depth */}
        <section className="card" aria-labelledby="rep-depth">
          <h2 id="rep-depth">כמה רחבה ועמוקה המפה?</h2>
          <div className="kgrid" role="img" aria-label={`המפה נמצאת ברבע: ${quad.t}. רוחב ${r.complexity}, עומק ${r.systemicity.toFixed(2)}.`}>
            <div className="kgrid-y">רוחב · נקודות עניין</div>
            <div className="kgrid-q">
              {([3, 4, 1, 2] as const).map((n) => (
                <div key={n} className={n === r.quadrant ? 'on' : ''} style={{ background: QBG[n] }}>
                  <span className="qtag">{QUAD[n].tag}{n === r.quadrant ? ' · אתם כאן' : ''}</span><strong>{QUAD[n].t}</strong><span className="qd">{QUAD[n].d}</span>
                </div>
              ))}
              <span className="kgrid-dot" style={{ left: `${x}%`, bottom: `${y}%` }} />
              <span className="kgrid-label" style={{ left: `${x}%`, bottom: `${y}%`, transform: `translate(${x < 25 ? '-14px' : x > 75 ? 'calc(-100% + 14px)' : '-50%'},${y >= 50 ? '-16px' : 'calc(100% + 16px)'})` }}>המפה: {r.complexity} · {r.systemicity.toFixed(2)}</span>
              {r.quadrant !== 4 && <GoalArrow x={x} y={y} />}
            </div>
            <div className="kgrid-x">עומק · מערכתיות</div>
          </div>
          <div className="row muted" style={{ gap: 16 }}>
            <span><i className="sw" style={{ background: 'var(--plus-tint)' }} /> המטרה: רחבה ועמוקה</span>
            <span><i className="sw" style={{ background: '#F7EEDC' }} /> מלכודת ידע: נראה מספיק, ולא מספיק</span>
            <span><i className="sw" style={{ background: 'var(--minus-tint)' }} /> הכי קשה לנווט</span>
            <span>החץ: הכיוון שאליו מתקדמים</span>
          </div>
          <div className="row" style={{ gap: 28 }}>
            <p><span className="big">{r.complexity}</span><br /><span className="muted">רוחב (מורכבות): נקודות עניין במפה</span></p>
            <p><span className="big">{r.systemicity.toFixed(2)}</span><br /><span className="muted">עומק (מערכתיות): {r.stars} מתוך {r.complexity} עם כוכב זהב</span></p>
          </div>
          <p>עומק נמדד לפי נקודות עניין שיש להן שתי סיבות או יותר. אלה הנקודות שהמפה מסבירה היטב. כאן {Math.round(r.systemicity * 100)}% מהנקודות כאלה.</p>
          <p className="muted">איך מחלקים את הרבעים: מ־{GRID.complexity} נקודות עניין ומעלה, המפה נחשבת רחבה. ממערכתיות של {GRID.systemicity.toFixed(2)} ומעלה, היא נחשבת עמוקה. לפי המחקר של השיטה, רוב התאוריות והמודלים נמוכים משני הערכים האלה.</p>
          {r.almostStars.length > 0 && <>
            <h3>הדרך הקצרה לעומק</h3>
            <p>לנקודות האלה יש כבר סיבה אחת. סיבה נוספת לכל אחת תיתן לה כוכב:</p>
            <ul className="report-list">{r.almostStars.slice(0, 5).map((id) => <li key={id}><bdi>{name(id)}</bdi>{canAct && <button className="act" onClick={() => setDraft({ to: id })}>+ סיבה נוספת</button>}</li>)}</ul>
            {r.almostStars.length > 5 && <p className="muted">ועוד {r.almostStars.length - 5}.</p>}
          </>}
        </section>

        {/* loops */}
        <section className="card" aria-labelledby="rep-loops">
          <div className="row between"><h2 id="rep-loops">{r.loops.length ? 'אילו לולאות יש במפה?' : 'עוד אין לולאות. איפה הן יכולות להיות?'}</h2><HelpLink id="loop">מה זו לולאה?</HelpLink></div>
          {r.loops.length ? <>
            {r.loops.map((l, k) => {
              const names = l.ids.map(name);
              const all = joinList([...l.improves, ...l.suffers].map((id) => <Q key={id} n={name(id)} />));
              return (
                <div key={k} className="report-block">
                  <div className="row between"><h3>לולאה {k + 1} · {l.type === 'reinforcing' ? 'מעצימה' : 'מאזנת'} · {l.ids.length} נקודות</h3>
                    <span className="row" style={{ gap: 6 }}><button className="act" onClick={() => showOnMap(`loop${k}`)}>הצגה במפה</button>{canAct && <button className="act" onClick={() => setDraft({ suggest: l.ids })}>+ רעיון לקשר</button>}</span></div>
                  <p>{names.map((n, i) => <span key={i}>{i ? ', ' : ''}<bdi>{n}</bdi></span>)} וחוזר ל־<bdi>{names[0]}</bdi>.</p>
                  {l.type === 'balancing' ? <p>לולאה מאזנת מרסנת את עצמה ושומרת על יציבות.</p>
                    : l.reading === 'both-ways' ? <><p>היא יכולה להיות מעגל מיטיב, ויכולה להיות מעגל קסמים.</p><p>בכיוון אחד, כל אחת מהנקודות {all} משתנה לכיוון הרצוי. בכיוון ההפוך, כולן משתנות לכיוון שלא רוצים.</p></>
                    : l.reading === 'trade-off' ? <><p>יש בה פשרה מובנית: בכל כיוון, משהו משתנה לטובה ומשהו לרעה.</p><p>{joinList(l.improves.map((id) => <Q key={id} n={name(id)} />))} מול {joinList(l.suffers.map((id) => <Q key={id} n={name(id)} />))}.</p></>
                    : <p>לנקודות בלולאה לא סומן כיוון רצוי, ולכן עוד אי אפשר לדעת אם היא מעגל מיטיב או מעגל קסמים.</p>}
                </div>
              );
            })}
            <p className="voice"><strong>לחשוב:</strong> {r.loops.some((l) => l.type === 'reinforcing') ? 'איפה הייתם נכנסים ללולאה, כדי לחזק אותה או לעצור אותה?' : 'מה הלולאה הזו שומרת יציב בארגון? האם זה טוב?'}</p>
          </> : <>
            <p>לולאה נוצרת כששרשרת קשרים חוזרת לנקודה שממנה יצאה. היא הלב של המפה.</p>
            {r.loopHints.length > 0 && <>
              <p>כדאי לשאול על סוף השרשראות הארוכות במפה:</p>
              <ul className="report-list">{r.loopHints.map((h) => <li key={h.from + h.to}><span>האם שינוי ב־<Q n={name(h.from)} /> משפיע בחזרה על <Q n={name(h.to)} />?</span>{canAct && <button className="act" onClick={() => setDraft({ from: h.from, to: h.to })}>+ שמירה כרעיון</button>}</li>)}</ul>
            </>}
          </>}
        </section>

        {/* leverage and interventions */}
        <section className="card" aria-labelledby="rep-lev">
          <div className="row between"><h2 id="rep-lev">איפה שינוי קטן יזיז הכי הרבה?</h2>{r.leverage.length > 0 && <button className="act" onClick={() => showOnMap('lev')}>הצגה במפה</button>}</div>
          <p className="muted">נקודות מינוף: הנקודות שמשפיעות על הכי הרבה נקודות אחרות, ישירות ודרך שרשרת של קשרים שהתקבלו.</p>
          {r.leverage.length ? <>
            {r.leverage.map((l) => (
              <div key={l.id} className="report-block">
                <h3 style={{ fontSize: 18 }}><bdi>{name(l.id)}</bdi></h3>
                <p>השפעה על {count(l.reach, 'נקודת עניין', 'נקודות עניין', true)} בהמשך השרשרת{l.directed ? `, ${l.directed} מהן עם כיוון רצוי` : ''}:</p>
                <p className="muted">{joinList(l.reached.map((id) => <bdi key={id}>{name(id)}</bdi>))}</p>
                <Ideas poiId={l.id} poiName={name(l.id)} dir={d.pois.find((p) => p.id === l.id)?.desiredDirection || null}
                  ideas={ideas.filter((i) => i.poiId === l.id)} groupId={groupId} canAdd={canAct} me={user?.uid} myName={member?.name || ''}
                  canDeleteAll={isInstructor} onOpenMap={() => openMap(l.id)} onSaved={() => setNote('הרעיון נוסף לרשימה של הקבוצה.')} />
              </div>
            ))}
            <p className="voice"><strong>לחשוב:</strong> אם הייתם היועצים, מה הייתם עושים כאן? מה הייתם מציעים למנהלים? כל רעיון נכנס לרשימה של הקבוצה, ומשם למצגת.</p>
          </> : <p>עוד אין שרשראות של קשרים שהתקבלו, ולכן עוד אין נקודות מינוף.</p>}
        </section>

        {/* contested knowledge */}
        <section className="card" aria-labelledby="rep-cont">
          <div className="row between"><h2 id="rep-cont">על מה עוד אין הסכמה?</h2>
            <span className="row" style={{ gap: 10 }}>{r.fog.length > 0 && <button className="act" onClick={() => showOnMap('fog')}>הצגה במפה</button>}<HelpLink id="fog">מה זה ערפל?</HelpLink><HelpLink id="parked">מה זה קשרים בהמתנה?</HelpLink></span></div>
          <p className="muted">ערפל וקשרים בהמתנה הם שאלות פתוחות, לא שאריות.</p>
          {contested.length ? <>
            {contested.map((c) => (
              <div key={c.id} className="report-block">
                <p className="report-tag">{c.status === 'fog' ? 'ערפל' : 'בהמתנה'}</p>
                <p>{sentence(c)}</p>
                {c.lastResult && <p className="muted">בהצבעה: השתכנעתי {c.lastResult.yes} · לא השתכנעתי {c.lastResult.no} · עוד לא הכרעתי {c.lastResult.undecided}</p>}
              </div>
            ))}
            <p className="voice"><strong>לחשוב:</strong> {r.fog.length ? 'איזה מידע הייתם אוספים כדי להכריע? ממי?' : 'מה גרם לקבוצה לפקפק? מה היה משנה את התמונה?'}</p>
            <div className="row"><p className="muted">הצבעה חוזרת על קשר עושים במפה הקבוצתית, בתור שלכם.</p><button className="act" onClick={() => openMap()}>פתיחת המפה הקבוצתית</button></div>
          </> : <p>אין קשרים בערפל או בהמתנה. כל הקשרים במפה התקבלו.</p>}
        </section>

        {/* evidence and measures */}
        <section className="card" aria-labelledby="rep-ev">
          <div className="row between"><h2 id="rep-ev">על מה המפה נשענת, ומה אפשר למדוד?</h2><HelpLink id="evidence">על מה זה מבוסס?</HelpLink></div>
          <p>{r.evidence.external} מתוך {r.evidence.onMap} קשרים במפה נשענים גם על ראיה חיצונית ({Math.round(r.evidence.share * 100)}%).</p>
          <div className="report-bar" role="img" aria-label={`${Math.round(r.evidence.share * 100)}% עם ראיה חיצונית`}><i style={{ width: `${Math.round(r.evidence.share * 100)}%` }} /></div>
          <p className="muted">הבסיס של המפה הוא ניסיון אישי. כל ראיה חיצונית מקרבת אותה ל״הרבה קולות ומידע מדויק״.</p>
          <p>{r.measures.measured.length} מתוך {r.complexity} נקודות עניין עם דרך למדוד.</p>
          {r.measures.notMeasured.length > 0 && <p className="muted">עוד בלי דרך למדוד: {joinList(r.measures.notMeasured.slice(0, 4).map((id) => <bdi key={id}>{name(id)}</bdi>))}{r.measures.notMeasured.length > 4 ? ` ועוד ${r.measures.notMeasured.length - 4}` : ''}.</p>}
          <p className="voice"><strong>לחשוב:</strong> איך הייתם מודדים את נקודות המינוף? מה מנהל היה יכול לבדוק כל חודש?</p>
        </section>

        {/* goals and risks */}
        <section className="card" aria-labelledby="rep-goals">
          <h2 id="rep-goals">מה נרצה יותר, ומה נרצה פחות?</h2>
          {r.directions.up.length || r.directions.down.length ? <>
            {r.directions.up.length > 0 && <p><span className="report-up">נרצה יותר:</span> {joinList(r.directions.up.map((id) => <bdi key={id}>{name(id)}</bdi>))}. אלה יעדים.</p>}
            {r.directions.down.length > 0 && <p><span className="report-down">נרצה פחות:</span> {joinList(r.directions.down.map((id) => <bdi key={id}>{name(id)}</bdi>))}. אלה סיכונים.</p>}
            {r.blindSpots.length ? <>
              <p>אין עדיין סיבה ידועה ל־{joinList(r.blindSpots.map((id) => <Q key={id} n={name(id)} />))}. לנקודות האלה אין עדיין מנוף.</p>
              {canAct && <div className="row" style={{ gap: 6 }}>{r.blindSpots.map((id) => <button key={id} className="act" onClick={() => setDraft({ to: id })}>+ סיבה ל״<bdi>{name(id)}</bdi>״</button>)}</div>}
            </> : <p>לכל יעד וסיכון יש לפחות סיבה אחת במפה.</p>}
          </> : <p>עוד לא סומן כיוון רצוי לאף נקודה. סימון ״נרצה יותר״ או ״נרצה פחות״ יהפוך נקודות ליעדים ולסיכונים, ויראה אם הלולאות הן מעגל מיטיב או מעגל קסמים.</p>}
        </section>

        <section className="card" aria-labelledby="rep-do">
          <h2 id="rep-do">ומה הייתם עושים?</h2>
          <p>כל השאלות בדוח מובילות לשאלה אחת: אם הייתם היועצים, מה הייתם עושים על המפה הזו? איפה הייתם פועלים, ומה הייתם מציעים למנהלים?</p>
          <p className="muted">את התשובות כותבים במצגת של הקבוצה.</p>
        </section>
        </>}
      </main>
      {draft && user && <IdeaDialog {...draft} uid={user.uid} pois={d.pois.map((p) => ({ id: p.id, name: p.name }))} mapCauseways={d.causeways}
        myDrafts={d.myCauseways.map((c) => ({ from: c.from?.id, to: c.to?.id }))} onClose={() => setDraft(null)} onSaved={(t) => { setDraft(null); setNote(t); }} />}
      <div className={`report-toast${note ? ' on' : ''}`} role="status" aria-live="polite">{note}</div>
    </>
  );
}

// ---------- the dashed arrow from the group's dot toward the goal ----------
function GoalArrow({ x, y }: { x: number; y: number }) {
  const ref = useRef<SVGSVGElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current?.parentElement; if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight })); ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const { w, h } = box;
  const x1 = x / 100 * w, y1 = h - y / 100 * h, x2 = w * 0.62, y2 = h * 0.38;
  const len = Math.hypot(x2 - x1, y2 - y1) || 1, ux = (x2 - x1) / len, uy = (y2 - y1) / len;
  const sx = x1 + ux * 16, sy = y1 + uy * 16, ex = x2 - ux * 18, ey = y2 - uy * 18, a = 10;
  return (
    <svg ref={ref} aria-hidden="true" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', overflow: 'visible' }}>
      {w > 0 && <><line x1={sx} y1={sy} x2={ex} y2={ey} stroke="#34646D" strokeWidth={2.5} strokeDasharray="7 5" />
        <path d={`M${ex} ${ey} L${ex - a * ux + a * 0.6 * uy} ${ey - a * uy - a * 0.6 * ux} L${ex - a * ux - a * 0.6 * uy} ${ey - a * uy + a * 0.6 * ux}Z`} fill="#34646D" /></>}
    </svg>
  );
}

// ---------- intervention ideas at a leverage point: a shared group list ----------
function Ideas({ poiId, poiName, dir, ideas, groupId, canAdd, me, myName, canDeleteAll, onOpenMap, onSaved }: {
  poiId: string; poiName: string; dir: 'up' | 'down' | 'depends' | null; ideas: Intervention[]; groupId: string; canAdd: boolean;
  me?: string; myName: string; canDeleteAll: boolean; onOpenMap: () => void; onSaved: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [way, setWay] = useState<'up' | 'down' | ''>(dir === 'up' || dir === 'down' ? dir : '');
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const addBtn = useRef<HTMLButtonElement>(null);
  const save = async () => {
    if (!way) return setErr('חסר: להגביר או להפחית.');
    if (!text.trim()) return setErr('חסר: הרעיון.');
    if (!me) return;
    setBusy(true);
    try {
      await addDoc(collection(db, coursePath, 'groups', groupId, 'interventions'), { poiId, text: text.trim().slice(0, 200), direction: way, authorUid: me, authorName: myName, createdAt: serverTimestamp() });
      setOpen(false); setText(''); setErr(''); onSaved(); setTimeout(() => addBtn.current?.focus(), 50);
    } catch { setErr('השמירה לא הצליחה. אפשר לנסות שוב.'); }
    setBusy(false);
  };
  return (
    <div className="report-ideas">
      <h3 style={{ fontSize: 15 }}>רעיונות להתערבות{ideas.length ? ` (${ideas.length})` : ''}</h3>
      {ideas.length ? ideas.map((i) => (
        <div key={i.id} className="report-idea">
          <span><strong>{verb(i.direction)}:</strong> <span dir="auto">{i.text}</span> <span className="muted">· {i.authorName}</span></span>
          {(i.authorUid === me || canDeleteAll) && <button className="link-btn" aria-label={`מחיקה: ${i.text.slice(0, 40)}`} onClick={() => deleteDoc(doc(db, coursePath, 'groups', groupId, 'interventions', i.id)).catch(() => {})}>מחיקה</button>}
        </div>
      )) : <p className="muted">עוד אין רעיונות כאן. מה הייתם עושים?</p>}
      {open ? (
        <div className="report-ideaform">
          <label htmlFor={`idea-${poiId}`} style={{ fontWeight: 700, color: 'var(--ink)' }}>
            {way ? <>איך אפשר {verb(way)} את <Q n={poiName} />?</> : <>איך הייתם משפיעים על <Q n={poiName} />?</>}
          </label>
          <div className="row" role="group" aria-label="לאיזה כיוון" style={{ gap: 8 }}>
            {(['up', 'down'] as const).map((w) => <button key={w} type="button" className="chip" aria-pressed={way === w} onClick={() => { setWay(w); setErr(''); }}>{verb(w)}</button>)}
          </div>
          <textarea id={`idea-${poiId}`} maxLength={200} value={text} autoFocus aria-describedby={`idea-h-${poiId}`} onChange={(e) => { setText(e.target.value); setErr(''); }} />
          <p className="muted" id={`idea-h-${poiId}`}>רעיון אחד, במשפט או שניים. עד 200 תווים. כל הקבוצה תראה אותו, עם השם שלך.</p>
          {err && <p className="error" role="alert">{err}</p>}
          <div className="row"><button className="btn" disabled={busy} onClick={save}>הוספה לרשימה של הקבוצה</button><button className="btn quiet" onClick={() => { setOpen(false); setErr(''); }}>ביטול</button></div>
        </div>
      ) : (
        <div className="row" style={{ gap: 6 }}>
          {canAdd && <button ref={addBtn} className="act" onClick={() => setOpen(true)}>+ רעיון להתערבות</button>}
          <button className="act" onClick={onOpenMap}>פתיחה במפה הקבוצתית</button>
        </div>
      )}
    </div>
  );
}

// ---------- a causeway idea, saved as a draft in the Individual Zone ----------
function IdeaDialog({ from = '', to = '', suggest = [], uid, pois, mapCauseways, myDrafts, onClose, onSaved }: {
  from?: string; to?: string; suggest?: string[]; uid: string; pois: { id: string; name: string }[]; mapCauseways: MapCauseway[];
  myDrafts: { from?: string; to?: string }[]; onClose: () => void; onSaved: (text: string) => void;
}) {
  const [f, setF] = useState(from), [t, setT] = useState(to), [sign, setSign] = useState<Sign | ''>(''), [why, setWhy] = useState('');
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const byName = [...pois].sort((a, b) => a.name.localeCompare(b.name, 'he'));
  const sug = new Set(suggest);
  const nm = (id: string) => pois.find((p) => p.id === id)?.name || '';
  const opts = (
    <>
      <option value="">בחירה…</option>
      {sug.size > 0 && <optgroup label="מהלולאה">{byName.filter((p) => sug.has(p.id)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>}
      {sug.size > 0 ? <optgroup label="כל המפה">{byName.filter((p) => !sug.has(p.id)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>
        : byName.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
    </>
  );
  const text = f && t && sign ? (sign === '+' ? `כש־״${nm(f)}״ עולה, ״${nm(t)}״ עולה.` : `כש־״${nm(f)}״ עולה, יש ירידה ב־״${nm(t)}״.`) : '';
  const save = async () => {
    if (!f) return setErr('חסר: מה משפיע.');
    if (!sign) return setErr('חסר: מגביר או מחליש.');
    if (!t) return setErr('חסר: על מה.');
    if (f === t) return setErr('קשר סיבתי מחבר שתי נקודות עניין שונות.');
    if (mapCauseways.some((c) => c.from === f && c.to === t)) return setErr('הקשר הזה כבר במפה.');
    if (myDrafts.some((c) => c.from === f && c.to === t)) return setErr('הקשר הזה כבר קיים באזור האישי שלך.');
    if (why.length > LIMITS.sentence) return setErr('משפט אחד מספיק, עד 140 תווים.');
    setBusy(true);
    try {
      await addDoc(collection(db, coursePath, 'zones', uid, 'causeways'), { from: { kind: 'map', id: f }, to: { kind: 'map', id: t }, sign, why: why.trim(), mapCausewayId: null, createdAt: serverTimestamp() });
      onSaved(`נשמר באזור האישי: ${text}`);
    } catch { setErr('השמירה לא הצליחה. אפשר לנסות שוב.'); setBusy(false); }
  };
  return (
    <Dialog title="רעיון לקשר סיבתי" onClose={onClose} labelId="idea-dlg">
      <p className="muted">הרעיון נשמר באזור האישי שלך. אפשר להוסיף אותו למפה בתור שלך.</p>
      <label className="field">מה משפיע?<select value={f} onChange={(e) => { setF(e.target.value); setErr(''); }}>{opts}</select></label>
      <div className="field" role="group" aria-labelledby="idea-how"><span id="idea-how">איך?</span>
        <div className="row" style={{ gap: 8 }}>
          <button type="button" className="chip" aria-pressed={sign === '+'} onClick={() => { setSign('+'); setErr(''); }}>מגביר</button>
          <button type="button" className="chip" aria-pressed={sign === '-'} onClick={() => { setSign('-'); setErr(''); }}>מחליש</button>
        </div></div>
      <label className="field">על מה?<select value={t} onChange={(e) => { setT(e.target.value); setErr(''); }}>{opts}</select></label>
      {text && <p aria-live="polite" style={{ fontWeight: 700, color: 'var(--ink)' }} dir="auto">{text}</p>}
      <label className="field">למה? (משפט אחד)<input value={why} maxLength={LIMITS.sentence} onChange={(e) => setWhy(e.target.value)} /></label>
      {err && <p className="error" role="alert">{err}</p>}
      <div className="row"><button className="btn" disabled={busy} onClick={save}>שמירה באזור האישי</button><button className="btn quiet" onClick={onClose}>ביטול</button></div>
    </Dialog>
  );
}
