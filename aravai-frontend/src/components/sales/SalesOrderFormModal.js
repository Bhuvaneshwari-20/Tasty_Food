import React, { useEffect, useMemo, useState } from 'react';
import { View, ScrollView, Pressable, TextInput, StyleSheet } from 'react-native';
import { Text, Button } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../../api';
import ModalShell from '../ModalShell';
import FormField from '../FormField';
import FormRow from '../FormRow';
import SelectField from '../SelectField';
import DateField from '../DateField';
import { ErrorBox, ModalFooter, InfoBox, todayStr } from '../FormBits';
import { totals, num } from '../../purchase';
import { useSalesLookups, rateFromMrp, packLabel, taxLabel, bagText, kgText, kgOf, priceSaleLine, defaultFreeValue } from '../../sales';
import useLayout from '../../hooks/useLayout';
import { COLORS, FONT, money } from '../../theme';

const blank = () => ({ packing_rate_id: null, bags: '', loose: '', free: '', free_value: null, bag_rate: '', rate: '', disc_percent: '', gst_percent: '' });
const str = (x) => (Number(x) ? String(Number(x)) : '');
const r3 = (n) => Math.round(Number(n || 0) * 1000) / 1000;
const q3 = (n) => Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const n2 = (n) => Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const decimal = (t) => { const x = t.replace(/[^0-9.]/g, ''); const i = x.indexOf('.'); return i < 0 ? x : x.slice(0, i + 1) + x.slice(i + 1).replace(/\./g, ''); };
// the row on top: quantity (bags, 0.5 = half a bag) and pieces (packets) follow each other; pieces is what counts
const blankEntry = () => ({ ...blank(), quantity: '', pieces: '' });
// free pieces from the Free Pcs Rules: buy 10 free 1 -> 200 pieces get 20
const ruleFree = (p, pieces) => (p && p.free_buy_qty > 0 ? Math.floor(num(pieces) / p.free_buy_qty) * p.free_give_qty : 0);

// one input of the entry row. The label sits on the border and the height is the same as the dropdown and date boxes beside it.
function Cell({ label, value, onChange, error, hint, digits, onEnter, width = 96 }) {
  return (
    <View style={{ flexGrow: 1, flexBasis: width, marginRight: 10, marginBottom: 6 }}>
      <TextInput value={value} onChangeText={(t) => onChange(digits ? t.replace(/[^0-9]/g, '') : decimal(t))} onSubmitEditing={onEnter} accessibilityLabel={label}
        keyboardType={digits ? 'number-pad' : 'decimal-pad'} selectTextOnFocus style={[s.box, !!error && { borderColor: COLORS.danger }]} />
      <Text style={[s.cap, !!error && { color: COLORS.danger }]} numberOfLines={1}>{label}</Text>
      <Text style={[s.hint, !!error && { color: COLORS.danger }]} numberOfLines={1}>{error || hint || ' '}</Text>
    </View>
  );
}
// a worked-out value of the item being typed
const Fact = ({ label, value, strong }) => (
  <View style={{ marginRight: 22, marginVertical: 4 }}>
    <Text style={s.factL}>{label}</Text>
    <Text style={[s.factV, strong && { color: COLORS.primary, fontSize: 16 }]}>{value}</Text>
  </View>
);

// columns of the item table: [title, width, align]
const COLS = [['#', 36, 'center'], ['Material', 200], ['Quantity', 76, 'right'], ['Packing KG', 92, 'right'], ['Pieces', 66, 'right'], ['Rate', 90, 'right'],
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

// Sales order: customer + bags / loose packets / free packets of each pack size. The rate is per bag, before GST (from the product, can be changed).
// A pack size without a bag size is sold in packets, with a rate per packet. The server works out every quantity and amount again.
// Looks like the billing screen the office uses: type one item on top, press Add Item, it goes to the table below. Select brings it back to change it.
// Stock is shown while typing, but the order can be taken even when stock is short (production is started from the order).
export default function SalesOrderFormModal({ visible, id, customerId, onDismiss, onSaved }) {
  const { data: lk } = useSalesLookups(visible);
  const { isWide } = useLayout();
  const [f, setF] = useState({});
  const [lines, setLines] = useState([]);                // items in the table
  const [entry, setEntry] = useState(blankEntry());      // the item being typed on top
  const [editing, setEditing] = useState(null);          // row number of the table item being changed
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (val) => setF((p) => ({ ...p, [k]: val }));

  useEffect(() => {
    if (!visible) return;
    setErrors({}); setErr(''); setSaving(false);
    setF({ customer_id: customerId || null, order_date: todayStr(), delivery_date: '', customer_ref: '', delivery_address: '', advance_amount: '',remarks: '' });
    setLines([]); setEntry(blankEntry()); setEditing(null);
    if (!id) return;
    (async () => {
      try {
        const o = (await api.get(`/sales/orders/${id}`)).data.data;
        setF({ customer_id: o.customer_id, order_date: o.order_date, delivery_date: o.delivery_date || '', customer_ref: o.customer_ref || '', delivery_address: o.delivery_address || '', advance_amount: Number(o.advance_amount) > 0 ? String(o.advance_amount) : '',remarks: o.remarks || '' });
        // a line of an older order has a rate per packet; an older free line is joined to its paid line
        const oldFree = (rid) => o.lines.find((x) => x.is_free && x.packing_rate_id === rid);
        setLines(o.lines.filter((l) => !l.is_free).map((l) => {
          const pcs = l.pcs_per_bundle;
          const was = oldFree(l.packing_rate_id);
          const bagRate = !pcs ? '' : l.bag_rate !== null && l.pcs_per_bag === pcs ? l.bag_rate : l.bag_rate !== null ? (l.bag_rate * pcs) / l.pcs_per_bag : l.rate * pcs;
          return {
            packing_rate_id: l.packing_rate_id, bags: pcs ? str(Math.floor(l.quantity / pcs)) : '', loose: str(pcs ? l.quantity % pcs : l.quantity),
            free: str(l.free_qty || (was ? was.quantity : 0)), free_value: l.free_qty ? String(l.free_value) : was ? String(was.taxable_amount) : null,
            bag_rate: bagRate === '' ? '' : String(Math.round(bagRate * 10000) / 10000), rate: String(l.rate), disc_percent: l.disc_percent ? String(l.disc_percent) : '', gst_percent: String(l.gst_percent),
          };
        }));
      } catch (x) { setErr(errMsg(x)); }
    })();
  }, [visible, id, customerId]);

  const packs = lk?.packs || [];
  const packOf = (rid) => packs.find((p) => p.packing_rate_id === rid);
  const customerOpts = useMemo(() => (lk?.customers || []).map((c) => ({ value: c.id, label: `${c.customer_name}${c.city ? ` · ${c.city}` : ''}` })), [lk]);
  const customer = (lk?.customers || []).find((c) => c.id === f.customer_id);
  const setE = (k) => (val) => { setEntry((p) => ({ ...p, [k]: val })); setErrors((p) => ({ ...p, entry: undefined, items: undefined })); };
  const pcsOf = (rid) => packOf(rid)?.pcs_per_bundle || null;
  // free pieces follow the rule until the user types his own (freeTyped)
  const withFree = (p) => (p.freeTyped ? p : { ...p, free: str(ruleFree(packOf(p.packing_rate_id), p.pieces)), free_value: null });
  const setFree = (val) => { setE('free')(val); setEntry((p) => ({ ...p, freeTyped: true })); };
  // quantity (bags) <-> pieces
  const setQuantity = (val) => setEntry((p) => { const pcs = pcsOf(p.packing_rate_id); return withFree({ ...p, quantity: val, pieces: pcs && num(val) ? String(r3(num(val) * pcs)) : '' }); });
  const setPieces = (val) => setEntry((p) => { const pcs = pcsOf(p.packing_rate_id); return withFree({ ...p, pieces: val, quantity: pcs && num(val) ? String(r3(num(val) / pcs)) : '' }); });
  const pickPack = (rid) => {
    const p = packOf(rid);
    const pcs = p?.pcs_per_bundle;
    setErrors((x) => ({ ...x, entry: undefined }));
    setEntry((l) => withFree({ ...l, freeTyped: false, packing_rate_id: rid, quantity: pcs && num(l.pieces) ? String(r3(num(l.pieces) / pcs)) : '', free_value: null, bag_rate: p ? str(p.bag_rate) : '',
      rate: p ? String(rateFromMrp(p.mrp, p.gst_percent)) : '', gst_percent: p ? String(p.gst_percent) : '' }));
  };
  const toLine = ({ quantity: _bags, pieces, freeTyped: _typed, ...l }) => {
    const pcs = pcsOf(l.packing_rate_id);
    const q = num(pieces);
    return { ...l, bags: pcs ? str(Math.floor(q / pcs)) : '', loose: str(pcs ? r3(q % pcs) : q) };
  };
  const clearEntry = () => { setEntry(blankEntry()); setEditing(null); setErrors((p) => ({ ...p, entry: undefined, items: undefined })); };
  const addItem = () => {
    const e = {};
    const pcs = pcsOf(entry.packing_rate_id);
    if (!entry.packing_rate_id) e.pack = 'Select the material';
    else if (lines.some((l, i) => i !== editing && l.packing_rate_id === entry.packing_rate_id)) e.pack = 'Already in the table. Press Select there to change it';
    if (!(num(entry.pieces) > 0)) e.pieces = 'Enter';
    else if (!Number.isInteger(num(entry.pieces))) e.pieces = 'Not whole pieces';
    if (!(num(pcs ? entry.bag_rate : entry.rate) > 0)) e.rate = 'Enter';
    if (num(entry.disc_percent) > 100) e.disc = 'Up to 100';
    if (Object.keys(e).length) { setErrors((p) => ({ ...p, entry: e })); return; }
    const line = toLine(entry);
    setLines((ls) => (editing === null ? [...ls, line] : ls.map((l, i) => (i === editing ? line : l))));
    clearEntry();
  };
  const selectItem = (i) => {
    const l = lines[i]; const pcs = pcsOf(l.packing_rate_id);
    const q = (pcs ? num(l.bags) * pcs : 0) + num(l.loose);
    // free pieces that are not what the rule gives were typed by the user: keep them
    setEntry({ ...l, freeTyped: num(l.free) !== ruleFree(packOf(l.packing_rate_id), q), pieces: String(q), quantity: pcs ? String(r3(q / pcs)) : '' }); setEditing(i); setErrors({});
  };
  const deleteItem = (i) => { setLines((ls) => ls.filter((_, j) => j !== i)); if (editing !== null) clearEntry(); };
  const deleteFree = (i) => { setLines((ls) => ls.map((l, j) => (j === i ? { ...l, free: '', free_value: null } : l))); if (editing === i) clearEntry(); };

  // everything shown for a line: paid packets, free packets, free value, price
  const work = (l) => {
    const p = packOf(l.packing_rate_id);
    const pcs = p?.pcs_per_bundle || null;
    const qty = (pcs ? num(l.bags) * pcs : 0) + num(l.loose);
    const free = num(l.free);
    const freeValue = !free ? 0 : l.free_value !== null && l.free_value !== '' ? num(l.free_value) : defaultFreeValue(free, pcs, lk?.free_value_per_bag);
    return { p, pcs, qty, free, freeValue, all: qty + free,
      pr: priceSaleLine({ qty, pcs, bagRate: pcs ? num(l.bag_rate) : null, rate: num(l.rate), disc: num(l.disc_percent), gst: num(l.gst_percent), freeValue }) };
  };
  const calc = lines.map(work);
  const now = work(toLine(entry));
  const t = totals(calc.map((c) => c.pr));
  const allPkts = calc.reduce((s, c) => s + c.all, 0);
  const allKg = calc.reduce((s, c) => s + kgOf(c.all, c.p?.weight_grams), 0);

  const save = async () => {
    const e = {};
    if (!f.customer_id) e.customer = 'Select the customer';
    if (entry.packing_rate_id || entry.pieces) e.items = `Press ${editing === null ? 'Add Item' : 'Update Item'} (or Clear) for the item on top first`;
    else if (!lines.length) e.items = 'Add at least one item';
    else if (lines.some((l, i) => !(calc[i].qty > 0) || !(num(calc[i].pcs ? l.bag_rate : l.rate) > 0))) e.items = 'An item has no pieces or no rate. Press Select on it and correct it';
    if (f.delivery_date && f.delivery_date < f.order_date) e.delivery_date = 'Before the order date';
        if (num(f.advance_amount) < 0) e.advance = 'Cannot be negative';
    else if (num(f.advance_amount) > t.total + 0.001) e.advance = `More than the order total (${money(t.total)})`;
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true); setErr('');
    const body = { ...f, delivery_date: f.delivery_date || undefined,
      lines: lines.map((l, i) => ({ packing_rate_id: l.packing_rate_id,
        ...(calc[i].pcs ? { bags: num(l.bags), loose_pkts: num(l.loose), bag_rate: l.bag_rate } : { quantity: num(l.loose), rate: l.rate }),
        free_qty: calc[i].free, free_value: calc[i].free ? calc[i].freeValue : undefined, disc_percent: l.disc_percent || 0, gst_percent: l.gst_percent || 0 })) };
    try {
      const r = id ? await api.put(`/sales/orders/${id}`, body) : await api.post('/sales/orders', body);
      setSaving(false);
      onSaved && onSaved(r.data.data);
    } catch (x) { setErr(errMsg(x)); setSaving(false); }
  };

  const packOpts = packs.map((p) => ({ value: p.packing_rate_id, label: `${packLabel(p)} · MRP ${money(p.mrp)} · stock ${bagText(p.in_stock, p.pcs_per_bundle)}` }));
  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="receipt-text-outline" maxWidth={1260}
      title={id ? 'Edit Sales Order' : 'New Sales Order'} subtitle={customer ? `${customer.customer_name} · ${taxLabel(customer.tax_type)} · Credit ${customer.credit_days ?? 0} days` : 'Order received from a customer'}
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} label={id ? 'Save Order' : 'Create Order'} />}>
      <View>
        <View style={isWide ? s.headRow : undefined}>
          <View style={isWide && { flex: 1.7, marginRight: 10 }}>
            <SelectField label="Customer *" value={f.customer_id} options={customerOpts} onChange={(v) => { set('customer_id')(v); setErrors((p) => ({ ...p, customer: undefined })); }} error={errors.customer} disabled={!!customerId && !id} />
          </View>
          <View style={[s.dates, isWide && { flex: 1, marginRight: 10 }]}>
            <DateField floating label="Order date *" value={f.order_date} onChangeText={set('order_date')} />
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
        {/* ---------- the item being typed ---------- */}
        <View style={[s.entry, editing !== null && { borderColor: COLORS.warn, backgroundColor: COLORS.warnBg }]}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start' }}>
            <View style={{ flexGrow: 3, flexBasis: 280, marginRight: 10 }}>
              <SelectField label="Material *" value={entry.packing_rate_id} options={packOpts} onChange={pickPack} error={errors.entry?.pack} />
            </View>
            {(!now.p || now.pcs) && <Cell label="Bags" value={entry.quantity} onChange={setQuantity} onEnter={addItem} hint={now.pcs ? `${now.pcs} pcs / bag` : ''} />}
            <Cell label="Pieces *" value={entry.pieces} onChange={setPieces} error={errors.entry?.pieces} digits onEnter={addItem} hint={now.p && !now.pcs ? 'Bag size not set' : ''} />
            <Cell label="Free pieces" value={entry.free} onChange={setFree} digits onEnter={addItem}
              hint={now.p?.free_buy_qty > 0 ? `Buy ${now.p.free_buy_qty}, free ${now.p.free_give_qty}` : ''} />
            {!!now.free && <Cell label="Free value ₹" value={entry.free_value ?? String(now.freeValue)} onChange={setE('free_value')} onEnter={addItem} />}
            {!now.p || now.pcs
              ? <Cell label="Rate / bag *" value={entry.bag_rate} onChange={setE('bag_rate')} error={errors.entry?.rate} onEnter={addItem} width={112} hint={now.pcs && num(entry.bag_rate) ? `= ${money(num(entry.bag_rate) / now.pcs)} / piece` : ''} />
              : <Cell label="Rate / piece *" value={entry.rate} onChange={setE('rate')} error={errors.entry?.rate} onEnter={addItem} width={112} />}
            <Cell label="Dis %" value={entry.disc_percent} onChange={setE('disc_percent')} error={errors.entry?.disc} onEnter={addItem} width={68} />
            <Cell label="GST %" value={entry.gst_percent} onChange={setE('gst_percent')} onEnter={addItem} width={68} />
          </View>
          <View style={s.entryFoot}>
            {now.p ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', flexGrow: 1, flexShrink: 1 }}>
                <Fact label="Stock" value={bagText(now.p.in_stock, now.pcs)} />
                {!!now.pcs && <Fact label="Packing KG" value={n2(kgOf(now.pcs, now.p.weight_grams))} />}
                {now.pr.discount > 0 && <Fact label="Dis. Amt" value={n2(now.pr.discount)} />}
                <Fact label="GST Amt" value={n2(now.pr.gst)} />
                <Fact label="Gross Amt" value={money(now.pr.total)} strong />
              </View>
            ) : <Text style={[s.hint, { flexGrow: 1 }]}>Select a material, type bags or pieces, then press Enter or Add Item.</Text>}
            <View style={{ flexDirection: 'row' }}>
              <Button mode="text" onPress={clearEntry}><Text style={{ color: COLORS.grey, fontWeight: '700' }}>Clear</Text></Button>
              <Button mode="contained" icon={editing === null ? 'plus' : 'check'} buttonColor={COLORS.primary} textColor={COLORS.surface} style={s.btn} onPress={addItem}><Text style={{ color: COLORS.surface, fontWeight: '700' }}>{editing === null ? 'Add Item' : 'Update Item'}</Text></Button>
            </View>
          </View>
          {!!now.p && now.all > now.p.in_stock && <Text style={s.short}>{`Stock short by ${bagText(now.all - now.p.in_stock, now.pcs)} - production can be started after accepting`}</Text>}
        </View>

        {/* ---------- item table: free packets are shown as their own row, like on the bill ---------- */}
        <ScrollView horizontal style={s.table} contentContainerStyle={{ flexGrow: 1 }}>
          <View style={{ minWidth: TABLE_W, flexGrow: 1 }}>
            <Tr head cells={COLS.map((c) => c[0])} />
            {!lines.length && <Text style={s.none}>No items yet</Text>}
            {(() => { let no = 0; return lines.map((l, i) => {
              const c = calc[i];
              const paid = priceSaleLine({ qty: c.qty, pcs: c.pcs, bagRate: c.pcs ? num(l.bag_rate) : null, rate: num(l.rate), disc: num(l.disc_percent), gst: num(l.gst_percent) });
              const freeGst = Math.round((c.pr.gst - paid.gst) * 100) / 100;   // the two rows always add up to the saved line
              const pack = c.pcs ? n2(kgOf(c.pcs, c.p.weight_grams)) : '-';
              const bagsOf = (q) => (c.pcs ? q3(q / c.pcs) : '-');
              const name = c.p ? packLabel(c.p) : '';
              const act = (onDelete) => (
                <View style={{ flexDirection: 'row', justifyContent: 'center' }}>
                  <Pressable onPress={() => selectItem(i)} accessibilityRole="button" accessibilityLabel={`Select ${name}`} style={({ hovered }) => [s.icon, hovered && { backgroundColor: COLORS.infoBg }]}><MCI name="pencil-outline" size={18} color={COLORS.info} /></Pressable>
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
                  <Tr alt={a % 2 === 0} on={editing === i} cells={[a, title(false), bagsOf(c.qty), pack, c.qty, n2(c.pcs ? l.bag_rate : l.rate), n2(l.disc_percent), n2(paid.discount),
                    n2(l.gst_percent), n2(paid.gst), n2(paid.total), act(() => deleteItem(i))]} />
                  {!!c.free && <Tr alt={(a + 1) % 2 === 0} on={editing === i} cells={[a + 1, title(true), bagsOf(c.free), pack, c.free, n2(c.pcs ? (c.freeValue * c.pcs) / c.free : c.freeValue / c.free), n2(0), n2(0),
                    n2(l.gst_percent), n2(freeGst), n2(c.freeValue + freeGst), act(() => deleteFree(i))]} />}
                </View>
              );
            }); })()}
          </View>
        </ScrollView>
        <ErrorBox text={errors.items} />

        <View style={s.totals}>
          {[['Bags', q3(calc.reduce((x, c) => x + (c.pcs ? c.all / c.pcs : 0), 0))], ['Pieces', allPkts.toLocaleString('en-IN')], ['Weight', kgText(allKg)], ['Taxable', n2(t.sub)], ['GST', n2(t.gst)],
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
  box: { height: 50, marginTop: 6, borderWidth: 1, borderColor: COLORS.border, borderRadius: 10, paddingHorizontal: 12, backgroundColor: COLORS.surface, fontSize: 15, fontWeight: '600', color: COLORS.text },
  cap: { position: 'absolute', top: -2, left: 9, maxWidth: '88%', paddingHorizontal: 4, fontSize: 12, color: COLORS.grey, backgroundColor: COLORS.surface, borderRadius: 4 },
  hint: { fontSize: 11.5, fontWeight: '600', color: COLORS.grey, marginTop: 3, marginLeft: 4 },
  entryFoot: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: COLORS.line, paddingTop: 8, marginRight: 10 },
  factL: { fontSize: 11.5, fontWeight: '600', color: COLORS.grey },
  factV: { fontSize: 14, fontWeight: '800', color: COLORS.text, marginTop: 1, fontVariant: ['tabular-nums'] },
  short: { fontSize: 12.5, fontWeight: '700', color: COLORS.warn, marginTop: 6 },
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
