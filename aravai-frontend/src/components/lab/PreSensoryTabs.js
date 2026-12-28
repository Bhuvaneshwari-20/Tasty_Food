// Pre-Sensory plan (new plans, lab_mode SPLIT): two separate tabs, each with its own records, status and approval.
//   Pre-Sensory Cooking  : manual observations + PASS / FAIL / HOLD (right: lab_pre_cooking)
//   Pre-Sensory Moisture : the standard three-weight Moisture form (right: lab_pre_moisture)
// Save keeps a draft; "Save & Submit" / "Submit for Approval" sends it for approval. The Quality Engineer approves / rejects in the
// Approval block of each lot test, right here (ApprovalPanel): only people with that right, never the person who entered the test.
// Batching stays blocked until BOTH tests of every lot are approved (the box at the top says exactly what is missing).
import React, { useEffect, useMemo, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { Text, Button } from 'react-native-paper';
import api from '../../api';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import Badge from '../Badge';
import FilterChips from '../FilterChips';
import FormField from '../FormField';
import { ErrorBox, InfoBox } from '../FormBits';
import MoistureForm from './MoistureForm';
import ApprovalPanel from './ApprovalPanel';
import { STATUS_TONE, STATUS_TEXT, planLabStatus, planLabNote, moistureFields } from './labStatus';
import useSaveAction from '../../hooks/useSaveAction';
import { COLORS, fmt } from '../../theme';

const RESULTS = [{ value: 'PASS', label: 'PASS' }, { value: 'FAIL', label: 'FAIL' }, { value: 'HOLD', label: 'HOLD' }];
const MOD = { COOKING: 'lab_pre_cooking', MOISTURE: 'lab_pre_moisture' };

function LotTest({ kind, plan, item, alloc, lab, onChanged, navigation }) {
  const { can } = useAuth();
  const { toast } = useUi();
  const { run, busy, error } = useSaveAction(toast);
  const mod = MOD[kind];
  const status = planLabStatus(lab);
  const decided = !!(lab && lab.approved_at);
  const waiting = status === 'WAITING_APPROVAL';
  const open = plan.status === 'OPEN';
  const canEnter = can(mod, 'create');
  const editable = open && !!lab && !!lab.test_id && !decided && !waiting && canEnter && !['FAIL'].includes(lab.result);
  const [obs, setObs] = useState('');
  const [result, setResult] = useState('PENDING');
  const [w, setW] = useState({ tare_g: '', raw_g: '', dried_g: '' });
  useEffect(() => {   // the form always starts from what is saved (also after a failed save the typed values stay: nothing resets them)
    if (!lab) return;
    setObs(lab.observations || '');
    setResult(lab.result && lab.result !== 'PENDING' ? lab.result : 'PENDING');
    setW(moistureFields(lab.inputs || (lab.total_weight_g != null ? { tare_g: lab.total_weight_g, raw_g: lab.sample_weight_g, dried_g: lab.final_weight_g } : null)));
  }, [lab && lab.test_id, lab && lab.attempt_no]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!lab || !lab.test_id) return <Text style={s.sub}>No test for this lot yet.</Text>;
  const sampleTaken = alloc.sample_status === 'COLLECTED';
  const body = (submit) => (kind === 'COOKING'
    ? { observations: obs, result: result === 'PENDING' ? undefined : result, submit }
    : { ...w, observations: obs || undefined, result: result === 'PENDING' ? undefined : result, submit });
  const save = (submit) => run(() => api.put(`/lab-tests/${lab.test_id}/results`, body(submit)),
    { success: submit ? 'Saved and submitted for approval' : 'Saved', onDone: onChanged });
  const submitOnly = () => run(() => api.post(`/lab-approvals/${lab.test_id}/submit`), { success: 'Submitted for approval', onDone: onChanged });
  const retest = () => run(() => api.post(`/lab-tests/${lab.test_id}/retest`, {}), { success: 'Retest created (previous attempt kept in history)', onDone: onChanged });
  const takeSample = () => run(() => api.post(`/prebatch/allocations/${alloc.id}/sample`, {}), { success: 'Sample taken - deducted from the lot once', onDone: onChanged });
  const needRetest = (lab.rejected || lab.result === 'FAIL' || lab.result === 'HOLD') && !waiting;

  return (
    <View style={s.lot}>
      <View style={s.head}>
        <View style={{ flex: 1 }}>
          <Text style={s.lotNo}>{`Lot ${alloc.lot_no}${alloc.grn_no ? ` · ${alloc.grn_no}` : ''}`}</Text>
          <Text style={s.sub}>{`${lab.test_no}${Number(lab.attempt_no) > 1 ? ` · attempt ${lab.attempt_no}` : ''} · Entered by ${lab.tested_by || '-'}`}</Text>
        </View>
        <Badge tone={STATUS_TONE[status]} text={STATUS_TEXT[status]} />
      </View>
      <Text style={[s.note, status === 'REJECTED' && { color: COLORS.danger }]}>{planLabNote(lab)}</Text>

      {kind === 'COOKING' && (
        <Text style={s.line}>{sampleTaken ? `Sample taken${alloc.sample ? `: ${fmt(alloc.sample.qty)} ${alloc.sample.unit === 'GRAM' ? 'g' : 'kg'}` : ''}` : `Sample to take: ${item.sample_qty ?? '-'} ${String(item.sample_unit || '').toLowerCase()}`}</Text>
      )}
      {kind === 'COOKING' && !sampleTaken && open && !decided && (can('prebatch', 'create') || canEnter) && (
        <Button compact mode="contained" icon="test-tube" buttonColor={COLORS.primary} loading={busy} disabled={busy} onPress={takeSample} style={s.btnL}>Confirm sample taken</Button>
      )}
      {kind === 'MOISTURE' && !sampleTaken && <Text style={s.note}>Uses the same lot sample as the Cooking test - take the sample in the Cooking tab first.</Text>}

      {editable ? (
        <View style={{ marginTop: 8 }}>
          {kind === 'MOISTURE' && <MoistureForm value={w} onChange={setW} disabled={busy} />}
          <FormField label={kind === 'COOKING' ? 'Cooking test observations *' : 'Observations / remarks'} value={obs} onChangeText={setObs} multiline maxLength={500}
            hint={kind === 'COOKING' ? 'Colour, aroma, taste, texture after cooking' : undefined} />
          <Text style={s.k}>Result</Text>
          <FilterChips options={RESULTS} value={result} onChange={setResult} />
          <View style={s.actions}>
            <Button mode="outlined" icon="content-save-outline" loading={busy} disabled={busy} onPress={() => save(false)} style={s.btn}>Save</Button>
            {result === 'PASS' && <Button mode="contained" icon="send-check-outline" buttonColor={COLORS.green} loading={busy} disabled={busy} onPress={() => save(true)} style={s.btn}>Save & Submit for Approval</Button>}
          </View>
        </View>
      ) : (
        <View style={{ marginTop: 6 }}>
          {kind === 'MOISTURE' && lab.moisture_pct != null && <Text style={s.line}>{`Moisture: ${lab.moisture_pct} %`}</Text>}
          {!!lab.observations && <Text style={s.line}>{`${kind === 'COOKING' ? 'Cooking' : 'Remarks'}: ${lab.observations}`}</Text>}
          {!canEnter && !decided && <Text style={s.note}>You do not have the Enter right for this test.</Text>}
        </View>
      )}

      <View style={s.actions}>
        {open && lab.not_submitted && canEnter && !editable && <Button mode="contained" icon="send-check-outline" buttonColor={COLORS.green} loading={busy} disabled={busy} onPress={submitOnly} style={s.btn}>Submit for Approval</Button>}
        {open && needRetest && can(mod, 'edit') && <Button mode="outlined" icon="refresh" disabled={busy} onPress={retest} style={s.btn}>Retest</Button>}
      </View>
      <ErrorBox text={error} />
      {(waiting || decided || lab.not_submitted) && (
        <ApprovalPanel testId={lab.test_id} title={`${kind === 'COOKING' ? 'Cooking' : 'Moisture'} approval`}
          version={`${lab.result}|${lab.submit_state}|${lab.approved_at}|${lab.attempt_no}`} onChanged={onChanged} />
      )}
    </View>
  );
}

export default function PreSensoryTabs({ turn = 0, plan, onChanged, navigation }) {
  const moistOn = !!(plan.recipe_tests && plan.recipe_tests.pre_sensory_moisture);
  const [tab, setTab] = useState('COOKING');
  const sum = plan.tests_summary || {};
  const chip = (x) => (x ? ` (${x.approved}/${x.total} approved)` : '');
  const tabs = useMemo(() => [{ value: 'COOKING', label: `Pre-Sensory Cooking${chip(sum.cooking)}` },
    ...(moistOn ? [{ value: 'MOISTURE', label: `Pre-Sensory Moisture${chip(sum.moisture)}` }] : [])], [sum, moistOn]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <View>
      {plan.ready
        ? <InfoBox tone="ok" text={moistOn ? 'Cooking and Moisture are approved for every lot. This plan can be used in Batching.' : 'Cooking is approved for every lot. This plan can be used in Batching.'} />
        : plan.status === 'OPEN' && (
          <View style={s.pending}>
            <Text style={s.pendingH}>{`Batching is blocked until ${moistOn ? 'BOTH Cooking and Moisture are' : 'Cooking is'} approved for every lot. Still pending:`}</Text>
            {(plan.blockers || []).slice(0, 12).map((b) => <Text key={b} style={s.pendingL}>{`• ${b}`}</Text>)}
          </View>
        )}
      <FilterChips options={tabs} value={tab} onChange={setTab} />
      {(plan.items || []).map((it) => (
        <View key={it.id} style={s.item}>
          <Text style={s.name}>{it.material_name}</Text>
          <Text style={s.sub}>{it.material_code}</Text>
          {it.allocations.map((a) => (
            <LotTest key={`${tab}-${a.id}-${turn}`} kind={tab} plan={plan} item={it} alloc={a} navigation={navigation}
              lab={tab === 'COOKING' ? a.lab.cooking : a.lab.moisture} onChanged={onChanged} />
          ))}
        </View>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  sub: { fontSize: 12, fontWeight: '600', color: COLORS.grey },
  name: { fontSize: 16, fontWeight: '800', color: COLORS.text },
  item: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, padding: 12, marginTop: 12, backgroundColor: '#fff' },
  lot: { borderTopWidth: 1, borderTopColor: COLORS.line, paddingTop: 10, marginTop: 10 },
  head: { flexDirection: 'row', alignItems: 'center' },
  lotNo: { fontSize: 14, fontWeight: '800', color: COLORS.text },
  note: { fontSize: 12.5, fontWeight: '600', color: COLORS.textSoft, marginTop: 4 },
  line: { fontSize: 12.5, fontWeight: '500', color: COLORS.textSoft, marginTop: 6 },
  k: { fontSize: 12, fontWeight: '700', color: COLORS.grey, marginTop: 6, marginBottom: 2 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginTop: 8 },
  btn: { marginRight: 8, marginBottom: 4 },
  btnL: { alignSelf: 'flex-start', marginTop: 6 },
  pending: { borderWidth: 1, borderColor: '#F6D7A8', backgroundColor: COLORS.warnBg, borderRadius: 10, padding: 10, marginBottom: 10 },
  pendingH: { fontSize: 13, fontWeight: '800', color: COLORS.warn },
  pendingL: { fontSize: 12.5, fontWeight: '600', color: COLORS.warn, marginTop: 3 },
});
