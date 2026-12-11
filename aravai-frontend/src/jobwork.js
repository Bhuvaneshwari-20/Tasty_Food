// Shared bits of the Semiya and Asafoetida workflows inside Packing & Job Work.
//   Semiya     : buy / inward covers -> send empty covers to a vendor -> receive filled packets -> Finished Goods
//   Asafoetida : receive READY-FILLED packs from the vendor -> apply our company label -> Finished Goods
// The two processes use separate API namespaces and are never mixed (no covers for Asafoetida, no labels for Semiya).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import api, { errMsg } from './api';

export const JW_API = { semiya: '/job-work/semiya', asafoetida: '/job-work/asafoetida' };

export const day = (d) => String(d || '').slice(0, 10);
export const unitOf = (u) => (/[A-Za-z]/.test(u || '') ? String(u).toLowerCase() : 'pcs');
export const n0 = (x) => (x === '' || x == null || Number.isNaN(Number(x)) ? 0 : Number(x));
export const r3 = (n) => Math.round(n * 1000) / 1000;

// One-time key for every save. The server ignores a second request that carries the same key,
// so a double tap / slow network retry can never post the same Finished Goods entry twice.
export const newRef = (prefix) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

// Label status of an Asafoetida receipt
export const LABEL_STATUS = {
  PENDING: ['Label pending', 'warn'],
  IN_PROGRESS: ['Labelling', 'info'],
  COMPLETED: ['Completed', 'ok'],
};
export const labelStatusOf = (s) => {
  const x = LABEL_STATUS[s];
  return { label: x ? x[0] : String(s || '').replace(/_/g, ' '), tone: x ? x[1] : 'grey' };
};

// GET a list endpoint: { data, loading, err, reload }
export function useJwList(path, params) {
  const [data, setData] = useState({ items: [] });
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const key = JSON.stringify(params || {});
  const load = useCallback(async () => {
    setErr('');
    try { setData((await api.get(path, { params })).data.data || { items: [] }); } catch (e) { setErr(errMsg(e)); }
    setLoading(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, key]);
  useEffect(() => { load(); }, [load]);
  return { data, loading, err, reload: load };
}

// Dropdown data of a form. Read again every time the form opens, so stock figures are never old.
export function useJwLookups(path, enabled, empty) {
  const [lk, setLk] = useState(empty);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!enabled) return undefined;
    let live = true;
    setErr('');
    api.get(`${path}/lookups`).then((r) => { if (live) setLk({ ...empty, ...r.data.data }); }).catch((e) => { if (live) setErr(errMsg(e)); });
    return () => { live = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, enabled]);
  return { lk, err };
}

// Save button helper: shows the loading state and blocks a second tap while the first save is still running.
export function useSaver() {
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const lock = useRef(false);
  const run = async (fn) => {
    if (lock.current) return;
    lock.current = true; setSaving(true); setErr('');
    try { await fn(); } catch (e) { setErr(errMsg(e)); } finally { lock.current = false; setSaving(false); }
  };
  return { saving, err, setErr, run };
}

export const useSearch = (items, pick) => {
  const [search, setSearch] = useState('');
  const shown = useMemo(() => {
    const n = search.trim().toLowerCase();
    return n ? items.filter((r) => pick(r).toLowerCase().includes(n)) : items;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, search]);
  return { search, setSearch, shown };
};
