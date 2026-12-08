import React, { useCallback, useMemo, useState } from 'react';
import { View, StyleSheet, Pressable, Platform, TextInput } from 'react-native';
import { Text } from 'react-native-paper';
import { useFocusEffect } from '@react-navigation/native';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../../api';
import useDebounce from '../../hooks/useDebounce';
import useLayout from '../../hooks/useLayout';
import PageToolbar from '../../components/PageToolbar';
import FilterChips from '../../components/FilterChips';
import Badge from '../../components/Badge';
import DataTable, { CellMain } from '../../components/ui/DataTable';
import { COLORS, FONT, fmt } from '../../theme';

const PROCESSES = [
  { value: 'ALL', label: 'All' }, { value: 'BATCHING', label: 'Batching' }, { value: 'FILTERING', label: 'Filtering' },
  { value: 'ROASTING', label: 'Roasting' }, { value: 'GRINDING', label: 'Grinding' }, { value: 'BLENDING', label: 'Blending' },
  { value: 'PACKING', label: 'Packing' },
];
const PROC_LOOK = {
  BATCHING: { icon: 'scale-balance', color: '#0F7B63' }, FILTERING: { icon: 'filter-variant', color: '#0E7490' },
  ROASTING: { icon: 'fire', color: '#B8261A' }, GRINDING: { icon: 'mortar-pestle', color: '#4A5568' },
  BLENDING: { icon: 'blender', color: '#6D4FA3' }, PACKING: { icon: 'package-variant-closed', color: '#2459C9' },
};
const STATUS = { DONE: { label: 'Done', tone: 'ok' }, CURRENT: { label: 'Pending', tone: 'warn' } };
const kg = (n) => (n === null || n === undefined ? '—' : `${fmt(n)} kg`);
const pct = (n) => (n === null || n === undefined ? '—' : `${fmt(n)}%`);

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const when = (v) => {
  if (!v) return '-';
  const t = String(v).replace('T', ' ');
  const d = t.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return '-';
  const date = `${d.slice(8, 10)} ${MON[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
  const tm = t.slice(11, 16);
  if (!/^\d{2}:\d{2}$/.test(tm) || tm === '00:00') return date;   // date only (e.g. packing date)
  let h = Number(tm.slice(0, 2)); const ap = h >= 12 ? 'pm' : 'am'; h = h % 12 || 12;
  return `${date}, ${String(h).padStart(2, '0')}:${tm.slice(3)} ${ap}`;
};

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

export default function ProcessLossScreen() {
  const { isPhone } = useLayout();
  const [search, setSearch] = useState('');
  const dSearch = useDebounce(search, 400);
  const [proc, setProc] = useState('ALL');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const [dFrom, setDFrom] = useState('');   // typed in the boxes
  const [dTo, setDTo] = useState('');
  const [applied, setApplied] = useState({ from: '', to: '' }); // used for the data, set when "Show" is clicked
  const showDates = () => setApplied({ from: dFrom, to: dTo });
  const clearDates = () => { setDFrom(''); setDTo(''); setApplied({ from: '', to: '' }); };

  const load = useCallback(async (refresh) => {
    if (refresh) setRefreshing(true);
    try {
      const r = await api.get('/tracking/process-weights', { params: { search: dSearch || undefined, from: applied.from || undefined, to: applied.to || undefined } });
      setData(r.data.data.items || []); setError('');
    } catch (e) { setError(errMsg(e)); }
    setRefreshing(false);
  }, [dSearch, applied]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const rows = useMemo(() => (data || []).filter((r) => proc === 'ALL' || r.process === proc), [data, proc]);
  const lossy = (r) => Number(r.loss_kg) > 0;
  const lossCell = (txt, r) => <Text style={[s.num, lossy(r) && { color: COLORS.danger, fontWeight: '700' }]}>{txt}</Text>;

  const columns = [
    { key: 'batch_no', title: 'Batch', flex: 1.5, render: (r) => <CellMain title={r.batch_no} sub={r.product_name} {...(PROC_LOOK[r.process] || { icon: 'cog-outline', color: COLORS.grey })} /> },
    { key: 'process_label', title: 'Process', flex: 0.9 },
    { key: 'completed_at', title: 'Completed on', flex: 1.4, render: (r) => (r.status === 'CURRENT' ? <Text style={s.muted}>In progress</Text> : when(r.completed_at)) },
    { key: 'in_kg', title: 'Input', align: 'right', mono: true, sort: (r) => Number(r.in_kg), render: (r) => kg(r.in_kg) },
    { key: 'out_kg', title: 'Output', align: 'right', mono: true, sort: (r) => Number(r.out_kg), render: (r) => kg(r.out_kg) },
    { key: 'loss_kg', title: 'Loss', align: 'right', sort: (r) => Number(r.loss_kg), render: (r) => lossCell(kg(r.loss_kg), r) },
    { key: 'loss_pct', title: 'Loss %', align: 'right', flex: 0.8, sort: (r) => Number(r.loss_pct), render: (r) => lossCell(pct(r.loss_pct), r) },
    { key: 'status', title: 'Status', flex: 0.9, render: (r) => { const st = STATUS[r.status] || STATUS.DONE; return <Badge tone={st.tone} text={st.label} />; } },
  ];

  return (
    <View style={s.wrap}>
      <PageToolbar icon="chart-line-variant" title="Process Yield & Loss" desc="Input, output and loss of every batch process"
        search={search} onSearch={setSearch} placeholder="Search batch / product">
        <FilterChips options={PROCESSES} value={proc} onChange={setProc} style={{ marginTop: 12 }} />
        <View style={[s.fBar, isPhone && { marginBottom: 0 }]}>
          <DateBox label="Batch from" value={dFrom} onChange={setDFrom} max={dTo || undefined} />
          <DateBox label="Batch to" value={dTo} onChange={setDTo} min={dFrom || undefined} />
          <Pressable onPress={showDates} style={({ hovered }) => [s.showBtn, hovered && { backgroundColor: COLORS.primaryDark }]}>
            <MCI name="magnify" size={16} color="#fff" /><Text style={s.showText}>Show</Text>
          </Pressable>
          {(dFrom || dTo || applied.from || applied.to) ? <Pressable onPress={clearDates} style={s.fClear}><Text style={s.fClearText}>Clear</Text></Pressable> : null}
        </View>
      </PageToolbar>

      <DataTable columns={columns} data={rows} noun="record" keyExtractor={(r, i) => String(r.id ?? i)}
        loading={data === null && !error} error={data === null ? error : ''} onRetry={() => load()}
        refreshing={refreshing} onRefresh={() => load(true)}
        emptyIcon="chart-line-variant" emptyTitle="No process data found"
        card={(r) => {
          const st = STATUS[r.status] || STATUS.DONE;
          return {
            ...(PROC_LOOK[r.process] || { icon: 'cog-outline', color: COLORS.grey }), title: `${r.batch_no} · ${r.process_label}`, subtitle: r.product_name,
            right: <Badge tone={st.tone} text={st.label} />,
            meta: [
              { icon: 'swap-vertical', text: `In ${kg(r.in_kg)} → Out ${kg(r.out_kg)}` },
              { icon: 'trending-down', text: `Loss ${kg(r.loss_kg)} · ${pct(r.loss_pct)}`, color: lossy(r) ? COLORS.danger : undefined },
              { icon: 'calendar-blank-outline', text: r.status === 'CURRENT' ? 'In progress' : when(r.completed_at) },
            ],
          };
        }} />
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: COLORS.bg },
  num: { fontSize: 13.5, fontWeight: '500', color: COLORS.textSoft, fontVariant: ['tabular-nums'], textAlign: 'right' },
  muted: { fontSize: 13.5, color: COLORS.greyLight, fontWeight: '500' },
  fBar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', marginTop: 8 },
  dBox: { marginRight: 10, marginBottom: 4 },
  dLabel: { fontSize: 11, fontWeight: '700', color: COLORS.grey, letterSpacing: 0.6, textTransform: 'uppercase', marginBottom: 4 },
  dInput: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 10, height: 40, width: 130, paddingHorizontal: 10, color: COLORS.text, backgroundColor: '#fff' },
  showBtn: { flexDirection: 'row', alignItems: 'center', height: 38, paddingHorizontal: 16, borderRadius: 10, backgroundColor: COLORS.primary, marginRight: 10, marginBottom: 4 },
  showText: { color: '#fff', fontSize: 14, fontWeight: '700', marginLeft: 6 },
  fClear: { marginRight: 10, marginBottom: 4, height: 38, justifyContent: 'center' },
  fClearText: { color: COLORS.primary, fontWeight: '700', fontSize: 13.5 },
});
