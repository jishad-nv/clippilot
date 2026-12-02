import React, { useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Download,
  Film,
  FolderKanban,
  HelpCircle,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  PlusCircle,
  Scissors,
  Settings,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { BrandLogo } from './BrandLogo';
import { PWAInstallButton } from './PWAInstallButton';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  end?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/dashboard', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/dashboard/new', label: 'New Project', icon: PlusCircle },
  { to: '/dashboard/projects', label: 'My Projects', icon: FolderKanban },
  { to: '/dashboard/clips', label: 'Generated Clips', icon: Film },
  { to: '/dashboard/editor', label: 'AI Clip Editor', icon: Scissors },
  { to: '/dashboard/downloads', label: 'Downloads', icon: Download },
  { to: '/dashboard/history', label: 'Processing History', icon: History },
  { to: '/dashboard/settings', label: 'Settings', icon: Settings },
  { to: '/dashboard/help', label: 'Help & Support', icon: HelpCircle },
];

export const DashboardLayout: React.FC = () => {
  const { user, profile, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const currentItem =
    NAV_ITEMS.find((item) =>
      item.end ? location.pathname === item.to : location.pathname.startsWith(item.to)
    ) || NAV_ITEMS[0];

  const displayName = profile?.name || user?.displayName || user?.email?.split('@')[0] || 'Creator';
  const avatarInitial = displayName.charAt(0).toUpperCase();

  const handleLogout = async () => {
    await logout();
    navigate('/', { replace: true });
  };

  const renderNavLinks = (onNavigate?: () => void) => (
    <nav aria-label="Dashboard navigation" className="flex-1 space-y-1 px-3 py-4 overflow-y-auto">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            onClick={onNavigate}
            className={({ isActive }) =>
              `flex min-h-[44px] items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-[#8B5CF6]/15 text-[#F8FAFC] border border-[#8B5CF6]/40'
                  : 'text-[#94A3B8] border border-transparent hover:bg-white/5 hover:text-[#F8FAFC]'
              }`
            }
          >
            <Icon className="h-4 w-4 shrink-0 text-[#38BDF8]" />
            <span>{item.label}</span>
          </NavLink>
        );
      })}
    </nav>
  );

  return (
    <div className="flex min-h-screen bg-[#0B0D17] text-[#F8FAFC]">
      {/* Desktop Sidebar */}
      <aside className="hidden w-[260px] shrink-0 flex-col border-r border-white/10 bg-[#121626] lg:flex">
        <div className="flex h-16 items-center border-b border-white/10 px-5">
          <Link to="/">
            <BrandLogo size="sm" />
          </Link>
        </div>

        {renderNavLinks()}

        <div className="border-t border-white/10 p-4">
          <div className="flex items-center gap-3">
            {profile?.profileImage || user?.photoURL ? (
              <img
                src={profile?.profileImage || user?.photoURL || ''}
                alt={displayName}
                referrerPolicy="no-referrer"
                className="h-9 w-9 rounded-full object-cover border border-white/15"
              />
            ) : (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#8B5CF6]/20 text-sm font-semibold text-[#F8FAFC]">
                {avatarInitial}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-[#F8FAFC]">{displayName}</p>
              <p className="truncate text-xs text-[#94A3B8]">{user?.email}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleLogout()}
            className="mt-3 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-white/10 bg-[#0B0D17] px-3 py-2 text-xs font-medium text-[#94A3B8] hover:border-white/25 hover:text-[#F8FAFC] transition-colors cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Drawer Sidebar */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <button
            type="button"
            aria-label="Close navigation overlay"
            onClick={() => setSidebarOpen(false)}
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
          />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col border-r border-white/10 bg-[#121626]">
            <div className="flex h-16 items-center justify-between border-b border-white/10 px-5">
              <Link to="/" onClick={() => setSidebarOpen(false)}>
                <BrandLogo size="sm" />
              </Link>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                aria-label="Close navigation menu"
                className="flex h-11 w-11 items-center justify-center rounded-lg text-[#94A3B8] hover:bg-white/5 hover:text-[#F8FAFC]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {renderNavLinks(() => setSidebarOpen(false))}

            <div className="border-t border-white/10 p-4">
              <p className="truncate text-sm font-medium text-[#F8FAFC]">{displayName}</p>
              <p className="truncate text-xs text-[#94A3B8]">{user?.email}</p>
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="mt-3 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-white/10 bg-[#0B0D17] px-3 py-2 text-xs font-medium text-[#F8FAFC]"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-white/10 bg-[#0B0D17]/90 px-4 backdrop-blur-md sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation menu"
              className="flex h-11 w-11 items-center justify-center rounded-lg border border-white/10 bg-[#121626] text-[#F8FAFC] lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="hidden text-[#94A3B8] sm:inline">Workspace</span>
              <span className="hidden text-[#94A3B8] sm:inline" aria-hidden="true">
                /
              </span>
              <span className="truncate font-display font-semibold text-[#F8FAFC]">
                {currentItem.label}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <PWAInstallButton />
            <Link
              to="/dashboard/new"
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#8B5CF6] px-3.5 py-2 text-xs font-semibold text-[#F8FAFC] hover:bg-[#7C3AED] transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Quick Upload</span>
              <span className="sm:hidden">Upload</span>
            </Link>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 overflow-x-hidden">
          <div className="mx-auto max-w-6xl">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
};
