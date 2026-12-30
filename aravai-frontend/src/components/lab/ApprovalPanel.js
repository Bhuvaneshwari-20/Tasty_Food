// Approval block shown INSIDE each lab test screen (Raw Material, Pre-Sensory, Post-Batch, Post-Sensory). No separate approval menu:
// the Lab Technician submits here, the Quality Engineer approves / rejects here. Buttons follow User & Access; the API checks them again.
//   GET  /lab-approvals/:id            status, readings, rights (can.submit / can.approve / can.reject), full history
//   POST /lab-approvals/:id/submit     Lab Technician (Enter right)       - PASS only, all readings in
//   POST /lab-approvals/:id/approve    Quality Engineer (Approve right)   - never the person who entered / submitted it
//   POST /lab-approvals/:id/reject     Quality Engineer (Reject right)    - reason required; the test is then retested
import React, { useCallback, useEffect, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { Text, Button } from 'react-native-paper';
import api, { errMsg } from '../../api';
import { useUi } from '../../ui';
import Badge from '../Badge';
import FormField from '../FormField';
import { ErrorBox, InfoBox } from '../FormBits';
import ApprovalHistory from './ApprovalHistory';
import { STATUS_TONE } from './labStatus';
import useSaveAction from '../../hooks/useSaveAction';
import { COLORS } from '../../theme';

const when = (d) => { if (!d) return '-'; try { return new Date(d).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }); } catch (e) { return String(d); } };
const NAME = { MOISTURE: 'Moisture', SIEVE: 'Sieve', COLOUR: 'ASTA Colour', HEAT: 'Heat', CURCUMIN: 'Curcumin', PIPERINE: 'Piperine', BULK_DENSITY: 'Bulk Density (old)' };
// the main figure of each purchase test, for the Quality Engineer's check
export function mainValue(c) {
  const r = c.results || {};
  if (c.test_code === 'MOISTURE' && r.moisture_pct != null) return `${r.moisture_pct} %`;
  if (c.test_code === 'SIEVE') return [r.sieve && r.sieve.average != null ? `average ${r.sieve.average}` : null, r.bd != null ? `BD ${r.bd}` : null].filter(Boolean).join(' · ') || null;
  if (c.test_code === 'COLOUR' && r.asta_colour != null) return `ASTA ${r.asta_colour}`;
  if (c.test_code === 'CURCUMIN' && r.curcumin_pct != null) return `${r.curcumin_pct} %`;
  if (c.test_code === 'PIPERINE' && r.piperine_pct != null) return `${r.piperine_pct} %`;
  if (c.test_code === 'HEAT' && (r.heat_value != null || r.value != null)) return String(r.heat_value ?? r.value);
  return null;
}

export default function ApprovalPanel({ testId, version, onChanged, title = 'Approval', simple })   // simple = the last step of a raw material test (the readings are listed above it)
 {
  const { toast } = useUi();
  const [t, setT] = useState(null);
  const [loadErr, setLoadErr] = useState('');
  const [mode, setMode] = useState(null);       // 'reject' while the reason box is open
  const [reason, setReason] = useState('');
  const [remarks, setRemarks] = useState('');
  const [qty, setQty] = useState('');
  const [showHist, setShowHist] = useState(false);
  const { run, busy, error, setError } = useSaveAction(toast);
  const load = useCallback(async () => {
    if (!testId) return;
    try { const x = (await api.get(`/lab-approvals/${testId}`)).data.data; setT(x); setLoadErr(''); setQty(x.tested_qty == null ? '' : String(x.tested_qty)); }
    catch (e) { setLoadErr(errMsg(e)); }
  }, [testId]);
  useEffect(() => { setMode(null); setReason(''); setRemarks(''); setError(''); load(); }, [load, version, setError]);
  if (!testId) return null;
  if (loadErr) return <ErrorBox text={loadErr} />;
  if (!t) return <Text style={s.sub}>Loading approval...</Text>;

  const done = async () => { await load(); if (onChanged) onChanged(); };
  const submit = () => run(() => api.post(`/lab-approvals/${t.id}/submit`), { success: 'Submitted for approval', onDone: done });
  const approve = () => run(() => api.post(`/lab-approvals/${t.id}/approve`, { remarks: remarks.trim() || undefined, approved_qty: t.stage === 'RAW_MATERIAL' ? qty : undefined }),
    { success: 'Approved', onDone: done });
  const reject = () => {
    if (!reason.trim()) { setError('Enter the reason for rejecting'); return; }
    run(() => api.post(`/lab-approvals/${t.id}/reject`, { remarks: reason.trim() }), { success: 'Rejected - the lab has been told to retest', onDone: async () => { setMode(null); await done(); } });
  };
  const raw = t.stage === 'RAW_MATERIAL';

  const submitBtn = t.can.submit ? (
    <Button mode="contained" icon="send-check-outline" buttonColor={COLORS.green} loading={busy} disabled={busy || !!t.missing} onPress={submit} style={simple ? { borderRadius: 11 } : s.btn}
      {...(simple ? { contentStyle: { height: 46 }, labelStyle: { fontSize: 15, fontWeight: '800' } } : null)}>Submit for Approval</Button>
  ) : null;
  const histBtn = (
    <Button compact mode="text" icon={showHist ? 'chevron-up' : 'history'} onPress={() => setShowHist((x) => !x)} style={{ alignSelf: simple ? 'center' : 'flex-start' }}>
      {simple ? (showHist ? 'Hide history' : `History (${(t.history || []).length})`) : showHist ? 'Hide approval history' : `Approval history (${(t.history || []).length})`}
    </Button>
  );

  return (
    <View style={s.box}>
      {simple ? (
        // raw material test: status, history and the Submit button in one line
        <View style={s.bar}>
          <Text style={s.h}>{title}</Text>
          <View><Badge tone={STATUS_TONE[t.status]} text={t.status_text} /></View>
          <View style={{ flex: 1 }} />
          {histBtn}
          {submitBtn}
        </View>
      ) : (
        <View style={s.head}>
          <Text style={s.h}>{title}</Text>
          <Badge tone={STATUS_TONE[t.status]} text={t.status_text} />
        </View>
      )}
      {!(simple && t.status === 'PENDING') && <Text style={s.line}>{`Entered by ${t.entered_by || '-'}${t.submitted_by ? `  ·  Submitted by ${t.submitted_by}, ${when(t.submitted_at)}` : ''}`}</Text>}
      {!!t.approved_by && <Text style={s.line}>{`${t.status === 'REJECTED' ? 'Rejected' : 'Approved'} by ${t.approved_by}, ${when(t.approved_at)}${raw && t.approved_qty ? `  ·  approved qty ${t.approved_qty}` : ''}`}</Text>}
      {!!t.remarks && <Text style={[s.line, t.status === 'REJECTED' && { color: COLORS.danger, fontWeight: '700' }]}>{`Remarks: ${t.remarks}`}</Text>}
      {!simple && t.status === 'PENDING' && t.result !== 'PASS' && <Text style={s.note}>Save the readings and mark PASS, then submit for approval. PASS alone is not approval.</Text>}
      {t.status === 'REJECTED' && <Text style={s.note}>Rejected tests are corrected with Retest (the rejected attempt stays in the history).</Text>}

      {!simple && raw && Array.isArray(t.components) && t.components.length > 0 && (t.can.approve || t.can.reject || t.status !== 'PENDING') && (
        <View style={s.comp}>
          <Text style={s.k}>Readings to verify</Text>
          {t.components.map((c) => (
            <Text key={c.test_code} style={s.line}>{`${NAME[c.test_code] || c.test_code}${c.ref_code ? ` (${c.ref_code})` : ''}: ${c.result}${mainValue(c) ? `  ·  ${mainValue(c)}` : ''}`}</Text>
          ))}
        </View>
      )}

      {!simple && submitBtn}
      {!!t.missing && t.status === 'PENDING' && t.result === 'PASS' && <InfoBox text={`Before submitting: ${t.missing}`} />}
      {t.is_mine && t.status === 'WAITING_APPROVAL' && <Text style={s.note}>You entered or submitted this test, so another authorised person must approve or reject it.</Text>}

      {(t.can.approve || t.can.reject) && (
        <View style={s.decide}>
          {mode !== 'reject' ? (
            <>
              {t.can.approve && raw && <FormField label={`Approved quantity (tested ${t.tested_qty ?? '-'})`} numeric value={qty} onChangeText={setQty} hint="Only this quantity can be accepted in the GRN" />}
              {t.can.approve && <FormField label="Remarks (optional)" value={remarks} onChangeText={setRemarks} maxLength={255} />}
              <View style={s.row}>
                {t.can.approve && <Button mode="contained" icon="check-circle-outline" buttonColor={COLORS.green} loading={busy} disabled={busy || !!t.missing} onPress={approve} style={s.btn}>Approve</Button>}
                {t.can.reject && <Button mode="outlined" icon="close-circle-outline" textColor={COLORS.danger} disabled={busy} onPress={() => { setMode('reject'); setError(''); }} style={s.btn}>Reject</Button>}
              </View>
            </>
          ) : (
            <>
              <FormField label="Reason for rejecting *" value={reason} onChangeText={setReason} maxLength={255} multiline />
              <View style={s.row}>
                <Button mode="contained" buttonColor={COLORS.danger} loading={busy} disabled={busy} onPress={reject} style={s.btn}>Confirm reject</Button>
                <Button mode="outlined" disabled={busy} onPress={() => setMode(null)} style={s.btn}>Back</Button>
              </View>
            </>
          )}
        </View>
      )}
      <ErrorBox text={error} />
      {!simple && histBtn}
      {showHist && <ApprovalHistory items={t.history} />}
    </View>
  );
}

const s = StyleSheet.create({
  box: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, padding: 12, marginTop: 12, backgroundColor: COLORS.surface2 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  bar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  h: { fontSize: 14, fontWeight: '800', color: COLORS.text },
  k: { fontSize: 12, fontWeight: '800', color: COLORS.textSoft, marginBottom: 2 },
  line: { fontSize: 12.5, fontWeight: '500', color: COLORS.textSoft, marginTop: 2 },
  note: { fontSize: 12.5, fontWeight: '600', color: COLORS.warn, marginTop: 6 },
  sub: { fontSize: 12.5, color: COLORS.grey, marginTop: 8 },
  comp: { marginTop: 8, padding: 8, borderRadius: 8, backgroundColor: '#fff' },
  decide: { marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: COLORS.line },
  row: { flexDirection: 'row', flexWrap: 'wrap' },
  btn: { marginRight: 8, marginTop: 8, alignSelf: 'flex-start' },
});
