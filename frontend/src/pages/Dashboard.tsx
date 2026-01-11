import React, { useEffect, useState } from 'react';
import api, { setAuthToken } from '../api';

export default function Dashboard() {
  const [transactions, setTransactions] = useState<any[]>([]);

  useEffect(() => {
    const t = async () => {
      try {
        const token = localStorage.getItem('gagyebu_token');
        if (token) setAuthToken(token);
        const res = await api.get('/transactions?limit=20');
        setTransactions(res.data);
      } catch (err) {
        console.error(err);
      }
    };
    t();
  }, []);

  return (
    <div style={{ padding: 20 }}>
      <h2>거래 목록 (최근 20)</h2>
      <table border={1} cellPadding={6}>
        <thead>
          <tr>
            <th>날짜</th>
            <th>카테고리</th>
            <th>계좌</th>
            <th>금액</th>
            <th>유형</th>
            <th>메모</th>
          </tr>
        </thead>
        <tbody>
          {transactions.map((t) => (
            <tr key={t.id}>
              <td>{t.occurred_at}</td>
              <td>{t.category_name} ({t.category_kind})</td>
              <td>{t.account_name}</td>
              <td style={{ textAlign: 'right' }}>{t.amount}</td>
              <td>{t.flow}</td>
              <td>{t.note}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
