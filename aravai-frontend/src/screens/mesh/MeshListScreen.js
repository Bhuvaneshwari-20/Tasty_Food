import React, { useCallback, useMemo, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import MeshFormModal from '../../components/MeshFormModal';
import ConfirmDialog from '../../components/ConfirmDialog';
import PageToolbar from '../../components/PageToolbar';
import Badge from '../../components/Badge';
import DataTable, { CellMain } from '../../components/ui/DataTable';
import { RowDelete } from '../gram/GramListScreen';
import { COLORS } from '../../theme';

const PURPLE = '#6D4FA3';

export default function MeshListScreen() {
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
    try { setItems((await api.get('/mesh')).data.data); setError(''); } catch (e) { setError(errMsg(e)); }
    setLoading(false);
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const shown = useMemo(() => {
    const q = search.trim();
    return q ? items.filter((m) => String(m.mesh_size).includes(q)) : items;
  }, [items, search]);

  const remove = async () => {
    setBusy(true);
    try { await api.delete(`/mesh/${del.id}`); setDel(null); toast('Mesh size deleted'); load(); } catch (e) { setDel(null); toast(errMsg(e)); }
    setBusy(false);
  };

  const canDelete = can('mesh', 'delete');
  const usedOf = (m) => Number(m.used_count) || 0;
  const usage = (m) => { const u = usedOf(m); return <Badge tone={u ? 'ok' : 'grey'} text={u ? `Used in ${u} grinding entr${u > 1 ? 'ies' : 'y'}` : 'Not used yet'} />; };

  const columns = [
    { key: 'mesh_size', title: 'Mesh size', flex: 2, sort: (m) => Number(m.mesh_size) || 0, render: (m) => <CellMain title={`${m.mesh_size} MM`} sub="Mesh size" icon="grid" color={PURPLE} /> },
    { key: 'used_count', title: 'Usage', flex: 1.6, sort: usedOf, render: usage },
    { key: 'actions', title: '', flex: 0.5, align: 'right', sort: false, render: (m) => <RowDelete used={usedOf(m)} canDelete={canDelete} onPress={() => setDel(m)} label={`Delete ${m.mesh_size}`} /> },
  ];

  return (
    <View style={s.wrap}>
      <PageToolbar icon="grid" title="Mesh Size" desc="Sieve sizes used in grinding" count={items.length} noun="mesh size" search={search} onSearch={setSearch}
        placeholder="Search mesh size" addLabel="Add Mesh" onAdd={can('mesh', 'create') ? () => setShowForm(true) : null} />

      <DataTable columns={columns} data={shown} noun="mesh size" loading={loading} error={error} onRetry={load}
        emptyIcon="grid" emptyTitle="No mesh sizes yet" emptyMessage="Add 20, 40, 60 ..."
        card={(m) => ({
          icon: 'grid', color: PURPLE, title: `${m.mesh_size} MM`, subtitle: 'Mesh size', right: usage(m),
          meta: [(canDelete || usedOf(m)) ? <View key="d" style={{ marginTop: 6 }}><RowDelete block used={usedOf(m)} canDelete={canDelete} onPress={() => setDel(m)} label={`Delete ${m.mesh_size}`} /></View> : null],
        })} />

      <MeshFormModal visible={showForm} onDismiss={() => setShowForm(false)} onSaved={() => { setShowForm(false); load(); toast('Mesh size added'); }} />
      <ConfirmDialog visible={!!del} busy={busy} title="Delete mesh size?" message={`${del?.mesh_size || ''} will be removed from the list.`}
        confirmText="Delete" onConfirm={remove} onCancel={() => setDel(null)} />
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: COLORS.bg },
});
