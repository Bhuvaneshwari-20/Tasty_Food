// Purchase > Raw Material Lab Test. The tests come from Material Master (no checklist here). Every test is its own tab and is saved on its own.
//   Steps on the left (Moisture, Sieve, ...), the open step on the right, one Save button at the bottom. PASS saved = the next step opens by itself.
//   The last step is the ONE final approval for the whole material (finalStep, given by LabTestModal). There is no approval inside the tests.
//   Sieve tab = the Sieve Analysis worksheet with ONE extra column "BD (Bulk Density)": one value typed by the lab and
//   saved with the Sieve Test. There is no separate Bulk Density form or tab any more (older Bulk Density records are still shown, read-only).
//   With Moisture configured, the Sieve tab opens when the Moisture Test is complete (PASS / FAIL).
import React, { useEffect, useMemo, useState, useRef } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text, Button } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { moistureCalc, moistureFields } from './labStatus';
import api, { errMsg } from '../../api';
import LabField from './LabField';
import DateField from '../DateField';
import TimeField from '../TimeField';
import Badge from '../Badge';
import { ErrorBox, InfoBox } from '../FormBits';
import { mainValue } from './ApprovalPanel';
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

function Section({ title, sub, right, children }) {
  return (
    <View style={s.sec}>
      <View style={s.secHead}>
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
// One step in the list: number (or tick / cross when it is finished), name, and its state in words
export function StepRow({ no, name, on, state, text, locked, onPress, small }) {
  const color = locked ? COLORS.greyLight : state === 'PASS' ? COLORS.ok : state === 'FAIL' ? COLORS.danger : on ? COLORS.primary : COLORS.grey;
  const icon = locked ? 'lock-outline' : state === 'PASS' ? 'check' : state === 'FAIL' ? 'close' : null;
  return (
    <Pressable onPress={onPress} disabled={locked} accessibilityRole="tab" accessibilityState={{ selected: on, disabled: locked }} accessibilityLabel={`${name}, ${text}`}
      style={({ hovered }) => [s.st, small && s.stSmall, on && s.stOn, !on && hovered && !locked && { borderColor: COLORS.greyLight }, locked && { opacity: 0.6 }]}>
      <View style={[s.stNo, { backgroundColor: state === 'PENDING' && !on ? COLORS.greyBg : color }, locked && { backgroundColor: COLORS.greyBg }]}>
        {icon ? <MCI name={icon} size={17} color={locked ? COLORS.grey : '#fff'} /> : <Text style={[s.stNoT, on && { color: '#fff' }]}>{no}</Text>}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.stT} numberOfLines={2}>{name}</Text>
        <Text style={[s.stS, { color: state === 'PENDING' && !locked ? COLORS.warn : color }]} numberOfLines={2}>{text}</Text>
      </View>
    </Pressable>
  );
}
// a line of the open step: what to do on the left, the boxes to fill on the right (below each other on a phone)
export function Line({ no, title, isPhone, last, children }) {
  return (
    <View style={[s.line, isPhone && { flexDirection: 'column', alignItems: 'stretch' }, last && { borderBottomWidth: 0 }]}>
      <View style={[s.lineL, isPhone && { width: '100%', marginBottom: 12, paddingTop: 0 }]}>
        {!!no && <View style={s.stepNo}><Text style={s.stepNoT}>{no}</Text></View>}
        <Text style={s.lineT}>{title}</Text>
      </View>
      <View style={[!isPhone && { flex: 1, flexDirection: 'row', gap: 12 }, { minWidth: 0 }]}>{children}</View>
    </View>
  );
}
// (StepRow, Line, Hold and labStyles are shared with RawTestSteps)
// keeps the finished screen in one piece when it is handed to the page shell
export const Hold = ({ node }) => node;

export default function PurchaseTests({ t, editable, onUpdated, onTemplate, onUpload, shell, finalStep, onClose, error, sampleBox }) {
  const { isPhone, contentWidth } = useLayout();
  const split = contentWidth >= 900;   // steps on the left; smaller screens: steps on top
  const [moist, setMoist] = useState({});
  const [special, setSpecial] = useState({});
  const [sieve, setSieve] = useState({ sample_g: '', rows: [] });
  const [bdVal, setBdVal] = useState('');   // the BD column of the Sieve worksheet
  const [matCode, setMatCode] = useState('');   // the Material Code typed by the lab (one for the whole test record)
  const [res, setRes] = useState({});
  const [obs, setObs] = useState({});
  const justSaved = useRef(null);   // the section just saved; typed values of the other sections are kept
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [base, setBase] = useState({});   // what each step looked like when it was last saved: an unchanged finished step is not saved again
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
    const sv = sieveInfo.sieve || {};
    const now = {
      id: t.id,
      moist: { temperature_c: '135', started_at: st, ended_at: endOf(st), ...restM, ...moistureFields(mi) },
      special: specialInputs(SPECIAL, Object.fromEntries(SPECIAL.map((c) => [c, inputs(c)]))),
      sieve: { sample_g: sv.sample_g == null ? '' : String(sv.sample_g), rows: withRows(sv.rows, t.sieve_rows) },
      bdVal: sieveInfo.bd == null || sieveInfo.bd === '' ? '' : String(sieveInfo.bd),
      matCode: t.actual_material_code ?? t.default_material_code ?? '',
      res: Object.fromEntries(ORDER.map((c) => [c, stateOf(c)])),
      obs: Object.fromEntries(ORDER.map((c) => [c, (saved[c] && saved[c].observations) || ''])),
    };
    const same = base.id === t.id;
    const pick = (code, cur, old, server) => (same && justSaved.current !== code && differs(cur, old) ? cur : server);
    const each = (cur, old, server) => Object.fromEntries(ORDER.map((c) => [c, pick(c, cur[c], (old || {})[c], server[c])]));
    setMoist((p) => pick('MOISTURE', p, base.moist, now.moist));
    setSpecial((p) => Object.fromEntries(SPECIAL.map((c) => [c, pick(c, p[c], (base.special || {})[c], now.special[c])])));
    setSieve((p) => pick('SIEVE', p, base.sieve, now.sieve));
    setBdVal((p) => pick('SIEVE', p, base.bdVal, now.bdVal));
    setMatCode((p) => pick('CODE', p, base.matCode, now.matCode));
    setRes((p) => each(p, base.res, now.res));
    setObs((p) => each(p, base.obs, now.obs));
    justSaved.current = null;
    setBase(now);
    setErr('');
  }, [t.id, t.components, t.selected_tests, t.actual_material_code]); // eslint-disable-line

  const run = async (key, fn) => { setBusy(key); setErr(''); justSaved.current = key; let x = null; try { x = (await fn()).data.data; onUpdated(x); } catch (e) { justSaved.current = null; setErr(errMsg(e)); } setBusy(''); return x; };
  const put = (code, payload) => api.put(`/lab-tests/${t.id}/results`, { material_code: matCode.trim(), components: { [code]: payload } });
  const saveCode = () => run('CODE', () => api.put(`/lab-tests/${t.id}/results`, { material_code: matCode.trim() }));
  const differs = (a, b) => JSON.stringify(a) !== JSON.stringify(b);
  const sheetChanged = differs([sieve, bdVal], [base.sieve, base.bdVal]);
  const changed = (code) => differs([res[code], obs[code], matCode], [(base.res || {})[code], (base.obs || {})[code], base.matCode])
    || (code === 'MOISTURE' ? differs(moist, base.moist) : code === 'SIEVE' ? sheetChanged : differs(special[code], (base.special || {})[code]));
  // Save of one section
  const saveTab = async (code) => {
    await run(code, async () => {
      const result = { result: res[code], observations: obs[code] || undefined };
      if (code === 'MOISTURE') return put(code, { inputs: moist, ...result });
      if (code !== 'SIEVE') return put(code, { inputs: special[code], ...result });
      const sheet = sheetChanged ? await put(code, { section: 'SIEVE', inputs: { sieve, bd: bdVal } }) : null;   // worksheet + BD column first, then the result
      return sheet && res[code] === 'PENDING' && !differs([res[code], obs[code]], [base.res[code], base.obs[code]]) ? sheet : put(code, { ...result, inputs: {} });
    });
  };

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
    <Line no={no} title={`${label} result`} isPhone={isPhone} last>
      <View style={s.chips}>
        {RESULTS.map((r) => {
          const on = res[code] === r; const [fg, bg] = CHIP[r];
          return (
            <Pressable key={r} disabled={locked} onPress={() => setRes((p) => ({ ...p, [code]: r }))} accessibilityRole="radio" accessibilityState={{ checked: on }}
              style={({ hovered }) => [s.chip, isPhone && { flex: 1, paddingHorizontal: 6 }, hovered && !on && !locked && { borderColor: fg }, on && { backgroundColor: bg, borderColor: fg }]}>
              <MCI name={RES[r][0]} size={20} color={on ? fg : COLORS.greyLight} />
              <Text style={[s.chipT, on && { color: fg }]} numberOfLines={1}>{RES[r][1]}</Text>
            </Pressable>
          );
        })}
      </View>
      <LabField label="Observations (optional)" value={obs[code] || ''} onChangeText={(v) => setObs((p) => ({ ...p, [code]: v }))} maxLength={500} editable={!locked} multiline style={!isPhone && { flex: 1 }} />
    </Line>
  );

  const wrap = (body, footer) => shell(<Hold node={body} />, footer ? <Hold node={footer} /> : null);
  if (!active.length) return wrap(<InfoBox text="No purchase lab test is set for this material in Material Master." />);
  const WORD = { PENDING: 'To do', PASS: 'Pass', FAIL: 'Fail' };
  const valueOf = (c) => (saved[c] ? mainValue({ test_code: c, results: obj(saved[c].results_json) }) : null);
  const stepLocked = (c) => c === 'SIEVE' && !sieveOpen;
  const todo = active.filter((c) => stateOf(c) === 'PENDING');
  const overall = t.computed_result || t.result || 'PENDING';
  const codeChanged = String(matCode).trim() !== String(base.matCode ?? '').trim();
  const codeBox = (
    <View style={{ maxWidth: 360, marginBottom: 12 }}>
      <LabField label="Material code used today *" value={matCode} onChangeText={setMatCode} editable={!locked} maxLength={30} autoCapitalize="characters" style={{ marginBottom: 6 }}
        hint={t.default_material_code && String(matCode).trim() !== String(t.default_material_code) ? `Code in Material Master: ${t.default_material_code}` : undefined} />
      {editable && codeChanged && <Button mode="outlined" loading={busy === 'CODE'} disabled={!!busy} onPress={saveCode} style={s.codeBtn}>Save code</Button>}
      {!!onTemplate && <ExcelBar onTemplate={onTemplate} onUpload={editable ? onUpload : null} style={{ marginTop: 6 }} />}
    </View>
  );

  const saveBtn = (c) => (editable && (stateOf(c) === 'PENDING' || changed(c)) ? (
    <Button mode="contained" icon="content-save-check-outline" buttonColor={COLORS.primary} loading={busy === c} disabled={!!busy} onPress={() => saveTab(c)}
      style={[s.save, { alignSelf: 'flex-end', marginBottom: 16 }]} contentStyle={{ height: 44 }} labelStyle={s.saveT}>{`Save ${LABEL[c]}`}</Button>
  ) : null);
  const footer = (
    <View style={{ flex: 1 }}>
      {!!(err || error) && <ErrorBox text={err || error} />}
      <View style={s.foot}>
        <Text style={s.footT}>{`${active.length - todo.length} of ${active.length} tests finished`}</Text>
        <View style={{ flex: 1 }} />
        <Button mode="outlined" onPress={onClose} style={s.back} contentStyle={{ height: 44 }}>Close</Button>
      </View>
    </View>
  );
  const takeOut = moist.ended_at || '';

  return wrap(
    <View>
      {codeBox}
      {sampleBox}

      {active.includes('MOISTURE') && <Text style={s.title}>{LABEL.MOISTURE}</Text>}
      {active.includes('MOISTURE') && (
        <View style={s.card}>
          <Line no={1} title="Weigh before drying" isPhone={isPhone}>
            <LabField label="Dish + raw material *" unit="g" hint="Tare weight, before drying" numeric value={String(moist.tare_g ?? '')} onChangeText={setM('tare_g')} editable={!locked} style={s.f1} />
            <LabField label="Raw material alone *" unit="g" hint="Only the sample" numeric value={String(moist.raw_g ?? '')} onChangeText={setM('raw_g')} editable={!locked} style={s.f1} />
          </Line>
          <Line no={2} title="Dry it for 2 hours" isPhone={isPhone}>
            <LabField label="Temperature" unit="°C" numeric value={String(moist.temperature_c ?? '')} onChangeText={setM('temperature_c')} editable={!locked} style={!isPhone && { flex: 0.8 }} />
            {!locked && (
              <View style={[{ flexDirection: 'row', gap: 10 }, !isPhone && { flex: 2.2, marginTop: 18 }]}>
                <View style={{ flex: 1.15 }}><DateField floating label="Start date" value={(moist.started_at || '').slice(0, 10)} onChangeText={(x) => setStart(x, (moist.started_at || '').slice(11, 16))} /></View>
                <View style={{ flex: 1, marginTop: 6 }}><TimeField label="Start time" value={(moist.started_at || '').slice(11, 16)} onChangeText={(x) => setStart((moist.started_at || '').slice(0, 10), x)} /></View>
              </View>
            )}
            <View style={[{ marginBottom: 14 }, !isPhone && { flex: 1 }]}>
              <Text style={s.lab}>Take out at</Text>
              <View style={s.out}>
                <Text style={s.outT}>{takeOut ? takeOut.slice(11, 16) : '-'}</Text>
                <Text style={s.outS}>{takeOut ? takeOut.slice(0, 10).split('-').reverse().join('-') : ''}</Text>
              </View>
            </View>
          </Line>
          <Line no={3} title="Weigh after drying" isPhone={isPhone}>
            <LabField label="Dish + dried material *" unit="g" hint="Tare weight, after drying" numeric value={String(moist.dried_g ?? '')} onChangeText={setM('dried_g')} editable={!locked} style={s.f1} />
            <View style={[s.big, s.f1, pct != null && { backgroundColor: COLORS.okBg, borderColor: '#BFE6D2' }]}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={s.bigL}>Moisture</Text>
                <Text style={[s.bigF, !!mcalc.error && { color: COLORS.danger, fontWeight: '700' }]}>{mcalc.error || (loss == null ? 'Shown when the 3 weights are entered' : `Weight lost ${loss.toFixed(3)} g`)}</Text>
              </View>
              <Text style={[s.bigV, pct == null && { color: COLORS.grey }]}>{pct == null ? '-' : `${pct.toFixed(2)} %`}</Text>
            </View>
          </Line>
          {resultBlock('MOISTURE', 'Moisture', 4)}
        </View>
      )}

      {active.includes('MOISTURE') && saveBtn('MOISTURE')}

      {active.includes('SIEVE') && <Text style={s.title}>{LABEL.SIEVE}</Text>}
      {active.includes('SIEVE') && !sieveOpen && <InfoBox text="Do Moisture first" />}
      {active.includes('SIEVE') && sieveOpen && (
        <View>
          <Section title="Sieve analysis" sub="Type the grams left on each mesh, then the BD value. Arrow Down goes to the next mesh."
            right={<Badge tone={sheetState(sieve, false).tone} text={sheetState(sieve, false).text} />}>
            <View style={{ maxWidth: 320 }}>
              <LabField label="Sample total weight *" unit="g" numeric value={sieve.sample_g} onChangeText={(v) => setSieve((p) => ({ ...p, sample_g: v }))} editable={!locked} hint="Usually about 500 g. Enter the actual weight." />
            </View>
            <SieveSheet rows={sieve.rows} onRow={rowSetter(setSieve)} sampleG={sieve.sample_g || 500} locked={locked} mode="SIEVE"
              showBd bdValue={bdVal} onBd={setBdVal} />
            {!!savedParts.sieve && !sheetChanged && <Text style={s.savedT}>{`Saved · average ${savedParts.sieve.average}${savedParts.bd != null ? ` · BD ${savedParts.bd}` : ''}`}</Text>}
            {/* older tests: their mesh-wise Bulk Density worksheet is kept in the database and shown here, read-only */}
            {!!savedParts.bulk_density && savedParts.bd_source === 'OLD_WORKSHEET' && <Text style={s.lockNote}>{`Older Bulk Density record (average ${savedParts.bulk_density.average}) is used as BD until a BD value is typed.`}</Text>}
            {!!saved.BULK_DENSITY && <Text style={s.lockNote}>{`Older separate Bulk Density test: ${saved.BULK_DENSITY.result}${obj(saved.BULK_DENSITY.results_json).average != null ? `, average ${obj(saved.BULK_DENSITY.results_json).average}` : ''} (kept as history)`}</Text>}
          </Section>
          <View style={s.card}>{resultBlock('SIEVE', 'Sieve')}</View>
        </View>
      )}

      {active.includes('SIEVE') && sieveOpen && saveBtn('SIEVE')}

      {SPECIAL.filter((c) => active.includes(c)).map((c) => (
        <View key={c}>
          <Text style={s.title}>{LABEL[c]}</Text>
          <View style={[s.card, { paddingTop: 16 }]}>
            <SpecialTests plain types={[c]} value={special} onChange={setSpecial} editable={!locked} />
            {resultBlock(c, LABEL[c])}
          </View>
          {saveBtn(c)}
        </View>
      ))}

      <Text style={s.title}>Final approval</Text>
      {todo.length > 0 && overall !== 'FAIL' && <InfoBox text={`Finish first: ${todo.map((c) => LABEL[c]).join(', ')}. One approval is given for all the tests together.`} />}
      {finalStep}
    </View>,
    footer);
}

export const labStyles = StyleSheet.create({   // also used by RawTestSteps
  side: { width: 272, backgroundColor: COLORS.surface2, borderWidth: 1, borderColor: COLORS.border, borderRadius: 14, padding: 12 },
  sideT: { fontSize: 15.5, fontWeight: '800', color: COLORS.text, marginBottom: 10 },
  side2: { borderTopWidth: 1, borderTopColor: COLORS.border, paddingTop: 14, marginTop: 8 },
  title: { fontSize: 17, fontWeight: '800', color: COLORS.text, marginBottom: 10 },
  st: { flexDirection: 'row', alignItems: 'center', minHeight: 60, borderWidth: 1.5, borderColor: COLORS.line, borderRadius: 12, backgroundColor: '#fff', paddingHorizontal: 11, paddingVertical: 8, marginBottom: 8 },
  stOn: { borderColor: COLORS.primary, backgroundColor: COLORS.primarySoft },
  stWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
  stSmall: { flexGrow: 1, flexBasis: 145, marginBottom: 0 },
  stNo: { width: 30, height: 30, borderRadius: 15, marginRight: 11, alignItems: 'center', justifyContent: 'center' },
  stNoT: { fontSize: 14, fontWeight: '800', color: COLORS.textSoft },
  stT: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  stS: { fontSize: 12.5, fontWeight: '700', marginTop: 1 },
  line: { flexDirection: 'row', alignItems: 'flex-start', borderBottomWidth: 1, borderBottomColor: COLORS.line, paddingTop: 14 },
  lineL: { width: 168, flexDirection: 'row', alignItems: 'center', paddingRight: 12, paddingTop: 30 },
  lineT: { flex: 1, fontSize: 14.5, fontWeight: '800', color: COLORS.text },
  stepNo: { width: 26, height: 26, borderRadius: 13, marginRight: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.primarySoft },
  stepNoT: { fontSize: 13.5, fontWeight: '900', color: COLORS.primary },
  f1: { flexGrow: 1, flexShrink: 1, flexBasis: 'auto', minWidth: 0 },
  lab: { fontSize: 13.5, fontWeight: '700', color: COLORS.textSoft, marginBottom: 6 },
  out: { minHeight: 52, justifyContent: 'center', backgroundColor: COLORS.accentSoft, borderRadius: 10, paddingHorizontal: 14 },
  outT: { fontSize: 18, fontWeight: '800', color: COLORS.accentDeep },
  outS: { fontSize: 11.5, fontWeight: '700', color: COLORS.accentDeep },
  big: { flexDirection: 'row', alignItems: 'center', minHeight: 78, backgroundColor: COLORS.surface2, borderRadius: 12, borderWidth: 1, borderColor: COLORS.border, paddingHorizontal: 16, paddingVertical: 10, marginBottom: 14 },
  bigL: { fontSize: 14, fontWeight: '800', color: COLORS.textSoft },
  bigF: { fontSize: 12, fontWeight: '500', color: COLORS.grey, marginTop: 2 },
  bigV: { fontSize: 28, fontWeight: '900', color: COLORS.ok },
  chips: { flexDirection: 'row', gap: 8, marginBottom: 14, marginTop: 24 },
  chip: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', height: 52, paddingHorizontal: 14, borderRadius: 10, borderWidth: 1.5, borderColor: COLORS.border, backgroundColor: '#fff' },
  chipT: { marginLeft: 7, fontSize: 15, fontWeight: '800', color: COLORS.grey },
  card: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 14, backgroundColor: '#fff', paddingHorizontal: 16, marginBottom: 10 },
  sec: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 14, backgroundColor: '#fff', padding: 14, marginBottom: 12 },
  secHead: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  secT: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  secSub: { fontSize: 12, fontWeight: '500', color: COLORS.grey, marginTop: 1 },
  savedT: { fontSize: 12, fontWeight: '700', color: COLORS.ok, marginTop: 6 },
  lockNote: { fontSize: 12.5, fontWeight: '700', color: COLORS.warn, marginTop: 6 },
  sum: { flexDirection: 'row', alignItems: 'center', minHeight: 56, borderBottomWidth: 1, borderBottomColor: COLORS.line, paddingVertical: 8 },
  sumT: { fontSize: 15, fontWeight: '700', color: COLORS.text },
  sumV: { fontSize: 15, fontWeight: '800', color: COLORS.text, marginHorizontal: 14 },
  codeBtn: { alignSelf: 'flex-start', borderRadius: 10, borderColor: COLORS.border, backgroundColor: '#fff' },
  foot: { flexDirection: 'row', alignItems: 'center' },
  footT: { fontSize: 14, fontWeight: '800', color: COLORS.green },
  back: { borderRadius: 10, borderColor: COLORS.border, backgroundColor: '#fff', marginRight: 10 },
  save: { borderRadius: 10 },
  saveT: { fontSize: 14.5, fontWeight: '800' },
});
const s = labStyles;