import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { createPortal } from 'react-dom';
import Chart from 'chart.js/auto';
import api, { setAuthToken } from '../api';

type TxRow = {
  id: number;
  occurred_at: string;
  amount: number;
  flow: 'in' | 'out';
  category_kind?: 'income' | 'expense' | 'saving' | string | null;
  category_name?: string | null;
  category_type?: string | null;
  category_is_fixed?: number | boolean | null;
  account_name?: string | null;
  member_id?: number | null;
  member_name?: string | null;
  counterparty?: string | null;
  description?: string | null;
  note?: string | null;
  user_memo?: string | null;
};

type PendingFixedGroup = {
  member_id: number | null;
  member_name: string;
  items: Array<{
    member_id: number | null;
    member_name: string;
    category_id: number;
    category_name: string;
    category_type: string | null;
    amount_min: number | null;
    amount_max: number | null;
    last_amount: number | null;
    due_day: number | null;
  }>;
};

const parseOccurredDate = (value: string) => {
  const normalized = value.replace(' ', 'T');
  const parsed = new Date(normalized);
  if (!Number.isNaN(parsed.getTime())) return parsed;
  return null;
};

const formatDateKey = (date: Date) => {
  const yyyy = String(date.getFullYear()).padStart(4, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

const formatMonthLabel = (date: Date) => {
  return `${date.getFullYear()}년 ${String(date.getMonth() + 1).padStart(2, '0')}월`;
};

const formatNumber = (value: number) => Math.trunc(value).toLocaleString();
const formatCurrency = (value: number) => `${formatNumber(value)}원`;
const isFiniteNumber = (value: number | null | undefined): value is number =>
  typeof value === 'number' && Number.isFinite(value);
const isTransferTx = (tx: TxRow) =>
  tx.category_name === '이동' || tx.category_type === '이동';

const getKindLabel = (value?: string | null) => {
  const normalized = String(value || '').toLowerCase();
  if (normalized === 'income') return '수입';
  if (normalized === 'expense') return '지출';
  if (normalized === 'saving') return '저축';
  if (normalized === 'transfer') return '이동';
  return value || '-';
};

const useCountUp = (value: number, duration = 700) => {
  const [display, setDisplay] = useState(value);

  useEffect(() => {
    const startValue = display;
    const target = value;
    if (startValue === target) return;
    const startedAt = performance.now();
    let frame = 0;

    const tick = (now: number) => {
      const elapsed = now - startedAt;
      const progress = Math.min(1, elapsed / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = startValue + (target - startValue) * eased;
      setDisplay(next);
      if (progress < 1) {
        frame = requestAnimationFrame(tick);
      }
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);

  return display;
};

function CountUpCurrency({
  value,
  className,
}: {
  value: number;
  className?: string;
}) {
  const animated = useCountUp(value, 760);
  return <span className={className}>{formatCurrency(animated)}</span>;
}

export default function Dashboard() {
  const navigate = useNavigate();
  const [transactions, setTransactions] = useState<TxRow[]>([]);
  const [pendingFixed, setPendingFixed] = useState<PendingFixedGroup[]>([]);
  const [loading, setLoading] = useState(false);
  const [currentMonth, setCurrentMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedDate, setSelectedDate] = useState<Date>(() => new Date());
  const [chartMode, setChartMode] = useState<'day' | 'month' | 'year'>('month');
  const [selectedCategoryTypes, setSelectedCategoryTypes] = useState<string[]>([]);
  const [selectedMembers, setSelectedMembers] = useState<number[]>([]);
  const [includeFixed, setIncludeFixed] = useState(true);
  const [includeNonFixed, setIncludeNonFixed] = useState(true);
  const incomeChartRef = useRef<HTMLCanvasElement | null>(null);
  const expenseChartRef = useRef<HTMLCanvasElement | null>(null);
  const incomeChartInstanceRef = useRef<Chart | null>(null);
  const expenseChartInstanceRef = useRef<Chart | null>(null);
  const [monthFx, setMonthFx] = useState(false);
  const [monthNavFx, setMonthNavFx] = useState<'idle' | 'prev' | 'next' | 'jump'>('idle');
  const [showStatsDetail, setShowStatsDetail] = useState(false);

  useEffect(() => {
    const t = async () => {
      setLoading(true);
      try {
        const token = localStorage.getItem('gagyebu_token');
        if (token) setAuthToken(token);
        const [txRes, pendingRes] = await Promise.all([
          api.get('/transactions?limit=2000'),
          api.get('/transactions/pending-fixed'),
        ]);
        setTransactions(txRes.data ?? []);
        setPendingFixed(pendingRes.data ?? []);
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    };
    t();
  }, []);

  useEffect(() => {
    setMonthFx(true);
    const timerA = setTimeout(() => setMonthFx(false), 260);
    const timerB = setTimeout(() => setMonthNavFx('idle'), 340);
    return () => {
      clearTimeout(timerA);
      clearTimeout(timerB);
    };
  }, [currentMonth]);

  const transactionsByDate = useMemo(() => {
    const map = new Map<string, TxRow[]>();
    for (const tx of transactions) {
      const parsed = parseOccurredDate(tx.occurred_at);
      if (!parsed) continue;
      const key = formatDateKey(parsed);
      const list = map.get(key) ?? [];
      list.push(tx);
      map.set(key, list);
    }
    return map;
  }, [transactions]);

  const availableCategoryTypes = useMemo(() => {
    const set = new Set<string>();
    for (const tx of transactions) {
      if (tx.category_type) set.add(tx.category_type);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [transactions]);

  const availableMembers = useMemo(() => {
    const map = new Map<number, string>();
    for (const tx of transactions) {
      if (tx.member_id && tx.member_name) {
        map.set(tx.member_id, tx.member_name);
      }
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [transactions]);

  const filteredTransactions = useMemo(() => {
    return transactions.filter((tx) => {
      if (selectedCategoryTypes.length > 0) {
        if (!tx.category_type || !selectedCategoryTypes.includes(tx.category_type)) return false;
      }
      if (selectedMembers.length > 0) {
        if (!tx.member_id || !selectedMembers.includes(tx.member_id)) return false;
      }
      const isFixed = Boolean(tx.category_is_fixed);
      if (includeFixed && includeNonFixed) return true;
      if (includeFixed && !includeNonFixed) return isFixed;
      if (!includeFixed && includeNonFixed) return !isFixed;
      return false;
    });
  }, [transactions, selectedCategoryTypes, selectedMembers, includeFixed, includeNonFixed]);

  const selectedKey = formatDateKey(selectedDate);
  const dayStats = useMemo(() => {
    const list = transactionsByDate.get(selectedKey) ?? [];
    const totals = { income: 0, expense: 0, saving: 0, transfer: 0, count: list.length };
    for (const tx of list) {
      const amount = Math.abs(Number(tx.amount || 0));
      if (isTransferTx(tx)) {
        totals.transfer += amount;
        continue;
      }
      const kind = String(tx.category_kind || '').toLowerCase();
      if (kind === 'saving') totals.saving += amount;
      else if (tx.flow === 'in') totals.income += amount;
      else totals.expense += amount;
    }
    return totals;
  }, [transactionsByDate, selectedKey]);

  const monthStats = useMemo(() => {
    const totals = { income: 0, expense: 0, saving: 0, transfer: 0 };
    const year = currentMonth.getFullYear();
    const month = currentMonth.getMonth();
    for (const tx of transactions) {
      const parsed = parseOccurredDate(tx.occurred_at);
      if (!parsed) continue;
      if (parsed.getFullYear() !== year || parsed.getMonth() !== month) continue;
      const amount = Math.abs(Number(tx.amount || 0));
      if (isTransferTx(tx)) {
        totals.transfer += amount;
        continue;
      }
      const kind = String(tx.category_kind || '').toLowerCase();
      if (kind === 'saving') totals.saving += amount;
      else if (tx.flow === 'in') totals.income += amount;
      else totals.expense += amount;
    }
    return totals;
  }, [transactions, currentMonth]);

  const calendarDays = useMemo(() => {
    const year = currentMonth.getFullYear();
    const month = currentMonth.getMonth();
    const firstDay = new Date(year, month, 1);
    const startWeekday = firstDay.getDay();
    const lastDate = new Date(year, month + 1, 0).getDate();
    const days: Array<{ date: Date; key: string }> = [];
    for (let i = 0; i < startWeekday; i += 1) {
      days.push({ date: new Date(year, month, -(startWeekday - 1 - i)), key: 'pad-prev' + i });
    }
    for (let day = 1; day <= lastDate; day += 1) {
      const date = new Date(year, month, day);
      days.push({ date, key: formatDateKey(date) });
    }
    while (days.length % 7 !== 0) {
      const padIndex = days.length;
      days.push({
        date: new Date(year, month + 1, padIndex - (startWeekday + lastDate) + 1),
        key: 'pad-next' + padIndex,
      });
    }
    return days;
  }, [currentMonth]);

  const dayAmountByType = useMemo(() => {
    const map = new Map<string, { income: number; expense: number; saving: number }>();
    for (const [key, list] of transactionsByDate.entries()) {
      const totals = { income: 0, expense: 0, saving: 0 };
      for (const tx of list) {
        if (isTransferTx(tx)) continue;
        const amount = Math.abs(Number(tx.amount || 0));
        const kind = String(tx.category_kind || '').toLowerCase();
        if (kind === 'saving') totals.saving += amount;
        else if (kind === 'income' || tx.flow === 'in') totals.income += amount;
        else totals.expense += amount;
      }
      map.set(key, totals);
    }
    return map;
  }, [transactionsByDate]);

  const selectedDayTransactions = useMemo(() => {
    return (transactionsByDate.get(selectedKey) ?? []).slice(0, 6);
  }, [transactionsByDate, selectedKey]);

  const fixedPaid = useMemo(() => {
    const year = currentMonth.getFullYear();
    const month = currentMonth.getMonth();
    const buckets = new Map<string, { member: string; name: string; amount: number }>();
    for (const tx of transactions) {
      const parsed = parseOccurredDate(tx.occurred_at);
      if (!parsed) continue;
      if (parsed.getFullYear() !== year || parsed.getMonth() !== month) continue;
      if (!tx.category_is_fixed) continue;
      if (isTransferTx(tx)) continue;
      const name = tx.category_name || getKindLabel(tx.category_kind) || '고정비';
      const member = tx.member_name || '미지정';
      const key = `${member}::${name}`;
      const entry = buckets.get(key) ?? { member, name, amount: 0 };
      entry.amount += Math.abs(Number(tx.amount || 0));
      buckets.set(key, entry);
    }
    return Array.from(buckets.values()).sort((a, b) => b.amount - a.amount);
  }, [transactions, currentMonth]);

  const quickMemberId = availableMembers[0]?.id ?? null;

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const years = useMemo(() => {
    const baseYear = new Date().getFullYear();
    return Array.from({ length: 9 }, (_, idx) => baseYear - 4 + idx);
  }, []);

  const availableYears = useMemo(() => {
    const set = new Set<number>();
    for (const tx of transactions) {
      const parsed = parseOccurredDate(tx.occurred_at);
      if (parsed) set.add(parsed.getFullYear());
    }
    return Array.from(set).sort((a, b) => a - b);
  }, [transactions]);

  const handleYearChange = (value: number) => {
    setMonthNavFx('jump');
    setCurrentMonth(new Date(value, currentMonth.getMonth(), 1));
  };

  const handleMonthChange = (value: number) => {
    setMonthNavFx('jump');
    setCurrentMonth(new Date(currentMonth.getFullYear(), value, 1));
  };

  const flowChartData = useMemo(() => {
    const compact = (entries: Array<[string, number]>, maxItems = 7) => {
      if (entries.length <= maxItems) return entries;
      const head = entries.slice(0, maxItems - 1);
      const restSum = entries.slice(maxItems - 1).reduce((acc, [, value]) => acc + value, 0);
      return [...head, ['기타', restSum]];
    };

    const selectedYear = currentMonth.getFullYear();
    const selectedMonth = currentMonth.getMonth();
    const list = filteredTransactions.filter((tx) => {
      const parsed = parseOccurredDate(tx.occurred_at);
      if (!parsed) return false;
      if (chartMode === 'day') {
        return parsed.getFullYear() === selectedYear && parsed.getMonth() === selectedMonth;
      }
      if (chartMode === 'month') {
        return parsed.getFullYear() === selectedYear;
      }
      return availableYears.includes(parsed.getFullYear());
    });

    const incomeTotals = new Map<string, number>();
    const expenseTotals = new Map<string, number>();
    for (const tx of list) {
      if (isTransferTx(tx)) continue;
      const amount = Math.abs(Number(tx.amount || 0));
      const label = tx.category_type || tx.category_name || '미분류';
      const kind = String(tx.category_kind || '').toLowerCase();
      if (kind === 'saving') continue;
      if (kind === 'income' || tx.flow === 'in') {
        incomeTotals.set(label, (incomeTotals.get(label) ?? 0) + amount);
      } else {
        expenseTotals.set(label, (expenseTotals.get(label) ?? 0) + amount);
      }
    }

    const incomeSorted = compact(
      Array.from(incomeTotals.entries()).sort((a, b) => b[1] - a[1]),
    );
    const expenseSorted = compact(
      Array.from(expenseTotals.entries()).sort((a, b) => b[1] - a[1]),
    );
    const incomeValues = incomeSorted.map(([, value]) => value);
    const expenseValues = expenseSorted.map(([, value]) => value);

    return {
      income: {
        labels: incomeSorted.map(([label]) => label),
        values: incomeValues,
        total: incomeValues.reduce((acc, value) => acc + value, 0),
      },
      expense: {
        labels: expenseSorted.map(([label]) => label),
        values: expenseValues,
        total: expenseValues.reduce((acc, value) => acc + value, 0),
      },
    };
  }, [chartMode, currentMonth, filteredTransactions, availableYears]);

  const chartSummary = useMemo(() => {
    const totals = { income: 0, expense: 0, saving: 0, transfer: 0 };
    const selectedYear = currentMonth.getFullYear();
    const selectedMonth = currentMonth.getMonth();

    for (const tx of filteredTransactions) {
      const parsed = parseOccurredDate(tx.occurred_at);
      if (!parsed) continue;
      if (chartMode === 'day') {
        if (parsed.getFullYear() !== selectedYear || parsed.getMonth() !== selectedMonth) continue;
      } else if (chartMode === 'month') {
        if (parsed.getFullYear() !== selectedYear || parsed.getMonth() !== selectedMonth) continue;
      } else if (!availableYears.includes(parsed.getFullYear())) {
        continue;
      }

      const amount = Math.abs(Number(tx.amount || 0));
      if (isTransferTx(tx)) {
        totals.transfer += amount;
        continue;
      }
      const kind = String(tx.category_kind || '').toLowerCase();
      if (kind === 'saving') totals.saving += amount;
      else if (tx.flow === 'in') totals.income += amount;
      else totals.expense += amount;
    }
    return totals;
  }, [chartMode, currentMonth, selectedDate, filteredTransactions, availableYears]);

  const chartDetails = useMemo(() => {
    const selectedYear = currentMonth.getFullYear();
    const selectedMonth = currentMonth.getMonth();
    const list = filteredTransactions.filter((tx) => {
      const parsed = parseOccurredDate(tx.occurred_at);
      if (!parsed) return false;
      if (chartMode === 'day') {
        return parsed.getFullYear() === selectedYear && parsed.getMonth() === selectedMonth;
      }
      if (chartMode === 'month') {
        return parsed.getFullYear() === selectedYear;
      }
      return availableYears.includes(parsed.getFullYear());
    });

    const buckets = new Map<string, { label: string; amount: number; count: number }>();
    for (const tx of list) {
      const kind = isTransferTx(tx) ? 'transfer' : String(tx.category_kind || '').toLowerCase();
      const label = tx.category_name || getKindLabel(kind);
      const key = `${kind}::${label}`;
      const entry = buckets.get(key) ?? { label, amount: 0, count: 0 };
      entry.amount += Math.abs(Number(tx.amount || 0));
      entry.count += 1;
      buckets.set(key, entry);
    }

    const buildTop = (kind: string) =>
      Array.from(buckets.entries())
        .filter(([key]) => key.startsWith(`${kind}::`))
        .map(([, entry]) => entry)
        .sort((a, b) => b.amount - a.amount)
        .slice(0, 4);

    return {
      income: buildTop('income'),
      expense: buildTop('expense'),
      saving: buildTop('saving'),
      transfer: buildTop('transfer'),
    };
  }, [chartMode, currentMonth, filteredTransactions, availableYears]);

  useEffect(() => {
    const incomeCtx = incomeChartRef.current?.getContext('2d');
    const expenseCtx = expenseChartRef.current?.getContext('2d');
    if (!incomeCtx || !expenseCtx) return;

    if (incomeChartInstanceRef.current) {
      incomeChartInstanceRef.current.destroy();
      incomeChartInstanceRef.current = null;
    }
    if (expenseChartInstanceRef.current) {
      expenseChartInstanceRef.current.destroy();
      expenseChartInstanceRef.current = null;
    }

    const buildOptions = (total: number) => ({
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          display: false,
        },
        tooltip: {
          callbacks: {
            label: (context: any) => {
              const value = Number(context.raw ?? 0);
              const percent = total ? ((value / total) * 100).toFixed(1) : '0.0';
              return `${context.label}: ${formatCurrency(value)} (${percent}%)`;
            },
          },
        },
      },
    });

    const incomePalette = [
      'rgba(16,185,129,0.86)',
      'rgba(52,211,153,0.86)',
      'rgba(6,182,212,0.86)',
      'rgba(20,184,166,0.86)',
      'rgba(45,212,191,0.86)',
      'rgba(74,222,128,0.86)',
    ];
    const expensePalette = [
      'rgba(244,63,94,0.82)',
      'rgba(251,113,133,0.82)',
      'rgba(249,115,22,0.82)',
      'rgba(245,158,11,0.82)',
      'rgba(239,68,68,0.82)',
      'rgba(251,146,60,0.82)',
    ];

    incomeChartInstanceRef.current = new Chart(incomeCtx, {
      type: 'doughnut',
      data: {
        labels: flowChartData.income.labels,
        datasets: [
          {
            label: '수입',
            data: flowChartData.income.values,
            backgroundColor: flowChartData.income.labels.map((_, idx) => incomePalette[idx % incomePalette.length]),
            borderColor: 'rgba(220, 252, 231, 0.95)',
            borderWidth: 2,
            cutout: '56%',
          },
        ],
      },
      options: buildOptions(flowChartData.income.total),
    });

    expenseChartInstanceRef.current = new Chart(expenseCtx, {
      type: 'doughnut',
      data: {
        labels: flowChartData.expense.labels,
        datasets: [
          {
            label: '지출',
            data: flowChartData.expense.values,
            backgroundColor: flowChartData.expense.labels.map((_, idx) => expensePalette[idx % expensePalette.length]),
            borderColor: 'rgba(255, 228, 230, 0.95)',
            borderWidth: 2,
            cutout: '56%',
          },
        ],
      },
      options: buildOptions(flowChartData.expense.total),
    });

    return () => {
      if (incomeChartInstanceRef.current) {
        incomeChartInstanceRef.current.destroy();
        incomeChartInstanceRef.current = null;
      }
      if (expenseChartInstanceRef.current) {
        expenseChartInstanceRef.current.destroy();
        expenseChartInstanceRef.current = null;
      }
    };
  }, [flowChartData]);

  const statsSection = (
    <section
      id="stats"
      className="hud-anim hud-panel rounded-3xl border border-stone-200 bg-white/70 p-5 shadow-[0_18px_40px_-32px_rgba(30,30,30,0.45)]"
    >
      <div className="text-[11px] font-semibold uppercase tracking-[0.3em] text-stone-500">
        통계
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <div className="text-base font-semibold text-stone-800">
          {chartMode === 'day'
            ? formatMonthLabel(currentMonth)
            : chartMode === 'month'
            ? `${currentMonth.getFullYear()}년`
            : '등록된 연도'}
        </div>
        <div className="hud-mode-switch flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-stone-600">
          {(['day', 'month', 'year'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setChartMode(mode)}
              className={`hud-mode-chip rounded-full border px-3 py-1 ${
                chartMode === mode
                  ? 'is-active border-stone-400 bg-stone-200/80 text-stone-800'
                  : 'border-stone-200 bg-white/70 text-stone-500 hover:bg-stone-100'
              }`}
            >
              <span className="hud-mode-chip-label">{mode === 'day' ? '일' : mode === 'month' ? '월' : '연'}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3 text-xs text-stone-600 md:grid-cols-4">
        <div className="rounded-2xl border border-stone-200 bg-white/80 px-3 py-2">
          <div className="text-[10px] uppercase tracking-[0.25em] text-stone-400">수입</div>
          <CountUpCurrency
            value={chartSummary.income}
            className="hud-number mt-1 text-sm font-semibold text-stone-800"
          />
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white/80 px-3 py-2">
          <div className="text-[10px] uppercase tracking-[0.25em] text-stone-400">지출</div>
          <CountUpCurrency
            value={chartSummary.expense}
            className="hud-number mt-1 text-sm font-semibold text-stone-800"
          />
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white/80 px-3 py-2">
          <div className="text-[10px] uppercase tracking-[0.25em] text-stone-400">저축</div>
          <CountUpCurrency
            value={chartSummary.saving}
            className="hud-number mt-1 text-sm font-semibold text-stone-800"
          />
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white/80 px-3 py-2">
          <div className="text-[10px] uppercase tracking-[0.25em] text-stone-400">이동</div>
          <CountUpCurrency
            value={chartSummary.transfer}
            className="hud-number mt-1 text-sm font-semibold text-stone-800"
          />
        </div>
      </div>
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <div className="hud-chart-shell rounded-2xl border border-emerald-200 bg-stone-50/80 p-3">
          <div className="mb-2 text-[11px] font-semibold text-emerald-700">수입 비중</div>
          <div className="relative h-52">
            <canvas ref={incomeChartRef} />
          </div>
          <div className="mt-2 grid max-h-16 grid-cols-2 gap-x-2 gap-y-1 overflow-y-auto text-[10px] text-stone-600">
            {flowChartData.income.labels.map((label, idx) => (
              <div key={`income-legend-${label}-${idx}`} className="flex min-w-0 items-center gap-1">
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{
                    backgroundColor: [
                      'rgba(16,185,129,0.86)',
                      'rgba(52,211,153,0.86)',
                      'rgba(6,182,212,0.86)',
                      'rgba(20,184,166,0.86)',
                      'rgba(45,212,191,0.86)',
                      'rgba(74,222,128,0.86)',
                    ][idx % 6],
                  }}
                />
                <span className="truncate">{label}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="hud-chart-shell rounded-2xl border border-rose-200 bg-stone-50/80 p-3">
          <div className="mb-2 text-[11px] font-semibold text-rose-700">지출 비중</div>
          <div className="relative h-52">
            <canvas ref={expenseChartRef} />
          </div>
          <div className="mt-2 grid max-h-16 grid-cols-2 gap-x-2 gap-y-1 overflow-y-auto text-[10px] text-stone-600">
            {flowChartData.expense.labels.map((label, idx) => (
              <div key={`expense-legend-${label}-${idx}`} className="flex min-w-0 items-center gap-1">
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{
                    backgroundColor: [
                      'rgba(244,63,94,0.82)',
                      'rgba(251,113,133,0.82)',
                      'rgba(249,115,22,0.82)',
                      'rgba(245,158,11,0.82)',
                      'rgba(239,68,68,0.82)',
                      'rgba(251,146,60,0.82)',
                    ][idx % 6],
                  }}
                />
                <span className="truncate">{label}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="mt-3 text-xs text-stone-500">
        {chartMode === 'day' ? '월 단위' : chartMode === 'month' ? '연 단위' : '전체 연도'} 기준으로
        수입/지출 카테고리 비중을 분리해 보여줍니다.
      </div>
      <div className="mt-4">
        <button
          type="button"
          onClick={() => setShowStatsDetail((prev) => !prev)}
          className="rounded-full border border-stone-200 bg-white/80 px-3 py-1 text-xs font-semibold text-stone-600"
        >
          {showStatsDetail ? '상세 접기' : '상세 펼치기'}
        </button>
      </div>
      {showStatsDetail && (
        <div className="mt-3 space-y-3 rounded-2xl border border-stone-200 bg-stone-50/80 p-3 text-xs text-stone-600">
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-[0.25em] text-stone-500">
              카테고리
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              {availableCategoryTypes.length === 0 && (
                <span className="text-stone-400">항목 없음</span>
              )}
              {availableCategoryTypes.map((type) => {
                const checked = selectedCategoryTypes.includes(type);
                return (
                  <label
                    key={type}
                    className="flex items-center gap-2 rounded-full border border-stone-200 bg-white px-3 py-1"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSelectedCategoryTypes((prev) =>
                          checked ? prev.filter((item) => item !== type) : [...prev, type],
                        )
                      }
                    />
                    <span>{type}</span>
                  </label>
                );
              })}
            </div>
          </div>
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-[0.25em] text-stone-500">
              구성원
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              {availableMembers.length === 0 && (
                <span className="text-stone-400">항목 없음</span>
              )}
              {availableMembers.map((member) => {
                const checked = selectedMembers.includes(member.id);
                return (
                  <label
                    key={member.id}
                    className="flex items-center gap-2 rounded-full border border-stone-200 bg-white px-3 py-1"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSelectedMembers((prev) =>
                          checked ? prev.filter((item) => item !== member.id) : [...prev, member.id],
                        )
                      }
                    />
                    <span>{member.name}</span>
                  </label>
                );
              })}
            </div>
          </div>
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-[0.25em] text-stone-500">
              고정비
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              <label className="flex items-center gap-2 rounded-full border border-stone-200 bg-white px-3 py-1">
                <input
                  type="checkbox"
                  checked={includeFixed}
                  onChange={() => setIncludeFixed((prev) => !prev)}
                />
                <span>고정비</span>
              </label>
              <label className="flex items-center gap-2 rounded-full border border-stone-200 bg-white px-3 py-1">
                <input
                  type="checkbox"
                  checked={includeNonFixed}
                  onChange={() => setIncludeNonFixed((prev) => !prev)}
                />
                <span>일반</span>
              </label>
            </div>
          </div>
          <div className="rounded-2xl border border-stone-200 bg-white/70 p-3">
            <div className="text-[10px] font-semibold uppercase tracking-[0.25em] text-stone-500">
              선택된 항목 요약
            </div>
            <div className="mt-3 grid gap-3 text-xs text-stone-600">
              {(['income', 'expense', 'saving', 'transfer'] as const).map((kind) => {
                const items = chartDetails[kind];
                return (
                  <div key={kind}>
                    <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-stone-700">
                      <span>{getKindLabel(kind)}</span>
                      <span className="text-stone-500">
                        {items.length === 0 ? '내역 없음' : `${items.length}개`}
                      </span>
                    </div>
                    {items.length === 0 ? (
                      <div className="text-stone-400">표시할 내역이 없습니다.</div>
                    ) : (
                      <div className="grid gap-2">
                        {items.map((item) => (
                          <div
                            key={`${kind}-${item.label}`}
                            className="flex items-center justify-between rounded-xl border border-stone-200 bg-stone-50/80 px-3 py-2"
                          >
                            <span className="truncate">{item.label}</span>
                            <span className="font-semibold text-stone-700">
                              {formatCurrency(item.amount)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  );

  return (
    <div className="dashboard-hud space-y-6">
      <section
        id="summary"
        className="hud-anim hud-panel rounded-3xl border border-stone-200/70 bg-gradient-to-b from-stone-50 to-stone-100/60 p-5 shadow-[0_16px_36px_-30px_rgba(30,30,30,0.4)]"
      >
        <div className="text-sm font-semibold text-stone-700">이번 달 요약</div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="hud-anim hud-metric rounded-2xl border border-emerald-100 bg-emerald-50/70 p-4">
            <div className="text-xs font-semibold text-emerald-700">수입</div>
            <CountUpCurrency
              value={monthStats.income}
              className="hud-number mt-1 text-2xl font-bold text-emerald-800"
            />
          </div>
          <div className="hud-anim hud-metric rounded-2xl border border-rose-100 bg-rose-50/70 p-4">
            <div className="text-xs font-semibold text-rose-700">지출</div>
            <CountUpCurrency
              value={monthStats.expense}
              className="hud-number mt-1 text-2xl font-bold text-rose-800"
            />
          </div>
          <div className="hud-anim hud-metric rounded-2xl border border-amber-100 bg-amber-50/70 p-4">
            <div className="text-xs font-semibold text-amber-700">저축</div>
            <CountUpCurrency
              value={monthStats.saving}
              className="hud-number mt-1 text-2xl font-bold text-amber-800"
            />
          </div>
          <div className="hud-anim hud-metric rounded-2xl border border-sky-100 bg-sky-50/70 p-4">
            <div className="text-xs font-semibold text-sky-700">이동</div>
            <CountUpCurrency
              value={monthStats.transfer}
              className="hud-number mt-1 text-2xl font-bold text-sky-800"
            />
          </div>
        </div>
      </section>
      <div className="grid gap-6 lg:grid-cols-[2fr,1fr]">
        <div className="space-y-6">
          <section
            id="calendar"
            className="hud-anim hud-panel rounded-3xl border border-stone-200/70 bg-gradient-to-b from-stone-50 to-stone-100/60 p-5 shadow-[0_16px_36px_-30px_rgba(30,30,30,0.4)]"
          >
          <div className="hud-calendar-nav flex items-center justify-center gap-3 text-stone-700">
            <button
              type="button"
              onClick={() => {
                setMonthNavFx('prev');
                setCurrentMonth(
                  new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1, 1),
                );
              }}
              className="hud-cal-nav-btn rounded-full border border-stone-200 bg-white/70 px-3 py-1 text-[16px] font-semibold text-stone-600 shadow-sm hover:bg-stone-100"
              aria-label="이전 달"
            >
              ‹
            </button>
            <div className="flex items-center gap-3 rounded-full border border-stone-200 bg-white/70 px-4 py-1.5 text-sm font-semibold text-stone-700 shadow-sm">
              <div className="hud-select-shell relative">
                <select
                  value={currentMonth.getFullYear()}
                  onChange={(event) => handleYearChange(Number(event.target.value))}
                  className="appearance-none bg-transparent pr-6 text-sm font-semibold text-stone-700 focus:outline-none"
                >
                  {years.map((year) => (
                    <option key={year} value={year}>
                      {year}년
                    </option>
                  ))}
                </select>
                <span className="pointer-events-none absolute right-1 top-1/2 -translate-y-1/2 text-[10px] text-stone-400">
                  ▼
                </span>
              </div>
              <div className="h-4 w-px bg-stone-200" />
              <div className="hud-select-shell relative">
                <select
                  value={currentMonth.getMonth()}
                  onChange={(event) => handleMonthChange(Number(event.target.value))}
                  className="appearance-none bg-transparent pr-6 text-sm font-semibold text-stone-700 focus:outline-none"
                >
                  {Array.from({ length: 12 }, (_, idx) => (
                    <option key={idx} value={idx}>
                      {String(idx + 1).padStart(2, '0')}월
                    </option>
                  ))}
                </select>
                <span className="pointer-events-none absolute right-1 top-1/2 -translate-y-1/2 text-[10px] text-stone-400">
                  ▼
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setMonthNavFx('next');
                setCurrentMonth(
                  new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 1),
                );
              }}
              className="hud-cal-nav-btn rounded-full border border-stone-200 bg-white/70 px-3 py-1 text-[16px] font-semibold text-stone-600 shadow-sm hover:bg-stone-100"
              aria-label="다음 달"
            >
              ›
            </button>
          </div>

          <div className="mt-4 grid grid-cols-7 gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-stone-500">
            {['일', '월', '화', '수', '목', '금', '토'].map((day, idx) => (
              <div
                key={day}
                className={`hud-weekday-chip rounded-full bg-white/70 px-2 py-2 text-center shadow-sm ${
                  idx === 0 ? 'text-rose-500' : idx === 6 ? 'text-indigo-500' : ''
                }`}
              >
                {day}
              </div>
            ))}
          </div>
          <div
            className={`hud-calendar-grid mt-3 grid grid-cols-7 gap-2 transition-opacity duration-200 ${
              monthNavFx === 'prev'
                ? 'hud-month-prev'
                : monthNavFx === 'next'
                  ? 'hud-month-next'
                  : monthNavFx === 'jump'
                    ? 'hud-month-jump'
                    : ''
            } ${
              monthFx ? 'opacity-80' : 'opacity-100'
            }`}
          >
            {calendarDays.map(({ date, key }) => {
              const inMonth = date.getMonth() === currentMonth.getMonth();
              const dayKey = formatDateKey(date);
              const dayAmounts = dayAmountByType.get(dayKey) ?? { income: 0, expense: 0, saving: 0 };
              const isSelected = dayKey === selectedKey;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSelectedDate(date)}
                  className={`hud-day min-h-[124px] rounded-2xl border border-stone-200/60 px-2.5 py-2 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-300 ${
                    isSelected
                      ? 'hud-day-selected border-stone-300 bg-stone-200/70 text-stone-900 shadow-sm'
                      : inMonth
                      ? 'bg-white/75 text-stone-700 shadow-sm hover:bg-stone-100/60'
                      : 'bg-white/40 text-stone-400'
                  }`}
                >
                  <div className="text-sm font-semibold tracking-[0.1em]">
                    {String(date.getDate()).padStart(2, '0')}
                  </div>
                  <div className="hud-day-meta mt-2 space-y-0.5 text-[10px] font-semibold text-stone-600">
                    {dayAmounts.income > 0 && (
                      <div className="truncate text-emerald-700">수입 {formatNumber(dayAmounts.income)}</div>
                    )}
                    {dayAmounts.expense > 0 && (
                      <div className="truncate text-rose-700">지출 {formatNumber(dayAmounts.expense)}</div>
                    )}
                    {dayAmounts.saving > 0 && (
                      <div className="truncate text-amber-700">저축 {formatNumber(dayAmounts.saving)}</div>
                    )}
                    {dayAmounts.income === 0 &&
                      dayAmounts.expense === 0 &&
                      dayAmounts.saving === 0 && (
                        <div className="truncate text-stone-400">내역 없음</div>
                      )}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

          {statsSection}

        </div>

        <aside className="space-y-6">
          <section className="hud-anim hud-panel hud-side-panel rounded-2xl border border-stone-200 bg-white/70 p-5 shadow-[0_18px_40px_-32px_rgba(25,25,25,0.4)]">
            <div className="hud-kicker text-[11px] font-semibold uppercase tracking-[0.3em] text-stone-500">
              선택한 날짜
            </div>
            <div className="mt-3 text-lg font-semibold text-stone-800">{selectedKey}</div>
            <div className="mt-4 grid gap-3 text-sm text-stone-600">
              <div className="hud-data-row flex items-center justify-between">
                <span>수입</span>
                <CountUpCurrency value={dayStats.income} className="hud-number font-semibold" />
              </div>
              <div className="hud-data-row flex items-center justify-between">
                <span>지출</span>
                <CountUpCurrency value={dayStats.expense} className="hud-number font-semibold" />
              </div>
              <div className="hud-data-row flex items-center justify-between">
                <span>저축</span>
                <CountUpCurrency value={dayStats.saving} className="hud-number font-semibold" />
              </div>
              <div className="hud-data-row flex items-center justify-between">
                <span>이동</span>
                <CountUpCurrency value={dayStats.transfer} className="hud-number font-semibold" />
              </div>
            </div>
            <div className="mt-4 border-t border-stone-200 pt-3">
              <div className="text-[11px] font-semibold uppercase tracking-[0.25em] text-stone-500">
                일별 거래 요약
              </div>
              {selectedDayTransactions.length === 0 ? (
                <div className="mt-2 text-xs text-stone-400">거래내역이 없습니다.</div>
              ) : (
                <div className="mt-2 space-y-2">
                  {selectedDayTransactions.map((tx) => (
                    <div
                      key={tx.id}
                      className="hud-feed-row flex items-center justify-between rounded-2xl border border-stone-200 bg-stone-50/70 px-3 py-2 text-xs text-stone-600"
                    >
                      <div className="truncate">
                        <span className="font-semibold text-stone-800">
                          {tx.category_name || getKindLabel(tx.category_kind)}
                        </span>
                        <span className="ml-2 text-stone-400">
                          {tx.description || tx.counterparty || tx.note || ''}
                        </span>
                      </div>
                      <span className="font-semibold text-stone-700">
                        {tx.flow === 'out' ? '-' : '+'}
                        {formatCurrency(Math.abs(Number(tx.amount || 0)))}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          <section className="hud-anim hud-panel hud-side-panel rounded-2xl border border-stone-200 bg-white/70 p-5 shadow-[0_18px_40px_-32px_rgba(25,25,25,0.4)]">
            <div className="hud-kicker text-[11px] font-semibold uppercase tracking-[0.25em] text-stone-500">
              이번 달 고정비
            </div>
            <div className="mt-3 text-xs font-semibold text-stone-600">나간 고정비</div>
            {fixedPaid.length === 0 ? (
              <div className="mt-2 text-sm text-stone-400">아직 나간 고정비가 없습니다.</div>
            ) : (
              <div className="mt-2 space-y-2">
                {fixedPaid.slice(0, 6).map((item) => (
                  <div
                    key={`${item.member}-${item.name}`}
                    className="flex items-center justify-between gap-2 text-xs text-stone-600"
                  >
                    <span className="truncate">{item.member} · {item.name}</span>
                    <span className="shrink-0 font-semibold text-stone-700">
                      {formatCurrency(item.amount)}
                    </span>
                  </div>
                ))}
                {fixedPaid.length > 6 && (
                  <div className="text-[11px] text-stone-400">
                    외 {fixedPaid.length - 6}건
                  </div>
                )}
              </div>
            )}
            <div className="mt-4 border-t border-stone-200 pt-3">
              <div className="text-xs font-semibold text-stone-600">안 나간 고정비</div>
              {pendingFixed.length === 0 ? (
                <div className="mt-2 text-sm text-stone-400">모두 나갔습니다.</div>
              ) : (
                <div className="mt-2 space-y-3">
                  {pendingFixed.map((group) => (
                    <div key={String(group.member_id ?? group.member_name)}>
                      <div className="text-[11px] font-semibold text-stone-700">
                        {group.member_name}
                      </div>
                      <div className="mt-1 space-y-1.5">
                        {group.items.map((item) => (
                          <div
                            key={item.category_id}
                            className="hud-data-row flex items-center justify-between gap-2 text-xs text-stone-600"
                          >
                            <span className="truncate">{item.category_name}</span>
                            <span className="shrink-0 font-semibold text-stone-700">
                              {isFiniteNumber(item.last_amount)
                                ? formatCurrency(item.last_amount)
                                : isFiniteNumber(item.amount_min) && isFiniteNumber(item.amount_max)
                                  ? item.amount_min === item.amount_max
                                    ? formatCurrency(item.amount_min)
                                    : `${formatCurrency(item.amount_min)}~${formatCurrency(item.amount_max)}`
                                  : '-'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

        </aside>
      </div>

      {typeof document !== 'undefined' &&
        createPortal(
          <div className="hud-quick-fab hud-quick-fab-main-edge group fixed bottom-6 z-40">
            <button
              type="button"
              className="hud-quick-trigger hud-quick-trigger-btn h-12 w-12 rounded-full border border-stone-200 bg-white/90 text-lg font-bold text-stone-700 shadow-[0_12px_28px_-18px_rgba(15,23,42,0.55)] backdrop-blur transition"
              aria-label="바로가기 메뉴"
              title="바로가기"
            >
              <svg viewBox="0 0 24 24" className="mx-auto h-5 w-5" fill="none" aria-hidden="true">
                <path
                  d="M8 16L16 8M10 8h6v6M6 18h12"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
            <div className="hud-quick-menu hud-quick-menu-panel pointer-events-none absolute bottom-12 right-0 w-[220px] scale-95 space-y-2 rounded-2xl border border-stone-200 bg-white/92 p-3 opacity-0 shadow-[0_20px_38px_-24px_rgba(15,23,42,0.45)] backdrop-blur transition duration-200 group-hover:pointer-events-auto group-hover:scale-100 group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:scale-100 group-focus-within:opacity-100">
              <div className="hud-quick-caption px-1 text-[10px] font-semibold uppercase tracking-[0.22em] text-emerald-700/80">
                Quick Access
              </div>
              <button
                type="button"
                onClick={() => scrollToSection('calendar')}
                className="hud-cta hud-quick-action w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-left text-sm font-semibold text-stone-700 hover:bg-stone-50"
              >
                달력 보기
              </button>
              <button
                type="button"
                onClick={() => navigate('/reports')}
                className="hud-cta hud-quick-action w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-left text-sm font-semibold text-stone-700 hover:bg-stone-50"
              >
                통계 보기
              </button>
              <button
                type="button"
                disabled={!quickMemberId}
                onClick={() => quickMemberId && navigate(`/assets/member/${quickMemberId}`)}
                className="hud-cta hud-quick-action w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-left text-sm font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-50"
              >
                연월별 가계부
              </button>
              <button
                type="button"
                onClick={() => navigate('/transactions/import')}
                className="hud-cta hud-quick-action w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-left text-sm font-semibold text-stone-700 hover:bg-stone-50"
              >
                거래내역 업로드
              </button>
            </div>
          </div>,
          document.body,
        )}

      {loading && <div className="text-sm text-stone-500">대시보드 불러오는 중...</div>}
    </div>
  );
}
