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
import TermsPicker from './TermsPicker';
import FilePickField, { uploadDoc } from '../FilePickField';
import { Alert, Platform } from 'react-native';
import DocList from '../DocList';
const popup = (m) => (Platform.OS === 'web' ? window.alert(m) : Alert.alert('Quotation', m));


// the indent is approved, so its quantity is shown but cannot be changed (the server uses the indent quantity too)
const LOCK = { editable: false, style: { backgroundColor: '#F3F0EA' } };

// Vendor quotation for an approved indent.
// NEW quotation = vendor-first: choose a vendor, enter his rate for every indent item; "Add vendor" adds the next vendor
//   with the same items. Saving makes one quotation per vendor.
// id = edit an existing quotation:  SUBMITTED -> plain edit;  REJECTED -> "Edit & resend" (next revision).
const blankTerms = () => ({ vendor_ref_no: '', valid_until: '', delivery_days: '', freight_amount: '', additional_charges: '', charges_note: '', standard_terms: '', additional_terms: '', remarks: '' });
const newItem = (l) => ({ on: true, quantity: String(l.required_qty), rate: '', disc_percent: '', gst_percent: '', remark: '' });
const newBlock = (ind) => ({
  key: `${Date.now()}-${Math.random()}`, vendor_id: null, terms: blankTerms(),
  items: Object.fromEntries((ind?.lines || []).map((l) => [l.id, newItem(l)])),
});

export default function QuotationFormModal({ visible, indentId, id, onDismiss, onSaved }) {
  const { data: lk } = usePurchaseLookups(visible);
  const indents = useOptions('/purchase/indents', { quotable: 'true' }, (i) => ({ value: i.id, label: `${i.indent_no} · ${i.department} · ${i.items_text || ''}`.slice(0, 90) }), visible && !indentId && !id);
  const [f, setF] = useState({});
  const [indent, setIndent] = useState(null);
  const [lines, setLines] = useState([]);
  const [orig, setOrig] = useState(null); // the quotation being edited
  const [blocks, setBlocks] = useState([]); // NEW quotation: one block per vendor
  const [qdate, setQdate] = useState(todayStr());
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
    const [editFile, setEditFile] = useState(null);

  const set = (k) => (val) => setF((p) => ({ ...p, [k]: val }));
  const setLine = (i, k) => (val) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: val } : l)));

  const loadIndent = async (iid, existing) => {
    setIndent(null); setLines([]); setBlocks([]);
    if (!iid) return;
    try {
      const d = (await api.get(`/purchase/indents/${iid}`)).data.data;
      setIndent(d);
      if (!existing) setBlocks([newBlock(d)]);
      const ex = new Map((existing?.lines || []).map((l) => [l.indent_detail_id, l]));
      setLines(d.lines.map((l) => {
        const e = ex.get(l.id);
        return { indent_detail_id: l.id, material_id: l.material_id, name: l.material_description, unit: l.material_units, required: l.required_qty, spec: l.specification,
          on: existing ? !!e : true, quantity: String(l.required_qty), rate: e ? String(e.rate) : '',
          disc_percent: e ? String(e.disc_percent || '') : '', gst_percent: e ? String(e.gst_percent || '') : '', remark: e?.remark || '' };
      }));
    } catch (x) { setErr(errMsg(x)); }
  };

  useEffect(() => {
    if (!visible) return;
    setErrors({}); setErr(''); setSaving(false); setIndent(null); setLines([]); setOrig(null); setBlocks([]); setQdate(todayStr());
        setEditFile(null);

    if (id) {
      (async () => {
        try {
          const q = (await api.get(`/purchase/quotations/${id}`)).data.data;
          setOrig(q);
          setF({ indent_id: q.indent_id, vendor_id: q.vendor_id, quotation_date: q.status === 'REJECTED' ? todayStr() : q.quotation_date, vendor_ref_no: q.vendor_ref_no || '', valid_until: q.valid_until || '',
            delivery_days: q.delivery_days != null ? String(q.delivery_days) : '', freight_amount: q.freight_amount ? String(q.freight_amount) : '',
            additional_charges: q.additional_charges ? String(q.additional_charges) : '', charges_note: q.charges_note || '',
            standard_terms: q.standard_terms || '', additional_terms: q.additional_terms || '', remarks: q.remarks || '' });
          await loadIndent(q.indent_id, q);
        } catch (x) { setErr(errMsg(x)); }
      })();
      return;
    }
    setF({ indent_id: indentId || null, vendor_id: null, quotation_date: todayStr(), ...blankTerms() });
    if (indentId) loadIndent(indentId);
  }, [visible, id, indentId]); // eslint-disable-line react-hooks/exhaustive-deps

  const pickIndent = (iid) => { set('indent_id')(iid); loadIndent(iid); };

  // which indent materials each vendor supplies (Vendor Master > materials)
  const indentMats = useMemo(() => (indent?.lines || []).map((l) => l.material_id).filter(Boolean), [indent]);
  const supplies = (v) => (v && indentMats.length ? indentMats.filter((m) => (v.material_ids || []).includes(m)).length : 0);
  const vendorLabel = (v, n) => `${v.vendor_name}${v.city ? ` · ${v.city}` : ''}${n ? `  ·  supplies ${n} of ${indentMats.length} items` : ''}`;
  const vendorOpts = useMemo(() => {
    const vs = (lk?.vendors || []).map((v) => ({ v, n: supplies(v) }));
    if (indentMats.length) vs.sort((a, b) => b.n - a.n || a.v.vendor_name.localeCompare(b.v.vendor_name));
    return vs.map(({ v, n }) => ({ value: v.id, label: vendorLabel(v, n) }));
  }, [lk, indentMats]); // eslint-disable-line react-hooks/exhaustive-deps
  const vendor = (lk?.vendors || []).find((v) => v.id === f.vendor_id);
  const mapped = !!vendor && (vendor.material_ids || []).length > 0;
  const notSupplied = (l) => mapped && !!l.material_id && !(vendor.material_ids || []).includes(l.material_id);

  const pickVendor = (vid) => {
    set('vendor_id')(vid);
    const v = (lk?.vendors || []).find((x) => x.id === vid);
    if (!id && v && (v.material_ids || []).length) {
      setLines((ls) => ls.map((l) => ({ ...l, on: !l.material_id || v.material_ids.includes(l.material_id) })));
    }
  };

  const priced = lines.map((l) => (l.on ? priceLine(num(l.quantity), num(l.rate), num(l.disc_percent), num(l.gst_percent)) : null));
  const t = totals(priced.filter(Boolean), num(f.freight_amount), num(f.additional_charges));
  const resend = orig?.status === 'REJECTED';

  /* ------------------------------------------------ new quotation (vendor-first) */
  const vendorList = lk?.vendors || [];
  const vById = (vid) => vendorList.find((v) => v.id === vid);
  const filled = blocks.filter((b) => b.vendor_id);
  const setBlock = (key, fn) => setBlocks((bs) => bs.map((b) => (b.key === key ? fn(b) : b)));
  const setItem = (key, lid, patch) => setBlock(key, (b) => ({ ...b, items: { ...b.items, [lid]: { ...b.items[lid], ...patch } } }));
  const setBTerm = (key, k) => (val) => setBlock(key, (b) => ({ ...b, terms: { ...b.terms, [k]: val } }));
  const addBlock = () => setBlocks((bs) => [...bs, newBlock(indent)]);
  const removeBlock = (key) => setBlocks((bs) => { const rest = bs.filter((b) => b.key !== key); return rest.length ? rest : [newBlock(indent)]; });
  const pickBlockVendor = (key, vid) => {
    const v = vById(vid);
    const mats = v?.material_ids || [];
    setBlock(key, (b) => ({
      ...b, vendor_id: vid,
      // tick only what the vendor supplies (when Vendor Master has his material list)
      items: mats.length
        ? Object.fromEntries(indent.lines.map((l) => [l.id, { ...b.items[l.id], on: !l.material_id || mats.includes(l.material_id) }]))
        : b.items,
    }));
  };
  const vendorOptsForBlock = (b) => {
    const used = blocks.filter((x) => x.key !== b.key).map((x) => x.vendor_id);
    return vendorList.filter((v) => !used.includes(v.id))
      .map((v) => ({ v, n: supplies(v) })).filter(({ n }) => !indentMats.length || n > 0)
      .sort((a, c) => c.n - a.n || a.v.vendor_name.localeCompare(c.v.vendor_name))
      .map(({ v, n }) => ({ value: v.id, label: vendorLabel(v, n) }));
  };
  const itemPrice = (it) => priceLine(num(it.quantity), num(it.rate), num(it.disc_percent), num(it.gst_percent));

  const saveNew = async () => {
      if (filled.length < 3) {
  const m = `Minimum 3 vendor quotations are required. You added ${filled.length}.`;
  setErr(m); popup(m); return;
}

    const e = {};
    if (!f.indent_id) e.indent = 'Select the indent';
    if (!filled.length) e.lines = 'Choose a vendor and enter his rates';
    filled.forEach((b) => {
      const on = indent.lines.filter((l) => b.items[l.id]?.on);
      if (!on.length) e[`${b.key}x`] = 'Tick at least one item this vendor quoted for';
      on.forEach((l) => {
        const it = b.items[l.id];
        const k = `${b.key}-${l.id}`;
        if (!(num(it.quantity) > 0)) e[`${k}q`] = 'Enter the quantity';
        else if (num(it.quantity) > Number(l.required_qty) + 0.0005) e[`${k}q`] = `Max ${l.required_qty} (indent quantity)`;
        if (!(num(it.rate) > 0)) e[`${k}r`] = 'Enter the rate';
        if (num(it.disc_percent) > 100) e[`${k}d`] = 'Max 100';
        if (num(it.gst_percent) > 100) e[`${k}g`] = 'Max 100';
      });
      const dd = b.terms.delivery_days;
      if (dd && !/^\d{1,3}$/.test(String(dd))) e[`${b.key}dd`] = 'Whole days (0 - 365)';
    });
    setErrors(e);
    if (Object.keys(e).length) { setErr('Correct the highlighted fields'); return; }
    setSaving(true); setErr('');
    const done = [];
    let last = null;
        const failed = [];

    for (const b of filled) {
      const tm = b.terms;
      const body = { indent_id: f.indent_id, vendor_id: b.vendor_id, quotation_date: qdate, ...tm, delivery_days: tm.delivery_days === '' ? undefined : tm.delivery_days,
        lines: indent.lines.filter((l) => b.items[l.id]?.on).map((l) => {
          const it = b.items[l.id];
          return { indent_detail_id: l.id, quantity: it.quantity, rate: it.rate, disc_percent: it.disc_percent || 0, gst_percent: it.gst_percent || 0, remark: it.remark };
        }) };
      try { last = (await api.post('/purchase/quotations', body)).data.data; done.push(b.vendor_id); }
      catch (x) {
        // vendors already saved are taken out of the form, so pressing Save again never makes a duplicate
        if (done.length) setBlocks((bs) => { const rest = bs.filter((y) => !done.includes(y.vendor_id)); return rest.length ? rest : [newBlock(indent)]; });
        setErr(`${done.length ? `${done.length} quotation(s) already saved. ` : ''}${vById(b.vendor_id)?.vendor_name || 'Vendor'}: ${errMsg(x)}`);
        setSaving(false);
        return;
      }
        if (b.file) {
        try { await uploadDoc('quotation', last.id, b.file); }
       catch (x) { failed.push(`${vById(b.vendor_id)?.vendor_name}: ${errMsg(x)}`); }
      }

    }
    setSaving(false);
        if (failed.length) popup(`Quotation saved, but the file upload failed for: ${failed.join(', ')}`);

    onSaved && onSaved({ ...last, count: filled.length });
  };

  const save = async () => {
    if (!id) return saveNew();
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
      const r = await api.put(`/purchase/quotations/${id}`, body);
        if (editFile) {
  try { await uploadDoc('quotation', id, editFile); }
  catch (x) { popup(`Saved, but the file upload failed: ${errMsg(x)}`); }
}

      setSaving(false);
      onSaved && onSaved(r.data.data);
    } catch (x) { setErr(errMsg(x)); setSaving(false); }
  };

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="file-document-multiple-outline" maxWidth={780}
      title={resend ? `Edit & resend ${orig.quotation_no}` : id ? 'Edit Quotation' : 'Add Vendor Quotation'}
      subtitle={indent ? `${indent.indent_no} · ${indent.department}${resend ? ` · will be revision ${orig.revision + 1}` : ''}` : 'Rates offered by a vendor for an indent'}
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} disabled={!indent} icon={resend ? 'send' : 'check'}
        label={resend ? 'Update & send again' : id ? 'Save Quotation' : filled.length > 1 ? `Add ${filled.length} Quotations` : 'Add Quotation'} />}>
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

        {!id && !!indent && (
          <>
            <FormRow>
              <DateField label="Quotation date *" value={qdate} onChangeText={setQdate} />
              <View />
            </FormRow>
            <Label style={{ marginTop: 6 }}>VENDORS & RATES</Label>
            <Text style={{ color: COLORS.grey, fontSize: 12.5, fontWeight: '600', marginBottom: 8 }}>
              Choose a vendor and enter his rate for each item. Use "Add vendor" to get rates for the same items from another vendor. Each vendor is saved as his own quotation.
            </Text>

            {blocks.map((b, bi) => {
              const v = vById(b.vendor_id) || {};
              const vm = !!b.vendor_id && (v.material_ids || []).length > 0;
              const pr = indent.lines.map((l) => (b.items[l.id]?.on ? itemPrice(b.items[l.id]) : null)).filter(Boolean);
              const tt = totals(pr, num(b.terms.freight_amount), num(b.terms.additional_charges));
              return (
                <View key={b.key} style={{ borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 14, padding: 12, marginBottom: 10, backgroundColor: '#fff' }}>
                  <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
                    <View style={{ flex: 1 }}>
                      <SelectField label={`Vendor ${bi + 1}${bi === 0 ? ' *' : ''}`} value={b.vendor_id} options={vendorOptsForBlock(b)} onChange={(vid) => pickBlockVendor(b.key, vid)} />
                    </View>
                    {(blocks.length > 1 || !!b.vendor_id) && (
                      <Pressable onPress={() => removeBlock(b.key)} hitSlop={8} style={{ marginLeft: 10, marginTop: 16 }} accessibilityLabel="Remove this vendor">
                        <MCI name="close-circle-outline" size={22} color={COLORS.danger} />
                      </Pressable>
                    )}
                  </View>

                  {!!b.vendor_id && (
                    <>
                      <Text style={{ color: COLORS.grey, fontSize: 12.5, marginTop: -2, marginBottom: 8 }}>{[v.contact_person, v.mobile, v.email].filter(Boolean).join('  ·  ')}</Text>
                      {!v.email && <InfoBox text={`${v.vendor_name} has no e-mail address in Vendor Master. The award e-mail cannot be sent until it is added.`} />}

                      {indent.lines.map((l, i) => {
                        const it = b.items[l.id] || newItem(l);
                        const k = `${b.key}-${l.id}`;
                        const off = vm && !!l.material_id && !(v.material_ids || []).includes(l.material_id);
                        const p = it.on ? itemPrice(it) : null;
                        return (
                          <LineCard key={l.id} index={i} title={l.material_description} dim={!it.on || off}
                            subtitle={`Indent needs ${qtyText(l.required_qty, l.material_units)}${l.specification ? ` · ${l.specification}` : ''}${off ? ' · not in this vendor\'s material list' : ''}`}>
                            <Pressable onPress={() => setItem(b.key, l.id, { on: !it.on })} style={{ flexDirection: 'row', alignItems: 'center', marginTop: -4, marginBottom: 8 }}
                              accessibilityRole="checkbox" accessibilityState={{ checked: it.on }}>
                              <MCI name={it.on ? 'checkbox-marked' : 'checkbox-blank-outline'} size={21} color={it.on ? COLORS.primary : COLORS.grey} />
                              <Text style={{ marginLeft: 8, fontWeight: '700', color: COLORS.textSoft }}>Vendor quoted for this item</Text>
                            </Pressable>
                            {it.on && (
                              <>
                                <FormRow>
                                  <FormField label={`Quantity (${l.material_units || ''}) *`} value={it.quantity} onChangeText={() => {}} error={errors[`${k}q`]} {...LOCK} />
                                  <FormField label="Rate per unit (₹) *" numeric value={it.rate} onChangeText={(x) => setItem(b.key, l.id, { rate: x })} error={errors[`${k}r`]} />
                                  <FormField label="Discount %" numeric value={it.disc_percent} onChangeText={(x) => setItem(b.key, l.id, { disc_percent: x })} error={errors[`${k}d`]} />
                                  <FormField label="GST %" numeric value={it.gst_percent} onChangeText={(x) => setItem(b.key, l.id, { gst_percent: x })} error={errors[`${k}g`]} />
                                </FormRow>
                                <Text style={{ textAlign: 'right', fontWeight: '800', color: COLORS.text, marginTop: -4, marginBottom: 6 }}>Line total {money(p?.total)}</Text>
                              </>
                            )}
                          </LineCard>
                        );
                      })}
                      <ErrorBox text={errors[`${b.key}x`]} />

                      <FormRow>
                        <FormField label="Vendor quotation ref no" value={b.terms.vendor_ref_no} onChangeText={setBTerm(b.key, 'vendor_ref_no')} maxLength={50} />
                        <FormField label="Delivery days" digits value={b.terms.delivery_days} onChangeText={setBTerm(b.key, 'delivery_days')} hint="Days from the PO date" maxLength={3} error={errors[`${b.key}dd`]} />
                      </FormRow>
                      <FormRow>
                        <FormField label="Freight charges (₹)" numeric value={b.terms.freight_amount} onChangeText={setBTerm(b.key, 'freight_amount')} />
                        <FormField label="Other charges (₹)" numeric value={b.terms.additional_charges} onChangeText={setBTerm(b.key, 'additional_charges')} hint="Loading, packing ..." />
                        <FormField label="Charges note" value={b.terms.charges_note} onChangeText={setBTerm(b.key, 'charges_note')} maxLength={150} />
                      </FormRow>
                      <TermsPicker value={b.terms.standard_terms} onChange={setBTerm(b.key, 'standard_terms')}
                        other={b.terms.additional_terms} onOtherChange={setBTerm(b.key, 'additional_terms')} />
                      <FormField label="Remarks" value={b.terms.remarks} onChangeText={setBTerm(b.key, 'remarks')} maxLength={255} />
                       <FilePickField label="Vendor quotation file (PDF / image)" value={b.file}
  onChange={(x) => setBlock(b.key, (y) => ({ ...y, file: x }))} />

                      <TotalsBox rows={[
                        { label: 'Taxable value', value: tt.sub }, { label: 'GST', value: tt.gst },
                        num(b.terms.freight_amount) > 0 && { label: 'Freight', value: num(b.terms.freight_amount) },
                        num(b.terms.additional_charges) > 0 && { label: 'Other charges', value: num(b.terms.additional_charges) },
                        { label: `${v.vendor_name} total`, value: tt.total, grand: true },
                      ]} />
                    </>
                  )}
                </View>
              );
            })}

            {blocks.length < vendorList.length && !!blocks[blocks.length - 1]?.vendor_id && (
              <Pressable onPress={addBlock} style={{ flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderStyle: 'dashed', borderColor: '#C4B5FD', marginTop: 2 }}>
                <MCI name="plus" size={16} color="#6D28D9" /><Text style={{ marginLeft: 4, fontWeight: '800', fontSize: 12.5, color: '#6D28D9' }}>Add vendor</Text>
              </Pressable>
            )}
            <ErrorBox text={errors.lines} />
          </>
        )}

        {!!id && (
          <>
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
              <FormField label="Delivery days" digits value={f.delivery_days || ''} onChangeText={set('delivery_days')} hint="Days from the PO date" maxLength={3} error={errors.delivery_days} />
            </FormRow>
            <FormRow>
              <FormField label="Freight charges (₹)" numeric value={f.freight_amount || ''} onChangeText={set('freight_amount')} />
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
                            <FormField label={`Quantity (${l.unit || ''}) *`} value={l.quantity} onChangeText={() => {}} error={errors[`q${i}`]} {...LOCK} />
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
                  <FormField label="Other charges (₹)" numeric value={f.additional_charges || ''} onChangeText={set('additional_charges')} hint="Loading, packing ..." />
                  <FormField label="Charges note" value={f.charges_note || ''} onChangeText={set('charges_note')} maxLength={150} />
                </FormRow>
                <TotalsBox rows={[
                  { label: 'Taxable value', value: t.sub },
                  { label: 'GST', value: t.gst },
                  num(f.freight_amount) > 0 && { label: 'Freight', value: num(f.freight_amount) },
                  num(f.additional_charges) > 0 && { label: 'Other charges', value: num(f.additional_charges) },
                  resend && { label: `Rejected total (rev ${orig.revision})`, value: orig.total_amount, color: COLORS.grey },
                  { label: 'Quotation total', value: t.total, grand: true },
                ]} />
              </>
            )}
            <TermsPicker value={f.standard_terms} onChange={set('standard_terms')}
              other={f.additional_terms} onOtherChange={set('additional_terms')} />
            <FormField label="Remarks" value={f.remarks || ''} onChangeText={set('remarks')} maxLength={255} />
              <DocList type="quotation" id={id} />
<FilePickField label="Add a new file (PDF / image)" value={editFile} onChange={setEditFile} />

          </>
        )}
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}