import React, { useEffect, useState } from 'react';
import { View, ScrollView, StyleSheet } from 'react-native';
import { Button } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../../api';
import { useUi } from '../../ui';
import LoadingView from '../../components/LoadingView';
import EmptyView from '../../components/EmptyView';
import Container from '../../components/Container';
import FormField from '../../components/FormField';
import ConfirmDialog from '../../components/ConfirmDialog';
import { ErrorBox, InfoBox } from '../../components/FormBits';
import { DetailHeader, ActionBtn, Pill } from '../../components/DetailLayout';
import Block from '../../components/purchase/Block';
import AccessEditor from '../../components/users/AccessEditor';
import { COLORS } from '../../theme';

const BUILT_IN = ['Admin', 'User', 'Production Incharge', 'Store Incharge', 'Sales Department']; // the app looks these up by name

// Super Admin: a role = a ready-made set of rights. People who "follow the role" get exactly these rights.
export default function RoleEditScreen({ route, navigation }) {
  const id = route.params?.id;
  const isEdit = !!id;
  const { toast } = useUi();
  const [catalog, setCatalog] = useState(null);
  const [role, setRole] = useState(null);
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [mx, setMx] = useState({});
  const [err, setErr] = useState('');
  const [loadErr, setLoadErr] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const cat = (await api.get('/accounts/catalog')).data.data;
        setCatalog(cat);
        if (isEdit) {
          const r = cat.roles.find((x) => x.id === Number(id));
          if (!r) throw new Error('Role not found');
          setRole(r); setName(r.role_name); setDesc(r.description || ''); setMx(r.permissions);
        }
      } catch (e) { setLoadErr(errMsg(e)); }
    })();
  }, [id]); // eslint-disable-line

  if (loadErr) return <EmptyView error={loadErr} />;
  if (!catalog || (isEdit && !role)) return <LoadingView />;
  const fixed = !!role?.fixed;

  const save = async () => {
    if (!name.trim()) { setErr('Role name is required'); return; }
    setSaving(true); setErr('');
    try {
      const body = { role_name: name.trim(), description: desc.trim(), permissions: mx };
      if (isEdit) await api.put(`/accounts/roles/${id}`, body);
      else await api.post('/accounts/roles', body);
      toast(isEdit ? 'Role saved' : 'Role created');
      navigation.goBack();
    } catch (e) { setErr(errMsg(e)); }
    setSaving(false);
  };

  const remove = async () => {
    try { await api.delete(`/accounts/roles/${id}`); setConfirm(false); toast('Role deleted'); navigation.goBack(); }
    catch (e) { setConfirm(false); setErr(errMsg(e)); }
  };

  const canDelete = isEdit && !BUILT_IN.includes(role.role_name) && role.users === 0;
  const others = (catalog.roles || []).filter((r) => !r.fixed && r.id !== Number(id) && Object.keys(r.permissions).length);

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 110 }}>
        <DetailHeader color={COLORS.green}
          tile={<MCI name="account-group" size={30} color={COLORS.green} />}
          title={isEdit ? role.role_name : 'New role'}
          subtitle={isEdit ? (role.users ? `${role.users} account${role.users === 1 ? ' has' : 's have'} this role` : 'No accounts have this role yet') : 'A ready-made set of rights you can give to many people'}
          pills={fixed ? <Pill text="FIXED RIGHTS" color={COLORS.grey} bg={COLORS.greyBg} /> : null}
          actions={canDelete ? <ActionBtn outline icon="delete-outline" color={COLORS.danger} label="Delete role" onPress={() => setConfirm(true)} /> : null} />

        <Block title="ROLE">
          <FormField label="Role name *" value={name} onChangeText={setName} disabled={fixed || BUILT_IN.includes(role?.role_name)} />
          <FormField label="What this role does" value={desc} onChangeText={setDesc} disabled={fixed} />
        </Block>

        <Block title="RIGHTS OF THIS ROLE">
          {fixed
            ? <InfoBox text="Admin rights are fixed in the app. To change what one admin can do, open that person in Users and choose Own access." />
            : role?.users > 0 && <InfoBox text={`Saving changes the access of everyone who follows this role (people with Own access are not changed).`} />}
          <AccessEditor catalog={catalog} value={mx} onChange={setMx} readOnly={fixed} roles={others} />
        </Block>
      </ScrollView>

      {!fixed && (
        <View style={s.bar}>
          <Container maxWidth={900}>
            <View style={s.barIn}>
              <View style={{ flex: 1 }}>{!!err && <ErrorBox text={err} />}</View>
              <Button mode="outlined" onPress={() => navigation.goBack()} disabled={saving} textColor={COLORS.text} style={{ borderRadius: 10, borderColor: COLORS.border, marginLeft: 10 }}>Cancel</Button>
              <Button mode="contained" icon="check" onPress={save} loading={saving} disabled={saving} buttonColor={COLORS.green} style={{ borderRadius: 10, marginLeft: 10 }}>
                {isEdit ? 'Save role' : 'Create role'}
              </Button>
            </View>
          </Container>
        </View>
      )}

      <ConfirmDialog visible={confirm} onCancel={() => setConfirm(false)} onConfirm={remove} title="Delete this role?" confirmText="Delete"
        message={role ? `${role.role_name} will be removed. No account uses it.` : ''} />
    </View>
  );
}

const s = StyleSheet.create({
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: COLORS.border, paddingVertical: 10 },
  barIn: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16 },
});
