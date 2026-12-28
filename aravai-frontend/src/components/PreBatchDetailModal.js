// One pre sensory plan: every raw material -> its stock lots -> lab test state, with ONE overall approval, retest / change lot / cancel.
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
import PreSensoryTabs from './lab/PreSensoryTabs';
import ProcessExcelButtons from './lab/ProcessExcelButtons';
import { COLORS, VIEW, fmt } from '../theme';

const fac = (u) => (String(u || '').toUpperCase() === 'GRAM' ? 1000 : 1);

const TONE = { ok: COLORS.ok, warn: COLORS.warn, danger: COLORS.danger };

function Tile({ label, value, note, done, bad }) {
  return (
    <View style={[s.tile, done && { backgroundColor: COLORS.okBg }, bad && { backgroundColor: COLORS.dangerBg }]}>
      <Text style={s.sub}>{label}</Text>
      <Text style={s.tileV}>{value}</Text>
      <Text style={s.sub}>{note}</Text>
    </View>
  );
}


export default function PreBatchDetailModal({ id, onDismiss, onChanged, navigation }) {
  const { can } = useAuth();
  const { toast } = useUi();
  const [p, setP] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(null);     // { kind: 'reject' | 'cancel', key, testId }
  const [reason, setReason] = useState('');
  const [testId, setTestId] = useState(null); // lab test popup
  const [turn, setTurn] = useState(0);        // +1 after an Excel import: the forms show the imported readings
  const [pick, setPick] = useState(null);     // plan item whose lots are being changed

  const load = useCallback(async () => {
    try { setP((await api.get(`/prebatch/${id}`)).data.data); setErr(''); } catch (e) { setErr(errMsg(e)); }
  }, [id]);
  useEffect(() => { if (id) { setP(null); setErr(''); setForm(null); setReason(''); load(); } }, [id, load]);
  if (!id) return null;

  const open = p && p.status === 'OPEN';
  // lots whose test passed and is only waiting for the lab approver
  const awaiting = open ? (p.items || []).flatMap((it) => it.allocations.filter((a) => a.lab.awaiting_approval)) : [];
  const changed = () => { load(); onChanged && onChanged(); };
  const run = async (fn, msg) => {
    setBusy(true); setErr('');
    try { await fn(); await load(); onChanged && onChanged(); if (msg) toast(msg); setForm(null); setReason(''); } catch (e) { setErr(errMsg(e)); toast(errMsg(e)); } finally { setBusy(false); }
  };

  const retest = (a) => run(() => api.post(`/lab-tests/${a.lab.test_id}/retest`, {}), 'Retest created (previous attempt kept in history)');
    const confirmSample = (a) => run(() => api.post(`/prebatch/allocations/${a.id}/sample`, {}), 'Sample taken - deducted from the lot');
  const ask = (f) => { setForm(f); setReason(''); setErr(''); };
  const submit = () => {
    const r = reason.trim();
    if (!r) { setErr('Enter the reason'); return; }
    if (form.kind === 'invalidate') return run(() => api.post(`/prebatch/lots/${form.lotId}/invalidate`, { reason: r }), 'Lot approval withdrawn - a new test is needed');
    return run(() => api.post(`/prebatch/${id}/cancel`, { reason: r }), 'Plan cancelled');
  };

  const reasonBox = (k) => (form && form.key === k ? (
    <View style={s.reason}>
      <FormField label={form.kind === 'cancel' ? 'Reason for cancelling the plan *' : 'Reason for rejecting *'} value={reason} onChangeText={setReason} maxLength={255} />
      <View style={{ flexDirection: 'row' }}>
        <Button mode="contained" buttonColor={COLORS.danger} loading={busy} disabled={busy} onPress={submit} style={{ marginRight: 8 }}>Confirm</Button>
        <Button mode="outlined" disabled={busy} onPress={() => setForm(null)}>Back</Button>
      </View>
    </View>
  ) : null);

  return (
    <View>
    <ModalShell visible={!!id} onDismiss={onDismiss} busy={busy} icon="flask-outline" color={VIEW.main} maxWidth={VIEW.xl}
      title={p ? `${p.plan_no} · ${p.product_name}` : 'Pre Sensory plan'}
      subtitle={p ? `${p.recipe_no || ''}${p.version_no ? ` v${p.version_no}` : ''}${p.batch_no ? ` · Batch ${p.batch_no}` : ''}` : ''}
      footer={null}>
      <View>
        {!p && !err && <Text style={s.sub}>Loading...</Text>}
        {!!p && (
          <>
            <PlanStatusBox plan={p} compact style={{ marginTop: 0 }} />
            {open && p.lab_mode === 'SPLIT' && <ProcessExcelButtons process="PRE_SENSORY" refId={p.id} style={{ marginTop: 10, marginBottom: 10 }}
              onDone={async () => { await load(); setTurn((n) => n + 1); if (onChanged) onChanged(); }} />}
            {p.lab_mode === 'SPLIT' && <PreSensoryTabs turn={turn} plan={p} onChanged={changed} navigation={navigation} />}
            {/* old plans (one combined test per lot): approval moved to Lab Approvals, decided by the Pre-Sensory Cooking approvers */}
            {p.lab_mode !== 'SPLIT' && awaiting.length > 0 && navigation && (can('lab_pre_cooking', 'approve') || can('lab_pre_cooking', 'reject')) && (
              <Button mode="contained" icon="clipboard-check-outline" buttonColor={COLORS.green} onPress={() => navigation.navigate('LabApprovals', { module: 'lab_pre_cooking' })} style={{ alignSelf: 'flex-start', marginTop: 10 }}>
                {`Open Lab Approvals (${awaiting.length} waiting)`}
              </Button>
            )}
            {p.lab_mode !== 'SPLIT' && (p.items || []).map((it) => {
              const f = fac(it.unit);
               const tone = TONE[LAB_TONE[it.state] || 'warn'];

              return (
            <View key={it.id} style={[s.item, { borderLeftColor: tone }]}>
                  <View style={s.head}>

                    <View style={{ flex: 1 }}>
                      <Text style={s.name}>{it.material_name}</Text>
                    <Text style={s.sub}>{it.material_code}</Text>

                    </View>
                    <Badge tone={LAB_TONE[it.state] || 'warn'} text={String(it.state).replace(/_/g, ' ')} />
                  </View>

                  {it.allocations.map((a) => {
                    const lab = a.lab;
                    const po = false;   // every plan has its own test for every lot (no purchase approval reuse)
                    const taken = a.sample_status === 'COLLECTED';
                    const smp = (p.samples || []).find((x) => x.lab_test_id === lab.test_id);
                    const decided = !!lab.approved_at;
                    const canTake = !po && !!lab.test_id && a.sample_status === 'PENDING' && !decided && open && (can('prebatch', 'create') || can('lab_pre_cooking', 'create'));

                    return (
                      <View key={a.id} style={s.lot}>
                      <Text style={s.lotNo}>{`Lot ${a.lot_no}${a.grn_no ? ` · ${a.grn_no}` : ''}`}</Text>
                        <Text style={s.sub}>{`${lab.test_no || 'No test yet'}${Number(lab.attempt_no) > 1 ? ` · attempt ${lab.attempt_no}` : ''} · ${String(lab.result || 'PENDING').replace(/_/g, ' ')}`}</Text>

                        {!po && (
                          <View style={s.tiles}>
                            <Tile label="Sample" done={taken}
                              value={smp ? `${fmt(smp.sample_qty)} ${smp.sample_unit === 'GRAM' ? 'g' : 'kg'}` : decided ? 'Not recorded' : `${it.sample_qty ?? '-'} ${it.sample_unit === 'GRAM' ? 'g' : 'kg'}`}
                              note={taken ? 'Taken' : decided ? '' : 'To take'} />
                            <Tile label="Cooking" done={!!lab.observations} value={lab.observations ? 'Recorded' : '-'} note={lab.observations ? '' : 'Not recorded'} />
                            <Tile label="Moisture" done={lab.moisture_pct != null} value={lab.moisture_pct != null ? `${lab.moisture_pct} %` : '-'} note={lab.moisture_pct != null ? 'Checked' : 'Not checked'} />
                            <Tile label="Approval" done={decided && !lab.rejected} bad={lab.rejected}
                              value={lab.rejected ? 'Rejected' : decided ? 'Approved' : 'Pending'} note={decided ? (lab.approved_by || '') : (lab.awaiting_approval ? 'Waiting for approver' : '')} />
                          </View>
                        )}

                        {!!lab.observations && <Text style={s.line}>{`Cooking / sensory: ${lab.observations}`}</Text>}
                        {!!lab.remarks && <Text style={s.bad}>{lab.remarks}</Text>}

                        {!a.stock_ok && open && <Text style={s.bad}>{`Only ${fmt(a.remaining_qty / f)} kg left - change lot`}</Text>}
                        {po && <Text style={s.line}>{`Approved at purchase (${lab.test_no || 'PO lab test'})`}</Text>}
                        {!po && !!lab.test_id && (
                          <>
                           <Text style={s.line}>{`${lab.test_no}${Number(lab.attempt_no) > 1 ? ` · attempt ${lab.attempt_no}` : ''}`}</Text>
                            {!!lab.approved_at && <Text style={s.line}>{`${lab.rejected ? 'Rejected' : 'Approved'} · ${lab.approved_by || '-'}`}</Text>}
                            {!!lab.remarks && <Text style={s.bad}>{lab.remarks}</Text>}
                          </>
                        )}
                                                {!po && !!lab.test_id && a.sample_status === 'PENDING' && !lab.approved_at && open && (can('prebatch', 'create') || can('lab_test', 'create')) && (
                          <View style={{ marginTop: 6 }}>
                            <Text style={s.line}>{`Sample to take: ${it.sample_qty ?? '-'} ${String(it.sample_unit || '').toLowerCase()}${Number(lab.attempt_no) > 1 ? ' (new sample for this retest)' : ''}`}</Text>
                            <Button compact mode="contained" icon="test-tube" buttonColor={COLORS.primary} loading={busy} disabled={busy} onPress={() => confirmSample(a)} style={{ alignSelf: 'flex-start', marginTop: 4 }}>Confirm sample taken</Button>
                          </View>
                        )}
                        {!po && a.sample_status === 'COLLECTED' && <Text style={s.line}>Sample taken</Text>}
                        {open && (
                          <View style={s.actions}>
                             {canTake && <Button compact mode="contained" icon="test-tube" buttonColor={COLORS.primary} textColor="#fff" loading={busy} disabled={busy} onPress={() => confirmSample(a)} style={s.btn}>Confirm sample taken</Button>}

                            {!po && !!lab.test_id && <Button compact mode="outlined" icon="flask-outline" onPress={() => setTestId(lab.test_id)} style={s.btn}>Open test</Button>}
                            {!po && !!lab.test_id && (['FAIL', 'HOLD'].includes(lab.state) || lab.rejected) && (can('lab_pre_cooking', 'edit') || can('lab_test', 'edit')) && (
                              <Button compact mode="outlined" icon="refresh" disabled={busy} onPress={() => retest(a)} style={s.btn}>Retest</Button>
                            )}
                          </View>
                        )}
                        {reasonBox(a.id)}
                      </View>
                    );
                  })}
                  {open && can('prebatch', 'edit') && (

                    <Button compact mode="text" icon="swap-horizontal" onPress={() => setPick(it)} style={{ alignSelf: 'flex-end', marginTop: 4 }}>Change lot</Button>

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
    <LotPickerModal item={pick} onDismiss={() => setPick(null)} onSaved={() => { setPick(null); changed(); toast('Stock lot changed - pre sensory check requested for new lots'); }} />
    </View>
  );
}
const s = StyleSheet.create({
  sub: { fontSize: 12, fontWeight: '600', color: COLORS.grey },
  name: { fontSize: 17, fontWeight: '800', color: COLORS.text },
  line: { fontSize: 12.5, fontWeight: '500', color: COLORS.textSoft, marginTop: 8 },
  bad: { fontSize: 12.5, fontWeight: '700', color: COLORS.danger, marginTop: 6 },
  item: { borderWidth: 1, borderLeftWidth: 4, borderColor: COLORS.border, borderRadius: 12, padding: 12, marginTop: 12, backgroundColor: '#fff' },
  head: { flexDirection: 'row', alignItems: 'center' },
  lot: { borderTopWidth: 1, borderTopColor: COLORS.line, paddingTop: 10, marginTop: 10 },
  lotNo: { fontSize: 14, fontWeight: '800', color: VIEW.main },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 8, marginHorizontal: -4 },
  tile: { flexGrow: 1, flexBasis: 120, margin: 4, borderRadius: 10, padding: 10, backgroundColor: VIEW.soft },
  tileV: { fontSize: 18, fontWeight: '800', color: COLORS.text, marginVertical: 2 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginTop: 10 },
  btn: { marginRight: 8, marginBottom: 4 },
  reason: { marginTop: 8, borderTopWidth: 1, borderTopColor: COLORS.border, paddingTop: 8 },
});
