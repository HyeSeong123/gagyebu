import db from './knex';

async function migrate() {
  console.log('Running migrations...');

  const ensureGlobalCategory = async (payload: {
    household_id: number | null;
    member_id?: number | null;
    parent_id?: number | null;
    name: string;
    kind: 'income' | 'expense' | 'saving';
    sub_type?: string | null;
    category_type?: string | null;
    is_active?: number;
  }) => {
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
    if (existing) return existing.id as number;
    const [id] = await db('categories').insert({
      household_id: payload.household_id,
      member_id: payload.member_id ?? null,
      parent_id: payload.parent_id ?? null,
      name: payload.name,
      kind: payload.kind,
      sub_type: payload.sub_type ?? null,
      category_type: payload.category_type ?? null,
      is_active: payload.is_active ?? 1,
    });
    return id as number;
  };

  // Users
  const hasUsers = await db.schema.hasTable('users');
  if (!hasUsers) {
    await db.schema.createTable('users', (t) => {
      t.increments('id').primary();
      t.string('user_id', 255).notNullable().unique();
      t.string('password', 255).notNullable();
      t.string('full_name', 100);
      t.boolean('is_active').defaultTo(true);
      t.boolean('is_master').defaultTo(false);
      t.dateTime('last_login').nullable();
      t.dateTime('REG_DT').defaultTo(db.fn.now());
      t.dateTime('UPD_DT').defaultTo(db.fn.now());
      t.dateTime('DEL_DT').nullable();
    });
    console.log('Created table users');
  } else {
    const hasIsMaster = await db.schema.hasColumn('users', 'is_master');
    if (!hasIsMaster) {
      await db.schema.alterTable('users', (t) => {
        t.boolean('is_master').defaultTo(false);
      });
      console.log('Added column users.is_master');
    }
  }

  // Households
  const hasHouseholds = await db.schema.hasTable('households');
  if (!hasHouseholds) {
    await db.schema.createTable('households', (t) => {
      t.increments('id').primary();
      t.string('name', 150).notNullable();
      t.string('timezone', 50).defaultTo('Asia/Seoul');
      t.dateTime('REG_DT').defaultTo(db.fn.now());
      t.dateTime('UPD_DT').defaultTo(db.fn.now());
      t.dateTime('DEL_DT').nullable();
    });
    console.log('Created table households');
  }

  // household_members
  const hasMembers = await db.schema.hasTable('household_members');
  if (!hasMembers) {
    await db.schema.createTable('household_members', (t) => {
      t.increments('id').primary();
      t.integer('household_id').unsigned().notNullable();
      t.integer('user_id').unsigned().nullable();
      t.string('display_name', 100).notNullable();
      t.enu('role', ['owner', 'member']).defaultTo('member');
      t.boolean('is_active').defaultTo(true);
      t.decimal('allowance_amount', 14, 2).defaultTo(0);
      t.enu('allowance_cycle', ['monthly', 'weekly']).defaultTo('monthly');
      t.integer('allowance_start_day').nullable();
      t.dateTime('REG_DT').defaultTo(db.fn.now());
      t.dateTime('UPD_DT').defaultTo(db.fn.now());
      t.dateTime('DEL_DT').nullable();
    });
    console.log('Created table household_members');
  }

  // categories
  const hasCategories = await db.schema.hasTable('categories');
  if (!hasCategories) {
    await db.schema.createTable('categories', (t) => {
      t.increments('id').primary();
      t.integer('household_id').unsigned().nullable();
      t.integer('member_id').unsigned().nullable();
      t.integer('parent_id').unsigned().nullable();
      t.string('name', 120).notNullable();
      t.enu('kind', ['income', 'expense', 'saving']).notNullable();
      t.string('sub_type', 50).nullable();
      t.enu('category_type', [
        '식비',
        '교통비',
        '주거비',
        '통신비',
        '모임비',
        '공과금/유틸리티',
        '카드대금',
        '급여',
        '구독',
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
      ]).nullable();
      t.boolean('is_fixed').defaultTo(false);
      t.boolean('counts_towards_allowance').defaultTo(true);
      t.boolean('is_active').defaultTo(true);
      t.text('note').nullable();
      t.dateTime('REG_DT').defaultTo(db.fn.now());
      t.dateTime('UPD_DT').defaultTo(db.fn.now());
      t.dateTime('DEL_DT').nullable();
    });
    console.log('Created table categories');
  } else {
    const hasUserId = await db.schema.hasColumn('categories', 'user_id');
    if (hasUserId) {
      await db.schema.alterTable('categories', (t) => {
        t.dropColumn('user_id');
      });
      console.log('Dropped column categories.user_id');
    }

    const hasHouseholdId = await db.schema.hasColumn('categories', 'household_id');
    if (hasHouseholdId) {
      await db.schema.alterTable('categories', (t) => {
        t.integer('household_id').unsigned().nullable().alter();
      });
      console.log('Updated categories.household_id to NULLABLE');
    }

    const hasIsFixed = await db.schema.hasColumn('categories', 'is_fixed');
    if (!hasIsFixed) {
      await db.schema.alterTable('categories', (t) => {
        t.boolean('is_fixed').defaultTo(false);
      });
      console.log('Added column categories.is_fixed');
    }

    const hasMemberId = await db.schema.hasColumn('categories', 'member_id');
    if (!hasMemberId) {
      await db.schema.alterTable('categories', (t) => {
        t.integer('member_id').unsigned().nullable().after('household_id');
      });
      console.log('Added column categories.member_id');
    }

    const hasCategoryType = await db.schema.hasColumn('categories', 'category_type');
    if (!hasCategoryType) {
      await db.schema.alterTable('categories', (t) => {
        t.enu('category_type', [
          '식비',
          '교통비',
          '주거비',
        '통신비',
        '모임비',
        '공과금/유틸리티',
        '카드대금',
        '급여',
        '구독',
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
        ]).nullable();
      });
      console.log('Added column categories.category_type');
    }
    // Keep ENUM values up to date for existing databases.
    const categoryTypeValues = [
      '식비',
      '교통비',
      '주거비',
      '통신비',
      '모임비',
      '공과금/유틸리티',
      '카드대금',
      '급여',
      '구독',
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
    const enumSql = categoryTypeValues.map((v) => `'${v.replace(/'/g, "''")}'`).join(',');
    try {
      await db.raw(`ALTER TABLE categories MODIFY COLUMN category_type ENUM(${enumSql}) NULL`);
      console.log('Updated categories.category_type enum values');
    } catch (err) {
      console.warn('Skipped categories.category_type enum update:', err);
    }
  }

  // Ensure shared core categories and top-level transfer category exist.
  const incomeParentId = await ensureGlobalCategory({
    household_id: null,
    member_id: null,
    parent_id: null,
    name: '수입',
    kind: 'income',
  });
  const expenseParentId = await ensureGlobalCategory({
    household_id: null,
    member_id: null,
    parent_id: null,
    name: '지출',
    kind: 'expense',
  });
  const savingParentId = await ensureGlobalCategory({
    household_id: null,
    member_id: null,
    parent_id: null,
    name: '저축',
    kind: 'saving',
  });
  const transferTopId = await ensureGlobalCategory({
    household_id: null,
    member_id: null,
    parent_id: null,
    name: '이동',
    kind: 'saving',
    sub_type: null,
    category_type: null,
  });
  // Keep unused variables intentional to ensure global top categories exist.
  void incomeParentId;
  void expenseParentId;
  void savingParentId;
  void transferTopId;

  // Ensure a shared default sub-category for expense: "기타"
  await ensureGlobalCategory({
    household_id: null,
    member_id: null,
    parent_id: expenseParentId,
    name: '기타',
    kind: 'expense',
    sub_type: '기타',
    category_type: '기타',
    is_active: 1,
  });

  // accounts
  const hasAccounts = await db.schema.hasTable('accounts');
  if (!hasAccounts) {
    await db.schema.createTable('accounts', (t) => {
      t.increments('id').primary();
      t.integer('household_id').unsigned().nullable();
      t.integer('user_id').unsigned().nullable();
      t.string('name', 100).notNullable();
      t.string('bank_name', 100).nullable();
      t.string('account_holder', 120).nullable();
      t.enu('account_type', ['bank','card','savings','investment','cash','other']).defaultTo('bank');
      t.binary('account_number_encrypted', 512).nullable();
      t.string('account_number_last4', 4).nullable();
      t.string('routing_number', 50).nullable();
      t.string('branch', 100).nullable();
      t.string('currency', 8).defaultTo('KRW');
      t.decimal('balance', 14, 2).defaultTo(0);
      t.boolean('is_active').defaultTo(true);
      t.boolean('is_shared').defaultTo(false);
      t.string('external_id', 255).nullable();
      t.json('metadata').nullable();
      t.dateTime('REG_DT').defaultTo(db.fn.now());
      t.dateTime('UPD_DT').defaultTo(db.fn.now());
      t.dateTime('DEL_DT').nullable();
    });
    console.log('Created table accounts');
  }

  // transactions
  const hasTransactions = await db.schema.hasTable('transactions');
  if (!hasTransactions) {
    await db.schema.createTable('transactions', (t) => {
      t.increments('id').primary();
      t.integer('user_id').unsigned().notNullable();
      t.integer('household_id').unsigned().nullable();
      t.integer('member_id').unsigned().nullable();
      t.integer('account_id').unsigned().notNullable();
      t.integer('category_id').unsigned().nullable();
      t.decimal('amount', 14, 2).notNullable();
      t.enu('flow', ['in','out']).notNullable();
      t.dateTime('occurred_at').notNullable();
      t.boolean('counts_towards_allowance').nullable();
      t.text('note').nullable();
      t.json('metadata').nullable();
      t.dateTime('REG_DT').defaultTo(db.fn.now());
      t.dateTime('UPD_DT').defaultTo(db.fn.now());
      t.dateTime('DEL_DT').nullable();
    });
    console.log('Created table transactions');
  } else {
    const dbName = (db.client.config as any).connection?.database;
    if (dbName) {
      const column = await db('information_schema.columns')
        .select('DATA_TYPE')
        .where({
          table_schema: dbName,
          table_name: 'transactions',
          column_name: 'occurred_at',
        })
        .first();
      if (column && String(column.DATA_TYPE || '').toLowerCase() !== 'datetime') {
        await db.schema.alterTable('transactions', (t) => {
          t.dateTime('occurred_at').notNullable().alter();
        });
        console.log('Updated transactions.occurred_at to datetime');
      }
    }
    const hasCategoryId = await db.schema.hasColumn('transactions', 'category_id');
    if (hasCategoryId) {
      await db.schema.alterTable('transactions', (t) => {
        t.integer('category_id').unsigned().nullable().alter();
      });
      console.log('Updated transactions.category_id to NULLABLE');
    }
  }

  // member_category_overrides
  const hasMco = await db.schema.hasTable('member_category_overrides');
  if (!hasMco) {
    await db.schema.createTable('member_category_overrides', (t) => {
      t.increments('id').primary();
      t.integer('member_id').unsigned().notNullable();
      t.integer('category_id').unsigned().notNullable();
      t.boolean('counts_towards_allowance').nullable();
      t.text('note').nullable();
      t.dateTime('REG_DT').defaultTo(db.fn.now());
      t.unique(['member_id', 'category_id']);
    });
    console.log('Created table member_category_overrides');
  }

  // recurring_rules
  const hasRecurring = await db.schema.hasTable('recurring_rules');
  if (!hasRecurring) {
    await db.schema.createTable('recurring_rules', (t) => {
      t.increments('id').primary();
      t.integer('household_id').unsigned().nullable();
      t.integer('member_id').unsigned().nullable();
      t.integer('user_id').unsigned().nullable();
      t.string('name', 120).notNullable();
      t.integer('category_id').unsigned().notNullable();
      t.integer('account_id').unsigned().notNullable();
      t.decimal('amount', 14, 2).notNullable();
      t.enu('rule_type', ['monthly','weekly','yearly','custom']).defaultTo('monthly');
      t.integer('day_of_month').nullable();
      t.date('next_occurrence').nullable();
      t.boolean('is_active').defaultTo(true);
      t.json('metadata').nullable();
      t.dateTime('REG_DT').defaultTo(db.fn.now());
      t.dateTime('UPD_DT').defaultTo(db.fn.now());
    });
    console.log('Created table recurring_rules');
  }

  // transaction_match_rules
  const hasMatchRules = await db.schema.hasTable('transaction_match_rules');
  if (!hasMatchRules) {
    await db.schema.createTable('transaction_match_rules', (t) => {
      t.increments('id').primary();
      t.integer('household_id').unsigned().notNullable();
      t.integer('member_id').unsigned().nullable();
      t.integer('category_id').unsigned().notNullable();
      t.integer('account_id').unsigned().nullable();
      t.enu('flow', ['in', 'out', 'saving']).notNullable();
      t.decimal('amount_min', 14, 2).nullable();
      t.decimal('amount_max', 14, 2).nullable();
      t.tinyint('day_anchor').unsigned().nullable();
      t.tinyint('day_window').unsigned().nullable();
      t.string('match_counterparty', 120).nullable();
      t.string('match_description', 255).nullable();
      t.boolean('is_active').defaultTo(true);
      t.string('note', 255).nullable();
      t.dateTime('REG_DT').defaultTo(db.fn.now());
      t.dateTime('UPD_DT').defaultTo(db.fn.now());
    });
    console.log('Created table transaction_match_rules');
  } else {
    const hasAccountId = await db.schema.hasColumn('transaction_match_rules', 'account_id');
    if (hasAccountId) {
      await db.schema.alterTable('transaction_match_rules', (t) => {
        t.integer('account_id').unsigned().nullable().alter();
      });
      console.log('Updated transaction_match_rules.account_id to NULLABLE');
    }
    const hasMatchCounterparty = await db.schema.hasColumn(
      'transaction_match_rules',
      'match_counterparty',
    );
    if (!hasMatchCounterparty) {
      await db.schema.alterTable('transaction_match_rules', (t) => {
        t.string('match_counterparty', 120).nullable();
      });
      console.log('Added column transaction_match_rules.match_counterparty');
    }
    const hasMatchDescription = await db.schema.hasColumn(
      'transaction_match_rules',
      'match_description',
    );
    if (!hasMatchDescription) {
      await db.schema.alterTable('transaction_match_rules', (t) => {
        t.string('match_description', 255).nullable();
      });
      console.log('Added column transaction_match_rules.match_description');
    }
  }

  // Consolidate legacy transfer categories (stored under 저축 or household-specific)
  // into the single top-level global 이동 category.
  const transferGlobal = await db('categories')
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
  if (transferGlobal) {
    const transferGlobalId = Number(transferGlobal.id);
    const duplicateTransfers = await db('categories')
      .select('id')
      .where({ name: '이동', kind: 'saving' })
      .andWhereNot('id', transferGlobalId);

    if (duplicateTransfers.length > 0) {
      const duplicateIds = duplicateTransfers.map((row: any) => Number(row.id));
      await db('transactions').whereIn('category_id', duplicateIds).update({ category_id: transferGlobalId });
      await db('transaction_match_rules')
        .whereIn('category_id', duplicateIds)
        .update({ category_id: transferGlobalId, is_active: 0 });
      await db('categories').whereIn('id', duplicateIds).delete();
      console.log(
        `Consolidated duplicate transfer categories into id=${transferGlobalId} (count=${duplicateIds.length})`,
      );
    }
  }

  // snapshots
  const hasSnapshots = await db.schema.hasTable('snapshots');
  if (!hasSnapshots) {
    await db.schema.createTable('snapshots', (t) => {
      t.increments('id').primary();
      t.integer('household_id').unsigned().nullable();
      t.integer('member_id').unsigned().nullable();
      t.smallint('year').notNullable();
      t.tinyint('month').notNullable();
      t.decimal('total_income', 14, 2).defaultTo(0);
      t.decimal('total_expense', 14, 2).defaultTo(0);
      t.decimal('total_saving', 14, 2).defaultTo(0);
      t.dateTime('REG_DT').defaultTo(db.fn.now());
      t.unique(['household_id', 'member_id', 'year', 'month']);
    });
    console.log('Created table snapshots');
  }

  // openbanking_tokens
  const hasOpenbankingTokens = await db.schema.hasTable('openbanking_tokens');
  if (!hasOpenbankingTokens) {
    await db.schema.createTable('openbanking_tokens', (t) => {
      t.increments('id').primary();
      t.integer('user_id').unsigned().notNullable().unique();
      t.text('access_token').notNullable();
      t.text('refresh_token').notNullable();
      t.string('token_type', 20).nullable();
      t.string('scope', 100).nullable();
      t.dateTime('expires_at').nullable();
      t.dateTime('REG_DT').defaultTo(db.fn.now());
      t.dateTime('UPD_DT').defaultTo(db.fn.now());
    });
    console.log('Created table openbanking_tokens');
  }

  console.log('Migrations complete.');
}

migrate()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Migration error:', err);
    process.exit(1);
  });
