import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, StyleSheet, Pressable, TextInput, Platform } from 'react-native';
import { Text } from 'react-native-paper';
import { useFocusEffect } from '@react-navigation/native';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import MaterialTraceModal from '../../components/MaterialTraceModal';
import ModalShell from '../../components/ModalShell';
import MaterialReceiptModal from '../../components/MaterialReceiptModal';
import ConfirmDialog from '../../components/ConfirmDialog';
import PageToolbar from '../../components/PageToolbar';
import usePagedList from '../../hooks/usePagedList';
import useDebounce from '../../hooks/useDebounce';
import useLayout from '../../hooks/useLayout';
import Badge from '../../components/Badge';
import StatCard from '../../components/StatCard';
import LoadingView from '../../components/LoadingView';
import EmptyView from '../../components/EmptyView';
import FilterChips from '../../components/FilterChips';
import DataTable, { CellMain, CellSub } from '../../components/ui/DataTable';
import SelectField from '../../components/SelectField';
import DateField from '../../components/DateField';
import useOptions from '../../hooks/useOptions';
import { costOf, txnRate, txnValue } from '../../purchase';
import { COLORS, FONT, fmt, money } from '../../theme';

// Material Stock page = 3 tabs:
//   Materials - stock card of each material. "Material Receipt" button adds stock (vendor, invoice, material, quantity).
//               Pencil = edit that material's saved receipt (vendor, invoice no, quantity, date fetched into the form), trash = delete
//               Pack covers (material type COVER) also show the pieces left under the kg.
//   Purchase History - every stock inward as its own dated line (date, material, vendor, reference / GRN, quantity, rate, value). Filters: dates, material, vendor
//   Overview  - stock overview of each material (totals in / out, status) + Stock In / Out tables and history. Eye -> material trace
const TABS = [
  { value: 'materials', label: 'Materials' },
  { value: 'cover', label: 'Cover' },
  { value: 'history', label: 'Purchase History' },
  { value: 'overview', label: 'Overview' },
];

const pad2 = (n) => String(n).padStart(2, '0');
const isoDay = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const periodFrom = (p) => {
  const d = new Date();
  if (p === 'month') { d.setDate(1); return isoDay(d); }
  if (p === '30') { d.setDate(d.getDate() - 30); return isoDay(d); }
  return undefined; // all time
};
const fmtDate = (iso) => { const d = new Date(`${String(iso).slice(0, 10)}T00:00:00`); return `${pad2(d.getDate())} ${d.toLocaleString('en-US', { month: 'short' })} ${d.getFullYear()}`; };
const low = (u) => String(u || '').toLowerCase();
const rupee = (v, unit) => (v === null || v === undefined ? '—' : `${money(v)}${unit ? ` / ${low(unit)}` : ''}`); // null = backend did not send it
const isCover = (r) => r.material_type === 'COVER';   // pack cover: the pieces left are shown next to the kg

// Stock alerts: 'low' = at or below the material's minimum stock (or out of stock)
//               'warn' = above the minimum but within ALERT_FACTOR x minimum (minimum 10 kg -> warns from 30 kg down to 10 kg)
const ALERT_FACTOR = 3;
const alertLevel = (i) => {
  const min = Number(i.minimum_stock) || 0;
  const st = Number(i.current_stock) || 0;
  if (st <= 0 || (min > 0 && st <= min)) return 'low';
  if (min > 0 && st <= min * ALERT_FACTOR) return 'warn';
  return null;
};
const statusOf = (i) => {
  if (i.state === 'OUT') return { label: 'Out of stock', tone: 'danger' };
  if (i.state === 'LOW') return { label: 'Low stock', tone: 'danger' };
  if (i.state === 'SOON' || alertLevel(i) === 'warn') return { label: 'Running low', tone: 'warn' };
  return { label: 'In stock', tone: 'ok' };
};
const stockColor = (tone) => (tone === 'danger' ? COLORS.danger : tone === 'warn' ? COLORS.warn : COLORS.text);

// icon by material name: first matching word wins; anything else falls back to a letter tile
const MAT_ICONS = [
  { re: /chil+i|chilly|mirch/i, icon: 'chili-hot', color: '#B8261A' },
  { re: /pepper|milagu/i, icon: 'seed', color: '#4A5568' },
  { re: /cardamom|elaichi|elakkai/i, icon: 'seed-outline', color: '#0F7B63' },
  { re: /cinnamon|pattai|dalchini/i, icon: 'bamboo', color: '#A8670A' },
  { re: /clove|lavang|kirambu/i, icon: 'flower', color: '#A8670A' },
  { re: /turmeric|haldi|manjal/i, icon: 'carrot', color: '#A8670A' },
  { re: /ginger|inji|adrak/i, icon: 'sprout', color: '#A8670A' },
  { re: /coriander|dhania|malli|curry leaf|mint|fenugreek|methi/i, icon: 'leaf', color: '#0F7B63' },
  { re: /cumin|jeera|seeragam|fennel|saunf|mustard|sombu|kadugu|seed/i, icon: 'seed', color: '#A8670A' },
  { re: /asafoetida|hing|perungayam/i, icon: 'grain', color: '#A8670A' },
  { re: /tomato/i, icon: 'food-apple', color: '#B8261A' },
  { re: /rice|wheat|flour|rava|dal|gram/i, icon: 'grain', color: '#A8670A' },
];
const matLook = (name) => {
  const m = MAT_ICONS.find((x) => x.re.test(String(name || '')));
  return m ? { icon: m.icon, color: m.color } : { letter: String(name || '?').charAt(0).toUpperCase(), color: '#6D4FA3' };
};

function IconBtn({ icon, color, onPress, label }) {
  return (
    <Pressable onPress={onPress} accessibilityLabel={label} hitSlop={4}
      style={({ hovered }) => [s.iconBtn, hovered && { backgroundColor: `${color}12`, borderColor: `${color}40` }]}>
      <MCI name={icon} size={17} color={color} />
    </Pressable>
  );
}

/* ---------------------------------------------------------------- Materials tab */
function MaterialsPane({ search, addTick,cover = false  }) {
  const { can } = useAuth();
  const { toast } = useUi();
  const [lowOnly, setLowOnly] = useState(false);
  const [receipt, setReceipt] = useState({ open: false, materialId: null, edit: false }); // edit = opened from a row's pencil (loads that material's saved receipt)
  const [del, setDel] = useState(null);
  const [busy, setBusy] = useState(false);
  const list = usePagedList('/materials', { search: search || undefined, active: 'true', received: 'true', low_stock: lowOnly ? 'true' : undefined }); // received = only materials that have a Material Receipt
  // "Material Receipt" button in the page header
  useEffect(() => { if (addTick > 0) setReceipt({ open: true, materialId: null, edit: false }); }, [addTick]);

  const first = useRef(true);
  useFocusEffect(useCallback(() => {
    if (first.current) { first.current = false; return; }
    list.silentReload();
  }, [list.silentReload]));

  // the table shows every material, so keep fetching until all are loaded
  useEffect(() => {
    if (list.hasMore && !list.loading && !list.loadingMore) list.loadMore();
  }, [list.items.length, list.hasMore, list.loading, list.loadingMore]); // eslint-disable-line react-hooks/exhaustive-deps
    const rows = (list.items || []).filter((r) => isCover(r) === cover);
  
  const canEdit = can('stock', 'edit');
  const canDelete = can('material', 'delete');
  const remove = async () => {
    setBusy(true);
    try { await api.delete(`/materials/${del.id}`); setDel(null); toast('Material deleted'); list.reload(); } catch (e) { setDel(null); toast(errMsg(e)); }
    setBusy(false);
  };

  const stTone = (r) => (r.is_low_stock ? { label: 'Low stock', tone: 'danger' } : { label: 'In stock', tone: 'ok' });
  const actions = (r) => (
    <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
      {canEdit && <IconBtn icon="pencil-outline" color={COLORS.textSoft} label={`Edit receipt of ${r.material_name}`} onPress={() => setReceipt({ open: true, materialId: r.id, edit: true })} />}
      {canDelete && <IconBtn icon="trash-can-outline" color={COLORS.danger} label={`Delete ${r.material_name}`} onPress={() => setDel(r)} />}
    </View>
  );
  // Low stock view is read-only: no edit / delete buttons
  const showActions = !lowOnly && (canEdit || canDelete);
  const columns = [
    { key: 'material_name', title: 'Material', flex: 2, render: (r) => <CellMain title={r.material_name} sub={r.material_code} {...matLook(r.material_name)} /> },
    { key: 'place', title: 'Place', flex: 1, render: (r) => r.place || '—' },
    { key: 'unit', title: 'Unit', flex: 0.7, render: (r) => (cover ? 'PCS' : r.unit) },
            { key: 'current_stock', title: 'Current stock', flex: 1.1, align: 'right', mono: true,
      sort: (r) => Number(cover ? r.cover_pcs || 0 : r.current_stock),
      render: (r) => (
        <Text style={[s.qty, { color: r.is_low_stock ? COLORS.danger : COLORS.text }]}>
          {cover ? `${fmt(r.cover_pcs || 0)} pcs` : `${fmt(r.current_stock)} ${low(r.unit)}`}
        </Text>
      ) },
    // costing comes from the backend as-is (latest rate, weighted average cost, value of stock); '-' = the API did not send it
    { key: 'latest_rate', title: 'Latest rate', flex: 1, align: 'right', mono: true, hideBelow: 900, sort: (r) => costOf(r).latest ?? -1, render: (r) => rupee(costOf(r).latest, r.unit) },
    { key: 'avg_cost', title: 'Average cost', flex: 1, align: 'right', mono: true, hideBelow: 900, sort: (r) => costOf(r).avg ?? -1, render: (r) => rupee(costOf(r).avg, r.unit) },
    { key: 'stock_value', title: 'Purchase value', flex: 1.1, align: 'right', mono: true, hideBelow: 900, sort: (r) => costOf(r).value ?? -1, render: (r) => rupee(costOf(r).value) },
    { key: 'status', title: 'Status', flex: 1, sort: (r) => (r.is_low_stock ? 0 : 1), render: (r) => { const t = stTone(r); return <Badge tone={t.tone} text={t.label} />; } },
    ...(showActions ? [{ key: 'act', title: '', flex: 0.7, align: 'right', sort: false, render: actions }] : []),
  ];

  return (
    <View style={{ flex: 1 }}>
      <DataTable columns={columns} data={rows} noun={cover ? 'cover' : 'material'} total={rows.length}
              loading={list.loading} error={list.error} onRetry={list.reload} refreshing={list.refreshing} onRefresh={list.refresh}
        header={<SubBar><FilterChips value={lowOnly ? 'low' : 'all'} onChange={(v) => setLowOnly(v === 'low')}
          options={[{ value: 'all', label: cover ? 'All covers' : 'All materials' }, { value: 'low', label: 'Low stock' }]} /></SubBar>}
        emptyIcon="package-variant" emptyTitle={lowOnly ? 'No low stock' : cover ? 'No covers found' : 'No materials found'}
        emptyMessage={lowOnly ? `Every ${cover ? 'cover' : 'material'} is above its minimum stock.` : 'Add stock with Stock Inward.'}        card={(r) => {
          const t = stTone(r);
          return {
            ...matLook(r.material_name), title: r.material_name, subtitle: `${r.material_code}${r.place ? ` · ${r.place}` : ''}`,
                       right: (
              <Text style={[s.qty, { fontSize: 16, color: r.is_low_stock ? COLORS.danger : COLORS.text }]}>
                {cover ? `${fmt(r.cover_pcs || 0)} pcs` : `${fmt(r.current_stock)} ${low(r.unit)}`}
              </Text>
            ),
            meta: costOf(r).latest === null && costOf(r).avg === null ? [] : [{ icon: 'currency-inr', text: `Latest ${rupee(costOf(r).latest, r.unit)} · Avg ${rupee(costOf(r).avg, r.unit)} · Value ${rupee(costOf(r).value)}` }],
            badges: [<Badge key="s" tone={t.tone} text={t.label} />, showActions ? <View key="a" style={{ marginLeft: 'auto' }}>{actions(r)}</View> : null],
          };
        }} />
      <ConfirmDialog visible={!!del} busy={busy} title="Delete material?"
        message={`${del?.material_name || ''} (${del?.material_code || ''}) and its stock entries${Number(del?.current_stock) > 0 ? ` (current stock ${fmt(del.current_stock)} ${del.unit || ''})` : ''} will be permanently deleted. This cannot be undone. A material already used in production or in a recipe cannot be deleted.`}
        confirmText="Delete" onConfirm={remove} onCancel={() => setDel(null)} />
      <MaterialReceiptModal visible={receipt.open} materialId={receipt.materialId} editReceipt={receipt.edit} onDismiss={() => setReceipt({ open: false, materialId: null, edit: false })}
        onSaved={(r) => { setReceipt({ open: false, materialId: null, edit: false }); list.reload(); toast(r.edited ? `Receipt updated. Balance ${fmt(r.closing_stock)} ${r.unit}` : (r.low_stock_alert || `Received. Balance ${fmt(r.closing_stock)} ${r.unit}`)); }} />
    </View>
  );
}

// row above a table, aligned with the table (DataTable already pads its header)
const SubBar = ({ children, style }) => <View style={[{ marginBottom: 10 }, style]}>{children}</View>;

/* ---------------------------------------------------------------- Overview tab */
const VIEWS = [
  { value: 'overview', label: 'Overview', icon: 'view-grid-outline' },
  { value: 'in', label: 'Stock in', icon: 'tray-arrow-down' },
  { value: 'out', label: 'Stock out', icon: 'tray-arrow-up' },
  { value: 'inhist', label: 'Stock in history', icon: 'history' },
  { value: 'outhist', label: 'Stock out history', icon: 'history' },
];

function DateBox({ label, value, onChange, min, max }) {
  return (
    <View style={s.dBox}>
      <Text style={s.dLabel}>{label}</Text>
      {Platform.OS === 'web'
        ? React.createElement('input', {
          type: 'date', value: value || '', min, max, title: label, onChange: (e) => onChange(e.target.value || ''),
          style: { height: 38, boxSizing: 'border-box', border: `1px solid ${COLORS.border}`, borderRadius: 10, padding: '0 10px', fontSize: 14, fontFamily: FONT.body, color: COLORS.text, backgroundColor: '#fff', outline: 'none' },
        })
        : <TextInput value={value} onChangeText={onChange} placeholder="YYYY-MM-DD" maxLength={10} style={s.dInput} />}
    </View>
  );
}

function OverviewPane({ search }) {
  const { isPhone, isWide } = useLayout();
  const [period] = useState('all');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [traceId, setTraceId] = useState(null);

  // all-time totals for the cards (ignores From / To)
  const [allSm, setAllSm] = useState(null);
  useEffect(() => {
    api.get('/material-overview/summary', { params: { search: search || undefined } })
      .then((r) => setAllSm(r.data.data.summary))
      .catch(() => {});
  }, [search]);

  const [view, setView] = useState('overview');
  const [tSearch, setTSearch] = useState('');
  const [alertOpen, setAlertOpen] = useState(false); // stock alerts popup
  // each tab keeps its own dates: boxes = what is typed, applied = what "Show" confirmed
  const [boxes, setBoxes] = useState({});
  const [applied, setApplied] = useState({});
  const dFrom = boxes[view]?.from || '';
  const dTo = boxes[view]?.to || '';
  const setDFrom = (v) => setBoxes((d) => ({ ...d, [view]: { ...d[view], from: v } }));
  const setDTo = (v) => setBoxes((d) => ({ ...d, [view]: { ...d[view], to: v } }));
  const showDates = () => setApplied((d) => ({ ...d, [view]: { from: dFrom, to: dTo } }));
  const clearDates = () => { setBoxes((d) => ({ ...d, [view]: {} })); setApplied((d) => ({ ...d, [view]: {} })); };

  const ranged = view !== 'overview';
  const qFrom = ranged && applied[view]?.from ? applied[view].from : periodFrom(period);
  const qTo = ranged && applied[view]?.to ? applied[view].to : undefined;
  const [hist, setHist] = useState({ loading: false, rows: [] });
  useEffect(() => {
    if (view !== 'inhist' && view !== 'outhist') return undefined;
    let alive = true;
    setHist({ loading: true, rows: [] });
    api.get('/material-overview/transactions', { params: { type: view === 'inhist' ? 'IN' : 'OUT', from: qFrom, to: qTo, search: search || undefined } })
      .then((r) => { if (alive) setHist({ loading: false, rows: r.data.data.items || [] }); })
      .catch(() => { if (alive) setHist({ loading: false, rows: [] }); });
    return () => { alive = false; };
  }, [view, qFrom, qTo, search]);
  const reqId = useRef(0);
  const load = useCallback(async (refresh) => {
    const id = ++reqId.current;
    if (refresh) setRefreshing(true);
    try {
      const r = await api.get('/material-overview/summary', { params: { search: search || undefined, from: qFrom, to: qTo } });
      if (id !== reqId.current) return;
      setData(r.data.data); setError('');
    } catch (e) { if (id === reqId.current) setError(errMsg(e)); }
    if (id === reqId.current) setRefreshing(false);
  }, [search, qFrom, qTo]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (error && !data) return <EmptyView error={error} onRetry={() => load()} />;
  if (!data) return <LoadingView />;

  const items = data.items || [];
  const sm = data.summary;
  const q = tSearch.trim().toLowerCase();
  const hit = (r) => !q || String(r.material_name).toLowerCase().includes(q) || String(r.material_code).toLowerCase().includes(q);
  const tItems = items.filter(hit);
  const inRows = tItems.filter((i) => i.total_in > 0).sort((a, b) => b.total_in - a.total_in);
  const outRows = tItems.filter((i) => i.total_out > 0).sort((a, b) => b.total_out - a.total_out);
  const histRows = hist.rows.filter(hit);
  const tot = allSm || sm;
  const lowCount = sm.low + sm.out;
  const lowItems = items.filter((i) => alertLevel(i) === 'low');
  const warnItems = items.filter((i) => alertLevel(i) === 'warn');

  const name = (r) => <CellMain title={r.material_name} sub={r.material_code} {...matLook(r.material_name)} />;
  const qtyCell = (txt, color) => <Text style={[s.qty, color && { color }]}>{txt}</Text>;
  const per = {
    overview: {
      rows: tItems, noun: 'material', empty: 'No materials match',
      columns: [
        { key: 'material_name', title: 'Material', flex: 2, render: name },
        { key: 'opening_stock', title: 'Opening', align: 'right', mono: true, render: (i) => `${fmt(i.opening_stock)} ${low(i.unit)}` },
        { key: 'total_in', title: 'Total in', align: 'right', mono: true, render: (i) => `${fmt(i.total_in)} ${low(i.unit)}` },
        { key: 'total_out', title: 'Total out', align: 'right', mono: true, render: (i) => `${fmt(i.total_out)} ${low(i.unit)}` },
        { key: 'current_stock', title: 'Current', align: 'right', sort: (i) => Number(i.current_stock), render: (i) => qtyCell(`${fmt(i.current_stock)} ${low(i.unit)}`, stockColor(statusOf(i).tone)) },
        { key: 'state', title: 'Status', flex: 1.1, render: (i) => { const t = statusOf(i); return <Badge tone={t.tone} text={t.label} />; } },
        { key: 'act', title: '', flex: 0.4, align: 'right', sort: false, render: (i) => <IconBtn icon="eye-outline" color={COLORS.info} label={`View ${i.material_name}`} onPress={() => setTraceId(i.id)} /> },
      ],
      card: (i) => {
        const t = statusOf(i);
        return {
          ...matLook(i.material_name), title: i.material_name, subtitle: i.material_code,
          right: qtyCell(`${fmt(i.current_stock)} ${low(i.unit)}`, stockColor(t.tone)),
          meta: [{ icon: 'tray-arrow-down', text: `In ${fmt(i.total_in)} · Out ${fmt(i.total_out)} · Opening ${fmt(i.opening_stock)} ${low(i.unit)}` }],
          badges: [<Badge key="s" tone={t.tone} text={t.label} />],
        };
      },
      press: (i) => setTraceId(i.id),
    },
    in: {
      rows: inRows, noun: 'material', empty: 'No stock in for this period',
      columns: [
        { key: 'material_name', title: 'Material', flex: 2, render: name },
        { key: 'last_in_date', title: 'Last stock in', render: (r) => (r.last_in_date ? fmtDate(r.last_in_date) : '—') },
        { key: 'total_in', title: 'Total in', align: 'right', render: (r) => qtyCell(`${fmt(r.total_in)} ${r.unit}`, COLORS.ok) },
        { key: 'current_stock', title: 'Current', align: 'right', mono: true, render: (r) => `${fmt(r.current_stock)} ${r.unit}` },
      ],
      card: (r) => ({ ...matLook(r.material_name), title: r.material_name, subtitle: r.material_code, right: qtyCell(`+${fmt(r.total_in)} ${r.unit}`, COLORS.ok),
        meta: [{ icon: 'calendar-blank-outline', text: `Last in ${r.last_in_date ? fmtDate(r.last_in_date) : '—'} · Now ${fmt(r.current_stock)} ${r.unit}` }] }),
    },
    out: {
      rows: outRows, noun: 'material', empty: 'No stock out for this period',
      columns: [
        { key: 'material_name', title: 'Material', flex: 2, render: name },
        { key: 'last_out_date', title: 'Last stock out', render: (r) => (r.last_out_date ? fmtDate(r.last_out_date) : '—') },
        { key: 'total_out', title: 'Total out', align: 'right', render: (r) => qtyCell(`${fmt(r.total_out)} ${r.unit}`, COLORS.danger) },
        { key: 'current_stock', title: 'Current', align: 'right', mono: true, render: (r) => `${fmt(r.current_stock)} ${r.unit}` },
      ],
      card: (r) => ({ ...matLook(r.material_name), title: r.material_name, subtitle: r.material_code, right: qtyCell(`-${fmt(r.total_out)} ${r.unit}`, COLORS.danger),
        meta: [{ icon: 'calendar-blank-outline', text: `Last out ${r.last_out_date ? fmtDate(r.last_out_date) : '—'} · Now ${fmt(r.current_stock)} ${r.unit}` }] }),
    },
    inhist: {
      rows: histRows, noun: 'record', empty: 'No stock in entries', loading: hist.loading,
      columns: [
        { key: 'txn_date', title: 'Date', render: (r) => <CellSub text={fmtDate(r.txn_date)} sub={r.grn_no || r.reference_no || ''} /> },
        { key: 'material_name', title: 'Material', flex: 1.8, render: name },
        { key: 'inward_qty', title: 'Stock in', align: 'right', render: (r) => qtyCell(`+${fmt(r.inward_qty)} ${r.unit}`, COLORS.ok) },
        { key: 'closing_stock', title: 'Balance', align: 'right', mono: true, render: (r) => `${fmt(r.closing_stock)} ${r.unit}` },
        { key: 'agency_supplier', title: 'Supplier', flex: 1.3, render: (r) => r.agency_supplier || '—' },
      ],
      card: (r) => ({ ...matLook(r.material_name), title: r.material_name, subtitle: `${fmtDate(r.txn_date)}${r.grn_no || r.reference_no ? ` · ${r.grn_no || r.reference_no}` : ''}`,
        right: qtyCell(`+${fmt(r.inward_qty)} ${r.unit}`, COLORS.ok), rightSub: `Bal ${fmt(r.closing_stock)} ${r.unit}`,
        meta: r.agency_supplier ? [{ icon: 'truck-outline', text: r.agency_supplier }] : [] }),
    },
    outhist: {
      rows: histRows, noun: 'record', empty: 'No stock out entries', loading: hist.loading,
      columns: [
        { key: 'txn_date', title: 'Date', render: (r) => fmtDate(r.txn_date) },
        { key: 'material_name', title: 'Material', flex: 1.6, render: name },
        { key: 'despatch_qty', title: 'Stock out', align: 'right', render: (r) => qtyCell(`-${fmt(r.despatch_qty)} ${r.unit}`, COLORS.danger) },
        { key: 'closing_stock', title: 'Balance', align: 'right', mono: true, render: (r) => `${fmt(r.closing_stock)} ${r.unit}` },
        { key: 'batch_no', title: 'Batch', render: (r) => r.batch_no || '—' },
        { key: 'purpose', title: 'Purpose', flex: 2, render: (r) => purposeOf(r) },
      ],
      card: (r) => ({ ...matLook(r.material_name), title: r.material_name, subtitle: fmtDate(r.txn_date),
        right: qtyCell(`-${fmt(r.despatch_qty)} ${r.unit}`, COLORS.danger), rightSub: `Bal ${fmt(r.closing_stock)} ${r.unit}`,
        meta: [{ icon: 'text-box-outline', text: purposeOf(r), lines: 2 }] }),
    },
  }[view];

  const header = (
    <View>
      <View style={[s.kpiRow, isPhone && { marginHorizontal: -4 }]}>
        {[
          ['package-variant', COLORS.ok, 'Current stock', `${fmt(tot.stock_kg)} kg`, `${tot.total} materials`],
          ['tray-arrow-down', COLORS.info, 'Total stock in', `${fmt(tot.in_kg)} kg`, 'all time'],
          ['tray-arrow-up', COLORS.danger, 'Total stock out', `${fmt(tot.out_kg)} kg`, 'all time'],
          ['swap-horizontal', COLORS.accentDeep, 'Transactions', fmt(tot.txn_total), 'all time'],
          ['alert-outline', lowCount > 0 ? COLORS.danger : COLORS.ok, 'Low stock', String(lowCount), lowCount > 0 ? 'needs reorder' : 'all good'],
        ].map(([icon, color, label, value, hint], k) => (
          <View key={label} style={[s.kpiCell, { width: isPhone ? '50%' : isWide ? '20%' : '33.33%' }, isPhone && k === 4 && { width: '100%' }]}>
            <StatCard compact={isPhone} icon={icon} color={color} label={label} value={value} hint={hint}
              onPress={label === 'Low stock' && (lowItems.length + warnItems.length) ? () => setAlertOpen(true) : undefined} />
          </View>
        ))}
      </View>
      <FilterChips options={VIEWS.map((v) => ({ value: v.value, label: v.label }))} value={view} onChange={setView} />
      <View style={[s.fBar, isPhone && { flexDirection: 'column', alignItems: 'stretch' }]}>
        {view !== 'overview' && (
          <View style={s.dates}>
            <DateBox label="From" value={dFrom} onChange={setDFrom} max={dTo || undefined} />
            <DateBox label="To" value={dTo} onChange={setDTo} min={dFrom || undefined} />
            <Pressable onPress={showDates} style={({ hovered }) => [s.showBtn, hovered && { backgroundColor: COLORS.primaryDark }]}>
              <MCI name="magnify" size={16} color="#fff" /><Text style={s.showText}>Show</Text>
            </Pressable>
            {(dFrom || dTo) ? <Pressable onPress={clearDates} style={s.fClear}><Text style={s.fClearText}>Clear</Text></Pressable> : null}
          </View>
        )}
        <View style={[s.fSearch, isPhone && { width: '100%', marginLeft: 0 }]}>
          <MCI name="magnify" size={17} color={COLORS.greyLight} />
          <TextInput value={tSearch} onChangeText={setTSearch} placeholder="Filter material / code" placeholderTextColor={COLORS.greyLight} style={s.fInput} />
          {tSearch ? <Pressable onPress={() => setTSearch('')}><MCI name="close-circle" size={16} color={COLORS.greyLight} /></Pressable> : null}
        </View>
      </View>
    </View>
  );

  return (
    <View style={{ flex: 1 }}>
      <DataTable columns={per.columns} data={per.rows} noun={per.noun} loading={false} keyExtractor={(r, i) => String(r.id ?? i)}
        refreshing={refreshing} onRefresh={() => load(true)} header={header} card={per.card}
        onRowPress={per.press} emptyIcon="package-variant" emptyTitle={per.loading ? 'Loading…' : per.empty}
        footer={view === 'overview' ? <Text style={s.unitNote}>Quantities are in each material's own unit. Cards above are totalled in kg.</Text> : null} />

      <MaterialTraceModal visible={!!traceId} id={traceId} onDismiss={() => setTraceId(null)} />
      <ModalShell visible={alertOpen} onDismiss={() => setAlertOpen(false)} title="Stock alerts" subtitle={`${lowItems.length + warnItems.length} materials need attention`}
        icon="alert-circle-outline" color={COLORS.danger} maxWidth={640}>
        {[...lowItems.map((i) => ({ i, k: 'low' })), ...warnItems.map((i) => ({ i, k: 'warn' }))].map(({ i, k }) => {
          const st = Number(i.current_stock) || 0;
          const tone = k === 'low' ? 'danger' : 'warn';
          const label = st <= 0 ? 'Out of stock' : k === 'low' ? 'Low stock' : 'Running low';
          return (
            <Pressable key={i.id} onPress={() => { setAlertOpen(false); setTraceId(i.id); }}
              style={({ hovered }) => [s.alertRow, hovered && { backgroundColor: COLORS.surface2 }]}>
              <View style={{ flex: 1 }}>
                <Text style={s.alertName} numberOfLines={1}>{i.material_name}</Text>
                <Text style={s.alertSub}>{i.material_code} · minimum {fmt(i.minimum_stock)} {i.unit}</Text>
              </View>
              <Text style={[s.qty, { color: stockColor(tone), marginRight: 10 }]}>{fmt(st)} {i.unit}</Text>
              <Badge tone={tone} text={label} />
            </Pressable>
          );
        })}
      </ModalShell>
    </View>
  );
}
const purposeOf = (r) => {
  const p = r.purpose || '—';
  return r.batch_no && r.product_name ? p.replace(r.batch_no, `${r.batch_no} (${r.product_name})`) : p;
};

/* ---------------------------------------------------------------- Purchase History tab */
// One line per stock inward, newest first. Nothing is merged or overwritten: two purchases of the same material on different dates stay two lines,
// each with the rate it was bought at. Data = existing GET /material-overview/transactions?type=IN (the same call as "Stock in history").
function PurchaseHistoryPane({ search }) {
  const { isPhone } = useLayout();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [materialId, setMaterialId] = useState(null);
  const [vendorId, setVendorId] = useState(null);
  const [state, setState] = useState({ loading: true, rows: [], error: '' });
  const [refreshing, setRefreshing] = useState(false);
  const materials = useOptions('/materials', {}, (m) => ({ value: m.id, label: m.material_name }), true);
  const vendors = useOptions('/vendors', {}, (v) => ({ value: v.id, label: v.vendor_name }), true);
  const matOpts = [{ value: null, label: 'All materials' }, ...materials];
  const venOpts = [{ value: null, label: 'All vendors' }, ...vendors];
  const vendorName = vendors.find((v) => v.value === vendorId)?.label;
  const reqId = useRef(0);

  const load = useCallback(async (mode) => {
    const id = ++reqId.current;
    if (mode === 'refresh') setRefreshing(true); else setState((p) => ({ ...p, loading: true }));
    try {
      const r = await api.get('/material-overview/transactions', { params: { type: 'IN', from: from || undefined, to: to || undefined, material_id: materialId || undefined, vendor_id: vendorId || undefined, search: search || undefined } });
      if (id === reqId.current) setState({ loading: false, rows: r.data.data.items || [], error: '' });
    } catch (e) { if (id === reqId.current) setState({ loading: false, rows: [], error: errMsg(e) }); }
    if (id === reqId.current) setRefreshing(false);
  }, [from, to, materialId, vendorId, search]);
  useEffect(() => { load(); }, [load]);
  const first = useRef(true);
  useFocusEffect(useCallback(() => { if (first.current) { first.current = false; return; } load('refresh'); }, [load]));

  // the server filters by the params above; this repeats the material / vendor / date check so the list is right even if the API ignores a param
  const rows = state.rows
    .filter((r) => !materialId || r.material_id === undefined || r.material_id === materialId)
    .filter((r) => !vendorId || (r.vendor_id !== undefined ? r.vendor_id === vendorId : !r.agency_supplier || r.agency_supplier === vendorName))
    .filter((r) => (!from || String(r.txn_date).slice(0, 10) >= from) && (!to || String(r.txn_date).slice(0, 10) <= to))
    .slice()
    .sort((a, b) => (String(b.txn_date).slice(0, 10) + String(b.id ?? '')).localeCompare(String(a.txn_date).slice(0, 10) + String(a.id ?? '')));
  const sum = rows.reduce((t, r) => t + (txnValue(r) || 0), 0);
  const ref = (r) => r.grn_no || r.reference_no || '';
  const hasFilter = !!(from || to || materialId || vendorId);

  const columns = [
    { key: 'txn_date', title: 'Purchase date', flex: 1, render: (r) => fmtDate(r.txn_date) },
    { key: 'material_name', title: 'Material', flex: 1.8, render: (r) => <CellMain title={r.material_name} sub={r.material_code} {...matLook(r.material_name)} /> },
    { key: 'agency_supplier', title: 'Vendor', flex: 1.4, render: (r) => r.agency_supplier || r.vendor_name || '—' },
    { key: 'ref', title: 'Reference / GRN', flex: 1.2, sort: (r) => ref(r), render: (r) => ref(r) || '—' },
    { key: 'inward_qty', title: 'Quantity', flex: 1, align: 'right', mono: true, render: (r) => `${fmt(r.inward_qty)} ${r.unit || ''}` },
    { key: 'rate', title: 'Purchase rate', flex: 1, align: 'right', mono: true, sort: (r) => txnRate(r) ?? -1, render: (r) => rupee(txnRate(r), r.unit) },
    { key: 'value', title: 'Total value', flex: 1.1, align: 'right', sort: (r) => txnValue(r) ?? -1, render: (r) => <Text style={s.qty}>{txnValue(r) === null ? '—' : money(txnValue(r))}</Text> },
  ];

  const header = (
    <View style={[s.fBar, isPhone && { flexDirection: 'column', alignItems: 'stretch' }]}>
      <View style={[s.dates, isPhone && { flexDirection: 'column', alignItems: 'stretch' }]}>
        <View style={{ minWidth: 170, marginRight: 10 }}><DateField label="From" value={from} onChangeText={setFrom} max={to || undefined} /></View>
        <View style={{ minWidth: 170, marginRight: 10 }}><DateField label="To" value={to} onChangeText={setTo} min={from || undefined} /></View>
        <View style={{ minWidth: 200, marginRight: 10 }}><SelectField label="Material" value={materialId} options={matOpts} onChange={setMaterialId} /></View>
        <View style={{ minWidth: 200, marginRight: 10 }}><SelectField label="Vendor" value={vendorId} options={venOpts} onChange={setVendorId} /></View>
        {hasFilter ? <Pressable onPress={() => { setFrom(''); setTo(''); setMaterialId(null); setVendorId(null); }} style={[s.fClear, { marginBottom: 22 }]}><Text style={s.fClearText}>Clear</Text></Pressable> : null}
      </View>
    </View>
  );

  return (
    <View style={{ flex: 1 }}>
      <DataTable columns={columns} data={rows} noun="purchase" total={rows.length} keyExtractor={(r, i) => String(r.id ?? i)}
        loading={state.loading} error={state.error} onRetry={() => load()} refreshing={refreshing} onRefresh={() => load('refresh')} header={header}
        emptyIcon="receipt-text-outline" emptyTitle="No purchases found"
        emptyMessage={hasFilter || search ? 'Try a different date range, material or vendor.' : 'Purchases appear here when stock is received (Material Receipt or GRN).'}
        footer={rows.length ? <Text style={s.unitNote}>{`Total purchase value of the ${rows.length} purchase${rows.length === 1 ? '' : 's'} shown: ${money(sum)}. Each purchase keeps the rate it was bought at.`}</Text> : null}
        card={(r) => ({
          ...matLook(r.material_name), title: r.material_name, subtitle: `${fmtDate(r.txn_date)}${ref(r) ? ` · ${ref(r)}` : ''}`,
          right: <Text style={[s.qty, { fontSize: 16 }]}>{txnValue(r) === null ? '—' : money(txnValue(r))}</Text>, rightSub: `${fmt(r.inward_qty)} ${low(r.unit)} @ ${rupee(txnRate(r))}`,
          meta: [{ icon: 'truck-outline', text: r.agency_supplier || r.vendor_name || '—' }],
        })} />
    </View>
  );
}

/* ---------------------------------------------------------------- Page */
export default function MaterialStockScreen() {
  const { can } = useAuth();
  const [tab, setTab] = useState('materials');
  const [search, setSearch] = useState('');
  const [addTick, setAddTick] = useState(0);
  const dSearch = useDebounce(search, 400);
  const stockTab = tab === 'materials' || tab === 'cover';

  return (
    <View style={s.wrap}>
      <PageToolbar icon="clipboard-list-outline" title="Material Stock"
        desc={tab === 'overview' ? 'Stock overview, stock in / out and history of every material' : tab === 'history' ? 'Every purchase of every material, date-wise, with vendor and rate' : tab === 'cover' ? 'Pack covers with pieces in stock' : 'Current stock and cost of every material'}
        search={search} onSearch={setSearch} placeholder="Search name / code"
        addLabel={stockTab ? 'Stock Inward' : undefined}
        onAdd={stockTab && can('stock', 'create') ? () => setAddTick((n) => n + 1) : null}>
        <FilterChips options={TABS} value={tab} onChange={(t) => { setAddTick(0); setTab(t); }} style={{ marginTop: 12 }} />
      </PageToolbar>
      {tab === 'materials' && <MaterialsPane key="materials" search={dSearch} addTick={addTick} />}
      {tab === 'cover' && <MaterialsPane key="cover" cover search={dSearch} addTick={addTick} />}
      {tab === 'history' && <PurchaseHistoryPane search={dSearch} />}
      {tab === 'overview' && <OverviewPane search={dSearch} />}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: COLORS.bg },
  qty: { fontSize: 13.5, fontWeight: '700', color: COLORS.text, fontVariant: ['tabular-nums'], textAlign: 'right' },
  pcsLeft: { fontSize: 12, fontWeight: '700', color: COLORS.info, marginTop: 2, textAlign: 'right' },
  iconBtn: { width: 32, height: 32, borderRadius: 9, alignItems: 'center', justifyContent: 'center', marginLeft: 6, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#fff' },
  kpiRow: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -6, marginBottom: 6 },
  kpiCell: { padding: 6 },
  fBar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', marginTop: 6, marginBottom: 10 },
  dates: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end' },
  dBox: { marginRight: 10, marginBottom: 4 },
  dLabel: { fontSize: 11, fontWeight: '700', color: COLORS.grey, letterSpacing: 0.6, textTransform: 'uppercase', marginBottom: 4 },
  dInput: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 10, height: 40, width: 130, paddingHorizontal: 10, backgroundColor: '#fff', color: COLORS.text },
  showBtn: { flexDirection: 'row', alignItems: 'center', height: 38, paddingHorizontal: 16, borderRadius: 10, backgroundColor: COLORS.primary, marginRight: 10, marginBottom: 4 },
  showText: { color: '#fff', fontSize: 14, fontWeight: '700', marginLeft: 6 },
  fClear: { marginRight: 10, marginBottom: 4, height: 38, justifyContent: 'center' },
  fClearText: { color: COLORS.primary, fontWeight: '700', fontSize: 13.5 },
  fSearch: { flexDirection: 'row', alignItems: 'center', width: 260, height: 38, borderWidth: 1, borderColor: COLORS.border, borderRadius: 10, paddingHorizontal: 11, backgroundColor: '#fff', marginBottom: 4, marginLeft: 'auto' },
  fInput: { flex: 1, marginLeft: 8, fontSize: 14, color: COLORS.text, outlineStyle: 'none', minWidth: 0, fontFamily: FONT.body },
  unitNote: { fontSize: 12, color: COLORS.grey, marginVertical: 6 },
  alertRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: COLORS.line, borderRadius: 8 },
  alertName: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  alertSub: { fontSize: 12, color: COLORS.grey, marginTop: 2 },
});