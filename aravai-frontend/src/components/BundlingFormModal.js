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
import FilterChips from './FilterChips';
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
const EMPTY = { lot: null, bundle_date: todayStr(), total: '', pick: 0, sack: '', remarks: '' };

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

  const std = lot && lot.pcs_per_bundle ? lot.pcs_per_bundle : 0;   // full bag, from "Bundle sizes"
  const packG = lot ? lot.weight_grams : 0;
  const bagKg = lot && lot.bag_kg ? Number(lot.bag_kg) : 0;
  const totalPcs = Math.floor(num(f.total));
  // equal bags that hold exactly the packets asked for, biggest bag first (none bigger than a full bag)
  const plans = [];
   if (std && lot && totalPcs > 0 && totalPcs <= lot.available_pcs && totalPcs % std === 0 && totalPcs / std <= MAX_BAGS) {
    plans.push({ count: totalPcs / std, per: std });   // full bags only
  }

  let bagError = '';
  if (lot && std && totalPcs > 0 && totalPcs <= lot.available_pcs) {
    const lower = Math.floor(totalPcs / std) * std;
    const upper = lower + std;
    if (lot.available_pcs < std) bagError = `A full bag needs ${fmt(std)} packets. Only ${fmt(lot.available_pcs)} left`;
    else if (totalPcs < std) bagError = `A full bag needs ${fmt(std)} packets`;
    else if (totalPcs % std) bagError = `Only full bags of ${fmt(std)}. Enter ${fmt(lower)}${upper <= lot.available_pcs ? ` or ${fmt(upper)}` : ''}`;
    else if (totalPcs / std > MAX_BAGS) bagError = `At most ${MAX_BAGS} bags in one entry`;
  }
  const plan = plans[f.pick] || plans[0];
  const count = plan ? plan.count : 0;
  const per = plan ? plan.per : 0;
  const packetsKg = r3((per * packG) / 1000);
  const netKg = !plan || !bagKg ? 0 : per === std ? bagKg : packetsKg;   // a smaller bag weighs its packets
  const sackG = Math.floor(num(f.sack));   // one empty bag, in grams
const expectedKg = netKg ? r3(netKg + sackG / 1000) : 0;   // what the scale should show: packets + empty bag

const quick = std && lot ? [...new Set([std, std * 2, std * 4, Math.floor(lot.available_pcs / std) * std])]
  .filter((x) => x > 0 && x <= lot.available_pcs && x <= std * MAX_BAGS) : [];  const setTotal = (v) => { setF((p) => ({ ...p, total: v, pick: 0 })); setBags([]); setCamFor(null); setErrors((p) => ({ ...p, total: undefined })); };
  const bagList = Array.from({ length: Math.min(Math.max(count || 0, 0), MAX_BAGS) }, (_, i) => bags[i] || NO_BAG);
  const setBag = (i, patch) => setBags((p) => { const n = [...p]; n[i] = { ...(n[i] || NO_BAG), ...patch }; return n; });
  const left = lot && plan ? lot.available_pcs - totalPcs : null;

  // photo vs typed weight, per bag
  const checks = bagList.map((b, i) => ({ no: i + 1, ...photoStatus(b, num(b.weight)) }));
  const mismatches = checks.filter((c) => c.status === 'mismatch');
  const reading = checks.some((c) => c.status === 'busy');

  const validate = () => {
    const e = {};
    if (!lot) e.lot = 'Select the packed batch and pack size';
    else if (!std) e.lot = `Pieces per bundle is not set for ${lot.sku_code}. Set it in "Bundle sizes"`;
    else if (!bagKg) e.lot = `Bag in kg is not set for ${lot.sku_code}. Set it in "Bundle sizes"`;
    if (!DATE_RE.test(f.bundle_date)) e.bundle_date = 'Use YYYY-MM-DD';
    if (!(totalPcs > 0)) e.total = 'Enter how many packets to bundle';
    else if (lot && totalPcs > lot.available_pcs) e.total = `Only ${fmt(lot.available_pcs)} packets are left`;
    else if (bagError) e.total = bagError;
        if (sackG > 5000) e.sack = 'Enter grams, up to 5000';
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
        bundle_count: count, pcs_per_bundle: per, sack_weight_g: sackG, remarks: f.remarks.trim(),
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
      title="Bundling Entry" subtitle="Choose how many packets, then pick how to bag them"
      footer={<ModalFooter onCancel={onDismiss} onSave={ask} saving={saving} disabled={loading || noLots} label="Submit Bundling" />}>
      {loading ? <View style={{ padding: 60 }}><ActivityIndicator color={COLORS.primary} /></View> : (
        <View>
          {noLots && (
            <View style={{ backgroundColor: COLORS.warnBg, borderRadius: 10, padding: 12, marginBottom: 12 }}>
              <Text style={{ color: COLORS.warn, fontWeight: '700', fontSize: 12.5 }}>No packed packets are waiting to be bundled. Add a packing entry first.</Text>
            </View>
          )}

          <Label>PACKED LOT</Label>
          <SelectField label="Batch & pack size *" value={f.lot} options={lotOptions} onChange={(v) => {
            const x = lots.find((l) => key(l) === v);
            set('lot')(v); setTotal('');
            set('sack')(x && x.last_sack_kg ? String(Math.round(x.last_sack_kg * 1000)) : '');   // same as last time
          }} error={errors.lot} />
          <DateField label="Bundle date *" value={f.bundle_date} onChangeText={set('bundle_date')} error={errors.bundle_date} />

          <Label style={{ marginTop: 6 }}>HOW MANY PACKETS?</Label>
          <FormField label="Packets to bundle *" digits value={f.total} onChangeText={setTotal} error={errors.total || bagError}       
               hint={lot ? `${fmt(lot.available_pcs)} left · full bag = ${std ? fmt(std) : 'not set'}` : 'Select a batch & pack size first'} />
          {!!quick.length && (
            <FilterChips value={totalPcs} onChange={(v) => setTotal(String(v))} style={{ marginBottom: 12 }}
              options={quick.map((x) => ({ value: x, label: x === lot.available_pcs ? `All ${fmt(x)}` : fmt(x) }))} />
          )}

          {!!plans.length && <Label style={{ marginTop: 2 }}>{`BAG SIZE FOR ${fmt(totalPcs)} PACKETS`}</Label>}
          {!!plans.length && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4, marginBottom: 8 }}>
              {plans.map((p, i) => {
                const on = p === plan;
                return (
                  <View key={p.per} style={{ width: '50%', padding: 4 }}>
                    <Pressable onPress={() => { set('pick')(i); setBags([]); setCamFor(null); }} accessibilityRole="radio" accessibilityState={{ checked: on }}
                      style={{ padding: 12, borderRadius: 12, borderWidth: 2, borderColor: on ? COLORS.primary : COLORS.border, backgroundColor: on ? COLORS.primarySoft : '#fff' }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <Text style={{ flex: 1, fontSize: 18, fontWeight: '800', color: COLORS.text }}>{`${p.count} × ${fmt(p.per)}`}</Text>
                        <MCI name={on ? 'check-circle' : 'circle-outline'} size={20} color={on ? COLORS.primary : COLORS.greyLight} />
                      </View>
                      <Text style={{ fontSize: 12.5, fontWeight: '600', color: COLORS.grey }}>
                        {`${p.count} bag${p.count === 1 ? '' : 's'} · ${p.per === std && bagKg ? bagKg : r3((p.per * packG) / 1000)} kg each`}
                      </Text>
                      {/* how full each bag is, compared with the full bag */}
                      <View style={{ height: 6, borderRadius: 3, backgroundColor: COLORS.greyBg, marginTop: 8, overflow: 'hidden' }}>
                        <View style={{ height: 6, width: `${Math.round((p.per / std) * 100)}%`, backgroundColor: p.per === std ? COLORS.ok : COLORS.warn }} />
                      </View>
                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: p.per === std ? COLORS.ok : COLORS.warn, marginTop: 4 }}>
                        {p.per === std ? 'Full bag' : `${fmt(p.per)} of ${fmt(std)} in a bag`}
                      </Text>
                    </Pressable>
                  </View>
                );
              })}
            </View>
          )}
          {!!plan && (
            <FormField label="Empty bag weight (g)" digits maxLength={4} value={f.sack} onChangeText={set('sack')} error={errors.sack}
hint={expectedKg ? `Scale should show: ${fmt(expectedKg)} kg` : 'Optional. Weight of one empty bag, e.g. 50'}/>
          )}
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
            message={`Batch ${lot?.batch_no || ''}: ${fmt(count)} bags. Weights: ${bagList.map((b) => b.weight || '-').join(', ')} kg (should be about ${fmt(expectedKg)} kg each).${mismatches.length ? ` WARNING: the photo of bag ${mismatches.map((m) => m.no).join(', ')} does not match the typed weight.` : ''}`}            onConfirm={save} onCancel={() => setConfirm(false)} />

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