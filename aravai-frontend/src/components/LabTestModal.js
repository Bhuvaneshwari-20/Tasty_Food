// Lab test popup (moved out of LabTestListScreen so the Pre-Batch screen can open the same popup).
// FINISHED_PRODUCT : QC approves a quantity (existing flow, unchanged)
// PRE_BATCH        : raw material lot test before batching. The lab approver approves / rejects through /prebatch/tests/:id/approve|reject
// RAW_MATERIAL     : purchase lab test (unchanged)
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, StyleSheet, TextInput, Pressable, Platform } from 'react-native';
import { Text, Button } from 'react-native-paper';
import api, { errMsg } from '../api';
import { useAuth, LAB_MODULES } from '../AuthContext';
import { useUi } from '../ui';
import Badge from './Badge';
import ModalShell from './ModalShell';
import FormField from './FormField';
import FormRow from './FormRow';
import SpecialTests, { specialTypes, specialInputs } from './lab/SpecialTests';
import SelectField from './SelectField';
import DateField from './DateField';
import TimeField from './TimeField';
import { ErrorBox, ModalFooter } from './FormBits';
import { COLORS, VIEW, fmt } from '../theme';
import PurchaseTests from './lab/PurchaseTests';
import ApprovalPanel from './lab/ApprovalPanel';
import StockSample from './lab/StockSample';
import SegTabs from './ui/SegTabs';
import { downloadLabTemplate } from './lab/excelTemplate';
import LabExcelPreview from './lab/LabExcelPreview';

export const RESULT_TONE = { PENDING: 'warn', PASS: 'ok', FAIL: 'danger', HOLD: 'warn', RETEST_REQUIRED: 'warn' };
export const RESULT_OPTS = ['PENDING', 'PASS', 'FAIL', 'HOLD', 'RETEST_REQUIRED'].map((v) => ({ value: v, label: v.replace(/_/g, ' ') }));
export const label = (r) => String(r || '').replace(/_/g, ' ');
const p2 = (n) => String(n).padStart(2, '0');
const stamp = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
const nowStr = () => stamp(new Date());
// Raw material (purchase) and pre-batch lot tests are oven tests that always run for 2 hours: the end time is never typed, it is start + 2 hours.
const TEST_HOURS = 2;
const AUTO_END = ['RAW_MATERIAL'];
const endOf = (start) => {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(String(start || '').trim());
  if (!m) return '';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  d.setHours(d.getHours() + TEST_HOURS);
  return stamp(d);
};

export const qcLabel = (t) => {
  if (t.stage === 'PRE_BATCH') return t.approved_at ? (Number(t.qc_approved_qty) > 0 ? 'Lab approved' : 'Lab rejected') : t.result === 'PASS' ? 'Waiting for lab approval' : '';
  if (t.stage !== 'FINISHED_PRODUCT') return '';
  return t.approved_at ? (Number(t.qc_approved_qty) > 0 ? `QC approved ${fmt(t.qc_approved_qty)} kg` : 'QC rejected') : t.result === 'PASS' ? 'Waiting for QC' : '';
};
export const testSub = (t) => (t.stage === 'FINISHED_PRODUCT' ? `${t.product_name} · ${t.batch_no}`
  : t.stage === 'PRE_BATCH' ? `${t.material_name} · Pre-batch${t.lot_no ? ` · Lot ${t.lot_no}` : ''}`
    : `${t.material_name} · PO ${t.po_number}`);

    export function subOf(t) {
  if (t.stage === 'FINISHED_PRODUCT') return [t.product_name, t.batch_no].filter(Boolean).join(' · ');
  if (t.stage === 'RAW_MATERIAL') return [t.material_name, t.po_number].filter(Boolean).join(' · ');
  if (t.stage === 'POST_BATCH') return [t.material_name, t.batch_no].filter(Boolean).join(' · ');
  if (t.stage === 'PRE_BATCH') return t.material_name || '';
  return '';
}


// one line of the pre-batch weighing sheet: label on the left, number on the right
function WeighRow({ label, hint, sign, value, onChange, editable, unit = 'g', last, inputRef, onNext, autoFocus }) {
  return (
    <View style={[s.wr, last && { borderBottomWidth: 0 }]}>
      <Text style={s.wSign}>{sign || ''}</Text>
      <View style={{ flex: 1 }}>
        <Text style={s.wLabel}>{label}</Text>
        {!!hint && <Text style={s.wHint}>{hint}</Text>}
      </View>
      {editable
        ? <TextInput ref={inputRef} autoFocus={autoFocus} value={value} onChangeText={(v) => onChange(v.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad" placeholder="0.000" placeholderTextColor="#B8A99C" textAlign="right" returnKeyType={onNext ? 'next' : 'done'} blurOnSubmit={!onNext} onSubmitEditing={onNext} selectTextOnFocus style={s.wInput} />
        : <Text style={s.wFixed}>{value === '' || value == null ? '-' : value}</Text>}
      <Text style={s.wUnit}>{unit}</Text>
    </View>
  );
}
function CalcRow({ label, sign, value, last }) {
  return (
    <View style={[s.wr, last && { borderBottomWidth: 0 }]}>
      <Text style={s.wSign}>{sign || ''}</Text>
      <View style={{ flex: 1 }}><Text style={s.wLabel}>{label}</Text></View>
      <Text style={s.wCalc}>{value}</Text>
    </View>
  );
}
const leftText = (ended) => {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})/.exec(String(ended || ''));
  if (!m) return '';
  const min = Math.round((new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5])).getTime() - Date.now()) / 60000);
  if (min <= 0) return 'oven time over';
  return min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min left` : `${min} min left`;
};
const PRE_RESULTS = ['PENDING', 'PASS', 'FAIL', 'HOLD'];
const CHIP = { PENDING: [COLORS.warn, COLORS.warnBg], PASS: [COLORS.ok, COLORS.okBg], FAIL: [COLORS.danger, COLORS.dangerBg], HOLD: [COLORS.warn, COLORS.warnBg] };

export default function LabTestModal({ id, onDismiss, onChanged }) {
  const { can } = useAuth();
  const { toast } = useUi();
  const [t, setT] = useState(null);
  const [f, setF] = useState({});
  const [actual, setActual] = useState({});
  const [qcQty, setQcQty] = useState('');
  const [qcNote, setQcNote] = useState('');
  const [special, setSpecial] = useState({});
  const [tab, setTab] = useState('cook');   // Pre Sensory: 'cook' | 'moist' (done at the same time, saved together)
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [excel, setExcel] = useState(false);   // Upload Excel, opened from the raw material test
  const sampleRef = useRef(null);
  const finalRef = useRef(null);

  const fill = (x) => {
    setT(x);
    setF({ sample_weight_g: x.sample_weight_g == null ? '' : String(x.sample_weight_g), tare_weight_g: x.tare_weight_g == null ? '' : String(x.tare_weight_g), final_weight_g: x.final_weight_g == null ? '' : String(x.final_weight_g), total_weight_g: x.total_weight_g == null ? '' : String(x.total_weight_g), temperature_c: x.temperature_c == null ? '' : String(x.temperature_c),
      started_at: x.started_at ? x.started_at.slice(0, 16) : nowStr(),
      ended_at: x.ended_at ? x.ended_at.slice(0, 16) : (AUTO_END.includes(x.stage) ? endOf(x.started_at ? x.started_at.slice(0, 16) : nowStr()) : ''),
      observations: x.observations || '', result: x.result });
    setActual(Object.fromEntries(x.results.map((r) => [r.id, r.actual_value == null ? '' : String(r.actual_value)])));
    setQcQty(x.output_weight == null ? '' : String(x.output_weight)); setQcNote('');
    const saved = typeof x.inputs_json === 'string' ? JSON.parse(x.inputs_json) : x.inputs_json;
    setSpecial(specialInputs(x.stage === 'RAW_MATERIAL' ? specialTypes(x.material_name) : [], saved && saved.special));
  };
  const load = useCallback(async () => {
    try { fill((await api.get(`/lab-tests/${id}`)).data.data); setErr(''); } catch (e) { setErr(errMsg(e)); }
  }, [id]);
  useEffect(() => { if (id) { setT(null); setErr(''); setTab('cook'); load(); } }, [id, load]);
  if (!id) return null;

  const set = (k) => (v) => setF((p) => ({ ...p, [k]: v }));
  const autoEnd = !!t && AUTO_END.includes(t.stage);
  // pre-batch: as soon as tare + sample + after-oven weight are in, pick PASS / FAIL from the moisture (the person can still change it)
const autoResult = (p) => p;
  const setW = (k) => (v) => setF((p) => autoResult({ ...p, [k]: v }));
  const setStart = (date, time) => setF((p) => { const st = `${date || ''} ${time || ''}`.trim() === '' ? '' : `${date || ''} ${time || ''}`; return { ...p, started_at: st, ended_at: endOf(st) }; });
  // a pre-batch test that passed but is not yet approved can still be corrected (tare / final weight typed late)
  // a PASS raw material test (approval workflow) or pre-batch test can be corrected until the Quality Engineer decides it
  const editable = t && t.is_current && (['PENDING', 'HOLD'].includes(t.result)
    || (t.stage === 'PRE_BATCH' && t.result === 'PASS' && !t.approved_at)
    || (t.stage === 'RAW_MATERIAL' && t.submit_state != null && t.result === 'PASS' && !t.approved_at))
    && (can('lab_test', 'create') || LAB_MODULES.some((m) => can(m, 'create')));   // the API checks the test's own right
  const run = async (fn, msg) => {
    setBusy(true); setErr('');
    try { const r = await fn(); onChanged && onChanged(); if (msg) toast(msg); return r; } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  const closeIf = (ok) => { if (ok && onDismiss) onDismiss(); };   // saved / decided -> close the popup
  const save = () => run(async () => {
    const body = { ...f, ...(Object.keys(special).length ? { special } : {}), results: t.results.map((r) => ({ id: r.id, actual_value: actual[r.id] === '' ? null : actual[r.id] })) };
    ['sample_weight_g', 'tare_weight_g', 'total_weight_g', 'final_weight_g', 'temperature_c', 'ended_at'].forEach((k) => { if (body[k] === '') body[k] = null; });
    fill((await api.put(`/lab-tests/${id}/results`, body)).data.data);
    return true;
  }, 'Lab result saved').then(closeIf);
  const retest = () => run(async () => { fill((await api.post(`/lab-tests/${id}/retest`, {})).data.data); }, 'Retest created (previous attempt kept in history)');

  const isPre = !!t && t.stage === 'PRE_BATCH';
    const selectMode = !!t && t.stage === 'RAW_MATERIAL' && t.test_mode === 'SELECT';
  const approve = () => run(async () => {
    fill((await api.post(`/lab-tests/${id}/qc-approve`, { approved_qty: qcQty, remarks: qcNote || undefined })).data.data);
    return true;
  }, isPre ? 'Lab approved' : 'QC approved').then(closeIf);
  const reject = () => run(async () => {
    fill((await api.post(`/lab-tests/${id}/qc-reject`, { remarks: qcNote })).data.data);
    return true;
  }, isPre ? 'Lab rejected - retest or change the stock lot' : 'QC rejected').then(closeIf);

  // pre-batch moisture check: total = tare (empty dish) + sample, filled in as soon as both are typed
  const tareN = parseFloat(f.tare_weight_g);
  const sampleN = parseFloat(f.sample_weight_g);
  // Pre Sensory: the sample is the big cooking sample, so dish + moisture sample is weighed and typed separately
  const isPreTest = !!t && t.stage === 'PRE_BATCH';
  const typedTotal = parseFloat(f.total_weight_g);
  const totalG = isPreTest ? (Number.isFinite(typedTotal) ? typedTotal : null)
    : (Number.isFinite(tareN) && Number.isFinite(sampleN) ? Math.round((tareN + sampleN) * 1000) / 1000 : null);
  const moistureSampleN = isPreTest ? (totalG != null && Number.isFinite(tareN) ? totalG - tareN : NaN) : sampleN;
  // after the oven: moisture % = (total - final) / sample x 100
  const finalN = parseFloat(f.final_weight_g);
  const finalTooBig = totalG != null && Number.isFinite(finalN) && finalN > totalG;
  const finalTooSmall = Number.isFinite(tareN) && Number.isFinite(finalN) && finalN < tareN;
  const moistureP = totalG != null && Number.isFinite(finalN) && !finalTooBig && !finalTooSmall && moistureSampleN > 0 ? Math.round(((totalG - finalN) / moistureSampleN) * 10000) / 100 : null;
  const isMoistureRow = (r) => isPre && /moisture/i.test(r.name);

  const waitingQc = t && ['FINISHED_PRODUCT', 'PRE_BATCH'].includes(t.stage) && t.is_current && t.result === 'PASS' && !t.approved_at;
  const canRetest = t && t.is_current && (can('lab_test', 'edit') || LAB_MODULES.some((m) => can(m, 'edit'))) && (['FAIL', 'HOLD', 'RETEST_REQUIRED'].includes(t.result) || (t.approved_at && Number(t.qc_approved_qty) === 0));

  return (
    <ModalShell visible={!!id} onDismiss={onDismiss} busy={busy} icon="flask-outline" maxWidth={selectMode ? VIEW.xl : 820}
      title={t ? `${t.test_no} · attempt ${t.attempt_no}` : 'Lab test'}
      subtitle={t ? testSub(t) : ''}
            footer={editable && !selectMode ? <ModalFooter onCancel={onDismiss} onSave={save} saving={busy} label="Save result" /> : null}>
      <View>
        {!t && !err && <Text style={s.sub}>Loading...</Text>}
        {t && (
          <>
            {(selectMode ? !!(t.tested_by_name || t.approved_by_name || t.qc_remarks) : (!isPre || !!qcLabel(t) || !!t.qc_remarks)) && <View style={s.box}>
              {t.stage === 'FINISHED_PRODUCT' && <Text style={s.line}>Recipe: {t.recipe_name || '-'}  ·  Output: {fmt(t.output_weight)} kg</Text>}
              {!!t.input_materials && <Text style={s.line}>Input: {t.input_materials.map((m) => `${m.name} ${fmt(m.weight)} kg`).join(', ')}</Text>}
              {!isPre && <Text style={s.line}>Tested by: {t.tested_by_name || '-'}  ·  QC by: {t.approved_by_name || '-'}</Text>}
              {!!qcLabel(t) && <Text style={[s.line, { fontWeight: '800' }]}>{qcLabel(t)}</Text>}
              {!!t.qc_remarks && <Text style={s.line}>Remarks: {t.qc_remarks}</Text>}
            </View>}
            <StockSample key={t.id} t={t} onDone={async () => { await load(); if (onChanged) onChanged(); }} />
            {selectMode && <PurchaseTests t={t} editable={!!editable}
              onTemplate={Platform.OS === 'web' ? () => downloadLabTemplate(t.po_id).catch((e) => setErr(errMsg(e))) : null} onUpload={() => setExcel(true)} onUpdated={(x) => { fill(x); onChanged && onChanged(); }} />}
            {selectMode && <LabExcelPreview visible={excel} onDismiss={() => setExcel(false)} onDone={() => { load(); if (onChanged) onChanged(); }} />}
            {/* Submit for Approval (Lab Technician) / Approve - Reject (Quality Engineer) of this test, right here */}
            {(t.stage === 'RAW_MATERIAL' || t.stage === 'PRE_BATCH') && t.is_current && (t.stage !== 'RAW_MATERIAL' || t.submit_state != null) && (
              <ApprovalPanel testId={t.id} version={`${t.result}|${t.submit_state}|${t.approved_at}|${t.updated_at || ''}|${(t.components || []).map((c) => c.result).join(',')}`}
                onChanged={async () => { fill((await api.get(`/lab-tests/${t.id}`)).data.data); if (onChanged) onChanged(); }} />
            )}
            {!selectMode && (<>
          {isPre ? (
  <>
    <SegTabs value={tab} onChange={setTab} tabs={[
      { key: 'cook', label: 'Cooking process', icon: 'pot-steam-outline', dot: (f.observations || '').trim() ? 'ok' : 'grey' },
      { key: 'moist', label: 'Moisture check', icon: 'water-percent', dot: (moistureP != null || t.moisture_pct != null) ? 'ok' : 'grey' },
    ]} />
    {tab === 'cook' ? (
    <View style={s.sheet}>
      <CalcRow
        label="Sample taken from the lot"
        value={f.sample_weight_g ? `${f.sample_weight_g} g` : 'Not taken yet'}
        last
      />
    </View>
    ) : (
    <>
    <View style={s.sheet}>
      <WeighRow label="Empty dish" value={f.tare_weight_g} onChange={set('tare_weight_g')} editable={!!editable} />
      <WeighRow label="Dish + sample" hint="Before oven" value={f.total_weight_g} onChange={set('total_weight_g')} editable={!!editable} />
      <WeighRow label="Dish + sample" hint="After oven" value={f.final_weight_g} onChange={set('final_weight_g')} editable={!!editable} />
      <CalcRow label="Moisture" value={moistureP != null ? `${moistureP} %` : (t.moisture_pct != null ? `${t.moisture_pct} %` : '-')} last />
    </View>
    {finalTooBig && <Text style={s.warnT}>After-oven weight is more than before oven</Text>}
    {finalTooSmall && <Text style={s.warnT}>After-oven weight is less than the empty dish</Text>}
    </>
    )}
  </>
) : (
              <>
                <FormRow>
                  <FormField label="Sample weight (g)" numeric value={f.sample_weight_g} onChangeText={set('sample_weight_g')} editable={!!editable} />
                  <FormField label="Temperature (°C)" numeric value={f.temperature_c} onChangeText={set('temperature_c')} editable={!!editable} />
                </FormRow>
                {autoEnd && editable ? (
                  <>
                    <FormRow>
                      <DateField floating label="Test start date" value={(f.started_at || '').slice(0, 10)} onChangeText={(d) => setStart(d, (f.started_at || '').slice(11, 16))} />
                      <TimeField label="Start time" value={(f.started_at || '').slice(11, 16)} onChangeText={(tm) => setStart((f.started_at || '').slice(0, 10), tm)} />
                    </FormRow>
                    <FormField label={`Test end (automatic: start + ${TEST_HOURS} hours)`} value={f.ended_at || ''} editable={false} />
                  </>
                ) : (
                  <FormRow>
                    <FormField label="Test start (YYYY-MM-DD HH:mm)" value={f.started_at} onChangeText={set('started_at')} editable={!!editable && !autoEnd} />
                    <FormField label={autoEnd ? `Test end (start + ${TEST_HOURS} hours)` : 'Test end (YYYY-MM-DD HH:mm)'} value={f.ended_at} onChangeText={set('ended_at')} editable={!!editable && !autoEnd} />
                  </FormRow>
                )}
                {t.duration_min != null && <Text style={s.sub}>Duration: {fmt(t.duration_min)} min</Text>}
              </>
            )}

            {(!isPre || t.results.length > 0) && <Text style={s.sec}>PARAMETERS</Text>}
            {!t.results.length && !isPre && <Text style={s.sub}>No parameters configured for this {isPre ? 'raw material' : 'product'}. Add them in the lab configuration.</Text>}
            {t.results.map((r) => (
              <View key={r.id} style={s.pRow}>
                <View style={{ flex: 1 }}>
                  <Text style={s.pName}>{r.name}{r.unit ? ` (${r.unit})` : ''}</Text>
                  <Text style={s.sub}>Target {r.target_value ?? '-'} · Min {r.min_value ?? '-'} · Max {r.max_value ?? '-'}</Text>
                </View>
                <View style={{ width: 120 }}>
                  <FormField label="Actual" numeric value={isMoistureRow(r) && moistureP != null ? String(moistureP) : (actual[r.id] ?? '')} onChangeText={(v) => setActual((p) => ({ ...p, [r.id]: v }))} editable={!!editable && !isMoistureRow(r)} />
                </View>
                {r.is_ok != null && <Badge tone={Number(r.is_ok) ? 'ok' : 'danger'} text={Number(r.is_ok) ? 'OK' : 'OUT'} />}
              </View>
            ))}

            {t.stage === 'RAW_MATERIAL' && <SpecialTests types={specialTypes(t.material_name)} value={special} onChange={setSpecial} editable={!!editable} />}

            {(!isPre || tab === 'cook') && <FormField label={isPre ? 'Cooking / sensory observations' : 'Observations'} multiline value={f.observations} onChangeText={set('observations')} maxLength={500} editable={!!editable} />}
            {isPre && <Text style={s.stepH}>Result</Text>}
            {isPre && editable && <Text style={s.sub}>PASS needs the sample taken and the moisture weights entered. After PASS the lab approver approves it.</Text>}
          {editable && isPre ? (
  <View style={s.chips}>
    {PRE_RESULTS.map((r) => {
      const on = f.result === r;
      const [fg, bg] = CHIP[r];

      return (
        <Pressable
          key={r}
          onPress={() => set('result')(r)}
          style={[
            s.chip,
            on && { backgroundColor: bg, borderColor: fg },
          ]}
        >
          <Text style={[s.chipT, on && { color: fg }]}>
            {r}
          </Text>
        </Pressable>
      );
    })}
  </View>
) : editable ? (
  <SelectField
    label="Result"
    value={f.result}
    options={RESULT_OPTS}
    onChange={set('result')}
  />
) : (
  <View style={{ marginBottom: 8 }}>
    <Badge tone={RESULT_TONE[t.result]} text={label(t.result)} />
  </View>
)}
</>)}

            {waitingQc && isPre && <Text style={[s.sub, { marginTop: 10 }]}>Waiting for approval. An authorised approver decides it in Lab Approvals (not the person who entered it).</Text>}
            {waitingQc && !isPre && can('qc', 'approve') && (
              <View style={s.box}>
                <Text style={s.sec}>{isPre ? 'LAB APPROVAL' : 'QC DECISION'}</Text>
                {!isPre && <FormField label={`Approved quantity (kg, max ${fmt(t.output_weight)})`} numeric value={qcQty} onChangeText={setQcQty} />}
                <FormField label={isPre ? 'Remarks (required to reject)' : 'QC remarks (required to reject)'} value={qcNote} onChangeText={setQcNote} maxLength={255} />
                <View style={{ flexDirection: 'row' }}>
                  <Button mode="contained" buttonColor={COLORS.green} loading={busy} disabled={busy} onPress={approve} style={{ flex: 1, marginRight: 8 }}>Approve</Button>
                  <Button mode="outlined" textColor={COLORS.danger} disabled={busy || !qcNote.trim()} onPress={reject} style={{ flex: 1 }}>Reject</Button>
                </View>
              </View>
            )}
            {canRetest && <Button mode="outlined" icon="refresh" loading={busy} disabled={busy} onPress={retest} style={{ marginTop: 10 }}>Retest (new attempt)</Button>}

            {t.history.length > 1 && (
              <View style={{ marginTop: 14 }}>
                <Text style={s.sec}>ATTEMPT HISTORY</Text>
                {t.history.map((h) => (
                  <Text key={h.id} style={s.line}>
                    #{h.attempt_no} {h.test_no} · {label(h.result)}{h.qc_approved_qty != null && !isPre ? ` · QC ${fmt(h.qc_approved_qty)} kg` : ''}{h.is_current ? ' (current)' : ''}
                  </Text>
                ))}
              </View>
            )}
          </>
        )}
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}

const s = StyleSheet.create({
  sub: { fontSize: 12.5, fontWeight: '500', color: COLORS.grey },
  line: { fontSize: 13, fontWeight: '500', color: COLORS.textSoft, marginTop: 3 },
  sec: { fontSize: 11.5, fontWeight: '700', letterSpacing: 0.8, color: COLORS.grey, marginTop: 10, marginBottom: 8 },
  box: { backgroundColor: COLORS.surface2, borderRadius: 12, borderWidth: 1, borderColor: COLORS.border, padding: 12, marginBottom: 10 },
  pRow: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: COLORS.line, paddingVertical: 6 },
  sheet: { backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: COLORS.border, paddingHorizontal: 14, marginBottom: 10 },
  wr: { flexDirection: 'row', alignItems: 'center', minHeight: 54, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  wSign: { width: 18, fontSize: 16, fontWeight: '800', color: COLORS.grey },
  wLabel: { fontSize: 14.5, fontWeight: '700', color: COLORS.text },
  wHint: { fontSize: 11.5, fontWeight: '500', color: COLORS.grey, marginTop: 1 },
  stepH: { fontSize: 13, fontWeight: '800', color: COLORS.textSoft, marginTop: 6, marginBottom: 8 },
  wInput: { width: 130, height: 40, borderWidth: 1, borderColor: COLORS.border, borderRadius: 8, backgroundColor: COLORS.surface2, paddingHorizontal: 10, fontSize: 16, fontWeight: '800', color: COLORS.text },
  wFixed: { fontSize: 16, fontWeight: '800', color: COLORS.text },
  wCalc: { fontSize: 16, fontWeight: '800', color: COLORS.text },
  wUnit: { width: 28, marginLeft: 6, fontSize: 13, fontWeight: '700', color: COLORS.grey },
  moist: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.surface2, borderRadius: 14, borderWidth: 1, borderColor: COLORS.border, paddingHorizontal: 16, paddingVertical: 14, marginBottom: 10 },
  moistL: { fontSize: 13, fontWeight: '800', color: COLORS.textSoft },
  moistF: { fontSize: 11.5, fontWeight: '500', color: COLORS.grey, marginTop: 2 },
  moistV: { fontSize: 28, fontWeight: '800', color: COLORS.ok },
  chips: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 8 },
  chip: { paddingHorizontal: 16, paddingVertical: 9, borderRadius: 20, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#fff', marginRight: 8, marginBottom: 6 },
  chipT: { fontSize: 13, fontWeight: '800', color: COLORS.grey },
  tabs: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: COLORS.border, marginBottom: 10 },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 11, borderBottomWidth: 3, borderBottomColor: 'transparent' },
  tabOn: { borderBottomColor: COLORS.primary },
  tabT: { fontSize: 14, fontWeight: '800', color: COLORS.grey },
  warnT: { fontSize: 12.5, fontWeight: '700', color: COLORS.danger, marginBottom: 8 },
  pName: { fontSize: 14, fontWeight: '700', color: COLORS.text },
});