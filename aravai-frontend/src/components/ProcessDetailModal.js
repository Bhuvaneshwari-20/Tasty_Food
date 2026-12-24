import React, { useEffect, useState } from 'react';
import { View, Platform } from 'react-native';
import { ActivityIndicator } from 'react-native-paper';
import api, { errMsg } from '../api';
import ModalShell from './ModalShell';
import { ViewTile as Tile, ViewTiles, ViewSection as Section, ViewField as Field, ViewBtn } from './ViewParts';
import { ErrorBox } from './FormBits';
import WeightPhotoCard from './WeightPhotoCard';
import { printProcess } from '../printDoc';
import { downloadProcessPdf } from '../pdfDoc';
import { durationRows, fmtSec } from '../durationInfo';
import { COLORS, VIEW, fmt } from '../theme';

const dash = (v, unit = '') => (v === null || v === undefined || v === '' ? '—' : `${fmt(v)}${unit}`);
const when = (t) => (t ? String(t).slice(0, 16) : '—');

// one titled card of label / value lines. rows: [label, value, color, status tone]
const Block = ({ title, icon, rows }) => (
  <Section title={title} icon={icon}>
    {rows.map(([label, value, color, status]) => <Field key={label} label={label} value={value} color={color} status={status} />)}
  </Section>
);

// Read-only details of one saved Filtering / Roasting / Grinding session, with Print and Download (PDF) on the web.
//   <ProcessDetailModal visible id={sessionId} path="roasting" label="Roasting" icon="fire" onDismiss={...} />
export default function ProcessDetailModal({ visible, id, path, label, icon = 'file-document-outline', onDismiss }) {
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

  const lossHigh = d && Number(d.loss_percent) > 12;
  return (
    <ModalShell visible={visible} onDismiss={onDismiss} icon={icon} color={VIEW.main} maxWidth={VIEW.xl}
      title={`${label} details`} subtitle={d ? `${d.batch_no}  •  ${d.material_name}` : 'Loading…'}
      footer={(
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          {Platform.OS === 'web' && (
            <>
              <ViewBtn icon="printer" label="Print" disabled={!d} onPress={() => printProcess(d, label)} />
              <ViewBtn icon="file-pdf-box" label="Download PDF" tone="pdf" disabled={!d} onPress={() => downloadProcessPdf(d, label)} />
            </>
          )}
          <ViewBtn label="Close" tone="plain" onPress={onDismiss} />
        </View>
      )}>
      {loading ? <View style={{ padding: 60 }}><ActivityIndicator color={COLORS.primary} /></View>
        : err ? <ErrorBox text={err} />
          : !d ? null : (
            <View>
              <ViewTiles>
                <Tile label="I/P" value={dash(d.input_weight, ' kg')} color={COLORS.info} />
                <Tile label="O/P" value={dash(d.output_weight, ' kg')} color={COLORS.ok} />
                <Tile label="LOSS" value={d.wastage_weight == null ? '—' : `${Number(d.loss_percent).toFixed(2)} %`} color={lossHigh ? COLORS.danger : COLORS.warn} />
                <Tile label="ACTUAL TIME" value={fmtSec(d.actual_seconds)} />
              </ViewTiles>

              <Block title={`${label} run`} icon="cog-outline" rows={[
                ['Batch', d.batch_no], ['Product', d.product_name],
                ['Material', d.material_name], ['Machine', `${d.machine_code} · ${d.machine_name}`],
                ['Started', when(d.start_time)], ['Expected completion', when(d.expected_end)],
                ['Ended', when(d.actual_end)], ['Status', String(d.status).replace('_', ' '), undefined, d.status === 'COMPLETED' ? 'ok' : 'warn'],
                ...((d.group_names || []).length ? [['Processed together with', d.group_names.join(', '), COLORS.primary]] : []),
              ]} />

              <Block title="Duration" icon="timer-outline"
                rows={durationRows(d).map(([k, v]) => [k, v, k === 'Duration source' && d.manual_seconds ? COLORS.warn : undefined])} />

              <Block title="Weight" icon="weight-kilogram" rows={[
                ['I/P weight', dash(d.input_weight, ' kg')], ['O/P weight', dash(d.output_weight, ' kg'), COLORS.ok],
                ['Wastage', d.wastage_weight == null ? '—' : `${fmt(d.wastage_weight)} kg (${Number(d.loss_percent).toFixed(2)} %)`, lossHigh ? COLORS.danger : undefined],
              ]} />

              {d.process_type === 'ROASTING' && (
                <Block title="Temperature" icon="thermometer" rows={[
                  ['Temp before', dash(d.temp_before, ' °C')], ['STD temp', dash(d.std_temp, ' °C')],
                  ['Temp after', dash(d.temp_after, ' °C')], ['Code no', d.code_no || '—'],
                ]} />
              )}
              {d.process_type === 'GRINDING' && (
                <Block title="Grinding" icon="grain" rows={[['Mesh size', d.mesh_size ? `${d.mesh_size} mm` : '—'], ['Sieved', d.sieved || '—']]} />
              )}

              <Block title="Done by" icon="account-outline" rows={[
                ['Started by', d.started_by_name || '—'], ['Completed by', d.completed_by_name || '—'],
                ...(d.remarks ? [['Remarks', d.remarks]] : []),
              ]} />
              <WeightPhotoCard photo={d.weight_photo} label="O/P weight photo" />
            </View>
          )}
    </ModalShell>
  );
}
