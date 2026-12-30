import React, { useEffect, useState } from 'react';
import { View, Pressable } from 'react-native';
import { Text } from 'react-native-paper';
import api, { errMsg } from '../../api';
import ModalShell from '../ModalShell';
import FormField from '../FormField';
import FormRow from '../FormRow';
import DateField from '../DateField';
import SelectField from '../SelectField';
import { ErrorBox, InfoBox, ModalFooter, Label, todayStr } from '../FormBits';
import { LineCard, TotalsBox } from '../purchase/FormParts';
import { DATE_RE, num } from '../../productionUtils';
import { n, normStall, normDetail, pendingOf, ymdOnly } from '../../stall';
import { COLORS, fmt, money } from '../../theme';

export const PAY_MODES = [
  { value: 'CASH', label: 'Cash' }, { value: 'UPI', label: 'UPI' }, { value: 'BANK_TRANSFER', label: 'Bank transfer' },
  { value: 'CHEQUE', label: 'Cheque' }, { value: 'OTHER', label: 'Other' },
];

const r2 = (x) => Math.round(Number(x || 0) * 100) / 100;
// money of a stall not entered yet (a payment waiting for approval is already entered)
const leftOf = (x) => Math.max(0, r2(n(x?.sales_amount) - n(x?.paid_amount) - n(x?.pending_payment)));
const EMPTY = () => ({ date: todayStr(), mode: 'CASH', amount: '', ref: '', by: '', remarks: '' });

// Stall Payment: one form for the packets sold now (with discount) AND the money received.
//   pending amount (earlier) + sales entered now = total to collect; what is not received stays pending.
// choose = opened from the Stall Payments page: the stall is picked here. Otherwise `stall` is the open stall (normDetail).
export default function StallPaymentModal({ visible, stall: given, choose, onDismiss, onSaved }) {
  const [list, setList] = useState(null);       // stalls with packets to sell or money to collect
  const [picked, setPicked] = useState(null);
  const [pickId, setPickId] = useState(null);
  const stall = choose ? picked : given;
  const [qty, setQty] = useState({});
  const [disc, setDisc] = useState({});
  const [f, setF] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (v) => { setF((p) => ({ ...p, [k]: v })); setErrors((p) => ({ ...p, [k]: undefined })); };

  const active = ['OPEN', 'PARTIALLY_RETURNED'].includes(String(stall?.status || '').toUpperCase());
  const rowsOf = (x) => (x?.items || []).filter((it) => pendingOf(it) > 0);
  const rows = active ? rowsOf(stall) : [];
  const pending = leftOf(stall);
  // nothing left to sell -> only money is entered, so the pending amount is filled in
  const start = (x) => { setQty({}); setDisc({}); setErrors({}); setErr(''); setF({ ...EMPTY(), amount: x && !rowsOf(x).length && leftOf(x) > 0 ? String(leftOf(x)) : '' }); };

  useEffect(() => {
    if (!visible) return;
    setSaving(false); start(choose ? null : given);
    if (!choose) return;
    setPicked(null); setPickId(null); setList(null);
    api.get('/stalls', { params: { due: 1, limit: 100 } }).then((r) => setList(r.data.data.items.map(normStall))).catch((x) => { setList([]); setErr(errMsg(x)); });
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  const pickStall = async (id) => {
    setPickId(id); setPicked(null); start(null);
    try { const x = normDetail((await api.get(`/stalls/${id}`)).data.data); setPicked(x); start(x); } catch (x) { setErr(errMsg(x)); }
  };

  const grossOf = (it) => r2(num(qty[it.id]) * n(it.selling_price));
  const discOf = (it) => (num(qty[it.id]) > 0 ? num(disc[it.id]) : 0);
  const amountOf = (it) => Math.max(0, r2(grossOf(it) - discOf(it)));
  const packets = rows.reduce((a, it) => a + num(qty[it.id]), 0);
  const totalDisc = r2(rows.reduce((a, it) => a + discOf(it), 0));
  const sale = r2(rows.reduce((a, it) => a + amountOf(it), 0));
  const due = r2(pending + sale);
  const amt = num(f.amount);

  const save = async () => {
    const e = {};
    if (!DATE_RE.test(f.date)) e.date = 'Use YYYY-MM-DD';
    else if (stall?.stall_date && f.date < ymdOnly(stall.stall_date)) e.date = 'Before the stall date';
    rows.forEach((it) => {
      const q = num(qty[it.id]);
      if (!q) return;
      if (!Number.isInteger(q) || q < 0) e[`q${it.id}`] = 'Whole packets';
      else if (q > pendingOf(it)) e[`q${it.id}`] = `Only ${fmt(pendingOf(it))} at the stall`;
      if (discOf(it) < 0 || discOf(it) > grossOf(it)) e[`d${it.id}`] = `Up to ${money(grossOf(it))}`;
    });
    if (amt < 0 || amt > due + 0.004) e.amount = `Cannot be more than ${money(due)}`;
    else if (!packets && !(amt > 0)) e.amount = rows.length ? 'Enter the packets sold or the amount received' : 'Enter the amount received';
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true); setErr('');
    const pay = { amount: amt, payment_mode: f.mode, payment_date: f.date, reference_no: f.ref.trim(), received_by: f.by.trim(), remarks: f.remarks.trim() };
    try {
      if (packets > 0) {
        await api.post(`/stalls/${stall.id}/sales`, {
          sales_date: f.date, remarks: f.remarks.trim(),
          items: rows.filter((it) => num(qty[it.id]) > 0).map((it) => ({ stall_item_id: it.id, sold_qty: num(qty[it.id]), discount_amount: discOf(it) })),
          ...(amt > 0 ? { payment: pay } : {}),
        });
      } else await api.post(`/stalls/${stall.id}/payments`, pay);
      setSaving(false);
      onSaved && onSaved([packets > 0 && `${fmt(packets)} packets sold · ${money(sale)}`, amt > 0 && `${money(amt)} sent for approval 1`].filter(Boolean).join(' · '));
    } catch (x) { setErr(errMsg(x)); setSaving(false); }
  };

  const nothing = !!stall && !rows.length && pending <= 0;
  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="cash-plus" maxWidth={760}
      title="Stall Payment" subtitle={stall ? `${stall.stall_no} · ${stall.name}` : 'Packets sold and money received'}
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} disabled={!stall || nothing} label="Save Payment" />}>
      <View>
        {choose && (list === null ? <InfoBox text="Loading the stalls…" /> : !list.length ? <InfoBox tone="ok" text="No stall has packets to sell or money to collect." /> : (
          <SelectField label="Stall *" value={pickId} onChange={pickStall}
            options={list.map((x) => ({ value: x.id, label: `${x.stall_no} · ${x.name} · Pending ${money(leftOf(x))}${x.pending > 0 ? ` · ${fmt(x.pending)} pkt at stall` : ''}` }))} />
        ))}
        {choose && !!pickId && !stall && !err && <InfoBox text="Loading the stall…" />}
        {nothing && <InfoBox tone="ok" text={n(stall.pending_payment) > 0 ? `${money(stall.pending_payment)} is waiting for approval. Nothing more is left to enter.` : 'Nothing is left to sell or to collect.'} />}
        {!!stall && !nothing && (
          <>
            <FormRow>
              <DateField label="Date *" value={f.date} onChangeText={set('date')} error={errors.date} min={ymdOnly(stall.stall_date) || undefined} />
              <FormField label="Remarks" value={f.remarks} onChangeText={set('remarks')} maxLength={255} />
            </FormRow>

            {rows.length > 0 && <Label>SOLD PACKETS</Label>}
            {rows.map((it, i) => (
              <LineCard key={it.id} index={i} title={`${it.product_name}${it.packing_size_label ? ` · ${it.packing_size_label}` : ''}`}
                subtitle={`${it.batch_no ? `Batch ${it.batch_no} · ` : ''}Issued ${fmt(it.issued)} · already sold ${fmt(it.sold)} · returned ${fmt(it.returned)} · at stall ${fmt(pendingOf(it))} · ${money(it.selling_price)} / pkt`}>
                <FormRow>
                  <FormField label="Packets sold now" digits value={qty[it.id] || ''} onChangeText={(v) => { setQty((p) => ({ ...p, [it.id]: v })); setErrors((p) => ({ ...p, [`q${it.id}`]: undefined, amount: undefined })); }}
                    error={errors[`q${it.id}`]} hint={`Up to ${fmt(pendingOf(it))}`} />
                  <FormField label="Discount (₹)" numeric value={disc[it.id] || ''} onChangeText={(v) => { setDisc((p) => ({ ...p, [it.id]: v })); setErrors((p) => ({ ...p, [`d${it.id}`]: undefined })); }}
                    error={errors[`d${it.id}`]} hint="Leave empty for no discount" />
                  <FormField label="Sales amount (₹)" value={amountOf(it) > 0 ? String(amountOf(it)) : ''} onChangeText={() => {}} disabled hint={`Quantity × ${money(it.selling_price)} − discount`} />
                </FormRow>
              </LineCard>
            ))}

            <Label style={{ marginTop: 8 }}>AMOUNT RECEIVED</Label>
            <FormRow>
              <FormField label="Amount received now (₹)" numeric value={f.amount} onChangeText={set('amount')} error={errors.amount} hint={`Total to collect ${money(due)}`} />
              <SelectField label="Payment mode" value={f.mode} options={PAY_MODES} onChange={set('mode')} />
            </FormRow>
            {due > 0 && amt !== due && (
              <Pressable onPress={() => set('amount')(String(due))} accessibilityRole="button" style={{ alignSelf: 'flex-start', marginBottom: 10 }}>
                <Text style={{ color: COLORS.primary, fontWeight: '800', fontSize: 13 }}>{`Full amount received (${money(due)})`}</Text>
              </Pressable>
            )}
            {amt > 0 && (
              <FormRow>
                <FormField label="Received by" value={f.by} onChangeText={set('by')} maxLength={100} />
                <FormField label={f.mode === 'UPI' ? 'UPI reference' : 'Reference no'} value={f.ref} onChangeText={set('ref')} maxLength={60} />
              </FormRow>
            )}
            <TotalsBox rows={[
              { label: 'Pending amount (earlier)', value: pending },
              rows.length > 0 && { label: `Sales now (${fmt(packets)} packets)`, value: r2(sale + totalDisc) },
              totalDisc > 0 && { label: 'Discount', text: `− ${money(totalDisc)}` },
              { label: 'Total to collect', value: due },
              { label: 'Received now', value: amt },
              { label: 'Pending amount after this', value: Math.max(0, r2(due - amt)), grand: true },
            ]} />
            {n(stall.pending_payment) > 0 && <InfoBox text={`${money(stall.pending_payment)} entered earlier is waiting for approval, so it is not in the pending amount.`} />}
            {amt > 0 && <InfoBox tone="ok" text="The amount counts as received after Approval 1, 2 and 3." />}
          </>
        )}
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}
