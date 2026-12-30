import React, { useCallback, useEffect, useState } from 'react';
import { View, ScrollView, Pressable, StyleSheet } from 'react-native';
import { Text, Button } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import useDebounce from '../../hooks/useDebounce';
import useLayout from '../../hooks/useLayout';
import PageToolbar from '../../components/PageToolbar';
import StatCard from '../../components/StatCard';
import Badge from '../../components/Badge';
import ModalShell from '../../components/ModalShell';
import LinesTable from '../../components/purchase/LinesTable';
import { ViewTile, ViewTiles, ViewLabel } from '../../components/ViewParts';
import FormField from '../../components/FormField';
import DateField from '../../components/DateField';
import FormRow from '../../components/FormRow';
import SelectField from '../../components/SelectField';
import ConfirmDialog from '../../components/ConfirmDialog';
import OpeningStockModal from '../../components/sales/OpeningStockModal';
import FgStockCardModal from '../../components/sales/FgStockCardModal';
import DataTable, { CellMain, CellSub } from '../../components/ui/DataTable';
import { kgText, pktText, bagText } from '../../sales';
import { COLORS, VIEW, colorFor, money, fmt } from '../../theme';
import { todayStr, DATE_RE, num } from '../../productionUtils';

const kg3 = (n) => `${(Number(n) || 0).toFixed(3)} kg`;
const dmy = (d) => { const m = /(\d{4})-(\d{2})-(\d{2})/.exec(String(d || '')); return m ? `${m[3]}/${m[2]}/${m[1]}` : (d || '–'); };
const PAY = [{ value: 'PENDING', label: 'Pay later' }, { value: 'PAID', label: 'Paid now' }];

// Stock lots of one pack size (oldest first = the order invoices take them).
// An opening-stock lot (no batch) that was never used can be deleted here; packing lots cannot.
function LotsModal({ sku, canDelete, onDismiss, onChanged }) {
  const { toast } = useUi();
  const [del, setDel] = useState(null);   // lot waiting for confirmation
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { setDel(null); setErr(''); }, [sku]);
  const remove = async () => {
    setBusy(true); setErr('');
    try {
      const r = (await api.delete(`/sales/finished-goods/opening/${del.fg_stock_id}`)).data.data;
      toast(`Opening stock of ${fmt(r.quantity)} packets deleted`);
      setDel(null); onChanged && onChanged();
    } catch (x) { setErr(errMsg(x)); setDel(null); }
    setBusy(false);
  };
  const lotsOf = (sku && sku.lots) || [];
  return (
    <>
      <ModalShell visible={!!sku && !del} onDismiss={onDismiss} icon="layers-outline" color={VIEW.main} maxWidth={VIEW.lg}
        title={sku ? `${sku.product_name} · ${sku.packing_size_label}` : 'Batch-wise stock'}
        subtitle={sku ? 'Batch-wise stock, oldest first' : ''}>
        <View>
          {!!sku && (
            <ViewTiles>
              <ViewTile label="In stock" value={pktText(sku.available)} />
              <ViewTile label="Lots" value={fmt(lotsOf.length)} color={COLORS.info} />
            </ViewTiles>
          )}
          <LinesTable rows={lotsOf.map((l) => ({ ...l, id: l.fg_stock_id }))} empty="No batch-wise stock" columns={[
            { key: 'batch_no', label: 'Batch', flex: 1.8, bold: true },
            { key: 'production_date', label: 'Date', flex: 1, render: (l) => dmy(l.production_date) },
            { key: 'from', label: 'From', flex: 1.4, render: (l) => (l.batch_id ? 'Packing' : l.remarks || 'Opening stock') },
            { key: 'available', label: 'Packets', flex: 0.9, align: 'right', bold: true, render: (l) => fmt(l.available) },
            ...(canDelete && lotsOf.some((l) => l.deletable) ? [{ key: 'del', label: ' ', width: 56, align: 'right', render: (l) => (!l.deletable ? ' ' : (
              <Pressable onPress={() => setDel(l)} accessibilityRole="button" accessibilityLabel="Delete opening stock" hitSlop={6}
                style={({ hovered }) => [s.delBtn, hovered && { backgroundColor: COLORS.dangerBg }]}>
                <MCI name="trash-can-outline" size={17} color={COLORS.danger} />
              </Pressable>
            )) }] : []),
          ]} />
          {!!err && <Text style={[s.sub, { color: COLORS.danger, marginTop: 10 }]}>{err}</Text>}
        </View>
      </ModalShell>
      <ConfirmDialog visible={!!del} title="Delete opening stock?" busy={busy}
        message={del ? `${pktText(del.available)} of opening stock will be removed. Only stock that was never sold or sent to a stall can be deleted.` : ''}
        confirmText="Delete" onConfirm={remove} onCancel={() => setDel(null)} />
    </>
  );
}
function BundleEntriesModal({ row, onDismiss }) {
  const batches = (row && row.batches) || [];
  const entries = (row && row.entries) || [];
  const ST = { READY: ['grey', 'Not bundled'], BUNDLING: ['warn', 'Bundling'], BUNDLED: ['ok', 'Bundled'] };
  return (
    <ModalShell visible={!!row} onDismiss={onDismiss} icon="history" color={VIEW.main} maxWidth={VIEW.lg}
      title={row ? `${row.product_name} · ${row.packing_size_label}` : 'Bundling history'}
      subtitle={row ? 'Batch-wise bundling history' : ''}>
      <View>
        {!!row && !batches.length && <Text style={s.sub}>No packed batches.</Text>}
        {batches.map((b) => {
          const list = entries.filter((e) => e.batch_id === b.batch_id);
          return (
            <View key={b.batch_id} style={s.bBox}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={s.lotT}>{b.batch_no}</Text>
                <Badge tone={ST[b.status][0]} text={ST[b.status][1]} />
              </View>
              <View style={{ height: 8 }} />
              <ViewTiles>
                {[
                  ['Packed', `${fmt(b.packed_pcs)} pkts`, VIEW.main],
                  ['Bundled', `${fmt(b.bundled_pcs)} pkts`, COLORS.green],
                  ['To stalls', `${fmt(Math.min(b.stall_pcs || 0, Math.max(b.packed_pcs - b.bundled_pcs, 0)))} pkts`, COLORS.info],
                  ['Pending', `${fmt(b.left_pcs)} pkts`, b.left_pcs > 0 ? COLORS.danger : COLORS.textSoft],
                  ['Bags made', fmt(b.bags), COLORS.info],
                  ['Per bag', row.pcs_per_bundle ? `${fmt(row.pcs_per_bundle)} pkts` : 'Not set', VIEW.main],
                                    ['Sold', `${fmt(b.sold_pcs || 0)} pkts`, COLORS.primary],
                ].map(([label, value, color]) => <ViewTile key={label} label={label} value={value} color={color} />)}
              </ViewTiles>
              {(b.sales || []).length > 0 && (
                <>
                  <ViewLabel text="Sales" icon="truck-outline" style={{ marginTop: 8 }} />
                  <LinesTable rows={b.sales.map((z) => ({ ...z, id: z.invoice_id }))} columns={[
                    { key: 'invoice_date', label: 'Date', flex: 0.9, render: (z) => dmy(z.invoice_date) },
                    { key: 'invoice_no', label: 'Invoice', flex: 1.3, bold: true },
                    { key: 'customer_name', label: 'Customer', flex: 1.7 },
                    { key: 'order_no', label: 'Order', flex: 1.2 },
                    { key: 'qty', label: 'Packets', flex: 0.8, align: 'right', bold: true, render: (z) => fmt(z.qty) },
                  ]} />
                </>
              )}
              <ViewLabel text="Bundling entries" icon="package-variant" style={{ marginTop: 14 }} />
              <LinesTable rows={list} empty="No bundling entries yet" columns={[
                { key: 'bundle_date', label: 'Date', flex: 0.9, render: (e) => dmy(e.bundle_date) },
                { key: 'bundle_count', label: 'Bags', flex: 1, bold: true, render: (e) => `${fmt(e.bundle_count)} × ${fmt(e.pcs_per_bundle)}` },
                { key: 'bag_weights', label: 'Bag weight (kg)', flex: 1.6, render: (e) => (
                  <View>
                    <Text style={{ fontSize: 13.5, color: COLORS.textSoft }}>{e.bag_weights || 'Not entered'}</Text>
                    <Text style={s.sub}>{`Expected ${kg3(e.expected_weight_kg)}${e.bag_weights ? ` · diff ${e.difference_kg > 0 ? '+' : ''}${e.difference_kg}` : ''}`}</Text>
                  </View>
                ) },
                { key: 'operator_name', label: 'By', flex: 1.1 },
                { key: 'total_pcs', label: 'Packets', flex: 0.8, align: 'right', bold: true, render: (e) => fmt(e.total_pcs) },
              ]} />
            </View>
          );
        })}
      </View>
    </ModalShell>
  );
}
function Act({ icon, label, onPress, block }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
      style={({ hovered }) => [s.act, block && s.actBlock, hovered && { borderColor: COLORS.primary, backgroundColor: COLORS.primarySoft }]}>
      <MCI name={icon} size={15} color={COLORS.primary} />
      <Text style={s.actT}>{label}</Text>
    </Pressable>
  );
}

// Give remaining masala (kg) to the canteen for an amount
function SellLooseModal({ row, onDismiss, onSaved }) {
  const EMPTY = { sale_date: todayStr(), given_to: '', given_contact: '', quantity_kg: '', rate_per_kg: '', payment_status: 'PENDING', remarks: '' };
  const [f, setF] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (v) => { setF((p) => ({ ...p, [k]: v })); setErrors((p) => (p[k] ? { ...p, [k]: undefined } : p)); };
  useEffect(() => { if (row) { setF({ ...EMPTY, sale_date: todayStr() }); setErrors({}); setErr(''); setSaving(false); } }, [row]);

  const qty = num(f.quantity_kg);
  const rate = num(f.rate_per_kg);
  const amount = Math.round(qty * rate * 100) / 100;

  const submit = async () => {
    const e = {};
    if (!DATE_RE.test(f.sale_date)) e.sale_date = 'Use YYYY-MM-DD';
    if (!f.given_to.trim()) e.given_to = 'Enter who it is given to';
    if (!(qty > 0)) e.quantity_kg = 'Enter the kg given';
    else if (row && qty > row.balance_kg + 0.0005) e.quantity_kg = `Only ${kg3(row.balance_kg)} is left`;
    if (!(rate > 0)) e.rate_per_kg = 'Enter the rate per kg';
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true); setErr('');
    try {
      const r = await api.post(`/sales/finished-goods/loose/${row.id}/sell`, {
        sale_date: f.sale_date, given_to: f.given_to.trim(), given_contact: f.given_contact.trim(), quantity_kg: f.quantity_kg, rate_per_kg: f.rate_per_kg, payment_status: f.payment_status, remarks: f.remarks.trim(),
      });
      setSaving(false);
      onSaved(r.data.data);
    } catch (x) { setErr(errMsg(x)); setSaving(false); }
  };

  return (
    <ModalShell visible={!!row} onDismiss={onDismiss} busy={saving} icon="silverware-fork-knife" maxWidth={520}
      title="Give remaining masala" subtitle={row ? `${row.product_name} · ${row.batch_no} · balance ${kg3(row.balance_kg)}` : ''}
      footer={(
        <View style={{ flexDirection: 'row' }}>
          <Button mode="outlined" onPress={onDismiss} disabled={saving} textColor={COLORS.text} style={{ borderRadius: 10, borderColor: COLORS.border, marginRight: 10 }}>Cancel</Button>
          <Button mode="contained" onPress={submit} loading={saving} disabled={saving} buttonColor={COLORS.green} style={{ borderRadius: 10 }} icon="check">Save</Button>
        </View>
      )}>
      <View>
        <FormRow>
          <FormField label="Given to (name) *" value={f.given_to} onChangeText={set('given_to')} error={errors.given_to} maxLength={100} />
          <FormField label="Phone / details" value={f.given_contact} onChangeText={set('given_contact')} maxLength={100} />
        </FormRow>
        <FormRow>
          <DateField label="Date *" value={f.sale_date} onChangeText={set('sale_date')} error={errors.sale_date} />
          <FormField label="Quantity (kg) *" numeric value={f.quantity_kg} onChangeText={set('quantity_kg')} error={errors.quantity_kg}
            hint={row ? `Up to ${kg3(row.balance_kg)}` : undefined} />
        </FormRow>
        <FormRow>
          <FormField label="Rate per kg (₹) *" numeric value={f.rate_per_kg} onChangeText={set('rate_per_kg')} error={errors.rate_per_kg} />
          <FormField label="Amount (₹)" numeric value={amount > 0 ? String(amount) : ''} disabled hint="Quantity × rate" />
        </FormRow>
        <SelectField label="Payment" value={f.payment_status} options={PAY} onChange={set('payment_status')} />
        <FormField label="Remarks" value={f.remarks} onChangeText={set('remarks')} maxLength={255} />
        {!!err && (
          <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.dangerBg, borderRadius: 10, padding: 10, marginTop: 8 }}>
            <MCI name="alert-circle" size={16} color={COLORS.danger} />
            <Text style={{ color: COLORS.danger, marginLeft: 8, flex: 1, fontWeight: '600' }}>{err}</Text>
          </View>
        )}
      </View>
    </ModalShell>
  );
}
// Stock card of one remaining masala batch (kg)
function LooseStockCardModal({ row, onDismiss }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    setD(null); setErr('');
    if (row) api.get(`/sales/finished-goods/loose/${row.id}/ledger`).then((r) => setD(r.data.data)).catch((e) => setErr(errMsg(e)));
  }, [row]);
  const ref = (x) => (x.type === 'IN' ? (row ? row.batch_no : '')
    : [`${money(x.rate_per_kg)}/kg = ${money(x.amount)}`, x.payment_status === 'PAID' ? 'Paid' : 'Pending', x.remarks, x.entered_by_name].filter(Boolean).join(' · '));
  return (
    <ModalShell visible={!!row} onDismiss={onDismiss} icon="book-open-outline" color={VIEW.main} maxWidth={VIEW.lg}
      title={row ? `${row.product_name} · ${row.batch_no}` : 'Stock card'} subtitle="remaining masala stock card (kg)">
      <View>
        {!!err && <Text style={{ color: COLORS.danger }}>{err}</Text>}
        {!d && !err && <Text style={s.sub}>Loading…</Text>}
        {!!d && (
          <>
            <ViewTiles>
              <ViewTile label="Available" value={kg3(d.received)} color={COLORS.ok} />
              <ViewTile label="Sold kg" value={kg3(d.issued)} color={COLORS.danger} />
              <ViewTile label="Balance" value={kg3(d.closing)} />
            </ViewTiles>
            <LinesTable rows={d.items.map((x) => ({ ...x, id: x.key }))} columns={[
              { key: 'purpose', label: 'Purpose · ref', flex: 2.2, render: (x) => (
                <View><Text style={s.lotT}>{x.purpose}</Text><Text style={s.sub} numberOfLines={2}>{ref(x)}</Text></View>
              ) },
              { key: 'txn_date', label: 'Date', flex: 0.9, render: (x) => dmy(x.txn_date) },
              { key: 'received_qty', label: 'Available', flex: 0.9, align: 'right', render: (x) => (x.received_qty ? kg3(x.received_qty) : ''), color: () => COLORS.ok },
              { key: 'issue_qty', label: 'Sold kg', flex: 0.9, align: 'right', render: (x) => (x.issue_qty ? kg3(x.issue_qty) : ''), color: () => COLORS.danger },
              { key: 'balance', label: 'Balance', flex: 0.9, align: 'right', bold: true, render: (x) => kg3(x.balance) },
            ]} />
          </>
        )}
      </View>
    </ModalShell>
  );
}
// Every handover of one batch's remaining masala, with "Mark paid" for pay-later sales
// Every handover of one batch's remaining masala, with "Mark paid" for pay-later sales
function LooseHistoryModal({ row, canEdit, onDismiss, onChanged, onGive }) {
  const { toast } = useUi();
  const [busyId, setBusyId] = useState(null);
  const pay = async (sale) => {
    setBusyId(sale.id);
    try { await api.post(`/sales/finished-goods/loose-sales/${sale.id}/paid`); toast(`${money(sale.amount)} marked as paid`); onChanged(); }
    catch (e) { toast(errMsg(e)); }
    setBusyId(null);
  };
  return (
    <ModalShell visible={!!row} onDismiss={onDismiss} icon="history" color={VIEW.main} maxWidth={VIEW.lg}
      title={row ? `${row.product_name} · ${row.batch_no}` : 'History'}
      subtitle={row ? `Received on ${dmy(row.received_on)} · balance ${kg3(row.balance_kg)}` : ''}>
      <View>
        {!!row && canEdit && row.balance_kg > 0.0005 && (
          <View style={{ flexDirection: 'row', marginBottom: 8 }}><Act icon="account-arrow-right-outline" label="Give masala to someone" onPress={() => onGive(row)} /></View>
        )}
        {!!row && (
          <>
            <ViewTiles>
              <ViewTile label="Given" value={kg3(row.sold_kg)} color={COLORS.info} />
              <ViewTile label="Amount" value={money(row.sold_amount)} />
              <ViewTile label="Pending" value={money(row.pending_amount)} color={row.pending_amount > 0 ? COLORS.danger : COLORS.ok} />
            </ViewTiles>
            <LinesTable rows={row.sales} empty="Nothing given out yet" columns={[
              { key: 'given_to', label: 'Given to', flex: 1.8, render: (x) => (
                <View>
                  <Text style={s.lotT}>{x.given_to || 'Canteen'}</Text>
                  <Text style={s.sub} numberOfLines={2}>{[dmy(x.sale_date), x.given_contact, x.remarks].filter(Boolean).join(' · ')}</Text>
                </View>
              ) },
              { key: 'quantity_kg', label: 'Qty', flex: 0.8, align: 'right', render: (x) => kg3(x.quantity_kg) },
              { key: 'rate_per_kg', label: 'Rate / kg', flex: 0.9, align: 'right', render: (x) => money(x.rate_per_kg) },
              { key: 'amount', label: 'Amount', flex: 1, align: 'right', bold: true, render: (x) => money(x.amount) },
              { key: 'payment', label: 'Payment', flex: 1.4, render: (x) => (x.payment_status === 'PAID' ? <Badge tone="ok" text={`Paid ${dmy(x.paid_on)}`} /> : (
                <View style={{ alignItems: 'flex-start' }}>
                  <Badge tone="danger" text="Pending" />
                  {canEdit && <View style={{ marginTop: 4, marginLeft: -6 }}><Act icon="check" label={busyId === x.id ? 'Saving…' : 'Mark paid'} onPress={busyId ? undefined : () => pay(x)} /></View>}
                </View>
              )) },
            ]} />
          </>
        )}
      </View>
    </ModalShell>
  );
}
export default function FinishedGoodsScreen() {
  const { can } = useAuth();
  const { toast } = useUi();
  const { isPhone } = useLayout();
  const canCreate = can('finished_goods', 'create');
  const [tab, setTab] = useState('packed');
  const [search, setSearch] = useState('');
  const dSearch = useDebounce(search, 400);
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [lotsId, setLotsId] = useState(null);   // pack size whose batch-wise stock is open (re-read after a delete)
  const [ledger, setLedger] = useState(null);
  const [opening, setOpening] = useState(null); // { packingRateId } when the popup is open
  const [sell, setSell] = useState(null);       // remaining masala row being given to the canteen
  const [histId, setHistId] = useState(null);   // remaining masala row whose history is shown
  const [card, setCard] = useState(null);       // remaining masala row whose stock card is shown
    const [bunKey, setBunKey] = useState(null);   // bundling row (batch:pack size) whose entries are open
  // sync = first post any packing entry that is not in stock yet (packing -> finished goods), then read the stock
  const load = useCallback(async (sync = false) => {
    if (sync) { try { await api.post('/sales/finished-goods/sync-packing'); } catch (e) { /* the list below still loads */ } }
    try { setD((await api.get('/sales/finished-goods', { params: { search: dSearch || undefined } })).data.data); setError(''); }
    catch (e) { setError(errMsg(e)); }
  }, [dSearch]);
  useFocusEffect(useCallback(() => { load(true); }, [load]));
  const refresh = async () => { setRefreshing(true); await load(true); setRefreshing(false); };

  // Semiya and Asafoetida have their own tabs (stock card only, no batch-wise stock). Everything else stays under Packed.
  const packTab = tab === 'packed' || tab === 'semiya' || tab === 'asafoetida';


  const boxTab = tab === 'asafoetida';
const otherTab = tab === 'semiya' || boxTab;
const qtyText = (n) => (boxTab ? `${fmt(n)} ${Number(n) === 1 ? 'box' : 'boxes'}` : pktText(n));
const sum = (k) => rows.reduce((a, i) => a + (Number(i[k]) || 0), 0);

  const rows = d ? d.items.filter((i) => (i.is_semiya ? 'semiya' : i.is_asafoetida ? 'asafoetida' : 'packed') === tab) : [];
  const loose = (d && d.loose) || { items: [], totals: { balance_kg: 0, sold_amount: 0, pending_amount: 0 } };
    const bun = (d && d.bundled) || { items: [], totals: { bags: 0, bundled_pcs: 0, left_pcs: 0, bundled_kg: 0 } };

  const histRow = histId ? loose.items.find((x) => x.id === histId) || null : null;
  
  const bunSel = bunKey ? bun.items.find((x) => `${x.batch_id}:${x.packing_rate_id}` === bunKey) || null : null;
    /* ---------- packed tab ---------- */
  const stateBadge = (it) => (it.shortage > 0 ? <Badge tone="danger" text={`Short ${fmt(it.shortage)}`} />
    : it.bundled_available > 0 ? <Badge tone="ok" text="In stock" /> : <Badge tone="grey" text="Empty" />);
  // the table has many columns, so its buttons are short; Excel / PDF always hold every column, also the ones a narrow screen hides
  const bunOf = (it) => bun.items.find((x) => x.packing_rate_id === it.packing_rate_id);
  const actions = (it, block) => (
    <View style={[s.acts, block && { justifyContent: 'flex-start', flexWrap: 'wrap' }]}>
      {!it.is_asafoetida && !it.is_semiya && <Act icon="layers-outline" label={block ? `Batch-wise stock (${it.lots.length})` : `Batches (${it.lots.length})`} onPress={() => setLotsId(it.packing_rate_id)} block={block} />}
      {!!bunOf(it)?.entries.length && (
        <Act icon="package-variant" label={`Details (${bunOf(it).entries.length})`} block={block}
          onPress={() => setBunKey(`${bunOf(it).batch_id}:${it.packing_rate_id}`)} />
      )}
      <Act icon="book-open-outline" label="Stock card" onPress={() => setLedger(it)} block={block} />
    </View>
  );

  // the packets that can be sold, also read as bags. "+ N in bundling" = packed but not bundled yet, not part of the total.
  const columns = [
    { key: 'product_name', title: 'Product · pack', flex: 2.4, strong: true, render: (it) => `${it.product_name} · ${it.packing_size_label}`, exportText: (it) => `${it.product_name} · ${it.packing_size_label}` },
    { key: 'pcs_per_bundle', title: 'Packets/bag', width: 112, align: 'right', mono: true, sort: (it) => it.pcs_per_bundle, render: (it) => (it.pcs_per_bundle ? fmt(it.pcs_per_bundle) : 'Bag size not set'), color: (it) => (it.pcs_per_bundle ? COLORS.textSoft : COLORS.warn) },
    { key: 'full_bags', title: 'Full bags', width: 94, align: 'right', mono: true, sort: (it) => it.full_bags, render: (it) => (it.full_bags === null ? '' : fmt(it.full_bags)) },
    { key: 'available', title: 'Total packets', width: 128, align: 'right', sort: (it) => Number(it.bundled_available) || 0, exportText: (it) => String(it.bundled_available), render: (it) => (
      <CellSub align="right" text={fmt(it.bundled_available)} sub={it.loose_pkts > 0 ? `+ ${fmt(it.loose_pkts)} in bundling` : undefined} />
    ) },
    { key: 'sellable_kg', title: 'Total kg', width: 92, align: 'right', mono: true, sort: (it) => it.sellable_kg, render: (it) => fmt(it.sellable_kg), exportText: (it) => String(it.sellable_kg) },
    { key: 'produced', title: 'Made', width: 80, hideBelow: 1500, align: 'right', mono: true, sort: (it) => Number(it.produced) || 0, render: (it) => fmt(it.produced) },
    { key: 'sold', title: 'Sold', width: 80, hideBelow: 1300, align: 'right', mono: true, sort: (it) => Number(it.sold) || 0, render: (it) => fmt(it.sold) },
    { key: 'at_stalls', title: 'At stalls', width: 96, hideBelow: 1600, align: 'right', mono: true, sort: (it) => Number(it.at_stalls) || 0, render: (it) => fmt(it.at_stalls), color: (it) => (Number(it.at_stalls) > 0 ? COLORS.info : COLORS.textSoft) },
    { key: 'order_demand', title: 'Orders need', width: 116, hideBelow: 1200, align: 'right', mono: true, sort: (it) => Number(it.order_demand) || 0, render: (it) => fmt(it.order_demand), color: (it) => (it.shortage > 0 ? COLORS.danger : COLORS.textSoft) },
{ key: 'stock_value', title: 'Value', width: 112, hideBelow: 1410, align: 'right', mono: true, sort: (it) => Number(it.stock_value) || 0, render: (it) => money(it.stock_value) },    { key: 'state', title: 'Status', width: 112, sort: (it) => (it.shortage > 0 ? 0 : it.available > 0 ? 2 : 1), render: stateBadge },
        { key: 'actions', title: '', width: 350, align: 'right', sort: false, render: (it) => actions(it, false) },
  ];

  const shownColumns = columns
  .filter((c) => !(otherTab && ['pcs_per_bundle', 'full_bags', 'stock_value'].includes(c.key)))
    .map((c) => (boxTab && c.key === 'available' ? { ...c, title: 'Total boxes' } : c));
  /* ---------- remaining masala tab ---------- */
  const looseBadge = (it) => (it.balance_kg > 0.0005 ? <Badge tone="ok" text="In stock" /> : <Badge tone="grey" text="All given" />);
  const looseActions = (it, block) => (
    <View style={[s.acts, block && { justifyContent: 'flex-start', flexWrap: 'wrap' }]}>
      <Act icon="history" label={`History (${it.sales.length})`} onPress={() => setHistId(it.id)} block={block} />
      <Act icon="book-open-outline" label="Stock card" onPress={() => setCard(it)} block={block} />
      {canCreate && it.balance_kg > 0.0005 && <Act icon="silverware-fork-knife" label="Give masala" onPress={() => setSell(it)} block={block} />}
    </View>
  );
  const looseColumns = [
    { key: 'product_name', title: 'Product · batch', flex: 2.4, render: (it) => (
      <CellMain title={it.product_name} sub={`${it.batch_no} · received ${dmy(it.received_on)}`} letter={it.product_name.trim().charAt(0).toUpperCase()} color={colorFor(it.product_name)} />
    ) },
    { key: 'quantity_kg', title: 'Available', flex: 1, align: 'right', mono: true, sort: (it) => it.quantity_kg, render: (it) => kg3(it.quantity_kg) },
    { key: 'sold_kg', title: 'Sold kg', flex: 1, align: 'right', mono: true, sort: (it) => it.sold_kg, render: (it) => kg3(it.sold_kg) },
    { key: 'balance_kg', title: 'Balance', flex: 1, align: 'right', mono: true, sort: (it) => it.balance_kg, render: (it) => kg3(it.balance_kg) },
    { key: 'sold_amount', title: 'Amount', flex: 1, align: 'right', mono: true, sort: (it) => it.sold_amount, render: (it) => money(it.sold_amount) },
    { key: 'pending_amount', title: 'Pending', flex: 1, align: 'right', mono: true, sort: (it) => it.pending_amount, render: (it) => money(it.pending_amount), color: (it) => (it.pending_amount > 0 ? COLORS.danger : COLORS.textSoft) },
    { key: 'state', title: 'Status', flex: 1, sort: false, render: looseBadge },
    { key: 'actions', title: '', flex: canCreate ? 3.8 : 2.4, align: 'right', sort: false, render: (it) => looseActions(it, false) },  ];
   /* ---------- bundling tab ---------- */
  const BUN = { READY: ['grey', 'Not bundled'], BUNDLING: ['warn', 'Bundling'], BUNDLED: ['ok', 'Bundled'] };
  const bunBadge = (it) => <Badge tone={BUN[it.status][0]} text={BUN[it.status][1]} />;
    const bunActions = (it, block) => (
    <View style={[s.acts, block && { justifyContent: 'flex-start', flexWrap: 'wrap' }]}>
      <Act icon="history" label={`History (${it.entries.length})`} onPress={() => setBunKey(`${it.batch_id}:${it.packing_rate_id}`)} block={block} />
            </View>
  );
  const bundledColumns = [
    { key: 'product_name', title: 'Product · pack', flex: 2.4, render: (it) => (
      <CellMain title={`${it.product_name} · ${it.packing_size_label}`} sub={it.pcs_per_bundle ? `${fmt(it.pcs_per_bundle)} packets per bag` : 'Bag size not set'}
        letter={it.product_name.trim().charAt(0).toUpperCase()} color={colorFor(it.product_name)} />
    ) },
   { key: 'left_pcs', title: 'Need to bundle', flex: 1, align: 'right', mono: true, sort: (it) => it.left_pcs, render: (it) => `${fmt(it.left_pcs)} pkts`, color: () => COLORS.danger },
    { key: 'bags', title: 'Bags made', flex: 0.8, align: 'right', mono: true, sort: (it) => it.bags, render: (it) => fmt(it.bags) },
    { key: 'bundled_pcs', title: 'Packets bundled', flex: 1, align: 'right', mono: true, sort: (it) => it.bundled_pcs, render: (it) => fmt(it.bundled_pcs) },
    { key: 'state', title: 'Status', flex: 1, sort: false, render: bunBadge },
        { key: 'actions', title: '', flex: 1.8, align: 'right', sort: false, render: (it) => bunActions(it, false) },
  ];
 
  const cards = tab === 'bundled'
    ? d && [
      ['tray-arrow-down', COLORS.green, fmt(bun.totals.left_pcs), 'Packets to bundle'],
      ['view-grid-outline', COLORS.info, String(bun.items.filter((i) => i.left_pcs > 0).length), 'Pack sizes to bundle'],
    ['layers-outline', '#A8670A', String(new Set(bun.items.flatMap((i) => i.batches.filter((b) => b.left_pcs > 0).map((b) => b.batch_id))).size), 'Batches waiting'],
['timer-sand', COLORS.danger, String(bun.items.filter((i) => i.left_pcs > 0 && i.bags === 0).length), 'Pack sizes not bundled'],    ]
       
    : otherTab
      ? d && [
        ['package-variant-closed', '#A8670A', fmt(sum('bundled_available')), boxTab ? 'Boxes in stock' : 'Packets in stock'],
        ['tray-arrow-down', COLORS.info, fmt(sum('produced')), boxTab ? 'Boxes received' : 'Packets received'],
        ['cart-arrow-up', COLORS.green, fmt(sum('sold')), boxTab ? 'Boxes sold' : 'Packets sold'],
        ['clipboard-list-outline', COLORS.danger, fmt(sum('order_demand')), boxTab ? 'Boxes pending to sell' : 'Packets pending to sell'],

      ]

: tab === 'packed'
      ? d && [
        ['package-variant-closed', '#A8670A', fmt(rows.reduce((a, i) => a + (Number(i.bundled_available) || 0), 0)), 'Bundled packets in stock'],
        ['factory', COLORS.info, fmt(rows.reduce((a, i) => a + (Number(i.packed_in) || 0), 0)), 'Packets made from packing'],
        ['cart-arrow-up', COLORS.green, fmt(rows.reduce((a, i) => a + (Number(i.sold) || 0), 0)), 'Packets sold'],
        ['view-grid-outline', COLORS.info, String(rows.filter((i) => Number(i.bundled_available) > 0).length), 'Pack sizes in stock'],
        ['clipboard-list-outline', '#A8670A', fmt(rows.reduce((a, i) => a + (Number(i.order_demand) || 0), 0)), 'Packets pending to sell'],
      ]
      : null;

  const kpis = cards && (
    <ScrollView horizontal={isPhone} showsHorizontalScrollIndicator={false} contentContainerStyle={!isPhone && { flex: 1 }} style={{ marginTop: isPhone ? 10 : 18, flexGrow: 0 }}>
      <View style={{ flexDirection: 'row', flex: isPhone ? undefined : 1 }}>
        {cards.map(([icon, color, value, label], i) => (
          <View key={label} style={[isPhone ? { width: 170 } : { flex: 1 }, i > 0 && { marginLeft: 12 }]}>
            <StatCard compact={isPhone} icon={icon} color={color} value={value} label={label} />
          </View>
        ))}
      </View>
    </ScrollView>
  );

  const tabs = (
    <View style={s.tabs}>
      {[{ value: 'packed', label: 'Bundled packets', icon: 'package-variant-closed' },
      { value: 'bundled', label: 'Need to bundle', icon: 'package-variant' }, { value: 'semiya', label: 'Semiya', icon: 'noodles' }, { value: 'asafoetida', label: 'Asafoetida', icon: 'label-outline' }, { value: 'loose', label: 'Remaining masala', icon: 'scale' }].map((x) => {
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
  );

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <PageToolbar icon="warehouse" title="Finished Goods"
        desc={tab === 'packed' ? 'Packed stock per pack size. Packing adds to it, invoices take it out (oldest first).'
          : tab === 'bundled' ? 'Packets bundled into bags, per pack size. Left to bundle = packed minus bundled.'
          : tab === 'semiya' ? 'Semiya packs received from vendors.' : tab === 'asafoetida' ? 'Labelled Asafoetida packs.' : 'Masala left after packing (kg). Note who it is given to, with the amount.'}
        search={search} onSearch={setSearch} placeholder={packTab || tab === 'bundled' ? 'Search product' : 'Search product / batch'}
                actions={packTab && canCreate ? <View style={{ marginRight: 10 }}><Act icon="plus" label="Opening stock" onPress={() => setOpening({})} /></View> : null}>
        {tabs}
        {kpis}
      </PageToolbar>

      {packTab ? (
        <DataTable columns={shownColumns} data={rows} keyExtractor={(it) => String(it.packing_rate_id)} noun="pack size"
          loading={!d && !error} error={error} onRetry={load} refreshing={refreshing} onRefresh={refresh}
          emptyIcon="warehouse" emptyTitle="No pack sizes" emptyMessage="Add a product size & MRP in Product & MRP first."
          card={(it) => ({
            letter: it.product_name.trim().charAt(0).toUpperCase(), color: colorFor(it.product_name),
            title: `${it.product_name} · ${it.packing_size_label}`,
            right: qtyText(it.bundled_available), rightSub: it.loose_pkts > 0 ? `+ ${fmt(it.loose_pkts)} in bundling` : undefined,
            meta: [
              otherTab
                ? { icon: 'weight-kilogram', text: kgText(it.sellable_kg) }
                : { icon: 'package-variant', text: it.pcs_per_bundle ? `${bagText(it.bundled_available, it.pcs_per_bundle)}  ·  ${fmt(it.pcs_per_bundle)} per bag  ·  ${kgText(it.sellable_kg)}` : `Bag size not set  ·  ${kgText(it.sellable_kg)}`, color: it.pcs_per_bundle ? undefined : COLORS.warn },
              { icon: 'factory', text: `Made ${qtyText(it.produced)}  ·  Sold ${qtyText(it.sold)}  ·  At stalls ${qtyText(it.at_stalls)}` },
              { icon: 'clipboard-list-outline', text: `Orders need ${qtyText(it.order_demand)}`, color: it.shortage > 0 ? COLORS.danger : undefined },
              { icon: 'currency-inr', text: `Value ${money(it.stock_value)}` },
              it.shortage > 0 ? { icon: 'alert-outline', text: `${qtyText(it.shortage)} more needed for accepted orders.`, color: COLORS.danger, lines: 3 } : null,
              <View key="a" style={{ marginTop: 6 }}>{actions(it, true)}</View>,
            ],
            badges: [stateBadge(it)],
          })} />
                  ) : tab === 'bundled' ? (
        <DataTable columns={bundledColumns} data={bun.items.filter((i) => i.left_pcs > 0)} keyExtractor={(it) => `${it.batch_id}:${it.packing_rate_id}`} noun="pack size"
          loading={!d && !error} error={error} onRetry={load} refreshing={refreshing} onRefresh={refresh}
          emptyIcon="package-variant" emptyTitle="Nothing bundled yet" emptyMessage="Packets appear here once they are packed. Bundle them from Production > Bundling."
       card={(it) => ({
  letter: it.product_name.trim().charAt(0).toUpperCase(), color: colorFor(it.product_name),
  title: `${it.product_name} · ${it.packing_size_label}`,
  right: `${fmt(it.bags)} bags`, rightSub: `${fmt(it.bundled_pcs)} packets`,
  meta: [
    <View key="a" style={{ marginTop: 6 }}>{bunActions(it, true)}</View>,
  ],
  badges: [bunBadge(it)],
})}
          />
    
        ) : (       
         <DataTable columns={looseColumns} data={loose.items} keyExtractor={(it) => String(it.id)} noun="remaining masala entry" nounPlural="remaining masala entries"
          loading={!d && !error} error={error} onRetry={load} refreshing={refreshing} onRefresh={refresh}
          emptyIcon="scale" emptyTitle="No remaining masala" emptyMessage="Masala left after packing appears here when a batch is completed."
          card={(it) => ({
            letter: it.product_name.trim().charAt(0).toUpperCase(), color: colorFor(it.product_name),
            title: it.product_name, subtitle: `${it.batch_no} · received ${dmy(it.received_on)}`,
            right: kg3(it.balance_kg), rightSub: 'balance',
            meta: [
              { icon: 'scale', text: `Available  ${kg3(it.quantity_kg)}  ·  Sold  ${kg3(it.sold_kg)}` },
              { icon: 'currency-inr', text: `Amount ${money(it.sold_amount)}  ·  Pending ${money(it.pending_amount)}`, color: it.pending_amount > 0 ? COLORS.danger : undefined },
              <View key="a" style={{ marginTop: 6 }}>{looseActions(it, true)}</View>,
            ],
            badges: [looseBadge(it)],
          })} />
      )}

      <LotsModal sku={lotsId && d ? d.items.find((x) => x.packing_rate_id === lotsId) || null : null} canDelete={canCreate}
        onDismiss={() => setLotsId(null)} onChanged={() => load()} />
      <FgStockCardModal sku={ledger} onDismiss={() => setLedger(null)} />
      <OpeningStockModal visible={!!opening} packingRateId={opening?.packingRateId} onDismiss={() => setOpening(null)}
        onSaved={(r) => { setOpening(null); load(); toast(`${r.quantity} packets added to stock`); }} />
      <SellLooseModal row={sell} onDismiss={() => setSell(null)}
        onSaved={(r) => { setSell(null); load(); toast(`${kg3(r.quantity_kg)} given to ${r.given_to} for ${money(r.amount)}`); }} />
      <LooseHistoryModal row={histRow} canEdit={canCreate} onDismiss={() => setHistId(null)} onChanged={load} onGive={(r) => { setHistId(null); setSell(r); }} />
    
          <LooseStockCardModal row={card} onDismiss={() => setCard(null)} />
              <BundleEntriesModal row={bunSel} onDismiss={() => setBunKey(null)} />
    </View>
  );
}

const s = StyleSheet.create({
  sub: { fontSize: 12.5, fontWeight: '500', color: COLORS.grey, marginTop: 1 },
  delBtn: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginLeft: 8 },
  lot: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  lotIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: COLORS.greyBg, alignItems: 'center', justifyContent: 'center' },
  lotT: { fontSize: 13.5, fontWeight: '700', color: COLORS.text, fontVariant: ['tabular-nums'] },
  acts: { flexDirection: 'row', justifyContent: 'flex-end' },
  act: { flexDirection: 'row', alignItems: 'center', height: 32, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#fff', marginLeft: 6, marginVertical: 2 },
  actBlock: { marginLeft: 0, marginRight: 6, height: 36 },
  actT: { marginLeft: 5, fontSize: 12.5, fontWeight: '700', color: COLORS.primary },
  tabs: { flexDirection: 'row', marginTop: 14, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  tab: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, height: 40, marginBottom: -1, borderBottomWidth: 2, borderBottomColor: 'transparent', borderTopLeftRadius: 8, borderTopRightRadius: 8 },
  tabOn: { borderBottomColor: COLORS.primary },
  tabText: { marginLeft: 7, fontSize: 14, fontWeight: '700', color: COLORS.grey },
  tile: { flex: 1, borderWidth: 1, borderColor: COLORS.border, borderRadius: 10, padding: 10, backgroundColor: COLORS.surface2 },
  tileL: { fontSize: 11, fontWeight: '700', color: COLORS.grey },
  tileV: { fontSize: 15, fontWeight: '800', marginTop: 3 },
   head: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  headT: { fontSize: 11, fontWeight: '700', color: COLORS.grey },
  num: { width: 86, textAlign: 'right', fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'] },

  hBox: { flexDirection: 'row', borderWidth: 1, borderColor: COLORS.border, borderRadius: 10, backgroundColor: COLORS.surface2, marginBottom: 12 },
  hCell: { flex: 1, paddingVertical: 10, paddingHorizontal: 12 },
  hCellLine: { borderLeftWidth: 1, borderLeftColor: COLORS.border },
  hVal: { fontSize: 14, fontWeight: '800', marginTop: 3, fontVariant: ['tabular-nums'] },
    bBox: { borderWidth: 1, borderColor: VIEW.border, borderRadius: 12, padding: 12, marginBottom: 12, backgroundColor: COLORS.surface },
  bStats: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 8, marginHorizontal: -4 },
  bStat: { flexGrow: 1, flexBasis: 110, margin: 4, padding: 10, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface2 },
});