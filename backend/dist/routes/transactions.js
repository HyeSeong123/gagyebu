"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const knex_1 = __importDefault(require("../db/knex"));
const auth_1 = require("../middleware/auth");
const router = express_1.default.Router();
// GET /api/transactions?limit=20
router.get('/', auth_1.requireAuth, async (req, res) => {
    const limit = Number(req.query.limit || 50);
    try {
        // fetch transactions belonging to user or user's household
        const rows = await (0, knex_1.default)('transactions as t')
            .leftJoin('categories as c', 't.category_id', 'c.id')
            .leftJoin('accounts as a', 't.account_id', 'a.id')
            .select('t.*', 'c.name as category_name', 'c.kind as category_kind', 'a.name as account_name')
            .where(function () {
            this.where('t.user_id', req.user.id).orWhere('t.household_id', function () {
                this.select('household_id').from('household_members').where('user_id', req.user.id);
            });
        })
            .orderBy('t.occurred_at', 'desc')
            .limit(limit);
        return res.json(rows);
    }
    catch (err) {
        console.error(err);
        return res.status(500).json({ error: 'server error' });
    }
});
exports.default = router;
