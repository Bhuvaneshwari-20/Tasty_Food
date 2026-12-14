import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Pressable } from 'react-native';
import { Text, Switch } from 'react-native-paper';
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
import { KpiRow, ProcessFgTab } from '../../components/jobwork/JwParts';
import LinkModal from '../../components/jobwork/LinkModal';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import { todayStr, DATE_RE } from '../../productionUtils';
import { JW_API, day, unitOf, n0, r3, newRef, useJwList, useJwLookups, useSaver, useSearch } from '../../jobwork';
import { COLORS, fmt } from '../../theme';

/* SEMIYA (covers go to the vendor, filled packets come back)
 *   Cover Stock | Send Covers to Vendor | Receive Filled Semiya | Vendor Pending Balance | Semiya Finished Goods
 * Every call goes to /job-work/semiya/... so nothing here can touch Asafoetida. */
const API = JW_API.semiya;
const EMPTY_LK = { materials: [], vendors: [], packs: [] };
const hint = { color: COLORS.grey, fontSize: 12.5, marginBottom: 6 };
const warnHint = { color: COLORS.warn, fontSize: 12.5, fontWeight: '600', marginBottom: 6 };

const matLabel = (m) => `${m.material_name} (stock ${fmt(m.current_stock)} ${unitOf(m.unit)})`;
const packLabel = (p) => `${p.product_name} ${p.packing_size_label}`;

/* ---------------- 1. Cover stock + cover inward ---------------- */
function InwardModal({ visible, onDismiss, onSaved }) {
  const blank = () => ({ material_id: null, vendor_id: null, quantity: '', inward_date: todayStr(), reference_no: '', rate: '', remarks: '' });
  const [f, setF] = useState(blank());
  const [errs, setErrs] = useState({});
  const ref = useRef('');
  const { saving, err, setErr, run } = useSaver();
  const { lk, err: lkErr } = useJwLookups(API, visible, EMPTY_LK);
  const set = (k) => (x) => { setF((p) => ({ ...p, [k]: x })); setErrs((p) => (p[k] ? { ...p, [k]: undefined } : p)); };
  useEffect(() => { if (visible) { setF(blank()); setErrs({}); setErr(''); ref.current = newRef('cin'); } }, [visible]); // eslint-disable-line
  const save = () => {
    const e = {};
    if (!f.material_id) e.material_id = 'Select the cover';
    if (!(n0(f.quantity) > 0)) e.quantity = 'Enter the quantity received';
    if (!DATE_RE.test(f.inward_date)) e.inward_date = 'Use YYYY-MM-DD';
    setErrs(e);
    if (Object.keys(e).length) return;
    run(async () => {
      const r = await api.post(`${API}/covers/inward`, { ...f, client_ref: ref.current });
      onSaved(`${fmt(r.data.data.quantity)} covers added to stock`);
    });
  };
  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="package-variant-plus" maxWidth={560}
      title="Cover Inward" subtitle="Empty covers received without a purchase order. Covers bought through a GRN are already in the stock"
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} label="Save Inward" />}>
      <View>
        <SelectField label="Cover (from Material Master) *" value={f.material_id} options={lk.materials.map((m) => ({ value: m.id, label: matLabel(m) }))} onChange={set('material_id')} error={errs.material_id} />
        {!lk.materials.length && !lkErr && <Text style={warnHint}>No cover item found. Add the cover in Material Master first.</Text>}
        <SelectField label="Supplier (optional)" value={f.vendor_id} options={lk.vendors.map((v) => ({ value: v.id, label: v.vendor_name }))} onChange={set('vendor_id')} />
        <FormRow>
          <FormField label="Quantity received *" digits value={f.quantity} onChangeText={set('quantity')} error={errs.quantity} />
          <DateField label="Date *" value={f.inward_date} onChangeText={set('inward_date')} error={errs.inward_date} />
        </FormRow>
        <FormRow>
          <FormField label="Invoice / challan no" value={f.reference_no} onChangeText={set('reference_no')} maxLength={60} />
          <FormField label="Cost per cover (optional)" numeric value={f.rate} onChangeText={set('rate')} />
        </FormRow>
        <FormField label="Remarks" value={f.remarks} onChangeText={set('remarks')} maxLength={255} />
        <ErrorBox text={err || lkErr} />
      </View>
    </ModalShell>
  );
}

export function CoverStockTab({ canAdd, onToast }) {
  const [view, setView] = useState('stock');
  const { data, loading, err, reload } = useJwList(`${API}/covers`);
  const [add, setAdd] = useState(false);
  const stock = data.items || [];
  const inwards = data.inwards || [];
  const { search, setSearch, shown } = useSearch(view === 'stock' ? stock : inwards, (r) => `${r.material_name} ${r.material_code || ''} ${r.reference_no || ''} ${r.vendor_name || ''}`);

  const level = (r) => (n0(r.current_stock) <= 0 ? <Badge tone="danger" text="Out of stock" />
    : n0(r.low_stock) > 0 && n0(r.current_stock) <= n0(r.low_stock) ? <Badge tone="warn" text="Low" /> : <Badge tone="ok" text="In stock" />);
  const stockCols = [
    { key: 'material_name', title: 'Empty cover', flex: 2, render: (r) => <CellMain title={r.material_name} sub={r.material_code} icon="package-variant" /> },
    { key: 'current_stock', title: 'Available in store', flex: 1.1, align: 'right', strong: true, sort: (r) => n0(r.current_stock), render: (r) => `${fmt(r.current_stock)} ${unitOf(r.unit)}` },
    { key: 'with_vendor', title: 'With vendors', flex: 1, align: 'right', sort: (r) => n0(r.with_vendor), color: (r) => (n0(r.with_vendor) > 0 ? COLORS.warn : COLORS.textSoft), render: (r) => fmt(r.with_vendor) },
    { key: 'total_inward', title: 'Total inward', flex: 1, align: 'right', sort: (r) => n0(r.total_inward), render: (r) => fmt(r.total_inward) },
    { key: 'level', title: 'Status', flex: 1, sort: false, render: level },
  ];
  const inwardCols = [
    { key: 'inward_date', title: 'Date', flex: 0.8, render: (r) => day(r.inward_date) },
    { key: 'material_name', title: 'Cover', flex: 1.6, render: (r) => <CellMain title={r.material_name} sub={r.material_code} icon="package-variant-plus" /> },
    { key: 'quantity', title: 'Quantity', flex: 0.8, align: 'right', strong: true, render: (r) => fmt(r.quantity) },
    { key: 'source', title: 'Source', flex: 1, render: (r) => <Badge tone={r.source === 'PURCHASE' ? 'info' : 'grey'} text={r.source === 'PURCHASE' ? 'Purchase (GRN)' : 'Direct inward'} /> },
    { key: 'vendor_name', title: 'Supplier', flex: 1.2, render: (r) => r.vendor_name || '' },
    { key: 'reference_no', title: 'Reference', flex: 1, render: (r) => r.reference_no || '' },
  ];

  const tabs = (
    <View style={{ flexDirection: 'row', marginTop: 12 }}>
      {[['stock', 'Cover stock'], ['inward', 'Inward history']].map(([k, label]) => {
        const on = view === k;
        return (
          <Pressable key={k} onPress={() => { setView(k); setSearch(''); }} accessibilityRole="tab" accessibilityState={{ selected: on }}
            style={{ paddingHorizontal: 14, height: 34, justifyContent: 'center', borderRadius: 999, marginRight: 8, borderWidth: 1, borderColor: on ? COLORS.primary : COLORS.border, backgroundColor: on ? COLORS.primarySoft : '#fff' }}>
            <Text style={{ fontSize: 13, fontWeight: '700', color: on ? COLORS.primary : COLORS.textSoft }}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );

  return (
    <View style={{ flex: 1 }}>
      <PageToolbar icon="package-variant" title="Cover Stock" desc={`${stock.length} cover items · empty Semiya covers available to send to vendors`}
        search={search} onSearch={setSearch} placeholder="Search cover / reference" addLabel="Cover Inward" onAdd={canAdd ? () => setAdd(true) : null}>
        <KpiRow cards={[
          ['package-variant', COLORS.green, fmt(stock.reduce((a, r) => a + n0(r.current_stock), 0)), 'Covers in store'],
          ['truck-delivery-outline', COLORS.warn, fmt(stock.reduce((a, r) => a + n0(r.with_vendor), 0)), 'Covers with vendors'],
          ['alert-circle-outline', COLORS.danger, String(stock.filter((r) => n0(r.current_stock) <= 0 || (n0(r.low_stock) > 0 && n0(r.current_stock) <= n0(r.low_stock))).length), 'Low / out of stock'],
        ]} />
        {tabs}
      </PageToolbar>
      {view === 'stock' ? (
        <DataTable columns={stockCols} data={shown} keyExtractor={(r) => String(r.material_id)} noun="cover" loading={loading} error={err} onRetry={reload}
          emptyIcon="package-variant" emptyTitle={search ? 'No match' : 'No covers yet'} emptyMessage={search ? 'Try another name.' : 'Buy covers through Purchase (GRN) or use "Cover Inward".'}
          card={(r) => ({ icon: 'package-variant', title: r.material_name, subtitle: r.material_code, right: `${fmt(r.current_stock)} ${unitOf(r.unit)}`, rightSub: 'in store',
            meta: [{ icon: 'truck-delivery-outline', text: `With vendors ${fmt(r.with_vendor)}` }], badges: [level(r)] })} />
      ) : (
        <DataTable columns={inwardCols} data={shown} noun="inward entry" nounPlural="inward entries" loading={loading} error={err} onRetry={reload}
          emptyIcon="package-variant-plus" emptyTitle={search ? 'No match' : 'No inward yet'} emptyMessage="Covers received will be listed here."
          card={(r) => ({ icon: 'package-variant-plus', title: r.material_name, subtitle: `${day(r.inward_date)}${r.vendor_name ? ` · ${r.vendor_name}` : ''}`, right: `${fmt(r.quantity)}`, rightSub: r.source === 'PURCHASE' ? 'Purchase (GRN)' : 'Direct inward',
            meta: r.reference_no ? [r.reference_no] : [] })} />
      )}
      <InwardModal visible={add} onDismiss={() => setAdd(false)} onSaved={(m) => { setAdd(false); onToast(m); reload(); }} />
    </View>
  );
}

/* ---------------- 2. Send covers to vendor ---------------- */
function IssueModal({ visible, onDismiss, onSaved }) {
  const blank = () => ({ vendor_id: null, material_id: null, quantity: '', issue_date: todayStr(), packing_rate_id: null, reference_no: '', remarks: '' });
  const [f, setF] = useState(blank());
  const [errs, setErrs] = useState({});
  const ref = useRef('');
  const { saving, err, setErr, run } = useSaver();
  const { lk, err: lkErr } = useJwLookups(API, visible, EMPTY_LK);
  const set = (k) => (x) => { setF((p) => ({ ...p, [k]: x })); setErrs((p) => (p[k] ? { ...p, [k]: undefined } : p)); };
  useEffect(() => { if (visible) { setF(blank()); setErrs({}); setErr(''); ref.current = newRef('siss'); } }, [visible]); // eslint-disable-line
  const mat = lk.materials.find((m) => m.id === f.material_id);
  const save = () => {
    const e = {};
    if (!f.vendor_id) e.vendor_id = 'Select the vendor';
    if (!f.material_id) e.material_id = 'Select the cover';
    const q = n0(f.quantity);
    if (!(q > 0)) e.quantity = 'Enter the cover quantity';
    else if (mat && q > n0(mat.current_stock)) e.quantity = `Only ${fmt(mat.current_stock)} in stock`;
    if (!f.packing_rate_id) e.packing_rate_id = 'Select the Semiya pack that will be filled';
    if (!DATE_RE.test(f.issue_date)) e.issue_date = 'Use YYYY-MM-DD';
    setErrs(e);
    if (Object.keys(e).length) return;
    run(async () => {
      const r = await api.post(`${API}/issues`, { ...f, client_ref: ref.current });
      onSaved(`${r.data.data.issue_no} · ${fmt(q)} covers sent to ${r.data.data.vendor_name}`);
    });
  };
  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="truck-delivery-outline" maxWidth={560}
      title="Send Covers to Vendor" subtitle="Empty covers leave the store and are tracked as pending with the vendor"
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} label="Send Covers" />}>
      <View>
        <SelectField label="Vendor *" value={f.vendor_id} options={lk.vendors.map((v) => ({ value: v.id, label: v.vendor_name }))} onChange={set('vendor_id')} error={errs.vendor_id} />
        <SelectField label="Empty cover *" value={f.material_id} options={lk.materials.map((m) => ({ value: m.id, label: matLabel(m) }))} onChange={set('material_id')} error={errs.material_id} />
        <FormRow>
          <FormField label="Cover quantity *" digits value={f.quantity} onChangeText={set('quantity')} error={errs.quantity} />
          <DateField label="Date *" value={f.issue_date} onChangeText={set('issue_date')} error={errs.issue_date} />
        </FormRow>
        {!!mat && <Text style={hint}>{`In store now: ${fmt(mat.current_stock)} ${unitOf(mat.unit)}`}</Text>}
        <SelectField label="Semiya pack to be filled *" value={f.packing_rate_id} options={lk.packs.map((p) => ({ value: p.id, label: packLabel(p) }))} onChange={set('packing_rate_id')} error={errs.packing_rate_id} />
        <FormField label="Challan / reference no" value={f.reference_no} onChangeText={set('reference_no')} maxLength={60} />
        <FormField label="Remarks" value={f.remarks} onChangeText={set('remarks')} maxLength={255} />
        <ErrorBox text={err || lkErr} />
      </View>
    </ModalShell>
  );
}

const issueStatus = (r) => <Badge tone={r.status === 'OPEN' ? 'warn' : 'ok'} text={r.status === 'OPEN' ? 'With vendor' : 'Closed'} />;

export function SendCoversTab({ canAdd, onToast }) {
  const { data, loading, err, reload } = useJwList(`${API}/issues`);
  const [add, setAdd] = useState(false);
  const items = data.items || [];
  const { search, setSearch, shown } = useSearch(items, (r) => `${r.issue_no} ${r.vendor_name} ${r.material_name} ${r.reference_no || ''}`);
  const open = items.filter((r) => r.status === 'OPEN').length;
  const columns = [
    { key: 'issue_no', title: 'No / Date', flex: 1, render: (r) => <CellMain title={r.issue_no} sub={day(r.issue_date)} icon="truck-delivery-outline" /> },
    { key: 'vendor_name', title: 'Vendor', flex: 1.3, render: (r) => r.vendor_name },
    { key: 'material_name', title: 'Cover', flex: 1.4, render: (r) => <CellMain title={r.material_name} sub={r.goods_name ? `for ${r.goods_name}` : r.material_code} /> },
    { key: 'qty', title: 'Sent', flex: 0.7, align: 'right', strong: true, render: (r) => fmt(r.qty) },
    { key: 'reference_no', title: 'Reference', flex: 1, render: (r) => r.reference_no || '' },
    { key: 'balance', title: 'Pending', flex: 0.8, align: 'right', strong: true, color: (r) => (n0(r.balance) > 0 ? COLORS.warn : COLORS.text), render: (r) => fmt(r.balance) },
    { key: 'status', title: 'Status', flex: 0.9, sort: false, render: issueStatus },
  ];
  return (
    <View style={{ flex: 1 }}>
      <PageToolbar icon="truck-delivery-outline" title="Send Covers to Vendor" desc={`${items.length} entries · ${open} still with vendors`}
        search={search} onSearch={setSearch} placeholder="Search vendor / cover / no" addLabel="Send Covers" onAdd={canAdd ? () => setAdd(true) : null} />
      <DataTable columns={columns} data={shown} noun="entry" nounPlural="entries" loading={loading} error={err} onRetry={reload}
        emptyIcon="truck-delivery-outline" emptyTitle={search ? 'No match' : 'No covers sent yet'} emptyMessage={search ? 'Try another name.' : 'Press "Send Covers" when empty covers go to a vendor.'}
        card={(r) => ({ icon: 'truck-delivery-outline', title: `${r.issue_no} · ${r.vendor_name}`, subtitle: `${r.material_name} · ${day(r.issue_date)}`,
          right: `${fmt(r.balance)} pending`, rightSub: `${fmt(r.qty)} sent`, meta: r.reference_no ? [r.reference_no] : [], badges: [issueStatus(r)] })} />
      <IssueModal visible={add} onDismiss={() => setAdd(false)} onSaved={(m) => { setAdd(false); onToast(m); reload(); }} />
    </View>
  );
}

/* ---------------- 3. Receive filled Semiya ---------------- */
function ReceiptModal({ visible, openIssues, presetIssueId, onDismiss, onSaved }) {
  const blank = () => ({ issue_id: presetIssueId || null, receipt_date: todayStr(), filled_qty: '', packing_rate_id: null, covers_returned: '', covers_damaged: '', job_rate: '', reference_no: '', remarks: '', close_issue: false });
  const [f, setF] = useState(blank());
  const [errs, setErrs] = useState({});
  const ref = useRef('');
  const { saving, err, setErr, run } = useSaver();
  const { lk, err: lkErr } = useJwLookups(API, visible, EMPTY_LK);
  const set = (k) => (x) => { setF((p) => ({ ...p, [k]: x })); setErrs((p) => (p[k] ? { ...p, [k]: undefined } : p)); };
  const issue = openIssues.find((i) => i.id === f.issue_id);
  useEffect(() => {
    if (!visible) return;
    const i = openIssues.find((x) => x.id === presetIssueId);
    setF({ ...blank(), packing_rate_id: i && i.packing_rate_id ? i.packing_rate_id : null });
    setErrs({}); setErr(''); ref.current = newRef('srec');
  }, [visible]); // eslint-disable-line
  const pickIssue = (id) => {
    const i = openIssues.find((x) => x.id === id);
    setF((p) => ({ ...p, issue_id: id, packing_rate_id: i && i.packing_rate_id ? i.packing_rate_id : p.packing_rate_id }));
    setErrs((p) => ({ ...p, issue_id: undefined }));
  };
  const incoming = n0(f.filled_qty) + n0(f.covers_returned) + n0(f.covers_damaged);
  const left = issue ? r3(n0(issue.balance) - incoming) : 0;
  const amount = Math.round(n0(f.filled_qty) * n0(f.job_rate) * 100) / 100;
  const save = () => {
    const e = {};
    if (!f.issue_id) e.issue_id = 'Select the covers sent to the vendor';
    if (!incoming && !f.close_issue) e.filled_qty = 'Enter the filled packets, returned or damaged covers';
    if (n0(f.filled_qty) > 0 && !f.packing_rate_id) e.packing_rate_id = 'Select the Semiya pack that came back';
    if (issue && incoming > n0(issue.balance) + 0.0005) e.filled_qty = `Filled + returned + damaged (${fmt(incoming)}) is more than the ${fmt(issue.balance)} covers pending with the vendor`;
    if (!DATE_RE.test(f.receipt_date)) e.receipt_date = 'Use YYYY-MM-DD';
    setErrs(e);
    if (Object.keys(e).length) return;
    run(async () => {
      const r = await api.post(`${API}/receipts`, { ...f, client_ref: ref.current });
      const d = r.data.data;
      onSaved(`${fmt(d.filled_qty)} filled Semiya packets added to Finished Goods${d.closed ? ' · job work closed' : ''}${d.written_off > 0 ? ` · ${fmt(d.written_off)} covers written off` : ''}`);
    });
  };
  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="package-variant-closed-plus" maxWidth={600}
      title="Receive Filled Semiya" subtitle="Filled packets from the same vendor go to Finished Goods; unused covers return to the store"
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} label="Save Receipt" />}>
      <View>
        <SelectField label="Covers sent to vendor (job work no) *" value={f.issue_id}
          options={openIssues.map((i) => ({ value: i.id, label: `${i.issue_no} · ${i.vendor_name} · ${i.material_name} (pending ${fmt(i.balance)})` }))} onChange={pickIssue} error={errs.issue_id} />
        {!openIssues.length && <Text style={warnHint}>Nothing is pending with a vendor. Use "Send Covers" first.</Text>}
        {!!issue && <Text style={hint}>{`Vendor: ${issue.vendor_name} · sent ${fmt(issue.qty)} · pending ${fmt(issue.balance)} ${unitOf(issue.unit)}`}</Text>}
        <DateField label="Date *" value={f.receipt_date} onChangeText={set('receipt_date')} error={errs.receipt_date} />
        <SelectField label="Semiya pack received *" value={f.packing_rate_id} options={lk.packs.map((p) => ({ value: p.id, label: packLabel(p) }))} onChange={set('packing_rate_id')} error={errs.packing_rate_id} />
        <FormField label="Filled packets received *" digits value={f.filled_qty} onChangeText={set('filled_qty')} error={errs.filled_qty} />
        <FormRow>
          <FormField label="Unused covers returned" digits value={f.covers_returned} onChangeText={set('covers_returned')} hint="Go back to the cover stock" />
          <FormField label="Damaged covers" digits value={f.covers_damaged} onChangeText={set('covers_damaged')} hint="Spoiled at the vendor" />
        </FormRow>
        {!!issue && <Text style={left < 0 ? warnHint : hint}>{`Pending with vendor after this receipt: ${fmt(Math.max(left, 0))}`}</Text>}
        <FormRow>
          <FormField label="Job work rate per packet (₹)" numeric value={f.job_rate} onChangeText={set('job_rate')} hint="What the vendor charges. Added to the packet cost" />
          <FormField label="Weight received (kg)" numeric value={f.goods_weight || ''} onChangeText={set('goods_weight')} hint="Optional" />
        </FormRow>
        {amount > 0 && <Text style={hint}>{`Job work amount payable to vendor: ₹${fmt(amount)}`}</Text>}
        <FormField label="Challan / reference no" value={f.reference_no} onChangeText={set('reference_no')} maxLength={60} />
        <FormField label="Remarks" value={f.remarks} onChangeText={set('remarks')} maxLength={255} />
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 6 }}>
          <Switch value={!!f.close_issue} onValueChange={set('close_issue')} color={COLORS.green} />
          <Text style={{ marginLeft: 10, flex: 1, color: COLORS.text, fontSize: 13.5 }}>Close this job work (the vendor will not send anything more)</Text>
        </View>
        {!!f.close_issue && !!issue && left > 0 && <Text style={warnHint}>{`${fmt(left)} covers are not accounted for. They will be written off as lost when you close.`}</Text>}
        <ErrorBox text={err || lkErr} />
      </View>
    </ModalShell>
  );
}

export function ReceiveFilledTab({ canAdd, onToast }) {
  const rec = useJwList(`${API}/receipts`);
  const iss = useJwList(`${API}/issues`);
  const [add, setAdd] = useState(false);
  const openIssues = useMemo(() => (iss.data.items || []).filter((i) => i.status === 'OPEN'), [iss.data]);
  const items = rec.data.items || [];
  const { search, setSearch, shown } = useSearch(items, (r) => `${r.issue_no} ${r.vendor_name} ${r.goods_name || ''} ${r.reference_no || ''}`);
  const reload = () => { rec.reload(); iss.reload(); };
  const columns = [
    { key: 'receipt_date', title: 'Date', flex: 0.8, render: (r) => day(r.receipt_date) },
    { key: 'issue_no', title: 'Job work', flex: 1.2, render: (r) => <CellMain title={r.issue_no} sub={r.vendor_name} icon="package-variant-closed-plus" /> },
    { key: 'goods_name', title: 'Semiya pack', flex: 1.4, render: (r) => r.goods_name || '-' },
    { key: 'filled_qty', title: 'Filled packets', flex: 0.9, align: 'right', strong: true, render: (r) => fmt(r.filled_qty) },
    { key: 'covers_returned', title: 'Covers returned', flex: 0.9, align: 'right', render: (r) => fmt(r.covers_returned) },
    { key: 'covers_damaged', title: 'Damaged', flex: 0.7, align: 'right', color: (r) => (n0(r.covers_damaged) > 0 ? COLORS.danger : COLORS.text), render: (r) => fmt(r.covers_damaged) },
    { key: 'amount', title: 'Job work ₹', flex: 0.9, align: 'right', sort: (r) => n0(r.amount), render: (r) => (r.amount == null ? '' : fmt(r.amount)) },
    { key: 'reference_no', title: 'Reference', flex: 1, render: (r) => r.reference_no || '' },
  ];
  return (
    <View style={{ flex: 1 }}>
      <PageToolbar icon="package-variant-closed-plus" title="Receive Filled Semiya" desc={`${items.length} receipts · ${openIssues.length} job works waiting for packets`}
        search={search} onSearch={setSearch} placeholder="Search vendor / pack / no" addLabel="Receive Filled Semiya" onAdd={canAdd ? () => setAdd(true) : null} />
      <DataTable columns={columns} data={shown} noun="receipt" loading={rec.loading || iss.loading} error={rec.err || iss.err} onRetry={reload}
        emptyIcon="package-variant-closed-plus" emptyTitle={search ? 'No match' : 'No filled Semiya received yet'} emptyMessage={search ? 'Try another name.' : 'Press "Receive Filled Semiya" when the vendor delivers the packets.'}
        card={(r) => ({ icon: 'package-variant-closed-plus', title: `${r.issue_no} · ${r.vendor_name}`, subtitle: `${r.goods_name || '-'} · ${day(r.receipt_date)}`,
          right: `${fmt(r.filled_qty)} packets`, rightSub: n0(r.covers_damaged) > 0 ? `${fmt(r.covers_damaged)} damaged` : undefined,
          meta: [`Covers returned ${fmt(r.covers_returned)}`] })} />
      <ReceiptModal visible={add} openIssues={openIssues} onDismiss={() => setAdd(false)} onSaved={(m) => { setAdd(false); onToast(m); reload(); }} />
    </View>
  );
}

/* ---------------- 4. Vendor pending balance ---------------- */
function VendorIssuesModal({ vendor, issues, onDismiss }) {
  const rows = vendor ? issues.filter((i) => i.vendor_id === vendor.vendor_id && i.status === 'OPEN') : [];
  return (
    <ModalShell visible={!!vendor} onDismiss={onDismiss} icon="store-outline" maxWidth={620}
      title={vendor ? vendor.vendor_name : 'Vendor'} subtitle={vendor ? `${fmt(vendor.pending)} covers pending · ${rows.length} open job works` : ''}>
      <View>
        {!rows.length && <Text style={hint}>No open job work for this vendor.</Text>}
        {rows.map((i) => (
          <View key={i.id} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: COLORS.line }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ fontSize: 13.5, fontWeight: '700', color: COLORS.text }}>{i.issue_no}</Text>
              <Text style={hint} numberOfLines={1}>{`${day(i.issue_date)} · ${i.material_name}${i.reference_no ? ` · ${i.reference_no}` : ''}`}</Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={{ fontSize: 14, fontWeight: '800', color: COLORS.warn }}>{fmt(i.balance)}</Text>
              <Text style={hint}>{`of ${fmt(i.qty)} sent`}</Text>
            </View>
          </View>
        ))}
      </View>
    </ModalShell>
  );
}

export function VendorBalanceTab() {
  const bal = useJwList(`${API}/balances`);
  const iss = useJwList(`${API}/issues`);
  const [pick, setPick] = useState(null);
  const items = bal.data.items || [];
  const { search, setSearch, shown } = useSearch(items, (r) => r.vendor_name);
  const reload = () => { bal.reload(); iss.reload(); };
  const sum = (f) => items.reduce((a, r) => a + n0(r[f]), 0);
  const columns = [
    { key: 'vendor_name', title: 'Vendor', flex: 1.8, render: (r) => <CellMain title={r.vendor_name} sub={`${r.open_issues || 0} open job works`} icon="store-outline" /> },
    { key: 'covers_sent', title: 'Covers sent', flex: 0.9, align: 'right', mono: true, sort: (r) => n0(r.covers_sent), render: (r) => fmt(r.covers_sent) },
    { key: 'filled_received', title: 'Filled received', flex: 0.9, align: 'right', mono: true, sort: (r) => n0(r.filled_received), render: (r) => fmt(r.filled_received) },
    { key: 'covers_returned', title: 'Returned', flex: 0.8, align: 'right', mono: true, sort: (r) => n0(r.covers_returned), render: (r) => fmt(r.covers_returned) },
    { key: 'covers_damaged', title: 'Damaged', flex: 0.8, align: 'right', mono: true, sort: (r) => n0(r.covers_damaged), color: (r) => (n0(r.covers_damaged) > 0 ? COLORS.danger : COLORS.text), render: (r) => fmt(r.covers_damaged) },
    { key: 'payable', title: 'Job work payable ₹', flex: 1, align: 'right', mono: true, sort: (r) => n0(r.payable), render: (r) => fmt(r.payable) },
    { key: 'pending', title: 'Pending covers', flex: 1, align: 'right', strong: true, sort: (r) => n0(r.pending), color: (r) => (n0(r.pending) > 0 ? COLORS.warn : COLORS.ok), render: (r) => fmt(r.pending) },
    { key: 'state', title: 'Status', flex: 0.9, sort: false, render: (r) => <Badge tone={n0(r.pending) > 0 ? 'warn' : 'ok'} text={n0(r.pending) > 0 ? 'Pending' : 'Settled'} /> },
  ];
  return (
    <View style={{ flex: 1 }}>
      <PageToolbar icon="scale-balance" title="Vendor Pending Balance" desc="Covers sent − filled packets − covers returned − covers damaged = still with the vendor"
        search={search} onSearch={setSearch} placeholder="Search vendor">
        <KpiRow cards={[
          ['truck-delivery-outline', COLORS.warn, fmt(sum('pending')), 'Covers pending with vendors'],
          ['upload', COLORS.info, fmt(sum('covers_sent')), 'Covers sent'],
          ['package-variant-closed-plus', COLORS.green, fmt(sum('filled_received')), 'Filled packets received'],
          ['alert-circle-outline', COLORS.danger, fmt(sum('covers_damaged')), 'Covers damaged'],
        ]} />
      </PageToolbar>
      <DataTable columns={columns} data={shown} keyExtractor={(r) => String(r.vendor_id)} noun="vendor" loading={bal.loading} error={bal.err || iss.err} onRetry={reload}
        onRowPress={setPick}
        emptyIcon="scale-balance" emptyTitle={search ? 'No match' : 'No vendor balance'} emptyMessage={search ? 'Try another name.' : 'Vendors appear here after covers are sent to them.'}
        card={(r) => ({ icon: 'store-outline', title: r.vendor_name, subtitle: `Sent ${fmt(r.covers_sent)} · Filled ${fmt(r.filled_received)}`, right: `${fmt(r.pending)}`, rightSub: 'covers pending',
          meta: [`Returned ${fmt(r.covers_returned)} · Damaged ${fmt(r.covers_damaged)}`], badges: [<Badge key="s" tone={n0(r.pending) > 0 ? 'warn' : 'ok'} text={n0(r.pending) > 0 ? 'Pending' : 'Settled'} />] })} />
      <VendorIssuesModal vendor={pick} issues={iss.data.items || []} onDismiss={() => setPick(null)} />
    </View>
  );
}

/* ---------------- 5. Semiya finished goods ---------------- */
export function SemiyaFgTab() {
  const { can } = useAuth();
  const { toast } = useUi();
  const [link, setLink] = useState(false);
  return (
    <View style={{ flex: 1 }}>
      <ProcessFgTab path={`${API}/finished-goods`} title="Semiya Finished Goods" receivedTitle="Received"
        intro="Filled Semiya packets (from vendors or GRN). This stock is available in Sales Orders, Invoices and Dispatch."
        link={can('job_work', 'create') ? () => setLink(true) : null} />
      <LinkModal api={API} name="Semiya" lookups="link-lookups" visible={link} onDismiss={() => setLink(false)}
        onSaved={(m) => { setLink(false); toast(m); }} />
    </View>
  );
}
