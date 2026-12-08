import React, { useState } from 'react';
import { View, Image, Pressable, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { bwStatus, processWeightPhotoUri } from '../batchWeightImage';
import { fmtW } from '../weighing';
import { COLORS } from '../theme';

// Read-only view of the weighing machine photo saved with a filtering / roasting / grinding / blending / packing entry.
//   photo = { id, status, entered_weight, detected_weight, uploaded_by_name, created_at }  (from the detail API: weight_photo)
// Tap the photo to enlarge it.
const when = (v) => (v ? String(v).replace('T', ' ').slice(0, 16) : '–');

export default function WeightPhotoCard({ photo, label = 'Weighing machine photo' }) {
  const [big, setBig] = useState(false);
  if (!photo) return null;
  const st = bwStatus(photo.status);
  const uri = processWeightPhotoUri(photo);
  return (
    <View style={s.box}>
      <View style={s.head}>
        <MCI name="camera-outline" size={16} color={COLORS.grey} />
        <Text style={s.title}>{label}</Text>
        <View style={[s.badge, { backgroundColor: st.bg }]}><Text style={[s.badgeText, { color: st.color }]}>{st.label}</Text></View>
      </View>
      {!!uri && (
        <Pressable onPress={() => setBig(!big)} accessibilityRole="imagebutton" accessibilityLabel={big ? 'Shrink the photo' : 'Enlarge the photo'}>
          <Image source={{ uri }} style={[s.img, big && { height: 440 }]} resizeMode="contain" />
          <Text style={s.tap}>Tap the photo to {big ? 'shrink' : 'enlarge'}</Text>
        </Pressable>
      )}
      <View style={s.row}>
        <View style={s.cell}><Text style={s.k}>Entered weight</Text><Text style={s.v}>{fmtW(photo.entered_weight)}</Text></View>
        <View style={s.cell}><Text style={s.k}>Machine display</Text><Text style={[s.v, { color: st.color }]}>{photo.detected_weight == null ? 'Not read' : fmtW(photo.detected_weight)}</Text></View>
      </View>
      <Text style={s.by}>Photo by {photo.uploaded_by_name || '–'}  ·  {when(photo.created_at)}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  box: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 14, padding: 12, backgroundColor: COLORS.surface2, marginTop: 12 },
  head: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  title: { flex: 1, marginLeft: 6, fontSize: 12, fontWeight: '800', letterSpacing: 0.6, color: COLORS.grey, textTransform: 'uppercase' },
  badge: { borderRadius: 8, paddingHorizontal: 9, paddingVertical: 3 },
  badgeText: { fontSize: 11.5, fontWeight: '900', letterSpacing: 0.4 },
  img: { width: '100%', height: 220, borderRadius: 12, backgroundColor: COLORS.ink },
  tap: { textAlign: 'center', color: COLORS.grey, fontSize: 12, fontWeight: '600', marginTop: 4 },
  row: { flexDirection: 'row', marginTop: 8 },
  cell: { flex: 1, backgroundColor: '#fff', borderRadius: 10, padding: 10, marginRight: 6, borderWidth: 1, borderColor: COLORS.line },
  k: { fontSize: 11.5, fontWeight: '700', color: COLORS.grey },
  v: { fontSize: 15, fontWeight: '800', color: COLORS.text, marginTop: 2, fontVariant: ['tabular-nums'] },
  by: { fontSize: 12, color: COLORS.grey, marginTop: 8 },
});
