import React, { useCallback, useRef, useState } from 'react';
import { View, ScrollView, Pressable, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { useFocusEffect } from '@react-navigation/native';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import MaterialFormModal from '../../components/MaterialFormModal';
import ConfirmDialog from '../../components/ConfirmDialog';
import usePagedList from '../../hooks/usePagedList';
import useDebounce from '../../hooks/useDebounce';
import useLayout from '../../hooks/useLayout';
import PageToolbar from '../../components/PageToolbar';
import StatCard from '../../components/StatCard';
import Badge from '../../components/Badge';
import { toneOf } from '../../components/InfoCard';
import DataTable, { CellMain, CellSub } from '../../components/ui/DataTable';
import { COLORS, fmt } from '../../theme';

const TABS = [{ value: 'materials', label: 'Materials', icon: 'package-variant' }, { value: 'batches', label: 'Batch Trace', icon: 'timeline-text-outline' }];
const STATE = {
  OK: { label: 'OK', color: COLORS.ok, bg: COLORS.okBg },
  LOW: { label: 'Low', color: COLORS.warn, bg: COLORS.warnBg },
  OUT: { label: 'Out', color: COLORS.danger, bg: COLORS.dangerBg },
  SOON: { label: 'Running out', color: COLORS.warn, bg: COLORS.warnBg },
};
const STAGE = (x) => String(x || '').toLowerCase().split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

function IconBtn({ icon, color, label, onPress }) {
  return (
    <Pressable onPress={onPress} accessibilityLabel={label} hitSlop={6}
      style={({ hovered }) => [s.iconBtn, hovered && { borderColor: `${color}66`, backgroundColor: `${color}10` }]}>
      <MCI name={icon} size={16} color={color} />
    </Pressable>
  );
}

// Material Stock Card + Material Overview in ONE screen: stock summary per material (tap -> material trace),
// Add Material / Edit / Delete, and batch trace (tap -> materials used + recipe vs actual)
export default function OverviewListScreen({ navigation }) {
  const { can } = useAuth();
  const { toast } = useUi();
  const { isPhone } = useLayout();
  const [formOpen, setFormOpen] = useState(false);
  const [editId, setEditId] = useState(null);
  const [del, setDel] = useState(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState('materials');
  const [search, setSearch] = useState('');
  const dSearch = useDebounce(search, 400);

  // materials tab
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const reqId = useRef(0);
  const loadMaterials = useCallback(async (refresh) => {
    const id = ++reqId.current;
    if (refresh) setRefreshing(true);
    try {
      const r = await api.get('/material-overview/summary', { params: { search: dSearch || undefined } });
      if (id !== reqId.current) return;
      setData(r.data.data); setError('');
    } catch (e) { if (id === reqId.current) setError(errMsg(e)); }
    if (id === reqId.current) setRefreshing(false);
  }, [dSearch]);
  useFocusEffect(useCallback(() => { if (tab === 'materials') loadMaterials(); }, [tab, loadMaterials]));

  // batch trace tab
  const batches = usePagedList('/material-overview/batches', { search: dSearch || undefined });

  const closeForm = () => { setFormOpen(false); setEditId(null); };
  const remove = async () => {
    setBusy(true);
    try { await api.delete(`/materials/${del.id}`); setDel(null); toast('Material deleted'); loadMaterials(true); } catch (e) { setDel(null); toast(errMsg(e)); }
    setBusy(false);
  };

  const sm = data?.summary;
  const items = data?.items || [];
  const onEdit = can('material', 'edit') ? (it) => { setEditId(it.id); setFormOpen(true); } : null;
  const onDelete = can('material', 'delete') ? (it) => setDel(it) : null;
  const acts = (it) => (
    <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
      {onEdit && <IconBtn icon="pencil-outline" color={COLORS.primary} label={`Edit ${it.material_name}`} onPress={() => onEdit(it)} />}
      {onDelete && <IconBtn icon="trash-can-outline" color={COLORS.danger} label={`Delete ${it.material_name}`} onPress={() => onDelete(it)} />}
    </View>
  );
  const stBadge = (it) => { const st = STATE[it.state] || STATE.OK; return <Badge tone={toneOf(st.color)} text={st.label} />; };
  const shortStock = (it) => it.state === 'OUT' || it.state === 'LOW';

  const matColumns = [
    { key: 'material_name', title: 'Material', flex: 2, render: (it) => <CellMain title={it.material_name} sub={`${it.material_code} · ${it.category_name}`} icon="package-variant" color={(STATE[it.state] || STATE.OK).color} /> },
    { key: 'current_stock', title: 'Stock', flex: 1, align: 'right', mono: true, sort: (it) => Number(it.current_stock) || 0, render: (it) => `${fmt(it.current_stock)} ${it.unit}`, color: (it) => (shortStock(it) ? COLORS.danger : COLORS.text) },
    { key: 'used_month', title: 'Used this month', flex: 1.1, align: 'right', mono: true, sort: (it) => Number(it.used_month) || 0, render: (it) => `${fmt(it.used_month)} ${it.unit}` },
    { key: 'days_of_stock', title: 'Days of stock', flex: 1, align: 'right', mono: true, sort: (it) => (it.days_of_stock === null ? 99999 : it.days_of_stock), render: (it) => (it.days_of_stock === null ? null : `${it.days_of_stock} days`), color: (it) => (it.state === 'SOON' ? COLORS.warn : COLORS.textSoft) },
    { key: 'roast_loss_pct', title: 'Roasting loss', flex: 0.9, align: 'right', mono: true, sort: (it) => Number(it.roast_loss_pct) || 0, render: (it) => (it.roast_loss_pct === null ? null : `${it.roast_loss_pct}%`) },
    { key: 'state', title: 'Status', flex: 0.9, render: stBadge },
    ...(onEdit || onDelete ? [{ key: 'actions', title: '', flex: 0.8, align: 'right', sort: false, render: acts }] : []),
  ];
  const batchColumns = [
    { key: 'batch_no', title: 'Batch', flex: 1.5, render: (it) => <CellMain title={it.batch_no} sub={it.product_name} icon="timeline-text-outline" color={COLORS.primary} /> },
    { key: 'production_date', title: 'Date', flex: 1, render: (it) => String(it.production_date).slice(0, 10) },
    { key: 'planned_qty_kg', title: 'Total', flex: 0.9, align: 'right', mono: true, sort: (it) => Number(it.planned_qty_kg) || 0, render: (it) => `${fmt(it.planned_qty_kg)} kg` },
    { key: 'material_count', title: 'Materials', flex: 0.8, align: 'right', mono: true, render: (it) => String(it.material_count) },
    { key: 'stage', title: 'Stage', flex: 1.1, sort: (it) => it.current_stage, render: (it) => <Badge tone={it.status === 'COMPLETED' ? 'ok' : 'grey'} text={it.status === 'COMPLETED' ? 'Completed' : STAGE(it.current_stage)} /> },
  ];

  const kpis = tab === 'materials' && sm ? (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: isPhone ? 10 : 16, flexGrow: 0 }} contentContainerStyle={!isPhone && { flexGrow: 1 }}>
      {[
        ['package-variant', '#2459C9', fmt(sm.total), 'Materials'],
        ['alert-circle-outline', COLORS.warn, fmt(sm.low), 'Low stock'],
        ['close-circle-outline', COLORS.danger, fmt(sm.out), 'Out of stock'],
        ['clock-alert-outline', '#6D4FA3', fmt(sm.soon), `Out within ${sm.soon_days} days`],
        ['weight-kilogram', COLORS.ok, `${fmt(sm.used_month_kg)} kg`, 'Used this month'],
      ].map(([icon, color, value, label], i) => (
        <View key={label} style={[isPhone ? { width: 160 } : { flex: 1, minWidth: 170 }, i > 0 && { marginLeft: 12 }]}>
          <StatCard compact={isPhone} icon={icon} color={color} value={value} label={label} />
        </View>
      ))}
    </ScrollView>
  ) : null;

  return (
    <View style={s.wrap}>
      <PageToolbar icon="clipboard-list" title="Material Stock Card" desc={tab === 'materials' ? 'Stock, usage and days left per material' : 'Trace materials through batches'}
        search={search} onSearch={setSearch} placeholder={tab === 'materials' ? 'Search material' : 'Search batch no / product'}
        addLabel={tab === 'materials' ? 'Add Material' : undefined} onAdd={tab === 'materials' && can('material', 'create') ? () => { setEditId(null); setFormOpen(true); } : null}>
        <View style={s.tabs}>
          {TABS.map((x) => {
            const on = tab === x.value;
            return (
              <Pressable key={x.value} onPress={() => setTab(x.value)} accessibilityRole="tab" accessibilityState={{ selected: on }}
                style={({ hovered }) => [s.tab, on && s.tabOn, hovered && !on && { backgroundColor: COLORS.surface2 }]}>
                <MCI name={x.icon} size={16} color={on ? COLORS.primary : COLORS.grey} />
                <Text style={[s.tabText, on && { color: COLORS.primary }]}>{x.label}</Text>
              </Pressable>
            );
          })}
        </View>
        {kpis}
      </PageToolbar>

      {tab === 'materials' ? (
        <DataTable key="m" columns={matColumns} data={items} noun="material"
          loading={!data && !error} error={error} onRetry={() => loadMaterials()} refreshing={refreshing} onRefresh={() => loadMaterials(true)}
          onRowPress={(it) => navigation.navigate('OverviewMaterial', { id: it.id })}
          emptyIcon="package-variant" emptyTitle="No materials match" emptyMessage="Try a different search."
          card={(it) => ({
            icon: 'package-variant', color: (STATE[it.state] || STATE.OK).color, title: it.material_name, subtitle: `${it.material_code} · ${it.category_name}`,
            right: `${fmt(it.current_stock)} ${it.unit}`, rightSub: it.days_of_stock === null ? undefined : `${it.days_of_stock} days left`,
            meta: [
              { icon: 'chart-line-variant', text: `Used this month ${fmt(it.used_month)} ${it.unit}` },
              it.roast_loss_pct === null ? null : { icon: 'fire', text: `Roasting loss ${it.roast_loss_pct}%` },
              (onEdit || onDelete) ? <View key="a" style={{ marginTop: 6, alignItems: 'flex-start' }}>{acts(it)}</View> : null,
            ],
            badges: [stBadge(it)],
          })} />
      ) : (
        <DataTable key="b" columns={batchColumns} data={batches.items} noun="batch" total={batches.total}
          loading={batches.loading} error={batches.error} onRetry={batches.reload}
          refreshing={batches.refreshing} onRefresh={batches.refresh} onEndReached={batches.loadMore} loadingMore={batches.loadingMore} hasMore={batches.hasMore}
          onRowPress={(it) => navigation.navigate('OverviewBatch', { id: it.id })}
          emptyIcon="scale-balance" emptyTitle="No batches yet"
          card={(it) => ({
            icon: 'timeline-text-outline', color: COLORS.primary, title: it.batch_no, subtitle: it.product_name,
            right: `${fmt(it.planned_qty_kg)} kg`, rightSub: `${it.material_count} materials`,
            meta: [{ icon: 'calendar-blank-outline', text: String(it.production_date).slice(0, 10) }],
            badges: [<Badge key="s" tone={it.status === 'COMPLETED' ? 'ok' : 'grey'} text={it.status === 'COMPLETED' ? 'Completed' : STAGE(it.current_stage)} />],
          })} />
      )}

      <MaterialFormModal visible={formOpen} id={editId} showStock onDismiss={closeForm}
        onSaved={(isEdit) => { closeForm(); loadMaterials(true); toast(isEdit ? 'Material updated' : 'Material added'); }} />
      <ConfirmDialog visible={!!del} busy={busy} title="Delete material?"
        message={`${del?.material_name || ''} (${del?.material_code || ''}) will be permanently deleted. This cannot be undone.`}
        confirmText="Delete" onConfirm={remove} onCancel={() => setDel(null)} />
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: COLORS.bg },
  tabs: { flexDirection: 'row', marginTop: 14, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  tab: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, height: 40, marginBottom: -1, borderBottomWidth: 2, borderBottomColor: 'transparent', borderTopLeftRadius: 8, borderTopRightRadius: 8 },
  tabOn: { borderBottomColor: COLORS.primary },
  tabText: { marginLeft: 7, fontSize: 14, fontWeight: '700', color: COLORS.grey },
  iconBtn: { width: 34, height: 34, borderRadius: 9, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', marginLeft: 6 },
});
