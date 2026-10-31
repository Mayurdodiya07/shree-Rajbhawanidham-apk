import {
  BarChart3, History, Images, CalendarDays, BookMarked, CircleHelp, ClipboardList, FileText, GraduationCap, Layers, LayoutDashboard, Library, ListChecks, Megaphone, QrCode, Settings, MessageSquareText, PenLine, Route, UserCog, Wallet,
} from 'lucide-react';

/** Sidebar modules. Also feeds the global search, so a new module added here becomes searchable automatically. */
export const NAV = [
  { group: 'overview', items: [{ to: '/', key: 'dashboard', icon: LayoutDashboard, end: true }] },
  {
    group: 'people',
    items: [
      { to: '/students', key: 'students', icon: GraduationCap },
      { to: '/staff', key: 'staff', icon: UserCog, adminOnly: true },
    ],
  },
  {
    group: 'academics',
    items: [
      { to: '/batches', key: 'batches', icon: Layers },
      { to: '/roadmap', key: 'roadmap', icon: Route },
      { to: '/exam-pattern', key: 'examPattern', icon: ListChecks },
      { to: '/syllabus', key: 'syllabus', icon: BookMarked },
      { to: '/subjects', key: 'subjects', icon: Library },
      { to: '/questions', key: 'questions', icon: CircleHelp },
      { to: '/tests', key: 'tests', icon: ClipboardList },
      { to: '/materials', key: 'materials', icon: FileText },
      { to: '/evaluations', key: 'evaluations', icon: PenLine },
      { to: '/mentor-notes', key: 'mentorNotes', icon: MessageSquareText },
      { to: '/reports', key: 'reports', icon: BarChart3 },
    ],
  },
  {
    group: 'communication',
    items: [
      { to: '/notices', key: 'notices', icon: Megaphone },
      { to: '/banners', key: 'banners', icon: Images },
      { to: '/events', key: 'events', icon: CalendarDays },
    ],
  },
  { group: 'settings', items: [{ to: '/settings', key: 'settings', icon: Settings, adminOnly: true }, { to: '/audit', key: 'audit', icon: History, adminOnly: true }] },
  { group: 'finance', items: [{ to: '/fees', key: 'fees', icon: Wallet }, { to: '/payments', key: 'payments', icon: QrCode }] },
];
