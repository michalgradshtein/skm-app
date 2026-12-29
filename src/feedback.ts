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
export const SCALE_LOW = 'בכלל לא';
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
  /** which of the two is open on the screen; both are kept and both can be submitted */
  addKind: 'poi' | 'link';
  /** up to two new POIs, each with an explanation or a measure */
  addPoi: string; addWhy: string; addMeasure: string;
  addPoi2: string; addWhy2: string; addMeasure2: string;
  /** one new causeway, between any two of: the POIs on the map, and the new ones above */
  linkFrom: string;
  linkPoi: string;
  linkSign: '+' | '-';
  /** what it rests on, as on the maps: personal experience or external evidence */
  linkSource: 'personal' | 'external' | '';
}
export const emptyMaps = (): MapAnswers => ({ meet: '', ownPoi: '', theirPoi: '', meetWhy: '', addKind: 'poi', addPoi: '', addWhy: '', addMeasure: '', addPoi2: '', addWhy2: '', addMeasure2: '', linkFrom: '', linkPoi: '', linkSign: '+', linkSource: '' });
export const readMaps = (m: unknown): MapAnswers => ({ ...emptyMaps(), ...(m && typeof m === 'object' ? m as Partial<MapAnswers> : {}) });

const has = (x: string | undefined) => !!x?.trim();
/** an explanation is a short sentence, not a word */
const explains = (x: string | undefined) => (x?.trim().split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length ?? 0) >= 3;
export const meetParts = (m: MapAnswers) => [
  { label: 'נקודה מהמפה של הצוות שלך', done: has(m.ownPoi) },
  { label: 'נקודה מהמפה של הצוות שהציג', done: has(m.theirPoi) },
  { label: 'הסבר', done: explains(m.meetWhy) },
];
export interface NewPoi { name: string; why: string; measure: string }
export const newPois = (m: MapAnswers): NewPoi[] => [{ name: m.addPoi.trim(), why: m.addWhy, measure: m.addMeasure }, { name: m.addPoi2.trim(), why: m.addWhy2, measure: m.addMeasure2 }];
const poiDone = (p: NewPoi) => has(p.name) && (explains(p.why) || has(p.measure));
/** the suggested causeway's two ends, or empty names while it is not complete */
export const addLink = (m: MapAnswers): [string, string] => has(m.linkFrom) && has(m.linkPoi) && m.linkFrom !== m.linkPoi ? [m.linkFrom, m.linkPoi] : ['', ''];
const linkDone = (m: MapAnswers) => has(addLink(m)[0]) && has(m.linkSource);
export const addParts = (m: MapAnswers) => [
  { label: 'נקודת עניין, עם הסבר או מדידה', done: newPois(m).some(poiDone) },
  { label: 'קשר, עם מקור', done: linkDone(m) },
];
/** counts (Michal, Dec 29): a word alone never does. The maps meet: a POI from each map, or one POI with an explanation. */
export const meetAnswered = (m: MapAnswers) => (has(m.ownPoi) && has(m.theirPoi)) || ((has(m.ownPoi) || has(m.theirPoi)) && explains(m.meetWhy));
/** What enriches the map: a POI with an explanation or a measure (one is enough), or a causeway with its source marked. */
export const addAnswered = (m: MapAnswers) => newPois(m).some(poiDone) || linkDone(m);
export const SOURCE_HE = { personal: 'ניסיון אישי', external: 'ראיה חיצונית' } as const;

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

/** a team other than mine is open for feedback, and the deadline hasn't passed */
export const feedbackWaits = (course: (NonNullable<HasDeadline> & { feedbackOpen?: string[] }) | null | undefined, own: string | null | undefined) =>
  (course?.feedbackOpen || []).some((g) => g !== own) && !feedbackClosed(course as HasDeadline);

/** The final presentations in order, by group number (Michal, Dec 29, 2026). A team that isn't here goes last. */
export const PRESENTATIONS: { title: string; groups: number[]; times?: string[] }[] = [
  { title: 'יום שלישי, 29 בדצמבר', groups: [12, 11, 8, 7, 6], times: ['20:05', '20:20', '20:35', '20:50', '21:05'] },
  { title: 'יום שלישי, 5 בינואר', groups: [3, 5, 4, 9] },
];
const PRESENT_ORDER = PRESENTATIONS.flatMap((d) => d.groups);
export const presentRank = (n: number) => { const i = PRESENT_ORDER.indexOf(n); return i < 0 ? PRESENT_ORDER.length + n : i; };
/** the day's heading above its first team in the list, and the team's time */
export const presentDay = (n: number) => PRESENTATIONS.findIndex((d) => d.groups.includes(n));
export const presentTime = (n: number) => { const d = PRESENTATIONS[presentDay(n)]; return d?.times?.[d.groups.indexOf(n)] || ''; };
