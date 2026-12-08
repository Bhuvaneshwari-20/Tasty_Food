import React, { useCallback, useEffect, useState } from 'react';
import { View, ScrollView, StyleSheet, RefreshControl, Pressable } from 'react-native';
import { Text, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../../api';
import useLayout from '../../hooks/useLayout';
import PageToolbar from '../../components/PageToolbar';
import FilterChips from '../../components/FilterChips';
import DateField from '../../components/DateField';
import FormRow from '../../components/FormRow';
import EmptyView from '../../components/EmptyView';
import FadeIn from '../../components/FadeIn';
import LinesTable from '../../components/purchase/LinesTable';
import { useAuth } from '../../AuthContext';
import { COLORS, FONT, SHADOW, money, fmt } from '../../theme';

/* Factory dashboard - the whole factory on one page for any period:
 * stock, production by stage, process-wise weight loss, sales / profit, purchase, where every sales order is, expiry and recent activity.
 * (idea from the developers' main dashboard; numbers come from GET /dashboard/main, money from the same source as the Business Report) */
const PERIODS = [
  { value: 'daily', label: 'Today' }, { value: 'monthly', label: 'This month' },
  { value: 'yearly', label: 'This year' }, { value: 'custom', label: 'Custom' },
];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const niceDate = (d) => { if (!d) return '—'; const [y, m, dd] = String(d).slice(0, 10).split('-'); return `${Number(dd)} ${MONTHS[Number(m) - 1]} ${y}`; };
const kg = (n) => `${fmt(Math.round(Number(n || 0) * 10) / 10)} kg`;
const signed = (n) => (n < 0 ? `− ${money(Math.abs(n))}` : money(n));
const STAGE_COLOR = { BATCHING: COLORS.info, FILTERING: '#6D4FA3', ROASTING: COLORS.primary, GRINDING: COLORS.accentDeep, BLENDING: COLORS.green, PACKING: COLORS.ok };
const ORDER_TONE = {
  AWAITING_ACCEPTANCE: [COLORS.warn, COLORS.warnBg], PRODUCTION_PENDING: [COLORS.danger, COLORS.dangerBg], IN_PRODUCTION: [COLORS.info, COLORS.infoBg],
  READY: [COLORS.accentDeep, COLORS.accentSoft], PARTIALLY_DELIVERED: ['#6D4FA3', '#F1ECFA'], DELIVERED: [COLORS.ok, COLORS.okBg],
};
const ago = (iso) => {
  const t = new Date(String(iso).replace(' ', 'T')).getTime();
  if (!t) return '';
  const m = Math.max(0, Math.round((Date.now() - t) / 60000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d < 30 ? `${d} day${d === 1 ? '' : 's'} ago` : niceDate(String(iso).slice(0, 10));
};

/* ------------------------------------------------------------------ small parts */
function Card({ title, icon, sub, right, children, style, onMore }) {
  return (
    <View style={[s.card, SHADOW.sm, style]}>
      <View style={s.cardHead}>
        <View style={s.cardIcon}><MCI name={icon} size={17} color={COLORS.primary} /></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.cardTitle}>{title}</Text>
          {!!sub && <Text style={s.cardSub}>{sub}</Text>}
        </View>
        {right}
        {!!onMore && (
          <Pressable onPress={onMore} hitSlop={8} style={({ hovered }) => [s.more, hovered && { backgroundColor: COLORS.primarySoft }]}>
            <Text style={s.moreText}>Open</Text><MCI name="chevron-right" size={16} color={COLORS.primary} />
          </Pressable>
        )}
      </View>
      {children}
    </View>
  );
}

function Tile({ icon, label, value, sub, color, onPress }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={({ hovered }) => [s.tile, SHADOW.sm, hovered && onPress && { borderColor: color }]}>
      <View style={s.tileTop}>
        <Text style={s.tileLabel} numberOfLines={1}>{label}</Text>
        <View style={[s.tileIcon, { backgroundColor: `${color}14` }]}><MCI name={icon} size={17} color={color} /></View>
      </View>
      <Text style={s.tileValue} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
      {!!sub && <Text style={s.tileSub} numberOfLines={1}>{sub}</Text>}
    </Pressable>
  );
}

function Stat({ label, value, color }) {
  return (
    <View style={s.stat}>
      <Text style={[s.statV, color && { color }]}>{value}</Text>
      <Text style={s.statL} numberOfLines={1}>{label}</Text>
    </View>
  );
}

function Line({ icon, label, value, color, hint }) {
  return (
    <View style={s.line}>
      <View style={[s.lineIcon, { backgroundColor: `${color || COLORS.grey}12` }]}><MCI name={icon} size={16} color={color || COLORS.grey} /></View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.lineLabel} numberOfLines={2}>{label}</Text>
        {!!hint && <Text style={s.lineHint}>{hint}</Text>}
      </View>
      <Text style={[s.lineValue, color && { color }]}>{value}</Text>
    </View>
  );
}

/* ------------------------------------------------------------------ screen */
export default function FactoryDashboardScreen({ navigation }) {
  const { pad, isPhone, isWide, contentWidth, width } = useLayout();
  const { can } = useAuth();
  const [period, setPeriod] = useState('monthly');
  const [range, setRange] = useState({ from: '', to: '' });
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    const params = { period };
    if (period === 'custom') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(range.from) || !/^\d{4}-\d{2}-\d{2}$/.test(range.to)) return;
      Object.assign(params, range);
    }
    setLoading(true);
    try { setD((await api.get('/dashboard/main', { params })).data.data); setError(''); } catch (e) { setError(errMsg(e)); }
    setLoading(false);
  }, [period, range]);
  useEffect(() => { load(); }, [load]);

  const room = isWide ? contentWidth : width;
  const two = room >= 1080;
  const four = room >= 820;
  const col = (flex = 1) => (two ? { flex, marginHorizontal: 8 } : { marginBottom: 16 });
  const rowWrap = { flexDirection: two ? 'row' : 'column', marginHorizontal: two ? -8 : 0, marginBottom: two ? 16 : 0, alignItems: two ? 'stretch' : undefined };
  const go = (screen, params) => () => navigation.navigate(screen, params);

  let body = null;
  if (error && !d) body = <EmptyView error={error} onRetry={load} />;
  else if (!d) body = <ActivityIndicator style={{ margin: 40 }} color={COLORS.primary} />;
  else {
    const st = d.stock; const pr = d.production; const sa = d.sales; const pu = d.purchase;
    const loss = d.profit.profit < 0;
    const stageMax = Math.max(1, ...pr.active_by_stage.map((x) => x.batches));
    const activeTotal = pr.active_by_stage.reduce((a, x) => a + x.batches, 0);
    const procMax = Math.max(1, ...d.process_weights.map((x) => x.input_kg));
    const totIn = d.process_weights.reduce((a, x) => a + (x.process === 'BATCHING' ? 0 : x.input_kg), 0);
    const totLoss = d.process_weights.reduce((a, x) => a + x.loss_kg, 0);
    const expiryCount = d.expiry.expired.packs + d.expiry.expiring.packs;

    body = (
      <ScrollView contentContainerStyle={{ paddingHorizontal: pad, paddingTop: 14, paddingBottom: 48 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} colors={[COLORS.primary]} />}>

        <View style={s.periodRow}>
          <MCI name="calendar-range" size={15} color={COLORS.grey} />
          <Text style={s.periodText}>{d.filter.from === d.filter.to ? niceDate(d.filter.from) : `${niceDate(d.filter.from)} – ${niceDate(d.filter.to)}`}</Text>
          <Text style={s.periodNote}>Stock, expiry and "work in hand" are as of now</Text>
        </View>

        {/* ---------- headline tiles ---------- */}
        <View style={s.tiles}>
          {[
            ['cube-outline', 'Raw material stock', kg(st.raw_material.kg), `${st.raw_material.materials} materials · ${money(st.stock_value.raw_material)}`, COLORS.info, can('stock', 'view') ? go('StockList') : null],
            ['package-variant-closed', 'Finished goods', `${fmt(st.finished_goods.packets)} packets`, `${kg(st.finished_goods.kg)} · ${money(st.finished_goods.value)}`, '#6D4FA3', can('finished_goods', 'view') ? go('FinishedGoods') : null],
            ['trending-up', 'Sales (without GST)', money(sa.sales), `${fmt(sa.invoices)} invoice${sa.invoices === 1 ? '' : 's'} · ${fmt(sa.packets)} packets`, COLORS.primary, null],
            [loss ? 'trending-down' : 'cash-check', loss ? 'Loss' : 'Profit', signed(d.profit.profit), d.profit.margin_percent === null ? 'no sales yet' : `${d.profit.margin_percent}% margin`, loss ? COLORS.danger : COLORS.ok, go('BusinessReport')],
          ].map(([icon, label, value, sub, color, onPress]) => (
            <View key={label} style={{ width: four ? '25%' : '50%', padding: 6 }}>
              <Tile icon={icon} label={label} value={value} sub={sub} color={color} onPress={onPress} />
            </View>
          ))}
        </View>

        {/* ---------- production + stock watch ---------- */}
        <View style={[rowWrap, { marginTop: 10 }]}>
          <FadeIn from={10} style={col(1.5)}>
            <Card title="Production" icon="factory" sub={`Batches with a production date in the period · ${kg(pr.planned_kg)} planned`} style={{ flex: 1 }}
              onMore={can('batching', 'view') ? go('BatchList') : null}>
              <View style={s.stats}>
                <Stat label="Batches" value={fmt(pr.total)} />
                <Stat label="Running" value={fmt(pr.running)} color={COLORS.info} />
                <Stat label="Waiting" value={fmt(pr.waiting)} color={COLORS.warn} />
                <Stat label="On hold" value={fmt(pr.on_hold)} color={pr.on_hold ? COLORS.danger : undefined} />
                <Stat label="Completed" value={fmt(pr.completed)} color={COLORS.ok} />
              </View>
              <Text style={s.subHead}>WORK IN HAND NOW · {activeTotal} batch{activeTotal === 1 ? '' : 'es'}</Text>
              {pr.active_by_stage.map((x) => (
                <View key={x.stage} style={s.stageRow}>
                  <Text style={s.stageL}>{x.label}</Text>
                  <View style={s.stageTrack}>
                    <View style={[s.stageFill, { width: `${x.batches ? Math.max(4, (x.batches / stageMax) * 100) : 0}%`, backgroundColor: STAGE_COLOR[x.stage] || COLORS.grey }]} />
                  </View>
                  <Text style={[s.stageN, !x.batches && { color: COLORS.greyLight }]}>{x.batches}</Text>
                </View>
              ))}
              {pr.latest.length > 0 && (
                <>
                  <Text style={[s.subHead, { marginTop: 14 }]}>LATEST BATCHES</Text>
                  {pr.latest.map((b) => (
                    <Pressable key={b.id} onPress={go('BatchDetail', { id: b.id })} style={({ hovered }) => [s.batchRow, hovered && { backgroundColor: COLORS.surface2 }]}>
                      <View style={[s.stageDot, { backgroundColor: b.status === 'COMPLETED' ? COLORS.ok : STAGE_COLOR[b.current_stage] || COLORS.grey }]} />
                      <Text style={s.batchNo}>{b.batch_no}</Text>
                      <Text style={s.batchProd} numberOfLines={1}>{b.product_name}</Text>
                      <Text style={s.batchStage}>{b.status === 'COMPLETED' ? 'Completed' : b.status === 'ON_HOLD' ? 'On hold' : (b.current_stage || '').charAt(0) + (b.current_stage || '').slice(1).toLowerCase()}</Text>
                    </Pressable>
                  ))}
                </>
              )}
            </Card>
          </FadeIn>
          <View style={col(1)}>
            <FadeIn from={10} delay={60}>
              <Card title="Stock watch" icon="alert-circle-outline" sub={`${st.low_stock.count} low · ${st.raw_material.out_of_stock} out of stock`}
                onMore={can('stock', 'view') ? go('StockList') : null}>
                {st.low_stock.items.length === 0
                  ? <Text style={s.okText}>All materials are above their low-stock level.</Text>
                  : st.low_stock.items.slice(0, 5).map((m) => (
                    <Line key={m.material_id} icon={m.current_stock <= 0 ? 'close-circle-outline' : 'arrow-down-circle-outline'} color={m.current_stock <= 0 ? COLORS.danger : COLORS.warn}
                      label={m.material_name} hint={`Level ${fmt(m.minimum_stock)} ${m.unit || ''}`} value={`${fmt(m.current_stock)} ${m.unit || ''}`} />
                  ))}
              </Card>
            </FadeIn>
            <FadeIn from={10} delay={100} style={{ marginTop: 16 }}>
              <Card title="Expiry" icon="calendar-alert" sub={`Packed stock with a use-by date in the next ${d.expiry.expiring_days} days`}>
                <View style={s.stats}>
                  <Stat label="Expired packets" value={fmt(d.expiry.expired.packs)} color={d.expiry.expired.packs ? COLORS.danger : undefined} />
                  <Stat label="Expiring soon" value={fmt(d.expiry.expiring.packs)} color={d.expiry.expiring.packs ? COLORS.warn : undefined} />
                  <Stat label="Batches" value={fmt(d.expiry.expired.batches + d.expiry.expiring.batches)} />
                </View>
                {expiryCount === 0
                  ? <Text style={s.okText}>Nothing is expired or close to expiry.</Text>
                  : d.expiry.items.slice(0, 4).map((x) => (
                    <Line key={`${x.batch_no}-${x.sku_code}-${x.use_by_date}`} icon={x.status === 'EXPIRED' ? 'calendar-remove' : 'calendar-clock'}
                      color={x.status === 'EXPIRED' ? COLORS.danger : COLORS.warn} label={`${x.product_name} · ${x.packing_size_label}`}
                      hint={`${x.batch_no} · use by ${niceDate(x.use_by_date)}`} value={`${fmt(x.packs)} pk`} />
                  ))}
              </Card>
            </FadeIn>
          </View>
        </View>

        {/* ---------- process-wise weight ---------- */}
        <FadeIn from={10} delay={60} style={{ marginBottom: 16 }}>
          <Card title="Process-wise weight & loss" icon="scale" sub={`Work done in the period · total process loss ${kg(totLoss)}${totIn ? ` (${Math.round((totLoss / totIn) * 1000) / 10}%)` : ''}`}
            onMore={can('process_loss', 'view') ? go('ProcessLossList') : null}>
            <LinesTable rows={d.process_weights} empty="No production in this period" columns={[
              { key: 'label', label: 'Process', flex: 1.4, render: (r) => (
                <View>
                  <Text style={s.tStrong}>{r.label}</Text>
                  <View style={s.cellBarTrack}><View style={[s.cellBarFill, { width: `${r.input_kg ? Math.max(3, (r.input_kg / procMax) * 100) : 0}%`, backgroundColor: STAGE_COLOR[r.process] || COLORS.grey }]} /></View>
                </View>
              ) },
              { key: 'entries', label: 'Entries', flex: 0.6, align: 'right', render: (r) => fmt(r.entries) },
              { key: 'input_kg', label: 'Input', flex: 0.9, align: 'right', render: (r) => kg(r.input_kg) },
              { key: 'output_kg', label: 'Output', flex: 0.9, align: 'right', render: (r) => kg(r.output_kg) },
              { key: 'loss_kg', label: 'Loss', flex: 0.8, align: 'right', render: (r) => kg(r.loss_kg) },
              { key: 'loss_pct', label: 'Loss %', flex: 0.7, align: 'right', render: (r) => (
                <View style={[s.mPill, { backgroundColor: r.loss_pct >= 5 ? COLORS.dangerBg : r.loss_pct > 0 ? COLORS.warnBg : COLORS.greyBg }]}>
                  <Text style={[s.mPillText, { color: r.loss_pct >= 5 ? COLORS.danger : r.loss_pct > 0 ? COLORS.warn : COLORS.grey }]}>{r.loss_pct}%</Text>
                </View>
              ) },
            ]} />
            <Text style={s.foot}>
              Whole-batch loss (completed batches): {kg(d.weight_loss.input_kg)} weighed in → {kg(d.weight_loss.output_kg)} packed · loss {kg(d.weight_loss.loss_kg)} ({d.weight_loss.loss_pct}%) over {d.weight_loss.completed_batches} batch{d.weight_loss.completed_batches === 1 ? '' : 'es'}
            </Text>
          </Card>
        </FadeIn>

        {/* ---------- sales + purchase ---------- */}
        <View style={rowWrap}>
          <FadeIn from={10} delay={60} style={col(1)}>
            <Card title="Sales" icon="receipt-text-outline" style={{ flex: 1 }} onMore={can('sales_invoice', 'view') ? go('InvoiceList') : null}>
              <Line icon="clipboard-list-outline" label="Orders received" hint={`${fmt(sa.ordered_packets)} packets ordered`} value={fmt(sa.orders)} />
              <Line icon="clipboard-clock-outline" label="Open orders now" value={fmt(sa.open_orders)} color={sa.open_orders ? COLORS.warn : undefined} />
              <Line icon="receipt" label="Billed (with GST)" hint={`${fmt(sa.invoices)} invoices · ${kg(sa.kg)}`} value={money(sa.billed)} color={COLORS.primary} />
              {!!sa.returns && <Line icon="keyboard-return" label="Returns (credit notes)" hint={sa.returns.pending ? `${sa.returns.pending} to settle` : null} value={money(sa.returns.value)} color={sa.returns.value ? COLORS.danger : undefined} />}
              {!!sa.dispatch && <Line icon="truck-delivery-outline" label="Dispatches in transit" hint={`${sa.dispatch.delivered} delivered in the period`} value={fmt(sa.dispatch.in_transit)} />}
              <Line icon="account-cash-outline" label="To collect from customers" value={money(d.position.receivable)} color={d.position.receivable > 0 ? COLORS.warn : COLORS.ok} />
              <Line icon="cash-plus" label="Received in the period" value={money(d.cash.received)} color={COLORS.ok} />
            </Card>
          </FadeIn>
          <FadeIn from={10} delay={100} style={col(1)}>
            <Card title="Purchase" icon="cart-outline" style={{ flex: 1 }} onMore={can('purchase_order', 'view') ? go('PurchaseOrderList') : null}>
              <Line icon="file-document-outline" label="Purchase orders" value={`${fmt(pu.purchase_orders)} · ${money(pu.purchase_amount)}`} />
              <Line icon="truck-check-outline" label="Goods received" hint={`${fmt(pu.grns)} GRN${pu.grns === 1 ? '' : 's'} · ${kg(pu.received_kg)} into stock`} value={money(pu.received_value)} color={COLORS.info} />
              <Line icon="truck-fast-outline" label="Still to come (approved POs)" hint={`${pu.awaiting_goods.purchase_orders} PO${pu.awaiting_goods.purchase_orders === 1 ? '' : 's'} · ${pu.awaiting_goods.lines} item${pu.awaiting_goods.lines === 1 ? '' : 's'}`} value={money(pu.awaiting_goods.value)} color={pu.awaiting_goods.value ? COLORS.warn : undefined} />
              <Line icon="store-outline" label="To pay vendors" value={money(d.position.payable)} color={d.position.payable > 0 ? COLORS.danger : COLORS.ok} />
              <Line icon="cash-minus" label="Paid in the period" value={money(d.cash.paid)} />
              {pu.latest.length > 0 && <Text style={[s.subHead, { marginTop: 12 }]}>LATEST PURCHASE ORDERS</Text>}
              {pu.latest.map((p) => (
                <Pressable key={p.id} onPress={go('PurchaseOrderDetail', { id: p.id })} style={({ hovered }) => [s.batchRow, hovered && { backgroundColor: COLORS.surface2 }]}>
                  <Text style={s.batchNo}>{p.po_number}</Text>
                  <Text style={s.batchProd} numberOfLines={1}>{p.vendor_name}</Text>
                  <Text style={s.batchStage}>{money(p.total_amount)}</Text>
                </Pressable>
              ))}
            </Card>
          </FadeIn>
        </View>

        {/* ---------- order tracking ---------- */}
        <FadeIn from={10} delay={60} style={{ marginBottom: 16 }}>
          <Card title="Where is each sales order" icon="map-marker-path"
            sub={`${d.orders.summary.open} open · ${d.orders.summary.delivered} delivered · longest waiting first`}
            onMore={can('sales_order', 'view') ? go('SalesOrderList') : null}>
            <LinesTable rows={d.orders.items} empty="No sales orders in this period" onRowPress={(r) => navigation.navigate('SalesOrderDetail', { id: r.order_id })} columns={[
              { key: 'order_no', label: 'Order', flex: 1.6, render: (r) => (
                <View><Text style={s.tStrong} numberOfLines={1}>{r.order_no}</Text><Text style={s.tSub} numberOfLines={1}>{r.customer_name}</Text></View>
              ) },
              { key: 'order_date', label: 'Date', flex: 0.9, render: (r) => niceDate(r.order_date) },
              { key: 'stage', label: 'Now', flex: 1.6, render: (r) => {
                const [c, bg] = ORDER_TONE[r.stage] || [COLORS.grey, COLORS.greyBg];
                return <View style={[s.mPill, { backgroundColor: bg, alignSelf: 'flex-start' }]}><Text style={[s.mPillText, { color: c }]} numberOfLines={1}>{r.stage_label}</Text></View>;
              } },
              { key: 'delivered', label: 'Packets', flex: 0.8, align: 'right', render: (r) => `${fmt(r.delivered)}/${fmt(r.ordered)}` },
              { key: 'pending_days', label: 'Days', flex: 0.6, align: 'right', bold: true, render: (r) => (r.stage === 'DELIVERED' ? (r.turnaround_days ?? '—') : r.pending_days),
                color: (r) => (r.late ? COLORS.danger : r.stage !== 'DELIVERED' && r.pending_days > 7 ? COLORS.warn : COLORS.text) },
            ]} />
          </Card>
        </FadeIn>

        {/* ---------- activity ---------- */}
        <FadeIn from={10} delay={60}>
          <Card title="Recent activity" icon="history" sub="Latest work across production, sales and purchase">
            {d.recent.length === 0 ? <Text style={s.okText}>Nothing yet.</Text> : (
              <View style={two ? { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -8 } : null}>
                {d.recent.map((e, i) => (
                  <View key={`${e.type}-${i}`} style={[s.evRow, two && { width: '50%', paddingHorizontal: 8 }]}>
                    <View style={s.evIcon}><MCI name={e.icon} size={16} color={COLORS.primary} /></View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.evTitle} numberOfLines={1}>{e.title} <Text style={s.evMod}>· {e.module}</Text></Text>
                      <Text style={s.evText} numberOfLines={1}>{e.text}</Text>
                      <Text style={s.evAt}>{ago(e.at)}{e.by ? ` · ${e.by}` : ''}</Text>
                    </View>
                  </View>
                ))}
              </View>
            )}
          </Card>
        </FadeIn>
      </ScrollView>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <PageToolbar icon="view-dashboard-outline" title="Factory Dashboard" desc="Stock, production, loss, sales, purchase and orders on one page">
        <FilterChips value={period} onChange={setPeriod} style={{ marginTop: 12 }} options={PERIODS} />
        {period === 'custom' && (
          <View style={{ marginTop: 10, maxWidth: 560 }}>
            <FormRow>
              <DateField label="From" value={range.from} onChangeText={(t) => setRange((r) => ({ ...r, from: t }))} max={range.to || undefined} />
              <DateField label="To" value={range.to} onChangeText={(t) => setRange((r) => ({ ...r, to: t }))} min={range.from || undefined} />
            </FormRow>
          </View>
        )}
      </PageToolbar>
      {body}
    </View>
  );
}

const s = StyleSheet.create({
  periodRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginBottom: 6 },
  periodText: { fontSize: 13.5, fontWeight: '700', color: COLORS.text, marginLeft: 6, marginRight: 10 },
  periodNote: { fontSize: 12, color: COLORS.grey },

  tiles: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -6 },
  tile: { backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: COLORS.border, padding: 16 },
  tileTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  tileLabel: { flex: 1, fontSize: 12.5, fontWeight: '600', color: COLORS.grey },
  tileIcon: { width: 32, height: 32, borderRadius: 9, alignItems: 'center', justifyContent: 'center', marginLeft: 8 },
  tileValue: { fontFamily: FONT.display, fontSize: 24, fontWeight: '800', color: COLORS.text, letterSpacing: -0.6, marginTop: 8, fontVariant: ['tabular-nums'] },
  tileSub: { fontSize: 12, color: COLORS.grey, fontWeight: '500', marginTop: 3 },

  card: { backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: COLORS.border, padding: 18 },
  cardHead: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  cardIcon: { width: 32, height: 32, borderRadius: 10, backgroundColor: COLORS.primarySoft, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  cardTitle: { fontFamily: FONT.display, fontSize: 16, fontWeight: '800', color: COLORS.text, letterSpacing: -0.2 },
  cardSub: { fontSize: 12.5, color: COLORS.grey, fontWeight: '500', marginTop: 1 },
  more: { flexDirection: 'row', alignItems: 'center', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4, marginLeft: 8 },
  moreText: { fontSize: 12.5, fontWeight: '700', color: COLORS.primary },

  stats: { flexDirection: 'row', flexWrap: 'wrap', backgroundColor: COLORS.surface2, borderRadius: 12, paddingVertical: 10, marginBottom: 12 },
  stat: { flexGrow: 1, flexBasis: 62, alignItems: 'center', paddingVertical: 4 },
  statV: { fontFamily: FONT.display, fontSize: 20, fontWeight: '800', color: COLORS.text, fontVariant: ['tabular-nums'] },
  statL: { fontSize: 11.5, color: COLORS.grey, fontWeight: '600', marginTop: 2 },
  subHead: { fontSize: 11, fontWeight: '700', letterSpacing: 0.8, color: COLORS.grey, marginBottom: 8 },

  stageRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 5 },
  stageL: { width: 82, fontSize: 13, color: COLORS.textSoft, fontWeight: '600' },
  stageTrack: { flex: 1, height: 10, borderRadius: 5, backgroundColor: COLORS.greyBg, overflow: 'hidden' },
  stageFill: { height: '100%', borderRadius: 5 },
  stageN: { width: 34, textAlign: 'right', fontSize: 13.5, fontWeight: '800', color: COLORS.text, fontVariant: ['tabular-nums'] },
  batchRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, paddingHorizontal: 6, borderRadius: 8, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  stageDot: { width: 8, height: 8, borderRadius: 4, marginRight: 8 },
  batchNo: { fontSize: 13, fontWeight: '700', color: COLORS.text, marginRight: 10, fontVariant: ['tabular-nums'] },
  batchProd: { flex: 1, fontSize: 13, color: COLORS.textSoft },
  batchStage: { fontSize: 12.5, fontWeight: '700', color: COLORS.grey, marginLeft: 8 },

  line: { flexDirection: 'row', alignItems: 'center', paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  lineIcon: { width: 30, height: 30, borderRadius: 9, alignItems: 'center', justifyContent: 'center', marginRight: 11 },
  lineLabel: { fontSize: 13.5, color: COLORS.textSoft, fontWeight: '500' },
  lineHint: { fontSize: 12, color: COLORS.grey, marginTop: 1 },
  lineValue: { fontSize: 14.5, fontWeight: '700', color: COLORS.text, fontVariant: ['tabular-nums'], marginLeft: 10 },
  okText: { fontSize: 13, color: COLORS.ok, fontWeight: '600', paddingVertical: 6 },

  tStrong: { fontSize: 13.5, fontWeight: '700', color: COLORS.text },
  tSub: { fontSize: 12, color: COLORS.grey, marginTop: 1 },
  cellBarTrack: { height: 4, borderRadius: 2, backgroundColor: COLORS.greyBg, marginTop: 6, overflow: 'hidden', maxWidth: 180 },
  cellBarFill: { height: '100%', borderRadius: 2 },
  mPill: { borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2 },
  mPillText: { fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  foot: { fontSize: 12.5, color: COLORS.grey, marginTop: 10 },

  evRow: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  evIcon: { width: 30, height: 30, borderRadius: 9, backgroundColor: COLORS.primarySoft, alignItems: 'center', justifyContent: 'center', marginRight: 11 },
  evTitle: { fontSize: 13.5, fontWeight: '700', color: COLORS.text },
  evMod: { fontSize: 12, fontWeight: '500', color: COLORS.grey },
  evText: { fontSize: 13, color: COLORS.textSoft, marginTop: 1 },
  evAt: { fontSize: 11.5, color: COLORS.greyLight, marginTop: 2 },
});
