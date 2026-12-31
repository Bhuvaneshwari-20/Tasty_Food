// Quality Check: GRN details (read only) -> manual inspection -> Quality Check Approval. Stock is added on approval.
import React, { useCallback, useEffect, useState } from 'react';
import { View, ScrollView, Pressable, TextInput, StyleSheet } from 'react-native';
import { Text, Button } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import ModalShell from '../ModalShell';
import FormField from '../FormField';
import { ErrorBox, ModalFooter } from '../FormBits';
import { COLORS } from '../../theme';

const FIELDS = [['physical_condition', 'Material condition *'], ['appearance', 'Appearance *'], ['packaging_condition', 'Packaging condition *']];
const when = (d) => new Date(d || Date.now()).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

const STATE = {
  inspect: { label: 'To inspect', icon: 'magnify', color: COLORS.warn, bg: COLORS.warnBg },
  approve: { label: 'To approve', icon: 'account-check-outline', color: COLORS.info, bg: COLORS.infoBg },
  waiting: { label: 'Stock pending', icon: 'timer-sand', color: COLORS.info, bg: COLORS.infoBg },
  approved: { label: 'Approved', icon: 'check-decagram-outline', color: COLORS.ok, bg: COLORS.okBg },
  rejected: { label: 'Rejected', icon: 'close-octagon-outline', color: COLORS.danger, bg: COLORS.dangerBg },
  cancelled: { label: 'GRN cancelled', icon: 'cancel', color: COLORS.grey, bg: COLORS.surface2 },
};
const stateOf = (x) => (x.grn_status !== 'POSTED' ? 'cancelled' : x.raw_qc_status === 'REJECTED' ? 'rejected' : x.raw_qc_status !== 'PENDING' ? 'approved'
  : x.approval_status === 'APPROVED' ? 'waiting' : x.physical_status !== 'PENDING' ? 'approve' : 'inspect');
const isOpen = (x) => Number(x.held_qty) > 0 || (x.raw_qc_status === 'PENDING' && x.grn_status === 'POSTED');
const TABS = [
  ['open', 'Open', 'inbox-outline', isOpen],
  ['inspect', 'To inspect', 'magnify', (x) => stateOf(x) === 'inspect'],
  ['approve', 'To approve', 'account-check-outline', (x) => stateOf(x) === 'approve'],
  ['approved', 'Approved', 'check-decagram-outline', (x) => stateOf(x) === 'approved'],
  ['rejected', 'Rejected', 'close-octagon-outline', (x) => stateOf(x) === 'rejected'],
  ['all', 'All', 'view-grid-outline', () => true],
];
const HISTORY = {
  PHYSICAL_ACCEPTED: 'Inspected: Good', PHYSICAL_REJECTED: 'Inspected: Not good', PRODUCTION_APPROVED: 'Approved',
  PRODUCTION_REJECTED: 'Rejected', STOCK_RELEASED: 'Stock added',
};

// GRN -> Inspection -> Approval -> Stock
function Steps({ x }) {
  const released = !['PENDING', 'REJECTED'].includes(x.raw_qc_status);
  const steps = [
    ['GRN', 'done'],
    ['Inspection', x.physical_status === 'REJECTED' ? 'bad' : x.physical_status !== 'PENDING' ? 'done' : 'todo'],
    ['Approval', x.approval_status === 'REJECTED' ? 'bad' : x.approval_status === 'APPROVED' || released ? 'done' : 'todo'],
    ['Stock', x.raw_qc_status === 'REJECTED' ? 'bad' : released ? 'done' : 'todo'],
  ];
  const color = { done: COLORS.green, bad: COLORS.danger, todo: COLORS.border };
  return (
    <View style={s.steps}>
      {steps.map(([label, st], i) => (
        <View key={label} style={s.step}>
          <View style={s.stepLine}>
            <View style={[s.bar, { backgroundColor: i ? color[st] : 'transparent' }]} />
            <View style={[s.dot, { borderColor: color[st], backgroundColor: st === 'todo' ? '#fff' : color[st] }]}>
              {st !== 'todo' && <MCI name={st === 'bad' ? 'close' : 'check'} size={13} color="#fff" />}
            </View>
            <View style={[s.bar, { backgroundColor: i < steps.length - 1 ? color[steps[i + 1][1]] : 'transparent' }]} />
          </View>
          <Text style={[s.stepText, st !== 'todo' && { color: COLORS.text }]}>{label}</Text>
        </View>
      ))}
    </View>
  );
}

const Qty = ({ label, value, unit, color }) => (
  <View style={s.qty}>
    <Text style={s.small}>{label}</Text>
    <Text style={[s.qtyValue, color && { color }]}>{`${value} ${unit || ''}`}</Text>
  </View>
);
const Info = ({ rows }) => (
  <View style={s.info}>
    {rows.map(([k, v]) => (
      <View key={k} style={s.infoCell}>
        <Text style={s.small}>{k}</Text>
        <Text style={{ fontWeight: '700' }}>{v || '-'}</Text>
      </View>
    ))}
  </View>
);

export default function PhysicalQcPanel() {
  const { can, user } = useAuth();
  const { toast } = useUi();
  const [items, setItems] = useState([]);
  const [tab, setTab] = useState('open');
  const [search, setSearch] = useState('');
  const [hist, setHist] = useState({});
  const [open, setOpen] = useState(null);   // { line, mode: 'inspect' | 'approve' | 'reject' }
  const [f, setF] = useState({});
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.get('/purchase/physical-qc', { params: { all: 1 } })
    .then((r) => setItems(r.data.data.items)).catch((e) => setErr(errMsg(e))), []);
  useEffect(() => { load(); }, [load]);

  const start = (line, mode) => {
    setErr('');
    setF(mode !== 'inspect' ? { remarks: '' } : {
      physical_condition: line.physical_condition || '', appearance: line.appearance || '', packaging_condition: line.packaging_condition || '',
      remarks: line.physical_remarks || '', quality: line.physical_status === 'REJECTED' ? 'REJECTED' : 'ACCEPTED',
    });
    setOpen({ line, mode });
  };
  const send = async (decision) => {
    setBusy(true); setErr('');
    try {
      const url = `/purchase/physical-qc/${open.line.id}`;
      if (open.mode === 'inspect') await api.post(url, { ...f, status: f.quality });
      else if (open.mode === 'reject') await api.post(`${url}/reject-stock`, { remarks: f.remarks });
      else await api.post(`${url}/decision`, { decision, remarks: f.remarks });
      setOpen(null); toast(open.mode === 'inspect' ? 'Submitted for approval' : 'Saved'); await load();
    } catch (e) { setErr(errMsg(e)); }
    setBusy(false);
  };
  const set = (k) => (x) => setF((p) => ({ ...p, [k]: x }));
  const l = open && open.line;
  const inspect = open && open.mode === 'inspect';

  const match = TABS.find((t) => t[0] === tab)[3];
  const q = search.trim().toLowerCase();
  const shown = items.filter((x) => match(x) && (!q || [x.material_name, x.grn_no, x.po_number, x.vendor_name].some((v) => String(v || '').toLowerCase().includes(q))));
  const byGrn = new Map();
  shown.forEach((x) => { if (!byGrn.has(x.grn_no)) byGrn.set(x.grn_no, []); byGrn.get(x.grn_no).push(x); });
  const groups = [...byGrn.entries()];

  return (
    <ScrollView style={{ flex: 1, backgroundColor: COLORS.bg }} contentContainerStyle={s.page}>
      <View style={s.header}>
        <View style={s.logo}><MCI name="clipboard-check-outline" size={24} color={COLORS.primary} /></View>
        <View style={{ flex: 1, minWidth: 180 }}>
          <Text style={s.title}>Quality Check</Text>
          <Text style={s.small}>Inspect received material, then get it approved</Text>
        </View>
        <View style={s.search}>
          <MCI name="magnify" size={18} color={COLORS.grey} />
          <TextInput value={search} onChangeText={setSearch} placeholder="Search material, GRN, supplier" placeholderTextColor={COLORS.grey} style={s.input} />
        </View>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.tabs} contentContainerStyle={{ gap: 4 }}>
        {TABS.map(([key, label, icon, test]) => {
          const on = tab === key;
          return (
            <Pressable key={key} onPress={() => setTab(key)} accessibilityRole="tab" accessibilityState={{ selected: on }} style={[s.tab, on && s.tabOn]}>
              <MCI name={icon} size={17} color={on ? '#fff' : COLORS.grey} />
              <Text style={[s.tabText, on && { color: '#fff' }]}>{label}</Text>
              <Text style={[s.tabCount, on && s.tabCountOn]}>{items.filter(test).length}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {!open && <ErrorBox text={err} />}
      {!shown.length && (
        <View style={s.empty}>
          <MCI name="package-variant-closed-check" size={40} color={COLORS.grey} />
          <Text style={{ fontWeight: '800', marginTop: 8 }}>{q ? 'No match found' : 'Nothing here'}</Text>
          <Text style={s.small}>{q ? 'Try another material, GRN or supplier.' : 'Received material appears here after GRN.'}</Text>
        </View>
      )}

      {groups.map(([gk, rows]) => (
        <View key={gk} style={s.group}>
          <View style={s.groupHead}>
            <MCI name="truck-check-outline" size={20} color={COLORS.primary} />
            <Text style={s.groupTitle}>{rows[0].grn_no}</Text>
            <Text style={[s.small, { flex: 1, minWidth: 160 }]}>{`${rows[0].vendor_name}${rows[0].po_number ? `, PO ${rows[0].po_number}` : ''}`}</Text>
            <Text style={s.small}>{`${rows.length} material${rows.length > 1 ? 's' : ''}`}</Text>
          </View>
      {rows.map((x) => {
        const st = STATE[stateOf(x)];
        const live = x.raw_qc_status === 'PENDING' && x.grn_status === 'POSTED' && x.approval_status !== 'APPROVED';
        const mine = Number(x.checked_by) === Number(user?.id);
        const history = x.history || [];
        return (
          <View key={x.id} style={s.item}>
            <View style={s.body}>
              <View style={s.mat}>
                <View style={[s.avatar, { backgroundColor: st.bg }]}><MCI name={st.icon} size={20} color={st.color} /></View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.name}>{x.material_name}</Text>
                  <Text style={[s.state, { color: st.color }]}>{st.label}</Text>
                </View>
              </View>
              <View style={s.qtys}>
                <Qty label="Received" value={x.received_qty} unit={x.unit} />
                {Number(x.available_qty) > 0 && <Qty label="In stock" value={x.available_qty} unit={x.unit} color={COLORS.ok} />}
                {Number(x.held_qty) > 0 && <Qty label="On hold" value={x.held_qty} unit={x.unit} color={COLORS.danger} />}
                {Number(x.rejected_qty) > 0 && <Qty label="Rejected" value={x.rejected_qty} unit={x.unit} color={COLORS.danger} />}
              </View>
              <Steps x={x} />
              <View style={s.actions}>
                {Number(x.held_qty) > 0 && can('quality_check', 'approve') && <Button mode="outlined" textColor={COLORS.danger} onPress={() => start(x, 'reject')}>Reject held stock</Button>}
                {live && can('quality_check', 'create') && (
                  <Button mode={x.physical_status === 'PENDING' ? 'contained' : 'outlined'} icon="magnify" onPress={() => start(x, 'inspect')}>
                    {x.physical_status === 'PENDING' ? 'Inspect' : 'Edit inspection'}
                  </Button>
                )}
                {live && can('quality_check', 'approve') && x.physical_status !== 'PENDING' && !mine && (
                  <Button mode="contained" icon="check" buttonColor={COLORS.green} onPress={() => start(x, 'approve')}>Review & approve</Button>
                )}
                {history.length > 0 && (
                  <Pressable onPress={() => setHist((h) => ({ ...h, [x.id]: !h[x.id] }))} accessibilityRole="button" accessibilityState={{ expanded: !!hist[x.id] }} style={s.histBtn}>
                    <Text style={s.small}>{`History (${history.length})`}</Text>
                    <MCI name={hist[x.id] ? 'chevron-up' : 'chevron-down'} size={18} color={COLORS.grey} />
                  </Pressable>
                )}
              </View>
            </View>
            {live && x.physical_status !== 'PENDING' && mine && <Text style={s.hint}>You inspected this material. Another person has to approve it.</Text>}

            {!!hist[x.id] && (
              <View style={s.timeline}>
                {history.map((h, i) => (
                  <View key={i} style={{ flexDirection: 'row' }}>
                    <View style={s.rail}><View style={s.railDot} />{i < history.length - 1 && <View style={s.railLine} />}</View>
                    <View style={{ flex: 1, paddingBottom: 10 }}>
                      <Text style={{ fontWeight: '700', fontSize: 13 }}>{`${HISTORY[h.action] || h.action.replace(/_/g, ' ')}${h.remarks ? ` · ${h.remarks}` : ''}`}</Text>
                      <Text style={s.small}>{`${h.user_name} · ${when(h.created_at)}`}</Text>
                    </View>
                  </View>
                ))}
              </View>
            )}
          </View>
        );
      })}
        </View>
      ))}

      <ModalShell visible={!!open} onDismiss={() => setOpen(null)} busy={busy} icon="clipboard-check-outline" maxWidth={620}
        title={inspect ? 'Quality Check' : open?.mode === 'reject' ? 'Reject held stock' : 'Quality Check Approval'} subtitle={l ? `${l.material_name} · ${l.grn_no}` : ''}
        footer={l ? <ModalFooter onCancel={() => setOpen(null)} saving={busy} label={inspect ? 'Submit for Approval' : open.mode === 'reject' ? 'Reject stock' : 'Approve'}
          disabled={open.mode === 'approve' && l.physical_status !== 'ACCEPTED'} onSave={() => send('APPROVED')} /> : null}>
        {l ? (
          <View>
            <Info rows={[['GRN number', l.grn_no], ['GRN date', l.grn_date], ['PO number', l.po_number], ['Supplier', l.vendor_name],
              ['Material', l.material_name], ['Material code', l.material_code], ['Received quantity', `${l.received_qty} ${l.unit || ''}`], ['Invoice / Challan', l.invoice_no || l.challan_no]]} />
            {open.mode === 'reject' ? (
              <View>
                <Text style={{ marginBottom: 8 }}>{`${l.held_qty} ${l.unit || ''} will be removed from stock.`}</Text>
                <FormField label="Reason *" multiline value={f.remarks || ''} onChangeText={set('remarks')} maxLength={200} />
              </View>
            ) : inspect ? (
              <View>
                {FIELDS.map(([k, label]) => <FormField key={k} label={label} value={f[k] || ''} onChangeText={set(k)} maxLength={100} />)}
                <Text style={{ fontWeight: '700', marginBottom: 6 }}>Quality *</Text>
                <View style={{ flexDirection: 'row', gap: 10, marginBottom: 10 }}>
                  {[['ACCEPTED', 'Good', 'thumb-up-outline', COLORS.ok, COLORS.okBg], ['REJECTED', 'Not Good', 'thumb-down-outline', COLORS.danger, COLORS.dangerBg]].map(([val, label, icon, color, bg]) => {
                    const on = f.quality === val;
                    return (
                      <Pressable key={val} onPress={() => set('quality')(val)} style={[s.choice, on && { borderColor: color, backgroundColor: bg }]}>
                        <MCI name={icon} size={24} color={on ? color : COLORS.grey} />
                        <Text style={{ fontWeight: '800', marginTop: 4, color: on ? color : COLORS.grey }}>{label}</Text>
                      </Pressable>
                    );
                  })}
                </View>
                <FormField label="Remarks (required for Not Good)" multiline value={f.remarks || ''} onChangeText={set('remarks')} maxLength={255} />
                <Info rows={[['Checked by', user?.full_name || user?.username], ['Inspection date', when()]]} />
              </View>
            ) : (
              <View>
                <Info rows={[...FIELDS.map(([k, label]) => [label.replace(' *', ''), l[k]]), ['Quality', l.physical_status === 'ACCEPTED' ? 'Good' : 'Not Good'],
                  ['Inspection remarks', l.physical_remarks], ['Checked by', l.checked_by_name], ['Inspection date', when(l.checked_at)]]} />
                <FormField label="Approval remarks (required to reject)" multiline value={f.remarks || ''} onChangeText={set('remarks')} maxLength={255} />
                <Button mode="outlined" textColor={COLORS.danger} disabled={busy} onPress={() => send('REJECTED')}>Reject</Button>
              </View>
            )}
            <ErrorBox text={err} />
          </View>
        ) : null}
      </ModalShell>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  page: { padding: 16, width: '100%' },
  header: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, marginBottom: 14 },
  logo: { width: 46, height: 46, borderRadius: 14, backgroundColor: COLORS.primarySoft, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 22, fontWeight: '800', color: COLORS.text },
  small: { fontSize: 12.5, color: COLORS.grey },
  search: { flexDirection: 'row', alignItems: 'center', height: 40, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#fff', paddingHorizontal: 10, minWidth: 260 },
  input: { flex: 1, marginLeft: 8, color: COLORS.text, outlineStyle: 'none' },
  tabs: { flexGrow: 0, marginBottom: 14, backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: COLORS.border, padding: 4 },
  tab: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 14, height: 38, borderRadius: 9 },
  tabOn: { backgroundColor: COLORS.text },
  tabText: { fontSize: 13, fontWeight: '700', color: COLORS.textSoft },
  tabCount: { fontSize: 12, fontWeight: '800', color: COLORS.textSoft, backgroundColor: COLORS.greyBg, borderRadius: 9, minWidth: 22, textAlign: 'center', paddingHorizontal: 5, paddingVertical: 1 },
  tabCountOn: { backgroundColor: '#fff', color: COLORS.text },
  empty: { alignItems: 'center', padding: 36, backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: COLORS.border },
  group: { backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: COLORS.border, marginBottom: 14, overflow: 'hidden' },
  groupHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 12, backgroundColor: COLORS.surface2 },
  groupTitle: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  item: { paddingHorizontal: 16, paddingVertical: 12, borderTopWidth: 1, borderTopColor: COLORS.line },
  mat: { flexDirection: 'row', alignItems: 'center', gap: 12, width: 210 },
  state: { fontSize: 12, fontWeight: '700' },
  avatar: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 15.5, fontWeight: '800', color: COLORS.text, textTransform: 'capitalize' },
  body: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 16 },
  qtys: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  qty: { minWidth: 82 },
  qtyValue: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  steps: { flexDirection: 'row', flexGrow: 1, flexBasis: 300 },
  step: { flex: 1, alignItems: 'center' },
  stepLine: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch' },
  bar: { flex: 1, height: 3 },
  dot: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  stepText: { fontSize: 11.5, fontWeight: '700', color: COLORS.grey, marginTop: 4 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: 8, marginLeft: 'auto' },
  histBtn: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6 },
  hint: { fontSize: 12.5, fontWeight: '600', color: COLORS.warn, marginTop: 8, textAlign: 'right' },
  timeline: { marginTop: 10, padding: 12, borderRadius: 12, backgroundColor: COLORS.surface2 },
  rail: { width: 18, alignItems: 'center' },
  railDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: COLORS.primary, marginTop: 4 },
  railLine: { flex: 1, width: 2, backgroundColor: COLORS.border },
  info: { flexDirection: 'row', flexWrap: 'wrap', backgroundColor: COLORS.bg, borderRadius: 10, padding: 10, marginBottom: 10 },
  infoCell: { minWidth: 150, flexGrow: 1, flexBasis: '33%', paddingVertical: 4, paddingRight: 8 },
  choice: { flex: 1, alignItems: 'center', paddingVertical: 14, borderRadius: 12, borderWidth: 2, borderColor: COLORS.border, backgroundColor: '#fff' },
});