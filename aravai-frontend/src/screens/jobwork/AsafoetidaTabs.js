import React, { useEffect, useRef, useState } from 'react';
import { View, Pressable } from 'react-native';
import { Text } from 'react-native-paper';
import api, { errMsg } from '../../api';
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

/* ASAFOETIDA: Indent -> Quotation -> PO -> GRN (Purchase screens) -> Label Status -> Finished Goods */
const API = JW_API.asafoetida;
const EMPTY_LK = { materials: [], packs: [] };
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
  { key: 'received_qty', title: 'Received (nos)', flex: 0.9, align: 'right', strong: true, sort: (r) => n0(r.received_qty), render: (r) => fmt(r.received_qty) },
  { key: 'pending_qty', title: 'Pending label', flex: 0.9, align: 'right', sort: (r) => n0(r.pending_qty), color: (r) => (n0(r.pending_qty) > 0 ? COLORS.warn : COLORS.textSoft), render: (r) => fmt(r.pending_qty) },
  { key: 'completed_qty', title: 'Completed', flex: 0.8, align: 'right', sort: (r) => n0(r.completed_qty), color: (r) => (n0(r.completed_qty) > 0 ? COLORS.ok : COLORS.textSoft), render: (r) => fmt(r.completed_qty) },
  { key: 'rejected_qty', title: 'Rejected', flex: 0.8, align: 'right', sort: (r) => n0(r.rejected_qty), color: (r) => (n0(r.rejected_qty) > 0 ? COLORS.danger : COLORS.textSoft), render: (r) => fmt(r.rejected_qty) },
];
const rowMeta = (r) => [
  { icon: 'label-outline', text: `Pending ${fmt(r.pending_qty)} · Completed ${fmt(r.completed_qty)} · Rejected ${fmt(r.rejected_qty)}` },
  r.label_name ? { icon: 'sticker-text-outline', text: r.label_name } : null,
];

/* ---------------- Link a purchased material to the pack it becomes ---------------- */
function LinkModal({ visible, onDismiss, onSaved }) {
  const blank = { material_id: null, packing_rate_id: null, packs_per_unit: '1' };
  const [f, setF] = useState(blank);
  const { saving, err, setErr, run } = useSaver();
  const { lk, err: lkErr } = useJwLookups(API, visible, EMPTY_LK);
  const set = (k) => (x) => setF((p) => ({ ...p, [k]: x }));
  useEffect(() => { if (visible) { setF(blank); setErr(''); } }, [visible]); // eslint-disable-line
  const mat = (lk.materials || []).find((m) => m.id === f.material_id);
  const save = () => {
    if (!f.material_id || !f.packing_rate_id || !(n0(f.packs_per_unit) > 0)) { setErr('Select the material, the pack and the packs per unit'); return; }
    run(async () => { await api.post(`${API}/materials`, f); onSaved('Material linked. Its GRN stock now shows in Label Status'); });
  };
  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="link-variant" maxWidth={560}
      title="Link Purchase Material" subtitle="Done once for each Asafoetida material"
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} label="Save Link" />}>
      <View>
        <SelectField label="Material (used in Indent / PO) *" value={f.material_id} options={(lk.materials || []).map((m) => ({ value: m.id, label: `${m.material_name}${m.unit ? ` (${m.unit})` : ''}` }))} onChange={set('material_id')} />
        <SelectField label="Finished Goods pack *" value={f.packing_rate_id} options={(lk.packs || []).map((p) => ({ value: p.id, label: `${p.product_name} ${p.packing_size_label}` }))} onChange={set('packing_rate_id')} />
        <FormField label={`Packs in 1 ${(mat && mat.unit) || 'unit'} *`} numeric value={f.packs_per_unit} onChangeText={set('packs_per_unit')} hint="PCS / NOS = 1. If you buy in BOX, type the packs in one box" />
        <ErrorBox text={err || lkErr} />
      </View>
    </ModalShell>
  );
}

/* ---------------- 1. Label status ---------------- */
function LabelModal({ row, onDismiss, onSaved }) {
  const blank = () => ({ entry_date: todayStr(), completed_qty: '', rejected_qty: '', label_name: row ? (row.label_name || '') : '', remarks: '' });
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
    if (done > 0 && !f.label_name.trim()) e.label_name = 'Enter the company name on the sticker / label';
    if (!done && !rej) e.completed_qty = 'Enter the labelled or rejected quantity';
    else if (done + rej > pending + 0.0005) e.completed_qty = `Completed + rejected (${fmt(done + rej)}) is more than the ${fmt(pending)} pending`;
    setErrs(e);
    if (Object.keys(e).length) return;
    run(async () => {
      const r = await api.post(`${API}/receipts/${row.id}/labels`, { ...f, label_name: f.label_name.trim(), client_ref: ref.current });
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
        <DateField label="Date *" value={f.entry_date} onChangeText={set('entry_date')} error={errs.entry_date} />
        <FormRow>
          <FormField label="Label applied (accepted) *" digits value={f.completed_qty} onChangeText={set('completed_qty')} error={errs.completed_qty} hint="Added to Finished Goods" />
          <FormField label="Rejected" digits value={f.rejected_qty} onChangeText={set('rejected_qty')} hint="Torn / leaking / unusable" />
        </FormRow>
        <Text style={done + rej > pending ? warnHint : hint}>{`Pending after this entry: ${fmt(Math.max(r3(pending - done - rej), 0))}`}</Text>
        <FormField label="Company name on sticker / label *" value={f.label_name} onChangeText={set('label_name')} error={errs.label_name} maxLength={120} />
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
  const [link, setLink] = useState(false);
  const all = data.items || [];
  const base = filter === 'open' ? all.filter((r) => n0(r.pending_qty) > 0) : all;
  const { search, setSearch, shown } = useSearch(base, (r) => `${r.receipt_no} ${r.po_number} ${r.vendor_name} ${r.product_name} ${r.packing_size_label} ${r.label_name || ''}`);
  const act = (r) => (canAdd && n0(r.pending_qty) > 0 ? <ActBtn icon="label-percent-outline" label="Update labelling" onPress={() => setRow(r)} /> : null);
  const columns = [
    { key: 'receipt_no', title: 'GRN', flex: 1, render: (r) => <CellMain title={r.receipt_no} sub={`${day(r.receipt_date)} · ${r.vendor_name}`} icon="label-outline" /> },
    { key: 'product_name', title: 'Product · pack', flex: 1.5, render: (r) => <CellMain title={r.product_name} sub={r.packing_size_label} /> },
    { key: 'label_name', title: 'Company label', flex: 1.3, render: (r) => <CellMain title={r.label_name || 'Not labelled yet'} /> },
    ...qtyCols,
    { key: 'label_status', title: 'Status', flex: 1, sort: false, render: statusBadge },
    { key: 'actions', title: '', flex: 1.5, align: 'right', sort: false, render: (r) => act(r) },
  ];
  const chips = (
    <View style={{ flexDirection: 'row', marginTop: 12 }}>
      {[['open', 'Label pending'], ['all', 'All GRNs']].map(([k, label]) => {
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
      <PageToolbar icon="label-outline" title="Label Status" desc="Packs received through GRN. Only labelled packs reach Finished Goods"
        search={search} onSearch={setSearch} placeholder="Search GRN / PO / vendor" addLabel="Link Material" onAdd={canAdd ? () => setLink(true) : null}>
        <KpiRow cards={kpis(totals(all))} />
        {chips}
      </PageToolbar>
      <DataTable columns={columns} data={shown} noun="GRN" loading={loading} error={err} onRetry={reload}
        emptyIcon="label-outline" emptyTitle={search ? 'No match' : filter === 'open' ? 'No packs waiting for a label' : 'Nothing received yet'}
        emptyMessage={search ? 'Try another name.' : 'Raise Indent, PO and GRN for Asafoetida, then press "Link Material" once.'}
        card={(r) => ({ icon: 'label-outline', title: `${r.product_name} · ${r.packing_size_label}`, subtitle: `${r.receipt_no} · ${r.vendor_name}`,
          right: `${fmt(r.pending_qty)} pending`, rightSub: `${fmt(r.received_qty)} received`,
          meta: [...rowMeta(r), act(r)], badges: [statusBadge(r)] })} />
      <LinkModal visible={link} onDismiss={() => setLink(false)} onSaved={(m) => { setLink(false); onToast(m); reload(); }} />
      <LabelModal row={row} onDismiss={() => setRow(null)} onSaved={(m) => { setRow(null); onToast(m); reload(); }} />
    </View>
  );
}

/* ---------------- 2. Asafoetida finished goods ---------------- */
export function AsafoetidaFgTab() {
  return (
    <ProcessFgTab path={`${API}/finished-goods`} title="Asafoetida Finished Goods" receivedTitle="Labelled (added)"
      intro="Only labelled and accepted Asafoetida packs. This stock is available in Sales Orders, Invoices and Dispatch."
      extra={[{ key: 'pending_label', title: 'Pending label', field: 'pending_label', tone: 'warn' }, { key: 'rejected', title: 'Rejected', field: 'rejected', tone: 'danger' }]}
      extraCards={[{ icon: 'label-outline', tone: 'warn', field: 'pending_label', label: 'Pending label' }, { icon: 'close-circle-outline', tone: 'danger', field: 'rejected', label: 'Rejected' }]} />
  );
}