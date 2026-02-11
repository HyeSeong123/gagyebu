import express from 'express';
import bcrypt from 'bcrypt';
import db from '../db/knex';
import { requireAuth, AuthedRequest } from '../middleware/auth';
import { decryptAccountNumber, encryptAccountNumber, getAccountKey } from '../utils/crypto';

const router = express.Router();

async function getUserIdentity(userId: number) {
  return db('users').select('id', 'user_id', 'is_master').where({ id: userId }).first();
}

router.get('/', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const user = await getUserIdentity(req.user!.id);
    if (!user) return res.status(404).json({ error: 'User not found.' });

    const householdIds = await db('household_members')
      .distinct('household_id')
      .where('user_id', user.id)
      .orWhere('user_id', user.user_id);

    const ids = householdIds.map((row: { household_id: number }) => row.household_id);
    if (ids.length === 0) {
      return res.json([]);
    }

    const rows = await db('household_members as hm')
      .leftJoin('users as u', function () {
        this.on('hm.user_id', '=', 'u.id').orOn('hm.user_id', '=', 'u.user_id');
      })
      .select(
        'hm.id',
        'hm.household_id',
        'hm.user_id as user_db_id',
        'hm.display_name',
        'hm.role',
        'hm.is_active',
        'hm.allowance_amount',
        'hm.allowance_cycle',
        'hm.allowance_start_day',
        'u.full_name as full_name',
        'u.user_id as user_id',
      )
      .whereIn('hm.household_id', ids)
      .andWhere({ 'hm.is_active': 1 })
      .orderBy('hm.id', 'asc');

    return res.json(rows);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Failed to load members.' });
  }
});

async function getPrimaryHouseholdId(userId: number) {
  const user = await getUserIdentity(userId);
  if (!user) return null;
  const row = await db('household_members')
    .select('household_id')
    .where(function (this: any) {
      this.where('user_id', user.id).orWhere('user_id', user.user_id);
    })
    .first();
  return row?.household_id ?? null;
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

router.post('/', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const householdId = await getPrimaryHouseholdId(req.user!.id);
    if (!householdId) {
      return res.status(400).json({ error: 'Household not found.' });
    }

    const isMaster = await isMasterUser(req.user!.id);
    const isOwner = await isOwnerForHousehold(req.user!.id, householdId);
    if (!isMaster && !isOwner) return res.status(403).json({ error: 'Forbidden.' });

    const {
      user_id,
      password,
      full_name,
      role,
      allowance_amount,
      is_active,
      is_master,
    } = req.body || {};

    if (!user_id || !password) {
      return res.status(400).json({ error: 'user_id and password required.' });
    }

    const existing = await db('users').where({ user_id }).first();
    if (existing) return res.status(400).json({ error: 'user_id already in use.' });

    const displayName = full_name?.trim() || user_id;
    const roleValue = role === 'owner' ? 'owner' : 'member';
    const activeValue = is_active === 0 || is_active === false ? 0 : 1;
    const allowanceValue =
      allowance_amount === undefined || allowance_amount === null || allowance_amount === ''
        ? 0
        : Number(allowance_amount);

    const created = await db.transaction(async (trx) => {
      const hash = await bcrypt.hash(password, 10);
      const [userId] = await trx('users').insert({
        user_id,
        password: hash,
        full_name: full_name?.trim() || null,
        is_master: isMaster ? Number(is_master) : 0,
      });

      const [memberId] = await trx('household_members').insert({
        household_id: householdId,
        user_id: userId,
        display_name: displayName,
        role: roleValue,
        is_active: activeValue,
        allowance_amount: allowanceValue,
      });

      return { userId, memberId };
    });

    return res.json({ ok: true, ...created });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Failed to create member.' });
  }
});

router.get('/:id', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const memberId = Number(req.params.id);
    if (!memberId) return res.status(400).json({ error: 'Invalid member id.' });

    const member = await db('household_members as hm')
      .leftJoin('users as u', function () {
        this.on('hm.user_id', '=', 'u.id').orOn('hm.user_id', '=', 'u.user_id');
      })
      .select(
        'hm.id',
        'hm.household_id',
        'hm.user_id',
        'hm.display_name',
        'hm.role',
        'hm.is_active',
        'hm.allowance_amount',
        'hm.allowance_cycle',
        'hm.allowance_start_day',
        'u.is_master as is_master',
        'u.full_name as full_name',
      )
      .where('hm.id', memberId)
      .first();

    if (!member) return res.status(404).json({ error: 'Member not found.' });

    const isMaster = await isMasterUser(req.user!.id);
    const isOwner = await isOwnerForHousehold(req.user!.id, member.household_id);
    if (!isMaster && !isOwner) return res.status(403).json({ error: 'Forbidden.' });

    return res.json(member);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Failed to load member.' });
  }
});

router.get('/:id/accounts', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const memberId = Number(req.params.id);
    if (!memberId) return res.status(400).json({ error: 'Invalid member id.' });

    const member = await db('household_members')
      .select('id', 'household_id', 'user_id')
      .where({ id: memberId })
      .first();

    if (!member) return res.status(404).json({ error: 'Member not found.' });

    const user = await getUserIdentity(req.user!.id);
    const isMaster = await isMasterUser(req.user!.id);
    const isOwner = await isOwnerForHousehold(req.user!.id, member.household_id);
    const isSelf =
      !!user && (member.user_id === user.id || member.user_id === user.user_id);
    if (!isMaster && !isOwner && !isSelf) return res.status(403).json({ error: 'Forbidden.' });

    if (!member.user_id) return res.json([]);

    const rows = await db('accounts')
      .select(
        'id',
        'name',
        'bank_name',
        'account_number_last4',
        'account_type',
        'metadata',
        'is_active',
      )
      .where({ user_id: member.user_id, household_id: member.household_id })
      .orderBy('id', 'desc');

    return res.json(rows);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Failed to load accounts.' });
  }
});

router.post('/:id/accounts', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const memberId = Number(req.params.id);
    if (!memberId) return res.status(400).json({ error: 'Invalid member id.' });

    const member = await db('household_members')
      .select('id', 'household_id', 'user_id')
      .where({ id: memberId })
      .first();

    if (!member) return res.status(404).json({ error: 'Member not found.' });

    const isMaster = await isMasterUser(req.user!.id);
    const isOwner = await isOwnerForHousehold(req.user!.id, member.household_id);
    if (!isMaster && !isOwner) return res.status(403).json({ error: 'Forbidden.' });

    if (!member.user_id) {
      return res.status(400).json({ error: 'Member has no user account.' });
    }

    const { bank_name, account_number, account_name, account_type, payment_account_id } =
      req.body || {};
    const accountType = String(account_type || 'bank').toLowerCase();
    const allowedTypes = new Set(['bank', 'card', 'savings', 'investment', 'cash', 'other']);
    if (!allowedTypes.has(accountType)) {
      return res.status(400).json({ error: 'Invalid account_type.' });
    }
    if (!bank_name) {
      return res.status(400).json({ error: 'bank_name required.' });
    }

    const paymentAccountId = payment_account_id ? Number(payment_account_id) : null;
    if (accountType === 'card') {
      if (!paymentAccountId) {
        return res.status(400).json({ error: 'payment_account_id required for card.' });
      }
    }

    let digits = String(account_number ?? '').replace(/\D/g, '');
    if (accountType !== 'card' && !digits) {
      return res.status(400).json({ error: 'account_number required.' });
    }
    if (digits && digits.length < 4) {
      return res.status(400).json({ error: 'account_number must be at least 4 digits.' });
    }
    const last4 = digits ? digits.slice(-4) : null;
    let encrypted: Buffer | null = null;
    if (digits) {
      try {
        const key = getAccountKey();
        encrypted = encryptAccountNumber(digits, key);
      } catch (err) {
        console.error(err);
        return res.status(500).json({ error: 'Account encryption failed.' });
      }
    }

    if (paymentAccountId) {
      const paymentAccount = await db('accounts')
        .select('id', 'household_id', 'account_type')
        .where({ id: paymentAccountId })
        .first();
      if (!paymentAccount || paymentAccount.household_id !== member.household_id) {
        return res.status(400).json({ error: 'Invalid payment_account_id.' });
      }
      if (paymentAccount.account_type === 'card') {
        return res.status(400).json({ error: 'payment_account_id must be a bank account.' });
      }
    }

    const metadata = {
      verification_status: 'pending',
      provider: 'openbanking',
      account_number_masked: last4 ? `****${last4}` : null,
      payment_account_id: paymentAccountId,
    };

    const [id] = await db('accounts').insert({
      household_id: member.household_id,
      user_id: member.user_id,
      name: account_name || `${bank_name} 계좌`,
      bank_name,
      account_type: accountType,
      account_number_encrypted: encrypted,
      account_number_last4: last4,
      metadata: JSON.stringify(metadata),
    });

    return res.json({ ok: true, id });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Failed to create account.' });
  }
});

router.delete('/:id/accounts/:accountId', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const memberId = Number(req.params.id);
    const accountId = Number(req.params.accountId);
    if (!memberId || !accountId) {
      return res.status(400).json({ error: 'Invalid member or account id.' });
    }

    const member = await db('household_members')
      .select('id', 'household_id', 'user_id')
      .where({ id: memberId })
      .first();

    if (!member) return res.status(404).json({ error: 'Member not found.' });

    const isMaster = await isMasterUser(req.user!.id);
    const isOwner = await isOwnerForHousehold(req.user!.id, member.household_id);
    if (!isMaster && !isOwner) return res.status(403).json({ error: 'Forbidden.' });

    if (!member.user_id) {
      return res.status(400).json({ error: 'Member has no user account.' });
    }

    const account = await db('accounts')
      .select('id', 'user_id', 'household_id', 'metadata')
      .where({ id: accountId })
      .first();

    if (!account) return res.status(404).json({ error: 'Account not found.' });
    if (account.user_id !== member.user_id || account.household_id !== member.household_id) {
      return res.status(403).json({ error: 'Forbidden.' });
    }

    let status = 'pending';
    if (account.metadata) {
      try {
        const meta = typeof account.metadata === 'string' ? JSON.parse(account.metadata) : account.metadata;
        status = meta?.verification_status ?? 'pending';
      } catch {
        status = 'pending';
      }
    }
    if (status !== 'pending') {
      return res.status(400).json({ error: 'Only pending accounts can be cancelled.' });
    }

    const hasTransactions = await db('transactions')
      .select('id')
      .where({ account_id: accountId })
      .first();

    const metadata =
      account.metadata && typeof account.metadata === 'string'
        ? account.metadata
        : JSON.stringify(account.metadata ?? {});
    let updatedMeta = metadata;
    try {
      const parsed = JSON.parse(metadata || '{}');
      parsed.verification_status = 'cancelled';
      updatedMeta = JSON.stringify(parsed);
    } catch {
      updatedMeta = JSON.stringify({ verification_status: 'cancelled' });
    }

    if (hasTransactions) {
      await db('accounts')
        .where({ id: accountId })
        .update({ is_active: 0, metadata: updatedMeta });
    } else {
      await db('accounts').where({ id: accountId }).update({ metadata: updatedMeta });
      await db('accounts').where({ id: accountId }).delete();
    }

    return res.json({ ok: true });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Failed to cancel account.' });
  }
});

router.post('/:id/accounts/:accountId/reveal', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const memberId = Number(req.params.id);
    const accountId = Number(req.params.accountId);
    if (!memberId || !accountId) {
      return res.status(400).json({ error: 'Invalid member or account id.' });
    }

    const member = await db('household_members')
      .select('id', 'household_id', 'user_id')
      .where({ id: memberId })
      .first();

    if (!member) return res.status(404).json({ error: 'Member not found.' });

    const user = await getUserIdentity(req.user!.id);
    const isMaster = await isMasterUser(req.user!.id);
    const isOwner = await isOwnerForHousehold(req.user!.id, member.household_id);
    const isSelf =
      !!user && (member.user_id === user.id || member.user_id === user.user_id);
    if (!isMaster && !isOwner && !isSelf) return res.status(403).json({ error: 'Forbidden.' });

    const password = String(req.body?.password || '');
    if (!password) return res.status(400).json({ error: 'Password required.' });

    const me = await db('users').select('id', 'password').where({ id: req.user!.id }).first();
    if (!me) return res.status(404).json({ error: 'User not found.' });

    const ok = await bcrypt.compare(password, me.password);
    if (!ok) return res.status(400).json({ error: 'Invalid password.' });

    const account = await db('accounts')
      .select('id', 'user_id', 'household_id', 'account_number_encrypted', 'account_number_last4')
      .where({ id: accountId })
      .first();

    if (!account) return res.status(404).json({ error: 'Account not found.' });
    if (account.user_id !== member.user_id || account.household_id !== member.household_id) {
      return res.status(403).json({ error: 'Forbidden.' });
    }

    if (!account.account_number_encrypted) {
      return res.status(400).json({ error: 'Account number not available.' });
    }

    let fullNumber: string;
    try {
      const key = getAccountKey();
      fullNumber = decryptAccountNumber(account.account_number_encrypted, key);
    } catch (err) {
      console.error(err);
      return res.status(500).json({ error: 'Account decryption failed.' });
    }

    return res.json({ account_number: fullNumber, last4: account.account_number_last4 });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Failed to reveal account.' });
  }
});

router.put('/:id', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const memberId = Number(req.params.id);
    if (!memberId) return res.status(400).json({ error: 'Invalid member id.' });

    const member = await db('household_members')
      .select('id', 'household_id', 'user_id')
      .where({ id: memberId })
      .first();

    if (!member) return res.status(404).json({ error: 'Member not found.' });

    const isMaster = await isMasterUser(req.user!.id);
    const isOwner = await isOwnerForHousehold(req.user!.id, member.household_id);
    if (!isMaster && !isOwner) return res.status(403).json({ error: 'Forbidden.' });

    const {
      display_name,
      full_name,
      role,
      allowance_amount,
      is_active,
      is_master,
      password,
    } = req.body || {};

    const updatePayload: Record<string, any> = {};
    if (typeof display_name === 'string' && display_name.trim()) {
      updatePayload.display_name = display_name.trim();
    }
    if (role === 'owner' || role === 'member') {
      updatePayload.role = role;
    }
    if (allowance_amount !== undefined && allowance_amount !== null && allowance_amount !== '') {
      updatePayload.allowance_amount = allowance_amount;
    }
    if (is_active === 0 || is_active === 1 || is_active === true || is_active === false) {
      updatePayload.is_active = Number(is_active);
    }

    if (Object.keys(updatePayload).length > 0) {
      await db('household_members').where({ id: memberId }).update(updatePayload);
    }

    if (typeof full_name === 'string' && full_name.trim()) {
      if (member.user_id) {
        await db('users').where({ id: member.user_id }).update({ full_name: full_name.trim() });
      } else if (!updatePayload.display_name) {
        await db('household_members')
          .where({ id: memberId })
          .update({ display_name: full_name.trim() });
      }
    }

    if (isMaster && is_master !== undefined && is_master !== null && is_master !== '') {
      if (!member.user_id) {
        return res.status(400).json({ error: 'Member has no user account.' });
      }
      const masterValue =
        is_master === 1 || is_master === '1' || is_master === true ? 1 : 0;
      await db('users').where({ id: member.user_id }).update({ is_master: masterValue });
    }

    if (typeof password === 'string' && password.trim()) {
      if (!member.user_id) {
        return res.status(400).json({ error: 'Member has no user account.' });
      }
      const hash = await bcrypt.hash(password, 10);
      await db('users').where({ id: member.user_id }).update({ password: hash });
    }

    return res.json({ ok: true });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Failed to update member.' });
  }
});

export default router;
