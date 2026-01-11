import express from 'express';
import db from '../db/knex';
import { requireAuth } from '../middleware/auth';

const router = express.Router();

router.get('/', requireAuth, async (req, res) => {
  try {
    const rows = await db('menu_info')
      .select(
        'id',
        'menu_cd',
        'parent_id',
        'depth',
        'label',
        'path',
        db.raw('`group` as `group`'),
        'scope',
        'audiences',
        db.raw('`order` as `order`'),
        'is_active',
      )
      .where({ is_active: 1 })
      .orderByRaw('`order` asc');

    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'Failed to load menu.' });
  }
});

export default router;
