// Production > Direct Packing: purchased material that is already in its final form (e.g. Turmeric Powder) is packed straight into
// Finished Goods:  PO -> GRN -> Raw Material Lab Test -> Quality Engineer approval -> Direct Packing -> Finished Goods.
// An extra option next to the normal Batching -> Packing flow (which is unchanged).
//   * "Materials" (Edit right): choose which materials may be packed directly, and as which product. Nothing is eligible by default.
//   * "New direct packing" (Add right): pick an APPROVED GRN lot (PO / GRN / lot / lab reference shown), a pack size and the packs.
//     The server checks everything again, takes the material out of stock once and puts the packets into Finished Goods once.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, ScrollView, Pressable, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import PageToolbar from '../../components/PageToolbar';
import ModalShell from '../../components/ModalShell';
import FormField from '../../components/FormField';
import FormRow from '../../components/FormRow';
import DateField from '../../components/DateField';
import SelectField from '../../components/SelectField';
import FilterChips from '../../components/FilterChips';
import Badge from '../../components/Badge';
import { ErrorBox, InfoBox, ModalFooter } from '../../components/FormBits';
import DataTable, { CellMain } from '../../components/ui/DataTable';
import useSaveAction from '../../hooks/useSaveAction';
import { COLORS, fmt } from '../../theme';

const today = () => new Date().toISOString().slice(0, 10);
const newKey = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;   // one per form: a double press packs once

const keyOf = (m) => `${m.material_id}:${m.product_id}`;

/* ---------------- one direct packing ---------------- */
function PackModal({ visible, onDismiss, onSaved, materials, initialKey }) {
  const { toast } = useUi();
  const [pick, setPick] = useState(null);   // "materialId:productId"
  const sel = materials.find((m) => keyOf(m) === pick) || null;
  const materialId = sel ? sel.material_id : null;
  const productId = sel ? sel.product_id : null;
  const [info, setInfo] = useState(null);
  const [loadErr, setLoadErr] = useState('');
  const [lotId, setLotId] = useState(null);
  const [rateId, setRateId] = useState(null);
  const [f, setF] = useState({ total_packs: '', rejected_packs: '', cover_wastage: '', pack_date: today(), remarks: '' });
  const [coverId, setCoverId] = useState(null);
  const key = useRef(newKey());
  const { run, busy, error, setError } = useSaveAction(toast);
  useEffect(() => { if (visible) { key.current = newKey(); setPick(initialKey || (materials.length === 1 ? keyOf(materials[0]) : null)); setInfo(null); setLotId(null); setRateId(null); setError('');
    setF({ total_packs: '', rejected_packs: '', cover_wastage: '', pack_date: today(), remarks: '' }); } }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!materialId) { setInfo(null); return; }
    let live = true;
    api.get(`/direct-packing/eligible/${materialId}`, { params: { product_id: productId } }).then((r) => { if (live) { setInfo(r.data.data); setLoadErr(''); setLotId(null); setRateId(null); } })
      .catch((e) => { if (live) { setInfo(null); setLoadErr(errMsg(e)); } });
    return () => { live = false; };
  }, [materialId, productId]);
  const lot = info && info.lots.find((l) => l.id === lotId);
  const rate = info && info.sizes.find((x) => x.id === rateId);
  useEffect(() => { if (rate) setCoverId(rate.cover_material_id || null); }, [rateId]); // eslint-disable-line react-hooks/exhaustive-deps
  const perUnit = info && /^(G|GM|GMS|GRAM|GRAMS)$/i.test(String(info.material.unit).trim()) ? 1 : 1000;   // grams in one stock unit
  const packs = Number(f.total_packs) || 0;
  const need = rate && packs > 0 ? Math.round(((packs * rate.weight_grams) / perUnit) * 1000) / 1000 : null;
  const over = lot && need != null && need > lot.remaining_qty + 0.0005;
  const set = (k) => (v) => setF((p) => ({ ...p, [k]: v }));
  const save = () => run(() => api.post('/direct-packing', {
    material_id: materialId, product_id: productId, stock_lot_id: lotId, packing_rate_id: rateId, total_packs: f.total_packs, rejected_packs: f.rejected_packs || 0,
    cover_material_id: coverId || undefined, cover_wastage: f.cover_wastage || 0, pack_date: f.pack_date, remarks: f.remarks || undefined, request_key: key.current,
  }), { success: 'Packed - Finished Goods stock updated', onDone: () => { onSaved(); onDismiss(); } });   // closes only after the server confirmed

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} icon="package-variant-closed-check" title="New direct packing" subtitle="Approved purchased stock -> Finished Goods" maxWidth={760} busy={busy}
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={busy} disabled={!lot || !lot.eligible || !rate || !(packs > 0) || over} label="Pack" icon="package-variant-closed" />}>
      {materials.length === 0 && <InfoBox text="No material yet. In the product's recipe, tick only Packing for the material." />}
      {materials.length > 0 && (
        <FilterChips value={pick} onChange={setPick} options={materials.map((m) => ({ value: keyOf(m), label: `${m.material_name} → ${m.product_name}` }))} />
      )}
      <ErrorBox text={loadErr} />
      {!!info && (
        <View>
          <Text style={s.h}>{`1 · Approved stock lot (${info.material.material_name}, stock ${fmt(info.material.current_stock)} ${info.material.unit})`}</Text>
          {info.lots.length === 0 && <InfoBox text="No GRN stock of this material is left. Receive it through a GRN and get its lab test approved first." />}
          {info.lots.map((l) => {
            const on = l.id === lotId;
            return (
              <Pressable key={l.id} disabled={!l.eligible} onPress={() => setLotId(l.id)} style={[s.lot, on && s.lotOn, !l.eligible && { opacity: 0.6 }]}>
                <View style={{ flex: 1 }}>
                  <Text style={s.cfgT}>{`Lot ${l.lot_no} · ${fmt(l.remaining_qty)} ${info.material.unit} left`}</Text>
                  <Text style={s.sub}>{`PO ${l.po_number || '-'} · GRN ${l.grn_no || '-'} (${l.grn_date || '-'}) · Lab ${l.test_no || '-'}${l.ref_codes ? ` · Ref ${l.ref_codes}` : ''}`}</Text>
                  {!l.eligible && <Text style={[s.sub, { color: COLORS.danger, fontWeight: '700' }]}>{l.reason}</Text>}
                  {l.eligible && !!l.approved_by && <Text style={[s.sub, { color: COLORS.ok, fontWeight: '700' }]}>{`Lab approved by ${l.approved_by}`}</Text>}
                </View>
                <Badge tone={l.eligible ? 'ok' : 'danger'} text={l.eligible ? 'Approved' : 'Not allowed'} />
              </Pressable>
            );
          })}
          <Text style={s.h}>{`2 · Pack size (${info.product.product_name})`}</Text>
          {info.sizes.length === 0 ? <InfoBox text="This product has no active pack size. Add one in Product Master." />
            : <FilterChips value={rateId} onChange={setRateId} options={info.sizes.map((x) => ({ value: x.id, label: `${x.sku_code}${x.packing_size_label ? ` · ${x.packing_size_label}` : ''} (${x.weight_grams} g)` }))} />}
          <Text style={s.h}>3 · Packing</Text>
          <FormRow>
            <FormField label="Number of packs *" numeric value={f.total_packs} onChangeText={set('total_packs')} />
            <FormField label="Rejected packs" numeric value={f.rejected_packs} onChangeText={set('rejected_packs')} hint="Not added to Finished Goods" />
          </FormRow>
          <FormRow>
            <SelectField label="Cover used" value={coverId} onChange={setCoverId} options={info.covers.map((c) => ({ value: c.id, label: `${c.material_name} (${c.cover_pcs} pcs)` }))} />
            <FormField label="Wasted covers" numeric value={f.cover_wastage} onChangeText={set('cover_wastage')} />
          </FormRow>
          <FormRow>
            <DateField floating label="Packing date" value={f.pack_date} onChangeText={set('pack_date')} />
            <FormField label="Remarks" value={f.remarks} onChangeText={set('remarks')} maxLength={255} />
          </FormRow>
          <View style={[s.need, over && { borderColor: COLORS.danger, backgroundColor: COLORS.dangerBg }]}>
            <Text style={s.cfgT}>{need == null ? 'Choose a lot, a pack size and the number of packs' : `Uses ${need} ${info.material.unit} from lot ${lot ? lot.lot_no : '-'}`}</Text>
            {over && <Text style={[s.sub, { color: COLORS.danger, fontWeight: '700' }]}>{`Only ${lot.remaining_qty} ${info.material.unit} is left in this lot`}</Text>}
            {!!rate && packs > 0 && <Text style={s.sub}>{`${packs - (Number(f.rejected_packs) || 0)} packets go into Finished Goods`}</Text>}
          </View>
        </View>
      )}
      <ErrorBox text={error} />
    </ModalShell>
  );
}

export default function DirectPackingScreen() {
  const { can } = useAuth();
  const [rows, setRows] = useState([]);
  const [materials, setMaterials] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [packOpen, setPackOpen] = useState(null);   // null = closed, '' = open, "m:p" = open with that material
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [a, b] = await Promise.all([api.get('/direct-packing'), api.get('/direct-packing/config')]);
      setRows(a.data.data); setMaterials(b.data.data.items); setErr('');
    } catch (e) { setErr(errMsg(e)); } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const columns = [
    { key: 'pack_no', title: 'Packing', flex: 1.2, render: (r) => <CellMain title={r.pack_no} sub={r.pack_date} icon="package-variant-closed-check" color={COLORS.green} /> },
    { key: 'material', title: 'Material -> Product', flex: 1.6, render: (r) => `${r.material_name} -> ${r.product_name}` },
    { key: 'sku', title: 'Pack size', flex: 1, render: (r) => r.sku_code },
    { key: 'packs', title: 'Packs (accepted / total)', flex: 1, align: 'right', mono: true, render: (r) => `${r.accepted_packs} / ${r.total_packs}` },
    { key: 'qty', title: 'Used', flex: 0.8, align: 'right', mono: true, render: (r) => `${fmt(r.qty_used)} ${r.stock_unit}` },
    { key: 'trace', title: 'Lot · GRN · PO · Lab', flex: 2, render: (r) => <Text style={s.sub}>{[r.lot_no, r.grn_no, r.po_number, r.lab_test_no, r.lab_ref_codes].filter(Boolean).join(' · ')}</Text> },
  ];
  return (
    <View style={s.wrap}>
      <PageToolbar icon="package-variant-closed-check" title="Direct Packing" desc="Pack approved purchased material straight into Finished Goods (no batching)"
        addLabel={can('direct_packing', 'create') ? 'New direct packing' : undefined} onAdd={can('direct_packing', 'create') ? () => setPackOpen('') : undefined} />
      {materials.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }}>
          <View style={s.picks}>
            {materials.map((m) => (
              <Pressable key={keyOf(m)} onPress={can('direct_packing', 'create') ? () => setPackOpen(keyOf(m)) : undefined}
                accessibilityRole="button" accessibilityLabel={`Pack ${m.material_name}`}
                style={({ hovered }) => [s.pick, hovered && { borderColor: COLORS.green }]}>
                <Text style={s.cfgT}>{m.material_name}</Text>
                <Text style={s.sub}>{`${m.product_name} · stock ${fmt(m.current_stock)} ${m.unit}`}</Text>
              </Pressable>
            ))}
          </View>
        </ScrollView>
      )}
      <DataTable columns={columns} data={rows} loading={loading} error={err} onRetry={load} refreshing={loading} onRefresh={load} noun="direct packing"
        emptyIcon="package-variant-closed-check" emptyTitle="No direct packing yet"
        emptyMessage={materials.length ? 'Tap a material above to pack it.' : 'In the recipe, tick only Packing for a material and it shows here.'}
        card={(r) => ({ icon: 'package-variant-closed-check', title: r.pack_no, subtitle: `${r.material_name} -> ${r.sku_code}`, right: `${r.accepted_packs} packs`,
          rightSub: `${fmt(r.qty_used)} ${r.stock_unit}`, meta: [{ icon: 'barcode', text: [r.lot_no, r.grn_no, r.po_number].filter(Boolean).join(' · ') }] })} />
      <PackModal visible={packOpen !== null} initialKey={packOpen} onDismiss={() => setPackOpen(null)} onSaved={load} materials={materials} />
    </View>
  );
}

const s = StyleSheet.create({
  picks: { flexDirection: 'row', paddingHorizontal: 16, paddingVertical: 10 },
  pick: { paddingHorizontal: 14, paddingVertical: 10, marginRight: 10, borderRadius: 12, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface },
  wrap: { flex: 1, backgroundColor: COLORS.bg },
  h: { fontSize: 13.5, fontWeight: '800', color: COLORS.text, marginTop: 14, marginBottom: 6 },
  sub: { fontSize: 12.5, fontWeight: '500', color: COLORS.grey, marginTop: 2 },
  cfgRow: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: COLORS.line, paddingVertical: 8 },
  cfgT: { fontSize: 14, fontWeight: '800', color: COLORS.text },
  lot: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: COLORS.border, borderRadius: 10, padding: 10, marginBottom: 6, backgroundColor: '#fff' },
  lotOn: { borderColor: COLORS.green, borderWidth: 2, backgroundColor: COLORS.okBg },
  need: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 10, padding: 10, marginTop: 10, backgroundColor: COLORS.surface2 },
});