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
};

const USER_AUDIENCE = 'user';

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
    const base = menu
      .filter((item) => item.scope === 'user_app')
      .filter((item) => parseAudiences(item.audiences).includes(USER_AUDIENCE))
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

  const renderMenuItem = (item: MenuRow, depth: number) => {
    const children = childrenByParent.get(item.id) ?? [];
    const hasChildren = children.length > 0;
    const open = !!openIds[item.id];
    const padding = depth === 1 ? 'pl-2' : depth === 2 ? 'pl-6' : 'pl-10';

    if (hasChildren) {
      return (
        <div key={item.id}>
          <button
            type="button"
            onClick={() => toggleOpen(item.id)}
            className={`flex w-full items-center justify-between rounded-lg px-2 py-2 text-left text-sm font-semibold text-slate-700 hover:bg-emerald-50 ${padding}`}
            aria-expanded={open}
          >
            <span>{item.label}</span>
            <span className="text-xs text-slate-400">{open ? '-' : '+'}</span>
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
        className={`block rounded-lg px-2 py-2 text-sm ${
          isActive(item.path)
            ? 'bg-emerald-100 text-emerald-700'
            : 'text-slate-600 hover:bg-emerald-50 hover:text-emerald-700'
        } ${padding}`}
      >
        {item.label}
      </Link>
    );
  };

  const menuContent = (
    <div className="space-y-4 text-sm">
      {rootMenus.map((parent) => (
        <div key={parent.id} className="space-y-1">
          {renderMenuItem(parent, 1)}
        </div>
      ))}
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="mx-auto flex min-h-screen max-w-6xl gap-6 px-6 py-8">
        <aside className="hidden w-64 shrink-0 rounded-2xl border border-emerald-100 bg-white p-4 shadow-sm lg:block lg:sticky lg:top-8">
          <div className="mb-4 text-xs font-semibold uppercase tracking-[0.2em] text-emerald-600">
            Menu
          </div>
          {loading && <div className="text-sm text-slate-500">Loading...</div>}
          {error && <div className="text-sm text-red-600">{error}</div>}
          {!loading && !error && menuContent}
        </aside>

        <div className="flex-1 space-y-4">
          <header className="flex items-center justify-between lg:hidden">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 shadow-sm"
            >
              Menu
            </button>
            <div className="text-sm font-semibold text-slate-700">Gagyebu</div>
          </header>

          <main className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <Outlet />
          </main>
        </div>
      </div>

      {drawerOpen && (
        <div className="fixed inset-0 z-40 bg-black/40 lg:hidden" onClick={() => setDrawerOpen(false)} />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-72 transform border-r border-emerald-100 bg-white p-4 shadow-lg transition lg:hidden ${
          drawerOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="mb-4 flex items-center justify-between">
          <div className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-600">
            Menu
          </div>
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            className="rounded-md border border-slate-200 px-2 py-1 text-xs text-slate-600"
          >
            Close
          </button>
        </div>
        {loading && <div className="text-sm text-slate-500">Loading...</div>}
        {error && <div className="text-sm text-red-600">{error}</div>}
        {!loading && !error && menuContent}
      </aside>
    </div>
  );
}
