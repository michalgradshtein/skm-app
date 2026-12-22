import { useEffect, useState } from 'react';
import { collection, doc, onSnapshot, query, where, type Timestamp } from 'firebase/firestore';
import { db } from './firebase';
import { coursePath } from './session';
import type { Direction, Member, Sign, ZoneCauseway, ZonePoi } from './types';
import type { Tally } from './discussion';

export type Phase = 'turn' | 'listening' | 'voting' | 'result' | 'discussion';
export interface Evidence { kind: 'personal' | 'external'; source?: 'public' | 'academic' | 'ourData'; link?: string; note?: string }

export interface MapPoi {
  id: string; name: string; explanation: string; tags: string[]; measure: string; desiredDirection: Direction;
  ownerUid: string; ownerName: string; zonePoiId: string; x: number; y: number; createdAt?: Timestamp;
  /** moved by hand: the end-of-turn tidy leaves it where it is */
  pinned?: boolean;
}
export interface MapCauseway {
  id: string; from: string; to: string; sign: Sign; why: string; proposerUid: string; proposerName: string;
  proposerEvidence: Evidence; status: 'listening' | 'voting' | 'accepted' | 'parked' | 'fog' | 'returning';
  round: number; tally: Tally; lastResult?: { outcome: 'accepted' | 'parked' | 'fog'; yes: number; no: number; undecided: number; personal: number; external: number; at?: number } | null;
  createdAt?: Timestamp;
  hasExternal: boolean; zoneCausewayId?: string | null; previousStatus?: string;
}
export interface PlayState {
  /** practice map only: the first round (one POI each) is done; real groups keep this on the group */
  firstRoundDone?: boolean;
  /** practice map only: players' names (students can't read members of other groups) */
  names?: Record<string, string>;
  /** practice map only: the instructor, who plays first and stays in the turn order */
  host?: string;
  sessionId: number; order: string[]; currentUid: string | null; phase: Phase; actionDone: boolean;
  lastAction: { kind: 'poi' | 'causeway' | 'revote'; id: string } | null; causewayId: string | null;
  discussion: { key: string; text: string; then?: 'listen' } | null;
  latestDiscussion: { text: string; at: number } | null;
  relayout: { byUid: string; at: number; previous: Record<string, { x: number; y: number }> } | null;
  resultFor?: string | null;
  /** when listening began on the proposal in focus (ms, the proposer's clock): drives the soft two-minute timer */
  timerAt?: number | null;
  /** game: this session's surprise card; done = the group talked about it */
  surprise?: { key: string; text: string; sessionId: number; done: boolean } | null;
  surprisesUsed?: string[];
}

export const EMPTY_TALLY: Tally = { yes: 0, no: 0, undecided: 0, personal: 0, external: 0, voters: 0 };

export function useGroupMap(groupId: string | undefined, uid: string | undefined) {
  const [pois, setPois] = useState<MapPoi[]>([]);
  const [causeways, setCauseways] = useState<MapCauseway[]>([]);
  const [state, setState] = useState<PlayState | null>(null);
  const [stateLoaded, setStateLoaded] = useState(false);
  const [members, setMembers] = useState<Member[]>([]);
  const [myPois, setMyPois] = useState<ZonePoi[]>([]);
  const [myCauseways, setMyCauseways] = useState<ZoneCauseway[]>([]);
  const [synced, setSynced] = useState(true);

  useEffect(() => {
    if (!groupId) return;
    const g = `${coursePath}/groups/${groupId}`;
    const a = onSnapshot(collection(db, g, 'pois'), { includeMetadataChanges: true }, (s) => {
      setPois(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MapPoi, 'id'>) })));
      setSynced(!s.metadata.hasPendingWrites);
    });
    const b = onSnapshot(collection(db, g, 'causeways'), (s) => setCauseways(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MapCauseway, 'id'>) }))));
    const c = onSnapshot(doc(db, g, 'play', 'state'), (s) => { setState(s.exists() ? (s.data() as PlayState) : null); setStateLoaded(true); });
    const m = onSnapshot(query(collection(db, coursePath, 'members'), where('groupId', '==', groupId)), (s) =>
      setMembers(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Member, 'id'>) })).filter((x) => !x.removed)));
    return () => { a(); b(); c(); m(); };
  }, [groupId]);

  useEffect(() => {
    if (!uid) return;
    const a = onSnapshot(collection(db, coursePath, 'zones', uid, 'pois'), (s) => setMyPois(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ZonePoi, 'id'>) }))));
    const b = onSnapshot(collection(db, coursePath, 'zones', uid, 'causeways'), (s) => setMyCauseways(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ZoneCauseway, 'id'>) }))));
    return () => { a(); b(); };
  }, [uid]);

  return { pois, causeways, state, stateLoaded, members, myPois, myCauseways, synced };
}
