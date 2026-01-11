import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { setAuthToken } from '../api';

type MemberRow = {
  id: number;
  household_id: number;
  display_name: string;
  full_name?: string | null;
  role: string;
  is_active: number;
  allowance_amount: string | number;
  allowance_cycle: string | null;
  allowance_start_day: number | null;
};

const toManwon = (value: string | number) => {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return '';
  return Math.floor(amount / 10000);
};

export default function Members() {
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const token = localStorage.getItem('gagyebu_token');
    setAuthToken(token);
    if (!token) return;

    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await api.get('/household-members');
        setMembers(res.data ?? []);
      } catch (err) {
        setError('구성원 목록을 불러오지 못했습니다.');
      } finally {
        setLoading(false);
      }
    };

    load();
  }, []);

  return (
    <div>
      <header className="mb-6 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">구성원</h2>
          <p className="mt-2 text-sm text-slate-500">가계부에 속한 구성원 목록입니다.</p>
        </div>
        <Link
          to="/members/new"
          className="inline-flex items-center justify-center rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700"
        >
          구성원 등록
        </Link>
      </header>

      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        {loading && <div className="text-sm text-slate-500">불러오는 중...</div>}
        {error && <div className="text-sm text-red-600">{error}</div>}

        {!loading && !error && (
          <>
            <div className="space-y-3 md:hidden">
              {members.length === 0 && (
                <div className="rounded-xl border border-slate-200 px-3 py-4 text-sm text-slate-500">
                  등록된 구성원이 없습니다.
                </div>
              )}
              {members.map((member) => {
                const manwon = toManwon(member.allowance_amount);
                const allowanceLabel = manwon === '' ? '-' : `${manwon}만원`;
                const name =
                  member.full_name && member.full_name.trim()
                    ? member.full_name
                    : member.display_name;
                return (
                  <div
                    key={member.id}
                    className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-base font-semibold text-slate-900">{name}</div>
                        <div className="mt-1 text-xs text-slate-500">
                          {member.role} · {member.is_active ? '활성' : '비활성'}
                        </div>
                      </div>
                      <Link
                        to={`/members/${member.id}/edit`}
                        className="rounded-lg border border-slate-200 px-2 py-1 text-xs text-slate-600"
                      >
                        수정
                      </Link>
                    </div>
                    <div className="mt-3 text-sm text-slate-700">
                      용돈: {allowanceLabel}
                      {member.allowance_start_day ? ` (${member.allowance_start_day}일)` : ''}
                    </div>
                  </div>
                );
              })}
            </div>

            <table className="hidden w-full text-sm md:table">
              <thead className="text-left text-xs uppercase tracking-wide text-slate-400">
                <tr>
                  <th className="px-2 py-2">이름</th>
                  <th className="px-2 py-2">역할</th>
                  <th className="px-2 py-2">용돈</th>
                  <th className="px-2 py-2">상태</th>
                  <th className="px-2 py-2">관리</th>
                </tr>
              </thead>
              <tbody>
                {members.length === 0 && (
                  <tr>
                    <td className="px-2 py-3 text-slate-500" colSpan={5}>
                      등록된 구성원이 없습니다.
                    </td>
                  </tr>
                )}
                {members.map((member) => {
                  const manwon = toManwon(member.allowance_amount);
                  const allowanceLabel = manwon === '' ? '-' : `${manwon}만원`;
                  const name =
                    member.full_name && member.full_name.trim()
                      ? member.full_name
                      : member.display_name;
                  return (
                    <tr key={member.id} className="border-t border-slate-100">
                      <td className="px-2 py-3 font-medium text-slate-800">{name}</td>
                      <td className="px-2 py-3 text-slate-600">{member.role}</td>
                      <td className="px-2 py-3 text-slate-600">
                        {allowanceLabel}
                        {member.allowance_start_day ? ` (${member.allowance_start_day}일)` : ''}
                      </td>
                      <td className="px-2 py-3 text-slate-600">
                        {member.is_active ? '활성' : '비활성'}
                      </td>
                      <td className="px-2 py-3">
                        <Link
                          to={`/members/${member.id}/edit`}
                          className="rounded-lg border border-slate-200 px-2 py-1 text-xs text-slate-600 hover:bg-slate-50"
                        >
                          수정
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </>
        )}
      </div>
    </div>
  );
}
