// src/screens/lab/SamplePanel.js : sample list for the 3 stages + test entry (a full page: MoistureTestPage / PostSensoryPage)
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { Text, Button } from 'react-native-paper';
import api, { errMsg } from '../../api';
import { useAuth, LAB_MODULES } from '../../AuthContext';
import { moistureCalc, moistureFields } from '../../components/lab/labStatus';
import FilterChips from '../../components/FilterChips';
import FormField from '../../components/FormField';
import SelectField from '../../components/SelectField';
import { ErrorBox } from '../../components/FormBits';
import DataTable, { CellMain } from '../../components/ui/DataTable';
import useLayout from '../../hooks/useLayout';
import { COLORS } from '../../theme';
import PostSensoryPage from '../../components/lab/PostSensoryPage';
import MoistureTestPage from '../../components/lab/MoistureTestPage';
import SieveTimer from './SieveTimer';
import SieveSheet from './SieveSheet';
import ApprovalPanel from '../../components/lab/ApprovalPanel';
import BatchApproval from '../../components/lab/BatchApproval';
import LabTestModal from '../../components/LabTestModal';
import ProcessExcelButtons from '../../components/lab/ProcessExcelButtons';

const EXCEL = { POST_BATCH: 'MOISTURE', POST_BLEND: 'POST_SENSORY' };   // Excel file of this page

const STAGES = [{ value: 'PURCHASE', label: 'Purchase' }, { value: 'POST_BATCH', label: 'After batching' }, { value: 'POST_BLEND', label: 'After blending' }];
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

const DEFAULTS = { COOKING: { sample_g: '25' }, SIEVE: { sample_g: '500' }, MOISTURE: { temperature_c: '135' }, COLOUR: { sample_g: '0.3' }, CURCUMIN: { sample_g: '0.3', dilution: '250', e1: '1658' }, PIPERINE: { dilution: '25000' } };
const asObj = (x) => (typeof x === 'string' ? JSON.parse(x) : x || {});
const p2 = (n) => String(n).padStart(2, '0');
const stamp = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`; };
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
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v != null));
const statusOf = (t) => (!t ? 'PENDING' : t.approved_at ? (Number(t.qc_approved_qty) > 0 ? 'APPROVED' : 'REJECTED')
  : (t.submit_state === 'SUBMITTED' || (t.submit_state == null && t.result === 'PASS')) ? 'WAITING_APPROVAL' : 'PENDING');
// the main figure of a saved test, for the step list and the approval
const valueOf = (t) => {
  const r = asObj(t && t.results_json);
  const m = r.moisture_pct ?? (r.moisture && r.moisture.moisture_pct);
  if (m != null) return `${m} %`;
  if (r.average != null) return `average ${r.average}${r.bd != null ? ` · BD ${r.bd}` : ''}`;
  if (r.asta_colour != null) return `ASTA ${r.asta_colour}`;
  if (r.heat_value != null) return String(r.heat_value);
  if (r.curcumin_pct != null || r.piperine_pct != null) return `${r.curcumin_pct ?? r.piperine_pct} %`;
  return null;
};


// final (QC) approval of the blended batch: state of one sample row
const isApproved = (s) => ['APPROVED', 'PARTIAL'].includes(s.fp_qc_status);
const finalState = (s) => {
  if (isApproved(s)) return { text: `Approved ${Number(s.fp_qc_approved_kg)} kg, in Packing`, color: COLORS.ok };
  if (s.fp_qc_status === 'REJECTED') return { text: 'Rejected', color: COLORS.danger, open: !!s.fp_test_id };
  if (!s.fp_test_id) return { text: '-', color: COLORS.grey };
  if (s.tests_done !== s.tests_total) return { text: 'Finish the tests first', color: COLORS.grey };
  return { text: 'Ready for batch approval', color: COLORS.warn, open: true };
};

function TestModal({ sample, onClose, onChanged, onFinal }) {
  const { can } = useAuth();
  const types = sample.stage !== 'POST_BLEND'
  ? ['MOISTURE']
  : (sample.required_tests || []).filter((k) => NAMES[k]);

const [type, setType] = useState(types[0] || 'MOISTURE');

useEffect(() => {
  if (types.length && type !== 'FINAL' && !types.includes(type)) {
    setType(types[0]);
  }
}, [sample.id, types.join(','), type]);
  const [tests, setTests] = useState([]);
  const [ready, setReady] = useState(false);   // the saved tests are loaded
  const [base, setBase] = useState({});        // the form as it was last loaded, to see what changed
  const stash = useRef({});   // typed but not saved values of the other steps, so moving between steps loses nothing
  const [turn, setTurn] = useState(0);   // +1 after an Excel import: the form shows the imported readings
  const [f, setF] = useState({});
  const [rows, setRows] = useState([]);
  const [baseRows, setBaseRows] = useState([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const test = tests.find((t) => t.test_type === type);
  const locked = !!test && (!!test.approved_at || test.result === 'FAIL');
  const meshTest = ['SIEVE', 'BULK_DENSITY'].includes(type);
  const isMoist = type === 'MOISTURE';
  const isCooking = type === 'COOKING';   // every test (Cooking too) is submitted and then approved by an authorised person in Lab Approvals

  const load = useCallback(async () => {
    try { setTests((await api.get(`/lab-samples/${sample.id}/tests`)).data.data); setReady(true); } catch (e) { setErr(errMsg(e)); }
  }, [sample.id]);
  useEffect(() => { load(); }, [load]);

  const formKey = `${test ? test.id : 0}|${test ? test.result : ''}|${turn}`;
  useEffect(() => {
    if (type === 'FINAL') return undefined;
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
    const kept = stash.current[type] && stash.current[type].key === formKey ? stash.current[type] : null;
    setF(kept ? kept.f : base); setBase(base);
    const old = type === 'PIPERINE' ? saved.standard : saved.rows;
    const first = old || (type === 'PIPERINE' ? [2, 3, 4, 5, 6].map((ml) => ({ ml: String(ml), absorbance: '' })) : []);
    setRows(kept ? kept.rows : first); setBaseRows(first);
    if (meshTest && !old && !(kept && kept.rows.length)) {
      api.get('/lab-samples/sieve-defaults', { params: { product_id: sample.product_id } })
        .then((r) => { if (live) { setRows(r.data.data.rows); setBaseRows(r.data.data.rows); } }).catch((e) => { if (live) setErr(errMsg(e)); });
    }
    return () => { live = false; };
  }, [type, test && test.id, test && test.result, turn]); // eslint-disable-line

  const set = (k) => (v) => setF((p) => ({ ...p, [k]: v }));
  // moisture: exactly three typed weights (Tare = dish + raw material, Raw material, After drying tare = dish + dried material)
  const setStart = (date, time) => setF((p) => { const s = `${date || ''} ${time || ''}`.trim() === '' ? '' : `${date || ''} ${time || ''}`; return { ...p, started_at: s, ended_at: endOf(s) }; });
  const patch = useCallback((x) => setF((p) => ({ ...p, ...x })), []);
  const setRow = (i, k) => (v) => setRows((p) => p.map((r, n) => (n === i ? { ...r, [k]: v } : r)));
  // one save at a time; on error nothing is cleared and the server's message is shown
  const run = async (fn) => {
    if (busy) return false;
    let ok = false;
    setBusy(true); setErr('');
    try { await fn(); await load(); onChanged && onChanged(); ok = true; } catch (e) { setErr(errMsg(e)); }
    setBusy(false);
    return ok;
  };
  const changed = JSON.stringify([f, rows]) !== JSON.stringify([base, baseRows]);
  const goTo = (k) => { if (changed && type !== 'FINAL') stash.current[type] = { key: formKey, f, rows }; setErr(''); setType(k); };
  const post = (submit) => {
    const body = clean(f);
    if (isMoist || isCooking) ['empty_dish_g', 'tar_g', 'moisture_g'].forEach((k) => { delete body[k]; });
    delete body.submit;   // may be in the saved readings of an earlier save
    if (submit) body.submit = true;
    if (type === 'PIPERINE') body.standard = rows.filter((r) => r.absorbance);
    if (meshTest) body.rows = rows;
    const url = isMoist ? `/lab-samples/${sample.id}/moisture` : `/lab-samples/${sample.id}/tests/${type}`;
    return api.post(url, body);
  };
  const saved = () => { delete stash.current[type]; setBase(f); setBaseRows(rows); };   // what is on the screen is now what is saved
  const save = (submit) => run(async () => { await post(submit); saved(); });
  // the last test of the sample is Pass: save it, then send every test that is not sent yet
  const saveAndSend = () => run(async () => {
    await post(false); saved();
    const list = (await api.get(`/lab-samples/${sample.id}/tests`)).data.data;
    for (const t of list.filter((x) => types.includes(x.test_type) && x.result === 'PASS' && statusOf(x) === 'PENDING')) await api.post(`/lab-approvals/${t.id}/submit`);   // eslint-disable-line no-await-in-loop
  });
  const retest = () => run(() => api.post(`/lab-tests/${test.id}/retest`, {}));

  // moisture sheet maths (same as the server): loss = tare - after drying tare, moisture % = loss / raw material x 100
  const mc = moistureCalc(f);

  // ASTA colour = (absorbance x 16.4) / 0.3 g, cut to 2 decimals like the notebook (1.986 -> 108.56)
  const ASTA_F = 16.4;
  const astaW = Number(f.sample_g) > 0 ? Number(f.sample_g) : 0.3;
  const astaAbs = parseFloat(f.absorbance);
  const astaV = Number.isFinite(astaAbs) ? Math.floor(((astaAbs * ASTA_F) / astaW) * 100 + 1e-9) / 100 : null;
  const editable = !locked;
  const canEnter = can('lab_test', 'create') || LAB_MODULES.some((m) => can(m, 'create'));   // the API checks this test's own right
  const status = statusOf(test);
  const canRetest = !!test && (['FAIL', 'HOLD'].includes(test.result) || status === 'REJECTED') && (can('lab_test', 'edit') || LAB_MODULES.some((m) => can(m, 'edit')));
  const reload = async () => { await load(); if (onChanged) onChanged(); };
  const excel = EXCEL[sample.stage] ? <ProcessExcelButtons process={EXCEL[sample.stage]} refId={sample.id} style={{ marginTop: 6 }} onDone={async () => { await reload(); setTurn((n) => n + 1); }} /> : null;

  // Moisture Test (one test per sample): full page instead of the popup
  if (sample.stage !== 'POST_BLEND') {
    return (
      <MoistureTestPage sample={sample} test={ready ? test || null : undefined} status={status} f={f} set={set} setStart={setStart} mc={mc} left={leftText(f.ended_at)}
        editable={editable && canEnter} canEnter={canEnter} changed={changed} busy={busy} err={err} onSave={save} onClose={onClose}
        excel={excel}
        approval={!!test && test.result !== 'PENDING' ? <ApprovalPanel simple testId={test.id} title="Final approval" version={`${test.result}|${test.submit_state}|${test.approved_at}`} onChanged={reload} /> : null}
        retest={canRetest ? <Button mode="outlined" icon="refresh" disabled={busy} onPress={retest} style={{ alignSelf: 'flex-start', marginTop: 12, borderRadius: 10 }}>Retest (new attempt)</Button> : null} />
    );
  }

  // Post Sensory Process: one step per test, then one approval for all of them
  const steps = types.map((k) => { const t = tests.find((x) => x.test_type === k);
    return { key: k, id: t ? t.id : null, name: NAMES[k], value: valueOf(t), note: t ? t.observations : '', result: t ? t.result : 'PENDING', status: statusOf(t), attempt: t ? t.attempt_no : 1, remarks: t ? t.qc_remarks : '' }; });
  return (
    <PostSensoryPage sample={sample} tests={steps} ready={ready} type={type} onType={goTo} f={f} set={set} setStart={setStart} mc={mc} left={leftText(f.ended_at)}
      asta={{ value: astaV == null ? null : astaV.toFixed(2), formula: `( ${Number.isFinite(astaAbs) ? f.absorbance : 'observation'} × ${ASTA_F} ) ÷ ${astaW}` }}
      special={{ ...f, standard: rows }} setSpecial={({ standard, ...x }) => { setF(x); if (type === 'PIPERINE') setRows(standard); }}
      sheet={meshTest ? (
        <View>
          <SieveTimer key={`${type}-${test ? test.id : 0}`} id={`${sample.id}-${type}-${test ? test.id : 0}`} data={f} onChange={patch} locked={locked} />
          <SieveSheet rows={rows} onRow={setRow} sampleG={f.sample_g} locked={locked} mode={type} showBd={type === 'SIEVE'} bdValue={f.bd ?? ''} onBd={set('bd')} />
        </View>
      ) : null}
      editable={editable && canEnter} canEnter={canEnter} changed={changed} busy={busy} err={err}
      onAddPowder={can('lab_test', 'create') ? (g) => run(() => api.post(`/lab-samples/${sample.id}/add`, { add_g: g })) : null}
      onSave={(send) => (send ? saveAndSend() : save(false))} onRetest={canRetest ? retest : null} onClose={onClose} onReload={reload} excel={excel}
      batchFinal={<BatchApproval sample={sample} testsApproved={sample.tests_done === sample.tests_total} onForm={onFinal} onChanged={reload} />} />
  );
}

export default function SamplePanel({ fixedStage, onPage } = {}) {   // onPage(true / false): a test fills the page, the screen hides its own title
    // fixedStage = 'POST_BLEND' when opened from the Post Sensory Process menu (no stage chips)
  const { can } = useAuth();
  const { isWide, pad } = useLayout();
  const [stage, setStage] = useState(fixedStage || 'PURCHASE');
  const [items, setItems] = useState(null);
  const [sources, setSources] = useState([]);
  const [source, setSource] = useState(null);
  const [qty, setQty] = useState('11');
  const [open, setOpen] = useState(null);
  const asPage = !!open;
  useEffect(() => { if (onPage) onPage(asPage); }, [asPage]); // eslint-disable-line react-hooks/exhaustive-deps
  const [finalId, setFinalId] = useState(null);   // finished-product test opened for final approval
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [a, b] = await Promise.all([api.get('/lab-samples', { params: { stage, limit: 100 } }), api.get('/lab-samples/sources', { params: { stage } })]);
      setItems(a.data.data.items); setSources(b.data.data); setErr('');
    } catch (e) { setErr(errMsg(e)); setItems([]); }
  }, [stage]);
  useEffect(() => { setItems(null); setSource(null); setQty(stage === 'POST_BLEND' ? '1000' : '11'); load(); }, [load, stage]);

  const collect = async () => {
    setBusy(true); setErr('');
    const key = { PURCHASE: 'grn_detail_id', POST_BATCH: 'batching_detail_id', POST_BLEND: 'blending_id' }[stage];
    if (!(Number(qty) > 0)) { setErr('Enter the sample quantity in grams'); setBusy(false); return; }
    try { await api.post('/lab-samples', { stage, [key]: source, sample_qty_g: qty }); setSource(null); if (stage === 'POST_BLEND') setQty('1000'); await load(); } catch (e) { setErr(errMsg(e)); }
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
      <View style={[{ flex: 1 }, asPage && { display: 'none' }]}>
      {!fixedStage && <FilterChips options={STAGES} value={stage} onChange={setStage} />}
      {can('lab_test', 'create') && (
        <View style={[st.card, { marginHorizontal: pad }]}>
          <Text style={st.cardT}>Take a new sample</Text>
          <Text style={st.cardH}>{stage === 'POST_BLEND' ? 'Pick the blended batch and take 1 kg of powder (change the grams if you took a different quantity). What the tests do not use goes back to blending.' : 'Pick the source and type the sample grams.'}</Text>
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
      </View>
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
});