import React, { useCallback, useMemo, useState } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import GramFormModal from '../../components/GramFormModal';
import ConfirmDialog from '../../components/ConfirmDialog';
import PageToolbar from '../../components/PageToolbar';
import Badge from '../../components/Badge';
import DataTable, { CellMain } from '../../components/ui/DataTable';
import { COLORS } from '../../theme';

const BLUE = '#2459C9';

// "50 GM" -> { num: '50', unit: 'GM' }
const split = (label = '') => {
  const m = String(label).trim().match(/^([\d.,]+)\s*(.*)$/);
  return m ? { num: m[1], unit: m[2] || 'GM' } : { num: label, unit: '' };
};

// delete button (unused rows) or lock (in use)
export function RowDelete({ used, canDelete, onPress, label, block }) {
  if (used) {
    return (
      <View style={[a.btn, a.locked, block && a.block]}>
        <MCI name="lock-outline" size={15} color={COLORS.greyLight} />
        {block && <Text style={[a.text, { color: COLORS.grey }]}>In use</Text>}
      </View>
    );
  }
  if (!canDelete) return null;
  return (
    <Pressable onPress={onPress} accessibilityLabel={label} hitSlop={6}
      style={({ hovered }) => [a.btn, block && a.block, hovered && { backgroundColor: COLORS.dangerBg, borderColor: '#F5C9C3' }]}>
      <MCI name="trash-can-outline" size={16} color={COLORS.danger} />
      {block && <Text style={[a.text, { color: COLORS.danger }]}>Delete</Text>}
    </Pressable>
  );
}

// Gram master: the pack sizes that can be picked while adding a product.
export default function GramListScreen() {
  const { can } = useAuth();
  const { toast } = useUi();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [del, setDel] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setItems((await api.get('/grams')).data.data); setError(''); } catch (e) { setError(errMsg(e)); }
    setLoading(false);
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? items.filter((g) => g.label.toLowerCase().includes(q) || String(g.weight_grams).includes(q)) : items;
  }, [items, search]);

  const remove = async () => {
    setBusy(true);
    try { await api.delete(`/grams/${del.id}`); setDel(null); toast('Gram deleted'); load(); } catch (e) { setDel(null); toast(errMsg(e)); }
    setBusy(false);
  };

  const canDelete = can('gram', 'delete');
  const usedOf = (g) => Number(g.used_count) || 0;
  const usage = (g) => { const u = usedOf(g); return <Badge tone={u ? 'ok' : 'grey'} text={u ? `Used in ${u} product${u > 1 ? 's' : ''}` : 'Not used yet'} />; };

  const columns = [
    { key: 'label', title: 'Pack size', flex: 2, sort: (g) => Number(g.weight_grams) || 0, render: (g) => {
      const { num, unit } = split(g.label);
      return <CellMain title={`${num} ${unit}`.trim()} sub="Pack size" icon="scale" color={BLUE} />;
    } },
    { key: 'weight_grams', title: 'Weight (g)', flex: 1, align: 'right', mono: true, render: (g) => (g.weight_grams !== undefined && g.weight_grams !== null ? String(Number(g.weight_grams)) : null) },
    { key: 'used_count', title: 'Usage', flex: 1.6, sort: usedOf, render: usage },
    { key: 'actions', title: '', flex: 0.5, align: 'right', sort: false, render: (g) => <RowDelete used={usedOf(g)} canDelete={canDelete} onPress={() => setDel(g)} label={`Delete ${g.label}`} /> },
  ];

  return (
    <View style={s.wrap}>
      <PageToolbar icon="scale" title="Grams" desc="Pack sizes that can be picked while adding a product" count={items.length} noun="gram" search={search} onSearch={setSearch}
        placeholder="Search gram" addLabel="Add Gram" onAdd={can('gram', 'create') ? () => setShowForm(true) : null} />

      <DataTable columns={columns} data={shown} noun="pack size" loading={loading} error={error} onRetry={load}
        emptyIcon="scale" emptyTitle="No grams yet" emptyMessage="Add pack sizes like 50, 100, 200, 500 ..."
        card={(g) => {
          const { num, unit } = split(g.label);
          return {
            icon: 'scale', color: BLUE, title: `${num} ${unit}`.trim(), subtitle: 'Pack size', right: usage(g),
            meta: [(canDelete || usedOf(g)) ? <View key="d" style={{ marginTop: 6 }}><RowDelete block used={usedOf(g)} canDelete={canDelete} onPress={() => setDel(g)} label={`Delete ${g.label}`} /></View> : null],
          };
        }} />

      <GramFormModal visible={showForm} onDismiss={() => setShowForm(false)} onSaved={() => { setShowForm(false); load(); toast('Gram added'); }} />
      <ConfirmDialog visible={!!del} busy={busy} title="Delete gram?" message={`${del?.label || ''} will be removed from the list.`}
        confirmText="Delete" onConfirm={remove} onCancel={() => setDel(null)} />
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: COLORS.bg },
});

const a = StyleSheet.create({
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', width: 34, height: 34, borderRadius: 9, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#fff' },
  locked: { backgroundColor: COLORS.surface2 },
  block: { width: '100%', height: 40 },
  text: { fontSize: 13.5, fontWeight: '700', marginLeft: 6 },
});
