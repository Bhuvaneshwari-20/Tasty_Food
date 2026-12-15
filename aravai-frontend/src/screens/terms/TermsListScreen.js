import React, { useCallback, useMemo, useState } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import TermsFormModal from '../../components/TermsFormModal';
import ConfirmDialog from '../../components/ConfirmDialog';
import PageToolbar from '../../components/PageToolbar';
import DataTable, { CellMain } from '../../components/ui/DataTable';
import { COLORS } from '../../theme';

const BLUE = '#2459C9';
// the text of a term (works with the usual column names)
const textOf = (t) => String(t?.term_text ?? t?.term ?? t?.terms ?? t?.condition ?? t?.description ?? t?.title ?? '');

// Edit / Delete buttons: small square icons in the table, labelled half-width buttons on cards (same as Material Master)
function Actions({ onEdit, onDelete, block }) {
  if (!onEdit && !onDelete) return null;
  const Btn = ({ icon, label, color, onPress }) => (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
      style={({ hovered, pressed }) => [a.btn, block && a.block, hovered && { backgroundColor: `${color}12`, borderColor: `${color}55` }, pressed && { opacity: 0.8 }]}>
      <MCI name={icon} size={16} color={color} />
      {block && <Text style={[a.text, { color }]}>{label}</Text>}
    </Pressable>
  );
  return (
    <View style={[a.row, block && { width: '100%' }]}>
      {!!onEdit && <Btn icon="pencil-outline" label="Edit" color={COLORS.primary} onPress={onEdit} />}
      {!!onDelete && <Btn icon="trash-can-outline" label="Delete" color={COLORS.danger} onPress={onDelete} />}
    </View>
  );
}

// Terms & Conditions master: the terms that can be ticked when making a Purchase Order.
export default function TermsListScreen() {
  const { can } = useAuth();
  const { toast } = useUi();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [form, setForm] = useState(null); // null = closed, {} = new term, term object = edit
  const [del, setDel] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setItems((await api.get('/terms')).data.data || []); setError(''); } catch (e) { setError(errMsg(e)); }
    setLoading(false);
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? items.filter((t) => textOf(t).toLowerCase().includes(q)) : items;
  }, [items, search]);

  const remove = async () => {
    setBusy(true);
    try { await api.delete(`/terms/${del.id}`); setDel(null); toast('Term deleted'); load(); } catch (e) { setDel(null); toast(errMsg(e)); }
    setBusy(false);
  };

  const onEdit = can('terms', 'edit') ? (t) => setForm(t) : null;
  const onDelete = can('terms', 'delete') ? (t) => setDel(t) : null;
  const rowActions = (t, block) => <Actions block={block} onEdit={onEdit && (() => onEdit(t))} onDelete={onDelete && (() => onDelete(t))} />;
  const subtitle = loading ? 'Loading…' : `${items.length} ${items.length === 1 ? 'term' : 'terms'}${search ? ' • filtered' : ''}`;

  const columns = [
    { key: 'term', title: 'Term / condition', flex: 6, sort: (t) => textOf(t).toLowerCase(),
      render: (t) => <CellMain title={textOf(t)} sub="Tick option in the Purchase Order" icon="file-document-outline" color={BLUE} /> },
    ...(onEdit || onDelete ? [{ key: 'actions', title: '', flex: 0.8, align: 'right', sort: false, render: (t) => rowActions(t, false) }] : []),
  ];

  return (
    <View style={s.wrap}>
      <PageToolbar icon="file-document-edit-outline" title="Terms & Conditions" desc="Terms you can tick when making a Purchase Order" subtitle={subtitle}
        search={search} onSearch={setSearch} placeholder="Search terms…" addLabel="Add Term" onAdd={can('terms', 'create') ? () => setForm({}) : null} />

      <DataTable columns={columns} data={shown} noun="term" total={shown.length}
        loading={loading} error={error} onRetry={load}
        emptyIcon="file-document-outline" emptyTitle="No terms found"
        emptyMessage={search ? 'Try a different search.' : 'Add the terms you want to tick in a Purchase Order.'}
        card={(t) => ({
          icon: 'file-document-outline', color: BLUE, title: textOf(t), subtitle: 'Tick option in the Purchase Order',
          meta: [(onEdit || onDelete) ? <View key="act" style={{ marginTop: 8 }}>{rowActions(t, true)}</View> : null],
        })} />

      <TermsFormModal visible={form !== null} term={form} initialText={form ? textOf(form) : ''} onDismiss={() => setForm(null)}
        onSaved={(edited) => { setForm(null); load(); toast(edited ? 'Term updated' : 'Term added'); }} />
      <ConfirmDialog visible={!!del} busy={busy} title="Delete term?"
        message={`"${del ? textOf(del) : ''}" will no longer appear in new Purchase Orders. Old POs keep their terms.`}
        confirmText="Delete" onConfirm={remove} onCancel={() => setDel(null)} />
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: COLORS.bg },
});

const a = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'flex-end' },
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', width: 34, height: 34, borderRadius: 9, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#fff', marginLeft: 6 },
  block: { flex: 1, width: undefined, height: 40, marginLeft: 0, marginRight: 8 },
  text: { fontSize: 13.5, fontWeight: '700', marginLeft: 6 },
});