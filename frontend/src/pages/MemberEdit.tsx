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

export default function MemberEdit() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [member, setMember] = useState<MemberDetail | null>(null);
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
        const [memberRes] = await Promise.allSettled([api.get(`/household-members/${id}`)]);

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

    </div>
  );
}
