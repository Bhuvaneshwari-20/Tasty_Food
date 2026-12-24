import React, { useEffect, useState } from 'react';
import { View, Platform } from 'react-native';
import { Text, ActivityIndicator } from 'react-native-paper';
import api, { errMsg } from '../api';
import ModalShell from './ModalShell';
import { ViewTile as Tile, ViewTiles, ViewSection as Section, ViewField as Field, ViewBtn } from './ViewParts';
import { printBlending } from '../printDoc';
import { COLORS, VIEW, fmt } from '../theme';
import { downloadBlendingPdf } from '../pdfDoc';
import { durationRows } from '../durationInfo';
import { durText } from './DurationFields';

const cap = (s) => { const t = String(s || '').replace('_', ' ').toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };

const dash = (v, unit = '') => (v === null || v === undefined || v === '' ? '—' : `${fmt(v)}${unit}`);
const when = (t) => (t ? String(t).slice(0, 16) : '—');

// Read-only details of one blending entry (opened by tapping a card on the Blending list).
export default function BlendingDetailModal({ visible, id, onDismiss }) {
  const [d, setD] = useState(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!visible || !id) return;
    setD(null); setErr(''); setLoading(true);
    api.get(`/blending/${id}`)
      .then((r) => setD(r.data.data))
      .catch((e) => setErr(errMsg(e)))
      .finally(() => setLoading(false));
  }, [visible, id]);

  const first = d?.ingredients?.[0];
  const packed = d ? Number(d.batch_packed_kg) || 0 : 0;
  const left = d ? Math.max(Number(d.batch_output_kg || 0) - packed, 0) : 0;
  const packingDone = !!d && packed > 0 && left <= 0.001;
  const batchDone = !!d && (d.batch_stage === 'COMPLETED' || d.batch_status === 'COMPLETED');

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} icon="blender" color={VIEW.main} maxWidth={VIEW.xl}
      title="Blending details" subtitle={d ? `${d.batch_no} · ${d.product_name}` : 'Loading…'}
      footer={(
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          {Platform.OS === 'web' && (
            <>
              <ViewBtn icon="printer" label="Print" disabled={!d} onPress={() => printBlending(d)} />
              <ViewBtn icon="file-pdf-box" label="Download PDF" tone="pdf" disabled={!d} onPress={() => downloadBlendingPdf(d)} />
            </>
          )}
          <ViewBtn label="Close" tone="plain" onPress={onDismiss} />
        </View>
      )}>
      {loading ? <View style={{ padding: 60 }}><ActivityIndicator color={COLORS.primary} /></View>
        : err ? <Text style={{ color: COLORS.danger, fontWeight: '600', padding: 12 }}>{err}</Text>
        : !d ? null : (
          <View>
            {/* summary tiles */}
            <ViewTiles>
              <Tile label="I/P" value={dash(d.total_input_weight, ' kg')} color={COLORS.info} />
              <Tile label="O/P" value={dash(d.output_weight, ' kg')} color={COLORS.ok} />
              <Tile label="LOSS" value={`${Number(d.loss_percent || 0).toFixed(2)} %`}
                color={Number(d.loss_percent) > 12 ? COLORS.danger : COLORS.warn} />
              <Tile label="ACTUAL TIME" value={d.actual_seconds != null ? durText(d.actual_seconds) : dash(d.mixing_duration_min, ' min')} />
            </ViewTiles>

            <Section title="BLENDING RUN" icon="blender">
              <Field label="Batch" value={d.batch_no} />
              <Field label="Product" value={d.product_name} />
              <Field label="Recipe" value={`${d.recipe_no} (v${d.version_no})`} />
              <Field label="Machine" value={`${d.machine_code} · ${d.machine_name}`} />
              <Field label="Started" value={when(d.start_time)} />
              <Field label="Ended" value={when(d.end_time)} />
              <Field label="Operator" value={d.operator_name || '—'} />
              <Field label="Status" value={cap(d.status)} status={d.status === 'COMPLETED' ? 'ok' : 'warn'} />
            </Section>

            <Section title="DURATION" icon="timer-outline">
              {durationRows(d).map(([k, v]) => (
                <Field key={k} label={k} value={v}
                  color={k === 'Duration source' && d.manual_seconds ? COLORS.warn : undefined}
                  bold={k === 'Duration source'} />
              ))}
            </Section>

            <Section title="WEIGHT" icon="weight-kilogram">
              <Field label="Input weight" value={dash(d.total_input_weight, ' kg')} />
              <Field label="Blended weight (output)" value={dash(d.output_weight, ' kg')} color={COLORS.ok} bold />
              <Field label="Wastage" value={`${fmt(d.wastage_weight || 0)} kg (${Number(d.loss_percent || 0).toFixed(2)}%)`}
                color={Number(d.wastage_weight) > 0 ? COLORS.warn : undefined} />
            </Section>

            <Section title="CHECKED BY" icon="account-check-outline">
              <Field label="Done by" value={first?.done_by_name || '—'} />
              <Field label="Checked by" value={first?.checked_by_name || '—'} />
            </Section>

            <Section title="BATCH WEIGHT" icon="scale-balance">
              <Field label="Initial weight (at batching)" value={Number(d.batching_kg) > 0 ? `${fmt(d.batching_kg)} kg` : '—'} />
              <Field label="Current output" value={dash(d.batch_output_kg, ' kg')} />
              <Field label="Batch stage" value={batchDone ? 'Completed' : `${cap(d.batch_stage)} · ${cap(d.batch_status)}`} status={batchDone ? 'ok' : 'warn'} />
              {packingDone && <Field label="Packing" value="Packing done" color={COLORS.ok} bold />}
            </Section>

            {!!d.remarks && (
              <Section title="REMARKS" icon="note-text-outline">
                <Field label="Note" value={d.remarks} wide />
              </Section>
            )}
          </View>
        )}
    </ModalShell>
  );
}