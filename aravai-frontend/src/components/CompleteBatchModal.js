import React from 'react';
import { View } from 'react-native';
import { Text, Button } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import ModalShell from './ModalShell';
import { COLORS, FONT, fmt } from '../theme';

// 0.005 kg reads as "5 g"
const weight = (kg) => (Number(kg) < 1 ? `${fmt(Math.round(Number(kg) * 1000))} g` : `${fmt(kg)} kg`);

const Tile = ({ label, value, sub, last }) => (
  <View style={{ flex: 1, minWidth: 0, paddingVertical: 12, paddingHorizontal: 8, alignItems: 'center', borderRightWidth: last ? 0 : 1, borderRightColor: COLORS.line }}>
    <Text style={{ fontSize: 12, fontWeight: '600', color: COLORS.grey }} numberOfLines={1}>{label}</Text>
    <Text style={{ fontSize: 16, fontWeight: '800', color: COLORS.text, marginTop: 3 }} numberOfLines={1}>{value}</Text>
    {!!sub && <Text style={{ fontSize: 12, color: COLORS.grey, marginTop: 1 }} numberOfLines={1}>{sub}</Text>}
  </View>
);
const Line = ({ icon, color, text }) => (
  <View style={{ flexDirection: 'row', alignItems: 'flex-start', marginTop: 10 }}>
    <MCI name={icon} size={18} color={color} />
    <Text style={{ flex: 1, marginLeft: 8, fontSize: 13.5, lineHeight: 19, color: COLORS.textSoft }}>{text}</Text>
  </View>
);

// "Complete batch": what was packed, what is left as remaining masala, and what happens next
export default function CompleteBatchModal({ batch, busy, onConfirm, onCancel }) {
  const g = batch || {};
  return (
    <ModalShell visible={!!batch} onDismiss={onCancel} busy={busy} icon="check-circle-outline" color={COLORS.green} maxWidth={460}
      title="Complete batch" subtitle={batch ? `${g.product_name} · ${g.batch_no}` : ''}
      footer={(
        <View style={{ flexDirection: 'row' }}>
          <Button mode="outlined" onPress={onCancel} disabled={busy} style={{ borderRadius: 10, borderColor: COLORS.border, marginRight: 10 }}>
            <Text style={{ color: COLORS.textSoft, fontWeight: '700' }}>Not now</Text>
          </Button>
          <Button mode="contained" onPress={onConfirm} loading={busy} disabled={busy} buttonColor={COLORS.green} style={{ borderRadius: 10 }}>
            <Text style={{ color: '#fff', fontWeight: '700' }}>Complete batch</Text>
          </Button>
        </View>
      )}>
      {!batch ? null : (
        <View>
          <View style={{ alignItems: 'center', backgroundColor: COLORS.okBg, borderRadius: 14, paddingVertical: 18, paddingHorizontal: 12 }}>
            <Text style={{ fontSize: 13, fontWeight: '700', color: COLORS.ok }}>Goes to remaining masala</Text>
            <Text style={{ fontFamily: FONT.display, fontSize: 34, lineHeight: 42, fontWeight: '800', color: COLORS.text, marginTop: 2 }}>{weight(g.left_kg)}</Text>
            <Text style={{ fontSize: 13, color: COLORS.textSoft }}>{`Less than one ${fmt(g.min_pack_g)} g packet`}</Text>
          </View>

          <View style={{ flexDirection: 'row', borderWidth: 1, borderColor: COLORS.line, borderRadius: 14, marginTop: 12 }}>
            <Tile label="Blended" value={`${fmt(g.output_kg)} kg`} />
            <Tile label="Packed" value={`${fmt(g.packed_kg)} kg`} sub={`${fmt(g.accepted_bags)} packets`} last={!(g.aside_kg > 0)} />
            {g.aside_kg > 0 && <Tile label="Kept loose" value={`${fmt(g.aside_kg)} kg`} last />}
          </View>

          <Line icon="scale" color={COLORS.info} text={`${weight(g.left_kg)} will show in Finished Goods, Remaining masala.`} />
          {g.unapproved_kg > 0.001 && <Line icon="alert-outline" color={COLORS.warn} text={`${fmt(g.unapproved_kg)} kg was not QC approved and is counted as wastage.`} />}
          <Line icon="lock-outline" color={COLORS.grey} text="The batch closes. Nothing more can be packed from it." />
        </View>
      )}
    </ModalShell>
  );
}