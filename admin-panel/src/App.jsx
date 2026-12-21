import { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import AppLayout from './components/layout/AppLayout';
import { PageLoader } from './components/ui';
import Login from './pages/Login';

const named = (loader, name) => lazy(() => loader().then((m) => ({ default: m[name] })));
const resources = () => import('./pages/resourcePages');

const Dashboard = lazy(() => import('./pages/Dashboard'));
const StudentDetail = lazy(() => import('./pages/StudentDetail'));
const Roadmap = lazy(() => import('./pages/Roadmap'));
const ExamPattern = lazy(() => import('./pages/ExamPattern'));
const TestResults = lazy(() => import('./pages/TestResults'));
const Fees = lazy(() => import('./pages/Fees'));
const Payments = lazy(() => import('./pages/Payments'));
const CurrentAffairs = lazy(() => import('./pages/CurrentAffairs'));
const AppSettings = lazy(() => import('./pages/AppSettings'));
const Profile = lazy(() => import('./pages/Profile'));
const NotFound = lazy(() => import('./pages/NotFound'));
const Students = named(resources, 'StudentsPage');
const Staff = named(resources, 'StaffPage');
const Batches = named(resources, 'BatchesPage');
const Subjects = named(resources, 'SubjectsPage');
const Questions = lazy(() => import('./pages/Questions'));
const Tests = lazy(() => import('./pages/Tests'));
const TestBuilder = lazy(() => import('./pages/TestBuilder'));
const BatchSetup = lazy(() => import('./pages/BatchSetup'));
const DocumentTest = lazy(() => import('./pages/DocumentTest'));
const Syllabus = lazy(() => import('./pages/Syllabus'));
const Reports = lazy(() => import('./pages/Reports'));
const AiTutor = lazy(() => import('./pages/AiTutor'));
const AuditLog = lazy(() => import('./pages/AuditLog'));
const Attendance = lazy(() => import('./pages/Attendance'));
const Assignments = lazy(() => import('./pages/Assignments'));
const Enquiries = lazy(() => import('./pages/Enquiries'));
const Receipts = lazy(() => import('./pages/Receipts'));
const Notifications = lazy(() => import('./pages/Notifications'));
const Doubts = lazy(() => import('./pages/Doubts'));
const Activity = lazy(() => import('./pages/Activity'));
const Books = lazy(() => import('./pages/Books'));
const Materials = named(resources, 'MaterialsPage');
const Evaluations = named(resources, 'EvaluationsPage');
const MentorNotes = named(resources, 'MentorNotesPage');
const Notices = named(resources, 'NoticesPage');
const Events = named(resources, 'EventsPage');
const Banners = named(resources, 'BannersPage');
const Popups = named(resources, 'PopupsPage');
const LiveClasses = named(resources, 'LiveClassesPage');

function RequireAuth({ children }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <PageLoader />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return children;
}

/** admins, and teachers an admin allowed to run Books & Material */
function RequireBooks({ children }) {
  const { user, isAdmin } = useAuth();
  return isAdmin || user?.canManageBooks ? children : <Navigate to="/" replace />;
}

function RequireAdmin({ children }) {
  const { isAdmin } = useAuth();
  return isAdmin ? children : <Navigate to="/" replace />;
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route element={<RequireAuth><AppLayout /></RequireAuth>}>
              <Route index element={<Dashboard />} />
              <Route path="students" element={<Students />} />
              <Route path="students/:id" element={<StudentDetail />} />
              <Route path="staff" element={<RequireAdmin><Staff /></RequireAdmin>} />
              <Route path="batches" element={<Batches />} />
              <Route path="batches/:id/setup" element={<BatchSetup />} />
              <Route path="roadmap" element={<Roadmap />} />
              <Route path="exam-pattern" element={<ExamPattern />} />
              <Route path="subjects" element={<Subjects />} />
              <Route path="syllabus" element={<Syllabus />} />
              <Route path="reports" element={<Reports />} />
              <Route path="ai" element={<RequireAdmin><AiTutor /></RequireAdmin>} />
              <Route path="audit" element={<RequireAdmin><AuditLog /></RequireAdmin>} />
              <Route path="questions" element={<Questions />} />
              <Route path="tests" element={<Tests />} />
              <Route path="tests/new" element={<TestBuilder />} />
              <Route path="tests/document/new" element={<DocumentTest />} />
              <Route path="tests/:id/document" element={<DocumentTest />} />
              <Route path="tests/:id/edit" element={<TestBuilder />} />
              <Route path="tests/:id/results" element={<TestResults />} />
              <Route path="materials" element={<Materials />} />
              <Route path="evaluations" element={<Evaluations />} />
              <Route path="mentor-notes" element={<MentorNotes />} />
              <Route path="banners" element={<Banners />} />
              <Route path="popups" element={<Popups />} />
              <Route path="live" element={<LiveClasses />} />
              <Route path="notices" element={<Notices />} />
              <Route path="events" element={<Events />} />
              <Route path="fees" element={<RequireAdmin><Fees /></RequireAdmin>} />
              <Route path="payments" element={<RequireAdmin><Payments /></RequireAdmin>} />
              <Route path="receipts" element={<RequireAdmin><Receipts /></RequireAdmin>} />
              <Route path="enquiries" element={<RequireAdmin><Enquiries /></RequireAdmin>} />
              <Route path="attendance" element={<Attendance />} />
              <Route path="assignments" element={<Assignments />} />
              <Route path="notifications" element={<Notifications />} />
              <Route path="doubts" element={<Doubts />} />
              <Route path="books" element={<RequireBooks><Books /></RequireBooks>} />
              <Route path="activity" element={<RequireAdmin><Activity /></RequireAdmin>} />
              <Route path="current-affairs" element={<CurrentAffairs />} />
              <Route path="settings" element={<RequireAdmin><AppSettings /></RequireAdmin>} />
              <Route path="profile" element={<Profile />} />
              <Route path="*" element={<NotFound />} />
            </Route>
          </Routes>
        </Suspense>
      </AuthProvider>
    </BrowserRouter>
  );
}
