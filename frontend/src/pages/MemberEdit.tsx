import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import api, { setAuthToken } from '../api';

type MemberDetail = {
  id: number;
  household_id: number;
  user_id: number | null;
  display_name: string;
  full_name?: string | null;
  role: 'owner' | 'member';
  is_active: number;
  is_master?: number;
  allowance_amount: string | number;
  allowance_cycle: string | null;
  allowance_start_day: number | null;
};

const toManwon = (value: string | number) => {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return '';
  return Math.floor(amount / 10000);
};

type AccountRow = {
  id: number;
  name: string;
  bank_name: string | null;
  account_number_last4: string | null;
  metadata: unknown;
  is_active: number;
};

const parseMetadata = (metadata: unknown) => {
  if (!metadata) return {};
  if (typeof metadata === 'object') return metadata as Record<string, any>;
  if (typeof metadata === 'string') {
    try {
      return JSON.parse(metadata);
    } catch {
      return {};
    }
  }
  return {};
};

export default function MemberEdit() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [member, setMember] = useState<MemberDetail | null>(null);
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [accountForm, setAccountForm] = useState({
    account_name: '',
    bank_name: '',
    account_number: '',
  });
  const [accountSaving, setAccountSaving] = useState(false);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [revealAccountId, setRevealAccountId] = useState<number | null>(null);
  const [revealPassword, setRevealPassword] = useState('');
  const [revealError, setRevealError] = useState<string | null>(null);
  const [revealLoading, setRevealLoading] = useState(false);
  const [revealedNumbers, setRevealedNumbers] = useState<Record<number, string>>({});
  const [txSyncingId, setTxSyncingId] = useState<number | null>(null);
  const [form, setForm] = useState({
    full_name: '',
    role: 'member',
    allowance_amount: '',
    is_active: '1',
    is_master: '0',
    password: '',
    password_confirm: '',
  });

  useEffect(() => {
    const token = localStorage.getItem('gagyebu_token');
    setAuthToken(token);
    if (!token) return;

    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const [memberRes, accountsRes] = await Promise.allSettled([
          api.get(`/household-members/${id}`),
          api.get(`/household-members/${id}/accounts`),
        ]);

        if (memberRes.status !== 'fulfilled') {
          throw new Error('member load failed');
        }

        const data = memberRes.value.data as MemberDetail;
        setMember(data);
        setForm({
          full_name: data.full_name ?? data.display_name ?? '',
          role: data.role ?? 'member',
          allowance_amount:
            data.allowance_amount === null || data.allowance_amount === undefined
              ? ''
              : String(toManwon(data.allowance_amount)),
          is_active: String(data.is_active ?? 1),
          is_master: String(data.is_master ?? 0),
          password: '',
          password_confirm: '',
        });

        if (accountsRes.status === 'fulfilled') {
          setAccounts(accountsRes.value.data ?? []);
        } else {
          setAccounts([]);
        }
      } catch (err) {
        setError('구성원 정보를 불러오지 못했습니다.');
      } finally {
        setLoading(false);
      }
    };

    if (id) load();
  }, [id]);

  const onChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    if (name === 'password' || name === 'password_confirm') {
      setPasswordError(null);
    }
    setForm((prev) => ({ ...prev, [name]: value }));
  };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!member) return;
    if (form.password && form.password !== form.password_confirm) {
      setPasswordError('패스워드가 일치하지 않습니다.');
      return;
    }
    const manwon = form.allowance_amount === '' ? '' : Number(form.allowance_amount);
    if (manwon !== '' && !Number.isFinite(manwon)) {
      setError('용돈 금액을 숫자로 입력해 주세요.');
      return;
    }
    setSaving(true);
    setError(null);
    setPasswordError(null);
    try {
      const payload: {
        full_name: string;
        role: string;
        allowance_amount?: number;
        is_active: number;
        is_master: number;
        password?: string;
      } = {
        full_name: form.full_name,
        role: form.role,
        is_active: Number(form.is_active),
        is_master: Number(form.is_master),
      };

      if (manwon !== '') {
        payload.allowance_amount = Math.floor(Number(manwon)) * 10000;
      }
      if (form.password) {
        payload.password = form.password;
      }

      await api.put(`/household-members/${member.id}`, payload);
      navigate('/members');
    } catch (err) {
      setError('구성원 정보를 저장하지 못했습니다.');
    } finally {
      setSaving(false);
    }
  };

  const onAccountChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setAccountError(null);
    if (name === 'account_number') {
      const digitsOnly = value.replace(/\D/g, '');
      setAccountForm((prev) => ({ ...prev, [name]: digitsOnly }));
      return;
    }
    setAccountForm((prev) => ({ ...prev, [name]: value }));
  };

  const onAccountSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!member) return;
    if (!member.user_id) {
      setAccountError('연결된 계정이 없어 계좌를 등록할 수 없습니다.');
      return;
    }
    if (!accountForm.bank_name.trim() || !accountForm.account_number.trim()) {
      setAccountError('은행명과 계좌번호를 입력해 주세요.');
      return;
    }
    setAccountSaving(true);
    setAccountError(null);
    try {
      await api.post(`/household-members/${member.id}/accounts`, {
        account_name: accountForm.account_name.trim(),
        bank_name: accountForm.bank_name.trim(),
        account_number: accountForm.account_number.trim(),
      });
      const refreshed = await api.get(`/household-members/${member.id}/accounts`);
      setAccounts(refreshed.data ?? []);
      setAccountForm({ account_name: '', bank_name: '', account_number: '' });
    } catch (err) {
      setAccountError('계좌 등록에 실패했습니다.');
    } finally {
      setAccountSaving(false);
    }
  };

  const onAccountCancel = async (accountId: number) => {
    if (!member) return;
    setAccountError(null);
    try {
      await api.delete(`/household-members/${member.id}/accounts/${accountId}`);
      setAccounts((prev) => prev.filter((account) => account.id !== accountId));
    } catch (err) {
      setAccountError('계좌 취소에 실패했습니다.');
    }
  };

  const onRevealOpen = (accountId: number) => {
    setRevealAccountId(accountId);
    setRevealPassword('');
    setRevealError(null);
  };

  const onRevealCancel = () => {
    setRevealAccountId(null);
    setRevealPassword('');
    setRevealError(null);
  };

  const onRevealSubmit = async (accountId: number) => {
    if (!member) return;
    if (!revealPassword.trim()) {
      setRevealError('패스워드를 입력해 주세요.');
      return;
    }
    setRevealLoading(true);
    setRevealError(null);
    try {
      const res = await api.post(
        `/household-members/${member.id}/accounts/${accountId}/reveal`,
        { password: revealPassword },
      );
      setRevealedNumbers((prev) => ({ ...prev, [accountId]: res.data.account_number }));
      onRevealCancel();
    } catch (err) {
      setRevealError('인증에 실패했습니다.');
    } finally {
      setRevealLoading(false);
    }
  };

  const statusLabel = (status: string) => {
    if (status === 'verified') return '인증됨';
    if (status === 'cancelled') return '취소됨';
    return '대기중';
  };

  const statusClass = (status: string) => {
    if (status === 'verified') return 'text-emerald-600';
    if (status === 'cancelled') return 'text-slate-400';
    return 'text-amber-600';
  };

  const onAccountSync = async () => {
    if (!member) return;
    setAccountError(null);
    setSyncing(true);
    try {
      await api.get('/openbanking/accounts');
      const refreshed = await api.get(`/household-members/${member.id}/accounts`);
      setAccounts(refreshed.data ?? []);
    } catch (err) {
      setAccountError('계좌 동기화에 실패했습니다.');
    } finally {
      setSyncing(false);
    }
  };

  const onTransactionSync = async (accountId: number) => {
    setAccountError(null);
    setTxSyncingId(accountId);
    try {
      await api.get(`/openbanking/accounts/${accountId}/transactions`);
    } catch (err) {
      setAccountError('거래내역 동기화에 실패했습니다.');
    } finally {
      setTxSyncingId(null);
    }
  };

  return (
    <div>
      <header className="mb-6">
        <h2 className="text-2xl font-bold text-slate-900">구성원 수정</h2>
        <p className="mt-2 text-sm text-slate-500">
          이름, 역할, 용돈, 사용 여부를 수정할 수 있습니다.
        </p>
      </header>

      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        {loading && <div className="text-sm text-slate-500">불러오는 중...</div>}
        {error && <div className="mb-4 text-sm text-red-600">{error}</div>}

        {!loading && member && (
          <form onSubmit={onSubmit} className="space-y-4">
            <label className="block">
              <span className="text-sm font-semibold text-slate-700">이름</span>
              <input
                name="full_name"
                value={form.full_name}
                onChange={onChange}
                className="mt-2 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm transition focus:border-emerald-400 focus:outline-none focus:ring-4 focus:ring-emerald-100"
              />
            </label>

            <label className="block">
              <span className="text-sm font-semibold text-slate-700">역할</span>
              <select
                name="role"
                value={form.role}
                onChange={onChange}
                className="mt-2 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm transition focus:border-emerald-400 focus:outline-none focus:ring-4 focus:ring-emerald-100"
              >
                <option value="member">member</option>
                <option value="owner">owner</option>
              </select>
            </label>

            <label className="block">
              <span className="text-sm font-semibold text-slate-700">용돈(만원)</span>
              <input
                type="number"
                name="allowance_amount"
                value={form.allowance_amount}
                onChange={onChange}
                min="0"
                step="1"
                className="mt-2 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm transition focus:border-emerald-400 focus:outline-none focus:ring-4 focus:ring-emerald-100"
              />
            </label>

            <label className="block">
              <span className="text-sm font-semibold text-slate-700">사용 여부</span>
              <select
                name="is_active"
                value={form.is_active}
                onChange={onChange}
                className="mt-2 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm transition focus:border-emerald-400 focus:outline-none focus:ring-4 focus:ring-emerald-100"
              >
                <option value="1">활성</option>
                <option value="0">비활성</option>
              </select>
            </label>

            <label className="block">
              <span className="text-sm font-semibold text-slate-700">관리자 여부</span>
              <select
                name="is_master"
                value={form.is_master}
                onChange={onChange}
                className="mt-2 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm transition focus:border-emerald-400 focus:outline-none focus:ring-4 focus:ring-emerald-100"
              >
                <option value="1">활성</option>
                <option value="0">비활성</option>
              </select>
            </label>

            <label className="block">
              <span className="text-sm font-semibold text-slate-700">패스워드 설정</span>
              <input
                type="password"
                name="password"
                value={form.password}
                onChange={onChange}
                placeholder={member.user_id ? '변경할 비밀번호 입력' : '연결된 계정 없음'}
                className="mt-2 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm transition focus:border-emerald-400 focus:outline-none focus:ring-4 focus:ring-emerald-100"
                disabled={!member.user_id}
              />
            </label>

            <label className="block">
              <span className="text-sm font-semibold text-slate-700">패스워드 확인</span>
              <input
                type="password"
                name="password_confirm"
                value={form.password_confirm}
                onChange={onChange}
                placeholder={member.user_id ? '비밀번호 재입력' : '연결된 계정 없음'}
                className="mt-2 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm transition focus:border-emerald-400 focus:outline-none focus:ring-4 focus:ring-emerald-100"
                disabled={!member.user_id}
              />
              {passwordError && (
                <div className="mt-2 text-xs text-red-600">{passwordError}</div>
              )}
            </label>

            <div className="flex items-center gap-2 pt-2">
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-60"
              >
                {saving ? '저장 중...' : '저장'}
              </button>
              <button
                type="button"
                onClick={() => navigate('/members')}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm text-slate-600 hover:bg-slate-50"
              >
                취소
              </button>
            </div>
          </form>
        )}
      </div>

      <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <header className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-lg font-semibold text-slate-900">계좌 등록</h3>
            <p className="mt-1 text-xs text-slate-500">
              본인인증은 오픈뱅킹 연동 후 진행됩니다. 현재는 등록 후 대기 상태로 표시됩니다.
            </p>
          </div>
          <button
            type="button"
            onClick={onAccountSync}
            disabled={syncing}
            className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-60"
          >
            {syncing ? '동기화 중...' : '오픈뱅킹 동기화'}
          </button>
        </header>

        {accountError && <div className="mb-3 text-sm text-red-600">{accountError}</div>}

        <form onSubmit={onAccountSubmit} className="space-y-3">
          <label className="block">
            <span className="text-sm font-semibold text-slate-700">계좌명</span>
            <input
              name="account_name"
              value={accountForm.account_name}
              onChange={onAccountChange}
              placeholder="예: 급여통장"
              className="mt-2 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm transition focus:border-emerald-400 focus:outline-none focus:ring-4 focus:ring-emerald-100"
            />
          </label>

          <label className="block">
            <span className="text-sm font-semibold text-slate-700">은행명</span>
            <input
              name="bank_name"
              value={accountForm.bank_name}
              onChange={onAccountChange}
              placeholder="예: 국민은행"
              className="mt-2 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm transition focus:border-emerald-400 focus:outline-none focus:ring-4 focus:ring-emerald-100"
            />
          </label>

          <label className="block">
            <span className="text-sm font-semibold text-slate-700">계좌번호</span>
            <input
              name="account_number"
              value={accountForm.account_number}
              onChange={onAccountChange}
              placeholder="숫자만 입력"
              inputMode="numeric"
              pattern="[0-9]*"
              className="mt-2 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm transition focus:border-emerald-400 focus:outline-none focus:ring-4 focus:ring-emerald-100"
            />
          </label>

          <div className="flex items-center gap-2 pt-2">
            <button
              type="submit"
              disabled={accountSaving}
              className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-60"
            >
              {accountSaving ? '등록 중...' : '계좌 등록'}
            </button>
          </div>
        </form>

        <div className="mt-6">
          <h4 className="text-sm font-semibold text-slate-700">등록된 계좌</h4>
          {accounts.length === 0 ? (
            <div className="mt-2 text-sm text-slate-500">등록된 계좌가 없습니다.</div>
          ) : (
            <div className="mt-3 space-y-2">
              {accounts.map((account) => {
                const meta = parseMetadata(account.metadata);
                const status = meta.verification_status ?? 'pending';
                const revealed = revealedNumbers[account.id];
                return (
                  <div
                    key={account.id}
                    className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="font-semibold text-slate-800">{account.name}</div>
                        <div className="text-xs text-slate-500">
                          {account.bank_name} ·{' '}
                          {revealed ? revealed : `****${account.account_number_last4}`}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className={`text-xs ${statusClass(status)}`}>
                          {statusLabel(status)}
                        </div>
                        {status === 'pending' && (
                          <button
                            type="button"
                            onClick={() => onAccountCancel(account.id)}
                            className="rounded-md border border-slate-200 px-2 py-1 text-xs text-slate-600 hover:bg-slate-50"
                          >
                            취소
                          </button>
                        )}
                        {!revealed && (
                          <button
                            type="button"
                            onClick={() => onRevealOpen(account.id)}
                            className="rounded-md border border-emerald-200 px-2 py-1 text-xs text-emerald-700 hover:bg-emerald-50"
                          >
                            번호 보기
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onTransactionSync(account.id)}
                          disabled={txSyncingId === account.id}
                          className="rounded-md border border-slate-200 px-2 py-1 text-xs text-slate-600 hover:bg-slate-50 disabled:opacity-60"
                        >
                          {txSyncingId === account.id ? '동기화 중...' : '내역 동기화'}
                        </button>
                      </div>
                    </div>

                    {revealAccountId === account.id && (
                      <div className="mt-3 rounded-lg border border-emerald-100 bg-emerald-50/40 p-3">
                        <div className="text-xs text-slate-600">
                          계좌번호 확인을 위해 비밀번호를 입력해 주세요.
                        </div>
                        <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
                          <input
                            type="password"
                            value={revealPassword}
                            onChange={(e) => setRevealPassword(e.target.value)}
                            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                            placeholder="비밀번호"
                          />
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onRevealSubmit(account.id)}
                              disabled={revealLoading}
                              className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-60"
                            >
                              {revealLoading ? '확인 중...' : '확인'}
                            </button>
                            <button
                              type="button"
                              onClick={onRevealCancel}
                              className="rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-600"
                            >
                              취소
                            </button>
                          </div>
                        </div>
                        {revealError && (
                          <div className="mt-2 text-xs text-red-600">{revealError}</div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
