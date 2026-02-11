import express from 'express';
import db from '../db/knex';
import { requireAuth, AuthedRequest } from '../middleware/auth';

const router = express.Router();

type CategoryKind = 'income' | 'expense' | 'saving';
type CategoryType =
  | '식비'
  | '교통비'
  | '주거비'
  | '통신비'
  | '공과금/유틸리티'
  | '카드대금'
  | '급여'
  | '모임비'
  | '구독'
  | '성과금'
  | '명절선물비'
  | '축의금'
  | '신혼여행'
  | '보험료'
  | '의료비/건강비'
  | '교육비'
  | '육아/자녀비'
  | '반려동물비'
  | '저축'
  | '적금'
  | '투자'
  | '결혼자금'
  | '결혼준비자금'
  | '부채상환'
  | '생활용품비'
  | '외식/카페'
  | '카페/간식비'
  | '문화/여가비'
  | '여행비'
  | '구독/멤버십비'
  | '의류/패션'
  | '퍼스널케어(미용/관리)'
  | '경조사/선물비'
  | '기부/후원'
  | '기타/잡비'
  | '기타';

async function getUserIdentity(userId: number) {
  return db('users').select('id', 'user_id', 'is_master').where({ id: userId }).first();
}

async function getHouseholdIdsForUser(userId: number) {
  const user = await getUserIdentity(userId);
  if (!user) return [];
  const rows = await db('household_members')
    .distinct('household_id')
    .where('user_id', user.id)
    .orWhere('user_id', user.user_id);
  return rows.map((row: { household_id: number }) => row.household_id);
}

async function isMasterUser(userId: number) {
  const user = await getUserIdentity(userId);
  return !!user?.is_master;
}

async function isOwnerForHousehold(userId: number, householdId: number) {
  const user = await getUserIdentity(userId);
  if (!user) return false;
  const row = await db('household_members')
    .select('id')
    .where({ household_id: householdId, role: 'owner', is_active: 1 })
    .andWhere(function (this: any) {
      this.where('user_id', user.id).orWhere('user_id', user.user_id);
    })
    .first();
  return !!row;
}

const normalizeKind = (value: unknown): CategoryKind | null => {
  const kind = String(value || '').toLowerCase();
  if (kind === 'income' || kind === 'expense' || kind === 'saving') return kind;
  return null;
};

const CATEGORY_TYPES: CategoryType[] = [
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

const normalizeCategoryType = (value: unknown): CategoryType | null => {
  const raw = String(value || '').trim();
  if (!raw) return null;
  return CATEGORY_TYPES.includes(raw as CategoryType) ? (raw as CategoryType) : null;
};

const CORE_PARENTS = ['수입', '지출', '저축', '이동'];

// GET /api/categories?household_id=1&kind=income
router.get('/', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const householdIds = await getHouseholdIdsForUser(req.user!.id);
    if (householdIds.length === 0) return res.json([]);

    const householdId = req.query.household_id ? Number(req.query.household_id) : null;
    if (householdId && !householdIds.includes(householdId)) {
      return res.status(403).json({ error: 'Forbidden.' });
    }

    const kind = normalizeKind(req.query.kind);

    const memberIdRaw = req.query.member_id ? Number(req.query.member_id) : null;
    let targetHouseholdId = householdId;
    let memberId: number | null = null;

    if (memberIdRaw) {
      const member = await db('household_members')
        .select('id', 'household_id')
        .where({ id: memberIdRaw, is_active: 1 })
        .first();
      if (!member || !householdIds.includes(member.household_id)) {
        return res.status(403).json({ error: 'Forbidden.' });
      }
      if (householdId && member.household_id !== householdId) {
        return res.status(400).json({ error: 'member_id does not match household.' });
      }
      targetHouseholdId = member.household_id;
      memberId = member.id;
    }

    const query = db('categories')
      .select(
        'id',
        'household_id',
        'member_id',
        'parent_id',
        'name',
        'kind',
        'sub_type',
        'category_type',
        'is_fixed',
        'is_active',
        'note',
      )
      .where(function (this: any) {
        if (targetHouseholdId) {
          this.where('household_id', targetHouseholdId).orWhereNull('household_id');
        } else {
          this.whereIn('household_id', householdIds).orWhereNull('household_id');
        }
      })
      .andWhere(function (this: any) {
        if (memberId) {
          this.where('member_id', memberId)
            .orWhereNull('member_id')
            .orWhere(function (this: any) {
              this.whereNull('parent_id').whereIn('name', CORE_PARENTS);
            });
        }
      })
      .andWhere(function (this: any) {
        if (kind) this.where('kind', kind);
      })
      .orderBy('parent_id', 'asc')
      .orderBy('id', 'asc');

    const rows = await query;
    return res.json(rows);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Failed to load categories.' });
  }
});

// POST /api/categories
router.post('/', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const householdId = Number(req.body?.household_id || 0);
    const memberId = req.body?.member_id ? Number(req.body.member_id) : null;
    const nameRaw = String(req.body?.name || '').trim();
    const kindRaw = normalizeKind(req.body?.kind);
    const parentId = req.body?.parent_id ? Number(req.body.parent_id) : null;
    const subTypeRaw = req.body?.sub_type ? String(req.body.sub_type).trim() : '';
    const categoryType = normalizeCategoryType(req.body?.category_type);
    const isFixedRaw = req.body?.is_fixed;
    const isBulkRaw = req.body?.is_bulk;
    const ruleAccountId = req.body?.rule_account_id ? Number(req.body.rule_account_id) : null;
    const ruleAmountMin =
      req.body?.rule_amount_min === null || req.body?.rule_amount_min === ''
        ? null
        : req.body?.rule_amount_min !== undefined
        ? Number(req.body.rule_amount_min)
        : null;
    const ruleAmountMax =
      req.body?.rule_amount_max === null || req.body?.rule_amount_max === ''
        ? null
        : req.body?.rule_amount_max !== undefined
        ? Number(req.body.rule_amount_max)
        : null;
    const ruleDayAnchor =
      req.body?.rule_day_anchor === null || req.body?.rule_day_anchor === ''
        ? null
        : req.body?.rule_day_anchor !== undefined
        ? Number(req.body.rule_day_anchor)
        : null;
    const ruleDayWindow =
      req.body?.rule_day_window === null || req.body?.rule_day_window === ''
        ? null
        : req.body?.rule_day_window !== undefined
        ? Number(req.body.rule_day_window)
        : null;
    const ruleMatchCounterparty =
      req.body?.rule_match_counterparty === null || req.body?.rule_match_counterparty === ''
        ? null
        : req.body?.rule_match_counterparty !== undefined
        ? String(req.body.rule_match_counterparty).trim()
        : null;
    const ruleMatchDescription =
      req.body?.rule_match_description === null || req.body?.rule_match_description === ''
        ? null
        : req.body?.rule_match_description !== undefined
        ? String(req.body.rule_match_description).trim()
        : null;

    if (!householdId) {
      return res.status(400).json({ error: 'household_id required.' });
    }

    const isMaster = await isMasterUser(req.user!.id);
    const isOwner = await isOwnerForHousehold(req.user!.id, householdId);
    if (!isMaster && !isOwner) return res.status(403).json({ error: 'Forbidden.' });

    if (!parentId) {
      return res.status(400).json({ error: 'parent_id required.' });
    }

    const parent = await db('categories')
      .select('id', 'kind', 'household_id', 'parent_id', 'name')
      .where({ id: parentId })
      .first();
    if (!parent || (parent.household_id !== null && parent.household_id !== householdId)) {
      return res.status(400).json({ error: 'Invalid parent_id.' });
    }
    if (parent.parent_id) {
      return res.status(400).json({ error: 'Parent must be top-level.' });
    }
    if (parent.name === '이동') {
      return res.status(400).json({ error: 'Cannot add sub category under 이동.' });
    }
    if (!subTypeRaw) {
      return res.status(400).json({ error: 'sub_type required for sub category.' });
    }
    if (!categoryType) {
      return res.status(400).json({ error: 'category_type required for sub category.' });
    }
    if (!memberId) {
      return res.status(400).json({ error: 'member_id required for sub category.' });
    }

    const member = await db('household_members')
      .select('id', 'household_id')
      .where({ id: memberId, is_active: 1 })
      .first();
    if (!member || member.household_id !== householdId) {
      return res.status(400).json({ error: 'Invalid member_id.' });
    }

    const kind = parent.kind as CategoryKind;
    const name = subTypeRaw;

    const [id] = await db('categories').insert({
      household_id: householdId,
      member_id: memberId,
      parent_id: parentId,
      name,
      kind,
      sub_type: subTypeRaw || null,
      category_type: categoryType,
      is_fixed: isFixedRaw ? 1 : 0,
      is_active: 1,
    });

    const ruleEnabled = !!isFixedRaw || !!isBulkRaw;
    if (ruleEnabled) {
      if (!ruleMatchCounterparty && !ruleMatchDescription) {
        return res.status(400).json({
          error: 'rule_match_counterparty or rule_match_description required.',
        });
      }
      if (ruleAmountMin === null || ruleAmountMax === null) {
        return res
          .status(400)
          .json({ error: 'rule_amount_min and rule_amount_max required.' });
      }
      if (ruleAmountMin > ruleAmountMax) {
        return res.status(400).json({ error: 'rule_amount_min must be <= rule_amount_max.' });
      }

      if (ruleAccountId !== null) {
        const account = await db('accounts')
          .select('id', 'household_id')
          .where({ id: ruleAccountId })
          .first();
        if (!account || account.household_id !== householdId) {
          return res.status(400).json({ error: 'Invalid account for rule.' });
        }
      }

      const flow = kind === 'income' ? 'in' : kind === 'expense' ? 'out' : 'saving';
      await db('transaction_match_rules').insert({
        household_id: householdId,
        member_id: memberId,
        category_id: id,
        account_id: ruleAccountId,
        flow,
        amount_min: ruleAmountMin,
        amount_max: ruleAmountMax,
        day_anchor: null,
        day_window: null,
        match_counterparty: ruleMatchCounterparty,
        match_description: ruleMatchDescription,
        is_active: 1,
      });
    }

    return res.json({ id });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Failed to create category.' });
  }
});

// PATCH /api/categories/:id
router.patch('/:id', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const categoryId = Number(req.params.id);
    if (!categoryId) return res.status(400).json({ error: 'Invalid category id.' });

    const existing = await db('categories')
      .select(
        'id',
        'household_id',
        'kind',
        'parent_id',
        'member_id',
        'sub_type',
        'is_fixed',
        'category_type',
      )
      .where({ id: categoryId })
      .first();
    if (!existing) return res.status(404).json({ error: 'Category not found.' });

    const isMaster = await isMasterUser(req.user!.id);
    const isOwner = await isOwnerForHousehold(req.user!.id, existing.household_id);
    if (!isMaster && !isOwner) return res.status(403).json({ error: 'Forbidden.' });

    const name = req.body?.name ? String(req.body.name).trim() : null;
    const kind = req.body?.kind ? normalizeKind(req.body.kind) : null;
    const parentId =
      req.body?.parent_id === null || req.body?.parent_id === ''
        ? null
        : req.body?.parent_id
        ? Number(req.body.parent_id)
        : undefined;
    const memberId =
      req.body?.member_id === null || req.body?.member_id === ''
        ? null
        : req.body?.member_id
        ? Number(req.body.member_id)
        : undefined;
    const subType =
      req.body?.sub_type === null || req.body?.sub_type === ''
        ? null
        : req.body?.sub_type
        ? String(req.body.sub_type).trim()
        : undefined;
    const categoryType =
      req.body?.category_type === null || req.body?.category_type === ''
        ? null
        : req.body?.category_type
        ? normalizeCategoryType(req.body.category_type)
        : undefined;
    const isFixed =
      req.body?.is_fixed === 0 || req.body?.is_fixed === false ? 0 : req.body?.is_fixed;
    const isBulk =
      req.body?.is_bulk === 0 || req.body?.is_bulk === false ? 0 : req.body?.is_bulk;
    const isActive =
      req.body?.is_active === 0 || req.body?.is_active === false ? 0 : req.body?.is_active;
    const ruleAccountId =
      req.body?.rule_account_id === null || req.body?.rule_account_id === ''
        ? null
        : req.body?.rule_account_id
        ? Number(req.body.rule_account_id)
        : undefined;
    const ruleAmountMin =
      req.body?.rule_amount_min === null || req.body?.rule_amount_min === ''
        ? null
        : req.body?.rule_amount_min !== undefined
        ? Number(req.body.rule_amount_min)
        : undefined;
    const ruleAmountMax =
      req.body?.rule_amount_max === null || req.body?.rule_amount_max === ''
        ? null
        : req.body?.rule_amount_max !== undefined
        ? Number(req.body.rule_amount_max)
        : undefined;
    const ruleDayAnchor =
      req.body?.rule_day_anchor === null || req.body?.rule_day_anchor === ''
        ? null
        : req.body?.rule_day_anchor !== undefined
        ? Number(req.body.rule_day_anchor)
        : undefined;
    const ruleDayWindow =
      req.body?.rule_day_window === null || req.body?.rule_day_window === ''
        ? null
        : req.body?.rule_day_window !== undefined
        ? Number(req.body.rule_day_window)
        : undefined;
    const ruleMatchCounterparty =
      req.body?.rule_match_counterparty === null
        ? null
        : req.body?.rule_match_counterparty === ''
        ? undefined
        : req.body?.rule_match_counterparty !== undefined
        ? String(req.body.rule_match_counterparty).trim()
        : undefined;
    const ruleMatchDescription =
      req.body?.rule_match_description === null
        ? null
        : req.body?.rule_match_description === ''
        ? undefined
        : req.body?.rule_match_description !== undefined
        ? String(req.body.rule_match_description).trim()
        : undefined;

    if (req.body?.kind && !kind) {
      return res.status(400).json({ error: 'Invalid kind.' });
    }
    if (req.body?.category_type && !categoryType) {
      return res.status(400).json({ error: 'Invalid category_type.' });
    }

    const nextParentId = parentId !== undefined ? parentId : existing.parent_id;
    const nextMemberId =
      memberId !== undefined ? memberId : (existing as any).member_id ?? null;

    if (parentId !== undefined) {
      if (parentId === categoryId) {
        return res.status(400).json({ error: 'parent_id cannot be self.' });
      }
      if (parentId) {
        const parent = await db('categories')
          .select('id', 'kind', 'household_id', 'parent_id', 'name')
          .where({ id: parentId })
          .first();
        if (!parent || (parent.household_id !== null && parent.household_id !== existing.household_id)) {
          return res.status(400).json({ error: 'Invalid parent_id.' });
        }
        if (parent.parent_id) {
          return res.status(400).json({ error: 'Parent must be top-level.' });
        }
        if (parent.name === '이동') {
          return res.status(400).json({ error: 'Cannot set 이동 as parent.' });
        }
        const nextKind = kind ?? existing.kind;
        if (parent.kind !== nextKind) {
          return res.status(400).json({ error: 'Parent kind must match.' });
        }
      }
    }

    if (nextParentId && !nextMemberId) {
      return res.status(400).json({ error: 'member_id required for sub category.' });
    }
    if (!nextParentId && nextMemberId) {
      return res.status(400).json({ error: 'member_id must be null for top category.' });
    }
    if (nextMemberId) {
      const member = await db('household_members')
        .select('id', 'household_id')
        .where({ id: nextMemberId, is_active: 1 })
        .first();
      if (!member || member.household_id !== existing.household_id) {
        return res.status(400).json({ error: 'Invalid member_id.' });
      }
    }

    if (kind && kind !== existing.kind) {
      const child = await db('categories')
        .select('id')
        .where({ parent_id: categoryId })
        .first();
      if (child) {
        return res.status(400).json({ error: 'Cannot change kind with children.' });
      }
    }

    const payload: Record<string, any> = {};
    if (name !== null) payload.name = name;
    if (kind) payload.kind = kind;
    if (parentId !== undefined) payload.parent_id = parentId;
    if (memberId !== undefined) payload.member_id = memberId;
    if (subType !== undefined) payload.sub_type = subType;
    if (categoryType !== undefined) payload.category_type = categoryType;
    if (isFixed !== undefined) payload.is_fixed = isFixed ? 1 : 0;
    if (isActive !== undefined) payload.is_active = isActive;

    const nextSubType =
      subType !== undefined ? subType : (existing as any).sub_type ?? null;
    if (nextParentId && !nextSubType) {
      return res.status(400).json({ error: 'sub_type required for sub category.' });
    }
    const nextCategoryType =
      categoryType !== undefined ? categoryType : (existing as any).category_type ?? null;
    if (nextParentId && !nextCategoryType) {
      return res.status(400).json({ error: 'category_type required for sub category.' });
    }

    if (Object.keys(payload).length === 0) {
      return res.status(400).json({ error: 'No changes provided.' });
    }

    await db('categories').where({ id: categoryId }).update(payload);

    const existingRule = await db('transaction_match_rules')
      .select('id', 'account_id', 'match_counterparty', 'match_description')
      .where({
        category_id: categoryId,
        member_id: nextMemberId ?? null,
      })
      .orderBy('id', 'desc')
      .first();

    const fixedValue =
      isFixed !== undefined ? (isFixed ? 1 : 0) : (existing as any).is_fixed ? 1 : 0;
    const bulkValue = isBulk !== undefined ? (isBulk ? 1 : 0) : 0;
    const ruleEnabled = !!fixedValue || !!bulkValue;
    if (ruleEnabled) {
      const nextRuleAccountId =
        ruleAccountId !== undefined ? ruleAccountId : existingRule?.account_id ?? null;

      const hasMatch =
        (ruleMatchCounterparty !== undefined && ruleMatchCounterparty !== null) ||
        (ruleMatchDescription !== undefined && ruleMatchDescription !== null) ||
        !!existingRule?.match_counterparty ||
        !!existingRule?.match_description;
      if (!hasMatch) {
        return res.status(400).json({
          error: 'rule_match_counterparty or rule_match_description required.',
        });
      }
      if (ruleAmountMin === null || ruleAmountMax === null) {
        return res
          .status(400)
          .json({ error: 'rule_amount_min and rule_amount_max required.' });
      }
      if (ruleAmountMin > ruleAmountMax) {
        return res.status(400).json({ error: 'rule_amount_min must be <= rule_amount_max.' });
      }

      if (nextRuleAccountId !== null) {
        const account = await db('accounts')
          .select('id', 'household_id')
          .where({ id: nextRuleAccountId })
          .first();
        if (!account || account.household_id !== existing.household_id) {
          return res.status(400).json({ error: 'Invalid account for rule.' });
        }
      }

      const flow = existing.kind === 'income' ? 'in' : existing.kind === 'expense' ? 'out' : 'saving';
      const rulePayload = {
        household_id: existing.household_id,
        member_id: nextMemberId ?? null,
        category_id: categoryId,
        account_id: nextRuleAccountId,
        flow,
        amount_min: ruleAmountMin,
        amount_max: ruleAmountMax,
        day_anchor: null,
        day_window: null,
        match_counterparty:
          ruleMatchCounterparty !== undefined
            ? ruleMatchCounterparty
            : existingRule?.match_counterparty ?? null,
        match_description:
          ruleMatchDescription !== undefined
            ? ruleMatchDescription
            : existingRule?.match_description ?? null,
        is_active: 1,
      };

      if (existingRule) {
        await db('transaction_match_rules')
          .where({ id: existingRule.id })
          .update(rulePayload);
      } else {
        await db('transaction_match_rules').insert(rulePayload);
      }
    } else if ((isFixed !== undefined && !isFixed) || (isBulk !== undefined && !isBulk)) {
      await db('transaction_match_rules')
        .where({ category_id: categoryId, member_id: nextMemberId ?? null })
        .update({ is_active: 0 });
    }

    return res.json({ ok: true });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Failed to update category.' });
  }
});

// GET /api/categories/:id/rule
router.get('/:id/rule', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const categoryId = Number(req.params.id);
    if (!categoryId) return res.status(400).json({ error: 'Invalid category id.' });

    const category = await db('categories')
      .select('id', 'household_id', 'member_id')
      .where({ id: categoryId })
      .first();
    if (!category) return res.status(404).json({ error: 'Category not found.' });

    const isMaster = await isMasterUser(req.user!.id);
    const isOwner = await isOwnerForHousehold(req.user!.id, category.household_id);
    if (!isMaster && !isOwner) return res.status(403).json({ error: 'Forbidden.' });

    const ruleQuery = db('transaction_match_rules')
      .select(
        'id',
        'account_id',
        'amount_min',
        'amount_max',
        'day_anchor',
        'day_window',
        'match_counterparty',
        'match_description',
        'is_active',
      )
      .where({ category_id: categoryId })
      .orderBy('id', 'desc');

    if (category.member_id !== null && category.member_id !== undefined) {
      ruleQuery.andWhere({ member_id: category.member_id });
    }

    const rule = await ruleQuery.first();

    return res.json(rule || null);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Failed to load rule.' });
  }
});

// DELETE /api/categories/:id (hard delete if safe)
router.delete('/:id', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const categoryId = Number(req.params.id);
    if (!categoryId) return res.status(400).json({ error: 'Invalid category id.' });

    const existing = await db('categories')
      .select('id', 'household_id', 'parent_id')
      .where({ id: categoryId })
      .first();
    if (!existing) return res.status(404).json({ error: 'Category not found.' });

    const isMaster = await isMasterUser(req.user!.id);
    const isOwner = await isOwnerForHousehold(req.user!.id, existing.household_id);
    if (!isMaster && !isOwner) return res.status(403).json({ error: 'Forbidden.' });

    if (!existing.parent_id) {
      return res.status(400).json({ error: 'Top category cannot be deleted.' });
    }

    const child = await db('categories').select('id').where({ parent_id: categoryId }).first();
    if (child) {
      return res.status(400).json({ error: 'Delete child categories first.' });
    }

    const linkedTx = await db('transactions').select('id').where({ category_id: categoryId }).first();
    if (linkedTx) {
      return res.status(400).json({
        error: 'Category is used by transactions. Use delete-with-move endpoint.',
      });
    }

    await db.transaction(async (trx) => {
      await trx('transaction_match_rules').where({ category_id: categoryId }).delete();
      await trx('categories').where({ id: categoryId }).delete();
    });

    return res.json({ ok: true });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Failed to delete category.' });
  }
});

// POST /api/categories/:id/delete-with-move
router.post('/:id/delete-with-move', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const categoryId = Number(req.params.id);
    const targetId = Number(req.body?.target_category_id || 0);
    if (!categoryId || !targetId) {
      return res.status(400).json({ error: 'category_id and target_category_id required.' });
    }

    const category = await db('categories')
      .select('id', 'household_id', 'member_id', 'parent_id', 'kind')
      .where({ id: categoryId })
      .first();
    if (!category) return res.status(404).json({ error: 'Category not found.' });
    if (!category.parent_id) {
      return res.status(400).json({ error: 'Top category cannot be deleted.' });
    }

    const isMaster = await isMasterUser(req.user!.id);
    const isOwner = await isOwnerForHousehold(req.user!.id, category.household_id);
    if (!isMaster && !isOwner) return res.status(403).json({ error: 'Forbidden.' });

    const target = await db('categories')
      .select('id', 'household_id', 'member_id', 'parent_id', 'kind')
      .where({ id: targetId })
      .first();
    if (!target) return res.status(404).json({ error: 'Target category not found.' });
    if (!target.parent_id) {
      return res.status(400).json({ error: 'Target must be a sub category.' });
    }
    if (target.id === category.id) {
      return res.status(400).json({ error: 'Target cannot be same category.' });
    }
    if (target.kind !== category.kind) {
      return res.status(400).json({ error: 'Target kind mismatch.' });
    }
    if (String(target.member_id ?? '') !== String(category.member_id ?? '')) {
      return res.status(400).json({ error: 'Target member mismatch.' });
    }
    if (String(target.household_id ?? '') !== String(category.household_id ?? '')) {
      return res.status(400).json({ error: 'Target household mismatch.' });
    }

    await db.transaction(async (trx) => {
      await trx('transactions')
        .where({ category_id: categoryId })
        .update({ category_id: targetId });

      await trx('transaction_match_rules')
        .where({ category_id: categoryId })
        .update({ is_active: 0 });

      await trx('categories').where({ id: categoryId }).delete();
    });

    return res.json({ ok: true });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Failed to delete category.' });
  }
});

export default router;
