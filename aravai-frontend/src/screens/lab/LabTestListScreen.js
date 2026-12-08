import React, { useCallback, useEffect, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { Text, Button } from 'react-native-paper';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import usePagedList from '../../hooks/usePagedList';
import useDebounce from '../../hooks/useDebounce';
import PageToolbar from '../../components/PageToolbar';
import FilterChips from '../../components/FilterChips';
import Badge from '../../components/Badge';
import ModalShell from '../../components/ModalShell';
import FormField from '../../components/FormField';
import FormRow from '../../components/FormRow';
import SelectField from '../../components/SelectField';
import { ErrorBox, ModalFooter } from '../../components/FormBits';
import DataTable, { CellMain } from '../../components/ui/DataTable';
import { COLORS, fmt } from '../../theme';

const RESULT_TONE = { PENDING: 'warn', PASS: 'ok', FAIL: 'danger', HOLD: 'warn', RETEST_REQUIRED: 'warn' };
const RESULT_OPTS = ['PENDING', 'PASS', 'FAIL', 'HOLD', 'RETEST_REQUIRED'].map((v) => ({ value: v, label: v.replace(/_/g, ' ') }));
const label = (r) => String(r || '').replace(/_/g, ' ');
const p2 = (n) => String(n).padStart(2, '0');
const nowStr = () => { const d = new Date(); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`; };
const qcLabel = (t) => (t.stage !== 'FINISHED_PRODUCT' ? '' : t.approved_at ? (Number(t.qc_approved_qty) > 0 ? `QC approved ${fmt(t.qc_approved_qty)} kg` : 'QC rejected') : t.result === 'PASS' ? 'Waiting for QC' : '');

function TestModal({ id, onDismiss, onChanged }) {
  const { can } = useAuth();
  const { toast } = useUi();
  const [t, setT] = useState(null);
  const [f, setF] = useState({});
  const [actual, setActual] = useState({});
  const [qcQty, setQcQty] = useState('');
  const [qcNote, setQcNote] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const fill = (x) => {
    setT(x);
    setF({ sample_weight_g: x.sample_weight_g == null ? '' : String(x.sample_weight_g), temperature_c: x.temperature_c == null ? '' : String(x.temperature_c),
      started_at: x.started_at ? x.started_at.slice(0, 16) : nowStr(), ended_at: x.ended_at ? x.ended_at.slice(0, 16) : '',
      observations: x.observations || '', result: x.result });
    setActual(Object.fromEntries(x.results.map((r) => [r.id, r.actual_value == null ? '' : String(r.actual_value)])));
    setQcQty(x.output_weight == null ? '' : String(x.output_weight)); setQcNote('');
  };
  const load = useCallback(async () => {
    try { fill((await api.get(`/lab-tests/${id}`)).data.data); setErr(''); } catch (e) { setErr(errMsg(e)); }
  }, [id]);
  useEffect(() => { if (id) { setT(null); setErr(''); load(); } }, [id, load]);
  if (!id) return null;

  const set = (k) => (v) => setF((p) => ({ ...p, [k]: v }));
  const editable = t && t.is_current && ['PENDING', 'HOLD'].includes(t.result) && can('lab_test', 'create');
  const run = async (fn, msg) => {
    setBusy(true); setErr('');
    try { const r = await fn(); onChanged(); if (msg) toast(msg); return r; } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  const save = () => run(async () => {
    const body = { ...f, results: t.results.map((r) => ({ id: r.id, actual_value: actual[r.id] === '' ? null : actual[r.id] })) };
    ['sample_weight_g', 'temperature_c', 'ended_at'].forEach((k) => { if (body[k] === '') body[k] = null; });
    fill((await api.put(`/lab-tests/${id}/results`, body)).data.data);
  }, 'Lab result saved');
  const retest = () => run(async () => {
    const r = (await api.post(`/lab-tests/${id}/retest`, {})).data.data;
    fill(r);
  }, 'Retest created (previous attempt kept in history)');
  const qcApprove = () => run(async () => { fill((await api.post(`/lab-tests/${id}/qc-approve`, { approved_qty: qcQty, remarks: qcNote || undefined })).data.data); }, 'QC approved');
  const qcReject = () => run(async () => { fill((await api.post(`/lab-tests/${id}/qc-reject`, { remarks: qcNote })).data.data); }, 'QC rejected');

  const waitingQc = t && t.stage === 'FINISHED_PRODUCT' && t.is_current && t.result === 'PASS' && !t.approved_at;
  const canRetest = t && t.is_current && can('lab_test', 'edit') && (['FAIL', 'HOLD', 'RETEST_REQUIRED'].includes(t.result) || (t.approved_at && Number(t.qc_approved_qty) === 0));

  return (
    <ModalShell visible={!!id} onDismiss={onDismiss} busy={busy} icon="flask-outline" maxWidth={640}
      title={t ? `${t.test_no} · attempt ${t.attempt_no}` : 'Lab test'}
      subtitle={t ? (t.stage === 'FINISHED_PRODUCT' ? `${t.product_name} · ${t.batch_no}` : `${t.material_name} · PO ${t.po_number}`) : ''}
      footer={editable ? <ModalFooter onCancel={onDismiss} onSave={save} saving={busy} label="Save result" /> : null}>
      <View>
        {!t && !err && <Text style={s.sub}>Loading...</Text>}
        {t && (
          <>
            <View style={s.box}>
              {t.stage === 'FINISHED_PRODUCT' && <Text style={s.line}>Recipe: {t.recipe_name || '-'}  ·  Output: {fmt(t.output_weight)} kg</Text>}
              {!!t.input_materials && <Text style={s.line}>Input: {t.input_materials.map((m) => `${m.name} ${fmt(m.weight)} kg`).join(', ')}</Text>}
              <Text style={s.line}>Tested by: {t.tested_by_name || '-'}  ·  QC by: {t.approved_by_name || '-'}</Text>
              {!!qcLabel(t) && <Text style={[s.line, { fontWeight: '800' }]}>{qcLabel(t)}</Text>}
            </View>

            <FormRow>
              <FormField label="Sample weight (g)" numeric value={f.sample_weight_g} onChangeText={set('sample_weight_g')} editable={!!editable} />
              <FormField label="Temperature (°C)" numeric value={f.temperature_c} onChangeText={set('temperature_c')} editable={!!editable} />
            </FormRow>
            <FormRow>
              <FormField label="Test start (YYYY-MM-DD HH:mm)" value={f.started_at} onChangeText={set('started_at')} editable={!!editable} />
              <FormField label="Test end (YYYY-MM-DD HH:mm)" value={f.ended_at} onChangeText={set('ended_at')} editable={!!editable} />
            </FormRow>
            {t.duration_min != null && <Text style={s.sub}>Duration: {fmt(t.duration_min)} min</Text>}

            <Text style={s.sec}>PARAMETERS</Text>
            {!t.results.length && <Text style={s.sub}>No parameters configured for this product. Add them in the lab configuration.</Text>}
            {t.results.map((r) => (
              <View key={r.id} style={s.pRow}>
                <View style={{ flex: 1 }}>
                  <Text style={s.pName}>{r.name}{r.unit ? ` (${r.unit})` : ''}</Text>
                  <Text style={s.sub}>Target {r.target_value ?? '-'} · Min {r.min_value ?? '-'} · Max {r.max_value ?? '-'}</Text>
                </View>
                <View style={{ width: 120 }}>
                  <FormField label="Actual" numeric value={actual[r.id] ?? ''} onChangeText={(v) => setActual((p) => ({ ...p, [r.id]: v }))} editable={!!editable} />
                </View>
                {r.is_ok != null && <Badge tone={Number(r.is_ok) ? 'ok' : 'danger'} text={Number(r.is_ok) ? 'OK' : 'OUT'} />}
              </View>
            ))}

            <FormField label="Observations" multiline value={f.observations} onChangeText={set('observations')} maxLength={500} editable={!!editable} />
            {editable
              ? <SelectField label="Result" value={f.result} options={RESULT_OPTS} onChange={set('result')} />
              : <View style={{ marginBottom: 8 }}><Badge tone={RESULT_TONE[t.result]} text={label(t.result)} /></View>}

            {waitingQc && can('qc', 'approve') && (
              <View style={s.box}>
                <Text style={s.sec}>QC DECISION</Text>
                <FormField label={`Approved quantity (kg, max ${fmt(t.output_weight)})`} numeric value={qcQty} onChangeText={setQcQty} />
                <FormField label="QC remarks (required to reject)" value={qcNote} onChangeText={setQcNote} maxLength={255} />
                <View style={{ flexDirection: 'row' }}>
                  <Button mode="contained" buttonColor={COLORS.green} loading={busy} disabled={busy} onPress={qcApprove} style={{ flex: 1, marginRight: 8 }}>Approve</Button>
                  <Button mode="outlined" textColor={COLORS.danger} disabled={busy || !qcNote.trim()} onPress={qcReject} style={{ flex: 1 }}>Reject</Button>
                </View>
              </View>
            )}
            {canRetest && <Button mode="outlined" icon="refresh" loading={busy} disabled={busy} onPress={retest} style={{ marginTop: 10 }}>Retest (new attempt)</Button>}

            {t.history.length > 1 && (
              <View style={{ marginTop: 14 }}>
                <Text style={s.sec}>ATTEMPT HISTORY</Text>
                {t.history.map((h) => (
                  <Text key={h.id} style={s.line}>
                    #{h.attempt_no} {h.test_no} · {label(h.result)}{h.qc_approved_qty != null ? ` · QC ${fmt(h.qc_approved_qty)} kg` : ''}{h.is_current ? ' (current)' : ''}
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

export default function LabTestListScreen() {
  const [stage, setStage] = useState('FINISHED_PRODUCT');
  const [result, setResult] = useState('ALL');
  const [search, setSearch] = useState('');
  const dSearch = useDebounce(search, 400);
  const [openId, setOpenId] = useState(null);
  const list = usePagedList('/lab-tests', { stage, result: result === 'ALL' ? undefined : result, search: dSearch || undefined });

  const columns = [
    { key: 'test_no', title: 'Test', flex: 1.6, render: (t) => <CellMain title={t.test_no} sub={t.stage === 'FINISHED_PRODUCT' ? `${t.product_name} · ${t.batch_no}` : `${t.material_name} · PO ${t.po_number}`} icon="flask-outline" color="#C2410C" /> },
    { key: 'attempt_no', title: 'Attempt', flex: 0.6, align: 'right', mono: true },
    { key: 'tested_qty', title: 'Qty', flex: 0.8, align: 'right', mono: true, render: (t) => (t.tested_qty == null ? '-' : fmt(t.tested_qty)) },
    { key: 'result', title: 'Lab result', flex: 1, render: (t) => <Badge tone={RESULT_TONE[t.result]} text={label(t.result)} /> },
    { key: 'qc', title: 'QC', flex: 1.2, render: (t) => <Text style={s.sub}>{qcLabel(t) || '-'}</Text> },
  ];

  return (
    <View style={s.wrap}>
      <PageToolbar icon="flask-outline" title="Lab Testing & QC" desc="Test results, retests and QC approval"
        search={search} onSearch={setSearch} placeholder="Search test / batch / product / PO">
        <FilterChips options={[{ value: 'FINISHED_PRODUCT', label: 'Finished products' }, { value: 'RAW_MATERIAL', label: 'Raw materials' }]} value={stage} onChange={setStage} style={{ marginTop: 12 }} />
        <FilterChips options={['ALL', 'PENDING', 'PASS', 'FAIL', 'HOLD', 'RETEST_REQUIRED'].map((v) => ({ value: v, label: v === 'ALL' ? 'All' : label(v) }))} value={result} onChange={setResult} />
      </PageToolbar>
      <DataTable columns={columns} data={list.items} noun="lab test" total={list.total} keyExtractor={(t) => String(t.id)}
        loading={list.loading} error={list.error} onRetry={list.reload}
        refreshing={list.refreshing} onRefresh={list.refresh} onEndReached={list.loadMore} loadingMore={list.loadingMore} hasMore={list.hasMore}
        onRowPress={(t) => setOpenId(t.id)}
        emptyIcon="flask-outline" emptyTitle="No lab tests" emptyMessage="A test request is created automatically when Blending is completed."
        card={(t) => ({ icon: 'flask-outline', color: '#C2410C', title: t.test_no, subtitle: t.stage === 'FINISHED_PRODUCT' ? `${t.product_name} · ${t.batch_no}` : `${t.material_name} · PO ${t.po_number}`,
          right: label(t.result), rightSub: qcLabel(t), meta: [{ icon: 'repeat', text: `Attempt ${t.attempt_no}` }] })} />
      <TestModal id={openId} onDismiss={() => setOpenId(null)} onChanged={list.refresh} />
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: COLORS.bg },
  sub: { fontSize: 12.5, fontWeight: '500', color: COLORS.grey },
  line: { fontSize: 13, fontWeight: '500', color: COLORS.textSoft, marginTop: 3 },
  sec: { fontSize: 11.5, fontWeight: '700', letterSpacing: 0.8, color: COLORS.grey, marginTop: 10, marginBottom: 8 },
  box: { backgroundColor: COLORS.surface2, borderRadius: 12, borderWidth: 1, borderColor: COLORS.border, padding: 12, marginBottom: 10 },
  pRow: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: COLORS.line, paddingVertical: 6 },
  pName: { fontSize: 14, fontWeight: '700', color: COLORS.text },
});