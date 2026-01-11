"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const knex_1 = __importDefault(require("./knex"));
async function migrate() {
    console.log('Running migrations...');
    // Users
    const hasUsers = await knex_1.default.schema.hasTable('users');
    if (!hasUsers) {
        await knex_1.default.schema.createTable('users', (t) => {
            t.increments('id').primary();
            t.string('user_id', 255).notNullable().unique();
            t.string('password', 255).notNullable();
            t.string('full_name', 100);
            t.boolean('is_active').defaultTo(true);
            t.dateTime('last_login').nullable();
            t.dateTime('REG_DT').defaultTo(knex_1.default.fn.now());
            t.dateTime('UPD_DT').defaultTo(knex_1.default.fn.now());
            t.dateTime('DEL_DT').nullable();
        });
        console.log('Created table users');
    }
    // Households
    const hasHouseholds = await knex_1.default.schema.hasTable('households');
    if (!hasHouseholds) {
        await knex_1.default.schema.createTable('households', (t) => {
            t.increments('id').primary();
            t.string('name', 150).notNullable();
            t.string('timezone', 50).defaultTo('Asia/Seoul');
            t.dateTime('REG_DT').defaultTo(knex_1.default.fn.now());
            t.dateTime('UPD_DT').defaultTo(knex_1.default.fn.now());
            t.dateTime('DEL_DT').nullable();
        });
        console.log('Created table households');
    }
    // household_members
    const hasMembers = await knex_1.default.schema.hasTable('household_members');
    if (!hasMembers) {
        await knex_1.default.schema.createTable('household_members', (t) => {
            t.increments('id').primary();
            t.integer('household_id').unsigned().notNullable();
            t.integer('user_id').unsigned().nullable();
            t.string('display_name', 100).notNullable();
            t.enu('role', ['owner', 'member']).defaultTo('member');
            t.boolean('is_active').defaultTo(true);
            t.decimal('allowance_amount', 14, 2).defaultTo(0);
            t.enu('allowance_cycle', ['monthly', 'weekly']).defaultTo('monthly');
            t.integer('allowance_start_day').nullable();
            t.dateTime('REG_DT').defaultTo(knex_1.default.fn.now());
            t.dateTime('UPD_DT').defaultTo(knex_1.default.fn.now());
            t.dateTime('DEL_DT').nullable();
        });
        console.log('Created table household_members');
    }
    // categories
    const hasCategories = await knex_1.default.schema.hasTable('categories');
    if (!hasCategories) {
        await knex_1.default.schema.createTable('categories', (t) => {
            t.increments('id').primary();
            t.integer('user_id').unsigned().nullable();
            t.integer('household_id').unsigned().nullable();
            t.integer('parent_id').unsigned().nullable();
            t.string('name', 120).notNullable();
            t.enu('kind', ['income', 'expense', 'saving']).notNullable();
            t.string('sub_type', 50).nullable();
            t.boolean('counts_towards_allowance').defaultTo(true);
            t.boolean('is_active').defaultTo(true);
            t.text('note').nullable();
            t.dateTime('REG_DT').defaultTo(knex_1.default.fn.now());
            t.dateTime('UPD_DT').defaultTo(knex_1.default.fn.now());
            t.dateTime('DEL_DT').nullable();
        });
        console.log('Created table categories');
    }
    // accounts
    const hasAccounts = await knex_1.default.schema.hasTable('accounts');
    if (!hasAccounts) {
        await knex_1.default.schema.createTable('accounts', (t) => {
            t.increments('id').primary();
            t.integer('household_id').unsigned().nullable();
            t.integer('user_id').unsigned().nullable();
            t.string('name', 100).notNullable();
            t.string('bank_name', 100).nullable();
            t.string('account_holder', 120).nullable();
            t.enu('account_type', ['bank', 'card', 'savings', 'investment', 'cash', 'other']).defaultTo('bank');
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
            t.dateTime('REG_DT').defaultTo(knex_1.default.fn.now());
            t.dateTime('UPD_DT').defaultTo(knex_1.default.fn.now());
            t.dateTime('DEL_DT').nullable();
        });
        console.log('Created table accounts');
    }
    // transactions
    const hasTransactions = await knex_1.default.schema.hasTable('transactions');
    if (!hasTransactions) {
        await knex_1.default.schema.createTable('transactions', (t) => {
            t.increments('id').primary();
            t.integer('user_id').unsigned().notNullable();
            t.integer('household_id').unsigned().nullable();
            t.integer('member_id').unsigned().nullable();
            t.integer('account_id').unsigned().notNullable();
            t.integer('category_id').unsigned().notNullable();
            t.decimal('amount', 14, 2).notNullable();
            t.enu('flow', ['in', 'out']).notNullable();
            t.date('occurred_at').notNullable();
            t.boolean('counts_towards_allowance').nullable();
            t.text('note').nullable();
            t.json('metadata').nullable();
            t.dateTime('REG_DT').defaultTo(knex_1.default.fn.now());
            t.dateTime('UPD_DT').defaultTo(knex_1.default.fn.now());
            t.dateTime('DEL_DT').nullable();
        });
        console.log('Created table transactions');
    }
    // member_category_overrides
    const hasMco = await knex_1.default.schema.hasTable('member_category_overrides');
    if (!hasMco) {
        await knex_1.default.schema.createTable('member_category_overrides', (t) => {
            t.increments('id').primary();
            t.integer('member_id').unsigned().notNullable();
            t.integer('category_id').unsigned().notNullable();
            t.boolean('counts_towards_allowance').nullable();
            t.text('note').nullable();
            t.dateTime('REG_DT').defaultTo(knex_1.default.fn.now());
            t.unique(['member_id', 'category_id']);
        });
        console.log('Created table member_category_overrides');
    }
    // recurring_rules
    const hasRecurring = await knex_1.default.schema.hasTable('recurring_rules');
    if (!hasRecurring) {
        await knex_1.default.schema.createTable('recurring_rules', (t) => {
            t.increments('id').primary();
            t.integer('household_id').unsigned().nullable();
            t.integer('member_id').unsigned().nullable();
            t.integer('user_id').unsigned().nullable();
            t.string('name', 120).notNullable();
            t.integer('category_id').unsigned().notNullable();
            t.integer('account_id').unsigned().notNullable();
            t.decimal('amount', 14, 2).notNullable();
            t.enu('rule_type', ['monthly', 'weekly', 'yearly', 'custom']).defaultTo('monthly');
            t.integer('day_of_month').nullable();
            t.date('next_occurrence').nullable();
            t.boolean('is_active').defaultTo(true);
            t.json('metadata').nullable();
            t.dateTime('REG_DT').defaultTo(knex_1.default.fn.now());
            t.dateTime('UPD_DT').defaultTo(knex_1.default.fn.now());
        });
        console.log('Created table recurring_rules');
    }
    // snapshots
    const hasSnapshots = await knex_1.default.schema.hasTable('snapshots');
    if (!hasSnapshots) {
        await knex_1.default.schema.createTable('snapshots', (t) => {
            t.increments('id').primary();
            t.integer('household_id').unsigned().nullable();
            t.integer('member_id').unsigned().nullable();
            t.smallint('year').notNullable();
            t.tinyint('month').notNullable();
            t.decimal('total_income', 14, 2).defaultTo(0);
            t.decimal('total_expense', 14, 2).defaultTo(0);
            t.decimal('total_saving', 14, 2).defaultTo(0);
            t.dateTime('REG_DT').defaultTo(knex_1.default.fn.now());
            t.unique(['household_id', 'member_id', 'year', 'month']);
        });
        console.log('Created table snapshots');
    }
    console.log('Migrations complete.');
}
migrate()
    .then(() => process.exit(0))
    .catch((err) => {
    console.error('Migration error:', err);
    process.exit(1);
});
