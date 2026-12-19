import React, { useEffect, useState } from 'react';
import { View, Platform } from 'react-native';
import { Text, Button, ActivityIndicator } from 'react-native-paper';
import api, { errMsg } from '../api';
import ModalShell from './ModalShell';
import { printBlending } from '../printDoc';
import { COLORS, fmt } from '../theme';
import { downloadBlendingPdf } from '../pdfDoc';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { durationRows } from '../durationInfo';
import { durText } from './DurationFields';

const cap = (s) => { const t = String(s || '').replace('_', ' ').toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };

const dash = (v, unit = '') => (v === null || v === undefined || v === '' ? '—' : `${fmt(v)}${unit}`);
const when = (t) => (t ? String(t).slice(0, 16) : '—');

// Defined OUTSIDE the modal so they are not re-created on every render.

// top summary tile (I/P, O/P, Loss, Actual time)
function Tile({ label, value, color }) {
  return (
    <View style={{ flex: 1, backgroundColor: COLORS.surface2, borderRadius: 12, borderWidth: 1, borderColor: COLORS.line,
      paddingVertical: 10, paddingHorizontal: 12, margin: 4, minWidth: 110 }}>
      <Text style={{ fontSize: 10.5, fontWeight: '700', letterSpacing: 0.5, color: COLORS.grey }}>{label}</Text>
      <Text style={{ fontSize: 18, fontWeight: '800', color: color || COLORS.text, marginTop: 3 }} numberOfLines={1}>{value}</Text>
    </View>
  );
}

// section with icon + title, content laid out in 2 columns
function Section({ title, icon, children }) {
  return (
    <View style={{ borderWidth: 1, borderColor: COLORS.border, borderRadius: 14, backgroundColor: '#fff', padding: 12, marginBottom: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
        {!!icon && <MCI name={icon} size={14} color={COLORS.grey} />}
        <Text style={{ marginLeft: icon ? 6 : 0, fontSize: 11, fontWeight: '800', letterSpacing: 1, color: COLORS.grey }}>{title}</Text>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>{children}</View>
    </View>
  );
}

// one label/value cell (half width, or full width with wide)
function Field({ label, value, color, bold, wide }) {
  return (
    <View style={{ width: wide ? '100%' : '50%', paddingVertical: 8, paddingRight: 10, borderBottomWidth: 1, borderBottomColor: COLORS.line }}>
      <Text style={{ fontSize: 11.5, fontWeight: '500', color: COLORS.grey }}>{label}</Text>
      <Text style={[{ fontSize: 13.5, fontWeight: bold ? '800' : '600', color: COLORS.text, marginTop: 2 }, color && { color }]}>{value}</Text>
    </View>
  );
}

function IngredientLine({ i, name, weight, pct, last }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 9, borderBottomWidth: last ? 0 : 1, borderBottomColor: COLORS.border }}>
      <Text style={{ width: 24, color: COLORS.grey, fontWeight: '700' }}>{i + 1}</Text>
      <Text style={{ flex: 1, color: COLORS.text, fontWeight: '700', fontSize: 13.5 }}>{name}</Text>
      <Text style={{ width: 86, textAlign: 'right', color: COLORS.text, fontWeight: '700', fontSize: 13.5 }}>{fmt(weight)} kg</Text>
      <Text style={{ width: 66, textAlign: 'right', color: COLORS.primary, fontWeight: '800', fontSize: 13.5 }}>{Number(pct).toFixed(2)}%</Text>
    </View>
  );
}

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
    <ModalShell visible={visible} onDismiss={onDismiss} icon="blender" maxWidth={640}
      title="Blending details" subtitle={d ? `${d.batch_no} · ${d.product_name}` : 'Loading…'}
      footer={(
        <View style={{ flexDirection: 'row' }}>
          {Platform.OS === 'web' && (
            <>
              <Button mode="outlined" icon="printer" disabled={!d} onPress={() => printBlending(d)} textColor={COLORS.text}
                style={{ borderRadius: 10, borderColor: COLORS.border, marginRight: 10 }}>Print</Button>
              <Button mode="outlined" icon="download" disabled={!d} onPress={() => downloadBlendingPdf(d)} textColor={COLORS.text}
                style={{ borderRadius: 10, borderColor: COLORS.border, marginRight: 10 }}>Download PDF</Button>
            </>
          )}
          <Button mode="contained" onPress={onDismiss} buttonColor={COLORS.danger} style={{ borderRadius: 10 }}>Close</Button>
        </View>
      )}>
      {loading ? <View style={{ padding: 60 }}><ActivityIndicator color={COLORS.primary} /></View>
        : err ? <Text style={{ color: COLORS.danger, fontWeight: '600', padding: 12 }}>{err}</Text>
        : !d ? null : (
          <View>
            {/* summary tiles */}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4, marginBottom: 8 }}>
              <Tile label="I/P" value={dash(d.total_input_weight, ' kg')} />
              <Tile label="O/P" value={dash(d.output_weight, ' kg')} color={COLORS.ok} />
              <Tile label="LOSS" value={`${Number(d.loss_percent || 0).toFixed(2)} %`}
                color={Number(d.loss_percent) > 12 ? COLORS.danger : COLORS.text} />
              <Tile label="ACTUAL TIME" value={d.actual_seconds != null ? durText(d.actual_seconds) : dash(d.mixing_duration_min, ' min')} />
            </View>

            <Section title="BLENDING RUN" icon="blender">
              <Field label="Batch" value={d.batch_no} />
              <Field label="Product" value={d.product_name} />
              <Field label="Recipe" value={`${d.recipe_no} (v${d.version_no})`} />
              <Field label="Machine" value={`${d.machine_code} · ${d.machine_name}`} />
              <Field label="Started" value={when(d.start_time)} />
              <Field label="Ended" value={when(d.end_time)} />
              <Field label="Operator" value={d.operator_name || '—'} />
              <Field label="Status" value={String(d.status).replace('_', ' ')} color={d.status === 'COMPLETED' ? COLORS.ok : undefined} bold />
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
                color={Number(d.wastage_weight) > 0 ? COLORS.warn : undefined} wide />
            </Section>

            <Section title="CHECKED BY" icon="account-check-outline">
              <Field label="Done by" value={first?.done_by_name || '—'} />
              <Field label="Checked by" value={first?.checked_by_name || '—'} />
            </Section>

            <Section title="BATCH WEIGHT" icon="scale-balance">
              <Field label="Initial weight (at batching)" value={Number(d.batching_kg) > 0 ? `${fmt(d.batching_kg)} kg` : '—'} />
              <Field label="Current output" value={dash(d.batch_output_kg, ' kg')} />
              <Field label="Batch stage" value={batchDone ? 'Completed' : `${cap(d.batch_stage)} · ${cap(d.batch_status)}`}
                color={batchDone ? COLORS.ok : COLORS.warn} bold wide={!packingDone} />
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