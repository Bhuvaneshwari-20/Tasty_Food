// One pre-batch plan: every raw material -> its stock lots -> lab test state, with approve / reject / retest / change lot / invalidate / cancel.
import React, { useCallback, useEffect, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { Text, Button } from 'react-native-paper';
import api, { errMsg } from '../api';
import { useAuth } from '../AuthContext';
import { useUi } from '../ui';
import Badge from './Badge';
import ModalShell from './ModalShell';
import FormField from './FormField';
import { ErrorBox } from './FormBits';
import { LabStateBadge, LAB_TONE, PlanStatusBox } from './LabStateBadge';
import LabTestModal from './LabTestModal';
import LotPickerModal from './LotPickerModal';
import { COLORS, fmt } from '../theme';

const dt = (x) => (x ? String(x).replace('T', ' ').slice(0, 16) : '-');
const fac = (u) => (String(u || '').toUpperCase() === 'GRAM' ? 1000 : 1);

export default function PreBatchDetailModal({ id, onDismiss, onChanged }) {
  const { can } = useAuth();
  const { toast } = useUi();
  const [p, setP] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(null);     // { kind: 'reject' | 'invalidate' | 'cancel', key, testId, lotId }
  const [reason, setReason] = useState('');
  const [testId, setTestId] = useState(null); // lab test popup
  const [pick, setPick] = useState(null);     // plan item whose lots are being changed

  const load = useCallback(async () => {
    try { setP((await api.get(`/prebatch/${id}`)).data.data); setErr(''); } catch (e) { setErr(errMsg(e)); }
  }, [id]);
  useEffect(() => { if (id) { setP(null); setErr(''); setForm(null); setReason(''); load(); } }, [id, load]);
  if (!id) return null;

  const open = p && p.status === 'OPEN';
  const changed = () => { load(); onChanged && onChanged(); };
  const run = async (fn, msg) => {
    setBusy(true); setErr('');
    try { await fn(); await load(); onChanged && onChanged(); if (msg) toast(msg); setForm(null); setReason(''); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  const approve = (a) => run(() => api.post(`/prebatch/tests/${a.lab.test_id}/approve`, {}), 'Lot approved for batching');
  const retest = (a) => run(() => api.post(`/lab-tests/${a.lab.test_id}/retest`, {}), 'Retest created (previous attempt kept in history)');
  const ask = (f) => { setForm(f); setReason(''); setErr(''); };
  const submit = () => {
    const r = reason.trim();
    if (!r) { setErr('Enter the reason'); return; }
    if (form.kind === 'reject') return run(() => api.post(`/prebatch/tests/${form.testId}/reject`, { remarks: r }), 'Rejected - retest or change the stock lot');
    if (form.kind === 'invalidate') return run(() => api.post(`/prebatch/lots/${form.lotId}/invalidate`, { reason: r }), 'Lot approval withdrawn - a new test is needed');
    return run(() => api.post(`/prebatch/${id}/cancel`, { reason: r }), 'Plan cancelled');
  };

  const reasonBox = (k) => (form && form.key === k ? (
    <View style={s.reason}>
      <FormField label={form.kind === 'cancel' ? 'Reason for cancelling the plan *' : form.kind === 'invalidate' ? 'Why is this lot no longer good? *' : 'Reason for rejecting *'} value={reason} onChangeText={setReason} maxLength={255} />
      <View style={{ flexDirection: 'row' }}>
        <Button mode="contained" buttonColor={COLORS.danger} loading={busy} disabled={busy} onPress={submit} style={{ marginRight: 8 }}>Confirm</Button>
        <Button mode="outlined" disabled={busy} onPress={() => setForm(null)}>Back</Button>
      </View>
    </View>
  ) : null);

  return (
    <View>
    <ModalShell visible={!!id} onDismiss={onDismiss} busy={busy} icon="flask-outline" maxWidth={820}
      title={p ? `${p.plan_no} · ${p.product_name}` : 'Pre-Batch plan'}
      subtitle={p ? `Recipe ${p.recipe_no || '-'}${p.version_no ? ` v${p.version_no}` : ''} · Created by ${p.created_by_name} · ${dt(p.created_at)}${p.batch_no ? ` · Batch ${p.batch_no}` : ''}` : ''}
      footer={null}>
      <View>
        {!p && !err && <Text style={s.sub}>Loading...</Text>}
        {!!p && (
          <>
            <PlanStatusBox plan={p} style={{ marginTop: 0 }} />
            {(p.items || []).map((it) => {
              const f = fac(it.unit);
              return (
                <View key={it.id} style={s.item}>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <View style={{ flex: 1 }}>
                      <Text style={s.name}>{it.material_name}</Text>
                      <Text style={s.sub}>{`${it.material_code} · Required ${fmt(it.required_kg)} kg`}</Text>
                    </View>
                    <Badge tone={LAB_TONE[it.state] || 'warn'} text={String(it.state).replace(/_/g, ' ')} />
                  </View>

                  {it.allocations.map((a) => {
                    const lab = a.lab;
                    const po = lab.basis === 'PO_TEST';
                    return (
                      <View key={a.id} style={s.lot}>
                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                          <View style={{ flex: 1 }}>
                            <Text style={s.lotNo}>{a.lot_no}{a.grn_no ? ` · ${a.grn_no}` : a.source === 'OPENING' ? ' · opening stock' : a.source === 'MANUAL' ? ' · manual receipt' : ''}</Text>
                            <Text style={s.sub}>{`Qty from this lot ${fmt(a.qty / f)} kg`}</Text>
                          </View>
                          <LabStateBadge lab={lab} />
                        </View>
                        {!a.stock_ok && open && <Text style={s.bad}>{`Only ${fmt(a.remaining_qty / f)} kg left in this lot - change the lot`}</Text>}
                        {po && <Text style={s.line}>{`Approved at purchase (${lab.test_no || 'PO lab test'}) - reused, no new test needed`}</Text>}
                        {!po && !lab.test_id && <Text style={s.line}>Test request is created automatically for the lab team.</Text>}
                        {!po && !!lab.test_id && (
                          <>
                            <Text style={s.line}>{`${lab.test_no} · attempt ${lab.attempt_no || 1} · Tested by ${lab.tested_by || '-'} · ${dt(lab.tested_at)}${lab.sample_weight_g != null ? ` · Sample ${fmt(lab.sample_weight_g)} g` : ''}`}</Text>
                            {!!lab.approved_at && <Text style={s.line}>{`${lab.rejected ? 'Rejected' : 'Approved'} by ${lab.approved_by || '-'} · ${dt(lab.approved_at)}`}</Text>}
                            {!!lab.remarks && <Text style={s.bad}>{lab.remarks}</Text>}
                          </>
                        )}
                        {open && (
                          <View style={s.actions}>
                            {!po && !!lab.test_id && <Button compact mode="outlined" icon="flask-outline" onPress={() => setTestId(lab.test_id)} style={s.btn}>Open test</Button>}
                            {!po && !!lab.awaiting_approval && can('qc', 'approve') && (
                              <>
                                <Button compact mode="contained" buttonColor={COLORS.green} disabled={busy} onPress={() => approve(a)} style={s.btn}>Approve</Button>
                                <Button compact mode="outlined" textColor={COLORS.danger} disabled={busy} onPress={() => ask({ kind: 'reject', key: a.id, testId: lab.test_id })} style={s.btn}>Reject</Button>
                              </>
                            )}
                            {!po && !!lab.test_id && (['FAIL', 'HOLD'].includes(lab.state)) && can('lab_test', 'edit') && (
                              <Button compact mode="outlined" icon="refresh" disabled={busy} onPress={() => retest(a)} style={s.btn}>Retest</Button>
                            )}
                            {can('qc', 'approve') && (
                              <Button compact mode="text" textColor={COLORS.danger} disabled={busy} onPress={() => ask({ kind: 'invalidate', key: a.id, lotId: a.lot_id })} style={s.btn}>Invalidate lot</Button>
                            )}
                          </View>
                        )}
                        {reasonBox(a.id)}
                      </View>
                    );
                  })}
                  {open && can('prebatch', 'edit') && (
                    <Button compact mode="text" icon="swap-horizontal" onPress={() => setPick(it)} style={{ alignSelf: 'flex-start', marginTop: 6 }}>Change stock lot (replacement stock)</Button>
                  )}
                </View>
              );
            })}
            {open && can('prebatch', 'edit') && (
              <View style={{ marginTop: 12 }}>
                <Button mode="outlined" textColor={COLORS.danger} icon="close-circle-outline" disabled={busy} onPress={() => ask({ kind: 'cancel', key: 'plan' })} style={{ alignSelf: 'flex-start' }}>Cancel plan</Button>
                {reasonBox('plan')}
              </View>
            )}
          </>
        )}
        <ErrorBox text={err} />
      </View>
    </ModalShell>
    <LabTestModal id={testId} onDismiss={() => setTestId(null)} onChanged={changed} />
    <LotPickerModal item={pick} onDismiss={() => setPick(null)} onSaved={() => { setPick(null); changed(); toast('Stock lot changed - lab test requested for new lots'); }} />
    </View>
  );
}

const s = StyleSheet.create({
  sub: { fontSize: 12, fontWeight: '600', color: COLORS.grey },
  name: { fontSize: 16, fontWeight: '800', color: COLORS.text },
  line: { fontSize: 12.5, fontWeight: '500', color: COLORS.textSoft, marginTop: 4 },
  bad: { fontSize: 12.5, fontWeight: '700', color: COLORS.danger, marginTop: 4 },
  item: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, padding: 12, marginTop: 10, backgroundColor: '#fff' },
  lot: { backgroundColor: COLORS.surface2, borderRadius: 10, padding: 10, marginTop: 8 },
  lotNo: { fontSize: 14, fontWeight: '800', color: COLORS.text },
  actions: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 8 },
  btn: { marginRight: 6, marginBottom: 4 },
  reason: { marginTop: 8, borderTopWidth: 1, borderTopColor: COLORS.border, paddingTop: 8 },
});