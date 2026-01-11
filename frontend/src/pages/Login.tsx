import React, { useState } from 'react';
import api, { setAuthToken } from '../api';
import { useNavigate } from 'react-router-dom';

export default function Login() {
  const [userId, setUserId] = useState('demo');
  const [password, setPassword] = useState('password');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userId.trim() || !password) {
      setError('아이디와 비밀번호를 입력하세요.');
      return;
    }
    setLoading(true);
    try {
      const res = await api.post('/auth/login', { user_id: userId, password });
      const { token } = res.data;
      setAuthToken(token);
      localStorage.setItem('gagyebu_token', token);
      navigate('/');
    } catch (err: unknown) {
      const msg =
        err && typeof err === 'object' && 'response' in err
          ? (err as any).response?.data?.error || 'Network error'
          : 'Network error';
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="w-full max-w-md">
          <header className="mb-6 text-center">
            <div className="mx-auto mb-3 inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-4 py-1 text-xs font-semibold uppercase tracking-[0.2em] text-emerald-700">
              LOGIN
            </div>
            <h1 className="text-3xl font-bold text-slate-900">가계부</h1>
          </header>

          <main className="rounded-2xl border border-emerald-100 bg-white p-6 shadow-sm">
            <form onSubmit={submit} className="space-y-4">
              <label className="block">
                <span className="text-sm font-semibold text-slate-700">아이디</span>
                <input
                  value={userId}
                  onChange={(e) => setUserId(e.target.value)}
                  className="mt-2 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm transition focus:border-emerald-400 focus:outline-none focus:ring-4 focus:ring-emerald-100"
                  placeholder="demo"
                  autoComplete="username"
                  aria-label="user id"
                />
              </label>

              <label className="block">
                <span className="text-sm font-semibold text-slate-700">비밀번호</span>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="mt-2 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm transition focus:border-emerald-400 focus:outline-none focus:ring-4 focus:ring-emerald-100"
                  placeholder="password"
                  autoComplete="current-password"
                  aria-label="password"
                />
              </label>

              <button
                type="submit"
                disabled={loading}
                className="mt-2 w-full rounded-xl bg-emerald-600 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-60 cursor-pointer disabled:cursor-not-allowed focus:outline-none focus:ring-4 focus:ring-emerald-200"
              >
                {loading ? '로그인 중...' : '로그인'}
              </button>

              {error && <div className="text-sm text-red-600">{error}</div>}

              <div className="rounded-lg border border-amber-200/60 bg-amber-50 px-3 py-2 text-center text-xs text-amber-700">
                데모 계정: demo / password
              </div>
            </form>
          </main>
        </div>
      </div>
    </div>
  );
}
