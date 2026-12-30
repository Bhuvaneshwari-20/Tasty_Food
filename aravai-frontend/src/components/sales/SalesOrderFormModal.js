import React, { useEffect, useMemo, useState } from 'react';
import { View, ScrollView, Pressable, TextInput, StyleSheet } from 'react-native';
import { Text, Button } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../../api';
import ModalShell from '../ModalShell';
import FormField from '../FormField';
import FormRow from '../FormRow';
import SelectField from '../SelectField';
import ProductSearch from './ProductSearch';
import DateField from '../DateField';
import { ErrorBox, ModalFooter, InfoBox, todayStr } from '../FormBits';
import { totals, num } from '../../purchase';
import { useSalesLookups, rateFromMrp, packLabel, taxLabel, kgText, kgOf, priceSaleLine, FREE_VALUE_DEFAULT, ruleOn, dmy } from '../../sales';
import useLayout from '../../hooks/useLayout';
import { COLORS, FONT, money } from '../../theme';

// one pack size (gram) of the order. qty = packets. free / free_rate (Rs added for the free packets of this gram, 10 for any number of them): null = worked out by itself, text = typed by the user
const blank = (rid) => ({ packing_rate_id: rid, qty: '', free: null, free_rate: null, rate: '', disc_percent: '', gst_percent: '' });
const r4 = (n) => Math.round(Number(n || 0) * 10000) / 10000;
const str = (x) => (Number(x) ? String(Number(x)) : '');
const r3 = (n) => Math.round(Number(n || 0) * 1000) / 1000;
const q3 = (n) => Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const n2 = (n) => Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const decimal = (t) => { const x = t.replace(/[^0-9.]/g, ''); const i = x.indexOf('.'); return i < 0 ? x : x.slice(0, i + 1) + x.slice(i + 1).replace(/\./g, ''); };
// free packets from the customer's own rule: buy 10 free 1 -> 200 packets get 20. No rule = no free packets
const ruleFree = (rule, qty) => (rule && rule.buy_qty > 0 ? Math.floor(num(qty) / rule.buy_qty) * rule.free_qty : 0);
// default rate per packet, before GST: bag rate / packets per bag, else from the MRP
const packetRate = (p) => (p.bag_rate > 0 && p.pcs_per_bundle > 0 ? r4(p.bag_rate / p.pcs_per_bundle) : rateFromMrp(p.mrp, p.gst_percent));

// one input of the gram table
const Box = ({ label, value, onChange, digits, onEnter, red, off, focus }) => (
  <TextInput value={value} onChangeText={(x) => onChange(digits ? x.replace(/[^0-9]/g, '') : decimal(x))} onSubmitEditing={onEnter} accessibilityLabel={label} editable={!off} autoFocus={focus}
    keyboardType={digits ? 'number-pad' : 'decimal-pad'} selectTextOnFocus placeholder="-" placeholderTextColor={COLORS.greyLight}
    style={[s.box, off && s.boxOff, red && { borderColor: COLORS.danger, backgroundColor: COLORS.dangerBg }]} />
);
// columns of the gram table: [title, width]
const GRID = [['Gram', 150], ['Packets *', 92], ['Free', 104], ['Free amount \u20b9', 104], ['Rate / packet *', 108], ['Dis %', 72], ['GST %', 72], ['Amount', 104]];
const GRID_W = GRID.reduce((a, c) => a + c[1], 0);

// columns of the item table: [title, width, align]
const COLS = [['#', 36, 'center'], ['Material', 200], ['Packets', 76, 'right'], ['Weight KG', 92, 'right'], ['Rate', 90, 'right'],
  ['Dis %', 58, 'right'], ['Dis. Amt', 74, 'right'], ['GST %', 60, 'right'], ['GST Amt', 78, 'right'], ['Gross Amt', 98, 'right'], ['', 84, 'center']];
const TABLE_W = COLS.reduce((a, c) => a + c[1], 0);
const Tr = ({ cells, head, alt, on }) => (
  <View style={[s.tr, alt && s.trAlt, on && s.trOn, head && s.trHead]}>
    {cells.map((c, i) => (
      <View key={COLS[i][0] || 'act'} style={{ flexGrow: COLS[i][0] === 'Material' ? 1 : 0, width: COLS[i][1], paddingHorizontal: 6, justifyContent: 'center' }}>
        {typeof c === 'string' || typeof c === 'number' ? <Text style={[s.td, head && s.th, { textAlign: COLS[i][2] || 'left' }]} numberOfLines={2}>{c}</Text> : c}
      </View>
    ))}
  </View>
);

// Sales order: customer, then type the product name -> tap the grams (pack sizes) the customer wants; only those open. Type the packets and press Add.
// Everything is in packets, with a rate per packet before GST. Free packets come only from the selected customer's own rule (Free pcs rules).
// The items go to the table below; the pencil opens that product again. The server works out every quantity and amount again.
// Stock is shown while typing, but the order can be taken even when stock is short (production is started from the order).
export default function SalesOrderFormModal({ visible, id, customerId, onDismiss, onSaved }) {
  const { data: lk } = useSalesLookups(visible);
  const { isWide } = useLayout();
  const [f, setF] = useState({});
  const [lines, setLines] = useState([]);                // items in the table
  const [productId, setProductId] = useState(null);      // the product whose grams are open on top
  const [grid, setGrid] = useState([]);                  // one row per gram tapped of that product
  const [fresh, setFresh] = useState(null);              // the gram tapped last: its packets box gets the cursor
  const [bad, setBad] = useState({});                    // packing_rate_id -> { qty, rate, disc }
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (val) => setF((p) => ({ ...p, [k]: val }));

  useEffect(() => {
    if (!visible) return;
    setErrors({}); setErr(''); setSaving(false);
    setF({ customer_id: customerId || null, order_date: todayStr(), delivery_date: '', customer_ref: '', delivery_address: '', advance_amount: '',remarks: '' });
    setLines([]); setProductId(null); setGrid([]); setBad({});
    if (!id) return;
    (async () => {
      try {
        const o = (await api.get(`/sales/orders/${id}`)).data.data;
        setF({ customer_id: o.customer_id, order_date: o.order_date, delivery_date: o.delivery_date || '', customer_ref: o.customer_ref || '', delivery_address: o.delivery_address || '', advance_amount: Number(o.advance_amount) > 0 ? String(o.advance_amount) : '',remarks: o.remarks || '' });
        // a line of an older order has a rate per packet; an older free line is joined to its paid line
        const oldFree = (rid) => o.lines.find((x) => x.is_free && x.packing_rate_id === rid);
        setLines(o.lines.filter((l) => !l.is_free).map((l) => {
          const was = oldFree(l.packing_rate_id);
          const free = l.free_qty || (was ? was.quantity : 0);
          const value = Number(l.free_qty ? l.free_value : was ? was.taxable_amount : 0);
          return {
            packing_rate_id: l.packing_rate_id, qty: str(l.quantity), free: String(free),
            free_rate: !free || value === FREE_VALUE_DEFAULT ? null : String(value),   // the saved amount stays as it is
            rate: String(l.bag_rate !== null && l.pcs_per_bag ? r4(l.bag_rate / l.pcs_per_bag) : l.rate), disc_percent: l.disc_percent ? String(l.disc_percent) : '', gst_percent: String(l.gst_percent),
          };
        }));
      } catch (x) { setErr(errMsg(x)); }
    })();
  }, [visible, id, customerId]);

  const packs = lk?.packs || [];
  const packOf = (rid) => packs.find((p) => p.packing_rate_id === rid);
  const customerOpts = useMemo(() => (lk?.customers || []).map((c) => ({ value: c.id, label: `${c.customer_name}${c.city ? ` · ${c.city}` : ''}` })), [lk]);
  const customer = (lk?.customers || []).find((c) => c.id === f.customer_id);
  const anyRuleOf = (rid) => (lk?.free_rules || []).find((x) => x.customer_id === f.customer_id && x.packing_rate_id === rid) || null;
  // the rule counts only when the ORDER date is inside the offer (from - to)
  const ruleOf = (rid, date = f.order_date) => { const r = anyRuleOf(rid); return ruleOn(r, date) ? r : null; };
  // another order date can start or end the offer: free packets of those lines are worked out again
  const pickDate = (date) => {
    const auto = (l) => (!!ruleOf(l.packing_rate_id) !== !!ruleOf(l.packing_rate_id, date) ? { ...l, free: null, free_rate: null } : l);
    setLines((ls) => ls.map(auto)); setGrid((g) => g.map(auto));
    set('order_date')(date);
  };
  const myRules = (lk?.free_rules || []).filter((x) => x.customer_id === f.customer_id);
  const running = myRules.filter((x) => ruleOn(x, f.order_date));
  // another customer = another free rule: typed free packets are dropped and worked out again
  const pickCustomer = (cid) => {
    if (cid !== f.customer_id) {
      const auto = (l) => ({ ...l, free: null, free_rate: null });
      setLines((ls) => ls.map(auto)); setGrid((g) => g.map(auto));
    }
    set('customer_id')(cid); setErrors((p) => ({ ...p, customer: undefined }));
  };

  const products = useMemo(() => {
    const m = new Map();
    packs.forEach((p) => { const x = m.get(p.product_id) || { id: p.product_id, name: p.product_name, grams: [], codes: '' }; x.grams.push(p.packing_size_label); x.codes += ` ${p.sku_code}`; m.set(p.product_id, x); });
    return [...m.values()];
  }, [lk]); // eslint-disable-line react-hooks/exhaustive-deps
  const clearGrid = () => { setProductId(null); setGrid([]); setBad({}); setErrors((p) => ({ ...p, grid: undefined, items: undefined })); };
  const grams = packs.filter((p) => p.product_id === productId);   // every gram the product has
  const newRow = (p) => ({ ...blank(p.packing_rate_id), rate: str(packetRate(p)), gst_percent: String(p.gst_percent) });
  // the grams already in the order come back with what was typed; a product with one gram opens it at once
  const openProduct = (pid) => {
    const all = packs.filter((p) => p.product_id === pid);
    const mine = all.map((p) => lines.find((l) => l.packing_rate_id === p.packing_rate_id)).filter(Boolean);
    setProductId(pid); setBad({}); setErrors((p) => ({ ...p, grid: undefined, items: undefined }));
    setGrid(mine.length ? mine : all.length === 1 ? [newRow(all[0])] : []); setFresh(!mine.length && all.length === 1 ? all[0].packing_rate_id : null);
  };
  // tap a gram = its row opens, tap again = it goes away
  const toggleGram = (p) => {
    const rid = p.packing_rate_id; const on = grid.some((l) => l.packing_rate_id === rid);
    setGrid(on ? grid.filter((l) => l.packing_rate_id !== rid)
      : grams.map((x) => (x.packing_rate_id === rid ? lines.find((l) => l.packing_rate_id === rid) || newRow(p) : grid.find((l) => l.packing_rate_id === x.packing_rate_id))).filter(Boolean));
    setFresh(on ? null : rid); setBad((b) => ({ ...b, [rid]: undefined })); setErrors((e) => ({ ...e, grid: undefined, items: undefined }));
  };
  const setCell = (rid, k) => (val) => {
    setGrid((g) => g.map((l) => {
      if (l.packing_rate_id !== rid) return l;
      const n = { ...l, [k]: val };
      // new packets: free follows the rule again, unless the user typed his own number
      if (k === 'qty' && l.free !== null && num(l.free) === ruleFree(ruleOf(rid), l.qty)) { n.free = null; }
      return n;
    }));
    setBad((p) => ({ ...p, [rid]: undefined })); setErrors((p) => ({ ...p, grid: undefined, items: undefined }));
  };
  const inOrder = grams.some((g) => lines.some((l) => l.packing_rate_id === g.packing_rate_id));
  const addGrid = () => {
    const used = grid.filter((l) => num(l.qty) > 0);
    if (!used.length && !inOrder) { setErrors((p) => ({ ...p, grid: grid.length ? 'Enter the packets' : 'Tap a gram first' })); return; }
    const e = {};
    grid.forEach((l) => { if (!(num(l.qty) > 0) && l.free !== null && num(l.free) > 0) e[l.packing_rate_id] = { qty: true }; });
    used.forEach((l) => { const x = { rate: !(num(l.rate) > 0), disc: num(l.disc_percent) > 100, gst: num(l.gst_percent) > 100 }; if (x.rate || x.disc || x.gst) e[l.packing_rate_id] = x; });
    setBad(e);
    if (Object.keys(e).length) { setErrors((p) => ({ ...p, grid: 'Correct the red boxes: packets, rate per packet, discount / GST up to 100' })); return; }
    // the grams of this product stay together, at the place they had in the table
    const ids = new Set(grams.map((l) => l.packing_rate_id));   // a gram that was tapped off leaves the order
    const at = lines.findIndex((l) => ids.has(l.packing_rate_id));
    const rest = lines.filter((l) => !ids.has(l.packing_rate_id));
    const pos = at < 0 ? rest.length : lines.slice(0, at).filter((l) => !ids.has(l.packing_rate_id)).length;
    setLines([...rest.slice(0, pos), ...used, ...rest.slice(pos)]);
    clearGrid();
  };
  const deleteItem = (i) => { const pid = packOf(lines[i].packing_rate_id)?.product_id; setLines((ls) => ls.filter((_, j) => j !== i)); if (pid === productId) clearGrid(); };
  const deleteFree = (i) => { const pid = packOf(lines[i].packing_rate_id)?.product_id; setLines((ls) => ls.map((l, j) => (j === i ? { ...l, free: '0', free_rate: null } : l))); if (pid === productId) clearGrid(); };

  // everything shown for a line: paid packets, free packets (only with a rule), free value, price
  const work = (l) => {
    const p = packOf(l.packing_rate_id);
    const rule = ruleOf(l.packing_rate_id);
    const qty = num(l.qty);
    const free = !rule ? 0 : l.free === null ? ruleFree(rule, qty) : num(l.free);
    // a flat amount for the free packets of this gram: 500 packets x 50 + 10 = 25010, whether 5 or 50 are free
    const freeRate = l.free_rate !== null && l.free_rate !== '' ? num(l.free_rate) : FREE_VALUE_DEFAULT;
    const freeValue = !free ? 0 : Math.round(freeRate * 100) / 100;
    return { p, rule, qty, free, freeRate, freeValue, all: qty + free,
      pr: priceSaleLine({ qty, bagRate: null, rate: num(l.rate), disc: num(l.disc_percent), gst: num(l.gst_percent), freeValue }) };
  };
  const calc = lines.map(work);
  const t = totals(calc.map((c) => c.pr));
  const allPkts = calc.reduce((s, c) => s + c.all, 0);
  const allKg = calc.reduce((s, c) => s + kgOf(c.all, c.p?.weight_grams), 0);

  const save = async () => {
    const e = {};
    if (!f.customer_id) e.customer = 'Select the customer';
    if (grid.some((l) => num(l.qty) > 0) || (productId && inOrder)) e.items = `Press ${inOrder ? 'Update Items' : 'Add Items'} (or Clear) for the product on top first`;
    else if (!lines.length) e.items = 'Add at least one item';
    else if (lines.some((l, i) => !(calc[i].qty > 0) || !(num(l.rate) > 0))) e.items = 'An item has no packets or no rate. Press the pencil on it and correct it';
    if (f.delivery_date && f.delivery_date < f.order_date) e.delivery_date = 'Before the order date';
        if (num(f.advance_amount) < 0) e.advance = 'Cannot be negative';
    else if (num(f.advance_amount) > t.total + 0.001) e.advance = `More than the order total (${money(t.total)})`;
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true); setErr('');
    const body = { ...f, delivery_date: f.delivery_date || undefined,
      lines: lines.map((l, i) => ({ packing_rate_id: l.packing_rate_id, quantity: calc[i].qty, rate: l.rate,
        free_qty: calc[i].free, free_value: calc[i].free ? calc[i].freeValue : undefined, disc_percent: l.disc_percent || 0, gst_percent: l.gst_percent || 0 })) };
    try {
      const r = id ? await api.put(`/sales/orders/${id}`, body) : await api.post('/sales/orders', body);
      setSaving(false);
      onSaved && onSaved(r.data.data);
    } catch (x) { setErr(errMsg(x)); setSaving(false); }
  };

  const lostFree = lk ? lines.filter((l, i) => l.free !== null && num(l.free) > 0 && !calc[i].rule).length : 0;   // saved before the customer-wise rule
  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="receipt-text-outline" maxWidth={1260}
      title={id ? 'Edit Sales Order' : 'New Sales Order'} subtitle={customer ? `${customer.customer_name} · ${taxLabel(customer.tax_type)} · Credit ${customer.credit_days ?? 0} days` : 'Order received from a customer'}
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} disabled={!lk} label={id ? 'Save Order' : 'Create Order'} />}>
      <View>
        <View style={isWide ? s.headRow : undefined}>
          <View style={isWide && { flex: 1.7, marginRight: 10 }}>
            <SelectField label="Customer *" value={f.customer_id} options={customerOpts} onChange={pickCustomer} error={errors.customer} disabled={!!customerId && !id} />
          </View>
          <View style={[s.dates, isWide && { flex: 1, marginRight: 10 }]}>
            <DateField floating label="Order date *" value={f.order_date} onChangeText={pickDate} />
          </View>
          <View style={[s.dates, isWide && { flex: 1, marginRight: 10 }]}>
            <DateField floating label="Delivery by" value={f.delivery_date} onChangeText={set('delivery_date')} error={errors.delivery_date} min={f.order_date} />
          </View>
          <View style={isWide && { flex: 1.1, marginRight: 10 }}>
            <FormField label="Customer PO / ref" value={f.customer_ref || ''} onChangeText={set('customer_ref')} maxLength={60} />
          </View>
          <View style={isWide && { flex: 1.5 }}>
            <FormField label="Delivery address" value={f.delivery_address || ''} onChangeText={set('delivery_address')} maxLength={255} hint={customer?.address ? `Default: ${customer.address}` : undefined} />
          </View>
        </View>
        {!!lk && !customerOpts.length && <InfoBox text="No customer yet. Add the customer first in Customers." />}

        {!!lk && !packs.length && <InfoBox text="No product has a pack size with MRP yet. Add it in Product & MRP." />}
        {!!lk && !!f.customer_id && <InfoBox tone={myRules.length && !running.length ? undefined : 'ok'} text={running.length ? 'This customer has a free packet rule. Free packets are filled by themselves.'
          : myRules.length ? `No free packet offer is running on ${dmy(f.order_date)}, so no free packets for this order.` : 'This customer has no free packet rule, so no free packets.'} />}
        {lostFree > 0 && <InfoBox text={`${lostFree} item(s) of this order had free packets, but this customer has no free offer for them on this order date. They are removed when you save.`} />}
        {/* ---------- a product: all its grams together ---------- */}
        <View style={[s.entry, inOrder && { borderColor: COLORS.warn, backgroundColor: COLORS.warnBg }]}>
          <View style={{ marginRight: 10, marginBottom: 12 }}>
            <Text style={s.cap}>1. Product</Text>
            <ProductSearch products={products} value={productId} onChange={openProduct} />
            {!!grams.length && (<>
              <Text style={[s.cap, { marginTop: 14 }]}>2. Tap the grams the customer wants</Text>
              <View style={s.chips}>
                {grams.map((p) => {
                  const on = grid.some((l) => l.packing_rate_id === p.packing_rate_id);
                  return (
                    <Pressable key={p.packing_rate_id} onPress={() => toggleGram(p)} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={`Gram ${p.packing_size_label}`}
                      style={({ hovered }) => [s.chip, hovered && { borderColor: COLORS.primary }, on && s.chipOn]}>
                      <MCI name={on ? 'check-circle' : 'plus-circle-outline'} size={20} color={on ? COLORS.surface : COLORS.primary} />
                      <View style={{ marginLeft: 8 }}>
                        <Text style={[s.chipT, on && { color: COLORS.surface }]}>{p.packing_size_label}</Text>
                        <Text style={[s.chipS, on && { color: COLORS.primary100 }]}>{`Stock ${p.in_stock.toLocaleString('en-IN')}`}</Text>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            </>)}
          </View>
          {!!grid.length && (
            <ScrollView horizontal style={[s.table, { marginRight: 10 }]} contentContainerStyle={{ flexGrow: 1 }}>
              <View style={{ minWidth: GRID_W, flexGrow: 1 }}>
                <View style={[s.tr, s.trHead, { alignItems: 'center' }]}>
                  {GRID.map(([h, w], i) => <Text key={h} style={[s.td, s.th, { width: w, flexGrow: i ? 0 : 1, paddingHorizontal: 6, textAlign: i ? 'center' : 'left' }]}>{h}</Text>)}
                </View>
                {grid.map((l) => {
                  const rid = l.packing_rate_id; const c = work(l); const b = bad[rid] || {};
                  const cells = [
                    <View><Text style={s.name}>{c.p.packing_size_label}</Text><Text style={[s.code, c.all > c.p.in_stock && { color: COLORS.warn, fontWeight: '700' }]}>{`Stock ${c.p.in_stock.toLocaleString('en-IN')}${c.all > c.p.in_stock ? ` \u00b7 short ${(c.all - c.p.in_stock).toLocaleString('en-IN')}` : ''}`}</Text></View>,
                    <Box label={`Packets ${packLabel(c.p)}`} value={l.qty} onChange={setCell(rid, 'qty')} digits onEnter={addGrid} red={b.qty} focus={fresh === rid} />,
                    <View>
                      <Box label={`Free packets ${packLabel(c.p)}`} value={c.rule ? (l.free ?? str(c.free)) : ''} onChange={setCell(rid, 'free')} digits onEnter={addGrid} off={!c.rule} />
                      <Text style={s.rule} numberOfLines={1}>{c.rule ? `Buy ${c.rule.buy_qty}, free ${c.rule.free_qty}` : anyRuleOf(rid) ? 'Offer not on' : 'No free rule'}</Text>
                    </View>,
                    <View>
                      <Box label={`Free amount ${packLabel(c.p)}`} value={c.free ? (l.free_rate ?? String(c.freeRate)) : ''} onChange={setCell(rid, 'free_rate')} onEnter={addGrid} off={!c.free} />
                    </View>,
                    <Box label={`Rate per packet ${packLabel(c.p)}`} value={l.rate} onChange={setCell(rid, 'rate')} onEnter={addGrid} red={b.rate} />,
                    <Box label={`Discount % ${packLabel(c.p)}`} value={l.disc_percent} onChange={setCell(rid, 'disc_percent')} onEnter={addGrid} red={b.disc} />,
                    <Box label={`GST % ${packLabel(c.p)}`} value={l.gst_percent} onChange={setCell(rid, 'gst_percent')} onEnter={addGrid} red={b.gst} />,
                    <Text style={[s.td, { textAlign: 'right' }]}>{c.qty ? n2(c.pr.total) : '-'}</Text>,
                  ];
                  return (
                    <View key={rid} style={[s.tr, { minHeight: 62 }]}>
                      {cells.map((x, i) => <View key={GRID[i][0]} style={{ width: GRID[i][1], flexGrow: i ? 0 : 1, paddingHorizontal: 6, justifyContent: 'center' }}>{x}</View>)}
                    </View>
                  );
                })}
              </View>
            </ScrollView>
          )}
          <View style={s.entryFoot}>
            <Text style={[s.hint, { flexGrow: 1, flexShrink: 1 }]}>{!productId ? 'Type a product name, then tap the grams.' : !grid.length ? 'Tap a gram to type its packets.' : 'Type the packets, then press Add. Tap a gram again to remove it.'}</Text>
            {!!productId && (
              <View style={{ flexDirection: 'row' }}>
                <Button mode="text" onPress={clearGrid}><Text style={{ color: COLORS.grey, fontWeight: '700' }}>Clear</Text></Button>
                <Button mode="contained" icon={inOrder ? 'check' : 'plus'} buttonColor={COLORS.primary} textColor={COLORS.surface} style={s.btn} onPress={addGrid}><Text style={{ color: COLORS.surface, fontWeight: '700' }}>{inOrder ? 'Update Items' : 'Add Items'}</Text></Button>
              </View>
            )}
          </View>
          <ErrorBox text={errors.grid} />
        </View>

        {/* ---------- item table: free packets are shown as their own row, like on the bill ---------- */}
        <ScrollView horizontal style={s.table} contentContainerStyle={{ flexGrow: 1 }}>
          <View style={{ minWidth: TABLE_W, flexGrow: 1 }}>
            <Tr head cells={COLS.map((c) => c[0])} />
            {!lines.length && <Text style={s.none}>No items yet</Text>}
            {(() => { let no = 0; return lines.map((l, i) => {
              const c = calc[i];
              const paid = priceSaleLine({ qty: c.qty, bagRate: null, rate: num(l.rate), disc: num(l.disc_percent), gst: num(l.gst_percent) });
              const freeGst = Math.round((c.pr.gst - paid.gst) * 100) / 100;   // the two rows always add up to the saved line
              const on = !!c.p && c.p.product_id === productId;
              const wt = (q) => q3(kgOf(q, c.p?.weight_grams));
              const name = c.p ? packLabel(c.p) : '';
              const act = (onDelete) => (
                <View style={{ flexDirection: 'row', justifyContent: 'center' }}>
                  <Pressable onPress={() => c.p && openProduct(c.p.product_id)} accessibilityRole="button" accessibilityLabel={`Select ${name}`} style={({ hovered }) => [s.icon, hovered && { backgroundColor: COLORS.infoBg }]}><MCI name="pencil-outline" size={18} color={COLORS.info} /></Pressable>
                  <Pressable onPress={onDelete} accessibilityRole="button" accessibilityLabel={`Delete ${name}`} style={({ hovered }) => [s.icon, hovered && { backgroundColor: COLORS.dangerBg }]}><MCI name="trash-can-outline" size={18} color={COLORS.danger} /></Pressable>
                </View>
              );
              const title = (isFree) => (
                <View>
                  <Text style={s.name} numberOfLines={1}>{name}</Text>
                  <Text style={s.code} numberOfLines={1}>{isFree ? <Text style={s.free}>{'FREE · '}</Text> : null}{c.p?.sku_code || ''}</Text>
                </View>
              );
              no += 1; const a = no; if (c.free) no += 1;
              return (
                <View key={l.packing_rate_id}>
                  <Tr alt={a % 2 === 0} on={on} cells={[a, title(false), c.qty, wt(c.qty), n2(l.rate), n2(l.disc_percent), n2(paid.discount),
                    n2(l.gst_percent), n2(paid.gst), n2(paid.total), act(() => deleteItem(i))]} />
                  {!!c.free && <Tr alt={(a + 1) % 2 === 0} on={on} cells={[a + 1, title(true), c.free, wt(c.free), n2(c.freeValue), n2(0), n2(0),
                    n2(l.gst_percent), n2(freeGst), n2(c.freeValue + freeGst), act(() => deleteFree(i))]} />}
                </View>
              );
            }); })()}
          </View>
        </ScrollView>
        <ErrorBox text={errors.items} />

        <View style={s.totals}>
          {[['Packets', allPkts.toLocaleString('en-IN')], ['Weight', kgText(allKg)], ['Taxable', n2(t.sub)], ['GST', n2(t.gst)],
            ['Sub Total', n2(t.total)], ['R. Off', n2(Math.round(t.total) - t.total)]].map(([k, val]) => (
            <View key={k} style={s.tot}><Text style={s.factL}>{k}</Text><Text style={s.factV}>{val}</Text></View>
          ))}
          <View style={s.grand}><Text style={[s.factL, { color: COLORS.primary }]}>Inv. Amt</Text><Text style={s.grandV}>{money(Math.round(t.total))}</Text></View>
        </View>
        <FormRow>
          <FormField label="Advance payment received (₹)" numeric value={f.advance_amount || ''} onChangeText={set('advance_amount')} error={errors.advance}
            hint={num(f.advance_amount) > 0 ? `Balance after advance: ${money(Math.max(t.total - num(f.advance_amount), 0))}` : 'Leave blank if no advance'} />
          <FormField label="Narration" value={f.remarks || ''} onChangeText={set('remarks')} maxLength={255} />
        </FormRow>
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}

const s = StyleSheet.create({
  headRow: { flexDirection: 'row', alignItems: 'flex-start' },
  dates: { fontFamily: FONT.body },
  // entry
  entry: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, padding: 14, paddingRight: 4, backgroundColor: COLORS.surface2, marginBottom: 14 },
  box: { height: 40, borderWidth: 1, borderColor: COLORS.border, borderRadius: 9, paddingHorizontal: 6, backgroundColor: COLORS.surface, textAlign: 'center', fontSize: 15, fontWeight: '700', color: COLORS.text },
  cap: { fontSize: 13, fontWeight: '800', color: COLORS.textSoft, marginBottom: 7, marginLeft: 2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', margin: -4 },
  chip: { flexDirection: 'row', alignItems: 'center', minHeight: 54, minWidth: 116, margin: 4, paddingHorizontal: 14, borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 12, backgroundColor: COLORS.surface },
  chipOn: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  chipT: { fontSize: 16, fontWeight: '800', color: COLORS.text },
  chipS: { fontSize: 11.5, fontWeight: '600', color: COLORS.grey },
  boxOff: { backgroundColor: COLORS.surface2, color: COLORS.grey },
  rule: { fontSize: 11, fontWeight: '600', color: COLORS.grey, marginTop: 2, textAlign: 'center' },
  hint: { fontSize: 11.5, fontWeight: '600', color: COLORS.grey, marginTop: 3, marginLeft: 4 },
  entryFoot: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: COLORS.line, paddingTop: 8, marginRight: 10 },
  factL: { fontSize: 11.5, fontWeight: '600', color: COLORS.grey },
  factV: { fontSize: 14, fontWeight: '800', color: COLORS.text, marginTop: 1, fontVariant: ['tabular-nums'] },
  btn: { borderRadius: 10, marginLeft: 6 },
  // table
  table: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, flexGrow: 0 },
  tr: { flexDirection: 'row', minHeight: 48, borderBottomWidth: 1, borderBottomColor: COLORS.line, backgroundColor: COLORS.surface },
  trAlt: { backgroundColor: COLORS.surface2 },
  trOn: { backgroundColor: COLORS.warnBg },
  trHead: { backgroundColor: COLORS.ink2, minHeight: 40 },
  td: { fontSize: 13.5, fontWeight: '600', color: COLORS.text, fontVariant: ['tabular-nums'] },
  th: { color: COLORS.inkText, fontWeight: '700', fontSize: 12 },
  name: { fontSize: 13.5, fontWeight: '700', color: COLORS.text },
  free: { fontSize: 11, fontWeight: '800', color: COLORS.green },
  code: { fontSize: 11.5, fontWeight: '500', color: COLORS.grey, marginTop: 1 },
  icon: { width: 32, height: 32, borderRadius: 8, alignItems: 'center', justifyContent: 'center', marginHorizontal: 2 },
  none: { padding: 20, textAlign: 'center', color: COLORS.grey, fontWeight: '600' },
  // totals
  totals: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginTop: 12, marginBottom: 16, borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, padding: 6, paddingLeft: 14, backgroundColor: COLORS.surface },
  tot: { flexGrow: 1, flexBasis: 84, paddingVertical: 6 },
  grand: { flexGrow: 1.4, flexBasis: 150, backgroundColor: COLORS.primarySoft, borderRadius: 9, paddingVertical: 8, paddingHorizontal: 14, alignItems: 'flex-end' },
  grandV: { fontSize: 20, fontWeight: '800', color: COLORS.primary, fontVariant: ['tabular-nums'] },
});