import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { SessionProvider, useSession } from './session';
import { Loading } from './ui';
import { Message, Privacy, SignIn } from './pages/Entry';
import { Groups } from './pages/Groups';
import { GroupHome } from './pages/GroupHome';
import { CausewayEdit, MyZone, PoiEdit } from './pages/Zone';
import { Admin } from './pages/Admin';
import { MapPage } from './pages/MapPage';
import { InstructorMap, InstructorReport, Live, Zones } from './pages/Instructor';
import { useHealZone } from './heal';
import { Details } from './pages/Details';
import { ReportPage } from './pages/Report';
import { ScoreSync } from './ScoreParts';
import { Feedback, FeedbackForTeam } from './pages/Feedback';
import { FeedbackAdmin, FeedbackTeam } from './pages/FeedbackAdmin';

function Gate() {
  const { ready, user, member, course, isInstructor, expired, workOpen, idNumber, detailsReady } = useSession();
  useHealZone();
  if (!ready) return <Loading />;
  if (!user) return <SignIn />;
  if (isInstructor) {
    return (
      <>
      <ScoreSync />
      <Routes>
        <Route path="/admin" element={<Admin />} />
        <Route path="/admin/live" element={<Live />} />
        <Route path="/admin/zones" element={<Zones />} />
        <Route path="/admin/map/:gid" element={<InstructorMap />} />
        <Route path="/admin/report/:gid" element={<InstructorReport />} />
        <Route path="/admin/feedback" element={<FeedbackAdmin />} />
        <Route path="/admin/feedback/:gid" element={<FeedbackTeam />} />
        <Route path="/demo" element={<MapPage demo />} />
        <Route path="*" element={<Navigate to="/admin" replace />} />
      </Routes>
      </>
    );
  }
  if (!member) return <Loading />;
  if (member.removed) return <Message text="אין לחשבון הזה גישה לקורס. נראה לך שזו טעות? כדאי לכתוב למנחה." />;
  if (expired) return <Message text="הקורס הסתיים, והגישה לקבוצות נסגרה. תודה על המיפוי המשותף." />;
  if (!member.privacyAckAt) return <Privacy />;
  if (!detailsReady) return <Loading />;
  if (!idNumber) return <Details firstTime />;
  if (!course) return <Message text="הקורס עוד לא נפתח. כדאי לנסות שוב בעוד רגע." />;
  if (!member.groupId) {
    return (
      <Routes>
        <Route path="/demo" element={<MapPage demo />} />
        <Route path="/groups" element={<Groups />} />
        <Route path="/feedback" element={<Feedback />} />
        <Route path="/feedback/:gid" element={<FeedbackForTeam />} />
        <Route path="/details" element={<Details />} />
        <Route path="*" element={<Navigate to="/groups" replace />} />
      </Routes>
    );
  }
  return (
    <Routes>
      <Route path="/group" element={<GroupHome />} />
      <Route path="/feedback" element={<Feedback />} />
      <Route path="/feedback/:gid" element={<FeedbackForTeam />} />
      <Route path="/details" element={<Details />} />
      {workOpen && <>
        <Route path="/me" element={<MyZone />} />
        <Route path="/me/poi/:id" element={<PoiEdit />} />
        <Route path="/me/causeway/:id" element={<CausewayEdit />} />
      </>}
      <Route path="/map" element={<MapPage />} />
      {course.reportOn && <Route path="/report" element={<ReportPage />} />}
      <Route path="/demo" element={<MapPage demo />} />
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
