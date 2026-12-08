import React, { useEffect, useMemo, useState } from 'react';
import { View, Pressable } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../../api';
import ModalShell from '../ModalShell';
import FormField from '../FormField';
import FormRow from '../FormRow';
import SelectField from '../SelectField';
import DateField from '../DateField';
import useOptions from '../../hooks/useOptions';
import { ErrorBox, ModalFooter, Label, InfoBox, todayStr } from '../FormBits';
import { LineCard, TotalsBox } from './FormParts';
import { usePurchaseLookups, priceLine, totals, num, qtyText } from '../../purchase';
import { COLORS, money } from '../../theme';

// Vendor quotation for an approved indent. Every indent item can be quoted (tick the ones the vendor quoted).
// indentId = opened from the indent screen (fixed).  id = edit an existing quotation:
//   SUBMITTED -> plain edit;  REJECTED -> "Edit & resend": saved as the next revision and sent for approval again.
// Vendors that supply the indent's materials (Vendor Master) are listed first; items the chosen vendor does not supply are greyed.
export default function QuotationFormModal({ visible, indentId, id, onDismiss, onSaved }) {
  const { data: lk } = usePurchaseLookups(visible);
  const indents = useOptions('/purchase/indents', { open: 'true' }, (i) => ({ value: i.id, label: `${i.indent_no} · ${i.department} · ${i.items_text || ''}`.slice(0, 90) }), visible && !indentId && !id);
  const [f, setF] = useState({});
  const [indent, setIndent] = useState(null);
  const [lines, setLines] = useState([]);
  const [orig, setOrig] = useState(null); // the quotation being edited
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (val) => setF((p) => ({ ...p, [k]: val }));
  const setLine = (i, k) => (val) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: val } : l)));

  const loadIndent = async (iid, existing) => {
    setIndent(null); setLines([]);
    if (!iid) return;
    try {
      const d = (await api.get(`/purchase/indents/${iid}`)).data.data;
      setIndent(d);
      const ex = new Map((existing?.lines || []).map((l) => [l.indent_detail_id, l]));
      setLines(d.lines.map((l) => {
        const e = ex.get(l.id);
        return { indent_detail_id: l.id, material_id: l.material_id, name: l.material_description, unit: l.material_units, required: l.required_qty, spec: l.specification,
          on: existing ? !!e : true, quantity: String(e ? e.quantity : l.required_qty), rate: e ? String(e.rate) : '',
          disc_percent: e ? String(e.disc_percent || '') : '', gst_percent: e ? String(e.gst_percent || '') : '', remark: e?.remark || '' };
      }));
    } catch (x) { setErr(errMsg(x)); }
  };

  useEffect(() => {
    if (!visible) return;
    setErrors({}); setErr(''); setSaving(false); setIndent(null); setLines([]); setOrig(null);
    if (id) {
      (async () => {
        try {
          const q = (await api.get(`/purchase/quotations/${id}`)).data.data;
          setOrig(q);
          setF({ indent_id: q.indent_id, vendor_id: q.vendor_id, quotation_date: q.status === 'REJECTED' ? todayStr() : q.quotation_date, vendor_ref_no: q.vendor_ref_no || '', valid_until: q.valid_until || '',
            delivery_period: q.delivery_period || '', delivery_days: q.delivery_days != null ? String(q.delivery_days) : '', payment_terms: q.payment_terms || '',
            additional_charges: q.additional_charges ? String(q.additional_charges) : '', charges_note: q.charges_note || '', remarks: q.remarks || '' });
          await loadIndent(q.indent_id, q);
        } catch (x) { setErr(errMsg(x)); }
      })();
      return;
    }
    setF({ indent_id: indentId || null, vendor_id: null, quotation_date: todayStr(), vendor_ref_no: '', valid_until: '', delivery_period: '', delivery_days: '', payment_terms: '', additional_charges: '', charges_note: '', remarks: '' });
    if (indentId) loadIndent(indentId);
  }, [visible, id, indentId]); // eslint-disable-line react-hooks/exhaustive-deps

  const pickIndent = (iid) => { set('indent_id')(iid); loadIndent(iid); };

  // which indent materials each vendor supplies (Vendor Master > materials)
  const indentMats = useMemo(() => (indent?.lines || []).map((l) => l.material_id).filter(Boolean), [indent]);
  const supplies = (v) => (v && indentMats.length ? indentMats.filter((m) => (v.material_ids || []).includes(m)).length : 0);
  const vendorOpts = useMemo(() => {
    const vs = (lk?.vendors || []).map((v) => ({ v, n: supplies(v) }));
    if (indentMats.length) vs.sort((a, b) => b.n - a.n || a.v.vendor_name.localeCompare(b.v.vendor_name));
    return vs.map(({ v, n }) => ({ value: v.id, label: `${v.vendor_name}${v.city ? ` · ${v.city}` : ''}${n ? `  ·  supplies ${n} of ${indentMats.length} items` : ''}` }));
  }, [lk, indentMats]); // eslint-disable-line react-hooks/exhaustive-deps
  const vendor = (lk?.vendors || []).find((v) => v.id === f.vendor_id);
  const mapped = !!vendor && (vendor.material_ids || []).length > 0; // vendor has a material list -> grey what it does not supply
  const notSupplied = (l) => mapped && !!l.material_id && !(vendor.material_ids || []).includes(l.material_id);

  const pickVendor = (vid) => {
    set('vendor_id')(vid);
    const v = (lk?.vendors || []).find((x) => x.id === vid);
    if (v && !f.payment_terms && v.payment_terms) set('payment_terms')(v.payment_terms); // vendor's usual payment terms as a starting value
    if (!id && v && (v.material_ids || []).length) { // new quotation: tick only what the vendor supplies
      setLines((ls) => ls.map((l) => ({ ...l, on: !l.material_id || v.material_ids.includes(l.material_id) })));
    }
  };

  const priced = lines.map((l) => (l.on ? priceLine(num(l.quantity), num(l.rate), num(l.disc_percent), num(l.gst_percent)) : null));
  const t = totals(priced.filter(Boolean), num(f.additional_charges));
  const resend = orig?.status === 'REJECTED';

  const save = async () => {
    const e = {};
    if (!f.indent_id) e.indent = 'Select the indent';
    if (!f.vendor_id) e.vendor = 'Select the vendor';
    const on = lines.filter((l) => l.on);
    if (!on.length) e.lines = 'Tick at least one item the vendor quoted for';
    lines.forEach((l, i) => {
      if (!l.on) return;
      if (!(num(l.quantity) > 0)) e[`q${i}`] = 'Enter the quantity';
      else if (num(l.quantity) > Number(l.required) + 0.0005) e[`q${i}`] = `Max ${l.required} (indent quantity)`;
      if (!(num(l.rate) > 0)) e[`r${i}`] = 'Enter the rate';
      if (num(l.disc_percent) > 100) e[`d${i}`] = 'Max 100';
      if (num(l.gst_percent) > 100) e[`g${i}`] = 'Max 100';
    });
    if (f.delivery_days && !/^\d{1,3}$/.test(String(f.delivery_days))) e.delivery_days = 'Whole days (0 - 365)';
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true); setErr('');
    const body = { ...f, delivery_days: f.delivery_days === '' ? undefined : f.delivery_days,
      lines: on.map((l) => ({ indent_detail_id: l.indent_detail_id, quantity: l.quantity, rate: l.rate, disc_percent: l.disc_percent || 0, gst_percent: l.gst_percent || 0, remark: l.remark })) };
    try {
      const r = id ? await api.put(`/purchase/quotations/${id}`, body) : await api.post('/purchase/quotations', body);
      setSaving(false);
      onSaved && onSaved(r.data.data);
    } catch (x) { setErr(errMsg(x)); setSaving(false); }
  };

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="file-document-multiple-outline" maxWidth={780}
      title={resend ? `Edit & resend ${orig.quotation_no}` : id ? 'Edit Quotation' : 'Add Vendor Quotation'}
      subtitle={indent ? `${indent.indent_no} · ${indent.department}${resend ? ` · will be revision ${orig.revision + 1}` : ''}` : 'Rates offered by a vendor for an indent'}
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} disabled={!indent} icon={resend ? 'send' : 'check'}
        label={resend ? 'Update & send again' : id ? 'Save Quotation' : 'Add Quotation'} />}>
      <View>
        {resend && (
          <View style={{ backgroundColor: COLORS.dangerBg, borderRadius: 10, borderWidth: 1, borderColor: COLORS.primary100, padding: 12, marginBottom: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <MCI name="close-octagon" size={17} color={COLORS.danger} />
              <Text style={{ marginLeft: 8, color: COLORS.danger, fontWeight: '800' }}>Rejected{orig.approved_by_name ? ` by ${orig.approved_by_name}` : ''}</Text>
            </View>
            <Text style={{ color: COLORS.text, marginTop: 4, lineHeight: 19 }}>{orig.approval_remarks || 'No reason given'}</Text>
            <Text style={{ color: COLORS.grey, marginTop: 4, fontSize: 12.5 }}>Change the rates or terms as revised by the vendor. Saving sends it for approval again (the rejected prices stay in the history).</Text>
          </View>
        )}
        {!indentId && !id
          ? <SelectField label="Indent *" value={f.indent_id} options={indents} onChange={pickIndent} error={errors.indent} />
          : null}
        {!indentId && !id && !indents.length && <InfoBox text="No approved indent is waiting for purchase. Approve an indent first." />}
        <FormRow>
          <SelectField label="Vendor *" value={f.vendor_id} options={vendorOpts} onChange={pickVendor} error={errors.vendor} />
          <DateField label="Quotation date *" value={f.quotation_date} onChangeText={set('quotation_date')} />
        </FormRow>
        {!!vendor && <Text style={{ color: COLORS.grey, fontSize: 12.5, marginTop: -2, marginBottom: 10 }}>{[vendor.contact_person, vendor.mobile, vendor.email, vendor.address || vendor.city].filter(Boolean).join('  ·  ')}</Text>}
        {!!vendor && !vendor.email && (
          <InfoBox text={`${vendor.vendor_name} has no e-mail address in Vendor Master. When this quotation is approved the award e-mail cannot be sent; add the e-mail in Vendor Master first.`} />
        )}
        {!!vendor && mapped && indentMats.length > 0 && (
          <Text style={{ color: COLORS.textSoft, fontSize: 12.5, fontWeight: '600', marginBottom: 10 }}>
            {`Supplies ${supplies(vendor)} of ${indentMats.length} items of this indent (Vendor Master)`}
          </Text>
        )}
        <FormRow>
          <FormField label="Vendor quotation ref no" value={f.vendor_ref_no || ''} onChangeText={set('vendor_ref_no')} maxLength={50} />
          <DateField label="Valid until" value={f.valid_until} onChangeText={set('valid_until')} min={f.quotation_date} />
        </FormRow>
        <FormRow>
          <FormField label="Delivery days" digits value={f.delivery_days || ''} onChangeText={set('delivery_days')} hint="Days from the PO date" maxLength={3} error={errors.delivery_days} />
          <FormField label="Delivery period (text)" value={f.delivery_period || ''} onChangeText={set('delivery_period')} hint="e.g. 7 days from PO" maxLength={100} />
          <FormField label="Payment terms" value={f.payment_terms || ''} onChangeText={set('payment_terms')} hint="e.g. 30 days credit" maxLength={100} />
        </FormRow>

        {!!indent && (
          <>
            <Label style={{ marginTop: 6 }}>QUOTED ITEMS</Label>
            {lines.map((l, i) => {
              const off = notSupplied(l);
              return (
                <LineCard key={l.indent_detail_id} index={i} title={l.name} dim={!l.on || off}
                  subtitle={`Indent needs ${qtyText(l.required, l.unit)}${l.spec ? ` · ${l.spec}` : ''}${off ? ' · not in this vendor\'s material list' : ''}`}>
                  <Pressable onPress={() => setLine(i, 'on')(!l.on)} style={{ flexDirection: 'row', alignItems: 'center', marginTop: -4, marginBottom: 8 }} accessibilityRole="checkbox" accessibilityState={{ checked: l.on }}>
                    <MCI name={l.on ? 'checkbox-marked' : 'checkbox-blank-outline'} size={21} color={l.on ? COLORS.primary : COLORS.grey} />
                    <Text style={{ marginLeft: 8, fontWeight: '700', color: COLORS.textSoft }}>Vendor quoted for this item</Text>
                  </Pressable>
                  {l.on && (
                    <>
                      <FormRow>
                        <FormField label={`Quantity (${l.unit || ''}) *`} numeric value={l.quantity} onChangeText={setLine(i, 'quantity')} error={errors[`q${i}`]} />
                        <FormField label="Rate per unit (₹) *" numeric value={l.rate} onChangeText={setLine(i, 'rate')} error={errors[`r${i}`]} />
                        <FormField label="Discount %" numeric value={l.disc_percent} onChangeText={setLine(i, 'disc_percent')} error={errors[`d${i}`]} />
                        <FormField label="GST %" numeric value={l.gst_percent} onChangeText={setLine(i, 'gst_percent')} error={errors[`g${i}`]} />
                      </FormRow>
                      <Text style={{ textAlign: 'right', fontWeight: '800', color: COLORS.text, marginTop: -4, marginBottom: 8 }}>
                        Line total {money(priced[i]?.total)}
                      </Text>
                    </>
                  )}
                </LineCard>
              );
            })}
            <ErrorBox text={errors.lines} />
            <FormRow>
              <FormField label="Other charges (₹)" numeric value={f.additional_charges || ''} onChangeText={set('additional_charges')} hint="Loading, packing, transport ..." />
              <FormField label="Charges note" value={f.charges_note || ''} onChangeText={set('charges_note')} maxLength={150} />
            </FormRow>
            <TotalsBox rows={[
              { label: 'Taxable value', value: t.sub },
              { label: 'GST', value: t.gst },
              num(f.additional_charges) > 0 && { label: 'Other charges', value: num(f.additional_charges) },
              resend && { label: `Rejected total (rev ${orig.revision})`, value: orig.total_amount, color: COLORS.grey },
              { label: 'Quotation total', value: t.total, grand: true },
            ]} />
          </>
        )}
        <FormField label="Remarks" value={f.remarks || ''} onChangeText={set('remarks')} maxLength={255} />
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}
