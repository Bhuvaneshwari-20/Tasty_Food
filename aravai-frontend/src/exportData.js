// Remembers what each web page loaded from the API, so any page can be exported to PDF / Excel.
const store = new Map(); // page path -> Map(request key -> {url, params, data})
const SKIP = /auth|notification|\/meta|next-no|weight-image|register-reports/;
const HIDE = /^id$|_id$|password|token|hash|secret|^otp|^pin$|photo|image|request_key/i;
const here = () => (typeof window !== 'undefined' && window.location ? window.location.pathname : '');

export function capture(res) {
  const { url, params, method } = res.config;
  const data = res.data?.data;
  if (method !== 'get' || !data || typeof data !== 'object' || SKIP.test(url)) return res;
  const { page, ...rest } = params || {};
  if (!store.has(here())) store.set(here(), new Map());
  store.get(here()).set(`${url.split('?')[0]}`, { url, params: rest, data });
  return res;
}

// paged lists (usePagedList) tell here which API path / filters filled their `items`, so an export can fetch every page
const paged = new WeakMap();
export const registerPaged = (items, source) => { if (items && typeof items === 'object') paged.set(items, source); };
export const pagedSource = (items) => (items && typeof items === 'object' ? paged.get(items) : undefined);

export const label = (k) => k.replace(/^\//, '').replace(/\/\d+/g, '').replace(/[_\-/]+/g, ' ').trim().toUpperCase() || 'DATA';
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

// every table (array of objects) and every group of totals inside one response
function tables(name, v, out, depth = 0) {
  if (Array.isArray(v)) {
    const rows = v.filter(isObj);
    if (rows.length) out.push({ name, rows });
  } else if (isObj(v) && depth < 3) {
    const plain = Object.entries(v).filter(([k, val]) => !HIDE.test(k) && !/^(page|total_pages|limit)$/.test(k) && val !== null && typeof val !== 'object');
    if (plain.length && !v.items) out.push({ name: `${name} SUMMARY`, rows: plain.map(([k, val]) => ({ field: label(k), value: val })) });
    Object.entries(v).forEach(([k, val]) => { if (val && typeof val === 'object') tables(k === 'items' ? name : `${name} ${label(k)}`, val, out, depth + 1); });
  }
}

export const pageSets = () => [...(store.get(here())?.entries() || [])].flatMap(([key, s]) => {
  const out = []; tables(label(key), s.data, out);
  return out.map((t) => ({ ...t, source: s }));
});

// paginated lists: fetch every page before exporting
export async function allRows(api, set) {
  const { data, url, params } = set.source;
  if (!(data.total_pages > 1) || !Array.isArray(data.items) || set.rows[0] !== data.items[0]) return set.rows;
  const rows = [];
  for (let page = 1; page <= data.total_pages; page++) rows.push(...(await api.get(url, { params: { ...params, page } })).data.data.items);
  return rows;
}

// the fields of a table that go into a file (the "Columns" picker lists these)
export const sheetKeys = (rows) => [...new Set(rows.flatMap(Object.keys))].filter((k) => !HIDE.test(k) && rows.some((r) => r[k] !== null && r[k] !== '' && typeof r[k] !== 'object'));

export function toSheet(name, rows, skip = []) {
  const keys = sheetKeys(rows).filter((k) => !skip.includes(k));
  const val = (v) => {
    if (v === null || v === undefined || typeof v === 'object') return '';
    return typeof v === 'string' && /^-?(0|[1-9]\d{0,11})(\.\d+)?$/.test(v) ? Number(v) : v;
  };
  return { name, head: keys.map(label), rows: rows.map((r) => keys.map((k) => val(r[k]))) };
}
