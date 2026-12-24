import React, { useEffect, useState } from 'react';
import { View, Platform } from 'react-native';
import { Text, ActivityIndicator } from 'react-native-paper';
import api, { errMsg } from '../api';
import ModalShell from './ModalShell';
import { ViewTile as Tile, ViewTiles, ViewSection as Section, ViewField as Field, ViewBtn } from './ViewParts';
import { printPacking } from '../printDoc';
import { COLORS, VIEW, fmt } from '../theme';
import { downloadPackingPdf } from '../pdfDoc';
import WeightPhotoCard from './WeightPhotoCard';

const dash = (v, unit = '') => (v === null || v === undefined || v === '' ? '—' : `${fmt(v)}${unit}`);
const money = (v) => (v === null || v === undefined ? '—' : `₹${fmt(v)}`);
const cap = (s) => { const t = String(s || '').replace('_', ' ').toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };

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
    <ModalShell visible={visible} onDismiss={onDismiss} icon="package-variant-closed" color={VIEW.main} maxWidth={VIEW.xl}
      title="Packing details" subtitle={d ? `${d.batch_no} · ${d.product_name} · ${d.packing_size_label}` : 'Loading…'}
      footer={(
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          {Platform.OS === 'web' && (
            <>
              <ViewBtn icon="printer" label="Print" disabled={!d} onPress={() => printPacking(d)} />
              <ViewBtn icon="file-pdf-box" label="Download PDF" tone="pdf" disabled={!d} onPress={() => downloadPackingPdf(d)} />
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
              <Tile label="PACKETS PACKED" value={fmt(d.total_bag_count)} color={COLORS.info} />
              <Tile label="PACKED WEIGHT" value={dash(d.total_packing_weight, ' kg')} />
            </ViewTiles>

            <Section title="PACKING RUN" icon="package-variant-closed">
              <Field label="Batch code" value={d.batch_no} bold />
              <Field label="Product" value={d.product_name} color={COLORS.primary} bold />
              <Field label="Pack size" value={`${d.sku_code} · ${d.packing_size_label}`} />
              <Field label="Date" value={d.packing_date || '—'} />
              <Field label="Use by date" value={d.use_by_date || '—'} />
              <Field label="Production no" value={d.bat_no} />
              <Field label="Machine" value={`${d.machine_code} · ${d.machine_name}`} />
              <Field label="Operator" value={d.operator_name || '—'} />
              <Field label="Status" value={cap(d.status)} status={d.status === 'COMPLETED' ? 'ok' : 'warn'} />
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
              <Field label="Production count" value={dash(d.production_count)} />
            </Section>

            <Section title="BATCH WEIGHT" icon="scale-balance">
              <Field label="Initial weight (at batching)" value={Number(d.batching_kg) > 0 ? `${fmt(d.batching_kg)} kg` : '—'} />
              <Field label="Output weight" value={dash(d.batch_output_kg, ' kg')} />
              <Field label={`Packed so far (${d.batch_runs} ${Number(d.batch_runs) === 1 ? 'entry' : 'entries'})`} value={dash(d.batch_packed_kg, ' kg')} />
              <Field label="Left to pack" value={`${fmt(Math.max(left, 0))} kg${nothingLeft ? '  ✓' : ''}`}
                color={nothingLeft ? COLORS.ok : COLORS.warn} bold />
              <Field label="Batch stage" value={batchDone ? 'Completed' : `${cap(d.batch_stage)} · ${cap(d.batch_status)}`} status={batchDone ? 'ok' : 'warn'} />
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