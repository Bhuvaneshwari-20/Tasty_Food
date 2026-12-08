import React, { useCallback, useState } from 'react';
import { View, ScrollView, Pressable, StyleSheet } from 'react-native';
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
import { Figure } from '../../components/purchase/FormParts';
import CustomerFormModal from '../../components/sales/CustomerFormModal';
import ReceiptFormModal from '../../components/sales/ReceiptFormModal';
import { modeLabel } from '../../purchase';
import { salesStatusOf, taxLabel, customerTypeLabel } from '../../sales';
import { COLORS, money } from '../../theme';

const TONE_COLOR = { ok: COLORS.ok, warn: COLORS.warn, danger: COLORS.danger, green: COLORS.green, primary: COLORS.primary, grey: COLORS.grey };

export default function CustomerDetailScreen({ route, navigation }) {
  const { id } = route.params;
  const { can } = useAuth();
  const { toast } = useUi();
  const { isPhone } = useLayout();
  const [c, setC] = useState(null);
  const [error, setError] = useState('');
  const [modal, setModal] = useState(null);

  const load = useCallback(async () => {
    try { setC((await api.get(`/sales/customers/${id}`)).data.data); setError(''); } catch (e) { setError(errMsg(e)); }
  }, [id]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const close = () => setModal(null);
  const done = (msg) => { close(); load(); if (msg) toast(msg); };

  if (error && !c) return <EmptyView error={error} onRetry={load} />;
  if (!c) return <LoadingView />;

  const due = c.outstanding > 0.004;
  const actions = (
    <>
      {can('customer', 'edit') && <ActionBtn outline icon="pencil" label="Edit" onPress={() => setModal('edit')} />}
      {due && can('customer_receipt', 'create') && <ActionBtn icon="cash-plus" color={COLORS.green} label={isPhone ? 'Receipt' : 'Record Receipt'} onPress={() => setModal('receipt')} />}
    </>
  );

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
        <DetailHeader color={COLORS.primary} tile={<MCI name="account-tie" size={30} color={COLORS.primary} />}
          title={c.customer_name} subtitle={[c.customer_code, c.city, c.mobile].filter(Boolean).join(' · ')}
          pills={<>
            <Pill text={customerTypeLabel(c.customer_type)} color={COLORS.accentDeep} bg={COLORS.accentSoft} />
            <Pill text={taxLabel(c.tax_type)} color={COLORS.grey} bg={`${COLORS.grey}1A`} />
            {!c.is_active && <Pill text="Inactive" color={COLORS.danger} bg={`${COLORS.danger}1A`} />}
            <Pill text={due ? `To collect ${money(c.outstanding)}` : 'Nothing to collect'} color={due ? COLORS.danger : COLORS.ok} bg={`${due ? COLORS.danger : COLORS.ok}1A`} />
          </>}
          actions={actions} />

        <Block title="BALANCE">
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4 }}>
            <Figure label="Opening balance" value={money(c.opening_balance)} />
            <Figure label="Invoiced" value={money(c.invoiced)} />
            <Figure label="Received" value={money(c.received)} color={COLORS.ok} />
            {c.credited > 0 && <Figure label="Credit notes" value={money(c.credited)} color={COLORS.info} />}
            <Figure label="Outstanding" value={money(c.outstanding)} color={due ? COLORS.danger : COLORS.ok} />
            {c.credit_limit > 0 && <Figure label="Credit limit" value={money(c.credit_limit)} color={c.credit_available < 0 ? COLORS.danger : COLORS.text} />}
            {c.credit_limit > 0 && <Figure label="Credit left" value={money(c.credit_available)} color={c.credit_available < 0 ? COLORS.danger : COLORS.ok} />}
          </View>
          <Text style={[s.sub, { marginTop: 8 }]}>{`Net sales ${money(c.total_sales)} (without GST) · ${c.invoice_count} invoice${c.invoice_count === 1 ? '' : 's'}`}</Text>
        </Block>

        <InfoCard title="CUSTOMER DETAILS" rows={[
          { icon: '👤', label: 'Contact person', value: c.contact_person },
          { icon: '📞', label: 'Mobile', value: c.mobile },
          { icon: '✉️', label: 'Email', value: c.email },
          { icon: '🧾', label: 'GSTIN', value: c.gstin },
          { label: 'PAN', value: c.pan_number },
          { icon: '📍', label: 'Address', value: [c.address, c.city, c.state, c.pin_code].filter(Boolean).join(', ') },
          { icon: '⏳', label: 'Credit days', value: c.credit_days ? `${c.credit_days} days` : 'Cash / immediate' },
          { icon: '🗒️', label: 'Remarks', value: c.remarks },
        ]} />

        <Block title={`INVOICES (${c.invoices.length})`}>
          {!c.invoices.length && <Text style={s.sub}>No invoice yet.</Text>}
          {c.invoices.map((i) => {
            const st = salesStatusOf('posted', i.status);
            return (
              <Pressable key={i.id} style={({ hovered }) => [s.row, hovered && { backgroundColor: COLORS.bg }]} onPress={() => navigation.navigate('InvoiceDetail', { id: i.id })}>
                <MCI name="receipt" size={20} color={i.status === 'POSTED' ? COLORS.green : COLORS.grey} />
                <View style={{ flex: 1, marginLeft: 10, minWidth: 0 }}>
                  <Text style={s.item}>{i.invoice_no} · {i.invoice_date}</Text>
                  <Text style={s.sub}>{[`Order ${i.order_no}`, i.due_date && `due ${i.due_date}`, i.status === 'POSTED' && i.outstanding > 0 && `outstanding ${money(i.outstanding)}`].filter(Boolean).join(' · ')}</Text>
                </View>
                <Text style={[s.item, { marginRight: 10 }]}>{money(i.total_amount)}</Text>
                {i.status === 'POSTED'
                  ? <Badge tone={i.outstanding <= 0.004 ? 'ok' : i.received > 0 ? 'warn' : 'danger'} text={i.outstanding <= 0.004 ? 'Paid' : i.received > 0 ? 'Partly paid' : 'Unpaid'} />
                  : <Badge tone={st.tone} text={st.label} />}
              </Pressable>
            );
          })}
        </Block>

        <Block title={`RECEIPTS (${c.receipts.length})`}>
          {!c.receipts.length && <Text style={s.sub}>No money received yet.</Text>}
          {c.receipts.map((r) => {
            const st = salesStatusOf('posted', r.status);
            return (
              <View key={r.id} style={s.row}>
                <MCI name="cash-check" size={20} color={r.status === 'POSTED' ? COLORS.ok : COLORS.grey} />
                <View style={{ flex: 1, marginLeft: 10, minWidth: 0 }}>
                  <Text style={s.item}>{r.receipt_no} · {r.receipt_date}</Text>
                  <Text style={s.sub}>{[r.invoice_no ? `Invoice ${r.invoice_no}` : 'Opening balance', modeLabel(r.payment_mode), r.reference_no].filter(Boolean).join(' · ')}</Text>
                </View>
                <Text style={[s.item, { marginRight: 10 }]}>{money(r.amount)}</Text>
                <Badge tone={st.tone} text={st.label} />
              </View>
            );
          })}
        </Block>

        {(c.returns || []).length > 0 && (
          <Block title={`RETURNS (${c.returns.length})`}>
            {c.returns.map((x) => {
              const rs = x.status === 'CANCELLED' ? salesStatusOf('posted', 'CANCELLED') : salesStatusOf('settlement', x.settlement_status);
              return (
                <Pressable key={x.id} style={({ hovered }) => [s.row, hovered && { backgroundColor: COLORS.bg }]} onPress={() => navigation.navigate('ReturnDetail', { id: x.id })}>
                  <MCI name="keyboard-return" size={20} color={x.status === 'POSTED' ? COLORS.info : COLORS.grey} />
                  <View style={{ flex: 1, marginLeft: 10, minWidth: 0 }}>
                    <Text style={s.item}>{x.credit_note_no} · {x.cn_date}</Text>
                    <Text style={s.sub}>{[`Invoice ${x.invoice_no}`, salesStatusOf('resolution', x.resolution).label, `${x.packets} pkt`].join(' · ')}</Text>
                  </View>
                  <Text style={[s.item, { marginRight: 10 }]}>{money(x.total_amount)}</Text>
                  <Badge tone={rs.tone} text={rs.label} />
                </Pressable>
              );
            })}
          </Block>
        )}

        <Block title={`ORDERS (${c.orders.length})`}>
          {!c.orders.length && <Text style={s.sub}>No order yet.</Text>}
          {c.orders.map((o) => {
            const st = salesStatusOf('order', o.status);
            return (
              <Pressable key={o.id} style={({ hovered }) => [s.row, hovered && { backgroundColor: COLORS.bg }]} onPress={() => navigation.navigate('SalesOrderDetail', { id: o.id })}>
                <MCI name="clipboard-list-outline" size={20} color={TONE_COLOR[st.tone]} />
                <View style={{ flex: 1, marginLeft: 10, minWidth: 0 }}>
                  <Text style={s.item}>{o.order_no} · {o.order_date}</Text>
                </View>
                <Text style={[s.item, { marginRight: 10 }]}>{money(o.total_amount)}</Text>
                <Badge tone={st.tone} text={st.label} />
              </Pressable>
            );
          })}
        </Block>
      </ScrollView>

      <CustomerFormModal visible={modal === 'edit'} id={id} onDismiss={close} onSaved={() => done('Customer saved')} />
      <ReceiptFormModal visible={modal === 'receipt'} customerId={id} onDismiss={close}
        onSaved={(r) => done(`${r.receipt_no} saved · still to collect ${money(r.customer_outstanding)}`)} />
    </View>
  );
}

const s = StyleSheet.create({
  item: { fontSize: 13.5, fontWeight: '800', color: COLORS.text },
  sub: { fontSize: 12, color: COLORS.grey, fontWeight: '600', marginTop: 1 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 4, borderBottomWidth: 1, borderBottomColor: COLORS.line },
});
