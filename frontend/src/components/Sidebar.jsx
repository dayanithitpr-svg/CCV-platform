import React from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import {
  Activity,
  Award,
  BarChart3,
  BookOpen,
  Building2,
  ClipboardList,
  GraduationCap,
  Layers3,
  LayoutDashboard,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';

const platformNavigation = [
  {
    label: 'Overview',
    items: [{ name: 'Dashboard', path: '/admin/dashboard', icon: LayoutDashboard }],
  },
  {
    label: 'Academic records',
    items: [
      { name: 'Colleges', path: '/admin/colleges', icon: Building2, roles: ['admin', 'super_admin'] },
      { name: 'Departments and team', path: '/admin/departments', icon: Layers3, roles: ['admin', 'super_admin', 'college_admin', 'department_admin'] },
      { name: 'Students', path: '/admin/students', icon: Users },
      { name: 'Courses', path: '/admin/courses', icon: BookOpen },
      { name: 'Batches', path: '/admin/batches', icon: GraduationCap },
    ],
  },
  {
    label: 'Credentials',
    items: [
      { name: 'Certificates', path: '/admin/certificates', icon: Award },
      { name: 'Submit certificate', path: '/admin/issue', icon: Plus, roles: ['admin', 'super_admin', 'college_admin', 'department_admin', 'department_staff'] },
      { name: 'Verify a certificate', path: '/verify', icon: Search },
    ],
  },
  {
    label: 'Operations',
    items: [
      { name: 'Blockchain', path: '/admin/blockchain', icon: Activity, roles: ['admin', 'super_admin'] },
      { name: 'Reports', path: '/admin/reports', icon: BarChart3, roles: ['admin', 'super_admin'] },
      { name: 'Audit logs', path: '/admin/audit-logs', icon: ClipboardList, roles: ['admin', 'super_admin', 'college_admin', 'department_admin'] },
      { name: 'Settings', path: '/admin/settings', icon: Settings2, roles: ['admin', 'super_admin', 'college_admin'] },
    ],
  },
];

const studentNavigation = [
  {
    label: 'My workspace',
    items: [
      { name: 'Dashboard', path: '/student/dashboard', icon: LayoutDashboard, end: true },
      { name: 'My certificates', path: '/student/dashboard#certificates', icon: Award },
      { name: 'Verify a certificate', path: '/verify', icon: Search },
    ],
  },
];

function getPortalName(role) {
  if (role === 'student') return 'Student workspace';
  if (role === 'college_admin') return 'College workspace';
  if (role === 'super_admin' || role === 'admin') return 'Platform administration';
  if (role === 'department_admin') return 'Department workspace';
  if (role === 'department_staff') return 'Department staff workspace';
  return 'BlockCert workspace';
}

export default function Sidebar({ isOpen = false, onClose = () => {} }) {
  const { user } = useAuth();
  const location = useLocation();
  const isStudent = user?.role === 'student';
  const hasAdminWorkspace = ['admin', 'super_admin', 'college_admin', 'department_admin', 'department_staff'].includes(user?.role);
  const groups = isStudent ? studentNavigation : hasAdminWorkspace ? platformNavigation : [];
  const portalName = getPortalName(user?.role);

  return (
    <>
      {isOpen && (
        <button
          type="button"
          onClick={onClose}
          aria-label="Close navigation menu"
          className="fixed inset-0 z-40 bg-slate-950/30 backdrop-blur-sm md:hidden"
        />
      )}

      <aside
        id="portal-sidebar"
        aria-label="Primary navigation"
        className={`fixed bottom-0 left-0 top-16 z-50 flex w-[min(18rem,86vw)] shrink-0 flex-col border-r border-slate-200 bg-white px-4 pb-5 pt-4 shadow-xl transition-transform duration-200 ease-out md:sticky md:top-16 md:z-20 md:h-[calc(100vh-4rem)] md:w-64 md:translate-x-0 md:shadow-none ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="mb-5 flex items-center justify-between rounded-2xl border border-slate-200 bg-slate-50 p-3.5">
          <div className="min-w-0">
            <p className="truncate text-[10px] font-bold uppercase tracking-[0.13em] text-blue-700">{portalName}</p>
            <p className="mt-1 truncate text-sm font-semibold text-slate-900">{user?.name || 'Signed in user'}</p>
            <p className="mt-0.5 truncate text-xs text-slate-500">{user?.email || ''}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation menu"
            className="rounded-lg p-2 text-slate-500 hover:bg-white hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 md:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="min-h-0 flex-1 space-y-5 overflow-y-auto pr-1" aria-label="Portal sections">
          {groups.map((group) => {
            const items = group.items.filter((item) => !item.roles || item.roles.includes(user?.role));
            if (!items.length) return null;
            return (
              <div key={group.label}>
                <h2 className="mb-2 px-3 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">{group.label}</h2>
                <div className="space-y-1">
                  {items.map((item) => {
                    const Icon = item.icon;
                    return (
                      <NavLink
                        key={item.path}
                        to={item.path}
                        end={item.end}
                        onClick={onClose}
                        className={({ isActive }) => {
                          const hashLink = item.path.endsWith('#certificates');
                          const active = hashLink
                            ? location.pathname === '/student/dashboard' && location.hash === '#certificates'
                            : isActive && (!item.end || location.hash !== '#certificates');
                          return `flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                            active
                              ? 'bg-blue-50 text-blue-800 ring-1 ring-inset ring-blue-100'
                              : 'text-slate-600 hover:bg-slate-50 hover:text-slate-950'
                          }`;
                        }}
                      >
                        <Icon className="h-[17px] w-[17px] shrink-0" aria-hidden="true" />
                        <span>{item.name}</span>
                      </NavLink>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        <div className="mt-5 rounded-2xl border border-emerald-100 bg-emerald-50/70 p-3.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-emerald-900">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            <span>Credential verification</span>
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-emerald-800/80">
            Check public certificate records without signing in.
          </p>
        </div>
      </aside>
    </>
  );
}
