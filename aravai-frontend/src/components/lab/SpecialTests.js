// Turmeric (curcumin) / chilli (heat, ASTA colour) / pepper (piperine) tests of a purchased raw material. Same notebook formulas as the after-blending tests.
// Keep the name rules and formulas the same as the backend (src/utils/labSpecial.js, labFormulas.js). The server works out the saved values itself.
import React from 'react';
import { View, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import FormField from '../FormField';
import FormRow from '../FormRow';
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
  PIPERINE: [['absorbance', 'Absorbance 342.5 nm'], ['dilution', 'Dilution factor'], ['sample_g', 'Sample (g)']],
};
const n = (v) => (v === undefined || v === null || String(v).trim() === '' ? NaN : Number(v));
const r2 = (x) => Math.round(x * 100) / 100;
const cut2 = (x) => Math.floor(x * 100 + 1e-9) / 100;
const e1Of = (r) => r2((n(r.absorbance) * 100 * 100 * 100) / (0.1 * 10 * n(r.ml) * 97));
const e1Avg = (rows) => {
  const list = (rows || []).map(e1Of).filter(Number.isFinite);
  return list.length ? r2(list.reduce((a, b) => a + b, 0) / list.length) : NaN;
};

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
    const p248 = (2500 * (n(x.b248) - n(x.d248))) / (314 * 20);
    const p296 = (2500 * (n(x.b296) - n(x.d296))) / (127 * 20);
    value = r2((((p248 + p296) / 2) * 1000000) / 6.6);
    formula = 'average of the 248 nm and 296 nm values × 1000000 ÷ 6.6';
  } else {
    const avg = e1Avg(x.standard);
    value = r2((n(x.absorbance) * n(x.dilution)) / (n(x.sample_g) * avg));
    formula = `( ${show(x.absorbance, 'absorbance')} × ${x.dilution || '-'} ) ÷ ( ${x.sample_g || 'sample'} × ${Number.isFinite(avg) ? avg : 'average E1%'} )`;
  }
  return { formula, value: Number.isFinite(value) ? value : null };
}
const UNIT = { CURCUMIN: ' %', PIPERINE: ' %', HEAT: '', COLOUR: '' };

export default function SpecialTests({ types, value, onChange, editable }) {
  const set = (type, key) => (v) => onChange({ ...value, [type]: { ...value[type], [key]: v } });
  const setStd = (i) => (v) => set('PIPERINE', 'standard')(value.PIPERINE.standard.map((r, k) => (k === i ? { ...r, absorbance: v } : r)));
  return types.map((type) => {
    const x = value[type] || {};
    const p = preview(type, x);
    return (
      <View key={type} style={s.card}>
        <Text style={s.title}>{TITLE[type]}</Text>
        {type === 'PIPERINE' && (
          <>
            <Text style={s.hint}>Standard readings at 342.5 nm</Text>
            {(x.standard || []).map((r, i) => (
              <View key={r.ml} style={s.stdRow}>
                <Text style={s.ml}>{`${r.ml} ml`}</Text>
                <View style={{ flex: 1 }}><FormField label="Absorbance" numeric value={String(r.absorbance ?? '')} onChangeText={setStd(i)} editable={editable} /></View>
                <Text style={s.e1}>{Number.isFinite(e1Of(r)) ? `E1% ${e1Of(r).toFixed(2)}` : 'E1% -'}</Text>
              </View>
            ))}
            <Text style={s.avg}>{`Average E1%: ${Number.isFinite(e1Avg(x.standard)) ? e1Avg(x.standard).toFixed(2) : '-'}`}</Text>
          </>
        )}
        {[0, 2].map((i) => FIELDS[type].slice(i, i + 2)).filter((pair) => pair.length).map((pair) => (
          <FormRow key={pair[0][0]}>
            {pair.map(([k, label]) => <FormField key={k} label={label} numeric value={String(x[k] ?? '')} onChangeText={set(type, k)} editable={editable} />)}
          </FormRow>
        ))}
        <Text style={s.hint}>{p.formula}</Text>
        <Text style={[s.value, p.value == null && { color: COLORS.grey }]}>{p.value == null ? '-' : `= ${p.value}${UNIT[type]}`}</Text>
      </View>
    );
  });
}

const s = StyleSheet.create({
  card: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 14, backgroundColor: '#fff', padding: 14, marginBottom: 10 },
  title: { fontSize: 14.5, fontWeight: '800', color: COLORS.text, marginBottom: 8 },
  hint: { fontSize: 12.5, fontWeight: '500', color: COLORS.grey, marginBottom: 6 },
  stdRow: { flexDirection: 'row', alignItems: 'center' },
  ml: { width: 46, fontSize: 14, fontWeight: '800', color: COLORS.text },
  e1: { width: 110, textAlign: 'right', fontSize: 13, fontWeight: '700', color: COLORS.textSoft },
  avg: { fontSize: 14, fontWeight: '800', color: COLORS.text, marginBottom: 10 },
  value: { fontSize: 26, fontWeight: '800', color: COLORS.ok },
});
