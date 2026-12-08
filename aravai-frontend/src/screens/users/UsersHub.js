import React, { useCallback, useMemo, useRef, useState } from 'react';
import { View, ScrollView, Pressable, RefreshControl, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import api, { errMsg } from '../../api';
import { useUi } from '../../ui';
import useLayout from '../../hooks/useLayout';
import Container from '../../components/Container';
import FadeIn from '../../components/FadeIn';
import PageToolbar from '../../components/PageToolbar';
import FilterChips from '../../components/FilterChips';
import ConfirmDialog from '../../components/ConfirmDialog';
import LoadingView from '../../components/LoadingView';
import EmptyView from '../../components/EmptyView';
import Badge from '../../components/Badge';
import DataTable, { CellMain } from '../../components/ui/DataTable';
import { COLORS, FONT, SHADOW, colorFor } from '../../theme';

const GOLD = COLORS.accentDeep;
const GOLD_BG = COLORS.accentSoft;
const TABS = [
  { value: 'users', label: 'Users', icon: 'account-multiple-outline' },
  { value: 'roles', label: 'Roles', icon: 'account-group-outline' },
  { value: 'approvals', label: 'Approvals', icon: 'check-decagram-outline' },
];
const when = (d) => (d ? String(d).slice(0, 16).replace('T', ' ') : 'never');

const Chip = ({ text, color = COLORS.textSoft, bg = COLORS.greyBg, icon }) => (
  <View style={[s.chip, { backgroundColor: bg, borderColor: `${color}22` }]}>
    {!!icon && <MCI name={icon} size={12} color={color} style={{ marginRight: 4 }} />}
    <Text style={[s.chipText, { color }]}>{text}</Text>
  </View>
);
const accessChips = (u) => (
  <View style={s.chips}>
    {u.access.groups.map((g) => <Chip key={g.key} text={`${g.title} ${g.screens}/${g.of}`} />)}
    {!u.access.groups.length && <Chip text="No screens" color={COLORS.danger} bg={COLORS.dangerBg} />}
  </View>
);
const approvalChips = (u) => (u.access.approvals.length ? (
  <View style={s.chips}>{u.access.approvals.map((a) => <Chip key={a} text={a} icon="check-decagram" color={GOLD} bg={GOLD_BG} />)}</View>
) : null);
const modeBadge = (u) => (u.custom_access
  ? <Badge tone="primary" dot={false} text="Own access" />
  : <Badge tone="green" dot={false} text="Follows role" />);

/* ------------------------------------------------------------------ role card */
function RoleCard({ r, onOpen }) {
  return (
    <Pressable onPress={onOpen} style={{ flex: 1 }}>
      {({ hovered, pressed }) => (
        <View style={[s.card, SHADOW.sm, { flex: 1 }, (hovered || pressed) && { borderColor: '#CFC6BC' }, pressed && { transform: [{ scale: 0.99 }] }]}>
          <View style={s.top}>
            <View style={[s.avatar, { backgroundColor: r.fixed ? COLORS.greyBg : COLORS.greenBg }]}>
              <MCI name={r.fixed ? 'shield-crown-outline' : 'account-group-outline'} size={21} color={r.fixed ? COLORS.textSoft : COLORS.green} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.name} numberOfLines={1}>{r.role_name}</Text>
              <Text style={s.sub} numberOfLines={1}>{r.description || (r.fixed ? 'Fixed rights' : 'No description')}</Text>
            </View>
            <Badge tone="grey" dot={false} text={`${r.users} ${r.users === 1 ? 'user' : 'users'}`} />
          </View>
          <View style={s.chips}>
            {r.access.groups.map((g) => <Chip key={g.key} text={`${g.title} ${g.screens}/${g.of}`} />)}
            {!r.access.groups.length && <Chip text="No rights yet" color={COLORS.danger} bg={COLORS.dangerBg} />}
          </View>
          {!!r.access.approvals.length && (
            <View style={s.chips}>{r.access.approvals.map((a) => <Chip key={a} text={a} icon="check-decagram" color={GOLD} bg={GOLD_BG} />)}</View>
          )}
          <View style={{ flex: 1 }} />
          <View style={s.foot}>
            <Text style={s.meta}>{r.fixed ? 'Rights fixed in the app' : 'Tap to change rights'}</Text>
            <MCI name="chevron-right" size={18} color={hovered ? COLORS.primary : COLORS.greyLight} />
          </View>
        </View>
      )}
    </Pressable>
  );
}

/* ------------------------------------------------------------------ approvals board */
function ApprovalsBoard({ data, onToggle }) {
  const { isPhone } = useLayout();
  return (
    <View>
      <View style={[s.note, { marginBottom: 14 }]}>
        <MCI name="information-outline" size={18} color={COLORS.green} />
        <Text style={s.noteText}>Tap a name to give or take away that approval. Super Admin can always approve. A person who follows a role is moved to Own access (their other rights stay the same).</Text>
      </View>
      {data.points.map((p) => {
        const n = p.approvers.length;
        return (
          <View key={p.module} style={[s.point, SHADOW.sm]}>
            <View style={[s.pointHead, isPhone && { flexDirection: 'column', alignItems: 'flex-start' }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
                <View style={s.pointIcon}><MCI name="check-decagram-outline" size={20} color={GOLD} /></View>
                <View style={{ flex: 1 }}>
                  <Text style={s.name}>{p.label}</Text>
                  <Text style={s.sub}>{p.text}</Text>
                </View>
              </View>
              <Text style={[s.count, !n && { color: COLORS.warn }]}>{n ? `${n} approver${n === 1 ? '' : 's'} + Super Admin` : 'Only Super Admin'}</Text>
            </View>
            <View style={[s.chips, { marginTop: 12 }]}>
              {data.people.map((u) => {
                const on = p.approvers.includes(u.id);
                return (
                  <Pressable key={u.id} onPress={() => onToggle(p, u, !on)} accessibilityRole="switch" accessibilityState={{ checked: on }}
                    style={({ hovered }) => [s.person, on && { backgroundColor: GOLD, borderColor: GOLD }, hovered && !on && { borderColor: GOLD, backgroundColor: GOLD_BG }]}>
                    <MCI name={on ? 'check-circle' : 'circle-outline'} size={16} color={on ? '#fff' : COLORS.greyLight} />
                    <Text style={[s.personText, on && { color: '#fff' }]}>{u.full_name}</Text>
                    <Text style={[s.personRole, on && { color: 'rgba(255,255,255,0.85)' }]}>{u.role_name}</Text>
                  </Pressable>
                );
              })}
              {!data.people.length && <Text style={s.sub}>No active users yet.</Text>}
            </View>
          </View>
        );
      })}
    </View>
  );
}

/* ------------------------------------------------------------------ hub */
export default function UsersHub({ navigation }) {
  const { toast } = useUi();
  const { pad, width, contentWidth, isWide } = useLayout();
  const [tab, setTab] = useState('users');
  const [users, setUsers] = useState(null);
  const [roles, setRoles] = useState(null);
  const [appr, setAppr] = useState(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [status, setStatus] = useState('active');
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (mode) => {
    if (mode === 'refresh') setRefreshing(true);
    try {
      const [u, r, a] = await Promise.all([api.get('/accounts'), api.get('/accounts/roles'), api.get('/accounts/approvals')]);
      setUsers(u.data.data); setRoles(r.data.data); setAppr(a.data.data); setError('');
    } catch (e) { setError(errMsg(e)); }
    setRefreshing(false);
  }, []);
  const first = useRef(true);
  useFocusEffect(useCallback(() => { load(first.current ? 'initial' : 'silent'); first.current = false; }, [load]));

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (users || []).filter((u) => (status === 'all' || (status === 'active' ? u.is_active : !u.is_active))
      && (!roleFilter || u.role_name === roleFilter)
      && (!q || `${u.full_name} ${u.username} ${u.role_name} ${u.mobile || ''}`.toLowerCase().includes(q)));
  }, [users, search, roleFilter, status]);

  const doToggleActive = async () => {
    setBusy(true);
    try {
      await api.patch(`/accounts/${confirm.u.id}/active`, { is_active: !confirm.u.is_active });
      toast(confirm.u.is_active ? 'Account deactivated' : 'Account activated'); setConfirm(null); load('silent');
    } catch (e) { toast(errMsg(e)); }
    setBusy(false);
  };
  const doApproval = async (p, u, value) => {
    setBusy(true);
    try {
      await api.patch(`/accounts/${u.id}/permission`, { module: p.module, action: 'approve', value });
      toast(value ? `${u.full_name} can now approve ${p.label}` : `${u.full_name} can no longer approve ${p.label}`);
      setConfirm(null); load('silent');
    } catch (e) { toast(errMsg(e)); }
    setBusy(false);
  };
  const askApproval = (p, u, value) => {
    if (u.custom_access) return doApproval(p, u, value);
    setConfirm({ kind: 'approval', p, u, value });
  };

  if (error && !users) return <EmptyView error={error} onRetry={() => load('initial')} />;
  if (!users || !roles || !appr) return <LoadingView />;

  const active = users.filter((u) => u.is_active).length;
  const custom = users.filter((u) => u.custom_access).length;
  const roleOpts = [{ value: '', label: 'All roles', count: users.length },
    ...roles.filter((r) => r.users).map((r) => ({ value: r.role_name, label: r.role_name, count: r.users }))];
  const avail = (isWide ? contentWidth : width) - pad * 2;
  const roleCols = avail >= 1100 ? 3 : avail >= 680 ? 2 : 1;

  const userActions = (u, block) => (
    <View style={[s.acts, block && { justifyContent: 'flex-start', flexWrap: 'wrap' }]}>
      <Pressable onPress={() => navigation.navigate('AccountEdit', { id: u.id })} hitSlop={6}
        style={({ hovered }) => [s.act, hovered && { borderColor: COLORS.primary, backgroundColor: COLORS.primarySoft }]}>
        <MCI name="shield-edit-outline" size={15} color={COLORS.primary} /><Text style={s.actText}>Edit & access</Text>
      </Pressable>
      <Pressable onPress={() => setConfirm({ kind: 'active', u })} hitSlop={6} accessibilityLabel={u.is_active ? 'Deactivate' : 'Activate'}
        style={({ hovered }) => [s.act, hovered && { borderColor: u.is_active ? COLORS.danger : COLORS.ok, backgroundColor: u.is_active ? COLORS.dangerBg : COLORS.okBg }]}>
        <MCI name={u.is_active ? 'account-off-outline' : 'account-check-outline'} size={15} color={u.is_active ? COLORS.danger : COLORS.ok} />
        {block && <Text style={[s.actText, { color: u.is_active ? COLORS.danger : COLORS.ok }]}>{u.is_active ? 'Deactivate' : 'Activate'}</Text>}
      </Pressable>
    </View>
  );

  const columns = [
    { key: 'full_name', title: 'User', flex: 1.6, render: (u) => <CellMain title={u.full_name} sub={`@${u.username}`} letter={u.full_name.trim().charAt(0).toUpperCase()} color={colorFor(u.full_name)} /> },
    { key: 'role_name', title: 'Role', flex: 1.2, render: (u) => (
      <View style={{ minWidth: 0 }}>
        <Text style={s.tdStrong} numberOfLines={1}>{u.role_name}</Text>
        <View style={{ marginTop: 4 }}>{modeBadge(u)}</View>
      </View>
    ) },
    { key: 'access', title: 'Access', flex: 2.6, sort: (u) => u.access.screens, render: (u) => (
      <View style={{ minWidth: 0 }}>{accessChips(u)}{approvalChips(u)}</View>
    ) },
    { key: 'last_login_at', title: 'Last login', flex: 1, sort: (u) => u.last_login_at || '', render: (u) => when(u.last_login_at) },
    { key: 'is_active', title: 'Status', flex: 0.8, sort: (u) => (u.is_active ? 1 : 0), render: (u) => <Badge tone={u.is_active ? 'ok' : 'danger'} text={u.is_active ? 'Active' : 'Off'} /> },
    { key: 'actions', title: '', flex: 1.7, align: 'right', sort: false, render: (u) => userActions(u, false) },
  ];

  const tabs = (
    <View style={s.tabs}>
      {TABS.map((t) => {
        const on = tab === t.value;
        return (
          <Pressable key={t.value} onPress={() => setTab(t.value)} accessibilityRole="tab" accessibilityState={{ selected: on }}
            style={({ hovered }) => [s.tab, on && s.tabOn, hovered && !on && { backgroundColor: COLORS.surface2 }]}>
            <MCI name={t.icon} size={17} color={on ? COLORS.primary : COLORS.grey} />
            <Text style={[s.tabText, on && { color: COLORS.primary }]}>{t.label}</Text>
            {t.value === 'users' && <View style={[s.tabCount, on && { backgroundColor: COLORS.primarySoft }]}><Text style={[s.tabCountText, on && { color: COLORS.primary }]}>{users.length}</Text></View>}
            {t.value === 'roles' && <View style={[s.tabCount, on && { backgroundColor: COLORS.primarySoft }]}><Text style={[s.tabCountText, on && { color: COLORS.primary }]}>{roles.length}</Text></View>}
          </Pressable>
        );
      })}
    </View>
  );

  return (
    <View style={s.wrap}>
      <PageToolbar icon="shield-account-outline" title="Users & Access"
        desc={`${active} active users · ${custom} with own access · ${roles.length} roles. Decide who sees what and who approves.`}
        search={tab === 'users' ? search : undefined} onSearch={tab === 'users' ? setSearch : undefined} placeholder="Search name / username / role / mobile"
        addLabel={tab === 'roles' ? 'Add Role' : 'Add User'}
        onAdd={tab === 'approvals' ? undefined : () => navigation.navigate(tab === 'roles' ? 'AccountRole' : 'AccountEdit', {})}>
        {tabs}
        {tab === 'users' && (
          <View style={{ marginTop: 10 }}>
            <FilterChips options={[{ value: 'active', label: 'Active', count: active }, { value: 'inactive', label: 'Deactivated', count: users.length - active }, { value: 'all', label: 'All' }]}
              value={status} onChange={setStatus} />
            {roleOpts.length > 2 && <FilterChips options={roleOpts} value={roleFilter} onChange={setRoleFilter} />}
          </View>
        )}
      </PageToolbar>

      {tab === 'users' && (
        <DataTable columns={columns} data={shown} noun="user" total={users.length} breakpoint={900}
          refreshing={refreshing} onRefresh={() => load('refresh')}
          onRowPress={(u) => navigation.navigate('AccountEdit', { id: u.id })} dimRow={(u) => !u.is_active}
          emptyIcon="account-search-outline" emptyTitle={users.length ? 'Nobody matches' : 'No users yet'} emptyMessage={users.length ? 'Try another filter or search.' : 'Tap Add User to create the first account.'}
          card={(u) => ({
            letter: u.full_name.trim().charAt(0).toUpperCase(), color: colorFor(u.full_name),
            title: u.full_name, subtitle: `@${u.username} · ${u.role_name}`,
            right: <Badge tone={u.is_active ? 'ok' : 'danger'} text={u.is_active ? 'Active' : 'Off'} />,
            meta: [
              <View key="m" style={{ marginTop: 2 }}>{modeBadge(u)}</View>,
              <View key="g">{accessChips(u)}</View>,
              approvalChips(u) ? <View key="p">{approvalChips(u)}</View> : null,
              { icon: 'clock-outline', text: `Last login ${when(u.last_login_at)}` },
              <View key="a" style={{ marginTop: 8 }}>{userActions(u, true)}</View>,
            ],
          })} />
      )}

      {tab !== 'users' && (
        <ScrollView contentContainerStyle={{ paddingBottom: 120 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load('refresh')} colors={[COLORS.primary]} />}>
          <Container>
            <View style={{ paddingHorizontal: pad, paddingTop: 14 }}>
              {tab === 'roles' && (
                <>
                  <View style={s.note}>
                    <MCI name="information-outline" size={18} color={COLORS.green} />
                    <Text style={s.noteText}>A role is a ready-made set of rights. Everyone who follows a role gets its rights. Open a role to change them, or add a new one.</Text>
                  </View>
                  <View style={s.grid}>
                    {roles.map((r, i) => (
                      <FadeIn key={r.id} delay={Math.min(i, 8) * 30} from={10} style={{ width: `${100 / roleCols}%`, padding: 6 }}>
                        <RoleCard r={r} onOpen={() => navigation.navigate('AccountRole', { id: r.id })} />
                      </FadeIn>
                    ))}
                  </View>
                </>
              )}
              {tab === 'approvals' && <ApprovalsBoard data={appr} onToggle={askApproval} />}
            </View>
          </Container>
        </ScrollView>
      )}

      <ConfirmDialog visible={!!confirm} busy={busy} onCancel={() => setConfirm(null)}
        onConfirm={() => (confirm.kind === 'active' ? doToggleActive() : doApproval(confirm.p, confirm.u, confirm.value))}
        title={confirm?.kind === 'active' ? (confirm.u.is_active ? 'Deactivate account?' : 'Activate account?') : (confirm?.value ? 'Give this approval?' : 'Take away this approval?')}
        confirmText={confirm?.kind === 'active' ? (confirm.u.is_active ? 'Deactivate' : 'Activate') : 'Yes, change'}
        message={!confirm ? '' : confirm.kind === 'active'
          ? (confirm.u.is_active ? `${confirm.u.full_name} will no longer be able to log in.` : `${confirm.u.full_name} will be able to log in again.`)
          : `${confirm.u.full_name} follows the role "${confirm.u.role_name}". They will be moved to Own access with the same rights, ${confirm.value ? 'plus' : 'minus'} approving ${confirm.p.label}.`} />
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: COLORS.bg },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 14, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  tab: { flexDirection: 'row', alignItems: 'center', height: 42, paddingHorizontal: 14, marginBottom: -1, borderBottomWidth: 2, borderBottomColor: 'transparent', borderTopLeftRadius: 8, borderTopRightRadius: 8 },
  tabOn: { borderBottomColor: COLORS.primary },
  tabText: { marginLeft: 8, fontWeight: '700', color: COLORS.grey, fontSize: 14 },
  tabCount: { marginLeft: 7, minWidth: 20, height: 19, borderRadius: 10, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.greyBg },
  tabCountText: { fontSize: 11, fontWeight: '700', color: COLORS.grey },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -6, marginTop: 8 },
  card: { backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: COLORS.border, padding: 16 },
  top: { flexDirection: 'row', alignItems: 'center' },
  avatar: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  name: { fontFamily: FONT.display, fontSize: 15.5, fontWeight: '800', color: COLORS.text, letterSpacing: -0.1 },
  sub: { color: COLORS.grey, fontSize: 12.5, fontWeight: '500', marginTop: 2 },
  tdStrong: { fontSize: 13.5, color: COLORS.text, fontWeight: '700' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 6 },
  chip: { flexDirection: 'row', alignItems: 'center', borderRadius: 6, borderWidth: 1, paddingHorizontal: 7, paddingVertical: 2, marginRight: 5, marginBottom: 4 },
  chipText: { fontSize: 11.5, fontWeight: '600' },
  foot: { flexDirection: 'row', alignItems: 'center', marginTop: 10, borderTopWidth: 1, borderTopColor: COLORS.line, paddingTop: 10 },
  meta: { flex: 1, color: COLORS.grey, fontSize: 12.5, fontWeight: '500' },
  acts: { flexDirection: 'row', justifyContent: 'flex-end' },
  act: { flexDirection: 'row', alignItems: 'center', height: 32, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#fff', marginLeft: 6, marginVertical: 2 },
  actText: { color: COLORS.primary, fontWeight: '700', fontSize: 12.5, marginLeft: 5 },
  note: { flexDirection: 'row', alignItems: 'flex-start', backgroundColor: COLORS.greenBg, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: '#C2E2D7' },
  noteText: { flex: 1, marginLeft: 8, color: COLORS.green, fontWeight: '600', fontSize: 13, lineHeight: 19 },
  point: { backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: COLORS.border, padding: 16, marginBottom: 12 },
  pointHead: { flexDirection: 'row', alignItems: 'center' },
  pointIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: GOLD_BG, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  count: { fontWeight: '700', color: GOLD, fontSize: 12.5, marginTop: 4 },
  person: { flexDirection: 'row', alignItems: 'center', borderRadius: 17, borderWidth: 1, borderColor: COLORS.border, paddingHorizontal: 11, height: 34, marginRight: 8, marginBottom: 8, backgroundColor: '#fff' },
  personText: { marginLeft: 6, fontWeight: '700', color: COLORS.text, fontSize: 13 },
  personRole: { marginLeft: 6, fontWeight: '500', color: COLORS.grey, fontSize: 11.5 },
});
