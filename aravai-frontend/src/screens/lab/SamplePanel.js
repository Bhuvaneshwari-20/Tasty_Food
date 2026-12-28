// src/screens/lab/SamplePanel.js : sample list for the 3 stages + test entry popup
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, StyleSheet, TextInput, Pressable } from 'react-native';
import { Text, Button } from 'react-native-paper';
import api, { errMsg } from '../../api';
import { useAuth, LAB_MODULES } from '../../AuthContext';
import { moistureCalc, moistureFields, STATUS_TONE, STATUS_TEXT } from '../../components/lab/labStatus';
import FilterChips from '../../components/FilterChips';
import Badge from '../../components/Badge';
import ModalShell from '../../components/ModalShell';
import FormField from '../../components/FormField';
import FormRow from '../../components/FormRow';
import SelectField from '../../components/SelectField';
import DateField from '../../components/DateField';
import TimeField from '../../components/TimeField';
import { ErrorBox } from '../../components/FormBits';
import DataTable, { CellMain } from '../../components/ui/DataTable';
import useLayout from '../../hooks/useLayout';
import { COLORS } from '../../theme';
import SieveTimer from './SieveTimer';
import SieveSheet from './SieveSheet';
import ApprovalPanel from '../../components/lab/ApprovalPanel';
import LabTestModal from '../../components/LabTestModal';
import ProcessExcelButtons from '../../components/lab/ProcessExcelButtons';

const EXCEL = { POST_BATCH: 'MOISTURE', POST_BLEND: 'POST_SENSORY' };   // Excel file of this page

const STAGES = [{ value: 'PURCHASE', label: 'Purchase' }, { value: 'POST_BATCH', label: 'After batching' }, { value: 'POST_BLEND', label: 'After blending' }];
const RESULTS = ['PASS', 'FAIL', 'HOLD'];
const CHIP = { PASS: [COLORS.ok, COLORS.okBg], FAIL: [COLORS.danger, COLORS.dangerBg], HOLD: [COLORS.warn, COLORS.warnBg] };
const NAMES = {
  COOKING: 'Cooking',
  MOISTURE: 'Moisture',
  SIEVE: 'Sieve',
  BULK_DENSITY: 'Bulk Density',
  COLOUR: 'ASTA colour',
  HEAT: 'Heat',
  CURCUMIN: 'Curcumin',
  PIPERINE: 'Piperine'
};

const FIELDS = {
    COOKING: [['sample_g', 'Powder cooked (g)']],
  SIEVE: [['sample_g', 'Powder taken for sieve (g)']],
  COLOUR: [['absorbance', 'Observation (absorbance)']],   // 16.4 and 0.3 g are fixed, only the observation changes
  HEAT: [['b248', 'B (248 nm)'], ['d248', 'D (248 nm)'], ['b296', 'B (296 nm)'], ['d296', 'D (296 nm)']],
  CURCUMIN: [['absorbance', 'Absorbance 420 nm'], ['dilution', 'Dilution factor'], ['sample_g', 'Sample (g)'], ['e1', 'E1% of curcumin']],
  PIPERINE: [['absorbance', 'Absorbance 342.5 nm'], ['dilution', 'Dilution factor'], ['sample_g', 'Sample (g)']],
};
const DEFAULTS = { COOKING: { sample_g: '25' }, SIEVE: { sample_g: '500' }, MOISTURE: { temperature_c: '135' }, COLOUR: { sample_g: '0.3' }, CURCUMIN: { sample_g: '0.3', dilution: '250', e1: '1658' }, PIPERINE: { dilution: '25000' } };
const SHOW = [['sample_g', 'Sample weight (g)'], ['moisture_pct', 'Moisture %'], ['average', 'Average'], ['total_g', 'Total retained (g)'], ['asta_colour', 'ASTA colour'], ['heat_value', 'Heat value'], ['curcumin_pct', 'Curcumin %'], ['e1_avg', 'Standard E1% average'], ['piperine_pct', 'Piperine %']];
const asObj = (x) => (typeof x === 'string' ? JSON.parse(x) : x || {});
const p2 = (n) => String(n).padStart(2, '0');
const stamp = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`; };
const XL = { minHeight: 64, fontSize: 20 };          // XL input look for every field in this popup
const r3 = (n) => Math.round(n * 1000) / 1000;
const TEST_HOURS = 2;                               // moisture oven time, end = start + 2 hours
const endOf = (st) => {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(String(st || '').trim());
  if (!m) return '';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  d.setHours(d.getHours() + TEST_HOURS);
  return stamp(d.getTime());
};
const leftText = (ended) => {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})/.exec(String(ended || ''));
  if (!m) return '';
  const min = Math.round((new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5])).getTime() - Date.now()) / 60000);
  if (min <= 0) return 'oven time over';
  return min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min left` : `${min} min left`;
};
const pairs = (a) => a.reduce((o, x, i) => (i % 2 ? (o[o.length - 1].push(x), o) : (o.push([x]), o)), []);
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v != null));


// one line of the weighing sheet (same look as the pre-batch moisture sheet, XL size)
function WeighRow({ label, hint, sign, value, onChange, editable, unit = 'g', last, inputRef, onNext, autoFocus }) {
  return (
    <View style={[st.wr, last && { borderBottomWidth: 0 }]}>
      <Text style={st.wSign}>{sign || ''}</Text>
      <View style={{ flex: 1 }}>
        <Text style={st.wLabel}>{label}</Text>
        {!!hint && <Text style={st.wHint}>{hint}</Text>}
      </View>
      {editable
        ? <TextInput ref={inputRef} autoFocus={autoFocus} value={value} onChangeText={(v) => onChange(v.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad" placeholder="0.000" placeholderTextColor="#B8A99C" textAlign="right" returnKeyType={onNext ? 'next' : 'done'} blurOnSubmit={!onNext} onSubmitEditing={onNext} selectTextOnFocus style={st.wInput} />
        : <Text style={st.wFixed}>{value === '' || value == null ? '-' : value}</Text>}
      <Text style={st.wUnit}>{unit}</Text>
    </View>
  );
}
function CalcRow({ label, sign, value, last }) {
  return (
    <View style={[st.wr, last && { borderBottomWidth: 0 }]}>
      <Text style={st.wSign}>{sign || ''}</Text>
      <View style={{ flex: 1 }}><Text style={st.wLabel}>{label}</Text></View>
      <Text style={st.wCalc}>{value}</Text>
    </View>
  );
}
// final (QC) approval of the blended batch: state of one sample row
const isApproved = (s) => ['APPROVED', 'PARTIAL'].includes(s.fp_qc_status);
const finalState = (s) => {
  if (isApproved(s)) return { text: `Approved ${Number(s.fp_qc_approved_kg)} kg, in Packing`, color: COLORS.ok };
  if (s.fp_qc_status === 'REJECTED') return { text: 'Rejected', color: COLORS.danger, open: !!s.fp_test_id };
  if (!s.fp_test_id) return { text: '-', color: COLORS.grey };
  if (s.tests_done !== s.tests_total) return { text: 'Finish the tests first', color: COLORS.grey };
  return { text: 'Ready for final approval', color: COLORS.warn, open: true };
};

// shown in the test popup: what goes to Packing, and the final approval button
function FinalCard({ sample, onFinal }) {
  const state = finalState(sample);
  if (!sample.fp_test_id) return null;
  return (
    <View style={st.final}>
      <Text style={st.moistL}>Final approval</Text>
      {!isApproved(sample) && sample.fp_output_kg != null && (
        <Text style={st.moistF}>{`${Number(sample.fp_output_kg)} kg goes to Packing. The unused ${sample.back_to_blending_g} g of this sample is already included.`}</Text>
      )}
      <Text style={{ fontSize: 16, fontWeight: '800', color: state.color, marginTop: 6 }}>{state.text}</Text>
      {state.open && <Button mode="contained" icon="check-decagram" buttonColor={COLORS.green} onPress={() => onFinal(sample.fp_test_id)} style={st.bigBtn} contentStyle={st.bigBtnC} labelStyle={st.bigBtnL}>Final approval</Button>}
    </View>
  );
}
// XL tab chips (the shared FilterChips is only 34 px high)
function TabChips({ options, value, onChange }) {
  return (
    <View style={st.tabs}>
      {options.map((o) => {
        const on = value === o.value;
        return (
          <Pressable key={o.value} onPress={() => onChange(o.value)} style={[st.tab, on && st.tabOn]}>
            <Text style={[st.tabT, on && { color: '#fff' }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function TestModal({ sample, onClose, onChanged, onFinal }) {
  const { can } = useAuth();
  const { isWide } = useLayout();
  const product = sample.product_name || '';
  const types = sample.stage !== 'POST_BLEND'
  ? ['MOISTURE']
  : (sample.required_tests || []).filter((k) => NAMES[k]);

const [type, setType] = useState(types[0] || 'MOISTURE');

useEffect(() => {
  if (types.length && !types.includes(type)) {
    setType(types[0]);
  }
}, [sample.id, types.join(','), type]);
  const [tests, setTests] = useState([]);
  const [turn, setTurn] = useState(0);   // +1 after an Excel import: the form shows the imported readings
  const [f, setF] = useState({});
  const [rows, setRows] = useState([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const rawRef = useRef(null);
  const afterRef = useRef(null);
  const test = tests.find((t) => t.test_type === type);
  const locked = !!test && (!!test.approved_at || test.result === 'FAIL');
  const meshTest = ['SIEVE', 'BULK_DENSITY'].includes(type);
const sieveTest = type === 'SIEVE';
  const isMoist = type === 'MOISTURE';
  const isCooking = type === 'COOKING';   // every test (Cooking too) is submitted and then approved by an authorised person in Lab Approvals

  const load = useCallback(async () => {
    try { setTests((await api.get(`/lab-samples/${sample.id}/tests`)).data.data); } catch (e) { setErr(errMsg(e)); }
  }, [sample.id]);
  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    let live = true;
    const saved = asObj(test && test.inputs_json);
    setErr('');
    const base = { ...DEFAULTS[type], ...(isMoist ? { started_at: stamp(Date.now()), ended_at: stamp(Date.now() + 7200000) } : {}),
      ...saved, result: test && test.result !== 'PENDING' ? test.result : null,
      observations: (test && test.observations) || '',
      ...(test && test.started_at ? { started_at: String(test.started_at).replace('T', ' ').slice(0, 16), ended_at: String(test.ended_at).replace('T', ' ').slice(0, 16) } : {}) };
    // moisture: the three standard weights (old saved readings are converted: tare = dish + sample, raw = tare - empty dish)
    if (isMoist || (isCooking && (saved.tare_g != null || saved.tar_g != null))) {
      ['empty_dish_g', 'tar_g', 'moisture_g'].forEach((k) => { delete base[k]; });
      Object.assign(base, moistureFields(saved));
    }
    setF(base);
    const old = type === 'PIPERINE' ? saved.standard : saved.rows;
    setRows(old || (type === 'PIPERINE' ? [2, 3, 4, 5, 6].map((ml) => ({ ml: String(ml), absorbance: '' })) : []));
    if (meshTest && !old) {
      api.get('/lab-samples/sieve-defaults', { params: { product_id: sample.product_id } })
        .then((r) => { if (live) setRows(r.data.data.rows); }).catch((e) => { if (live) setErr(errMsg(e)); });
    }
    return () => { live = false; };
  }, [type, test && test.id, test && test.result, turn]); // eslint-disable-line

  const set = (k) => (v) => setF((p) => ({ ...p, [k]: v }));
  // moisture: exactly three typed weights (Tare = dish + raw material, Raw material, After drying tare = dish + dried material)
  const setW = (k) => (v) => setF((p) => ({ ...p, [k]: v }));
  const setStart = (date, time) => setF((p) => { const s = `${date || ''} ${time || ''}`.trim() === '' ? '' : `${date || ''} ${time || ''}`; return { ...p, started_at: s, ended_at: endOf(s) }; });
  const patch = useCallback((x) => setF((p) => ({ ...p, ...x })), []);
  const setRow = (i, k) => (v) => setRows((p) => p.map((r, n) => (n === i ? { ...r, [k]: v } : r)));
  // one save at a time; on error nothing is cleared and the server's message is shown
  const run = async (fn) => {
    if (busy) return;
    setBusy(true); setErr('');
    try { await fn(); await load(); onChanged && onChanged(); } catch (e) { setErr(errMsg(e)); }
    setBusy(false);
  };
  const save = (submit) => run(() => {
    const body = clean(f);
    if (isMoist || isCooking) ['empty_dish_g', 'tar_g', 'moisture_g'].forEach((k) => { delete body[k]; });
    if (submit) body.submit = true;
    if (type === 'PIPERINE') body.standard = rows.filter((r) => r.absorbance);
    if (meshTest) body.rows = rows;
    const url = isMoist ? `/lab-samples/${sample.id}/moisture` : `/lab-samples/${sample.id}/tests/${type}`;
    return api.post(url, body);
  });
  const submitOnly = () => run(() => api.post(`/lab-approvals/${test.id}/submit`));
  const retest = () => run(() => api.post(`/lab-tests/${test.id}/retest`, {}));

  // moisture sheet maths (same as the server): loss = tare - after drying tare, moisture % = loss / raw material x 100
  const mc = moistureCalc(f);
  const moistureP = mc.result ? mc.result.moisture_pct : null;

  const results = asObj(test && test.results_json);
  // ASTA colour = (absorbance x 16.4) / 0.3 g, cut to 2 decimals like the notebook (1.986 -> 108.56)
  const ASTA_F = 16.4;
  const astaW = Number(f.sample_g) > 0 ? Number(f.sample_g) : 0.3;
  const astaAbs = parseFloat(f.absorbance);
  const astaV = Number.isFinite(astaAbs) ? Math.floor(((astaAbs * ASTA_F) / astaW) * 100 + 1e-9) / 100 : null;
  const mt = tests.find((t) => t.test_type === 'MOISTURE');   // moisture of this same sample, shown in the sieve sheet header
  const moistSaved = mt ? asObj(mt.results_json).moisture_pct ?? null : null;
  const field = (k, label) => <FormField key={k} label={label} numeric value={String(f[k] ?? '')} onChangeText={set(k)} editable={!locked} style={XL} />;
  const editable = !locked;
  const canEnter = can('lab_test', 'create') || LAB_MODULES.some((m) => can(m, 'create'));   // the API checks this test's own right
  const showSave = !locked && canEnter;
  const status = !test ? 'PENDING' : test.approved_at ? (Number(test.qc_approved_qty) > 0 ? 'APPROVED' : 'REJECTED')
    : (test.submit_state === 'SUBMITTED' || (test.submit_state == null && test.result === 'PASS')) ? 'WAITING_APPROVAL' : 'PENDING';
  const canSubmitOnly = !!test && status === 'PENDING' && test.result === 'PASS' && canEnter;

  return (
    <ModalShell visible onDismiss={onClose} busy={busy} icon="flask-outline" maxWidth={1040}
      title={`${sample.sample_no} ${NAMES[type]}`} subtitle={[sample.material_name || product, sample.batch_no].filter(Boolean).join(', ')}>
      <View>
        {!!EXCEL[sample.stage] && <ProcessExcelButtons process={EXCEL[sample.stage]} refId={sample.id} style={{ marginBottom: 12 }}
          onDone={async () => { await load(); setTurn((n) => n + 1); if (onChanged) onChanged(); }} />}
        {sample.stage === 'POST_BLEND' && (
          <Text style={{ fontSize: 16, fontWeight: '700', color: COLORS.textSoft, marginBottom: 10 }}>
            {`Sample ${sample.sample_qty_g} g  ·  used ${sample.used_g ?? 0} g  ·  back to blending ${sample.back_to_blending_g ?? sample.sample_qty_g} g`}
          </Text>
        )}
        {types.length > 1 && <TabChips options={types.map((k) => ({ value: k, label: NAMES[k] }))} value={type} onChange={setType} />}
        {!!test && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 8 }}>
            <Badge tone={STATUS_TONE[status]} text={STATUS_TEXT[status]} />
            {test.result !== 'PENDING' && <Badge tone={test.result === 'PASS' ? 'ok' : test.result === 'FAIL' ? 'danger' : 'warn'} text={`Result: ${test.result}`} style={{ marginLeft: 8 }} />}
            {!!test.qc_remarks && status === 'REJECTED' && <Text style={{ color: COLORS.danger, fontWeight: '700', marginLeft: 8 }}>{test.qc_remarks}</Text>}
          </View>
        )}

        {isMoist ? (
          <>
            <Text style={st.stepH}>1 · Weigh the sample (before drying)</Text>
            <View style={st.sheet}>
              <WeighRow label="Tare Weight" hint="empty dish + raw material" value={f.tare_g ?? ''} onChange={setW('tare_g')} editable={editable} autoFocus={editable && !f.tare_g} onNext={() => rawRef.current && rawRef.current.focus()} />
              <WeighRow label="Raw Material Weight" hint="the sample alone" value={f.raw_g ?? ''} onChange={setW('raw_g')} editable={editable} inputRef={rawRef} onNext={() => afterRef.current && afterRef.current.focus()} last />
            </View>

            <Text style={st.stepH}>2 · After 2 hours in the oven</Text>
            <View style={st.sheet}>
              {editable ? (
                <View style={{ paddingTop: 14 }}>
                  <FormRow>
                    <DateField floating label="Start date" value={(f.started_at || '').slice(0, 10)} onChangeText={(d) => setStart(d, (f.started_at || '').slice(11, 16))} />
                    <TimeField label="Start time" value={(f.started_at || '').slice(11, 16)} onChangeText={(tm) => setStart((f.started_at || '').slice(0, 10), tm)} />
                  </FormRow>
                </View>
              ) : <CalcRow label="Start" value={f.started_at || '-'} />}
              <CalcRow label={editable ? 'Ready at' : 'End'} value={editable ? `${(f.ended_at || '').slice(11, 16) || '-'}${leftText(f.ended_at) ? `  ·  ${leftText(f.ended_at)}` : ''}` : (f.ended_at || '-')} />
              <WeighRow label="After Drying Tare Weight" hint="empty dish + dried material" value={f.dried_g ?? ''} onChange={setW('dried_g')} editable={editable} inputRef={afterRef} />
              <WeighRow label="Oven temperature" unit="°C" value={f.temperature_c ?? ''} onChange={set('temperature_c')} editable={editable} last />
            </View>
            <View style={[st.moist, moistureP != null && { backgroundColor: COLORS.okBg, borderColor: COLORS.ok }]}>
              <View style={{ flex: 1 }}>
                <Text style={st.moistL}>Moisture</Text>
                <Text style={st.moistF}>{mc.error || `(Tare − After drying tare) ÷ Raw material × 100${mc.result ? `  ·  loss ${mc.result.moisture_loss_g} g` : ''}`}</Text>
              </View>
              <Text style={[st.moistV, moistureP == null && { color: COLORS.grey }]}>{moistureP == null ? '-' : `${moistureP.toFixed(2)} %`}</Text>
            </View>
            <Text style={st.stepH}>3 · Note and result</Text>
          </>
        ) : (
          <>
            {meshTest && (
              <View style={st.info}>
                {[['Date', stamp(Date.now()).slice(0, 10)], ['Name', product || sample.material_name || '-'], ['Code', sample.batch_no || '-'],
                  ['Moisture %', moistSaved != null ? String(moistSaved) : '-'], ['BD', 'input'], ['Total weight', sample.blended_kg != null ? `${Number(sample.blended_kg)} kg` : '-']].map(([k, v]) => (
                  <View key={k} style={st.infoI}>
                    <Text style={st.infoK}>{k}</Text>
                    {v === 'input' && !locked
                      ? <TextInput value={String(f.bd ?? '')} onChangeText={(x) => set('bd')(x.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad" placeholder="0.00" placeholderTextColor="#C9BBAE" style={st.infoIn} />
                      : <Text style={st.infoV} numberOfLines={1}>{v === 'input' ? (f.bd || '-') : v}</Text>}
                  </View>
                ))}
              </View>
            )}
            {pairs(FIELDS[type] || []).map((pr, i) => (
              <FormRow key={i}>{pr.map(([k, label]) => field(k, label))}</FormRow>
            ))}
            {isCooking && (sample.post_sensory_moisture || f.tare_g) && (() => {
              // Post-Sensory Moisture (recipe option): moisture of the cooked sample, typed with the cooking test
              const pmc = moistureCalc(f);
              const pm = pmc.result ? pmc.result.moisture_pct : null;
              return (
                <View style={{ marginTop: 6 }}>
                  <Text style={st.stepH}>{`Post-Sensory moisture${sample.post_sensory_moisture ? ' (required by the recipe)' : ''}`}</Text>
                  <View style={st.sheet}>
                    <WeighRow label="Tare Weight" hint="empty dish + raw material" value={f.tare_g ?? ''} onChange={set('tare_g')} editable={editable} />
                    <WeighRow label="Raw Material Weight" hint="the sample alone" value={f.raw_g ?? ''} onChange={set('raw_g')} editable={editable} />
                    <WeighRow label="After Drying Tare Weight" hint="empty dish + dried material" value={f.dried_g ?? ''} onChange={set('dried_g')} editable={editable} last />
                  </View>
                  <View style={[st.moist, pm != null && { backgroundColor: COLORS.okBg, borderColor: COLORS.ok }]}>
                    <View style={{ flex: 1 }}><Text style={st.moistL}>Moisture</Text><Text style={st.moistF}>{pmc.error || '(Tare − After drying tare) ÷ Raw material × 100'}</Text></View>
                    <Text style={[st.moistV, pm == null && { color: COLORS.grey }]}>{pm == null ? '-' : `${pm.toFixed(2)} %`}</Text>
                  </View>
                </View>
              );
            })()}
            {type === 'COLOUR' && (
              <View style={[st.moist, astaV != null && { backgroundColor: COLORS.okBg, borderColor: COLORS.ok }]}>
                <View style={{ flex: 1 }}>
                  <Text style={st.moistL}>ASTA colour</Text>
                  <Text style={st.formula}>{`( ${Number.isFinite(astaAbs) ? f.absorbance : 'observation'} × ${ASTA_F} ) ÷ ${astaW}`}</Text>
                </View>
                <Text style={[st.moistV, astaV == null && { color: COLORS.grey }]}>{astaV == null ? '-' : `= ${astaV.toFixed(2)}`}</Text>
              </View>
            )}
            {meshTest && <SieveTimer key={`${type}-${test ? test.id : 0}`} id={`${sample.id}-${type}-${test ? test.id : 0}`} data={f} onChange={patch} locked={locked} />}
            {meshTest && <SieveSheet rows={rows} onRow={setRow} sampleG={f.sample_g} locked={locked} mode={type}
              showBd={type === 'SIEVE'} bdValue={f.bd ?? ''} onBd={(v) => setF((p) => ({ ...p, bd: v }))} />}
            {type === 'PIPERINE' && rows.map((r, i) => (
              <FormRow key={i}>
                <FormField label="Volume (ml)" numeric value={String(r.ml)} onChangeText={setRow(i, 'ml')} editable={!locked} style={XL} />
                <FormField label="Absorbance" numeric value={String(r.absorbance ?? '')} onChangeText={setRow(i, 'absorbance')} editable={!locked} style={XL} />
              </FormRow>
            ))}
            {SHOW.filter(([k]) => results[k] != null && k !== 'sample_g' && !meshTest && type !== 'COLOUR')
              .map(([k, label]) => <Text key={k} style={{ fontSize: 16, fontWeight: '800', color: COLORS.ok, marginBottom: 4 }}>{`${label}: ${results[k]}`}</Text>)}
          </>
        )}

        <Text style={st.resL}>Result</Text>
        <View style={st.chips}>
          {RESULTS.map((r) => {
            const on = f.result === r; const [fg, bg] = CHIP[r];
            return (
              <Pressable key={r} disabled={locked} onPress={() => set('result')(r)} style={[st.chip, on && { backgroundColor: bg, borderColor: fg }, locked && { opacity: 0.6 }]}>
                <Text style={[st.chipT, on && { color: fg }]}>{r}</Text>
              </Pressable>
            );
          })}
        </View>
        <FormField label={isMoist ? 'Note (optional)' : 'Observations'} value={f.observations || ''} onChangeText={set('observations')} editable={!locked} maxLength={500} style={XL} />
        <ErrorBox text={err} />
        {showSave && <Button mode="contained" loading={busy} disabled={busy} onPress={() => save(false)} style={st.bigBtn} contentStyle={st.bigBtnC} labelStyle={st.bigBtnL}>Save result</Button>}
        {showSave && f.result === 'PASS' && <Button mode="contained" buttonColor={COLORS.green} loading={busy} disabled={busy} onPress={() => save(true)} style={st.bigBtn} contentStyle={st.bigBtnC} labelStyle={st.bigBtnL}>Save & Submit for Approval</Button>}
        {!showSave && canSubmitOnly && <Button mode="contained" buttonColor={COLORS.green} loading={busy} disabled={busy} onPress={submitOnly} style={st.bigBtn} contentStyle={st.bigBtnC} labelStyle={st.bigBtnL}>Submit for Approval</Button>}
        {/* Submit / Approve / Reject / history of this test, right here (Quality Engineer decides; never the person who entered it) */}
        {!!test && test.result !== 'PENDING' && <ApprovalPanel testId={test.id} version={`${test.result}|${test.submit_state}|${test.approved_at}`} onChanged={() => { load(); if (onChanged) onChanged(); }} />}
        {!!test && (['FAIL', 'HOLD'].includes(test.result) || (test.approved_at && !Number(test.qc_approved_qty))) && (can('lab_test', 'edit') || LAB_MODULES.some((m) => can(m, 'edit')))
          && <Button icon="refresh" disabled={busy} onPress={retest} contentStyle={st.bigBtnC} labelStyle={{ fontSize: 16, fontWeight: '800' }}>Retest</Button>}
        {sample.stage === 'POST_BLEND' && <FinalCard sample={sample} onFinal={onFinal} />}
      </View>
    </ModalShell>
  );
}

export default function SamplePanel({ fixedStage } = {}) {   // fixedStage = 'POST_BLEND' when opened from the Post Sensory Process menu (no stage chips)
  const { can } = useAuth();
  const { isWide, pad } = useLayout();
  const [stage, setStage] = useState(fixedStage || 'PURCHASE');
  const [items, setItems] = useState(null);
  const [sources, setSources] = useState([]);
  const [source, setSource] = useState(null);
  const [qty, setQty] = useState('11');
  const [open, setOpen] = useState(null);
  const [finalId, setFinalId] = useState(null);   // finished-product test opened for final approval
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [a, b] = await Promise.all([api.get('/lab-samples', { params: { stage, limit: 100 } }), api.get('/lab-samples/sources', { params: { stage } })]);
      setItems(a.data.data.items); setSources(b.data.data); setErr('');
    } catch (e) { setErr(errMsg(e)); setItems([]); }
  }, [stage]);
  useEffect(() => { setItems(null); setSource(null); setQty(stage === 'POST_BLEND' ? '' : '11'); load(); }, [load, stage]);

  const collect = async () => {
    setBusy(true); setErr('');
    const key = { PURCHASE: 'grn_detail_id', POST_BATCH: 'batching_detail_id', POST_BLEND: 'blending_id' }[stage];
    if (!(Number(qty) > 0)) { setErr('Enter the sample quantity in grams'); setBusy(false); return; }
    try { await api.post('/lab-samples', { stage, [key]: source, sample_qty_g: qty }); setSource(null); if (stage === 'POST_BLEND') setQty(''); await load(); } catch (e) { setErr(errMsg(e)); }
    setBusy(false);
  };
  const columns = [
    { key: 'sample_no', title: 'Sample', flex: 1.4, render: (s) => <CellMain title={s.sample_no} sub={[s.material_name || s.product_name, s.batch_no].filter(Boolean).join(', ')} /> },
    { key: 'sample_qty_g', title: 'Collected (g)', flex: 0.8, align: 'right' },
    ...(stage === 'POST_BLEND' ? [
      { key: 'tests_done', title: 'Tests approved', flex: 1,
        render: (s) => <Text style={{ fontWeight: '800', color: s.tests_failed ? COLORS.danger : s.tests_done === s.tests_total ? COLORS.ok : COLORS.textSoft }}>{`${s.tests_done} of ${s.tests_total}${s.tests_failed ? '  (failed)' : ''}`}</Text> },
      { key: 'used_g', title: 'Used (g)', flex: 0.7, align: 'right' },
      { key: 'back_to_blending_g', title: 'Back to blending (g)', flex: 1, align: 'right' },
      { key: 'fp_qc_status', title: 'Final approval', flex: 1.4, render: (s) => { const f = finalState(s); return <Text style={{ fontWeight: '800', color: f.color }}>{f.text}</Text>; } },
    ] : [{ key: 'moisture_result', title: 'Moisture', flex: 0.8, render: (s) => <Text>{s.moisture_result || 'Not tested'}</Text> }]),
  ];

  return (
    <View style={{ flex: 1 }}>
      {!fixedStage && <FilterChips options={STAGES} value={stage} onChange={setStage} />}
      {can('lab_test', 'create') && (
        <View style={[st.card, { marginHorizontal: pad }]}>
          <Text style={st.cardT}>Take a new sample</Text>
          <Text style={st.cardH}>{stage === 'POST_BLEND' ? 'Pick the blended batch, weigh the powder you take out, and type the grams.' : 'Pick the source and type the sample grams.'}</Text>
          <View style={{ flexDirection: isWide ? 'row' : 'column', alignItems: isWide ? 'flex-start' : 'stretch' }}>
            <View style={{ flex: isWide ? 2 : undefined, marginRight: isWide ? 12 : 0 }}>
              <SelectField label="Batch / source" value={source} options={sources.map((s) => ({ value: s.id, label: s.label }))} onChange={setSource} />
            </View>
            <View style={{ flex: isWide ? 1 : undefined, marginRight: isWide ? 12 : 0 }}>
              <FormField label="Sample quantity (g)" numeric value={qty} onChangeText={setQty} />
            </View>
            <Button mode="contained" icon="test-tube" disabled={!source || !(Number(qty) > 0) || busy} loading={busy} onPress={collect}
              style={[st.btn, !isWide && { marginTop: 4 }]} contentStyle={{ height: 48 }}>Collect sample</Button>
          </View>
        </View>
      )}
      {!!err && <View style={{ paddingHorizontal: pad }}><ErrorBox text={err} /></View>}
      <DataTable columns={columns} data={items || []} noun="sample" keyExtractor={(s) => String(s.id)} loading={items === null}
        onRetry={load} onRowPress={setOpen} emptyIcon="flask-outline" emptyTitle="No samples" emptyMessage="Choose a source above and collect a sample."
        card={(s) => ({ icon: 'flask-outline', title: s.sample_no, subtitle: s.material_name || s.product_name, right: stage === 'POST_BLEND' ? finalState(s).text : s.moisture_result || 'Not tested' })} />
      {!!open && <TestModal sample={(items || []).find((x) => x.id === open.id) || open} onChanged={load} onClose={() => { setOpen(null); load(); }}
        onFinal={(id) => { setOpen(null); setFinalId(id); }} />}
      <LabTestModal id={finalId} onDismiss={() => { setFinalId(null); load(); }} onChanged={load} />
    </View>
  );
}
const st = StyleSheet.create({
  card: { marginTop: 14, backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: COLORS.border, padding: 14 },
  cardT: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  cardH: { fontSize: 12.5, fontWeight: '500', color: COLORS.grey, marginTop: 2, marginBottom: 12 },
  btn: { borderRadius: 10, alignSelf: 'flex-start', minWidth: 170 },
  // XL popup styles
  info: { flexDirection: 'row', flexWrap: 'wrap', backgroundColor: COLORS.surface2, borderRadius: 14, borderWidth: 1, borderColor: COLORS.border, paddingHorizontal: 16, paddingVertical: 10, marginBottom: 12 },
  infoI: { minWidth: 120, flex: 1, paddingVertical: 4, paddingRight: 12 },
  infoK: { fontSize: 12, fontWeight: '800', letterSpacing: 0.5, color: COLORS.grey },
  infoV: { fontSize: 17, fontWeight: '800', color: COLORS.text, marginTop: 1 },
  infoIn: { height: 36, marginTop: 2, borderWidth: 1, borderColor: COLORS.border, borderRadius: 8, backgroundColor: '#fff', paddingHorizontal: 8, fontSize: 16, fontWeight: '800', color: COLORS.text },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 10 },
  tab: { height: 46, borderRadius: 23, paddingHorizontal: 22, marginRight: 10, marginBottom: 8, backgroundColor: '#fff', borderWidth: 1, borderColor: COLORS.border, alignItems: 'center', justifyContent: 'center' },
  tabOn: { backgroundColor: COLORS.text, borderColor: COLORS.text },
  tabT: { fontSize: 16, fontWeight: '700', color: COLORS.textSoft },
  stepH: { fontSize: 16, fontWeight: '800', color: COLORS.textSoft, marginTop: 8, marginBottom: 10 },
  sheet: { backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: COLORS.border, paddingHorizontal: 18, marginBottom: 12 },
  wr: { flexDirection: 'row', alignItems: 'center', minHeight: 74, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  wSign: { width: 24, fontSize: 20, fontWeight: '800', color: COLORS.grey },
  wLabel: { fontSize: 18, fontWeight: '700', color: COLORS.text },
  wHint: { fontSize: 13.5, fontWeight: '500', color: COLORS.grey, marginTop: 2 },
  wInput: { width: 200, height: 54, borderWidth: 1, borderColor: COLORS.border, borderRadius: 10, backgroundColor: COLORS.surface2, paddingHorizontal: 14, fontSize: 22, fontWeight: '800', color: COLORS.text },
  wFixed: { fontSize: 22, fontWeight: '800', color: COLORS.text },
  wCalc: { fontSize: 22, fontWeight: '800', color: COLORS.text },
  wUnit: { width: 34, marginLeft: 8, fontSize: 16, fontWeight: '700', color: COLORS.grey },
  warn: { fontSize: 14, fontWeight: '700', color: COLORS.danger, marginBottom: 8 },
  moist: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.surface2, borderRadius: 16, borderWidth: 1, borderColor: COLORS.border, paddingHorizontal: 20, paddingVertical: 18, marginBottom: 12 },
  moistL: { fontSize: 16, fontWeight: '800', color: COLORS.textSoft },
  formula: { fontSize: 22, fontWeight: '800', color: COLORS.text, marginTop: 4 },
  moistF: { fontSize: 13.5, fontWeight: '500', color: COLORS.grey, marginTop: 2 },
  moistV: { fontSize: 38, fontWeight: '800', color: COLORS.ok },
  meshRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 2 },
  meshL: { width: 190, fontSize: 18, fontWeight: '800', color: COLORS.text, marginRight: 12 },
  resL: { fontSize: 14, fontWeight: '800', letterSpacing: 0.6, color: COLORS.grey, marginTop: 6, marginBottom: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 10 },
  chip: { minWidth: 120, height: 52, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 22, borderRadius: 26, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#fff', marginRight: 10, marginBottom: 6 },
  chipT: { fontSize: 17, fontWeight: '800', color: COLORS.grey },
  bigBtn: { borderRadius: 12, marginTop: 6 },
  bigBtnC: { height: 58 },
  bigBtnL: { fontSize: 18, fontWeight: '800' },
  final: { marginTop: 16, backgroundColor: COLORS.surface2, borderRadius: 16, borderWidth: 1, borderColor: COLORS.border, paddingHorizontal: 20, paddingVertical: 16 },
  approve: { marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: COLORS.line },
});