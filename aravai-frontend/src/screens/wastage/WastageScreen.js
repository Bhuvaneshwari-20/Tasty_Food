import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import api, { errMsg } from '../../api';
import useDebounce from '../../hooks/useDebounce';
import useLayout from '../../hooks/useLayout';
import PageToolbar from '../../components/PageToolbar';
import StatCard from '../../components/StatCard';
import Badge from '../../components/Badge';
import DataTable, { CellMain, CellSub } from '../../components/ui/DataTable';
import { COLORS, fmt } from '../../theme';

// Wastage & Fill Report (Stock & Reports, module 'wastage', view only):
//   Batch wastage        every batch with wastage: blended output, packed, rejected, left unpacked when it was completed, total wastage
//   Overfill / Underfill every packing entry: (average packet weight - pack size) x packets
const VIEWS = [{ value: 'batch', label: 'Batch wastage', short: 'Wastage', icon: 'delete-variant' }, { value: 'fill', label: 'Overfill / Underfill', short: 'Over / under fill', icon: 'scale-balance' }];
const dmy = (d) => { const m = /(\d{4})-(\d{2})-(\d{2})/.exec(String(d || '')); return m ? `${m[3]}/${m[2]}/${m[1]}` : (d || '–'); };
const STATUS_TONE = { COMPLETED: ['ok', 'Completed'], IN_PROGRESS: ['warn', 'In progress'], ON_HOLD: ['warn', 'On hold'], CANCELLED: ['danger', 'Cancelled'], OPEN: ['grey', 'Open'] };
const statusBadge = (st) => { const [tone, label] = STATUS_TONE[st] || STATUS_TONE.OPEN; return <Badge tone={tone} text={label} />; };
const fillBadge = (r) => (r.fill === 'OVER' ? <Badge tone="warn" text={`Overfill +${fmt(r.fill_kg)} kg`} />
  : r.fill === 'UNDER' ? <Badge tone="danger" text={`Underfill -${fmt(Math.abs(r.fill_kg))} kg`} /> : <Badge tone="ok" text="Exact" />);
const kg = (v) => `${fmt(v)} kg`;

export default function WastageScreen() {
  const { isPhone } = useLayout();
  const [view, setView] = useState('batch');
  const [search, setSearch] = useState('');
  const dSearch = useDebounce(search, 400);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try { const r = await api.get('/wastage', { params: { search: dSearch || undefined } }); setData(r.data.data); setError(''); }
    catch (e) { setError(errMsg(e)); }
  }, [dSearch]);
  useEffect(() => { setData(null); load(); }, [load]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const rows = useMemo(() => (data ? (view === 'batch' ? data.batches : data.fills) : []), [data, view]);

  const batchCols = [
    { key: 'batch_no', title: 'Batch', flex: 1.5, render: (r) => <CellMain title={r.batch_no} sub={r.product_name} icon="delete-variant" color={COLORS.danger} /> },
    { key: 'status', title: 'Status', flex: 1, render: (r) => statusBadge(r.status) },
    { key: 'output_kg', title: 'Blended', flex: 0.9, align: 'right', mono: true, render: (r) => kg(r.output_kg) },
    { key: 'packed_kg', title: 'Packed', flex: 0.9, align: 'right', mono: true, render: (r) => kg(r.packed_kg) },
    { key: 'rejected_kg', title: 'Rejected', flex: 0.9, align: 'right', mono: true, optional: true, render: (r) => kg(r.rejected_kg) },
    { key: 'unpacked_kg', title: 'Left unpacked', flex: 1, align: 'right', mono: true, render: (r) => kg(r.unpacked_kg) },
    { key: 'wastage_kg', title: 'Total wastage', flex: 1, align: 'right', mono: true, strong: true, color: () => COLORS.danger, render: (r) => kg(r.wastage_kg) },
  ];
  const fillCols = [
    { key: 'batch_no', title: 'Batch', flex: 1.4, render: (r) => <CellMain title={r.batch_no} sub={r.product_name} icon="package-variant-closed" color={COLORS.accentDeep} /> },
    { key: 'pack', title: 'Pack', flex: 0.9, render: (r) => <CellSub text={r.pack || '–'} sub={r.packing_code || ''} /> },
    { key: 'packing_date', title: 'Date', flex: 0.9, render: (r) => dmy(r.packing_date) },
    { key: 'packets', title: 'Packets', flex: 0.8, align: 'right', mono: true, render: (r) => fmt(r.packets) },
    { key: 'target_g', title: 'Target', flex: 0.8, align: 'right', mono: true, optional: true, render: (r) => `${fmt(r.target_g)} g` },
    { key: 'actual_g', title: 'Avg actual', flex: 0.9, align: 'right', mono: true, render: (r) => `${fmt(r.actual_g)} g` },
    { key: 'fill_kg', title: 'Fill', flex: 1.3, sort: (r) => Number(r.fill_kg) || 0, render: fillBadge },
  ];

  const sum = data ? data.summary : null;
  const kpis = [
    { icon: 'delete-variant', color: COLORS.danger, value: sum ? kg(sum.wastage_kg) : undefined, label: 'Total batch wastage', short: 'Wastage' },
    { icon: 'arrow-up-bold-circle-outline', color: COLORS.warn, value: sum ? kg(sum.overfill_kg) : undefined, label: 'Overfill (packing)', short: 'Overfill' },
    { icon: 'arrow-down-bold-circle-outline', color: COLORS.info, value: sum ? kg(sum.underfill_kg) : undefined, label: 'Underfill (packing)', short: 'Underfill' },
  ];
  // desktop: three stat cards; phone: one compact row so the list stays in view
  const stats = isPhone ? (
    <View style={s.mini}>
      {kpis.map((x, i) => (
        <View key={x.label} style={[s.miniCell, i > 0 && { borderLeftWidth: 1, borderLeftColor: COLORS.line }]}>
          <Text style={s.miniLabel} numberOfLines={1}>{x.short}</Text>
          <Text style={[s.miniValue, { color: x.color }]} numberOfLines={1}>{x.value || '–'}</Text>
        </View>
      ))}
    </View>
  ) : (
    <View style={s.stats}>
      {kpis.map((x, i) => (
        <View key={x.label} style={[{ flex: 1 }, i ? { marginLeft: 12 } : null]}>
          <StatCard icon={x.icon} color={x.color} value={x.value} label={x.label} />
        </View>
      ))}
    </View>
  );

  return (
    <View style={s.wrap}>
      <PageToolbar icon="delete-sweep-outline" title="Wastage & Fill Report" desc="Batch wastage and packet overfill / underfill"
        search={search} onSearch={setSearch} placeholder="Search batch / product">
        {stats}
        <View style={s.tabs}>
          {VIEWS.map((x) => {
            const on = view === x.value;
            const n = data ? (x.value === 'batch' ? data.batches.length : data.fills.length) : null;
            return (
              <Pressable key={x.value} onPress={() => setView(x.value)} accessibilityRole="tab" accessibilityState={{ selected: on }}
                style={({ hovered }) => [s.tab, on && s.tabOn, hovered && !on && { backgroundColor: COLORS.surface2 }]}>
                <MCI name={x.icon} size={16} color={on ? COLORS.primary : COLORS.grey} />
                <Text style={[s.tabText, on && { color: COLORS.primary }]} numberOfLines={1}>{isPhone ? x.short : x.label}{n !== null ? ` (${n})` : ''}</Text>
              </Pressable>
            );
          })}
        </View>
      </PageToolbar>

      <DataTable key={view} columns={view === 'batch' ? batchCols : fillCols} data={rows} keyExtractor={(r) => String(view === 'batch' ? r.batch_id : r.id)}
        noun={view === 'batch' ? 'batch' : 'packing entry'} nounPlural={view === 'batch' ? 'batches' : 'packing entries'}
        loading={!data && !error} error={error} onRetry={load}
        refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }}
        emptyIcon={view === 'batch' ? 'delete-variant' : 'scale-balance'} emptyTitle={view === 'batch' ? 'No wastage' : 'No packing entries'}
        emptyMessage={view === 'batch' ? 'Batches with wastage appear here.' : 'Packing entries appear here with their overfill / underfill.'}
        card={(r) => (view === 'batch' ? {
          icon: 'delete-variant', color: COLORS.danger, title: r.batch_no, subtitle: r.product_name,
          right: kg(r.wastage_kg), rightSub: 'wastage',
          meta: [
            { icon: 'blender', text: `Blended ${kg(r.output_kg)}  ·  packed ${kg(r.packed_kg)}` },
            { icon: 'package-down', text: `Rejected ${kg(r.rejected_kg)}  ·  left unpacked ${kg(r.unpacked_kg)}` },
          ],
          badges: [statusBadge(r.status)],
        } : {
          icon: 'package-variant-closed', color: COLORS.accentDeep, title: r.batch_no, subtitle: `${r.product_name} · ${r.pack || ''}`,
          right: `${fmt(r.packets)}`, rightSub: 'packets',
          meta: [
            { icon: 'calendar-blank-outline', text: `${dmy(r.packing_date)}${r.packing_code ? `  ·  ${r.packing_code}` : ''}` },
            { icon: 'scale-balance', text: `Target ${fmt(r.target_g)} g  ·  avg actual ${fmt(r.actual_g)} g` },
          ],
          badges: [fillBadge(r)],
        })} />
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: COLORS.bg },
  stats: { flexDirection: 'row', marginTop: 16 },
  mini: { flexDirection: 'row', marginTop: 12, backgroundColor: COLORS.surface, borderRadius: 12, borderWidth: 1, borderColor: COLORS.border, paddingVertical: 10 },
  miniCell: { flex: 1, paddingHorizontal: 10 },
  miniLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 0.4, color: COLORS.grey, textTransform: 'uppercase' },
  miniValue: { fontSize: 16, fontWeight: '800', marginTop: 2, fontVariant: ['tabular-nums'] },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 14, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  tab: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, height: 40, marginBottom: -1, borderBottomWidth: 2, borderBottomColor: 'transparent', borderTopLeftRadius: 8, borderTopRightRadius: 8 },
  tabOn: { borderBottomColor: COLORS.primary },
  tabText: { marginLeft: 7, fontSize: 14, fontWeight: '700', color: COLORS.grey },
});
