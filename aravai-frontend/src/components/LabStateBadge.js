import React from 'react';
import { View } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import Badge from './Badge';
import { COLORS } from '../theme';

// one lot / one raw material: PENDING | IN_PROGRESS | PASS | FAIL | HOLD
export const LAB_TONE = { PENDING: 'warn', IN_PROGRESS: 'warn', PASS: 'ok', FAIL: 'danger', HOLD: 'warn' };
// whole plan (what the batch screen shows)
export const PLAN_TONE = { PENDING: 'warn', PARTIAL: 'warn', FAILED: 'danger', APPROVED: 'ok' };
export const PLAN_TEXT = {
  PENDING: 'Pre Sensory Process Pending',
  PARTIAL: 'Pre Sensory Process Partially Completed',
  FAILED: 'Pre Sensory Process Failed',
  APPROVED: 'Pre Sensory Process Approved – Ready for Batching',
};
const PLAN_ICON = { PENDING: 'timer-sand', PARTIAL: 'progress-clock', FAILED: 'alert-circle', APPROVED: 'check-decagram' };
const TONES = { ok: [COLORS.ok, COLORS.okBg], warn: [COLORS.warn, COLORS.warnBg], danger: [COLORS.danger, COLORS.dangerBg] };

export const labText = (lab) => {
  if (!lab) return 'PENDING';
  if (lab.awaiting_approval) return 'PASS · WAITING APPROVAL';
  if (lab.rejected) return 'REJECTED';
  return String(lab.state || 'PENDING').replace(/_/g, ' ');
};

export function LabStateBadge({ lab }) {
  const tone = lab && lab.awaiting_approval ? 'warn' : lab && lab.rejected ? 'danger' : (LAB_TONE[lab && lab.state] || 'warn');
  return <Badge tone={tone} text={labText(lab)} />;
}

// Banner used on the batch screen and in the plan details
export function PlanStatusBox({ plan, style, compact }) {
  if (!plan) return null;
  if (plan.status !== 'OPEN') {
    return (
      <View style={[{ backgroundColor: COLORS.greyBg, borderRadius: 10, padding: 12, marginTop: 8 }, style]}>
        <Text style={{ fontWeight: '800', color: COLORS.grey }}>{plan.status === 'USED' ? `Plan used in batch ${plan.batch_no || ''}` : 'Plan cancelled'}</Text>
      </View>
    );
  }
  const tone = PLAN_TONE[plan.lab_state] || 'warn';
  const [fg, bg] = TONES[tone];
  const blockers = plan.ready || compact ? [] : (plan.blockers || []).slice(0, 4);
  return (
    <View style={[{ backgroundColor: bg, borderRadius: 10, padding: 12, marginTop: 8 }, style]}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <MCI name={PLAN_ICON[plan.lab_state] || 'timer-sand'} size={20} color={fg} />
        <Text style={{ marginLeft: 8, fontWeight: '900', color: fg, flex: 1 }}>{PLAN_TEXT[plan.lab_state] || plan.lab_state_text}</Text>
      </View>
      {blockers.map((b) => <Text key={b} style={{ marginTop: 4, fontSize: 12, fontWeight: '600', color: fg }}>{`• ${b}`}</Text>)}
    </View>
  );
}