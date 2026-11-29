import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { onAuthStateChanged, signInWithPopup, signInWithRedirect, signOut, type User } from 'firebase/auth';
import { doc, getDoc, onSnapshot, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { auth, db, googleProvider, COURSE_ID, INSTRUCTOR_EMAIL } from './firebase';
import type { Course, Group, Member } from './types';

interface SessionValue {
  ready: boolean;
  user: User | null;
  member: Member | null;
  course: Course | null;
  group: Group | null;
  isInstructor: boolean;
  expired: boolean;
  /** students may edit the group and their Individual Zone */
  workOpen: boolean;
  signInError: string;
  popupBlocked: boolean;
  signIn: () => Promise<void>;
  logOut: () => Promise<void>;
  ackPrivacy: () => Promise<void>;
  /** the student's own ID number (stored apart: only the student and the instructor can read it) */
  idNumber: string | null;
  detailsReady: boolean;
  saveDetails: (name: string, idNumber: string) => Promise<void>;
}

const Ctx = createContext<SessionValue | null>(null);
export const useSession = () => {
  const v = useContext(Ctx);
  if (!v) throw new Error('SessionProvider missing');
  return v;
};

export const coursePath = `courses/${COURSE_ID}`;

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [member, setMember] = useState<Member | null>(null);
  const [memberReady, setMemberReady] = useState(false);
  const [course, setCourse] = useState<Course | null>(null);
  const [group, setGroup] = useState<Group | null>(null);
  const [signInError, setSignInError] = useState('');
  const [popupBlocked, setPopupBlocked] = useState(false);

  useEffect(() => onAuthStateChanged(auth, (u) => { setUser(u); setAuthReady(true); if (!u) { setMember(null); setMemberReady(true); } }), []);

  const isInstructor = !!user?.email && user.email.toLowerCase() === INSTRUCTOR_EMAIL;

  // course document
  useEffect(() => {
    if (!user) { setCourse(null); return; }
    return onSnapshot(doc(db, coursePath), (s) => setCourse(s.exists() ? (s.data() as Course) : null), () => setCourse(null));
  }, [user]);

  // my member document: create it on first sign-in
  useEffect(() => {
    if (!user) return;
    setMemberReady(false);
    const ref = doc(db, coursePath, 'members', user.uid);
    let created = false;
    const unsub = onSnapshot(ref, async (s) => {
      if (!s.exists()) {
        if (created) return;
        created = true;
        try {
          const snap = await getDoc(ref);
          if (!snap.exists()) {
            await setDoc(ref, {
              name: user.displayName || user.email || '',
              email: (user.email || '').toLowerCase(),
              groupId: null,
              privacyAckAt: null,
              removed: false,
              createdAt: serverTimestamp(),
            });
          }
        } catch { setMemberReady(true); }
        return;
      }
      setMember({ id: s.id, ...(s.data() as Omit<Member, 'id'>) });
      setMemberReady(true);
    }, () => setMemberReady(true));
    return unsub;
  }, [user]);

  // my private details: ID number, in a separate document only I and the instructor can read
  const [idNumber, setIdNumber] = useState<string | null>(null);
  const [detailsReady, setDetailsReady] = useState(false);
  useEffect(() => {
    if (!user) return;
    setDetailsReady(false);
    return onSnapshot(doc(db, coursePath, 'private', user.uid), (s) => { setIdNumber(s.exists() ? (s.data().idNumber as string) || null : null); setDetailsReady(true); },
      () => setDetailsReady(true));
  }, [user]);
  const saveDetails = async (name: string, id: string) => {
    if (!user) return;
    await setDoc(doc(db, coursePath, 'private', user.uid), { idNumber: id, updatedAt: serverTimestamp() });
    await updateDoc(doc(db, coursePath, 'members', user.uid), { name });
    if (member?.groupId) await updateDoc(doc(db, coursePath, 'groups', member.groupId), { [`roster.${user.uid}`]: name }).catch(() => {});
  };

  // my group
  useEffect(() => {
    const gid = member?.groupId;
    if (!gid) { setGroup(null); return; }
    return onSnapshot(doc(db, coursePath, 'groups', gid), (s) => setGroup(s.exists() ? ({ id: s.id, ...(s.data() as Omit<Group, 'id'>) }) : null));
  }, [member?.groupId]);

  const signIn = async () => {
    setSignInError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (e: unknown) {
      const code = (e as { code?: string }).code || '';
      if (code === 'auth/popup-blocked') {
        setPopupBlocked(true);
        await signInWithRedirect(auth, googleProvider);
      } else if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        setSignInError('הכניסה לא הצליחה. אפשר לנסות שוב. אם זה חוזר, כדאי לכתוב למרצה.');
      }
    }
  };

  const logOut = () => signOut(auth);

  const ackPrivacy = async () => {
    if (!user) return;
    await updateDoc(doc(db, coursePath, 'members', user.uid), { privacyAckAt: serverTimestamp() });
  };

  const workOpen = course?.workOpen !== false;
  const expired = !!course?.expiresAt && course.expiresAt.toMillis() < Date.now();
  const ready = authReady && (!user || memberReady);

  return (
    <Ctx.Provider value={{ ready, user, member, course, group, isInstructor, expired, workOpen, signInError, popupBlocked, signIn, logOut, ackPrivacy, idNumber, detailsReady, saveDetails }}>
      {children}
    </Ctx.Provider>
  );
}
