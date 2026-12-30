import React, { useEffect, useMemo, useState } from 'react';
import { View, Pressable, Platform } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../../api';
import ModalShell from '../ModalShell';
import FormField from '../FormField';
import FormRow from '../FormRow';
import SelectField from '../SelectField';
import DateField from '../DateField';
import { ErrorBox, ModalFooter, Label, InfoBox } from '../FormBits';
import { LineCard } from '../purchase/FormParts';
import { num } from '../../purchase';
import { useSalesLookups, kgText } from '../../sales';
import { COLORS } from '../../theme';

const r3 = (n) => Math.round(Number(n || 0) * 1000) / 1000;

// Same height and look as FormField (label on the top border), so the two boxes in a row line up.
function NeededBy({ value, onChangeText }) {
  if (Platform.OS !== 'web') return <DateField label="Needed by" value={value} onChangeText={onChangeText} />;
  return (
    <View style={{ height: 50, marginBottom: 12, borderRadius: 12, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#fff' }}>
      <Text style={{ position: 'absolute', top: -8, left: 11, paddingHorizontal: 4, fontSize: 12, lineHeight: 15, color: COLORS.grey, backgroundColor: '#fff' }}>Needed by</Text>
      {React.createElement('input', {
        type: 'date',
        value: value || '',
        'aria-label': 'Needed by',
        onChange: (e) => onChangeText(e.target.value),
        onClick: (e) => { try { e.target.showPicker(); } catch (x) { /* older browser */ } },
        style: {
          width: '100%', height: '100%', boxSizing: 'border-box', padding: '0 14px', border: 'none', borderRadius: 12,
          background: 'transparent', color: value ? COLORS.text : COLORS.grey, fontSize: 15,
          fontFamily: 'Inter, system-ui, -apple-system, "Segoe UI", sans-serif', cursor: 'pointer',
        },
      })}
    </View>
  );
}

// Product preparation.
//   order given -> one row per product that is short on the order (kg to make = packets short x pack size, can be increased)
//   no order    -> make one product for stock
export default function ProductionRequestFormModal({ visible, order, onDismiss, onSaved }) {
  const { data: lk } = useSalesLookups(visible && !order);
  const [rows, setRows] = useState([]);
  const [f, setF] = useState({});
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  // shortage per product of the order (all pack sizes of a product come from the same batch)
  const suggested = useMemo(() => {
    if (!order) return [];
    const open = new Set((order.production_requests || []).filter((q) => q.status === 'ACTIVE' && q.batch_status !== 'COMPLETED').map((q) => q.product_name));
    const m = new Map();
    order.lines.filter((l) => l.shortage > 0).forEach((l) => {
      const x = m.get(l.product_id) || { product_id: l.product_id, name: l.product_name, kg: 0, detail: [] };
      x.kg = r3(x.kg + l.shortage_kg);
      x.detail.push(`${l.shortage} x ${l.packing_size_label}`);
      m.set(l.product_id, x);
    });
    return [...m.values()].map((x) => ({ ...x, busy: open.has(x.name) }));
  }, [order]);

  useEffect(() => {
    if (!visible) return;
    setErrors({}); setErr(''); setSaving(false);
    setF({ product_id: null, planned_kg: '', required_by: order?.delivery_date || '', remarks: '' });
    setRows(suggested.map((x) => ({ ...x, on: !x.busy, planned_kg: String(x.kg) })));
  }, [visible, suggested]); // eslint-disable-line react-hooks/exhaustive-deps

  const setRow = (i, k) => (val) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: val } : r)));
  const productOpts = (lk?.products || []).map((p) => ({ value: p.id, label: `${p.product_name}${p.has_recipe ? '' : ' (no recipe)'}` }));

  const save = async () => {
    const e = {};
    if (order) {
      const on = rows.filter((r) => r.on);
      if (!on.length) e.rows = 'Tick at least one product';
      rows.forEach((r, i) => {
        if (!r.on) return;
        if (!(num(r.planned_kg) > 0)) e[`k${i}`] = 'Enter kg';
        else if (num(r.planned_kg) < r.kg - 0.0005) e[`k${i}`] = `At least ${r.kg} kg is short`;
      });
    } else {
      if (!f.product_id) e.product = 'Select the product';
      if (!(num(f.planned_kg) > 0)) e.planned_kg = 'Enter kg to make';
    }
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true); setErr('');
    const body = order
      ? { order_id: order.id, required_by: f.required_by || undefined, remarks: f.remarks, items: rows.filter((r) => r.on).map((r) => ({ product_id: r.product_id, planned_kg: r.planned_kg })) }
      : { product_id: f.product_id, planned_kg: f.planned_kg, required_by: f.required_by || undefined, remarks: f.remarks };
    try {
      const r = await api.post('/sales/production', body);
      setSaving(false);
      onSaved && onSaved(r.data.data);
    } catch (x) { setErr(errMsg(x)); setSaving(false); }
  };

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="pot-steam-outline" maxWidth={640}
      title={order ? 'Product Preparation for Sales Order' : 'Direct Product Preparation'} subtitle={order ? `For order ${order.order_no} · ${order.customer_name}` : 'Make a product for stock, without a sales order'}
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} label="Create Production Request" disabled={!!order && !rows.length} />}>
      <View>
        {order ? (
          <>
            <Label>PRODUCTS SHORT IN STOCK</Label>
            {!rows.length && <InfoBox tone="ok" text="Everything on this order is in finished goods stock. Make the invoice instead." />}
            {rows.map((r, i) => (
              <LineCard key={r.product_id} index={i} title={r.name} dim={!r.on} subtitle={`Short: ${r.detail.join(', ')} = ${kgText(r.kg)}`}>
                {r.busy ? <InfoBox text="A production request is already open for this product of the order." /> : (
                  <>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between' }}>
                      <Pressable onPress={() => setRow(i, 'on')(!r.on)} style={{ flexDirection: 'row', alignItems: 'center', height: 50, marginRight: 12 }} accessibilityRole="checkbox" accessibilityState={{ checked: r.on }}>
                        <MCI name={r.on ? 'checkbox-marked' : 'checkbox-blank-outline'} size={22} color={r.on ? COLORS.primary : COLORS.grey} />
                        <Text style={{ marginLeft: 8, fontWeight: '700', color: COLORS.textSoft }}>Make this product</Text>
                      </Pressable>
                      {r.on && (
                        <View style={{ flexGrow: 1, flexBasis: 180, maxWidth: 260 }}>
                          <FormField label="Kg to make *" numeric value={r.planned_kg} onChangeText={setRow(i, 'planned_kg')} error={errors[`k${i}`]} />
                        </View>
                      )}
                    </View>
                    {r.on && <Text style={{ fontSize: 12, fontWeight: '600', color: COLORS.grey }}>You can make more than the shortage (for stock)</Text>}
                  </>
                )}
              </LineCard>
            ))}
            <ErrorBox text={errors.rows} />
          </>
        ) : (
          <FormRow>
            <SelectField label="Product *" value={f.product_id} options={productOpts} onChange={(v) => setF((p) => ({ ...p, product_id: v }))} error={errors.product} />
            <FormField label="Kg to make *" numeric value={f.planned_kg || ''} onChangeText={(v) => setF((p) => ({ ...p, planned_kg: v }))} error={errors.planned_kg} />
          </FormRow>
        )}
        <FormRow>
          <NeededBy value={f.required_by} onChangeText={(v) => setF((p) => ({ ...p, required_by: v }))} />
          <FormField label="Remarks" value={f.remarks || ''} onChangeText={(v) => setF((p) => ({ ...p, remarks: v }))} maxLength={255} />
        </FormRow>
        <InfoBox tone="ok" text="Next: the system checks the recipe ingredients against material stock. If something is short you can raise a purchase indent in one tap." />
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}