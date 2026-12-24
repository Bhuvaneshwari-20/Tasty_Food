import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, RefreshControl, StyleSheet, Pressable } from 'react-native';
import { Text, ActivityIndicator, Button } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import PackingFormModal from '../../components/PackingFormModal';
import PackingDetailModal from '../../components/PackingDetailModal';
import PageToolbar from '../../components/PageToolbar';
import FilterChips from '../../components/FilterChips';
import usePagedList from '../../hooks/usePagedList';
import useDebounce from '../../hooks/useDebounce';
import Container from '../../components/Container';
import Badge from '../../components/Badge';
import { CardList, useCardCols } from '../../components/InfoCard';
import DataTable, { CellMain, CellSub } from '../../components/ui/DataTable';
import LoadingView from '../../components/LoadingView';
import EmptyView from '../../components/EmptyView';
import CompleteBatchModal from '../../components/CompleteBatchModal';
import RemainingMasalaModal from '../../components/RemainingMasalaModal';
import { COLORS, FONT, SHADOW, fmt } from '../../theme';

// Packing board: one card per batch (QC approved and ready to pack / being packed / packed in the last 2 days) + status chips + History tab.
//   open a batch      -> its packing entries + "New packing entry" (form opens with that batch fixed) + "Complete batch"
//   Complete batch    -> allowed once less than one packet of powder is left; that powder is recorded as loose masala (kg) to give to others
// Only Lab Test PASS + QC approved powder can be packed; powder blended but not QC approved is shown on the card and counted as wastage.
// One packing entry = one pack size from one batch. Accepted packets go into finished goods stock.
// Empty cover wastage (covers wasted in a roll run) is entered on every packing entry. Weights of the bags are checked in Bundling.
const STATUS = {
  PENDING: { label: 'Ready to pack', color: COLORS.grey, bg: COLORS.greyBg, icon: 'timer-sand-empty' },
  IN_PROGRESS: { label: 'Packing', color: COLORS.primary, bg: COLORS.primarySoft, icon: 'package-variant' },
  WAITING: { label: 'On hold', color: COLORS.warn, bg: COLORS.warnBg, icon: 'pause-circle-outline' },
  COMPLETED: { label: 'Packed', color: COLORS.ok, bg: COLORS.okBg, icon: 'check-circle-outline' },
};
const CHIPS = ['PENDING', 'IN_PROGRESS', 'WAITING', 'COMPLETED'];
// a batch that never had a packet: everything was kept as remaining masala
const LOOSE_ONLY = { label: 'Kept loose', color: COLORS.info, bg: COLORS.infoBg, icon: 'scale' };
const statusOf = (g) => (g.status === 'COMPLETED' && !g.runs ? LOOSE_ONLY : STATUS[g.status] || STATUS.PENDING);
const accentOf = (k) => (k === 'COMPLETED' ? COLORS.ok : k === 'IN_PROGRESS' ? COLORS.primary : k === 'WAITING' ? COLORS.warn : COLORS.border);
const pctOf = (g) => (g.output_kg > 0 ? Math.round((g.packed_kg / g.output_kg) * 100) : 0);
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

// small action button used on the cards / header (keeps its own press, so the card underneath does not open)
function CardBtn({ icon, label, color, onPress, disabled, solid, compact }) {
  return (
    // no accessibilityRole: on the board it sits inside the card button, and a <button> may not contain another <button>
    <Pressable onPress={disabled ? undefined : onPress} disabled={disabled} accessibilityLabel={label} accessibilityState={{ disabled: !!disabled }}
      style={({ hovered }) => [s.cbtn, solid ? { backgroundColor: color, borderColor: color } : { borderColor: COLORS.border, backgroundColor: COLORS.surface },
        hovered && !disabled && (solid ? { opacity: 0.92 } : { borderColor: color }), disabled && { opacity: 0.45 }, compact && s.cbtnCompact]}>
      <MCI name={icon} size={16} color={solid ? COLORS.surface : color} />
      <Text style={[s.cbtnText, { color: solid ? COLORS.surface : color }]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

/* ------------------------------ one batch on the board ------------------------------ */
function BatchCard({ g, canAdd, canClose, canKeep, onOpen, onAdd, onClose, onKeep }) {
  const st = statusOf(g);
  const accent = accentOf(g.status);
  const tint = accent === COLORS.border ? COLORS.primary : accent;
  const loose = g.status === 'COMPLETED' && g.loose_kg > 0.001;
  return (
    <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={`Open batch ${g.batch_no}`}
      style={({ hovered }) => [s.bcard, { borderTopColor: accent }, hovered && s.bcardHover]}>
      <View style={s.head}>
        <View style={[s.bIcon, { backgroundColor: `${tint}14` }]}><MCI name="package-variant-closed" size={24} color={tint} /></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.bNo} numberOfLines={1}>{g.batch_no}</Text>
          <Text style={s.sub} numberOfLines={1}>{g.bat_no && g.bat_no !== g.batch_no ? `${g.product_name} · ${g.bat_no}` : g.product_name}</Text>
        </View>
        <Chip st={st} />
      </View>
      <View style={s.tags}>
        <View style={s.tag}><MCI name="layers-outline" size={12} color={COLORS.grey} /><Text style={s.tagText}>{g.runs} entr{g.runs === 1 ? 'y' : 'ies'}</Text></View>
        {!!g.sizes && <View style={s.tag}><MCI name="weight-gram" size={12} color={COLORS.grey} /><Text style={s.tagText}>{g.sizes}</Text></View>}
        {!!g.last_date && <View style={s.tag}><MCI name="calendar-blank-outline" size={12} color={COLORS.grey} /><Text style={s.tagText}>{dmy(g.last_date)}</Text></View>}
      </View>
      <View style={{ marginTop: 10 }}>
        <ProgressBar pct={pctOf(g)} color={tint} />
        <Text style={s.pbText}>{g.status === 'WAITING' ? g.reason : `${fmt(g.packed_kg)} of ${fmt(g.output_kg)} kg packed (${pctOf(g)} %)`}</Text>
      </View>
      <Row icon="weight-kilogram" label="Blended" value={`${fmt(g.output_kg)} kg`} />
      {g.status !== 'COMPLETED' && g.aside_kg > 0 && <Row icon="scale" label="Remaining masala" value={`${fmt(g.aside_kg)} kg`} color={COLORS.info} />}
      {g.unapproved_kg > 0.001 && <Row icon="shield-alert-outline" label="Not QC approved" value={`${fmt(g.unapproved_kg)} kg`} color={COLORS.warn} />}
      {g.status === 'COMPLETED'
        ? <Row icon="check-all" label={loose ? 'Remaining masala' : 'Packing'} value={loose ? `${fmt(g.loose_kg)} kg` : 'Done'} color={loose ? COLORS.info : COLORS.ok} />
        : <Row icon="package-down" label="Left to pack" value={`${fmt(g.left_kg)} kg`} color={COLORS.text} />}
{g.runs > 0 && <Row icon="package-variant" label="Packets packed" value={`${fmt(g.accepted_bags)}`} />}
      {g.runs > 0 && g.cover_wastage > 0 && <Row icon="close-box-outline" label="Empty covers" value={`${fmt(g.cover_wastage)} wasted`} color={COLORS.warn} />}
      {(canClose || canKeep) && (
        <View style={s.cardActions}>
          {canKeep && <CardBtn icon="scale" label="Remaining masala" color={COLORS.info} onPress={onKeep} />}
          {canClose && <CardBtn icon="check-circle-outline" label="Complete batch" color={COLORS.warn} onPress={onClose} disabled={!g.can_complete} />}
        </View>
      )}
      {canClose && !g.can_complete && <Text style={s.hint}>{`Complete batch is possible once less than ${fmt(g.min_pack_g)} g (one packet) is left.`}</Text>}
      {g.status !== 'COMPLETED' && !(g.min_pack_g > 0) && <Text style={[s.hint, { color: COLORS.warn }]}>No active pack size for this product. Add one in Product & MRP to pack it.</Text>}
    </Pressable>
  );
}

/* ------------------------------ top of an opened batch ------------------------------ */
const MiniStat = ({ label, value, color }) => (
  <View style={s.mstat}>
    <Text style={s.mstatLabel} numberOfLines={1}>{label}</Text>
    <Text style={[s.mstatValue, color && { color }]} numberOfLines={1}>{value}</Text>
  </View>
);
function BatchHeader({ g, onBack, canAdd, canClose, canKeep, onAdd, onClose, onKeep }) {
  const st = statusOf(g);
  const accent = accentOf(g.status);
  const tint = accent === COLORS.border ? COLORS.primary : accent;
  const pct = pctOf(g);
  return (
    <View style={s.bh}>
      <View style={[s.accent, { backgroundColor: tint }]} />
      <Pressable onPress={onBack} hitSlop={8} accessibilityRole="button" accessibilityLabel="Back to all batches"
        style={({ hovered }) => [s.bhBack, hovered && { backgroundColor: COLORS.primarySoft }]}>
        <MCI name="arrow-left" size={20} color={COLORS.primary} />
      </Pressable>
      <View style={s.bhInfo}>
        <View style={s.bhTitle}>
          <Text style={s.bhNo} numberOfLines={1}>{g.batch_no}</Text>
          <Chip st={st} />
        </View>
        <Text style={s.sub} numberOfLines={1}>{g.bat_no && g.bat_no !== g.batch_no ? `${g.product_name} · ${g.bat_no}` : g.product_name}</Text>
        <View style={s.stats}>
          <MiniStat label="BLENDED" value={`${fmt(g.output_kg)} kg`} />
          <MiniStat label="PACKED" value={`${fmt(g.packed_kg)} kg`} color={g.packed_kg > 0 ? COLORS.ok : undefined} />
          <MiniStat label="LEFT TO PACK" value={`${fmt(g.left_kg)} kg`} />
          {g.unapproved_kg > 0.001 && <MiniStat label="NOT QC APPROVED" value={`${fmt(g.unapproved_kg)} kg`} color={COLORS.warn} />}
          {g.loose_kg > 0.001 && <MiniStat label="REMAINING MASALA" value={`${fmt(g.loose_kg)} kg`} color={COLORS.info} />}
        </View>
        <View style={s.pbWrap}>
          <ProgressBar pct={pct} color={tint} />
          <View style={s.pbMeta}>
            <Text style={s.pbText}>{fmt(g.packed_kg)} of {fmt(g.output_kg)} kg packed</Text>
            <Text style={[s.pbPct, { color: tint }]}>{pct}%</Text>
          </View>
        </View>
      </View>
      {(canClose || canKeep) && (
        <View style={s.bhActions}>
          {canKeep && <CardBtn compact icon="scale" label="Remaining masala" color={COLORS.info} onPress={onKeep} />}
          {canClose && <CardBtn compact icon="check-circle-outline" label={g.can_complete ? `Complete batch (${fmt(g.left_kg)} kg remaining masala)` : 'Complete batch'} color={COLORS.warn} onPress={onClose} disabled={!g.can_complete} />}
        </View>
      )}
    </View>
  );
}

/* ------------------------------ packing entries (one batch, or all = History) ------------------------------ */
function EntriesTable({ batchId, search, onOpen, emptyMessage }) {
  const list = usePagedList('/packing', { search: search || undefined, batch_id: batchId || undefined });
  const num = (v, color) => <Text style={[s.num, color && { color }]}>{fmt(v)}</Text>;
  const columns = [
    ...(batchId ? [] : [{ key: 'batch_no', title: 'Batch', flex: 1.5, render: (it) => <CellMain title={it.batch_no} sub={`${it.product_name}`} icon="package-variant-closed" color={COLORS.accentDeep} /> }]),
    { key: 'packing_size_label', title: 'Pack', flex: 1, render: (it) => <CellSub text={it.packing_size_label} sub={it.sku_code} /> },
    { key: 'packing_date', title: 'Date', flex: 1, render: (it) => <CellSub text={dmy(it.packing_date)} sub={it.use_by_date ? `Use by ${dmy(it.use_by_date)}` : ''} /> },
    { key: 'packing_code', title: 'Code', flex: 1, mono: true, render: (it) => it.packing_code || null },
    { key: 'machine_name', title: 'Machine / operator', flex: 1.3, optional: true, render: (it) => <CellSub text={it.machine_name} sub={it.operator_name} /> },
    { key: 'total_bag_count', title: 'Packets', flex: 0.8, align: 'right', sort: (it) => Number(it.total_bag_count) || 0, render: (it) => num(it.total_bag_count) },
    { key: 'cover_wastage_count', title: 'Empty covers', flex: 0.8, align: 'right', optional: true, sort: (it) => Number(it.cover_wastage_count) || 0, render: (it) => num(it.cover_wastage_count, Number(it.cover_wastage_count) ? COLORS.warn : undefined) },
    { key: 'total_packing_weight', title: 'Packed', flex: 0.9, align: 'right', mono: true, sort: (it) => Number(it.total_packing_weight) || 0, render: (it) => `${fmt(it.total_packing_weight)} kg` },
  ];
  return (
    <DataTable columns={columns} data={list.items} noun="packing entry" nounPlural="packing entries" total={list.total}
      loading={list.loading} error={list.error} onRetry={list.reload}
      refreshing={list.refreshing} onRefresh={list.refresh} onEndReached={list.loadMore} loadingMore={list.loadingMore} hasMore={list.hasMore}
      onRowPress={(it) => onOpen(it.id)}
      emptyIcon="package-variant-closed" emptyTitle="No packing entries" emptyMessage={emptyMessage}
      card={(it) => ({
        icon: 'package-variant-closed', color: COLORS.accentDeep, title: batchId ? `${it.packing_size_label} · ${it.sku_code}` : it.batch_no,
        subtitle: batchId ? dmy(it.packing_date) : `${it.product_name} · ${it.packing_size_label}`,
        right: `${fmt(it.total_packing_weight)} kg`, rightSub: `${fmt(it.total_bag_count)} packets`,
        meta: [
          { icon: 'check-circle-outline', text: `${fmt(it.accepted_bag_count)} accepted` },
          Number(it.cover_wastage_count) > 0 ? { icon: 'close-box-outline', text: `${fmt(it.cover_wastage_count)} empty covers wasted`, color: COLORS.warn } : null,
          ...(batchId ? [] : [{ icon: 'calendar-blank-outline', text: dmy(it.packing_date) }]),
          it.use_by_date ? { icon: 'barcode', text: `${it.bat_no}  ·  use by ${dmy(it.use_by_date)}` } : null,
          { icon: 'cog-outline', text: [it.machine_name, it.operator_name].filter(Boolean).join('  ·  ') },
        ],
        badges: it.status === 'CANCELLED' ? [<Badge key="c" tone="danger" text="Cancelled" />] : [],
      })} />
  );
}

/* ------------------------------ history cards (same look as Grinding / Blending) ------------------------------ */
const CANCELLED = { label: 'Cancelled', color: COLORS.danger, bg: COLORS.dangerBg, icon: 'close-circle-outline' };

function PackingHistoryList({ batchId, search, onOpen, emptyMessage }) {
  const grid = useCardCols({ min: 300, phoneMin: 280 });
  const list = usePagedList('/packing', { search: search || undefined, batch_id: batchId || undefined });
  if (list.loading) return <LoadingView />;
  if (list.error && !list.items.length) return <EmptyView error={list.error} onRetry={list.reload} />;
  return (
    <CardList {...grid} data={list.items} keyExtractor={(i) => String(i.id)}
      refreshControl={<RefreshControl refreshing={list.refreshing} onRefresh={list.refresh} colors={[COLORS.primary]} />}
      onEndReached={list.loadMore} onEndReachedThreshold={0.4}
      ListEmptyComponent={<EmptyView icon="history" title="No packing entries" message={emptyMessage} />}
      ListFooterComponent={list.loadingMore ? <ActivityIndicator style={{ margin: 16 }} color={COLORS.primary} /> : null}
      renderItem={(i) => {
        const cancelled = i.status === 'CANCELLED';
        const st = cancelled ? CANCELLED : STATUS.COMPLETED;
        
        return (
          <Pressable onPress={() => onOpen(i.id)} accessibilityRole="button" accessibilityLabel={`View details of ${i.batch_no}`}
            style={({ hovered }) => [s.hcard, { borderLeftColor: st.color }, hovered && s.bcardHover]}>
            <View style={s.head}>
              <View style={[s.hIcon, { backgroundColor: st.bg }]}><MCI name={st.icon} size={22} color={st.color} /></View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.hTitle} numberOfLines={1}>{i.product_name}</Text>
                <Text style={s.sub} numberOfLines={1}>{i.batch_no}  •  {i.packing_size_label}</Text>
              </View>
              <Chip st={st} />
            </View>

                      <View style={s.result}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.resultLabel} numberOfLines={1}>PACKETS PACKED</Text>
                <Text style={s.resultValue} numberOfLines={1}>{fmt(i.total_bag_count)} packets</Text>
              </View>
            </View>

            <View style={s.timeLine}>
              <MCI name="calendar-blank-outline" size={15} color={COLORS.grey} />
              <Text style={s.timeText}>{dmy(i.packing_date)}  ·  {fmt(i.total_packing_weight)} kg packed</Text>
              {Number(i.cover_wastage_count) > 0 && <View style={s.warnTag}><Text style={s.warnTagText}>{fmt(i.cover_wastage_count)} covers wasted</Text></View>}
            </View>
            {!!i.packing_code && <Text style={s.byLine} numberOfLines={1}>Code {i.packing_code}{i.use_by_date ? `  ·  use by ${dmy(i.use_by_date)}` : ''}</Text>}
            <Text style={s.byLine} numberOfLines={1}>{[i.machine_name, i.operator_name].filter(Boolean).join('  ·  ')}</Text>

            <View style={s.hViewLink}>
              <MCI name="file-document-outline" size={16} color={COLORS.primary} />
              <Text style={s.hViewText}>View full details</Text>
              <MCI name="chevron-right" size={18} color={COLORS.primary} />
            </View>
          </Pressable>
        );
      }} />
  );
}

/* ------------------------------ the board ------------------------------ */
export default function PackingListScreen() {
  const { can } = useAuth();
  const { toast } = useUi();
  const navigation = useNavigation();
  const canAct = can('packing', 'create');
  const grid = useCardCols({ min: 320, phoneMin: 280 });
  const [tab, setTab] = useState('queue');
  const [status, setStatus] = useState('ALL');
  const [search, setSearch] = useState('');
  const dSearch = useDebounce(search, 400);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [selBatch, setSelBatch] = useState(null);        // batch opened (null = list of batches)
  const [formBatch, setFormBatch] = useState(undefined); // undefined = form closed, null = open with no batch, number = open with that batch fixed
  const [detailId, setDetailId] = useState(null);        // packing entry shown in the details popup
  const [closeFor, setCloseFor] = useState(null);        // batch to complete (leftover = remaining masala)
  const [closing, setClosing] = useState(false);
  const [keepFor, setKeepFor] = useState(null);          // batch some powder is kept from (remaining masala)
  const [bump, setBump] = useState(0);                   // re-loads the entry tables after a save

  const load = useCallback(async (quiet) => {
    try {
      const r = await api.get('/packing/queue', { params: { search: dSearch || undefined } });
      setData(r.data.data); setError('');
    } catch (e) { if (!quiet) setError(errMsg(e)); }
  }, [dSearch]);
  useEffect(() => { setData(null); load(false); }, [load]);
  useFocusEffect(useCallback(() => { load(true); }, [load]));
  useEffect(() => { const t = setInterval(() => load(true), 20000); return () => clearInterval(t); }, [load]);   // other users' entries

  const batchList = useMemo(() => (data ? data.items.filter((g) => status === 'ALL' || g.status === status) : []), [data, status]);
  const detail = selBatch && data ? data.items.find((g) => g.batch_id === selBatch) || null : null;
  useEffect(() => { if (selBatch && data && !data.items.some((g) => g.batch_id === selBatch)) setSelBatch(null); });   // batch left the board: back to the list
  const chips = [{ value: 'ALL', label: `All${data ? ` (${data.counts.ALL})` : ''}` }].concat(
    CHIPS.map((k) => ({ value: k, label: `${STATUS[k].label}${data ? ` (${data.counts[k] || 0})` : ''}` })));

  // another packet still fits (can_complete = less than one packet left)
  const canAddTo = (g) => canAct && (g.status === 'PENDING' || g.status === 'IN_PROGRESS') && g.left_kg > 0.001 && !g.can_complete;
  const canCloseBatch = (g) => canAct && (g.status === 'IN_PROGRESS' || (g.status === 'PENDING' && g.aside_kg > 0)) && g.left_kg > 0.001;
  // keep powder as remaining masala, even before the first packet is packed
  // (also open on a completed batch that has such entries: a wrong one can be put back there)
  const canKeepFrom = (g) => canAct && (((g.status === 'PENDING' || g.status === 'IN_PROGRESS') && g.left_kg > 0.001) || (g.aside_entries || []).length > 0);

  const closeNow = async () => {
    setClosing(true);
    try {
      const r = await api.post(`/packing/batches/${closeFor.batch_id}/close`);
      setCloseFor(null); setBump((n) => n + 1); load(true);
      toast(`${r.data.data.batch_no} completed. ${fmt(r.data.data.loose_kg)} kg remaining masala recorded`);
    } catch (e) { setCloseFor(null); toast(errMsg(e)); }
    setClosing(false);
  };

  const kept = (d) => {
    setKeepFor(null); load(true);
    toast(`${fmt(d.quantity_kg)} kg kept as remaining masala${d.batch_closed ? `. ${d.batch_no} completed` : `. ${fmt(d.left_kg)} kg left to pack`}`);
  };

  const undone = (d) => {
    setKeepFor(null); load(true);
    toast(`${fmt(d.quantity_kg)} kg put back to pack${d.reopened ? `. ${d.batch_no} is open again` : ''}`);
  };

  // after a save the batch page opens, so the new entry is shown right away
  const saved = (closed) => {
    const bid = formBatch;
    setFormBatch(undefined); setBump((n) => n + 1); load(true);
    if (bid) { setSelBatch(bid); setStatus('ALL'); }
    toast(closed ? 'Packing saved. Batch completed. Finished goods stock updated' : 'Packing saved. Finished goods stock updated');
  };
  const openBatch = (g) => { setSelBatch(g.batch_id); setStatus('ALL'); };
  const desc = tab === 'history' ? 'Every packing entry, newest first'
    : detail ? 'Packing entries of this batch'
      : `${batchList.length} ${batchList.length === 1 ? 'batch' : 'batches'} · pack them after Blending, Lab Test and QC approval, then complete the batch`;

  return (
    <View style={s.wrap}>
      <PageToolbar icon="package-variant-closed" title="Packing" desc={desc}
        search={search} onSearch={setSearch} placeholder="Search batch / product / pack"
        addLabel="New Packing" onAdd={canAct ? () => setFormBatch(detail ? detail.batch_id : null) : null}
        actions={can('direct_packing', 'view') ? (
          <Button mode="outlined" icon="package-variant-closed-check" onPress={() => navigation.navigate('DirectPacking')}
            textColor={COLORS.text} style={{ marginLeft: 10, borderRadius: 10, borderColor: COLORS.border }}>Direct Packing</Button>
        ) : null}>
        <View style={s.tabs}>
          {[{ value: 'queue', label: 'Batches', icon: 'package-variant-closed' }, { value: 'history', label: 'History', icon: 'history' }].map((x) => {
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
        {tab === 'queue' && detail && (
          <BatchHeader g={detail} onBack={() => { setSelBatch(null); setStatus('ALL'); }}
            canAdd={canAddTo(detail)} canClose={canCloseBatch(detail)} canKeep={canKeepFrom(detail)} onKeep={() => setKeepFor(detail)}
            onAdd={() => setFormBatch(detail.batch_id)} onClose={() => setCloseFor(detail)} />
        )}
        {tab === 'queue' && !detail && <FilterChips options={chips} value={status} onChange={setStatus} />}
      </PageToolbar>

      {tab === 'history' ? (
        <Container fill>
          <PackingHistoryList key={`h${bump}`} search={dSearch} onOpen={setDetailId} emptyMessage="Packing entries appear here once a batch is packed." />
        </Container>
      )
        : !data && !error ? <LoadingView />
          : error && !data ? <EmptyView error={error} onRetry={() => load(false)} />
            : detail ? (
              <EntriesTable key={`e${detail.batch_id}-${bump}`} batchId={detail.batch_id} onOpen={setDetailId}
                emptyMessage={canAddTo(detail) ? 'No entries yet. Use "New packing entry" to pack this batch.' : 'No packing entries for this batch.'} />
            ) : (
              <Container fill>
                <CardList {...grid} key={`batches-${status}-${grid.cols}`} data={batchList} keyExtractor={(g) => `b${g.batch_id}`}
                  refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(true); setRefreshing(false); }} colors={[COLORS.primary]} />}
                  ListEmptyComponent={<EmptyView icon="package-variant-closed" title="No batches" message={`No batches ${status === 'ALL' ? 'to pack' : 'with this status'}. Batches appear here after Blending, Lab Test PASS and QC approval.`} />}
                  renderItem={(g) => (
                    <BatchCard g={g} canAdd={canAddTo(g)} canClose={canCloseBatch(g)} canKeep={canKeepFrom(g)} onKeep={() => setKeepFor(g)} onOpen={() => openBatch(g)}
                      onAdd={() => setFormBatch(g.batch_id)} onClose={() => setCloseFor(g)} />
                  )} />
              </Container>
            )}

      <PackingDetailModal visible={detailId !== null} id={detailId} onDismiss={() => setDetailId(null)} />
      <PackingFormModal visible={formBatch !== undefined} initialBatchId={formBatch || null} onDismiss={() => setFormBatch(undefined)} onSaved={saved} />
      <RemainingMasalaModal batch={keepFor} onDismiss={() => setKeepFor(null)} onSaved={kept} onUndone={undone} />
      <CompleteBatchModal batch={closeFor} busy={closing} onConfirm={closeNow} onCancel={() => setCloseFor(null)} />
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: COLORS.bg },
  tabs: { flexDirection: 'row', marginTop: 14, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  tab: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, height: 40, marginBottom: -1, borderBottomWidth: 2, borderBottomColor: 'transparent', borderTopLeftRadius: 8, borderTopRightRadius: 8 },
  tabOn: { borderBottomColor: COLORS.primary },
  tabText: { marginLeft: 7, fontSize: 14, fontWeight: '700', color: COLORS.grey },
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
  cardActions: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 10, marginHorizontal: -4 },
  cbtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', height: 38, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, margin: 4, flexGrow: 1 },
  cbtnText: { marginLeft: 6, fontSize: 13, fontWeight: '700' },
  hint: { fontSize: 11.5, fontWeight: '500', color: COLORS.grey, marginTop: 4 },
  accent: { position: 'absolute', top: 0, left: 0, right: 0, height: 4, borderTopLeftRadius: 15, borderTopRightRadius: 15 },
  bh: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', backgroundColor: COLORS.surface, borderRadius: 16, borderWidth: 1, borderColor: COLORS.border,
    paddingHorizontal: 16, paddingBottom: 16, paddingTop: 20, marginTop: 12, marginBottom: 4, ...SHADOW.sm },
  bhInfo: { flex: 1, minWidth: 220, marginLeft: 12 },
  bhTitle: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  bhActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginLeft: 12, marginTop: -4 },
  stats: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 10 },
  mstat: { backgroundColor: COLORS.surface2, borderRadius: 10, borderWidth: 1, borderColor: COLORS.line, paddingVertical: 8, paddingHorizontal: 11, marginRight: 8, marginBottom: 6, minWidth: 96 },
  mstatLabel: { fontSize: 10.5, fontWeight: '700', letterSpacing: 0.5, color: COLORS.grey },
  mstatValue: { fontSize: 14, fontWeight: '700', color: COLORS.text, marginTop: 3, fontVariant: ['tabular-nums'] },
  pbWrap: { marginTop: 8 },
  pbMeta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 },
  pbPct: { fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'] },
  cbtnCompact: { flexGrow: 0, minWidth: 150 },
  bhBack: { width: 38, height: 38, borderRadius: 10, backgroundColor: COLORS.surface, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: COLORS.border },
  bhNo: { fontFamily: FONT.display, fontSize: 20, fontWeight: '800', color: COLORS.text, marginRight: 4 },
  num: { fontSize: 13.5, fontWeight: '600', color: COLORS.text, fontVariant: ['tabular-nums'], textAlign: 'right' },
  // history cards
  hcard: { backgroundColor: COLORS.surface, borderRadius: 16, borderWidth: 1, borderColor: COLORS.border, borderLeftWidth: 5, padding: 16, marginBottom: 4, ...SHADOW.sm },
  hIcon: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  hTitle: { fontFamily: FONT.display, fontSize: 16.5, fontWeight: '800', color: COLORS.text, letterSpacing: -0.2 },
  result: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.surface2, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12, marginTop: 12 },
  resultLabel: { fontSize: 10.5, fontWeight: '700', letterSpacing: 0.5, color: COLORS.grey },
  resultValue: { fontSize: 17, fontWeight: '800', color: COLORS.text, marginTop: 2, fontVariant: ['tabular-nums'] },
  pill: { borderRadius: 8, paddingHorizontal: 9, paddingVertical: 5, marginLeft: 8 },
  pillText: { fontSize: 12.5, fontWeight: '800', fontVariant: ['tabular-nums'] },
  timeLine: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginTop: 10 },
  timeText: { marginLeft: 6, marginRight: 8, fontSize: 12.5, fontWeight: '600', color: COLORS.textSoft, fontVariant: ['tabular-nums'] },
  warnTag: { backgroundColor: COLORS.warnBg, borderRadius: 7, paddingHorizontal: 7, paddingVertical: 2 },
  warnTagText: { fontSize: 11.5, fontWeight: '700', color: COLORS.warn },
  byLine: { fontSize: 11.5, fontWeight: '500', color: COLORS.grey, marginTop: 6, marginLeft: 2 },
  hViewLink: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 10, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: COLORS.primary100 },
  hViewText: { color: COLORS.primary, fontWeight: '700', fontSize: 13, marginHorizontal: 6 },
});