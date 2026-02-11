import express from 'express';
import db from '../db/knex';
import { requireAuth, AuthedRequest } from '../middleware/auth';

const router = express.Router();

async function getUserIdentity(userId: number) {
  return db('users').select('id', 'user_id', 'is_master').where({ id: userId }).first();
}

async function isOwner(userId: number) {
  const user = await getUserIdentity(userId);
  if (!user) return false;
  const row = await db('household_members')
    .select('id')
    .where({ role: 'owner', is_active: 1 })
    .andWhere(function (this: any) {
      this.where('user_id', user.id).orWhere('user_id', user.user_id);
    })
    .first();
  return !!row;
}

async function requireMenuAdmin(req: AuthedRequest, res: express.Response) {
  const userId = req.user?.id;
  if (!userId) {
    res.status(401).json({ error: 'Unauthorized' });
    return false;
  }
  const user = await getUserIdentity(userId);
  if (user?.is_master) return true;
  const owner = await isOwner(userId);
  if (owner) return true;
  res.status(403).json({ error: 'Forbidden' });
  return false;
}

router.get('/', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const includeInactive = req.query.include_inactive === '1';
    if (includeInactive) {
      const ok = await requireMenuAdmin(req, res);
      if (!ok) return;
    }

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
        'description',
      )
      .modify((qb) => {
        if (!includeInactive) qb.where({ is_active: 1 });
      })
      .orderByRaw('`order` asc');

    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'Failed to load menu.' });
  }
});

router.post('/', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const ok = await requireMenuAdmin(req, res);
    if (!ok) return;

    const id = String(req.body?.id || '').trim();
    const menuCd = String(req.body?.menu_cd || '').trim();
    const label = String(req.body?.label || '').trim();
    const path = String(req.body?.path || '').trim();
    const group = String(req.body?.group || '').trim();
    const scope = String(req.body?.scope || '').trim();
    const audiences = String(req.body?.audiences || '').trim();
    const description = req.body?.description ? String(req.body.description).trim() : null;
    const parentIdRaw = req.body?.parent_id ? String(req.body.parent_id).trim() : null;
    const orderRaw = req.body?.order ?? 0;
    const isActiveRaw = req.body?.is_active ?? 1;

    if (!id || !menuCd || !label || !path || !group || !scope || !audiences) {
      return res.status(400).json({ error: 'Required fields missing.' });
    }

    const existingId = await db('menu_info').select('id').where({ id }).first();
    if (existingId) return res.status(400).json({ error: 'menu id already exists.' });
    const existingCd = await db('menu_info').select('id').where({ menu_cd: menuCd }).first();
    if (existingCd) return res.status(400).json({ error: 'menu_cd already exists.' });

    let depth = 1;
    let parentId = null as string | null;
    if (parentIdRaw) {
      const parent = await db('menu_info')
        .select('id', 'depth')
        .where({ id: parentIdRaw })
        .first();
      if (!parent) return res.status(400).json({ error: 'parent_id not found.' });
      depth = Math.min(3, parent.depth + 1);
      if (depth > 3) return res.status(400).json({ error: 'depth exceeds limit.' });
      parentId = parent.id;
    }

    const order = Number(orderRaw);
    const isActive = isActiveRaw === 0 || isActiveRaw === false ? 0 : 1;

    await db('menu_info').insert({
      id,
      menu_cd: menuCd,
      parent_id: parentId,
      depth,
      label,
      path,
      group,
      scope,
      audiences,
      order: Number.isFinite(order) ? order : 0,
      is_active: isActive,
      description,
    });

    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Failed to create menu.' });
  }
});

router.put('/:id', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const ok = await requireMenuAdmin(req, res);
    if (!ok) return;

    const id = String(req.params.id || '').trim();
    if (!id) return res.status(400).json({ error: 'Invalid menu id.' });

    const current = await db('menu_info').select('id', 'depth').where({ id }).first();
    if (!current) return res.status(404).json({ error: 'Menu not found.' });

    const payload: Record<string, any> = {};
    const maybe = (key: string) => req.body?.[key];

    if (maybe('menu_cd') !== undefined) {
      const menuCd = String(maybe('menu_cd') || '').trim();
      if (!menuCd) return res.status(400).json({ error: 'menu_cd required.' });
      const exists = await db('menu_info')
        .select('id')
        .where({ menu_cd: menuCd })
        .andWhereNot({ id })
        .first();
      if (exists) return res.status(400).json({ error: 'menu_cd already exists.' });
      payload.menu_cd = menuCd;
    }

    if (maybe('label') !== undefined) {
      const label = String(maybe('label') || '').trim();
      if (!label) return res.status(400).json({ error: 'label required.' });
      payload.label = label;
    }
    if (maybe('path') !== undefined) {
      const path = String(maybe('path') || '').trim();
      if (!path) return res.status(400).json({ error: 'path required.' });
      payload.path = path;
    }
    if (maybe('group') !== undefined) {
      const group = String(maybe('group') || '').trim();
      if (!group) return res.status(400).json({ error: 'group required.' });
      payload.group = group;
    }
    if (maybe('scope') !== undefined) {
      const scope = String(maybe('scope') || '').trim();
      if (!scope) return res.status(400).json({ error: 'scope required.' });
      payload.scope = scope;
    }
    if (maybe('audiences') !== undefined) {
      const audiences = String(maybe('audiences') || '').trim();
      if (!audiences) return res.status(400).json({ error: 'audiences required.' });
      payload.audiences = audiences;
    }
    if (maybe('description') !== undefined) {
      const description = String(maybe('description') || '').trim();
      payload.description = description || null;
    }
    if (maybe('order') !== undefined) {
      const order = Number(maybe('order'));
      payload.order = Number.isFinite(order) ? order : 0;
    }
    if (maybe('is_active') !== undefined) {
      const isActive = maybe('is_active') === 0 || maybe('is_active') === false ? 0 : 1;
      payload.is_active = isActive;
    }
    if (maybe('parent_id') !== undefined) {
      const parentRaw = maybe('parent_id');
      const parentId = parentRaw ? String(parentRaw).trim() : null;
      if (!parentId) {
        payload.parent_id = null;
        payload.depth = 1;
      } else {
        if (parentId === id) {
          return res.status(400).json({ error: 'parent_id cannot be self.' });
        }
        const parent = await db('menu_info')
          .select('id', 'depth')
          .where({ id: parentId })
          .first();
        if (!parent) return res.status(400).json({ error: 'parent_id not found.' });
        const depth = parent.depth + 1;
        if (depth > 3) return res.status(400).json({ error: 'depth exceeds limit.' });
        payload.parent_id = parent.id;
        payload.depth = depth;
      }
    }

    if (Object.keys(payload).length === 0) {
      return res.status(400).json({ error: 'No changes.' });
    }

    await db('menu_info').where({ id }).update(payload);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update menu.' });
  }
});

router.delete('/:id', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const ok = await requireMenuAdmin(req, res);
    if (!ok) return;

    const id = String(req.params.id || '').trim();
    if (!id) return res.status(400).json({ error: 'Invalid menu id.' });

    const child = await db('menu_info').select('id').where({ parent_id: id }).first();
    if (child) {
      return res.status(400).json({ error: 'Delete children first.' });
    }

    const deleted = await db('menu_info').where({ id }).delete();
    if (!deleted) return res.status(404).json({ error: 'Menu not found.' });

    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete menu.' });
  }
});

export default router;
