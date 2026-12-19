// Who entered / edited / submitted / approved / rejected / retested a lab test, and when (GET /lab-approvals/:id -> history)
import React from 'react';
import { View, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { COLORS } from '../../theme';

const WORD = { ENTERED: 'Entered', EDITED: 'Edited', SUBMITTED: 'Submitted for approval', RESUBMITTED: 'Resubmitted after correction',
  APPROVED: 'Approved', REJECTED: 'Rejected', RETEST: 'Retest started' };
const TONE = { APPROVED: COLORS.ok, REJECTED: COLORS.danger, SUBMITTED: COLORS.info, RESUBMITTED: COLORS.info };
const when = (d) => { try { return new Date(d).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }); } catch (e) { return String(d || ''); } };

export default function ApprovalHistory({ items }) {
  if (!items || !items.length) return <Text style={s.empty}>No history yet.</Text>;
  return (
    <View>
      {items.map((e) => (
        <View key={e.id} style={s.row}>
          <View style={[s.dot, { backgroundColor: TONE[e.action] || COLORS.greyLight }]} />
          <View style={{ flex: 1 }}>
            <Text style={s.t}>{`${WORD[e.action] || e.action}${Number(e.attempt_no) > 1 ? ` (attempt ${e.attempt_no})` : ''}`}</Text>
            <Text style={s.sub}>{`${e.user_name} · ${when(e.created_at)}`}</Text>
            {!!e.remarks && <Text style={[s.sub, e.action === 'REJECTED' && { color: COLORS.danger }]}>{e.remarks}</Text>}
          </View>
        </View>
      ))}
    </View>
  );
}
const s = StyleSheet.create({
  row: { flexDirection: 'row', paddingVertical: 6 },
  dot: { width: 10, height: 10, borderRadius: 5, marginTop: 5, marginRight: 10 },
  t: { fontSize: 13.5, fontWeight: '700', color: COLORS.text },
  sub: { fontSize: 12, fontWeight: '500', color: COLORS.grey },
  empty: { fontSize: 12.5, color: COLORS.grey },
});
