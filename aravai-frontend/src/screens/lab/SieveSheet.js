// src/screens/lab/SieveSheet.js : sieve / bulk-density sheet laid out exactly like the handwritten lab sheet.
// Typed: pan weights (optional) or retained g.  Everything else is worked out live, with the same rules as the server (labFormulas.sieveCore):
//   % = g / sample x 100,  n x d = % x d,  passing = sample - cumulative,  average = sum(n x d) / number of meshes
import React, { useRef } from 'react';
import { View, ScrollView, TextInput, StyleSheet, Platform } from 'react-native';
import { Text } from 'react-native-paper';
import { COLORS } from '../../theme';

const r2 = (n) => Math.round(n * 100) / 100;
const blank = (x) => x === undefined || x === null || String(x).trim() === '';
const fmt = (n) => (n == null ? '-' : String(n));
const f2 = (n) => (n == null ? '-' : Number(n).toFixed(2));
const f3 = (n) => (n == null || !Number.isFinite(Number(n)) ? '-' : Number(n).toFixed(3));

export function calcSheet(rows, sampleG) {
  let cumG = 0; let sum = 0; let filled = 0;
  const out = rows.map((r) => {
    const pans = !blank(r.gross_g) && !blank(r.tare_g);
    const g = pans ? r2(Number(r.gross_g) - Number(r.tare_g)) : (blank(r.retained_g) ? null : Number(r.retained_g));
    if (g == null || !Number.isFinite(g)) return { pans, g: null };
    cumG += g; filled += 1;
    const pct = r2((g / sampleG) * 100); const nxd = r2(pct * Number(r.d_mm));
    sum += nxd;
    return { pans, g, pct, nxd, passG: r2(sampleG - cumG), passP: r2(100 - (cumG / sampleG) * 100), cumG: r2(cumG), cumP: r2((cumG / sampleG) * 100) };
  });
  const all = filled === rows.length && rows.length > 0;
  return { out, totalG: r2(cumG), sum: r2(sum), average: all ? r2(sum / rows.length) : null, all };
}

// Every column has a FIXED width (never squeezed), so the whole sheet is always readable: on a narrow screen it scrolls sideways
// (the scroll bar is shown) instead of clipping columns.
const U = 78;   // px per width unit
const HEAD_H = 46; const ROW_H = 54;
function Cell({ flex, children, head, calc, last }) {
  return <View style={[s.cell, { width: flex * U }, head ? s.head : { height: ROW_H }, calc && s.calc, last && { borderRightWidth: 0 }]}>{children}</View>;
}
// onMove(+1 / -1): Arrow Down / Up (and Enter = down) jumps to the same column in the next / previous mesh row
function Entry({ flex, value, onChange, locked, placeholder, last, inputRef, onMove }) {
  if (locked) return <Cell flex={flex} calc last={last}><Text style={s.num}>{value === '' || value == null ? '-' : String(value)}</Text></Cell>;
  const key = (e) => {
    const k = e && e.nativeEvent && e.nativeEvent.key;
    if (k === 'ArrowDown') { if (e.preventDefault) e.preventDefault(); onMove && onMove(1); }
    if (k === 'ArrowUp') { if (e.preventDefault) e.preventDefault(); onMove && onMove(-1); }
  };
  return (
    <Cell flex={flex} last={last}>
      <TextInput ref={inputRef} value={String(value ?? '')} onChangeText={(v) => onChange(v.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad" placeholder={placeholder}
        placeholderTextColor="#C9BBAE" textAlign="right" selectTextOnFocus style={s.input} onKeyPress={key}
        returnKeyType="next" blurOnSubmit={false} onSubmitEditing={() => onMove && onMove(1)} />
    </Cell>
  );
}

// mode: 'SIEVE' = exactly the handwritten sheet (type the retained gms)  |  'BULK_DENSITY' = same sheet + pan weights (older tests only)
// showBd: ONE extra column "BD (Bulk Density)" at the right of the Sieve sheet, with ONE value typed by the lab (bdValue / onBd)
export default function SieveSheet({ rows, onRow, sampleG, locked, mode, showBd = false, bdValue = '', onBd }) {
  const bd = mode === 'BULK_DENSITY';
  const refs = useRef({});
  const reg = (col, i) => (el) => { refs.current[`${col}:${i}`] = el; };
  const move = (col, i) => (dir) => {
    const cols = bd ? ['gross_g', 'tare_g'] : ['retained_g'];
    let ni = i + dir; let nc = col;
    if (ni >= rows.length) { const k = cols.indexOf(col); if (k + 1 < cols.length) { nc = cols[k + 1]; ni = 0; } else if (showBd) { const b = refs.current['bd:0']; if (b) b.focus(); return; } else return; }
    if (ni < 0) return;
    const el = refs.current[`${nc}:${ni}`];
    if (el && el.focus) el.focus();
  };
  const sg = Number(sampleG) > 0 ? Number(sampleG) : 500;
  const c = calcSheet(rows.map((r) => (bd ? { ...r, retained_g: '' } : { ...r, gross_g: '', tare_g: '' })), sg);
  const over = c.totalG > sg + 0.5;
  const C = { mesh: 0.8, micron: 1, open: 1.1, d: 1, pan: 1.3, gms: 1.3, pct: 1, nxd: 1, passG: 1.2, passP: 1, cumG: 1.2, cumP: 1 };
  const H = (fl, t, last) => <Cell flex={fl} head last={last}><Text style={s.ht}>{t}</Text></Cell>;
  const G = (fl, t, last) => <Cell flex={fl} head last={last}><Text style={s.hg}>{t}</Text></Cell>;
  const left = C.mesh + C.micron + C.open + C.d;
  const tableW = (left + (bd ? C.pan * 2 : 0) + C.gms + C.pct + C.nxd + C.passG + C.passP + C.cumG + C.cumP) * U;
  const BD_W = 130;

  return (
    <View style={{ marginBottom: 12 }}>
      {/* same order as the sheet: Mesh size | Sieve size | Sieve opening | Arithmetic mesh size opening (a+b)/2 = d | Wt of powder retained (gms, %, n x d) | Passing through (gms, %) | Retained (gms, %) | BD */}
      <ScrollView horizontal showsHorizontalScrollIndicator persistentScrollbar style={Platform.OS === 'web' ? { overflowX: 'auto' } : undefined}>
        <View style={{ flexDirection: 'row' }}>
        <View style={[s.table, { width: tableW }, showBd && { borderTopRightRadius: 0, borderBottomRightRadius: 0 }]}>
          <View style={s.row}>
            {G(left, 'Sieve')}
            {bd && G(C.pan * 2, 'Weigh the tube')}
            {G(C.gms + C.pct + C.nxd, 'Wt. of powder retained')}
            {G(C.passG + C.passP, 'Passing through')}
            {G(C.cumG + C.cumP, 'Retained', true)}
          </View>
          <View style={s.row}>
            {H(C.mesh, 'Mesh size')}{H(C.micron, 'Sieve size')}{H(C.open, 'Sieve opening')}{H(C.d, 'd = (a+b)/2')}
            {bd && H(C.pan, 'Gross (g)')}{bd && H(C.pan, 'Tare (g)')}
            {H(C.gms, 'gms')}{H(C.pct, '%')}{H(C.nxd, 'n × d')}
            {H(C.passG, 'gms')}{H(C.passP, '%')}
            {H(C.cumG, 'gms')}{H(C.cumP, '%', true)}
          </View>
          {rows.map((r, i) => {
            const x = c.out[i];
            return (
              <View key={i} style={s.row}>
                <Cell flex={C.mesh} calc><Text style={s.mesh}>{r.mesh}</Text></Cell>
                <Cell flex={C.micron} calc><Text style={s.num}>{fmt(r.sieve_micron)}</Text></Cell>
                <Cell flex={C.open} calc><Text style={s.num}>{f3(r.opening_mm)}</Text></Cell>
                <Cell flex={C.d} calc><Text style={s.num}>{f2(r.d_mm)}</Text></Cell>
                {bd && <Entry flex={C.pan} value={r.gross_g} onChange={onRow(i, 'gross_g')} locked={locked} placeholder="0.0" inputRef={reg('gross_g', i)} onMove={move('gross_g', i)} />}
                {bd && <Entry flex={C.pan} value={r.tare_g} onChange={onRow(i, 'tare_g')} locked={locked} placeholder="0.0" inputRef={reg('tare_g', i)} onMove={move('tare_g', i)} />}
                {bd
                  ? <Cell flex={C.gms} calc><Text style={s.numB}>{fmt(x.g)}</Text></Cell>
                  : <Entry flex={C.gms} value={r.retained_g} onChange={onRow(i, 'retained_g')} locked={locked} placeholder="0.0" inputRef={reg('retained_g', i)} onMove={move('retained_g', i)} />}
                <Cell flex={C.pct} calc><Text style={s.num}>{f2(x.pct)}</Text></Cell>
                <Cell flex={C.nxd} calc><Text style={s.num}>{f2(x.nxd)}</Text></Cell>
                <Cell flex={C.passG} calc><Text style={s.num}>{fmt(x.passG)}</Text></Cell>
                <Cell flex={C.passP} calc><Text style={s.num}>{f2(x.passP)}</Text></Cell>
                <Cell flex={C.cumG} calc><Text style={s.num}>{fmt(x.cumG)}</Text></Cell>
                <Cell flex={C.cumP} calc last><Text style={s.num}>{f2(x.cumP)}</Text></Cell>
              </View>
            );
          })}
          <View style={[s.row, { backgroundColor: COLORS.surface2, borderBottomWidth: 0 }]}>
            <Cell flex={left + (bd ? C.pan * 2 : 0)}><Text style={s.tot}>Total</Text></Cell>
            <Cell flex={C.gms}><Text style={s.numB}>{c.totalG}</Text></Cell>
            <Cell flex={C.pct}><Text style={s.numB}>{f2(r2((c.totalG / sg) * 100))}</Text></Cell>
            <Cell flex={C.nxd}><Text style={s.numB}>{f2(c.sum)}</Text></Cell>
            <Cell flex={C.passG + C.passP + C.cumG + C.cumP} last><Text style={s.num}>{`Sample ${sg} g`}</Text></Cell>
          </View>
        </View>
        {showBd && (
          // ONE column, ONE value: Bulk Density of this Sieve Test, typed by the lab (saved with the Sieve Test)
          <View style={[s.bdCol, { width: BD_W }]}>
            <View style={[s.head, s.bdHead]}><Text style={s.hg}>BD</Text><Text style={s.ht}>(Bulk Density)</Text></View>
            <View style={[s.bdBody, { height: rows.length * (ROW_H + 1) + ROW_H }]}>
              {locked
                ? <Text style={s.bdVal}>{bdValue === '' || bdValue == null ? '-' : String(bdValue)}</Text>
                : <TextInput ref={(el) => { refs.current['bd:0'] = el; }} value={String(bdValue ?? '')} onChangeText={(v) => onBd && onBd(v.replace(/[^0-9.]/g, ''))}
                    keyboardType="decimal-pad" placeholder="Enter BD" placeholderTextColor="#C9BBAE" textAlign="center" selectTextOnFocus style={s.bdInput}
                    onKeyPress={(e) => { const k = e && e.nativeEvent && e.nativeEvent.key; if (k === 'ArrowUp') { const el = refs.current[`${bd ? 'tare_g' : 'retained_g'}:${rows.length - 1}`]; if (el) el.focus(); } }} />}
              <Text style={s.bdHint}>One value for this Sieve Test</Text>
            </View>
          </View>
        )}
        </View>
      </ScrollView>
      {/* bottom of the sheet: Average = sum(n x d) / number of meshes */}
      <View style={[s.avg, c.average != null && { backgroundColor: COLORS.okBg, borderColor: COLORS.ok }]}>
        <View style={{ flex: 1 }}>
          <Text style={s.avgL}>Average</Text>
          <Text style={s.avgF}>{c.all ? `${f2(c.sum)} ÷ ${rows.length}` : `Σ (n × d) ÷ ${rows.length}  (fill every mesh to see the answer)`}</Text>
        </View>
        <Text style={[s.avgV, c.average == null && { color: COLORS.grey }]}>{c.average == null ? '-' : f2(c.average)}</Text>
      </View>
      {over && <Text style={s.warn}>{`Total retained (${c.totalG} g) is more than the sample (${sg} g)`}</Text>}
    </View>
  );
}

const s = StyleSheet.create({
  table: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, overflow: 'hidden', backgroundColor: '#fff' },
  row: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: COLORS.line },
  cell: { justifyContent: 'center', paddingHorizontal: 6, borderRightWidth: 1, borderRightColor: COLORS.line },
  head: { backgroundColor: COLORS.surface2, height: HEAD_H, alignItems: 'center', justifyContent: 'center' },
  bdCol: { borderWidth: 1, borderLeftWidth: 0, borderColor: COLORS.border, borderTopRightRadius: 12, borderBottomRightRadius: 12, overflow: 'hidden', backgroundColor: '#fff' },
  bdHead: { height: HEAD_H * 2 + 1, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  bdBody: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10, backgroundColor: COLORS.primarySoft },
  bdInput: { width: '100%', height: 48, borderWidth: 2, borderColor: COLORS.primary, borderRadius: 10, backgroundColor: '#fff', fontSize: 20, fontWeight: '800', color: COLORS.text },
  bdVal: { fontSize: 22, fontWeight: '900', color: COLORS.text },
  bdHint: { fontSize: 11, fontWeight: '600', color: COLORS.grey, textAlign: 'center', marginTop: 6 },
  calc: { backgroundColor: '#FCFBF9' },
  ht: { fontSize: 12, fontWeight: '800', color: COLORS.textSoft, textAlign: 'center' },
  hg: { fontSize: 13.5, fontWeight: '800', color: COLORS.text, textAlign: 'center' },
  mesh: { fontSize: 17, fontWeight: '800', color: COLORS.text, textAlign: 'center' },
  num: { fontSize: 16, fontWeight: '600', color: COLORS.text, textAlign: 'right' },
  numB: { fontSize: 16, fontWeight: '800', color: COLORS.text, textAlign: 'right' },
  tot: { fontSize: 15, fontWeight: '800', color: COLORS.textSoft },
  input: { height: 44, borderWidth: 1, borderColor: COLORS.border, borderRadius: 8, backgroundColor: '#fff', paddingHorizontal: 8, fontSize: 17, fontWeight: '700', color: COLORS.text },
  avg: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.surface2, borderRadius: 16, borderWidth: 1, borderColor: COLORS.border, paddingHorizontal: 20, paddingVertical: 16, marginTop: 12 },
  avgL: { fontSize: 16, fontWeight: '800', color: COLORS.textSoft },
  avgF: { fontSize: 13.5, fontWeight: '500', color: COLORS.grey, marginTop: 2 },
  avgV: { fontSize: 38, fontWeight: '800', color: COLORS.ok },
  warn: { fontSize: 14, fontWeight: '700', color: COLORS.danger, marginTop: 8 },
});