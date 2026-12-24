import React, { useCallback, useRef, useState } from 'react';
import { View, FlatList, ScrollView, RefreshControl, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { useFocusEffect } from '@react-navigation/native';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import usePagedList from '../../hooks/usePagedList';
import useDebounce from '../../hooks/useDebounce';
import useLayout from '../../hooks/useLayout';
import PageToolbar from '../../components/PageToolbar';
import StatusFilter from '../../components/purchase/StatusFilter';
import PressableScale from '../../components/PressableScale';
import RightDrawer from '../../components/RightDrawer';
import LoadingView from '../../components/LoadingView';
import EmptyView from '../../components/EmptyView';
import { COLORS, FONT, SHADOW, money } from '../../theme';

// Order tracking: every sales order - where it is now, what is done, what is pending.
// Card = compact tracker. Tap a card = side panel with the full timeline, products, batches, invoices and dispatches.
// Data: GET /sales/order-tracking (steps: Accepted > Raw materials > Batching ... Packing > Invoice > Dispatch > Delivered > Payment)

const GROUPS = [
  { value: '', label: 'All' }, { value: 'IN_PROGRESS', label: 'Running' }, { value: 'ACCEPT', label: 'To accept' }, { value: 'PRODUCTION', label: 'In production' },
  { value: 'INVOICE', label: 'To invoice' }, { value: 'DISPATCH', label: 'To dispatch' }, { value: 'PAYMENT', label: 'Payment due' },
  { value: 'COMPLETED', label: 'Completed' }, { value: 'REJECTED,CANCELLED', label: 'Rejected / cancelled' },
];
const TEAL = '#0E7490';
const TEAL_BG = '#E0F2F7';
const STEP = {
  DONE: { color: COLORS.ok, bg: COLORS.okBg, label: 'Done' },
  CURRENT: { color: TEAL, bg: TEAL_BG, label: 'In progress' },
  PARTIAL: { color: COLORS.warn, bg: COLORS.warnBg, label: 'Partly done' },
  PENDING: { color: COLORS.greyLight, bg: COLORS.greyBg, label: 'Pending' },
  SKIPPED: { color: COLORS.greyLight, bg: COLORS.greyBg, label: 'Not needed' },
};
const PHASE = {
  ACCEPT: ['Waiting to accept', COLORS.warn], PRODUCTION: ['In production', TEAL], INVOICE: ['To invoice', COLORS.info], DISPATCH: ['To dispatch', COLORS.info],
  PAYMENT: ['Payment due', COLORS.warn], COMPLETED: ['Completed', COLORS.ok], REJECTED: ['Rejected', COLORS.danger], CANCELLED: ['Cancelled', COLORS.grey],
};
const STAGE_LABEL = { BATCHING: 'Batching', FILTERING: 'Filtering', ROASTING: 'Roasting', GRINDING: 'Grinding', BLENDING: 'Blending', LAB_TESTING: 'Lab testing', PACKING: 'Packing', COMPLETED: 'Completed' };
const kg = (n) => `${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 3 })} kg`;
const initial = (t = '') => t.trim().charAt(0).toUpperCase();

function Pill({ text, color, bg }) {
  return <View style={[s.pill, { backgroundColor: bg || `${color}14` }]}><Text style={[s.pillText, { color }]}>{text}</Text></View>;
}

// round node of one step: green tick = done, ringed dot = happening now, half = partly done, hollow = pending
function Node({ st, size = 24 }) {
  const c = STEP[st.status] || STEP.PENDING;
  const hold = st.on_hold;
  const color = hold ? COLORS.warn : c.color;
  const box = { width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center' };
  if (st.status === 'DONE') return <View style={[box, { backgroundColor: color }]}><MCI name="check" size={size * 0.64} color="#fff" /></View>;
  if (st.status === 'CURRENT') return <View style={[box, { backgroundColor: hold ? COLORS.warnBg : TEAL_BG, borderWidth: 2, borderColor: color }]}><MCI name={hold ? 'pause' : 'circle'} size={hold ? size * 0.6 : size * 0.38} color={color} /></View>;
  if (st.status === 'PARTIAL') return <View style={[box, { backgroundColor: COLORS.warnBg, borderWidth: 2, borderColor: color }]}><MCI name="circle-half-full" size={size * 0.6} color={color} /></View>;
  return <View style={[box, { backgroundColor: '#fff', borderWidth: 2, borderColor: COLORS.border }]} />;
}

// Horizontal tracker, steps spread evenly; the line left of a step is green once the step before it is done
function Tracker({ steps }) {
  const shown = steps.filter((x) => x.status !== 'SKIPPED');
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, paddingTop: 4 }}>
      {shown.map((st, i) => {
        const prev = shown[i - 1];
        const live = st.status === 'CURRENT' || st.status === 'PARTIAL';
        return (
          <View key={st.key} style={s.col}>
            <View style={s.nodeRow}>
              <View style={[s.half, i > 0 && { backgroundColor: prev && prev.status === 'DONE' ? COLORS.ok : COLORS.border }]} />
              <Node st={st} />
              <View style={[s.half, i < shown.length - 1 && { backgroundColor: st.status === 'DONE' ? COLORS.ok : COLORS.border }]} />
            </View>
            <Text style={[s.colLabel, st.status === 'PENDING' && { color: COLORS.greyLight }, live && { color: st.on_hold ? COLORS.warn : TEAL, fontWeight: '800' }]} numberOfLines={2}>{st.label}</Text>
          </View>
        );
      })}
    </ScrollView>
  );
}

function OrderCard({ o, onPress }) {
  const ph = PHASE[o.phase] || ['', COLORS.grey];
  const dead = o.phase === 'REJECTED' || o.phase === 'CANCELLED';
  const now = o.current_steps.map((c) => c.label).join(' + ');
  const note = o.current_steps.map((c) => c.note).filter(Boolean)[0];
  const active = o.steps.filter((x) => x.status !== 'SKIPPED');
  const done = active.filter((x) => x.status === 'DONE').length;
  return (
    <PressableScale to={0.995} onPress={onPress} containerStyle={{ flex: 1 }} style={[s.card, SHADOW.sm, dead && { opacity: 0.6 }]}>
      <View style={s.head}>
        <View style={s.avatar}><Text style={s.avatarText}>{initial(o.customer_name)}</Text></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.orderNo} numberOfLines={1}>{o.order_no}</Text>
          <Text style={s.cust} numberOfLines={1}>{o.customer_name}</Text>
        </View>
        <View style={{ alignItems: 'flex-end', gap: 4 }}>
          <Pill text={ph[0]} color={ph[1]} />
          {o.overdue && <Pill text="Overdue" color={COLORS.danger} />}
        </View>
      </View>

      <View style={s.metaRow}>
        <View style={s.meta}><MCI name="calendar-blank-outline" size={14} color={COLORS.grey} /><Text style={s.metaText}>{o.order_date}</Text></View>
        {!!o.delivery_date && <View style={s.meta}><MCI name="truck-fast-outline" size={14} color={COLORS.grey} /><Text style={s.metaText}>by {o.delivery_date}</Text></View>}
        <Text style={[s.metaText, { marginLeft: 'auto', fontWeight: '800', color: COLORS.text }]}>{money(o.total_amount)}</Text>
      </View>

      {!dead && (
        <>
          <View style={s.trackBox}><Tracker steps={o.steps} /></View>
          {o.phase === 'COMPLETED' ? (
            <View style={[s.nowBox, { backgroundColor: COLORS.okBg }]}>
              <MCI name="check-decagram" size={18} color={COLORS.ok} />
              <Text style={[s.nowText, { color: COLORS.ok }]}>All steps completed</Text>
            </View>
          ) : !!now && (
            <View style={s.nowBox}>
              <MCI name="progress-clock" size={18} color={TEAL} />
              <View style={{ flex: 1 }}>
                <Text style={s.nowLabel}>NOW</Text>
                <Text style={s.nowText} numberOfLines={2}>{now}{note ? ` · ${note}` : ''}</Text>
              </View>
            </View>
          )}
          <View style={s.foot}>
            <View style={s.barTrack}><View style={[s.barFill, { width: `${Math.max(o.progress_percent, 3)}%`, backgroundColor: o.phase === 'COMPLETED' ? COLORS.ok : COLORS.primary }]} /></View>
            <Text style={s.footText}><Text style={{ color: COLORS.ok, fontWeight: '800' }}>{done} done</Text>{`  ·  `}<Text style={{ color: COLORS.warn, fontWeight: '800' }}>{`${o.pending.length} pending`}</Text></Text>
          </View>
        </>
      )}
    </PressableScale>
  );
}

// ---------- side panel ----------
function Section({ title, children }) {
  return <View style={{ marginTop: 22 }}><Text style={s.secTitle}>{title}</Text>{children}</View>;
}

function Timeline({ steps }) {
  return (
    <View>
      {steps.map((st, i) => {
        const c = STEP[st.status] || STEP.PENDING;
        const last = i === steps.length - 1;
        const off = st.status === 'SKIPPED';
        return (
          <View key={st.key} style={s.tlRow}>
            <View style={{ alignItems: 'center', width: 30 }}>
              <Node st={st} size={22} />
              {!last && <View style={[s.tlLine, { backgroundColor: st.status === 'DONE' ? COLORS.ok : COLORS.border }]} />}
            </View>
            <View style={[s.tlBody, off && { opacity: 0.5 }]}>
              <View style={s.tlHead}>
                <Text style={s.tlTitle}>{st.label}</Text>
                <Pill text={st.on_hold ? 'On hold' : c.label} color={st.on_hold ? COLORS.warn : c.color} bg={st.on_hold ? COLORS.warnBg : c.bg} />
              </View>
              {!!st.note && <Text style={s.tlNote}>{st.note}</Text>}
              {!!(st.short && st.short.length) && <Text style={[s.tlNote, { color: COLORS.danger }]}>{`Short: ${st.short.join(', ')}`}</Text>}
            </View>
          </View>
        );
      })}
    </View>
  );
}

function Detail({ o, onOpenOrder }) {
  const ph = PHASE[o.phase] || ['', COLORS.grey];
  return (
    <View>
      <View style={s.sumBox}>
        <View style={{ flex: 1 }}>
          <Text style={s.sumCust}>{o.customer_name}</Text>
          <Text style={s.metaText}>{`Ordered ${o.order_date}${o.delivery_date ? ` · wanted by ${o.delivery_date}` : ''}`}</Text>
          <Text style={[s.metaText, { marginTop: 2 }]}>{`${money(o.total_amount)} · ${o.progress_percent}% complete`}</Text>
        </View>
        <Pill text={ph[0]} color={ph[1]} />
      </View>

      <Section title="Step by step"><Timeline steps={o.steps} /></Section>

      <Section title="Products">
        {o.lines.map((l) => (
          <View key={l.id} style={s.lineCard}>
            <Text style={s.lineName}>{`${l.product_name} ${l.pack || ''}${l.is_free ? ' (Free)' : ''}`}</Text>
            <View style={s.lineNums}>
              {[['Ordered', l.ordered], ['Invoiced', l.invoiced], ['Sent', l.dispatched], ['Delivered', l.delivered]].map(([k, val]) => (
                <View key={k} style={s.lineNum}>
                  <Text style={s.lineNumVal}>{val}</Text>
                  <Text style={s.lineNumKey}>{k}</Text>
                </View>
              ))}
            </View>
          </View>
        ))}
      </Section>

      {o.production_requests.length > 0 && (
        <Section title="Production">
          {o.production_requests.map((r) => (
            <View key={r.id} style={s.lineCard}>
              <Text style={s.lineName}>{`${r.request_no} · ${r.product_name}`}</Text>
              <Text style={s.metaText}>{`Planned ${kg(r.planned_kg)} · batched ${kg(r.batched_kg)} · packed ${kg(r.packed_kg)}`}</Text>
              {r.to_batch_kg > 0 && <Text style={[s.metaText, { color: COLORS.warn, fontWeight: '700' }]}>{`${kg(r.to_batch_kg)} still to batch`}</Text>}
              {r.batches.map((b) => {
                const finished = b.status === 'COMPLETED';
                const col = finished ? COLORS.ok : b.on_hold ? COLORS.warn : TEAL;
                return (
                  <View key={b.batch_id} style={s.batchRow}>
                    <MCI name={finished ? 'check-circle' : b.on_hold ? 'pause-circle' : 'progress-clock'} size={18} color={col} />
                    <Text style={s.batchNo}>{b.batch_no}</Text>
                    <Text style={[s.batchStage, { color: col }]}>{b.on_hold ? `On hold · ${STAGE_LABEL[b.stage] || b.stage}` : STAGE_LABEL[b.stage] || b.stage}</Text>
                    <Text style={s.metaText}>{kg(b.planned_kg)}</Text>
                  </View>
                );
              })}
            </View>
          ))}
        </Section>
      )}

      {(o.invoices.length > 0 || o.dispatches.length > 0) && (
        <Section title="Invoice & dispatch">
          {o.invoices.map((i) => (
            <View key={i.id} style={s.docRow}><MCI name="file-document-outline" size={18} color={COLORS.info} />
              <Text style={s.docMain}>{i.invoice_no}</Text><Text style={s.metaText}>{i.invoice_date}</Text><Text style={s.docAmt}>{money(i.total_amount)}</Text></View>
          ))}
          {o.dispatches.map((d) => (
            <View key={d.dispatch_no} style={s.docRow}><MCI name="truck-outline" size={18} color={COLORS.info} />
              <Text style={s.docMain}>{d.dispatch_no}</Text><Text style={s.metaText}>{`${d.date} · ${d.qty} pkt${d.vehicle_no ? ` · ${d.vehicle_no}` : ''}`}</Text>
              <Pill text={d.status === 'DELIVERED' ? 'Delivered' : 'On the way'} color={d.status === 'DELIVERED' ? COLORS.ok : COLORS.info} /></View>
          ))}
        </Section>
      )}

      <PressableScale to={0.98} onPress={() => onOpenOrder(o)} style={s.openBtn}>
        <MCI name="open-in-new" size={18} color="#fff" /><Text style={s.openText}>Open sales order</Text>
      </PressableScale>
    </View>
  );
}

export default function OrderTrackingScreen({ navigation }) {
  const { pad, listCols } = useLayout();
  const [search, setSearch] = useState('');
  const [phase, setPhase] = useState('');
  const [picked, setPicked] = useState(null);
  const dSearch = useDebounce(search, 400);
  const list = usePagedList('/sales/order-tracking', { search: dSearch || undefined, phase: phase || undefined });

  const first = useRef(true);
  useFocusEffect(useCallback(() => {
    if (first.current) { first.current = false; return; }
    list.silentReload();
  }, [list.silentReload])); // eslint-disable-line react-hooks/exhaustive-deps

  const cols = Math.min(listCols, 3);
  // keep the open panel in step with the refreshed list
  const open = picked ? (list.items.find((x) => x.id === picked.id) || picked) : null;

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <PageToolbar icon="map-marker-path" title="Order Tracking" desc="Every order: what stage it is in, what is done, what is pending"
        search={search} onSearch={setSearch} placeholder="Search order no / customer">
        <StatusFilter groups={GROUPS} summary={list.summary} exclude={['ALL', 'OVERDUE', 'IN_PROGRESS']} value={phase} onChange={setPhase} />
      </PageToolbar>

      {list.loading && !list.items.length ? <LoadingView /> : list.error && !list.items.length ? <EmptyView error={list.error} onRetry={list.reload} /> : (
        <FlatList
          data={list.items}
          key={`cols${cols}`}
          numColumns={cols}
          keyExtractor={(o) => String(o.id)}
          columnWrapperStyle={cols > 1 ? { gap: 14 } : undefined}
          contentContainerStyle={{ paddingHorizontal: pad, paddingTop: 14, paddingBottom: 60, gap: 14 }}
          renderItem={({ item }) => <OrderCard o={item} onPress={() => setPicked(item)} />}
          refreshControl={<RefreshControl refreshing={list.refreshing} onRefresh={list.refresh} colors={[COLORS.primary]} />}
          onEndReached={list.loadMore} onEndReachedThreshold={0.4}
          ListEmptyComponent={<EmptyView icon="map-marker-path" title="No orders here" message="Orders in this stage will show up here." />}
        />
      )}

      <RightDrawer visible={!!open} onClose={() => setPicked(null)} icon="map-marker-path" width={520}
        title={open ? open.order_no : ''} subtitle={open ? open.customer_name : ''}>
        {open && <Detail o={open} onOpenOrder={(o) => { setPicked(null); navigation.navigate('SalesOrderDetail', { id: o.id }); }} />}
      </RightDrawer>
    </View>
  );
}

const s = StyleSheet.create({
  card: { flex: 1, backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: COLORS.border, padding: 16 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.primarySoft },
  avatarText: { fontFamily: FONT.display, fontWeight: '800', fontSize: 17, color: COLORS.primary },
  orderNo: { fontFamily: FONT.display, fontSize: 16, fontWeight: '800', color: COLORS.text, letterSpacing: -0.2 },
  cust: { fontSize: 13, color: COLORS.grey, marginTop: 1 },
  pill: { alignSelf: 'flex-start', borderRadius: 7, paddingHorizontal: 8, paddingVertical: 3 },
  pillText: { fontSize: 11.5, fontWeight: '800' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 12 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  metaText: { fontSize: 12.5, color: COLORS.grey },
  trackBox: { backgroundColor: COLORS.surface2, borderRadius: 12, borderWidth: 1, borderColor: COLORS.line, paddingVertical: 12, paddingHorizontal: 6, marginTop: 14 },
  col: { flex: 1, minWidth: 66, alignItems: 'center' },
  nodeRow: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch' },
  half: { flex: 1, height: 3, backgroundColor: 'transparent' },
  colLabel: { fontSize: 11, fontWeight: '600', color: COLORS.textSoft, textAlign: 'center', marginTop: 6, paddingHorizontal: 2, minHeight: 28 },
  nowBox: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: TEAL_BG, borderRadius: 11, paddingHorizontal: 12, paddingVertical: 10, marginTop: 12 },
  nowLabel: { fontSize: 10, fontWeight: '800', letterSpacing: 1, color: TEAL },
  nowText: { fontSize: 13.5, fontWeight: '700', color: '#0B5566', marginTop: 1 },
  foot: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 14 },
  barTrack: { flex: 1, height: 6, borderRadius: 3, backgroundColor: COLORS.greyBg, overflow: 'hidden' },
  barFill: { height: 6, borderRadius: 3 },
  footText: { fontSize: 12.5, color: COLORS.grey },

  secTitle: { fontSize: 11, fontWeight: '800', letterSpacing: 0.9, textTransform: 'uppercase', color: COLORS.grey, marginBottom: 10 },
  sumBox: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, backgroundColor: COLORS.surface2, borderRadius: 12, borderWidth: 1, borderColor: COLORS.line, padding: 14 },
  sumCust: { fontFamily: FONT.display, fontSize: 16, fontWeight: '800', color: COLORS.text, marginBottom: 4 },
  tlRow: { flexDirection: 'row' },
  tlLine: { width: 3, flex: 1, minHeight: 18, borderRadius: 2, marginVertical: 2 },
  tlBody: { flex: 1, paddingBottom: 14, paddingLeft: 6 },
  tlHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 22 },
  tlTitle: { flex: 1, fontSize: 14.5, fontWeight: '700', color: COLORS.text },
  tlNote: { fontSize: 12.5, color: COLORS.grey, marginTop: 2 },
  lineCard: { backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: COLORS.border, padding: 12, marginBottom: 10 },
  lineName: { fontSize: 14, fontWeight: '800', color: COLORS.text, marginBottom: 4 },
  lineNums: { flexDirection: 'row', marginTop: 8, gap: 8 },
  lineNum: { flex: 1, backgroundColor: COLORS.surface2, borderRadius: 9, paddingVertical: 8, alignItems: 'center' },
  lineNumVal: { fontSize: 16, fontWeight: '800', color: COLORS.text, fontVariant: ['tabular-nums'] },
  lineNumKey: { fontSize: 10.5, fontWeight: '700', color: COLORS.grey, marginTop: 1 },
  batchRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10, paddingTop: 8, borderTopWidth: 1, borderTopColor: COLORS.line },
  batchNo: { fontSize: 13.5, fontWeight: '800', color: COLORS.text },
  batchStage: { flex: 1, fontSize: 13, fontWeight: '700' },
  docRow: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#fff', borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, padding: 11, marginBottom: 8 },
  docMain: { flex: 1, fontSize: 13.5, fontWeight: '800', color: COLORS.text },
  docAmt: { fontSize: 13.5, fontWeight: '800', color: COLORS.text },
  openBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: COLORS.primary, borderRadius: 12, paddingVertical: 13, marginTop: 26 },
  openText: { fontSize: 14.5, fontWeight: '800', color: '#fff' },
});