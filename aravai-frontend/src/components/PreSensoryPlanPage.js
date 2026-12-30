// A saved Pre Sensory plan, on the same page as New Pre Sensory Plan (no popup): Sample, Cooking, Moisture, Final approval.
// Pass / Fail is chosen beside the readings. When every test is Pass they are sent for approval together, and the approver approves them all with one button.
// Behind it every lot still has its own Cooking and its own Moisture test: rights, checks and history are the same (the API checks each test).
import React, { useCallback, useEffect, useState } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text, Button, ActivityIndicator } from 'react-native-paper';
import api, { errMsg } from '../api';
import { useAuth } from '../AuthContext';
import { useUi } from '../ui';
import useLayout from '../hooks/useLayout';
import Badge from './Badge';
import ModalShell from './ModalShell';
import { ErrorBox, InfoBox } from './FormBits';
import LabField from './lab/LabField';
import ApprovalHistory from './lab/ApprovalHistory';
import { StepRow, Hold, labStyles as L } from './lab/PurchaseTests';
import { PassFail, MatLine, CookBox, MoistBoxes } from './lab/PreSensoryParts';
import { STATUS_TONE, STATUS_TEXT, planLabStatus, moistureCalc, moistureFields } from './lab/labStatus';
import { COLORS, fmt } from '../theme';

const MOD = { cooking: 'lab_pre_cooking', moisture: 'lab_pre_moisture' };
const KIND = { cooking: 'Cooking', moisture: 'Moisture' };
const startOf = (lab) => ({ obs: lab.observations || '', res: lab.result || 'PENDING',
  w: moistureFields(lab.inputs || (lab.total_weight_g != null ? { tare_g: lab.total_weight_g, raw_g: lab.sample_weight_g, dried_g: lab.final_weight_g } : null)) });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// notice = a message to show first, e.g. what could not be saved while the plan was made
export default function PreSensoryPlanPage({ id, notice, onDismiss, onChanged }) {
  const { can } = useAuth();
  const { toast } = useUi();
  const { isPhone, contentWidth } = useLayout();
  const split = contentWidth >= 900;
  const [p, setP] = useState(null);
  const [form, setForm] = useState({});       // test id -> { obs, res, w } as typed
  const [tab, setTab] = useState(null);
  const [errs, setErrs] = useState({});       // test id -> what is wrong
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [det, setDet] = useState({});         // test id -> approval details (rights, history)
  const [remarks, setRemarks] = useState('');
  const [hist, setHist] = useState(false);
  const [cancel, setCancel] = useState(null); // reason text while cancelling the plan

  const testsOf = (plan) => (plan.items || []).flatMap((it) => it.allocations.flatMap((a) => ['cooking', 'moisture'].filter((k) => a.lab[k] && a.lab[k].test_id)
    .map((k) => ({ kind: k, it, a, lab: a.lab[k], id: a.lab[k].test_id, name: it.allocations.length > 1 ? `${it.material_name} (lot ${a.lot_no})` : it.material_name }))));
  const show = (plan, keep) => {
    const all = testsOf(plan);
    setP(plan);
    setForm((old) => Object.fromEntries(all.map((t) => [t.id, (keep && keep.includes(t.id) && old[t.id]) || startOf(t.lab)])));   // keep = typed values that are not saved yet
    return all;
  };
  const load = useCallback(async (keep) => {
    const plan = (await api.get(`/prebatch/${id}`)).data.data;
    return show(plan, keep);
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!id) return;
    setP(null); setForm({}); setErrs({}); setErr(notice || ''); setDet({}); setRemarks(''); setHist(false); setCancel(null); setTab(null);
    load().then((all) => {
      const todo = (k) => all.some((t) => t.kind === k && (t.lab.rejected || t.lab.result !== 'PASS'));
      setTab(todo('cooking') ? 'cooking' : todo('moisture') ? 'moisture' : 'final');
    }).catch((e) => setErr(errMsg(e)));
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  // the approval step needs each test's rights (may this person approve / reject it) and its history
  const version = p ? testsOf(p).map((t) => `${t.id}${t.lab.result}${t.lab.submit_state}${t.lab.approved_at}`).join() : '';
  useEffect(() => {
    if (tab !== 'final' || !p) return undefined;
    let live = true;
    Promise.all(testsOf(p).map((t) => api.get(`/lab-approvals/${t.id}`).then((r) => [t.id, r.data.data]).catch(() => null)))
      .then((l) => { if (live) setDet(Object.fromEntries(l.filter(Boolean))); });
    return () => { live = false; };
  }, [tab, version]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!id) return null;

  const tests = p ? testsOf(p) : [];
  const open = !!p && p.status === 'OPEN';
  const statusOf = (t) => planLabStatus(t.lab);
  const editable = (t) => open && !t.lab.approved_at && statusOf(t) !== 'WAITING_APPROVAL' && t.lab.result !== 'FAIL' && can(MOD[t.kind], 'create');
  const val = (t) => form[t.id] || startOf(t.lab);
  const dirty = tests.filter((t) => editable(t) && !same(val(t), startOf(t.lab)));
  const pctOf = (t) => { const c = moistureCalc(val(t).w); return c.result ? c.result.moisture_pct : null; };
  const patch = (t, x) => { setForm((f) => ({ ...f, [t.id]: { ...val(t), ...x } })); if (errs[t.id]) setErrs((e) => ({ ...e, [t.id]: undefined })); };
  const drafts = tests.filter((t) => t.lab.not_submitted && can(MOD[t.kind], 'create'));
  const passNow = (t) => (editable(t) ? val(t).res === 'PASS' : t.lab.result === 'PASS' && !t.lab.rejected);
  const allPass = tests.length > 0 && tests.every(passNow);
  const send = allPass && (dirty.length > 0 || drafts.length > 0);   // everything is Pass: Save also sends all of it for approval

  // several tests one after the other; stops at the first problem, says which test it was, and shows what is really saved
  const each = async (key, list, fn, done) => {
    setBusy(key); setErr('');
    const ok = []; let failed = '';
    for (const t of list) {
      try { await fn(t); ok.push(t.id); } catch (e) { failed = `${t.name}, ${KIND[t.kind]}: ${errMsg(e)}`; setErrs((x) => ({ ...x, [t.id]: errMsg(e) })); break; }   // eslint-disable-line no-await-in-loop, no-loop-func
    }
    try { await load(dirty.map((t) => t.id).filter((x) => !ok.includes(x))); } catch (e) { failed = failed || errMsg(e); }
    if (onChanged) onChanged();
    setBusy('');
    if (failed) { setErr(failed); return false; }
    if (done) toast(done);
    return true;
  };
  const save = async () => {
    const e = {};
    dirty.forEach((t) => {
      const x = val(t);
      if (t.kind === 'cooking' && x.res === 'PASS' && !x.obs.trim()) e[t.id] = 'Write the cooking observations first';
      if (t.kind === 'moisture') { const c = moistureCalc(x.w); if (c.error) e[t.id] = c.error; else if (!c.result && ['PASS', 'FAIL'].includes(x.res)) e[t.id] = 'Enter the three weights first'; }
    });
    setErrs(e);
    const first = dirty.find((t) => e[t.id]);
    if (first) { setTab(first.kind); setErr(`${first.name}: ${e[first.id]}`); return; }
    const list = [...dirty, ...(send ? drafts.filter((t) => !dirty.includes(t)) : [])];
    const ok = await each('SAVE', list, (t) => {
      if (!dirty.includes(t)) return api.post(`/lab-approvals/${t.id}/submit`);
      const x = val(t);
      return api.put(`/lab-tests/${t.id}/results`, { ...(t.kind === 'moisture' ? x.w : {}), observations: x.obs, result: x.res, submit: send });
    }, send ? 'Saved and sent for approval' : 'Saved');
    if (!ok) return;
    if (send) setTab('final');
    else if (tab === 'cooking' && tests.filter((t) => t.kind === 'cooking').every((t) => val(t).res !== 'PENDING') && tests.some((t) => t.kind === 'moisture')) setTab('moisture');
  };
  const one = (key, fn, msg) => async () => {
    setBusy(key); setErr('');
    try { await fn(); await load(dirty.map((t) => t.id)); if (onChanged) onChanged(); toast(msg); setCancel(null); } catch (e) { setErr(errMsg(e)); }
    setBusy('');
  };
  const retest = (t) => one(`R${t.id}`, () => api.post(`/lab-tests/${t.id}/retest`, {}), 'Retest started');
  const takeSample = (t) => one(`S${t.id}`, () => api.post(`/prebatch/allocations/${t.a.id}/sample`, {}), 'Sample taken out of stock');
  const toApprove = tests.filter((t) => statusOf(t) === 'WAITING_APPROVAL' && det[t.id] && det[t.id].can && det[t.id].can.approve);
  const toReject = (t) => statusOf(t) === 'WAITING_APPROVAL' && det[t.id] && det[t.id].can && det[t.id].can.reject;
  const approveAll = () => each('APPROVE', toApprove, (t) => api.post(`/lab-approvals/${t.id}/approve`, { remarks: remarks.trim() || undefined }), 'Approved').then((ok) => ok && setRemarks(''));
  const reject = (t) => {
    if (!remarks.trim()) { setErr('Type the reason in Remarks, then press Reject'); return; }
    each(`X${t.id}`, [t], () => api.post(`/lab-approvals/${t.id}/reject`, { remarks: remarks.trim() }), 'Rejected, the lab has to retest').then((ok) => ok && setRemarks(''));
  };

  const kinds = ['cooking', 'moisture'].filter((k) => tests.some((t) => t.kind === k));
  const steps = ['sample', ...kinds, 'final'];
  const idx = Math.max(steps.indexOf(tab), 0);
  const of = (k) => tests.filter((t) => t.kind === k);
  const stateOf = (list) => (list.some((t) => t.lab.rejected || t.lab.result === 'FAIL') ? 'FAIL' : list.length && list.every((t) => t.lab.result === 'PASS') ? 'PASS' : 'PENDING');
  const approved = tests.filter((t) => statusOf(t) === 'APPROVED').length;
  const waiting = tests.filter((t) => statusOf(t) === 'WAITING_APPROVAL').length;
  const taken = tests.filter((t) => t.kind === 'cooking').every((t) => t.a.sample_status === 'COLLECTED');
  const NAME = { sample: 'Sample', cooking: 'Cooking process', moisture: 'Moisture check', final: 'Final approval' };
  const INFO = {
    sample: { state: taken ? 'PASS' : 'PENDING', text: taken ? 'Taken' : 'New sample needed' },
    final: { state: tests.some((t) => t.lab.rejected) ? 'FAIL' : tests.length && approved === tests.length ? 'PASS' : 'PENDING',
      text: tests.length && approved === tests.length ? 'Approved' : tests.some((t) => t.lab.rejected) ? 'Rejected, retest needed' : waiting ? 'Waiting for approval' : 'After all are Pass' },
    ...Object.fromEntries(kinds.map((k) => { const l = of(k); const st = stateOf(l); return [k, { state: st, text: st === 'PASS' ? 'Pass' : st === 'FAIL' ? 'Failed, retest' : `${l.filter((t) => t.lab.result === 'PASS').length} of ${l.length} passed` }]; })),
  };

  const side = !!p && (
    <View style={split ? L.side : { marginBottom: 14 }}>
      <View style={split ? null : L.stWrap} accessibilityRole="tablist">
        {steps.map((k, i) => <StepRow key={k} no={i + 1} name={NAME[k]} text={INFO[k].text} state={INFO[k].state} small={!split} on={steps[idx] === k} onPress={() => { setErr(''); setTab(k); }} />)}
      </View>
      {open && can('prebatch', 'edit') && (cancel === null
        ? <Button compact mode="text" textColor={COLORS.danger} disabled={!!busy} onPress={() => setCancel('')} style={{ alignSelf: 'flex-start', marginTop: 4 }}>Cancel plan</Button>
        : (
          <View style={s.cancel}>
            <LabField label="Reason for cancelling *" value={cancel} onChangeText={setCancel} maxLength={255} style={{ marginBottom: 8 }} />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button compact mode="contained" buttonColor={COLORS.danger} loading={busy === 'CANCEL'} disabled={!!busy || !cancel.trim()} onPress={one('CANCEL', () => api.post(`/prebatch/${id}/cancel`, { reason: cancel.trim() }), 'Plan cancelled')} style={{ borderRadius: 9 }}>Cancel plan</Button>
              <Button compact mode="text" disabled={!!busy} onPress={() => setCancel(null)}>Back</Button>
            </View>
          </View>
        ))}
    </View>
  );

  const actions = (t) => {
    const st = statusOf(t);
    const again = open && (t.lab.rejected || t.lab.result === 'FAIL' || t.lab.result === 'HOLD') && st !== 'WAITING_APPROVAL' && can(MOD[t.kind], 'edit');
    const needSample = t.kind === 'cooking' && open && !t.lab.approved_at && t.a.sample_status !== 'COLLECTED' && (can('prebatch', 'create') || can(MOD.cooking, 'create'));
    if (!again && !needSample) return null;
    return (
      <View style={s.act}>
        {needSample && <Button mode="contained" icon="test-tube" buttonColor={COLORS.primary} loading={busy === `S${t.id}`} disabled={!!busy} onPress={takeSample(t)} style={{ borderRadius: 10 }}>{`Take ${Number(t.lab.attempt_no) > 1 ? 'a new sample' : 'the sample'} (${fmt(t.it.sample_qty)} ${t.it.sample_unit === 'GRAM' ? 'g' : 'kg'})`}</Button>}
        {again && <Button mode="outlined" icon="refresh" loading={busy === `R${t.id}`} disabled={!!busy} onPress={retest(t)} style={{ borderRadius: 10 }}>Retest</Button>}
      </View>
    );
  };
  const lineOf = (t, i, list) => {
    const x = val(t); const ed = editable(t); const st = statusOf(t);
    const note = t.lab.rejected ? `Rejected${t.lab.remarks ? `: ${t.lab.remarks}` : ''}` : t.lab.result === 'HOLD' && ed && x.res === 'HOLD' ? 'On hold. Choose Pass or Fail.' : '';
    return (
      <MatLine key={t.id} name={t.it.material_name} isPhone={isPhone} last={i === list.length - 1} state={t.lab.rejected ? 'FAIL' : x.res} error={errs[t.id] || (t.kind === 'moisture' && ed && moistureCalc(x.w).error) || note}
        sub={[t.it.allocations.length > 1 && `Lot ${t.a.lot_no}`, Number(t.lab.attempt_no) > 1 && `Attempt ${t.lab.attempt_no}`, ['APPROVED', 'WAITING_APPROVAL'].includes(st) && STATUS_TEXT[st]].filter(Boolean).join(' · ') || t.it.material_code}>
        {t.kind === 'cooking'
          ? <CookBox name={t.name} value={x.obs} onChange={(v) => patch(t, { obs: v })} isPhone={isPhone} editable={ed} />
          : <MoistBoxes name={t.name} value={x.w} set={(k) => (v) => patch(t, { w: { ...x.w, [k]: v } })} pct={ed ? pctOf(t) : t.lab.moisture_pct} isPhone={isPhone} editable={ed} />}
        <PassFail name={`${t.name} ${KIND[t.kind]}`} value={x.res} disabled={!ed} onChange={(v) => patch(t, { res: v })} />
        {actions(t)}
      </MatLine>
    );
  };

  const sampleStep = () => (
    <View style={L.card}>
      {of('cooking').map((t, i, l) => (
        <View key={t.id} style={[L.sum, i === l.length - 1 && { borderBottomWidth: 0 }]}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={L.sumT}>{t.it.material_name}</Text>
            <Text style={L.bigF}>{[`Lot ${t.a.lot_no}`, t.a.grn_no].filter(Boolean).join(' · ')}</Text>
            {!t.a.stock_ok && open && <Text style={[L.bigF, { color: COLORS.danger, fontWeight: '700' }]}>{`Only ${fmt(t.a.remaining_qty)} ${String(t.it.unit).toLowerCase()} left in this lot`}</Text>}
          </View>
          {t.a.sample ? <Text style={[L.sumV, { marginRight: 0 }]}>{`${fmt(t.a.sample.qty)} ${t.a.sample.unit === 'GRAM' ? 'g' : 'kg'} taken`}</Text> : actions(t)}
        </View>
      ))}
    </View>
  );
  const finalStep = () => {
    const mine = tests.some((t) => det[t.id] && det[t.id].is_mine && statusOf(t) === 'WAITING_APPROVAL' && !toApprove.includes(t));
    const notYet = tests.filter((t) => t.lab.result !== 'PASS' || t.lab.rejected);
    const decide = toApprove.length > 0 || tests.some(toReject);
    return (
      <View>
        <View style={[L.card, { paddingVertical: 4 }]}>
          {tests.map((t, i) => (
            <View key={t.id} style={[L.sum, { flexWrap: 'wrap', gap: 8 }, i === tests.length - 1 && { borderBottomWidth: 0 }]}>
              <Pressable onPress={() => setTab(t.kind)} accessibilityRole="button" accessibilityLabel={`Open ${KIND[t.kind]} of ${t.name}`} style={{ flex: 1, minWidth: 170 }}>
                <Text style={L.sumT}>{`${t.name} · ${KIND[t.kind]}`}</Text>
                {!!t.lab.observations && <Text style={L.bigF} numberOfLines={2}>{t.lab.observations}</Text>}
              </Pressable>
              {t.kind === 'moisture' && t.lab.moisture_pct != null && <Text style={[L.sumV, { marginHorizontal: 0 }]}>{`${t.lab.moisture_pct} %`}</Text>}
              <View><Badge tone={t.lab.result === 'PASS' ? 'ok' : t.lab.result === 'FAIL' ? 'danger' : 'warn'} text={t.lab.result === 'PENDING' ? 'To do' : t.lab.result.charAt(0) + t.lab.result.slice(1).toLowerCase()} /></View>
              {t.lab.result === 'PASS' && <View><Badge tone={STATUS_TONE[statusOf(t)]} text={statusOf(t) === 'PENDING' ? 'Not sent' : STATUS_TEXT[statusOf(t)]} /></View>}
              {toReject(t) && <Button compact mode="text" textColor={COLORS.danger} loading={busy === `X${t.id}`} disabled={!!busy} onPress={() => reject(t)} accessibilityLabel={`Reject ${KIND[t.kind]} of ${t.name}`}>Reject</Button>}
            </View>
          ))}
        </View>
        {p.ready && <InfoBox tone="ok" text="Everything is approved. This plan can be used in Batching." />}
        {open && notYet.length > 0 && <InfoBox text={`Still to pass: ${notYet.map((t) => `${t.name} (${KIND[t.kind]})`).join(', ')}`} />}
        {mine && <InfoBox text="Sent for approval. You entered these tests, so another authorised person has to approve them." />}
        {decide && (
          <View style={[L.card, { paddingTop: 14, paddingBottom: 16 }]}>
            <LabField label="Remarks (needed only to reject)" value={remarks} onChangeText={setRemarks} maxLength={255} />
            {toApprove.length > 0 && <Button mode="contained" icon="check-circle-outline" buttonColor={COLORS.green} loading={busy === 'APPROVE'} disabled={!!busy} onPress={approveAll} style={{ alignSelf: 'flex-start', borderRadius: 10 }} contentStyle={{ height: 46 }} labelStyle={L.saveT}>{toApprove.length > 1 ? `Approve all ${toApprove.length}` : 'Approve'}</Button>}
          </View>
        )}
        <Button compact mode="text" icon={hist ? 'chevron-up' : 'history'} onPress={() => setHist((x) => !x)} style={{ alignSelf: 'flex-start' }}>{hist ? 'Hide history' : 'History'}</Button>
        {hist && tests.filter((t) => det[t.id]).map((t) => (
          <View key={t.id} style={{ marginBottom: 10 }}>
            <Text style={L.sumT}>{`${t.name} · ${KIND[t.kind]}`}</Text>
            <ApprovalHistory items={det[t.id].history} />
          </View>
        ))}
      </View>
    );
  };

  const k = steps[idx];
  const body = (
    <View style={split && { flexDirection: 'row', alignItems: 'flex-start' }}>
      {!p && !err && <View style={{ flex: 1, alignItems: 'center', padding: 40 }}><ActivityIndicator color={COLORS.primary} /></View>}
      {side}
      {!!p && !!tab && (
        <View style={split ? { flex: 1, minWidth: 0, marginLeft: 18 } : null}>
          <Text style={L.title}>{`${idx + 1}. ${NAME[k]}`}</Text>
          {p.status !== 'OPEN' && <InfoBox text={p.status === 'USED' ? `Used in batch ${p.batch_no || ''}` : 'This plan is cancelled'} />}
          {k === 'sample' ? sampleStep() : k === 'final' ? finalStep() : <View style={L.card}>{of(k).map(lineOf)}</View>}
        </View>
      )}
    </View>
  );
  const next = steps[idx + 1];
  const footer = (
    <View style={{ flex: 1 }}>
      {!!err && <View style={{ marginTop: -12, marginBottom: 12 }}><ErrorBox text={err} /></View>}
      <View style={[L.foot, isPhone && { flexWrap: 'wrap', gap: 8 }]}>
        {!isPhone && !!p && <Text style={L.footT}>{`${tests.filter((t) => t.lab.result === 'PASS' && !t.lab.rejected).length} of ${tests.length} passed`}</Text>}
        <View style={{ flex: 1 }} />
        {idx > 0
          ? <Button mode="outlined" icon="arrow-left" disabled={!!busy} onPress={() => { setErr(''); setTab(steps[idx - 1]); }} style={L.back} contentStyle={{ height: 44 }}>Back</Button>
          : <Button mode="outlined" disabled={!!busy} onPress={onDismiss} style={L.back} contentStyle={{ height: 44 }}>Close</Button>}
        {!!next && <Button mode="outlined" icon="arrow-right" disabled={!!busy} onPress={() => { setErr(''); setTab(next); }} style={L.back} contentStyle={{ height: 44, flexDirection: 'row-reverse' }}>{isPhone ? 'Next' : `Next: ${NAME[next]}`}</Button>}
        {(dirty.length > 0 || send) && (
          <Button mode="contained" icon={send ? 'send-check-outline' : 'content-save-check-outline'} buttonColor={COLORS.primary} loading={busy === 'SAVE'} disabled={!!busy} onPress={save} style={[L.save, isPhone && { flexGrow: 1 }]} contentStyle={{ height: 44 }} labelStyle={L.saveT}>
            {send ? (dirty.length ? 'Save and send for approval' : 'Send for approval') : 'Save'}
          </Button>
        )}
      </View>
    </View>
  );
  return (
    <ModalShell page visible onDismiss={onDismiss} busy={!!busy} title={p ? p.product_name : 'Pre Sensory plan'}
      subtitle={p ? [p.plan_no, `${p.recipe_no || ''}${p.version_no ? ` v${p.version_no}` : ''}`, p.notes].filter(Boolean).join('  ·  ') : ''} footer={<Hold node={footer} />}>
      <Hold node={body} />
    </ModalShell>
  );
}

const s = StyleSheet.create({
  act: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginBottom: 14, alignSelf: 'flex-end' },
  cancel: { borderTopWidth: 1, borderTopColor: COLORS.border, paddingTop: 12, marginTop: 6 },
});
