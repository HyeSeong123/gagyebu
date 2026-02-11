import React, { useEffect, useMemo, useState } from 'react';
import api, { setAuthToken } from '../api';

type MemberRow = {
  id: number;
  household_id: number;
  display_name: string;
  full_name?: string | null;
};

type CategoryRow = {
  id: number;
  household_id: number | null;
  member_id: number | null;
  parent_id: number | null;
  name: string;
  kind: 'income' | 'expense' | 'saving' | 'transfer';
  sub_type: string | null;
  category_type?: string | null;
  is_fixed?: number;
  is_active: number;
};

const sanitizeAmount = (value: string) => {
  const digits = value.replace(/\D/g, '');
  if (!digits) return '';
  return String(Number(digits));
};

const CATEGORY_TYPES = [
  '식비',
  '교통비',
  '주거비',
  '통신비',
  '모임비',
  '구독',
  '공과금/유틸리티',
  '카드대금',
  '급여',
  '성과금',
  '명절선물비',
  '축의금',
  '신혼여행',
  '보험료',
  '의료비/건강비',
  '교육비',
  '육아/자녀비',
  '반려동물비',
  '저축',
  '적금',
  '투자',
  '결혼자금',
  '결혼준비자금',
  '부채상환',
  '생활용품비',
  '외식/카페',
  '카페/간식비',
  '문화/여가비',
  '여행비',
  '구독/멤버십비',
  '의류/패션',
  '퍼스널케어(미용/관리)',
  '경조사/선물비',
  '기부/후원',
  '기타/잡비',
  '기타',
];

const SAVING_TYPES = ['저축', '적금', '투자', '부채상환'];
const INCOME_TYPES = ['급여', '성과금', '명절선물비', '축의금',  '기타/잡비'];
const EXPENSE_TYPES = CATEGORY_TYPES.filter(
  (type) => !SAVING_TYPES.includes(type) && !INCOME_TYPES.includes(type),
);

export default function Categories() {
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [selectedHouseholdId, setSelectedHouseholdId] = useState<number | null>(null);
  const [selectedMemberId, setSelectedMemberId] = useState<number | null>(null);
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    parent_id: '',
    sub_type: '',
    category_type: '',
    is_fixed: false,
    is_bulk: false,
    amount_min: '',
    amount_max: '',
    match_counterparty: '',
    match_description: '',
  });
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editForm, setEditForm] = useState({
    parent_id: '',
    sub_type: '',
    category_type: '',
    is_fixed: false,
    is_bulk: false,
    amount_min: '',
    amount_max: '',
    match_counterparty: '',
    match_description: '',
  });
  const [editError, setEditError] = useState<string | null>(null);

  useEffect(() => {
    const token = localStorage.getItem('gagyebu_token');
    setAuthToken(token);
  }, []);

  useEffect(() => {
    const loadMembers = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await api.get('/household-members');
        const list = res.data ?? [];
        setMembers(list);
        if (list.length > 0) {
          if (!selectedMemberId) {
            setSelectedMemberId(list[0].id);
          }
          if (!selectedHouseholdId) {
            setSelectedHouseholdId(list[0].household_id);
          }
        }
      } catch (err) {
        setError('구성원 목록을 불러오지 못했습니다.');
      } finally {
        setLoading(false);
      }
    };

    loadMembers();
  }, []);

  useEffect(() => {
    if (!selectedMemberId) return;
    const member = members.find((item) => item.id === selectedMemberId);
    if (member) {
      setSelectedHouseholdId(member.household_id);
    }
  }, [members, selectedMemberId]);

  useEffect(() => {
    if (!selectedHouseholdId || !selectedMemberId) return;
    const loadCategories = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await api.get(
          `/categories?household_id=${selectedHouseholdId}&member_id=${selectedMemberId}`,
        );
        setCategories(res.data ?? []);
      } catch (err) {
        setError('카테고리를 불러오지 못했습니다.');
      } finally {
        setLoading(false);
      }
    };
    loadCategories();
  }, [selectedHouseholdId, selectedMemberId]);

  const CORE_PARENTS = ['수입', '지출', '저축'];

  const activeCategories = useMemo(
    () => categories.filter((item) => item.is_active !== 0),
    [categories],
  );

  const parentCategories = useMemo(
    () => {
      const tops = activeCategories
        .filter((item) => !item.parent_id)
        .filter((item) => CORE_PARENTS.includes(item.name))
        .sort((a, b) => CORE_PARENTS.indexOf(a.name) - CORE_PARENTS.indexOf(b.name));

      // Keep one representative parent per core name.
      const byName = new Map<string, CategoryRow>();
      for (const item of tops) {
        const prev = byName.get(item.name);
        if (!prev) {
          byName.set(item.name, item);
          continue;
        }
        // Prefer shared parent so member-specific children under shared parent are visible.
        if (prev.household_id !== null && item.household_id === null) {
          byName.set(item.name, item);
          continue;
        }
        if (prev.household_id === item.household_id && item.id < prev.id) {
          byName.set(item.name, item);
        }
      }

      return CORE_PARENTS.map((name) => byName.get(name)).filter(
        (item): item is CategoryRow => !!item,
      );
    },
    [activeCategories],
  );

  const parentIdsByName = useMemo(() => {
    const map = new Map<string, number[]>();
    for (const item of activeCategories) {
      if (item.parent_id) continue;
      if (!CORE_PARENTS.includes(item.name)) continue;
      const ids = map.get(item.name) ?? [];
      ids.push(item.id);
      map.set(item.name, ids);
    }
    return map;
  }, [activeCategories]);

  const groupedByParent = useMemo(() => {
    const map = new Map<number, CategoryRow[]>();
    for (const item of activeCategories) {
      if (!item.parent_id) continue;
      const list = map.get(item.parent_id) ?? [];
      list.push(item);
      map.set(item.parent_id, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.id - b.id);
    }
    return map;
  }, [activeCategories]);

  const parentKindMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const parent of parentCategories) {
      map.set(String(parent.id), parent.kind);
    }
    return map;
  }, [parentCategories]);

  const parentNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const parent of parentCategories) {
      map.set(String(parent.id), parent.name);
    }
    return map;
  }, [parentCategories]);

  const creatableParents = useMemo(
    () => parentCategories.filter((item) => item.name !== '이동'),
    [parentCategories],
  );

  const getTypeOptions = (parentId: string) => {
    if (parentNameMap.get(parentId) === '이동') return ['이동'];
    const kind = parentKindMap.get(parentId);
    if (kind === 'saving') return SAVING_TYPES;
    if (kind === 'income') return INCOME_TYPES;
    if (kind === 'expense') return EXPENSE_TYPES;
    return CATEGORY_TYPES;
  };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedHouseholdId || !selectedMemberId) return;
    if (!form.parent_id) {
      setError('상위 분류를 선택해주세요.');
      return;
    }
    if (!form.sub_type.trim()) {
      setError('카테고리명을 입력해주세요.');
      return;
    }
    if (!form.category_type) {
      setError('유형을 선택해주세요.');
      return;
    }
    const ruleEnabled = form.is_fixed || form.is_bulk;
    if (ruleEnabled) {
      if (!form.amount_min || !form.amount_max) {
        setError('금액 범위를 입력해주세요.');
        return;
      }
      const minVal = Number(form.amount_min);
      const maxVal = Number(form.amount_max);
      if (Number.isNaN(minVal) || Number.isNaN(maxVal) || minVal > maxVal) {
        setError('금액 범위를 올바르게 입력해주세요.');
        return;
      }
      const hasMatch =
        form.match_counterparty.trim() !== '' || form.match_description.trim() !== '';
      if (!hasMatch) {
        setError('보낸/받는분 포함 또는 적요 포함을 입력해주세요.');
        return;
      }
    }
    setSaving(true);
    setError(null);
    try {
      await api.post('/categories', {
        household_id: selectedHouseholdId,
        member_id: selectedMemberId,
        parent_id: Number(form.parent_id),
        sub_type: form.sub_type.trim(),
        category_type: form.category_type,
        is_fixed: form.is_fixed,
        is_bulk: form.is_bulk,
        rule_account_id: null,
        rule_amount_min: ruleEnabled ? Number(form.amount_min) : null,
        rule_amount_max: ruleEnabled ? Number(form.amount_max) : null,
        rule_day_anchor: null,
        rule_day_window: null,
        rule_match_counterparty: ruleEnabled ? form.match_counterparty.trim() : null,
        rule_match_description: ruleEnabled ? form.match_description.trim() : null,
      });
      setForm({
        parent_id: '',
        sub_type: '',
        category_type: '',
        is_fixed: false,
        is_bulk: false,
        amount_min: '',
        amount_max: '',
        match_counterparty: '',
        match_description: '',
      });
      const res = await api.get(
        `/categories?household_id=${selectedHouseholdId}&member_id=${selectedMemberId}`,
      );
      setCategories(res.data ?? []);
    } catch (err) {
      setError('카테고리 생성에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    if (!form.parent_id) return;
    const options = getTypeOptions(form.parent_id);
    if (options.length === 0) return;
    if (!options.includes(form.category_type)) {
      setForm((prev) => ({ ...prev, category_type: options[0] }));
    }
  }, [form.parent_id]);

  const startEdit = async (item: CategoryRow) => {
    setEditingId(item.id);
    setEditError(null);
    setEditForm({
      parent_id: item.parent_id ? String(item.parent_id) : '',
      sub_type: item.sub_type || item.name,
      category_type: item.category_type || '',
      is_fixed: !!item.is_fixed,
      is_bulk: false,
      amount_min: '',
      amount_max: '',
      match_counterparty: '',
      match_description: '',
    });
    try {
      const res = await api.get(`/categories/${item.id}/rule`);
      const rule = res.data;
      if (rule) {
        setEditForm((prev) => ({
          ...prev,
          is_bulk: !item.is_fixed,
          amount_min:
            rule.amount_min !== null ? String(Math.trunc(Number(rule.amount_min))) : '',
          amount_max:
            rule.amount_max !== null ? String(Math.trunc(Number(rule.amount_max))) : '',
          match_counterparty: rule.match_counterparty ?? '',
          match_description: rule.match_description ?? '',
        }));
      }
    } catch {
      // ignore rule load errors
    }
  };

  useEffect(() => {
    if (!editingId) return;
    if (!editForm.parent_id) return;
    const options = getTypeOptions(editForm.parent_id);
    if (options.length === 0) return;
    if (!options.includes(editForm.category_type)) {
      setEditForm((prev) => ({ ...prev, category_type: options[0] }));
    }
  }, [editForm.parent_id, editingId]);

  const cancelEdit = () => {
    setEditingId(null);
    setEditError(null);
  };

  const deleteCategory = async (item: CategoryRow) => {
    if (!window.confirm('해당 카테고리를 삭제할까요?')) return;
    setSaving(true);
    setEditError(null);
    try {
      await api.delete(`/categories/${item.id}`);
      const res = await api.get(
        `/categories?household_id=${selectedHouseholdId}&member_id=${selectedMemberId}`,
      );
      setCategories(res.data ?? []);
      if (editingId === item.id) {
        setEditingId(null);
      }
    } catch (err) {
      setEditError('카테고리 삭제에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  };

  const saveEdit = async (item: CategoryRow) => {
    if (!selectedHouseholdId || !selectedMemberId) return;
    if (!editForm.parent_id) {
      setEditError('상위 분류를 선택해주세요.');
      return;
    }
    if (!editForm.sub_type.trim()) {
      setEditError('카테고리명을 입력해주세요.');
      return;
    }
    if (!editForm.category_type) {
      setEditError('유형을 선택해주세요.');
      return;
    }
    const ruleEnabled = editForm.is_fixed || editForm.is_bulk;
    if (ruleEnabled) {
      if (!editForm.amount_min || !editForm.amount_max) {
        setEditError('금액 범위를 입력해주세요.');
        return;
      }
      const minVal = Number(editForm.amount_min);
      const maxVal = Number(editForm.amount_max);
      if (Number.isNaN(minVal) || Number.isNaN(maxVal) || minVal > maxVal) {
        setEditError('금액 범위를 올바르게 입력해주세요.');
        return;
      }
      const hasMatch =
        editForm.match_counterparty.trim() !== '' ||
        editForm.match_description.trim() !== '';
      if (!hasMatch) {
        setEditError('보낸/받는분 포함 또는 적요 포함을 입력해주세요.');
        return;
      }
    }
    setSaving(true);
    setEditError(null);
    try {
      await api.patch(`/categories/${item.id}`, {
        parent_id: Number(editForm.parent_id),
        sub_type: editForm.sub_type.trim(),
        name: editForm.sub_type.trim(),
        category_type: editForm.category_type,
        is_fixed: editForm.is_fixed,
        is_bulk: editForm.is_bulk,
        member_id: selectedMemberId,
        rule_account_id: null,
        rule_amount_min: ruleEnabled ? Number(editForm.amount_min) : null,
        rule_amount_max: ruleEnabled ? Number(editForm.amount_max) : null,
        rule_day_anchor: null,
        rule_day_window: null,
        ...(ruleEnabled &&
          editForm.match_counterparty.trim() !== '' && {
            rule_match_counterparty: editForm.match_counterparty.trim(),
          }),
        ...(ruleEnabled &&
          editForm.match_description.trim() !== '' && {
            rule_match_description: editForm.match_description.trim(),
          }),
      });
      const res = await api.get(
        `/categories?household_id=${selectedHouseholdId}&member_id=${selectedMemberId}`,
      );
      setCategories(res.data ?? []);
      setEditingId(null);
    } catch (err) {
      setEditError('카테고리 수정에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <header className="mb-6">
        <h2 className="text-2xl font-bold text-slate-900">카테고리 관리</h2>
        <p className="mt-2 text-sm text-slate-500">
          구성원별 카테고리를 관리합니다. 상위 분류는 공용입니다.
        </p>
      </header>

      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="text-xs font-semibold text-slate-600">구성원 선택</span>
            <select
              value={selectedMemberId ? String(selectedMemberId) : ''}
              onChange={(e) => setSelectedMemberId(Number(e.target.value))}
              className="mt-2 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
            >
              {members.map((member) => {
                const name =
                  member.full_name && member.full_name.trim()
                    ? member.full_name
                    : member.display_name;
                return (
                  <option key={member.id} value={String(member.id)}>
                    {name}
                  </option>
                );
              })}
            </select>
          </label>
        </div>
        <form onSubmit={onSubmit} className="mt-6 rounded-2xl border border-slate-200 p-4">
          <h3 className="text-sm font-semibold text-slate-700">카테고리 추가</h3>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="text-xs font-semibold text-slate-600">상위 분류</span>
              <select
                value={form.parent_id}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    parent_id: e.target.value,
                  }))
                }
                className="mt-2 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
              >
                <option value="">선택 안 함</option>
                {creatableParents.map((item) => (
                  <option key={item.id} value={String(item.id)}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-semibold text-slate-600">카테고리명</span>
              <input
                value={form.sub_type}
                onChange={(e) => setForm((prev) => ({ ...prev, sub_type: e.target.value }))}
                className="mt-2 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
                placeholder="예: 식비"
              />
            </label>
            <label className="block">
              <span className="text-xs font-semibold text-slate-600">유형</span>
              <select
                value={form.category_type}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    category_type: e.target.value,
                  }))
                }
                className="mt-2 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
              >
                <option value="">선택</option>
                {getTypeOptions(form.parent_id).map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
            </label>
            <div className="sm:col-span-2">
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 shadow-sm">
                  <input
                    type="checkbox"
                    checked={form.is_fixed}
                    onChange={(e) => setForm((prev) => ({ ...prev, is_fixed: e.target.checked }))}
                  />
                  고정비
                </label>
                <label className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 shadow-sm">
                  <input
                    type="checkbox"
                    checked={form.is_bulk}
                    onChange={(e) => setForm((prev) => ({ ...prev, is_bulk: e.target.checked }))}
                  />
                  일괄등록
                </label>
              </div>
            </div>
          </div>
          {(form.is_fixed || form.is_bulk) && (
            <div className="mt-4 rounded-2xl border border-amber-200/70 bg-amber-50/60 p-4">
              <div className="text-xs font-semibold text-amber-800">
                자동 매칭 조건 (모든 통장 기준)
              </div>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <label className="block">
                  <span className="text-xs font-semibold text-slate-600">금액 최소</span>
                  <input
                    value={form.amount_min}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        amount_min: sanitizeAmount(e.target.value),
                      }))
                    }
                    inputMode="numeric"
                    className="mt-2 block w-full rounded-xl border border-amber-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-amber-400 focus:outline-none focus:ring-4 focus:ring-amber-100"
                    placeholder="예: 100000"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-semibold text-slate-600">금액 최대</span>
                  <input
                    value={form.amount_max}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        amount_max: sanitizeAmount(e.target.value),
                      }))
                    }
                    inputMode="numeric"
                    className="mt-2 block w-full rounded-xl border border-amber-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-amber-400 focus:outline-none focus:ring-4 focus:ring-amber-100"
                    placeholder="예: 105000"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-semibold text-slate-600">보낸/받는분 포함</span>
                  <input
                    value={form.match_counterparty}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        match_counterparty: e.target.value,
                      }))
                    }
                    className="mt-2 block w-full rounded-xl border border-amber-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-amber-400 focus:outline-none focus:ring-4 focus:ring-amber-100"
                    placeholder="예: 보험사명,카드사명"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-semibold text-slate-600">적요 포함</span>
                  <input
                    value={form.match_description}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        match_description: e.target.value,
                      }))
                    }
                    className="mt-2 block w-full rounded-xl border border-amber-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-amber-400 focus:outline-none focus:ring-4 focus:ring-amber-100"
                    placeholder="예: 보험료"
                  />
                </label>
              </div>
            </div>
          )}
          <div className="mt-4 flex items-center gap-2">
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
            >
              {saving ? '저장 중...' : '카테고리 저장'}
            </button>
            {error && <div className="text-xs text-red-600">{error}</div>}
          </div>
        </form>

        {loading && <div className="mt-4 text-sm text-slate-500">불러오는 중...</div>}

        <div className="mt-6 grid gap-4 md:grid-cols-3">
          {CORE_PARENTS.map((parentName) => {
            const parent = parentCategories.find((item) => item.name === parentName);
            const parentIds = parentIdsByName.get(parentName) ?? [];
            const children = parentIds
              .flatMap((parentId) => groupedByParent.get(parentId) ?? [])
              .filter((item, index, arr) => arr.findIndex((next) => next.id === item.id) === index);
            return (
              <div key={parentName} className="rounded-2xl border border-slate-200 p-4">
                <div className="text-sm font-semibold text-slate-800">
                  {parentName}
                  {parent?.household_id === null && (
                    <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] text-slate-500">
                      공용
                    </span>
                  )}
                </div>
                <div className="mt-3 space-y-2 text-sm text-slate-700">
                  {children.length === 0 && (
                    <div className="text-xs text-slate-400">등록된 카테고리가 없습니다.</div>
                  )}
                  {children.map((item) => (
                    <div key={item.id} className="rounded-lg border border-slate-100 p-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-medium text-slate-800">
                          {item.sub_type || item.name}
                          {item.is_fixed ? (
                            <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] text-amber-700">
                              고정비
                            </span>
                          ) : null}
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => startEdit(item)}
                            className="rounded-md border border-slate-200 px-2 py-1 text-xs text-slate-600"
                          >
                            수정
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteCategory(item)}
                            className="rounded-md border border-rose-200 px-2 py-1 text-xs text-rose-600 hover:bg-rose-50"
                          >
                            삭제
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {editingId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 px-4">
          <div className="w-full max-w-2xl rounded-3xl border border-slate-200 bg-white p-0 shadow-2xl">
            <div className="flex items-start justify-between border-b border-slate-100 px-6 py-5">
              <div>
                <h3 className="text-lg font-semibold text-slate-900">카테고리 수정</h3>
                <p className="mt-1 text-sm text-slate-500">필수 항목을 수정하세요.</p>
              </div>
              <button
                type="button"
                onClick={cancelEdit}
                className="rounded-full border border-slate-200 px-2.5 py-1.5 text-xs text-slate-500 hover:bg-slate-50"
              >
                닫기
              </button>
            </div>
            <div className="px-6 py-5">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="text-xs font-semibold text-slate-600">상위 분류</span>
                  <select
                    value={editForm.parent_id}
                    onChange={(e) =>
                      setEditForm((prev) => ({
                        ...prev,
                        parent_id: e.target.value,
                      }))
                    }
                    className="mt-2 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
                  >
                    <option value="">상위 분류 선택</option>
                    {creatableParents.map((parentItem) => (
                      <option key={parentItem.id} value={String(parentItem.id)}>
                        {parentItem.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="text-xs font-semibold text-slate-600">카테고리명</span>
                  <input
                    value={editForm.sub_type}
                    onChange={(e) =>
                      setEditForm((prev) => ({
                        ...prev,
                        sub_type: e.target.value,
                      }))
                    }
                    className="mt-2 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
                    placeholder="카테고리명"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-semibold text-slate-600">유형</span>
                  <select
                    value={editForm.category_type}
                    onChange={(e) =>
                      setEditForm((prev) => ({
                        ...prev,
                        category_type: e.target.value,
                      }))
                    }
                    className="mt-2 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
                  >
                    <option value="">선택</option>
                    {getTypeOptions(editForm.parent_id).map((type) => (
                      <option key={type} value={type}>
                        {type}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="sm:col-span-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 shadow-sm">
                      <input
                        type="checkbox"
                        checked={editForm.is_fixed}
                        onChange={(e) =>
                          setEditForm((prev) => ({
                            ...prev,
                            is_fixed: e.target.checked,
                          }))
                        }
                      />
                      고정비
                    </label>
                    <label className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 shadow-sm">
                      <input
                        type="checkbox"
                        checked={editForm.is_bulk}
                        onChange={(e) =>
                          setEditForm((prev) => ({
                            ...prev,
                            is_bulk: e.target.checked,
                          }))
                        }
                      />
                      일괄등록
                    </label>
                  </div>
                </div>
              </div>
              {(editForm.is_fixed || editForm.is_bulk) && (
                <div className="mt-4 rounded-2xl border border-amber-200/70 bg-amber-50/60 p-4">
                  <div className="text-xs font-semibold text-amber-800">
                    자동 매칭 조건 (모든 통장 기준)
                  </div>
                  <div className="mt-3 grid gap-3 md:grid-cols-2">
                    <label className="block">
                      <span className="text-xs font-semibold text-slate-600">금액 최소</span>
                      <input
                        value={editForm.amount_min}
                        onChange={(e) =>
                          setEditForm((prev) => ({
                            ...prev,
                            amount_min: sanitizeAmount(e.target.value),
                          }))
                        }
                        inputMode="numeric"
                        className="mt-2 block w-full rounded-xl border border-amber-200 bg-white px-3 py-2 text-sm text-slate-700"
                        placeholder="금액 최소"
                      />
                    </label>
                    <label className="block">
                      <span className="text-xs font-semibold text-slate-600">금액 최대</span>
                      <input
                        value={editForm.amount_max}
                        onChange={(e) =>
                          setEditForm((prev) => ({
                            ...prev,
                            amount_max: sanitizeAmount(e.target.value),
                          }))
                        }
                        inputMode="numeric"
                        className="mt-2 block w-full rounded-xl border border-amber-200 bg-white px-3 py-2 text-sm text-slate-700"
                        placeholder="금액 최대"
                      />
                    </label>
                    <label className="block">
                      <span className="text-xs font-semibold text-slate-600">보낸/받는분 포함</span>
                      <input
                        value={editForm.match_counterparty}
                        onChange={(e) =>
                          setEditForm((prev) => ({
                            ...prev,
                            match_counterparty: e.target.value,
                          }))
                        }
                        className="mt-2 block w-full rounded-xl border border-amber-200 bg-white px-3 py-2 text-sm text-slate-700"
                        placeholder="예: 보험사명,카드사명"
                      />
                    </label>
                    <label className="block">
                      <span className="text-xs font-semibold text-slate-600">적요 포함</span>
                      <input
                        value={editForm.match_description}
                        onChange={(e) =>
                          setEditForm((prev) => ({
                            ...prev,
                            match_description: e.target.value,
                          }))
                        }
                        className="mt-2 block w-full rounded-xl border border-amber-200 bg-white px-3 py-2 text-sm text-slate-700"
                        placeholder="예: 보험료"
                      />
                    </label>
                  </div>
                </div>
              )}
              {editError && <div className="mt-3 text-sm text-red-600">{editError}</div>}
              <div className="mt-5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const item = categories.find((c) => c.id === editingId);
                    if (item) saveEdit(item);
                  }}
                  disabled={saving}
                  className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
                >
                  {saving ? '저장 중...' : '저장'}
                </button>
                <button
                  type="button"
                  onClick={cancelEdit}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm text-slate-600"
                >
                  취소
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
