import {
  Award,
  BarChart3,
  Bell,
  BookOpen,
  Bot,
  Building2,
  Check,
  ChevronDown,
  ClipboardCheck,
  CreditCard,
  GraduationCap,
  HeartHandshake,
  Layers,
  LayoutDashboard,
  Link2,
  LogOut,
  Menu,
  Plus,
  ScrollText,
  Settings,
  ShieldCheck,
  User as UserIcon,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import React, { Suspense, useEffect, useState } from 'react';
import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { CardSkeleton, Skeleton } from '../components/ui/Skeleton';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { prefetchRoute } from '../routes/routeLoaders';
import { listNotifications } from '../services/phase5Api';

interface NavLinkItem {
  label: string;
  href: string;
  icon: React.ReactNode;
  show: boolean;
  badge?: number;
  matchPrefix?: boolean;
}

interface NavGroup {
  heading: string;
  items: NavLinkItem[];
}

export const DashboardLayout: React.FC = () => {
  const { user, activeTenant, memberships, isLoading, logout, switchTenant } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const { success, error } = useToast();

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [orgDropdownOpen, setOrgDropdownOpen] = useState(false);
  const [userDropdownOpen, setUserDropdownOpen] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [unreadNotifications, setUnreadNotifications] = useState(0);

  const userId = user?.id;
  const activeTenantId = activeTenant?.id;
  const isOnNotificationsPage = location.pathname === '/notifications';

  useEffect(() => {
    if (!userId || !activeTenantId) {
      setUnreadNotifications(0);
      return;
    }
    let cancelled = false;
    listNotifications({ page: 1, limit: 1 })
      .then((res) => {
        if (!cancelled) {
          setUnreadNotifications(res.unreadCount);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setUnreadNotifications(0);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [userId, activeTenantId, isOnNotificationsPage]);

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center glass-canvas p-6">
        <div className="w-full max-w-md space-y-4">
          <CardSkeleton />
        </div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  const role = activeTenant?.role;
  const isOwnerOrAdmin = role === 'TENANT_OWNER' || role === 'TENANT_ADMIN';
  const isGuardian = role === 'PARENT_GUARDIAN';
  const isTeacherOrAdmin = role === 'TEACHER' || isOwnerOrAdmin;

  const handleSwitchTenant = async (tenantId: string) => {
    if (switching || tenantId === activeTenant?.id) {
      setOrgDropdownOpen(false);
      return;
    }
    try {
      setSwitching(true);
      await switchTenant(tenantId);
      setOrgDropdownOpen(false);
      success('Switched organization');
    } catch (err) {
      error(err instanceof Error ? err.message : 'Failed to switch organization');
    } finally {
      setSwitching(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const navGroups: NavGroup[] = [
    {
      heading: 'Overview',
      items: [
        {
          label: 'Dashboard',
          href: '/dashboard',
          icon: <LayoutDashboard className="h-4 w-4" />,
          show: true,
        },
        {
          label: 'Notifications',
          href: '/notifications',
          icon: <Bell className="h-4 w-4" />,
          show: Boolean(activeTenant),
          badge: unreadNotifications > 0 ? unreadNotifications : undefined,
        },
      ],
    },
    {
      heading: 'Academics',
      items: [
        {
          label: 'Classes & Subjects',
          href: '/classes',
          icon: <Layers className="h-4 w-4" />,
          show: Boolean(activeTenant) && !isGuardian,
        },
        {
          label: 'Courses',
          href: '/catalog',
          icon: <BookOpen className="h-4 w-4" />,
          show: Boolean(activeTenant) && !isGuardian,
        },
        {
          label: 'Assessments & Labs',
          href: '/assessments',
          icon: <ClipboardCheck className="h-4 w-4" />,
          show: Boolean(activeTenant) && !isGuardian,
        },
        {
          label: 'Certificates',
          href: '/certificates',
          icon: <Award className="h-4 w-4" />,
          show: Boolean(activeTenant) && !isGuardian,
        },
        {
          label: 'AI Tutor',
          href: '/ai-tutor',
          icon: <Bot className="h-4 w-4" />,
          show: Boolean(activeTenant) && !isGuardian,
        },
      ],
    },
    {
      heading: 'People & Portals',
      items: [
        {
          label: isOwnerOrAdmin ? 'Users & Students' : 'Class Students',
          href: `/tenants/${activeTenant?.id}/members`,
          icon: <Users className="h-4 w-4" />,
          show: isTeacherOrAdmin && Boolean(activeTenant),
        },
        {
          label: 'Guardian Links',
          href: `/tenants/${activeTenant?.id}/guardians`,
          icon: <Link2 className="h-4 w-4" />,
          show: isOwnerOrAdmin && Boolean(activeTenant),
        },
        {
          label: 'Teacher Portal',
          href: '/teacher',
          icon: <GraduationCap className="h-4 w-4" />,
          show: isTeacherOrAdmin && Boolean(activeTenant),
        },
        {
          label: 'Guardian Portal',
          href: '/guardian',
          icon: <HeartHandshake className="h-4 w-4" />,
          show: isGuardian && Boolean(activeTenant),
        },
      ],
    },
    {
      heading: 'School Admin',
      items: [
        {
          label: 'Analytics & Reports',
          href: '/admin/analytics',
          icon: <BarChart3 className="h-4 w-4" />,
          show: isOwnerOrAdmin && Boolean(activeTenant),
        },
        {
          label: 'Settings',
          href: `/tenants/${activeTenant?.id}/settings`,
          icon: <Settings className="h-4 w-4" />,
          show: isOwnerOrAdmin && Boolean(activeTenant),
        },
        {
          label: 'Subscription',
          href: '/billing',
          icon: <CreditCard className="h-4 w-4" />,
          show: isOwnerOrAdmin && Boolean(activeTenant),
        },
        {
          label: 'Audit Logs',
          href: '/audit',
          icon: <ScrollText className="h-4 w-4" />,
          show: (isOwnerOrAdmin && Boolean(activeTenant)) || user.isPlatformAdmin,
        },
      ],
    },
    {
      heading: 'Platform Operator',
      items: [
        {
          label: 'Platform Portal',
          href: '/platform',
          icon: <ShieldCheck className="h-4 w-4" />,
          show: user.isPlatformAdmin,
        },
        {
          label: 'Create Organization',
          href: '/tenants/create',
          icon: <Plus className="h-4 w-4" />,
          show: user.isPlatformAdmin,
        },
        {
          label: 'Plans & Billing',
          href: '/platform/billing',
          icon: <CreditCard className="h-4 w-4" />,
          show: user.isPlatformAdmin,
        },
      ],
    },
  ];

  const visibleGroups = navGroups
    .map((g) => ({ ...g, items: g.items.filter((i) => i.show) }))
    .filter((g) => g.items.length > 0);

  return (
    <div className="min-h-screen glass-canvas flex flex-col md:flex-row">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-[#072130]/45 backdrop-blur-sm md:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-64 glass-elevated border-r border-[var(--glass-border)] transform transition-transform duration-200 ease-in-out md:sticky md:top-0 md:h-screen md:translate-x-0 flex flex-col ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full hidden md:flex'
        }`}
      >
        {/* Brand */}
        <div className="flex items-center justify-between h-16 px-5 border-b border-[var(--glass-border)] shrink-0">
          <Link to="/dashboard" className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[image:var(--gradient-brand)] text-white shadow-sm shadow-brandTeal-600/25">
              <BookOpen className="h-4 w-4" />
            </div>
            <div>
              <span className="font-display font-bold text-base text-ink-primary tracking-tight block leading-tight">
                LearnSphere
              </span>
              {isOwnerOrAdmin && (
                <span className="text-[10px] font-semibold uppercase tracking-wider text-brandTeal-700 block">
                  Admin Console
                </span>
              )}
            </div>
          </Link>
          <button
            onClick={() => setSidebarOpen(false)}
            className="md:hidden text-ink-muted hover:text-ink-primary"
            aria-label="Close navigation menu"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Tenant Switcher */}
        <div className="p-3.5 border-b border-[var(--glass-border)] relative shrink-0">
          <button
            onClick={() => setOrgDropdownOpen(!orgDropdownOpen)}
            className="w-full flex items-center justify-between p-2.5 rounded-xl glass-control text-left"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-7 w-7 rounded-lg bg-[image:var(--gradient-brand-soft)] border border-brandTeal-200/70 text-brandGreen-700 flex items-center justify-center flex-shrink-0">
                <Building2 className="h-4 w-4" />
              </div>
              <div className="truncate">
                <p className="text-[11px] font-medium text-ink-muted">Workspace</p>
                <p className="text-xs font-semibold text-ink-primary truncate">
                  {activeTenant ? activeTenant.name : 'No Organization'}
                </p>
              </div>
            </div>
            <ChevronDown className="h-4 w-4 text-ink-muted flex-shrink-0" />
          </button>

          {orgDropdownOpen && (
            <div className="absolute left-3.5 right-3.5 top-full mt-1.5 z-30 rounded-xl glass-elevated py-1.5 animate-fade-in">
              <div className="px-3 py-1 text-[11px] font-semibold uppercase text-ink-muted tracking-wider">
                Switch Organization
              </div>
              {memberships.length === 0 ? (
                <div className="px-3 py-2 text-xs text-ink-muted">No organizations yet</div>
              ) : (
                memberships.map((m) => (
                  <button
                    key={m.tenantId}
                    disabled={switching}
                    onClick={() => handleSwitchTenant(m.tenantId)}
                    className="w-full flex items-center justify-between px-3 py-2 text-sm text-ink-secondary hover:bg-brandTeal-50/70 hover:text-ink-primary text-left transition-colors"
                  >
                    <span className="truncate">{m.tenantName}</span>
                    {activeTenant?.id === m.tenantId && (
                      <Check className="h-4 w-4 text-brandTeal-600 flex-shrink-0" />
                    )}
                  </button>
                ))
              )}
              {user.isPlatformAdmin && (
                <div className="border-t border-[var(--glass-border)] mt-1 pt-1">
                  <Link
                    to="/tenants/create"
                    onClick={() => setOrgDropdownOpen(false)}
                    className="flex items-center gap-2 px-3 py-2 text-xs font-medium text-brandBlue-600 hover:bg-brandBlue-50/70"
                  >
                    <Plus className="h-3.5 w-3.5" /> Create Organization
                  </Link>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Grouped, Scrollable Navigation */}
        <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {visibleGroups.map((group) => (
            <div key={group.heading}>
              <p className="px-3 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                {group.heading}
              </p>
              <div className="space-y-0.5">
                {group.items.map((link) => {
                  const isActive = location.pathname === link.href;
                  return (
                    <Link
                      key={link.href}
                      to={link.href}
                      onMouseEnter={() => prefetchRoute(link.href)}
                      onFocus={() => prefetchRoute(link.href)}
                      onClick={() => setSidebarOpen(false)}
                      className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium transition-all ${
                        isActive
                          ? 'bg-gradient-to-r from-brandBlue-50/95 via-brandTeal-50/90 to-brandGreen-50/85 text-brandBlue-800 font-semibold border border-brandTeal-200/75 shadow-glass-sm'
                          : 'text-ink-secondary hover:bg-white/60 hover:text-ink-primary'
                      }`}
                    >
                      <span className={isActive ? 'text-brandTeal-600' : 'text-ink-muted'}>
                        {link.icon}
                      </span>
                      <span className="flex-1 truncate">{link.label}</span>
                      {link.badge !== undefined && (
                        <Badge variant="blue" size="sm">
                          {link.badge}
                        </Badge>
                      )}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* User Card in Sidebar Footer */}
        <div className="p-3.5 border-t border-[var(--glass-border)] shrink-0 bg-white/35">
          <div className="flex items-center justify-between gap-2">
            <Link
              to="/profile"
              onClick={() => setSidebarOpen(false)}
              className="flex items-center gap-2.5 min-w-0 hover:opacity-80"
            >
              <div className="h-8 w-8 rounded-full bg-[image:var(--gradient-brand)] text-white flex items-center justify-center font-bold text-xs flex-shrink-0 shadow-glass-sm">
                {user.firstName[0]}
                {user.lastName[0]}
              </div>
              <div className="truncate">
                <p className="text-xs font-semibold text-ink-primary truncate">
                  {user.firstName} {user.lastName}
                </p>
                <p className="text-[11px] text-ink-muted truncate">{user.email}</p>
              </div>
            </Link>
            <button
              onClick={handleLogout}
              className="p-1.5 text-ink-muted hover:text-red-600 hover:bg-red-50/80 rounded-lg transition-colors"
              title="Sign Out"
              aria-label="Sign Out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Container */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Navbar */}
        <header className="h-16 glass-elevated border-b border-[var(--glass-border)] px-4 sm:px-6 flex items-center justify-between sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setSidebarOpen(true)}
              className="md:hidden p-2 rounded-lg text-ink-secondary hover:bg-white/70"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 flex-wrap min-w-0">
              <span className="font-display text-sm font-semibold text-ink-primary truncate">
                {activeTenant ? activeTenant.name : 'Platform Administration'}
              </span>
              {role && (
                <Badge
                  variant={
                    role === 'TENANT_OWNER'
                      ? 'teal'
                      : role === 'TENANT_ADMIN'
                      ? 'blue'
                      : role === 'TEACHER'
                      ? 'green'
                      : 'gray'
                  }
                >
                  {role === 'PARENT_GUARDIAN' ? 'GUARDIAN' : role.replace('TENANT_', '')}
                </Badge>
              )}
              {role === 'STUDENT' && activeTenant?.classNumber && (
                <Badge variant="blue">
                  Class {activeTenant.classNumber}
                  {activeTenant.division ? `-${activeTenant.division}` : ''}
                </Badge>
              )}
              {user.isPlatformAdmin && (
                <Badge variant="teal">
                  <ShieldCheck className="h-3 w-3 mr-1 inline" /> Platform Admin
                </Badge>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {/* Contextual Quick Actions for School Admins */}
            {isOwnerOrAdmin && activeTenant && (
              <div className="hidden lg:flex items-center gap-2">
                <Link to={`/tenants/${activeTenant.id}/members`}>
                  <Button size="sm" variant="outline">
                    <UserPlus className="h-3.5 w-3.5 mr-1.5" /> Add User
                  </Button>
                </Link>
                <Link to="/classes">
                  <Button size="sm" variant="green">
                    <Layers className="h-3.5 w-3.5 mr-1.5" /> Classrooms
                  </Button>
                </Link>
              </div>
            )}

            {!activeTenant && user.isPlatformAdmin && (
              <Link to="/tenants/create">
                <Button size="sm" variant="green">
                  <Plus className="h-4 w-4 mr-1" /> Create Organization
                </Button>
              </Link>
            )}

            {/* Notification Bell */}
            {activeTenant && (
              <Link
                to="/notifications"
                className="relative p-2 rounded-xl text-ink-secondary hover:text-ink-primary hover:bg-white/75 transition-colors"
                aria-label="Notifications"
                title="Notifications"
              >
                <Bell className="h-4 w-4" />
                {unreadNotifications > 0 && (
                  <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-brandTeal-500 ring-2 ring-white" />
                )}
              </Link>
            )}

            {/* Profile Dropdown */}
            <div className="relative">
              <button
                onClick={() => setUserDropdownOpen(!userDropdownOpen)}
                className="flex items-center gap-2 p-1.5 rounded-xl hover:bg-white/75 transition-colors"
                aria-label="Account menu"
              >
                <div className="h-8 w-8 rounded-full bg-[image:var(--gradient-brand)] text-white flex items-center justify-center font-bold text-xs shadow-glass-sm">
                  {user.firstName[0]}
                  {user.lastName[0]}
                </div>
                <ChevronDown className="h-3.5 w-3.5 text-ink-muted hidden sm:block" />
              </button>

              {userDropdownOpen && (
                <div className="absolute right-0 top-full mt-1.5 w-52 rounded-xl glass-elevated py-1.5 z-30 animate-fade-in">
                  <div className="px-3 py-2 border-b border-[var(--glass-border)]">
                    <p className="text-xs font-semibold text-ink-primary truncate">
                      {user.firstName} {user.lastName}
                    </p>
                    <p className="text-[11px] text-ink-muted truncate">{user.email}</p>
                  </div>
                  <Link
                    to="/profile"
                    onClick={() => setUserDropdownOpen(false)}
                    className="flex items-center gap-2 px-3 py-2 text-sm text-ink-secondary hover:bg-brandTeal-50/70 hover:text-ink-primary transition-colors"
                  >
                    <UserIcon className="h-4 w-4" /> Profile &amp; Security
                  </Link>
                  <button
                    onClick={() => {
                      setUserDropdownOpen(false);
                      handleLogout();
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 text-sm text-red-600 hover:bg-red-50/80 text-left transition-colors"
                  >
                    <LogOut className="h-4 w-4" /> Sign Out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Page Content — nested Suspense keeps sidebar and header steady during chunk loads */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto w-full">
          <Suspense
            fallback={
              <div className="space-y-4">
                <Skeleton className="h-20 w-full rounded-2xl" />
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <Skeleton className="h-32 w-full rounded-2xl" />
                  <Skeleton className="h-32 w-full rounded-2xl" />
                  <Skeleton className="h-32 w-full rounded-2xl" />
                </div>
              </div>
            }
          >
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
};
