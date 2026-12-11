import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Pressable, ScrollView } from 'react-native';
import { Text, Switch } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import PageToolbar from '../../components/PageToolbar';
import ModalShell from '../../components/ModalShell';
import FormField from '../../components/FormField';
import FormRow from '../../components/FormRow';
import SelectField from '../../components/SelectField';
import DateField from '../../components/DateField';
import Badge from '../../components/Badge';
import DataTable, { CellMain } from '../../components/ui/DataTable';
import { ErrorBox, ModalFooter } from '../../components/FormBits';
import { todayStr } from '../../productionUtils';
import { COLORS, fmt } from '../../theme';
import { ReceiveReadyTab, LabelStatusTab, AsafoetidaFgTab } from './AsafoetidaTabs';

/* Packing & Job Work - ONE screen, three tabs (the covers / boxes themselves are normal materials in Material Master):
 *   1. Seal Printing   : covers sealed by us. Damaged covers are reduced from the material stock.
 *   2. Send to Vendor  : covers sent to a vendor for job work (they leave the material stock, the vendor balance is tracked).
 *   3. Receive Goods   : what the vendor gives back. Finished packets are added to Finished Goods stock, unused covers go back to the material stock. */

const TABS = [
  { key: 'seal', label: 'Seal Printing', icon: 'stamper' },
  { key: 'issue', label: 'Send to Vendor', icon: 'truck-delivery-outline' },
  { key: 'receipt', label: 'Receive Goods', icon: 'package-variant-closed-plus' },
];

// Asafoetida sits beside the general screens with its own tabs and its own API (/job-work/asafoetida). Semiya uses the general Seal & Job Work screens.
const PROCESSES = [
  { key: 'general', label: 'Seal & Job Work', icon: 'stamper' },
  { key: 'asafoetida', label: 'Asafoetida', icon: 'label-outline' },
];
const ASAFOETIDA_TABS = [
  { key: 'receive', label: 'Receive Ready-filled', icon: 'package-variant-closed-plus' },
  { key: 'label', label: 'Label Status', icon: 'label-outline' },
  { key: 'fg', label: 'Asafoetida Finished Goods', icon: 'warehouse' },
];
const TABS_OF = { general: TABS, asafoetida: ASAFOETIDA_TABS };
const FIRST_TAB = { general: 'seal', asafoetida: 'receive' };

const unitOf = (u) => String(u || '').toLowerCase();
const day = (d) => String(d).slice(0, 10);
const hint = { color: COLORS.grey, fontSize: 12.5, marginBottom: 6 };

/* ---------------- 1. Seal printing ---------------- */
function SealModal({ visible, lk, onDismiss, onSaved }) {
  const blank = () => ({ material_id: null, seal_date: todayStr(), sealed_qty: '', damaged_qty: '', remarks: '' });
  const [f, setF] = useState(blank());
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (k) => (x) => setF((p) => ({ ...p, [k]: x }));
  useEffect(() => { if (visible) { setF(blank()); setErr(''); setSaving(false); } }, [visible]); // eslint-disable-line
  const options = lk.materials.map((m) => ({ value: m.id, label: `${m.material_name} (stock ${fmt(m.current_stock)} ${unitOf(m.unit)})` }));
  const mat = lk.materials.find((m) => m.id === f.material_id);
  const save = async () => {
    if (!f.material_id) return setErr('Select the cover');
    if (!Number(f.sealed_qty) && !Number(f.damaged_qty)) return setErr('Enter the sealed quantity');
    setSaving(true); setErr('');
    try { await api.post('/job-work/seals', f); setSaving(false); onSaved('Seal entry saved'); }
    catch (e) { setErr(errMsg(e)); setSaving(false); }
  };
  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="stamper" maxWidth={560}
      title="Seal Printing Entry" subtitle="Covers sealed by us. Damaged covers are reduced from the stock"
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} label="Save Entry" />}>
      <View>
        <SelectField label="Cover (from Material Master) *" value={f.material_id} options={options} onChange={set('material_id')} />
        {!lk.materials.length && <Text style={{ color: COLORS.warn, fontSize: 12.5, fontWeight: '600', marginBottom: 6 }}>No cover yet. Add a material with "cover" in its name (e.g. semiya cover) in Material Master.</Text>}
        <DateField label="Date *" value={f.seal_date} onChangeText={set('seal_date')} />
        <FormRow>
          <FormField label="Sealed quantity *" digits value={f.sealed_qty} onChangeText={set('sealed_qty')} />
          <FormField label="Damaged quantity" digits value={f.damaged_qty} onChangeText={set('damaged_qty')} hint="Spoiled while sealing" />
        </FormRow>
        {!!mat && <Text style={hint}>{`In stock now: ${fmt(mat.current_stock)} ${unitOf(mat.unit)}. Sealed covers stay in stock until you send them to the vendor.`}</Text>}
        <FormField label="Remarks" value={f.remarks} onChangeText={set('remarks')} maxLength={255} />
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}

function SealTab({ lk, canAdd, onToast }) {
  const [data, setData] = useState({ items: [] });
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [search, setSearch] = useState('');
  const [add, setAdd] = useState(false);
  const load = useCallback(async () => {
    setErr('');
    try { setData((await api.get('/job-work/seals')).data.data); } catch (e) { setErr(errMsg(e)); }
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);
  const shown = useMemo(() => {
    const n = search.trim().toLowerCase();
    return n ? data.items.filter((r) => `${r.material_name} ${r.material_code} ${r.remarks || ''}`.toLowerCase().includes(n)) : data.items;
  }, [data, search]);
  const columns = [
    { key: 'seal_date', title: 'Date', flex: 0.8, render: (r) => day(r.seal_date) },
    { key: 'material_name', title: 'Cover', flex: 1.6, render: (r) => <CellMain title={r.material_name} sub={r.material_code} icon="stamper" /> },
    { key: 'sealed_qty', title: 'Sealed', flex: 0.7, align: 'right', strong: true, render: (r) => fmt(r.sealed_qty) },
    { key: 'damaged_qty', title: 'Damaged', flex: 0.7, align: 'right', strong: true, color: (r) => (r.damaged_qty > 0 ? COLORS.danger : COLORS.text), render: (r) => fmt(r.damaged_qty) },
    { key: 'remarks', title: 'Remarks', flex: 1.4, render: (r) => r.remarks || '' },
    { key: 'user_name', title: 'By', flex: 0.9, render: (r) => r.user_name },
  ];
  return (
    <View style={{ flex: 1 }}>
      <PageToolbar icon="stamper" title="Seal Printing" desc={`${data.items.length} entries · covers sealed by us`}
        search={search} onSearch={setSearch} placeholder="Search cover / remarks"
        addLabel="Add Seal Entry" onAdd={canAdd ? () => setAdd(true) : null} />
      <DataTable columns={columns} data={shown} noun="entry" nounPlural="entries" loading={loading} error={err} onRetry={load}
        emptyIcon="stamper" emptyTitle={search ? 'No match' : 'No seal entries yet'}
        emptyMessage={search ? 'Try another name.' : 'Add an entry when covers are sealed.'}
        card={(r) => ({
          icon: 'stamper', title: r.material_name, subtitle: `${day(r.seal_date)} · ${r.user_name}`,
          right: `${fmt(r.sealed_qty)} sealed`, rightSub: r.damaged_qty > 0 ? `${fmt(r.damaged_qty)} damaged` : undefined,
          meta: r.remarks ? [r.remarks] : [],
        })} />
      <SealModal visible={add} lk={lk} onDismiss={() => setAdd(false)} onSaved={(m) => { setAdd(false); onToast(m); load(); }} />
    </View>
  );
}

/* ---------------- 2. Send to vendor ---------------- */
function IssueModal({ visible, lk, onDismiss, onSaved }) {
  const blank = () => ({ vendor_id: null, material_id: null, quantity: '', issue_date: todayStr(), packing_rate_id: null, reference_no: '', remarks: '' });
  const [f, setF] = useState(blank());
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (k) => (x) => setF((p) => ({ ...p, [k]: x }));
  useEffect(() => { if (visible) { setF(blank()); setErr(''); setSaving(false); } }, [visible]); // eslint-disable-line
  const vendors = lk.vendors.map((x) => ({ value: x.id, label: x.vendor_name }));
  // only covers that are already sealed can be sent (unsealed stock is not listed)
  const sealedCovers = lk.materials.filter((m) => m.sealed_available > 0);
  const mats = sealedCovers.map((m) => ({ value: m.id, label: `${m.material_name} (sealed ${fmt(m.sealed_available)} ${unitOf(m.unit)})` }));
  const packs = lk.packs.map((p) => ({ value: p.id, label: `${p.product_name} ${p.packing_size_label}` }));
  const mat = sealedCovers.find((m) => m.id === f.material_id);
  const save = async () => {
    if (!f.vendor_id) return setErr('Select the vendor');
    if (!f.material_id) return setErr('Select the cover');
    if (!(Number(f.quantity) > 0)) return setErr('Enter the quantity sent');
    setSaving(true); setErr('');
    try { const r = await api.post('/job-work/issues', f); setSaving(false); onSaved(`${r.data.data.issue_no} sent to ${r.data.data.vendor_name}`); }
    catch (e) { setErr(errMsg(e)); setSaving(false); }
  };
  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="truck-delivery-outline" maxWidth={560}
      title="Send to Vendor" subtitle="Sealed covers sent for job work. They leave the stock and are tracked with the vendor"
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} label="Send" />}>
      <View>
        <SelectField label="Vendor *" value={f.vendor_id} options={vendors} onChange={set('vendor_id')} />
        <SelectField label="Sealed cover *" value={f.material_id} options={mats} onChange={set('material_id')} />
        {!mats.length && <Text style={{ color: COLORS.warn, fontSize: 12.5, fontWeight: '600', marginBottom: 6 }}>No sealed cover yet. Do Seal Printing first.</Text>}
        <FormRow>
          <FormField label={`Quantity sent${mat ? ` (${unitOf(mat.unit)})` : ''} *`} numeric value={f.quantity} onChangeText={set('quantity')} />
          <DateField label="Date *" value={f.issue_date} onChangeText={set('issue_date')} />
        </FormRow>
        {!!mat && <Text style={hint}>{`Sealed and ready to send: ${fmt(mat.sealed_available)} ${unitOf(mat.unit)}`}</Text>}
        <SelectField label="Goods expected back (optional)" value={f.packing_rate_id} options={packs} onChange={set('packing_rate_id')} />
        <FormField label="Challan / reference no" value={f.reference_no} onChangeText={set('reference_no')} maxLength={60} />
        <FormField label="Remarks" value={f.remarks} onChangeText={set('remarks')} maxLength={255} />
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}

function IssueTab({ lk, canAdd, onToast }) {
  const [data, setData] = useState({ items: [] });
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [search, setSearch] = useState('');
  const [add, setAdd] = useState(false);
  const load = useCallback(async () => {
    setErr('');
    try { setData((await api.get('/job-work/issues')).data.data); } catch (e) { setErr(errMsg(e)); }
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);
  const shown = useMemo(() => {
    const n = search.trim().toLowerCase();
    return n ? data.items.filter((r) => `${r.issue_no} ${r.vendor_name} ${r.material_name} ${r.goods_name || ''}`.toLowerCase().includes(n)) : data.items;
  }, [data, search]);
  const open = data.items.filter((r) => r.status === 'OPEN').length;
  const status = (r) => <Badge tone={r.status === 'OPEN' ? 'warn' : 'ok'} text={r.status === 'OPEN' ? 'With vendor' : 'Closed'} />;
  const columns = [
    { key: 'issue_no', title: 'No / Date', flex: 1, render: (r) => <CellMain title={r.issue_no} sub={day(r.issue_date)} icon="truck-delivery-outline" /> },
    { key: 'vendor_name', title: 'Vendor', flex: 1.3, render: (r) => r.vendor_name },
    { key: 'material_name', title: 'Cover', flex: 1.4, render: (r) => <CellMain title={r.material_name} sub={r.goods_name ? `for ${r.goods_name}` : r.material_code} /> },
    { key: 'qty', title: 'Sent', flex: 0.7, align: 'right', strong: true, render: (r) => fmt(r.qty) },
    { key: 'goods_qty', title: 'Goods back', flex: 0.8, align: 'right', render: (r) => fmt(r.goods_qty) },
    { key: 'balance', title: 'With vendor', flex: 0.9, align: 'right', strong: true, color: (r) => (r.balance > 0 ? COLORS.warn : COLORS.text), render: (r) => fmt(r.balance) },
    { key: 'status', title: 'Status', flex: 0.9, render: status },
  ];
  return (
    <View style={{ flex: 1 }}>
      <PageToolbar icon="truck-delivery-outline" title="Send to Vendor" desc={`${data.items.length} entries · ${open} still with vendors`}
        search={search} onSearch={setSearch} placeholder="Search vendor / cover / no"
        addLabel="Send to Vendor" onAdd={canAdd ? () => setAdd(true) : null} />
      <DataTable columns={columns} data={shown} noun="entry" nounPlural="entries" loading={loading} error={err} onRetry={load}
        emptyIcon="truck-delivery-outline" emptyTitle={search ? 'No match' : 'Nothing sent yet'}
        emptyMessage={search ? 'Try another name.' : 'Press "Send to Vendor" when sealed covers go out for job work.'}
        card={(r) => ({
          icon: 'truck-delivery-outline', title: `${r.issue_no} · ${r.vendor_name}`, subtitle: `${r.material_name} · ${day(r.issue_date)}`,
          right: `${fmt(r.balance)} with vendor`, rightSub: `${fmt(r.qty)} sent`,
          meta: [status(r)],
        })} />
      <IssueModal visible={add} lk={lk} onDismiss={() => setAdd(false)} onSaved={(m) => { setAdd(false); onToast(m); load(); }} />
    </View>
  );
}

/* ---------------- 3. Receive goods ---------------- */
function ReceiptModal({ visible, lk, openIssues, onDismiss, onSaved }) {
  const blank = () => ({ issue_id: null, receipt_date: todayStr(), goods_qty: '', goods_weight: '', packing_rate_id: null, unit_cost: '', covers_returned: '', covers_damaged: '', reference_no: '', remarks: '', close_issue: false });
  const [f, setF] = useState(blank());
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (k) => (x) => setF((p) => ({ ...p, [k]: x }));
  useEffect(() => { if (visible) { setF(blank()); setErr(''); setSaving(false); } }, [visible]); // eslint-disable-line
  const issue = openIssues.find((i) => i.id === f.issue_id);
  const pickIssue = (id) => {
    const i = openIssues.find((x) => x.id === id);
    setF((p) => ({ ...p, issue_id: id, packing_rate_id: i && i.packing_rate_id ? i.packing_rate_id : p.packing_rate_id }));
  };
  const issues = openIssues.map((i) => ({ value: i.id, label: `${i.issue_no} · ${i.vendor_name} · ${i.material_name} (with vendor ${fmt(i.balance)})` }));
  const packs = lk.packs.map((p) => ({ value: p.id, label: `${p.product_name} ${p.packing_size_label}` }));
  const incoming = (Number(f.goods_qty) || 0) + (Number(f.covers_returned) || 0) + (Number(f.covers_damaged) || 0);
  // weighed kg -> packets we should have (kg x 1000 / pack grams) so a wrong count is noticed
  const pk = lk.packs.find((p) => p.id === f.packing_rate_id);
  const kg = Number(f.goods_weight) || 0;
  const grams = pk ? Number(pk.weight_grams) || 0 : 0;
  const expected = kg > 0 && grams > 0 ? Math.round((kg * 1000) / grams) : 0;
  const counted = Number(f.goods_qty) || 0;
  const diff = expected && counted ? counted - expected : 0;
  const left = issue ? Math.round((issue.balance - incoming) * 1000) / 1000 : 0;
  const save = async () => {
    if (!f.issue_id) return setErr('Select the job work sent to the vendor');
    if (!incoming && !f.close_issue) return setErr('Enter the goods received');
    if (Number(f.goods_qty) > 0 && !f.packing_rate_id) return setErr('Select the product pack size that came back');
    setSaving(true); setErr('');
    try { const r = await api.post('/job-work/receipts', f); setSaving(false); onSaved(`${r.data.data.goods_qty} packets added to Finished Goods${r.data.data.closed ? ' · job work closed' : ''}`); }
    catch (e) { setErr(errMsg(e)); setSaving(false); }
  };
  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="package-variant-closed-plus" maxWidth={600}
      title="Receive Goods" subtitle="Finished packets from the vendor are added to Finished Goods stock"
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} label="Save Receipt" />}>
      <View>
        <SelectField label="Sent to vendor (job work no) *" value={f.issue_id} options={issues} onChange={pickIssue} />
        {!openIssues.length && <Text style={{ color: COLORS.warn, fontSize: 12.5, fontWeight: '600', marginBottom: 6 }}>Nothing is with a vendor now. Use "Send to Vendor" first.</Text>}
        <DateField label="Date *" value={f.receipt_date} onChangeText={set('receipt_date')} />
        <SelectField label="Goods that came back (product + pack) *" value={f.packing_rate_id} options={packs} onChange={set('packing_rate_id')} />
        <FormRow>
          <FormField label="Weight received (kg)" numeric value={f.goods_weight} onChangeText={set('goods_weight')} hint="Weigh first, then count" />
          <FormField label="Packets counted (nos) *" digits value={f.goods_qty} onChangeText={set('goods_qty')} />
        </FormRow>
        {!!expected && <Text style={diff ? { color: COLORS.warn, fontSize: 12.5, fontWeight: '700', marginBottom: 6 } : hint}>{`${fmt(kg)} kg ÷ ${fmt(grams)} g = ${fmt(expected)} packets expected${diff ? ` · you entered ${fmt(counted)} (${diff < 0 ? `${fmt(-diff)} less` : `${fmt(diff)} more`})` : ''}`}</Text>}
        <FormRow>
          <FormField label="Cost per packet (optional)" numeric value={f.unit_cost} onChangeText={set('unit_cost')} />
          <FormField label="Challan / reference no" value={f.reference_no} onChangeText={set('reference_no')} maxLength={60} />
        </FormRow>
        <FormRow>
          <FormField label="Unused covers returned" numeric value={f.covers_returned} onChangeText={set('covers_returned')} hint="Go back to the material stock" />
          <FormField label="Covers damaged" numeric value={f.covers_damaged} onChangeText={set('covers_damaged')} hint="Spoiled at the vendor" />
        </FormRow>
        {!!issue && <Text style={hint}>{`With vendor now: ${fmt(issue.balance)} ${unitOf(issue.unit)} · after this receipt: ${fmt(Math.max(left, 0))}`}</Text>}
        <FormField label="Remarks" value={f.remarks} onChangeText={set('remarks')} maxLength={255} />
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 6 }}>
          <Switch value={!!f.close_issue} onValueChange={set('close_issue')} color={COLORS.green} />
          <Text style={{ marginLeft: 10, flex: 1, color: COLORS.text, fontSize: 13.5 }}>Close this job work (the vendor will not send anything more)</Text>
        </View>
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}

function ReceiptTab({ lk, canAdd, onToast }) {
  const [rec, setRec] = useState({ items: [] });
  const [iss, setIss] = useState({ items: [] });
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [search, setSearch] = useState('');
  const [add, setAdd] = useState(false);
  const load = useCallback(async () => {
    setErr('');
    try {
      const [a, b] = await Promise.all([api.get('/job-work/receipts'), api.get('/job-work/issues')]);
      setRec(a.data.data); setIss(b.data.data);
    } catch (e) { setErr(errMsg(e)); }
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);
  const openIssues = useMemo(() => iss.items.filter((i) => i.status === 'OPEN'), [iss]);
  const shown = useMemo(() => {
    const n = search.trim().toLowerCase();
    return n ? rec.items.filter((r) => `${r.issue_no} ${r.vendor_name} ${r.goods_name || ''} ${r.reference_no || ''}`.toLowerCase().includes(n)) : rec.items;
  }, [rec, search]);
  const columns = [
    { key: 'receipt_date', title: 'Date', flex: 0.8, render: (r) => day(r.receipt_date) },
    { key: 'issue_no', title: 'Job work', flex: 1.2, render: (r) => <CellMain title={r.issue_no} sub={r.vendor_name} icon="package-variant-closed-plus" /> },
    { key: 'goods_name', title: 'Goods', flex: 1.4, render: (r) => r.goods_name || '-' },
    { key: 'goods_weight', title: 'Weight (kg)', flex: 0.8, align: 'right', render: (r) => (r.goods_weight ? fmt(r.goods_weight) : '-') },
    { key: 'goods_qty', title: 'Packets added', flex: 0.9, align: 'right', strong: true, render: (r) => fmt(r.goods_qty) },
    { key: 'covers_returned', title: 'Returned', flex: 0.7, align: 'right', render: (r) => fmt(r.covers_returned) },
    { key: 'covers_damaged', title: 'Damaged', flex: 0.7, align: 'right', color: (r) => (r.covers_damaged > 0 ? COLORS.danger : COLORS.text), render: (r) => fmt(r.covers_damaged) },
    { key: 'user_name', title: 'By', flex: 0.8, render: (r) => r.user_name },
  ];
  return (
    <View style={{ flex: 1 }}>
      <PageToolbar icon="package-variant-closed-plus" title="Receive Goods" desc={`${rec.items.length} receipts · ${openIssues.length} job works waiting for goods`}
        search={search} onSearch={setSearch} placeholder="Search vendor / goods / no"
        addLabel="Receive Goods" onAdd={canAdd ? () => setAdd(true) : null} />
      <DataTable columns={columns} data={shown} noun="receipt" loading={loading} error={err} onRetry={load}
        emptyIcon="package-variant-closed-plus" emptyTitle={search ? 'No match' : 'No goods received yet'}
        emptyMessage={search ? 'Try another name.' : 'Press "Receive Goods" when the vendor gives the packed goods back.'}
        card={(r) => ({
          icon: 'package-variant-closed-plus', title: `${r.issue_no} · ${r.vendor_name}`, subtitle: `${r.goods_name || '-'} · ${day(r.receipt_date)}`,
          right: `${fmt(r.goods_qty)} packets`, rightSub: r.covers_damaged > 0 ? `${fmt(r.covers_damaged)} damaged` : undefined,
        })} />
      <ReceiptModal visible={add} lk={lk} openIssues={openIssues} onDismiss={() => setAdd(false)} onSaved={(m) => { setAdd(false); onToast(m); load(); }} />
    </View>
  );
}

// only="semiya" locks the screen to one process and hides the process switcher (the "Semiya Process" menu item).
export default function JobWorkHubScreen({ only }) {

  const { can } = useAuth();
  const canAdd = can('job_work', 'create');
   const [process, setProcess] = useState(only || 'general');
  const [tab, setTab] = useState(FIRST_TAB[only || 'general']);
  const [lk, setLk] = useState({ materials: [], vendors: [], packs: [] });
  const [note, setNote] = useState('');

  const pickProcess = (p) => { setProcess(p); setTab(FIRST_TAB[p]); setNote(''); };

  // dropdown data of the general screens (stock figures change after every entry, so it is read again whenever the tab changes).
  // The Asafoetida forms load their own dropdown data each time a form opens.
  useEffect(() => {
    if (process !== 'general') return undefined;
    let live = true;
    api.get('/job-work/lookups').then((r) => { if (live) setLk(r.data.data); }).catch(() => {});
    return () => { live = false; };
  }, [process, tab, note]);
  useEffect(() => { if (!note) return undefined; const t = setTimeout(() => setNote(''), 4000); return () => clearTimeout(t); }, [note]);

  const tabs = TABS_OF[process];
  const bar = { backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: COLORS.border };
  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
     {!only && <View style={bar}>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 12, paddingVertical: 8 }}>
          {PROCESSES.map((p) => {
            const on = p.key === process;
            return (
              <Pressable key={p.key} onPress={() => pickProcess(p.key)} accessibilityRole="button" accessibilityState={{ selected: on }}
                style={({ hovered }) => [{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, height: 36, borderRadius: 999, marginRight: 8, borderWidth: 1, borderColor: on ? COLORS.primary : COLORS.border, backgroundColor: on ? COLORS.primarySoft : '#fff' },
                  hovered && !on && { backgroundColor: COLORS.greyBg }]}>
                <MCI name={p.icon} size={17} color={on ? COLORS.primary : COLORS.textSoft} />
                <Text style={{ marginLeft: 7, fontSize: 13.5, fontWeight: on ? '800' : '600', color: on ? COLORS.primary : COLORS.textSoft }}>{p.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
   </View>}

      <View style={bar}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 12 }}>
          {tabs.map((t) => {
            const on = t.key === tab;
            return (
              <Pressable key={t.key} onPress={() => setTab(t.key)} accessibilityRole="tab" accessibilityState={{ selected: on }}
                style={({ hovered }) => [{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 3, borderBottomColor: on ? COLORS.primary : 'transparent' },
                  hovered && !on && { backgroundColor: COLORS.greyBg }]}>
                <MCI name={t.icon} size={20} color={on ? COLORS.primary : COLORS.textSoft} />
                <Text style={{ marginLeft: 8, fontSize: 14.5, fontWeight: on ? '800' : '600', color: on ? COLORS.primary : COLORS.textSoft }}>{t.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
      {!!note && (
        <View style={{ backgroundColor: COLORS.okBg, paddingVertical: 8, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center' }}>
          <MCI name="check-circle" size={18} color={COLORS.ok} />
          <Text style={{ marginLeft: 8, color: COLORS.ok, fontWeight: '700', fontSize: 13.5 }}>{note}</Text>
        </View>
      )}
      {process === 'general' && tab === 'seal' && <SealTab lk={lk} canAdd={canAdd} onToast={setNote} />}
      {process === 'general' && tab === 'issue' && <IssueTab lk={lk} canAdd={canAdd} onToast={setNote} />}
      {process === 'general' && tab === 'receipt' && <ReceiptTab lk={lk} canAdd={canAdd} onToast={setNote} />}
      {process === 'asafoetida' && tab === 'receive' && <ReceiveReadyTab canAdd={canAdd} onToast={setNote} />}
      {process === 'asafoetida' && tab === 'label' && <LabelStatusTab canAdd={canAdd} onToast={setNote} />}
      {process === 'asafoetida' && tab === 'fg' && <AsafoetidaFgTab />}
    </View>
  );
}
