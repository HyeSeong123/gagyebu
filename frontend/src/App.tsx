import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import AppLayout from './layouts/AppLayout';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Reports from './pages/Reports';
import Members from './pages/Members';
import MemberEdit from './pages/MemberEdit';
import MemberCreate from './pages/MemberCreate';
import TransactionImport from './pages/TransactionImport';
import Accounts from './pages/Accounts';
import AssetsMember from './pages/AssetsMember';
import Categories from './pages/Categories';
import MenuAdmin from './pages/MenuAdmin';

const hasAuthToken = () => Boolean(localStorage.getItem('gagyebu_token'));

function RequireAuth({ children }: { children: React.ReactElement }) {
  if (!hasAuthToken()) {
    return <Navigate to="/login" replace />;
  }
  return children;
}

function LoginRoute() {
  if (hasAuthToken()) {
    return <Navigate to="/dashboard" replace />;
  }
  return <Login />;
}

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginRoute />} />
        <Route
          element={(
            <RequireAuth>
              <AppLayout />
            </RequireAuth>
          )}
        >
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/members" element={<Members />} />
          <Route path="/members/new" element={<MemberCreate />} />
          <Route path="/members/:id/edit" element={<MemberEdit />} />
          <Route path="/accounts" element={<Accounts />} />
          <Route path="/transactions/import" element={<TransactionImport />} />
          <Route path="/assets/member/:id" element={<AssetsMember />} />
          <Route path="/categories" element={<Categories />} />
          <Route path="/member-admin/menus" element={<MenuAdmin />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}

export default App;
