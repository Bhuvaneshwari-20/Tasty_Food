import React, { useEffect, useState } from 'react';
import { View, Pressable } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../../api';
import ModalShell from '../ModalShell';
import FormField from '../FormField';
import FormRow from '../FormRow';
import { ErrorBox, ModalFooter, Label } from '../FormBits';
import { Segmented } from '../purchase/FormParts';
import SelectField from '../SelectField';
import { TAX_TYPES, CUSTOMER_TYPES, GST_STATES } from '../../sales';
import { COLORS } from '../../theme';

const EMPTY = { customer_name: '', customer_type: 'CUSTOMER', contact_person: '', mobile: '', email: '', gstin: '', address: '', city: '', state: '', pin_code: '',
  tax_type: 'INTRA', credit_days: '', credit_limit: '', opening_balance: '', remarks: '', is_active: true };
const TAX_OPTS = TAX_TYPES.map((t) => ({ ...t, icon: t.value === 'INTRA' ? 'map-marker' : 'map-marker-distance' }));

// Customer master: name, contact, GST details, credit days and opening balance (money the customer already owes).
export default function CustomerFormModal({ visible, id, onDismiss, onSaved }) {
  const [f, setF] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (val) => setF((p) => ({ ...p, [k]: val }));

  useEffect(() => {
    if (!visible) return;
    setErrors({}); setErr(''); setSaving(false); setF(EMPTY);
    if (!id) return;
    (async () => {
      try {
        const c = (await api.get(`/sales/customers/${id}`)).data.data;
        const s = (x) => (x === null || x === undefined ? '' : String(x));
        setF({ customer_name: s(c.customer_name), customer_type: c.customer_type || 'CUSTOMER', credit_limit: c.credit_limit ? String(c.credit_limit) : '', contact_person: s(c.contact_person), mobile: s(c.mobile), email: s(c.email), gstin: s(c.gstin),
          address: s(c.address), city: s(c.city), state: s(c.state), pin_code: s(c.pin_code), tax_type: c.tax_type || 'INTRA',
          credit_days: c.credit_days ? String(c.credit_days) : '', opening_balance: c.opening_balance ? String(c.opening_balance) : '',
          remarks: s(c.remarks), is_active: !!c.is_active });
      } catch (x) { setErr(errMsg(x)); }
    })();
  }, [visible, id]);

  // GSTIN typed -> state follows its first 2 digits, but only while the state is empty or still the one filled from the old GSTIN
  const onGstin = (t) => setF((p) => {
    const g = t.toUpperCase();
    const prevAuto = GST_STATES[p.gstin.slice(0, 2)];
    const nextAuto = GST_STATES[g.slice(0, 2)];
    const auto = !p.state || p.state === prevAuto;
    return { ...p, gstin: g, state: g.length >= 2 && nextAuto && auto ? nextAuto : p.state };
  });
  const pan = f.gstin.length >= 12 ? f.gstin.slice(2, 12) : '';

  const save = async () => {
    const e = {};
    if (!f.customer_name.trim()) e.customer_name = 'Enter the customer name';
    if (f.credit_limit && !/^[0-9]+(\.[0-9]{1,2})?$/.test(String(f.credit_limit).trim())) e.credit_limit = 'Enter a valid amount';
    if (f.mobile && !/^[0-9]{10}$/.test(f.mobile.trim())) e.mobile = '10 digits';
    if (f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email.trim())) e.email = 'Not a valid email';
    if (f.gstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(f.gstin.trim().toUpperCase())) e.gstin = '15 characters, e.g. 33ABCDE1234F1Z5';
    if (f.pin_code && !/^[0-9]{6}$/.test(f.pin_code.trim())) e.pin_code = '6 digits';
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true); setErr('');
    const body = { ...f, gstin: f.gstin.trim().toUpperCase(), credit_days: f.credit_days || 0, credit_limit: f.credit_limit || 0, opening_balance: f.opening_balance || 0 };
    try {
      const r = id ? await api.put(`/sales/customers/${id}`, body) : await api.post('/sales/customers', body);
      setSaving(false);
      onSaved && onSaved(r.data.data);
    } catch (x) { setErr(errMsg(x)); setSaving(false); }
  };

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="account-tie" maxWidth={700}
      title={id ? 'Edit Customer' : 'New Customer'} subtitle="Who you sell to"
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} label={id ? 'Save' : 'Add Customer'} />}>
      <View>
        <FormRow>
          <FormField label="Customer / shop name *" value={f.customer_name} onChangeText={set('customer_name')} error={errors.customer_name} maxLength={150} autoFocus={!id} />
          <SelectField label="Type" value={f.customer_type} options={CUSTOMER_TYPES} onChange={set('customer_type')} />
        </FormRow>
        <FormRow>
          <FormField label="Contact person" value={f.contact_person} onChangeText={set('contact_person')} maxLength={100} />
          <FormField label="Mobile" digits value={f.mobile} onChangeText={set('mobile')} error={errors.mobile} maxLength={10} />
        </FormRow>
        <FormRow>
          <FormField label="Email" value={f.email} onChangeText={set('email')} error={errors.email} maxLength={100} autoCapitalize="none" keyboardType="email-address" />
          <FormField label="GSTIN (if registered)" value={f.gstin} onChangeText={onGstin} error={errors.gstin} maxLength={15} autoCapitalize="characters"
            hint={pan ? `PAN ${pan} · B2B customer` : 'Not required. Leave blank for a non-GST customer (B2C)'} />
        </FormRow>
        <FormField label="Address" value={f.address} onChangeText={set('address')} maxLength={255} />
        <FormRow>
          <FormField label="City" value={f.city} onChangeText={set('city')} maxLength={80} />
          <FormField label="State" value={f.state} onChangeText={set('state')} maxLength={80} />
          <FormField label="PIN code" digits value={f.pin_code} onChangeText={set('pin_code')} error={errors.pin_code} maxLength={6} />
        </FormRow>
        <Label>GST ON INVOICE</Label>
        <Segmented options={TAX_OPTS} value={f.tax_type} onChange={set('tax_type')} />
        <FormRow>
          <FormField label="Credit days" digits value={f.credit_days} onChangeText={set('credit_days')} maxLength={3} hint="Invoice due date = invoice date + credit days" />
          <FormField label="Credit limit (₹)" numeric value={f.credit_limit} onChangeText={set('credit_limit')} error={errors.credit_limit} maxLength={12} hint="Optional. Only for your information, orders are not stopped" />
        </FormRow>
        <FormField label="Opening balance (₹)" numeric value={f.opening_balance} onChangeText={set('opening_balance')} hint="Amount the customer already owes" />
        <FormField label="Remarks" value={f.remarks} onChangeText={set('remarks')} maxLength={255} />
        {!!id && (
          <Pressable onPress={() => set('is_active')(!f.is_active)} accessibilityRole="checkbox" accessibilityState={{ checked: f.is_active }}
            style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }}>
            <MCI name={f.is_active ? 'checkbox-marked' : 'checkbox-blank-outline'} size={22} color={f.is_active ? COLORS.primary : COLORS.grey} />
            <Text style={{ marginLeft: 8, fontWeight: '700', color: COLORS.text }}>Active (can get new orders)</Text>
          </Pressable>
        )}
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}
