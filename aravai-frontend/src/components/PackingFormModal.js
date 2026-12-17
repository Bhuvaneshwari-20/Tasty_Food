import React, { useEffect, useState } from 'react';
import { View, Pressable } from 'react-native';
import { Text, Button, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../api';
import ModalShell from './ModalShell';
import ConfirmDialog from './ConfirmDialog';
import FormField from './FormField';
import DateField from './DateField';
import FormRow from './FormRow';
import SelectField from './SelectField';
import { COLORS, fmt } from '../theme';
import { todayStr, DATE_RE, num, r3, nextKey } from '../productionUtils';
import { ModalFooter } from './FormBits';
// Counter check: a counter may differ from Total packets by this share before a warning shows (warnings never block submit)
const COUNTER_TOLERANCE = 0.02;
const tol = (n) => Math.max(1, Math.ceil(n * COUNTER_TOLERANCE));
const MAX_LINES = 6;   // pack sizes in one form (the server allows the same)
// Shared by the whole entry: batch, dates, remarks. Every pack size is one row in "lines".
const EMPTY = { batch_id: null, packing_date: todayStr(), use_by_date: '', remarks: '', close_batch: false };
const newLine = () => ({ key: nextKey(), packing_rate_id: null, machine_id: null, cover_material_id: null, total_bag_count: '', rejected_bag_count: '0', cover_wastage_count: '0',
  auger_count: '', puller_count: '', production_count: '' });

const MONTH_LETTERS = 'ABCDEFGHIJKL';   // A = January ... L = December
const SHIFT_CODE = 'G';                 // G = general shift
const makePackingCode = (grindDate, packDate, line) => {
  if (!line || !DATE_RE.test(grindDate || '') || !DATE_RE.test(packDate || '')) return '';
  return `${MONTH_LETTERS[Number(packDate.slice(5, 7)) - 1]}${grindDate.slice(8, 10)}${line}${SHIFT_CODE}${packDate.slice(8, 10)}`;
};
const parseCodes = (c) => { if (!c) return {}; if (typeof c === 'string') { try { return JSON.parse(c) || {}; } catch (e) { return {}; } } return c; };

const Label = ({ children, style }) => <Text style={[{ fontSize: 11, fontWeight: '900', letterSpacing: 1.4, color: COLORS.grey, marginBottom: 8 }, style]}>{children}</Text>;

// Packing entry: one batch, one or more pack sizes. Each pack size is saved as its own packing entry and its accepted packets go into finished goods stock.
// initialBatchId locks the batch (opened from a batch card); initialRateId pre-selects the pack size of the first row.
export default function PackingFormModal({ visible, onDismiss, onSaved, initialBatchId, initialRateId }) {
  const locked = !!initialBatchId;   // opened from a batch card: that batch is fixed and cannot be changed
  const [lk, setLk] = useState(null);
  const [loading, setLoading] = useState(false);
  const [f, setF] = useState(EMPTY);
  const [lines, setLines] = useState([newLine()]);
  const [errors, setErrors] = useState({ lines: {} });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const [confirm, setConfirm] = useState(false);
  const set = (k) => (v) => setF((p) => ({ ...p, [k]: v }));
  const setLine = (key, patch) => setLines((p) => p.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  useEffect(() => {
    if (!visible) return;
    setF({ ...EMPTY, packing_date: todayStr(), batch_id: initialBatchId || null });
    setLines([newLine()]); setErrors({ lines: {} }); setErr(''); setSaving(false); setLoading(true);
    api.get('/packing/lookups')
      .then((r) => {
        setLk(r.data.data);
        const pre = initialRateId ? (r.data.data.rates || []).find((x) => x.id === initialRateId) : null;
        if (pre) setLines((p) => [{ ...p[0], packing_rate_id: pre.id }]);
      })
      .catch((e) => setErr(errMsg(e)))
      .finally(() => setLoading(false));
  }, [visible]);

  const batch = lk?.batches.find((b) => b.id === f.batch_id);
  const grindDate = batch ? batch.grinding_date : null;
  const remaining = batch && Number(batch.current_output_kg) > 0 ? r3(Number(batch.current_output_kg) - Number(batch.packed_kg)) : null;

  const batchOptions = (lk?.batches || []).filter((b) => !locked || b.id === initialBatchId)
    .map((b) => ({ value: b.id, label: `${b.batch_no} · ${b.product_name}` }));
  const machineOptions = (lk?.machines || []).map((m) => ({ value: m.id, label: `${m.machine_code} · ${m.machine_name}` }));
  // a pack size can be used once per form: the other rows' sizes are not offered again
  const rateOptionsFor = (key) => {
    const taken = lines.filter((l) => l.key !== key && l.packing_rate_id).map((l) => l.packing_rate_id);
    return (lk?.rates || []).filter((r) => (!batch || r.product_id === batch.product_id) && !taken.includes(r.id))
      .map((r) => ({ value: r.id, label: `${r.sku_code} · ${r.packing_size_label} · MRP ₹${fmt(r.mrp)}` }));
  };

  // packing covers (materials of type COVER, stocked in KG with a piece balance). The default cover of a pack size comes from Product & MRP.
  const allCovers = lk?.covers || [];
  const pickRate = (key, rateId) => {
    const r = (lk?.rates || []).find((x) => x.id === rateId);
    const def = r && r.cover_material_id && allCovers.some((c) => c.id === r.cover_material_id) ? r.cover_material_id : null;
    setLine(key, { packing_rate_id: rateId, cover_material_id: def });   // the pack size's own cover is chosen for you
  };

  const pickBatch = (id) => { setF((p) => ({ ...p, batch_id: id })); setLines([newLine()]); };

  // everything worked out per row (same rules for every pack size)
  const calc = lines.map((l) => {
    const rate = lk?.rates.find((r) => r.id === l.packing_rate_id);
    const mach = lk?.machines.find((m) => m.id === l.machine_id);
    const packG = rate ? Number(rate.weight_grams) : 0;
    const sizeKey = rate ? String(Number(rate.weight_grams)) : null;   // pack size picks the print code (50 g = X1, 100 g = X2 ...)
    const lineCode = mach ? ((sizeKey && parseCodes(mach.print_codes)[sizeKey]) || mach.print_code || null) : null;
    const total = Math.floor(num(l.total_bag_count));
    const rejected = Math.floor(num(l.rejected_bag_count));
    const covers = Math.floor(num(l.cover_wastage_count));
    const aug = Math.floor(num(l.auger_count));
    const pul = Math.floor(num(l.puller_count));
    const prd = Math.floor(num(l.production_count));
    const cover = allCovers.find((x) => x.id === l.cover_material_id) || null;
    const coverPcs = cover ? total + covers : 0;   // every packet made + every empty cover wasted uses one cover (the kg follows from the pieces)
    return { l, rate, mach, packG, sizeKey, lineCode, total, rejected, covers, aug, pul, prd, cover, coverPcs,
      accepted: Math.max(total - rejected, 0), totalKg: r3((total * packG) / 1000),
      code: makePackingCode(grindDate, f.packing_date, lineCode) };
  });
  const sumKg = r3(calc.reduce((a, c) => a + c.totalKg, 0));
  const sumTotal = calc.reduce((a, c) => a + c.total, 0);
  const sumAccepted = calc.reduce((a, c) => a + c.accepted, 0);
  const sumCovers = calc.reduce((a, c) => a + c.covers, 0);
  const after = remaining === null ? null : r3(remaining - sumKg);   // all pack sizes share the powder left in the batch
  const coverUse = {};   // cover id -> pieces used by all rows together
  calc.forEach((c) => { if (c.cover) coverUse[c.cover.id] = (coverUse[c.cover.id] || 0) + c.coverPcs; });

  const hintFor = (c) => {
    if (remaining === null || !(c.packG > 0)) return {};
    const availKg = r3(remaining - (sumKg - c.totalKg));            // what the other rows leave for this one
    const maxPackets = Math.max(Math.floor(r3(availKg * 1000) / c.packG + 1e-9), 0);
    const text = maxPackets > 0 ? `Suggestion: up to ${fmt(maxPackets)} packets (${fmt(Math.max(availKg, 0))} kg left ÷ ${fmt(c.packG)} g)`
      : `Only ${fmt(Math.max(r3(availKg * 1000), 0))} g left, less than one ${fmt(c.packG)} g packet. Use "Complete batch" on the batch card to finish it`;
    return { maxPackets, text };
  };
  // ---- counter cross-check (per row) ----
  const countersFor = (c) => {
    const notes = [];
    if (c.total > 0) {
      [['Auger', c.aug], ['Puller', c.pul], ['Production', c.prd]].forEach(([name, n]) => {
        if (n > 0 && Math.abs(n - c.total) > tol(c.total)) notes.push(`${name} count (${fmt(n)}) differs from Total packets (${fmt(c.total)}) by ${fmt(Math.abs(n - c.total))}.`);
      });
    }
    if (c.aug > 0 && c.prd > 0 && c.aug - c.prd > tol(c.prd)) notes.push(`Auger count is ${fmt(c.aug - c.prd)} higher than production count: doses were delivered without a finished pouch (spill or jam).`);
    if (c.pul > 0 && c.aug > 0 && c.pul - c.aug > tol(c.aug)) notes.push(`Puller count is ${fmt(c.pul - c.aug)} higher than auger count: some pouches may be empty.`);
    const suggestRejected = c.aug > 0 && c.prd > 0 && c.aug > c.prd && c.total > 0 ? Math.min(c.aug - c.prd, c.total) : 0;   // hint only, any gap
    return { notes, suggestRejected, showSuggest: suggestRejected > 0 && suggestRejected !== c.rejected };
  };
  // ---- end counter cross-check ----

  const validate = () => {
    const e = { lines: {} };
    if (!f.batch_id) e.batch_id = 'Select a batch';
    if (!DATE_RE.test(f.packing_date)) e.packing_date = 'Use YYYY-MM-DD';
    if (!DATE_RE.test(f.use_by_date)) e.use_by_date = 'Use YYYY-MM-DD';
    else if (DATE_RE.test(f.packing_date) && f.use_by_date <= f.packing_date) e.use_by_date = 'Must be after the packing date';
    calc.forEach((c) => {
      const le = {};
      if (!c.l.packing_rate_id) le.rate = 'Select a pack size';
      if (!c.l.machine_id) le.machine = 'Select a packing machine';
         if (allCovers.length && !c.cover) le.cover = 'Select the cover used for this pack size';
      else if (c.cover && coverUse[c.cover.id] > Number(c.cover.cover_pcs)) {
        le.cover = `Only ${fmt(c.cover.cover_pcs)} of this cover are in stock, but ${fmt(coverUse[c.cover.id])} are needed`;
      }
      if (!(c.total > 0)) le.total = 'Enter the total packets';
      else if (c.rejected > c.total) le.total = 'Rejected packets are more than total packets';
      if (Object.keys(le).length) e.lines[c.l.key] = le;
    });
    if (after !== null && after < -0.001) e.total = `Only ${fmt(remaining)} kg is left in this batch, but these pack sizes need ${fmt(sumKg)} kg`;
    setErrors(e);
    return !Object.keys(e).some((k) => k !== 'lines') && !Object.keys(e.lines).length;
  };

  const ask = () => { if (validate()) setConfirm(true); };   // check the form, then ask "are you sure?"

  const save = async () => {
    setConfirm(false);
    setSaving(true); setErr('');
    try {
      await api.post('/packing', {
        batch_id: f.batch_id, packing_date: f.packing_date, use_by_date: f.use_by_date, remarks: f.remarks.trim(), close_batch: f.close_batch,
        lines: calc.map((c) => ({
          packing_rate_id: c.l.packing_rate_id, machine_id: c.l.machine_id, packing_code: c.code, cover_material_id: c.l.cover_material_id,
          total_bag_count: c.l.total_bag_count, rejected_bag_count: c.l.rejected_bag_count || 0, cover_wastage_count: c.l.cover_wastage_count || 0,
          auger_count: c.l.auger_count, puller_count: c.l.puller_count, production_count: c.l.production_count,
        })),
      });
      setSaving(false);
      onSaved && onSaved(f.close_batch);
    } catch (e) { setErr(errMsg(e)); setSaving(false); }
  };

  const noBatches = lk && !lk.batches.length;
  const canAddRow = !!batch && lines.length < MAX_LINES && lines.length < (lk?.rates || []).filter((r) => r.product_id === batch.product_id).length;

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="package-variant-closed" maxWidth={680}
      title="Packing Entry" subtitle="One batch, one or more pack sizes"
      footer={<ModalFooter onCancel={onDismiss} onSave={ask} saving={saving} disabled={loading || noBatches} label="Submit Packing" />}>
      {loading ? <View style={{ padding: 60 }}><ActivityIndicator color={COLORS.primary} /></View> : (
        <View>
          {noBatches && (
            <View style={{ backgroundColor: COLORS.warnBg, borderRadius: 10, padding: 12, marginBottom: 12 }}>
              <Text style={{ color: COLORS.warn, fontWeight: '700', fontSize: 12.5 }}>
                No powder is left to pack. Use "Complete batch" on the batch card to finish the batch.
              </Text>
            </View>
          )}
          <Label>BATCH & DATES</Label>
          <SelectField label="Batch *" value={f.batch_id} options={batchOptions} onChange={pickBatch} error={errors.batch_id} disabled={locked} />
          {remaining !== null && (
            <Text style={{ color: COLORS.grey, fontSize: 12.5, fontWeight: '600', marginBottom: 10 }}>Left to pack in this batch: {fmt(remaining)} kg{batch && Number(batch.runs_done) > 0 ? `  •  ${batch.runs_done} earlier ${Number(batch.runs_done) === 1 ? 'entry' : 'entries'} (${fmt(batch.bags_done)} packets)` : ''}</Text>
          )}
          <FormRow>
            <DateField label="Packing date *" value={f.packing_date} onChangeText={set('packing_date')} error={errors.packing_date} />
            <DateField label="Use by date *" value={f.use_by_date} onChangeText={set('use_by_date')} error={errors.use_by_date} min={f.packing_date} />
          </FormRow>

          {calc.map((c, i) => {
            const le = (errors.lines && errors.lines[c.l.key]) || {};
            const hint = hintFor(c);
            const cn = countersFor(c);
            return (
              <View key={c.l.key} style={{ borderWidth: 1, borderColor: COLORS.border, borderRadius: 14, padding: 12, marginBottom: 12, backgroundColor: '#FFFDF9' }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
                  <Label style={{ flex: 1, marginBottom: 0 }}>{`PACK SIZE ${i + 1}${c.rate ? `  ·  ${c.rate.packing_size_label}` : ''}`}</Label>
                  {lines.length > 1 && (
                    <Pressable onPress={() => setLines((p) => p.filter((x) => x.key !== c.l.key))} hitSlop={8} accessibilityLabel={`Remove pack size ${i + 1}`}
                      style={{ flexDirection: 'row', alignItems: 'center' }}>
                      <MCI name="trash-can-outline" size={16} color={COLORS.danger} />
                      <Text style={{ color: COLORS.danger, fontSize: 12.5, fontWeight: '700', marginLeft: 4 }}>Remove</Text>
                    </Pressable>
                  )}
                </View>
                <FormRow>
                  <SelectField label="Pack size *" value={c.l.packing_rate_id} options={rateOptionsFor(c.l.key)} onChange={(v) => pickRate(c.l.key, v)} error={le.rate} />
                  <SelectField label="Packing machine *" value={c.l.machine_id} options={machineOptions} onChange={(v) => setLine(c.l.key, { machine_id: v })} error={le.machine} />
                </FormRow>
                {allCovers.length > 0 && (
                  <>
<SelectField label="Cover *" value={c.l.cover_material_id}
                      options={allCovers.map((x) => ({ value: x.id, label: `${x.material_name}  ·  ${fmt(x.cover_pcs)} pcs (${fmt(x.current_stock)} kg)` }))}
                      onChange={(v) => setLine(c.l.key, { cover_material_id: v })} error={le.cover} />
                    {!!c.cover && c.total > 0 && (
                      <Text style={{ color: COLORS.grey, fontSize: 12.5, fontWeight: '600', marginBottom: 10 }}>
                        {`Covers used: ${fmt(c.coverPcs)} (${fmt(c.total)} packets${c.covers > 0 ? ` + ${fmt(c.covers)} empty` : ''})  ·  stock after: ${fmt(Math.max(Number(c.cover.cover_pcs) - coverUse[c.cover.id], 0))} pcs`}
                      </Text>
                    )}
                  </>
                )}
                <FormRow>
                  <FormField label="Target weight per packet (g)" numeric value={c.rate ? String(c.rate.weight_grams) : ''} disabled
                    hint={c.rate ? `Pack size: ${fmt(c.rate.weight_grams)} g` : 'Select a pack size'} />
                  <FormField label="Packing code" value={c.code} maxLength={50} placeholder="e.g. K04X1G05" editable={false}
                    hint={!c.mach ? 'Select a packing machine first'
                      : !c.lineCode ? `No print code for ${c.sizeKey ? `${c.sizeKey} g` : 'this pack size'} on ${c.mach.machine_code}. Add it in Machines`
                        : !grindDate ? 'Grinding date not found for this batch'
                          : 'Auto-generated'} />
                </FormRow>
                <FormRow>
                  <FormField label="Total packets *" digits value={c.l.total_bag_count} onChangeText={(t) => setLine(c.l.key, { total_bag_count: t })} error={le.total} />
                  <FormField label="Empty cover wastage" digits value={c.l.cover_wastage_count} onChangeText={(t) => setLine(c.l.key, { cover_wastage_count: t })}
                    hint="Empty covers wasted in this roll run" />
                </FormRow>
                {!!hint.text && (
                  <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: hint.maxPackets > 0 ? COLORS.infoBg : COLORS.warnBg, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 12, marginBottom: 10 }}>
                    <MCI name="lightbulb-on-outline" size={16} color={hint.maxPackets > 0 ? COLORS.info : COLORS.warn} />
                    <Text style={{ marginLeft: 8, flex: 1, fontSize: 12.5, fontWeight: '700', color: hint.maxPackets > 0 ? COLORS.info : COLORS.warn }}>{hint.text}</Text>
                    {hint.maxPackets > 0 && (
                      <Button compact mode="outlined" onPress={() => setLine(c.l.key, { total_bag_count: String(hint.maxPackets) })}
                        textColor={COLORS.info} style={{ borderRadius: 8, borderColor: COLORS.info, marginLeft: 8 }}>Use {fmt(hint.maxPackets)}</Button>
                    )}
                  </View>
                )}
                <Label style={{ marginTop: 4 }}>MACHINE COUNTERS (OPTIONAL)</Label>
                <FormRow>
                  <FormField label="Auger count" digits value={c.l.auger_count} onChangeText={(t) => setLine(c.l.key, { auger_count: t })} />
                  <FormField label="Puller count" digits value={c.l.puller_count} onChangeText={(t) => setLine(c.l.key, { puller_count: t })} />
                  <FormField label="Production count" digits value={c.l.production_count} onChangeText={(t) => setLine(c.l.key, { production_count: t })} />
                </FormRow>
                {cn.notes.length > 0 && (
                  <View style={{ backgroundColor: COLORS.warnBg, borderRadius: 10, padding: 10, marginBottom: 6 }}>
                    <Text style={{ color: COLORS.warn, fontWeight: '800', fontSize: 12.5, marginBottom: 3 }}>Please check the counters</Text>
                    {cn.notes.slice(0, 4).map((n, k) => (
                      <Text key={k} style={{ color: COLORS.warn, fontSize: 12.5, fontWeight: '600', marginTop: 2 }}>• {n}</Text>
                    ))}
                    {cn.showSuggest && (
                      <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 6 }}>
                        <Text style={{ color: COLORS.warn, fontSize: 12.5, fontWeight: '600', flex: 1 }}>About {fmt(cn.suggestRejected)} packets may have been rejected.</Text>
                        <Button compact mode="outlined" onPress={() => setLine(c.l.key, { rejected_bag_count: String(cn.suggestRejected) })} textColor={COLORS.warn}
                          style={{ borderRadius: 8, borderColor: COLORS.warn }}>Use {fmt(cn.suggestRejected)}</Button>
                      </View>
                    )}
                  </View>
                )}
                {c.total > 0 && !!c.rate && (
                  <Text style={{ color: COLORS.grey, fontSize: 12.5, fontWeight: '600', marginTop: 2 }}>
                    {`Accepted ${fmt(c.accepted)} packets${c.rejected > 0 ? ` · rejected ${fmt(c.rejected)}` : ''} · ${fmt(c.totalKg)} kg`}
                  </Text>
                )}
              </View>
            );
          })}

          {canAddRow && (
            <Pressable onPress={() => setLines((p) => [...p, newLine()])} accessibilityRole="button" accessibilityLabel="Add another pack size"
              style={({ hovered }) => ({ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', height: 42, borderRadius: 12, borderWidth: 1, borderStyle: 'dashed',
                borderColor: COLORS.primary, marginBottom: 12, backgroundColor: hovered ? COLORS.primarySoft : 'transparent' })}>
              <MCI name="plus-circle-outline" size={18} color={COLORS.primary} />
              <Text style={{ marginLeft: 6, color: COLORS.primary, fontWeight: '800', fontSize: 13.5 }}>Add another pack size</Text>
            </Pressable>
          )}

          <View style={{ backgroundColor: COLORS.accentSoft, borderRadius: 12, padding: 12, marginBottom: 12, borderWidth: 1, borderColor: COLORS.line }}>
            <Text style={{ fontWeight: '700' }}>{lines.length > 1 ? `${lines.length} pack sizes   |   ` : ''}Accepted packets: {fmt(sumAccepted)}   |   Packed: {fmt(sumKg)} kg</Text>
            {sumCovers > 0 && (
              <Text style={{ color: COLORS.warn, marginTop: 3, fontSize: 12.5, fontWeight: '600' }}>Empty covers wasted: {fmt(sumCovers)}</Text>
            )}
            {after !== null && (
              <Text style={{ color: after < -0.001 ? COLORS.danger : COLORS.grey, marginTop: 3, fontSize: 12.5, fontWeight: '600' }}>
                Left in batch after this entry: {fmt(after)} kg
              </Text>
            )}
          </View>
          {!!errors.total && <Text style={{ color: COLORS.danger, fontWeight: '700', fontSize: 12.5, marginBottom: 10 }}>{errors.total}</Text>}

          <FormField label="Remarks" value={f.remarks} onChangeText={set('remarks')} maxLength={255} />

          {after !== null && sumTotal > 0 && after <= 0.05 && (
            <View style={{ backgroundColor: COLORS.warnBg, borderRadius: 10, padding: 10, marginTop: 4 }}>
              <Text style={{ color: COLORS.warn, fontWeight: '700', fontSize: 12.5 }}>
                Nothing is left to pack after this entry. Use "Complete batch" on the batch card to finish the batch.
              </Text>
            </View>
          )}
          <ConfirmDialog visible={confirm} busy={saving} title="Submit packing?" confirmText="Yes, submit"
            message={`Batch ${batch?.batch_no || ''}: ${calc.map((c) => `${fmt(c.total)} packets of ${c.rate?.sku_code || ''}`).join(', ')}${sumCovers > 0 ? ` (${fmt(sumCovers)} empty covers wasted)` : ''}. ${fmt(sumAccepted)} accepted packets will be added to finished goods. Use by ${f.use_by_date}.${f.close_batch ? ` This also completes the batch, and the ${fmt(Math.max(after || 0, 0))} kg not packed will be recorded as remaining masala.` : ''}`}
            onConfirm={save} onCancel={() => setConfirm(false)} />
          {!!err && (
            <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.dangerBg, borderRadius: 10, padding: 10, marginTop: 12 }}>
              <MCI name="alert-circle" size={16} color={COLORS.danger} />
              <Text style={{ color: COLORS.danger, marginLeft: 8, flex: 1, fontWeight: '600' }}>{err}</Text>
            </View>
          )}
        </View>
      )}
    </ModalShell>
  );
}