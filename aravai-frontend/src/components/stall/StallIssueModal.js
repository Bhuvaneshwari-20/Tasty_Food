import React, { useEffect, useMemo, useState } from 'react';
import { View, ActivityIndicator } from 'react-native';
import { Text } from 'react-native-paper';
import api, { errMsg } from '../../api';
import ModalShell from '../ModalShell';
import FormField from '../FormField';
import FormRow from '../FormRow';
import SelectField from '../SelectField';
import DateField from '../DateField';
import { ErrorBox, InfoBox, ModalFooter, Label, todayStr } from '../FormBits';
import { LineCard, AddLineButton, TotalsBox } from '../purchase/FormParts';
import { DATE_RE, nextKey, num } from '../../productionUtils';
import { n, ymdOnly } from '../../stall';
import { COLORS, fmt, money } from '../../theme';

const r2 = (x) => Math.round(Number(x || 0) * 100) / 100;
const newLine = () => ({ key: nextKey(), product: null, rate: null, lot: null, qty: '', price: '' });

// Issue finished goods to a stall. Products, pack sizes, batches and stock come from the Finished Goods API
// (GET /sales/finished-goods). One stall can take many products; the same batch can not be issued beyond its stock.
export default function StallIssueModal({ visible, stall, onDismiss, onSaved }) {
  const [fg, setFg] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadErr, setLoadErr] = useState('');
  const [lines, setLines] = useState([newLine()]);
  const [f, setF] = useState({ issue_date: todayStr(), remarks: '' });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const loadStock = async () => {
    setLoading(true); setLoadErr('');
    try { setFg((await api.get('/sales/finished-goods')).data.data.items || []); } catch (x) { setLoadErr(errMsg(x)); }
    setLoading(false);
  };

  useEffect(() => {
    if (!visible) return;
    setLines([newLine()]); setErrors({}); setErr(''); setSaving(false);
    setF({ issue_date: todayStr(), remarks: '' });
    loadStock(); // always fresh stock: it changes with every packing / invoice / return
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  // only pack sizes that still have a batch with stock
  const inStock = useMemo(() => fg.map((it) => ({ ...it, lots: (it.lots || []).filter((l) => n(l.available) > 0) })).filter((it) => it.lots.length), [fg]);
  const productOpts = useMemo(() => [...new Set(inStock.map((it) => it.product_name))].sort().map((p) => ({ value: p, label: p })), [inStock]);
  const rateOf = (l) => inStock.find((it) => it.packing_rate_id === l.rate) || null;
  const lotOf = (l) => (rateOf(l)?.lots || []).find((x) => x.fg_stock_id === l.lot) || null;
  // stock of a batch after the other lines of this form
  const leftIn = (l, i) => {
    const lot = lotOf(l);
    if (!lot) return 0;
    const taken = lines.reduce((a, o, j) => (j !== i && o.lot === l.lot && o.rate === l.rate ? a + num(o.qty) : a), 0);
    return n(lot.available) - taken;
  };

  const setLine = (i, patch) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const pickProduct = (i, product) => setLine(i, { product, rate: null, lot: null, price: '' });
  const pickSize = (i, rate) => {
    const it = inStock.find((x) => x.packing_rate_id === rate);
    setLine(i, { rate, lot: it && it.lots.length === 1 ? it.lots[0].fg_stock_id : null, price: it && it.mrp ? String(it.mrp) : '' });
  };

  const total = r2(lines.reduce((a, l) => a + num(l.qty) * num(l.price), 0));
  const packets = lines.reduce((a, l) => a + num(l.qty), 0);

  const save = async () => {
    const e = {};
    if (!DATE_RE.test(f.issue_date)) e.issue_date = 'Use YYYY-MM-DD';
    else if (stall?.stall_date && f.issue_date < ymdOnly(stall.stall_date)) e.issue_date = 'Before the stall date';
    lines.forEach((l, i) => {
      if (!l.product) e[`p${i}`] = 'Select the product';
      if (!l.rate) e[`r${i}`] = 'Select the pack size';
      if (!l.lot) e[`b${i}`] = 'Select the batch';
      const q = num(l.qty);
      if (!q || !Number.isInteger(q) || q <= 0) e[`q${i}`] = 'Enter whole packets';
      else if (l.lot && q > leftIn(l, i)) e[`q${i}`] = `Only ${fmt(leftIn(l, i))} available`;
      if (!(num(l.price) > 0)) e[`s${i}`] = 'Enter the selling price';
    });
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true); setErr('');
    try {
      const r = await api.post(`/stalls/${stall.id}/issue`, {
        issue_date: f.issue_date, remarks: f.remarks.trim(),
        items: lines.map((l) => ({ packing_rate_id: l.rate, batch_id: lotOf(l).batch_id || undefined, fg_stock_id: l.lot, quantity: num(l.qty), selling_price: num(l.price) })),
      });
      setSaving(false);
      onSaved && onSaved(r.data.data, { packets, total });
    } catch (x) { setErr(errMsg(x)); setSaving(false); }
  };

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="package-variant-closed" maxWidth={760}
      title="Issue Finished Goods" subtitle={stall ? `${stall.stall_no} · ${stall.name}` : ''}
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} disabled={loading || !!loadErr || !inStock.length} label="Issue to Stall" icon="check" />}>
      <View>
        {loading && <ActivityIndicator style={{ margin: 24 }} color={COLORS.primary} />}
        {!!loadErr && (
          <View>
            <ErrorBox text={loadErr} />
            <Text onPress={loadStock} style={{ color: COLORS.primary, fontWeight: '800', marginTop: 10 }}>Try again</Text>
          </View>
        )}
        {!loading && !loadErr && !inStock.length && <InfoBox text="No finished goods stock is available to issue." />}
        {!loading && !loadErr && !!inStock.length && (
          <>
            <FormRow>
              <DateField label="Issue date *" value={f.issue_date} onChangeText={(v) => setF((p) => ({ ...p, issue_date: v }))} error={errors.issue_date} min={ymdOnly(stall?.stall_date) || undefined} />
              <FormField label="Remarks" value={f.remarks} onChangeText={(v) => setF((p) => ({ ...p, remarks: v }))} maxLength={255} />
            </FormRow>

            <Label>PRODUCTS</Label>
            {lines.map((l, i) => {
              const it = rateOf(l);
              const sizeOpts = inStock.filter((x) => x.product_name === l.product).map((x) => ({ value: x.packing_rate_id, label: `${x.packing_size_label} · ${fmt(x.available)} in stock` }));
              const lotOpts = (it?.lots || []).map((x) => ({ value: x.fg_stock_id, label: `${x.batch_no} · ${fmt(x.available)} pkt` }));
              const left = l.lot ? leftIn(l, i) : null;
              return (
                <LineCard key={l.key} index={i} title={l.product ? `${l.product}${it ? ` · ${it.packing_size_label}` : ''}` : 'Select a product'}
                  subtitle={left !== null ? `Available in this batch: ${fmt(left)} packets` : undefined}
                  onRemove={lines.length > 1 ? () => setLines((ls) => ls.filter((_, j) => j !== i)) : undefined}>
                  <FormRow>
                    <SelectField label="Product *" value={l.product} options={productOpts} onChange={(v) => pickProduct(i, v)} error={errors[`p${i}`]} />
                    <SelectField label="Packing size *" value={l.rate} options={sizeOpts} onChange={(v) => pickSize(i, v)} error={errors[`r${i}`]} disabled={!l.product} />
                  </FormRow>
                  <FormRow>
                    <SelectField label="Batch number *" value={l.lot} options={lotOpts} onChange={(v) => setLine(i, { lot: v })} error={errors[`b${i}`]} disabled={!l.rate} />
                    <FormField label="Issue quantity *" digits value={l.qty} onChangeText={(v) => setLine(i, { qty: v })} error={errors[`q${i}`]} hint={left !== null ? `Up to ${fmt(left)}` : undefined} />
                  </FormRow>
                  <FormRow>
                    <FormField label="Selling price per packet (₹) *" numeric value={l.price} onChangeText={(v) => setLine(i, { price: v })} error={errors[`s${i}`]}
                      hint={it?.mrp ? `MRP ${money(it.mrp)}` : undefined} />
                    <FormField label="Line value (₹)" value={num(l.qty) && num(l.price) ? String(r2(num(l.qty) * num(l.price))) : ''} onChangeText={() => {}} disabled hint="Quantity × price" />
                  </FormRow>
                </LineCard>
              );
            })}
            <AddLineButton label="Add another product" onPress={() => setLines((ls) => [...ls, newLine()])} />
            <TotalsBox rows={[{ label: 'Packets issued', text: fmt(packets) }, { label: 'Stock value at selling price', value: total, grand: true }]} />
          </>
        )}
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}
