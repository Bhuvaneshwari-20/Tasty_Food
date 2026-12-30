// Moisture Test of one batch, on the same page as Pre Sensory Process: Sample, Moisture check, Final approval, with every raw material of the batch together.
// id = the batch; id null = New Moisture Test, the batch is chosen here first.
// Behind it every material still has its own sample and its own test: rights, checks and history are the same (the API checks each test).
import React, { useEffect, useState } from 'react';
import { View, Pressable, TextInput, StyleSheet } from 'react-native';
import { Text, Button, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../../api';
import { useAuth, LAB_MODULES } from '../../AuthContext';
import { useUi } from '../../ui';
import useLayout from '../../hooks/useLayout';
import Badge from '../Badge';
import ModalShell from '../ModalShell';
import SelectField from '../SelectField';
import DateField from '../DateField';
import TimeField from '../TimeField';
import { ErrorBox, InfoBox } from '../FormBits';
import LabField from './LabField';
import ApprovalHistory from './ApprovalHistory';
import { StepRow, Hold, labStyles as L } from './PurchaseTests';
import { PassFail, MatLine, MoistBoxes } from './PreSensoryParts';
import { moistureCalc, moistureFields } from './labStatus';
import { COLORS, fmt } from '../../theme';

const STATE = { NOT_COLLECTED: ['grey', 'Sample not taken'], TO_TEST: ['warn', 'To do'], NOT_SENT: ['warn', 'Not sent'], HOLD: ['warn', 'On hold'], WAITING_APPROVAL: ['info', 'Waiting for approval'],
  APPROVED: ['ok', 'Approved'], FAILED: ['danger', 'Failed'], REJECTED: ['danger', 'Rejected'] };
const DRY_HOURS = 2;   // end = start + 2 hours
const DEFAULT_G = '11';
const numeric = (t) => { const x = String(t).replace(/[^0-9.]/g, ''); const i = x.indexOf('.'); return i === -1 ? x : x.slice(0, i + 1) + x.slice(i + 1).replace(/\./g, ''); };
const p2 = (n) => String(n).padStart(2, '0');
const stamp = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
const timeOf = (x) => { const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})/.exec(String(x || '')); return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) : null; };
const endOf = (x) => { const d = timeOf(x); if (!d) return ''; d.setHours(d.getHours() + DRY_HOURS); return stamp(d); };
const leftText = (end) => { const d = timeOf(end); if (!d) return ''; const m = Math.round((d.getTime() - Date.now()) / 60000); return m <= 0 ? 'Oven time over' : m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min left` : `${m} min left`; };
const dmy = (x) => String(x || '').slice(0, 10).split('-').reverse().join('-');
const startOf = (m) => ({ res: m.result || 'PENDING', w: moistureFields(m.inputs) });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const typed = (w) => ['tare_g', 'raw_g', 'dried_g'].some((k) => String(w[k] || '').trim());

export default function MoistureBatchPage({ id: given, onDismiss, onChanged }) {
  const { can } = useAuth();
  const { toast } = useUi();
  const { isPhone, contentWidth } = useLayout();
  const split = contentWidth >= 900;
  const [id, setId] = useState(given);
  const [choices, setChoices] = useState([]);   // New Moisture Test: batches with a sample still to take
  const [b, setB] = useState(null);
  const [grams, setGrams] = useState({});       // batching_detail_id -> grams typed (nothing typed = 11 g, empty = not taken now)
  const [form, setForm] = useState({});         // batching_detail_id -> { res, w } as typed
  const [oven, setOven] = useState({ temp: '135', start: '', touched: false });   // one oven run for the batch
  const [tab, setTab] = useState('sample');
  const [errs, setErrs] = useState({});
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [det, setDet] = useState({});           // test id -> approval rights and history
  const [remarks, setRemarks] = useState('');
  const [hist, setHist] = useState(false);

  const key = (m) => m.batching_detail_id;
  // keep = materials whose typed values are not saved yet
  const load = async (keep) => {
    const x = (await api.get(`/lab-samples/moisture-batches/${id}`)).data.data;
    setB(x);
    setForm((old) => Object.fromEntries(x.materials.map((m) => [key(m), (keep && keep.includes(key(m)) && old[key(m)]) || startOf(m)])));
    return x;
  };
  useEffect(() => {
    if (given) return;
    api.get('/lab-samples/moisture-batches', { params: { view: 'open', limit: 100 } })
      .then((r) => setChoices(r.data.data.items.filter((x) => x.materials.some((m) => m.can_collect)).map((x) => ({ value: x.batch_id, label: `${x.batch_no} - ${x.product_name}` }))))
      .catch((e) => setErr(errMsg(e)));
  }, [given]);
  useEffect(() => {
    setB(null); setForm({}); setGrams({}); setErrs({}); setErr(''); setDet({}); setRemarks(''); setHist(false);
    if (!id) return undefined;
    let live = true;
    load().then((x) => {
      if (!live) return;
      const run = x.materials.find((m) => m.started_at && ['TO_TEST', 'HOLD'].includes(m.state)) || x.materials.find((m) => m.started_at);
      setOven({ temp: String((run && run.inputs && run.inputs.temperature_c) || 135), start: run ? run.started_at : stamp(new Date()), touched: false });
      const st = x.materials.map((m) => m.state);
      setTab(st.every((k) => k === 'NOT_COLLECTED') ? 'sample' : st.some((k) => !['APPROVED', 'WAITING_APPROVAL', 'NOT_COLLECTED'].includes(k)) ? 'moisture' : st.includes('NOT_COLLECTED') ? 'sample' : 'final');
    }).catch((e) => live && setErr(errMsg(e)));
    return () => { live = false; };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const all = b ? b.materials : [];
  const tests = all.filter((m) => m.test_id);
  const version = tests.map((m) => `${m.test_id}${m.state}`).join();
  useEffect(() => {   // the approval step needs each test's rights (may this person approve / reject it) and its history
    if (tab !== 'final' || !tests.length) return undefined;
    let live = true;
    Promise.all(tests.map((m) => api.get(`/lab-approvals/${m.test_id}`).then((r) => [m.test_id, r.data.data]).catch(() => null)))
      .then((l) => { if (live) setDet(Object.fromEntries(l.filter(Boolean))); });
    return () => { live = false; };
  }, [tab, version]); // eslint-disable-line react-hooks/exhaustive-deps

  const canTake = can('lab_test', 'create');
  const canEnter = canTake || LAB_MODULES.some((k) => can(k, 'create'));
  const canRetest = can('lab_test', 'edit') || LAB_MODULES.some((k) => can(k, 'edit'));
  const gramsOf = (m) => (grams[key(m)] === undefined ? DEFAULT_G : grams[key(m)]);
  const take = canTake ? all.filter((m) => m.can_collect && Number(gramsOf(m)) > 0) : [];   // samples taken with this save
  const sampleG = (m) => (m.sample_id ? m.sample_qty_g : take.includes(m) ? Number(gramsOf(m)) : null);
  const shown = all.filter((m) => sampleG(m) != null);                                       // materials that can be tested now
  const val = (m) => form[key(m)] || startOf(m);
  const editable = (m) => canEnter && (m.sample_id ? ['TO_TEST', 'HOLD'].includes(m.state) : take.includes(m));
  const pctOf = (m) => { const c = moistureCalc(val(m).w); return c.result ? c.result.moisture_pct : null; };
  const isDirty = (m) => editable(m) && (!same(val(m), startOf(m)) || (oven.touched && typed(val(m).w)));
  const dirty = shown.filter(isDirty);
  const drafts = canEnter ? tests.filter((m) => m.state === 'NOT_SENT') : [];   // Pass from an Excel import: not sent for approval yet
  const send = dirty.some((m) => val(m).res === 'PASS') || drafts.length > 0;
  const patch = (m, x) => { setForm((f) => ({ ...f, [key(m)]: { ...val(m), ...x } })); if (errs[key(m)]) setErrs((e) => ({ ...e, [key(m)]: undefined })); };
  const setO = (x) => setOven((p) => ({ ...p, ...x, touched: true }));

  const problem = (m) => {
    const x = val(m); const c = moistureCalc(x.w); const g = sampleG(m);
    if (c.error) return c.error;
    if (Number(x.w.raw_g) > g + 0.0005) return `Raw material alone cannot be more than the sample (${fmt(g)} g)`;
    if (['PASS', 'FAIL'].includes(x.res) && !c.result) return 'Enter the three weights first';
    return '';
  };
  const save = async () => {
    const list = [...dirty];
    const e = Object.fromEntries(list.map((m) => [key(m), problem(m)]).filter((x) => x[1]));
    setErrs(e);
    const bad = list.find((m) => e[key(m)]);
    if (bad) { setTab('moisture'); setErr(`${bad.material_name}: ${e[key(bad)]}`); return; }
    if (list.length && !timeOf(oven.start)) { setTab('moisture'); setErr('Enter the drying start date and time'); return; }
    setBusy('SAVE'); setErr('');
    const ids = {}; const saved = []; let failed = '';
    try {
      if (take.length) {
        const r = (await api.post(`/lab-samples/moisture-batches/${id}/collect`, { items: take.map((m) => ({ batching_detail_id: key(m), sample_qty_g: gramsOf(m) })) })).data.data;
        take.forEach((m, i) => { ids[key(m)] = r.samples[i].id; });
      }
      for (const m of list) {   // one after the other; stops at the first problem and says which material it was
        const x = val(m); const own = !oven.touched && m.started_at;
        const start = own ? m.started_at : oven.start;
        await api.post(`/lab-samples/${m.sample_id || ids[key(m)]}/moisture`, {   // eslint-disable-line no-await-in-loop
          ...x.w, result: x.res, submit: x.res === 'PASS' || undefined, temperature_c: oven.temp || undefined, started_at: start, ended_at: own && m.ended_at ? m.ended_at : endOf(start), observations: m.observations || undefined })
          .catch((z) => { throw new Error(`${m.material_name}: ${errMsg(z)}`); });
        saved.push(key(m));
      }
      for (const m of drafts) await api.post(`/lab-approvals/${m.test_id}/submit`).catch((z) => { throw new Error(`${m.material_name}: ${errMsg(z)}`); });   // eslint-disable-line no-await-in-loop
    } catch (z) { failed = z.response ? errMsg(z) : z.message; }
    let now = null;
    try { now = await load(list.map(key).filter((k) => !saved.includes(k))); } catch (z) { failed = failed || errMsg(z); }
    if (onChanged) onChanged();
    setBusy('');
    if (failed) { setErr(failed); return; }
    setOven((p) => ({ ...p, touched: false }));
    toast(send ? 'Saved and sent for approval' : take.length ? `${take.length} sample${take.length === 1 ? '' : 's'} taken` : 'Saved');
    if (now && now.materials.every((m) => ['APPROVED', 'WAITING_APPROVAL'].includes(m.state))) setTab('final');
    else if (tab === 'sample') setTab('moisture');
  };
  const act = async (k, list, fn, done) => {
    setBusy(k); setErr('');
    let failed = '';
    for (const m of list) { try { await fn(m); } catch (e) { failed = `${m.material_name}: ${errMsg(e)}`; break; } }   // eslint-disable-line no-await-in-loop
    try { await load(dirty.map(key)); } catch (e) { failed = failed || errMsg(e); }
    if (onChanged) onChanged();
    setBusy('');
    if (failed) setErr(failed); else { toast(done); setRemarks(''); }
    return !failed;
  };
  const retest = (m) => act(`R${key(m)}`, [m], () => api.post(`/lab-tests/${m.test_id}/retest`, {}), 'Retest started').then((ok) => ok && setTab('moisture'));
  const rights = (m, k) => m.state === 'WAITING_APPROVAL' && det[m.test_id] && det[m.test_id].can && det[m.test_id].can[k];
  const toApprove = tests.filter((m) => rights(m, 'approve'));
  const approveAll = () => act('APPROVE', toApprove, (m) => api.post(`/lab-approvals/${m.test_id}/approve`, { remarks: remarks.trim() || undefined }), 'Approved');
  const reject = (m) => {
    if (!remarks.trim()) { setErr('Type the reason in Remarks, then press Reject'); return; }
    act(`X${key(m)}`, [m], () => api.post(`/lab-approvals/${m.test_id}/reject`, { remarks: remarks.trim() }), 'Rejected, the lab has to retest');
  };

  const count = (...k) => all.filter((m) => k.includes(m.state)).length;
  const taken = all.filter((m) => m.sample_id).length;
  const passed = all.filter((m) => ['NOT_SENT', 'WAITING_APPROVAL', 'APPROVED'].includes(m.state)).length;
  const badN = count('FAILED', 'REJECTED'); const okN = count('APPROVED'); const waitN = count('WAITING_APPROVAL');
  const STEPS = [
    { key: 'sample', name: 'Sample', state: all.length && taken === all.length ? 'PASS' : 'PENDING', text: all.length && taken === all.length ? 'Taken' : `${taken} of ${all.length} taken` },
    { key: 'moisture', name: 'Moisture check', state: badN ? 'FAIL' : all.length && passed === all.length ? 'PASS' : 'PENDING', text: badN ? 'Failed, retest' : all.length && passed === all.length ? 'Pass' : `${passed} of ${all.length} passed` },
    { key: 'final', name: 'Final approval', state: count('REJECTED') ? 'FAIL' : all.length && okN === all.length ? 'PASS' : 'PENDING',
      text: all.length && okN === all.length ? 'Approved' : count('REJECTED') ? 'Rejected, retest needed' : waitN ? `${waitN} waiting for approval` : 'After the moisture check' },
  ];
  const idx = STEPS.findIndex((x) => x.key === tab);
  const next = STEPS[idx + 1];
  const go = (k) => { setErr(''); setTab(k); };

  const side = (
    <View style={split ? L.side : { marginBottom: 14 }}>
      {!given && <SelectField label="Batch *" value={id} options={choices} onChange={setId} disabled={!!busy} />}
      {!!b && (
        <>
          <View style={s.info}>
            <MCI name="book-open-variant" size={16} color={COLORS.textSoft} />
            <View style={{ flex: 1, minWidth: 0, marginLeft: 8 }}>
              <Text style={s.infoT}>{`${b.recipe_no || '-'}${b.version_no ? ` v${b.version_no}` : ''}`}</Text>
              <Text style={s.sub}>{`${fmt(b.qty_kg)} kg batch · ${dmy(b.production_date)}`}</Text>
            </View>
          </View>
          <View style={split ? null : L.stWrap} accessibilityRole="tablist">
            {STEPS.map((x, i) => <StepRow key={x.key} no={i + 1} name={x.name} text={x.text} state={x.state} small={!split} on={tab === x.key} onPress={() => go(x.key)} />)}
          </View>
        </>
      )}
    </View>
  );

  const sampleStep = () => (
    <>
      <View style={L.card}>
        {all.map((m, i) => (
          <View key={key(m)} style={[s.row, i === all.length - 1 && { borderBottomWidth: 0 }]}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.name} numberOfLines={2}>{m.material_name}</Text>
              <Text style={s.sub}>{[m.sample_no || m.material_code, `${fmt(m.weighed_kg)} kg in batch`].join(' · ')}</Text>
            </View>
            {m.can_collect && canTake ? (
              <View style={s.gBox}>
                <TextInput value={gramsOf(m)} onChangeText={(x) => setGrams((p) => ({ ...p, [key(m)]: numeric(x) }))} editable={!busy} placeholder="0" placeholderTextColor={COLORS.greyLight}
                  keyboardType="decimal-pad" textAlign="right" selectTextOnFocus style={s.gInput} accessibilityLabel={`Sample grams of ${m.material_name}`} />
                <Text style={s.gUnit}>g</Text>
              </View>
            ) : <Text style={[L.sumV, { marginRight: 0 }]}>{m.sample_id ? `${fmt(m.sample_qty_g)} g taken` : 'Not taken'}</Text>}
          </View>
        ))}
      </View>
      {all.some((m) => m.can_collect) && canTake && <Text style={s.hint}>Leave a box empty to take that sample later.</Text>}
    </>
  );
  const anyEdit = shown.some(editable);
  const end = endOf(oven.start);
  const moistureStep = () => (
    <>
      {anyEdit && (
        <View style={[L.card, { paddingTop: 14, flexDirection: isPhone ? 'column' : 'row', columnGap: 12 }]}>
          <LabField label="Oven temperature" unit="°C" numeric value={oven.temp} onChangeText={(x) => setO({ temp: numeric(x) })} style={!isPhone && { flex: 0.8 }} />
          <View style={[{ flexDirection: 'row', gap: 10 }, !isPhone && { flex: 2.2, marginTop: 18 }]}>
            <View style={{ flex: 1.15 }}><DateField floating label="Drying start date" value={oven.start.slice(0, 10)} onChangeText={(x) => setO({ start: `${x || ''} ${oven.start.slice(11, 16)}` })} /></View>
            <View style={{ flex: 1, marginTop: 6 }}><TimeField label="Start time" value={oven.start.slice(11, 16)} onChangeText={(x) => setO({ start: `${oven.start.slice(0, 10)} ${x || ''}` })} /></View>
          </View>
          <View style={[{ marginBottom: 14 }, !isPhone && { flex: 1.1 }]}>
            <Text style={L.lab}>Take out at (2 hours)</Text>
            <View style={L.out}><Text style={L.outT}>{end ? end.slice(11, 16) : '-'}</Text><Text style={L.outS}>{leftText(end)}</Text></View>
          </View>
        </View>
      )}
      {!shown.length ? <InfoBox text="Enter the sample grams in Sample first." /> : (
        <View style={L.card}>
          {shown.map((m, i) => {
            const x = val(m); const ed = editable(m);
            const again = canRetest && ['FAILED', 'REJECTED', 'HOLD'].includes(m.state);
            const note = m.state === 'REJECTED' ? `Rejected${m.qc_remarks ? `: ${m.qc_remarks}` : ''}` : m.state === 'HOLD' && x.res === 'HOLD' ? 'On hold. Choose Pass or Fail.' : '';
            return (
              <MatLine key={key(m)} name={m.material_name} isPhone={isPhone} last={i === shown.length - 1} state={m.state === 'REJECTED' ? 'FAIL' : x.res} error={errs[key(m)] || (ed && moistureCalc(x.w).error) || note}
                sub={[`Sample ${fmt(sampleG(m))} g`, m.attempt_no > 1 && `Attempt ${m.attempt_no}`, ['APPROVED', 'WAITING_APPROVAL', 'NOT_SENT'].includes(m.state) && STATE[m.state][1]].filter(Boolean).join(' · ')}>
                <MoistBoxes name={m.material_name} value={x.w} set={(k) => (v) => patch(m, { w: { ...x.w, [k]: v } })} pct={ed ? pctOf(m) : m.moisture_pct} isPhone={isPhone} editable={ed} />
                <PassFail name={`${m.material_name} Moisture`} value={x.res} disabled={!ed} onChange={(v) => patch(m, { res: v === 'PENDING' && m.result === 'HOLD' ? 'HOLD' : v })} />
                {again && <View style={s.act}><Button mode="outlined" icon="refresh" loading={busy === `R${key(m)}`} disabled={!!busy} onPress={() => retest(m)} accessibilityLabel={`Retest ${m.material_name}`} style={{ borderRadius: 10 }}>Retest</Button></View>}
              </MatLine>
            );
          })}
        </View>
      )}
    </>
  );
  const finalStep = () => {
    const notYet = all.filter((m) => !['NOT_SENT', 'WAITING_APPROVAL', 'APPROVED'].includes(m.state));
    const mine = tests.some((m) => m.state === 'WAITING_APPROVAL' && det[m.test_id] && det[m.test_id].is_mine && !toApprove.includes(m));
    return (
      <View>
        <View style={[L.card, { paddingVertical: 4 }]}>
          {all.map((m, i) => (
            <View key={key(m)} style={[L.sum, { flexWrap: 'wrap', gap: 8 }, i === all.length - 1 && { borderBottomWidth: 0 }]}>
              <Pressable onPress={() => go('moisture')} accessibilityRole="button" accessibilityLabel={`Open Moisture of ${m.material_name}`} style={{ flex: 1, minWidth: 170 }}>
                <Text style={L.sumT}>{m.material_name}</Text>
                {!!(m.observations || m.qc_remarks) && <Text style={L.bigF} numberOfLines={2}>{m.state === 'REJECTED' ? m.qc_remarks : m.observations}</Text>}
              </Pressable>
              {m.moisture_pct != null && <Text style={[L.sumV, { marginHorizontal: 0 }]}>{`${m.moisture_pct} %`}</Text>}
              <View><Badge tone={STATE[m.state][0]} text={STATE[m.state][1]} /></View>
              {rights(m, 'reject') && <Button compact mode="text" textColor={COLORS.danger} loading={busy === `X${key(m)}`} disabled={!!busy} onPress={() => reject(m)} accessibilityLabel={`Reject ${m.material_name}`}>Reject</Button>}
            </View>
          ))}
        </View>
        {okN === all.length && <InfoBox tone="ok" text="Everything is approved. This batch can go to Filtering / Roasting." />}
        {notYet.length > 0 && <InfoBox text={`Still to pass: ${notYet.map((m) => m.material_name).join(', ')}`} />}
        {mine && <InfoBox text="Sent for approval. You entered these tests, so another authorised person has to approve them." />}
        {(toApprove.length > 0 || tests.some((m) => rights(m, 'reject'))) && (
          <View style={[L.card, { paddingTop: 14, paddingBottom: 16 }]}>
            <LabField label="Remarks (needed only to reject)" value={remarks} onChangeText={setRemarks} maxLength={255} />
            {toApprove.length > 0 && <Button mode="contained" icon="check-circle-outline" buttonColor={COLORS.green} loading={busy === 'APPROVE'} disabled={!!busy} onPress={approveAll} style={{ alignSelf: 'flex-start', borderRadius: 10 }} contentStyle={{ height: 46 }} labelStyle={L.saveT}>{toApprove.length > 1 ? `Approve all ${toApprove.length}` : 'Approve'}</Button>}
          </View>
        )}
        {tests.length > 0 && <Button compact mode="text" icon={hist ? 'chevron-up' : 'history'} onPress={() => setHist((x) => !x)} style={{ alignSelf: 'flex-start' }}>{hist ? 'Hide history' : 'History'}</Button>}
        {hist && tests.filter((m) => det[m.test_id]).map((m) => (
          <View key={key(m)} style={{ marginBottom: 10 }}>
            <Text style={L.sumT}>{m.material_name}</Text>
            <ApprovalHistory items={det[m.test_id].history} />
          </View>
        ))}
      </View>
    );
  };

  const TITLE = { sample: ['How many grams are taken for the test?', 'One sample of every raw material in this batch.'], moisture: ['Weigh, dry, weigh again', 'Then choose Pass or Fail. You can save the first weights now and finish after drying.'], final: ['Final approval', ''] };
  const body = (
    <View style={split && { flexDirection: 'row', alignItems: 'flex-start' }}>
      {side}
      <View style={split ? { flex: 1, minWidth: 0, marginLeft: 18 } : null}>
        {!id && (
          <View style={s.start}>
            <MCI name="water-percent" size={34} color={COLORS.greyLight} />
            <Text style={s.startT}>Choose the batch first</Text>
            <Text style={s.sub}>All its raw materials are shown here.</Text>
          </View>
        )}
        {!!id && !b && !err && <ActivityIndicator color={COLORS.primary} style={{ margin: 40 }} />}
        {!!b && (
          <>
            <Text style={[L.title, !!TITLE[tab][1] && { marginBottom: 2 }]}>{`${idx + 1}. ${TITLE[tab][0]}`}</Text>
            {!!TITLE[tab][1] && <Text style={[s.sub, { fontSize: 13, marginBottom: 12 }]}>{TITLE[tab][1]}</Text>}
            {tab === 'sample' ? sampleStep() : tab === 'moisture' ? moistureStep() : finalStep()}
          </>
        )}
      </View>
    </View>
  );
  const footer = (
    <View style={{ flex: 1 }}>
      {!!err && <View style={{ marginTop: -12, marginBottom: 12 }}><ErrorBox text={err} /></View>}
      <View style={[L.foot, isPhone && { flexWrap: 'wrap', gap: 8 }]}>
        {!isPhone && !!b && <Text style={L.footT}>{`${passed} of ${all.length} passed`}</Text>}
        <View style={{ flex: 1 }} />
        {!!b && idx > 0
          ? <Button mode="outlined" icon="arrow-left" disabled={!!busy} onPress={() => go(STEPS[idx - 1].key)} style={L.back} contentStyle={{ height: 44 }}>Back</Button>
          : <Button mode="outlined" disabled={!!busy} onPress={onDismiss} style={L.back} contentStyle={{ height: 44 }}>Close</Button>}
        {!!b && !!next && <Button mode="outlined" icon="arrow-right" disabled={!!busy} onPress={() => go(next.key)} style={L.back} contentStyle={{ height: 44, flexDirection: 'row-reverse' }}>{isPhone ? 'Next' : `Next: ${next.name}`}</Button>}
        {!!b && tab !== 'final' && (take.length > 0 || dirty.length > 0 || drafts.length > 0) && (
          <Button mode="contained" icon={send ? 'send-check-outline' : 'content-save-check-outline'} buttonColor={COLORS.primary} loading={busy === 'SAVE'} disabled={!!busy} onPress={save} style={[L.save, isPhone && { flexGrow: 1 }]} contentStyle={{ height: 44 }} labelStyle={L.saveT}>
            {send ? 'Save and send for approval' : take.length && !dirty.length ? `Take ${take.length} sample${take.length === 1 ? '' : 's'}` : take.length ? 'Save & take sample' : 'Save'}
          </Button>
        )}
      </View>
    </View>
  );
  return (
    <ModalShell page visible onDismiss={onDismiss} busy={!!busy} title={b ? b.product_name : given ? 'Moisture Test' : 'New Moisture Test'}
      subtitle={b ? b.batch_no : 'Sample and moisture of the raw materials after Batching'} footer={<Hold node={footer} />}>
      <Hold node={body} />
    </ModalShell>
  );
}

const s = StyleSheet.create({
  sub: { fontSize: 12.5, fontWeight: '600', color: COLORS.grey, marginTop: 1 },
  hint: { fontSize: 12.5, fontWeight: '600', color: COLORS.grey },
  info: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, paddingHorizontal: 12, paddingVertical: 9, marginBottom: 12 },
  infoT: { fontSize: 13, fontWeight: '800', color: COLORS.textSoft },
  start: { alignItems: 'center', borderWidth: 1.5, borderStyle: 'dashed', borderColor: COLORS.border, borderRadius: 14, paddingVertical: 48, paddingHorizontal: 16 },
  startT: { fontSize: 15.5, fontWeight: '800', color: COLORS.textSoft, marginTop: 8, marginBottom: 2 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 72, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  name: { fontSize: 15.5, fontWeight: '800', color: COLORS.text },
  gBox: { width: 150, height: 52, flexDirection: 'row', alignItems: 'center', borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 11, backgroundColor: '#fff', paddingHorizontal: 14, marginLeft: 12 },
  gInput: { flex: 1, minWidth: 0, height: 48, fontSize: 19, fontWeight: '800', color: COLORS.text, outlineStyle: 'none' },
  gUnit: { marginLeft: 6, fontSize: 14, fontWeight: '700', color: COLORS.grey },
  act: { flexDirection: 'row', marginBottom: 14, alignSelf: 'flex-end' },
});
