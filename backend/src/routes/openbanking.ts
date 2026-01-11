import crypto from 'crypto';
import express from 'express';
import db from '../db/knex';
import { requireAuth, AuthedRequest } from '../middleware/auth';

const router = express.Router();

type StateEntry = {
  userId: number;
  createdAt: number;
};

const stateStore = new Map<string, StateEntry>();
const STATE_TTL_MS = 5 * 60 * 1000;

const cleanupStates = () => {
  const now = Date.now();
  for (const [key, value] of stateStore.entries()) {
    if (now - value.createdAt > STATE_TTL_MS) stateStore.delete(key);
  }
};

router.get('/authorize', requireAuth, (req: AuthedRequest, res) => {
  const clientId = process.env.OPENBANKING_CLIENT_ID;
  const redirectUri = process.env.OPENBANKING_CALLBACK_URL;
  const scope = process.env.OPENBANKING_SCOPE || 'login';
  const authUrl =
    process.env.OPENBANKING_AUTH_URL || 'https://testapi.openbanking.or.kr/oauth/2.0/authorize';

  if (!clientId || !redirectUri) {
    return res.status(500).json({ error: 'OpenBanking env not configured.' });
  }

  cleanupStates();
  const state = crypto.randomBytes(16).toString('hex');
  stateStore.set(state, { userId: req.user!.id, createdAt: Date.now() });

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri,
    scope,
    state,
  });

  return res.json({ authorize_url: `${authUrl}?${params.toString()}`, state });
});

router.get('/callback', (req, res) => {
  const code = String(req.query.code || '');
  const state = String(req.query.state || '');
  if (!code || !state) {
    return res.status(400).json({ error: 'Missing code or state.' });
  }

  cleanupStates();
  const entry = stateStore.get(state);
  if (!entry) return res.status(400).json({ error: 'Invalid state.' });
  stateStore.delete(state);

  return res.redirect(`/api/openbanking/token?code=${encodeURIComponent(code)}&user_id=${entry.userId}`);
});

router.get('/token', async (req, res) => {
  try {
    const code = String(req.query.code || '');
    const userId = Number(req.query.user_id || 0);
    if (!code || !userId) return res.status(400).json({ error: 'Missing code or user_id.' });

    const clientId = process.env.OPENBANKING_CLIENT_ID;
    const clientSecret = process.env.OPENBANKING_CLIENT_SECRET;
    const redirectUri = process.env.OPENBANKING_CALLBACK_URL;
    const tokenUrl =
      process.env.OPENBANKING_TOKEN_URL || 'https://testapi.openbanking.or.kr/oauth/2.0/token';

    if (!clientId || !clientSecret || !redirectUri) {
      return res.status(500).json({ error: 'OpenBanking env not configured.' });
    }

    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
    });

    const tokenRes = await fetch(tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });

    if (!tokenRes.ok) {
      const text = await tokenRes.text();
      return res.status(502).json({ error: 'Token request failed.', detail: text });
    }

    const tokenData = await tokenRes.json();
    const expiresIn = Number(tokenData.expires_in || 0);
    const expiresAt = new Date(Date.now() + expiresIn * 1000);

    await db('openbanking_tokens')
      .insert({
        user_id: userId,
        access_token: tokenData.access_token,
        refresh_token: tokenData.refresh_token,
        token_type: tokenData.token_type,
        scope: tokenData.scope,
        expires_at: expiresAt,
      })
      .onConflict('user_id')
      .merge({
        access_token: tokenData.access_token,
        refresh_token: tokenData.refresh_token,
        token_type: tokenData.token_type,
        scope: tokenData.scope,
        expires_at: expiresAt,
      });

    return res.json({ ok: true });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Failed to exchange token.' });
  }
});

router.get('/accounts', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const userId = req.user!.id;
    const tokenRow = await db('openbanking_tokens').where({ user_id: userId }).first();
    if (!tokenRow) return res.status(400).json({ error: 'OpenBanking token missing.' });

    const accountUrl =
      process.env.OPENBANKING_ACCOUNT_LIST_URL ||
      'https://testapi.openbanking.or.kr/v2.0/user/me';

    const accountRes = await fetch(accountUrl, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${tokenRow.access_token}`,
        'Content-Type': 'application/json',
      },
    });

    if (!accountRes.ok) {
      const text = await accountRes.text();
      return res.status(502).json({ error: 'Account list request failed.', detail: text });
    }

    const data = await accountRes.json();
    const list = Array.isArray(data?.res_list) ? data.res_list : [];

    const household = await db('household_members')
      .select('household_id')
      .where('user_id', userId)
      .first();

    const householdId = household?.household_id ?? null;
    if (!householdId) return res.status(400).json({ error: 'Household not found.' });

    for (const item of list) {
      const externalId = item.fintech_use_num || item.account_num_masked || item.bank_code_std;
      if (!externalId) continue;

      const bankName = item.bank_name || item.bank_name_kor || null;
      const masked = String(item.account_num_masked || '').replace(/\s/g, '');
      const last4 = masked.replace(/\D/g, '').slice(-4) || null;
      const name = item.account_alias || item.account_name || (bankName ? `${bankName} 계좌` : '계좌');

      const metadata = {
        verification_status: 'verified',
        provider: 'openbanking',
        raw: item,
      };

      const existing = await db('accounts')
        .select('id')
        .where({ user_id: userId, household_id: householdId, external_id: externalId })
        .first();

      if (existing) {
        await db('accounts')
          .where({ id: existing.id })
          .update({
            name,
            bank_name: bankName,
            account_number_last4: last4,
            metadata: JSON.stringify(metadata),
            is_active: 1,
          });
      } else {
        await db('accounts').insert({
          household_id: householdId,
          user_id: userId,
          name,
          bank_name: bankName,
          account_type: 'bank',
          account_number_last4: last4,
          external_id: externalId,
          metadata: JSON.stringify(metadata),
          is_active: 1,
        });
      }
    }

    return res.json({ ok: true, count: list.length });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Failed to sync accounts.' });
  }
});

router.get('/accounts/:accountId/transactions', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const accountId = Number(req.params.accountId);
    if (!accountId) return res.status(400).json({ error: 'Invalid account id.' });

    const account = await db('accounts')
      .select('id', 'user_id', 'household_id', 'external_id')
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

    if (!account.external_id) {
      return res.status(400).json({ error: 'Account is not linked to OpenBanking.' });
    }

    const tokenRow = await db('openbanking_tokens').where({ user_id: account.user_id }).first();
    if (!tokenRow) return res.status(400).json({ error: 'OpenBanking token missing.' });

    const bankTranId = process.env.OPENBANKING_BANK_TRAN_ID;
    const tranUrl =
      process.env.OPENBANKING_TRANSACTIONS_URL ||
      'https://testapi.openbanking.or.kr/v2.0/account/transaction_list/fin_num';
    if (!bankTranId) {
      return res.status(500).json({ error: 'OPENBANKING_BANK_TRAN_ID not configured.' });
    }

    const fromDate = String(req.query.from || '');
    const toDate = String(req.query.to || '');
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    const today = `${yyyy}${mm}${dd}`;
    const start = fromDate || today;
    const end = toDate || today;
    const tranDtime = `${today}${String(now.getHours()).padStart(2, '0')}${String(
      now.getMinutes(),
    ).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`;

    const body = {
      bank_tran_id: bankTranId,
      fintech_use_num: account.external_id,
      inquiry_type: 'A',
      inquiry_base: 'D',
      from_date: start,
      to_date: end,
      sort_order: 'D',
      tran_dtime: tranDtime,
    };

    const tranRes = await fetch(tranUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenRow.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    if (!tranRes.ok) {
      const text = await tranRes.text();
      return res.status(502).json({ error: 'Transaction list request failed.', detail: text });
    }

    const data = await tranRes.json();
    const list = Array.isArray(data?.res_list) ? data.res_list : [];

    const ensureCategory = async (kind: 'income' | 'expense') => {
      const name = kind === 'income' ? '미분류-수입' : '미분류-지출';
      const existing = await db('categories')
        .select('id')
        .where({ user_id: account.user_id, household_id: account.household_id, name, kind })
        .first();
      if (existing) return existing.id;
      const [id] = await db('categories').insert({
        user_id: account.user_id,
        household_id: account.household_id,
        name,
        kind,
        is_active: 1,
      });
      return id;
    };

    let inserted = 0;
    for (const item of list) {
      const tranId = item.bank_tran_id || item.tran_id || item.tran_seq || null;
      const amountRaw = String(item.tran_amt || item.balance_amt || '0').replace(/,/g, '');
      const amount = Math.abs(Number(amountRaw || 0));
      const inout = String(item.inout_type || item.tran_type || '').toLowerCase();
      const flow = inout.includes('in') ? 'in' : 'out';
      const occurredAt = String(item.tran_date || item.tran_dtime || '').slice(0, 8);
      const date = occurredAt
        ? `${occurredAt.slice(0, 4)}-${occurredAt.slice(4, 6)}-${occurredAt.slice(6, 8)}`
        : new Date().toISOString().slice(0, 10);

      let exists = false;
      if (tranId) {
        const row = await db('transactions')
          .select('id')
          .where({ account_id: account.id })
          .andWhereRaw(
            "JSON_EXTRACT(metadata, '$.provider_tran_id') = ?",
            [String(tranId)],
          )
          .first();
        exists = !!row;
      }

      if (exists || amount === 0) continue;
      const categoryId = await ensureCategory(flow === 'in' ? 'income' : 'expense');

      const metadata = {
        provider: 'openbanking',
        provider_tran_id: tranId,
        raw: item,
      };

      await db('transactions').insert({
        user_id: account.user_id,
        household_id: account.household_id,
        member_id: null,
        account_id: account.id,
        category_id: categoryId,
        amount,
        flow,
        occurred_at: date,
        metadata: JSON.stringify(metadata),
      });
      inserted += 1;
    }

    return res.json({ ok: true, fetched: list.length, inserted });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Failed to sync transactions.' });
  }
});

export default router;
