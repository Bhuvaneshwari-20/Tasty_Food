import React, { useCallback, useState } from 'react';
import { View, ScrollView, Pressable, StyleSheet, Platform } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import LoadingView from '../../components/LoadingView';
import EmptyView from '../../components/EmptyView';
import Badge from '../../components/Badge';
import { DetailHeader, InfoCard, ActionBtn, Pill } from '../../components/DetailLayout';
import Block from '../../components/purchase/Block';
import LinesTable from '../../components/purchase/LinesTable';
import ReasonDialog from '../../components/purchase/ReasonDialog';
import { Figure } from '../../components/purchase/FormParts';
import { salesStatusOf, taxLabel } from '../../sales';
import { printCreditNote } from '../../salesPrint';
import { COLORS, money } from '../../theme';

const TONE_COLOR = { ok: COLORS.ok, warn: COLORS.warn, danger: COLORS.danger, green: COLORS.green, primary: COLORS.primary, grey: COLORS.grey, info: COLORS.info };
const pill = (st) => <Pill key={st.label} text={st.label} color={TONE_COLOR[st.tone]} bg={`${TONE_COLOR[st.tone]}1A`} />;

export default function ReturnDetailScreen({ route, navigation }) {
  const { id } = route.params;
  const { can } = useAuth();
  const { toast } = useUi();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [modal, setModal] = useState(null);

  const load = useCallback(async () => {
    try { setD((await api.get(`/sales/returns/${id}`)).data.data); setError(''); } catch (e) { setError(errMsg(e)); }
  }, [id]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const close = () => setModal(null);
  const done = (msg) => { close(); load(); if (msg) toast(msg); };

  if (error && !d) return <EmptyView error={error} onRetry={load} />;
  if (!d) return <LoadingView />;

  const posted = d.status === 'POSTED';
  const pending = posted && d.settlement_status === 'PENDING';
  const intra = d.tax_type !== 'INTER';
  const showCost = can('profit_report', 'view');
  const settleText = d.resolution === 'REPLACEMENT'
    ? `${d.packets} new packet(s) leave finished goods stock now (oldest first).` : 'Confirm that the money was paid back to the customer.';

  const actions = (
    <>
      {Platform.OS === 'web' && <ActionBtn outline icon="printer" label="Print credit note" onPress={() => printCreditNote(d)} />}
      {pending && can('sales_return', 'edit') && (
        <ActionBtn icon="check-decagram" color={COLORS.ok} label={d.resolution === 'REPLACEMENT' ? 'Send replacement' : 'Mark refunded'}
          onPress={() => setModal({ title: `Settle ${d.credit_note_no}?`, message: settleText, label: 'Remarks', confirmText: 'Settle', color: COLORS.ok, icon: 'check-decagram',
            run: (t) => api.patch(`/sales/returns/${id}/settle`, { remarks: t }), msg: 'Return settled' })} />
      )}
      {posted && !(['REPLACEMENT', 'REFUND'].includes(d.resolution) && d.settlement_status === 'COMPLETED') && can('sales_return', 'edit') && (
        <ActionBtn outline icon="cancel" color={COLORS.danger} label="Cancel"
          onPress={() => setModal({ title: `Cancel ${d.credit_note_no}?`, message: d.restocked_packets ? `${d.restocked_packets} packet(s) put back to stock are taken out again (only if still in stock).` : 'The credit note no longer counts.',
            required: true, label: 'Reason', confirmText: 'Cancel credit note', color: COLORS.danger, icon: 'cancel',
            run: (t) => api.patch(`/sales/returns/${id}/cancel`, { reason: t }), msg: 'Credit note cancelled' })} />
      )}
    </>
  );

  const cols = [
    { key: 'p', label: 'Product', flex: 1.8, width: 170, render: (l) => (
      <View>
        <Text style={s.item}>{`${l.product_name} · ${l.packing_size_label}`}</Text>
        <Text style={s.sub}>{[l.reason, l.restocked.length && `back to stock: ${l.restocked.map((b) => `${b.batch_no} ${b.quantity}`).join(', ')}`,
          l.replaced.length && `replaced from: ${l.replaced.map((b) => `${b.batch_no} ${b.quantity}`).join(', ')}`].filter(Boolean).join(' · ')}</Text>
      </View>
    ) },
    { key: 'cond', label: 'Condition', flex: 0.9, width: 100, render: (l) => { const st = salesStatusOf('condition', l.item_condition); return <Badge tone={st.tone} text={st.label} />; } },
    { key: 'quantity', label: 'Packets', flex: 0.7, width: 70, align: 'right', bold: true },
    { key: 'rate', label: 'Rate', flex: 0.9, width: 90, align: 'right', render: (l) => `${money(l.rate)}${l.disc_percent ? ` -${l.disc_percent}%` : ''}` },
    { key: 'taxable_amount', label: 'Taxable', flex: 1, width: 100, align: 'right', render: (l) => money(l.taxable_amount) },
    { key: 'gst', label: 'GST', flex: 0.9, width: 90, align: 'right', render: (l) => `${l.gst_percent}% ${money(l.gst_amount)}` },
    { key: 'line_total', label: 'Total', flex: 1, width: 100, align: 'right', bold: true, render: (l) => money(l.line_total) },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
        <DetailHeader color={COLORS.info} tile={<MCI name="keyboard-return" size={30} color={COLORS.info} />}
          title={d.credit_note_no} subtitle={`${d.customer_name} · ${d.cn_date} · against ${d.invoice_no}`}
          pills={<>{pill(salesStatusOf('resolution', d.resolution))}{posted ? pill(salesStatusOf('settlement', d.settlement_status)) : pill(salesStatusOf('posted', d.status))}</>}
          actions={actions} />

        <Block title="AMOUNTS">
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4 }}>
            <Figure label="Taxable value" value={money(d.sub_total)} />
            {intra ? <Figure label="CGST + SGST" value={money(d.gst_total)} /> : <Figure label="IGST" value={money(d.igst_amount)} />}
            <Figure label="Credit note total" value={money(d.total_amount)} />
            <Figure label="Packets returned" value={`${d.packets}`} />
            <Figure label="Back to stock" value={`${d.restocked_packets}`} color={COLORS.ok} />
            {showCost && <Figure label="Cost put back" value={money(d.cost_value)} />}
          </View>
          <Text style={[s.sub, { marginTop: 8 }]}>
            {`${taxLabel(d.tax_type)}${intra ? ` · CGST ${money(d.cgst_amount)} + SGST ${money(d.sgst_amount)}` : ''}${d.round_off ? ` · round off ${money(d.round_off)}` : ''} · `}
            {d.money_effect ? 'Taken off what the customer owes and off net sales.' : 'Replacement: the balance does not change.'}
          </Text>
        </Block>

        <Block title={`RETURNED ITEMS (${d.lines.length})`}>
          <LinesTable columns={cols} rows={d.lines} />
          {d.replaced_packets > 0 && <Text style={[s.sub, { marginTop: 8 }]}>{`${d.replaced_packets} replacement packet(s) sent${showCost ? `, cost ${money(d.replacement_cost)}` : ''}.`}</Text>}
        </Block>

        <InfoCard title="DETAILS" rows={[
          { label: 'Customer', value: [d.customer_name, d.customer_mobile, d.customer_gstin && `GSTIN ${d.customer_gstin}`].filter(Boolean).join(' · ') },
          { label: 'Invoice', value: `${d.invoice_no} · ${d.invoice_date}` },
          { label: 'Settled', value: d.settled_at ? String(d.settled_at).slice(0, 16) : (posted ? 'Not yet' : null) },
          { label: 'Remarks', value: d.remarks },
          { label: 'Created by', value: `${d.created_by_name} · ${String(d.created_at).slice(0, 16)}` },
          { label: 'Cancelled', value: d.status === 'CANCELLED' ? `${d.cancelled_by_name || ''} · ${d.cancel_reason || ''}` : null },
        ]} />
        <View style={{ flexDirection: 'row', justifyContent: 'center', marginBottom: 12 }}>
          {can('sales_invoice', 'view') && (
            <Pressable onPress={() => navigation.navigate('InvoiceDetail', { id: d.invoice_id })} style={s.link}>
              <MCI name="file-document-outline" size={16} color={COLORS.primary} /><Text style={s.linkText}>Open invoice {d.invoice_no}</Text>
            </Pressable>
          )}
          {can('customer', 'view') && (
            <Pressable onPress={() => navigation.navigate('CustomerDetail', { id: d.customer_id })} style={[s.link, { marginLeft: 10 }]}>
              <MCI name="account-outline" size={16} color={COLORS.primary} /><Text style={s.linkText}>Customer</Text>
            </Pressable>
          )}
        </View>
      </ScrollView>

      <ReasonDialog visible={!!modal} title={modal?.title} message={modal?.message} label={modal?.label} required={modal?.required}
        confirmText={modal?.confirmText} color={modal?.color} icon={modal?.icon} onDismiss={close}
        onConfirm={async (t) => { await modal.run(t); done(modal.msg); }} />
    </View>
  );
}

const s = StyleSheet.create({
  item: { fontSize: 13.5, fontWeight: '800', color: COLORS.text },
  sub: { fontSize: 12, color: COLORS.grey, fontWeight: '600', marginTop: 1 },
  link: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10, backgroundColor: COLORS.primarySoft },
  linkText: { color: COLORS.primary, fontWeight: '800', marginLeft: 6 },
});
