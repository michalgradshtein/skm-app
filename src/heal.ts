import { useEffect } from 'react';
import { collection, doc, getDocs, updateDoc, writeBatch } from 'firebase/firestore';
import { db } from './firebase';
import { coursePath, useSession } from './session';

/**
 * Self-heal the student's personal area: a POI marked "on the map" whose map POI no longer exists
 * (the group was deleted, or the student moved to another group) goes back to "not on the map yet",
 * and the student's own causeways that pointed to it point back to the student's POI.
 * Reads from the server only, so a slow cache can never clear a real link.
 */
export function useHealZone() {
  const { user, group, member, isInstructor } = useSession();
  // keep my name on the groups board in step with my profile (covers members who joined before the board showed names)
  useEffect(() => {
    if (!user || !group || !member || isInstructor || !member.name) return;
    if (group.roster?.[user.uid] === member.name) return;
    updateDoc(doc(db, coursePath, 'groups', group.id), { [`roster.${user.uid}`]: member.name }).catch(() => {});
  }, [user?.uid, group?.id, group?.roster?.[user?.uid || ''], member?.name, isInstructor]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!user || !group || isInstructor) return;
    let cancelled = false;
    (async () => {
      try {
        const [mapSnap, poiSnap, cwSnap] = await Promise.all([
          getDocs(collection(db, coursePath, 'groups', group.id, 'pois')),
          getDocs(collection(db, coursePath, 'zones', user.uid, 'pois')),
          getDocs(collection(db, coursePath, 'zones', user.uid, 'causeways')),
        ]);
        if (cancelled || mapSnap.metadata.fromCache || poiSnap.metadata.fromCache) return;
        const onMap = new Set(mapSnap.docs.map((d) => d.id));
        const stale = poiSnap.docs.filter((d) => d.data().mapPoiId && !onMap.has(d.data().mapPoiId as string));
        if (!stale.length) return;
        const b = writeBatch(db);
        for (const p of stale) {
          const mid = p.data().mapPoiId as string;
          b.update(p.ref, { mapPoiId: null });
          for (const c of cwSnap.docs) {
            const cd = c.data();
            const upd: Record<string, unknown> = {};
            if (cd.from?.kind === 'map' && cd.from.id === mid) upd.from = { kind: 'zone', id: p.id };
            if (cd.to?.kind === 'map' && cd.to.id === mid) upd.to = { kind: 'zone', id: p.id };
            if (Object.keys(upd).length) b.update(doc(db, coursePath, 'zones', user.uid, 'causeways', c.id), upd);
          }
        }
        await b.commit();
      } catch { /* try again next visit */ }
    })();
    return () => { cancelled = true; };
  }, [user?.uid, group?.id, isInstructor]); // eslint-disable-line react-hooks/exhaustive-deps
}
