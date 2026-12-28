import React, { useEffect, useState } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text, Button } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../../api';
import ModalShell from '../ModalShell';
import FormField from '../FormField';
import FormRow from '../FormRow';
import DateField from '../DateField';
import SelectField from '../SelectField';
import { PAY_MODES } from './StallPaymentModal';
import { ErrorBox, InfoBox, ModalFooter, Label, todayStr } from '../FormBits';
import { LineCard, TotalsBox } from '../purchase/FormParts';
import { DATE_RE, num } from '../../productionUtils';
import { n, pendingOf, ymdOnly, normStall, normDetail } from '../../stall';
import { COLORS, fmt, money } from '../../theme';

// Stall return = unsold packets coming back from the stall into Finished Goods stock (partial returns allowed).
// Not a customer sales return: no invoice, no GST credit note.
//   remaining = issued - sold - already returned
// stall given  -> opened from the stall's page (that stall only)
// stall absent -> opened from the Stall Return list: choose the stall first (like the invoice in Sales Return)
export default function StallReturnModal({ visible, stall: given, onDismiss, onSaved }) {
  const pickable = !given;
  const [stalls, setStalls] = useState([]);          // active stalls that still have packets out
  const [listing, setListing] = useState(false);
  const [stallId, setStallId] = useState(null);
  const [loaded, setLoaded] = useState(null);        // the chosen stall with its items
  const [loading, setLoading] = useState(false);
  const stall = given || loaded;
  const rows = (stall?.items || []).filter((it) => pendingOf(it) > 0);
  const [qty, setQty] = useState({});
  const [f, setF] = useState({ return_date: todayStr(), remarks: '', paid: '', mode: 'CASH', ref: '' });
  const [errors, setErrors] = useState({});
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!visible) return;
    setQty({}); setErrors({}); setErr(''); setSaving(false); setConfirming(false);
    setF({ return_date: todayStr(), remarks: '', paid: '', mode: 'CASH', ref: '' });
    if (!pickable) return;
    setStallId(null); setLoaded(null); setStalls([]); setListing(true);
    api.get('/stalls', { params: { status: 'ACTIVE', limit: 100 } })
      .then((r) => setStalls((r.data.data.items || []).map(normStall).filter((x) => n(x.pending) > 0)))
      .catch((x) => setErr(errMsg(x)))
      .finally(() => setListing(false));
  }, [visible, pickable]);

  const choose = async (id) => {
    setStallId(id); setLoaded(null); setQty({}); setErrors({}); setErr(''); setLoading(true);
    try { setLoaded(normDetail((await api.get(`/stalls/${id}`)).data.data)); } catch (x) { setErr(errMsg(x)); }
    setLoading(false);
  };
  const stallOptions = stalls.map((x) => ({ value: x.id,
    label: [x.stall_no, x.company_name, x.name, ymdOnly(x.stall_date), `${fmt(x.pending)} pkt at stall`].filter(Boolean).join(' · ') }));

  const picked = rows.filter((it) => num(qty[it.id]) > 0);
  const totalQty = picked.reduce((a, it) => a + num(qty[it.id]), 0);
  // money: sales amount of the stall - already paid (the server refuses more than the balance)
  const sales = n(stall?.sales_amount), paidSoFar = n(stall?.paid_amount);
  const balance = Math.max(0, Math.round((sales - paidSoFar - n(stall?.pending_payment)) * 100) / 100);
  const paidNow = num(f.paid);
  const all = () => setQty(Object.fromEntries(rows.map((it) => [it.id, String(pendingOf(it))])));

  const review = () => {
    const e = {};
    if (!stall) { setErrors({ stall: 'Choose the stall' }); return; }
    if (!DATE_RE.test(f.return_date)) e.return_date = 'Use YYYY-MM-DD';
    else if (stall?.stall_date && f.return_date < ymdOnly(stall.stall_date)) e.return_date = 'Before the stall date';
    rows.forEach((it) => {
      const q = num(qty[it.id]);
      if (!q) return;
      if (!Number.isInteger(q) || q < 0) e[`q${it.id}`] = 'Whole packets';
      else if (q > pendingOf(it)) e[`q${it.id}`] = `Only ${fmt(pendingOf(it))} remaining`;
    });
    if (!picked.length) e.lines = 'Enter the packets returned for at least one product';
    if (paidNow < 0 || paidNow > balance + 0.004) e.paid = `Only ${money(balance)} is balance`;
    setErrors(e);
    if (!Object.keys(e).length) setConfirming(true);
  };

  const submit = async () => {
    setSaving(true); setErr('');
    try {
      const r = await api.post(`/stalls/${stall.id}/return`, {
        return_date: f.return_date, remarks: f.remarks.trim(),
        items: picked.map((it) => ({ stall_item_id: it.id, return_qty: num(qty[it.id]) })),
        ...(paidNow > 0 ? { payment: { amount: paidNow, payment_mode: f.mode, reference_no: f.ref.trim() } } : {}),
      });
      setSaving(false);
      onSaved && onSaved(r.data.data, { packets: totalQty });
    } catch (x) { setErr(errMsg(x)); setSaving(false); setConfirming(false); }
  };

  const footer = confirming ? (
    <View style={{ flexDirection: 'row' }}>
      <Button mode="outlined" onPress={() => setConfirming(false)} disabled={saving} textColor={COLORS.textSoft} style={{ borderRadius: 10, borderColor: COLORS.border, marginRight: 10 }}>Back</Button>
      <Button mode="contained" onPress={submit} loading={saving} disabled={saving} buttonColor={COLORS.green} style={{ borderRadius: 10 }} icon="check">Confirm Return</Button>
    </View>
  ) : <ModalFooter onCancel={onDismiss} onSave={review} disabled={!rows.length || loading} label="Review Stall Return" icon="arrow-right" />;

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="keyboard-return" maxWidth={760}
      title={confirming ? 'Confirm Stall Return' : 'New Stall Return'}
      subtitle={stall ? [stall.stall_no, stall.company_name, stall.name].filter(Boolean).join(' · ') : 'Choose the stall the packets came back from'} footer={footer}>
      <View>
        {pickable && !confirming && (
          <>
            <SelectField label="Stall *" value={stallId} options={stallOptions} onChange={choose} error={errors.stall} disabled={listing || saving} />
            {listing && <InfoBox tone="ok" text="Loading stalls…" />}
            {!listing && !stalls.length && <InfoBox text="No active stall has packets left to return." />}
            {loading && <InfoBox tone="ok" text="Loading the stall’s packets…" />}
          </>
        )}
        {!!stall && !loading && !rows.length && <InfoBox text="No packets are left at this stall, so there is nothing to return." />}

        {!!rows.length && !confirming && (
          <>
            <FormRow>
              <DateField label="Return date *" value={f.return_date} onChangeText={(v) => setF((p) => ({ ...p, return_date: v }))} error={errors.return_date} min={ymdOnly(stall?.stall_date) || undefined} />
              <FormField label="Remarks" value={f.remarks} onChangeText={(v) => setF((p) => ({ ...p, remarks: v }))} maxLength={255} />
            </FormRow>
            <View style={s.labelRow}>
              <Label style={{ marginBottom: 0 }}>RETURNED PACKETS</Label>
              <Pressable onPress={all} accessibilityRole="button" hitSlop={6} style={({ hovered }) => [s.all, hovered && { backgroundColor: COLORS.primarySoft }]}>
                <MCI name="arrow-collapse-down" size={15} color={COLORS.primary} /><Text style={s.allText}>Return all remaining</Text>
              </Pressable>
            </View>
            {rows.map((it, i) => (
              <LineCard key={it.id} index={i} title={`${it.product_name}${it.packing_size_label ? ` · ${it.packing_size_label}` : ''}`}
                subtitle={`${it.batch_no ? `Batch ${it.batch_no} · ` : ''}Issued ${fmt(it.issued)} · sold ${fmt(it.sold)} · previously returned ${fmt(it.returned)} · remaining ${fmt(pendingOf(it))}`}>
                <FormField label="Return quantity" digits value={qty[it.id] || ''} onChangeText={(v) => { setQty((p) => ({ ...p, [it.id]: v })); setErrors((p) => ({ ...p, [`q${it.id}`]: undefined, lines: undefined })); }}
                  error={errors[`q${it.id}`]} hint={`Up to ${fmt(pendingOf(it))} remaining`} />
              </LineCard>
            ))}
            <ErrorBox text={errors.lines} />
            <TotalsBox rows={[{ label: 'Packets to return', text: fmt(totalQty), grand: true }]} />
            {balance > 0 && (
              <>
                <Label style={{ marginTop: 14 }}>AMOUNT RECEIVED (OPTIONAL)</Label>
                <InfoBox tone="ok" text={`Stall sales ${money(sales)} · already paid ${money(paidSoFar)} · balance ${money(balance)}`} />
                <FormRow>
                  <FormField label="Amount received now (₹)" numeric value={f.paid} onChangeText={(v) => { setF((p) => ({ ...p, paid: v })); setErrors((p) => ({ ...p, paid: undefined })); }} error={errors.paid}
                    hint={paidNow > 0 ? `Balance after this: ${money(Math.max(0, Math.round((balance - paidNow) * 100) / 100))}` : 'Leave empty if nothing is paid yet'} />
                  <SelectField label="Payment mode" value={f.mode} options={PAY_MODES} onChange={(v) => setF((p) => ({ ...p, mode: v }))} />
                </FormRow>
                {paidNow > 0 && f.mode !== 'CASH' && <FormField label={f.mode === 'UPI' ? 'UPI reference' : 'Reference no'} value={f.ref} onChangeText={(v) => setF((p) => ({ ...p, ref: v }))} maxLength={60} />}
              </>
            )}
          </>
        )}

        {confirming && (
          <>
            <InfoBox text={`${fmt(totalQty)} packet${totalQty === 1 ? '' : 's'} will be taken off this stall and put back into Finished Goods stock on ${f.return_date}.`} />
            {picked.map((it) => (
              <View key={it.id} style={s.sumRow}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.sumT} numberOfLines={1}>{`${it.product_name}${it.packing_size_label ? ` · ${it.packing_size_label}` : ''}`}</Text>
                  <Text style={s.sumS} numberOfLines={1}>{`Issued ${fmt(it.issued)} · sold ${fmt(it.sold)} · remaining after return ${fmt(pendingOf(it) - num(qty[it.id]))}`}</Text>
                </View>
                <Text style={s.sumQ}>{`${fmt(num(qty[it.id]))} pkt`}</Text>
              </View>
            ))}
            {paidNow > 0 && <Text style={[s.sumS, { marginTop: 10 }]}>{`Amount received now: ${money(paidNow)} (${f.mode.replace('_', ' ')})`}</Text>}
            {!!f.remarks.trim() && <Text style={[s.sumS, { marginTop: 10 }]}>{`Remarks: ${f.remarks.trim()}`}</Text>}
          </>
        )}
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}

const s = StyleSheet.create({
  labelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  all: { flexDirection: 'row', alignItems: 'center', height: 32, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#fff' },
  allText: { marginLeft: 5, fontSize: 12.5, fontWeight: '700', color: COLORS.primary },
  sumRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  sumT: { fontSize: 14, fontWeight: '800', color: COLORS.text },
  sumS: { fontSize: 12.5, fontWeight: '600', color: COLORS.grey, marginTop: 1 },
  sumQ: { fontSize: 15, fontWeight: '800', color: COLORS.green, marginLeft: 10, fontVariant: ['tabular-nums'] },
});