import type { Timestamp } from 'firebase/firestore';

export type GroupPlay = 'closed' | 'open' | 'paused';
export type Direction = 'up' | 'down' | 'depends' | null;
export type Sign = '+' | '-';

export interface Course {
  topic: string;
  expiresAt: Timestamp;
  instructorUid?: string;
  groupPlay: GroupPlay;
  playSessionId: number;
  demoGroupId?: string;
  /** false = students can only sign in and choose a group. Missing = open. */
  workOpen?: boolean;
  /** group score shown to students (PRD 5.14). Missing = off */
  scoreOn?: boolean;
  /** students can open the leaderboard of all groups (Michal, Nov 29: changes ADR 26). Missing = off */
  leaderboardOn?: boolean;
  /** students can open their group's analysis report (Release 2). Missing = off */
  reportOn?: boolean;
  /** how many students are in the course (set by the instructor), for "signed in: n of N" */
  expectedStudents?: number;
  /** a soft two-minute sand timer for each causeway proposal, as in the original game. Missing = off */
  timerOn?: boolean;
  /** game: "מה עשינו היום" when group play is paused or closed. Missing = off */
  recapOn?: boolean;
  /** game: the team goal, depth 0.50 (the original game's win). Missing = off */
  goalOn?: boolean;
  /** game: one surprise card per session, after the first full round. Missing = off */
  surpriseOn?: boolean;
  /** when the current group-play session was opened (for the recap) */
  playOpenedAt?: Timestamp;
  /** peer feedback on the final presentations: the teams open for feedback (from their presentation until the deadline) */
  feedbackOpen?: string[];
  /** every team that was ever opened for feedback (for the share of teams each student rated) */
  feedbackOpened?: string[];
  /** one submission deadline for all teams */
  feedbackDeadline?: Timestamp;
  /** the team opened last and when (ms): shown first as "presenting now" for a while */
  feedbackNow?: { id: string; at: number } | null;
}

/** An intervention idea at a leverage point, shared with the whole group (report, Release 2; changes ADR 14) */
export interface Intervention {
  id: string;
  poiId: string;
  text: string;
  direction: 'up' | 'down';
  authorUid: string;
  authorName: string;
  createdAt?: Timestamp;
}

export interface Member {
  id: string;
  name: string;
  email: string;
  groupId: string | null;
  privacyAckAt: Timestamp | null;
  removed: boolean;
}

export interface Group {
  id: string;
  /** practice map only: the students the instructor invited (their own groups don't change) */
  demoPlayers?: { uid: string; name: string }[];
  number: number;
  name: string;
  memberCount: number;
  isDemo?: boolean;
  /** hidden from the students' groups board (e.g. a test group); its members still use it */
  hidden?: boolean;
  /** members' names, so the groups board can show who is in each group before joining: uid -> name */
  roster?: Record<string, string>;
  /** a group under the minimum size asked the instructor to approve it */
  smallRequest?: { byUid: string; byName: string; size: number; at: number } | null;
  /** the instructor approved this group although it is under the minimum size */
  smallApproved?: boolean;
  question: string;
  questionHistory: { text: string; at: Timestamp; byUid: string }[];
  firstRoundDone?: boolean;
  /** the group's score, kept up to date by the instructor's signed-in app, for the leaderboard */
  score?: number;
}

export interface ZonePoi {
  id: string;
  name: string;
  explanation: string;
  tags: string[];
  measure: string;
  desiredDirection: Direction;
  mapPoiId: string | null;
  instructorNote?: string;
  noteAt?: Timestamp | null;
  noteSeenAt?: Timestamp | null;
  createdAt?: Timestamp;
}

export interface EndRef { kind: 'zone' | 'map'; id: string }

export interface ZoneCauseway {
  id: string;
  from: EndRef | null;
  to: EndRef | null;
  sign: Sign;
  why: string;
  mapCausewayId: string | null;
  createdAt?: Timestamp;
}

export const SUGGESTED_TAGS = ['שימושים בבינה', 'רגשות', 'תפקוד', 'תקשורת וקשרים'];
export const LIMITS = { name: 40, sentence: 140 };
/** group size: the map opens from MIN (or with the instructor's approval); no one joins past MAX */
export const GROUP_SIZE = { min: 4, max: 5 };
