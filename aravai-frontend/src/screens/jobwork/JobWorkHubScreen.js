import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Pressable, ScrollView } from 'react-native';
import { Text, Switch } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import PageToolbar from '../../components/PageToolbar';
import ModalShell from '../../components/ModalShell';
import FormField from '../../components/FormField';
import FormRow from '../../components/FormRow';
import SelectField from '../../components/SelectField';
import DateField from '../../components/DateField';
import Badge from '../../components/Badge';
import DataTable, { CellMain } from '../../components/ui/DataTable';
import { ErrorBox, ModalFooter, Label } from '../../components/FormBits';
import { todayStr } from '../../productionUtils';
import { LineCard, AddLineButton, Segmented } from '../../components/purchase/FormParts';
import useLayout from '../../hooks/useLayout';
import { COLORS, fmt, money } from '../../theme';
import { CoverStockTab, SendCoversTab, ReceiveFilledTab, VendorBalanceTab, SemiyaFgTab } from './SemiyaTabs';
import { LabelStatusTab, AsafoetidaFgTab } from './AsafoetidaTabs';

/* Packing & Job Work - ONE screen, three tabs (the covers / boxes themselves are normal materials in Material Master):
 *   1. Seal Printing   : covers sealed by us. Damaged covers are reduced from the material stock.
 *   2. Send to Vendor  : covers sent to a vendor for job work (they leave the material stock, the vendor balance is tracked).
 *   3. Receive Goods   : what the vendor gives back. Finished packets are added to Finished Goods stock, unused covers go back to the material stock. */

const TABS = [
  { key: 'seal', label: 'Seal Printing', icon: 'stamper' },
  { key: 'issue', label: 'Send to Vendor', icon: 'truck-delivery-outline' },
  { key: 'receipt', label: 'Receive Goods', icon: 'package-variant-closed-plus' },
  { key: 'payment', label: 'Payments', icon: 'cash-multiple' },
  { key: 'track', label: 'Tracking', icon: 'chart-timeline-variant' },
];

// Each process has its own menu item: Semiya Process (TABS above) and Asafoetida Process.
const SEMIYA_TABS = [
  { key: 'covers', label: 'Cover Stock', icon: 'package-variant' },
  { key: 'send', label: 'Send Covers to Vendor', icon: 'truck-delivery-outline' },
  { key: 'receive', label: 'Receive Filled Semiya', icon: 'package-variant-closed-plus' },
  { key: 'balance', label: 'Vendor Pending Balance', icon: 'scale-balance' },
  { key: 'fg', label: 'Semiya Finished Goods', icon: 'warehouse' },
];
const ASAFOETIDA_TABS = [
  { key: 'label', label: 'Label Status', icon: 'label-outline' },
  { key: 'fg', label: 'Asafoetida Finished Goods', icon: 'warehouse' },
];
const TABS_OF = { general: TABS, semiya: SEMIYA_TABS, asafoetida: ASAFOETIDA_TABS };
const FIRST_TAB = { general: 'seal', semiya: 'covers', asafoetida: 'label' };

const unitOf = (u) => String(u || '').toLowerCase();
const day = (d) => String(d).slice(0, 10);
const hint = { color: COLORS.grey, fontSize: 12.5, marginBottom: 6 };

/* ---------------- 1. Seal printing ---------------- */
// One entry = many covers, each cover = many grams (200 g, 500 g ...) with sealed + damaged quantity.
let seq = 0;
const uid = () => `k${++seq}`;
const newLine = () => ({ key: uid(), weight_grams: null, sealed_qty: '', damaged_qty: '' });
const newCover = () => ({ key: uid(), material_id: null, lines: [newLine()] });
const gramText = (g) => (g >= 1000 ? `${Number((g / 1000).toFixed(3))} KG` : `${Number(g)} GM`);
const sumOf = (lines, k) => lines.reduce((t, l) => t + (Number(l[k]) || 0), 0);

function SealModal({ visible, lk, onDismiss, onSaved }) {
  const blank = () => ({ seal_date: todayStr(), remarks: '', covers: [newCover()] });
  const [f, setF] = useState(blank());
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const { isWide } = useLayout();
  const set = (k) => (x) => setF((p) => ({ ...p, [k]: x }));
  useEffect(() => { if (visible) { setF(blank()); setErr(''); setSaving(false); } }, [visible]); // eslint-disable-line
  const grams = lk.grams || [];
  const options = lk.materials.map((m) => ({ value: m.id, label: `${m.material_name} (stock ${fmt(m.current_stock)} ${unitOf(m.unit)})` }));
  const gramOptions = grams.map((g) => ({ value: g.weight_grams, label: g.label || gramText(g.weight_grams) }));

  const editCover = (ck, fn) => setF((p) => ({ ...p, covers: p.covers.map((c) => (c.key === ck ? fn(c) : c)) }));
  const setCover = (ck) => (id) => editCover(ck, (c) => ({ ...c, material_id: id }));
  const setLine = (ck, lkey, k) => (x) => editCover(ck, (c) => ({ ...c, lines: c.lines.map((l) => (l.key === lkey ? { ...l, [k]: x } : l)) }));
  const addLine = (ck) => editCover(ck, (c) => ({ ...c, lines: [...c.lines, newLine()] }));
  const removeLine = (ck, lkey) => editCover(ck, (c) => ({ ...c, lines: c.lines.filter((l) => l.key !== lkey) }));
  const addCover = () => setF((p) => ({ ...p, covers: [...p.covers, newCover()] }));
  const removeCover = (ck) => setF((p) => ({ ...p, covers: p.covers.filter((c) => c.key !== ck) }));

  const allLines = f.covers.flatMap((c) => c.lines);
  const totSealed = sumOf(allLines, 'sealed_qty');
  const totDamaged = sumOf(allLines, 'damaged_qty');

  const save = async () => {
    if (!f.covers.length) return setErr('Add at least one cover');
    const used = {}; // material_id -> sealed + damaged of this entry
    for (let i = 0; i < f.covers.length; i += 1) {
      const c = f.covers[i];
      if (!c.material_id) return setErr(`Cover ${i + 1}: select the cover`);
      if (!c.lines.length) return setErr(`Cover ${i + 1}: add at least one gram`);
      const seen = new Set();
      for (let j = 0; j < c.lines.length; j += 1) {
        const l = c.lines[j];
        if (!l.weight_grams) return setErr(`Cover ${i + 1}, row ${j + 1}: select the gram`);
        if (!Number(l.sealed_qty) && !Number(l.damaged_qty)) return setErr(`Cover ${i + 1}, row ${j + 1}: enter the sealed quantity`);
        if (seen.has(l.weight_grams)) return setErr(`Cover ${i + 1}: ${gramText(l.weight_grams)} is added twice`);
        seen.add(l.weight_grams);
      }
      used[c.material_id] = (used[c.material_id] || 0) + sumOf(c.lines, 'sealed_qty') + sumOf(c.lines, 'damaged_qty');
    }
    const ids = f.covers.map((c) => c.material_id);
    if (new Set(ids).size !== ids.length) return setErr('The same cover is added twice. Add its grams under one cover');
    for (const id of Object.keys(used)) {
      const m = lk.materials.find((x) => String(x.id) === String(id));
      const left = m ? Math.max(m.current_stock - (m.sealed_available || 0), 0) : null;
      if (m && left !== null && used[id] > left) return setErr(`Only ${fmt(left)} ${unitOf(m.unit)} of ${m.material_name} are left to seal`);
    }
    setSaving(true); setErr('');
    const body = {
      seal_date: f.seal_date, remarks: f.remarks,
      covers: f.covers.map((c) => ({ material_id: c.material_id, lines: c.lines.map((l) => ({ weight_grams: l.weight_grams, sealed_qty: l.sealed_qty, damaged_qty: l.damaged_qty })) })),
    };
    try { const r = await api.post('/job-work/seals', body); setSaving(false); onSaved(`${r.data.data.entry_no} saved · ${fmt(r.data.data.sealed_qty)} sealed`); }
    catch (e) { setErr(errMsg(e)); setSaving(false); }
  };

  const del = (onPress) => (
    <Pressable onPress={onPress} accessibilityLabel="Remove gram" hitSlop={8}
      style={({ hovered }) => [{ width: 36, height: 52, marginTop: 6, borderRadius: 9, alignItems: 'center', justifyContent: 'center' }, hovered && { backgroundColor: COLORS.dangerBg }]}>
      <MCI name="close-circle-outline" size={20} color={COLORS.danger} />
    </Pressable>
  );

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="stamper" maxWidth={720}
      title="Seal Printing Entry" subtitle="Covers sealed by us, gram-wise. Damaged covers are reduced from the stock"
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} label="Save Entry" />}>
      <View>
        <DateField label="Date *" value={f.seal_date} onChangeText={set('seal_date')} />
        {!lk.materials.length && <Text style={{ color: COLORS.warn, fontSize: 12.5, fontWeight: '600', marginBottom: 6 }}>No material yet. Add the cover in Material Master first.</Text>}
        {!grams.length && <Text style={{ color: COLORS.warn, fontSize: 12.5, fontWeight: '600', marginBottom: 6 }}>No gram yet. Add the grams (50, 100, 200 ...) in Gram master first.</Text>}

        {f.covers.map((c, ci) => {
          const mat = lk.materials.find((m) => m.id === c.material_id);
          const cs = sumOf(c.lines, 'sealed_qty'); const cd = sumOf(c.lines, 'damaged_qty');
          const left = mat ? Math.max(mat.current_stock - (mat.sealed_available || 0), 0) : 0;
          return (
            <LineCard key={c.key} index={ci} title={mat ? mat.material_name : `Cover ${ci + 1}`}
              subtitle={`${c.lines.length} gram${c.lines.length === 1 ? '' : 's'} · ${fmt(cs)} sealed${cd ? ` · ${fmt(cd)} damaged` : ''}`}
              onRemove={f.covers.length > 1 ? () => removeCover(c.key) : null}>
              <SelectField label="Cover (from Material Master) *" value={c.material_id} options={options} onChange={setCover(c.key)} />
              {!!mat && <Text style={hint}>{`In stock ${fmt(mat.current_stock)} · already sealed ${fmt(mat.sealed_available || 0)} · left to seal ${fmt(left)} ${unitOf(mat.unit)}`}</Text>}
              {c.lines.map((l, li) => {
                const fields = [
                  <SelectField key="g" label="Gram *" value={l.weight_grams} options={gramOptions} onChange={setLine(c.key, l.key, 'weight_grams')} />,
                  <FormField key="s" label="Sealed qty *" digits value={l.sealed_qty} onChangeText={setLine(c.key, l.key, 'sealed_qty')} />,
                  <FormField key="d" label="Damaged qty" digits value={l.damaged_qty} onChangeText={setLine(c.key, l.key, 'damaged_qty')} hint={li === 0 ? 'Spoiled while sealing' : undefined} />,
                ];
                const canDel = c.lines.length > 1;
                if (isWide) {
                  return (
                    <View key={l.key} style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
                      {fields.map((x, i) => <View key={i} style={{ flex: i === 0 ? 1.2 : 1, marginRight: 10 }}>{x}</View>)}
                      {canDel ? del(() => removeLine(c.key, l.key)) : <View style={{ width: 36 }} />}
                    </View>
                  );
                }
                return (
                  <View key={l.key} style={{ borderTopWidth: li ? 1 : 0, borderTopColor: COLORS.border, paddingTop: li ? 8 : 0 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                      <Text style={{ color: COLORS.textSoft, fontWeight: '700', fontSize: 12.5 }}>{`Gram ${li + 1}${l.weight_grams ? ` · ${gramText(l.weight_grams)}` : ''}`}</Text>
                      {canDel && (
                        <Pressable onPress={() => removeLine(c.key, l.key)} hitSlop={8} accessibilityLabel="Remove gram">
                          <MCI name="close-circle-outline" size={20} color={COLORS.danger} />
                        </Pressable>
                      )}
                    </View>
                    {fields[0]}
                    <FormRow>{fields[1]}{fields[2]}</FormRow>
                  </View>
                );
              })}
              <AddLineButton label="Add gram" onPress={() => addLine(c.key)} />
            </LineCard>
          );
        })}
        <AddLineButton label="Add another cover" onPress={addCover} />

        <Text style={[hint, { fontWeight: '700', color: COLORS.text }]}>{`Total: ${fmt(totSealed)} sealed · ${fmt(totDamaged)} damaged · ${f.covers.length} cover${f.covers.length === 1 ? '' : 's'}`}</Text>
        <FormField label="Remarks" value={f.remarks} onChangeText={set('remarks')} maxLength={255} />
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}

function SealTab({ lk, canAdd, onToast }) {
  const [data, setData] = useState({ items: [] });
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [search, setSearch] = useState('');
  const [add, setAdd] = useState(false);
  const load = useCallback(async () => {
    setErr('');
    try { setData((await api.get('/job-work/seals')).data.data); } catch (e) { setErr(errMsg(e)); }
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);
  const shown = useMemo(() => {
    const n = search.trim().toLowerCase();
    return n ? data.items.filter((r) => `${r.entry_no || ''} ${r.material_name} ${r.material_code} ${r.gram_label || ''} ${r.remarks || ''}`.toLowerCase().includes(n)) : data.items;
  }, [data, search]);
  const columns = [
    { key: 'seal_date', title: 'Date', flex: 0.9, render: (r) => <CellMain title={day(r.seal_date)} sub={r.entry_no || ''} /> },
    { key: 'material_name', title: 'Cover', flex: 1.6, render: (r) => <CellMain title={r.material_name} sub={r.material_code} icon="stamper" /> },
    { key: 'gram_label', title: 'Gram', flex: 0.7, render: (r) => r.gram_label || '-' },
    { key: 'sealed_qty', title: 'Sealed', flex: 0.7, align: 'right', strong: true, render: (r) => fmt(r.sealed_qty) },
    { key: 'damaged_qty', title: 'Damaged', flex: 0.7, align: 'right', strong: true, color: (r) => (r.damaged_qty > 0 ? COLORS.danger : COLORS.text), render: (r) => fmt(r.damaged_qty) },
    { key: 'remarks', title: 'Remarks', flex: 1.4, render: (r) => r.remarks || '' },
  ];
  return (
    <View style={{ flex: 1 }}>
      <PageToolbar icon="stamper" title="Seal Printing" desc={`${data.items.length} entries · covers sealed by us`}
        search={search} onSearch={setSearch} placeholder="Search cover / gram / entry no"
        addLabel="Add Seal Entry" onAdd={canAdd ? () => setAdd(true) : null} />
      <DataTable columns={columns} data={shown} noun="entry" nounPlural="entries" loading={loading} error={err} onRetry={load}
        emptyIcon="stamper" emptyTitle={search ? 'No match' : 'No seal entries yet'}
        emptyMessage={search ? 'Try another name.' : 'Add an entry when covers are sealed.'}
        card={(r) => ({
          icon: 'stamper', title: `${r.material_name}${r.gram_label ? ` · ${r.gram_label}` : ''}`, subtitle: `${r.entry_no ? `${r.entry_no} · ` : ''}${day(r.seal_date)}`,
          right: `${fmt(r.sealed_qty)} sealed`, rightSub: r.damaged_qty > 0 ? `${fmt(r.damaged_qty)} damaged` : undefined,
          meta: r.remarks ? [r.remarks] : [],
        })} />
      <SealModal visible={add} lk={lk} onDismiss={() => setAdd(false)} onSaved={(m) => { setAdd(false); onToast(m); load(); }} />
    </View>
  );
}

/* ---------------- 2. Send to vendor ---------------- */
// Send to Vendor = a delivery challan: vendor + dispatch details + many lines (sealed cover + gram + qty)
const TRANSPORT = [
  { value: 'VEHICLE', label: 'Own vehicle', icon: 'truck-outline' },
  { value: 'TEMPO', label: 'Tempo', icon: 'truck-cargo-container' },
  { value: 'AUTO', label: 'Auto', icon: 'rickshaw' },
  { value: 'BIKE', label: 'Bike', icon: 'motorbike' },
  { value: 'COURIER', label: 'Courier', icon: 'package-variant' },
  { value: 'HAND', label: 'By hand', icon: 'hand-extended-outline' },
];
const NEEDS_VEHICLE = ['VEHICLE', 'TEMPO', 'AUTO'];
const newIssueLine = () => ({ key: uid(), pick: null, quantity: '', packing_rate_id: null });
const sec = { backgroundColor: COLORS.surface2 || '#FAF8F5', borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, padding: 12, marginBottom: 12 };

function IssueModal({ visible, lk, onDismiss, onSaved }) {
  const blank = () => ({
    vendor_id: null, vendor_mobile: '', issue_date: todayStr(), reference_no: '', transport_mode: 'VEHICLE',
    vehicle_no: '', driver_name: '', driver_mobile: '', remarks: '', lines: [newIssueLine()],
  });
  const [f, setF] = useState(blank());
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const { isWide } = useLayout();
  const set = (k) => (x) => setF((p) => ({ ...p, [k]: x }));
  useEffect(() => { if (visible) { setF(blank()); setErr(''); setSaving(false); } }, [visible]); // eslint-disable-line

  const vendors = lk.vendors.map((x) => ({ value: x.id, label: x.vendor_name }));
  const pickVendor = (id) => {
    const x = lk.vendors.find((y) => y.id === id);
    setF((p) => ({ ...p, vendor_id: id, vendor_mobile: x && x.mobile ? String(x.mobile) : '' }));
  };

  // what can be sent: sealed covers ready, gram-wise (+ old sealed covers that have no gram)
  const stockOpts = useMemo(() => {
    const out = [];
    (lk.sealed || []).filter((g) => g.ready > 0).forEach((g) => {
      const m = lk.materials.find((x) => x.id === g.material_id);
      if (m) out.push({ value: `${g.material_id}|${g.weight_grams}`, material_id: g.material_id, weight_grams: g.weight_grams, ready: g.ready, unit: m.unit, label: `${m.material_name} · ${g.label} (ready ${fmt(g.ready)})`, name: `${m.material_name} · ${g.label}` });
    });
    lk.materials.forEach((m) => {
      const gramReady = (lk.sealed || []).filter((g) => g.material_id === m.id).reduce((t, g) => t + Math.max(g.ready, 0), 0);
      const noGram = Math.round(((m.sealed_available || 0) - gramReady) * 1000) / 1000;
      if (noGram > 0) out.push({ value: `${m.id}|`, material_id: m.id, weight_grams: null, ready: noGram, unit: m.unit, label: `${m.material_name} · no gram (ready ${fmt(noGram)})`, name: m.material_name });
    });
    return out;
  }, [lk]);
  const packsFor = (gr) => lk.packs.filter((p) => !p.is_asafoetida).filter((p) => !gr || Number(p.weight_grams) === Number(gr)).map((p) => ({ value: p.id, label: `${p.product_name} ${p.packing_size_label}` }));

  const setLine = (key, k) => (x) => setF((p) => ({ ...p, lines: p.lines.map((l) => {
    if (l.key !== key) return l;
    if (k !== 'pick') return { ...l, [k]: x };
    const o = stockOpts.find((y) => y.value === x);
    const packs = o ? packsFor(o.weight_grams) : [];
    return { ...l, pick: x, packing_rate_id: packs.length === 1 ? packs[0].value : null }; // only one pack of that gram -> pick it
  }) }));
  const addLine = () => setF((p) => ({ ...p, lines: [...p.lines, newIssueLine()] }));
  const removeLine = (key) => setF((p) => ({ ...p, lines: p.lines.filter((l) => l.key !== key) }));
  const total = f.lines.reduce((t, l) => t + (Number(l.quantity) || 0), 0);

  const save = async () => {
    if (!f.vendor_id) return setErr('Select the vendor');
    if (f.vendor_mobile && !/^[0-9]{10}$/.test(f.vendor_mobile)) return setErr('Vendor mobile must be 10 digits');
    if (NEEDS_VEHICLE.includes(f.transport_mode) && !f.vehicle_no.trim()) return setErr('Enter the vehicle number');
    if (f.driver_mobile && !/^[0-9]{10}$/.test(f.driver_mobile)) return setErr('Driver mobile must be 10 digits');
    if (!f.lines.length) return setErr('Add at least one cover');
    const picks = new Set();
    for (let i = 0; i < f.lines.length; i += 1) {
      const l = f.lines[i];
      const o = stockOpts.find((y) => y.value === l.pick);
      if (!o) return setErr(`Line ${i + 1}: select the sealed cover`);
      if (!(Number(l.quantity) > 0)) return setErr(`Line ${i + 1}: enter the quantity`);
      if (Number(l.quantity) > o.ready) return setErr(`Line ${i + 1}: only ${fmt(o.ready)} ${o.name} are ready to send`);
      if (picks.has(l.pick)) return setErr(`Line ${i + 1}: ${o.name} is added twice`);
      picks.add(l.pick);
    }
    setSaving(true); setErr('');
    const body = {
      vendor_id: f.vendor_id, vendor_mobile: f.vendor_mobile, issue_date: f.issue_date, reference_no: f.reference_no,
      transport_mode: f.transport_mode, vehicle_no: f.vehicle_no.toUpperCase(), driver_name: f.driver_name, driver_mobile: f.driver_mobile, remarks: f.remarks,
      lines: f.lines.map((l) => { const o = stockOpts.find((y) => y.value === l.pick); return { material_id: o.material_id, weight_grams: o.weight_grams, quantity: l.quantity, packing_rate_id: l.packing_rate_id }; }),
    };
    try { const r = await api.post('/job-work/issues', body); setSaving(false); onSaved(`${r.data.data.challan_no} sent to ${r.data.data.vendor_name} · ${fmt(r.data.data.qty)} covers`); }
    catch (e) { setErr(errMsg(e)); setSaving(false); }
  };

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="truck-delivery-outline" maxWidth={760}
      title="Send to Vendor · Delivery Challan"
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} label="Save Challan" />}>
      <View>
        <View style={sec}>
          <SelectField label="Vendor *" value={f.vendor_id} options={vendors} onChange={pickVendor} />
          <FormRow>
            <FormField label="Vendor mobile" digits maxLength={10} value={f.vendor_mobile} onChangeText={set('vendor_mobile')} />
            <DateField floating label="Date *" value={f.issue_date} onChangeText={set('issue_date')} />
          </FormRow>
        </View>

        <View style={sec}>
          <Label>Dispatch details</Label>
          <Segmented options={TRANSPORT} value={f.transport_mode} onChange={set('transport_mode')} />
          <FormRow>
            <FormField label={`Vehicle no${NEEDS_VEHICLE.includes(f.transport_mode) ? ' *' : ''}`} value={f.vehicle_no} onChangeText={(x) => set('vehicle_no')(x.toUpperCase())} maxLength={20} />
            <FormField label={f.transport_mode === 'COURIER' ? 'Courier name / AWB no' : 'Driver / person name'} value={f.driver_name} onChangeText={set('driver_name')} maxLength={80} />
          </FormRow>
          <FormRow>
            <FormField label="Driver mobile" digits maxLength={10} value={f.driver_mobile} onChangeText={set('driver_mobile')} />
            <FormField label="Our ref / vendor challan no" value={f.reference_no} onChangeText={set('reference_no')} maxLength={60} />
          </FormRow>
        </View>

        <Label>Items sent</Label>
        {!stockOpts.length && <Text style={{ color: COLORS.warn, fontSize: 12.5, fontWeight: '600', marginBottom: 6 }}>No sealed cover is ready. Do Seal Printing first.</Text>}
        {f.lines.map((l, i) => {
          const o = stockOpts.find((y) => y.value === l.pick);
          const packs = packsFor(o ? o.weight_grams : null);
          const over = o && Number(l.quantity) > o.ready ? `Only ${fmt(o.ready)} ready` : undefined;
          return (
            <LineCard key={l.key} index={i} title={o ? o.name : `Line ${i + 1}`}
              subtitle={o ? `Ready ${fmt(o.ready)} ${unitOf(o.unit)}` : undefined}
              onRemove={f.lines.length > 1 ? () => removeLine(l.key) : null}>
              {isWide ? (
                <View style={{ flexDirection: 'row' }}>
                  <View style={{ flex: 1.6, marginRight: 10 }}><SelectField label="Sealed cover + gram *" value={l.pick} options={stockOpts} onChange={setLine(l.key, 'pick')} /></View>
                  <View style={{ flex: 0.8 }}><FormField label="Quantity *" numeric value={l.quantity} onChangeText={setLine(l.key, 'quantity')} error={over} /></View>
                </View>
              ) : (
                <View>
                  <SelectField label="Sealed cover + gram *" value={l.pick} options={stockOpts} onChange={setLine(l.key, 'pick')} />
                  <FormField label="Quantity *" numeric value={l.quantity} onChangeText={setLine(l.key, 'quantity')} error={over} />
                </View>
              )}
              <SelectField label="Goods expected back (optional)" value={l.packing_rate_id} options={packs} onChange={setLine(l.key, 'packing_rate_id')} />
            </LineCard>
          );
        })}
        <AddLineButton label="Add another cover / gram" onPress={addLine} />

        <View style={[sec, { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }]}>
          <Text style={{ fontWeight: '700', color: COLORS.textSoft }}>Total covers sent</Text>
          <Text style={{ fontWeight: '800', fontSize: 16, color: COLORS.text }}>{fmt(total)}</Text>
        </View>
        <FormField label="Remarks" value={f.remarks} onChangeText={set('remarks')} maxLength={255} />
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}

function IssueTab({ lk, canAdd, onToast }) {
  const [data, setData] = useState({ items: [] });
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [search, setSearch] = useState('');
  const [add, setAdd] = useState(false);
  const load = useCallback(async () => {
    setErr('');
    try { setData((await api.get('/job-work/issues')).data.data); } catch (e) { setErr(errMsg(e)); }
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);
  const shown = useMemo(() => {
    const n = search.trim().toLowerCase();
    return n ? data.items.filter((r) => `${r.challan_no || ''} ${r.issue_no} ${r.vendor_name} ${r.material_name} ${r.gram_label || ''} ${r.vehicle_no || ''} ${r.goods_name || ''}`.toLowerCase().includes(n)) : data.items;
  }, [data, search]);
  const open = data.items.filter((r) => r.status === 'OPEN').length;
  const status = (r) => <Badge tone={r.status === 'OPEN' ? 'warn' : 'ok'} text={r.status === 'OPEN' ? 'With vendor' : 'Closed'} />;
  const columns = [
    { key: 'issue_no', title: 'Challan / Date', flex: 1.1, render: (r) => <CellMain title={r.challan_no || r.issue_no} sub={`${r.challan_no ? `${r.issue_no} · ` : ''}${day(r.issue_date)}`} icon="truck-delivery-outline" /> },
    { key: 'vendor_name', title: 'Vendor', flex: 1.3, render: (r) => <CellMain title={r.vendor_name} sub={[r.vendor_mobile, r.vehicle_no].filter(Boolean).join(' · ')} /> },
    { key: 'material_name', title: 'Cover', flex: 1.4, render: (r) => <CellMain title={`${r.material_name}${r.gram_label ? ` · ${r.gram_label}` : ''}`} sub={r.goods_name ? `for ${r.goods_name}` : r.material_code} /> },
    { key: 'qty', title: 'Sent', flex: 0.7, align: 'right', strong: true, render: (r) => fmt(r.qty) },
    { key: 'goods_qty', title: 'Goods back', flex: 0.8, align: 'right', render: (r) => fmt(r.goods_qty) },
    { key: 'balance', title: 'With vendor', flex: 0.9, align: 'right', strong: true, color: (r) => (r.balance > 0 ? COLORS.warn : COLORS.text), render: (r) => fmt(r.balance) },
    { key: 'status', title: 'Status', flex: 0.9, render: status },
  ];
  return (
    <View style={{ flex: 1 }}>
      <PageToolbar icon="truck-delivery-outline" title="Send to Vendor" desc={`${data.items.length} entries · ${open} still with vendors`}
        search={search} onSearch={setSearch} placeholder="Search vendor / cover / challan / vehicle"
        addLabel="Send to Vendor" onAdd={canAdd ? () => setAdd(true) : null} />
      <DataTable columns={columns} data={shown} noun="entry" nounPlural="entries" loading={loading} error={err} onRetry={load}
        emptyIcon="truck-delivery-outline" emptyTitle={search ? 'No match' : 'Nothing sent yet'}
        emptyMessage={search ? 'Try another name.' : 'Press "Send to Vendor" when sealed covers go out for job work.'}
        card={(r) => ({
          icon: 'truck-delivery-outline', title: `${r.challan_no || r.issue_no} · ${r.vendor_name}`, subtitle: `${r.material_name}${r.gram_label ? ` · ${r.gram_label}` : ''} · ${day(r.issue_date)}${r.vehicle_no ? ` · ${r.vehicle_no}` : ''}`,
          right: `${fmt(r.balance)} with vendor`, rightSub: `${fmt(r.qty)} sent`,
          meta: [status(r)],
        })} />
      <IssueModal visible={add} lk={lk} onDismiss={() => setAdd(false)} onSaved={(m) => { setAdd(false); onToast(m); load(); }} />
    </View>
  );
}

/* ---------------- 3. Receive goods ---------------- */
// Receive Goods: the vendor can send back in parts (1000 sent -> 500 + 500). Every receipt is checked: good packets go to
// Finished Goods, damaged packets do not. Rate x good packets = job work amount (paid in the Payments tab).
function Stat({ label, value, color }) {
  return (
    <View style={{ flexGrow: 1, flexBasis: 90, paddingVertical: 6, paddingHorizontal: 8 }}>
      <Text style={{ fontSize: 11, fontWeight: '700', color: COLORS.grey, textTransform: 'uppercase', letterSpacing: 0.4 }}>{label}</Text>
      <Text style={{ fontSize: 17, fontWeight: '800', color: color || COLORS.text, marginTop: 2 }}>{value}</Text>
    </View>
  );
}

// Receive Goods (same look as Send to Vendor): pick the challan -> every cover / gram sent on it is listed ->
// enter good packets, damaged packets and rate for what came this time. The rest stays pending for the next lot.
const blankRecLine = () => ({ goods_qty: '', damaged_packets: '', unit_cost: '', covers_returned: '', packing_rate_id: null });

function ReceiptModal({ visible, lk, openIssues, history, onDismiss, onSaved }) {
  const blank = () => ({ job_ref: null, receipt_date: todayStr(), reference_no: '', close_issue: false, lines: {} });
  const [f, setF] = useState(blank());
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const { isWide } = useLayout();
  const set = (k) => (x) => setF((p) => ({ ...p, [k]: x }));
  useEffect(() => { if (visible) { setF(blank()); setErr(''); setSaving(false); } }, [visible]); // eslint-disable-line

  // open job work lines grouped by challan (old entries without a challan use their JW no)
  const challans = useMemo(() => {
    const m = new Map();
    openIssues.forEach((i) => {
      const ref = i.challan_no || i.issue_no;
      if (!m.has(ref)) m.set(ref, { ref, vendor_name: i.vendor_name, issue_date: i.issue_date, lines: [] });
      m.get(ref).lines.push(i);
    });
    return [...m.values()];
  }, [openIssues]);
  const ch = challans.find((c) => c.ref === f.job_ref);
  const options = challans.map((c) => ({ value: c.ref, label: `${c.ref} · ${c.vendor_name} · ${day(c.issue_date)} (pending ${fmt(c.lines.reduce((t, l) => t + l.balance, 0))})` }));

  const pick = (ref) => {
    const c = challans.find((x) => x.ref === ref);
    const lines = {};
    (c ? c.lines : []).forEach((i) => {
      const last = history.find((t) => t.issue_id === i.id && t.unit_cost); // same rate as the last lot
      lines[i.id] = { ...blankRecLine(), unit_cost: last ? String(last.unit_cost) : '', packing_rate_id: i.packing_rate_id || null };
    });
    setF((p) => ({ ...p, job_ref: ref, lines }));
  };
  const setLine = (id, k) => (x) => setF((p) => ({ ...p, lines: { ...p.lines, [id]: { ...p.lines[id], [k]: x } } }));
  const n = (x) => Number(x) || 0;
  const packsFor = (i) => lk.packs.filter((p) => !p.is_asafoetida).filter((p) => !i.weight_grams || Number(p.weight_grams) === Number(i.weight_grams)).map((p) => ({ value: p.id, label: `${p.product_name} ${p.packing_size_label}` }));

  const rows = ch ? ch.lines.map((i) => ({ i, l: f.lines[i.id] || blankRecLine() })) : [];
  const totGood = rows.reduce((t, r) => t + n(r.l.goods_qty), 0);
  const totDmg = rows.reduce((t, r) => t + n(r.l.damaged_packets), 0);
  const totAmt = Math.round(rows.reduce((t, r) => t + n(r.l.goods_qty) * n(r.l.unit_cost), 0) * 100) / 100;

  const save = async () => {
    if (!ch) return setErr('Select the challan');
    let any = false;
    for (let k = 0; k < rows.length; k += 1) {
      const { i, l } = rows[k];
      const came = n(l.goods_qty) + n(l.damaged_packets) + n(l.covers_returned);
      if (!came) continue;
      any = true;
      const name = `${i.material_name}${i.gram_label ? ` ${i.gram_label}` : ''}`;
      if (came > i.balance) return setErr(`${name}: only ${fmt(i.balance)} are pending`);
      if (n(l.goods_qty) > 0 && !l.packing_rate_id) return setErr(`${name}: select the pack that came back`);
    }
    if (!any && !f.close_issue) return setErr('Enter the packets received');
    setSaving(true); setErr('');
    const body = {
      receipt_date: f.receipt_date, reference_no: f.reference_no, close_issue: f.close_issue,
      lines: rows.map(({ i, l }) => ({ issue_id: i.id, ...l })),
    };
    try {
      const d = (await api.post('/job-work/receipts', body)).data.data; setSaving(false);
      onSaved(`${fmt(d.goods_qty)} good packets added to Finished Goods${d.damaged_packets ? ` · ${fmt(d.damaged_packets)} damaged` : ''}${d.amount ? ` · ${money(d.amount)}` : ''}`);
    } catch (e) { setErr(errMsg(e)); setSaving(false); }
  };

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="package-variant-closed-plus" maxWidth={760}
      title="Receive Goods" subtitle="Enter what came back this time. The rest stays pending for the next lot"
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} label="Save Receipt" />}>
      <View>
        <View style={sec}>
          <Label>Received from</Label>
          <SelectField label="Challan *" value={f.job_ref} options={options} onChange={pick} />
          {!challans.length && <Text style={{ color: COLORS.warn, fontSize: 12.5, fontWeight: '600', marginBottom: 6 }}>Nothing is with a vendor now. Use "Send to Vendor" first.</Text>}
          <FormRow>
            <DateField floating label="Date *" value={f.receipt_date} onChangeText={set('receipt_date')} />
            <FormField label="Vendor DC no" value={f.reference_no} onChangeText={set('reference_no')} maxLength={60} />
          </FormRow>
        </View>

        {!!ch && <Label>Items received</Label>}
        {rows.map(({ i, l }, k) => {
          const past = history.filter((t) => t.issue_id === i.id).length;
          const packs = packsFor(i);
          const fields = [
            <FormField key="g" label="Good packets" digits value={l.goods_qty} onChangeText={setLine(i.id, 'goods_qty')} />,
            <FormField key="d" label="Damaged packets" digits value={l.damaged_packets} onChangeText={setLine(i.id, 'damaged_packets')} />,
            <FormField key="r" label="Rate / packet ₹" numeric value={l.unit_cost} onChangeText={setLine(i.id, 'unit_cost')} />,
          ];
          return (
            <LineCard key={i.id} index={k} title={`${i.material_name}${i.gram_label ? ` · ${i.gram_label}` : ''}`}
              subtitle={`Sent ${fmt(i.qty)} · received ${fmt(i.goods_qty + i.damaged_packets)}${past ? ` in ${past} lot${past === 1 ? '' : 's'}` : ''} · pending ${fmt(i.balance)}`}>
              {!i.packing_rate_id && <SelectField label="Pack that came back *" value={l.packing_rate_id} options={packs} onChange={setLine(i.id, 'packing_rate_id')} />}
              {isWide
                ? <View style={{ flexDirection: 'row' }}>{fields.map((x, j) => <View key={j} style={{ flex: 1, marginRight: j < 2 ? 10 : 0 }}>{x}</View>)}</View>
                : <View><FormRow>{fields[0]}{fields[1]}</FormRow>{fields[2]}</View>}
              <FormField label="Unused covers returned (optional)" numeric value={l.covers_returned} onChangeText={setLine(i.id, 'covers_returned')} />
              {n(l.goods_qty) * n(l.unit_cost) > 0 && <Text style={hint}>{`Amount: ${fmt(n(l.goods_qty))} × ₹${n(l.unit_cost)} = ${money(n(l.goods_qty) * n(l.unit_cost))}`}</Text>}
            </LineCard>
          );
        })}

        {!!ch && (
          <View style={[sec, { flexDirection: 'row', flexWrap: 'wrap' }]}>
            <Stat label="Good packets" value={fmt(totGood)} color={COLORS.ok} />
            <Stat label="Damaged" value={fmt(totDmg)} color={totDmg ? COLORS.danger : undefined} />
            <Stat label="Amount to pay" value={money(totAmt)} />
          </View>
        )}
        {!!ch && (
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
            <Switch value={!!f.close_issue} onValueChange={set('close_issue')} color={COLORS.green} />
            <Text style={{ marginLeft: 10, flex: 1, color: COLORS.text, fontSize: 13.5 }}>Vendor will not send the rest (close this challan)</Text>
          </View>
        )}
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}

function ReceiptTab({ lk, canAdd, onToast }) {
  const [rec, setRec] = useState({ items: [] });
  const [iss, setIss] = useState({ items: [] });
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [search, setSearch] = useState('');
  const [add, setAdd] = useState(false);
  const load = useCallback(async () => {
    setErr('');
    try {
      const [a, b] = await Promise.all([api.get('/job-work/receipts'), api.get('/job-work/issues')]);
      setRec(a.data.data); setIss(b.data.data);
    } catch (e) { setErr(errMsg(e)); }
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);
  const openIssues = useMemo(() => iss.items.filter((i) => i.status === 'OPEN'), [iss]);
  const shown = useMemo(() => {
    const n = search.trim().toLowerCase();
    return n ? rec.items.filter((r) => `${r.issue_no} ${r.vendor_name} ${r.goods_name || ''} ${r.reference_no || ''}`.toLowerCase().includes(n)) : rec.items;
  }, [rec, search]);
  const columns = [
    { key: 'receipt_date', title: 'Date', flex: 0.8, render: (r) => day(r.receipt_date) },
    { key: 'issue_no', title: 'Job work', flex: 1.2, render: (r) => <CellMain title={r.challan_no ? `${r.challan_no} / ${r.issue_no}` : r.issue_no} sub={r.vendor_name} icon="package-variant-closed-plus" /> },
    { key: 'goods_name', title: 'Goods', flex: 1.4, render: (r) => r.goods_name || '-' },
    { key: 'goods_qty', title: 'Good packets', flex: 0.9, align: 'right', strong: true, render: (r) => fmt(r.goods_qty) },
    { key: 'damaged_packets', title: 'Dmg pkts', flex: 0.7, align: 'right', color: (r) => (r.damaged_packets > 0 ? COLORS.danger : COLORS.text), render: (r) => fmt(r.damaged_packets) },
    { key: 'amount', title: 'Amount', flex: 0.9, align: 'right', render: (r) => (r.amount ? money(r.amount) : '-') },
    { key: 'covers_returned', title: 'Returned', flex: 0.7, align: 'right', render: (r) => fmt(r.covers_returned) },
    { key: 'covers_damaged', title: 'Damaged', flex: 0.7, align: 'right', color: (r) => (r.covers_damaged > 0 ? COLORS.danger : COLORS.text), render: (r) => fmt(r.covers_damaged) },
  ];
  return (
    <View style={{ flex: 1 }}>
      <PageToolbar icon="package-variant-closed-plus" title="Receive Goods" desc={`${rec.items.length} receipts · ${openIssues.length} job works waiting for goods`}
        search={search} onSearch={setSearch} placeholder="Search vendor / goods / no"
        addLabel="Receive Goods" onAdd={canAdd ? () => setAdd(true) : null} />
      <DataTable columns={columns} data={shown} noun="receipt" loading={loading} error={err} onRetry={load}
        emptyIcon="package-variant-closed-plus" emptyTitle={search ? 'No match' : 'No goods received yet'}
        emptyMessage={search ? 'Try another name.' : 'Press "Receive Goods" when the vendor gives the packed goods back.'}
        card={(r) => ({
          icon: 'package-variant-closed-plus', title: `${r.issue_no} · ${r.vendor_name}`, subtitle: `${r.goods_name || '-'} · ${day(r.receipt_date)}`,
          right: `${fmt(r.goods_qty)} packets`, rightSub: r.covers_damaged > 0 ? `${fmt(r.covers_damaged)} damaged` : undefined,
        })} />
      <ReceiptModal visible={add} lk={lk} openIssues={openIssues} history={rec.items} onDismiss={() => setAdd(false)} onSaved={(m) => { setAdd(false); onToast(m); load(); }} />
    </View>
  );
}

/* ---------------- 4. Payments ---------------- */
const PAY_MODES = [{ value: 'CASH', label: 'Cash', icon: 'cash' }, { value: 'UPI', label: 'UPI', icon: 'cellphone' }, { value: 'BANK', label: 'Bank', icon: 'bank-outline' }, { value: 'CHEQUE', label: 'Cheque', icon: 'checkbook' }];

function PaymentModal({ visible, jobs, onDismiss, onSaved }) {
  const blank = () => ({ job_ref: null, payment_date: todayStr(), amount: '', pay_mode: 'CASH', reference_no: '', remarks: '' });
  const [f, setF] = useState(blank());
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (k) => (x) => setF((p) => ({ ...p, [k]: x }));
  useEffect(() => { if (visible) { setF(blank()); setErr(''); setSaving(false); } }, [visible]); // eslint-disable-line
  const dueJobs = jobs.filter((j) => j.due > 0);
  const job = jobs.find((j) => j.job_ref === f.job_ref);
  const options = dueJobs.map((j) => ({ value: j.job_ref, label: `${j.job_ref} · ${j.vendor_name} (due ${money(j.due)})` }));
  const pick = (ref) => { const j = jobs.find((x) => x.job_ref === ref); setF((p) => ({ ...p, job_ref: ref, amount: j ? String(j.due) : '' })); };
  const save = async () => {
    if (!f.job_ref) return setErr('Select the challan');
    if (!(Number(f.amount) > 0)) return setErr('Enter the amount');
    if (job && Number(f.amount) > job.due + 0.005) return setErr(`Only ${money(job.due)} is due`);
    setSaving(true); setErr('');
    try { const r = await api.post('/job-work/payments', f); setSaving(false); onSaved(`${r.data.data.payment_no} · ${money(r.data.data.amount)} paid for ${r.data.data.job_ref}`); }
    catch (e) { setErr(errMsg(e)); setSaving(false); }
  };
  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="cash-multiple" maxWidth={600}
      title="Job Work Payment" subtitle="Pay the vendor for the good packets received on a challan"
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} label="Save Payment" />}>
      <View>
        <SelectField label="Challan *" value={f.job_ref} options={options} onChange={pick} />
        {!dueJobs.length && <Text style={{ color: COLORS.warn, fontSize: 12.5, fontWeight: '600', marginBottom: 6 }}>Nothing is due. Enter the rate per packet in Receive Goods first.</Text>}
        {!!job && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', backgroundColor: COLORS.surface2, borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, padding: 6, marginBottom: 12 }}>
            <Stat label="Good packets" value={fmt(job.good)} />
            <Stat label="Amount" value={money(job.payable)} />
            <Stat label="Paid" value={money(job.paid)} color={COLORS.ok} />
            <Stat label="Due" value={money(job.due)} color={COLORS.danger} />
          </View>
        )}
        <FormRow>
          <FormField label="Amount (₹) *" numeric value={f.amount} onChangeText={set('amount')} />
          <DateField label="Date *" value={f.payment_date} onChangeText={set('payment_date')} />
        </FormRow>
        <Segmented options={PAY_MODES} value={f.pay_mode} onChange={set('pay_mode')} />
        <FormField label={f.pay_mode === 'CASH' ? 'Receipt / reference no' : 'UTR / cheque / reference no'} value={f.reference_no} onChangeText={set('reference_no')} maxLength={60} />
        <FormField label="Remarks" value={f.remarks} onChangeText={set('remarks')} maxLength={255} />
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}

function PaymentTab({ canAdd, onToast }) {
  const [pay, setPay] = useState({ items: [] });
  const [jobs, setJobs] = useState({ items: [] });
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [search, setSearch] = useState('');
  const [add, setAdd] = useState(false);
  const load = useCallback(async () => {
    setErr('');
    try {
      const [a, b] = await Promise.all([api.get('/job-work/payments'), api.get('/job-work/tracking')]);
      setPay(a.data.data); setJobs(b.data.data);
    } catch (e) { setErr(errMsg(e)); }
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);
  const due = jobs.items.reduce((t, j) => t + j.due, 0);
  const shown = useMemo(() => {
    const n = search.trim().toLowerCase();
    return n ? pay.items.filter((r) => `${r.payment_no} ${r.job_ref} ${r.vendor_name} ${r.reference_no || ''}`.toLowerCase().includes(n)) : pay.items;
  }, [pay, search]);
  const columns = [
    { key: 'payment_no', title: 'Payment / Date', flex: 1, render: (r) => <CellMain title={r.payment_no} sub={day(r.payment_date)} icon="cash-multiple" /> },
    { key: 'job_ref', title: 'Challan', flex: 0.9, render: (r) => r.job_ref },
    { key: 'vendor_name', title: 'Vendor', flex: 1.3, render: (r) => r.vendor_name },
    { key: 'pay_mode', title: 'Mode', flex: 0.7, render: (r) => <CellMain title={r.pay_mode} sub={r.reference_no || ''} /> },
    { key: 'amount', title: 'Amount', flex: 0.9, align: 'right', strong: true, render: (r) => money(r.amount) },
  ];
  return (
    <View style={{ flex: 1 }}>
      <PageToolbar icon="cash-multiple" title="Job Work Payments" desc={`${pay.items.length} payments · ${money(due)} still due to vendors`}
        search={search} onSearch={setSearch} placeholder="Search challan / vendor / payment no"
        addLabel="Add Payment" onAdd={canAdd ? () => setAdd(true) : null} />
      <DataTable columns={columns} data={shown} noun="payment" loading={loading} error={err} onRetry={load}
        emptyIcon="cash-multiple" emptyTitle={search ? 'No match' : 'No payments yet'}
        emptyMessage={search ? 'Try another name.' : 'Press "Add Payment" when you pay a vendor for job work.'}
        card={(r) => ({ icon: 'cash-multiple', title: `${r.payment_no} · ${r.vendor_name}`, subtitle: `${r.job_ref} · ${day(r.payment_date)} · ${r.pay_mode}`, right: money(r.amount) })} />
      <PaymentModal visible={add} jobs={jobs.items} onDismiss={() => setAdd(false)} onSaved={(m) => { setAdd(false); onToast(m); load(); }} />
    </View>
  );
}

/* ---------------- 5. Tracking (one card per challan: sent / received / damaged / pending / amount / paid / due) ---------------- */
const TRACK_STATUS = { WITH_VENDOR: ['warn', 'With vendor'], PARTLY: ['info', 'Partly received'], CLOSED: ['ok', 'Completed'] };

function TrackCard({ j }) {
  const [open, setOpen] = useState(false);
  const back = j.good + j.damaged_packets + j.returned + j.covers_damaged;
  const pct = j.sent ? Math.min(back / j.sent, 1) : 0;
  const [tone, text] = TRACK_STATUS[j.status] || TRACK_STATUS.WITH_VENDOR;
  const row = { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 };
  return (
    <View style={{ backgroundColor: '#fff', borderWidth: 1, borderColor: COLORS.border, borderRadius: 14, padding: 14, marginBottom: 12 }}>
      <Pressable onPress={() => setOpen((x) => !x)} accessibilityRole="button">
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <MCI name="truck-delivery-outline" size={20} color={COLORS.primary} />
          <View style={{ flex: 1, marginLeft: 8 }}>
            <Text style={{ fontWeight: '800', fontSize: 15, color: COLORS.text }}>{`${j.job_ref} · ${j.vendor_name}`}</Text>
            <Text style={{ fontSize: 12.5, color: COLORS.grey }}>{[day(j.issue_date), j.vendor_mobile, j.vehicle_no, j.lines.map((l) => `${l.material_name}${l.gram_label ? ` ${l.gram_label}` : ''}`).join(', ')].filter(Boolean).join(' · ')}</Text>
          </View>
          <Badge tone={tone} text={text} />
          <MCI name={open ? 'chevron-up' : 'chevron-down'} size={20} color={COLORS.grey} style={{ marginLeft: 6 }} />
        </View>
        <View style={{ height: 6, backgroundColor: COLORS.line, borderRadius: 3, marginTop: 10, overflow: 'hidden' }}>
          <View style={{ width: `${pct * 100}%`, height: 6, backgroundColor: COLORS.ok }} />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 4 }}>
          <Stat label="Sent" value={fmt(j.sent)} />
          <Stat label="Received good" value={fmt(j.good)} color={COLORS.ok} />
          <Stat label="Damaged" value={fmt(j.damaged_packets + j.covers_damaged)} color={j.damaged_packets + j.covers_damaged ? COLORS.danger : undefined} />
          <Stat label="Pending" value={fmt(j.pending)} color={j.pending ? COLORS.warn : undefined} />
          <Stat label="Amount" value={money(j.payable)} />
          <Stat label="Paid" value={money(j.paid)} color={COLORS.ok} />
          <Stat label="To pay" value={money(j.due)} color={j.due ? COLORS.danger : undefined} />
        </View>
      </Pressable>
      {open && (
        <View style={{ borderTopWidth: 1, borderTopColor: COLORS.border, marginTop: 8, paddingTop: 8 }}>
          <Label>Items sent</Label>
          {j.lines.map((l) => (
            <View key={l.id} style={row}>
              <Text style={{ flex: 1, color: COLORS.text }}>{`${l.issue_no} · ${l.material_name}${l.gram_label ? ` ${l.gram_label}` : ''}${l.goods_name ? ` → ${l.goods_name}` : ''}`}</Text>
              <Text style={{ color: COLORS.textSoft }}>{`sent ${fmt(l.qty)} · good ${fmt(l.goods_qty)} · pending ${fmt(l.balance)}`}</Text>
            </View>
          ))}
          <Label style={{ marginTop: 10 }}>Received (lot by lot)</Label>
          {!j.receipts.length && <Text style={{ color: COLORS.grey }}>Nothing received yet</Text>}
          {j.receipts.map((t, i) => (
            <View key={t.id} style={row}>
              <Text style={{ flex: 1, color: COLORS.text }}>{`${i + 1}. ${day(t.receipt_date)} · ${t.item}`}</Text>
              <Text style={{ color: COLORS.textSoft }}>{`${fmt(t.goods_qty)} good${t.damaged_packets ? ` · ${fmt(t.damaged_packets)} damaged` : ''}${t.covers_returned ? ` · ${fmt(t.covers_returned)} covers back` : ''} · ${money(t.amount)}`}</Text>
            </View>
          ))}
          <Label style={{ marginTop: 10 }}>Payments</Label>
          {!j.payments.length && <Text style={{ color: COLORS.grey }}>No payment yet</Text>}
          {j.payments.map((p) => (
            <View key={p.id} style={row}>
              <Text style={{ flex: 1, color: COLORS.text }}>{`${p.payment_no} · ${day(p.payment_date)} · ${p.pay_mode}${p.reference_no ? ` (${p.reference_no})` : ''}`}</Text>
              <Text style={{ color: COLORS.ok, fontWeight: '700' }}>{money(p.amount)}</Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

function TrackingTab() {
  const [data, setData] = useState({ items: [] });
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [search, setSearch] = useState('');
  const [only, setOnly] = useState('OPEN');
  const load = useCallback(async () => {
    setErr('');
    try { setData((await api.get('/job-work/tracking')).data.data); } catch (e) { setErr(errMsg(e)); }
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);
  const shown = useMemo(() => {
    const n = search.trim().toLowerCase();
    return data.items.filter((j) => (only === 'ALL' || (only === 'OPEN' ? j.status !== 'CLOSED' : only === 'DUE' ? j.due > 0 : j.status === 'CLOSED'))
      && (!n || `${j.job_ref} ${j.vendor_name} ${j.vehicle_no || ''} ${j.lines.map((l) => `${l.issue_no} ${l.material_name} ${l.gram_label}`).join(' ')}`.toLowerCase().includes(n)));
  }, [data, search, only]);
  const tot = (k) => data.items.reduce((t, j) => t + j[k], 0);
  return (
    <View style={{ flex: 1 }}>
      <PageToolbar icon="chart-timeline-variant" title="Semiya Process Tracking" desc={`${data.items.length} challans · pending ${fmt(tot('pending'))} covers · ${money(tot('due'))} to pay`}
        search={search} onSearch={setSearch} placeholder="Search challan / vendor / vehicle" />
      <ScrollView contentContainerStyle={{ padding: 14 }}>
        <Segmented value={only} onChange={setOnly} options={[
          { value: 'OPEN', label: 'Not completed' }, { value: 'DUE', label: 'Payment due' }, { value: 'CLOSED', label: 'Completed' }, { value: 'ALL', label: 'All' }]} />
        {loading && <Text style={{ color: COLORS.grey }}>Loading…</Text>}
        {!!err && <ErrorBox text={err} />}
        {!loading && !err && !shown.length && <Text style={{ color: COLORS.grey }}>No challan here</Text>}
        {shown.map((j) => <TrackCard key={j.job_ref} j={j} />)}
      </ScrollView>
    </View>
  );
}

/* ---------------- the screen ---------------- */
// only="asafoetida" is the "Asafoetida Process" menu item; without it this is the "Semiya Process" menu item.
export default function JobWorkHubScreen({ only }) {
  const { can } = useAuth();
  const canAdd = can('job_work', 'create');
  const process = only || 'general';
  const navigation = useNavigation();
  useEffect(() => { navigation.setOptions({ title: only === 'asafoetida' ? 'Asafoetida Process' : 'Semiya Process' }); }, [navigation, only]);
  const [tab, setTab] = useState(FIRST_TAB[only || 'general']);
  const [lk, setLk] = useState({ materials: [], vendors: [], packs: [] });
  const [note, setNote] = useState('');

  // dropdown data of the general screens (stock figures change after every entry, so it is read again whenever the tab changes).
  // Semiya / Asafoetida forms load their own dropdown data each time a form opens.
  useEffect(() => {
    if (process !== 'general') return undefined;
    let live = true;
    api.get('/job-work/lookups').then((r) => { if (live) setLk(r.data.data); }).catch(() => {});
    return () => { live = false; };
  }, [process, tab, note]);
  useEffect(() => { if (!note) return undefined; const t = setTimeout(() => setNote(''), 4000); return () => clearTimeout(t); }, [note]);

  const tabs = TABS_OF[process];
  const bar = { backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: COLORS.border };
  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <View style={bar}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 12 }}>
          {tabs.map((t) => {
            const on = t.key === tab;
            return (
              <Pressable key={t.key} onPress={() => setTab(t.key)} accessibilityRole="tab" accessibilityState={{ selected: on }}
                style={({ hovered }) => [{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 3, borderBottomColor: on ? COLORS.primary : 'transparent' },
                  hovered && !on && { backgroundColor: COLORS.greyBg }]}>
                <MCI name={t.icon} size={20} color={on ? COLORS.primary : COLORS.textSoft} />
                <Text style={{ marginLeft: 8, fontSize: 14.5, fontWeight: on ? '800' : '600', color: on ? COLORS.primary : COLORS.textSoft }}>{t.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
      {!!note && (
        <View style={{ backgroundColor: COLORS.okBg, paddingVertical: 8, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center' }}>
          <MCI name="check-circle" size={18} color={COLORS.ok} />
          <Text style={{ marginLeft: 8, color: COLORS.ok, fontWeight: '700', fontSize: 13.5 }}>{note}</Text>
        </View>
      )}
      {process === 'general' && tab === 'seal' && <SealTab lk={lk} canAdd={canAdd} onToast={setNote} />}
      {process === 'general' && tab === 'issue' && <IssueTab lk={lk} canAdd={canAdd} onToast={setNote} />}
      {process === 'general' && tab === 'receipt' && <ReceiptTab lk={lk} canAdd={canAdd} onToast={setNote} />}
      {process === 'general' && tab === 'payment' && <PaymentTab canAdd={canAdd} onToast={setNote} />}
      {process === 'general' && tab === 'track' && <TrackingTab />}
      {process === 'semiya' && tab === 'covers' && <CoverStockTab canAdd={canAdd} onToast={setNote} />}
      {process === 'semiya' && tab === 'send' && <SendCoversTab canAdd={canAdd} onToast={setNote} />}
      {process === 'semiya' && tab === 'receive' && <ReceiveFilledTab canAdd={canAdd} onToast={setNote} />}
      {process === 'semiya' && tab === 'balance' && <VendorBalanceTab />}
      {process === 'semiya' && tab === 'fg' && <SemiyaFgTab />}
      {process === 'asafoetida' && tab === 'label' && <LabelStatusTab canAdd={canAdd} onToast={setNote} />}
      {process === 'asafoetida' && tab === 'fg' && <AsafoetidaFgTab />}
    </View>
  );
}