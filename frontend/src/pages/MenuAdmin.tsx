import React, { useEffect, useMemo, useState } from 'react';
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
  is_active: number;
  description?: string | null;
};

type MenuForm = {
  id: string;
  menu_cd: string;
  parent_id: string;
  label: string;
  path: string;
  group: string;
  scope: string;
  audiences: string;
  order: string;
  is_active: string;
  description: string;
};

const emptyForm: MenuForm = {
  id: '',
  menu_cd: '',
  parent_id: '',
  label: '',
  path: '',
  group: '',
  scope: 'user_app',
  audiences: 'member_admin,system_admin',
  order: '0',
  is_active: '1',
  description: '',
};

function buildIndent(depth: number) {
  if (depth <= 1) return '';
  return `${'·'.repeat(depth - 1)} `;
}

function slugify(input: string) {
  const cleaned = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned;
}

function makeIdFromPath(path: string) {
  const parts = path
    .split('/')
    .map((part) => slugify(part))
    .filter(Boolean);
  const joined = parts.join('-');
  if (joined) return joined;
  return `menu-${Date.now()}`;
}

function makeMenuCdFromId(id: string) {
  const cleaned = id.replace(/[^a-zA-Z0-9]+/g, '_').toUpperCase();
  return cleaned || `MENU_${Date.now()}`;
}

export default function MenuAdmin() {
  const [menus, setMenus] = useState<MenuRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<MenuForm>({ ...emptyForm });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [showAdvanced, setShowAdvanced] = useState(false);

  const loadMenus = async () => {
    setLoading(true);
    setError(null);
    try {
      const token = localStorage.getItem('gagyebu_token');
      setAuthToken(token);
      const res = await api.get('/menus', { params: { include_inactive: 1 } });
      setMenus(res.data ?? []);
    } catch (err) {
      setError('메뉴를 불러오지 못했습니다.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMenus();
  }, []);

  const parentOptions = useMemo(() => {
    const list = menus
      .filter((item) => item.depth < 3)
      .filter((item) => (editingId ? item.id !== editingId : true))
      .sort((a, b) => a.order - b.order);
    return list;
  }, [menus, editingId]);

  const menusByParent = useMemo(() => {
    const map = new Map<string, MenuRow[]>();
    for (const item of menus) {
      const key = item.parent_id ?? '__root__';
      const list = map.get(key) ?? [];
      list.push(item);
      map.set(key, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.order - b.order);
    }
    return map;
  }, [menus]);

  const rootMenus = useMemo(() => menusByParent.get('__root__') ?? [], [menusByParent]);

  const onChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
  };

  const resetForm = () => {
    setEditingId(null);
    setForm({ ...emptyForm });
  };

  const onEdit = (menu: MenuRow) => {
    setEditingId(menu.id);
    setShowAdvanced(true);
    setForm({
      id: menu.id,
      menu_cd: menu.menu_cd,
      parent_id: menu.parent_id ?? '',
      label: menu.label,
      path: menu.path,
      group: menu.group,
      scope: menu.scope,
      audiences: menu.audiences,
      order: String(menu.order ?? 0),
      is_active: String(menu.is_active ?? 1),
      description: menu.description ?? '',
    });
  };

  const onAddRoot = () => {
    resetForm();
    setForm((prev) => ({ ...prev, parent_id: '' }));
  };

  const onAddChild = (menu: MenuRow) => {
    resetForm();
    setForm((prev) => ({
      ...prev,
      parent_id: menu.id,
      group: menu.group || prev.group,
      scope: menu.scope || prev.scope,
      audiences: menu.audiences || prev.audiences,
    }));
  };

  const autoGenerate = () => {
    const path = form.path.trim();
    const id = form.id.trim() || (path ? makeIdFromPath(path) : `menu-${Date.now()}`);
    const menuCd = form.menu_cd.trim() || makeMenuCdFromId(id);
    setForm((prev) => ({ ...prev, id, menu_cd: menuCd }));
  };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const payload = {
        id: form.id.trim(),
        menu_cd: form.menu_cd.trim(),
        parent_id: form.parent_id.trim() || null,
        label: form.label.trim(),
        path: form.path.trim(),
        group: form.group.trim(),
        scope: form.scope.trim(),
        audiences: form.audiences.trim(),
        order: Number(form.order),
        is_active: Number(form.is_active),
        description: form.description.trim() || null,
      };

      if (editingId) {
        const { id, ...rest } = payload;
        await api.put(`/menus/${editingId}`, rest);
      } else {
        await api.post('/menus', payload);
      }

      await loadMenus();
      resetForm();
    } catch (err) {
      setError('저장에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  };

  const onDelete = async (menu: MenuRow) => {
    if (!window.confirm(`'${menu.label}' 메뉴를 삭제할까요?`)) return;
    setSaving(true);
    setError(null);
    try {
      await api.delete(`/menus/${menu.id}`);
      await loadMenus();
      if (editingId === menu.id) resetForm();
    } catch (err) {
      setError('삭제에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  };

  const renderTreeItem = (menu: MenuRow) => {
    const children = menusByParent.get(menu.id) ?? [];
    const hasChildren = children.length > 0;
    const isOpen = expanded[menu.id] ?? true;
    const isSelected = editingId === menu.id;
    return (
      <div key={menu.id} className="space-y-1">
        <button
          type="button"
          onClick={() => onEdit(menu)}
          className={`flex w-full items-center gap-2 rounded-lg px-2 py-1 text-sm ${
            isSelected
              ? 'bg-emerald-100 text-emerald-900'
              : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          {hasChildren ? (
            <button
              type="button"
              onClick={() => setExpanded((prev) => ({ ...prev, [menu.id]: !isOpen }))}
              className="flex h-6 w-6 items-center justify-center rounded-md text-slate-500 hover:bg-slate-200"
              aria-label="toggle"
              onClickCapture={(event) => event.stopPropagation()}
            >
              {isOpen ? '▾' : '▸'}
            </button>
          ) : (
            <span className="flex h-6 w-6 items-center justify-center text-slate-300">•</span>
          )}
          <span className="flex h-5 w-5 items-center justify-center text-amber-500">
            {hasChildren ? (
              <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
                <path
                  d="M3 7.5A2.5 2.5 0 0 1 5.5 5h4l2 2H18.5A2.5 2.5 0 0 1 21 9.5v7A2.5 2.5 0 0 1 18.5 19h-13A2.5 2.5 0 0 1 3 16.5v-9Z"
                  fill="currentColor"
                  opacity="0.85"
                />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
                <path
                  d="M5.5 4h9l4 4v11A2 2 0 0 1 16.5 21h-11A2 2 0 0 1 3.5 19V6A2 2 0 0 1 5.5 4Z"
                  fill="currentColor"
                  opacity="0.85"
                />
              </svg>
            )}
          </span>
          <div className="flex-1 text-left">
            <div className="font-medium text-slate-800">{menu.label}</div>
            <div className="text-[11px] text-slate-400">{menu.path}</div>
          </div>
          <button
            type="button"
            onClick={() => onAddChild(menu)}
            className="rounded-md border border-emerald-200 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50"
            onClickCapture={(event) => event.stopPropagation()}
          >
            하위추가
          </button>
        </button>
        {hasChildren && isOpen && (
          <div className="ml-6 space-y-1 border-l border-slate-200/70 pl-3">
            {children.map((child) => renderTreeItem(child))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <header>
        <h2 className="text-2xl font-bold text-slate-900">메뉴 관리</h2>
        <p className="mt-2 text-sm text-slate-500">
          메뉴 생성/수정/삭제 및 노출 대상을 관리합니다.
        </p>
      </header>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 shadow-sm">
          <div className="mb-3 flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-2">
            <div className="text-sm font-semibold text-slate-700">메뉴 트리</div>
            <button
              type="button"
              onClick={onAddRoot}
              className="rounded-md border border-emerald-200 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50"
            >
              최상위 추가
            </button>
          </div>
          {loading && <div className="text-sm text-slate-500">불러오는 중...</div>}
          {!loading && rootMenus.length === 0 && (
            <div className="text-sm text-slate-500">등록된 메뉴가 없습니다.</div>
          )}
          <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3">
            {rootMenus.map((menu) => renderTreeItem(menu))}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-lg font-semibold text-slate-900">
                {editingId ? '메뉴 수정' : '새 메뉴 등록'}
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                상위 메뉴를 선택하면 기본값이 자동으로 채워집니다.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAdvanced((prev) => !prev)}
              className="rounded-lg border border-slate-200 px-3 py-1 text-xs text-slate-600 hover:bg-slate-50"
            >
              {showAdvanced ? '간단히' : '고급 설정'}
            </button>
          </div>

          <form onSubmit={onSubmit} className="mt-4 grid gap-4 lg:grid-cols-2">
            <label className="block">
              <span className="text-sm font-semibold text-slate-700">메뉴 이름</span>
              <input
                name="label"
                value={form.label}
                onChange={onChange}
                placeholder="예) 메뉴 관리"
                className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-emerald-400 focus:outline-none focus:ring-4 focus:ring-emerald-100"
              />
            </label>
            <label className="block">
              <span className="text-sm font-semibold text-slate-700">경로</span>
              <input
                name="path"
                value={form.path}
                onChange={onChange}
                placeholder="/member-admin/menus"
                className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-emerald-400 focus:outline-none focus:ring-4 focus:ring-emerald-100"
              />
            </label>
            <label className="block">
              <span className="text-sm font-semibold text-slate-700">상위 메뉴</span>
              <select
                name="parent_id"
                value={form.parent_id}
                onChange={onChange}
                className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-emerald-400 focus:outline-none focus:ring-4 focus:ring-emerald-100"
              >
                <option value="">최상위</option>
                {parentOptions.map((item) => (
                  <option key={item.id} value={item.id}>
                    {buildIndent(item.depth)}
                    {item.label} ({item.id})
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-sm font-semibold text-slate-700">그룹</span>
              <input
                name="group"
                value={form.group}
                onChange={onChange}
                placeholder="management"
                className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-emerald-400 focus:outline-none focus:ring-4 focus:ring-emerald-100"
              />
            </label>

            {showAdvanced && (
              <>
                <label className="block">
                  <span className="text-sm font-semibold text-slate-700">메뉴 ID</span>
                  <input
                    name="id"
                    value={form.id}
                    onChange={onChange}
                    disabled={!!editingId}
                    placeholder="member-admin-menus"
                    className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-emerald-400 focus:outline-none focus:ring-4 focus:ring-emerald-100 disabled:bg-slate-50"
                  />
                </label>
                <label className="block">
                  <span className="text-sm font-semibold text-slate-700">메뉴 코드</span>
                  <input
                    name="menu_cd"
                    value={form.menu_cd}
                    onChange={onChange}
                    placeholder="MBADM_MENU"
                    className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-emerald-400 focus:outline-none focus:ring-4 focus:ring-emerald-100"
                  />
                </label>
                <label className="block">
                  <span className="text-sm font-semibold text-slate-700">스코프</span>
                  <input
                    name="scope"
                    value={form.scope}
                    onChange={onChange}
                    placeholder="user_app"
                    className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-emerald-400 focus:outline-none focus:ring-4 focus:ring-emerald-100"
                  />
                </label>
                <label className="block">
                  <span className="text-sm font-semibold text-slate-700">대상 역할</span>
                  <input
                    name="audiences"
                    value={form.audiences}
                    onChange={onChange}
                    placeholder="user,member_admin"
                    className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-emerald-400 focus:outline-none focus:ring-4 focus:ring-emerald-100"
                  />
                </label>
                <label className="block">
                  <span className="text-sm font-semibold text-slate-700">정렬 순서</span>
                  <input
                    name="order"
                    value={form.order}
                    onChange={onChange}
                    inputMode="numeric"
                    className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-emerald-400 focus:outline-none focus:ring-4 focus:ring-emerald-100"
                  />
                </label>
                <label className="block">
                  <span className="text-sm font-semibold text-slate-700">사용 여부</span>
                  <select
                    name="is_active"
                    value={form.is_active}
                    onChange={onChange}
                    className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-emerald-400 focus:outline-none focus:ring-4 focus:ring-emerald-100"
                  >
                    <option value="1">사용</option>
                    <option value="0">비활성</option>
                  </select>
                </label>
                <label className="block lg:col-span-2">
                  <span className="text-sm font-semibold text-slate-700">설명</span>
                  <input
                    name="description"
                    value={form.description}
                    onChange={onChange}
                    placeholder="메뉴 설명"
                    className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-emerald-400 focus:outline-none focus:ring-4 focus:ring-emerald-100"
                  />
                </label>
              </>
            )}

            <div className="flex flex-wrap gap-2 lg:col-span-2">
              <button
                type="button"
                onClick={autoGenerate}
                className="rounded-xl border border-emerald-200 px-4 py-2 text-sm font-semibold text-emerald-700 hover:bg-emerald-50"
              >
                ID/코드 자동 생성
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-60"
              >
                {editingId ? '수정 저장' : '등록'}
              </button>
              <button
                type="button"
                onClick={resetForm}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm text-slate-600 hover:bg-slate-50"
              >
                초기화
              </button>
            </div>
            {error && <div className="text-sm text-red-600 lg:col-span-2">{error}</div>}
          </form>
        </div>
      </div>
    </div>
  );
}
