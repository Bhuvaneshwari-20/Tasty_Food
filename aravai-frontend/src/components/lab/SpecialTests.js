// Turmeric (curcumin) / chilli (heat, ASTA colour) / pepper (piperine) tests of a purchased raw material. Same notebook formulas as the after-blending tests.
// Keep the name rules and formulas the same as the backend (src/utils/labSpecial.js, labFormulas.js). The server works out the saved values itself.
import React from 'react';
import { View, StyleSheet, TextInput } from 'react-native';
import { Text } from 'react-native-paper';
import FormField from '../FormField';
import FormRow from '../FormRow';
import LabField from './LabField';
import { COLORS } from '../../theme';

const RULES = [
  [/turmeric|tumeric|manjal/i, ['CURCUMIN']],
  [/chill?[iy]|milagai/i, ['HEAT', 'COLOUR']],
  [/pepper|milagu/i, ['PIPERINE']],
];
export const specialTypes = (name) => RULES.filter(([re]) => re.test(name || '')).flatMap(([, types]) => types);

const DEFAULTS = {
  CURCUMIN: { sample_g: '0.3', dilution: '250', e1: '1658' },
  COLOUR: { sample_g: '0.3' },
  HEAT: {},
  PIPERINE: { dilution: '25000', standard: [2, 3, 4, 5, 6].map((ml) => ({ ml: String(ml), absorbance: '' })) },
};
export const specialInputs = (types, saved) => Object.fromEntries(types.map((k) => [k, { ...DEFAULTS[k], ...((saved || {})[k] || {}) }]));

const TITLE = { CURCUMIN: 'Curcumin content', HEAT: 'Heat value', COLOUR: 'ASTA colour', PIPERINE: 'Piperine content' };
const FIELDS = {
  CURCUMIN: [['absorbance', 'Absorbance 420 nm'], ['dilution', 'Dilution factor'], ['sample_g', 'Sample (g)'], ['e1', 'E1% of curcumin']],
  HEAT: [['b248', 'B (248 nm)'], ['d248', 'D (248 nm)'], ['b296', 'B (296 nm)'], ['d296', 'D (296 nm)']],
  COLOUR: [['absorbance', 'Observation (absorbance)'], ['sample_g', 'Sample (g)']],
  PIPERINE: [['absorbance', 'Sample absorbance 342.5 nm'], ['dilution', 'Dilution factor'], ['sample_g', 'Sample (g)']],
};
const n = (v) => (v === undefined || v === null || String(v).trim() === '' ? NaN : Number(v));
const r2 = (x) => Math.round(x * 100) / 100;
const cut2 = (x) => Math.floor(x * 100 + 1e-9) / 100;
const e1Of = (r) => r2((n(r.absorbance) * 100 * 100 * 100) / (0.1 * 10 * n(r.ml) * 97));
const e1Avg = (rows) => {
  const list = (rows || []).map(e1Of).filter(Number.isFinite);
  return list.length ? r2(list.reduce((a, b) => a + b, 0) / list.length) : NaN;
};
const HEAT_W = 20;   // same as the server (labFormulas heat_weight_g)
const heatSteps = (x) => {
  const p248 = (2500 * (n(x.b248) - n(x.d248))) / (314 * HEAT_W);
  const p296 = (2500 * (n(x.b296) - n(x.d296))) / (127 * HEAT_W);
  const avg = (p248 + p296) / 2;
  return { p248, p296, avg, value: r2((avg * 1000000) / 6.6) };
};
const f7 = (v) => (Number.isFinite(v) ? v.toFixed(7) : '-');

// live answer while typing: { formula, value } (value null until every reading is in)
function preview(type, x) {
  const show = (v, key) => (Number.isFinite(n(v)) ? v : key);
  let value; let formula;
  if (type === 'CURCUMIN') {
    value = r2((n(x.absorbance) * n(x.dilution) * 100) / (n(x.sample_g) * n(x.e1)));
    formula = `( ${show(x.absorbance, 'absorbance')} × ${x.dilution || '-'} × 100 ) ÷ ( ${x.sample_g || '-'} × 1 × ${x.e1 || '-'} )`;
  } else if (type === 'COLOUR') {
    value = cut2((n(x.absorbance) * 16.4) / n(x.sample_g));
    formula = `( ${show(x.absorbance, 'observation')} × 16.4 ) ÷ ${x.sample_g || '-'}`;
  } else if (type === 'HEAT') {
    value = heatSteps(x).value;
    formula = `Heat = Average × 1000000 ÷ 6.6   (W = ${HEAT_W} g)`;
  } else {
    const avg = e1Avg(x.standard);
    value = r2((n(x.absorbance) * n(x.dilution)) / (n(x.sample_g) * avg));
    formula = `( ${show(x.absorbance, 'absorbance')} × ${x.dilution || '-'} ) ÷ ( ${x.sample_g || 'sample'} × ${Number.isFinite(avg) ? avg : 'average E1%'} )`;
  }
  return { formula, value: Number.isFinite(value) ? value : null };
}
// the answer of one test as text (null until every reading is in), for the step list
export const specialAnswer = (type, x) => { const p = preview(type, x || {}); return p.value == null ? null : `${p.value}${UNIT[type]}`; };
const UNIT = { CURCUMIN: ' %', PIPERINE: ' %', HEAT: '', COLOUR: '' };

export default function SpecialTests({ types, value, onChange, editable, plain }) {
  const set = (type, key) => (v) => onChange({ ...value, [type]: { ...value[type], [key]: v } });
  const setStd = (i) => (v) => set('PIPERINE', 'standard')(value.PIPERINE.standard.map((r, k) => (k === i ? { ...r, absorbance: v } : r)));
  // plain = already inside a card (Raw Material Lab Test): no second border, big boxes, the answer in a green strip
  return types.map((type) => {
    const x = value[type] || {};
    const p = preview(type, x);
    return (
      <View key={type} style={plain ? null : s.card}>
        {!plain && <Text style={s.title}>{TITLE[type]}</Text>}
        {type === 'PIPERINE' && (
          // 1) standard readings: one table, one absorbance per sample volume, E1% worked out per row and averaged (same formula as before)
          <View style={s.tbl}>
            <Text style={s.hint}>Step 1 · Standard readings at 342.5 nm   E1% = (A × 100 × 100 × 100) ÷ (0.1 × 10 × ml × 97)</Text>
            <View style={[s.tr, s.th]}>
              <Text style={[s.tc, { flex: 0.5 }]}>S.No</Text><Text style={[s.tc, { flex: 1 }]}>Sample volume</Text>
              <Text style={[s.tc, { flex: 1.4 }]}>Absorbance</Text><Text style={[s.tc, { flex: 1, textAlign: 'right' }]}>E1%</Text>
            </View>
            {(x.standard || []).map((r, i) => (
              <View key={r.ml} style={s.tr}>
                <Text style={[s.tc, { flex: 0.5 }]}>{i + 1}</Text>
                <Text style={[s.tc, { flex: 1, fontWeight: '800' }]}>{`${r.ml} ml`}</Text>
                <View style={{ flex: 1.4, paddingRight: 8 }}>
                  {editable
                    ? <TextInput value={String(r.absorbance ?? '')} onChangeText={(v) => setStd(i)(v.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad" placeholder="0.000" placeholderTextColor="#C9BBAE" style={s.in} />
                    : <Text style={s.tc}>{r.absorbance === '' || r.absorbance == null ? '-' : String(r.absorbance)}</Text>}
                </View>
                <Text style={[s.tc, { flex: 1, textAlign: 'right' }]}>{Number.isFinite(e1Of(r)) ? e1Of(r).toFixed(2) : '-'}</Text>
              </View>
            ))}
            <Text style={s.avg}>{`Average E1%: ${Number.isFinite(e1Avg(x.standard)) ? e1Avg(x.standard).toFixed(2) : '-'}`}</Text>
            <Text style={s.hint}>Step 2 · Sample reading</Text>
          </View>
        )}
        {(type === 'PIPERINE' ? [FIELDS[type]] : [0, 2].map((i) => FIELDS[type].slice(i, i + 2)).filter((pair) => pair.length)).map((pair) => (
          <FormRow key={pair[0][0]}>
            {pair.map(([k, label]) => (plain
              ? <LabField key={k} label={label.replace(' (g)', '')} unit={/\(g\)/.test(label) ? 'g' : undefined} numeric value={String(x[k] ?? '')} onChangeText={set(type, k)} editable={editable} />
              : <FormField key={k} label={label} numeric value={String(x[k] ?? '')} onChangeText={set(type, k)} editable={editable} />))}
          </FormRow>
        ))}
                {type === 'HEAT' && (() => {
          const h = heatSteps(x);
          return (
            <View style={s.steps}>
              <Text style={s.stepL}>{`Sample weight W = ${HEAT_W} g`}</Text>
              <Text style={s.stepL}>{`P248 = 2500 × (B − D) ÷ (314 × ${HEAT_W}) = ${f7(h.p248)}`}</Text>
              <Text style={s.stepL}>{`P296 = 2500 × (B − D) ÷ (127 × ${HEAT_W}) = ${f7(h.p296)}`}</Text>
              <Text style={s.stepL}>{`Average = (P248 + P296) ÷ 2 = ${f7(h.avg)}`}</Text>
            </View>
          );
        })()}
        {plain ? (
          <View style={[s.ans, p.value != null && { backgroundColor: COLORS.okBg, borderColor: '#BFE6D2' }]}>
            <View style={{ flex: 1, marginRight: 12 }}>
              <Text style={s.ansL}>{TITLE[type]}</Text>
              <Text style={[s.hint, { marginBottom: 0, marginTop: 2 }]}>{p.formula}</Text>
            </View>
            <Text style={[s.value, p.value == null && { color: COLORS.grey }]}>{p.value == null ? '-' : `${p.value}${UNIT[type]}`}</Text>
          </View>
        ) : <Text style={s.hint}>{p.formula}</Text>}
        {!plain && <Text style={[s.value, p.value == null && { color: COLORS.grey }]}>{p.value == null ? '-' : `= ${p.value}${UNIT[type]}`}</Text>}
      </View>
    );
  });
}

const s = StyleSheet.create({
  card: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 14, backgroundColor: '#fff', padding: 14, marginBottom: 10 },
  ans: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.surface2, borderRadius: 12, borderWidth: 1, borderColor: COLORS.border, paddingHorizontal: 16, paddingVertical: 12, marginBottom: 6 },
  ansL: { fontSize: 14, fontWeight: '800', color: COLORS.textSoft },
  title: { fontSize: 14.5, fontWeight: '800', color: COLORS.text, marginBottom: 8 },
  hint: { fontSize: 12.5, fontWeight: '500', color: COLORS.grey, marginBottom: 6 },
  stdRow: { flexDirection: 'row', alignItems: 'center' },
  ml: { width: 46, fontSize: 14, fontWeight: '800', color: COLORS.text },
  e1: { width: 110, textAlign: 'right', fontSize: 13, fontWeight: '700', color: COLORS.textSoft },
  avg: { fontSize: 14, fontWeight: '800', color: COLORS.text, marginVertical: 10 },
  tbl: { marginBottom: 4 },
  tr: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: COLORS.line, paddingVertical: 6 },
  th: { backgroundColor: COLORS.surface2, borderRadius: 6 },
  tc: { fontSize: 13.5, fontWeight: '600', color: COLORS.text, paddingHorizontal: 6 },
  in: { height: 40, borderWidth: 1, borderColor: COLORS.border, borderRadius: 8, paddingHorizontal: 8, fontSize: 15, fontWeight: '700', color: COLORS.text, backgroundColor: '#fff', textAlign: 'right' },
  value: { fontSize: 26, fontWeight: '800', color: COLORS.ok },
    steps: { backgroundColor: COLORS.surface2, borderRadius: 10, padding: 10, marginBottom: 8 },
  stepL: { fontSize: 13, fontWeight: '700', color: COLORS.textSoft, marginBottom: 3 },
});
