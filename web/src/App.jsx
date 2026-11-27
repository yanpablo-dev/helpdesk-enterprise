import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { api, session, setUnauthorizedHandler } from './api.js';
import Layout from './components/Layout.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Home from './pages/Home.jsx';
import TicketList from './pages/TicketList.jsx';
import NewTicket from './pages/NewTicket.jsx';
import TicketDetail from './pages/TicketDetail.jsx';
import KnowledgeBase from './pages/KnowledgeBase.jsx';
import KbArticle from './pages/KbArticle.jsx';
import Requester from './pages/Requester.jsx';
import Admin from './pages/Admin.jsx';

const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

export default function App() {
  const [user, setUser] = useState(null);
  const [meta, setMeta] = useState(null);
  const [loading, setLoading] = useState(Boolean(session.token));

  const logout = useCallback(() => {
    session.token = null;
    setUser(null);
    setMeta(null);
  }, []);

  const loadMeta = useCallback(async () => setMeta(await api('/meta')), []);

  useEffect(() => {
    setUnauthorizedHandler(logout);
    if (!session.token) return;
    api('/auth/me')
      .then(async (r) => { setUser(r.user); await loadMeta(); })
      .catch(logout)
      .finally(() => setLoading(false));
  }, [logout, loadMeta]);

  async function login(token, u) {
    session.token = token;
    setUser(u);
    await loadMeta();
  }

  if (loading) return <div className="spinner" />;
  if (!user || !meta) return <Login onLogin={login} />;

  const staff = user.role !== 'solicitante';
  return (
    <Ctx.Provider value={{ user, meta, logout, loadMeta, staff, admin: user.role === 'admin' }}>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={staff ? <Dashboard /> : <Home />} />
            <Route path="chamados" element={<TicketList />} />
            <Route path="chamados/novo" element={<NewTicket />} />
            <Route path="chamados/:id" element={<TicketDetail />} />
            <Route path="conhecimento" element={<KnowledgeBase />} />
            <Route path="conhecimento/novo" element={staff ? <KbArticle editing /> : <Navigate to="/conhecimento" />} />
            <Route path="conhecimento/:id" element={<KbArticle />} />
            {staff && <Route path="solicitantes/:id" element={<Requester />} />}
            {user.role === 'admin' && <Route path="admin" element={<Admin />} />}
            <Route path="*" element={<Navigate to="/" />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </Ctx.Provider>
  );
}
