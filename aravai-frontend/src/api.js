import axios from 'axios';
import { API_URL } from './config';
import { capture } from './exportData';

const api = axios.create({ baseURL: API_URL, timeout: 10000 });
let token = null;

export const setToken = (t) => { token = t; };
export const getToken = () => token; // weighing.js imports this for the ?token= image URLs

api.interceptors.request.use((cfg) => {
  if (token) cfg.headers.Authorization = `Bearer ${token}`;
  return cfg;
});

// Session expired / account deactivated: one 401 from a logged-in call signs the user out (AuthContext registers the handler).
// The login call itself is skipped, so a wrong password still shows its own message.
let onUnauthorized = null;
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };

api.interceptors.response.use(capture, (error) => {
  const url = String(error.config?.url || '');
  if (error.response?.status === 401 && token && !/\/auth\/login/.test(url) && onUnauthorized) {
    try { onUnauthorized(error.response?.data?.message); } catch (e) { /* ignore */ }
  }
  return Promise.reject(error);
});

// the last error text is remembered, so the message card (TopToast) can show it in red
let lastErr = null;
export const isErrMsg = (text) => !!text && text === lastErr;
export const errMsg = (e) => {
  lastErr = e.response?.data?.message ||
    (e.request ? 'Unable to connect to the server. Please check your WiFi / IP address.' : e.message);
  return lastErr;
};

export default api;