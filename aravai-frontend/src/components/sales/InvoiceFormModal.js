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
import { priceLine, num } from '../../purchase';
import { creditLimitError } from '../../sales';
import { COLORS, money } from '../../theme';

const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;

// Invoice = deliver packets of an accepted order from finished goods stock (oldest batch first).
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
        setLines(o.lines.filter((l) => l.pending_qty > 0).map((l) => ({ ...l, qty: l.can_supply > 0 ? String(l.can_supply) : '' })));
      } catch (x) { setErr(errMsg(x)); }
      api.get('/sales/invoices/next-no').then((r) => setNextNo(r.data.data.invoice_no || '')).catch(() => {});
    })();
  }, [visible, orderId]);
  // selling price per packet with GST, compared with the printed MRP
  const mrpOver = (l) => {
    const each = Number(l.rate) * (1 - Number(l.disc_percent || 0) / 100) * (1 + Number(l.gst_percent || 0) / 100);
    return l.mrp > 0 && each > Number(l.mrp) + 0.005 ? Math.round(each * 100) / 100 : 0;
  };

  const setQty = (i) => (val) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, qty: val } : l)));
  const priced = lines.map((l) => priceLine(num(l.qty), l.rate, l.disc_percent, l.gst_percent));
  const sub = r2(priced.reduce((a, p) => a + p.taxable, 0));
  const gst = r2(priced.reduce((a, p) => a + p.gst, 0));
  const exact = r2(sub + gst);
  const total = Math.round(exact);
  const intra = order?.tax_type !== 'INTER';

  const save = async (override = false) => {
    const e = {};
    let any = false;
    lines.forEach((l, i) => {
      const q = num(l.qty);
      if (!q) return;
      any = true;
      if (!Number.isInteger(q) || q < 0) e[`q${i}`] = 'Whole packets';
      else if (q > l.pending_qty) e[`q${i}`] = `Only ${l.pending_qty} pending`;
      else if (q > l.in_stock) e[`q${i}`] = `Only ${l.in_stock} in stock`;
    });
    if (!any) e.lines = 'Enter the packets to deliver';
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true); setErr(''); setCredit(null);
    try {
      const r = await api.post('/sales/invoices', { order_id: orderId, ...f, override: override || undefined,
        lines: lines.filter((l) => num(l.qty) > 0).map((l) => ({ order_detail_id: l.id, quantity: num(l.qty) })) });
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
          <LineCard key={l.id} index={i} title={`${l.product_name} · ${l.packing_size_label}`}
            subtitle={`Pending ${l.pending_qty} pkt · in stock ${l.in_stock} pkt · ${money(l.rate)}${l.disc_percent ? ` - ${l.disc_percent}%` : ''} + GST ${l.gst_percent}%`}>
            <FormRow>
              <FormField label="Packets now" digits value={l.qty} onChangeText={setQty(i)} error={errors[`q${i}`]} />
              <View style={{ flex: 1, justifyContent: 'center', alignItems: 'flex-end', paddingBottom: 12 }}>
                <Text style={{ fontWeight: '800', color: COLORS.text }}>{money(priced[i].total)}</Text>
              </View>
            </FormRow>
            {l.in_stock < l.pending_qty && <Text style={{ color: COLORS.warn, fontWeight: '700', fontSize: 12.5, marginTop: -6, marginBottom: 8 }}>{`${l.pending_qty - l.in_stock} pkt short in stock - deliver the rest after production`}</Text>}
            {mrpOver(l) > 0 && <Text style={{ color: COLORS.danger, fontWeight: '700', fontSize: 12.5, marginTop: -4, marginBottom: 8 }}>{`Selling price with GST ${money(mrpOver(l))} per packet is above the MRP ${money(l.mrp)}`}</Text>}
            <Text onPress={() => setCard({ packing_rate_id: l.packing_rate_id, product_name: l.product_name, packing_size_label: l.packing_size_label, sku_code: l.sku_code })}
              style={{ color: COLORS.primary, fontWeight: '700', fontSize: 12.5, marginBottom: 8 }} accessibilityRole="link">View stock card</Text>
          </LineCard>
        ))}
        <ErrorBox text={errors.lines} />
        <TotalsBox rows={[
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
