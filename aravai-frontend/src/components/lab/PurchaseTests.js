// Purchase > Raw Material Lab Test. The tests come from Material Master (no checklist here). Every test is its own tab and is saved on its own.
//   ONE "Test details" block sits above the tabs: date, material, default code, PO, vendor and the Material Code typed by the lab
//   (shared by every tab, saved with each test and on its own with "Save Material Code").
//   Sieve tab = the Sieve Analysis worksheet with ONE extra column "BD (Bulk Density)": one value typed by the lab and
//   saved with the Sieve Test. There is no separate Bulk Density form or tab any more (older Bulk Density records are still shown, read-only).
//   With Moisture configured, the Sieve tab opens when the Moisture Test is complete (PASS / FAIL).
import React, { useEffect, useMemo, useState } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text, Button } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { moistureCalc, moistureFields } from './labStatus';
import api, { errMsg } from '../../api';
import FormField from '../FormField';
import FormRow from '../FormRow';
import DateField from '../DateField';
import TimeField from '../TimeField';
import Badge from '../Badge';
import { ErrorBox, InfoBox } from '../FormBits';
import ExcelBar from './ExcelBar';
import SpecialTests, { specialInputs } from './SpecialTests';
import useLayout from '../../hooks/useLayout';
import SieveSheet, { calcSheet } from '../../screens/lab/SieveSheet';
import { COLORS } from '../../theme';

const ORDER = ['MOISTURE', 'SIEVE', 'COLOUR', 'HEAT', 'CURCUMIN', 'PIPERINE', 'BULK_DENSITY'];   // BULK_DENSITY only for older tests that had it separately
const LABEL = { MOISTURE: 'Moisture', SIEVE: 'Sieve', BULK_DENSITY: 'Bulk Density', COLOUR: 'ASTA Colour', HEAT: 'Heat', CURCUMIN: 'Curcumin', PIPERINE: 'Piperine' };
const ICON = { MOISTURE: 'water-percent', SIEVE: 'grid', BULK_DENSITY: 'cube-outline', COLOUR: 'palette-outline', HEAT: 'fire', CURCUMIN: 'flask-outline', PIPERINE: 'flask-outline' };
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
const withRows = (saved, base) => (Array.isArray(saved) && saved.length ? saved : (base || []).map((r) => ({ ...r })));

function Section({ letter, title, sub, right, children }) {
  return (
    <View style={s.sec}>
      <View style={s.secHead}>
        <View style={s.secNo}><Text style={s.secNoT}>{letter}</Text></View>
        <View style={{ flex: 1 }}>
          <Text style={s.secT}>{title}</Text>
          {!!sub && <Text style={s.secSub}>{sub}</Text>}
        </View>
        {right}
      </View>
      {children}
    </View>
  );
}
// One test in the row on top: big, with its own state in words. Pressing it opens the test.
function TestTab({ code, no, on, state, locked, onPress }) {
  const color = locked ? COLORS.greyLight : state === 'PASS' ? COLORS.ok : state === 'FAIL' ? COLORS.danger : COLORS.warn;
  const text = locked ? 'Do Moisture first' : state === 'PASS' ? 'Pass' : state === 'FAIL' ? 'Fail' : 'To do';
  return (
    <Pressable onPress={onPress} disabled={locked} accessibilityRole="tab" accessibilityState={{ selected: on, disabled: locked }} accessibilityLabel={`${LABEL[code]}, ${text}`}
      style={({ hovered }) => [s.tTab, on && s.tTabOn, !on && hovered && !locked && { backgroundColor: COLORS.surface2 }, locked && { opacity: 0.55 }]}>
      <View style={[s.tIcon, on && { backgroundColor: COLORS.primary }]}><MCI name={locked ? 'lock-outline' : ICON[code]} size={20} color={on ? '#fff' : COLORS.textSoft} /></View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.tName} numberOfLines={1}>{`${no}. ${LABEL[code]}`}</Text>
        <Text style={[s.tState, { color }]} numberOfLines={1}>{text}</Text>
      </View>
    </Pressable>
  );
}
const Step = ({ no, children }) => <View style={s.step}><View style={s.stepNo}><Text style={s.stepNoT}>{no}</Text></View><Text style={s.stepT}>{children}</Text></View>;

export default function PurchaseTests({ t, editable, onUpdated, onTemplate, onUpload }) {
  const { isPhone } = useLayout();
  const [moist, setMoist] = useState({});
  const [special, setSpecial] = useState({});
  const [sieve, setSieve] = useState({ sample_g: '', rows: [] });
  const [bdVal, setBdVal] = useState('');   // the BD column of the Sieve worksheet
  const [matCode, setMatCode] = useState('');   // the Material Code typed by the lab (one for the whole test record)
  const [res, setRes] = useState({});
  const [obs, setObs] = useState({});
  const [tab, setTab] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const active = ORDER.filter((c) => c !== 'BULK_DENSITY' && (t.selected_tests || []).includes(c));   // Bulk Density is the BD column of Sieve
  const locked = !editable;
  const saved = useMemo(() => Object.fromEntries((t.components || []).map((c) => [c.test_code, c])), [t.components]);
  const stateOf = (c) => (saved[c] && saved[c].result) || 'PENDING';
  const sieveInfo = t.sieve || {};
  const sieveOpen = !active.includes('SIEVE') || sieveInfo.available !== false;

  useEffect(() => {
    const inputs = (code) => obj(saved[code] && saved[code].inputs_json);
    const st = stamp(new Date());
    const mi = inputs('MOISTURE');   // old saved readings (empty dish / dish + sample / after) are shown as the three standard weights
    const { empty_dish_g, tar_g, moisture_g, ...restM } = mi;   // eslint-disable-line no-unused-vars
    setMoist({ temperature_c: '135', started_at: st, ended_at: endOf(st), ...restM, ...moistureFields(mi) });
    setSpecial(specialInputs(SPECIAL, Object.fromEntries(SPECIAL.map((c) => [c, inputs(c)]))));
    const sv = sieveInfo.sieve || {};
    setSieve({ sample_g: sv.sample_g == null ? '' : String(sv.sample_g), rows: withRows(sv.rows, t.sieve_rows) });
    setBdVal(sieveInfo.bd == null || sieveInfo.bd === '' ? '' : String(sieveInfo.bd));
    setMatCode(t.actual_material_code ?? t.default_material_code ?? '');
    setRes(Object.fromEntries(ORDER.map((c) => [c, stateOf(c)])));
    setObs(Object.fromEntries(ORDER.map((c) => [c, (saved[c] && saved[c].observations) || ''])));
    setErr('');
    setTab((cur) => (cur && active.includes(cur) ? cur : active[0] || null));
  }, [t.id, t.components, t.selected_tests, t.actual_material_code]); // eslint-disable-line

  const run = async (key, fn) => { setBusy(key); setErr(''); try { onUpdated((await fn()).data.data); } catch (e) { setErr(errMsg(e)); } setBusy(''); };
  const saveOne = (code, payload, key = code) => run(key, () => api.put(`/lab-tests/${t.id}/results`, { material_code: matCode.trim(), components: { [code]: payload } }));
  const saveCode = () => run('CODE', () => api.put(`/lab-tests/${t.id}/results`, { material_code: matCode.trim() }));
  const saveTab = (code) => {
    if (code === 'MOISTURE') return saveOne(code, { inputs: moist, result: res[code], observations: obs[code] || undefined });
    if (code === 'SIEVE') return saveOne(code, { result: res[code], observations: obs[code] || undefined, inputs: {} });
    return saveOne(code, { inputs: special[code], result: res[code], observations: obs[code] || undefined });
  };
  const saveSection = () => saveOne('SIEVE', { section: 'SIEVE', inputs: { sieve, bd: bdVal } }, 'SIEVE:S');   // worksheet + BD column, saved together

  // live moisture preview (the server recalculates on Save)
  const mcalc = moistureCalc(moist);
  const loss = mcalc.result ? mcalc.result.moisture_loss_g : null;
  const pct = mcalc.result ? mcalc.result.moisture_pct : null;
  const setM = (k) => (v) => setMoist((p) => ({ ...p, [k]: v }));
  const setStart = (date, time) => setMoist((p) => { const x = `${date || ''} ${time || ''}`.trim() ? `${date || ''} ${time || ''}` : ''; return { ...p, started_at: x, ended_at: endOf(x) }; });
  const rowSetter = (set) => (i, k) => (v) => set((p) => ({ ...p, rows: p.rows.map((r, x) => (x === i ? { ...r, [k]: v } : r)) }));

  const sheetState = (part, isBd) => {
    const sg = Number(part.sample_g);
    if (!part.rows.length) return { text: 'No mesh rows', tone: 'warn' };
    const c = calcSheet(part.rows.map((r) => (isBd ? { ...r, retained_g: '' } : { ...r, gross_g: '', tare_g: '' })), sg > 0 ? sg : 500);
    if (!(sg > 0)) return { text: 'Enter the sample weight', tone: 'warn' };
    if (c.totalG > sg + 0.5) return { text: `Total ${c.totalG} g is more than the sample ${sg} g`, tone: 'danger' };
    return c.all ? { text: `Average ${c.average}`, tone: 'ok' } : { text: 'Fill every mesh', tone: 'warn' };
  };
  const savedParts = sieveInfo.results || {};

  const RES = { PENDING: ['clock-outline', 'Not finished'], PASS: ['check-circle', 'Pass'], FAIL: ['close-circle', 'Fail'] };
  const resultBlock = (code, label, no) => (
    <View style={s.resBox}>
      <Step no={no}>{`${label} result`}</Step>
      <View style={s.chips}>
        {RESULTS.map((r) => {
          const on = res[code] === r; const [fg, bg] = CHIP[r];
          return (
            <Pressable key={r} disabled={locked} onPress={() => setRes((p) => ({ ...p, [code]: r }))} accessibilityRole="radio" accessibilityState={{ checked: on }}
              style={({ hovered }) => [s.chip, isPhone && { flexGrow: 1 }, hovered && !on && !locked && { borderColor: fg }, on && { backgroundColor: bg, borderColor: fg }]}>
              <MCI name={RES[r][0]} size={20} color={on ? fg : COLORS.greyLight} />
              <Text style={[s.chipT, on && { color: fg }]}>{RES[r][1]}</Text>
            </Pressable>
          );
        })}
      </View>
      <FormField label="Observations (optional)" multiline value={obs[code] || ''} onChangeText={(v) => setObs((p) => ({ ...p, [code]: v }))} maxLength={500} editable={!locked} />
      {editable && (
        <Button mode="contained" icon="content-save-check-outline" buttonColor={COLORS.green} loading={busy === code} disabled={!!busy} onPress={() => saveTab(code)}
          style={s.save} contentStyle={{ height: 46 }} labelStyle={{ fontSize: 15, fontWeight: '800' }}>
          {code === 'SIEVE' ? 'Save Sieve result' : `Save ${label}`}
        </Button>
      )}
    </View>
  );

  if (!active.length) return <InfoBox text="No purchase lab test is set for this material in Material Master." />;
  const overall = t.computed_result || t.result || 'PENDING';

  return (
    <View>
      {/* what is being tested, in one card; the Material Code typed here is shared by every test */}
      <View style={s.head}>
        <View style={s.headTop}>
          <View style={{ flex: 1, minWidth: 200 }}>
            <Text style={s.mat} numberOfLines={1}>{t.material_name}</Text>
            <Text style={s.matSub}>{[`PO ${t.po_number || '-'}`, t.po_date, t.vendor_name].filter(Boolean).join('  ·  ')}</Text>
          </View>
          {!!onTemplate && <ExcelBar onTemplate={onTemplate} onUpload={editable ? onUpload : null} style={{ marginRight: 10 }} />}
          <Badge tone={TONE[overall] || 'warn'} text={`Test ${String(overall).replace(/_/g, ' ').toLowerCase()}`} />
        </View>
        <View style={[s.codeRow, isPhone && { flexDirection: 'column', alignItems: 'stretch' }]}>
          <View style={isPhone ? null : { flex: 1, maxWidth: 420 }}>
            <FormField label="Material code used today *" value={matCode} onChangeText={setMatCode} editable={!locked} maxLength={30} autoCapitalize="characters"
              hint={t.default_material_code ? `Code in Material Master: ${t.default_material_code}` : ' '} />
          </View>
          {editable && <Button mode="outlined" icon="content-save-outline" loading={busy === 'CODE'} disabled={!!busy} onPress={saveCode} style={s.codeBtn} contentStyle={{ height: 50 }}>Save code</Button>}
        </View>
      </View>

      <View style={s.tTabs}>
        {active.map((c, i) => <TestTab key={c} code={c} no={i + 1} on={tab === c} state={stateOf(c)} locked={c === 'SIEVE' && !sieveOpen} onPress={() => setTab(c)} />)}
      </View>

      {tab === 'MOISTURE' && (
        <View style={s.card}>
          <Step no={1}>Weigh before drying</Step>
          <FormRow>
            <FormField label="Dish + raw material (g) *" hint="Tare weight, before drying" numeric value={String(moist.tare_g ?? '')} onChangeText={setM('tare_g')} editable={!locked} />
            <FormField label="Raw material alone (g) *" hint="Only the sample" numeric value={String(moist.raw_g ?? '')} onChangeText={setM('raw_g')} editable={!locked} />
          </FormRow>
          <Step no={2}>Dry it for 2 hours</Step>
          <FormRow>
            <FormField label="Temperature (°C)" numeric value={String(moist.temperature_c ?? '')} onChangeText={setM('temperature_c')} editable={!locked} />
            {!locked && <DateField floating label="Start date" value={(moist.started_at || '').slice(0, 10)} onChangeText={(x) => setStart(x, (moist.started_at || '').slice(11, 16))} />}
            {!locked && <TimeField label="Start time" value={(moist.started_at || '').slice(11, 16)} onChangeText={(x) => setStart((moist.started_at || '').slice(0, 10), x)} />}
            <FormField label="Take out at" value={moist.ended_at || ''} editable={false} hint="Start + 2 hours, filled by itself" style={{ backgroundColor: COLORS.surface2 }} onChangeText={() => {}} />
          </FormRow>
          <Step no={3}>Weigh after drying</Step>
          <View style={[{ flexDirection: 'row', alignItems: 'flex-start' }, isPhone && { flexDirection: 'column', alignItems: 'stretch' }]}>
            <View style={isPhone ? null : { flex: 1, marginRight: 12 }}>
              <FormField label="Dish + dried material (g) *" hint="Tare weight, after drying" numeric value={String(moist.dried_g ?? '')} onChangeText={setM('dried_g')} editable={!locked} />
            </View>
            <View style={[s.big, !isPhone && { flex: 1 }, pct != null && { backgroundColor: COLORS.okBg, borderColor: '#BFE6D2' }]}>
              <View style={{ flex: 1 }}>
                <Text style={s.bigL}>Moisture</Text>
                <Text style={s.bigF}>{mcalc.error || (loss == null ? 'Shown when the 3 weights are entered' : `Weight lost ${loss.toFixed(3)} g`)}</Text>
              </View>
              <Text style={[s.bigV, pct == null && { color: COLORS.grey }]}>{pct == null ? '-' : `${pct.toFixed(2)} %`}</Text>
            </View>
          </View>
          {resultBlock('MOISTURE', 'Moisture', 4)}
        </View>
      )}

      {tab === 'SIEVE' && (
        <View>
          <Section letter="1" title="Sieve Analysis" sub="Retained grams per mesh (Arrow Up / Down moves between rows) and the BD (Bulk Density) value"
            right={<Badge tone={sheetState(sieve, false).tone} text={sheetState(sieve, false).text} />}>
            <View style={{ maxWidth: 320 }}>
              <FormField label="Sieve sample total weight (g) *" numeric value={sieve.sample_g} onChangeText={(v) => setSieve((p) => ({ ...p, sample_g: v }))} editable={!locked} hint="Usually about 500 g. Enter the actual weight." />
            </View>
            <SieveSheet rows={sieve.rows} onRow={rowSetter(setSieve)} sampleG={sieve.sample_g || 500} locked={locked} mode="SIEVE"
              showBd bdValue={bdVal} onBd={setBdVal} />
            {editable && <Button mode="outlined" icon="content-save-outline" loading={busy === 'SIEVE:S'} disabled={!!busy} onPress={saveSection} style={s.secBtn}>Save Sieve Analysis + BD</Button>}
            {!!savedParts.sieve && <Text style={s.savedT}>{`Saved · average ${savedParts.sieve.average}${savedParts.bd != null ? ` · BD ${savedParts.bd}` : ''}`}</Text>}
            {/* older tests: their mesh-wise Bulk Density worksheet is kept in the database and shown here, read-only */}
            {!!savedParts.bulk_density && savedParts.bd_source === 'OLD_WORKSHEET' && <Text style={s.lockNote}>{`Older Bulk Density record (average ${savedParts.bulk_density.average}) is used as BD until a BD value is typed.`}</Text>}
            {!!saved.BULK_DENSITY && <Text style={s.lockNote}>{`Older separate Bulk Density test: ${saved.BULK_DENSITY.result}${obj(saved.BULK_DENSITY.results_json).average != null ? `, average ${obj(saved.BULK_DENSITY.results_json).average}` : ''} (kept as history)`}</Text>}
          </Section>
          <View style={s.card}>{resultBlock('SIEVE', 'Sieve', 2)}</View>
        </View>
      )}

      {SPECIAL.includes(tab) && (
        <View style={s.card}>
          <SpecialTests types={[tab]} value={special} onChange={setSpecial} editable={!locked} />
          {resultBlock(tab, LABEL[tab], 2)}
        </View>
      )}

      <ErrorBox text={err} />
    </View>
  );
}

const s = StyleSheet.create({
  head: { backgroundColor: COLORS.surface2, borderWidth: 1, borderColor: COLORS.border, borderRadius: 14, padding: 16, paddingBottom: 6, marginBottom: 14 },
  headTop: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  codeRow: { flexDirection: 'row', alignItems: 'flex-start' },
  codeBtn: { borderRadius: 10, borderColor: COLORS.border, backgroundColor: '#fff', marginLeft: 12, marginTop: 6, marginBottom: 10 },
  tTabs: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 14 },
  tTab: { flexGrow: 1, flexBasis: 170, flexDirection: 'row', alignItems: 'center', padding: 12, borderRadius: 14, borderWidth: 1.5, borderColor: COLORS.border, backgroundColor: '#fff' },
  tTabOn: { borderColor: COLORS.primary, backgroundColor: COLORS.primarySoft },
  tIcon: { width: 38, height: 38, borderRadius: 11, marginRight: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.greyBg },
  tName: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  tState: { fontSize: 12.5, fontWeight: '700', marginTop: 1 },
  step: { flexDirection: 'row', alignItems: 'center', marginTop: 4, marginBottom: 10 },
  stepNo: { width: 26, height: 26, borderRadius: 13, marginRight: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.primarySoft },
  stepNoT: { fontSize: 13.5, fontWeight: '900', color: COLORS.primary },
  stepT: { fontSize: 15.5, fontWeight: '800', color: COLORS.text },
  save: { alignSelf: 'flex-start', borderRadius: 11, marginTop: 4 },
  mat: { fontSize: 20, fontWeight: '900', color: COLORS.text },
  matSub: { fontSize: 13.5, fontWeight: '600', color: COLORS.grey, marginTop: 2 },
  lockNote: { fontSize: 12.5, fontWeight: '700', color: COLORS.warn, marginTop: -6, marginBottom: 10 },
  card: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 14, backgroundColor: '#fff', padding: 18, marginBottom: 10 },
  sec: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 14, backgroundColor: '#fff', padding: 14, marginBottom: 12 },
  secHead: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  secNo: { width: 28, height: 28, borderRadius: 8, backgroundColor: COLORS.primarySoft, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  secNoT: { fontSize: 14, fontWeight: '900', color: COLORS.primary },
  secT: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  secSub: { fontSize: 12, fontWeight: '500', color: COLORS.grey, marginTop: 1 },
  secBtn: { alignSelf: 'flex-start', borderRadius: 10, borderColor: COLORS.border },
  savedT: { fontSize: 12, fontWeight: '700', color: COLORS.ok, marginTop: 6 },
  big: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.surface2, borderRadius: 14, borderWidth: 1, borderColor: COLORS.border, paddingHorizontal: 16, paddingVertical: 12, marginVertical: 8 },
  bigL: { fontSize: 14, fontWeight: '800', color: COLORS.textSoft },
  bigF: { fontSize: 12, fontWeight: '500', color: COLORS.grey, marginTop: 2 },
  bigV: { fontSize: 26, fontWeight: '900', color: COLORS.ok },
  resBox: { borderTopWidth: 1, borderTopColor: COLORS.line, paddingTop: 10, marginTop: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', marginVertical: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', minWidth: 130, height: 48, paddingHorizontal: 18, borderRadius: 12, borderWidth: 1.5, borderColor: COLORS.border, backgroundColor: '#fff', marginRight: 10, marginBottom: 6 },
  chipT: { marginLeft: 7, fontSize: 15, fontWeight: '800', color: COLORS.grey },
});