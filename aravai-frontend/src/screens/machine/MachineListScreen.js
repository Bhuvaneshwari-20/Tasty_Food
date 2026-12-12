import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, ScrollView, Pressable, Modal, Animated, RefreshControl, StyleSheet, useWindowDimensions } from 'react-native';
import { Text, Button, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import MachineFormModal, { DynamicSelect, useMachineTypes, notifyMachineTypesChanged, subscribeMachineTypes, MACHINE_STATUS, STATUS_STYLE, statusLabel, typeIcon, fmtDateTime, fmtDay } from '../../components/MachineFormModal';
import MachineQrModal from '../../components/MachineQrModal';
import ModalShell from '../../components/ModalShell';
import ConfirmDialog from '../../components/ConfirmDialog';
import PageToolbar from '../../components/PageToolbar';
import FilterChips from '../../components/FilterChips';
import usePagedList from '../../hooks/usePagedList';
import useDebounce from '../../hooks/useDebounce';
import Badge from '../../components/Badge';
import useLayout from '../../hooks/useLayout';
import DataTable, { CellMain, CellSub } from '../../components/ui/DataTable';
import FormField from '../../components/FormField';
import { ErrorBox, ModalFooter } from '../../components/FormBits';
import { COLORS, FONT, SHADOW, fmt } from '../../theme';

// ===== machine card (only the status badge is clickable; the pencil opens the full form) =====
// Small round icon button with a hover tooltip (web) + accessibility label (phones / screen readers).
function IconAction({ icon, color, bg, label, onPress }) {
  const [tip, setTip] = useState(false);
  return (
    <View style={{ marginLeft: 8 }}>
      {tip && (
        <View style={mc.tipWrap} pointerEvents="none"><View style={mc.tip}><Text style={mc.tipText}>{label}</Text></View></View>
      )}
      <Pressable onPress={onPress} onHoverIn={() => setTip(true)} onHoverOut={() => setTip(false)} accessibilityRole="button" accessibilityLabel={label}
        style={({ hovered, pressed }) => [mc.iconBtn, (hovered || pressed) && { backgroundColor: bg, borderColor: `${color}55` }]}>
        <MCI name={icon} size={16} color={color} />
      </Pressable>
    </View>
  );
}

// Status badge that opens the status popup (read-only without edit right)
function StatusBadge({ item, canEdit, onStatus }) {
  const st = STATUS_STYLE[item.status] || STATUS_STYLE.IDLE;
  return (
    <Pressable disabled={!canEdit} onPress={() => onStatus(item)} accessibilityRole="button" accessibilityLabel={`Change status, now ${statusLabel(item.status)}`}
      style={({ hovered }) => [mc.badge, { backgroundColor: st.bg, borderColor: `${st.color}33` }, hovered && canEdit && { borderColor: st.color }]}>
      <View style={[mc.dot, { backgroundColor: st.color }]} />
      <Text style={[mc.badgeText, { color: st.color }]}>{statusLabel(item.status)}</Text>
      {canEdit && <MCI name="chevron-down" size={14} color={st.color} />}
    </Pressable>
  );
}

function MachineActions({ item, canEdit, canDelete, onEdit, onQr, onDelete }) {
  return (
    <View style={mc.actions}>
      {canEdit && <IconAction icon="pencil-outline" color={COLORS.primary} bg={COLORS.primarySoft} label="Edit machine" onPress={() => onEdit(item)} />}
      <IconAction icon="qrcode" color={COLORS.textSoft} bg={COLORS.greyBg} label="QR code" onPress={() => onQr(item)} />
      {canDelete && <IconAction icon="trash-can-outline" color={COLORS.danger} bg={COLORS.dangerBg} label="Delete machine" onPress={() => onDelete(item)} />}
    </View>
  );
}

// Small popup opened by the status badge: tap a status and it is saved straight away.
function StatusPopup({ machine, busy, onPick, onClose }) {
  const cur = machine ? machine.status : null;
  return (
    <Modal visible={!!machine} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={sp.backdrop} onPress={busy ? undefined : onClose}>
        <Pressable style={sp.box} onPress={() => {}}>
          <Text style={sp.title}>Change status</Text>
          <Text style={sp.sub} numberOfLines={1}>{machine ? `${machine.machine_name} · ${machine.machine_code}` : ''}</Text>
          {MACHINE_STATUS.map((o) => {
            const c = STATUS_STYLE[o.value]; const on = cur === o.value;
            return (
              <Pressable key={o.value} disabled={busy} onPress={() => onPick(o.value)} accessibilityRole="button" accessibilityLabel={`Set status ${o.label}`}
                style={({ hovered }) => [sp.row, on && { backgroundColor: c.bg }, hovered && !on && { backgroundColor: COLORS.surface2 }]}>
                <View style={[sp.dot, { backgroundColor: c.color }]} />
                <Text style={[sp.label, on && { color: c.color }]}>{o.label}</Text>
                {on && <MCI name="check" size={18} color={c.color} />}
              </Pressable>
            );
          })}
          {busy && <ActivityIndicator style={{ marginTop: 10 }} color={COLORS.primary} />}
          <Button compact textColor={COLORS.grey} style={{ marginTop: 6 }} onPress={onClose} disabled={busy}>Cancel</Button>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
const sp = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(23,17,14,0.5)', alignItems: 'center', justifyContent: 'center', padding: 16 },
  box: { width: '100%', maxWidth: 340, backgroundColor: '#fff', borderRadius: 16, padding: 16, ...SHADOW.lg },
  title: { fontFamily: FONT.display, fontSize: 17, fontWeight: '800', color: COLORS.text },
  sub: { fontSize: 13, fontWeight: '500', color: COLORS.grey, marginTop: 2, marginBottom: 10 },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 11, borderRadius: 10, marginBottom: 2 },
  dot: { width: 9, height: 9, borderRadius: 5, marginRight: 12 },
  label: { flex: 1, fontSize: 15, fontWeight: '600', color: COLORS.text },
});

const mc = StyleSheet.create({
  chip: { alignSelf: 'flex-start', backgroundColor: COLORS.surface2, borderWidth: 1, borderColor: COLORS.line, borderRadius: 7, paddingHorizontal: 8, paddingVertical: 2, maxWidth: '100%' },
  chipText: { fontSize: 12, fontWeight: '600', color: COLORS.textSoft },
  badge: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', borderRadius: 7, borderWidth: 1, paddingHorizontal: 8, paddingVertical: 3 },
  dot: { width: 6, height: 6, borderRadius: 3, marginRight: 6 },
  badgeText: { fontSize: 11.5, fontWeight: '700', marginRight: 2 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end' },
  iconBtn: { width: 34, height: 34, borderRadius: 9, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  tipWrap: { position: 'absolute', bottom: 40, right: -40, width: 130, alignItems: 'center', zIndex: 10 },
  tip: { backgroundColor: COLORS.ink2, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4 },
  tipText: { color: '#fff', fontSize: 12, fontWeight: '600' },
});

// ===== add / rename machine type =====

// Add / rename a machine type. type = null -> add.
function MachineTypeFormModal({ visible, type, onDismiss, onSaved }) {
  const [name, setName] = useState('');
  const [fieldErr, setFieldErr] = useState('');
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setName(type ? type.name : ''); setFieldErr(''); setErr(''); setSaving(false);
  }, [visible, type]);

  const save = async () => {
    const n = name.trim();
    if (!n) { setFieldErr('Enter the machine type name'); return; }
    setSaving(true); setErr('');
    try {
      const r = type ? await api.put(`/machines/types/${type.id}`, { name: n }) : await api.post('/machines/types', { name: n });
      setSaving(false);
      onSaved && onSaved(r.data.data, !!type);
    } catch (e) { setErr(errMsg(e)); setSaving(false); }
  };

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="shape-outline" maxWidth={460}
      title={type ? 'Edit Machine Type' : 'Add Machine Type'} subtitle="Machine type master"
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} label={type ? 'Update Type' : 'Save Type'} />}>
      <View>
        <FormField label="Machine type name *" value={name} onChangeText={(t) => { setName(t); setFieldErr(''); }} error={fieldErr} maxLength={100} />
        <Text style={{ fontSize: 12, color: COLORS.grey, fontWeight: '600', marginBottom: 8 }}>
          {type ? 'Renaming changes how this type is shown everywhere. Machines already using it stay linked. Every change is saved in the history.'
            : 'The new type appears in the machine form dropdown straight away.'}
        </Text>
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}

// ===== type history / activity log =====

const ACTION = {
  CREATED: { label: 'Created', icon: 'plus-circle', color: COLORS.ok, bg: COLORS.okBg },
  UPDATED: { label: 'Updated', icon: 'pencil-circle', color: COLORS.primary, bg: COLORS.primarySoft },
  DELETED: { label: 'Deleted', icon: 'delete-circle', color: COLORS.danger, bg: COLORS.dangerBg },
};
const KEY_LABEL = { name: 'Name', deleted: 'Deleted', restored: 'Restored', reassigned_machines: 'Machines moved', reassigned_to: 'Moved to' };
const show = (x) => (x === undefined || x === null ? '-' : typeof x === 'boolean' ? (x ? 'Yes' : 'No') : String(x));

// Human readable lines for one audit row: what happened and what changed (previous -> new).
function describe(it) {
  const prev = it.previous_value || {};
  const next = it.new_value || {};
  if (it.action === 'CREATED') {
    return [next.restored ? `Restored from deleted as "${next.name}"` : `Created as "${next.name || it.machine_type_name}"`];
  }
  if (it.action === 'DELETED') {
    const out = ['Deleted (soft delete - history kept)'];
    if (next.reassigned_machines) out.push(`${next.reassigned_machines} machine${next.reassigned_machines === 1 ? '' : 's'} moved to "${next.reassigned_to}"`);
    return out;
  }
  const keys = Array.from(new Set([...Object.keys(prev), ...Object.keys(next)]));
  const diffs = keys.filter((k) => JSON.stringify(prev[k]) !== JSON.stringify(next[k]));
  return diffs.length ? diffs.map((k) => `${KEY_LABEL[k] || k}: "${show(prev[k])}"  →  "${show(next[k])}"`) : ['Saved without changes'];
}

// View History / Activity Log for one machine type (also works after the type was deleted).
function MachineTypeHistoryModal({ visible, type, onDismiss }) {
  const { width } = useWindowDimensions();
  const panel = Math.min(width, 440);
  const slide = useRef(new Animated.Value(panel)).current;
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setData(null); setError('');
    if (!type) return;
    try { const r = await api.get(`/machines/types/${type.id}/history`); setData(r.data.data); } catch (e) { setError(errMsg(e)); }
  }, [type]);
  useEffect(() => { if (visible && type) load(); }, [visible, type, load]);

  // slide in from the right when opened, slide out before closing
  useEffect(() => {
    if (!visible) return;
    slide.setValue(panel);
    Animated.timing(slide, { toValue: 0, duration: 250, useNativeDriver: false }).start();
  }, [visible, panel, slide]);
  const close = () => Animated.timing(slide, { toValue: panel, duration: 200, useNativeDriver: false }).start(() => onDismiss());

  const items = data ? data.items : [];
  const created = items.slice().reverse().find((i) => i.action === 'CREATED');
  const deleted = items.find((i) => i.action === 'DELETED');

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={close}>
      <View style={hs.wrap}>
        <Pressable style={hs.shade} onPress={close} accessibilityLabel="Close history" />
        <Animated.View style={[hs.panel, { width: panel, transform: [{ translateX: slide }] }]}>
          <View style={hs.head}>
            <View style={hs.headIcon}><MCI name="history" size={20} color={COLORS.primary} /></View>
            <View style={{ flex: 1 }}>
              <Text style={hs.title}>Activity History</Text>
              <Text style={hs.subtitle} numberOfLines={1}>{type ? type.name : ''}</Text>
            </View>
            <Pressable onPress={close} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close">
              <MCI name="close" size={22} color={COLORS.grey} />
            </Pressable>
          </View>

          <View style={hs.content}>
        {!data && !error && <ActivityIndicator style={{ margin: 30 }} color={COLORS.primary} />}
        <ErrorBox text={error} />
        {!!error && <Button mode="outlined" textColor={COLORS.text} style={{ borderRadius: 12, borderColor: COLORS.border }} onPress={load}>Retry</Button>}

        {data && (
          <>
            <View style={hs.summary}>
              <Text style={hs.sumLine}><Text style={hs.sumKey}>Created: </Text>{created ? `${fmtDateTime(created.performed_at)} by ${created.performed_by_name || 'Unknown user'}` : 'No record'}</Text>
              {!!deleted && <Text style={[hs.sumLine, { color: COLORS.danger }]}><Text style={hs.sumKey}>Deleted: </Text>{fmtDateTime(deleted.performed_at)} by {deleted.performed_by_name || 'Unknown user'}</Text>}
              <Text style={hs.sumLine}><Text style={hs.sumKey}>Total actions: </Text>{items.length}</Text>
            </View>

            <ScrollView style={{ flex: 1 }} nestedScrollEnabled>
              {!items.length && <Text style={hs.empty}>No activity recorded yet</Text>}
              {items.map((it, i) => {
                const a = ACTION[it.action] || ACTION.UPDATED;
                return (
                  <View key={it.id} style={hs.item}>
                    <View style={hs.rail}>
                      <View style={[hs.iconWrap, { backgroundColor: a.bg }]}><MCI name={a.icon} size={20} color={a.color} /></View>
                      {i < items.length - 1 && <View style={hs.line} />}
                    </View>
                    <View style={hs.body}>
                      <View style={hs.top}>
                        <Text style={[hs.action, { color: a.color }]}>{a.label}</Text>
                        <Text style={hs.when}>{fmtDateTime(it.performed_at)}</Text>
                      </View>
                      <Text style={hs.who}>by {it.performed_by_name || 'Unknown user'}</Text>
                      {describe(it).map((t, k) => <Text key={k} style={hs.change}>{t}</Text>)}
                    </View>
                  </View>
                );
              })}
            </ScrollView>
          </>
        )}
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const hs = StyleSheet.create({
  wrap: { flex: 1, flexDirection: 'row', justifyContent: 'flex-end', overflow: 'hidden' },
  shade: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: 'rgba(23,17,14,0.5)' },
  panel: { height: '100%', backgroundColor: '#fff', ...SHADOW.lg },
  head: { flexDirection: 'row', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  headIcon: { width: 40, height: 40, borderRadius: 12, marginRight: 12, backgroundColor: COLORS.primarySoft, alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: FONT.display, fontSize: 17, fontWeight: '800', color: COLORS.text },
  subtitle: { fontSize: 13, fontWeight: '500', color: COLORS.grey },
  content: { flex: 1, padding: 16 },
  summary: { backgroundColor: COLORS.surface2, borderRadius: 10, padding: 12, marginBottom: 14, borderWidth: 1, borderColor: COLORS.line },
  sumLine: { fontSize: 13, fontWeight: '500', color: COLORS.text, marginVertical: 2 },
  sumKey: { fontWeight: '700', color: COLORS.grey },
  empty: { textAlign: 'center', color: COLORS.grey, fontWeight: '500', padding: 20 },
  item: { flexDirection: 'row' },
  rail: { alignItems: 'center', width: 40 },
  iconWrap: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  line: { flex: 1, width: 2, backgroundColor: COLORS.border, marginVertical: 2 },
  body: { flex: 1, paddingBottom: 18, paddingLeft: 6 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' },
  action: { fontSize: 14.5, fontWeight: '700' },
  when: { fontSize: 12, fontWeight: '500', color: COLORS.grey },
  who: { fontSize: 13, fontWeight: '600', color: COLORS.text, marginTop: 2 },
  change: { fontSize: 13, fontWeight: '500', color: COLORS.grey, marginTop: 4 },
});

// ===== Machine Type Management tab =====

const FILTERS = [{ value: 'active', label: 'Active' }, { value: 'deleted', label: 'Deleted' }, { value: 'all', label: 'All' }];

function TypeActions({ t, canEdit, canDelete, onEdit, onDelete, onHistory }) {
  const deleted = !!t.deleted_at;
  return (
    <View style={mc.actions}>
      <IconAction icon="history" color={COLORS.textSoft} bg={COLORS.greyBg} label="View history" onPress={() => onHistory(t)} />
      {!deleted && canEdit && <IconAction icon="pencil-outline" color={COLORS.primary} bg={COLORS.primarySoft} label="Edit type" onPress={() => onEdit(t)} />}
      {!deleted && canDelete && <IconAction icon="trash-can-outline" color={COLORS.danger} bg={COLORS.dangerBg} label="Delete type" onPress={() => onDelete(t)} />}
    </View>
  );
}
const typeBadge = (t) => (t.deleted_at
  ? <Badge tone="danger" text="Deleted" />
  : <Badge tone={t.machine_count ? 'info' : 'grey'} dot={false} text={`${t.machine_count} machine${t.machine_count === 1 ? '' : 's'}`} />);

// "Machine Type Management" tab: add / edit / delete types, search, filter, history.
function MachineTypesTab({ tabs }) {
  const { can } = useAuth();
  const { toast } = useUi();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('active');
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState(null);      // null closed | {type:null} add | {type} edit
  const [hist, setHist] = useState(null);
  const [del, setDel] = useState(null);        // unused type -> simple confirm
  const [move, setMove] = useState(null);      // used type -> { type, to }
  const [moveErr, setMoveErr] = useState('');
  const [busy, setBusy] = useState(false);
  const dSearch = useDebounce(search, 400);

  const load = useCallback(async (mode = 'initial') => {
    if (mode === 'initial') setLoading(true);
    if (mode === 'refresh') setRefreshing(true);
    try {
      const r = await api.get('/machines/types', { params: { search: dSearch || undefined, status } });
      setItems(r.data.data.items || []); setError('');
    } catch (e) { setError(errMsg(e)); }
    setLoading(false); setRefreshing(false);
  }, [dSearch, status]);

  useEffect(() => { load('initial'); }, [load]);
  useEffect(() => subscribeMachineTypes(() => load('silent')), [load]);

  const changed = () => { notifyMachineTypesChanged(); };

  const startDelete = (t) => { if (t.machine_count > 0) { setMoveErr(''); setMove({ type: t, to: null }); } else setDel(t); };

  const doDelete = async (t, reassignTo) => {
    setBusy(true);
    try {
      await api.delete(`/machines/types/${t.id}`, { params: reassignTo ? { reassign_to: reassignTo } : undefined });
      toast(`${t.name} deleted`);
      setDel(null); setMove(null); changed();
    } catch (e) {
      if (move) setMoveErr(errMsg(e)); else { setDel(null); toast(errMsg(e)); }
    }
    setBusy(false);
  };

  const targets = move ? items.filter((x) => !x.deleted_at && x.id !== move.type.id).map((x) => ({ value: x.id, label: x.name })) : [];
  const actionsOf = (t) => <TypeActions t={t} canEdit={can('machine', 'edit')} canDelete={can('machine', 'delete')} onEdit={(x) => setForm({ type: x })} onDelete={startDelete} onHistory={setHist} />;
  const columns = [
    { key: 'name', title: 'Machine type', flex: 2, render: (t) => <CellMain title={t.name} sub={t.code} icon={typeIcon(t.code)} color={t.deleted_at ? COLORS.grey : COLORS.primary} /> },
    { key: 'machine_count', title: 'Machines', flex: 1, sort: (t) => Number(t.machine_count) || 0, render: typeBadge },
    { key: 'created_at', title: 'Created', flex: 1.4, render: (t) => <CellSub text={fmtDay(t.created_at)} sub={t.created_by_name} /> },
    { key: 'updated_at', title: 'Updated / deleted', flex: 1.4, sort: (t) => t.deleted_at || t.updated_at, render: (t) => <CellSub text={fmtDay(t.deleted_at ? t.deleted_at : t.updated_at)} sub={t.updated_by_name} /> },
    { key: 'actions', title: '', flex: 1, align: 'right', sort: false, render: actionsOf },
  ];

  return (
    <View style={{ flex: 1 }}>
      <PageToolbar icon="shape-outline" title="Machine Types" desc="Types offered in the machine form" count={items.length} noun="type" search={search} onSearch={setSearch}
        placeholder="Search machine types" addLabel="Add Machine Type" onAdd={can('machine', 'create') ? () => setForm({ type: null }) : null}>
        {tabs}
        <FilterChips value={status} onChange={setStatus} options={FILTERS} style={{ marginTop: 10 }} />
      </PageToolbar>
      <DataTable columns={columns} data={items} noun="machine type" loading={loading} error={error} onRetry={() => load('initial')}
        refreshing={refreshing} onRefresh={() => load('refresh')} dimRow={(t) => !!t.deleted_at}
        emptyIcon="shape-outline" emptyTitle="No machine types" emptyMessage={search ? 'No machine types match your search' : status === 'deleted' ? 'No deleted machine types' : 'No machine types yet'}
        card={(t) => ({
          icon: typeIcon(t.code), color: t.deleted_at ? COLORS.grey : COLORS.primary, title: t.name, subtitle: t.code, right: typeBadge(t),
          meta: [
            { icon: 'calendar-plus', text: `Created ${fmtDay(t.created_at)}${t.created_by_name ? ` · ${t.created_by_name}` : ''}` },
            { icon: t.deleted_at ? 'delete-outline' : 'calendar-edit', text: `${t.deleted_at ? 'Deleted' : 'Updated'} ${fmtDay(t.deleted_at ? t.deleted_at : t.updated_at)}${t.updated_by_name ? ` · ${t.updated_by_name}` : ''}` },
            <View key="a" style={{ marginTop: 6 }}>{actionsOf(t)}</View>,
          ],
        })} />

      <MachineTypeFormModal visible={!!form} type={form ? form.type : null} onDismiss={() => setForm(null)}
        onSaved={(t, edited) => { setForm(null); toast(edited ? `${t.name} updated` : `${t.name} added`); changed(); }} />
      <MachineTypeHistoryModal visible={!!hist} type={hist} onDismiss={() => setHist(null)} />

      <ConfirmDialog visible={!!del} busy={busy} title="Delete machine type?"
        message={`"${del?.name || ''}" will be deleted. It is not used by any machine, and its history stays available under the Deleted filter.`}
        confirmText="Delete" onConfirm={() => doDelete(del)} onCancel={() => setDel(null)} />

      <ModalShell visible={!!move} onDismiss={() => setMove(null)} busy={busy} icon="swap-horizontal" maxWidth={480}
        title="Type is in use" subtitle={move ? move.type.name : ''}
        footer={<ModalFooter onCancel={() => setMove(null)} onSave={() => (move && move.to ? doDelete(move.type, move.to) : setMoveErr('Choose the type to move the machines to'))} saving={busy} label="Move & Delete" />}>
        <View>
          <Text style={ts.note}>
            {move ? `${move.type.machine_count} machine${move.type.machine_count === 1 ? ' uses' : 's use'} "${move.type.name}". ` : ''}
            Choose another type to move them to. Then "{move ? move.type.name : ''}" is deleted and the change is saved in the history.
          </Text>
          <DynamicSelect label="Move machines to" value={move ? move.to : null} options={targets} placeholder="Select machine type"
            onChange={(v) => { setMove((m) => ({ ...m, to: v })); setMoveErr(''); }} />
          <ErrorBox text={moveErr} />
        </View>
      </ModalShell>
    </View>
  );
}

const ts = StyleSheet.create({
  note: { color: COLORS.textSoft, fontWeight: '500', marginBottom: 14, lineHeight: 20 },
});

// ===== screen: Machine List + Machine Type Management tabs =====

const TABS = [
  { key: 'machines', label: 'Machine List', short: 'Machines', icon: 'cog' },
  { key: 'types', label: 'Machine Type Management', short: 'Types', icon: 'shape-outline' },
];

function Tabs({ value, onChange }) {
  const { isPhone } = useLayout();
  return (
    <View style={s.tabs}>
      {TABS.map((t) => {
        const on = t.key === value;
        return (
          <Pressable key={t.key} onPress={() => onChange(t.key)} accessibilityRole="tab" accessibilityState={{ selected: on }}
            style={({ hovered }) => [s.tab, on && s.tabOn, hovered && !on && s.tabHover]}>
            <MCI name={t.icon} size={16} color={on ? COLORS.primary : COLORS.grey} />
            <Text style={[s.tabText, on && { color: COLORS.primary }]} numberOfLines={1}>{isPhone ? t.short : t.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function MachinesTab({ tabs }) {
  const { can } = useAuth();
  const { toast } = useUi();
  const [search, setSearch] = useState('');
  const [type, setType] = useState('');
  const [form, setForm] = useState(null); // null = closed | { machine: null|machine, focus: null|fieldName }
  const [del, setDel] = useState(null);
  const [qr, setQr] = useState(null);
  const [statusFor, setStatusFor] = useState(null);
  const [statusBusy, setStatusBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const dSearch = useDebounce(search, 400);
  const types = useMachineTypes();
  const list = usePagedList('/machines', { search: dSearch || undefined, machine_type: type || undefined });
  const canEdit = can('machine', 'edit');

  const first = useRef(true);
  useFocusEffect(useCallback(() => {
    if (first.current) { first.current = false; return; }
    list.silentReload();
  }, [list.silentReload]));

  // Types may have been renamed / deleted in the other tab -> refresh the cards too.
  const typeSig = types.types.map((t) => `${t.code}:${t.name}`).join('|');
  const lastSig = useRef(null);
  useEffect(() => {
    if (types.loading) return;
    if (lastSig.current === null) { lastSig.current = typeSig; return; }
    if (lastSig.current !== typeSig) { lastSig.current = typeSig; list.silentReload(); }
  }, [typeSig, types.loading]); // eslint-disable-line react-hooks/exhaustive-deps

  const remove = async () => {
    setBusy(true);
    try { await api.delete(`/machines/${del.id}`); setDel(null); toast('Machine deleted'); list.reload(); } catch (e) { setDel(null); toast(errMsg(e)); }
    setBusy(false);
  };

  const pickStatus = async (st) => {
    if (!statusFor) return;
    if (st === statusFor.status) { setStatusFor(null); return; }
    setStatusBusy(true);
    try {
      await api.put(`/machines/${statusFor.id}/status`, { status: st });
      toast(`${statusFor.machine_code} is now ${statusLabel(st)}`);
      setStatusFor(null);
      list.silentReload();
    } catch (e) { toast(errMsg(e)); }
    setStatusBusy(false);
  };

  const actionsOf = (m) => <MachineActions item={m} canEdit={canEdit} canDelete={can('machine', 'delete')} onEdit={(x) => canEdit && setForm({ machine: x, focus: null })} onQr={setQr} onDelete={setDel} />;
  const typeChip = (m) => <View style={mc.chip}><Text style={mc.chipText} numberOfLines={1}>{m.machine_type_name || m.machine_type || 'No type'}</Text></View>;
  const capacity = (m) => (m.capacity != null ? `${fmt(m.capacity)} ${m.capacity_unit || ''}`.trim() : null);
  const columns = [
    { key: 'machine_name', title: 'Machine', flex: 2, render: (m) => <CellMain title={m.machine_name} sub={m.machine_code} icon={typeIcon(m.machine_type)} color={COLORS.primary} /> },
    { key: 'machine_type', title: 'Type', flex: 1.2, sort: (m) => m.machine_type_name || m.machine_type, render: typeChip },
    { key: 'manufacturer', title: 'Maker', flex: 0.9 },
    { key: 'capacity', title: 'Capacity', flex: 0.9, align: 'right', mono: true, sort: (m) => Number(m.capacity) || 0, render: capacity },
    { key: 'operator_name', title: 'Operator / location', flex: 1.3, render: (m) => (m.operator_name || m.location ? <CellSub text={m.operator_name || '—'} sub={m.location} /> : null) },
    { key: 'next_maintenance_date', title: 'Next service', flex: 1 },
    { key: 'status', title: 'Status', flex: 1, render: (m) => <StatusBadge item={m} canEdit={canEdit} onStatus={setStatusFor} /> },
    { key: 'actions', title: '', flex: 1.1, align: 'right', sort: false, render: actionsOf },
  ];

  return (
    <View style={{ flex: 1 }}>
      <PageToolbar icon="cog" title="Machines" desc="Production machines, their status and QR codes" count={list.total} noun="machine" search={search} onSearch={setSearch}
        placeholder="Search code / name / maker" addLabel="Add Machine" onAdd={can('machine', 'create') ? () => setForm({ machine: null, focus: null }) : null}>
        {tabs}
        <FilterChips value={type} onChange={setType} options={[{ value: '', label: 'All' }, ...types.options]} style={{ marginTop: 10 }} />
      </PageToolbar>
      <DataTable columns={columns} data={list.items} noun="machine" total={list.total}
        loading={list.loading} error={list.error} onRetry={list.reload}
        refreshing={list.refreshing} onRefresh={list.refresh} onEndReached={list.loadMore} loadingMore={list.loadingMore} hasMore={list.hasMore}
        emptyIcon="cogs" emptyTitle="No machines yet" emptyMessage={can('machine', 'create') ? 'Add your first machine.' : ''}
        card={(m) => ({
          icon: typeIcon(m.machine_type), color: COLORS.primary, title: m.machine_name, subtitle: `${m.machine_code} · ${m.machine_type_name || m.machine_type || 'No type'}`,
          right: <StatusBadge item={m} canEdit={canEdit} onStatus={setStatusFor} />,
          meta: [
            (m.manufacturer || capacity(m)) ? { icon: 'factory', text: [m.manufacturer, capacity(m)].filter(Boolean).join('  ·  ') } : null,
            (m.operator_name || m.location) ? { icon: 'account-outline', text: [m.operator_name, m.location].filter(Boolean).join('  ·  ') } : null,
            m.next_maintenance_date ? { icon: 'wrench-clock', text: `Next service ${m.next_maintenance_date}` } : null,
            <View key="a" style={{ marginTop: 6 }}>{actionsOf(m)}</View>,
          ],
        })} />
      <MachineFormModal visible={!!form} machine={form ? form.machine : null} focusField={form ? form.focus : null} onDismiss={() => setForm(null)}
        onSaved={(m, edited) => { setForm(null); list.reload(); toast(`${m.machine_code} ${edited ? 'updated' : 'added'}`); }} />
      <MachineQrModal visible={!!qr} machine={qr} onDismiss={() => setQr(null)} />
      <StatusPopup machine={statusFor} busy={statusBusy} onPick={pickStatus} onClose={() => setStatusFor(null)} />
      <ConfirmDialog visible={!!del} busy={busy} title="Delete machine?" message={`${del?.machine_name || ''} (${del?.machine_code || ''}) will be removed.`}
        confirmText="Delete" onConfirm={remove} onCancel={() => setDel(null)} />
    </View>
  );
}

// Machine master: two tabs - Machine List (cards, click-to-edit) and Machine Type Management.
export default function MachineListScreen() {
  const [tab, setTab] = useState('machines');
  const tabs = <Tabs value={tab} onChange={setTab} />;
  return (
    <View style={s.wrap}>
      {tab === 'machines' ? <MachinesTab tabs={tabs} /> : <MachineTypesTab tabs={tabs} />}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: COLORS.bg },
  tabs: { flexDirection: 'row', marginTop: 14, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  tab: { flexDirection: 'row', alignItems: 'center', height: 40, paddingHorizontal: 14, marginBottom: -1, borderBottomWidth: 2, borderBottomColor: 'transparent', borderTopLeftRadius: 8, borderTopRightRadius: 8, flexShrink: 1 },
  tabOn: { borderBottomColor: COLORS.primary },
  tabHover: { backgroundColor: COLORS.surface2 },
  tabText: { marginLeft: 7, fontSize: 14, fontWeight: '700', color: COLORS.grey, flexShrink: 1 },
});