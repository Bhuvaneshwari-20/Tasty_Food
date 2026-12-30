// ONE approval for several lab tests: the list of tests with their result, "Send for approval", "Approve all", and Reject for a single test.
// Every test keeps its own record, rights and history on the server; the buttons here only save pressing the same thing for each test.
// tests: [{ id, key, name, value, note, result, status: PENDING | WAITING_APPROVAL | APPROVED | REJECTED }]   (id = null: not saved yet)
import React, { useEffect, useState } from 'react';
import { View, Pressable } from 'react-native';
import { Text, Button } from 'react-native-paper';
import api, { errMsg } from '../../api';
import { useUi } from '../../ui';
import Badge from '../Badge';
import { ErrorBox, InfoBox } from '../FormBits';
import LabField from './LabField';
import ApprovalHistory from './ApprovalHistory';
import { STATUS_TONE, STATUS_TEXT } from './labStatus';
import { labStyles as L } from './PurchaseTests';
import { COLORS } from '../../theme';

const WORD = { PASS: ['Pass', 'ok'], FAIL: ['Fail', 'danger'], HOLD: ['On hold', 'warn'] };

export default function TestsApproval({ tests, onOpen, onChanged }) {
  const { toast } = useUi();
  const [det, setDet] = useState({});      // test id -> rights and history
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [hist, setHist] = useState(false);
  const version = tests.map((t) => `${t.id}${t.result}${t.status}`).join();
  useEffect(() => {
    let live = true;
    Promise.all(tests.filter((t) => t.id).map((t) => api.get(`/lab-approvals/${t.id}`).then((r) => [t.id, r.data.data]).catch(() => null)))
      .then((l) => { if (live) setDet(Object.fromEntries(l.filter(Boolean))); });
    return () => { live = false; };
  }, [version]); // eslint-disable-line react-hooks/exhaustive-deps

  const may = (t, what) => !!(t.id && det[t.id] && det[t.id].can && det[t.id].can[what]);
  const waiting = (t) => t.status === 'WAITING_APPROVAL';
  const left = tests.filter((t) => t.result !== 'PASS' || t.status === 'REJECTED');
  const drafts = tests.filter((t) => t.result === 'PASS' && t.status === 'PENDING' && may(t, 'submit'));
  const toApprove = tests.filter((t) => waiting(t) && may(t, 'approve'));
  const canReject = (t) => waiting(t) && may(t, 'reject');
  const mine = tests.some((t) => waiting(t) && det[t.id] && det[t.id].is_mine && !may(t, 'approve'));

  // one after the other; stops at the first problem and says which test it was
  const each = async (key, list, fn, done) => {
    setBusy(key); setErr('');
    let failed = '';
    for (const t of list) {
      try { await fn(t); } catch (e) { failed = `${t.name}: ${errMsg(e)}`; break; }   // eslint-disable-line no-await-in-loop
    }
    await onChanged();
    setBusy('');
    if (failed) setErr(failed); else { toast(done); setRemarks(''); }
  };
  const reject = (t) => {
    if (!remarks.trim()) { setErr('Type the reason in Remarks, then press Reject'); return; }
    each(`X${t.id}`, [t], () => api.post(`/lab-approvals/${t.id}/reject`, { remarks: remarks.trim() }), 'Rejected, the lab has to retest');
  };

  return (
    <View>
      <View style={[L.card, { paddingVertical: 4 }]}>
        {tests.map((t, i) => {
          const [word, tone] = WORD[t.result] || ['To do', 'warn'];
          return (
            <View key={t.key} style={[L.sum, { flexWrap: 'wrap', gap: 8 }, i === tests.length - 1 && { borderBottomWidth: 0 }]}>
              <Pressable onPress={() => onOpen(t.key)} accessibilityRole="button" accessibilityLabel={`Open ${t.name}`} style={{ flex: 1, minWidth: 160 }}>
                <Text style={L.sumT}>{t.name}</Text>
                {!!t.note && <Text style={L.bigF} numberOfLines={2}>{t.note}</Text>}
              </Pressable>
              {!!t.value && <Text style={[L.sumV, { marginHorizontal: 0 }]}>{t.value}</Text>}
              <View><Badge tone={tone} text={word} /></View>
              {t.result === 'PASS' && <View><Badge tone={STATUS_TONE[t.status]} text={t.status === 'PENDING' ? 'Not sent' : STATUS_TEXT[t.status]} /></View>}
              {canReject(t) && <Button compact mode="text" textColor={COLORS.danger} loading={busy === `X${t.id}`} disabled={!!busy} onPress={() => reject(t)} accessibilityLabel={`Reject ${t.name}`}>Reject</Button>}
            </View>
          );
        })}
      </View>
      {left.length > 0 && <InfoBox text={`Still to pass: ${left.map((t) => t.name).join(', ')}`} />}
      {mine && <InfoBox text="Sent for approval. You entered these tests, so another authorised person has to approve them." />}
      {(toApprove.length > 0 || tests.some(canReject)) && (
        <View style={[L.card, { paddingTop: 14, paddingBottom: 16 }]}>
          <LabField label="Remarks (needed only to reject)" value={remarks} onChangeText={setRemarks} maxLength={255} />
          {toApprove.length > 0 && (
            <Button mode="contained" icon="check-circle-outline" buttonColor={COLORS.green} loading={busy === 'APPROVE'} disabled={!!busy} style={{ alignSelf: 'flex-start', borderRadius: 10 }} contentStyle={{ height: 46 }} labelStyle={L.saveT}
              onPress={() => each('APPROVE', toApprove, (t) => api.post(`/lab-approvals/${t.id}/approve`, { remarks: remarks.trim() || undefined }), 'Approved')}>{toApprove.length > 1 ? `Approve all ${toApprove.length}` : 'Approve'}</Button>
          )}
        </View>
      )}
      {drafts.length > 0 && !left.length && (
        <Button mode="contained" icon="send-check-outline" buttonColor={COLORS.green} loading={busy === 'SEND'} disabled={!!busy} style={{ alignSelf: 'flex-start', borderRadius: 10, marginBottom: 6 }} contentStyle={{ height: 46 }} labelStyle={L.saveT}
          onPress={() => each('SEND', drafts, (t) => api.post(`/lab-approvals/${t.id}/submit`), 'Sent for approval')}>Send for approval</Button>
      )}
      <ErrorBox text={err} />
      <Button compact mode="text" icon={hist ? 'chevron-up' : 'history'} onPress={() => setHist((x) => !x)} style={{ alignSelf: 'flex-start' }}>{hist ? 'Hide history' : 'History'}</Button>
      {hist && tests.filter((t) => t.id && det[t.id]).map((t) => (
        <View key={t.key} style={{ marginBottom: 10 }}>
          <Text style={L.sumT}>{t.name}</Text>
          <ApprovalHistory items={det[t.id].history} />
        </View>
      ))}
    </View>
  );
}
