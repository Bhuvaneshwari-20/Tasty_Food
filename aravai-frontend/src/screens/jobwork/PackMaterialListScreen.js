import React, { useCallback, useEffect, useState } from 'react';
import { View, ScrollView } from 'react-native';
import { Text, Button, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import PageToolbar from '../../components/PageToolbar';
import ModalShell from '../../components/ModalShell';
import FormField from '../../components/FormField';
import FormRow from '../../components/FormRow';
import SelectField from '../../components/SelectField';
import DateField from '../../components/DateField';
import { ErrorBox, ModalFooter } from '../../components/FormBits';
import { todayStr } from '../../productionUtils';
import { COLORS, fmt } from '../../theme';

const TYPES = [{ value: 'COVER', label: 'Printed cover (packing material)' }, { value: 'BOUGHT_OUT', label: 'Bought-out finished box' }];
const TYPE_LABEL = { COVER: 'Cover', BOUGHT_OUT: 'Bought-out' };

function AddItemModal({ visible, onDismiss, onSaved }) {
  const [f, setF] = useState({ item_name: '', item_code: '', item_type: 'COVER', unit: 'PCS', low_stock: '' });
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (k) => (x) => setF((p) => ({ ...p, [k]: x }));
  useEffect(() => { if (visible) { setF({ item_name: '', item_code: '', item_type: 'COVER', unit: 'PCS', low_stock: '' }); setErr(''); setSaving(false); } }, [visible]);
  const save = async () => {
    setSaving(true); setErr('');
    try { await api.post('/packing-items', f); setSaving(false); onSaved(); }
    catch (e) { setErr(errMsg(e)); setSaving(false); }
  };
  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="package-variant-closed" maxWidth={560}
      title="Add Packing Item" subtitle="Printed covers or bought-out boxes (e.g. asafoetida)"
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} label="Save Item" />}>
      <View>
        <FormField label="Item name *" value={f.item_name} onChangeText={set('item_name')} maxLength={120} />
        <FormRow>
          <FormField label="Item code *" value={f.item_code} onChangeText={set('item_code')} maxLength={30} hint="e.g. COV-VERM-200" />
          <SelectField label="Type *" value={f.item_type} options={TYPES} onChange={set('item_type')} />
        </FormRow>
        <FormRow>
          <FormField label="Unit" value={f.unit} onChangeText={set('unit')} maxLength={10} hint="PCS, BOX ..." />
          <FormField label="Low stock level" digits value={f.low_stock} onChangeText={set('low_stock')} hint="Empty = no alert" />
        </FormRow>
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}

function ReceiveModal({ item, onDismiss, onSaved }) {
  const blank = { qty: '', txn_date: todayStr(), party: '', ref_no: '', remarks: '' };
  const [f, setF] = useState(blank);
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (k) => (x) => setF((p) => ({ ...p, [k]: x }));
  useEffect(() => { if (item) { setF({ ...blank, txn_date: todayStr() }); setErr(''); setSaving(false); } }, [item]); // eslint-disable-line
  if (!item) return null;
  const save = async () => {
    setSaving(true); setErr('');
    try { await api.post('/packing-items/receive', { ...f, item_id: item.id }); setSaving(false); onSaved(); }
    catch (e) { setErr(errMsg(e)); setSaving(false); }
  };
  return (
    <ModalShell visible={!!item} onDismiss={onDismiss} busy={saving} icon="truck-delivery-outline" maxWidth={560}
      title="Receive Stock" subtitle={`${item.item_name} · ${item.item_code}`}
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} label="Save Receipt" />}>
      <View>
        <FormField label="Vendor / supplier" value={f.party} onChangeText={set('party')} maxLength={120} />
        <FormField label="Invoice / challan no" value={f.ref_no} onChangeText={set('ref_no')} maxLength={60} />
        <FormRow>
          <FormField label={`Quantity received (${item.unit}) *`} digits value={f.qty} onChangeText={set('qty')} />
          <DateField label="Date *" value={f.txn_date} onChangeText={set('txn_date')} />
        </FormRow>
        <FormField label="Remarks" value={f.remarks} onChangeText={set('remarks')} maxLength={255} />
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}

export default function PackMaterialListScreen() {
  const { can } = useAuth();
  const canAdd = can('pack_material', 'create');
  const [items, setItems] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [add, setAdd] = useState(false);
  const [recv, setRecv] = useState(null);

  const load = useCallback(async (q = '') => {
    setLoading(true); setErr('');
    try { const r = await api.get('/packing-items', { params: { search: q || undefined } }); setItems(r.data.data.items || []); }
    catch (e) { setErr(errMsg(e)); }
    setLoading(false);
  }, []);
  useEffect(() => { const t = setTimeout(() => load(search), 350); return () => clearTimeout(t); }, [search, load]);

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <PageToolbar icon="package-variant-closed" title="Packing Materials" desc="Printed covers and bought-out boxes with their stock"
        count={items.length} noun="item" search={search} onSearch={setSearch} placeholder="Search name / code">
        {canAdd && <Button mode="contained" icon="plus" onPress={() => setAdd(true)} buttonColor={COLORS.primary}
          style={{ borderRadius: 10, marginTop: 12, alignSelf: 'flex-start' }}>Add Item</Button>}
      </PageToolbar>
      <ScrollView contentContainerStyle={{ padding: 16 }}>
        {!!err && <Text style={{ color: COLORS.danger, fontWeight: '600', marginBottom: 8 }}>{err}</Text>}
        {loading && <ActivityIndicator color={COLORS.primary} style={{ margin: 16 }} />}
        {!loading && !items.length && !err && <Text style={{ color: COLORS.grey, fontWeight: '600', padding: 24, textAlign: 'center' }}>No packing items yet. Add your first cover.</Text>}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {items.map((it) => {
            const low = it.low_stock > 0 && it.store_qty <= it.low_stock;
            return (
              <View key={it.id} style={{ width: 340, maxWidth: '100%', backgroundColor: COLORS.surface, borderRadius: 16, borderWidth: 1, borderColor: COLORS.border,
                borderTopWidth: 3, borderTopColor: low ? COLORS.danger : COLORS.ok, padding: 14, marginRight: 14, marginBottom: 14 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <View style={{ width: 38, height: 38, borderRadius: 10, backgroundColor: COLORS.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
                    <MCI name={it.item_type === 'COVER' ? 'package-variant-closed' : 'archive-outline'} size={20} color={COLORS.primary} />
                  </View>
                  <View style={{ flex: 1, marginLeft: 10 }}>
                    <Text style={{ fontSize: 16, fontWeight: '900', color: COLORS.text }} numberOfLines={1}>{it.item_name}</Text>
                    <Text style={{ fontSize: 12, color: COLORS.grey, fontWeight: '600' }}>{it.item_code} · {TYPE_LABEL[it.item_type]}</Text>
                  </View>
                  {low && <View style={{ backgroundColor: COLORS.dangerBg, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 }}>
                    <Text style={{ color: COLORS.danger, fontSize: 12, fontWeight: '800' }}>Low stock</Text></View>}
                </View>
                <View style={{ flexDirection: 'row', marginTop: 12 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 11, fontWeight: '800', color: COLORS.grey }}>IN STORE</Text>
                    <Text style={{ fontSize: 20, fontWeight: '900', color: low ? COLORS.danger : COLORS.text }}>{fmt(it.store_qty)} <Text style={{ fontSize: 12 }}>{it.unit}</Text></Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 11, fontWeight: '800', color: COLORS.grey }}>AT VENDOR</Text>
                    <Text style={{ fontSize: 20, fontWeight: '900', color: COLORS.text }}>{fmt(it.vendor_qty)} <Text style={{ fontSize: 12 }}>{it.unit}</Text></Text>
                  </View>
                </View>
                {canAdd && <Button mode="outlined" icon="truck-delivery-outline" onPress={() => setRecv(it)} textColor={COLORS.text}
                  style={{ borderRadius: 10, borderColor: COLORS.border, marginTop: 12 }}>Receive stock</Button>}
              </View>
            );
          })}
        </View>
      </ScrollView>
      <AddItemModal visible={add} onDismiss={() => setAdd(false)} onSaved={() => { setAdd(false); load(search); }} />
      <ReceiveModal item={recv} onDismiss={() => setRecv(null)} onSaved={() => { setRecv(null); load(search); }} />
    </View>
  );
}   