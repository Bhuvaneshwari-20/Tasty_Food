import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { Text } from 'react-native-paper';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import PageToolbar from '../../components/PageToolbar';
import ModalShell from '../../components/ModalShell';
import FormField from '../../components/FormField';
import FormRow from '../../components/FormRow';
import SelectField from '../../components/SelectField';
import DateField from '../../components/DateField';
import DataTable, { CellMain } from '../../components/ui/DataTable';
import { ErrorBox, ModalFooter } from '../../components/FormBits';
import { todayStr } from '../../productionUtils';
import { COLORS, fmt } from '../../theme';

const BLANK = { item_id: null, seal_date: todayStr(), sealed_qty: '', damaged_qty: '', remarks: '' };

function SealModal({ visible, covers, onDismiss, onSaved }) {
  const [f, setF] = useState(BLANK);
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (k) => (x) => setF((p) => ({ ...p, [k]: x }));
  useEffect(() => { if (visible) { setF({ ...BLANK, seal_date: todayStr() }); setErr(''); setSaving(false); } }, [visible]);
  const options = covers.map((c) => ({ value: c.id, label: `${c.item_name} (in store ${fmt(c.store_qty)})` }));
  const cover = covers.find((c) => c.id === f.item_id);
  const save = async () => {
    if (!f.item_id) return setErr('Select the cover');
    if (!f.sealed_qty && !f.damaged_qty) return setErr('Enter the sealed quantity');
    setSaving(true); setErr('');
    try { await api.post('/packing-items/seals', f); setSaving(false); onSaved(); }
    catch (e) { setErr(errMsg(e)); setSaving(false); }
  };
  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="stamper" maxWidth={560}
      title="Seal Printing Entry" subtitle="Covers sealed by us. Damaged covers are reduced from the store stock"
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} label="Save Entry" />}>
      <View>
        <SelectField label="Cover *" value={f.item_id} options={options} onChange={set('item_id')} />
        {!covers.length && <Text style={{ color: COLORS.warn, fontSize: 12.5, fontWeight: '600', marginBottom: 6 }}>No empty cover item yet. Add one in Packing Materials first.</Text>}
        <DateField label="Date *" value={f.seal_date} onChangeText={set('seal_date')} />
        <FormRow>
          <FormField label="Sealed quantity *" digits value={f.sealed_qty} onChangeText={set('sealed_qty')} />
          <FormField label="Damaged quantity" digits value={f.damaged_qty} onChangeText={set('damaged_qty')} hint="Spoiled while sealing" />
        </FormRow>
        {!!cover && <Text style={{ color: COLORS.grey, fontSize: 12.5, marginBottom: 6 }}>{`In store now: ${fmt(cover.store_qty)} ${String(cover.unit).toLowerCase()}`}</Text>}
        <FormField label="Remarks" value={f.remarks} onChangeText={set('remarks')} maxLength={255} />
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}

export default function SealPrintListScreen() {
  const { can } = useAuth();
  const canAdd = can('seal_print', 'create');
  const [data, setData] = useState({ items: [], covers: [] });
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [search, setSearch] = useState('');
  const [add, setAdd] = useState(false);

  const load = useCallback(async () => {
    setErr('');
    try { setData((await api.get('/packing-items/seals')).data.data); }
    catch (e) { setErr(errMsg(e)); }
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const shown = useMemo(() => {
    const n = search.trim().toLowerCase();
    return n ? data.items.filter((r) => `${r.item_name} ${r.item_code} ${r.remarks || ''}`.toLowerCase().includes(n)) : data.items;
  }, [data, search]);

  const columns = [
    { key: 'seal_date', title: 'Date', flex: 0.8, render: (r) => String(r.seal_date).slice(0, 10) },
    { key: 'item_name', title: 'Cover', flex: 1.6, render: (r) => <CellMain title={r.item_name} sub={r.item_code} icon="stamper" /> },
    { key: 'sealed_qty', title: 'Sealed', flex: 0.7, align: 'right', strong: true, render: (r) => fmt(r.sealed_qty) },
    { key: 'damaged_qty', title: 'Damaged', flex: 0.7, align: 'right', strong: true, color: (r) => (r.damaged_qty > 0 ? COLORS.danger : COLORS.text), render: (r) => fmt(r.damaged_qty) },
    { key: 'remarks', title: 'Remarks', flex: 1.4, render: (r) => r.remarks || '' },
    { key: 'user_name', title: 'By', flex: 0.9, render: (r) => r.user_name },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <PageToolbar icon="stamper" title="Seal Printing" desc={`${data.items.length} entries · covers sealed by us`}
        search={search} onSearch={setSearch} placeholder="Search cover / remarks"
        addLabel="Add Seal Entry" onAdd={canAdd ? () => setAdd(true) : null} />
      <DataTable columns={columns} data={shown} noun="entry" nounPlural="entries" loading={loading} error={err} onRetry={load}
        emptyIcon="stamper" emptyTitle={search ? 'No match' : 'No seal entries yet'}
        emptyMessage={search ? 'Try another name.' : 'Add an entry when covers are sealed.'}
        card={(r) => ({
          icon: 'stamper', title: r.item_name, subtitle: `${String(r.seal_date).slice(0, 10)} · ${r.user_name}`,
          right: `${fmt(r.sealed_qty)} sealed`, rightSub: r.damaged_qty > 0 ? `${fmt(r.damaged_qty)} damaged` : undefined,
          meta: r.remarks ? [r.remarks] : [],
        })} />
      <SealModal visible={add} covers={data.covers} onDismiss={() => setAdd(false)} onSaved={() => { setAdd(false); load(); }} />
    </View>
  );
}
