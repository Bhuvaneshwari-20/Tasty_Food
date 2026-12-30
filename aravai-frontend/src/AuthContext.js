import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import api, { setToken, setUnauthorizedHandler } from './api';
import { storage } from './storage';
import { roleCanSee } from './menu';
import { unregisterPush } from './pushNotifications';

const Ctx = createContext(null);

// Lab test rights (User & Access > Lab Tests & Approvals). Screens that list several stages open with VIEW of any of them.
export const LAB_MODULES = ['lab_raw', 'lab_pre_cooking', 'lab_pre_moisture', 'lab_post_batch_moisture', 'lab_post_sensory', 'lab_post_sensory_moisture', 'lab_after_blend'];
const VIEW_ANY = {
  raw_lab_test: ['lab_raw'],
  prebatch: ['lab_pre_cooking', 'lab_pre_moisture'],
  post_grinding_lab_test: ['lab_post_sensory', 'lab_post_sensory_moisture', 'lab_after_blend'],
  moisture_test: LAB_MODULES,
  lab_test: LAB_MODULES,
  lab_approvals: LAB_MODULES,
};

// Website only: the address bar must match what is on screen. Signed out -> /login (Back / Refresh cannot reopen a protected page).
const web = Platform.OS === 'web' && typeof window !== 'undefined';
const NEXT_KEY = 'after_login_path';
const safePath = (p) => (typeof p === 'string' && p.startsWith('/') && !p.startsWith('//') && !p.startsWith('/login') ? p : '/');
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [sessionMsg, setSessionMsg] = useState('');   // shown on the login screen after an automatic sign-out
  const loggedOut = useRef(false);                     // pressed Logout: do not come back to the old page after the next login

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

  // Signed out (logout, expired session, or a protected link opened without logging in): address bar -> /login.
  // Signed in while on /login: go to the page that was asked for (or Home); each screen still checks the user's rights.
  useEffect(() => {
    if (!web || loading) return undefined;
    if (!user) {
      const here = window.location.pathname + window.location.search;
      if (window.location.pathname !== '/login') {
        try { if (!loggedOut.current && here !== '/') window.sessionStorage.setItem(NEXT_KEY, here); } catch (e) { /* private mode */ }
        window.history.replaceState(null, '', '/login');
      }
      const back = () => { if (window.location.pathname !== '/login') window.history.replaceState(null, '', '/login'); };   // browser Back while signed out
      window.addEventListener('popstate', back);
      return () => window.removeEventListener('popstate', back);
    }
    if (window.location.pathname === '/login') {
      let next = '/';
      try { next = safePath(window.sessionStorage.getItem(NEXT_KEY)); window.sessionStorage.removeItem(NEXT_KEY); } catch (e) { /* ignore */ }
      window.history.replaceState(null, '', next);
    }
    loggedOut.current = false;
    return undefined;
  }, [user, loading]);

  const logout = async () => {
    loggedOut.current = true;
    await unregisterPush();
    await storage.del('token');
    setToken(null);
    setUser(null);
    if (web) {
      try { window.sessionStorage.removeItem(NEXT_KEY); } catch (e) { /* ignore */ }
      window.history.replaceState(null, '', '/login');   // the URL changes now, not on the next render
    }
  };

  // can('lab_pre_cooking', 'approve') - hides buttons only; the API checks every request again.
  const can = (module, action = 'view') => {
    if (!user) return false;
    if (user.role_name === 'Admin') return true;   // Admin: every module and action (the backend decides the exceptions)
    // Own access (set by Super Admin > Users): exactly the rights given, in any menu group.
    // Following a role: role level first (Super Admin = all, Admin = its groups, staff = Production / Purchase / Sales)
    const menuKey = LAB_MODULES.includes(module) ? 'lab_approvals' : /^vendor_pay_a\d$/.test(module) ? 'vendor_payment' : /^stall_(pay_a\d|issue|sales|return|close|report)$/.test(module) ? 'stall' : module;   // lab test rights live under the Lab Approvals menu entry
    if (!user.custom_access && !roleCanSee(user.role_name, menuKey)) return false;
    if (user.permissions === 'ALL') return true;
    // Read-only screens that follow an existing permission (no extra permission row needed)
     const FOLLOWS = { tracking: 'batching',process_loss: 'batching',material_overview: 'material', ingredient: 'material', factory_dashboard: 'profit_report', purchase_report: 'grn', raw_lab_test: 'lab_test', post_grinding_lab_test: 'lab_test', sales_dashboard: 'sales_invoice', stock_flow: 'profit_report', order_dispatch: 'sales_order', stall_dashboard: 'stall', stall_reports: 'stall', stall_returns: 'stall', stall_payments: 'stall', semiya_process: 'job_work', asafoetida_process: 'job_work' ,moisture_test: 'lab_test'};
    const has = (m, a) => { const p = user.permissions.find((x) => x.module === m); return !!(p && p[`can_${a}`]); };
    if (has(FOLLOWS[module] || module, action)) return true;
    return action === 'view' && !!VIEW_ANY[module] && VIEW_ANY[module].some((m) => has(m, 'view'));
  };

  return <Ctx.Provider value={{ user, loading, login, logout, can, sessionMsg }}>{children}</Ctx.Provider>;
}