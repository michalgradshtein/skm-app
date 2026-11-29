import { useEffect, useState } from 'react';
import { onDisconnect, onValue, ref, serverTimestamp, set } from 'firebase/database';
import { rtdb, COURSE_ID } from './firebase';

export interface PresenceEntry { online: boolean; groupId: string | null; view: string; lastChanged: number }

/** Marks me as online on the map; the server marks me offline if the tab closes or the network drops. */
export function useMyPresence(uid: string | undefined, groupId: string | null | undefined, view: string) {
  const [connected, setConnected] = useState(true);
  useEffect(() => {
    if (!uid) return;
    const meRef = ref(rtdb, `presence/${COURSE_ID}/${uid}`);
    const unsub = onValue(ref(rtdb, '.info/connected'), async (s) => {
      const isOn = s.val() === true;
      setConnected(isOn);
      if (!isOn) return;
      await onDisconnect(meRef).set({ online: false, groupId: groupId ?? null, view, lastChanged: serverTimestamp() });
      await set(meRef, { online: true, groupId: groupId ?? null, view, lastChanged: serverTimestamp() });
    });
    return () => {
      unsub();
      set(meRef, { online: false, groupId: groupId ?? null, view, lastChanged: serverTimestamp() }).catch(() => {});
    };
  }, [uid, groupId, view]);
  return connected;
}

/** Everyone's presence in the course (small: one class). */
export function usePresence() {
  const [all, setAll] = useState<Record<string, PresenceEntry>>({});
  useEffect(() => onValue(ref(rtdb, `presence/${COURSE_ID}`), (s) => setAll((s.val() as Record<string, PresenceEntry>) || {})), []);
  return all;
}
