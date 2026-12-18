import React, { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { Text } from 'react-native-paper';
import api, { errMsg } from '../../api';
import ModalShell from '../ModalShell';
import FormField from '../FormField';
import FormRow from '../FormRow';
import SelectField from '../SelectField';
import DateField from '../DateField';
import { ErrorBox, ModalFooter, Label, InfoBox, todayStr } from '../FormBits';
import { LineCard, AddLineButton, TotalsBox } from '../purchase/FormParts';
import { priceLine, totals, num } from '../../purchase';
import { useSalesLookups, rateFromMrp, packLabel, taxLabel } from '../../sales';
import { COLORS, money } from '../../theme';

const blank = () => ({ packing_rate_id: null, quantity: '', rate: '', disc_percent: '', gst_percent: '' });

// Sales order: customer + packets of each pack size. Rate is before GST (defaults to MRP without GST, can be changed).
// Stock is shown while typing, but the order can be taken even when stock is short (production is started from the order).
export default function SalesOrderFormModal({ visible, id, customerId, onDismiss, onSaved }) {
  const { data: lk } = useSalesLookups(visible);
  const [f, setF] = useState({});
  const [lines, setLines] = useState([blank()]);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (val) => setF((p) => ({ ...p, [k]: val }));

  useEffect(() => {
    if (!visible) return;
    setErrors({}); setErr(''); setSaving(false);
    setF({ customer_id: customerId || null, order_date: todayStr(), delivery_date: '', customer_ref: '', delivery_address: '', advance_amount: '',remarks: '' });
    setLines([blank()]);
    if (!id) return;
    (async () => {
      try {
        const o = (await api.get(`/sales/orders/${id}`)).data.data;
        setF({ customer_id: o.customer_id, order_date: o.order_date, delivery_date: o.delivery_date || '', customer_ref: o.customer_ref || '', delivery_address: o.delivery_address || '', advance_amount: Number(o.advance_amount) > 0 ? String(o.advance_amount) : '',remarks: o.remarks || '' });
        setLines(o.lines.map((l) => ({ packing_rate_id: l.packing_rate_id, quantity: String(l.quantity), rate: String(l.rate), disc_percent: l.disc_percent ? String(l.disc_percent) : '', gst_percent: String(l.gst_percent) })));
      } catch (x) { setErr(errMsg(x)); }
    })();
  }, [visible, id, customerId]);

  const packs = lk?.packs || [];
  const packOf = (rid) => packs.find((p) => p.packing_rate_id === rid);
  const customerOpts = useMemo(() => (lk?.customers || []).map((c) => ({ value: c.id, label: `${c.customer_name}${c.city ? ` · ${c.city}` : ''}` })), [lk]);
  const customer = (lk?.customers || []).find((c) => c.id === f.customer_id);
  const setLine = (i, k) => (val) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: val } : l)));
  const pickPack = (i) => (rid) => {
    const p = packOf(rid);
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, packing_rate_id: rid, rate: p ? String(rateFromMrp(p.mrp, p.gst_percent)) : l.rate, gst_percent: p ? String(p.gst_percent) : l.gst_percent } : l)));
  };

  const priced = lines.map((l) => priceLine(num(l.quantity), num(l.rate), num(l.disc_percent), num(l.gst_percent)));
  const t = totals(priced);

  const save = async () => {
    const e = {};
    if (!f.customer_id) e.customer = 'Select the customer';
    const used = new Set();
    lines.forEach((l, i) => {
      if (!l.packing_rate_id) e[`p${i}`] = 'Select the product / size';
      else if (used.has(l.packing_rate_id)) e[`p${i}`] = 'Already added above';
      used.add(l.packing_rate_id);
      if (!(Number.isInteger(num(l.quantity)) && num(l.quantity) > 0)) e[`q${i}`] = 'Whole packets';
      if (!(num(l.rate) > 0)) e[`r${i}`] = 'Enter the rate';
    });
    if (f.delivery_date && f.delivery_date < f.order_date) e.delivery_date = 'Before the order date';
        if (num(f.advance_amount) < 0) e.advance = 'Cannot be negative';
    else if (num(f.advance_amount) > t.total + 0.001) e.advance = `More than the order total (${money(t.total)})`;
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true); setErr('');
    const body = { ...f, delivery_date: f.delivery_date || undefined,
      lines: lines.map((l) => ({ packing_rate_id: l.packing_rate_id, quantity: num(l.quantity), rate: l.rate, disc_percent: l.disc_percent || 0, gst_percent: l.gst_percent || 0 })) };
    try {
      const r = id ? await api.put(`/sales/orders/${id}`, body) : await api.post('/sales/orders', body);
      setSaving(false);
      onSaved && onSaved(r.data.data);
    } catch (x) { setErr(errMsg(x)); setSaving(false); }
  };

  const packOpts = packs.map((p) => ({ value: p.packing_rate_id, label: `${packLabel(p)} · MRP ${money(p.mrp)} · stock ${p.in_stock}` }));
  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="receipt-text-outline" maxWidth={800}
      title={id ? 'Edit Sales Order' : 'New Sales Order'} subtitle={customer ? `${customer.customer_name} · ${taxLabel(customer.tax_type)}` : 'Order received from a customer'}
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} label={id ? 'Save Order' : 'Create Order'} />}>
      <View>
        <SelectField label="Customer *" value={f.customer_id} options={customerOpts} onChange={set('customer_id')} error={errors.customer} disabled={!!customerId && !id} />
        {!!lk && !customerOpts.length && <InfoBox text="No customer yet. Add the customer first in Customers." />}
        <FormRow>
          <DateField label="Order date *" value={f.order_date} onChangeText={set('order_date')} />
          <DateField label="Delivery wanted by" value={f.delivery_date} onChangeText={set('delivery_date')} error={errors.delivery_date} min={f.order_date} />
        </FormRow>
        <FormRow>
          <FormField label="Customer PO / reference" value={f.customer_ref || ''} onChangeText={set('customer_ref')} maxLength={60} />
          <FormField label="Delivery address" value={f.delivery_address || ''} onChangeText={set('delivery_address')} maxLength={255} hint={customer?.address ? `Default: ${customer.address}` : undefined} />
        </FormRow>

        <Label style={{ marginTop: 6 }}>PRODUCTS</Label>
        {!!lk && !packs.length && <InfoBox text="No product has a pack size with MRP yet. Add it in Product & MRP." />}
        {lines.map((l, i) => {
          const p = packOf(l.packing_rate_id);
          const short = p && num(l.quantity) > p.in_stock;
          return (
            <LineCard key={i} index={i} title={p ? packLabel(p) : 'Select product'} onRemove={lines.length > 1 ? () => setLines((ls) => ls.filter((_, j) => j !== i)) : null}
              subtitle={p ? `MRP ${money(p.mrp)} · GST ${p.gst_percent}% · in stock ${p.in_stock} pkt` : null}>
              <SelectField label="Product & size *" value={l.packing_rate_id} options={packOpts} onChange={pickPack(i)} error={errors[`p${i}`]} />
              <FormRow>
                <FormField label="Packets *" digits value={l.quantity} onChangeText={setLine(i, 'quantity')} error={errors[`q${i}`]} />
                <FormField label="Rate / packet (before GST) *" numeric value={l.rate} onChangeText={setLine(i, 'rate')} error={errors[`r${i}`]} />
                <FormField label="Discount %" numeric value={l.disc_percent} onChangeText={setLine(i, 'disc_percent')} />
                <FormField label="GST %" numeric value={l.gst_percent} onChangeText={setLine(i, 'gst_percent')} />
              </FormRow>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: -4, marginBottom: 8, flexWrap: 'wrap' }}>
                <Text style={{ fontWeight: '700', color: short ? COLORS.warn : COLORS.ok, fontSize: 12.5 }}>
                  {p && num(l.quantity) > 0 ? (short ? `Stock short by ${num(l.quantity) - p.in_stock} pkt - production can be started after accepting` : 'In stock') : ''}
                </Text>
                <Text style={{ fontWeight: '800', color: COLORS.text }}>Line total {money(priced[i].total)}</Text>
              </View>
            </LineCard>
          );
        })}
        <AddLineButton label="Add product" onPress={() => setLines((ls) => [...ls, blank()])} />
        <TotalsBox rows={[{ label: 'Taxable value', value: t.sub }, { label: 'GST', value: t.gst }, { label: 'Order total', value: t.total, grand: true }]} />
              <FormRow>
          <FormField label="Advance payment received (₹)" numeric value={f.advance_amount || ''} onChangeText={set('advance_amount')} error={errors.advance}
            hint={num(f.advance_amount) > 0 ? `Balance after advance: ${money(Math.max(t.total - num(f.advance_amount), 0))}` : 'Leave blank if no advance'} />
          <View style={{ flex: 1 }} />
        </FormRow>
      
        <FormField label="Remarks" value={f.remarks || ''} onChangeText={set('remarks')} maxLength={255} />
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}
