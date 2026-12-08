import React, { useEffect, useState } from 'react';
import { View, Platform, StyleSheet } from 'react-native';
import { Text, Button, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../api';
import ModalShell from './ModalShell';
import { ErrorBox } from './FormBits';
import WeightPhotoCard from './WeightPhotoCard';
import { printProcess } from '../printDoc';
import { downloadProcessPdf } from '../pdfDoc';
import { durationRows, fmtSec } from '../durationInfo';
import useLayout from '../hooks/useLayout';
import { COLORS, FONT, RADIUS, fmt } from '../theme';

const dash = (v, unit = '') => (v === null || v === undefined || v === '' ? '—' : `${fmt(v)}${unit}`);
const when = (t) => (t ? String(t).slice(0, 16) : '—');

// one titled card of label / value cells (2 per row on wide screens)
function Block({ title, icon, rows, cols }) {
  return (
    <View style={s.block}>
      <View style={s.blockHead}>
        <MCI name={icon} size={15} color={COLORS.grey} />
        <Text style={s.blockTitle}>{title}</Text>
      </View>
      <View style={s.grid}>
        {rows.map(([label, value, color]) => (
          <View key={label} style={[s.cell, { width: `${100 / cols}%` }]}>
            <Text style={s.cellLabel}>{label}</Text>
            <Text style={[s.cellValue, color && { color }]}>{value === 0 ? '0' : (value || '—')}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const Tile = ({ label, value, color = COLORS.text }) => (
  <View style={s.tileWrap}>
    <View style={s.tile}>
      <Text style={s.tileLabel} numberOfLines={1}>{label}</Text>
      <Text style={[s.tileValue, { color }]} numberOfLines={1}>{value}</Text>
    </View>
  </View>
);

// Read-only details of one saved Filtering / Roasting / Grinding session, with Print and Download (PDF) on the web.
//   <ProcessDetailModal visible id={sessionId} path="roasting" label="Roasting" icon="fire" onDismiss={...} />
export default function ProcessDetailModal({ visible, id, path, label, icon = 'file-document-outline', onDismiss }) {
  const { isPhone } = useLayout();
  const [d, setD] = useState(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!visible || !id) return;
    setD(null); setErr(''); setLoading(true);
    api.get(`/${path}/session/${id}`)
      .then((r) => setD(r.data.data))
      .catch((e) => setErr(errMsg(e)))
      .finally(() => setLoading(false));
  }, [visible, id, path]);

  const cols = isPhone ? 1 : 2;
  const lossHigh = d && Number(d.loss_percent) > 12;
  return (
    <ModalShell visible={visible} onDismiss={onDismiss} icon={icon} maxWidth={680}
      title={`${label} details`} subtitle={d ? `${d.batch_no}  •  ${d.material_name}` : 'Loading…'}
      footer={(
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          {Platform.OS === 'web' && (
            <>
              <Button mode="outlined" icon="printer" disabled={!d} onPress={() => printProcess(d, label)} textColor={COLORS.textSoft}
                style={s.footBtn}>Print</Button>
              <Button mode="outlined" icon="file-pdf-box" disabled={!d} onPress={() => downloadProcessPdf(d, label)} textColor={COLORS.textSoft}
                style={s.footBtn}>Download PDF</Button>
            </>
          )}
          <Button mode="contained" onPress={onDismiss} buttonColor={COLORS.primary} style={{ borderRadius: 10 }}>Close</Button>
        </View>
      )}>
      {loading ? <View style={{ padding: 60 }}><ActivityIndicator color={COLORS.primary} /></View>
        : err ? <ErrorBox text={err} />
          : !d ? null : (
            <View>
              <View style={s.tiles}>
                <Tile label="I/P" value={dash(d.input_weight, ' kg')} />
                <Tile label="O/P" value={dash(d.output_weight, ' kg')} color={COLORS.ok} />
                <Tile label="LOSS" value={d.wastage_weight == null ? '—' : `${Number(d.loss_percent).toFixed(2)} %`} color={lossHigh ? COLORS.danger : COLORS.text} />
                <Tile label="ACTUAL TIME" value={fmtSec(d.actual_seconds)} />
              </View>

              <Block title={`${label} run`} icon="cog-outline" cols={cols} rows={[
                ['Batch', d.batch_no], ['Product', d.product_name],
                ['Material', d.material_name], ['Machine', `${d.machine_code} · ${d.machine_name}`],
                ['Started', when(d.start_time)], ['Expected completion', when(d.expected_end)],
                ['Ended', when(d.actual_end)], ['Status', String(d.status).replace('_', ' '), d.status === 'COMPLETED' ? COLORS.ok : undefined],
                ...((d.group_names || []).length ? [['Processed together with', d.group_names.join(', '), COLORS.primary]] : []),
              ]} />

              <Block title="Duration" icon="timer-outline" cols={cols}
                rows={durationRows(d).map(([k, v]) => [k, v, k === 'Duration source' && d.manual_seconds ? COLORS.warn : undefined])} />

              <Block title="Weight" icon="weight-kilogram" cols={cols} rows={[
                ['I/P weight', dash(d.input_weight, ' kg')], ['O/P weight', dash(d.output_weight, ' kg'), COLORS.ok],
                ['Wastage', d.wastage_weight == null ? '—' : `${fmt(d.wastage_weight)} kg (${Number(d.loss_percent).toFixed(2)} %)`, lossHigh ? COLORS.danger : undefined],
              ]} />

              {d.process_type === 'ROASTING' && (
                <Block title="Temperature" icon="thermometer" cols={cols} rows={[
                  ['Temp before', dash(d.temp_before, ' °C')], ['STD temp', dash(d.std_temp, ' °C')],
                  ['Temp after', dash(d.temp_after, ' °C')], ['Code no', d.code_no || '—'],
                ]} />
              )}
              {d.process_type === 'GRINDING' && (
                <Block title="Grinding" icon="grain" cols={cols} rows={[['Mesh size', d.mesh_size ? `${d.mesh_size} mm` : '—'], ['Sieved', d.sieved || '—']]} />
              )}

              <Block title="Done by" icon="account-outline" cols={cols} rows={[
                ['Started by', d.started_by_name || '—'], ['Completed by', d.completed_by_name || '—'],
                ...(d.remarks ? [['Remarks', d.remarks]] : []),
              ]} />
              <WeightPhotoCard photo={d.weight_photo} label="O/P weight photo" />
            </View>
          )}
    </ModalShell>
  );
}

const s = StyleSheet.create({
  footBtn: { borderRadius: 10, borderColor: COLORS.border, marginRight: 10, marginBottom: 4 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4, marginBottom: 10 },
  tileWrap: { flexGrow: 1, flexBasis: 130, padding: 4 },
  tile: { backgroundColor: COLORS.surface2, borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.line, paddingVertical: 10, paddingHorizontal: 12 },
  tileLabel: { fontSize: 10.5, fontWeight: '700', letterSpacing: 0.6, color: COLORS.grey },
  tileValue: { fontFamily: FONT.display, fontSize: 18, fontWeight: '800', marginTop: 3, fontVariant: ['tabular-nums'] },
  block: { borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, backgroundColor: COLORS.surface, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 4, marginBottom: 12 },
  blockHead: { flexDirection: 'row', alignItems: 'center', marginBottom: 2 },
  blockTitle: { fontSize: 11.5, fontWeight: '700', letterSpacing: 0.8, color: COLORS.grey, textTransform: 'uppercase', marginLeft: 6 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { paddingVertical: 9, paddingRight: 14, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  cellLabel: { color: COLORS.grey, fontSize: 12, fontWeight: '500' },
  cellValue: { color: COLORS.text, fontSize: 14, fontWeight: '600', marginTop: 2 },
});
