// Production > Post Sensory Process: the tests of one blended sample, as a full page (same look as Raw Material Lab Test).
// Left: one step per test the recipe needs, then ONE final approval. Right: the open step.
// Only the look is here. Values, calculation and saving stay in SamplePanel (TestModal).
import React, { useEffect, useState } from 'react';
import { View, Pressable } from 'react-native';
import { Text, Button } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import useLayout from '../../hooks/useLayout';
import ModalShell from '../ModalShell';
import { ErrorBox, InfoBox } from '../FormBits';
import LabField from './LabField';
import SpecialTests from './SpecialTests';
import TestsApproval from './TestsApproval';
import { MoistureLines } from './MoistureTestPage';
import { StepRow, Line, Hold, labStyles as L } from './PurchaseTests';
import { COLORS } from '../../theme';

const RESULTS = [['PASS', 'Pass', 'check-circle', COLORS.ok, COLORS.okBg], ['FAIL', 'Fail', 'close-circle', COLORS.danger, COLORS.dangerBg], ['HOLD', 'Hold', 'pause-circle', COLORS.warn, COLORS.warnBg]];
const WORD = { PASS: 'Pass', FAIL: 'Fail', HOLD: 'On hold' };

// tests: [{ key, id, name, value, note, result, status, attempt }] in the order of the steps; type = the open one (or 'FINAL')
export default function PostSensoryPage({ sample, tests, ready, type, onType, f, set, setStart, mc, asta, left, special, setSpecial, sheet, editable, canEnter, changed,
  busy, err, onSave, onAddPowder, onRetest, onClose, onReload, excel, batchFinal }) {
  const { isPhone, contentWidth } = useLayout();
  const split = contentWidth >= 900;
  const [opened, setOpened] = useState(false);
  useEffect(() => {   // opened: the first test still to do, or the approval when nothing is left to do
    if (!ready || opened) return;
    const todo = tests.find((t) => t.result !== 'PASS' || t.status === 'REJECTED');
    onType(todo ? todo.key : 'FINAL'); setOpened(true);
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps

  const keys = [...tests.map((t) => t.key), 'FINAL'];
  const idx = Math.max(keys.indexOf(type), 0);
  const cur = tests.find((t) => t.key === type) || null;
  const next = keys[idx + 1];
  const nameOf = (k) => (k === 'FINAL' ? 'Final approval' : tests.find((t) => t.key === k).name);
  const passed = tests.filter((t) => t.result === 'PASS' && t.status !== 'REJECTED').length;
  const all = (s) => tests.length > 0 && tests.every((t) => t.status === s);
  const batchOk = !sample.fp_test_id || ['APPROVED', 'PARTIAL'].includes(sample.fp_qc_status);   // the batch itself is approved too
  const batchNo = sample.fp_qc_status === 'REJECTED';
  const finalText = all('APPROVED') ? (batchNo ? 'Batch rejected' : batchOk ? 'Approved' : 'Approve the batch') : tests.some((t) => t.status === 'REJECTED') ? 'Rejected, retest needed' : tests.some((t) => t.status === 'WAITING_APPROVAL') ? 'Waiting for approval' : passed === tests.length ? 'Ready to send' : 'After all are Pass';

  const pass = f.result === 'PASS';
  const cookMoist = type === 'COOKING' && (sample.post_sensory_moisture || !!f.tare_g);
  // the first save of a test takes its powder from the sample. short = grams missing for the open test
  const uses = { COOKING: Number(f.sample_g) || 25, SIEVE: Number(f.sample_g) || 500, COLOUR: Number(f.sample_g) || 0, CURCUMIN: Number(f.sample_g) || 0, PIPERINE: Number(f.sample_g) || 0, MOISTURE: Number(f.raw_g) || 0 }[type] || 0;
  const have = Number(sample.back_to_blending_g ?? sample.sample_qty_g) || 0;
  const short = cur && cur.result === 'PENDING' && editable && canEnter && uses > have + 0.0005 ? Math.round((uses - have) * 1000) / 1000 : 0;
  const [addG, setAddG] = useState(null);   // null = the missing grams
  useEffect(() => { setAddG(null); }, [type, short]);
  const need = !cur ? '' : short ? `Take ${short} g more powder first` : type === 'MOISTURE' && !mc.result ? (mc.error ? 'Check the weights' : 'Enter the 3 weights')
    : cookMoist && mc.error ? 'Check the moisture weights'
      : cookMoist && sample.post_sensory_moisture && pass && !mc.result ? 'Enter the 3 moisture weights'
        : !f.result ? 'Choose the result' : '';
  const mustSave = !!cur && editable && canEnter && (changed || cur.result === 'PENDING');
  const send = pass && tests.every((t) => t.key === type || (t.result === 'PASS' && t.status !== 'REJECTED'));   // this was the last one: send all of them
  const save = async () => { if (await onSave(send) && pass) onType(send ? 'FINAL' : next); };
  const facts = [['Sample', sample.sample_no], ['Batch', sample.batch_no], ['Blended', sample.blended_kg != null && `${Number(sample.blended_kg)} kg`], ['Sample taken', `${Number(sample.sample_qty_g)} g`],
    ['Used in tests', `${sample.used_g ?? 0} g`], ['Back to blending', `${sample.back_to_blending_g ?? sample.sample_qty_g} g`]].filter(([, v]) => v);

  const side = (
    <View style={split ? L.side : null}>
      {split && <Text style={L.sideT}>Post sensory tests</Text>}
      <View style={split ? null : L.stWrap} accessibilityRole="tablist">
        {tests.map((t, i) => (
          <StepRow key={t.key} no={i + 1} name={t.name} small={!split} on={type === t.key} onPress={() => onType(t.key)}
            state={t.status === 'REJECTED' ? 'FAIL' : ['PASS', 'FAIL'].includes(t.result) ? t.result : 'PENDING'}
            text={t.status === 'REJECTED' ? 'Rejected, retest' : [WORD[t.result] || 'To do', split && t.value].filter(Boolean).join('  ·  ')} />
        ))}
        <StepRow no={tests.length + 1} name="Final approval" small={!split} on={type === 'FINAL'} onPress={() => onType('FINAL')} text={finalText}
          state={all('APPROVED') && batchOk ? 'PASS' : batchNo || tests.some((t) => t.status === 'REJECTED') ? 'FAIL' : 'PENDING'} />
      </View>
      {split && (
        <View style={L.side2}>
          {facts.map(([k, v]) => (
            <View key={k} style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 }}>
              <Text style={{ fontSize: 13, fontWeight: '600', color: COLORS.grey }}>{k}</Text>
              <Text style={{ flexShrink: 1, marginLeft: 10, fontSize: 13, fontWeight: '800', color: COLORS.text, textAlign: 'right' }}>{v}</Text>
            </View>
          ))}
          {excel}
        </View>
      )}
    </View>
  );

  const answer = (title, sub, value, error) => (
    <View style={[L.big, value != null && { backgroundColor: COLORS.okBg, borderColor: '#BFE6D2' }]}>
      <View style={{ flex: 1, marginRight: 8 }}>
        <Text style={L.bigL}>{title}</Text>
        <Text style={[L.bigF, error && { color: COLORS.danger, fontWeight: '700' }]}>{sub}</Text>
      </View>
      <Text style={[L.bigV, value == null && { color: COLORS.grey }]}>{value == null ? '-' : value}</Text>
    </View>
  );
  const obs = (label) => <LabField label={label} value={f.observations || ''} onChangeText={set('observations')} maxLength={500} editable={editable} multiline style={!isPhone && { flex: 1 }} />;
  const resultLine = (no) => (
    <Line no={no} title="Result" isPhone={isPhone} last>
      <View style={L.chips}>
        {RESULTS.map(([key, text, icon, fg, bg]) => {
          const on = f.result === key;
          return (
            <Pressable key={key} disabled={!editable} onPress={() => set('result')(on ? null : key)} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={text}
              style={({ hovered }) => [L.chip, isPhone && { flex: 1, paddingHorizontal: 6 }, hovered && !on && editable && { borderColor: fg }, on && { backgroundColor: bg, borderColor: fg }]}>
              <MCI name={icon} size={20} color={on ? fg : COLORS.greyLight} />
              <Text style={[L.chipT, on && { color: fg }]}>{text}</Text>
            </Pressable>
          );
        })}
      </View>
      {type !== 'COOKING' && obs('Observations (optional)')}
    </Line>
  );
  const num = (k, label, unit, hint) => <LabField label={label} unit={unit} hint={hint} numeric value={String(f[k] ?? '')} onChangeText={set(k)} editable={editable} style={!isPhone && { flex: 1 }} />;

  const form = () => {
    if (type === 'MOISTURE') return <View style={L.card}><MoistureLines f={f} set={set} setStart={setStart} mc={mc} left={left} editable={editable} />{resultLine(4)}</View>;
    if (type === 'COOKING') {
      const pct = mc.result ? `${mc.result.moisture_pct.toFixed(2)} %` : null;
      return (
        <View style={L.card}>
          <Line no={1} title="Cook the powder" isPhone={isPhone}>
            <LabField label="Powder cooked" unit="g" numeric value={String(f.sample_g ?? '')} onChangeText={set('sample_g')} editable={editable} style={!isPhone && { width: 170 }} />
            {obs('Taste, aroma, colour, texture after cooking')}
          </Line>
          {cookMoist && (
            <Line no={2} title="Moisture after cooking" isPhone={isPhone}>
              <View style={!isPhone && { flex: 1 }}>
                <View style={!isPhone && { flexDirection: 'row', gap: 12 }}>
                  {num('tare_g', 'Dish + raw material', 'g', 'Tare, before drying')}
                  {num('raw_g', 'Raw material alone', 'g', 'Only the sample')}
                  {num('dried_g', 'Dish + dried material', 'g', 'Tare, after drying')}
                </View>
                {answer('Moisture', mc.error || (mc.result ? `Weight lost ${Number(mc.result.moisture_loss_g).toFixed(3)} g` : sample.post_sensory_moisture ? 'The recipe needs it for Pass' : 'Shown when the 3 weights are entered'), pct, !!mc.error)}
              </View>
            </Line>
          )}
          {resultLine(cookMoist ? 3 : 2)}
        </View>
      );
    }
    if (type === 'COLOUR') {
      return (
        <View style={L.card}>
          <Line no={1} title="Reading" isPhone={isPhone}>
            <LabField label="Observation (absorbance)" numeric value={String(f.absorbance ?? '')} onChangeText={set('absorbance')} editable={editable} style={L.f1} />
            <View style={L.f1}>{answer('ASTA colour', asta.formula, asta.value)}</View>
          </Line>
          {resultLine(2)}
        </View>
      );
    }
    if (sheet) return <View><View style={[L.card, { paddingVertical: 16 }]}><View style={{ maxWidth: 260 }}>{num('sample_g', 'Powder taken', 'g')}</View>{sheet}</View><View style={L.card}>{resultLine(null)}</View></View>;
    return (
      <View style={[L.card, { paddingTop: 16 }]}>
        <SpecialTests plain types={[type]} value={{ [type]: special }} onChange={(x) => setSpecial(x[type])} editable={editable} />
        {resultLine(null)}
      </View>
    );
  };

  const again = cur && cur.id && (['FAIL', 'HOLD'].includes(cur.result) || cur.status === 'REJECTED') && onRetest;
  const footer = (
    <View style={{ flex: 1 }}>
      {!!err && <View style={{ marginTop: -12, marginBottom: 12 }}><ErrorBox text={err} /></View>}
      <View style={L.foot}>
        {!isPhone && <Text style={[L.footT, mustSave && !!need && { color: COLORS.warn }]}>{mustSave && need ? need : `${passed} of ${tests.length} passed`}</Text>}
        <View style={{ flex: 1 }} />
        {idx > 0
          ? <Button mode="outlined" icon="arrow-left" disabled={busy} onPress={() => onType(keys[idx - 1])} style={L.back} contentStyle={{ height: 44 }}>Back</Button>
          : <Button mode="outlined" disabled={busy} onPress={onClose} style={L.back} contentStyle={{ height: 44 }}>Close</Button>}
        {!!cur && (mustSave
          ? <Button mode="contained" icon={send ? 'send-check-outline' : 'content-save-check-outline'} buttonColor={COLORS.primary} loading={busy} disabled={busy || !!need} onPress={save} style={L.save} contentStyle={{ height: 44 }} labelStyle={L.saveT}>
            {send ? 'Save and send for approval' : pass && !isPhone ? `Save, next: ${nameOf(next)}` : 'Save'}
          </Button>
          : <Button mode="contained" icon="arrow-right" buttonColor={COLORS.primary} disabled={busy} onPress={() => onType(next)} style={L.save} contentStyle={{ height: 44, flexDirection: 'row-reverse' }} labelStyle={L.saveT}>{isPhone ? 'Next' : `Next: ${nameOf(next)}`}</Button>)}
      </View>
    </View>
  );
  const body = (
    <View style={split && { flexDirection: 'row', alignItems: 'flex-start' }}>
      {side}
      {opened && (
        <View style={split ? { flex: 1, minWidth: 0, marginLeft: 18 } : null}>
          <Text style={L.title}>{`${idx + 1}. ${nameOf(keys[idx])}`}</Text>
          {!tests.length && <InfoBox text="The recipe of this batch needs no post sensory test." />}
          {cur && cur.status === 'REJECTED' && <InfoBox text={`Rejected${cur.remarks ? `: ${cur.remarks}` : ''}. Press Retest to test again.`} />}
          {again && <Button mode="outlined" icon="refresh" disabled={busy} onPress={onRetest} style={{ alignSelf: 'flex-start', marginBottom: 12, borderRadius: 10 }}>Retest (new attempt)</Button>}
          {!!short && (
            <View style={[L.card, { paddingTop: 14, borderColor: COLORS.warn, backgroundColor: COLORS.warnBg }]}>
              <Text style={L.sumT}>{`This test uses ${uses} g, only ${have} g of the sample is left`}</Text>
              <Text style={[L.bigF, { marginBottom: 12 }]}>{onAddPowder ? 'Take more powder from the same batch and add it here, or correct the grams used in the test.' : 'Ask a person who may collect samples to add more powder, or correct the grams used in the test.'}</Text>
              {!!onAddPowder && (
                <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10 }}>
                  <LabField label="Powder to add" unit="g" numeric value={addG ?? String(short)} onChangeText={setAddG} style={{ width: 170 }} />
                  <Button mode="contained" icon="plus" buttonColor={COLORS.primary} loading={busy} disabled={busy || !(Number(addG ?? short) > 0)} onPress={() => onAddPowder(addG ?? String(short))} style={{ borderRadius: 10, marginBottom: 14 }} contentStyle={{ height: 50 }}>Add powder</Button>
                </View>
              )}
            </View>
          )}
          {cur ? form() : <View>{tests.length > 0 && <TestsApproval tests={tests} onOpen={onType} onChanged={onReload} />}{batchFinal}</View>}
          {!split && excel}
        </View>
      )}
    </View>
  );
  return (
    <ModalShell key={type} page visible onDismiss={onClose} busy={busy} title={sample.product_name || 'Post sensory'} subtitle={[sample.sample_no, sample.batch_no, cur && Number(cur.attempt) > 1 && `Attempt ${cur.attempt}`].filter(Boolean).join('  ·  ')} footer={<Hold node={footer} />}>
      <Hold node={body} />
    </ModalShell>
  );
}
