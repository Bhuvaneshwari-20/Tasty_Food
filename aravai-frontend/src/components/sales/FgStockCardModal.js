import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Text, ActivityIndicator } from 'react-native-paper';
import api, { errMsg } from '../../api';
import ModalShell from '../ModalShell';
import FormRow from '../FormRow';
import DateField from '../DateField';
import { ErrorBox } from '../FormBits';
import { Figure } from '../purchase/FormParts';
import LinesTable from '../purchase/LinesTable';
import useLayout from '../../hooks/useLayout';
import { COLORS, VIEW, fmt } from '../../theme';

// Finished goods stock card of one pack size: every movement with a running balance (oldest first).
//   sku = { packing_rate_id, product_name, packing_size_label, sku_code }
export default function FgStockCardModal({ sku, onDismiss }) {
  const { isPhone } = useLayout();
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [range, setRange] = useState({ from: '', to: '' });
  useEffect(() => { if (sku) setRange({ from: '', to: '' }); }, [sku]);
  useEffect(() => {
    if (!sku) return;
    setD(null); setErr('');
    api.get(`/sales/finished-goods/${sku.packing_rate_id}/ledger`, { params: { limit: 500, from: range.from || undefined, to: range.to || undefined } })
      .then((r) => setD(r.data.data)).catch((x) => setErr(errMsg(x)));
  }, [sku, range]);

  return (
    <ModalShell visible={!!sku} onDismiss={onDismiss} icon="book-open-outline" color={VIEW.main} maxWidth={VIEW.xl}
      title={sku ? `${sku.product_name} · ${sku.packing_size_label}` : 'Stock card'} subtitle={sku ? 'Finished goods stock card' : ''}>
      <View>
        <View style={{ maxWidth: 520 }}>
          <FormRow>
            <DateField label="From" value={range.from} onChangeText={(t) => setRange((x) => ({ ...x, from: t }))} max={range.to || undefined} />
            <DateField label="To" value={range.to} onChangeText={(t) => setRange((x) => ({ ...x, to: t }))} min={range.from || undefined} />
          </FormRow>
        </View>
        <ErrorBox text={err} />
        {!d && !err && <ActivityIndicator style={{ margin: 20 }} color={COLORS.primary} />}
        {!!d && (
          <>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4, marginBottom: 10 }}>
              <Figure label="Opening" value={`${fmt(d.opening)} pkt`} />
              <Figure label="Available" value={`${fmt(d.received)} pkt`} color={COLORS.ok} />
              <Figure label="Issued" value={`${fmt(d.issued)} pkt`} color={COLORS.danger} />
              <Figure label="Closing" value={`${fmt(d.closing)} pkt`} />
            </View>
            <LinesTable rows={d.items} empty="No movement in this period" columns={[
              // phones show the first column as the card title, so the purpose leads there
              ...(isPhone ? [] : [{ key: 'sl', label: '#', flex: 0.4, width: 40 }, { key: 'txn_date', label: 'Date', flex: 0.9, width: 95 }]),
              { key: 'purpose', label: 'Purpose · ref', flex: 2, width: 200, render: (t) => (
                <View>
                  <Text style={{ fontSize: 13.5, fontWeight: '700', color: COLORS.text }}>{isPhone ? `${t.sl}. ${t.purpose}` : t.purpose}</Text>
                  {/* who entered it stays in the DB only; Semiya / Asafoetida show no reference line */}
                  <Text style={{ fontSize: 12, color: COLORS.grey, fontWeight: '500' }} numberOfLines={2}>{[isPhone && t.txn_date, ...(sku && (sku.is_asafoetida || sku.is_semiya) ? [] : [t.reference_no, t.batch_no])].filter(Boolean).join(' · ')}</Text>
                </View>
              ) },
              { key: 'received_qty', label: 'Available', flex: 0.7, width: 80, align: 'right', render: (t) => (t.received_qty ? fmt(t.received_qty) : ''), color: () => COLORS.ok },
              { key: 'issue_qty', label: 'Issue', flex: 0.7, width: 70, align: 'right', render: (t) => (t.issue_qty ? fmt(t.issue_qty) : ''), color: () => COLORS.danger },
              { key: 'balance', label: 'Balance', flex: 0.8, width: 80, align: 'right', bold: true, render: (t) => fmt(t.balance) },
            ]} />
            {d.total > d.items.length && <Text style={{ color: COLORS.grey, marginTop: 8 }}>{`Showing the first ${d.items.length} of ${d.total} movements. Narrow the dates to see the rest.`}</Text>}
          </>
        )}
      </View>
    </ModalShell>
  );
}