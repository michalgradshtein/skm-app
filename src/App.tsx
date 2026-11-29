import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { SessionProvider, useSession } from './session';
import { Loading, TopBar } from './ui';
import { Message, Privacy, SignIn } from './pages/Entry';
import { Groups } from './pages/Groups';
import { GroupHome } from './pages/GroupHome';
import { CausewayEdit, MyZone, PoiEdit } from './pages/Zone';
import { Admin } from './pages/Admin';

function MapSoon() {
  return (
    <>
      <TopBar />
      <main className="page narrow"><h1>המפה</h1><p>בניית המפה הקבוצתית נפתחת במפגש.</p></main>
    </>
  );
}

function Gate() {
  const { ready, user, member, course, isInstructor, expired } = useSession();
  if (!ready) return <Loading />;
  if (!user) return <SignIn />;
  if (isInstructor) {
    return (
      <Routes>
        <Route path="/admin" element={<Admin />} />
        <Route path="*" element={<Navigate to="/admin" replace />} />
      </Routes>
    );
  }
  if (!member) return <Loading />;
  if (member.removed) return <Message text="אין לחשבון הזה גישה לקורס. נראה לך שזו טעות? כדאי לכתוב למרצה." />;
  if (expired) return <Message text="הקורס הסתיים, והגישה לקבוצות נסגרה. תודה על המיפוי המשותף." />;
  if (!member.privacyAckAt) return <Privacy />;
  if (!course) return <Message text="הקורס עוד לא נפתח. כדאי לנסות שוב בעוד רגע." />;
  if (!member.groupId) {
    return (
      <Routes>
        <Route path="/groups" element={<Groups />} />
        <Route path="*" element={<Navigate to="/groups" replace />} />
      </Routes>
    );
  }
  return (
    <Routes>
      <Route path="/group" element={<GroupHome />} />
      <Route path="/me" element={<MyZone />} />
      <Route path="/me/poi/:id" element={<PoiEdit />} />
      <Route path="/me/causeway/:id" element={<CausewayEdit />} />
      <Route path="/map" element={<MapSoon />} />
      <Route path="*" element={<Navigate to="/group" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <SessionProvider>
        <Gate />
      </SessionProvider>
    </BrowserRouter>
  );
}
