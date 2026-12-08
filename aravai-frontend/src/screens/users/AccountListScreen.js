import React, { useCallback, useMemo, useRef, useState } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import PageToolbar from '../../components/PageToolbar';
import AccountFormModal from '../../components/AccountFormModal';
import UsersHub from './UsersHub';
import ConfirmDialog from '../../components/ConfirmDialog';
import Badge from '../../components/Badge';
import DataTable, { CellMain } from '../../components/ui/DataTable';
import { COLORS, colorFor } from '../../theme';

// Users module. Super Admin -> Users & Access hub (every account, roles, approvals). Admin -> the staff they created.
export default function AccountListScreen(props) {
  const { user } = useAuth();
  return user.role_name === 'Super Admin' ? <UsersHub {...props} /> : <StaffAccounts />;
}

function StaffAccounts() {
  const { user } = useAuth();
  const { toast } = useUi();
  const isSuper = user.role_name === 'Super Admin';
  const noun = isSuper ? 'admin' : 'user';

  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [form, setForm] = useState({ open: false, account: null });
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (mode) => {
    if (mode === 'refresh') setRefreshing(true);
    try { setRows((await api.get('/accounts')).data.data); setError(''); }
    catch (e) { setError(errMsg(e)); }
    setLoading(false); setRefreshing(false);
  }, []);
  const first = useRef(true);
  useFocusEffect(useCallback(() => { load(first.current ? 'initial' : 'silent'); first.current = false; }, [load]));

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? rows.filter((r) => `${r.full_name} ${r.username}`.toLowerCase().includes(q)) : rows;
  }, [rows, search]);

  const doToggle = async () => {
    setBusy(true);
    try {
      await api.patch(`/accounts/${confirm.id}/active`, { is_active: !confirm.is_active });
      toast(confirm.is_active ? 'Account deactivated' : 'Account activated');
      setConfirm(null); load('silent');
    } catch (e) { toast(errMsg(e)); }
    setBusy(false);
  };

  const actions = (it, block) => (
    <View style={[s.acts, block && { justifyContent: 'flex-start', flexWrap: 'wrap' }]}>
      <Pressable onPress={() => setForm({ open: true, account: it })} style={({ hovered }) => [s.act, hovered && { borderColor: COLORS.primary, backgroundColor: COLORS.primarySoft }]}>
        <MCI name="pencil-outline" size={15} color={COLORS.primary} /><Text style={s.actText}>Edit / password</Text>
      </Pressable>
      <Pressable onPress={() => setConfirm(it)} style={({ hovered }) => [s.act, hovered && { borderColor: it.is_active ? COLORS.danger : COLORS.ok }]}>
        <MCI name={it.is_active ? 'account-off-outline' : 'account-check-outline'} size={15} color={it.is_active ? COLORS.danger : COLORS.ok} />
        <Text style={[s.actText, { color: it.is_active ? COLORS.danger : COLORS.ok }]}>{it.is_active ? 'Deactivate' : 'Activate'}</Text>
      </Pressable>
    </View>
  );
  const status = (it) => <Badge tone={it.is_active ? 'ok' : 'danger'} text={it.is_active ? 'Active' : 'Deactivated'} />;

  const columns = [
    { key: 'full_name', title: 'Name', flex: 1.6, render: (it) => <CellMain title={it.full_name} sub={`@${it.username}`} letter={it.full_name.trim().charAt(0).toUpperCase()} color={colorFor(it.full_name)} /> },
    { key: 'role_name', title: 'Role', flex: 1.2, strong: true },
    { key: 'is_active', title: 'Status', flex: 1, sort: (it) => (it.is_active ? 1 : 0), render: status },
    { key: 'actions', title: '', flex: 1.8, align: 'right', sort: false, render: (it) => actions(it, false) },
  ];

  return (
    <View style={s.wrap}>
      <PageToolbar icon="account-key-outline" title={isSuper ? 'Admin Accounts' : 'Staff Accounts'} desc="People who can log in to the app" count={rows.length} noun={noun}
        search={search} onSearch={setSearch} placeholder="Search name / username"
        addLabel={`Add ${isSuper ? 'Admin' : 'User'}`} onAdd={() => setForm({ open: true, account: null })} />

      <DataTable columns={columns} data={shown} noun={noun} total={rows.length} loading={loading} error={error} onRetry={() => load('initial')}
        refreshing={refreshing} onRefresh={() => load('refresh')} dimRow={(it) => !it.is_active}
        emptyIcon="account-outline" emptyTitle={`No ${noun} accounts yet`} emptyMessage="Tap Add to create one."
        card={(it) => ({
          letter: it.full_name.trim().charAt(0).toUpperCase(), color: colorFor(it.full_name),
          title: it.full_name, subtitle: `@${it.username} · ${it.role_name}`, right: status(it),
          meta: [<View key="a" style={{ marginTop: 4 }}>{actions(it, true)}</View>],
        })} />

      <AccountFormModal visible={form.open} account={form.account} onDismiss={() => setForm({ open: false, account: null })}
        onSaved={(edited) => { setForm({ open: false, account: null }); load('silent'); toast(edited ? 'Account updated' : `${isSuper ? 'Admin' : 'User'} created`); }} />

      <ConfirmDialog visible={!!confirm} busy={busy} onCancel={() => setConfirm(null)} onConfirm={doToggle}
        title={confirm?.is_active ? 'Deactivate account?' : 'Activate account?'}
        confirmText={confirm?.is_active ? 'Deactivate' : 'Activate'}
        message={confirm ? (confirm.is_active
          ? `${confirm.full_name} will no longer be able to log in.`
          : `${confirm.full_name} will be able to log in again.`) : ''} />
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: COLORS.bg },
  acts: { flexDirection: 'row', justifyContent: 'flex-end' },
  act: { flexDirection: 'row', alignItems: 'center', height: 32, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#fff', marginLeft: 6, marginVertical: 2 },
  actText: { color: COLORS.primary, fontWeight: '700', fontSize: 12.5, marginLeft: 5 },
});
