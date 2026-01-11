"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const knex_1 = __importDefault(require("./knex"));
const bcrypt_1 = __importDefault(require("bcrypt"));
async function seed() {
    console.log('Seeding demo data...');
    const users = await (0, knex_1.default)('users').select('id').limit(1);
    let userId;
    if (users.length === 0) {
        const hashed = await bcrypt_1.default.hash('password', 10);
        const [id] = await (0, knex_1.default)('users').insert({ user_id: 'demo', password_hash: hashed, full_name: 'Demo User' });
        userId = id;
        console.log('Inserted demo user with id', userId);
    }
    else {
        userId = users[0].id;
        console.log('User exists, id', userId);
    }
    const households = await (0, knex_1.default)('households').select('id').limit(1);
    let householdId;
    if (households.length === 0) {
        const [id] = await (0, knex_1.default)('households').insert({ name: 'Demo Household' });
        householdId = id;
        console.log('Inserted demo household id', householdId);
    }
    else {
        householdId = households[0].id;
    }
    const members = await (0, knex_1.default)('household_members').select('id').where({ household_id: householdId }).limit(1);
    let memberId;
    if (members.length === 0) {
        const [id] = await (0, knex_1.default)('household_members').insert({ household_id: householdId, user_id: userId, display_name: 'Demo' });
        memberId = id;
    }
    else {
        memberId = members[0].id;
    }
    const cats = await (0, knex_1.default)('categories').select('id').where({ name: '주수입' }).limit(1);
    let catId;
    if (cats.length === 0) {
        const [id] = await (0, knex_1.default)('categories').insert({ household_id: householdId, name: '주수입', kind: 'income' });
        catId = id;
    }
    else {
        catId = cats[0].id;
    }
    const accs = await (0, knex_1.default)('accounts').select('id').where({ name: '주계좌' }).limit(1);
    let accId;
    if (accs.length === 0) {
        const [id] = await (0, knex_1.default)('accounts').insert({ household_id: householdId, name: '주계좌', bank_name: 'Demo Bank', account_type: 'bank' });
        accId = id;
    }
    else {
        accId = accs[0].id;
    }
    const trans = await (0, knex_1.default)('transactions').select('id').limit(1);
    if (trans.length === 0) {
        await (0, knex_1.default)('transactions').insert({ user_id: userId, household_id: householdId, member_id: memberId, account_id: accId, category_id: catId, amount: 500000, flow: 'in', occurred_at: new Date() });
        console.log('Inserted demo transaction');
    }
    else {
        console.log('Transactions exist, skipping');
    }
    console.log('Seed complete.');
    process.exit(0);
}
seed().catch((err) => {
    console.error(err);
    process.exit(1);
});
