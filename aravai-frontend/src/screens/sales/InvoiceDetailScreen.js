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
import ReceiptFormModal from '../../components/sales/ReceiptFormModal';
import ReturnFormModal from '../../components/sales/ReturnFormModal';
import DispatchFormModal from '../../components/sales/DispatchFormModal';
import { modeLabel } from '../../purchase';
import { salesStatusOf, taxLabel, transportLabel, lineName, lineRate, paidText, kgText } from '../../sales';
import { printInvoice } from '../../salesPrint';
import { COLORS, money } from '../../theme';

const TONE_COLOR = { ok: COLORS.ok, warn: COLORS.warn, danger: COLORS.danger, green: COLORS.green, primary: COLORS.primary, grey: COLORS.grey, info: COLORS.info };
const pill = (st) => <Pill key={st.label} text={st.label} color={TONE_COLOR[st.tone]} bg={`${TONE_COLOR[st.tone]}1A`} />;

export default function InvoiceDetailScreen({ route, navigation }) {
  const { id } = route.params;
  const { can } = useAuth();
  const { toast } = useUi();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [modal, setModal] = useState(null);

  const load = useCallback(async () => {
    try { setD((await api.get(`/sales/invoices/${id}`)).data.data); setError(''); } catch (e) { setError(errMsg(e)); }
  }, [id]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const close = () => setModal(null);
  const done = (msg) => { close(); load(); if (msg) toast(msg); };

  if (error && !d) return <EmptyView error={error} onRetry={load} />;
  if (!d) return <LoadingView />;

  const st = salesStatusOf('posted', d.status);
  const pay = d.payment_status ? salesStatusOf('payment', d.payment_status) : null;
  const posted = d.status === 'POSTED';
  const intra = d.tax_type !== 'INTER';
  const showCost = can('profit_report', 'view');
  const livePays = d.receipts.filter((r) => r.status === 'POSTED').length;
  const liveReturns = (d.returns || []).filter((r) => r.status === 'POSTED').length;
  const liveDispatches = (d.dispatches || []).filter((x) => x.status !== 'CANCELLED').length;
  const toSend = d.lines.reduce((a, l) => a + (l.to_send || 0), 0);
  const canReturn = d.lines.some((l) => l.total_qty - (l.returned_qty || 0) > 0);
  const dst = d.delivery_status ? salesStatusOf('delivery', d.delivery_status) : null;

  const actions = (
    <>
      {Platform.OS === 'web' && <ActionBtn outline icon="printer" label="Print" onPress={() => printInvoice(d)} />}
      {posted && d.outstanding > 0.004 && can('customer_receipt', 'create') && <ActionBtn icon="cash-plus" color={COLORS.green} label="Record Receipt" onPress={() => setModal({ kind: 'receipt' })} />}
      {posted && toSend > 0 && can('sales_dispatch', 'create') && <ActionBtn icon="truck-delivery-outline" color={COLORS.info} label="Dispatch" onPress={() => setModal({ kind: 'dispatch' })} />}
      {posted && canReturn && can('sales_return', 'create') && <ActionBtn outline icon="keyboard-return" color={COLORS.info} label="Return" onPress={() => setModal({ kind: 'return' })} />}
      {posted && !livePays && !liveReturns && !liveDispatches && can('sales_invoice', 'edit') && (
        <ActionBtn outline icon="cancel" color={COLORS.danger} label="Cancel" onPress={() => setModal({ kind: 'reason', title: `Cancel ${d.invoice_no}?`, message: 'The packets go back to finished goods stock and the order quantity becomes pending again.', required: true, label: 'Reason', confirmText: 'Cancel invoice', color: COLORS.danger, icon: 'cancel', run: (t) => api.patch(`/sales/invoices/${id}/cancel`, { reason: t }), msg: 'Invoice cancelled' })} />
      )}
    </>
  );

  const cols = [
    { key: 'p', label: 'Product', flex: 1.8, width: 170, render: (l) => (
      <View>
        <Text style={s.item}>{lineName(l)}</Text>
        <Text style={s.sub}>{l.batches.map((b) => `${b.batch_no}: ${b.quantity}`).join(' · ')}</Text>
        {(l.returned_qty > 0 || l.sent_qty > 0) && <Text style={s.sub}>{[l.sent_qty > 0 && `sent ${l.sent_qty}`, l.returned_qty > 0 && `returned ${l.returned_qty}`].filter(Boolean).join(' · ')}</Text>}
      </View>
    ) },
    { key: 'quantity', label: 'Quantity', flex: 1.3, width: 140, align: 'right', render: (l) => (
      <View style={{ alignItems: 'flex-end' }}>
        <Text style={s.item}>{paidText(l)}</Text>
        {l.free_qty > 0 && <Text style={[s.sub, { color: COLORS.info }]}>{`+ ${l.free_qty} free (${money(l.free_value)})`}</Text>}
        <Text style={s.sub}>{`${l.total_qty} pkt · ${kgText(l.total_kg)}`}</Text>
      </View>
    ) },
    { key: 'rate', label: 'Rate', flex: 1.2, width: 130, align: 'right', render: lineRate },
    { key: 'taxable_amount', label: 'Taxable', flex: 1, width: 100, align: 'right', render: (l) => money(l.taxable_amount) },
    { key: 'gst', label: 'GST', flex: 0.9, width: 90, align: 'right', render: (l) => `${l.gst_percent}% ${money(l.gst_amount)}` },
    { key: 'line_total', label: 'Total', flex: 1.1, width: 105, align: 'right', bold: true, render: (l) => money(l.line_total) },
    showCost && { key: 'cost_value', label: 'Cost', flex: 1, width: 95, align: 'right', render: (l) => money(l.cost_value), color: () => COLORS.grey },
  ].filter(Boolean);

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
        <DetailHeader color={COLORS.green} tile={<MCI name="file-document-outline" size={30} color={COLORS.green} />}
          title={d.invoice_no} subtitle={`${d.customer_name} · ${d.invoice_date} · Order ${d.order_no}`}
          pills={<>{pill(st)}{pay && pill(pay)}{dst && pill(dst)}</>} actions={actions} />

        <Block title="AMOUNTS">
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4 }}>
            <Figure label="Taxable value" value={money(d.sub_total)} />
            {intra ? <Figure label="CGST + SGST" value={money(d.gst_total)} /> : <Figure label="IGST" value={money(d.igst_amount)} />}
            <Figure label="Invoice total" value={money(d.total_amount)} />
            <Figure label="Received" value={money(d.received)} color={COLORS.ok} />
            {d.credited > 0 && <Figure label="Credit notes" value={money(d.credited)} color={COLORS.info} />}
            {posted && <Figure label="To collect" value={money(d.outstanding)} color={d.outstanding > 0.004 ? COLORS.danger : COLORS.ok} />}
            {showCost && <Figure label="Profit on this invoice" value={money(d.profit)} color={d.profit >= 0 ? COLORS.ok : COLORS.danger} />}
          </View>
          <Text style={[s.sub, { marginTop: 8 }]}>
            {`${taxLabel(d.tax_type)}${intra ? ` · CGST ${money(d.cgst_amount)} + SGST ${money(d.sgst_amount)}` : ''}${d.round_off ? ` · round off ${money(d.round_off)}` : ''}${d.due_date ? ` · due ${d.due_date}` : ''}`}
          </Text>
        </Block>

        <Block title={`ITEMS (${d.lines.length})`}>
          <LinesTable columns={cols} rows={d.lines} />
          {showCost && <Text style={[s.sub, { marginTop: 8 }]}>{`Cost of these packets ${money(d.cost_value)} (raw material + pouch + packing). Only users with the report right see this.`}</Text>}
        </Block>

        <Block title={`RECEIPTS (${d.receipts.length})`}>
          {!d.receipts.length && <Text style={s.sub}>No money received yet.</Text>}
          {d.receipts.map((r) => {
            const rs = salesStatusOf('posted', r.status);
            return (
              <View key={r.id} style={s.row}>
                <MCI name="cash-check" size={20} color={r.status === 'POSTED' ? COLORS.ok : COLORS.grey} />
                <View style={{ flex: 1, marginLeft: 10, minWidth: 0 }}>
                  <Text style={s.item}>{`${r.receipt_no} · ${r.receipt_date}`}</Text>
                  <Text style={s.sub}>{[modeLabel(r.payment_mode), r.reference_no, r.created_by_name].filter(Boolean).join(' · ')}</Text>
                </View>
                <Text style={[s.item, { marginRight: 10 }]}>{money(r.amount)}</Text>
                <Badge tone={rs.tone} text={rs.label} />
                {r.status === 'POSTED' && can('customer_receipt', 'edit') && (
                  <Pressable accessibilityLabel={`Cancel ${r.receipt_no}`} style={s.x} onPress={() => setModal({ kind: 'reason', title: `Cancel ${r.receipt_no}?`, message: `${money(r.amount)} becomes outstanding again.`, required: true, label: 'Reason', confirmText: 'Cancel receipt', color: COLORS.danger, icon: 'cancel', run: (t) => api.patch(`/sales/receipts/${r.id}/cancel`, { reason: t }), msg: 'Receipt cancelled' })}>
                    <MCI name="close-circle-outline" size={20} color={COLORS.danger} />
                  </Pressable>
                )}
              </View>
            );
          })}
        </Block>

        {(posted || (d.dispatches || []).length > 0) && (
          <Block title={`DISPATCH (${(d.dispatches || []).length})${dst ? ` · ${dst.label.toUpperCase()}` : ''}`}>
            {!(d.dispatches || []).length && <Text style={s.sub}>{`Nothing sent yet. ${toSend} packet(s) to send.`}</Text>}
            {(d.dispatches || []).map((x) => {
              const xs = salesStatusOf('dispatch', x.status);
              return (
                <Pressable key={x.id} style={({ hovered }) => [s.row, hovered && { backgroundColor: COLORS.bg }]} onPress={() => navigation.navigate('DispatchDetail', { id: x.id })}>
                  <MCI name="truck-delivery-outline" size={20} color={TONE_COLOR[xs.tone]} />
                  <View style={{ flex: 1, marginLeft: 10, minWidth: 0 }}>
                    <Text style={s.item}>{`${x.dispatch_no} · ${x.dispatch_date}`}</Text>
                    <Text style={s.sub}>{[transportLabel(x.transport_mode), x.vehicle_no, x.eway_no && `e-Way ${x.eway_no}${x.eway_expired ? ' (EXPIRED)' : ''}`, x.received_by && `received by ${x.received_by}`].filter(Boolean).join(' · ')}</Text>
                  </View>
                  <Text style={[s.item, { marginRight: 10 }]}>{`${x.total_qty} pkt`}</Text>
                  <Badge tone={xs.tone} text={xs.label} />
                </Pressable>
              );
            })}
            {toSend > 0 && (d.dispatches || []).length > 0 && <Text style={[s.sub, { marginTop: 8 }]}>{`${toSend} packet(s) still to send.`}</Text>}
          </Block>
        )}

        {(d.returns || []).length > 0 && (
          <Block title={`RETURNS (${d.returns.length})`}>
            {d.returns.map((x) => {
              const rs = x.status === 'CANCELLED' ? salesStatusOf('posted', 'CANCELLED') : salesStatusOf('settlement', x.settlement_status);
              return (
                <Pressable key={x.id} style={({ hovered }) => [s.row, hovered && { backgroundColor: COLORS.bg }]} onPress={() => navigation.navigate('ReturnDetail', { id: x.id })}>
                  <MCI name="keyboard-return" size={20} color={x.status === 'POSTED' ? COLORS.info : COLORS.grey} />
                  <View style={{ flex: 1, marginLeft: 10, minWidth: 0 }}>
                    <Text style={s.item}>{`${x.credit_note_no} · ${x.cn_date}`}</Text>
                    <Text style={s.sub}>{[salesStatusOf('resolution', x.resolution).label, `${x.packets} pkt`, x.reasons].filter(Boolean).join(' · ')}</Text>
                  </View>
                  <Text style={[s.item, { marginRight: 10 }]}>{money(x.total_amount)}</Text>
                  <Badge tone={rs.tone} text={rs.label} />
                </Pressable>
              );
            })}
          </Block>
        )}

        <InfoCard title="DETAILS" rows={[
          { icon: '🏪', label: 'Customer', value: [d.customer_name, d.customer_mobile, d.customer_gstin && `GSTIN ${d.customer_gstin}`].filter(Boolean).join(' · ') },
          { icon: '📍', label: 'Address', value: [d.customer_address, d.customer_city, d.customer_state].filter(Boolean).join(', ') },
          { icon: '🚚', label: 'Vehicle / transport', value: [d.vehicle_no, d.transport].filter(Boolean).join(' · ') },
          { icon: '🗒️', label: 'Remarks', value: d.remarks },
          { icon: '👤', label: 'Created by', value: `${d.created_by_name} · ${String(d.created_at).slice(0, 16)}` },
          { icon: '❌', label: 'Cancelled', value: d.status === 'CANCELLED' ? `${d.cancelled_by_name || ''} · ${d.cancel_reason || ''}` : null },
        ]} />
        <View style={{ flexDirection: 'row', justifyContent: 'center', marginBottom: 12 }}>
          {can('sales_order', 'view') && (
            <Pressable onPress={() => navigation.navigate('SalesOrderDetail', { id: d.order_id })} style={s.link}>
              <MCI name="receipt-text-outline" size={16} color={COLORS.primary} /><Text style={s.linkText}>Open order {d.order_no}</Text>
            </Pressable>
          )}
          {can('customer', 'view') && (
            <Pressable onPress={() => navigation.navigate('CustomerDetail', { id: d.customer_id })} style={[s.link, { marginLeft: 10 }]}>
              <MCI name="account-outline" size={16} color={COLORS.primary} /><Text style={s.linkText}>Customer</Text>
            </Pressable>
          )}
        </View>
      </ScrollView>

      <ReceiptFormModal visible={modal?.kind === 'receipt'} customerId={d.customer_id} invoiceId={d.id} onDismiss={close}
        onSaved={(r) => done(`${r.receipt_no} saved · customer still owes ${money(r.customer_outstanding)}`)} />
      <ReturnFormModal visible={modal?.kind === 'return'} invoiceId={d.id} onDismiss={close}
        onSaved={(r) => { done(`${r.credit_note_no} saved · ${money(r.total_amount)}`); navigation.navigate('ReturnDetail', { id: r.id }); }} />
      <DispatchFormModal visible={modal?.kind === 'dispatch'} invoiceId={d.id} onDismiss={close}
        onSaved={(x) => { done(`${x.dispatch_no} saved · ${x.total_qty} packets`); navigation.navigate('DispatchDetail', { id: x.id }); }} />
      <ReasonDialog visible={modal?.kind === 'reason'} title={modal?.title} message={modal?.message} label={modal?.label} required={modal?.required}
        confirmText={modal?.confirmText} color={modal?.color} icon={modal?.icon} onDismiss={close}
        onConfirm={async (t) => { await modal.run(t); done(modal.msg); }} />
    </View>
  );
}

const s = StyleSheet.create({
  item: { fontSize: 13.5, fontWeight: '800', color: COLORS.text },
  sub: { fontSize: 12, color: COLORS.grey, fontWeight: '600', marginTop: 1 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 4, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  x: { marginLeft: 8, width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  link: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10, backgroundColor: COLORS.primarySoft },
  linkText: { color: COLORS.primary, fontWeight: '800', marginLeft: 6 },
});
