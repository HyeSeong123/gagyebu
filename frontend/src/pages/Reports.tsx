import React, { useEffect, useMemo, useRef, useState } from 'react';
import api, { setAuthToken } from '../api';

type TxRow = {
  id: number;
  occurred_at: string;
  amount: number;
  flow: 'in' | 'out';
  category_kind?: 'income' | 'expense' | 'saving' | string | null;
  category_name?: string | null;
  category_type?: string | null;
  member_id?: number | null;
  member_name?: string | null;
};

type KindKey = 'income' | 'expense' | 'saving' | 'transfer';

const parseOccurredDate = (value: string) => {
  const normalized = value.replace(' ', 'T');
  const parsed = new Date(normalized);
  if (!Number.isNaN(parsed.getTime())) return parsed;
  return null;
};

const formatNumber = (value: number) => Math.trunc(value).toLocaleString();
const formatCurrency = (value: number) => `${formatNumber(value)}원`;
const withAlpha = (hex: string, alpha: number) => {
  if (!hex.startsWith('#') || hex.length !== 7) return hex;
  const a = Math.max(0, Math.min(1, alpha));
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
};

const isTransferTx = (tx: TxRow) =>
  tx.category_name === '이동' || tx.category_type === '이동';

const getKindLabel = (value: KindKey) => {
  if (value === 'income') return '수입';
  if (value === 'expense') return '지출';
  if (value === 'saving') return '저축';
  return '이동';
};

const getKindFromTx = (tx: TxRow): KindKey => {
  if (isTransferTx(tx)) return 'transfer';
  const kind = String(tx.category_kind || '').toLowerCase();
  if (kind === 'income' || kind === 'expense' || kind === 'saving') {
    return kind as KindKey;
  }
  return tx.flow === 'in' ? 'income' : 'expense';
};

const buildRangeLabel = (start: Date | null, end: Date | null) => {
  if (!start || !end) return '기간 선택';
  const fmt = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate(),
    ).padStart(2, '0')}`;
  return `${fmt(start)} ~ ${fmt(end)}`;
};

export default function Reports() {
  const [transactions, setTransactions] = useState<TxRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [periodMode, setPeriodMode] = useState<'month' | 'year' | 'custom'>('month');
  const [selectedYear, setSelectedYear] = useState(() => new Date().getFullYear());
  const [selectedMonth, setSelectedMonth] = useState(() => new Date().getMonth());
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [selectedMemberId, setSelectedMemberId] = useState<string>('all');
  const [selectedKind, setSelectedKind] = useState<KindKey | 'all'>('all');
  const [selectedCategoryType, setSelectedCategoryType] = useState('all');
  const [selectedCategoryName, setSelectedCategoryName] = useState('all');

  useEffect(() => {
    const token = localStorage.getItem('gagyebu_token');
    setAuthToken(token);
    if (!token) return;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await api.get('/transactions?limit=5000');
        setTransactions(res.data ?? []);
      } catch (err) {
        setError('통계 데이터를 불러오지 못했습니다.');
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  const availableMembers = useMemo(() => {
    const map = new Map<number, string>();
    for (const tx of transactions) {
      if (tx.member_id && tx.member_name) {
        map.set(tx.member_id, tx.member_name);
      }
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [transactions]);

  const periodRange = useMemo(() => {
    if (periodMode === 'custom') {
      const start = startDate ? new Date(`${startDate}T00:00:00`) : null;
      const end = endDate ? new Date(`${endDate}T23:59:59`) : null;
      return { start, end };
    }
    if (periodMode === 'year') {
      const start = new Date(selectedYear, 0, 1);
      const end = new Date(selectedYear, 11, 31, 23, 59, 59);
      return { start, end };
    }
    const start = new Date(selectedYear, selectedMonth, 1);
    const end = new Date(selectedYear, selectedMonth + 1, 0, 23, 59, 59);
    return { start, end };
  }, [periodMode, selectedYear, selectedMonth, startDate, endDate]);

  const filtered = useMemo(() => {
    const { start, end } = periodRange;
    return transactions.filter((tx) => {
      const parsed = parseOccurredDate(tx.occurred_at);
      if (!parsed) return false;
      if (start && parsed < start) return false;
      if (end && parsed > end) return false;
      if (selectedMemberId !== 'all') {
        if (!tx.member_id || String(tx.member_id) !== selectedMemberId) return false;
      }
      const kind = getKindFromTx(tx);
      if (selectedKind !== 'all' && kind !== selectedKind) return false;
      const categoryType = isTransferTx(tx) ? '이동' : tx.category_type || '미분류';
      const detail = isTransferTx(tx) ? '이동' : tx.category_name || '미분류';
      if (selectedCategoryType !== 'all' && categoryType !== selectedCategoryType) return false;
      if (selectedCategoryName !== 'all' && detail !== selectedCategoryName) return false;
      return true;
    });
  }, [
    transactions,
    periodRange,
    selectedMemberId,
    selectedKind,
    selectedCategoryType,
    selectedCategoryName,
  ]);

  const filteredForKindChart = useMemo(() => {
    const { start, end } = periodRange;
    return transactions.filter((tx) => {
      const parsed = parseOccurredDate(tx.occurred_at);
      if (!parsed) return false;
      if (start && parsed < start) return false;
      if (end && parsed > end) return false;
      if (selectedMemberId !== 'all') {
        if (!tx.member_id || String(tx.member_id) !== selectedMemberId) return false;
      }
      const categoryType = isTransferTx(tx) ? '이동' : tx.category_type || '미분류';
      const detail = isTransferTx(tx) ? '이동' : tx.category_name || '미분류';
      if (selectedCategoryType !== 'all' && categoryType !== selectedCategoryType) return false;
      if (selectedCategoryName !== 'all' && detail !== selectedCategoryName) return false;
      return true;
    });
  }, [
    transactions,
    periodRange,
    selectedMemberId,
    selectedCategoryType,
    selectedCategoryName,
  ]);

  const filteredForCategoryChart = useMemo(() => {
    const { start, end } = periodRange;
    return transactions.filter((tx) => {
      const parsed = parseOccurredDate(tx.occurred_at);
      if (!parsed) return false;
      if (start && parsed < start) return false;
      if (end && parsed > end) return false;
      if (selectedMemberId !== 'all') {
        if (!tx.member_id || String(tx.member_id) !== selectedMemberId) return false;
      }
      const kind = getKindFromTx(tx);
      if (selectedKind !== 'all' && kind !== selectedKind) return false;
      const detail = isTransferTx(tx) ? '이동' : tx.category_name || '미분류';
      if (selectedCategoryName !== 'all' && detail !== selectedCategoryName) return false;
      return true;
    });
  }, [
    transactions,
    periodRange,
    selectedMemberId,
    selectedKind,
    selectedCategoryName,
  ]);

  const filteredForMemberChart = useMemo(() => {
    const { start, end } = periodRange;
    return transactions.filter((tx) => {
      const parsed = parseOccurredDate(tx.occurred_at);
      if (!parsed) return false;
      if (start && parsed < start) return false;
      if (end && parsed > end) return false;
      const kind = getKindFromTx(tx);
      if (selectedKind !== 'all' && kind !== selectedKind) return false;
      const categoryType = isTransferTx(tx) ? '이동' : tx.category_type || '미분류';
      const detail = isTransferTx(tx) ? '이동' : tx.category_name || '미분류';
      if (selectedCategoryType !== 'all' && categoryType !== selectedCategoryType) return false;
      if (selectedCategoryName !== 'all' && detail !== selectedCategoryName) return false;
      return true;
    });
  }, [
    transactions,
    periodRange,
    selectedKind,
    selectedCategoryType,
    selectedCategoryName,
  ]);

  const summary = useMemo(() => {
    const totals: Record<KindKey, number> = {
      income: 0,
      expense: 0,
      saving: 0,
      transfer: 0,
    };
    for (const tx of filtered) {
      const kind = getKindFromTx(tx);
      totals[kind] += Math.abs(Number(tx.amount || 0));
    }
    return totals;
  }, [filtered]);

  const byMember = useMemo(() => {
    const map = new Map<string, { id: string; name: string; amount: number; count: number }>();
    for (const tx of filteredForMemberChart) {
      const key = tx.member_id ? String(tx.member_id) : 'none';
      const name = tx.member_name || '미지정';
      const entry = map.get(key) ?? { id: key, name, amount: 0, count: 0 };
      entry.amount += Math.abs(Number(tx.amount || 0));
      entry.count += 1;
      map.set(key, entry);
    }
    return Array.from(map.values()).sort((a, b) => b.amount - a.amount);
  }, [filteredForMemberChart]);

  const byKind = useMemo(() => {
    const map = new Map<KindKey, { kind: KindKey; amount: number; count: number }>();
    for (const tx of filteredForKindChart) {
      const kind = getKindFromTx(tx);
      const entry = map.get(kind) ?? { kind, amount: 0, count: 0 };
      entry.amount += Math.abs(Number(tx.amount || 0));
      entry.count += 1;
      map.set(kind, entry);
    }
    return (['income', 'expense', 'saving', 'transfer'] as KindKey[]).map((kind) => {
      return map.get(kind) ?? { kind, amount: 0, count: 0 };
    });
  }, [filteredForKindChart]);

  const byCategoryType = useMemo(() => {
    const map = new Map<string, { label: string; amount: number; count: number }>();
    for (const tx of filteredForCategoryChart) {
      const label = isTransferTx(tx) ? '이동' : tx.category_type || '미분류';
      const entry = map.get(label) ?? { label, amount: 0, count: 0 };
      entry.amount += Math.abs(Number(tx.amount || 0));
      entry.count += 1;
      map.set(label, entry);
    }
    return Array.from(map.values()).sort((a, b) => b.amount - a.amount);
  }, [filteredForCategoryChart]);

  const byCategoryDetail = useMemo(() => {
    const map = new Map<string, { label: string; amount: number; count: number }>();
    for (const tx of filtered) {
      const label = isTransferTx(tx) ? '이동' : tx.category_name || '미분류';
      const entry = map.get(label) ?? { label, amount: 0, count: 0 };
      entry.amount += Math.abs(Number(tx.amount || 0));
      entry.count += 1;
      map.set(label, entry);
    }
    return Array.from(map.values()).sort((a, b) => b.amount - a.amount);
  }, [filtered]);

  const totalAmount = useMemo(
    () => Object.values(summary).reduce((acc, value) => acc + value, 0),
    [summary],
  );

  const kindSeries = useMemo(() => {
    const palette = ['#f97316', '#38bdf8', '#34d399', '#f59e0b'];
    return byKind.map((row, idx) => ({
      ...row,
      label: getKindLabel(row.kind),
      color: palette[idx % palette.length],
    }));
  }, [byKind]);

  const topCategorySeries = useMemo(() => {
    const palette = ['#fb7185', '#60a5fa', '#34d399', '#fbbf24', '#a78bfa', '#f97316'];
    const slice = byCategoryType.slice(0, 6);
    return slice.map((row, idx) => ({
      ...row,
      color: palette[idx % palette.length],
    }));
  }, [byCategoryType]);

  const memberBubbleSeries = useMemo(() => {
    const palette = ['#f59e0b', '#93c5fd', '#a7f3d0', '#f9a8d4', '#9ca3af', '#86efac'];
    const slice = byMember.slice(0, 6);
    const maxAmount = Math.max(1, ...slice.map((row) => row.amount));
    return slice.map((row, idx) => {
      const size = 62 + Math.round((row.amount / maxAmount) * 42);
      return {
        ...row,
        size,
        color: palette[idx % palette.length],
      };
    });
  }, [byMember]);

  const positionedMemberBubbles = useMemo(() => {
    const anchors = [
      { x: 18, y: 24 },
      { x: 52, y: 30 },
      { x: 76, y: 52 },
      { x: 36, y: 58 },
      { x: 62, y: 72 },
      { x: 24, y: 74 },
    ];
    return memberBubbleSeries.map((row, idx) => ({
      ...row,
      x: anchors[idx % anchors.length].x,
      y: anchors[idx % anchors.length].y,
    }));
  }, [memberBubbleSeries]);

  const selectedCategoryMeta = useMemo(
    () => topCategorySeries.find((row) => row.label === selectedCategoryType) ?? null,
    [topCategorySeries, selectedCategoryType],
  );
  const selectedKindMeta = useMemo(
    () => kindSeries.find((row) => row.kind === selectedKind) ?? null,
    [kindSeries, selectedKind],
  );
  const selectedMemberMeta = useMemo(
    () => memberBubbleSeries.find((row) => row.id === selectedMemberId) ?? null,
    [memberBubbleSeries, selectedMemberId],
  );

  const donutRef = useRef<HTMLDivElement | null>(null);
  const pieRef = useRef<HTMLDivElement | null>(null);

  const rangeLabel = useMemo(
    () => buildRangeLabel(periodRange.start, periodRange.end),
    [periodRange],
  );

  const resetFilters = () => {
    setSelectedMemberId('all');
    setSelectedKind('all');
    setSelectedCategoryType('all');
    setSelectedCategoryName('all');
  };

  const toggleKind = (kind: KindKey) =>
    setSelectedKind((prev) => (prev === kind ? 'all' : kind));
  const toggleMember = (id: string) =>
    setSelectedMemberId((prev) => (prev === id ? 'all' : id));
  const toggleCategoryType = (label: string) =>
    setSelectedCategoryType((prev) => (prev === label ? 'all' : label));

  const getAngleFromEvent = (
    event: React.MouseEvent<HTMLDivElement>,
    ref: React.RefObject<HTMLDivElement>,
  ) => {
    const el = ref.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = event.clientX - cx;
    const dy = event.clientY - cy;
    const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
    const normalized = (angle + 360 + 90) % 360;
    return normalized;
  };

  const pickKindFromAngle = (angle: number) => {
    const total = kindSeries.reduce((acc, row) => acc + row.amount, 0) || 1;
    let acc = 0;
    for (const row of kindSeries) {
      const sweep = (row.amount / total) * 360;
      if (angle >= acc && angle < acc + sweep) {
        return row.kind;
      }
      acc += sweep;
    }
    return kindSeries[0]?.kind ?? 'income';
  };

  const pickCategoryFromAngle = (angle: number) => {
    const total = topCategorySeries.reduce((acc, row) => acc + row.amount, 0) || 1;
    let acc = 0;
    for (const row of topCategorySeries) {
      const sweep = (row.amount / total) * 360;
      if (angle >= acc && angle < acc + sweep) {
        return row.label;
      }
      acc += sweep;
    }
    return topCategorySeries[0]?.label ?? 'all';
  };

  return (
    <div className="space-y-6">
      <header className="rounded-3xl border border-stone-200 bg-gradient-to-r from-stone-50 via-white to-stone-50 p-6 shadow-[0_18px_40px_-32px_rgba(30,30,30,0.4)]">
        <div className="text-sm font-semibold text-stone-600">통계 리포트</div>
        <div className="mt-2 text-2xl font-bold text-stone-900">구성원 · 수입/지출 · 카테고리 분석</div>
        <div className="mt-3 text-xs text-stone-500">{rangeLabel}</div>
      </header>

      <section className="grid gap-4 rounded-3xl border border-stone-200 bg-white/80 p-5 shadow-[0_16px_36px_-30px_rgba(25,25,25,0.35)] lg:grid-cols-[1.2fr,1.8fr]">
        <div className="space-y-4">
          <div className="text-xs font-semibold uppercase tracking-[0.25em] text-stone-500">
            기간 선택
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            {(['month', 'year', 'custom'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setPeriodMode(mode)}
                className={`rounded-full border px-3 py-2 text-xs font-semibold ${
                  periodMode === mode
                    ? 'border-stone-400 bg-stone-200/80 text-stone-800'
                    : 'border-stone-200 bg-white text-stone-500 hover:bg-stone-50'
                }`}
              >
                {mode === 'month' ? '월간' : mode === 'year' ? '연간' : '기간 지정'}
              </button>
            ))}
          </div>
          {periodMode !== 'custom' && (
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="block">
                <span className="text-xs font-semibold text-stone-600">연도</span>
                <select
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(Number(e.target.value))}
                  className="mt-2 block w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-700"
                >
                  {Array.from({ length: 8 }, (_, idx) => {
                    const year = new Date().getFullYear() - 5 + idx;
                    return (
                      <option key={year} value={year}>
                        {year}년
                      </option>
                    );
                  })}
                </select>
              </label>
              {periodMode === 'month' && (
                <label className="block">
                  <span className="text-xs font-semibold text-stone-600">월</span>
                  <select
                    value={selectedMonth}
                    onChange={(e) => setSelectedMonth(Number(e.target.value))}
                    className="mt-2 block w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-700"
                  >
                    {Array.from({ length: 12 }, (_, idx) => (
                      <option key={idx} value={idx}>
                        {String(idx + 1).padStart(2, '0')}월
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          )}
          {periodMode === 'custom' && (
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="block">
                <span className="text-xs font-semibold text-stone-600">시작일</span>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="mt-2 block w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-700"
                />
              </label>
              <label className="block">
                <span className="text-xs font-semibold text-stone-600">종료일</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="mt-2 block w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-700"
                />
              </label>
            </div>
          )}
        </div>

        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold uppercase tracking-[0.25em] text-stone-500">
              필터
            </div>
            <button
              type="button"
              onClick={resetFilters}
              className="rounded-full border border-stone-200 bg-white px-3 py-1 text-xs font-semibold text-stone-500"
            >
              초기화
            </button>
          </div>
          <div className="grid gap-2 md:grid-cols-4">
            <label className="block">
              <span className="text-xs font-semibold text-stone-600">구성원</span>
              <select
                value={selectedMemberId}
                onChange={(e) => setSelectedMemberId(e.target.value)}
                className="mt-2 block w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-700"
              >
                <option value="all">전체</option>
                {availableMembers.map((member) => (
                  <option key={member.id} value={String(member.id)}>
                    {member.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-semibold text-stone-600">구분</span>
              <select
                value={selectedKind}
                onChange={(e) => setSelectedKind(e.target.value as KindKey | 'all')}
                className="mt-2 block w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-700"
              >
                <option value="all">전체</option>
                <option value="income">수입</option>
                <option value="expense">지출</option>
                <option value="saving">저축</option>
                <option value="transfer">이동</option>
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-semibold text-stone-600">카테고리</span>
              <select
                value={selectedCategoryType}
                onChange={(e) => setSelectedCategoryType(e.target.value)}
                className="mt-2 block w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-700"
              >
                <option value="all">전체</option>
                {byCategoryType.map((cat) => (
                  <option key={cat.label} value={cat.label}>
                    {cat.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-semibold text-stone-600">상세카테고리</span>
              <select
                value={selectedCategoryName}
                onChange={(e) => setSelectedCategoryName(e.target.value)}
                className="mt-2 block w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-700"
              >
                <option value="all">전체</option>
                {byCategoryDetail.map((cat) => (
                  <option key={cat.label} value={cat.label}>
                    {cat.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-4">
        {(['income', 'expense', 'saving', 'transfer'] as KindKey[]).map((kind) => (
          <button
            key={kind}
            type="button"
            onClick={() => toggleKind(kind)}
            className={`rounded-2xl border p-4 text-left transition ${
              selectedKind === kind
                ? 'border-stone-400 bg-stone-200/70'
                : 'border-stone-200 bg-white/80 hover:bg-stone-50'
            }`}
          >
            <div className="text-xs font-semibold text-stone-500">{getKindLabel(kind)}</div>
            <div className="mt-2 text-2xl font-bold text-stone-900">
              {formatCurrency(summary[kind])}
            </div>
          </button>
        ))}
      </section>

      <section className="rounded-3xl border border-stone-200 bg-white/85 p-6 shadow-[0_18px_36px_-30px_rgba(30,30,30,0.4)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.28em] text-stone-500">
              복합 그래프
            </div>
            <div className="mt-2 text-lg font-bold text-stone-900">도넛 · 파이 · 버블 클라우드</div>
          </div>
          <div className="rounded-full border border-stone-200 bg-stone-50 px-3 py-1 text-xs font-semibold text-stone-500">
            {rangeLabel}
          </div>
        </div>

        <div className="mt-6 grid gap-5 lg:grid-cols-3">
          <div className="rounded-3xl border border-sky-100 bg-gradient-to-br from-white via-sky-50/40 to-cyan-50/70 p-5 shadow-[0_20px_40px_-32px_rgba(14,116,144,0.5)]">
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-stone-500">
              <span>구분별 원형(도넛)</span>
              <span className="rounded-full border border-sky-200 bg-white/80 px-2 py-1 text-[10px]">
                {selectedKindMeta ? `선택: ${selectedKindMeta.label}` : '선택: 전체'}
              </span>
            </div>
            <div className="mt-4 flex min-h-[280px] items-center justify-center gap-6">
              {(() => {
                const total = kindSeries.reduce((acc, row) => acc + row.amount, 0) || 1;
                let acc = 0;
                const segments = kindSeries.map((row) => {
                  const start = acc;
                  const sweep = (row.amount / total) * 100;
                  acc += sweep;
                  const color =
                    selectedKind !== 'all' && selectedKind !== row.kind
                      ? withAlpha(row.color, 0.28)
                      : row.color;
                  return `${color} ${start}% ${acc}%`;
                });
                return (
                  <div className="relative">
                    <div
                      ref={donutRef}
                      role="button"
                      tabIndex={0}
                      onClick={(event) => {
                        const angle = getAngleFromEvent(event, donutRef);
                        if (angle == null) return;
                        const picked = pickKindFromAngle(angle);
                        toggleKind(picked);
                      }}
                      onKeyDown={(event) => {
                        if (event.key !== 'Enter' && event.key !== ' ') return;
                        event.preventDefault();
                        toggleKind(kindSeries[0]?.kind ?? 'income');
                      }}
                      className="relative h-44 w-44 cursor-pointer rounded-full shadow-[0_20px_50px_-30px_rgba(2,132,199,0.55)]"
                      style={{ background: `conic-gradient(${segments.join(',')})` }}
                    >
                      <div className="absolute inset-6 rounded-full bg-white/92" />
                    </div>
                    {selectedKindMeta && (
                      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                        <div className="rounded-full bg-white/90 px-3 py-1 text-[11px] font-semibold text-stone-700 shadow-sm">
                          {selectedKindMeta.label}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}
              <div className="space-y-2 text-xs">
                {kindSeries.map((row) => {
                  const ratio = totalAmount ? Math.round((row.amount / totalAmount) * 100) : 0;
                  const active = selectedKind === row.kind;
                  return (
                    <button
                      key={row.kind}
                      type="button"
                      onClick={() => toggleKind(row.kind)}
                      className={`flex items-center gap-2 rounded-full border px-2 py-1 ${
                        active ? 'border-sky-300 bg-white' : 'border-transparent hover:bg-white/80'
                      }`}
                    >
                      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: row.color }} />
                      <span className="font-semibold text-stone-600">
                        {row.label} · {ratio}%
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="rounded-3xl border border-rose-100 bg-gradient-to-br from-white via-rose-50/35 to-orange-50/70 p-5 shadow-[0_20px_40px_-32px_rgba(225,29,72,0.45)]">
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-stone-500">
              <span>카테고리 파이</span>
              <span className="rounded-full border border-rose-200 bg-white/80 px-2 py-1 text-[10px]">
                {selectedCategoryMeta ? `선택: ${selectedCategoryMeta.label}` : '선택: 전체'}
              </span>
            </div>
            <div className="mt-4 flex min-h-[280px] items-center justify-center gap-6">
              {(() => {
                const total = topCategorySeries.reduce((acc, row) => acc + row.amount, 0) || 1;
                let acc = 0;
                const segments = topCategorySeries.map((row) => {
                  const start = acc;
                  const sweep = (row.amount / total) * 100;
                  acc += sweep;
                  const color =
                    selectedCategoryType !== 'all' && selectedCategoryType !== row.label
                      ? withAlpha(row.color, 0.28)
                      : row.color;
                  return `${color} ${start}% ${acc}%`;
                });
                return (
                  <div className="relative">
                    <div
                      ref={pieRef}
                      role="button"
                      tabIndex={0}
                      onClick={(event) => {
                        const angle = getAngleFromEvent(event, pieRef);
                        if (angle == null) return;
                        const picked = pickCategoryFromAngle(angle);
                        toggleCategoryType(picked);
                      }}
                      onKeyDown={(event) => {
                        if (event.key !== 'Enter' && event.key !== ' ') return;
                        event.preventDefault();
                        toggleCategoryType(topCategorySeries[0]?.label ?? 'all');
                      }}
                      className="h-44 w-44 cursor-pointer rounded-full shadow-[0_20px_50px_-30px_rgba(225,29,72,0.55)]"
                      style={{ background: `conic-gradient(${segments.join(',')})` }}
                    />
                    {selectedCategoryMeta && (
                      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                        <div className="rounded-full bg-white/88 px-3 py-1 text-[11px] font-semibold text-stone-700 shadow-sm">
                          {selectedCategoryMeta.label}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}
              <div className="space-y-2 text-[11px]">
                {topCategorySeries.map((row) => {
                  const active = selectedCategoryType === row.label;
                  return (
                    <button
                      key={row.label}
                      type="button"
                      onClick={() => toggleCategoryType(row.label)}
                      className={`flex items-center gap-2 rounded-full border px-2 py-1 text-left ${
                        active ? 'border-rose-300 bg-white' : 'border-transparent hover:bg-white/80'
                      }`}
                    >
                      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: row.color }} />
                      <span className="truncate text-stone-600">{row.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="rounded-3xl border border-emerald-100 bg-white p-5 shadow-[0_20px_40px_-32px_rgba(5,150,105,0.28)]">
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-stone-500">
              <span>구성원 버블 클라우드</span>
              <span className="rounded-full border border-emerald-200 bg-white/80 px-2 py-1 text-[10px]">
                {selectedMemberMeta ? `선택: ${selectedMemberMeta.name}` : '선택: 전체'}
              </span>
            </div>
            <div
              className="relative mt-4 min-h-[280px] overflow-hidden rounded-2xl border border-stone-200 bg-stone-50"
              style={{
                backgroundImage:
                  'linear-gradient(to right, rgba(120,120,120,0.18) 1px, transparent 1px), linear-gradient(to bottom, rgba(120,120,120,0.18) 1px, transparent 1px)',
                backgroundSize: '38px 38px',
              }}
            >
              {memberBubbleSeries.length === 0 && (
                <div className="flex min-h-[280px] items-center justify-center text-sm text-stone-400">
                  데이터 없음
                </div>
              )}
              {positionedMemberBubbles.map((row) => (
                <button
                  key={row.id}
                  type="button"
                  onClick={() => toggleMember(row.id)}
                  className={`absolute flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border text-xs font-semibold text-stone-700 shadow-[0_10px_26px_-18px_rgba(0,0,0,0.5)] transition ${
                    selectedMemberId === row.id
                      ? 'z-20 scale-105 border-stone-700 ring-2 ring-white/80'
                      : selectedMemberId !== 'all'
                        ? 'opacity-35'
                        : 'z-10'
                  }`}
                  style={{
                    left: `${row.x}%`,
                    top: `${row.y}%`,
                    width: row.size,
                    height: row.size,
                    background: row.color,
                  }}
                  title={`${row.name} ${formatCurrency(row.amount)}`}
                >
                  <span className="px-2 text-center leading-tight">
                    {row.name}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {loading && <div className="text-sm text-stone-500">통계 불러오는 중...</div>}
      {error && <div className="text-sm text-rose-600">{error}</div>}
    </div>
  );
}
