import React, { useEffect, useState } from 'react';
import { View, Platform } from 'react-native';
import { Text, Button, ActivityIndicator } from 'react-native-paper';
import api, { errMsg } from '../api';
import ModalShell from './ModalShell';
import { printPacking } from '../printDoc';
import { COLORS, fmt } from '../theme';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { downloadPackingPdf } from '../pdfDoc';
import WeightPhotoCard from './WeightPhotoCard';

const dash = (v, unit = '') => (v === null || v === undefined || v === '' ? '—' : `${fmt(v)}${unit}`);
const money = (v) => (v === null || v === undefined ? '—' : `₹${fmt(v)}`);
const cap = (s) => { const t = String(s || '').replace('_', ' ').toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };

// Defined OUTSIDE the modal so they are not re-created on every render.

// top summary tile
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

// Read-only details of one packing entry (opened by tapping a card on the Packing list).
export default function PackingDetailModal({ visible, id, onDismiss }) {
  const [d, setD] = useState(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!visible || !id) return;
    setD(null); setErr(''); setLoading(true);
    api.get(`/packing/${id}`)
      .then((r) => setD(r.data.data))
      .catch((e) => setErr(errMsg(e)))
      .finally(() => setLoading(false));
  }, [visible, id]);

  const left = d ? Number(d.batch_output_kg) - Number(d.batch_packed_kg) : 0;
  const nothingLeft = !!d && left <= 0.001;            // everything is packed
  const batchDone = !!d && d.batch_status === 'COMPLETED';

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} icon="package-variant-closed" maxWidth={640}
      title="Packing details" subtitle={d ? `${d.batch_no} · ${d.product_name} · ${d.packing_size_label}` : 'Loading…'}
      footer={(
        <View style={{ flexDirection: 'row' }}>
          {Platform.OS === 'web' && (
            <>
              <Button mode="outlined" icon="printer" disabled={!d} onPress={() => printPacking(d)} textColor={COLORS.text}
                style={{ borderRadius: 10, borderColor: COLORS.border, marginRight: 10 }}>Print</Button>
              <Button mode="outlined" icon="download" disabled={!d} onPress={() => downloadPackingPdf(d)} textColor={COLORS.text}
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
              <Tile label="PACKETS PACKED" value={fmt(d.total_bag_count)} />
              <Tile label="PACKED WEIGHT" value={dash(d.total_packing_weight, ' kg')} />
                          </View>

            <Section title="PACKING RUN" icon="package-variant-closed">
              <Field label="Batch" value={d.batch_no} />
              <Field label="Product" value={d.product_name} color={COLORS.primary} bold />
              <Field label="Pack size" value={`${d.sku_code} · ${d.packing_size_label}`} />
              <Field label="Date" value={d.packing_date || '—'} />
              <Field label="Use by date" value={d.use_by_date || '—'} />
              <Field label="Packing code" value={d.packing_code || '—'} />
              <Field label="Machine" value={`${d.machine_code} · ${d.machine_name}`} />
              <Field label="Operator" value={d.operator_name || '—'} />
              <Field label="Status" value={String(d.status).replace('_', ' ')} color={d.status === 'COMPLETED' ? COLORS.ok : undefined} bold wide />
            </Section>

            <Section title="WEIGHT" icon="weight-kilogram">
              <Field label="Pack size (per packet)" value={dash(d.bag_size_grams, ' g')} />
              <Field label="Packed (packets × pack size)" value={dash(d.total_packing_weight, ' kg')} bold />
            </Section>

            <Section title="PRICE (AT THE TIME OF PACKING)" icon="currency-inr">
              <Field label="MRP per packet" value={money(d.mrp_snapshot)} wide />
            </Section>

            <Section title="MACHINE COUNTERS" icon="counter">
              <Field label="Auger count" value={dash(d.auger_count)} />
              <Field label="Puller count" value={dash(d.puller_count)} />
              <Field label="Production count" value={dash(d.production_count)} wide />
            </Section>

            <Section title="BATCH WEIGHT" icon="scale-balance">
              <Field label="Initial weight (at batching)" value={Number(d.batching_kg) > 0 ? `${fmt(d.batching_kg)} kg` : '—'} />
              <Field label="Output weight" value={dash(d.batch_output_kg, ' kg')} />
              <Field label={`Packed so far (${d.batch_runs} ${Number(d.batch_runs) === 1 ? 'entry' : 'entries'})`} value={dash(d.batch_packed_kg, ' kg')} />
              <Field label="Left to pack" value={`${fmt(Math.max(left, 0))} kg${nothingLeft ? '  ✓' : ''}`}
                color={nothingLeft ? COLORS.ok : COLORS.warn} bold />
              <Field label="Batch stage" value={batchDone ? 'Completed' : `${cap(d.batch_stage)} · ${cap(d.batch_status)}`}
                color={batchDone ? COLORS.ok : COLORS.warn} bold wide />
            </Section>

            {!!d.remarks && (
              <Section title="REMARKS" icon="note-text-outline">
                <Field label="Note" value={d.remarks} wide />
              </Section>
            )}

            <WeightPhotoCard photo={d.weight_photo} label="Overall weight photo" />
            <Text style={{ color: COLORS.grey, fontSize: 11.5, textAlign: 'center', marginTop: 10 }}>Saved {String(d.created_at || '').slice(0, 16)}</Text>
          </View>
        )}
    </ModalShell>
  );
}