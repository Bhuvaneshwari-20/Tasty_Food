// Approval 1 -> 2 -> 3 of vendor payments and stall payments: the three steps, the Approve / Reject buttons and the final Excel.
//   kind 'vendor' | 'stall'.  Each level is its own right (Users & Access > Payment Approvals): vendor_pay_a1..a3, stall_pay_a1..a3.
import React, { useState } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api from '../api';
import { useAuth } from '../AuthContext';
import ReasonDialog from './purchase/ReasonDialog';
import { downloadXlsx } from '../xlsx';
import { COLORS, money } from '../theme';

export const PAY_STATUS = { PENDING: ['Waiting approval', 'warn'], POSTED: ['Final · approved', 'ok'], REJECTED: ['Rejected', 'danger'], CANCELLED: ['Cancelled', 'grey'] };
export const PAY_FILTERS = [{ value: '', label: 'All' }, { value: 'PENDING', label: 'Waiting approval' }, { value: 'POSTED', label: 'Final (approved)' }, { value: 'REJECTED', label: 'Rejected' }];
const KIND = {
  vendor: { right: 'vendor_pay_a', path: (id) => `/purchase/payments/${id}/approval` },
  stall: { right: 'stall_pay_a', path: (id) => `/stalls/payments/${id}/approval` },
};
const LEVELS = [1, 2, 3];
const stepOf = (row, l) => (row.approvals || []).find((a) => a.level === l);
// a payment saved before approvals existed is final without any approval
const isOld = (row) => row.status === 'POSTED' && !(row.approvals || []).length;

export function ApprovalSteps({ row }) {
  if (isOld(row)) return <Text style={s.old}>Saved before approvals</Text>;
  return (
    <View style={s.steps}>
      {LEVELS.map((l) => {
        const a = stepOf(row, l);
        const now = row.next_level === l;
        const color = a ? (a.action === 'REJECTED' ? COLORS.danger : COLORS.ok) : now ? COLORS.warn : COLORS.greyLight;
        return (
          <View key={l} style={s.step}>
            <MCI name={a ? (a.action === 'REJECTED' ? 'close-circle' : 'check-circle') : now ? 'clock-outline' : 'circle-outline'} size={17} color={color} />
            <View style={{ marginLeft: 5, flexShrink: 1 }}>
              <Text style={[s.stepT, { color: a || now ? COLORS.text : COLORS.grey }]} numberOfLines={1}>{`Approval ${l}`}</Text>
              <Text style={s.stepS} numberOfLines={1}>{a ? a.by || '-' : now ? 'Waiting' : row.status === 'PENDING' ? 'Next' : '-'}</Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

// text for tables that go to Excel / PDF
export const approvalText = (row) => (isOld(row) ? 'Saved before approvals' : LEVELS.map((l) => { const a = stepOf(row, l); return `${l}: ${a ? `${a.action === 'REJECTED' ? 'Rejected by ' : ''}${a.by || '-'}` : 'waiting'}`; }).join(', '));

// Shown only to a person who may give the approval that is next. title(row) = what is being approved.
export function ApprovalActions({ kind, row, onDone, title }) {
  const { can, user } = useAuth();
  const [ask, setAsk] = useState(null); // 'approve' | 'reject'
  const level = row.next_level;
  if (row.status !== 'PENDING' || !level || !can(`${KIND[kind].right}${level}`, 'approve')) return null;
  const mine = user?.role_name !== 'Super Admin' && (row.approvals || []).some((a) => a.user_id === user?.id);
  if (mine) return <Text style={s.old}>{`Another person gives approval ${level}`}</Text>;
  const btn = (k, icon, label, color, fill) => (
    <Pressable onPress={(e) => { e?.stopPropagation?.(); setAsk(k); }} accessibilityLabel={`${label} ${title}`} hitSlop={4}
      style={({ hovered }) => [s.btn, { borderColor: color, backgroundColor: fill ? color : COLORS.surface }, hovered && { opacity: 0.85 }]}>
      <MCI name={icon} size={15} color={fill ? COLORS.surface : color} /><Text style={[s.btnT, { color: fill ? COLORS.surface : color }]}>{label}</Text>
    </Pressable>
  );
  const approve = ask === 'approve';
  return (
    <View style={s.btns}>
      {btn('approve', 'check', `Approve ${level}`, COLORS.ok, true)}
      {btn('reject', 'close', 'Reject', COLORS.danger)}
      <ReasonDialog visible={!!ask} title={approve ? `Give approval ${level}?` : 'Reject this payment?'} required={!approve}
        message={`${title} · ${money(row.amount)}${approve && level === 3 ? '\nThis is the last approval. The payment becomes final.' : ''}`}
        label={approve ? 'Remarks' : 'Reason'} confirmText={approve ? `Approve ${level}` : 'Reject'} color={approve ? COLORS.ok : COLORS.danger} icon={approve ? 'check-decagram' : 'close-octagon'}
        onDismiss={() => setAsk(null)}
        onConfirm={async (t) => {
          await api.patch(KIND[kind].path(row.id), { approve, level, remarks: t });
          setAsk(null);
          onDone(approve ? (level === 3 ? 'All 3 approvals done. The payment is final' : `Approval ${level} given. Approval ${level + 1} is next`) : 'Payment rejected');
        }} />
    </View>
  );
}

// Excel of the final payments (all three approvals given): one tab with every payment, one tab with the total per vendor / stall.
//   first = [[title, (row) => value]] before the amount, group = [title, (row) => name]
export async function downloadFinalPayments({ path, params, file, sheet, first, group }) {
  const rows = []; let page = 1; let pages = 1;
  do {
    const d = (await api.get(path, { params: { ...params, status: 'POSTED', page, limit: 100 } })).data.data;
    rows.push(...d.items); pages = d.total_pages || 1; page += 1;
  } while (page <= pages);
  if (!rows.length) return 0;
  rows.reverse(); // oldest first
  const sum = (l) => Math.round(l.reduce((a, r) => a + Number(r.amount), 0) * 100) / 100;
  const appr = (r, l) => { const a = stepOf(r, l); return a ? `${a.by || '-'} (${a.at})` : '-'; };
  const names = [...new Set(rows.map(group[1]))].sort();
  downloadXlsx(file, [
    { name: sheet, fit: true, head: ['S.No', ...first.map((f) => f[0]), 'Amount (Rs)', 'Entered by', 'Approval 1', 'Approval 2', 'Approval 3'],
      rows: [...rows.map((r, i) => [i + 1, ...first.map((f) => f[1](r) ?? ''), Number(r.amount), r.created_by_name || '', ...LEVELS.map((l) => appr(r, l))]),
        ['Total', ...first.map(() => ''), sum(rows), '', '', '', '']],
      boldRows: [...rows.map(() => false), true] },
    { name: `${group[0]} total`, fit: true, head: [group[0], 'Payments', 'Amount (Rs)'],
      rows: [...names.map((x) => { const l = rows.filter((r) => group[1](r) === x); return [x, l.length, sum(l)]; }), ['Total', rows.length, sum(rows)]],
      boldRows: [...names.map(() => false), true] },
  ]);
  return rows.length;
}

const s = StyleSheet.create({
  steps: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  step: { flexDirection: 'row', alignItems: 'center' },
  stepT: { fontSize: 12, fontWeight: '700' },
  stepS: { fontSize: 11.5, fontWeight: '500', color: COLORS.grey, maxWidth: 110 },
  old: { fontSize: 12, fontWeight: '600', color: COLORS.grey },
  btns: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  btn: { flexDirection: 'row', alignItems: 'center', height: 30, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1 },
  btnT: { fontSize: 12.5, fontWeight: '800', marginLeft: 4 },
});
