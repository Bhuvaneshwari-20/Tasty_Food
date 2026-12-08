import React, { useState } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import Badge from '../Badge';
import LinesTable from './LinesTable';
import { emailState, qtyText } from '../../purchase';
import { COLORS, money } from '../../theme';

// "Email sent" / "Email not sent" chip of a quotation or PO (nothing when no mail was tried yet)
export function EmailChip({ doc, style }) {
  const e = emailState(doc);
  if (!e) return null;
  return <Badge tone={e.tone} text={e.label} style={style} />;
}

// Rejection history of a quotation (quotation_revisions): reason, who, when, and the rejected prices on demand
export function RejectionHistory({ history }) {
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(null);
  if (!history || !history.length) return null;
  return (
    <View style={s.box}>
      <Pressable onPress={() => setOpen(!open)} accessibilityRole="button" style={s.head}>
        <MCI name="history" size={17} color={COLORS.textSoft} />
        <Text style={s.title}>Rejection history ({history.length})</Text>
        <MCI name={open ? 'chevron-up' : 'chevron-down'} size={18} color={COLORS.grey} />
      </Pressable>
      {open && history.map((h) => {
        const snap = h.snapshot || {};
        const on = shown === h.id;
        return (
          <View key={h.id} style={s.item}>
            <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' }}>
              <Badge tone="danger" text={`Rev ${h.revision} rejected`} />
              <Text style={s.meta}>{[String(h.decided_at || '').slice(0, 16), h.decided_by_name].filter(Boolean).join(' · ')}</Text>
            </View>
            {!!h.remarks && <Text style={s.reason}>{h.remarks}</Text>}
            <Text style={s.meta2}>{`Total ${money(snap.total_amount)}${snap.payment_terms ? ` · ${snap.payment_terms}` : ''}${snap.delivery_days != null && snap.delivery_days !== '' ? ` · ${snap.delivery_days} days` : snap.delivery_period ? ` · ${snap.delivery_period}` : ''}`}</Text>
            <Pressable onPress={() => setShown(on ? null : h.id)} accessibilityRole="button" style={({ hovered }) => [s.link, hovered && { backgroundColor: COLORS.primarySoft }]}>
              <MCI name={on ? 'eye-off-outline' : 'eye-outline'} size={15} color={COLORS.primary} />
              <Text style={s.linkText}>{on ? 'Hide rejected prices' : 'View rejected prices'}</Text>
            </Pressable>
            {on && (
              <View style={{ marginTop: 8 }}>
                <LinesTable rows={snap.lines || []} columns={[
                  { key: 'material_description', label: 'Item', flex: 2.2, bold: true },
                  { key: 'quantity', label: 'Qty', flex: 1, align: 'right', render: (l) => qtyText(l.quantity, l.unit) },
                  { key: 'rate', label: 'Rate', flex: 1, align: 'right', render: (l) => money(l.rate) },
                  { key: 'tax', label: 'Disc / GST', flex: 1, align: 'right', render: (l) => `${l.disc_percent ? `${l.disc_percent}% / ` : ''}${l.gst_percent}%` },
                  { key: 'line_total', label: 'Total', flex: 1.1, align: 'right', bold: true, render: (l) => money(l.line_total) },
                ]} />
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  box: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, backgroundColor: COLORS.surface2, marginTop: 12 },
  head: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, height: 42 },
  title: { flex: 1, marginLeft: 8, fontWeight: '700', color: COLORS.text, fontSize: 13.5 },
  item: { borderTopWidth: 1, borderTopColor: COLORS.line, padding: 12 },
  meta: { marginLeft: 8, color: COLORS.grey, fontSize: 12, fontWeight: '500' },
  meta2: { color: COLORS.textSoft, fontSize: 12.5, marginTop: 4, fontWeight: '600' },
  reason: { color: COLORS.text, fontSize: 13.5, marginTop: 6, lineHeight: 19 },
  link: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', marginTop: 6, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
  linkText: { color: COLORS.primary, fontWeight: '700', fontSize: 12.5, marginLeft: 5 },
});
