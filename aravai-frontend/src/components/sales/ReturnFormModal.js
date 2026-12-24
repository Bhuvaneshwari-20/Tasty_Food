import React, { useEffect, useMemo, useState } from 'react';
import { View, Pressable } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../../api';
import ModalShell from '../ModalShell';
import FormField from '../FormField';
import FormRow from '../FormRow';
import SelectField from '../SelectField';
import DateField from '../DateField';
import { ErrorBox, ModalFooter, Label, InfoBox, todayStr } from '../FormBits';
import { LineCard, TotalsBox, Segmented } from '../purchase/FormParts';
import { num } from '../../purchase';
import { RESOLUTIONS, RETURN_REASONS, lineName, lineRate, bagText, pricePart, freeValuePart } from '../../sales';
import { COLORS, money } from '../../theme';

const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;
const CONDITIONS = [{ value: 'RESALEABLE', label: 'Resaleable', icon: 'package-variant-closed-check' }, { value: 'DAMAGED', label: 'Damaged', icon: 'package-variant-remove' }];
const REASON_OPTS = RETURN_REASONS.map((r) => ({ value: r, label: r }));
const RES_HINT = {
  CREDIT: 'The value is taken off what the customer owes (settled at once).',
  REFUND: 'Money is paid back to the customer (only money already received on this invoice). Settle the return when the refund is paid.',
  REPLACEMENT: 'New packets are sent. Settle the return when they leave - they are taken from stock then. The balance does not change.',
};

// Sales return = GST credit note: pick the invoice, then packets returned per line (condition + reason).
export default function ReturnFormModal({ visible, invoiceId, onDismiss, onSaved }) {
  const [invoices, setInvoices] = useState([]);
  const [inv, setInv] = useState(null);
  const [lines, setLines] = useState([]);
  const [f, setF] = useState({});
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const loadInvoice = async (id) => {
    setInv(null); setLines([]); setErr('');
    if (!id) return;
    try {
      const d = (await api.get('/sales/returns/invoices', { params: { invoice_id: id } })).data.data.items[0];
      setInv(d);
      setLines(d.lines.filter((l) => l.can_return + l.can_return_free > 0).map((l) => ({ ...l, qty: '', free: '', condition: 'RESALEABLE', reason: RETURN_REASONS[0] })));
    } catch (x) { setErr(errMsg(x)); }
  };

  useEffect(() => {
    if (!visible) return;
    setErrors({}); setErr(''); setSaving(false); setInv(null); setLines([]);
    setF({ invoice_id: invoiceId || null, cn_date: todayStr(), resolution: 'CREDIT', settle_now: false, remarks: '' });
    if (invoiceId) loadInvoice(invoiceId);
    else api.get('/sales/returns/invoices').then((r) => setInvoices(r.data.data.items)).catch((x) => setErr(errMsg(x)));
  }, [visible, invoiceId]); // eslint-disable-line react-hooks/exhaustive-deps

  const invOpts = useMemo(() => invoices.map((i) => ({ value: i.id, label: `${i.invoice_no} · ${i.customer_name} · ${i.invoice_date} · ${i.returnable} pkt returnable` })), [invoices]);
  const setLine = (i, k) => (val) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: val } : l)));
  const priced = lines.map((l) => pricePart(l, num(l.qty), freeValuePart(l, num(l.free), l.can_return_free, l.free_value_left)));
  const sub = r2(priced.reduce((a, p) => a + p.taxable, 0));
  const gst = r2(priced.reduce((a, p) => a + p.gst, 0));
  const exact = r2(sub + gst);
  // the server never lets credit notes exceed the invoice (rupee round-off), so show the same figure
  const rounded = Math.round(exact);
  const full = lines.length > 0 && lines.every((l) => num(l.qty) === l.can_return && num(l.free) === l.can_return_free);
  const cap = f.resolution !== 'REPLACEMENT' && inv?.creditable !== undefined ? Number(inv.creditable) : null;
  const total = cap === null ? rounded : full && Math.abs(cap - rounded) <= 1 ? cap : Math.min(rounded, cap);
  const intra = inv?.tax_type !== 'INTER';

  const save = async () => {
    const e = {};
    if (!inv) e.invoice = 'Select the invoice';
    let any = false;
    lines.forEach((l, i) => {
      const q = num(l.qty);
      const fr = num(l.free);
      if (!q && !fr) return;
      any = true;
      if (fr > l.can_return_free) e[`f${i}`] = `Only ${l.can_return_free} can be returned`;
      if (!Number.isInteger(q) || q < 0) e[`q${i}`] = 'Whole packets';
      else if (q > l.can_return) e[`q${i}`] = `Only ${l.can_return} can be returned`;
    });
    if (inv && !any) e.lines = 'Enter the packets returned for at least one item';
    else if (inv && f.resolution === 'REFUND' && inv.refundable !== undefined && total > Number(inv.refundable) + 0.004) {
      e.lines = `A refund cannot be more than the money received on this invoice that is not refunded yet (${money(inv.refundable)}). Use Credit instead.`;
    }
    if (inv && f.cn_date < inv.invoice_date) e.date = 'Before the invoice date';
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true); setErr('');
    try {
      const r = await api.post('/sales/returns', {
        invoice_id: inv.id, cn_date: f.cn_date, resolution: f.resolution, settle_now: f.settle_now, remarks: f.remarks,
        lines: lines.filter((l) => num(l.qty) + num(l.free) > 0).map((l) => ({ invoice_detail_id: l.invoice_detail_id, quantity: num(l.qty), free_qty: num(l.free), condition: l.condition, reason: l.reason })),
      });
      setSaving(false);
      onSaved && onSaved(r.data.data);
    } catch (x) { setErr(errMsg(x)); setSaving(false); }
  };

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="keyboard-return" maxWidth={760}
      title="New Sales Return" subtitle={inv ? `${inv.invoice_no} · ${inv.customer_name}` : 'GST credit note against an invoice'}
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} disabled={!inv} label="Save Credit Note" />}>
      <View>
        {!invoiceId && <SelectField label="Invoice *" value={f.invoice_id} options={invOpts} error={errors.invoice}
          onChange={(id) => { setF((p) => ({ ...p, invoice_id: id })); loadInvoice(id); }} />}
        {!invoiceId && !invOpts.length && <InfoBox text="No posted invoice has packets left to return." />}
        {!!inv && (
          <>
            <Label>RETURNED PACKETS</Label>
            {!lines.length && <InfoBox tone="ok" text="Everything on this invoice is already returned." />}
            {lines.map((l, i) => (
              <LineCard key={l.invoice_detail_id} index={i} title={lineName(l)}
                subtitle={`Sold ${bagText(l.sold, l.pcs_per_bag)}${l.free_qty ? ` + ${l.free_qty} free` : ''} · can return ${l.can_return} pkt${l.free_qty ? ` + ${l.can_return_free} free` : ''} · ${lineRate(l)} + GST ${l.gst_percent}%`}>
                <FormRow>
                  <FormField label="Packets returned" digits value={l.qty} onChangeText={setLine(i, 'qty')} error={errors[`q${i}`]} />
                  {l.can_return_free > 0 && <FormField label="Free packets returned" digits value={l.free} onChangeText={setLine(i, 'free')} error={errors[`f${i}`]} />}
                  <SelectField label="Reason" value={l.reason} options={REASON_OPTS} onChange={setLine(i, 'reason')} />
                </FormRow>
                <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' }}>
                  <View style={{ flex: 1, minWidth: 220 }}><Segmented options={CONDITIONS} value={l.condition} onChange={setLine(i, 'condition')} /></View>
                  <Text style={{ fontWeight: '800', color: COLORS.text, marginBottom: 12 }}>{money(priced[i].total)}</Text>
                </View>
                {l.condition === 'DAMAGED' && num(l.qty) + num(l.free) > 0 && <Text style={{ color: COLORS.warn, fontWeight: '700', fontSize: 12.5, marginTop: -6, marginBottom: 8 }}>Damaged packets do not go back to stock; their cost stays as a loss.</Text>}
              </LineCard>
            ))}
            <ErrorBox text={errors.lines} />
            <TotalsBox rows={[
              { label: 'Taxable value', value: sub },
              intra ? { label: 'CGST', value: r2(gst / 2) } : { label: 'IGST', value: gst },
              intra && { label: 'SGST', value: r2(gst - r2(gst / 2)) },
              Math.abs(total - exact) > 0.001 && { label: 'Round off', value: r2(total - exact) },
              { label: 'Credit note total', value: total, grand: true },
            ]} />
            <Label>SETTLEMENT</Label>
            <Segmented options={RESOLUTIONS} value={f.resolution} onChange={(v) => setF((p) => ({ ...p, resolution: v }))} />
            <InfoBox tone="ok" text={RES_HINT[f.resolution]} />
            {f.resolution === 'REFUND' && inv.refundable !== undefined && <InfoBox text={`Received on this invoice and not refunded yet: ${money(inv.refundable)}. Use Credit for anything above that.`} />}
            {f.resolution !== 'CREDIT' && (
              <Pressable onPress={() => setF((p) => ({ ...p, settle_now: !p.settle_now }))} accessibilityRole="checkbox" accessibilityState={{ checked: f.settle_now }}
                style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
                <MCI name={f.settle_now ? 'checkbox-marked' : 'checkbox-blank-outline'} size={22} color={f.settle_now ? COLORS.primary : COLORS.grey} />
                <Text style={{ marginLeft: 8, fontWeight: '700', color: COLORS.text }}>{f.resolution === 'REFUND' ? 'Refund already paid (settle now)' : 'Send the replacement now (settle now)'}</Text>
              </Pressable>
            )}
            <FormRow>
              <DateField label="Return date *" value={f.cn_date} onChangeText={(v) => setF((p) => ({ ...p, cn_date: v }))} error={errors.date} min={inv.invoice_date} />
              <FormField label="Remarks" value={f.remarks} onChangeText={(v) => setF((p) => ({ ...p, remarks: v }))} maxLength={255} />
            </FormRow>
          </>
        )}
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}
