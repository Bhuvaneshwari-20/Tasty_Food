import React, { useCallback, useRef, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import usePagedList from '../../hooks/usePagedList';
import useDebounce from '../../hooks/useDebounce';
import useLayout from '../../hooks/useLayout';
import PageToolbar from '../../components/PageToolbar';
import Badge from '../../components/Badge';
import DataTable, { CellMain, CellSub } from '../../components/ui/DataTable';
import StatusFilter from '../../components/purchase/StatusFilter';
import QuotationFormModal from '../../components/purchase/QuotationFormModal';
import QuotationViewModal from '../../components/purchase/QuotationViewModal';
import QuotationGroupModal from '../../components/purchase/QuotationGroupModal';
import PurchaseOrderFormModal from '../../components/purchase/PurchaseOrderFormModal';
import ReasonDialog from '../../components/purchase/ReasonDialog';
import { statusOf, emailToast, LONG } from '../../purchase';
import { COLORS, colorFor, money } from '../../theme';

// One row per quotation (all vendors that quoted for the indent together). Tap = compare the vendors and approve the best.
const GROUPS = [
  { value: '', label: 'All' }, { value: 'SUBMITTED', label: 'Pending approval' }, { value: 'APPROVED', label: 'Selected' },
  { value: 'REJECTED', label: 'Rejected' }, { value: 'CANCELLED', label: 'Cancelled' },
];

export default function QuotationListScreen({ navigation }) {
  const { can } = useAuth();
  const { toast } = useUi();
  const { contentWidth } = useLayout();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [modal, setModal] = useState(null);
  const dSearch = useDebounce(search, 400);
  const list = usePagedList('/purchase/quotations', { grouped: 'true', search: dSearch || undefined, status: status || undefined });

  const first = useRef(true);
  useFocusEffect(useCallback(() => {
    if (first.current) { first.current = false; return; }
    list.silentReload();
  }, [list.silentReload]));

  const [viewKey, setViewKey] = useState(0);
  const close = () => setModal((m) => m?.back || null);
const openOver = (next) => setModal((m) => ({ ...next, back: m?.kind === 'group' ? m : m?.back }));
  const done = (msg) => { close(); list.reload(); if (msg) toast(msg); };
  // q = one vendor quotation (from the group screen) or { indent_id } for "Create PO" of the whole quotation
  const onAction = async (kind, q) => {
    if (kind === 'indent') { close(); navigation.navigate('IndentDetail', { id: q.indent_id }); return; }
 if (kind === 'view') { openOver({ kind: 'view', id: q.id }); return; }
if (kind === 'edit') { openOver({ kind: 'form', id: q.id }); return; }
    if (kind === 'po') { setModal({ kind: 'po', indentId: q.indent_id, quotationId: q.id || undefined }); return; }
    if (kind === 'email') {
      try {
        const r = (await api.post(`/purchase/quotations/${q.id}/email`, { force: true }, LONG)).data.data;
        toast(r.email.sent ? `E-mail sent to ${q.vendor_name}` : r.email.message);
        setViewKey((k) => k + 1); list.silentReload();
      } catch (x) { toast(errMsg(x)); }
      return;
    }
    const approve = kind === 'select';
    if (kind === 'cancel') {
      setModal({ kind: 'reason', title: 'Cancel quotation?', message: `${q.quotation_no} · ${q.vendor_name}`, required: true, label: 'Reason', confirmText: 'Cancel quotation', color: COLORS.danger, icon: 'cancel',
        run: (t) => api.patch(`/purchase/quotations/${q.id}/cancel`, { reason: t }), msg: 'Quotation cancelled' });
      return;
    }
    setModal({ kind: 'reason', title: approve ? 'Select this vendor?' : 'Reject this vendor?', message: `${q.quotation_no} · ${q.vendor_name} · ${money(q.total_amount)}`,
      required: !approve, label: approve ? 'Remarks' : 'Reason', confirmText: approve ? 'Approve & select' : 'Reject', color: approve ? COLORS.ok : COLORS.danger, icon: approve ? 'trophy' : 'close-octagon',
      run: (t) => api.patch(`/purchase/quotations/${q.id}/decision`, { approve, remarks: t }, LONG),
      msg: (r) => (approve ? emailToast(r?.data?.data?.email, `${q.vendor_name} selected`) : 'Vendor rejected') });
  };

  const statusBadges = (it) => {
    const st = statusOf('quotation', it.status);
    return [<Badge key="s" tone={st.tone} text={st.label} />,
      !!it.selected_vendors && <Badge key="w" tone="green" dot={false} text={`Selected: ${it.selected_vendors}`} />,
      it.po_count > 0 && <Badge key="p" tone="green" dot={false} text="PO made" />].filter(Boolean);
  };
  const vendorsText = (it) => `${it.vendor_count} vendor${it.vendor_count === 1 ? '' : 's'}`;

  const columns = [
    { key: 'group_no', title: 'Quotation', flex: 1.2, render: (it) => <CellMain letter="Q" color={colorFor(it.group_no)} title={it.group_no} sub={it.quotation_date} /> },
    { key: 'indent_no', title: 'Indent', flex: 1.1, optional: true, render: (it) => <CellSub text={it.indent_no} sub={it.department} /> },
    { key: 'vendors', title: 'Vendors', flex: 1.6, render: (it) => <CellSub text={vendorsText(it)} sub={it.vendors || '-'} /> },
    { key: 'lowest_total', title: 'Lowest', flex: 1, align: 'right', mono: true, strong: true, sort: (it) => Number(it.lowest_total || 0), render: (it) => (it.lowest_total != null ? money(it.lowest_total) : '-') },
    { key: 'status', title: 'Status', flex: 1.5, render: (it) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{statusBadges(it)}</View> },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <PageToolbar icon="file-document-multiple-outline" title="Quotations" desc="Vendor rates for approved indents (optional step before the PO)"
        search={search} onSearch={setSearch} placeholder="Search quotation / indent / vendor"
        addLabel="Add Quotation" onAdd={can('quotation', 'create') ? () => setModal({ kind: 'form' }) : null}>
        <StatusFilter groups={GROUPS} summary={list.summary} value={status} onChange={setStatus} />
      </PageToolbar>

      <DataTable columns={columns.filter((c) => !(c.optional && contentWidth < 1000))} data={list.items} noun="quotation" total={list.total}
        loading={list.loading} error={list.error} onRetry={list.reload}
        refreshing={list.refreshing} onRefresh={list.refresh} onEndReached={list.loadMore} loadingMore={list.loadingMore} hasMore={list.hasMore}
        onRowPress={(it) => setModal({ kind: 'group', indentId: it.indent_id, groupNo: it.group_no })} dimRow={(it) => ['CANCELLED', 'REJECTED'].includes(it.status)}
        emptyIcon="file-document-multiple-outline" emptyTitle="No quotations" emptyMessage="Quotations are optional. A PO can also be made directly from an indent."
        card={(it) => ({
          letter: 'Q', color: colorFor(it.group_no), title: it.group_no, subtitle: `${vendorsText(it)} · ${it.quotation_date}`,
          right: it.lowest_total != null ? money(it.lowest_total) : '-',
          meta: [{ icon: 'clipboard-text-outline', text: `Indent ${it.indent_no} · ${it.department}` }, !!it.vendors && { icon: 'account-group-outline', text: it.vendors }],
          badges: statusBadges(it),
        })} />

      <QuotationGroupModal visible={modal?.kind === 'group'} indentId={modal?.indentId} groupNo={modal?.groupNo} onDismiss={close}
        onAction={onAction} onChanged={() => list.silentReload()} reloadKey={viewKey} />
      <QuotationViewModal visible={modal?.kind === 'view'} id={modal?.id} onDismiss={close} onAction={onAction} reloadKey={viewKey} />
      <QuotationFormModal visible={modal?.kind === 'form'} id={modal?.id} onDismiss={close}
        onSaved={(q) => done(q.count > 1 ? `Quotation saved with ${q.count} vendors` : q.resent ? `${q.quotation_no} rev ${q.revision} sent for approval again` : 'Quotation saved')} />
      <PurchaseOrderFormModal visible={modal?.kind === 'po'} indentId={modal?.indentId} quotationId={modal?.quotationId} onDismiss={close}
        onSaved={(po) => { done(`PO ${po.po_number} created`); navigation.navigate('PurchaseOrderDetail', { id: po.id }); }} />
      <ReasonDialog visible={modal?.kind === 'reason'} title={modal?.title} message={modal?.message} label={modal?.label} required={modal?.required}
        confirmText={modal?.confirmText} color={modal?.color} icon={modal?.icon} onDismiss={close}
        onConfirm={async (t) => { const r = await modal.run(t); done(typeof modal.msg === 'function' ? modal.msg(r) : modal.msg); }} />
    </View>
  );
}