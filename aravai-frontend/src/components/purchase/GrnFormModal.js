import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Text } from 'react-native-paper';
import api, { errMsg } from '../../api';
import ModalShell from '../ModalShell';
import FormField from '../FormField';
import FormRow from '../FormRow';
import SelectField from '../SelectField';
import DateField from '../DateField';
import useOptions from '../../hooks/useOptions';
import { ErrorBox, ModalFooter, Label, InfoBox, todayStr } from '../FormBits';
import { LineCard, TotalsBox } from './FormParts';
import { num, qtyText } from '../../purchase';
import { COLORS, money } from '../../theme';
import FilePickField, { uploadDoc } from '../FilePickField';

const isBox = (u) => /box|carton|case/i.test(String(u || ''));
const isCount = (u) => /^(pcs|pc|nos|no|pkt|pkts|packet|packets|piece|pieces|unit|units)\.?$/i.test(String(u || '').trim());

// Goods Receipt Note against an approved PO. received = accepted + rejected. Part deliveries = several GRNs.
// Raw material POs: the accepted quantity is added to Material Stock.
// Pack cover lines (material type COVER, stocked in KG): the number of covers (pcs) is entered here and kept next to the kg balance.
export default function GrnFormModal({ visible, poId, onDismiss, onSaved }) {
  const orders = useOptions('/purchase/orders', { receivable: 'true' }, (p) => ({ value: p.id, label: `${p.po_number} · ${p.vendor_name} · ${p.indent_no}` }), visible && !poId);
  const [f, setF] = useState({});
  const [po, setPo] = useState(null);
  const [lines, setLines] = useState([]);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [invoiceFile, setInvoiceFile] = useState(null);
  const [err, setErr] = useState('');
  const lock = useRef(false); // one tap = one GRN = one stock inward
  const set = (k) => (val) => setF((p) => ({ ...p, [k]: val }));
  const setLine = (i, k) => (val) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: val } : l)));

  const loadPo = async (id) => {
    setPo(null); setLines([]);
    if (!id) return;
    try {
      const p = (await api.get(`/purchase/orders/${id}`)).data.data;
      setPo(p);
      setLines(p.lines.map((l) => ({ po_detail_id: l.id, name: l.material_description, unit: l.unit, ordered: l.ordered_qty, accepted_before: l.accepted_qty,
        pending: l.pending_qty, unit_cost: l.unit_cost, po_rate: l.rate, direct: l.direct_fg, box_count: '',
        pcs_per_box: l.direct_fg && isBox(l.unit) ? String(l.direct_fg.packs_per_unit) : '', received_qty: '', accepted_qty: '', remarks: '',
        cover: !!l.is_cover, cover_pcs: '',lab_results: l.lab_results || [] })));
    } catch (x) { setErr(errMsg(x)); }
  };

  useEffect(() => {
    if (!visible) return;
    setErrors({}); setErr(''); setSaving(false); lock.current = false;
    setInvoiceFile(null);
    setF({ po_id: poId || null, grn_date: todayStr(), invoice_no: '', invoice_date: '', challan_no: '', vehicle_no: '', remarks: '' });
    if (poId) loadPo(poId); else { setPo(null); setLines([]); }
  }, [visible, poId]); // eslint-disable-line react-hooks/exhaustive-deps

  // PO in pcs: boxes x pcs per box fills the received quantity
  const setBox = (i, k) => (val) => setLines((ls) => ls.map((l, j) => {
    if (j !== i) return l;
    const n = { ...l, [k]: val };
    if (!isBox(l.unit) && num(n.box_count) > 0 && num(n.pcs_per_box) > 0) n.received_qty = String(num(n.box_count) * num(n.pcs_per_box));
    return n;
  }));
  const packs = (l) => Math.floor(acc(l) * (isBox(l.unit) && num(l.pcs_per_box) > 0 ? num(l.pcs_per_box) : l.direct.packs_per_unit) + 0.001);
  const acc = (l) => (l.accepted_qty === '' ? num(l.received_qty) : num(l.accepted_qty));
  const value = lines.reduce((s, l) => s + acc(l) * l.unit_cost, 0);
  const raw = po?.indent_type === 'RAW_MATERIAL';

  const save = async () => {
    if (lock.current) return;
    const e = {};
    if (!f.po_id) e.po = 'Select the purchase order';
    if (!f.invoice_no?.trim() && !f.challan_no?.trim()) e.invoice = 'Enter the invoice no or the challan no';
    let any = false;
    lines.forEach((l, i) => {
      const r = num(l.received_qty);
      const a = acc(l);
      if (r > 0) any = true;
      if (r > l.pending + 0.0005) e[`r${i}`] = `Only ${l.pending} pending on the PO`;
      if (a > r + 0.0005) e[`a${i}`] = 'More than received';
      else if (a > l.pending + 0.0005) e[`a${i}`] = `Only ${l.pending} pending`;
      if (l.cover && a > 0 && !(num(l.cover_pcs) > 0)) e[`c${i}`] = 'Enter the number of covers';
    });
    if (!any) e.lines = 'Enter the received quantity of at least one item';
    setErrors(e);
    if (Object.keys(e).length) return;
    lock.current = true; setSaving(true); setErr('');
    const body = { ...f, lines: lines.filter((l) => num(l.received_qty) > 0).map((l) => ({ po_detail_id: l.po_detail_id, received_qty: l.received_qty, accepted_qty: l.accepted_qty === '' ? l.received_qty : l.accepted_qty, remarks: l.remarks,
      box_count: isBox(l.unit) ? (l.direct ? Math.floor(num(l.received_qty)) || '' : '') : l.box_count, pcs_per_box: l.pcs_per_box,
      cover_pcs: l.cover ? l.cover_pcs : undefined })) };
    try {
      const r = await api.post('/purchase/grns', body);
      try {
  const grnId = r.data.data.id;
  if (invoiceFile) await uploadDoc('grn_invoice', grnId, invoiceFile);
  if (lines.some((l) => l.file)) {
    const saved = (await api.get(`/purchase/grns/${grnId}`)).data.data.lines;
    for (const s of saved) {
      const file = lines.find((l) => l.po_detail_id === s.po_detail_id)?.file;
      if (file) await uploadDoc('grn_item', s.id, file);
    }
  }
} catch (x) { window.alert(`GRN saved, but a file upload failed: ${errMsg(x)}`); }
      setSaving(false); lock.current = false;
      onSaved && onSaved(r.data.data);
    } catch (x) { setErr(errMsg(x)); setSaving(false); lock.current = false; }
  };

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="truck-check-outline" maxWidth={760}
      title="Receive Goods (GRN)" subtitle={po ? `${po.po_number} · ${po.vendor_name}` : 'Record what the vendor delivered'}
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} disabled={!po} label="Save GRN" />}>
      <View>
        {!poId && <SelectField label="Purchase order *" value={f.po_id} options={orders} onChange={(id) => { set('po_id')(id); loadPo(id); }} error={errors.po} />}
        {!poId && !orders.length && <InfoBox text="No approved purchase order is waiting for delivery." />}
        {!!po && (raw
          ? <InfoBox tone="ok" text="Accepted quantity will be added to Material Stock automatically. Linked Semiya / Asafoetida items go straight to Finished Goods." />
          : <InfoBox text="Machine / other purchase: recorded only, Material Stock is not changed." />)}
        <FormRow>
          <DateField floating label="Receipt date *" value={f.grn_date} onChangeText={set('grn_date')} min={po?.po_date} />
          <FormField label="Vehicle no" value={f.vehicle_no || ''} onChangeText={set('vehicle_no')} maxLength={30} />
        </FormRow>
        <FormRow>
          <FormField label="Invoice no" value={f.invoice_no || ''} onChangeText={set('invoice_no')} error={errors.invoice} maxLength={50} />
          <DateField floating label="Invoice date" value={f.invoice_date} onChangeText={set('invoice_date')} />
          <FormField label="Delivery challan no" value={f.challan_no || ''} onChangeText={set('challan_no')} maxLength={50} />
        </FormRow>

<FilePickField label="Invoice file (PDF / image)" value={invoiceFile} onChange={setInvoiceFile} />
        {!!po && (
          <>
            <Label style={{ marginTop: 6 }}>ITEMS RECEIVED</Label>
            {lines.map((l, i) => {
              const rej = Math.max(num(l.received_qty) - acc(l), 0);
              return (
                <LineCard key={l.po_detail_id} index={i} title={l.name} dim={l.pending <= 0}
                  subtitle={`Ordered ${qtyText(l.ordered, l.unit)} · accepted so far ${qtyText(l.accepted_before, l.unit)} · pending ${qtyText(l.pending, l.unit)}`}>
                  {l.pending <= 0 ? <Text style={{ color: COLORS.ok, fontWeight: '700', marginBottom: 10 }}>Fully received</Text> : (
                    <>
                      {!!l.direct && !isBox(l.unit) && isCount(l.unit) && (
                        <FormRow>
                          <FormField label="No of boxes" digits value={l.box_count} onChangeText={setBox(i, 'box_count')} />
                          <FormField label="Pcs in one box" digits value={l.pcs_per_box} onChangeText={setBox(i, 'pcs_per_box')} hint="Boxes x pcs fills Received" />
                        </FormRow>
                      )}
                      {!!l.direct && isBox(l.unit) && (
                        <FormField label="Pcs in one box" digits value={l.pcs_per_box} onChangeText={setLine(i, 'pcs_per_box')} hint="Received = number of boxes" />
                      )}
                      <FormRow>
                        <FormField label={`Received (${l.unit || ''})`} numeric value={l.received_qty} onChangeText={setLine(i, 'received_qty')} error={errors[`r${i}`]} />
                        <FormField label="Accepted" numeric value={l.accepted_qty} onChangeText={setLine(i, 'accepted_qty')} error={errors[`a${i}`]} hint="Same as received if empty" />
                        <FormField label="Rejected / damaged" value={rej ? String(Math.round(rej * 1000) / 1000) : ''} editable={false} onChangeText={() => {}} hint="Received - accepted" />
                      </FormRow>
                      {l.cover && (
                        <FormRow>
                          <FormField label="No. of covers (pcs) *" digits value={l.cover_pcs} onChangeText={setLine(i, 'cover_pcs')} error={errors[`c${i}`]}
                            hint="Pieces in the accepted quantity" />
                        </FormRow>
                      )}
                    {(l.lab_results || []).map((t) => (
  <FormField key={t.label} label={`${t.label} (lab test)`} value={t.value} editable={false} onChangeText={() => {}} />
))}

<FilePickField label="Material image" types={['image/jpeg', 'image/png']} value={l.file} onChange={setLine(i, 'file')} />
                      <FormField label="Remarks" value={l.remarks} onChangeText={setLine(i, 'remarks')} maxLength={255} />
                      <View style={{ backgroundColor: COLORS.surface2, borderRadius: 10, borderWidth: 1, borderColor: COLORS.line, padding: 10, marginBottom: 6 }}>
                        <Text style={{ fontSize: 12.5, color: COLORS.textSoft, fontWeight: '600' }}>{`PO rate ${money(l.po_rate)} · GRN unit cost ${money(l.unit_cost)} (net, incl. GST)`}</Text>
                        {acc(l) > 0 && (
                          <Text style={{ fontSize: 12.5, color: COLORS.text, fontWeight: '700', marginTop: 4 }}>
                            {l.direct ? `To Finished Goods: ${packs(l)} pcs of ${l.direct.product_name} ${l.direct.packing_size_label}` : raw ? `Stock inward: ${qtyText(acc(l), l.unit)} at ${money(l.unit_cost)} = ${money(Math.round(acc(l) * l.unit_cost * 100) / 100)}` : `Purchase value: ${qtyText(acc(l), l.unit)} × ${money(l.unit_cost)} = ${money(Math.round(acc(l) * l.unit_cost * 100) / 100)}`}
                          </Text>
                        )}
                      </View>
                    </>
                  )}
                </LineCard>
              );
            })}
            <ErrorBox text={errors.lines} />
            <TotalsBox rows={[{ label: 'Total purchase value of accepted goods (incl. GST)', value: Math.round(value * 100) / 100, grand: true }]} />
          </>
        )}
        <FormField label="Remarks" value={f.remarks || ''} onChangeText={set('remarks')} maxLength={255} />
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}