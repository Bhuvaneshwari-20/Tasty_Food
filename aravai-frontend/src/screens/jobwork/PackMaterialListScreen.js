import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Pressable } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import PageToolbar from '../../components/PageToolbar';
import Badge from '../../components/Badge';
import DataTable, { CellMain } from '../../components/ui/DataTable';
import ModalShell from '../../components/ModalShell';
import FormField from '../../components/FormField';
import FormRow from '../../components/FormRow';
import SelectField from '../../components/SelectField';
import DateField from '../../components/DateField';
import useOptions from '../../hooks/useOptions';
import { ErrorBox, ModalFooter } from '../../components/FormBits';
import { todayStr } from '../../productionUtils';
import { COLORS, fmt } from '../../theme';

const TYPES = [{ value: 'COVER', label: 'Empty cover (Job Work product)' }, { value: 'BOUGHT_OUT', label: 'Bought-out finished box' }];
const TYPE_LABEL = { COVER: 'Empty cover', BOUGHT_OUT: 'Bought-out' };
// the kind of product each item type turns into (set in Product & MRP)
const PRODUCT_TYPE_OF = { COVER: 'JOB_WORK', BOUGHT_OUT: 'BOUGHT_OUT' };
const PRODUCT_TYPE_NAME = { COVER: 'Job Work', BOUGHT_OUT: 'Bought-out' };
// quantity bold, unit small and grey (a unit with no letters, e.g. a wrongly typed "500", is not shown)
const Qty = ({ n, unit, color }) => (
  <Text style={{ textAlign: 'right' }}>
    <Text style={{ fontSize: 15, fontWeight: '900', color: color || COLORS.text }}>{fmt(n)}</Text>
    {/[A-Za-z]/.test(unit || '') ? <Text style={{ fontSize: 11.5, fontWeight: '700', color: COLORS.grey }}>{`  ${String(unit).toLowerCase()}`}</Text> : null}
  </Text>
);
const BLANK = { item_name: '', item_code: '', item_type: 'COVER', unit: 'PCS', low_stock: '', product_id: null, packing_rate_id: null };

// Add (item = null) or Edit (item) : the item + the finished product and pack size it turns into
function ItemModal({ visible, item, onDismiss, onSaved }) {
  const isEdit = !!item;
  const [f, setF] = useState(BLANK);
  const [errs, setErrs] = useState({});
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (k) => (x) => setF((p) => ({ ...p, [k]: x }));
  useEffect(() => {
    if (!visible) return;
    setF(item ? { item_name: item.item_name, item_code: item.item_code, item_type: item.item_type, unit: item.unit,
      low_stock: item.low_stock ? String(item.low_stock) : '', product_id: item.product_id || null, packing_rate_id: item.packing_rate_id || null } : BLANK);
    setErrs({}); setErr(''); setSaving(false);
  }, [visible, item]);

  const products = useOptions('/products', { type: PRODUCT_TYPE_OF[f.item_type], active: 'true' },
    (p) => ({ value: p.id, label: p.product_name, packs: p.packs || [] }), visible);
  const packOptions = ((products.find((p) => p.value === f.product_id) || {}).packs || [])
    .filter((k) => k.is_active !== false).map((k) => ({ value: k.id, label: k.packing_size_label }));

  const pickType = (t) => setF((p) => ({ ...p, item_type: t, product_id: null, packing_rate_id: null }));
  const pickProduct = (id) => {
    const packs = ((products.find((p) => p.value === id) || {}).packs || []).filter((k) => k.is_active !== false);
    setF((p) => ({ ...p, product_id: id, packing_rate_id: packs.length === 1 ? packs[0].id : null }));
  };

  const save = async () => {
    const e = {};
    if (!f.item_name.trim()) e.item_name = 'Enter the item name';
    if (!f.item_code.trim()) e.item_code = 'Enter the item code';
    if (!/^[A-Za-z]+$/.test(f.unit.trim())) e.unit = 'Unit must be letters, e.g. PCS';
    if (!f.product_id) e.product_id = 'Select the finished product';
    else if (!f.packing_rate_id) e.packing_rate_id = 'Select the pack size';
    setErrs(e);
    if (Object.keys(e).length) return;
    setSaving(true); setErr('');
    try {
      if (isEdit) await api.put(`/packing-items/${item.id}`, f);
      else await api.post('/packing-items', f);
      setSaving(false); onSaved();
    } catch (x) { setErr(errMsg(x)); setSaving(false); }
  };

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="package-variant-closed" maxWidth={560}
      title={isEdit ? 'Edit Packing Item' : 'Add Packing Item'} subtitle="Empty covers or bought-out boxes (e.g. asafoetida)"
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} label={isEdit ? 'Update Item' : 'Save Item'} />}>
      <View>
        <FormField label="Item name *" value={f.item_name} onChangeText={set('item_name')} maxLength={120} error={errs.item_name} />
        <FormRow>
          <FormField label="Item code *" value={f.item_code} onChangeText={set('item_code')} maxLength={30} hint="e.g. COV-VERM-200" error={errs.item_code} disabled={isEdit} />
          <SelectField label="Type *" value={f.item_type} options={TYPES} onChange={pickType} disabled={isEdit} />
        </FormRow>
        <FormRow>
          <FormField label="Unit (letters) *" value={f.unit} onChangeText={set('unit')} maxLength={10} hint="PCS or BOX. Not a number" error={errs.unit} />
          <FormField label="Low stock level" digits value={f.low_stock} onChangeText={set('low_stock')} hint="Empty = no alert" />
        </FormRow>
        <Text style={{ fontSize: 11, fontWeight: '900', letterSpacing: 1.4, color: COLORS.grey, marginTop: 4, marginBottom: 8 }}>BECOMES THIS FINISHED PRODUCT</Text>
        <FormRow>
          <SelectField label="Product *" value={f.product_id} options={products} onChange={pickProduct} error={errs.product_id} />
          <SelectField label="Pack size *" value={f.packing_rate_id} options={packOptions} onChange={set('packing_rate_id')} error={errs.packing_rate_id} disabled={!f.product_id} />
        </FormRow>
        {!products.length && (
          <Text style={{ color: COLORS.warn, fontSize: 12.5, fontWeight: '600', marginBottom: 6 }}>
            {`No ${PRODUCT_TYPE_NAME[f.item_type]} product yet. Add one in Product & MRP first.`}
          </Text>
        )}
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}

function ReceiveModal({ item, onDismiss, onSaved }) {
  const blank = { qty: '', txn_date: todayStr(), vendor_id: null, ref_no: '', remarks: '' };
  const [f, setF] = useState(blank);
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (k) => (x) => setF((p) => ({ ...p, [k]: x }));
  const vendors = useOptions('/vendors', { status: 'ACTIVE' }, (x) => ({ value: x.id, label: x.vendor_name }), !!item);
  useEffect(() => { if (item) { setF({ ...blank, txn_date: todayStr() }); setErr(''); setSaving(false); } }, [item]); // eslint-disable-line
  if (!item) return null;
  const save = async () => {
    if (!f.vendor_id) return setErr('Select the vendor');
    setSaving(true); setErr('');
    try { await api.post('/packing-items/receive', { ...f, item_id: item.id }); setSaving(false); onSaved(); }
    catch (e) { setErr(errMsg(e)); setSaving(false); }
  };
  return (
    <ModalShell visible={!!item} onDismiss={onDismiss} busy={saving} icon="truck-delivery-outline" maxWidth={560}
      title="Receive Stock" subtitle={`${item.item_name} · ${item.item_code}`}
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} label="Save Receipt" />}>
      <View>
        <SelectField label="Vendor *" value={f.vendor_id} options={vendors} onChange={set('vendor_id')} />
        {!vendors.length && <Text style={{ color: COLORS.warn, fontSize: 12.5, fontWeight: '600', marginBottom: 6 }}>No vendor found. Add the vendor in Vendor Master first.</Text>}
        <FormField label="PO / invoice / challan no" value={f.ref_no} onChangeText={set('ref_no')} maxLength={60} />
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

const TXN_LABEL = { RECEIPT: 'Received', SEAL_DAMAGE: 'Seal damage', ISSUE_VENDOR: 'Sent to vendor', RETURN_VENDOR: 'Returned by vendor' };

// every stock movement of one item
function HistoryModal({ item, onDismiss }) {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!item) return;
    setRows(null); setErr('');
    api.get(`/packing-items/${item.id}/history`).then((r) => setRows(r.data.data.items || [])).catch((e) => setErr(errMsg(e)));
  }, [item]);
  if (!item) return null;
  const th = { fontSize: 11, fontWeight: '800', color: COLORS.grey };
  return (
    <ModalShell visible={!!item} onDismiss={onDismiss} icon="history" maxWidth={720} title="Stock History" subtitle={`${item.item_name} · ${item.item_code}`}
      footer={<RowBtn icon="close" label="Close" onPress={onDismiss} />}>
      <View>
        <ErrorBox text={err} />
        {!rows && !err && <Text style={{ color: COLORS.grey, padding: 12 }}>Loading...</Text>}
        {!!rows && !rows.length && <Text style={{ color: COLORS.grey, padding: 12 }}>No stock movement yet.</Text>}
        {!!rows && !!rows.length && (
          <View>
            <View style={{ flexDirection: 'row', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: COLORS.border }}>
              <Text style={[th, { flex: 1 }]}>DATE</Text><Text style={[th, { flex: 1.2 }]}>TYPE</Text>
              <Text style={[th, { flex: 1.8 }]}>VENDOR / REF</Text><Text style={[th, { flex: 0.8, textAlign: 'right' }]}>QTY</Text>
            </View>
            {rows.map((r) => (
              <View key={r.id} style={{ flexDirection: 'row', paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: COLORS.border }}>
                <Text style={{ flex: 1, fontSize: 13, color: COLORS.text }}>{String(r.txn_date).slice(0, 10)}</Text>
                <Text style={{ flex: 1.2, fontSize: 13, fontWeight: '700', color: COLORS.text }}>{TXN_LABEL[r.txn_type] || r.txn_type}{r.location === 'VENDOR' ? ' (at vendor)' : ''}</Text>
                <Text style={{ flex: 1.8, fontSize: 13, color: COLORS.textSoft }}>{[r.party, r.ref_no].filter(Boolean).join(' · ') || '-'}</Text>
                <Text style={{ flex: 0.8, fontSize: 13.5, fontWeight: '900', textAlign: 'right', color: r.qty < 0 ? COLORS.danger : COLORS.ok }}>{r.qty > 0 ? '+' : ''}{fmt(r.qty)}</Text>
              </View>
            ))}
          </View>
        )}
      </View>
    </ModalShell>
  );
}

function RowBtn({ icon, label, onPress }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
      style={({ hovered, pressed }) => ({ flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: COLORS.border, borderRadius: 9,
        paddingHorizontal: 10, paddingVertical: 6, marginRight: 8, backgroundColor: hovered ? COLORS.surface2 : COLORS.surface, opacity: pressed ? 0.8 : 1 })}>
      <MCI name={icon} size={15} color={COLORS.text} />
      <Text style={{ marginLeft: 6, fontSize: 12.5, fontWeight: '700', color: COLORS.text }}>{label}</Text>
    </Pressable>
  );
}

export default function PackMaterialListScreen() {
  const { can } = useAuth();
  const canAdd = can('pack_material', 'create');
  const canEdit = can('pack_material', 'edit');
  const [items, setItems] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [add, setAdd] = useState(false);
  const [editItem, setEditItem] = useState(null);
  const [recv, setRecv] = useState(null);
  const [hist, setHist] = useState(null);

  const load = useCallback(async () => {
    setErr('');
    try { const r = await api.get('/packing-items'); setItems(r.data.data.items || []); }
    catch (e) { setErr(errMsg(e)); }
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const shown = useMemo(() => {
    const n = search.trim().toLowerCase();
    return n ? items.filter((it) => `${it.item_name} ${it.item_code} ${it.product_name || ''}`.toLowerCase().includes(n)) : items;
  }, [items, search]);
  const isLow = (it) => it.low_stock > 0 && it.store_qty <= it.low_stock;

  const columns = [
    { key: 'item_name', title: 'Item', flex: 1.5, render: (it) => <CellMain title={it.item_name} sub={it.item_code} icon={it.item_type === 'COVER' ? 'package-variant-closed' : 'archive-outline'} /> },
    { key: 'item_type', title: 'Type', flex: 0.9, render: (it) => <Badge tone={it.item_type === 'COVER' ? 'info' : 'accent'} text={TYPE_LABEL[it.item_type]} /> },
    { key: 'product_name', title: 'Finished product', flex: 1.5, render: (it) => (it.product_id ? `${it.product_name} · ${it.packing_size_label}` : <Badge tone="warn" text="Not linked" />) },
    { key: 'store_qty', title: 'In store', flex: 0.8, align: 'right', render: (it) => <Qty n={it.store_qty} unit={it.unit} color={isLow(it) ? COLORS.danger : COLORS.text} /> },
    { key: 'vendor_qty', title: 'At vendor', flex: 0.8, align: 'right', render: (it) => <Qty n={it.vendor_qty} unit={it.unit} /> },
    { key: 'status', title: 'Status', flex: 0.7, sort: (it) => (isLow(it) ? 1 : 0), render: (it) => (isLow(it) ? <Badge tone="danger" text="Low stock" /> : <Badge tone="ok" text="OK" />) },
    { key: 'actions', title: '', flex: 2.2, sort: false, render: (it) => (
      <View style={{ flexDirection: 'row' }}>
        {canAdd && <RowBtn icon="truck-delivery-outline" label="Receive stock" onPress={() => setRecv(it)} />}
        <RowBtn icon="history" label="History" onPress={() => setHist(it)} />
        {canEdit && <RowBtn icon="pencil" label="Edit" onPress={() => setEditItem(it)} />}
      </View>) },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <PageToolbar icon="package-variant-closed" title="Packing Materials" desc={`${items.length} items · empty covers and bought-out boxes with their stock`}
        search={search} onSearch={setSearch} placeholder="Search name / code"
        addLabel="Add Item" onAdd={canAdd ? () => setAdd(true) : null} />
      <DataTable columns={columns} data={shown} noun="item" loading={loading} error={err} onRetry={load}
        emptyIcon="package-variant-closed" emptyTitle={search ? 'No match' : 'No packing items yet'}
        emptyMessage={search ? 'Try another name.' : 'Add your first empty cover or bought-out box.'}
        card={(it) => ({
          icon: it.item_type === 'COVER' ? 'package-variant-closed' : 'archive-outline', title: it.item_name,
          subtitle: `${it.item_code} · ${TYPE_LABEL[it.item_type]}`,
          right: `${fmt(it.store_qty)}${/[A-Za-z]/.test(it.unit || '') ? ` ${String(it.unit).toLowerCase()}` : ''}`, rightSub: `in store · ${fmt(it.vendor_qty)} at vendor`,
          meta: [it.product_id ? `→ ${it.product_name} · ${it.packing_size_label}` : 'Not linked to a product'],
          badges: [isLow(it) ? <Badge key="l" tone="danger" text="Low stock" /> : null,
            canAdd ? <RowBtn key="r" icon="truck-delivery-outline" label="Receive stock" onPress={() => setRecv(it)} /> : null,
            <RowBtn key="h" icon="history" label="History" onPress={() => setHist(it)} />,
            canEdit ? <RowBtn key="e" icon="pencil" label="Edit" onPress={() => setEditItem(it)} /> : null].filter(Boolean),
        })} />
      <ItemModal visible={add || !!editItem} item={editItem} onDismiss={() => { setAdd(false); setEditItem(null); }}
        onSaved={() => { setAdd(false); setEditItem(null); load(); }} />
      <HistoryModal item={hist} onDismiss={() => setHist(null)} />
      <ReceiveModal item={recv} onDismiss={() => setRecv(null)} onSaved={() => { setRecv(null); load(); }} />
    </View>
  );
}   