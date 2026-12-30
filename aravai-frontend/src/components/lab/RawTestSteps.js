// Purchase > Raw Material Lab Test, for a material that has no test list in Material Master (one form for everything).
// Same page as PurchaseTests: the parts of the form are steps on the left, the open part is on the right, the last step has the result and the ONE approval.
// Only the look is here. The values, the calculation and the Save (one save for the whole form) stay in LabTestModal.
import React, { useEffect, useState } from 'react';
import { View, Pressable } from 'react-native';
import { Text, Button } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import useLayout from '../../hooks/useLayout';
import Badge from '../Badge';
import DateField from '../DateField';
import TimeField from '../TimeField';
import { ErrorBox, InfoBox } from '../FormBits';
import LabField from './LabField';
import SpecialTests, { specialTypes, specialAnswer } from './SpecialTests';
import { StepRow, Line, Hold, labStyles as s } from './PurchaseTests';
import { COLORS } from '../../theme';

const NAME = { DRY: 'Sample and drying', PARAM: 'Parameters', CURCUMIN: 'Curcumin', HEAT: 'Heat', COLOUR: 'ASTA Colour', PIPERINE: 'Piperine', FINAL: 'Result and approval' };
const RESULTS = {
  PENDING: ['clock-outline', 'Not finished', COLORS.warn, COLORS.warnBg], PASS: ['check-circle', 'Pass', COLORS.ok, COLORS.okBg], FAIL: ['close-circle', 'Fail', COLORS.danger, COLORS.dangerBg],
  HOLD: ['pause-circle', 'Hold', COLORS.warn, COLORS.warnBg], RETEST_REQUIRED: ['refresh', 'Retest required', COLORS.warn, COLORS.warnBg],
};
const TONE = { PASS: 'ok', FAIL: 'danger' };
const has = (x) => x !== undefined && x !== null && String(x).trim() !== '';
const dmy = (x) => String(x || '').slice(0, 10).split('-').reverse().join('-');

export default function RawTestSteps({ t, f, set, setStart, actual, setActual, special, setSpecial, editable, busy, onSave, onClose, shell, finalStep, error, sampleBox }) {
  const { isPhone, contentWidth } = useLayout();
  const split = contentWidth >= 900;
  const [tab, setTab] = useState(null);
  const types = specialTypes(t.material_name);
  const steps = ['DRY', ...(t.results.length ? ['PARAM'] : []), ...types, 'FINAL'];
  const answer = (k) => specialAnswer(k, special[k]);
  const filled = (k) => (k === 'DRY' ? has(f.sample_weight_g) && has(f.started_at) && has(f.ended_at)
    : k === 'PARAM' ? t.results.every((r) => has(actual[r.id])) : k === 'FINAL' ? t.result === 'PASS' : answer(k) != null);
  const valueOf = (k) => (k === 'DRY' ? [has(f.sample_weight_g) && `${f.sample_weight_g} g`, has(f.temperature_c) && `${f.temperature_c} °C`].filter(Boolean).join(' · ')
    : k === 'PARAM' ? `${t.results.filter((r) => has(actual[r.id])).length} of ${t.results.length}` : answer(k));
  useEffect(() => { setTab(editable ? steps.find((k) => !filled(k)) || 'FINAL' : 'FINAL'); }, [t.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!tab) return null;

  const idx = steps.indexOf(tab);
  const parts = steps.slice(0, -1);
  const missing = parts.filter((k) => !filled(k));
  const saved = RESULTS[t.result] || RESULTS.PENDING;
  const decided = !!t.approved_at;
  const rejected = decided && Number(t.qc_approved_qty) === 0;
  const finalText = decided ? (rejected ? 'Rejected' : 'Approved') : t.submit_state === 'SUBMITTED' ? 'Waiting for approval' : t.result === 'PASS' && t.submit_state != null ? 'Ready to submit' : saved[1];
  const start = f.started_at || '';
  const end = f.ended_at || '';

  const list = (
    <View style={split ? null : s.stWrap} accessibilityRole="tablist">
      {steps.map((k, i) => (
        <StepRow key={k} no={i + 1} name={NAME[k]} small={!split} on={tab === k} onPress={() => setTab(k)}
          state={k === 'FINAL' ? (rejected || t.result === 'FAIL' ? 'FAIL' : decided ? 'PASS' : 'PENDING') : filled(k) ? 'PASS' : 'PENDING'}
          text={k === 'FINAL' ? finalText : filled(k) ? ['Filled', split && valueOf(k)].filter(Boolean).join('  ·  ') : 'To fill'} />
      ))}
    </View>
  );

  const footer = (
    <View style={{ flex: 1 }}>
      {!!error && <ErrorBox text={error} />}
      <View style={s.foot}>
        {!isPhone && <Text style={s.footT}>{`${parts.length - missing.length} of ${parts.length} filled`}</Text>}
        <View style={{ flex: 1 }} />
        {idx > 0 && <Button mode="outlined" icon="arrow-left" disabled={busy} onPress={() => setTab(steps[idx - 1])} style={s.back} contentStyle={{ height: 44 }}>Back</Button>}
        {editable && tab !== 'FINAL' && <Button mode="outlined" loading={busy} disabled={busy} onPress={onSave} style={s.back} contentStyle={{ height: 44 }}>Save</Button>}
        {tab !== 'FINAL' && (
          <Button mode="contained" icon="arrow-right" buttonColor={COLORS.primary} disabled={busy} onPress={() => setTab(steps[idx + 1])} style={s.save} contentStyle={{ height: 44, flexDirection: 'row-reverse' }} labelStyle={s.saveT}>
            {isPhone ? 'Next' : `Next: ${NAME[steps[idx + 1]]}`}
          </Button>
        )}
        {tab === 'FINAL' && (editable
          ? <Button mode="contained" icon="content-save-check-outline" buttonColor={COLORS.primary} loading={busy} disabled={busy} onPress={onSave} style={s.save} contentStyle={{ height: 44 }} labelStyle={s.saveT}>Save result</Button>
          : <Button mode="outlined" onPress={onClose} style={s.back} contentStyle={{ height: 44 }}>Close</Button>)}
      </View>
    </View>
  );

  const body = (
    <View style={split && { flexDirection: 'row', alignItems: 'flex-start' }}>
      <View style={split ? s.side : null}>
        {split && <Text style={s.sideT}>Lab test</Text>}
        {list}
      </View>
      <View style={split ? { flex: 1, minWidth: 0, marginLeft: 18 } : null}>
        <Text style={s.title}>{`${idx + 1}. ${NAME[tab]}`}</Text>
        {sampleBox}

        {tab === 'DRY' && (
          <View style={s.card}>
            <Line title="Sample" isPhone={isPhone}>
              <LabField label="Sample weight" unit="g" numeric value={f.sample_weight_g} onChangeText={set('sample_weight_g')} editable={editable} style={s.f1} />
              <LabField label="Temperature" unit="°C" numeric value={f.temperature_c} onChangeText={set('temperature_c')} editable={editable} style={s.f1} />
            </Line>
            <Line title="Dry it for 2 hours" isPhone={isPhone} last>
              {editable ? (
                <View style={[{ flexDirection: 'row', gap: 10 }, !isPhone && { flex: 2, marginTop: 18 }]}>
                  <View style={{ flex: 1.15 }}><DateField floating label="Start date" value={start.slice(0, 10)} onChangeText={(x) => setStart(x, start.slice(11, 16))} /></View>
                  <View style={{ flex: 1, marginTop: 6 }}><TimeField label="Start time" value={start.slice(11, 16)} onChangeText={(x) => setStart(start.slice(0, 10), x)} /></View>
                </View>
              ) : <LabField label="Started" value={start ? `${start.slice(11, 16)}, ${dmy(start)}` : '-'} editable={false} onChangeText={() => {}} style={s.f1} />}
              <View style={[{ marginBottom: 14 }, !isPhone && { flex: 1 }]}>
                <Text style={s.lab}>Take out at</Text>
                <View style={s.out}>
                  <Text style={s.outT}>{end ? end.slice(11, 16) : '-'}</Text>
                  <Text style={s.outS}>{end ? dmy(end) : ''}</Text>
                </View>
              </View>
            </Line>
          </View>
        )}

        {tab === 'PARAM' && (
          <View style={s.card}>
            {t.results.map((r, i) => (
              <Line key={r.id} title={r.name} isPhone={isPhone} last={i === t.results.length - 1}>
                <LabField label="Actual" unit={r.unit || undefined} numeric value={actual[r.id] ?? ''} onChangeText={(x) => setActual((p) => ({ ...p, [r.id]: x }))} editable={editable} style={s.f1}
                  hint={`Target ${r.target_value ?? '-'}  ·  Min ${r.min_value ?? '-'}  ·  Max ${r.max_value ?? '-'}`} />
                {r.is_ok != null && <View style={!isPhone && { marginTop: 38 }}><Badge tone={Number(r.is_ok) ? 'ok' : 'danger'} text={Number(r.is_ok) ? 'Within limit' : 'Out of limit'} /></View>}
              </Line>
            ))}
          </View>
        )}

        {types.includes(tab) && (
          <View style={[s.card, { paddingVertical: 16 }]}>
            <SpecialTests plain types={[tab]} value={special} onChange={setSpecial} editable={editable} />
          </View>
        )}

        {tab === 'FINAL' && (
          <View>
            <View style={[s.card, { paddingVertical: 4 }]}>
              {parts.map((k, i) => (
                <Pressable key={k} onPress={() => setTab(k)} accessibilityRole="button" accessibilityLabel={`Open ${NAME[k]}`}
                  style={({ hovered }) => [s.sum, i === parts.length - 1 && { borderBottomWidth: 0 }, hovered && { backgroundColor: COLORS.surface2 }]}>
                  <Text style={[s.sumT, { flex: 1 }]}>{NAME[k]}</Text>
                  {filled(k) ? <Text style={[s.sumV, { marginRight: 6 }]}>{valueOf(k)}</Text> : <View><Badge tone="warn" text="To fill" /></View>}
                  <MCI name="chevron-right" size={20} color={COLORS.greyLight} />
                </Pressable>
              ))}
            </View>
            <View style={s.card}>
              {editable ? (
                <View style={{ paddingTop: 14 }}>
                  <Text style={[s.lab, { marginBottom: 0 }]}>Result</Text>
                  <View style={[s.chips, { marginTop: 8, flexWrap: 'wrap' }]}>
                    {Object.keys(RESULTS).map((r) => {
                      const on = f.result === r; const [icon, text, fg, bg] = RESULTS[r];
                      return (
                        <Pressable key={r} onPress={() => set('result')(r)} accessibilityRole="radio" accessibilityState={{ checked: on }}
                          style={({ hovered }) => [s.chip, hovered && !on && { borderColor: fg }, on && { backgroundColor: bg, borderColor: fg }]}>
                          <MCI name={icon} size={20} color={on ? fg : COLORS.greyLight} />
                          <Text style={[s.chipT, on && { color: fg }]}>{text}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                  <LabField label="Observations (optional)" multiline value={f.observations} onChangeText={set('observations')} maxLength={500} />
                </View>
              ) : (
                <View style={[s.sum, { borderBottomWidth: 0 }]}>
                  <View style={{ flex: 1, minWidth: 0, marginRight: 12 }}>
                    <Text style={s.sumT}>Result</Text>
                    {!!t.observations && <Text style={s.bigF}>{t.observations}</Text>}
                  </View>
                  <View><Badge tone={TONE[t.result] || 'warn'} text={saved[1]} /></View>
                </View>
              )}
            </View>
            {editable && t.result !== 'PASS' && t.submit_state != null && <InfoBox text="Choose Pass and press Save result. Then Submit for Approval appears here." />}
            {finalStep}
          </View>
        )}
      </View>
    </View>
  );
  return shell(<Hold node={body} />, <Hold node={footer} />);
}