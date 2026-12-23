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
import FormField from '../../components/FormField';
import DateField from '../../components/DateField';
import FormRow from '../../components/FormRow';
import SelectField from '../../components/SelectField';
import ConfirmDialog from '../../components/ConfirmDialog';
import OpeningStockModal from '../../components/sales/OpeningStockModal';
import FgStockCardModal from '../../components/sales/FgStockCardModal';
import DataTable, { CellMain, CellSub } from '../../components/ui/DataTable';
import { kgText, pktText } from '../../sales';
import { COLORS, colorFor, money, fmt } from '../../theme';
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
      <ModalShell visible={!!sku && !del} onDismiss={onDismiss} icon="layers-outline" maxWidth={620}
        title={sku ? `${sku.product_name} · ${sku.packing_size_label}` : 'Batch-wise stock'}
        subtitle={sku ? 'Batch-wise stock, oldest first' : ''}>
        <View>
          {!!sku && !lotsOf.length && <Text style={s.sub}>No batch-wise stock.</Text>}
          {lotsOf.map((l) => (
            <View key={l.fg_stock_id} style={s.lot}>
              <View style={s.lotIcon}><MCI name={l.batch_id ? 'package-variant-closed' : 'warehouse'} size={17} color={COLORS.textSoft} /></View>
              <View style={{ flex: 1, marginLeft: 10, minWidth: 0 }}>
                <Text style={s.lotT} numberOfLines={1}>{l.batch_no}</Text>
                <Text style={s.sub} numberOfLines={1}>{[l.batch_id ? 'From packing' : null, l.production_date, l.remarks].filter(Boolean).join(' · ')}</Text>
              </View>
              <Text style={s.lotT}>{pktText(l.available)}</Text>
              {canDelete && l.deletable && (
                <Pressable onPress={() => setDel(l)} accessibilityRole="button" accessibilityLabel="Delete opening stock" hitSlop={6}
                  style={({ hovered }) => [s.delBtn, hovered && { backgroundColor: COLORS.dangerBg }]}>
                  <MCI name="trash-can-outline" size={17} color={COLORS.danger} />
                </Pressable>
              )}
            </View>
          ))}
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
    <ModalShell visible={!!row} onDismiss={onDismiss} icon="history" maxWidth={720}
      title={row ? `${row.product_name} · ${row.packing_size_label}` : 'Bundling history'}
      subtitle={row ? 'Batch-wise bundling history' : ''}>
      <View>
        {!!row && !batches.length && <Text style={s.sub}>No packed batches.</Text>}
        {batches.map((b) => {
          const list = entries.filter((e) => e.batch_no === b.batch_no);
          return (
            <View key={b.batch_id} style={s.bBox}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={s.lotT}>{b.batch_no}</Text>
                <Badge tone={ST[b.status][0]} text={ST[b.status][1]} />
              </View>
              <View style={s.bStats}>
                {[
                  ['Packed', `${fmt(b.packed_pcs)} pkts`, COLORS.text],
                  ['Bundled', `${fmt(b.bundled_pcs)} pkts`, COLORS.green],
                  ['To stalls (loose)', `${fmt(Math.min(b.stall_pcs || 0, Math.max(b.packed_pcs - b.bundled_pcs, 0)))} pkts`, COLORS.info],
                  ['Pending', `${fmt(b.left_pcs)} pkts`, b.left_pcs > 0 ? COLORS.danger : COLORS.textSoft],
                  ['Bags made', fmt(b.bags), COLORS.info],
                  ['Per bag', row.pcs_per_bundle ? `${fmt(row.pcs_per_bundle)} pkts` : 'Not set', COLORS.text],
                                    ['Sold', `${fmt(b.sold_pcs || 0)} pkts`, COLORS.primary],
                ].map(([label, value, color]) => (
                  <View key={label} style={s.bStat}>
                    <Text style={s.tileL}>{label}</Text>
                    <Text style={[s.tileV, { color }]}>{value}</Text>
                  </View>
                ))}
              </View>
                            {(b.sales || []).map((z) => (
                <View key={`sale-${z.invoice_id}`} style={s.lot}>
                  <View style={s.lotIcon}><MCI name="truck-outline" size={17} color={COLORS.primary} /></View>
                  <View style={{ flex: 1, marginLeft: 10, minWidth: 0 }}>
                    <Text style={s.lotT}>{`Sold · ${row.packing_size_label} · ${z.invoice_no}`}</Text>
                    <Text style={s.sub}>{[dmy(z.invoice_date), z.customer_name, z.order_no].filter(Boolean).join(' · ')}</Text>
                  </View>
                  <Text style={s.lotT}>{`${fmt(z.qty)} pkt`}</Text>
                </View>
              ))}
              {!list.length && <Text style={s.sub}>No bundling entries yet.</Text>}
              {list.map((e) => (
                <View key={e.id} style={s.lot}>
                  <View style={s.lotIcon}><MCI name="package-variant" size={17} color={COLORS.textSoft} /></View>
                  <View style={{ flex: 1, marginLeft: 10, minWidth: 0 }}>
                    <Text style={s.lotT}>{`${dmy(e.bundle_date)} · ${fmt(e.bundle_count)} bag${e.bundle_count === 1 ? '' : 's'} × ${fmt(e.pcs_per_bundle)} packets`}</Text>
                    <Text style={s.sub} numberOfLines={3}>{`Bag weight ${e.bag_weights ? `${e.bag_weights} kg` : 'not entered'} · expected ${kg3(e.expected_weight_kg)}${e.bag_weights ? ` · difference ${e.difference_kg > 0 ? '+' : ''}${e.difference_kg} kg` : ''} · ${e.operator_name || ''}`}</Text>
                  </View>
                  <Text style={s.lotT}>{pktText(e.total_pcs)}</Text>
                </View>
              ))}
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
    <ModalShell visible={!!row} onDismiss={onDismiss} icon="book-open-outline" maxWidth={720}
      title={row ? `${row.product_name} · ${row.batch_no}` : 'Stock card'} subtitle="remaining masala stock card (kg)">
      <View>
        {!!err && <Text style={{ color: COLORS.danger }}>{err}</Text>}
        {!d && !err && <Text style={s.sub}>Loading…</Text>}
        {!!d && (
          <View>
                    <View style={s.head}>
              <Text style={[s.headT, { width: 22 }]}>#</Text>
              <Text style={[s.headT, { width: 78 }]}>DATE</Text>
              <Text style={[s.headT, { flex: 1, marginRight: 8 }]}>PURPOSE · REF</Text>
              <Text style={[s.num, s.headT]}>AVAILABLE</Text>
              <Text style={[s.num, s.headT]}>ISSUE</Text>
              <Text style={[s.num, s.headT]}>BALANCE</Text>
            </View>
            {d.items.map((x) => (
              <View key={x.key} style={s.lot}>
                <Text style={[s.sub, { width: 22 }]}>{x.sl}</Text>
                <Text style={[s.sub, { width: 78 }]}>{dmy(x.txn_date)}</Text>
                <View style={{ flex: 1, minWidth: 0, marginRight: 8 }}>
                  <Text style={s.lotT}>{x.purpose}</Text>
                  <Text style={s.sub} numberOfLines={2}>{ref(x)}</Text>
                </View>
                <Text style={[s.num, { color: COLORS.green }]}>{x.received_qty ? kg3(x.received_qty) : '—'}</Text>
                <Text style={[s.num, { color: COLORS.danger }]}>{x.issue_qty ? kg3(x.issue_qty) : '—'}</Text>
                <Text style={[s.num, s.lotT]}>{kg3(x.balance)}</Text>
              </View>
            ))}
          </View>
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
    <ModalShell visible={!!row} onDismiss={onDismiss} icon="history" maxWidth={700}
      title={row ? `${row.product_name} · ${row.batch_no}` : 'History'}
      subtitle={row ? `Received on ${dmy(row.received_on)} · balance ${kg3(row.balance_kg)}` : ''}>
      <View>
        {!!row && canEdit && row.balance_kg > 0.0005 && (
          <View style={{ flexDirection: 'row', marginBottom: 8 }}><Act icon="account-arrow-right-outline" label="Give masala to someone" onPress={() => onGive(row)} /></View>
        )}
        {!!row && !row.sales.length && <Text style={[s.sub, { paddingVertical: 12 }]}>Nothing given out yet.</Text>}
        {!!row && !!row.sales.length && (
          <View>
            <View style={s.head}>
              <Text style={[s.headT, { flex: 1 }]}>DATE · GIVEN TO</Text>
              <Text style={[s.num, s.headT]}>QTY</Text>
              <Text style={[s.num, s.headT]}>RATE / KG</Text>
              <Text style={[s.num, s.headT]}>AMOUNT</Text>
              <Text style={[s.headT, { width: 150, textAlign: 'right' }]}>PAYMENT</Text>
            </View>
            {row.sales.map((x) => (
              <View key={x.id} style={s.lot}>
                <View style={{ flex: 1, minWidth: 0, marginRight: 8 }}>
                  <Text style={s.lotT}>{dmy(x.sale_date)}</Text>
                  <Text style={s.sub} numberOfLines={2}>{[x.given_to || 'Canteen', x.given_contact, x.remarks].filter(Boolean).join(' · ')}</Text>
                </View>
                <Text style={[s.num, { color: COLORS.text }]}>{kg3(x.quantity_kg)}</Text>
                <Text style={[s.num, { color: COLORS.textSoft }]}>{money(x.rate_per_kg)}</Text>
                <Text style={[s.num, s.lotT]}>{money(x.amount)}</Text>
                <View style={{ width: 150, alignItems: 'flex-end' }}>
                  {x.payment_status === 'PAID' ? <Badge tone="ok" text={`Paid ${dmy(x.paid_on)}`} />
                    : (
                      <View style={{ alignItems: 'flex-end' }}>
                        <Badge tone="danger" text="Pending" />
                        {canEdit && <View style={{ marginTop: 4 }}><Act icon="check" label={busyId === x.id ? 'Saving…' : 'Mark paid'} onPress={busyId ? undefined : () => pay(x)} /></View>}
                      </View>
                    )}
                </View>
              </View>
            ))}
            <View style={[s.lot, { borderBottomWidth: 0 }]}>
              <Text style={[s.lotT, { flex: 1 }]}>{`Total (${row.sales.length} ${row.sales.length === 1 ? 'entry' : 'entries'})`}</Text>
              <Text style={[s.num, s.lotT]}>{kg3(row.sold_kg)}</Text>
              <Text style={s.num} />
              <Text style={[s.num, s.lotT]}>{money(row.sold_amount)}</Text>
              <View style={{ width: 150 }} />
            </View>
          </View>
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

  const rows = d ? d.items.filter((i) => (i.is_semiya ? 'semiya' : i.is_asafoetida ? 'asafoetida' : 'packed') === tab) : [];
  const loose = (d && d.loose) || { items: [], totals: { balance_kg: 0, sold_amount: 0, pending_amount: 0 } };
    const bun = (d && d.bundled) || { items: [], totals: { bags: 0, bundled_pcs: 0, left_pcs: 0, bundled_kg: 0 } };

  const histRow = histId ? loose.items.find((x) => x.id === histId) || null : null;
  
  const bunSel = bunKey ? bun.items.find((x) => `${x.batch_id}:${x.packing_rate_id}` === bunKey) || null : null;
    /* ---------- packed tab ---------- */
  const stateBadge = (it) => (it.shortage > 0 ? <Badge tone="danger" text={`Short ${fmt(it.shortage)}`} />
    : it.bundled_available > 0 ? <Badge tone="ok" text="In stock" /> : <Badge tone="grey" text="Empty" />);
  const actions = (it, block) => (
    <View style={[s.acts, block && { justifyContent: 'flex-start', flexWrap: 'wrap' }]}>
      {!it.is_asafoetida && !it.is_semiya && <Act icon="layers-outline" label={`Batch-wise stock (${it.lots.length})`} onPress={() => setLotsId(it.packing_rate_id)} block={block} />}
      <Act icon="book-open-outline" label="Stock card" onPress={() => setLedger(it)} block={block} />
    </View>
  );

  const columns = [
    { key: 'product_name', title: 'Product · pack', flex: 2.6, render: (it) => (
      <CellMain title={`${it.product_name} · ${it.packing_size_label}`} letter={it.product_name.trim().charAt(0).toUpperCase()} color={colorFor(it.product_name)} />
    ) },
    { key: 'available', title: 'In stock', flex: 1.1, align: 'right', sort: (it) => Number(it.bundled_available) || 0, render: (it) => (
      <CellSub align="right" text={`${fmt(it.bundled_available)} pkts`} sub={it.loose_pkts > 0 ? `+ ${fmt(it.loose_pkts)} in bundling` : undefined} />
    ) },
    { key: 'produced', title: 'Made', flex: 0.6, align: 'right', mono: true, sort: (it) => Number(it.produced) || 0, render: (it) => fmt(it.produced) },
    { key: 'sold', title: 'Sold', flex: 0.6, align: 'right', mono: true, sort: (it) => Number(it.sold) || 0, render: (it) => fmt(it.sold) },
    { key: 'at_stalls', title: 'At stalls', flex: 0.7, align: 'right', mono: true, sort: (it) => Number(it.at_stalls) || 0, render: (it) => fmt(it.at_stalls), color: (it) => (Number(it.at_stalls) > 0 ? COLORS.info : COLORS.textSoft) },
    { key: 'order_demand', title: 'Orders need', flex: 0.9, align: 'right', mono: true, sort: (it) => Number(it.order_demand) || 0, render: (it) => fmt(it.order_demand), color: (it) => (it.shortage > 0 ? COLORS.danger : COLORS.textSoft) },
{ key: 'stock_value', title: 'Value', flex: 1, align: 'right', mono: true, sort: (it) => Number(it.stock_value) || 0, render: (it) => money(it.stock_value) },    { key: 'state', title: 'Status', flex: 1.3, sort: (it) => (it.shortage > 0 ? 0 : it.available > 0 ? 2 : 1), render: stateBadge },
        { key: 'actions', title: '', flex: 2.6, align: 'right', sort: false, render: (it) => actions(it, false) },
  ];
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
    { key: 'quantity_kg', title: 'Received', flex: 1, align: 'right', mono: true, sort: (it) => it.quantity_kg, render: (it) => kg3(it.quantity_kg) },
    { key: 'sold_kg', title: 'Given', flex: 1, align: 'right', mono: true, sort: (it) => it.sold_kg, render: (it) => kg3(it.sold_kg) },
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
    { key: 'bags', title: 'Bags made', flex: 0.8, align: 'right', mono: true, sort: (it) => it.bags, render: (it) => fmt(it.bags) },
    { key: 'bundled_pcs', title: 'Packets bundled', flex: 1, align: 'right', mono: true, sort: (it) => it.bundled_pcs, render: (it) => fmt(it.bundled_pcs) },
    { key: 'state', title: 'Status', flex: 1, sort: false, render: bunBadge },
        { key: 'actions', title: '', flex: 1.8, align: 'right', sort: false, render: (it) => bunActions(it, false) },
  ];
 
  const cards = tab === 'bundled'
    ? d && [
      ['package-variant', '#A8670A', fmt(bun.totals.bags), 'Bags made'],
      ['package-variant-closed', COLORS.info, fmt(bun.totals.bundled_pcs), 'Packets bundled'],
      ['tray-arrow-down', COLORS.green, fmt(bun.totals.left_pcs), 'Packets left to bundle'],
      
      ['view-grid-outline', COLORS.info, String(bun.items.filter((i) => i.bags > 0).length), 'Pack sizes bundled'],
    ]
    : packTab
      ? d && [
        ['package-variant-closed', '#A8670A', fmt(rows.reduce((a, i) => a + (Number(i.bundled_available) || 0), 0)), 'Packets in stock'],
        ['factory', COLORS.info, fmt(rows.reduce((a, i) => a + (Number(i.produced) || 0), 0)), 'Packets made'],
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
      {[{ value: 'packed', label: 'Available packets', icon: 'package-variant-closed' },{ value: 'bundled', label: 'Bundling', icon: 'package-variant' }, { value: 'semiya', label: 'Semiya', icon: 'noodles' }, { value: 'asafoetida', label: 'Asafoetida', icon: 'label-outline' }, { value: 'loose', label: 'Remaining masala', icon: 'scale' }].map((x) => {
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
        <DataTable columns={columns} data={rows} keyExtractor={(it) => String(it.packing_rate_id)} noun="pack size"
          loading={!d && !error} error={error} onRetry={load} refreshing={refreshing} onRefresh={refresh}
          emptyIcon="warehouse" emptyTitle="No pack sizes" emptyMessage="Add a product size & MRP in Product & MRP first."
          card={(it) => ({
            letter: it.product_name.trim().charAt(0).toUpperCase(), color: colorFor(it.product_name),
            title: `${it.product_name} · ${it.packing_size_label}`,
            right: `${fmt(it.bundled_available)} pkts`, rightSub: it.loose_pkts > 0 ? `+ ${fmt(it.loose_pkts)} in bundling` : undefined,
            meta: [
              { icon: 'factory', text: `Made ${pktText(it.produced)}  ·  Sold ${pktText(it.sold)}  ·  At stalls ${pktText(it.at_stalls)}` },
              { icon: 'clipboard-list-outline', text: `Orders need ${pktText(it.order_demand)}`, color: it.shortage > 0 ? COLORS.danger : undefined },
{ icon: 'currency-inr', text: `Value ${money(it.stock_value)}` },              it.shortage > 0 ? { icon: 'alert-outline', text: `${fmt(it.shortage)} packets more are needed for accepted orders. Raise a production request from the order.`, color: COLORS.danger, lines: 3 } : null,
              <View key="a" style={{ marginTop: 6 }}>{actions(it, true)}</View>,
            ],
            badges: [stateBadge(it)],
          })} />
          ) : tab === 'bundled' ? (
        <DataTable columns={bundledColumns} data={bun.items} keyExtractor={(it) => `${it.batch_id}:${it.packing_rate_id}`} noun="pack size"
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
              { icon: 'scale', text: `Received ${kg3(it.quantity_kg)}  ·  Given ${kg3(it.sold_kg)}` },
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
    bBox: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, padding: 12, marginBottom: 12, backgroundColor: COLORS.surface },
  bStats: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 8, marginHorizontal: -4 },
  bStat: { flexGrow: 1, flexBasis: 110, margin: 4, padding: 10, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface2 },
});