import React, { useCallback, useRef, useState } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import api, { errMsg } from '../../api';
import ConfirmDialog from '../../components/ConfirmDialog';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import StartBatchModal from '../../components/StartBatchModal';
import PageToolbar from '../../components/PageToolbar';
import PdfButton from '../../components/PdfButton';
import StatCard from '../../components/StatCard';
import usePagedList from '../../hooks/usePagedList';
import useDebounce from '../../hooks/useDebounce';
import useLayout from '../../hooks/useLayout';
import Badge from '../../components/Badge';
import { toneOf } from '../../components/InfoCard';
import DataTable, { CellMain } from '../../components/ui/DataTable';
import { COLORS, FONT, SHADOW, fmt } from '../../theme';

export const STATUS = {
  IN_PROGRESS: { label: 'IN PROGRESS', color: COLORS.ok, bg: COLORS.okBg },
  ON_HOLD: { label: 'ON HOLD', color: COLORS.warn, bg: COLORS.warnBg },
  COMPLETED: { label: 'COMPLETED', color: COLORS.grey, bg: COLORS.greyBg },
  CANCELLED: { label: 'CANCELLED', color: COLORS.danger, bg: COLORS.dangerBg },
  OPEN: { label: 'OPEN', color: COLORS.grey, bg: COLORS.greyBg },
};

// Process (stage) a batch is currently in. Order: Batching -> Roasting -> Blending -> Grinding -> Final Blending -> Packing
export const stageLabel = (st) => String(st || '').toLowerCase().split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

// Stage text for a batch. In PARALLEL roasting mode, Filtering runs alongside Roasting, so show both.
export const stageText = (b) => (b.roasting_mode === 'PARALLEL' && b.current_stage === 'ROASTING'
  ? 'Filtering + Roasting'
  : stageLabel(b.current_stage));

// What the card badge shows: the running process while the batch is IN_PROGRESS, else the status (Hold / Completed / Cancelled)
export const badgeFor = (b) => (b.status === 'IN_PROGRESS' && b.current_stage && b.current_stage !== 'COMPLETED'
  ? { label: stageText(b).toUpperCase(), color: COLORS.ok, bg: COLORS.okBg }
  : STATUS[b.status] || STATUS.OPEN);

// status pill: In Progress (amber) / Completed (green) / On Hold (amber) / Cancelled (red) / Open (grey)
const PILL = { IN_PROGRESS: ['warn', 'In progress'], COMPLETED: ['ok', 'Completed'], ON_HOLD: ['warn', 'On hold'], CANCELLED: ['danger', 'Cancelled'], OPEN: ['grey', 'Open'] };
const STATUS_ICON = { IN_PROGRESS: ['progress-clock', COLORS.warn], COMPLETED: ['check-decagram-outline', COLORS.ok], ON_HOLD: ['pause-circle-outline', COLORS.warn], CANCELLED: ['close-circle-outline', COLORS.danger], OPEN: ['scale-balance', COLORS.grey] };

const count = (params) => api.get('/batches', { params: { ...params, limit: 1 } }).then((r) => r.data.data.total);

export default function BatchListScreen({ navigation }) {
  const { can } = useAuth();
  const { toast } = useUi();
  const { isPhone } = useLayout();
  const [search, setSearch] = useState('');
  const [showStart, setShowStart] = useState(false);
  const [active, setActive] = useState(null);
  const [counts, setCounts] = useState({});
  const [delFor, setDelFor] = useState(null);   // batch waiting for the delete confirmation
  const [deleting, setDeleting] = useState(false);
  const dSearch = useDebounce(search, 400);
  const list = usePagedList('/batches', { search: dSearch || undefined });

  const loadActive = useCallback(async () => {
    try { setActive((await api.get('/batches/active')).data.data); } catch (e) { /* banner is optional */ }
  }, []);
  const loadCounts = useCallback(() => {
    Promise.allSettled([count({}), count({ status: 'IN_PROGRESS' }), count({ status: 'COMPLETED' }), count({ status: 'ON_HOLD' }), count({ status: 'OPEN' })]).then((r) => {
      const v = (i) => (r[i].status === 'fulfilled' ? r[i].value : undefined);
      setCounts({ all: v(0), running: v(1), done: v(2), pending: v(3) === undefined && v(4) === undefined ? undefined : (v(3) || 0) + (v(4) || 0) });
    });
  }, []);

  const first = useRef(true);
  useFocusEffect(useCallback(() => {
    loadActive(); loadCounts();
    if (first.current) { first.current = false; return; }
    list.silentReload();
  }, [list.silentReload, loadActive, loadCounts]));

  const open = (item) => navigation.navigate('BatchDetail', { id: item.id });
  const running = (b) => b.status === 'IN_PROGRESS' || b.status === 'ON_HOLD';
  const pill = (b) => { const [tone, label] = PILL[b.status] || PILL.OPEN; return <Badge tone={tone} text={label} />; };

  // Delete (soft): only offered before anything was processed. The server checks again (no material filtered / roasted).
  const canDelete = can('batching', 'delete');
  const deletable = (b) => canDelete && ['OPEN', 'IN_PROGRESS', 'ON_HOLD'].includes(b.status) && ['BATCHING', 'FILTERING', 'ROASTING'].includes(b.current_stage);
  const delBtn = (b) => (
    // no accessibilityRole: it sits inside the row button, and a <button> may not contain another <button>
    <Pressable onPress={() => setDelFor(b)} hitSlop={6} accessibilityLabel={`Delete batch ${b.batch_no}`}
      style={({ hovered }) => [s.delBtn, hovered && { borderColor: COLORS.danger, backgroundColor: COLORS.dangerBg }]}>
      <MCI name="trash-can-outline" size={16} color={COLORS.danger} />
    </Pressable>
  );
  const removeBatch = async () => {
    const b = delFor;
    setDeleting(true);
    try {
      await api.delete(`/batches/${b.id}`);
      toast(`Batch ${b.batch_no} deleted - its materials went back to stock`);
      setDelFor(null);
      list.reload(); loadActive(); loadCounts();
    } catch (x) { toast(errMsg(x)); setDelFor(null); }
    setDeleting(false);
  };

  const columns = [
    { key: 'batch_no', title: 'Batch', flex: 1.5, render: (b) => {
      const [icon, color] = STATUS_ICON[b.status] || STATUS_ICON.OPEN;
      return <CellMain title={b.batch_no} sub={String(b.production_date || '').slice(0, 10)} icon={icon} color={color} />;
    } },
    { key: 'product_name', title: 'Product', flex: 1.6, strong: true },
    { key: 'prebatch_plan_no', title: 'Pre Sensory Process', flex: 1.2, render: (b) => b.prebatch_plan_no || 'No pre sensory process' },
    { key: 'planned_qty_kg', title: 'Qty', flex: 0.9, align: 'right', mono: true, sort: (b) => Number(b.planned_qty_kg) || 0, render: (b) => `${fmt(b.planned_qty_kg)} kg` },
    { key: 'current_stage', title: 'Current stage', flex: 1.4, render: (b) => (running(b) || b.status === 'COMPLETED' ? stageText(b) : null) },
    { key: 'status', title: 'Status', flex: 1.1, render: pill },
    ...(canDelete ? [{ key: 'actions', title: '', width: 52, align: 'center', sort: false, render: (b) => (deletable(b) ? delBtn(b) : null) }] : []),
  ];

  const refresh = () => { list.refresh(); loadActive(); loadCounts(); };

  return (
    <View style={s.wrap}>
      <PageToolbar actions={<PdfButton type="batching" />} icon="scale-balance" title="Batch Management" desc="Create and track production batches" count={list.total} noun="batch" search={search} onSearch={setSearch}
        placeholder="Search batch no / product" addLabel="Direct Batch" onAdd={can('batching', 'create') ? () => setShowStart(true) : null}>
        {!isPhone && (
          <View style={s.stats}>
            <View style={{ flex: 1 }}><StatCard icon="layers-triple-outline" color="#A8670A" value={counts.all === undefined ? undefined : fmt(counts.all)} label="Total batches" /></View>
            <View style={{ width: 12 }} />
            <View style={{ flex: 1 }}><StatCard icon="progress-clock" color={COLORS.warn} value={counts.running === undefined ? undefined : fmt(counts.running)} label="In progress" /></View>
            <View style={{ width: 12 }} />
            <View style={{ flex: 1 }}><StatCard icon="check-circle-outline" color={COLORS.ok} value={counts.done === undefined ? undefined : fmt(counts.done)} label="Completed" /></View>
            <View style={{ width: 12 }} />
            <View style={{ flex: 1 }}><StatCard icon="pause-circle-outline" color={COLORS.danger} value={counts.pending === undefined ? undefined : fmt(counts.pending)} label="Pending" /></View>
          </View>
        )}
        {!!active && (
          <Pressable onPress={() => navigation.navigate('BatchDetail', { id: active.id })}
            style={({ hovered, pressed }) => [s.banner, SHADOW.sm, hovered && { backgroundColor: COLORS.ink }, pressed && { transform: [{ scale: 0.99 }] }]}>
            <View style={s.pulse}><MCI name={active.status === 'ON_HOLD' ? 'pause' : 'play'} size={18} color={COLORS.ink} /></View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.bannerKicker}>{active.status === 'ON_HOLD' ? 'Active batch · on hold' : 'Active batch · running'}</Text>
              <Text style={s.bannerTitle} numberOfLines={1}>{active.batch_no}  ·  {active.product_name}</Text>
              <Text style={s.bannerSub} numberOfLines={1}>Process: {stageText(active)}</Text>
            </View>
            <View style={s.bannerBtn}><Text style={s.bannerBtnText}>Open</Text><MCI name="arrow-right" size={16} color={COLORS.ink} /></View>
          </Pressable>
        )}
      </PageToolbar>

      <DataTable columns={columns} data={list.items} noun="batch" total={list.total}
        loading={list.loading} error={list.error} onRetry={list.reload}
        refreshing={list.refreshing} onRefresh={refresh} onEndReached={list.loadMore} loadingMore={list.loadingMore} hasMore={list.hasMore}
        onRowPress={open} dimRow={(b) => b.status === 'CANCELLED'}
        emptyIcon="scale-balance" emptyTitle="No batches yet" emptyMessage={can('batching', 'create') ? 'Start a batch to begin production.' : ''}
        card={(b) => {
          const st = badgeFor(b);
          const [icon, color] = STATUS_ICON[b.status] || STATUS_ICON.OPEN;
          return {
            icon, color, title: b.batch_no, subtitle: b.product_name,
            right: `${fmt(b.planned_qty_kg)} kg`,
            meta: [
              { icon: 'calendar-blank-outline', text: String(b.production_date).slice(0, 10) },
              { icon: 'progress-clock', text: `Process: ${running(b) ? stageText(b) : st.label.charAt(0) + st.label.slice(1).toLowerCase()}` },
            ],
            badges: [<Badge key="s" tone={toneOf(st.color)} text={st.label.charAt(0) + st.label.slice(1).toLowerCase()} />,
              deletable(b) ? <View key="d">{delBtn(b)}</View> : null],
          };
        }} />

      <ConfirmDialog visible={!!delFor} busy={deleting} title="Delete batch?" confirmText="Delete batch"
        message={delFor ? `Delete batch ${delFor.batch_no} (${delFor.product_name})? Every weighed material goes back to stock and the batch is hidden from this list. This is possible only while nothing has been filtered or roasted.` : ''}
        onCancel={() => setDelFor(null)} onConfirm={removeBatch} />

      <StartBatchModal visible={showStart} onDismiss={() => setShowStart(false)}
        onSaved={(b) => { setShowStart(false); list.reload(); loadActive(); loadCounts(); toast(`Batch ${b.batch_no} saved - next: ${b.roasting_mode === 'PARALLEL' ? 'Filtering + Roasting' : stageLabel(b.current_stage)}`); }} />
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: COLORS.bg },
  stats: { flexDirection: 'row', marginTop: 18 },
  delBtn: { width: 32, height: 32, borderRadius: 8, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface, alignItems: 'center', justifyContent: 'center' },
  banner: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.ink2, borderRadius: 14, marginTop: 14, paddingVertical: 12, paddingHorizontal: 14 },
  pulse: { width: 38, height: 38, borderRadius: 11, backgroundColor: COLORS.accent, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  bannerKicker: { color: COLORS.accent, fontSize: 11, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase' },
  bannerTitle: { fontFamily: FONT.display, color: '#fff', fontSize: 15.5, fontWeight: '800', marginTop: 1 },
  bannerSub: { color: COLORS.inkMute, fontSize: 12.5, fontWeight: '500', marginTop: 1 },
  bannerBtn: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.accent, borderRadius: 9, paddingHorizontal: 12, height: 34, marginLeft: 10 },
  bannerBtnText: { color: COLORS.ink, fontWeight: '800', fontSize: 13, marginRight: 4 },
});