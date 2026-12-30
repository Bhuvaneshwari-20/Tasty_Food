import React, { useCallback, useState } from 'react';
import { View, ScrollView, Pressable, StyleSheet, Platform } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import useLayout from '../../hooks/useLayout';
import LoadingView from '../../components/LoadingView';
import EmptyView from '../../components/EmptyView';
import Badge from '../../components/Badge';
import { DetailHeader, InfoCard, ActionBtn, Pill } from '../../components/DetailLayout';
import Block from '../../components/purchase/Block';
import LinesTable from '../../components/purchase/LinesTable';
import ReasonDialog from '../../components/purchase/ReasonDialog';
import { Figure } from '../../components/purchase/FormParts';
import SalesOrderFormModal from '../../components/sales/SalesOrderFormModal';
import InvoiceFormModal from '../../components/sales/InvoiceFormModal';
import ProductionRequestFormModal from '../../components/sales/ProductionRequestFormModal';
import { salesStatusOf, taxLabel, kgText, creditLimitError, lineRate, bagText, paidText } from '../../sales';
import { printOrder } from '../../salesPrint';
import { COLORS, money } from '../../theme';

const OPEN = ['ACCEPTED', 'PARTIALLY_DELIVERED'];
const SWITCHED = 'switched-to-override';
const TONE_COLOR = { ok: COLORS.ok, warn: COLORS.warn, danger: COLORS.danger, green: COLORS.green, primary: COLORS.primary, grey: COLORS.grey };
const pill = (st) => <Pill key={st.label} text={st.label} color={TONE_COLOR[st.tone]} bg={`${TONE_COLOR[st.tone]}1A`} />;

export default function SalesOrderDetailScreen({ route, navigation }) {
  const { id } = route.params;
  const { can } = useAuth();
  const { toast } = useUi();
  const { isPhone } = useLayout();
  const [o, setO] = useState(null);
  const [error, setError] = useState('');
  const [modal, setModal] = useState(null);

  const load = useCallback(async () => {
    try { setO((await api.get(`/sales/orders/${id}`)).data.data); setError(''); } catch (e) { setError(errMsg(e)); }
  }, [id]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const close = () => setModal(null);
  const done = (msg) => { close(); load(); if (msg) toast(msg); };
  const ask = (cfg) => setModal({ kind: 'reason', ...cfg });

  if (error && !o) return <EmptyView error={error} onRetry={load} />;
  if (!o) return <LoadingView />;

  const st = salesStatusOf('order', o.status);
  const open = OPEN.includes(o.status);
  const ful = o.fulfilment;
  const postedInv = o.invoices.filter((i) => i.status === 'POSTED').length;
  const activeReq = o.production_requests.filter((q) => q.status === 'ACTIVE' && (q.stage ? !['COMPLETED', 'CANCELLED'].includes(q.stage) : q.batch_status !== 'COMPLETED'));

  // above the customer's credit limit: a user with the accept right gets a second popup to override
  const decide = (approve) => ask({
    title: approve ? 'Accept this order?' : 'Reject this order?', message: `${o.order_no} · ${o.customer_name} · ${money(o.total_amount)}`,
    required: !approve, label: approve ? 'Remarks' : 'Reason', confirmText: approve ? 'Accept' : 'Reject', color: approve ? COLORS.ok : COLORS.danger,
    icon: approve ? 'check-decagram' : 'close-octagon',
    run: async (t) => {
      try { return await api.patch(`/sales/orders/${id}/decision`, { approve, remarks: t }); } catch (e) {
        const cl = approve && creditLimitError(e);
        if (cl && cl.canOverride) {
          ask({ title: 'Above the credit limit', message: cl.message, label: 'Remarks', confirmText: 'Override & accept', color: COLORS.warn, icon: 'alert-decagram-outline',
            run: (t2) => api.patch(`/sales/orders/${id}/decision`, { approve: true, override: true, remarks: t2 || t }), msg: 'Order accepted above the credit limit' });
          return SWITCHED;
        }
        throw e;
      }
    },
    msg: approve ? 'Order accepted. Stock is checked below.' : 'Order rejected',
  });

  const actions = (
    <>
      {Platform.OS === 'web' && <ActionBtn outline icon="printer" label="Print" onPress={() => printOrder(o)} />}
      {['PENDING', 'REJECTED'].includes(o.status) && can('sales_order', 'edit') && <ActionBtn outline icon="pencil" label={o.status === 'REJECTED' ? 'Edit & resubmit' : 'Edit'} onPress={() => setModal({ kind: 'edit' })} />}
      {o.status === 'PENDING' && can('sales_order', 'approve') && <ActionBtn outline icon="close-octagon" color={COLORS.danger} label="Reject" onPress={() => decide(false)} />}
      {o.status === 'PENDING' && can('sales_order', 'approve') && <ActionBtn icon="check-decagram" color={COLORS.ok} label="Accept Order" onPress={() => decide(true)} />}
      {open && ful?.can_invoice && can('sales_invoice', 'create') && <ActionBtn icon="file-document-outline" color={COLORS.green} label={isPhone ? 'Invoice' : 'Make Invoice'} onPress={() => setModal({ kind: 'invoice' })} />}
      {open && ful?.short_lines > 0 && can('production_request', 'create') && <ActionBtn outline icon="pot-steam-outline" color={COLORS.primary} label={isPhone ? 'Produce' : 'Start Production'} onPress={() => setModal({ kind: 'produce' })} />}
      {open && can('sales_order', 'edit') && (
        <ActionBtn outline icon="lock-check" color={COLORS.grey} label={isPhone ? 'Close' : 'Close (short)'} onPress={() => ask({ title: 'Close this order?', message: 'Use this when the rest will not be supplied. Invoices already made stay.', required: true, label: 'Reason', confirmText: 'Close order', color: COLORS.grey, icon: 'lock-check', run: (t) => api.patch(`/sales/orders/${id}/close`, { reason: t }), msg: 'Order closed' })} />
      )}
      {['PENDING', 'ACCEPTED', 'REJECTED'].includes(o.status) && !postedInv && can('sales_order', 'edit') && (
        <ActionBtn outline icon="cancel" color={COLORS.danger} label="Cancel" onPress={() => ask({ title: 'Cancel this order?', message: `${o.order_no}. Production requests not started yet are cancelled too.`, required: true, label: 'Reason', confirmText: 'Cancel order', color: COLORS.danger, icon: 'cancel', run: (t) => api.patch(`/sales/orders/${id}/cancel`, { reason: t }), msg: 'Order cancelled' })} />
      )}
    </>
  );

  // what to do next
  let next = null;
  if (o.status === 'PENDING') next = { icon: 'account-check-outline', color: COLORS.warn, title: 'Waiting to be accepted', text: 'Accept the order to check finished goods stock.' };
  else if (open && ful) {
    if (ful.all_in_stock) next = { icon: 'check-circle-outline', color: COLORS.ok, title: 'Everything is in stock', text: 'Make the invoice - the packets are taken from finished goods stock.' };
    else if (!ful.short_lines) next = { icon: 'package-variant', color: COLORS.warn, title: `Stock is ready. Put ${ful.to_bundle} packets in bags`,
      text: `${o.lines.filter((l) => l.to_bundle > 0).map((l) => `${l.product_name} ${l.packing_size_label}: ${l.to_bundle} packets`).join(', ')}. Bundle them, then make the full invoice.${ful.can_invoice ? ' What is in bags can be invoiced now.' : ''}` };
    else if (activeReq.length) next = { icon: 'pot-steam-outline', color: COLORS.primary, title: 'Product preparation is running', text: `${activeReq.map((q) => q.request_no).join(', ')}. ${ful.can_invoice ? 'What is in stock can be invoiced now.' : 'Invoice after packing.'}` };
    else next = { icon: 'alert-circle-outline', color: COLORS.danger, title: `${ful.short_lines} item${ful.short_lines > 1 ? 's' : ''} short in stock`, text: `Start production for the shortage.${ful.can_invoice ? ' What is in stock can be invoiced now.' : ''}` };
  }

  const itemCols = [
    { key: 'p', label: 'Product', flex: 1.8, width: 170, render: (l) => <View><Text style={s.item}>{`${l.product_name}${l.is_free ? ' (Free)' : ''}`}</Text><Text style={s.sub}>{`${l.packing_size_label} · MRP ${money(l.mrp)}`}</Text></View> },
    { key: 'quantity', label: 'Ordered', flex: 1.5, width: 140, align: 'right', bold: true, render: (l) => <Qty main={paidText(l)} free={l.free_qty} sub={`${l.total_qty} pkt · ${kgText(l.total_kg)}`} /> },
    { key: 'delivered_qty', label: 'Delivered', flex: 0.9, width: 80, align: 'right', render: (l) => `${l.delivered_qty + l.delivered_free}`, color: (l) => (l.delivered_qty + l.delivered_free > 0 ? COLORS.ok : COLORS.text) },
    { key: 'pending_qty', label: 'Pending', flex: 0.9, width: 80, align: 'right', bold: true, render: (l) => `${l.pending_total}`, color: (l) => (l.pending_total > 0 ? COLORS.warn : COLORS.ok) },
    open && { key: 'in_stock', label: 'In stock', flex: 1.3, width: 140, align: 'right', render: (l) => <Qty main={`${l.in_godown} pkts`} sub={l.in_godown ? `${bagText(l.in_stock, l.pcs_per_bundle)} ready` : ''} /> },
    open && { key: 'to_bundle', label: 'To bundle', flex: 0.9, width: 85, align: 'right', bold: true, render: (l) => (l.to_bundle ? `${l.to_bundle}` : '-'), color: (l) => (l.to_bundle ? COLORS.warn : COLORS.ok) },
    open && { key: 'shortage', label: 'Short', flex: 1, width: 95, align: 'right', bold: true, render: (l) => (l.shortage ? `${l.shortage} (${kgText(l.shortage_kg)})` : '-'), color: (l) => (l.shortage ? COLORS.danger : COLORS.ok) },
    { key: 'rate', label: 'Rate', flex: 1.2, width: 130, align: 'right', render: lineRate },
    { key: 'line_total', label: 'Total', flex: 1.1, width: 105, align: 'right', bold: true, render: (l) => money(l.line_total) },
  ].filter(Boolean);

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
        <DetailHeader color={COLORS.green} tile={<MCI name="receipt-text-outline" size={30} color={COLORS.green} />}
          title={o.order_no} subtitle={`${o.customer_name} · ${o.order_date}${o.customer_ref ? ` · Ref ${o.customer_ref}` : ''}`}
          pills={<>{pill(st)}</>} actions={actions} />

        {!!next && (
          <Block title="NEXT STEP">
            <View style={[s.next, { borderColor: `${next.color}55`, backgroundColor: `${next.color}0F` }]}>
              <MCI name={next.icon} size={28} color={next.color} />
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text style={[s.nextTitle, { color: next.color }]}>{next.title}</Text>
                <Text style={s.sub}>{next.text}</Text>
              </View>
            </View>
          </Block>
        )}

        <Block title="AMOUNTS">
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4 }}>
            <Figure label="Order value" value={money(o.total_amount)} />
            <Figure label="Invoiced" value={money(o.invoiced_amount)} />
            <Figure label="Advance received" value={money(o.advance_amount)} color={COLORS.info} />
            <Figure label="Received" value={money(o.received_amount)} color={COLORS.ok} />
            <Figure label="To collect" value={money(o.outstanding)} color={o.outstanding > 0.004 ? COLORS.danger : COLORS.ok} />
          </View>
          <Text style={[s.sub, { marginTop: 8 }]}>{`Taxable ${money(o.sub_total)} + GST ${money(o.gst_total)} · ${taxLabel(o.tax_type)}`}</Text>
        </Block>

        <Block title={`ITEMS (${o.lines.length})`}>
          <LinesTable columns={itemCols} rows={o.lines} />
        </Block>

        <Block title={`PRODUCT PREPARATION (${o.production_requests.length})`}>
          {!o.production_requests.length && <Text style={s.sub}>{open && ful?.short_lines ? 'Not started. Use "Start Production" for the shortage.' : 'None.'}</Text>}
          {o.production_requests.map((q) => (
            <Pressable key={q.id} onPress={() => navigation.navigate('ProductionRequestDetail', { id: q.id })} style={({ hovered }) => [s.row, hovered && { backgroundColor: COLORS.bg }]}>
              <MCI name="pot-steam-outline" size={20} color={q.stage === 'COMPLETED' ? COLORS.ok : q.status === 'ACTIVE' ? COLORS.primary : COLORS.grey} />
              <View style={{ flex: 1, marginLeft: 10, minWidth: 0 }}>
                <Text style={s.item}>{`${q.request_no} · ${q.product_name} · ${kgText(q.planned_kg)}`}</Text>
                <Text style={s.sub}>{[q.indent_no && `Indent ${q.indent_no} (${String(q.indent_status).toLowerCase().replace(/_/g, ' ')})`, q.batch_no && `Batch ${q.batch_no} (${String(q.batch_status).toLowerCase()})`].filter(Boolean).join(' · ') || 'Not started'}</Text>
              </View>
              {!!q.stage && <Badge tone={salesStatusOf('stage', q.stage).tone} text={salesStatusOf('stage', q.stage).label} />}
              <MCI name="chevron-right" size={20} color={COLORS.grey} />
            </Pressable>
          ))}
        </Block>

        <Block title={`INVOICES (${o.invoices.length})`}>
          {!o.invoices.length && <Text style={s.sub}>No invoice yet.</Text>}
          {o.invoices.map((i) => {
            const is = salesStatusOf('posted', i.status);
            return (
              <Pressable key={i.id} onPress={() => navigation.navigate('InvoiceDetail', { id: i.id })} style={({ hovered }) => [s.row, hovered && { backgroundColor: COLORS.bg }]}>
                <MCI name="file-document-outline" size={20} color={i.status === 'POSTED' ? COLORS.green : COLORS.grey} />
                <View style={{ flex: 1, marginLeft: 10, minWidth: 0 }}>
                  <Text style={s.item}>{`${i.invoice_no} · ${i.invoice_date}`}</Text>
                  <Text style={s.sub}>{i.status === 'POSTED' ? `Received ${money(i.received)} · to collect ${money(i.outstanding)}` : i.created_by_name}</Text>
                </View>
                <Text style={[s.item, { marginRight: 10 }]}>{money(i.total_amount)}</Text>
                <Badge tone={is.tone} text={is.label} />
              </Pressable>
            );
          })}
        </Block>

        <InfoCard title="ORDER DETAILS" rows={[
          { icon: '🏪', label: 'Customer', value: [o.customer_name, o.customer_mobile, o.customer_gstin && `GSTIN ${o.customer_gstin}`].filter(Boolean).join(' · ') },
          { icon: '🚚', label: 'Wanted by', value: o.delivery_date },
          { icon: '📍', label: 'Delivery address', value: o.delivery_address || o.customer_address },
          { icon: '🗒️', label: 'Remarks', value: o.remarks },
          { icon: '👤', label: 'Created by', value: `${o.created_by_name} · ${String(o.created_at).slice(0, 16)}` },
          { icon: '✅', label: o.status === 'REJECTED' ? 'Rejected by' : 'Accepted by', value: o.decided_by_name ? `${o.decided_by_name} · ${String(o.decided_at || '').slice(0, 16)}` : null },
          { icon: '💬', label: 'Remarks / reason', value: o.decision_remarks || o.cancel_reason },
        ]} />
      </ScrollView>

      <SalesOrderFormModal visible={modal?.kind === 'edit'} id={id} onDismiss={close} onSaved={() => done('Order saved')} />
      <InvoiceFormModal visible={modal?.kind === 'invoice'} orderId={id} onDismiss={close}
        onSaved={(inv) => { done(`${inv.invoice_no} saved · ${money(inv.total_amount)}${inv.warnings?.length ? ` · ${inv.warnings.join(' · ')}` : ''}`); navigation.navigate('InvoiceDetail', { id: inv.id }); }} />
      <ProductionRequestFormModal visible={modal?.kind === 'produce'} order={o} onDismiss={close}
        onSaved={(list) => { done(`${list.map((q) => q.request_no).join(', ')} created`); if (list.length === 1) navigation.navigate('ProductionRequestDetail', { id: list[0].id }); }} />
      <ReasonDialog visible={modal?.kind === 'reason'} title={modal?.title} message={modal?.message} label={modal?.label} required={modal?.required}
        confirmText={modal?.confirmText} color={modal?.color} icon={modal?.icon} onDismiss={close}
        onConfirm={async (t) => { const m = modal; const r = await m.run(t); if (r !== SWITCHED) done(m.msg); }} />
    </View>
  );
}

// ordered quantity: paid bags + packets, free packets, total
function Qty({ main, free, sub }) {
  return (
    <View style={{ alignItems: 'flex-end' }}>
      <Text style={s.item}>{main}</Text>
      {!!free && <Text style={[s.sub, { color: COLORS.info }]}>{`+ ${free} free`}</Text>}
      <Text style={s.sub}>{sub}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  item: { fontSize: 13.5, fontWeight: '800', color: COLORS.text },
  sub: { fontSize: 12, color: COLORS.grey, fontWeight: '600', marginTop: 1 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 4, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  next: { flexDirection: 'row', alignItems: 'center', borderWidth: 1.5, borderRadius: 16, padding: 14 },
  nextTitle: { fontSize: 15, fontWeight: '800' },
});