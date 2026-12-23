import React, { useCallback, useEffect, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import api, { errMsg } from '../../api';
import ModalShell from '../ModalShell';
import LoadingView from '../LoadingView';
import EmptyView from '../EmptyView';
import LinesTable from '../purchase/LinesTable';
import { Figure } from '../purchase/FormParts';
import { Label } from '../FormBits';
import StallProductSummary from './StallProductSummary';
import { normDetail, ymdOnly } from '../../stall';
import { COLORS, fmt } from '../../theme';

const historyCols = (dateKey, qtyLabel) => [
  { key: dateKey, label: 'Date', flex: 0.9, render: (r) => ymdOnly(r[dateKey]) },
  { key: 'p', label: 'Product', flex: 2, render: (r) => (
    <View>
      <Text style={s.item}>{`${r.product_name}${r.packing_size_label ? ` · ${r.packing_size_label}` : ''}`}</Text>
      {!!r.batch_no && <Text style={s.sub}>{`Batch ${r.batch_no}`}</Text>}
    </View>
  ) },
  { key: 'quantity', label: qtyLabel, flex: 0.9, align: 'right', bold: true, render: (r) => fmt(r.quantity) },
];

// Quick view of one stall's Issued / Sold / Stall Return, opened from the stall list.
// stall: the list row (null = closed). The full detail is fetched when it opens.
export default function StallStockViewModal({ stall, onDismiss }) {
  const id = stall?.id;
  const [d, setD] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!id) return;
    setError('');
    try { setD(normDetail((await api.get(`/stalls/${id}`)).data.data)); } catch (e) { setError(errMsg(e)); }
  }, [id]);
  useEffect(() => { setD(null); load(); }, [load]);

  const data = d && d.id === id ? d : null; // never show the previous stall's numbers
  const t = data?.totals || {};

  return (
    <ModalShell visible={!!stall} onDismiss={onDismiss} icon="package-variant-closed" maxWidth={900}
      title="Issued / Sold / Stall Return" subtitle={stall ? [stall.stall_no, stall.name, stall.location].filter(Boolean).join(' · ') : ''}>
      {!data ? (error ? <EmptyView error={error} onRetry={load} /> : <LoadingView />) : (
        <View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4 }}>
            <Figure label="Issued" value={`${fmt(t.issued)} pkt`} />
            <Figure label="Sold" value={`${fmt(t.sold)} pkt`} color={COLORS.green} />
            <Figure label="Stall Return" value={`${fmt(t.returned)} pkt`} />
            <Figure label="At stall" value={`${fmt(t.pending)} pkt`} color={t.pending > 0 ? COLORS.warn : COLORS.ok} />
          </View>
          <Label style={s.head}>PRODUCT-WISE</Label>
          <StallProductSummary items={data.items} />
          <Label style={s.head}>ISSUE HISTORY</Label>
          <LinesTable columns={historyCols('issue_date', 'Issued')} rows={data.issues} empty="Nothing issued yet" />
          <Label style={s.head}>SALES HISTORY</Label>
          <LinesTable columns={historyCols('sale_date', 'Sold')} rows={data.sales} empty="No sales recorded yet" />
          <Label style={s.head}>STALL RETURN HISTORY</Label>
          <LinesTable columns={historyCols('return_date', 'Returned')} rows={data.returns} empty="No packets returned yet" />
        </View>
      )}
    </ModalShell>
  );
}

const s = StyleSheet.create({
  head: { marginTop: 16 },
  item: { fontSize: 13.5, fontWeight: '800', color: COLORS.text },
  sub: { fontSize: 12, color: COLORS.grey, fontWeight: '600', marginTop: 1 },
});
