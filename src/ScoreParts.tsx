// Group score on screen (PRD 5.14) and the leaderboard (Michal, Nov 29, 2026).
import { useEffect, useMemo, useState } from 'react';
import { collection, doc, onSnapshot, updateDoc } from 'firebase/firestore';
import { db } from './firebase';
import { coursePath, useSession } from './session';
import { Dialog } from './ui';
import { groupScore, POINTS, rankOf, RIBBON_MIN, type Score, type ScoreEdge, type ScorePoi } from './score';
import type { Group } from './types';
import { groupTitle } from './pages/Groups';

/** Live score of one group, from its map. */
export function useGroupScore(groupId: string | undefined): Score | null {
  const [pois, setPois] = useState<ScorePoi[] | null>(null);
  const [edges, setEdges] = useState<ScoreEdge[] | null>(null);
  useEffect(() => {
    if (!groupId) return;
    const g = `${coursePath}/groups/${groupId}`;
    const a = onSnapshot(collection(db, g, 'pois'), (s) => setPois(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ScorePoi, 'id'>) }))), () => {});
    const b = onSnapshot(collection(db, g, 'causeways'), (s) => setEdges(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ScoreEdge, 'id'>) }))), () => {});
    return () => { a(); b(); };
  }, [groupId]);
  return useMemo(() => (pois && edges ? groupScore(pois, edges) : null), [pois, edges]);
}

function useAllGroups() {
  const [groups, setGroups] = useState<Group[]>([]);
  useEffect(() => onSnapshot(collection(db, coursePath, 'groups'), (s) =>
    setGroups(s.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Group, 'id'>) })))), []);
  return groups;
}

const ROWS: { key: keyof Score; label: string; pts: number }[] = [
  { key: 'pois', label: 'נקודות עניין במפה', pts: POINTS.poi },
  { key: 'measured', label: 'נקודות עניין עם דרך למדוד', pts: POINTS.measure },
  { key: 'accepted', label: 'קשרים סיבתיים שהתקבלו', pts: POINTS.accepted },
  { key: 'external', label: 'קשרים שהתקבלו עם ראיה חיצונית', pts: POINTS.external },
  { key: 'stars', label: 'כוכבי זהב (2 קשרים נכנסים ומעלה)', pts: POINTS.star },
  { key: 'ribbons', label: `סרטים כחולים (לולאה של ${RIBBON_MIN} נקודות עניין ומעלה)`, pts: POINTS.ribbon },
];

export function ScoreBreakdown({ score }: { score: Score }) {
  return (
    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
      <caption className="sr-only">פירוט הניקוד</caption>
      <thead className="sr-only"><tr><th>מה</th><th>כמה</th><th>נקודות</th></tr></thead>
      <tbody>
        {ROWS.map((r) => (
          <tr key={r.key} style={{ borderBottom: '1px solid var(--divider)' }}>
            <td style={{ padding: '6px 0' }}>{r.label}</td>
            <td style={{ padding: '6px 8px', whiteSpace: 'nowrap', color: 'var(--text-2)' }}>{score[r.key] as number} × {r.pts}</td>
            <td style={{ padding: '6px 0', fontWeight: 700, color: 'var(--ink)', textAlign: 'left' }}>{(score[r.key] as number) * r.pts}</td>
          </tr>
        ))}
      </tbody>
      <tfoot><tr><td colSpan={2} style={{ padding: '8px 0', fontWeight: 700 }}>סך הכול</td><td style={{ padding: '8px 0', fontWeight: 700, fontSize: 18, color: 'var(--ink)', textAlign: 'left' }}>{score.total}</td></tr></tfoot>
    </table>
  );
}

function Leaderboard({ myGroupId, myScore }: { myGroupId?: string; myScore: number }) {
  const groups = useAllGroups().filter((g) => !g.isDemo && !g.hidden);
  const rows = groups.map((g) => ({ g, score: g.id === myGroupId ? myScore : g.score ?? 0 }));
  const all = rows.map((r) => r.score);
  rows.sort((a, b) => b.score - a.score || a.g.number - b.g.number);
  return (
    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
      <caption className="sr-only">טבלת הניקוד של הקורס</caption>
      <thead><tr style={{ color: 'var(--text-2)', textAlign: 'right' }}><th style={{ padding: '4px 0', fontWeight: 600 }}>מקום</th><th style={{ fontWeight: 600 }}>קבוצה</th><th style={{ fontWeight: 600, textAlign: 'left' }}>נקודות</th></tr></thead>
      <tbody>
        {rows.map(({ g, score }) => {
          const mine = g.id === myGroupId;
          return (
            <tr key={g.id} style={{ borderTop: '1px solid var(--divider)', background: mine ? 'var(--mint)' : undefined, fontWeight: mine ? 700 : 400 }}>
              <td style={{ padding: '6px 6px' }}>{rankOf(score, all)}</td>
              <td dir="auto" style={{ padding: '6px 0' }}>{groupTitle(g)}{mine && <span className="muted small"> · הקבוצה שלנו</span>}</td>
              <td style={{ padding: '6px 6px', textAlign: 'left', color: 'var(--ink)' }}>{score}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** The score dialog: breakdown, and the leaderboard when it is open. */
export function ScoreDialog({ score, groupId, onClose, demo }: { score: Score; groupId?: string; onClose: () => void; demo?: boolean }) {
  const { course } = useSession();
  const [board, setBoard] = useState(false);
  const canBoard = !!course?.leaderboardOn && !demo;
  return (
    <Dialog title={board ? 'טבלת הניקוד של הקורס' : 'הניקוד של הקבוצה'} onClose={onClose} labelId="score-title">
      {board ? <>
        <Leaderboard myGroupId={groupId} myScore={score.total} />
        <p className="muted small">הניקוד מתעדכן תוך כדי בניית המפות.</p>
        <div className="row"><button className="btn secondary" onClick={() => setBoard(false)}>חזרה לפירוט</button><button className="btn quiet" onClick={onClose}>סגירה</button></div>
      </> : <>
        <ScoreBreakdown score={score} />
        <p className="muted small">הניקוד שייך לכל הקבוצה. אין ניקוד אישי, ואין נקודות על הצבעה.</p>
        <div className="row">
          {canBoard && <button className="btn secondary" onClick={() => setBoard(true)}>טבלת הניקוד</button>}
          <button className="btn quiet" onClick={onClose}>סגירה</button>
        </div>
      </>}
    </Dialog>
  );
}

/** Instructor only: keeps each group's stored score up to date, for the leaderboard. Renders nothing. */
export function ScoreSync() {
  const groups = useAllGroups().filter((g) => !g.isDemo);
  return <>{groups.map((g) => <ScoreWriter key={g.id} g={g} />)}</>;
}
function ScoreWriter({ g }: { g: Group }) {
  const score = useGroupScore(g.id);
  useEffect(() => {
    if (score && score.total !== g.score) updateDoc(doc(db, coursePath, 'groups', g.id), { score: score.total }).catch(() => {});
  }, [score?.total, g.score, g.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
