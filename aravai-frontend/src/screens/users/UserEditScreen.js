import React, { useEffect, useMemo, useState } from 'react';
import { View, ScrollView, Pressable, StyleSheet } from 'react-native';
import { Text, Button } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../../api';
import { useUi } from '../../ui';
import useLayout from '../../hooks/useLayout';
import LoadingView from '../../components/LoadingView';
import EmptyView from '../../components/EmptyView';
import Container from '../../components/Container';
import FormField from '../../components/FormField';
import SelectField from '../../components/SelectField';
import ConfirmDialog from '../../components/ConfirmDialog';
import { ErrorBox } from '../../components/FormBits';
import { DetailHeader, ActionBtn, Pill } from '../../components/DetailLayout';
import Block from '../../components/purchase/Block';
import AccessEditor, { normalise } from '../../components/users/AccessEditor';
import { COLORS, colorFor } from '../../theme';

const EMPTY = { full_name: '', username: '', password: '', mobile: '', email: '', role_id: null };

// Super Admin: add / edit one person - login, job role and exactly what they can do (own access or the role's).
export default function UserEditScreen({ route, navigation }) {
  const id = route.params?.id;
  const isEdit = !!id;
  const { toast } = useUi();
  const { isPhone } = useLayout();
  const [catalog, setCatalog] = useState(null);
  const [acc, setAcc] = useState(null);           // loaded account (edit)
  const [f, setF] = useState(EMPTY);
  const [mode, setMode] = useState('ROLE');        // ROLE = follows the role, CUSTOM = own access
  const [mx, setMx] = useState({});
  const [started, setStarted] = useState(false);  // own access already filled (loaded or started from the role)
  const [errors, setErrors] = useState({});
  const [err, setErr] = useState('');
  const [loadErr, setLoadErr] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [askDelete, setAskDelete] = useState(false);
  const set = (k) => (v) => setF((p) => ({ ...p, [k]: v }));

  useEffect(() => {
    (async () => {
      try {
        const cat = (await api.get('/accounts/catalog')).data.data;
        setCatalog(cat);
        if (isEdit) {
          const a = (await api.get(`/accounts/${id}`)).data.data;
          setAcc(a);
          setF({ full_name: a.full_name, username: a.username, password: '', mobile: a.mobile || '', email: a.email || '', role_id: a.role_id });
          setMode(a.custom_access ? 'CUSTOM' : 'ROLE');
          if (a.custom_access) { setMx(a.permissions); setStarted(true); }
        }
      } catch (e) { setLoadErr(errMsg(e)); }
    })();
  }, [id]); // eslint-disable-line

  const role = useMemo(() => catalog?.roles.find((r) => r.id === f.role_id), [catalog, f.role_id]);
  const roleOptions = useMemo(() => (catalog?.roles || []).map((r) => ({ value: r.id, label: `${r.role_name}${r.users ? `  (${r.users})` : ''}` })), [catalog]);
  const quickRoles = useMemo(() => (catalog?.roles || []).filter((r) => !r.fixed && Object.keys(r.permissions).length), [catalog]);

  if (loadErr) return <EmptyView error={loadErr} onRetry={() => navigation.replace('AccountEdit', { id })} />;
  if (!catalog || (isEdit && !acc)) return <LoadingView />;

  const shown = mode === 'CUSTOM' ? mx : (role?.permissions || {});
  // first switch to "Own access" starts from the role's rights; after that the own choices are kept while toggling
  const pickMode = (m) => {
    if (m === mode) return;
    if (m === 'CUSTOM' && !started) { setMx(normalise(catalog, role?.permissions || {})); setStarted(true); }
    setMode(m);
  };

  const validate = () => {
    const e = {};
    if (!f.full_name.trim()) e.full_name = 'Name is required';
    if (!isEdit && !/^[A-Za-z0-9._-]{3,50}$/.test(f.username.trim())) e.username = '3-50 letters / numbers, no spaces';
    if ((!isEdit || f.password) && f.password.length < 8) e.password = 'At least 8 characters';
    if (f.mobile && !/^[6-9]\d{9}$/.test(f.mobile)) e.mobile = '10-digit mobile number';
    if (f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email)) e.email = 'Email looks wrong';
    if (!f.role_id) e.role_id = 'Choose a role';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const save = async () => {
    if (!validate()) { setErr('Please fix the fields marked in red'); return; }
    setSaving(true); setErr('');
    const body = {
      full_name: f.full_name.trim(), mobile: f.mobile.trim(), email: f.email.trim(), role_id: f.role_id,
      password: f.password || undefined, access: { mode, permissions: mode === 'CUSTOM' ? mx : {} },
    };
    try {
      if (isEdit) await api.put(`/accounts/${id}`, body);
      else await api.post('/accounts', { ...body, username: f.username.trim() });
      toast(isEdit ? 'User saved. New access works from their next page load.' : 'User created');
      navigation.goBack();
    } catch (e) { setErr(errMsg(e)); }
    setSaving(false);
  };

  const toggleActive = async () => {
    try {
      await api.patch(`/accounts/${id}/active`, { is_active: !acc.is_active });
      setAcc({ ...acc, is_active: !acc.is_active }); setConfirm(false);
      toast(acc.is_active ? 'Account deactivated' : 'Account activated');
    } catch (e) { toast(errMsg(e)); }
  };

  const removeAccount = async () => {
    try {
      await api.delete(`/accounts/${id}`);
      setAskDelete(false); toast('Account deleted'); navigation.goBack();
    } catch (e) { setAskDelete(false); toast(errMsg(e)); }
  };

  const c = colorFor(f.full_name || 'New');
  const ModeCard = ({ k, icon, title, text }) => {
    const on = mode === k;
    return (
      <Pressable onPress={() => pickMode(k)} accessibilityRole="radio" accessibilityState={{ checked: on }}
        style={({ hovered }) => [s.mode, on && s.modeOn, hovered && !on && { borderColor: '#D9C9BC' }, isPhone ? { marginBottom: 8 } : { flex: 1, marginRight: k === 'ROLE' ? 10 : 0 }]}>
        <MCI name={on ? 'radiobox-marked' : 'radiobox-blank'} size={22} color={on ? COLORS.green : COLORS.grey} />
        <View style={{ flex: 1, marginLeft: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <MCI name={icon} size={16} color={on ? COLORS.green : COLORS.textSoft} />
            <Text style={[s.modeTitle, on && { color: COLORS.green }]}>{title}</Text>
          </View>
          <Text style={s.modeText}>{text}</Text>
        </View>
      </Pressable>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 110 }}>
        <DetailHeader color={c}
          tile={<Text style={{ fontSize: 28, fontWeight: '900', color: c }}>{(f.full_name || '+').trim().charAt(0).toUpperCase()}</Text>}
          title={isEdit ? acc.full_name : 'New user'}
          subtitle={isEdit ? `@${acc.username} · ${acc.role_name}${acc.last_login_at ? ` · last login ${String(acc.last_login_at).slice(0, 16).replace('T', ' ')}` : ' · never logged in'}` : 'Login, job role and what this person can do'}
          pills={isEdit ? (
            <>
              <Pill text={acc.is_active ? 'ACTIVE' : 'DEACTIVATED'} color={acc.is_active ? COLORS.ok : COLORS.danger} bg={acc.is_active ? COLORS.okBg : COLORS.dangerBg} />
              <Pill text={acc.custom_access ? 'OWN ACCESS' : 'FOLLOWS ROLE'} color={acc.custom_access ? COLORS.primary : COLORS.green} bg={acc.custom_access ? COLORS.primarySoft : COLORS.greenBg} />
            </>
          ) : null}
          actions={isEdit ? (
            <>
              <ActionBtn outline icon={acc.is_active ? 'account-off' : 'account-check'} color={acc.is_active ? COLORS.danger : COLORS.ok} label={acc.is_active ? 'Deactivate' : 'Activate'} onPress={() => setConfirm(true)} />
              <ActionBtn outline icon="trash-can-outline" color={COLORS.danger} label="Delete" onPress={() => setAskDelete(true)} />
            </>
          ) : null} />

        <Block title="LOGIN DETAILS">
          <View style={!isPhone && s.two}>
            <View style={!isPhone && s.col}><FormField label="Full name *" value={f.full_name} onChangeText={set('full_name')} error={errors.full_name} /></View>
            <View style={!isPhone && s.col}><FormField label="Username *" value={f.username} onChangeText={set('username')} error={errors.username} autoCapitalize="none" autoCorrect={false} disabled={isEdit} /></View>
          </View>
          <View style={!isPhone && s.two}>
            <View style={!isPhone && s.col}><FormField label={isEdit ? 'New password (blank = keep)' : 'Password * (min 8)'} value={f.password} onChangeText={set('password')} error={errors.password} secureTextEntry autoCapitalize="none" /></View>
            <View style={!isPhone && s.col}><FormField label="Mobile" numeric value={f.mobile} onChangeText={(t) => set('mobile')(t.replace(/\D/g, '').slice(0, 10))} error={errors.mobile} /></View>
          </View>
          <FormField label="Email" value={f.email} onChangeText={set('email')} error={errors.email} autoCapitalize="none" />
        </Block>

        <Block title="JOB ROLE">
          <SelectField label="Role *" value={f.role_id} options={roleOptions} onChange={set('role_id')} error={errors.role_id} />
          <Text style={s.hint}>The role is the person's job title. It also decides which alerts they get.{role?.fixed ? ' Admin rights are fixed in the app; choose "Own access" below to change them for this admin.' : ''}</Text>
        </Block>

        <Block title="WHAT CAN THIS PERSON DO?">
          <View style={!isPhone && { flexDirection: 'row' }}>
            <ModeCard k="ROLE" icon="account-group-outline" title={`Same as role${role ? ` (${role.role_name})` : ''}`}
              text="Changes when the role's rights are changed (Roles tab)." />
            <ModeCard k="CUSTOM" icon="tune-variant" title="Own access"
              text="Pick exactly which screens, rights and approvals. Combine several roles." />
          </View>
          <View style={{ height: 14 }} />
          {!role && mode === 'ROLE' ? <Text style={s.hint}>Choose a role first.</Text> : (
            <AccessEditor catalog={catalog} value={shown} readOnly={mode === 'ROLE'} onChange={setMx} roles={quickRoles} />
          )}
          {mode === 'ROLE' && !!role && (
            <Pressable onPress={() => pickMode('CUSTOM')} style={s.customise}>
              <MCI name="tune-variant" size={18} color={COLORS.primary} />
              <Text style={s.customiseText}>Change this person's access only</Text>
            </Pressable>
          )}
        </Block>
      </ScrollView>

      {/* save bar */}
      <View style={s.bar}>
        <Container maxWidth={900}>
          <View style={s.barIn}>
            <View style={{ flex: 1 }}>{!!err && <ErrorBox text={err} />}</View>
            <Button mode="outlined" onPress={() => navigation.goBack()} disabled={saving} textColor={COLORS.text} style={{ borderRadius: 10, borderColor: COLORS.border, marginLeft: 10 }}>Cancel</Button>
            <Button mode="contained" icon="check" onPress={save} loading={saving} disabled={saving} buttonColor={COLORS.green} style={{ borderRadius: 10, marginLeft: 10 }}>
              {isEdit ? 'Save changes' : 'Create user'}
            </Button>
          </View>
        </Container>
      </View>

      {isEdit && (
        <ConfirmDialog visible={confirm} onCancel={() => setConfirm(false)} onConfirm={toggleActive}
          title={acc.is_active ? 'Deactivate account?' : 'Activate account?'} confirmText={acc.is_active ? 'Deactivate' : 'Activate'}
          message={acc.is_active ? `${acc.full_name} will no longer be able to log in.` : `${acc.full_name} will be able to log in again.`} />
      )}
      {isEdit && (
        <ConfirmDialog visible={askDelete} onCancel={() => setAskDelete(false)} onConfirm={removeAccount}
          title="Delete account?" confirmText="Delete"
          message={`${acc.full_name} (@${acc.username}) will be removed permanently. If this person already has entries in the app, the system will refuse - deactivate the account instead.`} />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  two: { flexDirection: 'row', marginHorizontal: -6 },
  col: { flex: 1, marginHorizontal: 6 },
  hint: { color: COLORS.grey, fontSize: 12.5, fontWeight: '600', marginTop: 2 },
  mode: { flexDirection: 'row', alignItems: 'flex-start', padding: 14, borderRadius: 14, borderWidth: 1.5, borderColor: COLORS.border, backgroundColor: '#fff' },
  modeOn: { borderColor: COLORS.green, backgroundColor: COLORS.greenBg },
  modeTitle: { fontWeight: '900', color: COLORS.text, fontSize: 14.5, marginLeft: 6 },
  modeText: { color: COLORS.textSoft, fontSize: 12.5, marginTop: 3, fontWeight: '600' },
  customise: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', marginTop: 4, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1.5, borderColor: '#F0CFCF', backgroundColor: COLORS.primarySoft },
  customiseText: { color: COLORS.primary, fontWeight: '800', marginLeft: 8 },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: COLORS.border, paddingVertical: 10 },
  barIn: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16 },
});
