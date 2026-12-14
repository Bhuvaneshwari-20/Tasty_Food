import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import api, { errMsg } from '../../api';
import ModalShell from '../ModalShell';
import FormField from '../FormField';
import SelectField from '../SelectField';
import { ErrorBox, ModalFooter } from '../FormBits';
import { n0, useSaver } from '../../jobwork';

/* ---------------- Link a purchased material to the pack it becomes ---------------- */
export default function LinkModal({ api: base, name, lookups = 'lookups', visible, onDismiss, onSaved }) {
  const blank = { material_id: null, packing_rate_id: null, packs_per_unit: '1' };
  const [f, setF] = useState(blank);
  const { saving, err, setErr, run } = useSaver();
  const [lk, setLk] = useState({ materials: [], packs: [] });
  const set = (k) => (x) => setF((p) => ({ ...p, [k]: x }));
  useEffect(() => {
    if (!visible) return;
    setF(blank); setErr('');
    api.get(`${base}/${lookups}`).then((r) => setLk(r.data.data)).catch((x) => setErr(errMsg(x)));
  }, [visible]); // eslint-disable-line
  const mat = (lk.materials || []).find((m) => m.id === f.material_id);
  const save = () => {
    if (!f.material_id || !f.packing_rate_id || !(n0(f.packs_per_unit) > 0)) { setErr('Select the material, the pack and the packs per unit'); return; }
    run(async () => { await api.post(`${base}/materials`, f); onSaved('Material linked. Its next GRN goes straight to Finished Goods'); });
  };
  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="link-variant" maxWidth={560}
      title="Link Purchase Material" subtitle={`Done once for each ${name} material`}
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} label="Save Link" />}>
      <View>
        <SelectField label="Material (used in Indent / PO) *" value={f.material_id} options={(lk.materials || []).map((m) => ({ value: m.id, label: `${m.material_name}${m.unit ? ` (${m.unit})` : ''}` }))} onChange={set('material_id')} />
        <SelectField label="Finished Goods pack *" value={f.packing_rate_id} options={(lk.packs || []).map((p) => ({ value: p.id, label: `${p.product_name} ${p.packing_size_label}` }))} onChange={set('packing_rate_id')} />
        <FormField label={`Packs in 1 ${(mat && mat.unit) || 'unit'} *`} numeric value={f.packs_per_unit} onChangeText={set('packs_per_unit')} hint="PCS / NOS = 1. If you buy in BOX, type the pcs in one box (you can change it on each GRN)" />
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}
