import React, { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import api, { setAuthToken } from '../api';

type MemberDetail = {
  id: number;
  household_id: number;
  display_name: string;
  full_name?: string | null;
};

type AccountRow = {
  id: number;
  name: string;
  bank_name: string | null;
  account_number_last4: string | null;
  metadata: unknown;
  is_active: number;
};

type TransactionRow = {
  id: number;
  account_id: number;
  category_id?: number | null;
  occurred_at: string;
  amount: number;
  flow: 'in' | 'out';
  note: string | null;
  account_name?: string | null;
  category_name?: string | null;
  category_kind?: 'income' | 'expense' | 'saving' | string | null;
  counterparty?: string | null;
  description?: string | null;
  user_memo?: string | null;
};

type CategoryRow = {
  id: number;
  household_id: number | null;
  member_id: number | null;
  parent_id: number | null;
  name: string;
  kind: 'income' | 'expense' | 'saving';
  sub_type: string | null;
  category_type?: string | null;
  is_active: number;
};

export default function AssetsMember() {
  const { id } = useParams();
  const [member, setMember] = useState<MemberDetail | null>(null);
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [transactions, setTransactions] = useState<TransactionRow[]>([]);
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [selectedCategoryType, setSelectedCategoryType] = useState('');
  const [selectedTxIds, setSelectedTxIds] = useState<number[]>([]);
  const [bulkUpdating, setBulkUpdating] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncInfo, setSyncInfo] = useState<string | null>(null);
  const [memoDrafts, setMemoDrafts] = useState<Record<number, string>>({});
  const [memoSavingId, setMemoSavingId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [detailTx, setDetailTx] = useState<TransactionRow | null>(null);
  const [accountFilter, setAccountFilter] = useState('all');
  const [parentFilter, setParentFilter] = useState('all');
  const [childFilter, setChildFilter] = useState('all');
  const [uiAccountFilter, setUiAccountFilter] = useState('all');
  const [datePreset, setDatePreset] = useState<
    'm1' | 'm3' | 'm5' | 'last30' | 'custom'
  >('last30');
  const [uiDatePreset, setUiDatePreset] = useState<
    'm1' | 'm3' | 'm5' | 'last30' | 'custom'
  >('last30');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [uiStartDate, setUiStartDate] = useState('');
  const [uiEndDate, setUiEndDate] = useState('');
  const [bulkParentId, setBulkParentId] = useState('all');
  const [loading, setLoading] = useState(false);
  const [selectedCategoryId, setSelectedCategoryId] = useState('');
  const [detailFilter, setDetailFilter] = useState('all');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const token = localStorage.getItem('gagyebu_token');
    setAuthToken(token);
  }, []);

  useEffect(() => {
    if (!id) {
      setError('구성원 정보를 확인할 수 없습니다.');
      return;
    }

    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const [memberRes, accountsRes, txRes] = await Promise.allSettled([
          api.get(`/household-members/${id}`),
          api.get(`/household-members/${id}/accounts`),
          api.get('/transactions?limit=2000'),
        ]);

        if (memberRes.status === 'fulfilled') {
          setMember(memberRes.value.data ?? null);
        } else {
          setMember(null);
        }

        if (accountsRes.status === 'fulfilled') {
          setAccounts(accountsRes.value.data ?? []);
        } else {
          setAccounts([]);
        }

        if (txRes.status === 'fulfilled') {
          setTransactions(txRes.value.data ?? []);
        } else {
          setTransactions([]);
        }

        if (memberRes.status === 'fulfilled') {
          const householdId = memberRes.value.data?.household_id;
          const memberId = memberRes.value.data?.id;
          if (householdId && memberId) {
            const categoriesRes = await api.get(
              `/categories?household_id=${householdId}&member_id=${memberId}`,
            );
            setCategories(categoriesRes.data ?? []);
          } else {
            setCategories([]);
          }
        }
      } catch (err) {
        setError('자산 내역을 불러오지 못했습니다.');
      } finally {
        setLoading(false);
      }
    };

    load();
  }, [id]);

  const memberName = useMemo(() => {
    if (!member) return '';
    return member.full_name && member.full_name.trim() ? member.full_name : member.display_name;
  }, [member]);

  const accountMap = useMemo(() => {
    const map = new Map<number, AccountRow>();
    for (const account of accounts) {
      map.set(account.id, account);
    }
    return map;
  }, [accounts]);

  const parentCategoryMap = useMemo(() => {
    const map = new Map<number, CategoryRow>();
    for (const cat of categories) {
      if (!cat.parent_id) map.set(cat.id, cat);
    }
    return map;
  }, [categories]);

  const leafCategories = useMemo(
    () => categories.filter((cat) => !!cat.parent_id),
    [categories],
  );

  const formatParentName = (value: string) => {
    const normalized = value.toLowerCase();
    if (normalized === 'income') return '수입';
    if (normalized === 'expense') return '지출';
    if (normalized === 'saving') return '저축';
    if (normalized === 'transfer') return '이동';
    return value;
  };

  const formatCategoryLabel = (category: CategoryRow) =>
    String(category.sub_type || '-');

  const getKindTone = (value: string | null | undefined) => {
    if (!value) return 'text-slate-700';
    const normalized = String(value).toLowerCase();
    if (normalized === 'income' || normalized === '수입') return 'text-emerald-600';
    if (normalized === 'expense' || normalized === '지출') return 'text-rose-600';
    if (normalized === 'saving' || normalized === '저축') return 'text-amber-600';
    if (normalized === 'transfer' || normalized === '이동') return 'text-sky-600';
    return 'text-slate-700';
  };

  const parentOptions = useMemo(() => {
    const core = ['수입', '지출', '저축', '이동'];
    return categories
      .filter((cat) => !cat.parent_id)
      .filter((cat) => core.includes(cat.name))
      .sort((a, b) => core.indexOf(a.name) - core.indexOf(b.name));
  }, [categories]);

  const parentKindById = useMemo(() => {
    const map = new Map<string, string>();
    for (const parent of parentOptions) {
      map.set(String(parent.id), parent.kind);
    }
    return map;
  }, [parentOptions]);

  const childOptions = useMemo(() => {
    if (bulkParentId === 'all') return [];
    const map = new Map<string, CategoryRow>();
    for (const cat of leafCategories) {
      if (String(cat.parent_id) !== bulkParentId) continue;
      if (!cat.category_type) continue;
      if (!map.has(cat.category_type)) {
        map.set(cat.category_type, cat);
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      String(a.category_type).localeCompare(String(b.category_type)),
    );
  }, [leafCategories, bulkParentId]);

  const detailOptions = useMemo(() => {
    if (bulkParentId === 'all') return [];
    if (!selectedCategoryType || selectedCategoryType.startsWith('__')) return [];
    return leafCategories
      .filter(
        (cat) =>
          String(cat.parent_id) === bulkParentId &&
          String(cat.category_type) === selectedCategoryType,
      )
      .sort((a, b) => formatCategoryLabel(a).localeCompare(formatCategoryLabel(b)));
  }, [leafCategories, bulkParentId, selectedCategoryType]);

  const childFilterOptions = useMemo(() => {
    const options = childOptions.map((cat) => ({
      value: String(cat.category_type),
      label: String(cat.category_type),
    }));
    const selectedParent = parentOptions.find((item) => String(item.id) === bulkParentId);
    if (selectedParent?.name === '수입') {
      options.unshift({ value: '__uncat_income', label: '미분류-수입' });
    }
    if (selectedParent?.name === '지출') {
      options.unshift({ value: '__uncat_expense', label: '미분류-지출' });
    }
    return options;
  }, [childOptions, parentOptions, bulkParentId]);

  useEffect(() => {
    setSelectedCategoryType('');
    setSelectedCategoryId('');
  }, [bulkParentId]);

  useEffect(() => {
    setSelectedCategoryId('');
  }, [selectedCategoryType]);

  const parseOccurredDate = (value: string) => {
    const normalized = value.replace(' ', 'T');
    const parsed = new Date(normalized);
    if (!Number.isNaN(parsed.getTime())) return parsed;
    return null;
  };

  const formatDateTime = (value: string) => {
    const parsed = parseOccurredDate(value);
    if (!parsed) return value;
    const yyyy = String(parsed.getFullYear()).padStart(4, '0');
    const mm = String(parsed.getMonth() + 1).padStart(2, '0');
    const dd = String(parsed.getDate()).padStart(2, '0');
    const hh = String(parsed.getHours()).padStart(2, '0');
    const min = String(parsed.getMinutes()).padStart(2, '0');
    const ss = String(parsed.getSeconds()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd} ${hh}:${min}:${ss}`;
  };

  const formatDateOnly = (value: string) => {
    const parsed = parseOccurredDate(value);
    if (!parsed) return value;
    const yyyy = String(parsed.getFullYear()).padStart(4, '0');
    const mm = String(parsed.getMonth() + 1).padStart(2, '0');
    const dd = String(parsed.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  };

  const parseNote = (value: string | null) => {
    const raw = String(value ?? '').trim();
    if (!raw) return { counterparty: '', description: '' };
    const counterpartyMatch = raw.match(/보낸분\/받는분\s*[:：]\s*([^|]+)(?:\s*\|\s*|$)/);
    const memoMatch = raw.match(/적요\s*[:：]\s*(.+)$/);
    return {
      counterparty: counterpartyMatch ? counterpartyMatch[1].trim() : '',
      description: memoMatch ? memoMatch[1].trim() : raw,
    };
  };

  const resolveDateRange = () => {
    if (datePreset === 'custom') {
      const start = startDate ? new Date(`${startDate}T00:00:00`) : null;
      const end = endDate ? new Date(`${endDate}T23:59:59`) : null;
      return { start, end };
    }
    if (datePreset === 'last30') {
      const end = new Date();
      const start = new Date(end);
      start.setDate(start.getDate() - 30);
      return { start, end };
    }
    const now = new Date();
    const months =
      datePreset === 'm1' ? 1 : datePreset === 'm3' ? 3 : datePreset === 'm5' ? 5 : 1;
    const start = new Date(now.getFullYear(), now.getMonth() - (months - 1), 1);
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);
    return { start, end };
  };

  const visibleTransactions = useMemo(() => {
    const accountIds = new Set(accounts.map((account) => account.id));
    const { start, end } = resolveDateRange();
    const filtered = transactions.filter((tx) => {
      if (!accountIds.has(tx.account_id)) return false;
      if (accountFilter !== 'all' && String(tx.account_id) !== accountFilter) return false;
      if (parentFilter !== 'all') {
        const category = tx.category_id ? categories.find((cat) => cat.id === tx.category_id) : null;
        const selectedKind = parentKindById.get(parentFilter);
        const selectedParent = parentOptions.find((item) => String(item.id) === parentFilter);
        const isTransfer = (category?.name || tx.category_name || '') === '이동';
        if (selectedParent?.name === '이동') {
          if (!isTransfer) return false;
        }
        const parentMatch =
          category &&
          (String(category.parent_id || '') === parentFilter || String(category.id) === parentFilter);
        const kindMatch =
          !!selectedKind &&
          !!tx.category_kind &&
          selectedParent?.name !== '이동' &&
          String(tx.category_kind).toLowerCase() === String(selectedKind).toLowerCase() &&
          !(String(selectedKind).toLowerCase() === 'saving' && isTransfer);
        if (!parentMatch && !kindMatch) return false;
      }
      if (childFilter !== 'all') {
        const category = tx.category_id ? categories.find((cat) => cat.id === tx.category_id) : null;
        const categoryLabel = String(category?.sub_type || category?.name || tx.category_name || '');
        if (childFilter === '__uncat_income') {
          if (categoryLabel !== '미분류-수입') return false;
          return true;
        }
        if (childFilter === '__uncat_expense') {
          if (categoryLabel !== '미분류-지출') return false;
          return true;
        }
        if (!category || category.category_type !== childFilter) return false;
      }
      if (detailFilter !== 'all') {
        const category = tx.category_id ? categories.find((cat) => cat.id === tx.category_id) : null;
        if (!category || String(category.id) !== detailFilter) return false;
      }
      const occurred = parseOccurredDate(tx.occurred_at);
      if (!occurred) return false;
      if (start && occurred < start) return false;
      if (end && occurred > end) return false;
      return true;
    });
    return filtered.sort((a, b) => (a.occurred_at < b.occurred_at ? 1 : -1));
  }, [
    accounts,
    transactions,
    accountFilter,
    parentFilter,
    childFilter,
    parentKindById,
    parentOptions,
    datePreset,
    startDate,
    endDate,
    detailFilter,
  ]);

  const toggleTxSelection = (txId: number) => {
    setSelectedTxIds((prev) =>
      prev.includes(txId) ? prev.filter((id) => id !== txId) : [...prev, txId],
    );
  };

  const toggleAllVisible = (checked: boolean) => {
    if (!checked) {
      setSelectedTxIds([]);
      return;
    }
    setSelectedTxIds(visibleTransactions.map((tx) => tx.id));
  };

  const applyBulkCategory = async () => {
    if (selectedTxIds.length === 0) return;
    const selectedParent = parentOptions.find((item) => String(item.id) === bulkParentId);
    const isTransferParent = selectedParent?.name === '이동';
    let targetCategoryId: number | null = null;
    if (isTransferParent) {
      targetCategoryId = Number(selectedParent!.id);
    } else {
      if (!selectedCategoryType || selectedCategoryType.startsWith('__')) return;
      const targetCategory = selectedCategoryId
        ? detailOptions.find((cat) => String(cat.id) === selectedCategoryId)
        : childOptions.find((cat) => cat.category_type === selectedCategoryType);
      if (!targetCategory) return;
      targetCategoryId = Number(targetCategory.id);
    }
    setBulkUpdating(true);
    setError(null);
    try {
      await api.post('/transactions/bulk-category', {
        transaction_ids: selectedTxIds,
        category_id: targetCategoryId,
      });
      const txRes = await api.get('/transactions?limit=2000');
      setTransactions(txRes.data ?? []);
      setSelectedTxIds([]);
    } catch (err) {
      setError('카테고리 일괄 변경에 실패했습니다.');
    } finally {
      setBulkUpdating(false);
    }
  };

  const syncCategories = async () => {
    if (!member?.id) return;
    setSyncing(true);
    setError(null);
    setSyncInfo(null);
    try {
      const payload: { member_id: number; account_id?: number } = { member_id: member.id };
      if (uiAccountFilter !== 'all') {
        payload.account_id = Number(uiAccountFilter);
      }
      const res = await api.post('/transactions/sync-categories', payload);
      const data = res.data ?? {};
      const txRes = await api.get('/transactions?limit=2000');
      setTransactions(txRes.data ?? []);
      setSyncInfo(
        `동기화 완료: 변경 ${data.updated ?? 0}건 (이동 ${data.transfer_count ?? 0}건, 규칙 ${data.matched_count ?? 0}건)`,
      );
    } catch {
      setError('카테고리 동기화에 실패했습니다.');
    } finally {
      setSyncing(false);
    }
  };

  const saveMemo = async (tx: TransactionRow) => {
    setMemoSavingId(tx.id);
    setError(null);
    try {
      const nextValue = (memoDrafts[tx.id] ?? '').trim();
      await api.patch(`/transactions/${tx.id}`, { user_memo: nextValue || null });
      setTransactions((prev) =>
        prev.map((row) =>
          row.id === tx.id ? { ...row, user_memo: nextValue || null } : row,
        ),
      );
    } catch (err) {
      setError('사용자 메모 수정에 실패했습니다.');
    } finally {
      setMemoSavingId(null);
    }
  };

  const deleteTx = async (tx: TransactionRow) => {
    if (!window.confirm('해당 거래내역을 삭제할까요?')) return;
    setDeletingId(tx.id);
    setError(null);
    try {
      await api.delete(`/transactions/${tx.id}`);
      setTransactions((prev) => prev.filter((row) => row.id !== tx.id));
      setSelectedTxIds((prev) => prev.filter((id) => id !== tx.id));
      if (detailTx?.id === tx.id) setDetailTx(null);
    } catch (err) {
      setError('거래내역 삭제에 실패했습니다.');
    } finally {
      setDeletingId(null);
    }
  };

  const totals = useMemo(() => {
    return visibleTransactions.reduce(
      (acc, tx) => {
        const isTransfer = (tx.category_name || '') === '이동';
        if (isTransfer) return acc;
        if (tx.flow === 'in') acc.income += Number(tx.amount || 0);
        if (tx.flow === 'out') acc.expense += Number(tx.amount || 0);
        return acc;
      },
      { income: 0, expense: 0 },
    );
  }, [visibleTransactions]);

  return (
    <div>
      <header className="mb-6">
        <h2 className="text-2xl font-bold text-slate-900">자산리포트</h2>
        <p className="mt-2 text-sm text-slate-500">
          구성원별 거래내역을 확인할 수 있습니다.
        </p>
      </header>

      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        {loading && <div className="text-sm text-slate-500">불러오는 중...</div>}
        {error && <div className="text-sm text-red-600">{error}</div>}

        {!loading && !error && (
          <>
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
              <div className="mt-1 text-lg font-semibold text-slate-900">
                {memberName || `구성원 #${id}`}
              </div>
              <div className="mt-2 text-xs text-slate-500">
                계좌 {accounts.length}개 · 거래 {visibleTransactions.length}건
              </div>
            </div>

            <div className="mt-6">
              <h3 className="text-sm font-semibold text-slate-700">거래내역</h3>
              <div className="mt-3 grid gap-3 lg:grid-cols-2">
                <label className="block">
                  <span className="text-xs font-semibold text-slate-600">기간</span>
                  <select
                    value={uiDatePreset}
                    onChange={(e) =>
                      setUiDatePreset(
                        e.target.value as 'm1' | 'm3' | 'm5' | 'last30' | 'custom',
                      )
                    }
                    className="mt-2 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
                  >
                    <option value="m1">1개월(이번 달)</option>
                    <option value="last30">1개월(최근 30일)</option>
                    <option value="m3">3개월</option>
                    <option value="m5">5개월</option>
                    <option value="custom">직접 선택</option>
                  </select>
                </label>
                <label className="block">
                  <span className="text-xs font-semibold text-slate-600">계좌</span>
                  <select
                    value={uiAccountFilter}
                    onChange={(e) => setUiAccountFilter(e.target.value)}
                    className="mt-2 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
                  >
                    <option value="all">전체</option>
                    {accounts.map((account) => (
                      <option key={account.id} value={String(account.id)}>
                        {account.bank_name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="mt-3 grid gap-3 lg:grid-cols-2">
                <label className="block">
                  <span className="text-xs font-semibold text-slate-600">시작일</span>
                  <input
                    type="date"
                    value={uiStartDate}
                    onChange={(e) => setUiStartDate(e.target.value)}
                    disabled={uiDatePreset !== 'custom'}
                    className="mt-2 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 disabled:bg-slate-100"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-semibold text-slate-600">종료일</span>
                  <input
                    type="date"
                    value={uiEndDate}
                    onChange={(e) => setUiEndDate(e.target.value)}
                    disabled={uiDatePreset !== 'custom'}
                    className="mt-2 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 disabled:bg-slate-100"
                  />
                </label>
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-emerald-100 bg-emerald-50/60 p-4">
                  <div className="text-xs font-semibold text-emerald-700">입금</div>
                  <div className="mt-1 text-2xl font-bold text-emerald-800">
                    {Math.trunc(totals.income).toLocaleString()}
                  </div>
                </div>
                <div className="rounded-xl border border-rose-100 bg-rose-50/60 p-4">
                  <div className="text-xs font-semibold text-rose-700">출금</div>
                  <div className="mt-1 text-2xl font-bold text-rose-800">
                    {Math.trunc(totals.expense).toLocaleString()}
                  </div>
                </div>
              </div>
              <div className="mt-4 rounded-xl border border-slate-200">
                <div className="border-b border-slate-100 bg-slate-50 px-4 py-3 text-xs text-slate-600">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-700">
                      선택 {selectedTxIds.length}건
                    </span>
                    <select
                      value={bulkParentId}
                      onChange={(e) => setBulkParentId(e.target.value)}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700"
                    >
                      <option value="all">구분 선택</option>
                      {parentOptions.map((parent) => (
                        <option key={parent.id} value={String(parent.id)}>
                          {parent.name}
                        </option>
                      ))}
                    </select>
                    <select
                        value={selectedCategoryType}
                        onChange={(e) => setSelectedCategoryType(e.target.value)}
                        disabled={bulkParentId === 'all'}
                        className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 disabled:bg-slate-100"
                      >
                        <option value="">카테고리 선택</option>
                        {childFilterOptions.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    <select
                      value={selectedCategoryId}
                      onChange={(e) => setSelectedCategoryId(e.target.value)}
                      disabled={
                        bulkParentId === 'all' ||
                        !selectedCategoryType ||
                        selectedCategoryType.startsWith('__')
                      }
                      className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 disabled:bg-slate-100"
                    >
                      <option value="">상세카테고리 선택</option>
                      {detailOptions.map((option) => (
                        <option key={option.id} value={String(option.id)}>
                          {formatCategoryLabel(option)}
                        </option>
                      ))}
                    </select>
                  <button
                      type="button"
                      onClick={applyBulkCategory}
                      disabled={
                        selectedTxIds.length === 0 ||
                        bulkUpdating ||
                        (bulkParentId === 'all') ||
                        (
                          parentOptions.find((item) => String(item.id) === bulkParentId)?.name !== '이동' &&
                          (!selectedCategoryType || selectedCategoryType.startsWith('__') || !selectedCategoryId)
                        )
                      }
                      className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white disabled:opacity-60"
                    >
                      {bulkUpdating ? '변경 중...' : '일괄 변경'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAccountFilter(uiAccountFilter);
                        setDatePreset(uiDatePreset);
                        setStartDate(uiStartDate);
                        setEndDate(uiEndDate);
                        setParentFilter(bulkParentId);
                        setChildFilter(selectedCategoryType || 'all');
                        setDetailFilter(selectedCategoryId || 'all');
                      }}
                      className="ml-auto rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
                    >
                      검색
                    </button>
                    <button
                      type="button"
                      onClick={syncCategories}
                      disabled={syncing}
                      className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-700 disabled:opacity-60"
                    >
                      {syncing ? '동기화 중...' : '카테고리 동기화'}
                    </button>
                  </div>
                </div>
                {syncInfo && (
                  <div className="border-b border-slate-100 bg-sky-50 px-4 py-2 text-xs text-sky-700">
                    {syncInfo}
                  </div>
                )}
                <table className="w-full table-fixed text-sm">
                  <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-400">
                    <tr>
                      <th className="px-2 py-2 w-8">
                        <input
                          type="checkbox"
                          checked={
                            visibleTransactions.length > 0 &&
                            selectedTxIds.length === visibleTransactions.length
                          }
                          onChange={(e) => toggleAllVisible(e.target.checked)}
                        />
                      </th>
                      <th className="px-2 py-2 w-24">거래일시</th>
                      <th className="px-3 py-2 w-24">계좌</th>
                      <th className="px-3 py-2 w-20">금액</th>
                      <th className="px-3 py-2 w-20">구분</th>
                      <th className="px-3 py-2 w-28">카테고리</th>
                      <th className="px-3 py-2 w-28">상세카테고리</th>
                      <th className="px-3 py-2 w-24">보낸/받는분</th>
                      <th className="px-3 py-2 w-56">적요</th>
                      <th className="px-3 py-2 w-48">사용자 메모</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleTransactions.length === 0 && (
                      <tr className="border-t border-slate-100">
                        <td colSpan={10} className="px-4 py-6 text-center text-sm text-slate-500">
                          거래내역이 없습니다.
                        </td>
                      </tr>
                    )}
                    {visibleTransactions.slice(0, 200).map((tx) => {
                      const account = accountMap.get(tx.account_id);
                      const rawAmount = Number(tx.amount || 0);
                      const amount = tx.flow === 'out' ? -rawAmount : rawAmount;
                      const note = parseNote(tx.note);
                      const counterparty = tx.counterparty ?? note.counterparty;
                      const description = tx.description ?? note.description;
                      const userMemo = tx.user_memo ?? '';
                      const category = tx.category_id
                        ? categories.find((cat) => cat.id === tx.category_id)
                        : null;
                      const parentCategory =
                        category && category.parent_id
                          ? parentCategoryMap.get(category.parent_id) ?? null
                          : null;
                      const parentLabel = parentCategory
                        ? formatParentName(parentCategory.name)
                        : tx.category_name === '이동'
                        ? '이동'
                        : tx.category_kind
                        ? formatParentName(String(tx.category_kind))
                        : '-';
                      const toneClass = getKindTone(
                        parentCategory?.name ||
                          (tx.category_name === '이동'
                            ? '이동'
                            : tx.category_kind
                            ? String(tx.category_kind)
                            : ''),
                      );
                      const categoryLabel =
                        category && category.parent_id ? category.category_type || '-' : '-';
                      const detailLabel =
                        category && category.parent_id
                          ? category.sub_type || '-'
                          : '-';
                      return (
                        <tr
                          key={tx.id}
                          className="border-t border-slate-100 hover:bg-slate-50/60"
                          onDoubleClick={() => setDetailTx(tx)}
                        >
                          <td className="px-2 py-2 text-slate-700">
                            <input
                              type="checkbox"
                              checked={selectedTxIds.includes(tx.id)}
                              onChange={() => toggleTxSelection(tx.id)}
                            />
                          </td>
                          <td className="px-2 py-2 text-slate-700 whitespace-nowrap">
                            {formatDateOnly(tx.occurred_at)}
                          </td>
                          <td className="px-3 py-2 text-slate-700 whitespace-nowrap">
                            {account?.bank_name || '-'}
                          </td>
                          <td className="px-3 py-2 text-slate-700 text-right whitespace-nowrap">
                            {Math.trunc(amount).toLocaleString()}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <span
                              className={`rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold ${toneClass}`}
                            >
                              {parentLabel}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-slate-700 whitespace-nowrap">
                            {categoryLabel}
                          </td>
                          <td className="px-3 py-2 text-slate-700 whitespace-nowrap">
                            {detailLabel}
                          </td>
                          <td className="px-3 py-2 text-slate-700">
                            <div className="max-w-[120px] truncate" title={counterparty || '-'}>
                              {(counterparty || '-').length > 6
                                ? `${(counterparty || '-').slice(0, 6)}...`
                                : counterparty || '-'}
                            </div>
                          </td>
                          <td
                            className="px-3 py-2 text-slate-700"
                            onDoubleClick={() => setDetailTx(tx)}
                          >
                            <div className="max-w-[240px] truncate" title={description || '-'}>
                              {(description || '-').length > 10
                                ? `${(description || '-').slice(0, 10)}...`
                                : description || '-'}
                            </div>
                          </td>
                          <td className="px-3 py-2 text-slate-700">
                            <div className="flex items-center gap-2">
                              <input
                                value={memoDrafts[tx.id] ?? userMemo}
                                onChange={(e) =>
                                  setMemoDrafts((prev) => ({
                                    ...prev,
                                    [tx.id]: e.target.value,
                                  }))
                                }
                                className="w-full max-w-[200px] rounded-md border border-slate-200 px-2 py-1 text-xs"
                                placeholder="메모 입력"
                              />
                              <button
                                type="button"
                                onClick={() => saveMemo(tx)}
                                disabled={memoSavingId === tx.id}
                                className="shrink-0 rounded-md bg-slate-900 px-3 py-1 text-xs text-white disabled:opacity-60"
                              >
                                {memoSavingId === tx.id ? '저장 중...' : '저장'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {visibleTransactions.length > 200 && (
                <div className="mt-2 text-xs text-slate-500">
                  거래내역은 최대 200건까지 표시됩니다.
                </div>
              )}
              {visibleTransactions.length > 0 && (
                <div className="mt-3 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      if (selectedTxIds.length === 0) return;
                      if (!window.confirm('선택한 거래내역을 삭제할까요?')) return;
                      setError(null);
                      setDeletingId(-1);
                      Promise.all(selectedTxIds.map((selectedId) => api.delete(`/transactions/${selectedId}`)))
                        .then(() => {
                          setTransactions((prev) =>
                            prev.filter((row) => !selectedTxIds.includes(row.id)),
                          );
                          setSelectedTxIds([]);
                        })
                        .catch(() => {
                          setError('거래내역 삭제에 실패했습니다.');
                        })
                        .finally(() => {
                          setDeletingId(null);
                        });
                    }}
                    disabled={selectedTxIds.length === 0 || deletingId === -1}
                    className="rounded-lg border border-rose-200 px-4 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-60"
                  >
                    {deletingId === -1 ? '삭제 중...' : '일괄 삭제'}
                  </button>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {detailTx && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 px-4">
          <div className="w-full max-w-lg rounded-3xl border border-slate-200 bg-white p-0 shadow-2xl">
            <div className="flex items-start justify-between border-b border-slate-100 px-6 py-5">
              <div>
                <h3 className="mt-1 text-xl font-semibold text-slate-900">거래 상세</h3>
                <p className="mt-1 text-sm text-slate-500">
                  선택한 거래의 상세 정보를 확인합니다.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailTx(null)}
                className="rounded-full border border-slate-200 px-2.5 py-1.5 text-xs text-slate-500 hover:bg-slate-50"
              >
                닫기
              </button>
            </div>
            <div className="px-6 py-5">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3">
                  <div className="text-[11px] font-semibold text-slate-500">거래일시</div>
                  <div className="mt-1 text-sm font-semibold text-slate-900">
                    {formatDateTime(detailTx.occurred_at)}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3">
                  <div className="text-[11px] font-semibold text-slate-500">계좌</div>
                  <div className="mt-1 text-sm font-semibold text-slate-900">
                    {accountMap.get(detailTx.account_id)?.bank_name || '-'}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3">
                  <div className="text-[11px] font-semibold text-slate-500">금액</div>
                  <div className="mt-1 text-sm font-semibold text-slate-900">
                    {Math.trunc(
                      detailTx.flow === 'out'
                        ? -Number(detailTx.amount || 0)
                        : Number(detailTx.amount || 0),
                    ).toLocaleString()}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3">
                  <div className="text-[11px] font-semibold text-slate-500">구분</div>
                  <div className="mt-1 inline-flex rounded-full bg-slate-900 px-2 py-0.5 text-xs font-semibold text-white">
                    {detailTx.category_name === '이동'
                      ? '이동'
                      : detailTx.category_kind
                      ? formatParentName(String(detailTx.category_kind))
                      : '-'}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3 sm:col-span-2">
                  <div className="text-[11px] font-semibold text-slate-500">카테고리</div>
                  <div className="mt-1 text-sm font-semibold text-slate-900">
                    {detailTx.category_id
                      ? (() => {
                          const cat = categories.find((c) => c.id === detailTx.category_id);
                          if (!cat || !cat.parent_id) return '-';
                          return cat.sub_type || '-';
                        })()
                      : '-'}
                  </div>
                </div>
              </div>

              <div className="mt-4 space-y-3">
                <div className="rounded-xl border border-slate-100 bg-white p-3">
                  <div className="text-[11px] font-semibold text-slate-500">보낸/받는분</div>
                  <div className="mt-1 text-sm text-slate-900">
                    {detailTx.counterparty || '-'}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-100 bg-white p-3">
                  <div className="text-[11px] font-semibold text-slate-500">적요</div>
                  <div className="mt-1 text-sm text-slate-900">
                    {detailTx.description || '-'}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-100 bg-white p-3">
                  <div className="text-[11px] font-semibold text-slate-500">사용자 메모</div>
                  <div className="mt-1 text-sm text-slate-900">
                    {detailTx.user_memo || '-'}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
