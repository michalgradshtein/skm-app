import { useEffect, useState } from 'react';
import { FEEDBACK_PARTS, ITEM_COUNT, NOTE_MAX, PART_RANGES, SCALE_HIGH, SCALE_LOW } from './feedback';

/** The 11 items, grouped by part, each rated 1 to 5, and a note. Used by students and by the instructor. */
export function FeedbackForm({ scores, note, onScores, onNote, noteLabel, showMissing, question }: {
  /** the presenting team's research question, shown above the items about it */
  question?: string;
  scores: (number | null)[];
  note: string;
  onScores: (s: (number | null)[]) => void;
  onNote: (n: string) => void;
  noteLabel: string;
  /** after a save attempt with gaps: mark the unanswered items */
  showMissing: boolean;
}) {
  const set = (i: number, v: number) => { const s = scores.slice(); s[i] = v; onScores(s); };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {FEEDBACK_PARTS.map((part, pi) => (
        <section key={part.title} className="fb-part" aria-labelledby={`fb-part-${pi}`}>
          <h3 id={`fb-part-${pi}`} className="fb-part-title">{part.title}</h3>
          {pi === 0 && question?.trim() && <p className="fb-question" dir="auto">{question.trim()}</p>}
          {part.items.map((text, k) => {
            const i = PART_RANGES[pi][0] + k;
            const missing = showMissing && scores[i] == null;
            return (
              <fieldset key={i} id={`fb-item-${i}`} className={missing ? 'fb-item missing' : 'fb-item'}>
                <legend className="fb-legend">{text}{missing && <span className="error" style={{ display: 'block', fontSize: 13 }}>עוד לא נבחר מספר</span>}</legend>
                <div className="fb-scale" role="radiogroup" aria-label={text}>
                  {[1, 2, 3, 4, 5].map((v) => (
                    <label key={v} className={scores[i] === v ? 'fb-opt on' : 'fb-opt'}>
                      <input type="radio" name={`fb-${i}`} value={v} checked={scores[i] === v} onChange={() => set(i, v)} className="sr-only" />
                      <span aria-hidden="true">{v}</span>
                      <span className="sr-only">{v === 1 ? `1, ${SCALE_LOW}` : v === 5 ? `5, ${SCALE_HIGH}` : String(v)}</span>
                    </label>
                  ))}
                </div>
                <div className="fb-ends" aria-hidden="true"><span dir="rtl">{SCALE_LOW}</span><span dir="rtl">{SCALE_HIGH}</span></div>
              </fieldset>
            );
          })}
        </section>
      ))}
      <label className="field">{noteLabel}
        <textarea dir="auto" rows={4} maxLength={NOTE_MAX} value={note} onChange={(e) => onNote(e.target.value)} />
        <span className="hint">לא חובה.</span>
      </label>
    </div>
  );
}

export const emptyScores = (): (number | null)[] => Array.from({ length: ITEM_COUNT }, () => null);
export const firstMissing = (s: (number | null)[]) => s.findIndex((x) => x == null);
export const scrollToItem = (i: number) => {
  const el = document.getElementById(`fb-item-${i}`);
  el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el?.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true });
};

/** Unsaved answers kept on this device, so a refresh or a dropped connection does not lose them. */
export function readDraft(key: string): { s: (number | null)[]; n: string } | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const d = JSON.parse(raw);
    return Array.isArray(d.s) && d.s.length === ITEM_COUNT ? { s: d.s, n: typeof d.n === 'string' ? d.n : '' } : null;
  } catch { return null; }
}
export function writeDraft(key: string, s: (number | null)[], n: string) { try { localStorage.setItem(key, JSON.stringify({ s, n })); } catch { /* no storage */ } }
export function clearDraft(key: string) { try { localStorage.removeItem(key); } catch { /* no storage */ } }

/** "saved" message that also says when the connection is slow */
export function useSlowNotice(busy: boolean) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!busy) { setSlow(false); return; }
    const t = setTimeout(() => setSlow(true), 6000);
    return () => clearTimeout(t);
  }, [busy]);
  return slow;
}
