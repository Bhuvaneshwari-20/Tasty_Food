// Lab Approvals: one queue for every lab test stage (Pre-Sensory Cooking / Moisture, Raw Material, Post-Batch Moisture, Post-Sensory, After-Blending).
// Data entry happens in each test's own screen; deciding happens HERE, only for people with the Approve / Reject right of that test
// (User & Access > Lab Tests & Approvals). The API checks the same rights again (services/labApprovalService.js).
// Opened from a notification with params { test_id } -> that test's details open straight away.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, ScrollView, StyleSheet } from 'react-native';
import { Text, Button } from 'react-native-paper';
import api, { errMsg } from '../../api';
import { useUi } from '../../ui';
import PageToolbar from '../../components/PageToolbar';
import FilterChips from '../../components/FilterChips';
import Badge from '../../components/Badge';
import ModalShell from '../../components/ModalShell';
import FormField from '../../components/FormField';
import { ErrorBox, InfoBox } from '../../components/FormBits';
import DataTable, { CellMain } from '../../components/ui/DataTable';
import ApprovalHistory from '../../components/lab/ApprovalHistory';
import { STATUS_TONE } from '../../components/lab/labStatus';
import useSaveAction from '../../hooks/useSaveAction';
import { COLORS, VIEW } from '../../theme';

const MODULE_NAME = {
  lab_raw: 'Raw Material', lab_pre_cooking: 'Pre-Sensory Cooking', lab_pre_moisture: 'Pre-Sensory Moisture', lab_post_batch_moisture: 'Post-Batch Moisture',
  lab_post_sensory: 'Post-Sensory', lab_post_sensory_moisture: 'Post-Sensory Moisture', lab_after_blend: 'After-Blending',
};
const STATUS_TABS = [
  { value: 'WAITING_APPROVAL', label: 'Waiting for Approval' },
  { value: 'PENDING', label: 'Not submitted yet' },
  { value: 'DECIDED', label: 'Decided (30 days)' },
];
const when = (d) => { if (!d) return '-'; try { return new Date(d).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }); } catch (e) { return String(d); } };
const resultTone = (r) => (r === 'PASS' ? 'ok' : r === 'FAIL' ? 'danger' : 'warn');
const LABEL = { tare_g: 'Tare Weight (g)', raw_g: 'Raw Material Weight (g)', dried_g: 'After Drying Tare (g)', moisture_loss_g: 'Moisture Loss (g)', moisture_pct: 'Moisture %',
  empty_dish_g: 'Empty dish (g)', sample_g: 'Sample (g)', absorbance: 'Absorbance', dilution: 'Dilution', e1: 'Factor', asta_colour: 'ASTA Colour',
  p248: 'P248', p296: 'P296', average: 'Average', heat_value: 'Heat value', curcumin_pct: 'Curcumin %', piperine_pct: 'Piperine %', e1_avg: 'E1% average' };

// flat "label: value" lines of the readings and the calculated results (rows / tables are summarised)
function lines(obj) {
  if (!obj || typeof obj !== 'object') return [];
  return Object.entries(obj).filter(([k, v]) => v !== null && v !== undefined && v !== '' && typeof v !== 'object' && !['submit', 'result', 'observations', 'temperature_c'].includes(k))
    .map(([k, v]) => [LABEL[k] || k.replace(/_/g, ' '), String(v)]);
}

function Detail({ id, onClose, onDecided }) {
  const { toast } = useUi();
  const [t, setT] = useState(null);
  const [loadErr, setLoadErr] = useState('');
  const [mode, setMode] = useState(null);   // 'reject' while the reason box is open
  const [reason, setReason] = useState('');
  const [remarks, setRemarks] = useState('');
  const { run, busy, error, setError } = useSaveAction(toast);
  const load = useCallback(async () => {
    try { setT((await api.get(`/lab-approvals/${id}`)).data.data); setLoadErr(''); } catch (e) { setLoadErr(errMsg(e)); }
  }, [id]);
  useEffect(() => { if (id) { setT(null); setMode(null); setReason(''); setRemarks(''); setError(''); load(); } }, [id, load, setError]);
  if (!id) return null;

  const approve = () => run(() => api.post(`/lab-approvals/${id}/approve`, { remarks: remarks.trim() || undefined }),
    { success: 'Approved', onDone: async () => { await load(); onDecided(); } });
  const reject = () => {
    if (!reason.trim()) { setError('Enter the reason for rejecting'); return; }
    run(() => api.post(`/lab-approvals/${id}/reject`, { remarks: reason.trim() }),
      { success: 'Rejected - the person who entered it has been notified', onDone: async () => { setMode(null); await load(); onDecided(); } });
  };
  const readings = t ? [...lines(t.inputs), ...lines(t.results)] : [];

  return (
    <ModalShell visible={!!id} onDismiss={onClose} busy={busy} icon="clipboard-check-outline" color={VIEW.main} maxWidth={VIEW.lg}
      title={t ? `${t.test_name} · ${t.test_no}` : 'Lab test'} subtitle={t ? (t.material_name || t.product_name || '') : ''} footer={null}>
      {!t && !loadErr && <Text style={s.sub}>Loading...</Text>}
      <ErrorBox text={loadErr} />
      {!!t && (
        <View>
          <View style={s.badges}>
            <Badge tone={STATUS_TONE[t.status]} text={t.status_text} />
            <Badge tone={resultTone(t.result)} text={`Result: ${String(t.result).replace(/_/g, ' ')}`} style={{ marginLeft: 8 }} />
            {Number(t.attempt_no) > 1 && <Badge tone="grey" text={`Attempt ${t.attempt_no}`} style={{ marginLeft: 8 }} />}
          </View>
          <View style={s.grid}>
            {[['Test', t.test_name], ['Reference / Sample', t.reference], ['Material / Product', t.material_name || t.product_name || '-'],
              ['Batch', t.batch_no || '-'], ['Lot / Plan', [t.lot_no, t.plan_no].filter(Boolean).join(' · ') || '-'], ['Test date', when(t.test_date)],
              ['Entered by', t.entered_by || '-'], ['Submitted by', t.submitted_by ? `${t.submitted_by} · ${when(t.submitted_at)}` : '-'],
              ['Decided by', t.approved_by ? `${t.approved_by} · ${when(t.approved_at)}` : '-']].map(([k, v]) => (
              <View key={k} style={s.cell}><Text style={s.k}>{k}</Text><Text style={s.v}>{v}</Text></View>
            ))}
          </View>
          {(readings.length > 0 || t.moisture_pct != null) && (
            <View style={s.box}>
              <Text style={s.h}>Readings and result</Text>
              {readings.map(([k, v]) => <Text key={k} style={s.line}>{`${k}: ${v}`}</Text>)}
              {!readings.length && t.moisture_pct != null && <Text style={s.line}>{`Moisture %: ${t.moisture_pct}`}</Text>}
            </View>
          )}
          {!!t.observations && <View style={s.box}><Text style={s.h}>Observations</Text><Text style={s.line}>{t.observations}</Text></View>}
          {!!t.remarks && <View style={s.box}><Text style={s.h}>Approver remarks</Text><Text style={[s.line, t.status === 'REJECTED' && { color: COLORS.danger }]}>{t.remarks}</Text></View>}
          {!!t.missing && t.status !== 'APPROVED' && <InfoBox text={`Cannot be approved yet: ${t.missing}`} />}
          {t.is_mine && t.status === 'WAITING_APPROVAL' && <InfoBox text="You entered or submitted this test, so another authorised person must decide it." />}

          {(t.can.approve || t.can.reject) && (
            <View style={s.box}>
              <Text style={s.h}>Decision</Text>
              {mode !== 'reject' ? (
                <>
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
          <View style={s.box}>
            <Text style={s.h}>Approval history</Text>
            <ApprovalHistory items={t.history} />
          </View>
        </View>
      )}
    </ModalShell>
  );
}

export default function LabApprovalsScreen({ route, navigation }) {
  const params = (route && route.params) || {};
  const [status, setStatus] = useState('WAITING_APPROVAL');
  const [module, setModule] = useState(params.module || 'ALL');
  const [data, setData] = useState({ items: [], rights: {}, counts: {} });
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [openId, setOpenId] = useState(params.test_id ? Number(params.test_id) : null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await api.get('/lab-approvals', { params: { status, module: module === 'ALL' ? undefined : module } });
      setData(r.data.data); setErr('');
    } catch (e) { setErr(errMsg(e)); } finally { setLoading(false); }
  }, [status, module]);
  useEffect(() => { load(); }, [load]);
  // a new notification tapped while this screen is already open
  useEffect(() => {
    if (params.test_id) setOpenId(Number(params.test_id));
    if (params.module) setModule(params.module);
  }, [params.test_id, params.module]);

  const moduleChips = useMemo(() => [{ value: 'ALL', label: 'All tests' },
    ...Object.keys(data.rights || {}).filter((m) => { const g = data.rights[m]; return g.view || g.approve || g.reject; })
      .map((m) => ({ value: m, label: MODULE_NAME[m] || m, count: status === 'WAITING_APPROVAL' && module === 'ALL' ? data.counts[m] || undefined : undefined }))], [data, status, module]);

  const columns = [
    { key: 'test_no', title: 'Test', flex: 1.5, render: (t) => <CellMain title={t.test_name} sub={`${t.test_no}${Number(t.attempt_no) > 1 ? ` · attempt ${t.attempt_no}` : ''}`} icon="flask-outline" color="#C2410C" /> },
    { key: 'material', title: 'Material / Product', flex: 1.3, render: (t) => t.material_name || t.product_name || '-' },
    { key: 'batch', title: 'Batch / Lot', flex: 1, render: (t) => [t.batch_no, t.lot_no].filter(Boolean).join(' · ') || '-' },
    { key: 'date', title: 'Test date', flex: 1, render: (t) => when(t.test_date) },
    { key: 'by', title: 'Submitted by', flex: 1, render: (t) => t.submitted_by || t.entered_by || '-' },
    { key: 'result', title: 'Result', flex: 0.8, render: (t) => <Badge tone={resultTone(t.result)} text={String(t.result).replace(/_/g, ' ')} /> },
    { key: 'status', title: 'Status', flex: 1.1, render: (t) => <Badge tone={STATUS_TONE[t.status]} text={t.status_text} /> },
  ];

  return (
    <View style={s.wrap}>
      <PageToolbar icon="clipboard-check-outline" title="Lab Approvals" desc="Approve or reject submitted lab tests. Only tests you have the right to see are listed." />
      <FilterChips options={STATUS_TABS} value={status} onChange={setStatus} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <FilterChips options={moduleChips} value={module} onChange={setModule} />
      </ScrollView>
      <DataTable columns={columns} data={data.items} loading={loading} error={err} onRetry={load} onRowPress={(t) => setOpenId(t.id)}
        noun="test" emptyIcon="clipboard-check-outline"
        emptyTitle={status === 'WAITING_APPROVAL' ? 'Nothing is waiting for approval' : 'No tests here'}
        emptyMessage={status === 'WAITING_APPROVAL' ? 'Submitted tests that you can approve appear here.' : undefined}
        refreshing={loading} onRefresh={load}
        card={(t) => ({ icon: 'flask-outline', title: t.test_name, subtitle: `${t.test_no} · ${t.material_name || t.product_name || ''}`,
          meta: [[t.batch_no, t.lot_no].filter(Boolean).join(' · '), `By ${t.submitted_by || t.entered_by || '-'}`].filter(Boolean),
          badges: [<Badge key="s" tone={STATUS_TONE[t.status]} text={t.status_text} />] })} />
      <Detail id={openId} onClose={() => { setOpenId(null); if (params.test_id && navigation && navigation.setParams) navigation.setParams({ test_id: undefined }); }} onDecided={load} />
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: COLORS.bg },
  sub: { fontSize: 12.5, color: COLORS.grey },
  badges: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4 },
  cell: { flexBasis: 200, flexGrow: 1, margin: 4, padding: 10, borderRadius: 10, borderWidth: 1, borderColor: VIEW.border, backgroundColor: VIEW.soft },
  k: { fontSize: 11.5, fontWeight: '600', color: COLORS.grey },
  v: { fontSize: 14, fontWeight: '700', color: COLORS.text, marginTop: 2 },
  box: { borderWidth: 1, borderColor: VIEW.border, borderRadius: 10, padding: 10, marginTop: 10, backgroundColor: '#fff' },
  h: { fontSize: 13, fontWeight: '800', color: VIEW.main, marginBottom: 4 },
  line: { fontSize: 13, color: COLORS.textSoft, marginTop: 2 },
  row: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 6 },
  btn: { marginRight: 8, marginBottom: 4 },
});
