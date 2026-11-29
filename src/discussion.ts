// Discussion questions: fixed rules, no AI (spec 7.9). Wording approved by Michal, Nov 29, 2026.
export interface Tally { yes: number; no: number; undecided: number; personal: number; external: number; voters: number }
export type Outcome = 'accepted' | 'parked' | 'fog';

export const Q = {
  fog: 'ערפל. מה חסר לנו כדי לראות את זה ברור יותר?',
  split: 'חלק מאיתנו לא השתכנעו. איזו ראיה הייתה משנה את התמונה?',
  parked: 'הקשר הזה עבר להמתנה. מה גרם לנו לפקפק בו?',
  revote: 'חוזרים לקשר הזה. מה השתנה מאז ההצבעה הקודמת?',
  loopR: 'נסגרה לולאה מעצימה! איפה רואים אותה בארגון, ומה היא עושה לו?',
  loopB: 'נסגרה לולאה מאזנת! איפה רואים אותה בארגון, ומה היא עושה לו?',
  splitPersonal: 'ראינו את זה אחרת. מה כל אחד ואחת ראו אצלם?',
};

/** The rule: more than half yes → accepted; more than half no → parked; otherwise FOG. Missing votes = undecided. */
export function decide(t: Tally): { outcome: Outcome; final: Tally } {
  const counted = t.yes + t.no + t.undecided;
  const final = { ...t, undecided: t.undecided + Math.max(0, t.voters - counted) };
  const half = final.voters / 2;
  const outcome: Outcome = final.yes > half ? 'accepted' : final.no > half ? 'parked' : 'fog';
  return { outcome, final };
}

/** At most one question per result; first match wins. */
export function questionAfterResult(outcome: Outcome, t: Tally, closedLoop: 'reinforcing' | 'balancing' | null): { key: string; text: string } | null {
  const split = (outcome === 'accepted' && t.no > 0) || (outcome === 'parked' && t.yes > 0);
  if (outcome === 'fog') return { key: 'fog', text: Q.fog };
  if (split && t.external > 0) return { key: 'split', text: Q.split };
  if (outcome === 'parked') return { key: 'parked', text: Q.parked };
  if (outcome === 'accepted' && closedLoop) return { key: 'loop', text: closedLoop === 'reinforcing' ? Q.loopR : Q.loopB };
  if (split) return { key: 'splitPersonal', text: Q.splitPersonal };
  return null;
}

export const OUTCOME_HE: Record<Outcome, { head: string; line: string }> = {
  accepted: { head: 'התקבל', line: 'רוב הקולות: השתכנעתי.' },
  parked: { head: 'עבר לקשרים בהמתנה', line: 'רוב הקולות: לא השתכנעתי. אפשר להחזיר את הקשר להצבעה בתור אחר.' },
  fog: { head: 'ערפל', line: 'אין רוב. הקשר נשאר במפה, מסומן ב־?, ואפשר להחזיר אותו להצבעה.' },
};
