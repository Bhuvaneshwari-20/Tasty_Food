import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Text } from 'react-native-paper';
import api, { errMsg } from '../../api';
import ModalShell from '../ModalShell';
import FormField from '../FormField';
import FormRow from '../FormRow';
import DateField from '../DateField';
import { ErrorBox, ModalFooter, Label, InfoBox, todayStr } from '../FormBits';
import { LineCard, TotalsBox } from '../purchase/FormParts';
import FgStockCardModal from './FgStockCardModal';
import { num } from '../../purchase';
import { creditLimitError, lineName, lineRate, bagText, kgText, kgOf, pricePart, freeValuePart } from '../../sales';
import { COLORS, money } from '../../theme';

const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;

// Invoice = deliver bags / loose packets / free packets of an accepted order from finished goods stock (oldest batch first). Less than ordered is fine.
// Price, discount and GST come from the order. Same state = CGST + SGST, other state = IGST. Total is rounded to the rupee.
export default function InvoiceFormModal({ visible, orderId, onDismiss, onSaved }) {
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
        const str = (x) => (x > 0 ? String(x) : '');
        setLines(o.lines.filter((l) => l.pending_total > 0).map((l) => { const pcs = l.pcs_per_bag;
          return { ...l, bags: pcs ? str(Math.floor(l.can_supply / pcs)) : '', loose: str(pcs ? l.can_supply % pcs : l.can_supply), free: str(l.can_supply_free) }; }));
      } catch (x) { setErr(errMsg(x)); }
      api.get('/sales/invoices/next-no').then((r) => setNextNo(r.data.data.invoice_no || '')).catch(() => {});
    })();
  }, [visible, orderId]);
  // selling price per packet with GST, compared with the printed MRP
  const mrpOver = (l) => {
    const each = (l.bag_rate !== null && l.pcs_per_bag ? l.bag_rate / l.pcs_per_bag : Number(l.rate)) * (1 - Number(l.disc_percent || 0) / 100) * (1 + Number(l.gst_percent || 0) / 100);
    return l.mrp > 0 && each > Number(l.mrp) + 0.005 ? Math.round(each * 100) / 100 : 0;
  };

  const setLine = (i, k) => (val) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: val } : l)));
  const calc = lines.map((l) => { const qty = (l.pcs_per_bag ? num(l.bags) * l.pcs_per_bag : 0) + num(l.loose); const free = num(l.free); return { qty, free, all: qty + free }; });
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
      if (!e[`q${i}`] && all > left) e[`q${i}`] = `Only ${bagText(left, l.pcs_per_bag)} in stock`;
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

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="file-document-outline" maxWidth={720}
      title={nextNo ? `New Invoice · ${nextNo}` : 'New Invoice'} subtitle={order ? `${order.order_no} · ${order.customer_name}` : 'Deliver from finished goods stock'}
      footer={credit && credit.canOverride
        ? <ModalFooter onCancel={() => setCredit(null)} onSave={() => save(true)} saving={saving} label="Override credit limit" color={COLORS.warn} icon="alert-decagram-outline" />
        : <ModalFooter onCancel={onDismiss} onSave={() => save(false)} saving={saving} disabled={!order} label="Save Invoice" />}>
      <View>
        <Label>PACKETS TO DELIVER</Label>
        {!!order && !lines.length && <InfoBox tone="ok" text="Nothing is pending on this order." />}
        {lines.map((l, i) => (
          <LineCard key={l.id} index={i} title={lineName(l)}
            subtitle={`Pending ${bagText(l.pending_qty, l.pcs_per_bag)}${l.pending_free ? ` + ${l.pending_free} free` : ''} · in stock ${bagText(l.in_stock, l.pcs_per_bag)} · ${lineRate(l)} + GST ${l.gst_percent}%`}>
            <FormRow>
              {l.pcs_per_bag ? <FormField label="Bags now" digits value={l.bags} onChangeText={setLine(i, 'bags')} error={errors[`q${i}`]} /> : null}
              <FormField label={l.pcs_per_bag ? 'Loose packets now' : 'Packets now'} digits value={l.loose} onChangeText={setLine(i, 'loose')} error={l.pcs_per_bag ? undefined : errors[`q${i}`]} />
              {l.pending_free > 0 && <FormField label="Free packets now" digits value={l.free} onChangeText={setLine(i, 'free')} error={errors[`f${i}`]} />}
              <View style={{ flex: 1, justifyContent: 'center', alignItems: 'flex-end', paddingBottom: 12 }}>
                <Text style={{ fontWeight: '800', color: COLORS.text }}>{money(priced[i].total)}</Text>
                <Text style={{ fontSize: 12, fontWeight: '600', color: COLORS.grey }}>{`${calc[i].all.toLocaleString('en-IN')} pkts · ${kgText(kgOf(calc[i].all, l.weight_grams))}`}</Text>
              </View>
            </FormRow>
            {l.in_stock < l.pending_total && <Text style={{ color: COLORS.warn, fontWeight: '700', fontSize: 12.5, marginTop: -6, marginBottom: 8 }}>{`${bagText(l.pending_total - l.in_stock, l.pcs_per_bag)} short in stock - deliver the rest after production`}</Text>}
            {mrpOver(l) > 0 && <Text style={{ color: COLORS.danger, fontWeight: '700', fontSize: 12.5, marginTop: -4, marginBottom: 8 }}>{`Selling price with GST ${money(mrpOver(l))} per packet is above the MRP ${money(l.mrp)}`}</Text>}
            <Text onPress={() => setCard({ packing_rate_id: l.packing_rate_id, product_name: l.product_name, packing_size_label: l.packing_size_label, sku_code: l.sku_code })}
              style={{ color: COLORS.primary, fontWeight: '700', fontSize: 12.5, marginBottom: 8 }} accessibilityRole="link">View stock card</Text>
          </LineCard>
        ))}
        <ErrorBox text={errors.lines} />
        <TotalsBox rows={[
          { label: 'Quantity', text: `${allPkts.toLocaleString('en-IN')} packets · ${kgText(allKg)}` },
          { label: 'Taxable value', value: sub },
          intra ? { label: 'CGST', value: r2(gst / 2) } : { label: 'IGST', value: gst },
          intra && { label: 'SGST', value: r2(gst - r2(gst / 2)) },
          Math.abs(total - exact) > 0.001 && { label: 'Round off', value: r2(total - exact) },
          { label: 'Invoice total', value: total, grand: true },
        ]} />
        <FormRow>
          <DateField label="Invoice date *" value={f.invoice_date} onChangeText={(v) => setF((p) => ({ ...p, invoice_date: v }))} min={order?.order_date} />
          <FormField label="Vehicle no" value={f.vehicle_no} onChangeText={(v) => setF((p) => ({ ...p, vehicle_no: v.toUpperCase() }))} maxLength={30} />
        </FormRow>
        <FormRow>
          <FormField label="Transport" value={f.transport} onChangeText={(v) => setF((p) => ({ ...p, transport: v }))} maxLength={100} />
          <FormField label="Remarks" value={f.remarks} onChangeText={(v) => setF((p) => ({ ...p, remarks: v }))} maxLength={255} />
        </FormRow>
        {!!credit && <InfoBox text={credit.canOverride ? `${credit.message}` : credit.message} />}
        <ErrorBox text={err} />
        <FgStockCardModal sku={card} onDismiss={() => setCard(null)} />
      </View>
    </ModalShell>
  );
}
