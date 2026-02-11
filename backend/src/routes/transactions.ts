import express from 'express';
import db from '../db/knex';
import { requireAuth, AuthedRequest } from '../middleware/auth';

const router = express.Router();

type ImportRow = {
  occurred_at: string;
  amount: number;
  counterparty?: string | null;
  description?: string | null;
  user_memo?: string | null;
};

type MatchRule = {
  id: number;
  household_id: number;
  member_id: number | null;
  category_id: number;
  account_id: number | null;
  flow: 'in' | 'out' | 'saving';
  amount_min: number | null;
  amount_max: number | null;
  day_anchor: number | null;
  day_window: number | null;
  match_counterparty?: string | null;
  match_description?: string | null;
};

const CARD_SETTLEMENT_KEYWORDS = [
  '카드대금',
  '카드결제',
  '카드대금결제',
  '카드대금납부',
  '카드청구',
  '신한카드',
];

const normalizeCardText = (value: unknown) =>
  String(value ?? '')
    .replace(/\s+/g, '')
    .toLowerCase();

const isCardSettlementCandidate = (counterparty?: string | null, description?: string | null) => {
  const text = normalizeCardText(`${counterparty ?? ''} ${description ?? ''}`);
  if (!text) return false;
  return CARD_SETTLEMENT_KEYWORDS.some((keyword) => text.includes(normalizeCardText(keyword)));
};

const extractMonthKey = (occurredAt: string) => {
  const trimmed = String(occurredAt || '').trim();
  if (/^\d{4}-\d{2}/.test(trimmed)) return trimmed.slice(0, 7);
  return '';
};

const getPreviousMonthKey = (monthKey: string) => {
  const match = monthKey.match(/^(\d{4})-(\d{2})$/);
  if (!match) return '';
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (!year || !month) return '';
  const date = new Date(year, month - 2, 1);
  const yyyy = String(date.getFullYear()).padStart(4, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  return `${yyyy}-${mm}`;
};

// GET /api/transactions?limit=20
router.get('/', requireAuth, async (req: AuthedRequest, res) => {
  const limit = Number(req.query.limit || 50);
  try {
    // fetch transactions belonging to user or user's household
    const rows = await db('transactions as t')
      .leftJoin('categories as c', 't.category_id', 'c.id')
      .leftJoin('accounts as a', 't.account_id', 'a.id')
      .leftJoin('household_members as hm', 't.member_id', 'hm.id')
      .select(
        't.*',
        'c.name as category_name',
        'c.kind as category_kind',
        'c.category_type as category_type',
        'c.is_fixed as category_is_fixed',
        'a.name as account_name',
        'hm.display_name as member_name',
      )
      .where(function (this: any) {
        this.where('t.user_id', req.user!.id).orWhere('t.household_id', function (this: any) {
          this.select('household_id').from('household_members').where('user_id', req.user!.id);
        });
      })
      .orderBy('t.occurred_at', 'desc')
      .limit(limit);

    return res.json(rows);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'server error' });
  }
});

// POST /api/transactions/bulk-category
router.post('/bulk-category', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const categoryId = Number(req.body?.category_id || 0);
    const ids = Array.isArray(req.body?.transaction_ids)
      ? req.body.transaction_ids.map((value: any) => Number(value)).filter((value: number) => value)
      : [];

    if (!categoryId || ids.length === 0) {
      return res.status(400).json({ error: 'category_id and transaction_ids required.' });
    }

    const category = await db('categories')
      .select('id', 'household_id', 'parent_id', 'name', 'kind')
      .where({ id: categoryId })
      .first();
    if (!category) {
      return res.status(404).json({ error: 'Category not found.' });
    }
    const isTopLevelTransfer = !category.parent_id && category.name === '이동' && category.kind === 'saving';
    if (!category.parent_id && !isTopLevelTransfer) {
      return res.status(400).json({ error: 'Category must be a sub category.' });
    }

    const allowedRows = await db('transactions as t')
      .select('t.id', 't.household_id')
      .whereIn('t.id', ids)
      .andWhere(function (this: any) {
        this.where('t.user_id', req.user!.id).orWhere('t.household_id', function (this: any) {
          this.select('household_id')
            .from('household_members')
            .where('user_id', req.user!.id);
        });
      });

    if (allowedRows.length === 0) {
      return res.status(403).json({ error: 'Forbidden.' });
    }

    if (category.household_id !== null) {
      const invalid = allowedRows.some((row: any) => row.household_id !== category.household_id);
      if (invalid) {
        return res.status(400).json({ error: 'Category household mismatch.' });
      }
    }

    const allowedIds = allowedRows.map((row: any) => row.id);
    await db('transactions').whereIn('id', allowedIds).update({
      category_id: categoryId,
    });

    return res.json({ updated: allowedIds.length });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Failed to update categories.' });
  }
});

// GET /api/transactions/pending-fixed?month=2026-02&household_id=1
router.get('/pending-fixed', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const monthRaw = String(req.query.month || '').trim();
    const monthMatch = monthRaw.match(/^(\d{4})-(\d{2})$/);
    const now = new Date();
    const year = monthMatch ? Number(monthMatch[1]) : now.getFullYear();
    const month = monthMatch ? Number(monthMatch[2]) : now.getMonth() + 1;
    if (month < 1 || month > 12) {
      return res.status(400).json({ error: 'Invalid month.' });
    }

    const requestedHouseholdId = req.query.household_id
      ? Number(req.query.household_id)
      : null;
    const allowedRows = await db('household_members')
      .distinct('household_id')
      .where({ user_id: req.user!.id, is_active: 1 });
    const allowedHouseholdIds = allowedRows.map((row: any) => Number(row.household_id));
    if (allowedHouseholdIds.length === 0) return res.json([]);
    if (requestedHouseholdId && !allowedHouseholdIds.includes(requestedHouseholdId)) {
      return res.status(403).json({ error: 'Forbidden.' });
    }

    const targetHouseholdIds = requestedHouseholdId
      ? [requestedHouseholdId]
      : allowedHouseholdIds;
    const start = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-01 00:00:00`;
    const endDate = new Date(year, month, 0);
    const end = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(
      endDate.getDate(),
    ).padStart(2, '0')} 23:59:59`;

    const fixedCategories = await db('categories as c')
      .leftJoin('household_members as hm', 'c.member_id', 'hm.id')
      .select(
        'c.id',
        'c.household_id',
        'c.member_id',
        'c.name',
        'c.sub_type',
        'c.category_type',
        'hm.display_name as member_name',
      )
      .whereIn('c.household_id', targetHouseholdIds)
      .andWhere({ 'c.is_fixed': 1, 'c.is_active': 1 })
      .whereIn('c.kind', ['expense', 'saving'])
      .whereNotNull('c.parent_id')
      .orderBy('hm.display_name', 'asc')
      .orderBy('c.id', 'asc');

    const prevStartDate = new Date(year, month - 2, 1);
    const prevEndDate = new Date(year, month - 1, 0);
    const prevStart = `${String(prevStartDate.getFullYear()).padStart(4, '0')}-${String(
      prevStartDate.getMonth() + 1,
    ).padStart(2, '0')}-01 00:00:00`;
    const prevEnd = `${String(prevEndDate.getFullYear()).padStart(4, '0')}-${String(
      prevEndDate.getMonth() + 1,
    ).padStart(2, '0')}-${String(prevEndDate.getDate()).padStart(2, '0')} 23:59:59`;

    const pending: Array<{
      member_id: number | null;
      member_name: string;
      category_id: number;
      category_name: string;
      category_type: string | null;
      amount_min: number | null;
      amount_max: number | null;
      last_amount: number | null;
      due_day: number | null;
    }> = [];

    for (const cat of fixedCategories) {
      const exists = await db('transactions')
        .select('id')
        .where({ household_id: cat.household_id, category_id: cat.id })
        .whereBetween('occurred_at', [start, end])
        .first();
      if (exists) continue;

      const rule = await db('transaction_match_rules')
        .select('amount_min', 'amount_max', 'day_anchor')
        .where({ category_id: cat.id, is_active: 1 })
        .orderBy('id', 'desc')
        .first();

      const lastTx = await db('transactions')
        .select('amount')
        .where({ household_id: cat.household_id, category_id: cat.id })
        .whereBetween('occurred_at', [prevStart, prevEnd])
        .orderBy('occurred_at', 'desc')
        .first();

      pending.push({
        member_id: cat.member_id ? Number(cat.member_id) : null,
        member_name: String(cat.member_name || '미지정'),
        category_id: Number(cat.id),
        category_name: String(cat.sub_type || cat.name),
        category_type: cat.category_type ? String(cat.category_type) : null,
        amount_min: rule?.amount_min !== null && rule?.amount_min !== undefined ? Number(rule.amount_min) : null,
        amount_max: rule?.amount_max !== null && rule?.amount_max !== undefined ? Number(rule.amount_max) : null,
        last_amount: lastTx?.amount !== null && lastTx?.amount !== undefined ? Number(lastTx.amount) : null,
        due_day: rule?.day_anchor !== null && rule?.day_anchor !== undefined ? Number(rule.day_anchor) : null,
      });
    }

    const grouped = new Map<number | null, { member_id: number | null; member_name: string; items: typeof pending }>();
    for (const item of pending) {
      const key = item.member_id ?? -1;
      const existing = grouped.get(key);
      if (existing) {
        existing.items.push(item);
        continue;
      }
      grouped.set(key, {
        member_id: item.member_id,
        member_name: item.member_name,
        items: [item],
      });
    }

    return res.json(Array.from(grouped.values()));
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Failed to load pending fixed items.' });
  }
});

// POST /api/transactions/sync-categories
router.post('/sync-categories', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const memberId = Number(req.body?.member_id || 0);
    const accountId = req.body?.account_id ? Number(req.body.account_id) : null;
    if (!memberId) {
      return res.status(400).json({ error: 'member_id required.' });
    }

    const member = await db('household_members')
      .select('id', 'household_id', 'user_id')
      .where({ id: memberId, is_active: 1 })
      .first();
    if (!member) return res.status(404).json({ error: 'Member not found.' });

    const me = await db('users')
      .select('id', 'user_id', 'is_master')
      .where({ id: req.user!.id })
      .first();
    if (!me) return res.status(404).json({ error: 'User not found.' });

    const isOwner = await db('household_members')
      .select('id')
      .where({ household_id: member.household_id, role: 'owner', is_active: 1 })
      .andWhere(function (this: any) {
        this.where('user_id', me.id).orWhere('user_id', me.user_id);
      })
      .first();
    const isSelf =
      !!member.user_id && (member.user_id === me.id || member.user_id === me.user_id);
    if (!me.is_master && !isOwner && !isSelf) {
      return res.status(403).json({ error: 'Forbidden.' });
    }

    const accountsQuery = db('accounts')
      .select('id')
      .where({
        household_id: member.household_id,
        user_id: member.user_id,
        is_active: 1,
      });
    if (accountId) accountsQuery.andWhere({ id: accountId });
    const targetAccounts = await accountsQuery;
    const targetAccountIds = targetAccounts.map((row: any) => Number(row.id));
    if (targetAccountIds.length === 0) {
      return res.status(400).json({ error: 'No accounts to sync.' });
    }

    const registeredAccountRows = await db('accounts as a')
      .select('a.id')
      .where({
        'a.household_id': member.household_id,
        'a.is_active': 1,
      })
      .whereIn('a.user_id', function (this: any) {
        this.select('user_id')
          .from('household_members')
          .where({ household_id: member.household_id, is_active: 1 })
          .whereNotNull('user_id');
      });
    const registeredAccountIds = registeredAccountRows.map((row: any) => Number(row.id));

    const cardAccountRows = await db('accounts')
      .select('id')
      .where({ household_id: member.household_id, is_active: 1 })
      .andWhere(function (this: any) {
        this.where('account_type', 'card')
          .orWhere('bank_name', 'like', '%카드%')
          .orWhere('name', 'like', '%카드%');
      });
    const cardAccountIds = cardAccountRows.map((row: any) => Number(row.id));
    const cardAccountIdSet = new Set<number>(cardAccountIds);

    const cardMonthSet = new Set<string>();
    if (cardAccountIds.length > 0) {
      const cardTxRows = await db('transactions')
        .select('occurred_at')
        .where({ household_id: member.household_id })
        .whereIn('account_id', cardAccountIds);
      for (const row of cardTxRows) {
        const month = extractMonthKey(String(row.occurred_at || ''));
        if (month) cardMonthSet.add(month);
      }
    }

    const transferCategory = await db('categories')
      .select('id')
      .where({
        household_id: null,
        member_id: null,
        parent_id: null,
        name: '이동',
        kind: 'saving',
      })
      .orderBy('id', 'asc')
      .first();
    if (!transferCategory) {
      return res.status(400).json({ error: 'Transfer category not found.' });
    }

    const txRows = await db('transactions as t')
      .select(
        't.id',
        't.account_id',
        't.member_id',
        't.category_id',
        't.flow',
        't.amount',
        't.occurred_at',
        't.counterparty',
        't.description',
      )
      .where({ household_id: member.household_id })
      .whereIn('account_id', targetAccountIds)
      .orderBy('occurred_at', 'asc')
      .orderBy('id', 'asc');

    if (txRows.length === 0) {
      return res.json({ total: 0, updated: 0, transfer_count: 0, matched_count: 0 });
    }

    const matchRulesRaw: MatchRule[] = await db('transaction_match_rules')
      .select(
        'id',
        'household_id',
        'member_id',
        'category_id',
        'account_id',
        'flow',
        'amount_min',
        'amount_max',
        'day_anchor',
        'day_window',
        'match_counterparty',
        'match_description',
      )
      .where({ household_id: member.household_id, is_active: 1 })
      .andWhere(function (this: any) {
        this.whereIn('account_id', targetAccountIds).orWhereNull('account_id');
      });
    const matchRules = matchRulesRaw.map((rule) => ({
      ...rule,
      amount_min: rule.amount_min !== null ? Number(rule.amount_min) : null,
      amount_max: rule.amount_max !== null ? Number(rule.amount_max) : null,
      day_anchor: rule.day_anchor !== null ? Number(rule.day_anchor) : null,
      day_window: rule.day_window !== null ? Number(rule.day_window) : null,
      match_counterparty: rule.match_counterparty ?? null,
      match_description: rule.match_description ?? null,
    }));

    const updates: Array<{ id: number; category_id: number }> = [];
    let transferCount = 0;
    let matchedCount = 0;
    const transferCategoryId = Number(transferCategory.id);

    for (const tx of txRows) {
      const occurredAt = normalizeOccurredAt(tx.occurred_at);
      if (!occurredAt) continue;
      const day = occurredAt.slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
      const monthKey = occurredAt.slice(0, 7);
      const prevMonthKey = getPreviousMonthKey(monthKey);

      const oppositeFlow = tx.flow === 'in' ? 'out' : 'in';
      const transferPair = await db('transactions')
        .select('id')
        .where({
          household_id: member.household_id,
          flow: oppositeFlow,
          amount: tx.amount,
        })
        .whereIn('account_id', registeredAccountIds)
        .whereNot('account_id', tx.account_id)
        .whereNot('id', tx.id)
        .whereBetween('occurred_at', [`${day} 00:00:00`, `${day} 23:59:59`])
        .orderBy('id', 'desc')
        .first();

      if (transferPair) {
        if (Number(tx.category_id) !== transferCategoryId) {
          updates.push({ id: Number(tx.id), category_id: transferCategoryId });
          transferCount += 1;
        }
        continue;
      }

      const isCardSettlement =
        tx.flow === 'out' &&
        !cardAccountIdSet.has(Number(tx.account_id)) &&
        (cardMonthSet.has(monthKey) || (prevMonthKey && cardMonthSet.has(prevMonthKey))) &&
        isCardSettlementCandidate(tx.counterparty, tx.description);
      if (isCardSettlement) {
        if (Number(tx.category_id) !== transferCategoryId) {
          updates.push({ id: Number(tx.id), category_id: transferCategoryId });
          transferCount += 1;
        }
        continue;
      }

      const matchedRule = pickMatchRule(
        matchRules,
        {
          flow: tx.flow,
          amount: Number(tx.amount || 0),
          occurred_at: occurredAt,
          counterparty: tx.counterparty,
          description: tx.description,
        },
        Number(tx.account_id),
        tx.member_id ? Number(tx.member_id) : memberId,
      );
      if (matchedRule && Number(tx.category_id) !== Number(matchedRule.category_id)) {
        updates.push({ id: Number(tx.id), category_id: Number(matchedRule.category_id) });
        matchedCount += 1;
      }
    }

    for (const item of updates) {
      await db('transactions').where({ id: item.id }).update({ category_id: item.category_id });
    }

    return res.json({
      total: txRows.length,
      updated: updates.length,
      transfer_count: transferCount,
      matched_count: matchedCount,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Failed to sync categories.' });
  }
});

const formatDateTime = (date: Date) => {
  const yyyy = String(date.getFullYear()).padStart(4, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${min}:${ss}`;
};

const normalizeOccurredAt = (value: unknown) => {
  if (!value) return '';
  if (value instanceof Date) return formatDateTime(value);
  const trimmed = String(value).trim();
  if (!trimmed) return '';
  if (/^\d{10,13}$/.test(trimmed)) {
    const num = Number(trimmed);
    const ms = trimmed.length === 10 ? num * 1000 : num;
    if (Number.isFinite(ms)) return formatDateTime(new Date(ms));
  }
  const isoMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/);
  if (isoMatch) return `${isoMatch[1]} ${isoMatch[2]}`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return `${trimmed} 00:00:00`;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(trimmed)) return `${trimmed}:00`;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(trimmed)) return trimmed;
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) return formatDateTime(parsed);
  return '';
};

const daysInMonth = (date: Date) => {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
};

const isDayInWindow = (date: Date, anchor: number, window: number) => {
  if (!anchor || window < 0) return false;
  const maxDay = daysInMonth(date);
  const day = date.getDate();
  const normalizedAnchor = Math.min(anchor, maxDay);
  const start = normalizedAnchor - window;
  const end = normalizedAnchor + window;
  if (start >= 1 && end <= maxDay) {
    return day >= start && day <= end;
  }
  if (start < 1) {
    const wrapStart = maxDay + start;
    return day >= wrapStart || day <= end;
  }
  if (end > maxDay) {
    const wrapEnd = end - maxDay;
    return day >= start || day <= wrapEnd;
  }
  return false;
};

const pickMatchRule = (
  rules: MatchRule[],
  row: {
    flow: 'in' | 'out';
    amount: number;
    occurred_at: string;
    counterparty?: string | null;
    description?: string | null;
  },
  accountId: number,
  memberId: number | null,
) => {
  const splitLikeKeywords = (value: string | null | undefined) =>
    String(value ?? '')
      .toLowerCase()
      .split(/[,\uFF0C]/)
      .map((token) => token.trim())
      .filter(Boolean);

  const occurred = new Date(row.occurred_at.replace(' ', 'T'));
  const counterparty = String(row.counterparty ?? '').toLowerCase();
  const description = String(row.description ?? '').toLowerCase();
  const matches = rules.filter((rule) => {
    if (rule.flow !== row.flow) return false;
    if (rule.member_id && memberId && rule.member_id !== memberId) return false;
    if (rule.member_id && !memberId) return false;
    if (rule.amount_min !== null && row.amount < rule.amount_min) return false;
    if (rule.amount_max !== null && row.amount > rule.amount_max) return false;
    if (rule.day_anchor) {
      const window = rule.day_window ?? 3;
      if (!isDayInWindow(occurred, rule.day_anchor, window)) return false;
    }
    if (rule.match_counterparty || rule.match_description) {
      const hasCounterparty = counterparty.length > 0;
      const hasDescription = description.length > 0;
      let matched = false;
      if (rule.match_counterparty && hasCounterparty) {
        const needles = splitLikeKeywords(rule.match_counterparty);
        matched = needles.some((needle) => counterparty.includes(needle));
      }
      if (!matched && rule.match_description && hasDescription) {
        const needle = String(rule.match_description).toLowerCase();
        matched = description.includes(needle);
      }
      if (!matched) return false;
    }
    return true;
  });

  if (matches.length === 0) return null;
  return matches.sort((a, b) => {
    const aMember = a.member_id ? 1 : 0;
    const bMember = b.member_id ? 1 : 0;
    if (aMember !== bMember) return bMember - aMember;
    const aAccount = a.account_id ? (a.account_id === accountId ? 2 : 1) : 0;
    const bAccount = b.account_id ? (b.account_id === accountId ? 2 : 1) : 0;
    if (aAccount !== bAccount) return bAccount - aAccount;
    const aRange =
      a.amount_min !== null && a.amount_max !== null ? a.amount_max - a.amount_min : 999999999;
    const bRange =
      b.amount_min !== null && b.amount_max !== null ? b.amount_max - b.amount_min : 999999999;
    if (aRange !== bRange) return aRange - bRange;
    const aWindow = a.day_window ?? 3;
    const bWindow = b.day_window ?? 3;
    return aWindow - bWindow;
  })[0];
};

// PATCH /api/transactions/:id
router.patch('/:id', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const txId = Number(req.params.id);
    if (!txId) return res.status(400).json({ error: 'Invalid transaction id.' });

    const row = await db('transactions')
      .select('id', 'user_id', 'household_id')
      .where({ id: txId })
      .first();
    if (!row) return res.status(404).json({ error: 'Transaction not found.' });

    const allowed = await db('household_members')
      .select('id')
      .where({ household_id: row.household_id, is_active: 1 })
      .andWhere(function (this: any) {
        this.where('user_id', req.user!.id);
      })
      .first();

    if (row.user_id !== req.user!.id && !allowed) {
      return res.status(403).json({ error: 'Forbidden.' });
    }

    const userMemo =
      req.body?.user_memo === null || req.body?.user_memo === ''
        ? null
        : req.body?.user_memo
        ? String(req.body.user_memo)
        : undefined;

    if (userMemo === undefined) {
      return res.status(400).json({ error: 'user_memo required.' });
    }

    await db('transactions').where({ id: txId }).update({
      user_memo: userMemo,
    });

    return res.json({ ok: true });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Failed to update transaction.' });
  }
});

// DELETE /api/transactions/:id
router.delete('/:id', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const txId = Number(req.params.id);
    if (!txId) return res.status(400).json({ error: 'Invalid transaction id.' });

    const row = await db('transactions')
      .select('id', 'user_id', 'household_id')
      .where({ id: txId })
      .first();
    if (!row) return res.status(404).json({ error: 'Transaction not found.' });

    const allowed = await db('household_members')
      .select('id')
      .where({ household_id: row.household_id, is_active: 1 })
      .andWhere(function (this: any) {
        this.where('user_id', req.user!.id);
      })
      .first();

    if (row.user_id !== req.user!.id && !allowed) {
      return res.status(403).json({ error: 'Forbidden.' });
    }

    await db('transactions').where({ id: txId }).delete();
    return res.json({ ok: true });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Failed to delete transaction.' });
  }
});

// POST /api/transactions/import?dry_run=1
router.post('/import', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const dryRun = String(req.query.dry_run || '') === '1';
    const accountId = Number(req.body.account_id || 0);
    const memberId = req.body.member_id ? Number(req.body.member_id) : null;
    const rows = Array.isArray(req.body.rows) ? (req.body.rows as ImportRow[]) : [];
    if (!accountId || rows.length === 0) {
      return res.status(400).json({ error: 'Missing account_id or rows.' });
    }

    const account = await db('accounts')
      .select('id', 'user_id', 'household_id')
      .where({ id: accountId })
      .first();
    if (!account) return res.status(404).json({ error: 'Account not found.' });

    const isOwner = await db('household_members')
      .select('id')
      .where({ household_id: account.household_id, role: 'owner', is_active: 1 })
      .andWhere({ user_id: req.user!.id })
      .first();
    const isMaster = await db('users').select('is_master').where({ id: req.user!.id }).first();
    if (!isOwner && !isMaster?.is_master && account.user_id !== req.user!.id) {
      return res.status(403).json({ error: 'Forbidden.' });
    }

    const ensureCategory = async (
      kind: 'income' | 'expense' | 'saving',
      targetMemberId: number | null,
    ) => {
      const parentName = kind === 'income' ? '수입' : kind === 'expense' ? '지출' : '저축';
      let parent = await db('categories')
        .select('id')
        .where({ household_id: null, parent_id: null, kind })
        .first();
      if (!parent) {
        const [parentId] = await db('categories').insert({
          household_id: null,
          parent_id: null,
          name: parentName,
          kind,
          is_active: 1,
        });
        parent = { id: parentId };
      }
      const subName =
        kind === 'income' ? '미분류-수입' : kind === 'expense' ? '미분류-지출' : '이동';
      const subMemberId = kind === 'saving' ? null : targetMemberId;
      if (!subMemberId && kind !== 'saving') return parent.id;
      const subHouseholdId = kind === 'saving' ? null : account.household_id;
      const existing = await db('categories')
        .select('id')
        .where({
          household_id: subHouseholdId,
          member_id: subMemberId,
          parent_id: parent.id,
          name: subName,
          kind,
        })
        .first();
      if (existing) return existing.id;
      const [id] = await db('categories').insert({
        household_id: subHouseholdId,
        member_id: subMemberId,
        parent_id: parent.id,
        name: subName,
        kind,
        sub_type: subName,
        category_type: kind === 'saving' ? '저축' : null,
        is_active: 1,
      });
      return id;
    };

    const ensureTransferCategory = async () => {
      const existing = await db('categories')
        .select('id')
        .where({
          household_id: null,
          member_id: null,
          parent_id: null,
          name: '이동',
          kind: 'saving',
        })
        .first();
      if (existing) return Number(existing.id);
      const [id] = await db('categories').insert({
        household_id: null,
        member_id: null,
        parent_id: null,
        name: '이동',
        kind: 'saving',
        sub_type: null,
        category_type: null,
        is_active: 1,
      });
      return Number(id);
    };

    const registeredAccountRows = await db('accounts as a')
      .select('a.id')
      .where({
        'a.household_id': account.household_id,
        'a.is_active': 1,
      })
      .whereIn('a.user_id', function (this: any) {
        this.select('user_id')
          .from('household_members')
          .where({
            household_id: account.household_id,
            is_active: 1,
          })
          .whereNotNull('user_id');
      });
    const registeredAccountIds = registeredAccountRows.map((row: any) => Number(row.id));
    const registeredAccountSet = new Set<number>(registeredAccountIds);

    const cardAccountRows = await db('accounts')
      .select('id')
      .where({ household_id: account.household_id, is_active: 1 })
      .andWhere(function (this: any) {
        this.where('account_type', 'card')
          .orWhere('bank_name', 'like', '%카드%')
          .orWhere('name', 'like', '%카드%');
      });
    const cardAccountIds = cardAccountRows.map((row: any) => Number(row.id));
    const cardAccountIdSet = new Set<number>(cardAccountIds);

    const cardMonthSet = new Set<string>();
    if (cardAccountIds.length > 0) {
      const cardTxRows = await db('transactions')
        .select('occurred_at')
        .where({ household_id: account.household_id })
        .whereIn('account_id', cardAccountIds);
      for (const row of cardTxRows) {
        const month = extractMonthKey(String(row.occurred_at || ''));
        if (month) cardMonthSet.add(month);
      }
    }

    const findInternalTransfer = async (row: { occurred_at: string; amount: number; flow: 'in' | 'out' }) => {
      if (!registeredAccountSet.has(accountId)) return null;
      if (registeredAccountIds.length < 2) return null;
      const day = row.occurred_at.slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
      const oppositeFlow = row.flow === 'in' ? 'out' : 'in';
      return db('transactions as t')
        .select('t.id')
        .where({
          't.household_id': account.household_id,
          't.flow': oppositeFlow,
          't.amount': row.amount,
        })
        .whereIn('t.account_id', registeredAccountIds)
        .whereNot('t.account_id', accountId)
        .whereBetween('t.occurred_at', [`${day} 00:00:00`, `${day} 23:59:59`])
        .orderBy('t.id', 'desc')
        .first();
    };

    const normalized = rows
      .map((row) => {
        const occurredAt = normalizeOccurredAt(String(row.occurred_at || ''));
        const amountRaw = Number(row.amount || 0);
        if (!occurredAt || !Number.isFinite(amountRaw) || amountRaw === 0) return null;
        const flow = amountRaw >= 0 ? 'in' : 'out';
        const amount = Math.abs(amountRaw);
        return {
          occurred_at: occurredAt,
          amount,
          flow,
          counterparty: row.counterparty ? String(row.counterparty) : null,
          description: row.description ? String(row.description) : null,
          user_memo: row.user_memo ? String(row.user_memo) : null,
        };
      })
      .filter((row): row is NonNullable<typeof row> => !!row);

    if (normalized.length === 0) {
      return res.status(400).json({ error: 'No valid rows to import.' });
    }

    const matchRulesRaw: MatchRule[] = await db('transaction_match_rules')
      .select(
        'id',
        'household_id',
        'member_id',
        'category_id',
        'account_id',
        'flow',
        'amount_min',
        'amount_max',
        'day_anchor',
        'day_window',
        'match_counterparty',
        'match_description',
      )
      .where({ household_id: account.household_id, is_active: 1 })
      .andWhere(function (this: any) {
        this.where('account_id', accountId).orWhereNull('account_id');
      });
    const matchRules = matchRulesRaw.map((rule) => ({
      ...rule,
      amount_min: rule.amount_min !== null ? Number(rule.amount_min) : null,
      amount_max: rule.amount_max !== null ? Number(rule.amount_max) : null,
      day_anchor: rule.day_anchor !== null ? Number(rule.day_anchor) : null,
      day_window: rule.day_window !== null ? Number(rule.day_window) : null,
      match_counterparty: rule.match_counterparty ?? null,
      match_description: rule.match_description ?? null,
    }));

    const dates = Array.from(new Set(normalized.map((row) => row.occurred_at)));
    const existingRows = await db('transactions')
      .select('occurred_at', 'amount', 'flow')
      .where({ account_id: accountId })
      .whereIn('occurred_at', dates);

    const existingKeys = new Set(
      existingRows.map((row: any) => {
        const occurredAt = normalizeOccurredAt(String(row.occurred_at || ''));
        const amount = Number(row.amount || 0).toFixed(2);
        const flow = String(row.flow || '');
        return `${occurredAt}|${flow}|${amount}`;
      }),
    );

    const duplicates: ImportRow[] = [];
    const toInsert: typeof normalized = [];
    const seenKeys = new Set<string>();
    for (const row of normalized) {
      const key = `${row.occurred_at}|${row.flow}|${Number(row.amount).toFixed(2)}`;
      if (seenKeys.has(key) || existingKeys.has(key)) {
        duplicates.push({
          occurred_at: row.occurred_at,
          amount: row.flow === 'out' ? -row.amount : row.amount,
          counterparty: row.counterparty,
          description: row.description,
          user_memo: row.user_memo,
        });
        continue;
      }
      seenKeys.add(key);
      toInsert.push(row);
    }

    if (dryRun) {
      const matchedPreview: ImportRow[] = [];
      const transferPreview: ImportRow[] = [];
      let matchedCount = 0;
      let transferCount = 0;
      for (const row of toInsert) {
        const transferTx = await findInternalTransfer(row);
        if (transferTx) {
          transferCount += 1;
          if (transferPreview.length < 20) {
            transferPreview.push({
              occurred_at: row.occurred_at,
              amount: row.flow === 'out' ? -row.amount : row.amount,
              counterparty: row.counterparty,
              description: row.description,
              user_memo: row.user_memo,
            });
          }
          continue;
        }
        const monthKey = extractMonthKey(row.occurred_at);
        const prevMonthKey = getPreviousMonthKey(monthKey);
        const isCardSettlement =
          row.flow === 'out' &&
          !cardAccountIdSet.has(accountId) &&
          (cardMonthSet.has(monthKey) || (prevMonthKey && cardMonthSet.has(prevMonthKey))) &&
          isCardSettlementCandidate(row.counterparty, row.description);
        if (isCardSettlement) {
          transferCount += 1;
          if (transferPreview.length < 20) {
            transferPreview.push({
              occurred_at: row.occurred_at,
              amount: row.flow === 'out' ? -row.amount : row.amount,
              counterparty: row.counterparty,
              description: row.description,
              user_memo: row.user_memo,
            });
          }
          continue;
        }
        const matchedRule = pickMatchRule(matchRules, row, accountId, memberId);
        if (matchedRule) {
          matchedCount += 1;
          if (matchedPreview.length < 20) {
            matchedPreview.push({
              occurred_at: row.occurred_at,
              amount: row.flow === 'out' ? -row.amount : row.amount,
              counterparty: row.counterparty,
              description: row.description,
              user_memo: row.user_memo,
            });
          }
        }
      }

      return res.json({
        total: normalized.length,
        duplicates,
        to_insert: toInsert.length,
        matched_count: matchedCount,
        matched_preview: matchedPreview,
        transfer_count: transferCount,
        transfer_preview: transferPreview,
      });
    }

    let inserted = 0;
    let matchedCount = 0;
    let transferCount = 0;
    let transferCategoryId: number | null = null;
    const getTransferCategoryId = async () => {
      if (transferCategoryId) return transferCategoryId;
      transferCategoryId = await ensureTransferCategory();
      return transferCategoryId;
    };
    for (const row of toInsert) {
      const exists = await db('transactions')
        .select('id')
        .where({
          account_id: accountId,
          occurred_at: row.occurred_at,
          amount: row.amount,
          flow: row.flow,
        })
        .first();
      if (exists) {
        duplicates.push({
          occurred_at: row.occurred_at,
          amount: row.flow === 'out' ? -row.amount : row.amount,
          counterparty: row.counterparty,
          description: row.description,
          user_memo: row.user_memo,
        });
        continue;
      }
      const transferTx = await findInternalTransfer(row);
      let categoryId: number;
      if (transferTx) {
        categoryId = await getTransferCategoryId();
        transferCount += 1;
        await db('transactions').where({ id: transferTx.id }).update({ category_id: categoryId });
      } else {
        const monthKey = extractMonthKey(row.occurred_at);
        const prevMonthKey = getPreviousMonthKey(monthKey);
        const isCardSettlement =
          row.flow === 'out' &&
          !cardAccountIdSet.has(accountId) &&
          (cardMonthSet.has(monthKey) || (prevMonthKey && cardMonthSet.has(prevMonthKey))) &&
          isCardSettlementCandidate(row.counterparty, row.description);
        if (isCardSettlement) {
          categoryId = await getTransferCategoryId();
          transferCount += 1;
        } else {
          const matchedRule = pickMatchRule(matchRules, row, accountId, memberId);
          categoryId = matchedRule
            ? matchedRule.category_id
            : await ensureCategory(row.flow === 'in' ? 'income' : 'expense', memberId);
          if (matchedRule) matchedCount += 1;
        }
      }
      await db('transactions').insert({
        user_id: account.user_id,
        household_id: account.household_id,
        member_id: memberId,
        account_id: accountId,
        category_id: categoryId,
        amount: row.amount,
        flow: row.flow,
        occurred_at: row.occurred_at,
        counterparty: row.counterparty,
        description: row.description,
        user_memo: row.user_memo,
        metadata: JSON.stringify({ source: 'import' }),
      });
      inserted += 1;
    }

    return res.json({
      total: normalized.length,
      inserted,
      duplicates,
      matched_count: matchedCount,
      transfer_count: transferCount,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Failed to import transactions.' });
  }
});

export default router;
