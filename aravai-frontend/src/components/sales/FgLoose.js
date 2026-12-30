// Finished Goods > Remaining masala: the table (looseColumns), the View popup (what was received, who took it, what is left) and the Give popup.
import React, { useEffect, useState } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text, Button } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../../api';
import { useUi } from '../../ui';
import Badge from '../Badge';
import FormField from '../FormField';
import DateField from '../DateField';
import FormRow from '../FormRow';
import SelectField from '../SelectField';
import ModalShell from '../ModalShell';
import { ErrorBox } from '../FormBits';
import LinesTable from '../purchase/LinesTable';
import { COLORS, VIEW, money } from '../../theme';
import { todayStr, DATE_RE, num } from '../../productionUtils';

export const kg3 = (n) => `${(Number(n) || 0).toFixed(3)} kg`;
const dmy = (d) => { const m = /(\d{4})-(\d{2})-(\d{2})/.exec(String(d || '')); return m ? `${m[3]}/${m[2]}/${m[1]}` : '-'; };
const PAY = [{ value: 'PENDING', label: 'Pay later' }, { value: 'PAID', label: 'Paid now' }];
export const looseState = (it) => (it.balance_kg > 0.0005 ? ['ok', 'In stock'] : ['grey', 'All given']);

export const looseColumns = (onView) => [
  { key: 'product_name', title: 'Product & Batch', flex: 2, exportText: (it) => `${it.product_name} ${it.batch_no}`, render: (it) => (
    <View style={{ minWidth: 0 }}><Text style={s.name} numberOfLines={1}>{it.product_name}</Text><Text style={s.sub} numberOfLines={1}>{`${it.batch_no} · ${dmy(it.received_on)}`}</Text></View>
  ) },
  { key: 'quantity_kg', title: 'Received Kg', flex: 1, align: 'right', mono: true, sort: (it) => it.quantity_kg, render: (it) => kg3(it.quantity_kg) },
  { key: 'sold_kg', title: 'Given Kg', flex: 1, align: 'right', mono: true, sort: (it) => it.sold_kg, render: (it) => kg3(it.sold_kg) },
  { key: 'balance_kg', title: 'Balance Kg', flex: 1, align: 'right', sort: (it) => it.balance_kg, exportText: (it) => String(it.balance_kg), render: (it) => <Text style={s.big}>{kg3(it.balance_kg)}</Text> },
  { key: 'pending_amount', title: 'Pending Payment', flex: 1, align: 'right', mono: true, sort: (it) => it.pending_amount, render: (it) => money(it.pending_amount), color: (it) => (it.pending_amount > 0 ? COLORS.danger : COLORS.textSoft) },
  { key: 'sold_amount', title: 'Amount', width: 90, hideBelow: 99999, render: (it) => String(it.sold_amount) },
  { key: 'state', title: 'Status', width: 130, sort: false, exportText: (it) => looseState(it)[1], render: (it) => { const [tone, text] = looseState(it); return <Badge tone={tone} text={text} />; } },
  { key: 'actions', title: 'Action', export: false, width: 104, align: 'right', sort: false, render: (it) => (
    <Pressable onPress={() => onView(it)} accessibilityRole="button" accessibilityLabel={`View ${it.product_name} ${it.batch_no}`} style={({ hovered }) => [s.view, hovered && { backgroundColor: COLORS.primarySoft, borderColor: COLORS.primary }]}>
      <MCI name="eye-outline" size={17} color={COLORS.primary} /><Text style={s.viewT}>View</Text>
    </Pressable>
  ) },
];

// everything about one batch's remaining masala
export function LooseViewModal({ row, canEdit, onDismiss, onChanged, onGive }) {
  const { toast } = useUi();
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { setErr(''); }, [row && row.id]);
  if (!row) return null;
  const pay = async (x) => {
    setBusy(x.id); setErr('');
    try { await api.post(`/sales/finished-goods/loose-sales/${x.id}/paid`); toast(`${money(x.amount)} marked as paid`); await onChanged(); } catch (e) { setErr(errMsg(e)); }
    setBusy(null);
  };
  let left = Number(row.quantity_kg);   // balance after every handover, oldest first
  const list = [...(row.sales || [])].sort((a, b) => (a.sale_date === b.sale_date ? a.id - b.id : a.sale_date < b.sale_date ? -1 : 1)).map((x) => { left = Math.round((left - x.quantity_kg) * 1000) / 1000; return { ...x, left }; });
  const tile = (label, value, bg, fg) => <View style={[s.tile, { backgroundColor: bg }]}><Text style={[s.tileL, { color: fg }]}>{label}</Text><Text style={s.tileV} numberOfLines={1}>{value}</Text></View>;
  return (
    <ModalShell visible onDismiss={onDismiss} icon="scale" color={VIEW.main} maxWidth={VIEW.lg} title={row.product_name} subtitle={`${row.batch_no} · received ${dmy(row.received_on)}`}
      footer={canEdit && row.balance_kg > 0.0005 ? <Button mode="contained" icon="account-arrow-right-outline" buttonColor={COLORS.primary} onPress={() => onGive(row)} style={{ borderRadius: 10 }}>Give masala</Button> : undefined}>
      <View>
        <View style={s.tiles}>
          {tile('Received', kg3(row.quantity_kg), COLORS.surface2, COLORS.grey)}
          {tile('Given', kg3(row.sold_kg), COLORS.infoBg, COLORS.info)}
          {tile('Balance', kg3(row.balance_kg), COLORS.okBg, COLORS.ok)}
          {tile('Pending payment', money(row.pending_amount), row.pending_amount > 0 ? COLORS.dangerBg : COLORS.surface2, row.pending_amount > 0 ? COLORS.danger : COLORS.grey)}
        </View>
        <Text style={s.head}>Given to</Text>
        <LinesTable rows={list} empty="Nothing is given yet" columns={[
          { key: 'given_to', label: 'Name', flex: 1.7, render: (x) => <View><Text style={s.name}>{x.given_to || 'Canteen'}</Text><Text style={s.sub} numberOfLines={2}>{[dmy(x.sale_date), x.given_contact, x.remarks].filter(Boolean).join(' · ')}</Text></View> },
          { key: 'quantity_kg', label: 'Given', flex: 0.9, align: 'right', render: (x) => kg3(x.quantity_kg) },
          { key: 'left', label: 'Balance', flex: 0.9, align: 'right', render: (x) => kg3(x.left) },
          { key: 'rate_per_kg', label: 'Rate / kg', flex: 0.9, align: 'right', render: (x) => money(x.rate_per_kg) },
          { key: 'amount', label: 'Amount', flex: 0.9, align: 'right', bold: true, render: (x) => money(x.amount) },
          { key: 'payment', label: 'Payment', flex: 1.3, render: (x) => (x.payment_status === 'PAID' ? <Badge tone="ok" text={`Paid ${dmy(x.paid_on)}`} />
            : canEdit ? <Button compact mode="outlined" loading={busy === x.id} disabled={busy !== null} onPress={() => pay(x)} style={{ borderRadius: 9, alignSelf: 'flex-start' }}>Mark paid</Button> : <Badge tone="danger" text="To collect" />) },
        ]} />
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}

// give remaining masala (kg) to someone for an amount
export function SellLooseModal({ row, onDismiss, onSaved }) {
  const EMPTY = { sale_date: todayStr(), given_to: '', given_contact: '', quantity_kg: '', rate_per_kg: '', payment_status: 'PENDING', remarks: '' };
  const [f, setF] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (v) => { setF((p) => ({ ...p, [k]: v })); setErrors((p) => (p[k] ? { ...p, [k]: undefined } : p)); };
  useEffect(() => { if (row) { setF({ ...EMPTY, sale_date: todayStr() }); setErrors({}); setErr(''); setSaving(false); } }, [row]); // eslint-disable-line react-hooks/exhaustive-deps
  const qty = num(f.quantity_kg); const rate = num(f.rate_per_kg);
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
      const r = await api.post(`/sales/finished-goods/loose/${row.id}/sell`, { sale_date: f.sale_date, given_to: f.given_to.trim(), given_contact: f.given_contact.trim(), quantity_kg: f.quantity_kg, rate_per_kg: f.rate_per_kg, payment_status: f.payment_status, remarks: f.remarks.trim() });
      setSaving(false); onSaved(r.data.data);
    } catch (x) { setErr(errMsg(x)); setSaving(false); }
  };
  return (
    <ModalShell visible={!!row} onDismiss={onDismiss} busy={saving} icon="account-arrow-right-outline" maxWidth={520} title="Give remaining masala" subtitle={row ? `${row.product_name} · ${row.batch_no} · balance ${kg3(row.balance_kg)}` : ''}
      footer={(
        <View style={{ flexDirection: 'row' }}>
          <Button mode="outlined" onPress={onDismiss} disabled={saving} textColor={COLORS.text} style={{ borderRadius: 10, borderColor: COLORS.border, marginRight: 10 }}>Cancel</Button>
          <Button mode="contained" onPress={submit} loading={saving} disabled={saving} buttonColor={COLORS.primary} style={{ borderRadius: 10 }} icon="check">Save</Button>
        </View>
      )}>
      <View>
        <FormRow>
          <FormField label="Given to (name) *" value={f.given_to} onChangeText={set('given_to')} error={errors.given_to} maxLength={100} />
          <FormField label="Phone / details" value={f.given_contact} onChangeText={set('given_contact')} maxLength={100} />
        </FormRow>
        <FormRow>
          <DateField label="Date *" value={f.sale_date} onChangeText={set('sale_date')} error={errors.sale_date} />
          <FormField label="Quantity (kg) *" numeric value={f.quantity_kg} onChangeText={set('quantity_kg')} error={errors.quantity_kg} hint={row ? `Up to ${kg3(row.balance_kg)}` : undefined} />
        </FormRow>
        <FormRow>
          <FormField label="Rate per kg (₹) *" numeric value={f.rate_per_kg} onChangeText={set('rate_per_kg')} error={errors.rate_per_kg} />
          <FormField label="Amount (₹)" numeric value={amount > 0 ? String(amount) : ''} disabled hint="Quantity × rate" />
        </FormRow>
        <SelectField label="Payment" value={f.payment_status} options={PAY} onChange={set('payment_status')} />
        <FormField label="Remarks" value={f.remarks} onChangeText={set('remarks')} maxLength={255} />
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}

const s = StyleSheet.create({
  name: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  sub: { fontSize: 12.5, fontWeight: '500', color: COLORS.grey, marginTop: 1 },
  big: { fontSize: 15, fontWeight: '800', color: COLORS.text, fontVariant: ['tabular-nums'] },
  head: { fontSize: 15, fontWeight: '800', color: COLORS.text, marginBottom: 8 },
  view: { flexDirection: 'row', alignItems: 'center', height: 36, paddingHorizontal: 13, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#fff' },
  viewT: { marginLeft: 6, fontSize: 13.5, fontWeight: '800', color: COLORS.primary },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 16 },
  tile: { flex: 1, minWidth: 140, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 13 },
  tileL: { fontSize: 13, fontWeight: '800' },
  tileV: { fontSize: 20, fontWeight: '900', color: COLORS.text, marginTop: 3, fontVariant: ['tabular-nums'] },
});
