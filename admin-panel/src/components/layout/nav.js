import {
  Activity, BookCopy, MessageCircleQuestion, BellRing, CalendarCheck, ClipboardPen, Receipt, UserSearch, Radio, PanelTop, Bot, BarChart3, History, Images, CalendarDays, BookMarked, CircleHelp, ClipboardList, FileText, GraduationCap, Layers, LayoutDashboard, Library, ListChecks, Megaphone, Newspaper, QrCode, Settings, MessageSquareText, PenLine, Route, UserCog, Wallet,
} from 'lucide-react';

/** Sidebar modules. Also feeds the global search, so a new module added here becomes searchable automatically. */
export const NAV = [
  { group: 'overview', items: [{ to: '/', key: 'dashboard', icon: LayoutDashboard, end: true }] },
  {
    group: 'people',
    items: [
      { to: '/students', key: 'students', icon: GraduationCap },
      { to: '/activity', key: 'activity', icon: Activity, adminOnly: true },
      { to: '/attendance', key: 'attendance', icon: CalendarCheck },
      { to: '/enquiries', key: 'enquiries', icon: UserSearch, adminOnly: true },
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
      // admins, and teachers an admin allowed (Staff -> Books & material access)
      { to: '/books', key: 'books', icon: BookCopy, perm: 'canManageBooks' },
      { to: '/live', key: 'live', icon: Radio },
      { to: '/assignments', key: 'assignments', icon: ClipboardPen },
      { to: '/evaluations', key: 'evaluations', icon: PenLine },
      { to: '/doubts', key: 'doubts', icon: MessageCircleQuestion },
      { to: '/mentor-notes', key: 'mentorNotes', icon: MessageSquareText },
      { to: '/reports', key: 'reports', icon: BarChart3 },
      { to: '/ai', key: 'ai', icon: Bot, adminOnly: true },
    ],
  },
  {
    group: 'communication',
    items: [
      { to: '/notices', key: 'notices', icon: Megaphone },
      { to: '/banners', key: 'banners', icon: Images },
      { to: '/popups', key: 'popups', icon: PanelTop },
      { to: '/events', key: 'events', icon: CalendarDays },
      { to: '/current-affairs', key: 'currentAffairs', icon: Newspaper },
      { to: '/notifications', key: 'notifications', icon: BellRing },
    ],
  },
  { group: 'settings', items: [{ to: '/settings', key: 'settings', icon: Settings, adminOnly: true }, { to: '/audit', key: 'audit', icon: History, adminOnly: true }] },
  { group: 'finance', items: [{ to: '/fees', key: 'fees', icon: Wallet, adminOnly: true }, { to: '/payments', key: 'payments', icon: QrCode, adminOnly: true }, { to: '/receipts', key: 'receipts', icon: Receipt, adminOnly: true }] },
];
