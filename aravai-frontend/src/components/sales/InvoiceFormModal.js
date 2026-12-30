import React, { useEffect, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { Text, Button, ActivityIndicator } from 'react-native-paper';
import api, { errMsg } from '../../api';
import ModalShell from '../ModalShell';
import DateField from '../DateField';
import { ErrorBox, ModalFooter, InfoBox, todayStr } from '../FormBits';
import LabField from '../lab/LabField';
import { Hold } from '../lab/PurchaseTests';
import useLayout from '../../hooks/useLayout';
import FgStockCardModal from './FgStockCardModal';
import { num } from '../../purchase';
import { creditLimitError, lineName, lineRate, bagText, kgText, kgOf, pricePart, freeValuePart } from '../../sales';
import { COLORS, money } from '../../theme';

const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;

const pk = (n) => Number(n || 0).toLocaleString('en-IN');

// Free packets that go with `qty` paid packets, in the ratio of the order: ordered 1,000 + 100 free -> 800 gets 80. Part packets are rounded down;
// they are not lost: earlier invoices are counted too, and the last paid packets always bring every free packet that is left.
export function freeFor(l, qty) {
  if (!(l.pending_free > 0)) return 0;
  if (qty >= l.pending_qty) return l.pending_free;
  if (!(qty > 0) || !(l.quantity > 0)) return 0;
  const due = Math.floor(((Number(l.delivered_qty) + qty) * l.free_qty) / l.quantity + 1e-9) - Number(l.delivered_free);
  return Math.min(Math.max(due, 0), l.pending_free);
}
// the most paid packets whose free packets also fit in the stock: 800 in stock -> 728 + 72 free
export function fitStock(l, stock) {
  let qty = Math.min(l.pending_qty, stock);
  while (qty > 0 && qty + freeFor(l, qty) > stock) qty -= 1;
  return { qty, free: Math.min(freeFor(l, qty), Math.max(stock - qty, 0)) };
}

// Invoice = deliver bags / loose packets / free packets of an accepted order from finished goods stock (oldest batch first). Less than ordered is fine.
// Price, discount and GST come from the order. Same state = CGST + SGST, other state = IGST. Total is rounded to the rupee.
export default function InvoiceFormModal({ visible, orderId, onDismiss, onSaved }) {
  const { isPhone, width } = useLayout();
  const wide = width >= 940;   // bill beside the items; smaller screens: below them
  const [order, setOrder] = useState(null);
  const [lines, setLines] = useState([]);
  const [f, setF] = useState({ invoice_date: '', vehicle_no: '', transport: '', remarks: '' });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const [nextNo, setNextNo] = useState('');
  const [card, setCard] = useState(null);
  const [credit, setCredit] = useState(null); // { message, canOverride } after a CREDIT_LIMIT refusal

  useEffect(() => {
    if (!visible) return;
    setErrors({}); setErr(''); setSaving(false); setOrder(null); setLines([]); setCredit(null); setNextNo('');
    setF({ invoice_date: todayStr(), vehicle_no: '', transport: '', remarks: '' });
    (async () => {
      try {
        const o = (await api.get(`/sales/orders/${orderId}`)).data.data;
        setOrder(o);
        setLines(o.lines.filter((l) => l.pending_total > 0).map((l) => { const a = fitStock(l, l.in_stock); return { ...l, ...split(l, a.qty), free: str(a.free) }; }));
      } catch (x) { setErr(errMsg(x)); }
      api.get('/sales/invoices/next-no').then((r) => setNextNo(r.data.data.invoice_no || '')).catch(() => {});
    })();
  }, [visible, orderId]);
  // selling price per packet with GST, compared with the printed MRP
  const mrpOver = (l) => {
    const each = (l.bag_rate !== null && l.pcs_per_bag ? l.bag_rate / l.pcs_per_bag : Number(l.rate)) * (1 - Number(l.disc_percent || 0) / 100) * (1 + Number(l.gst_percent || 0) / 100);
    return l.mrp > 0 && each > Number(l.mrp) + 0.005 ? Math.round(each * 100) / 100 : 0;
  };

  const str = (x) => (x > 0 ? String(x) : '');
  const split = (l, qty) => (l.pcs_per_bag ? { bags: str(Math.floor(qty / l.pcs_per_bag)), loose: str(qty % l.pcs_per_bag) } : { bags: '', loose: str(qty) });
  const paidOf = (l) => (l.pcs_per_bag ? num(l.bags) * l.pcs_per_bag : 0) + num(l.loose);
  // paid packets typed -> the free packets follow by themselves. The free box can still be changed after that.
  const setLine = (i, k) => (val) => {
    setLines((ls) => ls.map((l, j) => { if (j !== i) return l; const x = { ...l, [k]: val }; return k === 'free' ? x : { ...x, free: str(freeFor(l, paidOf(x))) }; }));
    setErrors((p) => ({ ...p, [`q${i}`]: undefined, [`f${i}`]: undefined, lines: undefined }));
  };
  const useFit = (i) => { setLines((ls) => ls.map((l, j) => { if (j !== i) return l; const a = fitStock(l, l.in_stock); return { ...l, ...split(l, a.qty), free: str(a.free) }; })); setErrors({}); };
  const calc = lines.map((l) => { const qty = paidOf(l); const free = num(l.free); return { qty, free, all: qty + free }; });
  const priced = lines.map((l, i) => pricePart(l, calc[i].qty, freeValuePart(l, calc[i].free, l.pending_free, l.pending_free_value)));
  const allPkts = calc.reduce((a, c) => a + c.all, 0);
  const allKg = lines.reduce((a, l, i) => a + kgOf(calc[i].all, l.weight_grams), 0);
  const sub = r2(priced.reduce((a, p) => a + p.taxable, 0));
  const gst = r2(priced.reduce((a, p) => a + p.gst, 0));
  const exact = r2(sub + gst);
  const total = Math.round(exact);
  const intra = order?.tax_type !== 'INTER';

  const save = async (override = false) => {
    const e = {};
    let any = false;
    lines.forEach((l, i) => {
      const { qty, free, all } = calc[i];
      if (!all) return;
      any = true;
      if (qty > l.pending_qty) e[`q${i}`] = `Only ${bagText(l.pending_qty, l.pcs_per_bag)} pending`;
      if (free > l.pending_free) e[`f${i}`] = `Only ${l.pending_free} pending`;
      // two lines of the same pack size (older orders) share the same stock
      const used = lines.reduce((s, x, j) => s + (j < i && x.packing_rate_id === l.packing_rate_id ? calc[j].all : 0), 0);
      const left = Math.max((l.stock_total ?? l.in_stock) - used, 0);
      if (!e[`q${i}`] && all > left) e[`q${i}`] = free ? `${pk(qty)} + ${pk(free)} free = ${pk(all)}, only ${pk(left)} are in bags` : `Only ${pk(left)} are in bags`;
    });
    if (!any) e.lines = 'Enter the packets to deliver';
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true); setErr(''); setCredit(null);
    try {
      const r = await api.post('/sales/invoices', { order_id: orderId, ...f, override: override || undefined,
        lines: lines.map((l, i) => ({ order_detail_id: l.id, free_qty: calc[i].free, ...(l.pcs_per_bag ? { bags: num(l.bags), loose_pkts: num(l.loose) } : { quantity: num(l.loose) }) }))
          .filter((_, i) => calc[i].all > 0) });
      setSaving(false);
      onSaved && onSaved(r.data.data);
    } catch (x) {
      const cl = creditLimitError(x);
      if (cl) setCredit(cl); else setErr(errMsg(x));
      setSaving(false);
    }
  };

  const setAll = (i, mode) => {   // mode: fit = everything the bags allow, none = nothing of this item now
    if (mode === 'fit') { useFit(i); return; }
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, bags: '', loose: '', free: '' } : l))); setErrors({});
  };
  const digits = (fn) => (x) => fn(x.replace(/[^0-9]/g, ''));

  // one item: Packets + Free = Total
  const item = (l, i) => {
    const c = calc[i]; const over = c.all > l.in_stock; const bad = errors[`q${i}`] || errors[`f${i}`]; const fit = fitStock(l, l.in_stock);
    const leftPaid = Math.max(l.pending_qty - c.qty, 0); const leftFree = Math.max(l.pending_free - c.free, 0);
    const box = isPhone ? s.inPhone : s.in;
    return (
      <View key={l.id} style={[s.item, (over || !!bad) && { borderColor: COLORS.danger }]}>
        <View style={s.top}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.name}>{l.product_name}{l.is_free ? ' (Free)' : ''}</Text>
            <Text style={s.pack}>{`${l.packing_size_label} packet`}<Text style={s.sub}>{`   ${lineRate(l)}${l.gst_percent ? ` + GST ${l.gst_percent}%` : ' · no GST'}`}</Text></Text>
          </View>
          <Text style={s.amount}>{money(priced[i].total)}</Text>
        </View>
        <View style={s.facts}>
          <Text style={s.fact}>{'Customer needs  '}<Text style={s.factN}>{`${pk(l.pending_qty)}${l.pending_free ? ` + ${pk(l.pending_free)} free` : ''}`}</Text></Text>
          <Text style={s.fact}>{'In bags  '}<Text style={[s.factN, { color: l.in_stock >= l.pending_total ? COLORS.ok : COLORS.warn }]}>{pk(l.in_stock)}</Text></Text>
        </View>
        <View style={s.sum}>
          {!!l.pcs_per_bag && <LabField label="Bags" value={l.bags} numeric onChangeText={digits(setLine(i, 'bags'))} accessibilityLabel={`Bags of ${lineName(l)}`} style={box} />}
          {!!l.pcs_per_bag && <Text style={s.sign}>+</Text>}
          <LabField label={l.pcs_per_bag ? 'Loose packets' : 'Packets to give'} value={l.loose} numeric onChangeText={digits(setLine(i, 'loose'))} accessibilityLabel={`Packets of ${lineName(l)}`} style={box} />
          {l.pending_free > 0 && <Text style={s.sign}>+</Text>}
          {l.pending_free > 0 && <LabField label="Free (automatic)" value={l.free} numeric onChangeText={digits(setLine(i, 'free'))} accessibilityLabel={`Free packets of ${lineName(l)}`} style={box} />}
          <Text style={s.sign}>=</Text>
          <View style={[box, s.total, over && { backgroundColor: COLORS.dangerBg }]}>
            <Text style={[s.totalL, over && { color: COLORS.danger }]}>Total</Text>
            <Text style={[s.totalN, over && { color: COLORS.danger }]} numberOfLines={1}>{pk(c.all)}</Text>
            <Text style={s.sub} numberOfLines={1}>{kgText(kgOf(c.all, l.weight_grams))}</Text>
          </View>
        </View>
        {over ? (
          <View style={[s.note, { backgroundColor: COLORS.dangerBg }]}>
            <Text style={[s.noteT, { color: COLORS.danger }]}>{`Only ${pk(l.in_stock)} packets are in bags, ${pk(c.all - l.in_stock)} too many.`}</Text>
            {l.in_stock > 0 && <Button compact mode="contained" buttonColor={COLORS.danger} onPress={() => setAll(i, 'fit')} style={{ borderRadius: 9 }}>{`Use ${pk(fit.qty)}${fit.free ? ` + ${pk(fit.free)} free` : ''}`}</Button>}
          </View>
        ) : bad ? (
          <View style={[s.note, { backgroundColor: COLORS.dangerBg }]}><Text style={[s.noteT, { color: COLORS.danger }]}>{bad}</Text></View>
        ) : leftPaid + leftFree > 0 ? (
          <View style={[s.note, { backgroundColor: COLORS.warnBg }]}>
            <Text style={[s.noteT, { color: COLORS.warn }]}>{`Still to give after this: ${pk(leftPaid)}${leftFree ? ` + ${pk(leftFree)} free` : ''}.${l.shortage ? ` ${pk(l.shortage)} packets have to be made.` : l.to_bundle ? ` To give all now, first bundle ${pk(l.to_bundle)} packets.` : ''}`}</Text>
          </View>
        ) : <View style={[s.note, { backgroundColor: COLORS.okBg }]}><Text style={[s.noteT, { color: COLORS.ok }]}>This item is fully given.</Text></View>}
        {mrpOver(l) > 0 && <View style={[s.note, { backgroundColor: COLORS.dangerBg }]}><Text style={[s.noteT, { color: COLORS.danger }]}>{`Selling price with GST ${money(mrpOver(l))} is above the MRP ${money(l.mrp)}`}</Text></View>}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 18 }}>
          {c.all > 0 ? <Text onPress={() => setAll(i, 'none')} accessibilityRole="button" style={s.link}>Do not give this now</Text>
            : l.in_stock > 0 && <Text onPress={() => setAll(i, 'fit')} accessibilityRole="button" style={s.link}>{`Give ${pk(fit.qty)}${fit.free ? ` + ${pk(fit.free)} free` : ''}`}</Text>}
          <Text onPress={() => setCard({ packing_rate_id: l.packing_rate_id, product_name: l.product_name, packing_size_label: l.packing_size_label, sku_code: l.sku_code })} accessibilityRole="link" style={s.link}>Stock history</Text>
        </View>
      </View>
    );
  };

  const allFree = calc.reduce((a, c) => a + c.free, 0);
  const row = (label, value) => <View key={label} style={s.billR}><Text style={s.billL}>{label}</Text><Text style={s.billV}>{value}</Text></View>;
  const bill = (
    <View style={wide ? { width: 316 } : { marginTop: 4 }}>
      <View style={s.bill}>
        <Text style={s.billT}>Bill</Text>
        {row('Packets', pk(allPkts - allFree))}
        {allFree > 0 && row('Free packets', pk(allFree))}
        {row('Weight', kgText(allKg))}
        <View style={s.rule} />
        {row('Amount before GST', money(sub))}
        {intra ? [row('CGST', money(r2(gst / 2))), row('SGST', money(r2(gst - r2(gst / 2))))] : row('IGST', money(gst))}
        {Math.abs(total - exact) > 0.001 && row('Round off', money(r2(total - exact)))}
        <View style={s.grand}><Text style={s.grandL}>Total</Text><Text style={s.grandV} numberOfLines={1} adjustsFontSizeToFit>{money(total)}</Text></View>
      </View>
      <View style={s.info}>
        <DateField label="Invoice date *" value={f.invoice_date} onChangeText={(v) => setF((p) => ({ ...p, invoice_date: v }))} min={order?.order_date} />
        <LabField label="Vehicle no" value={f.vehicle_no} onChangeText={(v) => setF((p) => ({ ...p, vehicle_no: v.toUpperCase() }))} maxLength={30} style={{ marginTop: 6 }} />
        <LabField label="Transport" value={f.transport} onChangeText={(v) => setF((p) => ({ ...p, transport: v }))} maxLength={100} />
        <LabField label="Remarks" value={f.remarks} onChangeText={(v) => setF((p) => ({ ...p, remarks: v }))} maxLength={255} style={{ marginBottom: 2 }} />
      </View>
    </View>
  );

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="file-document-outline" maxWidth={1040}
      title={nextNo ? `New Invoice · ${nextNo}` : 'New Invoice'} subtitle={order ? `${order.customer_name} · ${order.order_no}` : 'Deliver from finished goods stock'}
      footer={credit && credit.canOverride
        ? <ModalFooter onCancel={() => setCredit(null)} onSave={() => save(true)} saving={saving} label="Override credit limit" color={COLORS.warn} icon="alert-decagram-outline" />
        : <ModalFooter onCancel={onDismiss} onSave={() => save(false)} saving={saving} disabled={!order} label={allPkts ? `Save Invoice · ${money(total)}` : 'Save Invoice'} />}>
      <View>
        <Hold node={(
          <View>
            {!order && !err && <ActivityIndicator color={COLORS.primary} style={{ margin: 40 }} />}
            {!!order && !lines.length && <InfoBox tone="ok" text="Nothing is pending on this order." />}
            {!!order && !!lines.length && (
              <View style={wide && { flexDirection: 'row', gap: 16, alignItems: 'flex-start' }}>
                <View style={wide && { flex: 1, minWidth: 0 }}>{lines.map(item)}<ErrorBox text={errors.lines} /></View>
                {bill}
              </View>
            )}
            {!!credit && <InfoBox text={credit.message} />}
            <ErrorBox text={err} />
          </View>
        )} />
        <FgStockCardModal sku={card} onDismiss={() => setCard(null)} />
      </View>
    </ModalShell>
  );
}

const s = StyleSheet.create({
  item: { borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 16, backgroundColor: '#fff', padding: 16, marginBottom: 14 },
  top: { flexDirection: 'row', alignItems: 'flex-start' },
  name: { fontSize: 16, fontWeight: '800', color: COLORS.text },
  pack: { fontSize: 13.5, fontWeight: '800', color: COLORS.primary, marginTop: 2 },
  sub: { fontSize: 12.5, fontWeight: '600', color: COLORS.grey },
  amount: { fontSize: 18, fontWeight: '900', color: COLORS.text, marginLeft: 12, fontVariant: ['tabular-nums'] },
  facts: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 26, rowGap: 2, marginTop: 10, marginBottom: 14 },
  fact: { fontSize: 13.5, fontWeight: '600', color: COLORS.grey },
  factN: { fontWeight: '800', color: COLORS.text },
  sum: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end' },
  in: { flex: 1, minWidth: 104, marginBottom: 12 },
  inPhone: { flexGrow: 1, flexBasis: '34%', marginBottom: 12 },
  sign: { fontSize: 22, fontWeight: '800', color: COLORS.grey, marginHorizontal: 9, marginBottom: 23 },
  total: { height: 78, borderRadius: 12, backgroundColor: COLORS.surface2, paddingHorizontal: 14, justifyContent: 'center' },
  totalL: { fontSize: 12.5, fontWeight: '800', color: COLORS.textSoft },
  totalN: { fontSize: 22, fontWeight: '900', color: COLORS.text, fontVariant: ['tabular-nums'] },
  note: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, borderRadius: 10, paddingHorizontal: 13, paddingVertical: 9, marginBottom: 10 },
  noteT: { flexGrow: 1, flexShrink: 1, fontSize: 13, fontWeight: '700' },
  link: { fontSize: 13, fontWeight: '800', color: COLORS.primary, paddingVertical: 3 },
  bill: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 16, backgroundColor: COLORS.surface2, padding: 16, marginBottom: 14 },
  billT: { fontSize: 16, fontWeight: '800', color: COLORS.text, marginBottom: 6 },
  billR: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 },
  billL: { fontSize: 13.5, fontWeight: '600', color: COLORS.grey },
  billV: { fontSize: 13.5, fontWeight: '800', color: COLORS.text, fontVariant: ['tabular-nums'] },
  rule: { height: 1, backgroundColor: COLORS.border, marginVertical: 7 },
  grand: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: COLORS.okBg, borderRadius: 12, paddingHorizontal: 13, paddingVertical: 11, marginTop: 9 },
  grandL: { fontSize: 15, fontWeight: '800', color: COLORS.ok },
  grandV: { flexShrink: 1, marginLeft: 10, fontSize: 23, fontWeight: '900', color: COLORS.text, fontVariant: ['tabular-nums'] },
  info: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 16, padding: 16, marginBottom: 6 },
});
