import React, { useEffect, useMemo, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import api, { setAuthToken } from '../api';

type MenuRow = {
  id: string;
  menu_cd: string;
  parent_id: string | null;
  depth: number;
  label: string;
  path: string;
  group: string;
  scope: string;
  audiences: string;
  order: number;
};

type MemberRow = {
  id: number;
  display_name: string;
  user_db_id?: number | null;
  role?: string;
};

const USER_AUDIENCE = 'user';
const MEMBER_ADMIN_AUDIENCE = 'member_admin';

const getTokenUserId = () => {
  const token = localStorage.getItem('gagyebu_token');
  if (!token) return null;
  try {
    const payload = token.split('.')[1];
    if (!payload) return null;
    const normalized = payload.replace(/-/g, '+').replace(/_/g, '/');
    const decoded = JSON.parse(atob(normalized));
    const userId = decoded?.userId ?? decoded?.user_id ?? decoded?.id;
    const numeric = Number(userId);
    return Number.isFinite(numeric) ? numeric : null;
  } catch {
    return null;
  }
};

const parseAudiences = (value: string) =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

export default function AppLayout() {
  const [menu, setMenu] = useState<MenuRow[]>([]);
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [openIds, setOpenIds] = useState<Record<string, boolean>>({});
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    const token = localStorage.getItem('gagyebu_token');
    setAuthToken(token);
    if (!token) {
      navigate('/login');
      return;
    }

    const loadMenu = async () => {
      setLoading(true);
      setError(null);
      try {
        const [menuResult, memberResult] = await Promise.allSettled([
          api.get('/menus'),
          api.get('/household-members'),
        ]);

        if (menuResult.status === 'fulfilled') {
          setMenu(menuResult.value.data ?? []);
        } else {
          setMenu([]);
          setError('Failed to load menu.');
        }

        if (memberResult.status === 'fulfilled') {
          setMembers(memberResult.value.data ?? []);
        } else {
          setMembers([]);
        }
      } catch (err) {
        setError('Failed to load menu.');
      } finally {
        setLoading(false);
      }
    };

    loadMenu();
  }, [navigate]);

  const visibleMenu = useMemo(() => {
    const tokenUserId = getTokenUserId();
    const currentMember = tokenUserId
      ? members.find((member) => member.user_db_id === tokenUserId)
      : null;
    const audiences = new Set<string>([USER_AUDIENCE]);
    if (currentMember?.role === 'owner') {
      audiences.add(MEMBER_ADMIN_AUDIENCE);
    }

    const base = menu
      .filter((item) => item.scope === 'user_app')
      .filter((item) => parseAudiences(item.audiences).some((aud) => audiences.has(aud)))
      .sort((a, b) => a.order - b.order);

    const ledger = base.find(
      (item) => item.menu_cd === 'LEDGER' || item.id === 'ledger',
    );
    if (!ledger) return base;

    const memberItems: MenuRow[] = members.map((member, index) => ({
      id: `member-${member.id}`,
      menu_cd: `MEMBER_${member.id}`,
      parent_id: ledger.id,
      depth: Math.min(3, ledger.depth + 1),
      label: member.display_name,
      path: `${ledger.path}/member/${member.id}`,
      group: ledger.group,
      scope: ledger.scope,
      audiences: ledger.audiences,
      order: index + 1,
    }));

    return [...base, ...memberItems];
  }, [menu, members]);

  const childrenByParent = useMemo(() => {
    const map = new Map<string, MenuRow[]>();
    for (const item of visibleMenu) {
      if (!item.parent_id) continue;
      const list = map.get(item.parent_id) ?? [];
      list.push(item);
      map.set(item.parent_id, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.order - b.order);
    }
    return map;
  }, [visibleMenu]);

  const rootMenus = useMemo(
    () => visibleMenu.filter((item) => item.depth === 1 && !item.parent_id),
    [visibleMenu],
  );

  const toggleOpen = (id: string) => {
    setOpenIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const isActive = (path: string) => location.pathname === path;

  const currentTitle = useMemo(() => {
    if (location.pathname.startsWith('/assets/member')) {
      return '자산리포트';
    }
    if (location.pathname.startsWith('/reports')) {
      return '통계';
    }
    if (visibleMenu.length === 0) return 'Gagyebu';
    const pathname = location.pathname;
    let best: MenuRow | null = null;
    for (const item of visibleMenu) {
      if (!item.path) continue;
      if (pathname === item.path) {
        if (!best || item.path.length > best.path.length) best = item;
        continue;
      }
      if (pathname.startsWith(item.path + '/')) {
        if (!best || item.path.length > best.path.length) best = item;
      }
    }
    return best?.label || 'Gagyebu';
  }, [location.pathname, visibleMenu]);

  const renderMenuItem = (item: MenuRow, depth: number) => {
    const children = childrenByParent.get(item.id) ?? [];
    const hasChildren = children.length > 0;
    const open = !!openIds[item.id];
    const padding = depth === 1 ? 'pl-2' : depth === 2 ? 'pl-6' : 'pl-10';
    const dotClass = isActive(item.path) ? 'bg-emerald-500' : 'bg-slate-300';

    if (hasChildren) {
      return (
        <div key={item.id}>
          <button
            type="button"
            onClick={() => toggleOpen(item.id)}
            className={`hud-menu-item flex w-full items-center justify-between rounded-2xl px-3 py-2 text-left text-sm font-semibold text-slate-700 transition hover:bg-emerald-50 ${padding}`}
            aria-expanded={open}
          >
            <span className="flex items-center gap-3">
              <span className={`h-2 w-2 rounded-full ${open ? 'bg-emerald-500' : 'bg-slate-300'}`} />
              {item.label}
            </span>
            <span className="text-xs text-slate-400">{open ? '▾' : '▸'}</span>
          </button>
          {open && (
            <div className="space-y-1">
              {children.map((child) => renderMenuItem(child, depth + 1))}
            </div>
          )}
        </div>
      );
    }

    return (
      <Link
        key={item.id}
        to={item.path}
        className={`hud-menu-item relative block rounded-2xl px-3 py-2 text-sm transition ${
          isActive(item.path)
            ? 'bg-emerald-100 text-emerald-800 shadow-sm'
            : 'text-slate-600 hover:bg-emerald-50 hover:text-emerald-800'
        } ${padding}`}
      >
        <span className="flex items-center gap-3">
          <span className={`h-2 w-2 rounded-full ${dotClass}`} />
          {item.label}
        </span>
      </Link>
    );
  };

  const menuContent = (
    <div className="hud-menu-list space-y-4 text-sm">
      {rootMenus.map((parent, idx) => (
        <div key={parent.id} className="space-y-1" style={{ animationDelay: `${idx * 60}ms` }}>
          {renderMenuItem(parent, 1)}
        </div>
      ))}
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="mx-auto min-h-screen w-full max-w-[1680px] px-4 py-8 lg:px-8">
        <div className="space-y-4">
          <header className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                if (window.innerWidth < 1024) {
                  setDrawerOpen(true);
                } else {
                  setSidebarOpen((prev) => !prev);
                }
              }}
              className="hud-menu-toggle group inline-flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 shadow-[0_6px_20px_-12px_rgba(15,23,42,0.5)] transition hover:border-emerald-200 hover:text-emerald-700"
            >
              <span className="text-lg leading-none">☰</span>
            </button>
            <div className="hud-top-title flex-1 text-center">
              <div className="hud-top-title-kicker text-[10px] font-semibold uppercase tracking-[0.32em] text-slate-400">
                GAGYEBU
              </div>
              <div className="hud-top-title-main mt-1 text-base font-semibold text-slate-700">
                {currentTitle}
              </div>
            </div>
            <div className="h-10 w-10" />
          </header>

          <main className="min-w-0 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:p-8">
            <Outlet />
          </main>
        </div>
      </div>

      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 hidden bg-black/30 lg:block"
          onClick={() => setSidebarOpen(false)}
        />
      )}
      <aside
        className={`hud-sidebar fixed inset-y-0 left-0 z-50 hidden w-80 transform border-r border-emerald-100 bg-white/95 p-5 shadow-2xl backdrop-blur transition lg:block ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="mb-4 flex items-center justify-end">
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="rounded-full border border-slate-200 px-2.5 py-1 text-xs text-slate-600"
          >
            닫기
          </button>
        </div>
        {loading && <div className="text-sm text-slate-500">Loading...</div>}
        {error && <div className="text-sm text-red-600">{error}</div>}
        {!loading && !error && menuContent}
      </aside>

      {drawerOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/40 backdrop-blur-sm lg:hidden"
          onClick={() => setDrawerOpen(false)}
        />
      )}
      <aside
        className={`hud-sidebar fixed inset-y-0 left-0 z-50 w-80 transform border-r border-emerald-100 bg-white/95 p-5 shadow-2xl backdrop-blur transition lg:hidden ${
          drawerOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="mb-4 flex items-center justify-end">
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            className="rounded-full border border-slate-200 px-2.5 py-1 text-xs text-slate-600"
          >
            닫기
          </button>
        </div>
        {loading && <div className="text-sm text-slate-500">Loading...</div>}
        {error && <div className="text-sm text-red-600">{error}</div>}
        {!loading && !error && menuContent}
      </aside>
    </div>
  );
}
