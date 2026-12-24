import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, ScrollView, RefreshControl, StyleSheet, Pressable } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import BundlingFormModal from '../../components/BundlingFormModal';
import BundleSizesModal from '../../components/BundleSizesModal';
import BagPhotosModal from '../../components/BagPhotosModal';
import BundlingHistory from '../../components/BundlingHistory';
import PageToolbar from '../../components/PageToolbar';
import FilterChips from '../../components/FilterChips';
import usePagedList from '../../hooks/usePagedList';
import useDebounce from '../../hooks/useDebounce';
import Container from '../../components/Container';
import { CardList, useCardCols } from '../../components/InfoCard';
import DataTable, { CellMain, CellSub } from '../../components/ui/DataTable';
import LoadingView from '../../components/LoadingView';
import EmptyView from '../../components/EmptyView';
import { COLORS, FONT, SHADOW, fmt } from '../../theme';

// Bundling board: one card per batch + status chips + History tab (same layout as Packing).
//   open a batch -> its bundling entries (click a row to see the bag photos)
const STATUS = {
  READY: { label: 'Ready to bundle', color: COLORS.grey, bg: COLORS.greyBg, icon: 'timer-sand-empty' },
  BUNDLING: { label: 'Bundling', color: COLORS.primary, bg: COLORS.primarySoft, icon: 'package-variant' },
  BUNDLED: { label: 'Bundled', color: COLORS.ok, bg: COLORS.okBg, icon: 'check-circle-outline' },
};
const CHIPS = ['READY', 'BUNDLING', 'BUNDLED'];
const FILL = {
  EXACT: { label: 'Exact', color: COLORS.ok, bg: COLORS.okBg },
  OVER: { label: 'Overfill', color: COLORS.warn, bg: COLORS.warnBg },
  UNDER: { label: 'Underfill', color: COLORS.danger, bg: COLORS.dangerBg },
};
// photo check saved with the entry: every bag photo matched / at least one did not / not checked
const PHOTO = {
  ok: { label: 'Photo matched', icon: 'check-circle', color: COLORS.ok, bg: COLORS.okBg },
  bad: { label: 'Photo mismatch', icon: 'alert-circle', color: COLORS.danger, bg: COLORS.dangerBg },
  none: { label: 'Not checked', icon: 'image-outline', color: COLORS.grey, bg: COLORS.bg },
};
const photoOf = (it) => (Number(it.photo_mismatch) > 0 ? PHOTO.bad : Number(it.photo_matched) >= Number(it.bundle_count) && Number(it.bundle_count) > 0 ? PHOTO.ok : PHOTO.none);

const accentOf = (k) => (k === 'BUNDLED' ? COLORS.ok : k === 'BUNDLING' ? COLORS.primary : COLORS.border);
const pctOf = (b) => (b.packed_pcs > 0 ? Math.min(Math.round((b.bundled_pcs / b.packed_pcs) * 100), 100) : 0);
const dmy = (d) => { const m = /(\d{4})-(\d{2})-(\d{2})/.exec(String(d || '')); return m ? `${m[3]}/${m[2]}/${m[1]}` : (d || '–'); };

function Chip({ st }) {
  return (
    <View style={[s.chip, { backgroundColor: st.bg }]}>
      <MCI name={st.icon} size={13} color={st.color} />
      <Text style={[s.chipText, { color: st.color }]}>{st.label}</Text>
    </View>
  );
}
const Row = ({ icon, label, value, color }) => (
  <View style={s.row}>
    <MCI name={icon} size={15} color={COLORS.grey} />
    <Text style={s.rowLabel}>{label}</Text>
    <Text style={[s.rowValue, color && { color }]} numberOfLines={1}>{value}</Text>
  </View>
);
const ProgressBar = ({ pct, color }) => <View style={s.pbTrack}><View style={[s.pbFill, { width: `${Math.max(Math.min(pct, 100), 0)}%`, backgroundColor: color }]} /></View>;
const PhotoBadge = ({ it }) => {
  const p = photoOf(it);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: p.bg, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2, alignSelf: 'flex-start' }}>
      <MCI name={p.icon} size={12} color={p.color} />
      <Text style={{ marginLeft: 4, color: p.color, fontSize: 12, fontWeight: '800' }}>{p.label}</Text>
    </View>
  );
};
const FillBadge = ({ it }) => {
  const fl = FILL[it.fill_status] || FILL.EXACT;
  return (
    <View style={{ backgroundColor: fl.bg, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2, alignSelf: 'flex-start' }}>
      <Text style={{ color: fl.color, fontSize: 12, fontWeight: '800' }}>{fl.label}</Text>
    </View>
  );
};


function BundlingDashboard({ batches, onOpen }) {
  const sum = (k) => batches.reduce((t, b) => t + (Number(b[k]) || 0), 0);
  const count = (k) => batches.filter((b) => b.status === k).length;
  const packed = sum('packed_pcs');
  const bundled = sum('bundled_pcs');
  const pct = packed > 0 ? Math.round((bundled / packed) * 100) : 0;
  const cards = [
    ['Batches', fmt(batches.length), `${count('READY')} ready to bundle`, 'package-variant', COLORS.primary],
    ['Packed', `${fmt(packed)} pkts`, 'from Packing', 'package-variant-closed', COLORS.text],
    ['Bundled', `${fmt(bundled)} pkts`, `${pct}% done`, 'check-circle-outline', COLORS.ok],
    ['Remaining to bundle', `${fmt(sum('left_pcs'))} pkts`, 'not in a bag yet', 'tray-arrow-down', COLORS.warn],
    ['Bundling entries', fmt(sum('entries')), 'entries submitted', 'layers-outline', COLORS.text],
  ];
  const pending = batches.filter((b) => b.left_pcs > 0);
  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={d.page}>
      <View style={d.grid}>
        {cards.map(([label, value, hint, icon, color]) => (
          <View key={label} style={d.card}>
            <View style={d.top}>
              <Text style={d.label}>{label}</Text>
              <View style={[d.icon, { backgroundColor: `${color}14` }]}><MCI name={icon} size={18} color={color} /></View>
            </View>
            <Text style={d.value}>{value}</Text>
            <Text style={[d.hint, { color }]}>{hint}</Text>
          </View>
        ))}
      </View>

      <Text style={d.title}>Batches with packets remaining to bundle</Text>
      {!pending.length && <Text style={s.sub}>No packets are waiting to be bundled.</Text>}
      <View style={d.grid}>
        {pending.map((b) => (
<Pressable key={b.batch_id} onPress={() => onOpen(b)} style={({ hovered }) => [d.card, { flexGrow: 0, flexBasis: 'auto', width: 300, maxWidth: '100%' }, hovered && { borderColor: COLORS.primary }]}>
            <View style={d.top}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={d.batch}>{b.batch_no}</Text>
                <Text style={s.sub} numberOfLines={1}>{b.bat_no && b.bat_no !== b.batch_no ? `${b.product_name} · ${b.bat_no}` : b.product_name}</Text>
              </View>
              <Chip st={STATUS[b.status] || STATUS.READY} />
            </View>
            <View style={{ marginTop: 10 }}><ProgressBar pct={pctOf(b)} color={COLORS.ok} /></View>
            <Row icon="package-variant-closed" label="Packed" value={`${fmt(b.packed_pcs)} pkts`} />
            <Row icon="check-circle-outline" label="Bundled" value={`${fmt(b.bundled_pcs)} pkts`} color={COLORS.ok} />
            <Row icon="tray-arrow-down" label="Remaining" value={`${fmt(b.left_pcs)} pkts`} color={COLORS.warn} />
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}

const d = StyleSheet.create({
  page: { padding: 16 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -6 },
  card: { flexGrow: 1, flexBasis: 200, margin: 6, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface, ...SHADOW.sm },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  icon: { width: 32, height: 32, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 12.5, fontWeight: '600', color: COLORS.grey, flex: 1 },
  value: { fontFamily: FONT.display, fontSize: 24, fontWeight: '800', color: COLORS.text, marginTop: 8 },
  hint: { fontSize: 12, fontWeight: '600', marginTop: 4 },
  title: { fontSize: 15, fontWeight: '800', color: COLORS.text, marginTop: 18, marginBottom: 6 },
  batch: { fontSize: 15, fontWeight: '800', color: COLORS.text },
});
/* ------------------------------ one batch on the board ------------------------------ */
function BatchCard({ b, onOpen }) {
  const st = STATUS[b.status] || STATUS.READY;
  const accent = accentOf(b.status);
  const tint = accent === COLORS.border ? COLORS.primary : accent;
  const pct = pctOf(b);
  return (
    <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={`Open batch ${b.batch_no}`}
      style={({ hovered }) => [s.bcard, { borderTopColor: accent }, hovered && s.bcardHover]}>
      <View style={s.head}>
        <View style={[s.bIcon, { backgroundColor: `${tint}14` }]}><MCI name="package-variant" size={24} color={tint} /></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.bNo} numberOfLines={1}>{b.batch_no}</Text>
          <Text style={s.sub} numberOfLines={1}>{b.bat_no && b.bat_no !== b.batch_no ? `${b.product_name} · ${b.bat_no}` : b.product_name}</Text>
        </View>
        <Chip st={st} />
      </View>
      <View style={s.tags}>
        <View style={s.tag}><MCI name="layers-outline" size={12} color={COLORS.grey} /><Text style={s.tagText}>{b.entries} entr{b.entries === 1 ? 'y' : 'ies'}</Text></View>
        {!!b.packs?.length && <View style={s.tag}><MCI name="weight-gram" size={12} color={COLORS.grey} /><Text style={s.tagText}>{b.packs.join(', ')}</Text></View>}
        {!!b.last_date && <View style={s.tag}><MCI name="calendar-blank-outline" size={12} color={COLORS.grey} /><Text style={s.tagText}>{dmy(b.last_date)}</Text></View>}
      </View>
      <View style={{ marginTop: 10 }}>
        <ProgressBar pct={pct} color={tint} />
        <Text style={s.pbText}>{`${fmt(b.bundled_pcs)} of ${fmt(b.packed_pcs)} packets bundled (${pct} %)`}</Text>
      </View>
      <Row icon="package-variant-closed" label="Packed" value={`${fmt(b.packed_pcs)} pkts`} />
      <Row icon="check-circle-outline" label="Bundled" value={`${fmt(b.bundled_pcs)} pkts`} />
      <Row icon="tray-arrow-down" label="Left to bundle" value={`${fmt(b.left_pcs)} pkts`} color={b.left_pcs > 0 ? COLORS.warn : COLORS.ok} />
    </Pressable>
  );
}

/* ------------------------------ top of an opened batch ------------------------------ */
function BatchHeader({ b, onBack }) {
  const st = STATUS[b.status] || STATUS.READY;
  const accent = accentOf(b.status);
  const tint = accent === COLORS.border ? COLORS.primary : accent;
  const cards = [
    ['package-variant-closed', 'Packed', `${fmt(b.packed_pcs)} pkts`, COLORS.text],
    ['check-circle-outline', 'Bundled', `${fmt(b.bundled_pcs)} pkts`, COLORS.ok],
    ['tray-arrow-down', 'Remaining to bundle', `${fmt(b.left_pcs)} pkts`, b.left_pcs > 0 ? COLORS.warn : COLORS.ok],
  ];
  return (
    <View>
      <View style={[s.bh, { borderLeftColor: tint }]}>
        <Pressable onPress={onBack} hitSlop={8} accessibilityRole="button" accessibilityLabel="Back to all batches"
          style={({ hovered }) => [s.bhBack, hovered && { backgroundColor: COLORS.primarySoft }]}>
          <MCI name="arrow-left" size={20} color={COLORS.primary} />
        </Pressable>
        <View style={{ flex: 1, minWidth: 0, marginLeft: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' }}>
            <Text style={s.bhNo} numberOfLines={1}>{b.batch_no}</Text>
            <Chip st={st} />
          </View>
          <Text style={s.sub} numberOfLines={1}>{b.bat_no && b.bat_no !== b.batch_no ? `${b.product_name} · ${b.bat_no}` : b.product_name}</Text>
          <View style={{ marginTop: 8 }}><ProgressBar pct={pctOf(b)} color={tint} /></View>
          <Text style={s.pbText}>{`${fmt(b.bundled_pcs)} of ${fmt(b.packed_pcs)} packets bundled (${pctOf(b)} %)`}</Text>
        </View>
      </View>

      <View style={s.kpis}>
        {cards.map(([icon, label, value, color]) => (
          <View key={label} style={s.kpi}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <MCI name={icon} size={16} color={color} />
              <Text style={s.kpiLabel}>{label}</Text>
            </View>
            <Text style={[s.kpiValue, { color }]}>{value}</Text>
          </View>
        ))}
      </View>

      <View style={s.kpis}>
        {(b.lots || []).map((l) => (
          <View key={l.packing_rate_id} style={[s.kpi, { flexBasis: 240 }]}>
            <Text style={s.lotTitle}>{l.label}</Text>
            <Text style={s.sub}>{l.pcs_per_bundle ? `${fmt(l.pcs_per_bundle)} packets per bag` : 'Bag size not set'}</Text>
            <View style={{ marginVertical: 8 }}><ProgressBar pct={pctOf(l)} color={tint} /></View>
            <Row icon="package-variant-closed" label="Packed" value={`${fmt(l.packed_pcs)} pkts`} />
            <Row icon="check-circle-outline" label="Bundled" value={`${fmt(l.bundled_pcs)} pkts`} color={COLORS.ok} />
            <Row icon="tray-arrow-down" label="Remaining" value={`${fmt(l.left_pcs)} pkts`} color={l.left_pcs > 0 ? COLORS.warn : COLORS.ok} />
          </View>
        ))}
      </View>
    </View>
  );
}
// typed weight vs the number read from the bag photo, one line per bag
// manually entered weight vs the number read from the bag photo, one line per bag
const WeightCompare = ({ it }) => {
  const split = (x) => String(x || '').split(',').map((p) => p.trim());
  const typed = split(it.bag_weights);
  const read = split(it.photo_reads);
  if (!it.bag_weights) return <Text style={{ color: COLORS.grey }}>-</Text>;
  return (
    <View>
      {typed.map((t, i) => {
        const p = read[i] || '';
        const hasT = t !== '' && t !== '-';
        let text; let color = COLORS.grey;
        if (!hasT) text = 'No weight entered';
        else if (!p) text = `Entered ${t} kg · No photo reading`;
        else {
          const same = Math.abs(Number(t) - Number(p)) < 0.0005;
          color = same ? COLORS.ok : COLORS.danger;
          text = `Entered ${t} kg · Photo ${p} kg · ${same ? 'Matched ✔' : 'Mismatch ✖'}`;
        }
        return (
          <Text key={i} style={{ fontSize: 12.5, fontWeight: '700', color, marginVertical: 1 }}>
            {typed.length > 1 ? `Bag ${i + 1}: ` : ''}{text}
          </Text>
        );
      })}
    </View>
  );
};
/* ------------------------------ bundling entries (one batch, or all = History) ------------------------------ */
function EntriesTable({ batchId, search, onOpen, emptyMessage }) {
  const list = usePagedList('/bundling', { search: search || undefined, batch_id: batchId || undefined });
  const columns = [
    ...(batchId ? [] : [{ key: 'batch_no', title: 'Batch', flex: 1.5, render: (it) => <CellMain title={it.batch_no} sub={`${it.product_name}`} icon="package-variant" color={COLORS.accentDeep} /> }]),
    { key: 'packing_size_label', title: 'Pack', flex: 1.1, render: (it) => <CellSub text={it.packing_size_label} sub={it.sku_code} /> },
    { key: 'bundle_date', title: 'Date', flex: 1, render: (it) => <CellSub text={dmy(it.bundle_date)} sub={it.operator_name} /> },
    { key: 'bundle_count', title: 'Bundles', flex: 0.8, align: 'right', sort: (it) => Number(it.bundle_count) || 0, render: (it) => <Text style={s.num}>{fmt(it.bundle_count)}</Text> },
    { key: 'total_pcs', title: 'Packets', flex: 0.9, align: 'right', sort: (it) => Number(it.total_pcs) || 0, render: (it) => <Text style={[s.num, { color: COLORS.ok }]}>{fmt(it.total_pcs)}</Text> },
    { key: 'photo_reads', title: 'Status', flex: 2.4, render: (it) => <WeightCompare it={it} /> },
        { key: 'photo_matched', title: 'Photo check', flex: 1.3, optional: true, render: (it) => <PhotoBadge it={it} /> },
  ];
  return (
    <DataTable columns={columns} data={list.items} noun="bundling entry" nounPlural="bundling entries" total={list.total}
      loading={list.loading} error={list.error} onRetry={list.reload}
      refreshing={list.refreshing} onRefresh={list.refresh} onEndReached={list.loadMore} loadingMore={list.loadingMore} hasMore={list.hasMore}
      onRowPress={(it) => onOpen(it)}
      emptyIcon="package-variant" emptyTitle="No bundling entries" emptyMessage={emptyMessage}
      card={(it) => ({
        icon: 'package-variant', color: COLORS.accentDeep, title: batchId ? `${it.packing_size_label} · ${it.sku_code}` : it.batch_no,
        subtitle: batchId ? dmy(it.bundle_date) : `${it.product_name} · ${it.packing_size_label}`,
        right: `${fmt(it.total_pcs)} packets`, rightSub: `${fmt(it.bundle_count)} bundle${Number(it.bundle_count) === 1 ? '' : 's'}`,
        meta: [
          { icon: 'scale', text: `Set bag ${fmt(it.expected_weight_kg)} kg${it.bag_weights ? `  ·  each bag: ${it.bag_weights}` : ''}` },
          ...(it.bag_weights ? [{ icon: 'camera-outline', text: `Entered ${it.bag_weights}  ·  Photo ${String(it.photo_reads || '').replace(/[,\s]/g, '') ? it.photo_reads : 'not read'}` }] : []),
          ...(batchId ? [] : [{ icon: 'calendar-blank-outline', text: dmy(it.bundle_date) }]),
          { icon: photoOf(it).icon, text: photoOf(it).label, color: photoOf(it).color },
          { icon: 'account-outline', text: [it.operator_name, it.remarks].filter(Boolean).join('  ·  ') },
        ],
                badges: [],
      })} />
  );
}

/* ------------------------------ the board ------------------------------ */
export default function BundlingListScreen() {
  const { can } = useAuth();
  const { toast } = useUi();
  const canAct = can('bundling', 'create');
  const grid = useCardCols({ min: 320, phoneMin: 280 });
    const [tab, setTab] = useState('dashboard');
  const [status, setStatus] = useState('ALL');
  const [search, setSearch] = useState('');
  const dSearch = useDebounce(search, 400);
  const [batches, setBatches] = useState(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [selBatch, setSelBatch] = useState(null);   // batch opened (null = list of batches)
  const [form, setForm] = useState(false);
  const [sizes, setSizes] = useState(false);
  const [photos, setPhotos] = useState(null);       // entry whose bag photos are shown
  const [bump, setBump] = useState(0);              // re-loads the entry tables after a save

  const load = useCallback(async (quiet) => {
    try {
      const r = await api.get('/bundling/batches');
      setBatches(r.data.data.items || []); setError('');
    } catch (e) { if (!quiet) setError(errMsg(e)); }
  }, []);
  useEffect(() => { load(false); }, [load]);
  useFocusEffect(useCallback(() => { load(true); }, [load]));
  useEffect(() => { const t = setInterval(() => load(true), 20000); return () => clearInterval(t); }, [load]);   // other users' entries

  const q = dSearch.trim().toLowerCase();
  const searched = useMemo(() => (batches || []).filter((b) => !q || `${b.batch_no} ${b.bat_no || ''} ${b.product_name}`.toLowerCase().includes(q)), [batches, q]);
  const batchList = useMemo(() => searched.filter((b) => status === 'ALL' || b.status === status), [searched, status]);
  const countOf = (k) => searched.filter((b) => k === 'ALL' || b.status === k).length;
  const detail = selBatch && batches ? batches.find((b) => b.batch_id === selBatch) || null : null;
  useEffect(() => { if (selBatch && batches && !batches.some((b) => b.batch_id === selBatch)) setSelBatch(null); });   // batch left the board: back to the list

  const chips = [{ value: 'ALL', label: `All${batches ? ` (${countOf('ALL')})` : ''}` }].concat(
    CHIPS.map((k) => ({ value: k, label: `${STATUS[k].label}${batches ? ` (${countOf(k)})` : ''}` })));

  const saved = () => {
    setForm(false); setBump((n) => n + 1); load(true);
    toast('Bundling saved');
  };
  const openBatch = (b) => { setSelBatch(b.batch_id); setStatus('ALL'); };
  const desc = tab === 'history' ? 'Packed, bundled and not yet bundled packets, per batch and pack size'
    : tab === 'dashboard' ? 'Packed, bundled and remaining packets at a glance'
    : detail ? 'Bundling entries of this batch'
      : `${batchList.length} ${batchList.length === 1 ? 'batch' : 'batches'} · bundle the packed packets into bags`;

  return (
    <View style={s.wrap}>
      <PageToolbar icon="package-variant" title="Bundling" desc={desc}
  search={search} onSearch={setSearch} placeholder="Search batch / product / pack"
  addLabel="New Bundling" onAdd={canAct ? () => setForm(true) : null}
  actions={(
    <Pressable onPress={() => setSizes(true)} accessibilityRole="button" accessibilityLabel="Bundle sizes"
      style={({ hovered }) => [s.sizesBtn, hovered && { borderColor: COLORS.primary }]}>
      <MCI name="format-list-numbered" size={18} color={COLORS.text} />
      <Text style={s.sizesText}>Bundle sizes</Text>
    </Pressable>
  )}>
        <View style={s.tabs}>
          {[{ value: 'dashboard', label: 'Dashboard', icon: 'view-dashboard-outline' }, { value: 'queue', label: 'Batches', icon: 'package-variant' }, { value: 'history', label: 'History', icon: 'history' }].map((x) => {
            const on = tab === x.value;
            return (
              <Pressable key={x.value} onPress={() => { setTab(x.value); if (x.value === 'queue') setSelBatch(null); }} accessibilityRole="tab" accessibilityState={{ selected: on }}
                style={({ hovered }) => [s.tab, on && s.tabOn, hovered && !on && { backgroundColor: COLORS.surface2 }]}>
                <MCI name={x.icon} size={16} color={on ? COLORS.primary : COLORS.grey} />
                <Text style={[s.tabText, on && { color: COLORS.primary }]}>{x.label}</Text>
              </Pressable>
            );
          })}
      
        </View>
        {tab === 'queue' && detail && <BatchHeader b={detail} onBack={() => { setSelBatch(null); setStatus('ALL'); }} />}
        {tab === 'queue' && !detail && <FilterChips options={chips} value={status} onChange={setStatus} />}
      </PageToolbar>

      {tab === 'history' && batches ? <Container fill><BundlingHistory batches={searched} /></Container>
        : tab === 'dashboard' && batches ? <BundlingDashboard batches={searched} onOpen={(b) => { setTab('queue'); openBatch(b); }} />        : !batches && !error ? <LoadingView />
          : error && !batches ? <EmptyView error={error} onRetry={() => load(false)} />
            : detail ? (
              <EntriesTable key={`e${detail.batch_id}-${bump}`} batchId={detail.batch_id} onOpen={setPhotos}
                emptyMessage="No bundling entries for this batch yet. Use &quot;New Bundling&quot; to add one." />
            ) : (
              <Container fill>
                <CardList {...grid} key={`batches-${status}-${grid.cols}`} data={batchList} keyExtractor={(b) => `b${b.batch_id}`}
                  refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(true); setRefreshing(false); }} colors={[COLORS.primary]} />}
                  ListEmptyComponent={<EmptyView icon="package-variant" title="No batches" message={`No batches ${status === 'ALL' ? 'to bundle' : 'with this status'}. Batches appear here after Packing.`} />}
                  renderItem={(b) => <BatchCard b={b} onOpen={() => openBatch(b)} />} />
              </Container>
            )}

      <BundlingFormModal visible={form} onDismiss={() => setForm(false)} onSaved={saved} />
      <BundleSizesModal visible={sizes} onDismiss={() => setSizes(false)} canEdit={canAct} />
      <BagPhotosModal visible={!!photos} entry={photos} onDismiss={() => setPhotos(null)} />
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: COLORS.bg },
  tabs: { flexDirection: 'row', alignItems: 'center', marginTop: 14, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  tab: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, height: 40, marginBottom: -1, borderBottomWidth: 2, borderBottomColor: 'transparent', borderTopLeftRadius: 8, borderTopRightRadius: 8 },
  tabOn: { borderBottomColor: COLORS.primary },
  tabText: { marginLeft: 7, fontSize: 14, fontWeight: '700', color: COLORS.grey },
sizesBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', height: 42, paddingHorizontal: 16, marginLeft: 10, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface },
sizesText: { marginLeft: 6, fontSize: 14, fontWeight: '700', color: COLORS.text },
  head: { flexDirection: 'row', alignItems: 'center' },
  bcard: { backgroundColor: COLORS.surface, borderRadius: 16, borderWidth: 1, borderColor: COLORS.border, borderTopWidth: 3, padding: 16, marginBottom: 4, ...SHADOW.sm },
  bcardHover: { backgroundColor: COLORS.surface2 },
  bIcon: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  bNo: { fontFamily: FONT.display, fontSize: 18, fontWeight: '800', color: COLORS.text, letterSpacing: -0.2 },
  sub: { fontSize: 12.5, fontWeight: '500', color: COLORS.grey, marginTop: 2 },
  chip: { flexDirection: 'row', alignItems: 'center', borderRadius: 7, paddingHorizontal: 8, paddingVertical: 3, marginLeft: 8 },
  chipText: { fontSize: 11, fontWeight: '700', letterSpacing: 0.2, marginLeft: 4 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 10, marginBottom: 2 },
  tag: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.surface2, borderWidth: 1, borderColor: COLORS.line, borderRadius: 7, paddingHorizontal: 8, paddingVertical: 3, marginRight: 6, marginBottom: 4 },
  tagText: { fontSize: 11.5, fontWeight: '600', color: COLORS.grey, marginLeft: 4 },
  pbTrack: { height: 6, borderRadius: 3, backgroundColor: COLORS.greyBg, overflow: 'hidden' },
  pbFill: { height: 6, borderRadius: 3 },
  pbText: { fontSize: 12, fontWeight: '500', color: COLORS.grey, marginTop: 5 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 4 },
  rowLabel: { marginLeft: 7, fontSize: 12.5, fontWeight: '500', color: COLORS.grey, width: 120 },
  rowValue: { flex: 1, fontSize: 13.5, fontWeight: '700', color: COLORS.textSoft, textAlign: 'right', fontVariant: ['tabular-nums'] },
  bh: { flexDirection: 'row', alignItems: 'flex-start', backgroundColor: COLORS.surface, borderRadius: 14, borderWidth: 1, borderColor: COLORS.border, borderLeftWidth: 4, padding: 14, marginTop: 12, marginBottom: 4 },
  bhBack: { width: 38, height: 38, borderRadius: 10, backgroundColor: COLORS.surface, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: COLORS.border },
  bhNo: { fontFamily: FONT.display, fontSize: 20, fontWeight: '800', color: COLORS.text, marginRight: 4 },
   kpis: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -5, marginTop: 6 },
  kpi: { flexGrow: 1, flexBasis: 170, margin: 5, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface },
  kpiLabel: { marginLeft: 7, fontSize: 12, fontWeight: '600', color: COLORS.grey },
  kpiValue: { marginTop: 6, fontSize: 20, fontWeight: '800', fontVariant: ['tabular-nums'] },
  lotTitle: { fontSize: 14.5, fontWeight: '800', color: COLORS.text },
 
  num: { fontSize: 13.5, fontWeight: '600', color: COLORS.text, fontVariant: ['tabular-nums'], textAlign: 'right' },
});