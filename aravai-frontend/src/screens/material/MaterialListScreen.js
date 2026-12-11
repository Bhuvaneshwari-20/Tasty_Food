import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import MaterialFormModal from '../../components/MaterialFormModal';
import ConfirmDialog from '../../components/ConfirmDialog';
import PageToolbar from '../../components/PageToolbar';
import usePagedList from '../../hooks/usePagedList';
import useDebounce from '../../hooks/useDebounce';
import useLayout from '../../hooks/useLayout';
import FilterChips from '../../components/FilterChips';
import StatCard from '../../components/StatCard';
import Badge from '../../components/Badge';
import StockBar from '../../components/StockBar';
import DataTable, { CellMain } from '../../components/ui/DataTable';
import { COLORS, fmt } from '../../theme';
import MaterialBulkModal from '../../components/MaterialBulkModal';
const count = (params) => api.get('/materials', { params: { ...params, limit: 1 } }).then((r) => r.data.data.total);

// category -> icon + colour (harmonised palette)
const catOf = (name = '') => {
  const n = name.toLowerCase();
  if (n.includes('spice')) return { icon: 'chili-mild', color: '#B8261A' };
  if (n.includes('pack')) return { icon: 'package-variant', color: '#A8670A' };
  if (n.includes('consum')) return { icon: 'hand-back-left-outline', color: '#0F7B63' };
  return { icon: 'shaker-outline', color: '#6D4FA3' };
};

// Edit / Delete buttons: small square icons in the table, labelled half-width buttons on cards
function Actions({ onEdit, onDelete, block }) {
  if (!onEdit && !onDelete) return null;
  const Btn = ({ icon, label, color, onPress }) => (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
      style={({ hovered, pressed }) => [a.btn, block && a.block, hovered && { backgroundColor: `${color}12`, borderColor: `${color}55` }, pressed && { opacity: 0.8 }]}>
      <MCI name={icon} size={16} color={color} />
      {block && <Text style={[a.text, { color }]}>{label}</Text>}
    </Pressable>
  );
  return (
    <View style={[a.row, block && { width: '100%' }]}>
      {!!onEdit && <Btn icon="pencil-outline" label="Edit" color={COLORS.primary} onPress={onEdit} />}
      {!!onDelete && <Btn icon="trash-can-outline" label="Delete" color={COLORS.danger} onPress={onDelete} />}
    </View>
  );
}

export default function MaterialListScreen({ navigation, route }) {
  const { can } = useAuth();
  const { toast } = useUi();
  const [showForm, setShowForm] = useState(false);
    const [showBulk, setShowBulk] = useState(false);
  const { isPhone, pad } = useLayout();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState(route.params?.lowOnly ? 'low' : 'all');
  const [counts, setCounts] = useState({});
  const [editId, setEditId] = useState(null);
  const [del, setDel] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (route.params?.openAdd) { setShowForm(true); navigation.setParams({ openAdd: undefined }); }
  }, [route.params?.openAdd]); // eslint-disable-line
  useEffect(() => { if (route.params?.lowOnly) setFilter('low'); }, [route.params?.lowOnly]);
  const dSearch = useDebounce(search, 400);

  const list = usePagedList('/materials', {
    sort: 'latest', // newest material first
    search: dSearch || undefined,
    low_stock: filter === 'low' ? 'true' : undefined,
  });

  const loadCounts = useCallback(() => {
    Promise.allSettled([count({}), count({ low_stock: 'true' })]).then((r) => {
      const v = (i) => (r[i].status === 'fulfilled' ? r[i].value : undefined);
      setCounts({ all: v(0), low: v(1) });
    });
  }, []);
  useEffect(() => { loadCounts(); }, [loadCounts]);

  // refresh list when coming back from Add/Edit/Detail (skip the very first focus)
  const first = useRef(true);
  useFocusEffect(useCallback(() => {
    if (first.current) { first.current = false; return; }
    list.silentReload(); loadCounts();
  }, [list.silentReload, loadCounts]));

  const chips = [
    { value: 'all', label: 'All', count: counts.all },
    { value: 'low', label: 'Low stock', count: counts.low },
  ];
  const onEdit = can('material', 'edit') ? (item) => setEditId(item.id) : null;
  const onDelete = can('material', 'delete') ? (item) => setDel(item) : null;
  const remove = async () => {
    setBusy(true);
    try { await api.delete(`/materials/${del.id}`); setDel(null); toast('Material deleted'); list.reload(); loadCounts(); }
    catch (e) { setDel(null); toast(errMsg(e)); }
    setBusy(false);
  };
  const pick = (v) => setFilter((f) => (f === v ? 'all' : v));
  const subtitle = list.loading ? 'Loading…' : `${fmt(list.total)} ${list.total === 1 ? 'material' : 'materials'}${filter !== 'all' ? ' • filtered' : ''}`;

  const statusBadge = (it) => (!it.is_active ? <Badge tone="grey" text="Inactive" />
    : <Badge tone={it.is_low_stock ? 'warn' : 'ok'} text={it.is_low_stock ? 'Low stock' : 'In stock'} />);
  const rowActions = (it, block) => <Actions block={block} onEdit={onEdit && (() => onEdit(it))} onDelete={onDelete && (() => onDelete(it))} />;

  const columns = [
    { key: 'material_name', title: 'Material', flex: 3, render: (it) => {
      const c = catOf(it.category_name);
      return <CellMain title={it.material_name} sub={it.specifications?.length ? it.specifications.join('  •  ') : it.category_name} icon={c.icon} color={c.color} />;
    } },
    { key: 'code', title: 'Code', flex: 1.2, sort: (it) => it.sku || it.material_code, render: (it) => it.sku || it.material_code, strong: true },
    { key: 'current_stock', title: 'Stock', flex: 1.2, align: 'right', mono: true, sort: (it) => Number(it.current_stock) || 0,
      render: (it) => <Text style={[t.stock, it.is_low_stock && { color: COLORS.danger }]}>{fmt(Number(it.current_stock) || 0)}</Text> },
    { key: 'unit', title: 'Unit', flex: 0.8, render: (it) => String(it.unit || '').toLowerCase() },
    { key: 'status', title: 'Status', flex: 1.2, sort: (it) => (it.is_active ? (it.is_low_stock ? 1 : 2) : 0), render: statusBadge },
    ...(onEdit || onDelete ? [{ key: 'actions', title: '', flex: 0.7, align: 'right', sort: false, render: (it) => rowActions(it, false) }] : []),
  ];

  return (
    <View style={s.wrap}>
      <PageToolbar icon="package-variant" title="Material Master" desc="Manage raw materials used in production" subtitle={subtitle} search={search} onSearch={setSearch}
        placeholder="Search material, code…" addLabel="Add Material" onAdd={can('material', 'create') ? () => setShowForm(true) : null}>
     {can('material', 'create') && (
  <Pressable onPress={() => setShowBulk(true)} style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', marginTop: 12, borderWidth: 1, borderColor: COLORS.border, borderRadius: 10, paddingHorizontal: 14, height: 38, backgroundColor: '#fff' }}>
    <MCI name="file-excel-outline" size={17} color={COLORS.primary} /><Text style={{ marginLeft: 8, fontWeight: '700', color: COLORS.text }}>Upload Excel</Text>
  </Pressable>
)}
     
        {!isPhone && (
          <View style={s.stats}>
            <View style={{ flex: 1 }}><StatCard icon="package-variant" color="#A8670A" value={counts.all === undefined ? undefined : fmt(counts.all)} label="Total materials" active={filter === 'all'} onPress={() => setFilter('all')} /></View>
            <View style={{ width: 12 }} />
            <View style={{ flex: 1 }}><StatCard icon="check-circle-outline" color={COLORS.ok} value={counts.all === undefined || counts.low === undefined ? undefined : fmt(counts.all - counts.low)} label="In stock" onPress={() => setFilter('all')} /></View>
            <View style={{ width: 12 }} />
            <View style={{ flex: 1 }}><StatCard icon="alert-circle-outline" color={COLORS.danger} value={counts.low === undefined ? undefined : fmt(counts.low)} label="Low stock" active={filter === 'low'} onPress={() => pick('low')} /></View>
          </View>
        )}
        {isPhone && <FilterChips options={chips} value={filter} onChange={setFilter} style={{ marginTop: 10, marginHorizontal: -pad, paddingHorizontal: pad }} />}
      </PageToolbar>

      <DataTable columns={columns} data={list.items} noun="material" total={list.total}
        loading={list.loading} error={list.error} onRetry={list.reload}
        refreshing={list.refreshing} onRefresh={list.refresh} onEndReached={list.loadMore} loadingMore={list.loadingMore} hasMore={list.hasMore}
        dimRow={(it) => !it.is_active}
        emptyIcon="package-variant" emptyTitle="No materials found"
        emptyMessage={search || filter !== 'all' ? 'Try a different search or clear the filter.' : 'Add your first material to start tracking stock.'}
        card={(it) => {
          const c = catOf(it.category_name);
          const cur = Number(it.current_stock) || 0;
          return {
            icon: c.icon, color: c.color, title: it.material_name, subtitle: it.sku || it.material_code,
            right: `${fmt(cur)} ${String(it.unit || '').toLowerCase()}`, rightSub: it.is_low_stock ? 'Low stock' : 'In stock',
            meta: [
              it.specifications?.length ? { icon: 'tag-outline', text: it.specifications.join('  •  '), lines: 2 } : null,
              <StockBar key="bar" current={cur} minimum={it.minimum_stock} low={!!it.is_low_stock} />,
              (onEdit || onDelete) ? <View key="act" style={{ marginTop: 8 }}>{rowActions(it, true)}</View> : null,
            ],
            badges: [!it.is_active && <Badge key="i" tone="grey" text="Inactive" />],
          };
        }} />

      <MaterialFormModal visible={!!editId} id={editId} onDismiss={() => setEditId(null)}
        onSaved={() => { setEditId(null); list.silentReload(); loadCounts(); toast('Material updated'); }} />
      <ConfirmDialog visible={!!del} busy={busy} title="Delete material?"
        message={`${del?.material_name || ''} (${del?.material_code || ''}) will be permanently deleted. This cannot be undone.`}
        confirmText="Delete" onConfirm={remove} onCancel={() => setDel(null)} />
      <MaterialFormModal visible={showForm} onDismiss={() => setShowForm(false)}
        onSaved={() => { setShowForm(false); list.reload(); loadCounts(); toast('Material added'); }} />
   
      <MaterialFormModal visible={showForm} onDismiss={() => setShowForm(false)}
        onSaved={() => { setShowForm(false); list.reload(); loadCounts(); toast('Material added'); }} />
      <MaterialBulkModal visible={showBulk} onDismiss={() => setShowBulk(false)}
        onDone={(n) => { setShowBulk(false); list.reload(); loadCounts(); toast(`${n} materials added`); }} />
    </View>
  );
}
const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: COLORS.bg },
  stats: { flexDirection: 'row', marginTop: 18 },
});

const a = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'flex-end' },
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', width: 34, height: 34, borderRadius: 9, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#fff', marginLeft: 6 },
  block: { flex: 1, width: undefined, height: 40, marginLeft: 0, marginRight: 8 },
  text: { fontSize: 13.5, fontWeight: '700', marginLeft: 6 },
});

const t = StyleSheet.create({
  stock: { fontSize: 14, fontWeight: '700', color: COLORS.text, fontVariant: ['tabular-nums'], textAlign: 'right' },
});
