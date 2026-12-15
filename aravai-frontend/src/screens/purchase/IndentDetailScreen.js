import React, { useCallback, useState } from 'react';
import { View, ScrollView, Pressable, Platform, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import LoadingView from '../../components/LoadingView';
import EmptyView from '../../components/EmptyView';
import Badge from '../../components/Badge';
import ConfirmDialog from '../../components/ConfirmDialog';
import { DetailHeader, InfoCard, ActionBtn, Pill } from '../../components/DetailLayout';
import Block from '../../components/purchase/Block';
import LinesTable from '../../components/purchase/LinesTable';
import ReasonDialog from '../../components/purchase/ReasonDialog';
import AwardComparison from '../../components/purchase/AwardComparison';
import { SmallBtn } from '../../components/purchase/FormParts';
import IndentFormModal from '../../components/purchase/IndentFormModal';
import QuotationFormModal from '../../components/purchase/QuotationFormModal';
import QuotationViewModal from '../../components/purchase/QuotationViewModal';
import PurchaseOrderFormModal from '../../components/purchase/PurchaseOrderFormModal';
import { INDENT_TYPES, typeLabel, statusOf, qtyText, emailToast, loadCompany, LONG, downloadXlsx, indentSheet } from '../../purchase';
import { printPurchaseOrders, printIndent } from '../../printDoc';

import { COLORS, money } from '../../theme';

const OPEN = ['APPROVED', 'QUOTATION_RECEIVED', 'PARTIALLY_ORDERED'];
const RE_EDITABLE = ['APPROVED', 'QUOTATION_RECEIVED'];
const TONE_COLOR = { ok: COLORS.ok, warn: COLORS.warn, danger: COLORS.danger, green: COLORS.green, primary: COLORS.primary, grey: COLORS.grey, info: COLORS.info, accent: COLORS.accentDeep };
const pillOf = (st) => ({ color: TONE_COLOR[st.tone], bg: `${TONE_COLOR[st.tone]}1A` });

export default function IndentDetailScreen({ route, navigation }) {
  const { id } = route.params;
  const { can, user } = useAuth();
  const { toast } = useUi();
  const [d, setD] = useState(null);
  const [cmp, setCmp] = useState(null);
  const [error, setError] = useState('');
  const [modal, setModal] = useState(null); // { kind: 'edit' | 'quote' | 'po' | 'reason' | 'view' | 'award', ... }
  const [busy, setBusy] = useState(false);
  const [viewKey, setViewKey] = useState(0);

  const load = useCallback(async () => {
    try {
      const r = (await api.get(`/purchase/indents/${id}`)).data.data;
      setD(r); setError('');
      setCmp(r.quotation_count > 0 ? (await api.get(`/purchase/indents/${id}/comparison`)).data.data : null);
    } catch (e) { setError(errMsg(e)); }
  }, [id]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const close = () => setModal(null);
  const done = (msg) => { close(); load(); if (msg) toast(msg); };
  const ask = (cfg) => setModal({ kind: 'reason', ...cfg });

  if (error && !d) return <EmptyView error={error} onRetry={load} />;
  if (!d) return <LoadingView />;

  const st = statusOf('indent', d.status);
  const t = INDENT_TYPES.find((x) => x.value === d.indent_type);
  const open = OPEN.includes(d.status);
  const ended = ['CLOSED', 'CANCELLED', 'REJECTED'].includes(d.status); // nothing more will be ordered
  const mine = !!user && (user.role_name === 'Super Admin' || user.id === d.requested_by); // only the requester (or Super Admin) edits
  const reEditAllowed = d.re_edit_status === 2 && RE_EDITABLE.includes(d.status);
  const canAskReEdit = RE_EDITABLE.includes(d.status) && d.po_count === 0 && d.re_edit_status === 0 && mine && can('indent', 'edit');

  const decideIndent = (approve) => ask({
    title: approve ? 'Approve indent?' : 'Reject indent?', message: `${d.indent_no} · ${d.department}`, required: !approve, confirmText: approve ? 'Approve' : 'Reject',
    label: approve ? 'Remarks' : 'Reason', color: approve ? COLORS.ok : COLORS.danger, icon: approve ? 'check-decagram' : 'close-octagon',
    run: (text) => api.patch(`/purchase/indents/${id}/decision`, { approve, remarks: text }), msg: approve ? 'Indent approved' : 'Indent rejected',
  });
  const reEditDecide = (allow) => ask({
    title: allow ? 'Allow re-edit?' : 'Deny re-edit?', message: `${d.re_edit_requested_by_name || 'The requester'} asked: ${d.re_edit_remark || ''}${allow ? '\nWhen the indent is saved it goes back for approval and its open quotations are cancelled.' : ''}`,
    required: !allow, label: allow ? 'Remarks' : 'Reason', confirmText: allow ? 'Allow re-edit' : 'Deny', color: allow ? COLORS.ok : COLORS.danger, icon: allow ? 'lock-open-variant-outline' : 'close-octagon',
    run: (text) => api.patch(`/purchase/indents/${id}/reedit-decision`, { allow, remarks: text }), msg: allow ? 'Re-edit allowed' : 'Re-edit denied',
  });

  // actions on one quotation (vendor cards / quotation popup)
  const onQuote = async (kind, q) => {
    if (kind === 'view') { setModal({ kind: 'view', quotationId: q.id }); return; }
    if (kind === 'edit') { setModal({ kind: 'quote', quotationId: q.id }); return; }
    if (kind === 'po') { setModal({ kind: 'po', quotationId: q.id }); return; }
    if (kind === 'indent') { close(); return; }
    if (kind === 'email') {
      try {
        const r = (await api.post(`/purchase/quotations/${q.id}/email`, { force: true }, LONG)).data.data;
        toast(r.email.sent ? `E-mail sent to ${q.vendor_name}` : r.email.message);
        setViewKey((k) => k + 1); load();
      } catch (x) { toast(errMsg(x)); }
      return;
    }
    if (kind === 'cancel') {
      ask({ title: 'Cancel quotation?', message: `${q.quotation_no} · ${q.vendor_name}`, required: true, label: 'Reason', confirmText: 'Cancel quotation', color: COLORS.danger, icon: 'cancel',
        run: (text) => api.patch(`/purchase/quotations/${q.id}/cancel`, { reason: text }), msg: 'Quotation cancelled' });
      return;
    }
    const approve = kind === 'select';
    ask({
      title: approve ? 'Select this vendor?' : 'Reject quotation?', message: `${q.quotation_no} · ${q.vendor_name} · ${money(q.total_amount)}`,
      required: !approve, confirmText: approve ? 'Approve & select' : 'Reject', label: approve ? 'Remarks' : 'Reason', color: approve ? COLORS.ok : COLORS.danger,
      icon: approve ? 'trophy' : 'close-octagon', run: (text) => api.patch(`/purchase/quotations/${q.id}/decision`, { approve, remarks: text }, LONG),
      msg: (r) => (approve ? emailToast(r?.data?.data?.email, `${q.vendor_name} selected`) : 'Quotation rejected'),
    });
  };

  const saveAward = async () => {
    setBusy(true);
    try {
      const r = (await api.post(`/purchase/indents/${id}/award`, { awards: modal.awards }, LONG)).data.data;
      const sent = (r.emails || []).filter((e) => e.sent).length;
      const notSent = (r.emails || []).length - sent;
      done(`Award saved: ${r.approved} vendor${r.approved === 1 ? '' : 's'} approved${r.rejected ? `, ${r.rejected} rejected` : ''}.${(r.emails || []).length ? ` E-mail: ${sent} sent${notSent ? `, ${notSent} not sent (${r.emails.find((e) => !e.sent).message.replace(/^Not sent: /, '')})` : ''}` : ''}`);
    } catch (x) { toast(errMsg(x)); }
    setBusy(false);
  };

  const printAll = async () => {
    try {
      const live = d.orders.filter((o) => !['CANCELLED', 'REJECTED'].includes(o.status));
      const list = await Promise.all((live.length ? live : d.orders).map((o) => api.get(`/purchase/orders/${o.id}`).then((r) => r.data.data)));
      if (!printPurchaseOrders(list, await loadCompany(), `POs-${d.indent_no}`)) toast('Printing works in the web app');
    } catch (x) { toast(errMsg(x)); }
  };


  const exportExcel = () => {
  try { downloadXlsx(`${d.indent_no}.xlsx`, 'Indent', indentSheet(d), [5, 36, 24, 8, 14, 14, 24]); }
  catch (x) { toast(`Excel failed: ${x.message}`); }
};
const exportPdf = async () => {
  try { if (!printIndent(d, await loadCompany())) toast('Printing works in the web app'); }
  catch (x) { toast(`PDF failed: ${x.message}`); }
};
  const actions = (
    <>
      {['PENDING', 'REJECTED'].includes(d.status) && can('indent', 'edit') && mine && <ActionBtn outline icon="pencil" label={d.status === 'REJECTED' ? 'Edit & resubmit' : 'Edit'} onPress={() => setModal({ kind: 'edit' })} />}
      {reEditAllowed && can('indent', 'edit') && mine && <ActionBtn icon="pencil" color={COLORS.info} label="Edit (re-edit allowed)" onPress={() => setModal({ kind: 'edit' })} />}
      {canAskReEdit && (
        <ActionBtn outline icon="lock-open-variant-outline" color={COLORS.accentDeep} label="Request re-edit" onPress={() => ask({
          title: 'Request re-edit?', message: 'An approver must allow it. When you then save the indent, it goes back for approval and its open quotations are cancelled.',
          required: true, label: 'What has to change', confirmText: 'Send request', color: COLORS.accentDeep, icon: 'lock-open-variant-outline',
          run: (text) => api.patch(`/purchase/indents/${id}/reedit-request`, { remarks: text }), msg: 'Re-edit requested',
        })} />
      )}
      {d.re_edit_status === 1 && can('indent', 'approve') && <ActionBtn outline icon="close-octagon" color={COLORS.danger} label="Deny re-edit" onPress={() => reEditDecide(false)} />}
      {d.re_edit_status === 1 && can('indent', 'approve') && <ActionBtn icon="lock-open-check-outline" color={COLORS.ok} label="Allow re-edit" onPress={() => reEditDecide(true)} />}
      {d.status === 'PENDING' && can('indent', 'approve') && <ActionBtn icon="close-octagon" color={COLORS.danger} outline label="Reject" onPress={() => decideIndent(false)} />}
      {d.status === 'PENDING' && can('indent', 'approve') && <ActionBtn icon="check-decagram" color={COLORS.ok} label="Approve" onPress={() => decideIndent(true)} />}

       <ActionBtn outline icon="file-excel-outline" label="Excel" onPress={exportExcel} />
<ActionBtn outline icon="file-pdf-box" label="PDF" onPress={exportPdf} />
      {open && !d.re_edit_status && can('quotation', 'create') && <ActionBtn outline icon="file-document-multiple-outline" label="Add Quotation" onPress={() => setModal({ kind: 'quote' })} />}
      {open && !d.re_edit_status && can('purchase_order', 'create') && <ActionBtn icon="cart-outline" color={COLORS.green} label="Create PO" onPress={() => setModal({ kind: 'po' })} />}
      {[...OPEN, 'PO_CREATED'].includes(d.status) && can('indent', 'edit') && (
        <ActionBtn outline icon="lock-check" color={COLORS.grey} label="Close" onPress={() => ask({ title: 'Close indent?', message: 'No more POs can be made for this indent. Existing POs are not changed.', required: true, label: 'Reason', confirmText: 'Close indent', color: COLORS.grey, icon: 'lock-check', run: (text) => api.patch(`/purchase/indents/${id}/close`, { reason: text }), msg: 'Indent closed' })} />
      )}
      {!['CANCELLED', 'CLOSED'].includes(d.status) && d.po_count === 0 && can('indent', 'edit') && (
        <ActionBtn outline icon="cancel" color={COLORS.danger} label="Cancel" onPress={() => ask({ title: 'Cancel indent?', message: `${d.indent_no} and its open quotations will be cancelled.`, required: true, label: 'Reason', confirmText: 'Cancel indent', color: COLORS.danger, icon: 'cancel', run: (text) => api.patch(`/purchase/indents/${id}/cancel`, { reason: text }), msg: 'Indent cancelled' })} />
      )}
    </>
  );

  const itemCols = [
    { key: 'item', label: 'Item', flex: 3, width: 200, render: (l) => (
      <View>
        <Text style={s.item}>{l.material_description}</Text>
        {!!(l.specification || l.machine_name || l.machine_model || l.machine_code) && (
          <Text style={s.itemSub}>{[l.specification, l.machine_code && `Machine ${l.machine_code}`, l.machine_name, l.machine_model, l.machine_ref].filter(Boolean).join(' · ')}</Text>
        )}
      </View>
    ) },
    { key: 'required_qty', label: 'Required', flex: 1.2, width: 100, align: 'right', bold: true, render: (l) => qtyText(l.required_qty, l.material_units) },
    { key: 'ordered_qty', label: 'Ordered', flex: 1.1, width: 90, align: 'right', render: (l) => qtyText(l.ordered_qty) },
    { key: 'received_qty', label: 'Received', flex: 1.1, width: 90, align: 'right', render: (l) => qtyText(l.received_qty), color: (l) => (l.received_qty > 0 ? COLORS.ok : COLORS.text) },
    { key: 'pending_qty', label: 'To order', flex: 1.1, width: 90, align: 'right', bold: true,
      render: (l) => (ended ? '-' : qtyText(l.pending_qty)), color: (l) => (ended ? COLORS.grey : l.pending_qty > 0 ? COLORS.warn : COLORS.ok) },
    { key: 'stock', label: 'Stock at indent', flex: 1.1, width: 100, align: 'right', render: (l) => (l.material_id ? qtyText(l.stock_at_indent) : '-') },
    { key: 'required_delivery_date', label: 'Required by', flex: 1.1, width: 100 },
    { key: 'preferred_vendor_name', label: 'Preferred vendor', flex: 1.4, width: 130 },
  ];

  const reEditPill = d.re_edit_status === 1 ? { label: 'Re-edit requested', tone: 'accent' } : reEditAllowed ? { label: 'Re-edit allowed', tone: 'info' } : null;
  const canAward = !!cmp && cmp.indent.can_award && can('quotation', 'approve') && cmp.quotations.some((q) => q.awardable);

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
        <DetailHeader color={COLORS.primary} tile={<MCI name={t?.icon || 'clipboard-text-outline'} size={30} color={COLORS.primary} />}
          title={d.indent_no} subtitle={`${typeLabel(d.indent_type)} · ${d.department} · ${d.indent_date}`}
          pills={<><Pill text={st.label} {...pillOf(st)} />{!!reEditPill && <Pill text={reEditPill.label} {...pillOf(reEditPill)} />}</>} actions={actions} />

        {d.re_edit_status > 0 && (
          <Block title={d.re_edit_status === 1 ? 'RE-EDIT REQUESTED' : 'RE-EDIT ALLOWED'}>
            <Text style={s.note}>{d.re_edit_remark || '-'}</Text>
            <Text style={s.itemSub}>
              {[d.re_edit_requested_by_name && `Asked by ${d.re_edit_requested_by_name} · ${String(d.re_edit_requested_at || '').slice(0, 16)}`,
                d.re_edit_status === 2 && d.re_edit_decided_by_name && `Allowed by ${d.re_edit_decided_by_name} · ${String(d.re_edit_decided_at || '').slice(0, 16)}`].filter(Boolean).join('   ')}
            </Text>
            {d.re_edit_status === 2 && <Text style={[s.itemSub, { color: COLORS.info, marginTop: 6 }]}>The requester can edit the indent now. Saving sends it for approval again and cancels its open quotations.</Text>}
          </Block>
        )}

        <InfoCard title="DETAILS" rows={[
          { label: 'Requested by', value: d.requester_name },
          { label: 'Raised by', value: d.requested_by_name },
          { label: 'Purpose', value: d.purpose },
          { label: d.status === 'REJECTED' ? 'Rejected by' : 'Approved by', value: d.approved_by_name ? `${d.approved_by_name} · ${String(d.approved_at || '').slice(0, 16)}` : null },
          { label: 'Approval remarks', value: d.approval_remarks },
          { label: 'Remarks', value: d.remarks },
          ...(d.re_edit_status === 0 && /^Denied/.test(d.re_edit_remark || '') ? [{ label: 'Last re-edit request', value: d.re_edit_remark }] : []),
        ]} />

        <Block title={`ITEMS (${d.lines.length})`}>
          <LinesTable columns={itemCols} rows={d.lines} />
        </Block>

        {!!cmp && (
          <Block title={`QUOTATIONS & AWARD (${cmp.quotations.length})`}>
            <AwardComparison cmp={cmp} canAward={canAward} can={can} open={open} onAction={onQuote}
              onAward={(awards, sum) => setModal({ kind: 'award', awards, sum })} />
          </Block>
        )}

        <Block title={`PURCHASE ORDERS (${d.orders.length})`}
          right={d.orders.length > 0 && Platform.OS === 'web' ? <SmallBtn icon="printer-outline" label="Print all POs" color={COLORS.textSoft} onPress={printAll} /> : null}>
            
          {!d.orders.length && <Text style={s.hint}>{open ? 'No PO yet. Create one from a selected quotation or directly from this indent.' : 'No purchase order.'}</Text>}
          {d.orders.map((o) => {
            const ps = statusOf('po', o.status);
            return (
              <Pressable key={o.id} onPress={() => navigation.navigate('PurchaseOrderDetail', { id: o.id })} style={({ hovered }) => [s.poRow, hovered && { backgroundColor: COLORS.bg }]}>
                <MCI name="cart-outline" size={20} color={COLORS.green} />
                <View style={{ flex: 1, marginLeft: 10, minWidth: 0 }}>
                  <Text style={s.item}>{o.po_number} · {o.vendor_name}</Text>
                  <Text style={s.itemSub}>{o.po_date} · {o.source === 'QUOTATION' ? 'From quotation' : 'Direct PO'}</Text>
                </View>
                <Text style={[s.rate, { marginRight: 10 }]}>{money(o.total_amount)}</Text>
                <Badge tone={ps.tone} text={ps.label} />
                <MCI name="chevron-right" size={20} color={COLORS.grey} style={{ marginLeft: 6 }} />
              </Pressable>
            );
          })}
        </Block>
      </ScrollView>

      <IndentFormModal visible={modal?.kind === 'edit'} id={id} onDismiss={close}
        onSaved={(r) => done(r.quotations_cancelled ? `Indent saved and sent for approval. ${r.quotations_cancelled} quotation${r.quotations_cancelled > 1 ? 's' : ''} cancelled` : 'Indent saved and sent for approval')} />
      <QuotationFormModal visible={modal?.kind === 'quote'} indentId={id} id={modal?.quotationId} onDismiss={close}
        onSaved={(q) => done(q.resent ? `${q.quotation_no} rev ${q.revision} sent for approval again` : 'Quotation saved')} />
      <QuotationViewModal visible={modal?.kind === 'view'} id={modal?.quotationId} reloadKey={viewKey} onDismiss={close} onAction={onQuote} />
      <PurchaseOrderFormModal visible={modal?.kind === 'po'} indentId={id} quotationId={modal?.quotationId} onDismiss={close}
        onSaved={(po) => { done(`PO ${po.po_number} created, waiting for approval`); navigation.navigate('PurchaseOrderDetail', { id: po.id }); }} />
      <ReasonDialog visible={modal?.kind === 'reason'} title={modal?.title} message={modal?.message} label={modal?.label} required={modal?.required}
        confirmText={modal?.confirmText} color={modal?.color} icon={modal?.icon} onDismiss={close}
        onConfirm={async (text) => { const r = await modal.run(text); done(typeof modal.msg === 'function' ? modal.msg(r) : modal.msg); }} />
      <ConfirmDialog visible={modal?.kind === 'award'} title="Approve this selection?" busy={busy} confirmText="Approve selection" onCancel={close} onConfirm={saveAward}
        message={modal?.kind === 'award'
          ? `${modal.awards.length} item${modal.awards.length > 1 ? 's' : ''} to ${modal.sum.vendors.join(', ')} · total ${money(modal.sum.total)}.${modal.sum.losers.length ? ` Not selected (will be rejected): ${modal.sum.losers.join(', ')}.` : ''} Each awarded vendor gets an e-mail.`
          : ''} />
    </View>
  );
}

const s = StyleSheet.create({
  item: { fontSize: 13.5, fontWeight: '700', color: COLORS.text },
  itemSub: { fontSize: 12, color: COLORS.grey, fontWeight: '500', marginTop: 1 },
  note: { fontSize: 14, color: COLORS.text, fontWeight: '600', marginBottom: 4 },
  rate: { fontSize: 14, fontWeight: '700', color: COLORS.text, fontVariant: ['tabular-nums'] },
  hint: { fontSize: 12.5, color: COLORS.grey, fontWeight: '500' },
  poRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 8, borderRadius: 12, borderBottomWidth: 1, borderBottomColor: COLORS.line },
});
