// Finished Goods: the short table of one row per pack size (fgColumns) and the View popup (FgViewModal) that holds everything about that pack size:
//   Overview (where the packets are, orders, value) | Batches | Bundling | Stock card
// The popup loads its own data, so the screen only gives the row that was tapped.
import React, { useCallback, useEffect, useState } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text, Button, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import useLayout from '../../hooks/useLayout';
import Badge from '../Badge';
import DateField from '../DateField';
import ModalShell from '../ModalShell';
import { ErrorBox } from '../FormBits';
import LinesTable from '../purchase/LinesTable';
import { COLORS, VIEW, money, fmt } from '../../theme';

const n = (x) => Number(x) || 0;
const dmy = (d) => { const m = /(\d{4})-(\d{2})-(\d{2})/.exec(String(d || '')); return m ? `${m[3]}/${m[2]}/${m[1]}` : '-'; };
const kg = (x) => `${fmt(Math.round(n(x) * 1000) / 1000)} kg`;
const kgOf = (it, packets) => (n(packets) * n(it.weight_grams)) / 1000;
const bags = (it, packets) => { const per = n(it.pcs_per_bundle); if (!per) return ''; const b = Math.floor(n(packets) / per); const odd = n(packets) % per; return `${fmt(b)} bag${b === 1 ? '' : 's'}${odd ? ` + ${fmt(odd)}` : ''}`; };

// ready = bundled packets, the only ones an order can take. waiting = packed, still to be bundled.
export function fgState(it) {
  const need = n(it.order_demand); const ready = n(it.bundled_available); const waiting = n(it.loose_pkts);
  if (need > ready + waiting) return { tone: 'danger', text: `Make ${fmt(need - ready - waiting)} more`, make: need - ready - waiting, bundle: waiting };
  if (need > ready) return { tone: 'warn', text: `Bundle ${fmt(need - ready)} more`, make: 0, bundle: need - ready };
  if (ready > 0) return { tone: 'ok', text: 'In stock', make: 0, bundle: 0 };
  return waiting > 0 ? { tone: 'info', text: 'Not bundled', make: 0, bundle: 0 } : { tone: 'grey', text: 'Empty', make: 0, bundle: 0 };
}

// total = everything in the godown (bundled + unbundled). balance = what is left when all pending orders are given; below 0 = short
export const fgTotal = (it) => n(it.bundled_available) + n(it.loose_pkts);
export const fgBalance = (it) => fgTotal(it) - n(it.order_demand);

function Num({ value, sub, color = COLORS.text, strong }) {
  if (!value) return <Text style={s.none}>-</Text>;
  return (
    <View style={{ alignItems: 'flex-end' }}>
      <Text style={[s.big, { color }, strong && { fontSize: 16.5, fontWeight: '900' }]}>{fmt(value)}</Text>
      {!!sub && <Text style={s.sub} numberOfLines={1}>{sub}</Text>}
    </View>
  );
}
const num = (key, title, get, o = {}) => ({ key, title, flex: 1, align: 'right', sort: get, exportText: (it) => String(get(it)), render: (it) => <Num value={get(it)} sub={o.sub && o.sub(it, get(it))} color={o.color && o.color(get(it))} strong={o.strong} />, ...(o.col || {}) });

// Read from left to right: Total Stock (Bundled + Unbundled) - Pending Orders = Balance.
// bundling = false: Semiya and Asafoetida, they are not bundled here. The columns with EXPORT_ONLY are in Excel / PDF; on the screen they are in the popup.
const EXPORT_ONLY = 99999;
export const fgColumns = (onView, bundling = true) => [
  { key: 'sno', title: 'S.No', width: 62, align: 'center', sort: false, render: (it, i) => String((i || 0) + 1) },
  { key: 'product_name', title: 'Product', flex: 2, sort: (it) => `${it.product_name} ${String(n(it.weight_grams)).padStart(6, '0')}`, exportText: (it) => it.product_name, render: (it) => <Text style={s.name} numberOfLines={2}>{it.product_name}</Text> },
  { key: 'packing_size_label', title: 'Pack Size', width: 104, align: 'center', sort: (it) => n(it.weight_grams), exportText: (it) => it.packing_size_label, render: (it) => <View style={s.size}><Text style={s.sizeT}>{it.packing_size_label}</Text></View> },
  num('total', 'Total Stock', fgTotal, { strong: true, sub: (it, v) => kg(kgOf(it, v)) }),
  ...(!bundling ? [] : [
    num('bundled_available', 'Bundled', (it) => n(it.bundled_available), { sub: (it, v) => bags(it, v), color: () => COLORS.ok }),
    num('loose_pkts', 'Unbundled', (it) => n(it.loose_pkts), { sub: () => 'to bundle', color: () => COLORS.warn }),
  ]),
  num('order_demand', 'Pending Orders', (it) => n(it.order_demand), { color: () => COLORS.info }),
  num('balance', 'Balance', fgBalance, { strong: true, sub: (it, v) => (v < 0 ? 'short' : n(it.order_demand) ? 'after orders' : undefined), color: (v) => (v < 0 ? COLORS.danger : COLORS.text) }),
  { key: 'stock_value', title: 'Stock Value', width: 90, align: 'right', hideBelow: EXPORT_ONLY, sort: (it) => n(it.stock_value), exportText: (it) => String(n(it.stock_value)), render: (it) => (n(it.stock_value) ? <Text style={s.money}>{money(it.stock_value)}</Text> : <Text style={s.none}>-</Text>) },
  { key: 'state', title: 'Status', width: 172, sort: (it) => ({ danger: 0, warn: 1, info: 2, ok: 3, grey: 4 })[fgState(it).tone], exportText: (it) => fgState(it).text, render: (it) => { const x = fgState(it); return <Badge tone={x.tone} text={x.text} />; } },
  { key: 'pcs_per_bundle', title: 'Packets / Bag', width: 90, hideBelow: EXPORT_ONLY, render: (it) => String(it.pcs_per_bundle || '') },
  { key: 'full_bags', title: 'Full Bags', width: 90, hideBelow: EXPORT_ONLY, render: (it) => (it.full_bags == null ? '' : String(it.full_bags)) },
  { key: 'kg', title: 'Total Kg', width: 90, hideBelow: EXPORT_ONLY, render: (it) => String(Math.round(kgOf(it, fgTotal(it)) * 1000) / 1000) },
  { key: 'produced', title: 'Made', width: 90, hideBelow: EXPORT_ONLY, render: (it) => String(n(it.produced)) },
  { key: 'sold', title: 'Sold', width: 90, hideBelow: EXPORT_ONLY, render: (it) => String(n(it.sold)) },
  { key: 'at_stalls', title: 'At Stalls', width: 90, hideBelow: EXPORT_ONLY, render: (it) => String(n(it.at_stalls)) },
  { key: 'actions', title: 'Action', export: false, width: 104, align: 'center', sort: false, render: (it) => (
    <Pressable onPress={() => onView(it)} accessibilityRole="button" accessibilityLabel={`View ${it.product_name} ${it.packing_size_label}`} style={({ hovered }) => [s.view, hovered && { backgroundColor: COLORS.primarySoft, borderColor: COLORS.primary }]}>
      <MCI name="eye-outline" size={17} color={COLORS.primary} /><Text style={s.viewT}>View</Text>
    </Pressable>
  ) },
];

function Line({ label, hint, value, unit, color, strong, last }) {
  return (
    <View style={[s.line, last && { borderBottomWidth: 0 }]}>
      <View style={{ flex: 1, minWidth: 0, marginRight: 12 }}>
        <Text style={[s.lineL, strong && { fontWeight: '800', color: COLORS.text }]}>{label}</Text>
        {!!hint && <Text style={s.sub}>{hint}</Text>}
      </View>
      <Text style={[s.lineV, strong && { fontSize: 18 }, color && { color }]}>{value}{!!unit && <Text style={s.unit}>{` ${unit}`}</Text>}</Text>
    </View>
  );
}

function Big({ label, value, sub, tone, isPhone }) {
  const [bg, fg] = { ok: [COLORS.okBg, COLORS.ok], warn: [COLORS.warnBg, COLORS.warn], info: [COLORS.infoBg, COLORS.info], danger: [COLORS.dangerBg, COLORS.danger], grey: [COLORS.surface2, COLORS.grey] }[tone];
  return (
    <View style={[s.tile, { backgroundColor: bg }, isPhone && { minWidth: '45%' }]}>
      <Text style={[s.tileL, { color: fg }]}>{label}</Text>
      <Text style={s.tileV}>{fmt(value)}</Text>
      <Text style={s.sub}>{sub || 'packets'}</Text>
    </View>
  );
}
function Overview({ it, two, own }) {
  const x = fgState(it); const need = n(it.order_demand); const ready = n(it.bundled_available); const waiting = n(it.loose_pkts); const inGodown = fgTotal(it);
  const box = x.tone === 'danger' ? [COLORS.dangerBg, COLORS.danger, 'alert-circle-outline'] : x.tone === 'warn' ? [COLORS.warnBg, COLORS.warn, 'package-variant'] : [COLORS.okBg, COLORS.ok, 'check-circle-outline'];
  const say = x.make ? `Orders need ${fmt(need)} packets. ${x.bundle ? `Bundle the ${fmt(x.bundle)} waiting packets and make ${fmt(x.make)} more.` : `Make ${fmt(x.make)} more.`}`
    : x.bundle ? `Orders need ${fmt(need)} packets, ${fmt(ready)} are bundled. Bundle ${fmt(x.bundle)} more. They are already packed.` : need ? `Enough for the orders. ${fmt(ready - need)} packets are free to sell.` : '';
  return (
    <View>
      {!!say && <View style={[s.say, { backgroundColor: box[0] }]}><MCI name={box[2]} size={20} color={box[1]} /><Text style={[s.sayT, { color: box[1] }]}>{say}</Text></View>}
      <View style={s.tiles}>
        <Big isPhone={!two} label="Total stock" value={inGodown} tone="grey" sub={kg(kgOf(it, inGodown))} />
        {own && <Big isPhone={!two} label="Bundled" value={ready} tone={ready ? 'ok' : 'grey'} sub={ready ? bags(it, ready) || 'packets' : 'packets'} />}
        {own && <Big isPhone={!two} label="Unbundled" value={waiting} tone={waiting ? 'warn' : 'grey'} sub="to bundle" />}
        <Big isPhone={!two} label="Pending orders" value={need} tone={need ? 'info' : 'grey'} sub="packets" />
        <Big isPhone={!two} label="Balance" value={fgBalance(it)} tone={fgBalance(it) < 0 ? 'danger' : 'ok'} sub={fgBalance(it) < 0 ? 'short' : 'after orders'} />
      </View>
      <View style={two && { flexDirection: 'row', gap: 14, alignItems: 'flex-start' }}>
        <View style={[s.card, two && { flex: 1 }]}>
          <Text style={s.cardT}>Where the packets went</Text>
          <Line label="Made" hint="Packing and opening stock" value={fmt(n(it.produced))} />
          <Line label="Sold" hint="Invoices and stall sales" value={`${n(it.sold) ? '- ' : ''}${fmt(n(it.sold))}`} />
          <Line label="At stalls" hint="Sent to stalls, not sold yet" value={`${n(it.at_stalls) ? '- ' : ''}${fmt(n(it.at_stalls))}`} />
          <Line label="In the godown now" hint={kg(it.available_kg)} value={fmt(inGodown)} unit="packets" strong last />
        </View>
        <View style={[s.card, two && { flex: 1 }]}>
          <Text style={s.cardT}>Value of the stock</Text>
          <Line label="Packets in the godown" value={fmt(inGodown)} />
          <Line label="Cost of one packet" value={inGodown ? money(n(it.stock_value) / inGodown) : '-'} />
          <Line label="Stock value" hint="At cost, all packets in the godown" value={money(it.stock_value)} strong last />
        </View>
      </View>
    </View>
  );
}

function Batches({ it, canDelete, onChanged }) {
  const [ask, setAsk] = useState(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const lots = it.lots || [];
  const remove = async () => {
    setBusy(true); setErr('');
    try { await api.delete(`/sales/finished-goods/opening/${ask.fg_stock_id}`); setAsk(null); await onChanged(); } catch (e) { setErr(errMsg(e)); }
    setBusy(false);
  };
  return (
    <View>
      <Text style={s.help}>Oldest first. Invoices take the packets in this order.</Text>
      <LinesTable rows={lots.map((l) => ({ ...l, id: l.fg_stock_id }))} empty="No stock in any batch" columns={[
        { key: 'batch_no', label: 'Batch', flex: 1.7, bold: true },
        { key: 'production_date', label: 'Date', flex: 1, render: (l) => dmy(l.production_date) },
        { key: 'from', label: 'From', flex: 1.2, render: (l) => (l.batch_id ? 'Packing' : l.remarks || 'Opening stock') },
        { key: 'available', label: 'Packets', flex: 0.9, align: 'right', bold: true, render: (l) => fmt(l.available) },
        { key: 'kg', label: 'Kg', flex: 0.9, align: 'right', render: (l) => kg(kgOf(it, l.available)) },
        { key: 'value', label: 'Value', flex: 1, align: 'right', render: (l) => money(n(l.available) * n(l.unit_cost)) },
        ...(canDelete && lots.some((l) => l.deletable) ? [{ key: 'del', label: ' ', width: 56, align: 'right', render: (l) => (l.deletable
          ? <Pressable onPress={() => setAsk(l)} accessibilityRole="button" accessibilityLabel="Delete opening stock" hitSlop={6}><MCI name="trash-can-outline" size={18} color={COLORS.danger} /></Pressable> : ' ') }] : []),
      ]} />
      {!!ask && (
        <View style={[s.say, { backgroundColor: COLORS.dangerBg, flexWrap: 'wrap', marginTop: 12 }]}>
          <Text style={[s.sayT, { color: COLORS.danger, marginLeft: 0 }]}>{`Delete the opening stock of ${fmt(ask.available)} packets?`}</Text>
          <Button compact mode="text" disabled={busy} onPress={() => setAsk(null)}>Keep</Button>
          <Button compact mode="contained" buttonColor={COLORS.danger} loading={busy} disabled={busy} onPress={remove} style={{ borderRadius: 9 }}>Delete</Button>
        </View>
      )}
      <ErrorBox text={err} />
    </View>
  );
}

function Bundling({ row, onBundle }) {
  const batches = (row && row.batches) || []; const entries = (row && row.entries) || [];
  return (
    <View>
      {!!onBundle && !!row && n(row.left_pcs) > 0 && (
        <View style={[s.say, { backgroundColor: COLORS.warnBg, flexWrap: 'wrap', gap: 8 }]}>
          <Text style={[s.sayT, { color: COLORS.warn, marginLeft: 0 }]}>{`${fmt(row.left_pcs)} packets are waiting${n(row.max_bundles) ? `, enough for ${fmt(row.max_bundles)} full bags` : ''}.`}</Text>
          <Button compact mode="contained" buttonColor={COLORS.primary} icon="package-variant" onPress={onBundle} style={{ borderRadius: 9 }}>Go to Bundling</Button>
        </View>
      )}
      <Text style={s.cardT}>Batches</Text>
      <LinesTable rows={batches.map((b) => ({ ...b, id: b.batch_id }))} empty="Nothing is packed yet" columns={[
        { key: 'batch_no', label: 'Batch', flex: 1.7, bold: true },
        { key: 'packed_pcs', label: 'Packed', flex: 0.9, align: 'right', render: (b) => fmt(b.packed_pcs) },
        { key: 'bundled_pcs', label: 'Bundled', flex: 0.9, align: 'right', render: (b) => fmt(b.bundled_pcs) },
        { key: 'bags', label: 'Bags', flex: 0.7, align: 'right', render: (b) => fmt(b.bags) },
        { key: 'left_pcs', label: 'To bundle', flex: 0.9, align: 'right', bold: true, render: (b) => fmt(b.left_pcs), color: (b) => (b.left_pcs > 0 ? COLORS.warn : COLORS.textSoft) },
      ]} />
      <Text style={[s.cardT, { marginTop: 18 }]}>Bundling entries</Text>
      <LinesTable rows={entries} empty="No bundling entries yet" columns={[
        { key: 'batch', label: 'Batch', flex: 1.7, bold: true, render: (e) => (batches.find((b) => b.batch_id === e.batch_id) || {}).batch_no || '-' },
        { key: 'bundle_date', label: 'Date', flex: 1, render: (e) => dmy(e.bundle_date) },
        { key: 'bundle_count', label: 'Bags', flex: 1.1, render: (e) => `${fmt(e.bundle_count)} × ${fmt(e.pcs_per_bundle)}` },
        { key: 'operator_name', label: 'By', flex: 1 },
        { key: 'total_pcs', label: 'Packets', flex: 0.8, align: 'right', bold: true, render: (e) => fmt(e.total_pcs) },
      ]} />
    </View>
  );
}

function StockCard({ it, isPhone, turn }) {
  const [d, setD] = useState(null); const [err, setErr] = useState(''); const [r, setR] = useState({ from: '', to: '' });
  useEffect(() => {
    let live = true;
    setErr('');
    api.get(`/sales/finished-goods/${it.packing_rate_id}/ledger`, { params: { limit: 500, from: r.from || undefined, to: r.to || undefined } })
      .then((x) => live && setD(x.data.data)).catch((e) => live && setErr(errMsg(e)));
    return () => { live = false; };
  }, [it.packing_rate_id, r, turn]);
  return (
    <View>
      <View style={{ flexDirection: 'row', gap: 12, maxWidth: 460, marginBottom: 6 }}>
        <View style={{ flex: 1 }}><DateField label="From" value={r.from} onChangeText={(t) => setR((x) => ({ ...x, from: t }))} max={r.to || undefined} /></View>
        <View style={{ flex: 1 }}><DateField label="To" value={r.to} onChangeText={(t) => setR((x) => ({ ...x, to: t }))} min={r.from || undefined} /></View>
      </View>
      <ErrorBox text={err} />
      {!d && !err && <ActivityIndicator style={{ margin: 20 }} color={COLORS.primary} />}
      {!!d && (
        <>
          <View style={s.sum}>
            {[['Opening', d.opening], ['In', d.received, COLORS.ok], ['Out', d.issued, COLORS.danger], ['Balance', d.closing]].map(([l, v, c]) => (
              <View key={l} style={s.sumC}><Text style={s.sub}>{l}</Text><Text style={[s.sumV, c && { color: c }]}>{fmt(v)}</Text></View>
            ))}
          </View>
          <LinesTable rows={d.items} empty="No movement in this period" columns={[
            ...(isPhone ? [] : [{ key: 'txn_date', label: 'Date', flex: 1, render: (t) => dmy(t.txn_date) }]),
            { key: 'purpose', label: 'What happened', flex: 2.4, render: (t) => (
              <View><Text style={s.name}>{t.purpose}</Text><Text style={s.sub} numberOfLines={2}>{[isPhone && dmy(t.txn_date), ...(it.is_asafoetida || it.is_semiya ? [] : [t.reference_no, t.batch_no])].filter(Boolean).join(' · ')}</Text></View>
            ) },
            { key: 'received_qty', label: 'In', flex: 0.8, align: 'right', render: (t) => (n(t.received_qty) ? `+ ${fmt(t.received_qty)}` : ''), color: () => COLORS.ok },
            { key: 'issue_qty', label: 'Out', flex: 0.8, align: 'right', render: (t) => (n(t.issue_qty) ? `- ${fmt(t.issue_qty)}` : ''), color: () => COLORS.danger },
            { key: 'balance', label: 'Balance', flex: 0.9, align: 'right', bold: true, render: (t) => fmt(t.balance) },
          ]} />
          {d.total > d.items.length && <Text style={s.help}>{`Showing the first ${d.items.length} of ${d.total}. Choose dates to see the rest.`}</Text>}
        </>
      )}
    </View>
  );
}

// row = the row of the list (null = closed); onChanged = the list behind loads again
// startTab = 'bundling' when it is opened from Need to bundle; onBundle = opens the Bundling page
export function FgViewModal({ row, startTab = 'overview', onDismiss, onChanged, onBundle }) {
  const { can } = useAuth();
  const { isPhone } = useLayout();
  const [tab, setTab] = useState('overview');
  const [it, setIt] = useState(null);
  const [bun, setBun] = useState(null);
  const [err, setErr] = useState('');
  const [turn, setTurn] = useState(0);
  const id = row ? row.packing_rate_id : null;
  const load = useCallback(async () => {
    if (!id) return;
    try {
      const d = (await api.get('/sales/finished-goods', { params: { search: row.sku_code || row.product_name } })).data.data;
      const x = d.items.find((i) => i.packing_rate_id === id);
      if (x) setIt(x);
      setBun(((d.bundled && d.bundled.items) || []).find((i) => i.packing_rate_id === id) || null); setErr('');
    } catch (e) { setErr(errMsg(e)); }
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setIt(row); setBun(null); setTab(startTab); setErr(''); load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!row) return null;
  const x = it && it.packing_rate_id === id ? it : row;
  const own = !x.is_semiya && !x.is_asafoetida;   // made here: has batches and bundling
  const TABS = [['overview', 'Overview', 'view-dashboard-outline'], ...(own ? [['batches', `Batches (${(x.lots || []).length})`, 'layers-outline'], ['bundling', 'Bundling', 'package-variant-closed']] : []), ['card', 'Stock card', 'book-open-outline']];
  return (
    <ModalShell visible onDismiss={onDismiss} icon="package-variant-closed" color={VIEW.main} maxWidth={VIEW.lg} title={`${x.product_name} · ${x.packing_size_label}`} subtitle={x.pcs_per_bundle ? `${fmt(x.pcs_per_bundle)} packets per bag` : 'Bag size not set'}>
      <View>
        <View style={s.tabs} accessibilityRole="tablist">
          {TABS.map(([k, label, icon]) => {
            const on = tab === k;
            return (
              <Pressable key={k} onPress={() => setTab(k)} accessibilityRole="tab" accessibilityState={{ selected: on }} style={({ hovered }) => [s.tab, on && s.tabOn, hovered && !on && { backgroundColor: COLORS.greyBg }]}>
                <MCI name={icon} size={17} color={on ? '#fff' : COLORS.textSoft} /><Text style={[s.tabT, on && { color: '#fff' }]}>{label}</Text>
              </Pressable>
            );
          })}
        </View>
        <ErrorBox text={err} />
        {tab === 'overview' ? <Overview it={x} two={!isPhone} own={own} />
          : tab === 'batches' ? <Batches it={x} canDelete={can('finished_goods', 'create')} onChanged={async () => { await load(); setTurn((k) => k + 1); if (onChanged) onChanged(); }} />
            : tab === 'bundling' ? <Bundling row={bun} onBundle={onBundle} />
              : <StockCard it={x} isPhone={isPhone} turn={turn} />}
      </View>
    </ModalShell>
  );
}

const s = StyleSheet.create({
  name: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  sub: { fontSize: 12.5, fontWeight: '500', color: COLORS.grey, marginTop: 1 },
  big: { fontSize: 15, fontWeight: '800', color: COLORS.text, fontVariant: ['tabular-nums'] },
  money: { fontSize: 13.5, fontWeight: '600', color: COLORS.textSoft, fontVariant: ['tabular-nums'] },
  none: { fontSize: 15, fontWeight: '600', color: COLORS.greyLight },
  size: { borderRadius: 8, backgroundColor: COLORS.greyBg, paddingHorizontal: 10, paddingVertical: 4 },
  sizeT: { fontSize: 13, fontWeight: '800', color: COLORS.textSoft },
  view: { flexDirection: 'row', alignItems: 'center', height: 36, paddingHorizontal: 13, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#fff' },
  viewT: { marginLeft: 6, fontSize: 13.5, fontWeight: '800', color: COLORS.primary },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
  tab: { flexDirection: 'row', alignItems: 'center', minHeight: 40, paddingHorizontal: 14, borderRadius: 11, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#fff' },
  tabOn: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  tabT: { marginLeft: 7, fontSize: 13.5, fontWeight: '800', color: COLORS.textSoft },
  say: { flexDirection: 'row', alignItems: 'center', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, marginBottom: 14 },
  sayT: { flex: 1, marginLeft: 10, fontSize: 14, fontWeight: '700' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 14 },
  tile: { flex: 1, minWidth: 130, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 13 },
  tileL: { fontSize: 13, fontWeight: '800' },
  tileV: { fontSize: 27, fontWeight: '900', color: COLORS.text, marginTop: 3, fontVariant: ['tabular-nums'] },
  card: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 14, backgroundColor: '#fff', paddingHorizontal: 16, paddingTop: 14, paddingBottom: 4, marginBottom: 14 },
  cardT: { fontSize: 15, fontWeight: '800', color: COLORS.text, marginBottom: 6 },
  line: { flexDirection: 'row', alignItems: 'center', minHeight: 54, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  lineL: { fontSize: 14, fontWeight: '700', color: COLORS.textSoft },
  lineV: { fontSize: 16, fontWeight: '800', color: COLORS.text, fontVariant: ['tabular-nums'] },
  unit: { fontSize: 12.5, fontWeight: '600', color: COLORS.grey },
  help: { fontSize: 13, fontWeight: '500', color: COLORS.grey, marginBottom: 10 },
  sum: { flexDirection: 'row', borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, backgroundColor: COLORS.surface2, marginBottom: 12 },
  sumC: { flex: 1, paddingHorizontal: 14, paddingVertical: 10 },
  sumV: { fontSize: 17, fontWeight: '800', color: COLORS.text, marginTop: 2, fontVariant: ['tabular-nums'] },
});
