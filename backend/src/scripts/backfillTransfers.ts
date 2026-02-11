import db from '../db/knex';

type Kind = 'income' | 'expense' | 'saving';

type TxRow = {
  id: number;
  household_id: number;
  account_id: number;
  amount: number;
  flow: 'in' | 'out';
  occurred_at: string | Date | number;
  category_name: string | null;
  category_kind: Kind | null;
};

const args = new Set(process.argv.slice(2));
const dryRun = args.has('--dry-run') || !args.has('--apply');
const includeAllIncomeExpense = args.has('--all');
const includeSaving = args.has('--include-saving');
const dayWindowArg = process.argv.find((arg) => arg.startsWith('--day-window='));
const dayWindow = dayWindowArg ? Number(dayWindowArg.split('=')[1]) : 0;
if (!Number.isFinite(dayWindow) || dayWindow < 0 || dayWindow > 3) {
  throw new Error('Invalid --day-window. Use 0~3.');
}

const toDate = (value: unknown) => {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === 'number') {
    const parsedNumber = new Date(value);
    return Number.isNaN(parsedNumber.getTime()) ? null : parsedNumber;
  }
  const text = String(value ?? '').trim();
  if (!text) return null;
  const parsed = new Date(text.replace(' ', 'T'));
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const dayNumber = (date: Date) =>
  Math.floor(new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime() / 86400000);

const amountKey = (value: number) => Number(value).toFixed(2);

const ensureCategory = async (
  payload: {
    household_id: number | null;
    member_id?: number | null;
    parent_id?: number | null;
    name: string;
    kind: Kind;
    sub_type?: string | null;
    category_type?: string | null;
  },
) => {
  const existing = await db('categories')
    .select('id')
    .where({
      household_id: payload.household_id,
      member_id: payload.member_id ?? null,
      parent_id: payload.parent_id ?? null,
      name: payload.name,
      kind: payload.kind,
    })
    .first();
  if (existing) return Number(existing.id);
  const [id] = await db('categories').insert({
    household_id: payload.household_id,
    member_id: payload.member_id ?? null,
    parent_id: payload.parent_id ?? null,
    name: payload.name,
    kind: payload.kind,
    sub_type: payload.sub_type ?? null,
    category_type: payload.category_type ?? null,
    is_active: 1,
  });
  return Number(id);
};

const ensureTransferCategory = async () => {
  return ensureCategory({
    household_id: null,
    member_id: null,
    parent_id: null,
    name: '이동',
    kind: 'saving',
    sub_type: null,
    category_type: null,
  });
};

const isEligibleCategory = (row: TxRow) => {
  if (includeSaving && row.category_kind === 'saving') return true;
  if (includeAllIncomeExpense) {
    return row.category_kind === 'income' || row.category_kind === 'expense';
  }
  return row.category_name === '미분류-수입' || row.category_name === '미분류-지출';
};

async function main() {
  const households = await db('household_members')
    .distinct('household_id')
    .where({ is_active: 1 })
    .orderBy('household_id', 'asc');

  let totalPairs = 0;
  let totalTxUpdates = 0;

  for (const h of households) {
    const householdId = Number(h.household_id);
    if (!householdId) continue;

    const accountRows = await db('accounts as a')
      .select('a.id')
      .where({ 'a.household_id': householdId, 'a.is_active': 1 })
      .whereIn('a.user_id', function (this: any) {
        this.select('user_id')
          .from('household_members')
          .where({ household_id: householdId, is_active: 1 })
          .whereNotNull('user_id');
      });
    const accountIds = accountRows.map((row: any) => Number(row.id)).filter(Boolean);
    if (accountIds.length < 2) continue;

    const rowsRaw = await db('transactions as t')
      .leftJoin('categories as c', 't.category_id', 'c.id')
      .select(
        't.id',
        't.household_id',
        't.account_id',
        't.amount',
        't.flow',
        't.occurred_at',
        'c.name as category_name',
        'c.kind as category_kind',
      )
      .where({ 't.household_id': householdId })
      .whereIn('t.account_id', accountIds)
      .whereIn('t.flow', ['in', 'out'])
      .orderBy('t.occurred_at', 'asc')
      .orderBy('t.id', 'asc');

    const rows = rowsRaw
      .map((row: any) => ({
        ...row,
        amount: Number(row.amount || 0),
      }))
      .filter((row: TxRow) => row.amount > 0 && isEligibleCategory(row));
    if (rows.length === 0) continue;

    const inByAmount = new Map<string, TxRow[]>();
    const outRows: TxRow[] = [];
    for (const row of rows) {
      if (row.flow === 'in') {
        const key = amountKey(row.amount);
        const list = inByAmount.get(key) ?? [];
        list.push(row);
        inByAmount.set(key, list);
      } else {
        outRows.push(row);
      }
    }

    const usedInIds = new Set<number>();
    const usedOutIds = new Set<number>();
    const matchedPairs: Array<{ outTx: TxRow; inTx: TxRow }> = [];

    for (const outTx of outRows) {
      if (usedOutIds.has(outTx.id)) continue;
      const outAt = toDate(outTx.occurred_at);
      if (!outAt) continue;

      const candidates = inByAmount.get(amountKey(outTx.amount)) ?? [];
      let best: TxRow | null = null;
      let bestDistance = Number.POSITIVE_INFINITY;

      for (const inTx of candidates) {
        if (usedInIds.has(inTx.id)) continue;
        if (inTx.account_id === outTx.account_id) continue;
        const inAt = toDate(inTx.occurred_at);
        if (!inAt) continue;
        const dayDiff = Math.abs(dayNumber(outAt) - dayNumber(inAt));
        if (dayDiff > dayWindow) continue;
        const dist = Math.abs(outAt.getTime() - inAt.getTime());
        if (dist < bestDistance || (dist === bestDistance && inTx.id < (best?.id ?? Number.MAX_SAFE_INTEGER))) {
          best = inTx;
          bestDistance = dist;
        }
      }

      if (!best) continue;
      usedOutIds.add(outTx.id);
      usedInIds.add(best.id);
      matchedPairs.push({ outTx, inTx: best });
    }

    if (matchedPairs.length === 0) continue;

    const txIds = matchedPairs.flatMap((pair) => [pair.outTx.id, pair.inTx.id]);
    totalPairs += matchedPairs.length;
    totalTxUpdates += txIds.length;

    if (!dryRun) {
      const transferCategoryId = await ensureTransferCategory();
      await db('transactions').whereIn('id', txIds).update({ category_id: transferCategoryId });
    }

    console.log(
      `[household:${householdId}] pairs=${matchedPairs.length}, tx=${txIds.length}, mode=${
        dryRun ? 'dry-run' : 'apply'
      }`,
    );
  }

  console.log(
    `Done. pairs=${totalPairs}, tx_updates=${totalTxUpdates}, day_window=${dayWindow}, scope=${
      includeSaving
        ? 'including-saving'
        : includeAllIncomeExpense
        ? 'all-income-expense'
        : 'uncategorized-only'
    }, mode=${dryRun ? 'dry-run' : 'apply'}`,
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await db.destroy();
  });
