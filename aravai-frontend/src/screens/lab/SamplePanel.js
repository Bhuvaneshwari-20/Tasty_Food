// src/screens/lab/SamplePanel.js : sample list for the 3 stages + test entry popup
import React, { useCallback, useEffect, useState } from 'react';
import { View, ScrollView } from 'react-native';
import { Text, Button } from 'react-native-paper';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import FilterChips from '../../components/FilterChips';
import Badge from '../../components/Badge';
import ModalShell from '../../components/ModalShell';
import FormField from '../../components/FormField';
import FormRow from '../../components/FormRow';
import SelectField from '../../components/SelectField';
import { ErrorBox } from '../../components/FormBits';
import DataTable, { CellMain } from '../../components/ui/DataTable';
import { COLORS } from '../../theme';
import SieveTimer from './SieveTimer';

const STAGES = [{ value: 'PURCHASE', label: 'Purchase' }, { value: 'POST_BATCH', label: 'After batching' }, { value: 'POST_BLEND', label: 'After blending' }];
const RESULTS = ['PASS', 'FAIL', 'HOLD'].map((v) => ({ value: v, label: v }));
const NAMES = { MOISTURE: 'Moisture', SIEVE: 'Sieve', BULK_DENSITY: 'Bulk density', COLOUR: 'ASTA colour', HEAT: 'Heat', CURCUMIN: 'Curcumin', PIPERINE: 'Piperine' };
const ONLY = { HEAT: /chilli|chili|milagai/i, CURCUMIN: /turmeric|manjal/i, PIPERINE: /pepper|milagu/i };
const FIELDS = {
  MOISTURE: [['empty_dish_g', 'Empty dish (g)'], ['tar_g', 'Tar: dish + sample (g)'], ['moisture_g', 'After 2 hours: dish + sample (g)'], ['temperature_c', 'Temperature (°C)']],
  COLOUR: [['absorbance', 'Absorbance'], ['sample_g', 'Sample (g)']],
  HEAT: [['b248', 'B (248 nm)'], ['d248', 'D (248 nm)'], ['b296', 'B (296 nm)'], ['d296', 'D (296 nm)']],
  CURCUMIN: [['absorbance', 'Absorbance 420 nm'], ['dilution', 'Dilution factor'], ['sample_g', 'Sample (g)'], ['e1', 'E1% of curcumin']],
  PIPERINE: [['absorbance', 'Absorbance 342.5 nm'], ['dilution', 'Dilution factor'], ['sample_g', 'Sample (g)']],
};
const DEFAULTS = { MOISTURE: { temperature_c: '135' }, COLOUR: { sample_g: '0.3' }, CURCUMIN: { sample_g: '0.3', dilution: '250', e1: '1658' }, PIPERINE: { dilution: '25000' } };
const SHOW = [['sample_g', 'Sample weight (g)'], ['moisture_pct', 'Moisture %'], ['average', 'Average'], ['total_g', 'Total retained (g)'], ['asta_colour', 'ASTA colour'], ['heat_value', 'Heat value'], ['curcumin_pct', 'Curcumin %'], ['e1_avg', 'Standard E1% average'], ['piperine_pct', 'Piperine %']];
const asObj = (x) => (typeof x === 'string' ? JSON.parse(x) : x || {});
const p2 = (n) => String(n).padStart(2, '0');
const stamp = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`; };
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v != null));

function TestModal({ sample, onClose }) {
  const { can } = useAuth();
  const product = sample.product_name || '';
  const types = sample.stage !== 'POST_BLEND' ? ['MOISTURE']
    : Object.keys(NAMES).filter((k) => !ONLY[k] || ONLY[k].test(product));
  const [type, setType] = useState('MOISTURE');
  const [tests, setTests] = useState([]);
  const [f, setF] = useState({});
  const [rows, setRows] = useState([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const test = tests.find((t) => t.test_type === type);
  const locked = !!test && (!!test.approved_at || test.result === 'FAIL');
  const meshTest = type === 'SIEVE' || type === 'BULK_DENSITY';

  const load = useCallback(async () => {
    try { setTests((await api.get(`/lab-samples/${sample.id}/tests`)).data.data); } catch (e) { setErr(errMsg(e)); }
  }, [sample.id]);
  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    let live = true;
    const saved = asObj(test && test.inputs_json);
    setErr('');
    setF({ ...DEFAULTS[type], ...(type === 'MOISTURE' ? { started_at: stamp(Date.now()), ended_at: stamp(Date.now() + 7200000) } : {}),
      ...saved, result: test && test.result !== 'PENDING' ? test.result : null,
      observations: (test && test.observations) || '',
      ...(test && test.started_at ? { started_at: String(test.started_at).replace('T', ' ').slice(0, 16), ended_at: String(test.ended_at).replace('T', ' ').slice(0, 16) } : {}) });
    const old = type === 'PIPERINE' ? saved.standard : saved.rows;
    setRows(old || (type === 'PIPERINE' ? [2, 3, 4, 5, 6].map((ml) => ({ ml: String(ml), absorbance: '' })) : []));
    if (meshTest && !old) {
      api.get('/lab-samples/sieve-defaults', { params: { product_id: sample.product_id } })
        .then((r) => { if (live) setRows(r.data.data.rows); }).catch((e) => { if (live) setErr(errMsg(e)); });
    }
    return () => { live = false; };
  }, [type, test && test.id, test && test.result]); // eslint-disable-line

  const set = (k) => (v) => setF((p) => ({ ...p, [k]: v }));
  const patch = useCallback((x) => setF((p) => ({ ...p, ...x })), []);
  const setRow = (i, k) => (v) => setRows((p) => p.map((r, n) => (n === i ? { ...r, [k]: v } : r)));
  const run = async (fn) => {
    setBusy(true); setErr('');
    try { await fn(); await load(); } catch (e) { setErr(errMsg(e)); }
    setBusy(false);
  };
  const save = () => run(() => {
    const body = clean(f);
    if (type === 'PIPERINE') body.standard = rows.filter((r) => r.absorbance);
    if (meshTest) body.rows = rows;
    const url = type === 'MOISTURE' ? `/lab-samples/${sample.id}/moisture` : `/lab-samples/${sample.id}/tests/${type}`;
    return api.post(url, body);
  });
  const decide = (what) => () => run(() => api.post(`/lab-samples/tests/${test.id}/${what}`, { remarks: f.remarks || undefined }));
  const retest = () => run(() => api.post(`/lab-tests/${test.id}/retest`, {}));

  const w = Number(f.tar_g) - Number(f.empty_dish_g);
  const live = type === 'MOISTURE' && f.empty_dish_g && f.tar_g && f.moisture_g && w > 0
    ? `Sample ${w.toFixed(3)} g, moisture ${(((Number(f.tar_g) - Number(f.moisture_g)) / w) * 100).toFixed(2)} %` : '';
  const results = asObj(test && test.results_json);
  const field = (k, label) => <FormField key={k} label={label} numeric value={String(f[k] ?? '')} onChangeText={set(k)} editable={!locked} />;

  return (
    <ModalShell visible onDismiss={onClose} busy={busy} icon="flask-outline" maxWidth={680}
      title={`${sample.sample_no} ${NAMES[type]}`} subtitle={[sample.material_name || product, sample.batch_no].filter(Boolean).join(', ')}>
      <ScrollView>
        {types.length > 1 && <FilterChips options={types.map((k) => ({ value: k, label: NAMES[k] }))} value={type} onChange={setType} />}
        {!!test && <Badge tone={test.approved_at ? (Number(test.qc_approved_qty) > 0 ? 'ok' : 'danger') : 'warn'}
          text={test.approved_at ? (Number(test.qc_approved_qty) > 0 ? 'Approved' : 'Rejected') : test.result} />}
        {(FIELDS[type] || []).map(([k, label]) => field(k, label))}
        {type === 'MOISTURE' && (
          <FormRow>
            <FormField label="Start (YYYY-MM-DD HH:mm)" value={f.started_at || ''} onChangeText={set('started_at')} editable={!locked} />
            <FormField label="End (YYYY-MM-DD HH:mm)" value={f.ended_at || ''} onChangeText={set('ended_at')} editable={!locked} />
          </FormRow>
        )}
        {!!live && <Text style={{ fontWeight: '800', marginBottom: 8 }}>{live}</Text>}
        {meshTest && <SieveTimer key={`${type}-${test ? test.id : 0}`} id={`${sample.id}-${type}-${test ? test.id : 0}`} data={f} onChange={patch} locked={locked} />}
        {(meshTest || type === 'PIPERINE') && rows.map((r, i) => (
          <FormRow key={i}>
            {meshTest ? <Text style={{ fontWeight: '700' }}>{`${r.mesh} mesh, d ${r.d_mm}`}</Text>
              : <FormField label="Volume (ml)" numeric value={String(r.ml)} onChangeText={setRow(i, 'ml')} editable={!locked} />}
            {(type === 'SIEVE' ? [['retained_g', 'Retained (g)']] : type === 'BULK_DENSITY' ? [['gross_g', 'Gross (g)'], ['tare_g', 'Tare (g)']] : [['absorbance', 'Absorbance']])
              .map(([k, label]) => <FormField key={k} label={label} numeric value={String(r[k] ?? '')} onChangeText={setRow(i, k)} editable={!locked} />)}
          </FormRow>
        ))}
        {SHOW.filter(([k]) => results[k] != null && !(type !== 'MOISTURE' && k === 'sample_g'))
          .map(([k, label]) => <Text key={k} style={{ fontWeight: '800', color: COLORS.ok }}>{`${label}: ${results[k]}`}</Text>)}
        <SelectField label="Result" value={f.result} options={RESULTS} onChange={set('result')} disabled={locked} />
        <FormField label="Observations" value={f.observations || ''} onChangeText={set('observations')} editable={!locked} maxLength={500} />
        <ErrorBox text={err} />
        {!locked && can('lab_test', 'create') && <Button mode="contained" loading={busy} disabled={busy} onPress={save}>Save result</Button>}
        {!!test && !test.approved_at && can('qc', 'approve') && (
          <View>
            <FormField label="Approval remarks (needed to reject)" value={f.remarks || ''} onChangeText={set('remarks')} maxLength={255} />
            {test.result === 'PASS' && <Button mode="contained" buttonColor={COLORS.green} disabled={busy} onPress={decide('approve')}>Approve saved result</Button>}
            {test.result === 'PASS' && <Button textColor={COLORS.danger} disabled={busy || !f.remarks} onPress={decide('reject')}>Reject</Button>}
          </View>
        )}
        {!!test && (['FAIL', 'HOLD'].includes(test.result) || (test.approved_at && !Number(test.qc_approved_qty))) && can('lab_test', 'edit')
          && <Button icon="refresh" disabled={busy} onPress={retest}>Retest</Button>}
      </ScrollView>
    </ModalShell>
  );
}

export default function SamplePanel() {
  const { can } = useAuth();
  const [stage, setStage] = useState('PURCHASE');
  const [items, setItems] = useState(null);
  const [sources, setSources] = useState([]);
  const [source, setSource] = useState(null);
  const [qty, setQty] = useState('11');
  const [open, setOpen] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [a, b] = await Promise.all([api.get('/lab-samples', { params: { stage, limit: 100 } }), api.get('/lab-samples/sources', { params: { stage } })]);
      setItems(a.data.data.items); setSources(b.data.data); setErr('');
    } catch (e) { setErr(errMsg(e)); setItems([]); }
  }, [stage]);
  useEffect(() => { setItems(null); setSource(null); setQty(stage === 'POST_BLEND' ? '1500' : '11'); load(); }, [load, stage]);

  const collect = async () => {
    setBusy(true); setErr('');
    const key = { PURCHASE: 'grn_detail_id', POST_BATCH: 'batching_detail_id', POST_BLEND: 'blending_id' }[stage];
    try { await api.post('/lab-samples', { stage, [key]: source, sample_qty_g: qty }); setSource(null); await load(); } catch (e) { setErr(errMsg(e)); }
    setBusy(false);
  };
  const columns = [
    { key: 'sample_no', title: 'Sample', flex: 1.4, render: (s) => <CellMain title={s.sample_no} sub={[s.material_name || s.product_name, s.batch_no].filter(Boolean).join(', ')} /> },
    { key: 'sample_qty_g', title: 'Collected (g)', flex: 0.8, align: 'right' },
    { key: 'moisture_result', title: 'Moisture', flex: 0.8, render: (s) => <Text>{s.moisture_result || 'Not tested'}</Text> },
  ];

  return (
    <View style={{ flex: 1 }}>
      <FilterChips options={STAGES} value={stage} onChange={setStage} />
      {can('lab_test', 'create') && (
        <FormRow>
          <SelectField label="Take a sample from" value={source} options={sources.map((s) => ({ value: s.id, label: s.label }))} onChange={setSource} />
          <FormField label="Sample quantity (g)" numeric value={qty} onChangeText={setQty} />
          <Button mode="contained" disabled={!source || busy} loading={busy} onPress={collect}>Collect sample</Button>
        </FormRow>
      )}
      <ErrorBox text={err} />
      <DataTable columns={columns} data={items || []} noun="sample" keyExtractor={(s) => String(s.id)} loading={items === null}
        onRetry={load} onRowPress={setOpen} emptyIcon="flask-outline" emptyTitle="No samples" emptyMessage="Choose a source above and collect a sample."
        card={(s) => ({ icon: 'flask-outline', title: s.sample_no, subtitle: s.material_name || s.product_name, right: s.moisture_result || 'Not tested' })} />
      {!!open && <TestModal sample={open} onClose={() => { setOpen(null); load(); }} />}
    </View>
  );
}