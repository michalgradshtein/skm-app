import { useEffect, useState } from 'react';
import { collection, doc, increment, onSnapshot, runTransaction } from 'firebase/firestore';
import { useNavigate } from 'react-router-dom';
import { db } from '../firebase';
import { coursePath, useSession } from '../session';
import { Dialog, FeedbackBanner, TopBar } from '../ui';
import { GROUP_SIZE, type Group } from '../types';

export function groupTitle(g: Pick<Group, 'number' | 'name'>) {
  // once a group has a name, the name replaces the number (Michal, Nov 29)
  return g.name?.trim() ? g.name.trim() : `קבוצה ${g.number}`;
}

/** S2 · לוח הקבוצות */
export function Groups() {
  const { user, member } = useSession();
  const nav = useNavigate();
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [confirm, setConfirm] = useState<Group | null>(null);
  const [error, setError] = useState('');

  useEffect(() => onSnapshot(collection(db, coursePath, 'groups'), (s) => {
    setGroups(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Group, 'id'>) })).filter((g) => !g.isDemo && !g.hidden).sort((a, b) => a.number - b.number));
  }), []);

  useEffect(() => { if (member?.groupId) nav('/group', { replace: true }); }, [member?.groupId, nav]);

  const join = async (g: Group) => {
    if (!user) return;
    setError('');
    try {
      await runTransaction(db, async (tx) => {
        const mRef = doc(db, coursePath, 'members', user.uid);
        const m = await tx.get(mRef);
        if (m.data()?.groupId) throw new Error('already');
        const gRef = doc(db, coursePath, 'groups', g.id);
        const gs = await tx.get(gRef);
        if ((gs.data()?.memberCount || 0) >= GROUP_SIZE.max) throw new Error('full');
        tx.update(mRef, { groupId: g.id });
        tx.update(gRef, { memberCount: increment(1), [`roster.${user.uid}`]: member?.name || '' });
      });
      setConfirm(null);
    } catch (e) {
      setConfirm(null);
      setError((e as Error).message === 'full' ? 'הקבוצה התמלאה רגע לפני. אפשר לבחור קבוצה אחרת.' : 'ההצטרפות לא הצליחה. אפשר לנסות שוב.');
    }
  };

  return (
    <>
      <TopBar />
      <main className="page">
        <FeedbackBanner />
        <h1>בחירת קבוצה</h1>
        <p>בוחרים קבוצה אחת, והיא נשארת עד סוף הקורס. צריך לעבור? המנחה יכולה להעביר.</p>
        {groups && groups.length === 0 && <p className="muted">עוד אין קבוצות. הן ייפתחו בקרוב.</p>}
        <div className="grid3">
          {groups?.map((g) => (
            <article className="card" key={g.id}>
              <h2 style={{ fontSize: 18 }}>{groupTitle(g)}</h2>
              <p className="muted">{g.memberCount ? `${g.memberCount} מתוך ${GROUP_SIZE.max}` : 'הקבוצה עוד ריקה'}</p>
              {g.roster && Object.keys(g.roster).length > 0 && (
                <ul style={{ margin: 0, paddingInlineStart: 18 }} aria-label={`בקבוצה ${groupTitle(g)}`}>
                  {Object.values(g.roster).sort((a, b) => a.localeCompare(b, 'he')).map((n, i) => <li key={i} dir="auto">{n}</li>)}
                </ul>
              )}
              {g.memberCount >= GROUP_SIZE.max
                ? <span className="btn secondary" aria-disabled="true" style={{ marginTop: 'auto' }}>הקבוצה מלאה</span>
                : <button className="btn secondary" style={{ marginTop: 'auto' }} onClick={() => setConfirm(g)}>הצטרפות</button>}
            </article>
          ))}
        </div>
        <p className="muted">בכל קבוצה {GROUP_SIZE.min} עד {GROUP_SIZE.max}. מצטרפים לקבוצה שבה החברים שלכם כבר נמצאים.</p>
        {error && <p className="error" role="alert">{error}</p>}
      </main>
      {confirm && (
        <Dialog title={`להצטרף ל${confirm.name?.trim() ? `קבוצה ״${confirm.name.trim()}״` : `קבוצה ${confirm.number}`}?`} onClose={() => setConfirm(null)}>
          <p>אחר כך רק המנחה יכולה להעביר.</p>
          <div className="row">
            <button className="btn" onClick={() => join(confirm)}>הצטרפות</button>
            <button className="btn quiet" onClick={() => setConfirm(null)}>ביטול</button>
          </div>
        </Dialog>
      )}
    </>
  );
}
