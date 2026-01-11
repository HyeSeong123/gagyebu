import express from 'express';
import db from '../db/knex';
import { requireAuth, AuthedRequest } from '../middleware/auth';

const router = express.Router();

// GET /api/transactions?limit=20
router.get('/', requireAuth, async (req: AuthedRequest, res) => {
  const limit = Number(req.query.limit || 50);
  try {
    // fetch transactions belonging to user or user's household
    const rows = await db('transactions as t')
      .leftJoin('categories as c', 't.category_id', 'c.id')
      .leftJoin('accounts as a', 't.account_id', 'a.id')
      .select('t.*', 'c.name as category_name', 'c.kind as category_kind', 'a.name as account_name')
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

export default router;
