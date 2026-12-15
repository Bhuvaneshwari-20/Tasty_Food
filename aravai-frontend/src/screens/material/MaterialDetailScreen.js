import React, { useCallback, useState } from 'react';
import { View, ScrollView, StyleSheet } from 'react-native';
import { Text, Snackbar } from 'react-native-paper';
import { useFocusEffect } from '@react-navigation/native';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import ConfirmDialog from '../../components/ConfirmDialog';
import MaterialFormModal from '../../components/MaterialFormModal';
import LoadingView from '../../components/LoadingView';
import EmptyView from '../../components/EmptyView';
import FadeIn from '../../components/FadeIn';
import Container from '../../components/Container';
import StockBar from '../../components/StockBar';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { DetailHeader, InfoCard, ActionBtn, Pill, DETAIL_W } from '../../components/DetailLayout';
import useLayout from '../../hooks/useLayout';
import { COLORS, FONT, SHADOW, fmt } from '../../theme';
import LabRequirements from '../../components/LabRequirements';
export default function MaterialDetailScreen({ route }) {
  const { id } = route.params;
  const { can } = useAuth();
  const { pad } = useLayout();
  const [m, setM] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    try {
      const r = await api.get(`/materials/${id}`);
      setM(r.data.data); setError('');
    } catch (e) { setError(errMsg(e)); }
    setLoading(false);
  }, [id]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const changeStatus = async () => {
    setBusy(true);
    try {
      const r = await api.patch(`/materials/${id}/status`, { is_active: !m.is_active });
      setM(r.data.data); setConfirm(false);
      setMsg(r.data.data.is_active ? 'Material activated' : 'Material deactivated');
    } catch (e) { setConfirm(false); setMsg(errMsg(e)); }
    setBusy(false);
  };

  if (loading) return <LoadingView rows={3} />;
  if (error || !m) return <EmptyView error={error || 'Material not found'} onRetry={() => { setLoading(true); load(); }} />;

  const cs = catOf(m.category_name || '');
  const cur = Number(m.current_stock) || 0;
  const min = Number(m.minimum_stock) || 0;
  const low = !!m.is_low_stock;
  const canEdit = can('material', 'edit');
  const specs = Array.isArray(m.specifications) ? m.specifications : [];
  const stockColor = low ? COLORS.danger : COLORS.ok;

  const rows = [
    { label: 'Category', value: m.category_name },
    { label: 'Unit', value: m.unit },
    !!m.sku && { label: 'Short code', value: m.sku },
    min > 0 && { label: 'Minimum stock', value: `${fmt(min)} ${m.unit}` },
  ].filter(Boolean);

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
        <DetailHeader color={cs.color} tile={<MCI name={cs.icon} size={28} color={cs.color} />}
          title={m.material_name} subtitle={m.material_code}
          pills={(
            <>
              <Pill text={m.is_active ? 'Active' : 'Inactive'} color={m.is_active ? COLORS.ok : COLORS.grey} bg={m.is_active ? COLORS.okBg : COLORS.greyBg} />
              {low && <Pill text="Low stock" color={COLORS.danger} bg={COLORS.dangerBg} />}
            </>
          )}
          actions={canEdit ? (
            <>
              <ActionBtn icon="pencil-outline" label="Edit" onPress={() => setEditing(true)} />
              <ActionBtn outline icon={m.is_active ? 'close-circle' : 'check-circle'} label={m.is_active ? 'Deactivate' : 'Activate'}
                color={m.is_active ? COLORS.danger : COLORS.ok} onPress={() => setConfirm(true)} />
            </>
          ) : null} />

        <Container maxWidth={DETAIL_W}>
          <FadeIn delay={60} style={[s.stock, SHADOW.sm, { marginHorizontal: pad }, low && { borderColor: '#F5C9C3' }]}>
            <View style={s.stockTop}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.stockLabel}>Current stock</Text>
                <Text style={[s.big, { color: stockColor }]} numberOfLines={1}>{fmt(cur)} <Text style={s.unit}>{m.unit}</Text></Text>
              </View>
              <View style={[s.status, { backgroundColor: low ? COLORS.dangerBg : COLORS.okBg }]}>
                <Text style={[s.statusText, { color: stockColor }]}>{low ? 'Reorder soon' : 'Healthy'}</Text>
              </View>
            </View>
            {min > 0 && (
              <View style={{ marginTop: 16 }}>
                <StockBar current={cur} minimum={min} low={low} height={10} />
                <View style={s.scale}>
                  <Text style={s.scaleText}>0</Text>
                  <Text style={s.scaleText}>Minimum {fmt(min)}</Text>
                  <Text style={s.scaleText}>{fmt(min * 2)}+</Text>
                </View>
              </View>
            )}
          </FadeIn>
        </Container>

        <InfoCard title="Details" rows={rows} />
        <Container maxWidth={DETAIL_W}>
  <View style={{ marginHorizontal: pad }}>
    <LabRequirements stage="RAW_MATERIAL" refId={id} />
  </View>
</Container>
        {!!specs.length && (
          <Container maxWidth={DETAIL_W}>
            <FadeIn delay={160} style={[s.specCard, SHADOW.sm, { marginHorizontal: pad }]}>
              <Text style={s.specTitle}>Specifications</Text>
              <View style={s.chips}>
                {specs.map((x, i) => (
                  <View key={i} style={s.chip}>
                    <View style={s.chipNo}><Text style={s.chipNoText}>{i + 1}</Text></View>
                    <Text style={s.chipText}>{x}</Text>
                  </View>
                ))}
              </View>
            </FadeIn>
          </Container>
        )}
      </ScrollView>

      <MaterialFormModal visible={editing} id={id} onDismiss={() => setEditing(false)}
        onSaved={() => { setEditing(false); load(); setMsg('Material updated'); }} />
      <ConfirmDialog visible={confirm} busy={busy}
        title={m.is_active ? 'Deactivate material?' : 'Activate material?'}
        message={`${m.material_name} (${m.material_code}) - ${m.is_active ? 'deactivate' : 'activate'} this material?`}
        confirmText={m.is_active ? 'Deactivate' : 'Activate'}
        onConfirm={changeStatus} onCancel={() => setConfirm(false)} />
      <Snackbar visible={!!msg} onDismiss={() => setMsg('')} duration={3000}>{msg}</Snackbar>
    </View>
  );
}

const catOf = (name = '') => {
  const n = name.toLowerCase();
  if (n.includes('spice')) return { icon: 'chili-mild', color: '#B8261A' };
  if (n.includes('pack')) return { icon: 'package-variant', color: '#A8670A' };
  if (n.includes('consum')) return { icon: 'hand-back-left-outline', color: '#0F7B63' };
  return { icon: 'shaker-outline', color: '#6D4FA3' };
};

const s = StyleSheet.create({
  stock: { backgroundColor: '#fff', borderRadius: 16, marginBottom: 14, padding: 20, borderWidth: 1, borderColor: COLORS.border },
  stockTop: { flexDirection: 'row', alignItems: 'center' },
  stockLabel: { fontSize: 12, fontWeight: '700', letterSpacing: 0.8, color: COLORS.grey, textTransform: 'uppercase' },
  big: { fontFamily: FONT.display, fontSize: 36, fontWeight: '800', marginTop: 4, letterSpacing: -0.8, fontVariant: ['tabular-nums'] },
  unit: { fontSize: 16, fontWeight: '600', color: COLORS.grey },
  status: { borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5, marginLeft: 10 },
  statusText: { fontSize: 12, fontWeight: '700' },
  scale: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 },
  scaleText: { fontSize: 11.5, fontWeight: '500', color: COLORS.grey },
  specCard: { backgroundColor: '#fff', borderRadius: 16, marginBottom: 14, padding: 20, borderWidth: 1, borderColor: COLORS.border },
  specTitle: { fontSize: 12, fontWeight: '700', letterSpacing: 0.8, color: COLORS.grey, marginBottom: 12, textTransform: 'uppercase' },
  chips: { flexDirection: 'row', flexWrap: 'wrap' },
  chip: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.surface2, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, paddingVertical: 7, paddingHorizontal: 10, marginRight: 8, marginBottom: 8, maxWidth: '100%' },
  chipNo: { width: 20, height: 20, borderRadius: 6, backgroundColor: COLORS.primarySoft, alignItems: 'center', justifyContent: 'center', marginRight: 8 },
  chipNoText: { fontSize: 11, fontWeight: '800', color: COLORS.primary },
  chipText: { fontSize: 14, fontWeight: '600', color: COLORS.text, flexShrink: 1 },
});
