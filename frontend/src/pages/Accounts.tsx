import React, { useEffect, useState } from 'react';
import api, { setAuthToken } from '../api';

type MemberOption = {
  id: number;
  display_name: string;
  full_name?: string | null;
};

type MemberDetail = {
  id: number;
  user_id: number | null;
};

type AccountRow = {
  id: number;
  name: string;
  bank_name: string | null;
  account_number_last4: string | null;
  account_type?: string | null;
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

export default function Accounts() {
  const [members, setMembers] = useState<MemberOption[]>([]);
  const [selectedMemberId, setSelectedMemberId] = useState('');
  const [memberDetail, setMemberDetail] = useState<MemberDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [accountForm, setAccountForm] = useState({
    account_name: '',
    bank_name: '',
    account_number: '',
    is_card: false,
    payment_account_id: '',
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

  useEffect(() => {
    const token = localStorage.getItem('gagyebu_token');
    setAuthToken(token);
    if (!token) return;

    const loadMembers = async () => {
      setLoading(true);
      setAccountError(null);
      try {
        const res = await api.get('/household-members');
        setMembers(res.data ?? []);
      } catch (err) {
        setAccountError('구성원 목록을 불러오지 못했습니다.');
      } finally {
        setLoading(false);
      }
    };

    loadMembers();
  }, []);

  useEffect(() => {
    const token = localStorage.getItem('gagyebu_token');
    setAuthToken(token);
    if (!token || !selectedMemberId) {
      setMemberDetail(null);
      setAccounts([]);
      return;
    }

    const loadMemberAccounts = async () => {
      setLoading(true);
      setAccountError(null);
      try {
        const [memberRes, accountsRes] = await Promise.allSettled([
          api.get(`/household-members/${selectedMemberId}`),
          api.get(`/household-members/${selectedMemberId}/accounts`),
        ]);

        if (memberRes.status === 'fulfilled') {
          setMemberDetail(memberRes.value.data ?? null);
        } else {
          setMemberDetail(null);
        }

        if (accountsRes.status === 'fulfilled') {
          setAccounts(accountsRes.value.data ?? []);
        } else {
          setAccounts([]);
        }
      } catch (err) {
        setAccountError('계좌 목록을 불러오지 못했습니다.');
      } finally {
        setLoading(false);
      }
    };

    loadMemberAccounts();
  }, [selectedMemberId]);

  const onAccountChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setAccountError(null);
    if (name === 'is_card') {
      const checked = (e.target as HTMLInputElement).checked;
      setAccountForm((prev) => ({
        ...prev,
        is_card: checked,
        account_number: checked ? prev.account_number : prev.account_number,
        payment_account_id: checked ? prev.payment_account_id : '',
      }));
      return;
    }
    if (name === 'account_number') {
      const digitsOnly = value.replace(/\D/g, '');
      setAccountForm((prev) => ({ ...prev, [name]: digitsOnly }));
      return;
    }
    setAccountForm((prev) => ({ ...prev, [name]: value }));
  };

  const onPaymentAccountChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setAccountError(null);
    const nextId = e.target.value;
    const paymentAccount = accounts.find((account) => String(account.id) === String(nextId));
    setAccountForm((prev) => ({
      ...prev,
      payment_account_id: nextId,
      bank_name: paymentAccount?.bank_name ?? prev.bank_name,
      account_number: paymentAccount?.account_number_last4
        ? String(paymentAccount.account_number_last4)
        : prev.account_number,
    }));
  };

  const onAccountSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMemberId || !memberDetail) return;
    if (!memberDetail.user_id) {
      setAccountError('연결된 계정이 없어 계좌를 등록할 수 없습니다.');
      return;
    }
    if (!accountForm.bank_name.trim()) {
      setAccountError('은행명을 입력해 주세요.');
      return;
    }
    if (accountForm.is_card) {
      if (!accountForm.payment_account_id) {
        setAccountError('결제 통장을 선택해 주세요.');
        return;
      }
    } else if (!accountForm.account_number.trim()) {
      setAccountError('계좌번호를 입력해 주세요.');
      return;
    }
    setAccountSaving(true);
    setAccountError(null);
    try {
      await api.post(`/household-members/${selectedMemberId}/accounts`, {
        account_name: accountForm.account_name.trim(),
        bank_name: accountForm.bank_name.trim(),
        account_number: accountForm.account_number.trim() || null,
        account_type: accountForm.is_card ? 'card' : 'bank',
        payment_account_id: accountForm.is_card ? accountForm.payment_account_id : null,
      });
      const refreshed = await api.get(`/household-members/${selectedMemberId}/accounts`);
      setAccounts(refreshed.data ?? []);
      setAccountForm({
        account_name: '',
        bank_name: '',
        account_number: '',
        is_card: false,
        payment_account_id: '',
      });
    } catch (err) {
      setAccountError('계좌 등록에 실패했습니다.');
    } finally {
      setAccountSaving(false);
    }
  };

  const onAccountCancel = async (accountId: number) => {
    if (!selectedMemberId) return;
    setAccountError(null);
    try {
      await api.delete(`/household-members/${selectedMemberId}/accounts/${accountId}`);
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
    if (!selectedMemberId) return;
    if (!revealPassword.trim()) {
      setRevealError('비밀번호를 입력해 주세요.');
      return;
    }
    setRevealLoading(true);
    setRevealError(null);
    try {
      const res = await api.post(
        `/household-members/${selectedMemberId}/accounts/${accountId}/reveal`,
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
    setAccountError(null);
    setSyncing(true);
    try {
      await api.get('/openbanking/accounts');
      if (selectedMemberId) {
        const refreshed = await api.get(`/household-members/${selectedMemberId}/accounts`);
        setAccounts(refreshed.data ?? []);
      }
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
        <h2 className="text-2xl font-bold text-slate-900">계좌/결제수단</h2>
        <p className="mt-2 text-sm text-slate-500">
          구성원별 계좌를 등록하고 동기화할 수 있습니다.
        </p>
      </header>

      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <label className="block">
          <span className="text-sm font-semibold text-slate-700">구성원 선택</span>
          <select
            value={selectedMemberId}
            onChange={(e) => setSelectedMemberId(e.target.value)}
            className="mt-2 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
          >
            <option value="">선택 안 함</option>
            {members.map((member) => {
              const name =
                member.full_name && member.full_name.trim()
                  ? member.full_name
                  : member.display_name;
              return (
                <option key={member.id} value={member.id}>
                  {name}
                </option>
              );
            })}
          </select>
        </label>

        {loading && <div className="mt-3 text-sm text-slate-500">불러오는 중...</div>}
        {accountError && <div className="mt-3 text-sm text-red-600">{accountError}</div>}

        {selectedMemberId && (
          <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <header className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-lg font-semibold text-slate-900">계좌 등록</h3>
                <p className="mt-1 text-xs text-slate-500">
                  오픈뱅킹 연동 시 계좌가 자동으로 등록됩니다. 직접 등록도 가능합니다.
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
                  disabled={accountForm.is_card && !!accountForm.payment_account_id}
                  className="mt-2 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm transition focus:border-emerald-400 focus:outline-none focus:ring-4 focus:ring-emerald-100"
                />
              </label>

              <label className="flex items-center gap-2 text-sm text-slate-600">
                <input
                  type="checkbox"
                  name="is_card"
                  checked={accountForm.is_card}
                  onChange={onAccountChange}
                />
                신용카드
              </label>

              {accountForm.is_card && (
                <label className="block">
                  <span className="text-sm font-semibold text-slate-700">결제 통장</span>
                  <select
                    value={accountForm.payment_account_id}
                    onChange={onPaymentAccountChange}
                    className="mt-2 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
                  >
                    <option value="">선택</option>
                    {accounts
                      .filter((account) => account.account_type !== 'card')
                      .map((account) => (
                        <option key={account.id} value={String(account.id)}>
                          {account.bank_name} · {account.name}
                        </option>
                      ))}
                  </select>
                </label>
              )}

              <label className="block">
                <span className="text-sm font-semibold text-slate-700">계좌번호</span>
                <input
                  name="account_number"
                  value={accountForm.account_number}
                  onChange={onAccountChange}
                  placeholder={accountForm.is_card ? '선택 입력 (끝 4자리)' : '숫자만 입력'}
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
                    const paymentAccountId = meta.payment_account_id
                      ? Number(meta.payment_account_id)
                      : null;
                    const paymentAccount = paymentAccountId
                      ? accounts.find((item) => item.id === paymentAccountId)
                      : null;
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
                            {account.account_type === 'card' && paymentAccount && (
                              <div className="mt-1 text-xs text-slate-500">
                                결제 통장: {paymentAccount.bank_name} · {paymentAccount.name}
                              </div>
                            )}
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
        )}
      </div>
    </div>
  );
}
