// Purchase > Raw Material Lab Test: tick the tests, press Start testing, then only the selected forms appear.
import React, { useEffect, useState } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text, Button } from 'react-native-paper';

import api, { errMsg } from '../../api';
import FormField from '../FormField';
import FormRow from '../FormRow';
import DateField from '../DateField';
import TimeField from '../TimeField';

import Badge from '../Badge';
import { ErrorBox } from '../FormBits';
import SpecialTests, { specialInputs } from './SpecialTests';
import SieveSheet from '../../screens/lab/SieveSheet';
import { COLORS } from '../../theme';
const ORDER = ['MOISTURE', 'SIEVE', 'BULK_DENSITY', 'COLOUR', 'HEAT', 'CURCUMIN', 'PIPERINE'];

const LABEL = {
  MOISTURE: 'Moisture Test',
  SIEVE: 'Sieve Test',
  BULK_DENSITY: 'Bulk Density',
  COLOUR: 'ASTA Colour',
  HEAT: 'Heat Test',
  CURCUMIN: 'Curcumin Test',
  PIPERINE: 'Piperine Test',
};

const SPECIAL = ['CURCUMIN', 'COLOUR', 'HEAT', 'PIPERINE'];
const RESULTS = ['PENDING', 'PASS', 'FAIL'];
const CHIP = { PENDING: [COLORS.warn, COLORS.warnBg], PASS: [COLORS.ok, COLORS.okBg], FAIL: [COLORS.danger, COLORS.dangerBg] };
const TONE = { PENDING: 'warn', PASS: 'ok', FAIL: 'danger' };
const p2 = (n) => String(n).padStart(2, '0');
const stamp = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
const endOf = (s) => {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(String(s || '').trim());
  if (!m) return '';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  d.setHours(d.getHours() + 2);
  return stamp(d);
};
const obj = (x) => { if (!x) return {}; if (typeof x === 'string') { try { return JSON.parse(x); } catch (e) { return {}; } } return x; };
const n = (x) => (x === '' || x == null ? NaN : Number(x));
const r2 = (x) => Math.round(x * 100) / 100;
const r3 = (x) => Math.round(x * 1000) / 1000;

export default function PurchaseTests({ t, editable, onUpdated }) {

  const [moist, setMoist] = useState({});
  const [special, setSpecial] = useState({});
  const [sieve, setSieve] = useState({ sample_g: '500', rows: [] });
  const [bulkDensity, setBulkDensity] = useState({
  sample_g: '500',
  rows: t.sieve_rows || [],
});
  const [res, setRes] = useState({});
  const [obs, setObs] = useState({});
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
const active = ORDER.filter((c) => (t.selected_tests || []).includes(c));
const started = active.length > 0;
  const locked = !editable;

  useEffect(() => {
    const saved = Object.fromEntries((t.components || []).map((c) => [c.test_code, c]));
    const inputs = (code) => obj(saved[code] && saved[code].inputs_json);
  
    const st = stamp(new Date());
    setMoist({ temperature_c: '135', started_at: st, ended_at: endOf(st), ...inputs('MOISTURE') });
    setSpecial(specialInputs(SPECIAL, Object.fromEntries(SPECIAL.map((c) => [c, inputs(c)]))));
    const sv = inputs('SIEVE');
    setSieve({ sample_g: sv.sample_g ?? '500', rows: sv.rows || t.sieve_rows || [] });
    const bd = inputs('BULK_DENSITY');
setBulkDensity({
  sample_g: bd.sample_g ?? '500',
  rows: bd.rows || t.sieve_rows || [],
});
    setRes(Object.fromEntries(ORDER.map((c) => [c, (saved[c] && saved[c].result) || 'PENDING'])));
    setObs(Object.fromEntries(ORDER.map((c) => [c, (saved[c] && saved[c].observations) || ''])));
    setErr('');
  }, [t.id, t.selected_tests, t.components]); // eslint-disable-line


  const run = async (fn) => { setBusy(true); setErr(''); try { onUpdated((await fn()).data.data); } catch (e) { setErr(errMsg(e)); } setBusy(false); };

  const save = () => run(() => {
    const components = {};
    active.forEach((code) => {
     components[code] = {
  inputs:
    code === 'MOISTURE' ? moist :
    code === 'SIEVE' ? sieve :
    code === 'BULK_DENSITY' ? bulkDensity :
    special[code],
  result: res[code],
  observations: obs[code] || undefined,
};
    });
    return api.put(`/lab-tests/${t.id}/results`, { components });
  });

  // live moisture preview (the server recalculates with labFormulas.moisture on Save)
  const d = n(moist.empty_dish_g); const tar = n(moist.tar_g); const aft = n(moist.moisture_g);
  const sample = Number.isFinite(d) && Number.isFinite(tar) ? r3(tar - d) : null;
  const loss = Number.isFinite(tar) && Number.isFinite(aft) ? r3(tar - aft) : null;
  const pct = sample > 0 && loss != null && aft >= d && aft <= tar ? r2((loss / sample) * 100) : null;
  const setM = (k) => (v) => setMoist((p) => ({ ...p, [k]: v }));
  const setStart = (date, time) => setMoist((p) => { const s = `${date || ''} ${time || ''}`.trim() ? `${date || ''} ${time || ''}` : ''; return { ...p, started_at: s, ended_at: endOf(s) }; });



  const resultRow = (code) => (
    <View>
      <View style={s.chips}>
        {RESULTS.map((r) => {
          const on = res[code] === r; const [fg, bg] = CHIP[r];
          return <Pressable key={r} disabled={locked} onPress={() => setRes((p) => ({ ...p, [code]: r }))} style={[s.chip, on && { backgroundColor: bg, borderColor: fg }]}><Text style={[s.chipT, on && { color: fg }]}>{r}</Text></Pressable>;
        })}
      </View>
      <FormField label="Observations" multiline value={obs[code] || ''} onChangeText={(v) => setObs((p) => ({ ...p, [code]: v }))} maxLength={500} editable={!locked} />
    </View>
  );

  return (
    <View>
   {started && (
  <View style={s.box}>
    <Text style={s.sec}>
      REQUIRED TESTS FOR THIS MATERIAL (FROM MATERIAL MASTER)
    </Text>

    <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
      {active.map((c) => (
        <View
          key={c}
          style={{ marginRight: 6, marginBottom: 6 }}
        >
          <Badge
            tone={
              TONE[
                (t.components || []).find((x) => x.test_code === c)?.result || 'PENDING'
              ]
            }
            text={LABEL[c]}
          />
        </View>
      ))}
    </View>
  </View>
)}

      {active.includes('MOISTURE') && (
        <View style={s.card}>
          <Text style={s.title}>Moisture Test</Text>
          <FormRow>
            <FormField label="Empty Dish Weight (g)" numeric value={String(moist.empty_dish_g ?? '')} onChangeText={setM('empty_dish_g')} editable={!locked} />
            <FormField label="Tar Weight: dish + raw material (g)" numeric value={String(moist.tar_g ?? '')} onChangeText={setM('tar_g')} editable={!locked} />
          </FormRow>
          <FormRow>
            <FormField label="After Drying Weight: dish + dried material (g)" numeric value={String(moist.moisture_g ?? '')} onChangeText={setM('moisture_g')} editable={!locked} />
            <FormField label="Drying Temperature (°C)" numeric value={String(moist.temperature_c ?? '')} onChangeText={setM('temperature_c')} editable={!locked} />
          </FormRow>
          {!locked && (
            <FormRow>
              <DateField floating label="Drying start date" value={(moist.started_at || '').slice(0, 10)} onChangeText={(x) => setStart(x, (moist.started_at || '').slice(11, 16))} />
              <TimeField label="Start time" value={(moist.started_at || '').slice(11, 16)} onChangeText={(x) => setStart((moist.started_at || '').slice(0, 10), x)} />
            </FormRow>
          )}
          <FormField label="Drying end (automatic: start + 2 hours)" value={moist.ended_at || ''} editable={false} />
          <Text style={s.hint}>{`Sample weight ${sample == null ? '-' : sample.toFixed(3)} g · Moisture loss ${loss == null ? '-' : loss.toFixed(3)} g`}</Text>
          <Text style={[s.value, pct == null && { color: COLORS.grey }]}>{pct == null ? '-' : `Moisture = ${pct.toFixed(2)} %`}</Text>
          {resultRow('MOISTURE')}
        </View>
      )}
      {active.filter((c) => SPECIAL.includes(c)).map((code) => (
        <View key={code}>
          <SpecialTests types={[code]} value={special} onChange={setSpecial} editable={!locked} />
          {resultRow(code)}
        </View>
      ))}
      {active.includes('SIEVE') && (
        <View style={s.card}>
          <Text style={s.title}>Sieve Test</Text>
          <FormField label="Powder taken for sieve (g)" numeric value={String(sieve.sample_g ?? '')} onChangeText={(v) => setSieve((p) => ({ ...p, sample_g: v }))} editable={!locked} />
          <SieveSheet rows={sieve.rows} onRow={(i, k) => (v) => setSieve((p) => ({ ...p, rows: p.rows.map((r, x) => (x === i ? { ...r, [k]: v } : r)) }))}
            sampleG={sieve.sample_g} locked={locked} mode="SIEVE" />
          {resultRow('SIEVE')}
        </View>
      )}
      {active.includes('BULK_DENSITY') && (
  <View style={s.card}>
    <Text style={s.title}>Bulk Density</Text>

    <FormField
      label="Powder taken for bulk density (g)"
      numeric
      value={String(bulkDensity.sample_g ?? '')}
      onChangeText={(v) =>
        setBulkDensity((p) => ({ ...p, sample_g: v }))
      }
      editable={!locked}
    />

    <SieveSheet
      rows={bulkDensity.rows}
      onRow={(i, k) => (v) =>
        setBulkDensity((p) => ({
          ...p,
          rows: p.rows.map((r, x) =>
            x === i ? { ...r, [k]: v } : r
          ),
        }))
      }
      sampleG={bulkDensity.sample_g}
      locked={locked}
      mode="BULK_DENSITY"
    />

    {resultRow('BULK_DENSITY')}
  </View>
)}
      <ErrorBox text={err} />
      {started && editable && <Button mode="contained" icon="check" buttonColor={COLORS.green} loading={busy} disabled={busy} onPress={save} style={{ marginTop: 6 }}>Save result</Button>}
    </View>
  );
}

const s = StyleSheet.create({
  box: { backgroundColor: COLORS.surface2, borderRadius: 12, borderWidth: 1, borderColor: COLORS.border, padding: 12, marginBottom: 10 },
  sec: { fontSize: 11.5, fontWeight: '700', letterSpacing: 0.8, color: COLORS.grey, marginBottom: 8 },

  hint: { fontSize: 12.5, fontWeight: '500', color: COLORS.grey, marginTop: 4 },
  card: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 14, backgroundColor: '#fff', padding: 14, marginBottom: 10 },
  title: { fontSize: 14.5, fontWeight: '800', color: COLORS.text, marginBottom: 8 },
  value: { fontSize: 24, fontWeight: '800', color: COLORS.ok, marginVertical: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', marginVertical: 6 },
  chip: { paddingHorizontal: 16, paddingVertical: 9, borderRadius: 20, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#fff', marginRight: 8, marginBottom: 6 },
  chipT: { fontSize: 13, fontWeight: '800', color: COLORS.grey },
});