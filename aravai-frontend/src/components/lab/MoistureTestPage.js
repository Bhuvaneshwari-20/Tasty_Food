// Production > Moisture Test: the moisture test of one sample, as a full page (same look as Raw Material Lab Test).
// Left: the two steps and the sample. Right: weigh, dry, weigh again, result. Last step: the ONE approval.
// Only the look is here. Values, calculation and saving stay in SamplePanel (TestModal).
import React, { useEffect, useState } from 'react';
import { View, Pressable } from 'react-native';
import { Text, Button } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import useLayout from '../../hooks/useLayout';
import ModalShell from '../ModalShell';
import Badge from '../Badge';
import DateField from '../DateField';
import TimeField from '../TimeField';
import { ErrorBox, InfoBox } from '../FormBits';
import LabField from './LabField';
import { StepRow, Line, Hold, labStyles as L } from './PurchaseTests';
import { COLORS } from '../../theme';

const RESULTS = [['PASS', 'Pass', 'check-circle', COLORS.ok, COLORS.okBg], ['FAIL', 'Fail', 'close-circle', COLORS.danger, COLORS.dangerBg], ['HOLD', 'Hold', 'pause-circle', COLORS.warn, COLORS.warnBg]];
const dmy = (x) => String(x || '').slice(0, 10).split('-').reverse().join('-');

// the three weights, the oven time and the moisture worked out from them (also used in Post Sensory Process)
export function MoistureLines({ f, set, setStart, mc, editable, left, last }) {
  const { isPhone } = useLayout();
  const pct = mc.result ? mc.result.moisture_pct : null;
  const start = f.started_at || '';
  const end = f.ended_at || '';
  return (
    <>
      <Line no={1} title="Weigh before drying" isPhone={isPhone}>
        <LabField label="Dish + raw material *" unit="g" hint="Tare weight, before drying" numeric value={String(f.tare_g ?? '')} onChangeText={set('tare_g')} editable={editable} style={L.f1} />
        <LabField label="Raw material alone *" unit="g" hint="Only the sample" numeric value={String(f.raw_g ?? '')} onChangeText={set('raw_g')} editable={editable} style={L.f1} />
      </Line>
      <Line no={2} title="Dry it for 2 hours" isPhone={isPhone}>
        <LabField label="Oven temperature" unit="°C" numeric value={String(f.temperature_c ?? '')} onChangeText={set('temperature_c')} editable={editable} style={!isPhone && { flex: 0.8 }} />
        {editable ? (
          <View style={[{ flexDirection: 'row', gap: 10 }, !isPhone && { flex: 2.2, marginTop: 18 }]}>
            <View style={{ flex: 1.15 }}><DateField floating label="Start date" value={start.slice(0, 10)} onChangeText={(x) => setStart(x, start.slice(11, 16))} /></View>
            <View style={{ flex: 1, marginTop: 6 }}><TimeField label="Start time" value={start.slice(11, 16)} onChangeText={(x) => setStart(start.slice(0, 10), x)} /></View>
          </View>
        ) : <LabField label="Started" value={start ? `${start.slice(11, 16)}, ${dmy(start)}` : '-'} editable={false} onChangeText={() => {}} style={L.f1} />}
        <View style={[{ marginBottom: 14 }, !isPhone && { flex: 1.1 }]}>
          <Text style={L.lab}>Take out at</Text>
          <View style={L.out}>
            <Text style={L.outT}>{end ? end.slice(11, 16) : '-'}</Text>
            <Text style={L.outS}>{(editable && left) || dmy(end)}</Text>
          </View>
        </View>
      </Line>
      <Line no={3} title="Weigh after drying" isPhone={isPhone} last={last}>
        <LabField label="Dish + dried material *" unit="g" hint="Tare weight, after drying" numeric value={String(f.dried_g ?? '')} onChangeText={set('dried_g')} editable={editable} style={L.f1} />
        <View style={[L.big, L.f1, pct != null && { backgroundColor: COLORS.okBg, borderColor: '#BFE6D2' }]}>
          <View style={{ flex: 1, marginRight: 8 }}>
            <Text style={L.bigL}>Moisture</Text>
            <Text style={[L.bigF, !!mc.error && { color: COLORS.danger, fontWeight: '700' }]}>{mc.error || (mc.result ? `Weight lost ${Number(mc.result.moisture_loss_g).toFixed(3)} g` : 'Shown when the 3 weights are entered')}</Text>
          </View>
          <Text style={[L.bigV, pct == null && { color: COLORS.grey }]}>{pct == null ? '-' : `${pct.toFixed(2)} %`}</Text>
        </View>
      </Line>
    </>
  );
}

// onSave(submit) -> true when it was saved
export default function MoistureTestPage({ sample, test, status, f, set, setStart, mc, left, editable, canEnter, changed, busy, err, onSave, onClose, excel, approval, retest }) {
  const { isPhone, contentWidth } = useLayout();
  const split = contentWidth >= 900;
  const [tab, setTab] = useState(null);   // null until the saved test is loaded
  const loaded = test !== undefined;
  useEffect(() => {   // opened (or a retest started): the test itself while there is something to do, else the approval
    if (loaded) setTab(test && ['PASS', 'FAIL'].includes(test.result) ? 'final' : 'test');
  }, [loaded, test && test.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const saved = test ? test.result : 'PENDING';
  const pct = mc.result ? mc.result.moisture_pct : null;
  const pass = f.result === 'PASS';
  const need = !mc.result ? (mc.error ? 'Check the weights' : 'Enter the 3 weights') : !f.result ? 'Choose the result' : '';   // the server saves the test only when it is complete
  const mustSave = editable && canEnter && (changed || saved === 'PENDING');
  const save = async () => { if (await onSave(pass)) { if (pass || f.result === 'FAIL') setTab('final'); } };
  const finalText = { APPROVED: 'Approved', REJECTED: 'Rejected, use Retest', WAITING_APPROVAL: 'Waiting for approval' }[status] || (saved === 'PASS' ? 'Ready to submit' : saved === 'FAIL' ? 'Failed, use Retest' : 'After the test');
  const word = { PASS: 'Pass', FAIL: 'Fail', HOLD: 'On hold' }[saved] || 'To do';
  const material = sample.material_name || sample.product_name || 'Moisture';
  const facts = [['Sample', sample.sample_no], ['Batch', sample.batch_no], ['Sample taken', sample.sample_qty_g != null && `${Number(sample.sample_qty_g)} g`]].filter(([, v]) => v);

  const side = (
    <View style={split ? L.side : null}>
      {split && <Text style={L.sideT}>Moisture test</Text>}
      <View style={split ? null : L.stWrap} accessibilityRole="tablist">
        <StepRow no={1} name="Moisture check" small={!split} on={tab === 'test'} state={['PASS', 'FAIL'].includes(saved) ? saved : 'PENDING'} text={saved === 'PASS' && pct != null && split ? `Pass  ·  ${pct} %` : word} onPress={() => setTab('test')} />
        <StepRow no={2} name="Final approval" small={!split} on={tab === 'final'} state={status === 'APPROVED' ? 'PASS' : status === 'REJECTED' ? 'FAIL' : 'PENDING'} text={finalText} onPress={() => setTab('final')} />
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

  const testStep = (
    <View style={L.card}>
      <MoistureLines f={f} set={set} setStart={setStart} mc={mc} editable={editable} left={left} />
      <Line no={4} title="Result" isPhone={isPhone} last>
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
        <LabField label="Note (optional)" value={f.observations || ''} onChangeText={set('observations')} maxLength={500} editable={editable} multiline style={!isPhone && { flex: 1 }} />
      </Line>
    </View>
  );
  const finalStep = (
    <View>
      <View style={[L.card, { paddingVertical: 4 }]}>
        <Pressable onPress={() => setTab('test')} accessibilityRole="button" accessibilityLabel="Open the moisture check" style={[L.sum, { borderBottomWidth: 0 }]}>
          <MCI name="water-percent" size={20} color={COLORS.textSoft} />
          <View style={{ flex: 1, minWidth: 0, marginLeft: 12 }}>
            <Text style={L.sumT}>{`${material} moisture`}</Text>
            {!!(test && test.observations) && <Text style={L.bigF}>{test.observations}</Text>}
          </View>
          {!!test && pct != null && <Text style={L.sumV}>{`${pct} %`}</Text>}
          <View><Badge tone={saved === 'PASS' ? 'ok' : saved === 'FAIL' ? 'danger' : 'warn'} text={word} /></View>
        </Pressable>
      </View>
      {!['PASS', 'FAIL'].includes(saved) && <InfoBox text="Finish the moisture check first. After Pass it is sent for approval." />}
      {approval}
      {retest}
    </View>
  );

  const footer = (
    <View style={{ flex: 1 }}>
      {!!err && <View style={{ marginTop: -12, marginBottom: 12 }}><ErrorBox text={err} /></View>}
      <View style={L.foot}>
        {tab === 'test' && mustSave && !!need && !isPhone && <Text style={[L.footT, { color: COLORS.warn }]}>{need}</Text>}
        <View style={{ flex: 1 }} />
        {tab === 'final'
          ? <Button mode="outlined" icon="arrow-left" disabled={busy} onPress={() => setTab('test')} style={L.back} contentStyle={{ height: 44 }}>Back</Button>
          : <Button mode="outlined" disabled={busy} onPress={onClose} style={L.back} contentStyle={{ height: 44 }}>Close</Button>}
        {tab === 'test' && (mustSave
          ? <Button mode="contained" icon={pass ? 'send-check-outline' : 'content-save-check-outline'} buttonColor={COLORS.primary} loading={busy} disabled={busy || !!need} onPress={save} style={L.save} contentStyle={{ height: 44 }} labelStyle={L.saveT}>{pass ? 'Save and send for approval' : 'Save'}</Button>
          : <Button mode="contained" icon="arrow-right" buttonColor={COLORS.primary} disabled={busy} onPress={() => setTab('final')} style={L.save} contentStyle={{ height: 44, flexDirection: 'row-reverse' }} labelStyle={L.saveT}>{isPhone ? 'Next' : 'Next: Final approval'}</Button>)}
      </View>
    </View>
  );
  const body = (
    <View style={split && { flexDirection: 'row', alignItems: 'flex-start' }}>
      {side}
      {!!tab && (
        <View style={split ? { flex: 1, minWidth: 0, marginLeft: 18 } : null}>
          <Text style={L.title}>{tab === 'test' ? '1. Moisture check' : '2. Final approval'}</Text>
          {tab === 'test' ? testStep : finalStep}
          {!split && excel}
        </View>
      )}
    </View>
  );
  return (
    <ModalShell page visible onDismiss={onClose} busy={busy} title={material} subtitle={[sample.sample_no, sample.batch_no, Number(test && test.attempt_no) > 1 && `Attempt ${test.attempt_no}`].filter(Boolean).join('  ·  ')} footer={<Hold node={footer} />}>
      <Hold node={body} />
    </ModalShell>
  );
}
