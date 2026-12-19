import React, { useCallback, useEffect, useState } from 'react';
import { View, TextInput, Pressable } from 'react-native';
import { Text, Button } from 'react-native-paper';
import api, { errMsg } from '../api';
import { useAuth } from '../AuthContext';
import ModalShell from './ModalShell';
import Badge from './Badge';
import { ErrorBox } from './FormBits';
import { COLORS, fmt } from '../theme';
import ApprovalPanel from './lab/ApprovalPanel';

const TEXT = { SAMPLE_PENDING: 'Sample not collected', PENDING: 'Lab test pending', NOT_SUBMITTED: 'PASS saved · not submitted', AWAITING_APPROVAL: 'PASS · waiting for approval', FAIL: 'FAIL', HOLD: 'HOLD', REJECTED: 'Approval rejected', PASS: 'PASS · approved' };
const TONE = { PASS: 'ok', FAIL: 'danger', REJECTED: 'danger' };
const num = (t) => { const x = String(t).replace(/[^0-9.]/g, ''); const i = x.indexOf('.'); return i === -1 ? x : x.slice(0, i + 1) + x.slice(i + 1).replace(/\./g, ''); };

// Lab sample (taken out of the batched quantity) + lab test status of every material of a batch
export default function BatchLabModal({ visible, batchId, onDismiss, onChanged, onOpenTests }) {
  const { can } = useAuth();
  const [d, setD] = useState(null);
  const [inp, setInp] = useState({});
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const load = useCallback(async () => {
    try { setD((await api.get(`/batch-lab/batch/${batchId}`)).data.data); setErr(''); } catch (e) { setErr(errMsg(e)); }
  }, [batchId]);
  useEffect(() => { if (visible) { setD(null); setInp({}); load(); } }, [visible, load]);
  if (!visible) return null;
  const set = (id, p) => setInp((x) => ({ ...x, [id]: { unit: 'GRAM', ...(x[id] || {}), ...p } }));
  const run = async (key, fn) => { setBusy(key); setErr(''); try { await fn(); await load(); onChanged && onChanged(); } catch (e) { setErr(errMsg(e)); } setBusy(''); };

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} icon="flask-outline" maxWidth={720} title="Lab sample & test"
      subtitle={d ? `${d.batch.batch_no} · ${d.ready ? 'Approved, Filtering / Roasting can start' : 'Filtering / Roasting wait for every material'}` : ''}>
      <View>
        {!d && !err && <Text style={{ color: COLORS.grey }}>Loading...</Text>}
        {!!d && d.items.map((i) => {
          const x = inp[i.detail_id] || { unit: 'GRAM', qty: '' };
          return (
            <View key={i.detail_id} style={{ borderBottomWidth: 1, borderBottomColor: COLORS.line, paddingVertical: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={{ flex: 1, fontWeight: '800', color: COLORS.text }}>{i.material_name}</Text>
                <Badge tone={TONE[i.state] || 'warn'} text={TEXT[i.state]} />
              </View>
              <Text style={{ fontSize: 12.5, fontWeight: '600', color: COLORS.grey, marginTop: 3 }}>
                {`Batched ${fmt(i.batched_kg)} kg · Sample ${i.sample_qty == null ? '-' : `${fmt(i.sample_qty)} ${i.sample_unit === 'GRAM' ? 'g' : 'kg'}`} · Available for Filtering ${fmt(i.remaining_kg)} kg`}
              </Text>
              {!!i.collected_at && <Text style={{ fontSize: 12, color: COLORS.grey }}>{`Collected by ${i.collected_by_name} · ${String(i.collected_at).replace('T', ' ').slice(0, 16)}${i.source_lots ? ` · lot ${i.source_lots}` : ''}`}</Text>}
              {i.state === 'SAMPLE_PENDING' && (can('lab_test', 'create') || can('lab_post_batch_moisture', 'create')) && (
                <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 8 }}>
                  <TextInput value={x.qty || ''} onChangeText={(t) => set(i.detail_id, { qty: num(t) })} placeholder="Sample qty" keyboardType="decimal-pad" textAlign="center"
                    style={{ width: 110, height: 40, borderWidth: 1, borderColor: '#E3D3C8', borderRadius: 8, backgroundColor: '#fff', fontWeight: '700' }} />
                  <Pressable onPress={() => set(i.detail_id, { unit: x.unit === 'GRAM' ? 'KG' : 'GRAM' })} style={{ marginHorizontal: 8, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, backgroundColor: COLORS.primarySoft }}>
                    <Text style={{ fontWeight: '800', color: COLORS.primary }}>{x.unit === 'GRAM' ? 'g' : 'kg'}</Text>
                  </Pressable>
                  <Button mode="contained" compact buttonColor={COLORS.green} loading={busy === `s${i.detail_id}`} disabled={!!busy || !(Number(x.qty) > 0)}
                    onPress={() => run(`s${i.detail_id}`, () => api.post(`/batch-lab/details/${i.detail_id}/sample`, { sample_qty: x.qty, sample_unit: x.unit }))}>Sample collected</Button>
                </View>
              )}
              {['PENDING', 'NOT_SUBMITTED', 'FAIL', 'HOLD', 'REJECTED'].includes(i.state) && !!i.test_no && (
                <Pressable onPress={onOpenTests} style={{ marginTop: 6 }}><Text style={{ color: COLORS.primary, fontWeight: '800' }}>{`Enter / retest results: ${i.test_no} (Lab Testing & QC)`}</Text></Pressable>
              )}
              {i.state === 'AWAITING_APPROVAL' && (
                <ApprovalPanel testId={i.test_id} title="Post-Batch Moisture approval" version={`${i.state}|${i.attempt_no}`} onChanged={load} />
              )}
              {i.state === 'REJECTED' && !!i.qc_remarks && <Text style={{ fontSize: 12.5, fontWeight: '700', color: COLORS.danger, marginTop: 6 }}>{`Rejected: ${i.qc_remarks}. Retest it in Lab Testing.`}</Text>}
            </View>
          );
        })}
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}