// Editing a POI that is already on the map.
// The owner edits the details any time. The name changes freely only while no causeway connects to the POI;
// after that, a new name goes to a secret group vote (same majority rule as causeways), and the POI is highlighted until it closes.
import { useEffect, useState } from 'react';
import { doc, increment, onSnapshot, runTransaction, updateDoc, writeBatch } from 'firebase/firestore';
import { db } from './firebase';
import { coursePath } from './session';
import { sameName } from './names';
import { Dialog } from './ui';
import { LIMITS, SUGGESTED_TAGS, type Direction } from './types';
import type { MapPoi } from './play';

export interface Rename {
  from: string; to: string; byUid: string; byName: string;
  /** who may vote: present players other than the proposer, fixed when the proposal is made */
  voterIds: string[]; voters: number; tally: { yes: number; no: number }; at: number;
}
export type PoiWithRename = MapPoi & { rename?: Rename | null };

const ballotRef = (gPath: string, poiId: string, uid: string) => doc(db, gPath, 'pois', poiId, 'renameVotes', uid);

/** Keep the student's Individual Zone copy in step (never on the practice map). */
async function syncZone(poi: MapPoi, uid: string, demo: boolean, data: Record<string, unknown>) {
  if (demo || !poi.zonePoiId || poi.ownerUid !== uid) return;
  await updateDoc(doc(db, coursePath, 'zones', uid, 'pois', poi.zonePoiId), data).catch(() => {});
}

/** Close a name vote: yes > m/2 changes the name; anything else keeps it. The proposer's client runs this. */
export async function closeRename(poi: PoiWithRename, gPath: string, uid: string, demo: boolean, allPois: MapPoi[], cancel = false): Promise<'changed' | 'kept' | null> {
  const r = poi.rename;
  if (!r) return null;
  const taken = allPois.some((p) => p.id !== poi.id && sameName(p.name, r.to));
  const ok = !cancel && r.tally.yes > r.voters / 2 && !taken;
  const b = writeBatch(db);
  // secret ballot: delete every ballot, only the counts remain (and then they go too)
  for (const id of r.voterIds) b.delete(ballotRef(gPath, poi.id, id));
  b.update(doc(db, gPath, 'pois', poi.id), ok ? { name: r.to, rename: null } : { rename: null });
  await b.commit();
  if (ok) await syncZone(poi, uid, demo, { name: r.to });
  return ok ? 'changed' : 'kept';
}

export function PoiEditDialog({ poi, gPath, demo, uid, myName, linked, voterIds, allPois, onClose, onNotice }: {
  poi: PoiWithRename; gPath: string; demo: boolean; uid: string; myName: string;
  /** number of causeways that use this POI */
  linked: number; voterIds: string[]; allPois: MapPoi[];
  onClose: () => void; onNotice: (t: string) => void;
}) {
  const [name, setName] = useState(poi.name);
  const [expl, setExpl] = useState(poi.explanation || '');
  const [measure, setMeasure] = useState(poi.measure || '');
  const [dir, setDir] = useState<Direction>(poi.desiredDirection ?? null);
  const [tags, setTags] = useState<string[]>(poi.tags || []);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const n = name.trim();
  const nameChanged = n !== poi.name;
  const needsVote = nameChanged && linked > 0;
  const allTags = Array.from(new Set([...SUGGESTED_TAGS, ...tags]));

  const save = async () => {
    if (!n) { setErr('חסר שם קצר.'); return; }
    if (n.length > LIMITS.name) { setErr('השם ארוך מדי: מושג אחד, עד 40 תווים.'); return; }
    if (nameChanged && allPois.some((p) => p.id !== poi.id && sameName(p.name, n))) { setErr('נקודת עניין בשם הזה כבר במפה.'); return; }
    if (expl.length > LIMITS.sentence) { setErr('משפט אחד מספיק, עד 140 תווים.'); return; }
    if (needsVote && poi.rename) { setErr('כבר יש הצעה לשם חדש שמחכה להצבעה.'); return; }
    setBusy(true);
    try {
      const details = { explanation: expl.trim(), measure: measure.trim(), desiredDirection: dir ?? null, tags };
      const ref = doc(db, gPath, 'pois', poi.id);
      if (needsVote && voterIds.length > 0) {
        const rename: Rename = { from: poi.name, to: n, byUid: uid, byName: myName, voterIds, voters: voterIds.length, tally: { yes: 0, no: 0 }, at: Date.now() };
        await updateDoc(ref, { ...details, rename });
        await syncZone(poi, uid, demo, details);
        onNotice('השם החדש עבר להצבעה של הקבוצה.');
      } else {
        // no causeway yet, or no one else here to vote: the name changes now
        await updateDoc(ref, { ...details, ...(nameChanged ? { name: n } : {}) });
        await syncZone(poi, uid, demo, { ...details, ...(nameChanged ? { name: n } : {}) });
        onNotice('השינויים נשמרו.');
      }
      onClose();
    } catch { setErr('השמירה לא הצליחה. אפשר לנסות שוב.'); } finally { setBusy(false); }
  };

  return (
    <Dialog title="עריכת נקודת העניין" onClose={onClose} labelId="poi-edit-h">
      <label className="field">שם קצר
        <input dir="auto" value={name} maxLength={60} onChange={(e) => { setName(e.target.value); setErr(''); }} aria-describedby="poi-edit-name-hint" />
        <span className="hint" id="poi-edit-name-hint">{linked > 0
          ? `כבר יש ${linked === 1 ? 'קשר סיבתי אחד' : `${linked} קשרים סיבתיים`} לנקודה הזו. שם חדש עובר להצבעה של הקבוצה.`
          : 'אפשר לשנות כל עוד אין קשרים סיבתיים לנקודה הזו.'}</span>
      </label>
      <label className="field">הסבר במשפט<textarea dir="auto" rows={2} value={expl} onChange={(e) => { setExpl(e.target.value); setErr(''); }} /></label>
      <label className="field">איך מודדים? <span className="hint">(לא חובה)</span><input dir="auto" value={measure} onChange={(e) => setMeasure(e.target.value)} /></label>
      <fieldset style={{ border: 0, margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
        <legend style={{ padding: 0, fontWeight: 600 }}>כיוון רצוי <span className="hint">(לא חובה)</span></legend>
        <div className="row">
          {([['up', 'נרצה יותר'], ['down', 'נרצה פחות'], ['depends', 'תלוי במצב']] as const).map(([k, l]) => (
            <button key={k} type="button" className={`chip ${k === 'depends' ? '' : k}`} aria-pressed={dir === k} onClick={() => setDir(dir === k ? null : k)}>{l}</button>
          ))}
        </div>
      </fieldset>
      <fieldset style={{ border: 0, margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
        <legend style={{ padding: 0, fontWeight: 600 }}>תגיות</legend>
        <div className="row">
          {allTags.map((t) => <button key={t} type="button" className="chip" aria-pressed={tags.includes(t)} onClick={() => setTags(tags.includes(t) ? tags.filter((x) => x !== t) : [...tags, t])}>{t}</button>)}
        </div>
      </fieldset>
      {err && <span className="error" role="alert">{err}</span>}
      <div className="row">
        <button className="btn" disabled={busy} onClick={save}>{needsVote && voterIds.length > 0 ? 'שמירה ושליחת השם להצבעה' : 'שמירה'}</button>
        <button className="btn quiet" onClick={onClose}>ביטול</button>
      </div>
      <span className="muted small">העריכה לא לוקחת תור.</span>
    </Dialog>
  );
}

/** One open name vote, as each person sees it in the side panel. */
export function RenameCard({ poi, gPath, uid, demo, allPois, connected, onShow }: {
  poi: PoiWithRename; gPath: string; uid: string; demo: boolean; allPois: MapPoi[]; connected: boolean; onShow: () => void;
}) {
  const r = poi.rename!;
  const isProposer = r.byUid === uid;
  const canVote = !isProposer && r.voterIds.includes(uid);
  const [mine, setMine] = useState<'yes' | 'no' | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const got = r.tally.yes + r.tally.no;

  useEffect(() => {
    if (!canVote) return;
    return onSnapshot(ballotRef(gPath, poi.id, uid), (s) => setMine(s.exists() ? (s.data().decision as 'yes' | 'no') : null), () => {});
  }, [canVote, gPath, poi.id, uid]);

  const vote = async (decision: 'yes' | 'no') => {
    setBusy(true);
    try {
      await runTransaction(db, async (tx) => {
        const pRef = doc(db, gPath, 'pois', poi.id);
        const p = await tx.get(pRef);
        const b = await tx.get(ballotRef(gPath, poi.id, uid));
        if (!p.data()?.rename || p.data()!.rename.at !== r.at) throw new Error('closed');
        const prev = b.exists() ? (b.data().decision as 'yes' | 'no') : null;
        if (prev === decision) return;
        const upd: Record<string, unknown> = { [`rename.tally.${decision}`]: increment(1) };
        if (prev) upd[`rename.tally.${prev}`] = increment(-1);
        tx.set(ballotRef(gPath, poi.id, uid), { decision, at: r.at });
        tx.update(pRef, upd);
      });
    } catch { /* the vote closed meanwhile */ } finally { setBusy(false); }
  };

  return (
    <section className="card" aria-label="הצעה לשינוי שם" style={{ gap: 6, fontSize: 13, borderInlineStart: '4px solid var(--purple)', background: 'var(--lilac)' }}>
      <strong style={{ color: 'var(--purple)' }}>הצעה לשינוי שם</strong>
      <span>{isProposer ? 'ההצעה שלך' : <>הצעה של <bdi>{r.byName}</bdi></>}: לשנות את ״<bdi>{r.from}</bdi>״ ל״<bdi>{r.to}</bdi>״.</span>
      <button className="link-btn" style={{ alignSelf: 'flex-start' }} onClick={onShow}>הצגה במפה</button>
      {canVote && (mine
        ? <span role="status">ההצבעה שלך נשלחה: {mine === 'yes' ? 'בעד' : 'נגד'}. אפשר לשנות עד הקול האחרון.</span>
        : <span>הקשרים הסיבתיים נשארים, עם השם החדש.</span>)}
      {canVote && <div className="row">
        <button className={mine === 'yes' ? 'btn' : 'btn quiet'} aria-pressed={mine === 'yes'} disabled={busy || !connected} onClick={() => vote('yes')}>בעד</button>
        <button className={mine === 'no' ? 'btn' : 'btn quiet'} aria-pressed={mine === 'no'} disabled={busy || !connected} onClick={() => vote('no')}>נגד</button>
      </div>}
      <span role="status">קולות שהגיעו: {got} מתוך {r.voters}</span>
      {!isProposer && !canVote && <span className="muted small">ההצבעה פתוחה למי שהיו כאן כשההצעה נשלחה.</span>}
      {isProposer && <div className="row">
        <button className="btn quiet" disabled={busy || !connected} onClick={() => setConfirmClose(true)}>סגירת ההצבעה</button>
        <button className="link-btn" disabled={busy || !connected} onClick={async () => { setBusy(true); try { await closeRename(poi, gPath, uid, demo, allPois, true); } finally { setBusy(false); } }}>ביטול ההצעה</button>
      </div>}
      {confirmClose && (
        <Dialog title="לסגור עכשיו?" onClose={() => setConfirmClose(false)} labelId="rename-close-h">
          <p>קול שחסר לא נספר בעד. השם משתנה רק אם יותר ממחצית הקולות בעד.</p>
          <div className="row"><button className="btn" onClick={async () => { setConfirmClose(false); setBusy(true); try { await closeRename(poi, gPath, uid, demo, allPois); } finally { setBusy(false); } }}>סגירה</button>
            <button className="btn quiet" onClick={() => setConfirmClose(false)}>חזרה</button></div>
        </Dialog>
      )}
    </section>
  );
}
