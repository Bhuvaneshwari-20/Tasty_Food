import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, StyleSheet, Pressable } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import PageToolbar from '../../components/PageToolbar';
import FilterChips from '../../components/FilterChips';
import Badge from '../../components/Badge';
import { InfoBox } from '../../components/FormBits';
import ModalShell from '../../components/ModalShell';
import FormField from '../../components/FormField';
import FormRow from '../../components/FormRow';
import SelectField from '../../components/SelectField';
import { ErrorBox, ModalFooter } from '../../components/FormBits';
import DataTable, { CellMain } from '../../components/ui/DataTable';
import { COLORS } from '../../theme';
import MaterialLabConfig from '../../components/lab/MaterialLabConfig';

const YESNO = [{ value: 'YES', label: 'Yes' }, { value: 'NO', label: 'No' }];
const str = (x) => (x === null || x === undefined ? '' : String(x));
const blankParam = () => ({ name: '', unit: '', target_value: '', min_value: '', max_value: '' });
const num = (x) => (String(x).trim() === '' ? null : x);

function ConfigModal({ stage, config, options, onDismiss, onSaved }) {
  const { toast } = useUi();
  const open = config !== undefined;           // undefined = closed, null = new, object = edit
  const editing = !!config;
  const [f, setF] = useState({});
  const [params, setParams] = useState([blankParam()]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (v) => setF((p) => ({ ...p, [k]: v }));

  useEffect(() => {
    if (!open) return;
    setErr(''); setBusy(false);
    if (!config) {
      setF({ ref_id: null, required: 'YES', active: 'YES', sample_weight_g: '', temperature_c: '', duration_min: '', notes: '' });
      setParams([blankParam()]);
      return;
    }
    (async () => {
      try {
        const c = (await api.get(`/lab-tests/configs/${config.id}`)).data.data;
        setF({ ref_id: c.ref_id, required: Number(c.is_required) ? 'YES' : 'NO', active: Number(c.is_active) ? 'YES' : 'NO',
          sample_weight_g: str(c.sample_weight_g), temperature_c: str(c.temperature_c), duration_min: str(c.duration_min), notes: str(c.notes) });
        const live = c.parameters.filter((p) => Number(p.is_active));
        setParams(live.length ? live.map((p) => ({ name: p.name, unit: str(p.unit), target_value: str(p.target_value), min_value: str(p.min_value), max_value: str(p.max_value) })) : [blankParam()]);
      } catch (e) { setErr(errMsg(e)); }
    })();
  }, [open, config]);

  if (!open) return null;
  const raw = stage === 'RAW_MATERIAL';
  const setParam = (i, k) => (v) => setParams((p) => p.map((x, n) => (n === i ? { ...x, [k]: v } : x)));

  const save = async () => {
    if (!editing && !f.ref_id) { setErr(raw ? 'Select the material' : 'Select the product'); return; }
    const body = {
      stage, ref_id: f.ref_id, is_required: f.required === 'YES', is_active: f.active === 'YES',
      sample_weight_g: num(f.sample_weight_g), temperature_c: num(f.temperature_c), duration_min: num(f.duration_min), notes: f.notes || undefined,
      parameters: params.filter((p) => p.name.trim()).map((p) => ({ name: p.name.trim(), unit: p.unit.trim() || undefined,
        target_value: num(p.target_value), min_value: num(p.min_value), max_value: num(p.max_value) })),
    };
    setBusy(true); setErr('');
    try {
      if (editing) await api.put(`/lab-tests/configs/${config.id}`, body);
      else await api.post('/lab-tests/configs', body);
      toast('Lab configuration saved');
      onSaved();
    } catch (e) { setErr(errMsg(e)); }
    setBusy(false);
  };

  return (
    <ModalShell visible onDismiss={onDismiss} busy={busy} icon="flask-outline" maxWidth={680}
      title={editing ? 'Edit lab configuration' : 'New lab configuration'}
      subtitle={editing ? `${config.ref_name}` : (raw ? 'Raw material tested before GRN' : 'Finished product tested after Blending')}
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={busy} label="Save" />}>
      <View>
        {editing
          ? <FormField label={raw ? 'Material' : 'Product'} value={config.ref_name} editable={false} />
          : <SelectField label={raw ? 'Material *' : 'Product *'} value={f.ref_id || null} options={options} onChange={set('ref_id')} />}
        <FormRow>
          {raw && <SelectField label="Test required before GRN" value={f.required} options={YESNO} onChange={set('required')} />}
          <SelectField label="Active" value={f.active} options={YESNO} onChange={set('active')} />
        </FormRow>
        <FormRow>
          <FormField label="Sample weight (g)" numeric value={f.sample_weight_g || ''} onChangeText={set('sample_weight_g')} />
          <FormField label="Temperature (°C)" numeric value={f.temperature_c || ''} onChangeText={set('temperature_c')} />
          <FormField label="Test duration (min)" numeric value={f.duration_min || ''} onChangeText={set('duration_min')} />
        </FormRow>
        <FormField label="Notes" multiline value={f.notes || ''} onChangeText={set('notes')} maxLength={255} />
        {editing && raw && <MaterialLabConfig refId={config.ref_id} />}
        {!raw && <InfoBox text="Which tests a batch needs (sensory, moisture, sieve, bulk density ...) is chosen per recipe in Recipe Management > Lab tests. Here you only keep the limits (e.g. Moisture max)." />}
        <Text style={s.sec}>TEST PARAMETERS (TARGET AND LIMITS)</Text>
        {params.map((p, i) => (
          <View key={i} style={s.pBox}>
            <FormRow>
              <FormField label="Parameter name" value={p.name} onChangeText={setParam(i, 'name')} maxLength={100} />
              <FormField label="Unit" value={p.unit} onChangeText={setParam(i, 'unit')} maxLength={20} />
            </FormRow>
            <FormRow>
              <FormField label="Target" numeric value={p.target_value} onChangeText={setParam(i, 'target_value')} />
              <FormField label="Min" numeric value={p.min_value} onChangeText={setParam(i, 'min_value')} />
              <FormField label="Max" numeric value={p.max_value} onChangeText={setParam(i, 'max_value')} />
            </FormRow>
            {params.length > 1 && (
              <Pressable onPress={() => setParams((x) => x.filter((_, n) => n !== i))} style={s.rm}>
                <MCI name="trash-can-outline" size={15} color={COLORS.danger} /><Text style={s.rmT}>Remove</Text>
              </Pressable>
            )}
          </View>
        ))}
        <Pressable onPress={() => setParams((x) => [...x, blankParam()])} style={s.add}>
          <MCI name="plus" size={16} color={COLORS.primary} /><Text style={s.addT}>Add parameter</Text>
        </Pressable>
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}

export default function LabConfigScreen() {
  const { can } = useAuth();
  const canAdd = can('lab_config', 'create');
  const canEdit = can('lab_config', 'edit');
  const [stage, setStage] = useState('RAW_MATERIAL');
  const [search, setSearch] = useState('');
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [look, setLook] = useState({ materials: [], products: [] });
  const [modal, setModal] = useState(undefined);   // undefined closed | null new | row edit

  const load = useCallback(async () => {
    try {
      const [c, l] = await Promise.all([api.get('/lab-tests/configs', { params: { stage } }), api.get('/lab-tests/lookups')]);
      setItems(c.data.data.items); setLook(l.data.data); setError('');
    } catch (e) { setError(errMsg(e)); }
  }, [stage]);
  useEffect(() => { setItems(null); load(); }, [load]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const options = useMemo(() => {
    const used = new Set((items || []).map((i) => i.ref_id));
    const src = stage === 'RAW_MATERIAL' ? look.materials.map((m) => ({ value: m.id, label: `${m.material_name} (${m.material_code})` }))
      : look.products.map((p) => ({ value: p.id, label: p.product_name }));
    return src.filter((o) => !used.has(o.value));
  }, [items, look, stage]);

  const shown = (items || []).filter((i) => !search.trim() || String(i.ref_name).toLowerCase().includes(search.trim().toLowerCase()));
  const raw = stage === 'RAW_MATERIAL';
  const flags = (i) => (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
      {raw && <Badge tone={Number(i.is_required) ? 'ok' : 'grey'} text={Number(i.is_required) ? 'Test required' : 'Not required'} />}
      {!Number(i.is_active) && <Badge tone="warn" text="Inactive" />}
    </View>
  );
  const columns = [
    { key: 'ref_name', title: raw ? 'Material' : 'Product', flex: 2, render: (i) => <CellMain title={i.ref_name} sub={i.material_code || ''} icon="flask-outline" color="#C2410C" /> },
    { key: 'sample_weight_g', title: 'Sample (g)', flex: 0.8, align: 'right', mono: true, render: (i) => str(i.sample_weight_g) || '-' },
    { key: 'temperature_c', title: 'Temp (°C)', flex: 0.8, align: 'right', mono: true, render: (i) => str(i.temperature_c) || '-' },
    { key: 'duration_min', title: 'Duration (min)', flex: 0.9, align: 'right', mono: true, render: (i) => str(i.duration_min) || '-' },
    { key: 'parameter_count', title: 'Parameters', flex: 0.8, align: 'right', mono: true },
    { key: 'flags', title: 'Status', flex: 1.4, sort: false, render: flags },
  ];

  return (
    <View style={s.wrap}>
      <PageToolbar icon="flask-outline" title="Lab Test Configuration"
        desc={raw ? 'Only the materials added here need a lab test before GRN' : 'Standards for finished products tested after Blending'}
        search={search} onSearch={setSearch} placeholder={raw ? 'Search material' : 'Search product'}
        addLabel="Add Configuration" onAdd={canAdd ? () => setModal(null) : null}>
        <FilterChips options={[{ value: 'RAW_MATERIAL', label: 'Raw materials' }, { value: 'FINISHED_PRODUCT', label: 'Finished products' }]} value={stage} onChange={setStage} style={{ marginTop: 12 }} />
      </PageToolbar>
      <DataTable columns={columns} data={shown} noun="configuration" keyExtractor={(i) => String(i.id)}
        loading={items === null && !error} error={items === null ? error : ''} onRetry={load}
        refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }}
        onRowPress={canEdit ? (i) => setModal(i) : undefined}
        emptyIcon="flask-outline" emptyTitle="No configuration yet"
        emptyMessage={raw ? 'Add Turmeric, Chilli Powder and Pepper here. Other materials go straight PO to GRN.' : 'Add a configuration for each product. Without one, the tester enters parameters by hand.'}
        card={(i) => ({ icon: 'flask-outline', color: '#C2410C', title: i.ref_name, subtitle: `Sample ${str(i.sample_weight_g) || '-'} g · ${str(i.temperature_c) || '-'} °C`,
          right: `${i.parameter_count} param`, meta: [flags(i)] })} />
      <ConfigModal stage={stage} config={modal} options={options} onDismiss={() => setModal(undefined)} onSaved={() => { setModal(undefined); load(); }} />
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: COLORS.bg },
  sec: { fontSize: 11.5, fontWeight: '700', letterSpacing: 0.8, color: COLORS.grey, marginTop: 12, marginBottom: 8 },
  pBox: { backgroundColor: COLORS.surface2, borderRadius: 12, borderWidth: 1, borderColor: COLORS.border, padding: 10, marginBottom: 10 },
  rm: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-end' },
  rmT: { marginLeft: 4, color: COLORS.danger, fontWeight: '700', fontSize: 12.5 },
  add: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', paddingVertical: 8 },
  addT: { marginLeft: 5, color: COLORS.primary, fontWeight: '700', fontSize: 13.5 },
});