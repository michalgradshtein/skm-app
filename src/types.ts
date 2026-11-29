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
  number: number;
  name: string;
  memberCount: number;
  isDemo?: boolean;
  /** hidden from the students' groups board (e.g. a test group); its members still use it */
  hidden?: boolean;
  question: string;
  questionHistory: { text: string; at: Timestamp; byUid: string }[];
  firstRoundDone?: boolean;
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
