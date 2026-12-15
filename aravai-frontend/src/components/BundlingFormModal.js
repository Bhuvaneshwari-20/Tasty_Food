import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Text, Button, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../api';
import ModalShell from './ModalShell';
import ConfirmDialog from './ConfirmDialog';
import FormField from './FormField';
import DateField from './DateField';
import FormRow from './FormRow';
import SelectField from './SelectField';
import BagWeightCard from './BagWeightCard';
import { photoStatus } from '../ocrScale';
import { COLORS, fmt } from '../theme';
import { todayStr, DATE_RE, num, r3 } from '../productionUtils';
import { ModalFooter } from './FormBits';
const MAX_BAGS = 20;
// true  = a bag whose photo clearly reads a different weight cannot be submitted
// false = it only shows a warning (also listed in the "Submit bundling?" box). The free reader can misread scale digits.
const BLOCK_ON_MISMATCH = false;
// true  = every bag needs a typed weight AND a photo
// false = weight and photo are optional (bags can be left empty)
const REQUIRE_BAG_ENTRY = false;
const NO_BAG = { weight: '', photo: '', ocr: null, reads: null, shown: '' };
const EMPTY = { lot: null, bundle_date: todayStr(), bundle_count: '1', remarks: '' };

const Label = ({ children, style }) => <Text style={[{ fontSize: 11, fontWeight: '900', letterSpacing: 1.4, color: COLORS.grey, marginBottom: 8 }, style]}>{children}</Text>;

// Bundling entry: packets of one pack size from one batch go into bags.
// Packets per bundle and Bag in kg are fetched from "Bundle sizes". Weights are for ONE bag.
export default function BundlingFormModal({ visible, onDismiss, onSaved }) {
  const [lk, setLk] = useState(null);
  const [loading, setLoading] = useState(false);
  const [f, setF] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [bags, setBags] = useState([]);
  const [camFor, setCamFor] = useState(null);
  const set = (k) => (v) => { setF((p) => ({ ...p, [k]: v })); setErrors((p) => (p[k] ? { ...p, [k]: undefined } : p)); };

  useEffect(() => {
    if (!visible) return;
    setBags([]); setCamFor(null);
    setF({ ...EMPTY, bundle_date: todayStr() }); setErrors({}); setErr(''); setSaving(false); setLoading(true);
    api.get('/bundling/lookups')
      .then((r) => setLk(r.data.data))
      .catch((e) => setErr(errMsg(e)))
      .finally(() => setLoading(false));
  }, [visible]);

  const lots = lk?.lots || [];
  const key = (l) => `${l.batch_id}:${l.packing_rate_id}`;
  const lot = lots.find((l) => key(l) === f.lot);
  const lotOptions = lots.map((l) => ({
    value: key(l),
    label: `${l.batch_no} · ${l.product_name} · ${l.packing_size_label} — ${fmt(l.available_pcs)} pcs left`,
  }));

  const per = lot && lot.pcs_per_bundle ? lot.pcs_per_bundle : 0;
  const packG = lot ? lot.weight_grams : 0;
  const bagKg = lot && lot.bag_kg ? Number(lot.bag_kg) : 0;   // set in "Bundle sizes"
  const count = Math.floor(num(f.bundle_count));
  const totalPcs = count * per;
  const packetsKg = r3((per * packG) / 1000);                              // packets in one bag
  const expectedKg = bagKg > 0 && per > 0 ? r3(bagKg + packetsKg) : 0;     // bundled bag weight = bag + packets
  const bagList = Array.from({ length: Math.min(Math.max(count || 0, 0), MAX_BAGS) }, (_, i) => bags[i] || NO_BAG);
  const setBag = (i, patch) => setBags((p) => { const n = [...p]; n[i] = { ...(n[i] || NO_BAG), ...patch }; return n; });
  const left = lot ? lot.available_pcs - totalPcs : null;

  // photo vs typed weight, per bag
  const checks = bagList.map((b, i) => ({ no: i + 1, ...photoStatus(b, num(b.weight)) }));
  const mismatches = checks.filter((c) => c.status === 'mismatch');
  const reading = checks.some((c) => c.status === 'busy');

  const validate = () => {
    const e = {};
    if (!lot) e.lot = 'Select the packed batch and pack size';
    else if (!per) e.lot = `Pieces per bundle is not set for ${lot.sku_code}. Set it in "Bundle sizes"`;
    else if (!bagKg) e.lot = `Bag weight is not set for ${lot.sku_code}. Set it in "Bundle sizes"`;
    if (!DATE_RE.test(f.bundle_date)) e.bundle_date = 'Use YYYY-MM-DD';
    if (!(count > 0)) e.bundle_count = 'Enter the number of bundles';
    else if (lot && per && totalPcs > lot.available_pcs) e.bundle_count = `Only ${lot.max_bundles} full bundle${lot.max_bundles === 1 ? '' : 's'} possible (${fmt(lot.available_pcs)} pcs left)`;
    if (count > MAX_BAGS) e.bundle_count = `Maximum ${MAX_BAGS} bags in one entry`;
    if (REQUIRE_BAG_ENTRY && bagList.some((b) => !(num(b.weight) > 0) || !b.photo)) e.bags = 'Enter the weight and take a photo for every bag';
    else if (reading) e.bags = 'Wait a moment: the photos are still being read';
    else if (BLOCK_ON_MISMATCH && mismatches.length) e.bags = `Photo does not match the typed weight for bag ${mismatches.map((m) => m.no).join(', ')}. Correct the weight or retake the photo`;
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const ask = () => { if (validate()) setConfirm(true); };

  const save = async () => {
    setConfirm(false);
    setSaving(true); setErr('');
    try {
      await api.post('/bundling', {
        batch_id: lot.batch_id, packing_rate_id: lot.packing_rate_id, bundle_date: f.bundle_date,
        bundle_count: f.bundle_count, remarks: f.remarks.trim(),
        bags: bagList.map((b, i) => ({
          weight_kg: b.weight || null, photo: b.photo || null,
          photo_match: checks[i].status === 'match' ? 1 : checks[i].status === 'mismatch' ? 0 : null,   // null = could not be checked
          photo_read: checks[i].shown || '',
        })),
      });
      setSaving(false);
      onSaved && onSaved();
    } catch (x) { setErr(errMsg(x)); setSaving(false); }
  };

  const noLots = lk && !lots.length;

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="package-variant" maxWidth={680}
      title="Bundling Entry" subtitle="Each pack size goes into bags of a fixed packet count"
      footer={<ModalFooter onCancel={onDismiss} onSave={ask} saving={saving} disabled={loading || noLots} label="Submit Bundling" />}>
      {loading ? <View style={{ padding: 60 }}><ActivityIndicator color={COLORS.primary} /></View> : (
        <View>
          {noLots && (
            <View style={{ backgroundColor: COLORS.warnBg, borderRadius: 10, padding: 12, marginBottom: 12 }}>
              <Text style={{ color: COLORS.warn, fontWeight: '700', fontSize: 12.5 }}>No packed packets are waiting to be bundled. Add a packing entry first.</Text>
            </View>
          )}

          <Label>PACKED LOT</Label>
          <SelectField label="Batch & pack size *" value={f.lot} options={lotOptions} onChange={(v) => { set('lot')(v); setBags([]); setCamFor(null); }} error={errors.lot} />
          <FormRow>
            <DateField label="Bundle date *" value={f.bundle_date} onChangeText={set('bundle_date')} error={errors.bundle_date} />
            <FormField label="Packets per bundle (fixed)" numeric value={per ? String(per) : ''} disabled
              hint={lot ? (per ? `${fmt(per)} packets of ${fmt(packG)} g` : 'Not set for this pack size') : 'Select a batch & pack size'} />
          </FormRow>

          <Label style={{ marginTop: 6 }}>BUNDLES</Label>
          <FormRow>
            <FormField label="Number of bundles *" digits value={f.bundle_count} onChangeText={set('bundle_count')} error={errors.bundle_count}
              hint={lot && per ? `Up to ${fmt(lot.max_bundles)} full bundle${lot.max_bundles === 1 ? '' : 's'} can be made` : undefined} />
            <FormField label="Total packets" numeric value={totalPcs > 0 ? String(totalPcs) : ''} disabled
              hint={totalPcs > 0 ? `${fmt(count)} × ${fmt(per)} packets` : 'Bundles × packets per bundle (auto)'} />
          </FormRow>
          <Label style={{ marginTop: 6 }}>WEIGHT OF ONE BUNDLED BAG</Label>
          <FormRow>
            <FormField label="Bag weight (fixed)" numeric value={bagKg ? String(bagKg) : ''} disabled
              hint={lot ? (bagKg ? 'From Bundle sizes' : 'Not set for this pack size') : 'Select a batch & pack size'} />
            <FormField label="Packets weight" numeric value={packetsKg > 0 ? String(packetsKg) : ''} disabled
              hint={per ? `${fmt(per)} packets × ${fmt(packG)} g` : 'Select a batch & pack size'} />
          </FormRow>
          <FormRow>
            <FormField label="Expected bundled weight (kg)" numeric value={expectedKg > 0 ? String(expectedKg) : ''} disabled
              hint="Bag weight + packets weight (auto)" />
            <View style={{ flex: 1 }} />
          </FormRow>
          {bagList.map((b, i) => (
            <BagWeightCard key={i} no={i + 1} bag={b} open={camFor === i}
              onOpen={() => setCamFor(i)} onClose={() => setCamFor(null)} onChange={(patch) => setBag(i, patch)} />
          ))}
          {!!errors.bags && <Text style={{ color: COLORS.danger, marginBottom: 8 }}>{errors.bags}</Text>}

          <View style={{ backgroundColor: COLORS.accentSoft, borderRadius: 12, padding: 12, marginBottom: 12, borderWidth: 1, borderColor: COLORS.line }}>
            <Text style={{ fontWeight: '700' }}>Bundles: {fmt(count || 0)}   |   Packets: {fmt(totalPcs)}</Text>
            {bagList.map((b, i) => num(b.weight) > 0 && expectedKg > 0 && (
              <Text key={i}>Bag {i + 1}: difference {fmt(r3(num(b.weight) - expectedKg))} kg</Text>
            ))}
            {left !== null && (
              <Text style={{ color: left < 0 ? COLORS.danger : COLORS.grey, marginTop: 3, fontSize: 12.5, fontWeight: '600' }}>
                Packets left to bundle after this entry: {fmt(left)}
              </Text>
            )}
          </View>

          <FormField label="Remarks" value={f.remarks} onChangeText={set('remarks')} maxLength={255} />

          <ConfirmDialog visible={confirm} busy={saving} title="Submit bundling?" confirmText="Yes, submit"
            message={`Batch ${lot?.batch_no || ''}: ${fmt(count)} bags. Weights: ${bagList.map((b) => b.weight || '-').join(', ')} kg (expected ${fmt(expectedKg)} kg each).${mismatches.length ? ` WARNING: the photo of bag ${mismatches.map((m) => m.no).join(', ')} does not match the typed weight.` : ''}`}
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