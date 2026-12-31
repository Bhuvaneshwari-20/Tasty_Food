// Purchase > Raw Material Lab Test, for a material that has no test list in Material Master (one form for everything).
// Same page as PurchaseTests: the parts of the form are steps on the left, the open part is on the right, the last step has the result and the ONE approval.
// Only the look is here. The values, the calculation and the Save (one save for the whole form) stay in LabTestModal.
import React from 'react';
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
import { Line, Hold, labStyles as s } from './PurchaseTests';
import { COLORS } from '../../theme';

const NAME = { DRY: 'Moisture test', PARAM: 'Parameters', CURCUMIN: 'Curcumin', HEAT: 'Heat', COLOUR: 'ASTA Colour', PIPERINE: 'Piperine', FINAL: 'Result and approval' };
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
  const types = specialTypes(t.material_name);
  const steps = ['DRY', ...(t.results.length ? ['PARAM'] : []), ...types, 'FINAL'];
  const answer = (k) => specialAnswer(k, special[k]);
  const filled = (k) => (k === 'DRY' ? has(f.sample_weight_g) && has(f.total_weight_g) && has(f.final_weight_g) && has(f.started_at) && has(f.ended_at)
    : k === 'PARAM' ? t.results.every((r) => has(actual[r.id])) : k === 'FINAL' ? t.result === 'PASS' : answer(k) != null);
  const valueOf = (k) => (k === 'DRY' ? [has(f.sample_weight_g) && `${f.sample_weight_g} g`, has(f.temperature_c) && `${f.temperature_c} °C`].filter(Boolean).join(' · ')
    : k === 'PARAM' ? `${t.results.filter((r) => has(actual[r.id])).length} of ${t.results.length}` : answer(k));
  const parts = steps.slice(0, -1);
  const missing = parts.filter((k) => !filled(k));
  const saved = RESULTS[t.result] || RESULTS.PENDING;
  const start = f.started_at || '';
  const end = f.ended_at || '';

  // same three weights as the Moisture Test form. Saved as: sample = raw material, tare (empty dish) = dish + material - raw material
  const setW = (k) => (v) => {
    set(k)(v);
    const full = k === 'total_weight_g' ? v : f.total_weight_g;
    const raw = k === 'sample_weight_g' ? v : f.sample_weight_g;
    set('tare_weight_g')(has(full) && has(raw) ? String(Math.round((Number(full) - Number(raw)) * 1000) / 1000) : '');
  };
  const loss = has(f.total_weight_g) && has(f.final_weight_g) ? Math.round((Number(f.total_weight_g) - Number(f.final_weight_g)) * 1000) / 1000 : null;
  const pct = loss != null && loss >= 0 && Number(f.sample_weight_g) > 0 ? Math.round((loss / Number(f.sample_weight_g)) * 10000) / 100 : null;

  const footer = (
    <View style={{ flex: 1 }}>
      {!!error && <ErrorBox text={error} />}
      <View style={s.foot}>
        {!isPhone && <Text style={s.footT}>{`${parts.length - missing.length} of ${parts.length} filled`}</Text>}
        <View style={{ flex: 1 }} />
        {editable
          ? <Button mode="contained" icon="content-save-check-outline" buttonColor={COLORS.primary} loading={busy} disabled={busy} onPress={onSave} style={s.save} contentStyle={{ height: 44 }} labelStyle={s.saveT}>Save result</Button>
          : <Button mode="outlined" onPress={onClose} style={s.back} contentStyle={{ height: 44 }}>Close</Button>}
      </View>
    </View>
  );

  const body = (
    <View>
      {sampleBox}
      <View style={split && { flexDirection: 'row', alignItems: 'flex-start', gap: 18 }}>
        <View style={split && { flex: 1, minWidth: 0 }}>
        <Text style={s.title}>{`1. ${NAME.DRY}`}</Text>
        {(
          <View style={s.card}>
            <Line title="Sample" isPhone={isPhone}>
              <LabField label="Dish + raw material" unit="g" numeric value={f.total_weight_g} onChangeText={setW('total_weight_g')} editable={editable} style={s.f1} />
              <LabField label="Raw material alone" unit="g" numeric value={f.sample_weight_g} onChangeText={setW('sample_weight_g')} editable={editable} style={s.f1} />
              <LabField label="Temperature" unit="°C" numeric value={f.temperature_c} onChangeText={set('temperature_c')} editable={editable} style={s.f1} />
            </Line>
            <Line title="Dry it for 2 hours" isPhone={isPhone}>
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
            <Line title="After drying" isPhone={isPhone} last>
              <LabField label="Dish + dried material" unit="g" numeric value={f.final_weight_g} onChangeText={set('final_weight_g')} editable={editable} style={s.f1}
                hint={pct == null ? 'Moisture shows when the 3 weights are entered' : `Weight lost ${loss} g  ·  Moisture ${pct} %`} />
            </Line>
          </View>
        )}

        {types.map((k) => (
          <View key={k}>
            <Text style={s.title}>{NAME[k]}</Text>
            <View style={[s.card, { paddingVertical: 16 }]}>
              <SpecialTests plain types={[k]} value={special} onChange={setSpecial} editable={editable} />
            </View>
          </View>
        ))}
        </View>
        <View style={split && { flex: 1, minWidth: 0 }}>
        {t.results.length > 0 && <Text style={s.title}>{`2. ${NAME.PARAM}`}</Text>}
        {t.results.length > 0 && (
          <View style={s.card}>
            {t.results.map((r, i) => (
              <Line key={r.id} title={r.name} isPhone={isPhone} last={i === t.results.length - 1}>
                <LabField label="Actual" unit={r.unit || undefined} numeric value={/moisture/i.test(r.name) && pct != null ? String(pct) : actual[r.id] ?? ''} onChangeText={(x) => setActual((p) => ({ ...p, [r.id]: x }))} editable={editable && !(/moisture/i.test(r.name) && pct != null)} style={s.f1}
                  hint={`Target ${r.target_value ?? '-'}  ·  Min ${r.min_value ?? '-'}  ·  Max ${r.max_value ?? '-'}`} />
                {r.is_ok != null && <View style={!isPhone && { marginTop: 38 }}><Badge tone={Number(r.is_ok) ? 'ok' : 'danger'} text={Number(r.is_ok) ? 'Within limit' : 'Out of limit'} /></View>}
              </Line>
            ))}
          </View>
        )}

        </View>
      </View>
        <Text style={s.title}>Result and approval</Text>
        {(
          <View>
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
  );
  return shell(<Hold node={body} />, <Hold node={footer} />);
}