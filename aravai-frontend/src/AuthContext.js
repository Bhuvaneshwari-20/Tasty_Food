import React, { createContext, useContext, useEffect, useState } from 'react';
import api, { setToken, setUnauthorizedHandler } from './api';
import { storage } from './storage';
import { roleCanSee } from './menu';
import { unregisterPush } from './pushNotifications';

const Ctx = createContext(null);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [sessionMsg, setSessionMsg] = useState('');   // shown on the login screen after an automatic sign-out

  useEffect(() => {
    (async () => {
      try {
        const t = await storage.get('token');
        if (t) {
          setToken(t);
          const r = await api.get('/auth/me');
          setUser(r.data.data);
        }
      } catch (e) {
        if (e.response?.status === 401) { await storage.del('token'); setToken(null); }
      }
      setLoading(false);
    })();
  }, []);

  // token expired (12h) or account deactivated while the app is open: sign out once, instead of every screen failing
  useEffect(() => {
    setUnauthorizedHandler(async (msg) => {
      setToken(null);
      try { await storage.del('token'); } catch (e) { /* ignore */ }
      setSessionMsg(msg && /inactive|deactivated/i.test(msg) ? 'Your account was deactivated. Contact your admin.' : 'Your session has expired. Please log in again.');
      setUser(null);
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  const login = async (username, password) => {
    const r = await api.post('/auth/login', { username, password });
    await storage.set('token', r.data.data.token);
    setToken(r.data.data.token);
    setSessionMsg('');
    setUser({ ...r.data.data.user, weak_password: !!r.data.data.weak_password });
  };

  const logout = async () => {
     await unregisterPush();
    await storage.del('token');
    setToken(null);
    setUser(null);
  };

  const can = (module, action = 'view') => {
    if (!user) return false;
    // Own access (set by Super Admin > Users): exactly the rights given, in any menu group.
    // Following a role: role level first (Super Admin = all, Admin = its groups, staff = Production / Purchase / Sales)
    if (!user.custom_access && !roleCanSee(user.role_name, module)) return false;
    if (user.permissions === 'ALL') return true;
    // Read-only screens that follow an existing permission (no extra permission row needed)
     const FOLLOWS = { tracking: 'batching',process_loss: 'batching',material_overview: 'material', ingredient: 'material', factory_dashboard: 'profit_report', purchase_report: 'grn', raw_lab_test: 'lab_test', post_grinding_lab_test: 'lab_test', sales_dashboard: 'sales_invoice', stock_flow: 'profit_report', order_dispatch: 'sales_order', stall_dashboard: 'stall', stall_reports: 'stall', stall_returns: 'stall', semiya_process: 'job_work', asafoetida_process: 'job_work' ,moisture_test: 'lab_test'};
    const mod = FOLLOWS[module] || module;
    const p = user.permissions.find((x) => x.module === mod);
    return !!(p && p[`can_${action}`]);
  };

  return <Ctx.Provider value={{ user, loading, login, logout, can, sessionMsg }}>{children}</Ctx.Provider>;
}