// Peer feedback on the final presentations to management (Dec 29 and Jan 5).
// The same 11 items as Michal's evaluation sheet (v8), rated 1 to 5.
// Grade: per part, the mean of its items; points = mean / 5 × the part's weight (sum 100).
// Final presentation grade = 20% peers + 80% instructor (Michal, Dec 27).

export interface FeedbackPart { title: string; weight: number; items: string[] }

export const FEEDBACK_PARTS: FeedbackPart[] = [
  { title: 'שאלת המחקר', weight: 10, items: [
    'הצוות הסביר בצורה ברורה מה הוביל אותו לשאלה הזו.',
    'הצוות הסביר בצורה ברורה למה השאלה חשובה לארגון.',
  ] },
  { title: 'המפה והנתונים', weight: 25, items: [
    'הצוות הסביר בצורה ברורה מה המספרים אומרים על המפה.',
    'הצוות הסביר בצורה ברורה איפה המפה חזקה ואיפה היא דלה.',
  ] },
  { title: 'תובנות והמלצות לפעולה', weight: 40, items: [
    'הצוות הסביר איך התובנות נשענות על משהו שרואים במפה.',
    'הצוות הסביר בצורה ברורה את ההמלצות: מה עושים, מי אחראי ואיך נדע שזה עבד.',
    'הצוות הדגים בצורה משכנעת שההנהלה באמת יכולה ליישם את ההמלצות.',
  ] },
  { title: 'ערפל וסימני שאלה', weight: 10, items: [
    'הצוות הסביר בצורה ברורה מה עוד לא ידוע.',
    'הצוות הציע דרך לברר את מה שעוד לא ידוע.',
  ] },
  { title: 'רפלקציה צוותית', weight: 15, items: [
    'הצוות הסביר בצורה ברורה מה למד על עבודה משותפת עם בינה מלאכותית.',
    'הצוות נתן דוגמאות אמיתיות מהעבודה, לא רק משפטים כלליים.',
  ] },
];

export const ITEM_COUNT = FEEDBACK_PARTS.reduce((n, p) => n + p.items.length, 0); // 11
export const PEER_SHARE = 0.2;
export const NOTE_MAX = 1000;
export const SCALE_LOW = 'לא בכלל';
export const SCALE_HIGH = 'במידה רבה';

/** A rating as stored: one score (1 to 5) per item, in the order above. */
export interface Rating {
  uid: string;
  scores: number[];
  note?: string;
  raterName?: string;
  /** the rater's team when they rated (null = no team) */
  raterGroupId?: string | null;
  maps?: Partial<MapAnswers>;
  /** marked by the instructor: this map answer does not count */
  voidMeet?: boolean;
  voidAdd?: boolean;
}

export const validScores = (s: unknown): s is number[] =>
  Array.isArray(s) && s.length === ITEM_COUNT && s.every((x) => Number.isInteger(x) && x >= 1 && x <= 5);

/** item index ranges for each part */
export const PART_RANGES = (() => {
  let i = 0;
  return FEEDBACK_PARTS.map((p) => { const r = [i, i + p.items.length] as const; i += p.items.length; return r; });
})();

/** mean of each part's items (1 to 5), for one rating */
export function partMeans(scores: number[]): number[] {
  return PART_RANGES.map(([a, b]) => { const xs = scores.slice(a, b); return xs.reduce((s, x) => s + x, 0) / xs.length; });
}

/** points out of 100 from part means */
export function pointsFromMeans(means: number[]): number {
  return FEEDBACK_PARTS.reduce((s, p, i) => s + (means[i] / 5) * p.weight, 0);
}

export interface TeamResult {
  /** valid peer ratings counted */
  count: number;
  /** average part means across peers (null when no peer rated) */
  peerMeans: number[] | null;
  peerPoints: number | null;
  minePoints: number | null;
  /** 20% peers + 80% instructor; with no peer rating, the instructor's score alone */
  final: number | null;
  /** ratings left out: the rater is (now) in the team being rated, or the scores are not complete */
  excluded: number;
}

/**
 * Peer average: each part is the mean over raters of that rater's part mean.
 * A rater who is in the presenting team now is left out (the rules stop this at save time; this covers a later team switch).
 */
export function teamResult(groupId: string, ratings: Rating[], mine: number[] | null, currentTeamOf: (uid: string) => string | null | undefined): TeamResult {
  const ok = ratings.filter((r) => validScores(r.scores) && currentTeamOf(r.uid) !== groupId && r.raterGroupId !== groupId);
  const excluded = ratings.length - ok.length;
  const peerMeans = ok.length
    ? FEEDBACK_PARTS.map((_, i) => ok.reduce((s, r) => s + partMeans(r.scores)[i], 0) / ok.length)
    : null;
  const peerPoints = peerMeans ? pointsFromMeans(peerMeans) : null;
  const minePoints = mine && validScores(mine) ? pointsFromMeans(partMeans(mine)) : null;
  const final = minePoints === null ? null : peerPoints === null ? minePoints : PEER_SHARE * peerPoints + (1 - PEER_SHARE) * minePoints;
  return { count: ok.length, peerMeans, peerPoints, minePoints, final, excluded };
}

// ---------- one deadline for all teams ----------
/** January 20, 2027, 9:00 in Israel (Michal, Dec 29); used until another date is saved */
export const DEFAULT_DEADLINE = Date.parse('2027-01-20T09:00:00+02:00');
type HasDeadline = { feedbackDeadline?: { toMillis(): number } } | null | undefined;
export const deadlineMs = (c: HasDeadline) => c?.feedbackDeadline?.toMillis() ?? DEFAULT_DEADLINE;
export const feedbackClosed = (c: HasDeadline) => Date.now() >= deadlineMs(c);
export function deadlineText(c: HasDeadline) {
  const d = new Date(deadlineMs(c));
  const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', ...o }).format(d);
  return `${f({ weekday: 'long' })}, ${f({ day: 'numeric', month: 'long' })}, בשעה ${f({ hour: 'numeric', minute: '2-digit' })}`;
}

// ---------- the two map questions ----------
/** Where do the maps meet, and what could enrich the presenting team's map. Names are kept beside ids, so an answer stays readable if a map changes. */
export interface MapAnswers {
  /** do the maps already meet? */
  meet: 'yes' | 'no' | '';
  /** a POI on the writer's own map, and one on the presenting team's map */
  ownPoi: string;
  theirPoi: string;
  meetWhy: string;
  /** what to add: a new POI (its link to the map is optional), or a new causeway between two POIs already on the map */
  addKind: 'poi' | 'link';
  linkFrom: string;
  /** a POI worth adding, how to measure it, and its causeway to the presenting team's map */
  addPoi: string;
  addMeasure: string;
  /** out: the new POI affects linkPoi. in: linkPoi affects the new POI */
  linkDir: 'out' | 'in';
  linkPoi: string;
  linkSign: '+' | '-';
  addWhy: string;
  /** what a suggested causeway rests on, as on the maps: personal experience or external evidence */
  linkSource: 'personal' | 'external' | '';
}
export const emptyMaps = (): MapAnswers => ({ meet: '', ownPoi: '', theirPoi: '', meetWhy: '', addKind: 'poi', linkFrom: '', addPoi: '', addMeasure: '', linkDir: 'out', linkPoi: '', linkSign: '+', addWhy: '', linkSource: '' });
export const readMaps = (m: unknown): MapAnswers => ({ ...emptyMaps(), ...(m && typeof m === 'object' ? m as Partial<MapAnswers> : {}) });

const has = (x: string | undefined) => !!x?.trim();
/** an explanation is a short sentence, not a word */
const explains = (x: string | undefined) => (x?.trim().split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length ?? 0) >= 3;
export const meetParts = (m: MapAnswers) => [
  { label: 'נקודה מהמפה של הצוות שלך', done: has(m.ownPoi) },
  { label: 'נקודה מהמפה של הצוות שהציג', done: has(m.theirPoi) },
  { label: 'הסבר', done: explains(m.meetWhy) },
];
export const addParts = (m: MapAnswers) => m.addKind === 'link'
  ? [{ label: 'קשר בין שתי נקודות', done: has(m.linkFrom) && has(m.linkPoi) && m.linkFrom !== m.linkPoi }, { label: 'מקור', done: has(m.linkSource) }]
  : [{ label: 'נקודת עניין', done: has(m.addPoi) }, { label: 'הסבר', done: explains(m.addWhy) }, { label: 'מדידה', done: has(m.addMeasure) }, { label: 'קשר למפה, עם מקור', done: has(m.linkPoi) && has(m.linkSource) }];
/** counts (Michal, Dec 29): a word alone never does. The maps meet: a POI from each map, or one POI with an explanation. */
export const meetAnswered = (m: MapAnswers) => (has(m.ownPoi) && has(m.theirPoi)) || ((has(m.ownPoi) || has(m.theirPoi)) && explains(m.meetWhy));
/** What enriches the map: a POI with an explanation or a measure (one is enough), or a causeway with its source marked. */
export const addAnswered = (m: MapAnswers) => m.addKind === 'link'
  ? has(m.linkFrom) && has(m.linkPoi) && m.linkFrom !== m.linkPoi && has(m.linkSource)
  : has(m.addPoi) && (explains(m.addWhy) || has(m.addMeasure) || (has(m.linkPoi) && has(m.linkSource)));
export const SOURCE_HE = { personal: 'ניסיון אישי', external: 'ראיה חיצונית' } as const;

/** the suggested causeway's two ends, or empty names when there is none */
export const addLink = (m: MapAnswers, name = m.addPoi.trim() || 'הנקודה החדשה'): [string, string] =>
  !m.linkPoi ? ['', ''] : m.addKind === 'link' ? [m.linkFrom, m.linkPoi] : m.linkDir === 'out' ? [name, m.linkPoi] : [m.linkPoi, name];

// ---------- the automatic grade for giving feedback (10% of the course grade): completeness, not quality ----------
export const GIVING = { rating: 40, meet: 30, add: 30 };
/** points for one submitted feedback, out of 100. A student with no team has no map to compare: the second question counts for both. */
export function givingPoints(maps: MapAnswers, hasTeam: boolean, voided: { meet?: boolean; add?: boolean } = {}): number {
  const meet = hasTeam && meetAnswered(maps) && !voided.meet ? GIVING.meet : 0;
  const add = addAnswered(maps) && !voided.add ? (hasTeam ? GIVING.add : GIVING.meet + GIVING.add) : 0;
  return GIVING.rating + meet + add;
}
/** the grade: the average over every team opened for feedback, own team left out; a team with no submitted feedback counts 0 */
export function givingGrade(ownTeam: string | null, opened: string[], points: Record<string, number>): { rated: number; of: number; grade: number | null } {
  const due = opened.filter((g) => g !== ownTeam);
  const rated = due.filter((g) => points[g] !== undefined).length;
  return { rated, of: due.length, grade: due.length ? due.reduce((s, g) => s + (points[g] ?? 0), 0) / due.length : null };
}

export const round1 = (x: number | null) => (x === null ? '' : (Math.round(x * 10) / 10).toString());
