import React, { useEffect, useRef, useState } from 'react';
import { View, Pressable } from 'react-native';
import { Text } from 'react-native-paper';
import api from '../../api';
import PageToolbar from '../../components/PageToolbar';
import ModalShell from '../../components/ModalShell';
import FormField from '../../components/FormField';
import FormRow from '../../components/FormRow';
import SelectField from '../../components/SelectField';
import DateField from '../../components/DateField';
import Badge from '../../components/Badge';
import DataTable, { CellMain } from '../../components/ui/DataTable';
import { ErrorBox, ModalFooter } from '../../components/FormBits';
import { KpiRow, ActBtn, ProcessFgTab } from '../../components/jobwork/JwParts';
import { todayStr, DATE_RE } from '../../productionUtils';
import { JW_API, day, n0, r3, newRef, labelStatusOf, useJwList, useJwLookups, useSaver, useSearch } from '../../jobwork';
import { COLORS, fmt } from '../../theme';

/* ASAFOETIDA (the vendor gives READY-FILLED packs; we only put our company name sticker on them)
 *   Receive Ready-filled | Label Status | Asafoetida Finished Goods
 * No empty covers and no vendor filling here. Every call goes to /job-work/asafoetida/... so it never mixes with Semiya. */
const API = JW_API.asafoetida;
const EMPTY_LK = { vendors: [], products: [] };
const hint = { color: COLORS.grey, fontSize: 12.5, marginBottom: 6 };
const warnHint = { color: COLORS.warn, fontSize: 12.5, fontWeight: '600', marginBottom: 6 };

const statusBadge = (r) => { const s = labelStatusOf(r.label_status); return <Badge tone={s.tone} text={s.label} />; };

// the same four numbers everywhere: received / pending label / completed / rejected
const totals = (items) => {
  const sum = (f) => items.reduce((a, r) => a + n0(r[f]), 0);
  return { received: sum('received_qty'), pending: sum('pending_qty'), completed: sum('completed_qty'), rejected: sum('rejected_qty') };
};
const kpis = (t) => [
  ['package-variant-closed-plus', COLORS.info, fmt(t.received), 'Received'],
  ['label-outline', COLORS.warn, fmt(t.pending), 'Pending label'],
  ['check-circle-outline', COLORS.green, fmt(t.completed), 'Completed (in FG)'],
  ['close-circle-outline', COLORS.danger, fmt(t.rejected), 'Rejected'],
];
const qtyCols = [
  { key: 'received_boxes', title: 'Boxes', flex: 0.6, align: 'right', sort: (r) => n0(r.received_boxes), render: (r) => (r.received_boxes ? fmt(r.received_boxes) : '-') },
  { key: 'received_qty', title: 'Received (nos)', flex: 0.9, align: 'right', strong: true, sort: (r) => n0(r.received_qty), render: (r) => fmt(r.received_qty) },
  { key: 'pending_qty', title: 'Pending label', flex: 0.9, align: 'right', sort: (r) => n0(r.pending_qty), color: (r) => (n0(r.pending_qty) > 0 ? COLORS.warn : COLORS.textSoft), render: (r) => fmt(r.pending_qty) },
  { key: 'completed_qty', title: 'Completed', flex: 0.8, align: 'right', sort: (r) => n0(r.completed_qty), color: (r) => (n0(r.completed_qty) > 0 ? COLORS.ok : COLORS.textSoft), render: (r) => fmt(r.completed_qty) },
  { key: 'rejected_qty', title: 'Rejected', flex: 0.8, align: 'right', sort: (r) => n0(r.rejected_qty), color: (r) => (n0(r.rejected_qty) > 0 ? COLORS.danger : COLORS.textSoft), render: (r) => fmt(r.rejected_qty) },
];
const rowMeta = (r) => [
  { icon: 'label-outline', text: `Pending ${fmt(r.pending_qty)} · Completed ${fmt(r.completed_qty)} · Rejected ${fmt(r.rejected_qty)}` },
  r.label_name ? { icon: 'sticker-text-outline', text: r.label_name } : null,
];

/* ---------------- 1. Receive ready-filled products ---------------- */
function ReceiveModal({ visible, onDismiss, onSaved }) {
  const blank = () => ({ vendor_id: null, product_id: null, packing_rate_id: null, received_boxes: '', received_qty: '', receipt_date: todayStr(), reference_no: '', label_name: '', label_details: '', remarks: '' });
  const [f, setF] = useState(blank());
  const [errs, setErrs] = useState({});
  const ref = useRef('');
  const { saving, err, setErr, run } = useSaver();
  const { lk, err: lkErr } = useJwLookups(API, visible, EMPTY_LK);
  const set = (k) => (x) => { setF((p) => ({ ...p, [k]: x })); setErrs((p) => (p[k] ? { ...p, [k]: undefined } : p)); };
  useEffect(() => { if (visible) { setF(blank()); setErrs({}); setErr(''); ref.current = newRef('arec'); } }, [visible]); // eslint-disable-line
  const product = lk.products.find((p) => p.id === f.product_id);
  const packs = ((product && product.packs) || []).map((k) => ({ value: k.id, label: k.packing_size_label }));
  const packLabel = ((packs.find((k) => k.value === f.packing_rate_id)) || {}).label || '';
  const pickProduct = (id) => {
    const p = lk.products.find((x) => x.id === id);
    const one = p && p.packs && p.packs.length === 1 ? p.packs[0].id : null;
    setF((x) => ({ ...x, product_id: id, packing_rate_id: one }));
    setErrs((x) => ({ ...x, product_id: undefined, packing_rate_id: undefined }));
  };
  const save = () => {
    const e = {};
    if (!f.vendor_id) e.vendor_id = 'Select the vendor';
    if (!f.product_id) e.product_id = 'Select the product';
    else if (!f.packing_rate_id) e.packing_rate_id = 'Select the pack size';
    if (!(n0(f.received_boxes) > 0)) e.received_boxes = 'Enter the number of boxes';
    if (!(n0(f.received_qty) > 0)) e.received_qty = 'Enter the number of packs (nos)';
    if (!DATE_RE.test(f.receipt_date)) e.receipt_date = 'Use YYYY-MM-DD';
    if (!f.label_name.trim()) e.label_name = 'Enter the company name on the sticker / label';
    setErrs(e);
    if (Object.keys(e).length) return;
    run(async () => {
      const r = await api.post(`${API}/receipts`, { ...f, label_name: f.label_name.trim(), label_details: f.label_details.trim(), client_ref: ref.current });
      onSaved(`${r.data.data.receipt_no} · ${fmt(n0(f.received_boxes))} boxes (${fmt(n0(f.received_qty))} packs) received, label pending`);
    });
  };
  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="package-variant-closed-plus" maxWidth={600}
      title="Receive Ready-filled Asafoetida" subtitle="Packs come filled from the vendor. They reach Finished Goods only after our label is applied"
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} label="Save Receipt" />}>
      <View>
        <SelectField label="Vendor *" value={f.vendor_id} options={lk.vendors.map((v) => ({ value: v.id, label: v.vendor_name }))} onChange={set('vendor_id')} error={errs.vendor_id} />
        <SelectField label="Asafoetida product *" value={f.product_id} options={lk.products.map((p) => ({ value: p.id, label: p.product_name }))} onChange={pickProduct} error={errs.product_id} />
        {!lk.products.length && !lkErr && <Text style={warnHint}>No Asafoetida product with a pack size found. Add it in Product & MRP first.</Text>}
        <FormRow>
          <SelectField label="Pack size *" value={f.packing_rate_id} options={packs} onChange={set('packing_rate_id')} error={errs.packing_rate_id} disabled={!f.product_id} />
          <DateField label="Date *" value={f.receipt_date} onChangeText={set('receipt_date')} error={errs.receipt_date} />
        </FormRow>
        <FormRow>
          <FormField label="Boxes received *" digits value={f.received_boxes} onChangeText={set('received_boxes')} error={errs.received_boxes} />
          <FormField label="Total packs (nos) *" digits value={f.received_qty} onChangeText={set('received_qty')} error={errs.received_qty} />
        </FormRow>
        {n0(f.received_boxes) > 0 && n0(f.received_qty) > 0 && <Text style={hint}>{`${fmt(n0(f.received_boxes))} boxes = ${fmt(n0(f.received_qty))} packs${packLabel ? ` of ${packLabel}` : ''} (${fmt(Math.round((n0(f.received_qty) / n0(f.received_boxes)) * 100) / 100)} packs per box)`}</Text>}
        <FormField label="Challan / reference no" value={f.reference_no} onChangeText={set('reference_no')} maxLength={60} />
        <FormField label="Company name on sticker / label *" value={f.label_name} onChangeText={set('label_name')} error={errs.label_name} maxLength={120} />
        <FormField label="Label details" value={f.label_details} onChangeText={set('label_details')} maxLength={255} hint="Sticker type, size, batch / MRP print etc." />
        <FormField label="Remarks" value={f.remarks} onChangeText={set('remarks')} maxLength={255} />
        <ErrorBox text={err || lkErr} />
      </View>
    </ModalShell>
  );
}

export function ReceiveReadyTab({ canAdd, onToast }) {
  const { data, loading, err, reload } = useJwList(`${API}/receipts`);
  const [add, setAdd] = useState(false);
  const items = data.items || [];
  const { search, setSearch, shown } = useSearch(items, (r) => `${r.receipt_no} ${r.vendor_name} ${r.product_name} ${r.packing_size_label} ${r.reference_no || ''} ${r.label_name || ''}`);
  const columns = [
    { key: 'receipt_no', title: 'No / Date', flex: 1, render: (r) => <CellMain title={r.receipt_no} sub={day(r.receipt_date)} icon="package-variant-closed-plus" /> },
    { key: 'vendor_name', title: 'Vendor', flex: 1.2, render: (r) => r.vendor_name },
    { key: 'product_name', title: 'Product · pack', flex: 1.6, render: (r) => <CellMain title={r.product_name} sub={r.packing_size_label} /> },
    ...qtyCols,
    { key: 'label_status', title: 'Label', flex: 1, sort: false, render: statusBadge },
  ];
  return (
    <View style={{ flex: 1 }}>
      <PageToolbar icon="package-variant-closed-plus" title="Receive Ready-filled Asafoetida" desc={`${items.length} receipts · packs filled by the vendor, labelled by us`}
        search={search} onSearch={setSearch} placeholder="Search vendor / product / no" addLabel="Receive Products" onAdd={canAdd ? () => setAdd(true) : null}>
        <KpiRow cards={kpis(totals(items))} />
      </PageToolbar>
      <DataTable columns={columns} data={shown} noun="receipt" loading={loading} error={err} onRetry={reload}
        emptyIcon="package-variant-closed-plus" emptyTitle={search ? 'No match' : 'Nothing received yet'} emptyMessage={search ? 'Try another name.' : 'Press "Receive Products" when the vendor delivers ready-filled packs.'}
        card={(r) => ({ icon: 'package-variant-closed-plus', title: `${r.product_name} · ${r.packing_size_label}`, subtitle: `${r.receipt_no} · ${r.vendor_name} · ${day(r.receipt_date)}`,
          right: `${fmt(r.received_qty)} packs`, rightSub: r.received_boxes ? `${fmt(r.received_boxes)} boxes received` : 'received', meta: rowMeta(r), badges: [statusBadge(r)] })} />
      <ReceiveModal visible={add} onDismiss={() => setAdd(false)} onSaved={(m) => { setAdd(false); onToast(m); reload(); }} />
    </View>
  );
}

/* ---------------- 2. Label status ---------------- */
function LabelModal({ row, onDismiss, onSaved }) {
  const blank = () => ({ entry_date: todayStr(), completed_qty: '', rejected_qty: '', remarks: '' });
  const [f, setF] = useState(blank());
  const [errs, setErrs] = useState({});
  const ref = useRef('');
  const { saving, err, setErr, run } = useSaver();
  const set = (k) => (x) => { setF((p) => ({ ...p, [k]: x })); setErrs((p) => (p[k] ? { ...p, [k]: undefined } : p)); };
  useEffect(() => { if (row) { setF(blank()); setErrs({}); setErr(''); ref.current = newRef('albl'); } }, [row]); // eslint-disable-line
  const pending = row ? n0(row.pending_qty) : 0;
  const done = n0(f.completed_qty);
  const rej = n0(f.rejected_qty);
  const save = () => {
    const e = {};
    if (!DATE_RE.test(f.entry_date)) e.entry_date = 'Use YYYY-MM-DD';
    if (!done && !rej) e.completed_qty = 'Enter the labelled or rejected quantity';
    else if (done + rej > pending + 0.0005) e.completed_qty = `Completed + rejected (${fmt(done + rej)}) is more than the ${fmt(pending)} pending`;
    setErrs(e);
    if (Object.keys(e).length) return;
    run(async () => {
      const r = await api.post(`${API}/receipts/${row.id}/labels`, { ...f, client_ref: ref.current });
      const d = r.data.data;
      onSaved(`${fmt(d.completed_qty)} labelled packs added to Finished Goods${d.rejected_qty ? ` · ${fmt(d.rejected_qty)} rejected` : ''}`);
    });
  };
  return (
    <ModalShell visible={!!row} onDismiss={onDismiss} busy={saving} icon="label-outline" maxWidth={560}
      title="Update Labelling" subtitle={row ? `${row.receipt_no} · ${row.product_name} ${row.packing_size_label}` : ''}
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} label="Save Labelling" />}>
      <View>
        {!!row && (
          <View style={{ flexDirection: 'row', borderWidth: 1, borderColor: COLORS.border, borderRadius: 10, backgroundColor: COLORS.surface2, marginBottom: 12 }}>
            {[['Received', row.received_qty, COLORS.text], ['Pending label', row.pending_qty, COLORS.warn], ['Completed', row.completed_qty, COLORS.ok], ['Rejected', row.rejected_qty, COLORS.danger]].map(([l, v, c], i) => (
              <View key={l} style={[{ flex: 1, paddingVertical: 10, paddingHorizontal: 10 }, i > 0 && { borderLeftWidth: 1, borderLeftColor: COLORS.border }]}>
                <Text style={{ fontSize: 11, fontWeight: '700', color: COLORS.grey }}>{l}</Text>
                <Text style={{ fontSize: 15, fontWeight: '800', marginTop: 3, color: c }}>{fmt(v)}</Text>
              </View>
            ))}
          </View>
        )}
        {!!row && !!row.label_name && <Text style={hint}>{`Label: ${row.label_name}${row.label_details ? ` · ${row.label_details}` : ''}`}</Text>}
        <DateField label="Date *" value={f.entry_date} onChangeText={set('entry_date')} error={errs.entry_date} />
        <FormRow>
          <FormField label="Label applied (accepted) *" digits value={f.completed_qty} onChangeText={set('completed_qty')} error={errs.completed_qty} hint="Added to Finished Goods" />
          <FormField label="Rejected" digits value={f.rejected_qty} onChangeText={set('rejected_qty')} hint="Torn / leaking / unusable" />
        </FormRow>
        <Text style={done + rej > pending ? warnHint : hint}>{`Pending after this entry: ${fmt(Math.max(r3(pending - done - rej), 0))}`}</Text>
        <FormField label="Remarks" value={f.remarks} onChangeText={set('remarks')} maxLength={255} />
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}

export function LabelStatusTab({ canAdd, onToast }) {
  const { data, loading, err, reload } = useJwList(`${API}/receipts`);
  const [filter, setFilter] = useState('open');
  const [row, setRow] = useState(null);
  const all = data.items || [];
  const base = filter === 'open' ? all.filter((r) => n0(r.pending_qty) > 0) : all;
  const { search, setSearch, shown } = useSearch(base, (r) => `${r.receipt_no} ${r.vendor_name} ${r.product_name} ${r.packing_size_label} ${r.label_name || ''}`);
  const act = (r) => (canAdd && n0(r.pending_qty) > 0 ? <ActBtn icon="label-percent-outline" label="Update labelling" onPress={() => setRow(r)} /> : null);
  const columns = [
    { key: 'receipt_no', title: 'Receipt', flex: 1, render: (r) => <CellMain title={r.receipt_no} sub={`${day(r.receipt_date)} · ${r.vendor_name}`} icon="label-outline" /> },
    { key: 'product_name', title: 'Product · pack', flex: 1.5, render: (r) => <CellMain title={r.product_name} sub={r.packing_size_label} /> },
    { key: 'label_name', title: 'Company label', flex: 1.3, render: (r) => <CellMain title={r.label_name || '-'} sub={r.label_details || undefined} /> },
    ...qtyCols,
    { key: 'label_status', title: 'Status', flex: 1, sort: false, render: statusBadge },
    { key: 'actions', title: '', flex: 1.5, align: 'right', sort: false, render: (r) => act(r) },
  ];
  const chips = (
    <View style={{ flexDirection: 'row', marginTop: 12 }}>
      {[['open', 'Label pending'], ['all', 'All receipts']].map(([k, label]) => {
        const on = filter === k;
        return (
          <Pressable key={k} onPress={() => setFilter(k)} accessibilityRole="tab" accessibilityState={{ selected: on }}
            style={{ paddingHorizontal: 14, height: 34, justifyContent: 'center', borderRadius: 999, marginRight: 8, borderWidth: 1, borderColor: on ? COLORS.primary : COLORS.border, backgroundColor: on ? COLORS.primarySoft : '#fff' }}>
            <Text style={{ fontSize: 13, fontWeight: '700', color: on ? COLORS.primary : COLORS.textSoft }}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
  return (
    <View style={{ flex: 1 }}>
      <PageToolbar icon="label-outline" title="Label Status" desc="Apply our company sticker to the received packs. Only labelled packs reach Finished Goods"
        search={search} onSearch={setSearch} placeholder="Search receipt / vendor / product">
        <KpiRow cards={kpis(totals(all))} />
        {chips}
      </PageToolbar>
      <DataTable columns={columns} data={shown} noun="receipt" loading={loading} error={err} onRetry={reload}
        emptyIcon="label-outline" emptyTitle={search ? 'No match' : filter === 'open' ? 'No packs waiting for a label' : 'Nothing received yet'}
        emptyMessage={search ? 'Try another name.' : 'Received packs that still need our label appear here.'}
        card={(r) => ({ icon: 'label-outline', title: `${r.product_name} · ${r.packing_size_label}`, subtitle: `${r.receipt_no} · ${r.vendor_name}`,
          right: `${fmt(r.pending_qty)} pending`, rightSub: `${fmt(r.received_qty)} received`,
          meta: [...rowMeta(r), act(r)], badges: [statusBadge(r)] })} />
      <LabelModal row={row} onDismiss={() => setRow(null)} onSaved={(m) => { setRow(null); onToast(m); reload(); }} />
    </View>
  );
}

/* ---------------- 3. Asafoetida finished goods ---------------- */
export function AsafoetidaFgTab() {
  return (
    <ProcessFgTab path={`${API}/finished-goods`} title="Asafoetida Finished Goods" receivedTitle="Labelled (added)"
      intro="Only labelled and accepted Asafoetida packs. This stock is available in Sales Orders, Invoices and Dispatch."
      extra={[{ key: 'pending_label', title: 'Pending label', field: 'pending_label', tone: 'warn' }, { key: 'rejected', title: 'Rejected', field: 'rejected', tone: 'danger' }]}
      extraCards={[{ icon: 'label-outline', tone: 'warn', field: 'pending_label', label: 'Pending label' }, { icon: 'close-circle-outline', tone: 'danger', field: 'rejected', label: 'Rejected' }]} />
  );
}
