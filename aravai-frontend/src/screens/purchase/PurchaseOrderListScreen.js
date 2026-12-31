import React, { useCallback, useRef, useState } from 'react';
import { View, Platform, Linking } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import api, { errMsg, getToken } from '../../api';
import { API_URL } from '../../config';
import { SmallBtn } from '../../components/purchase/FormParts';
import { printPurchaseOrder } from '../../printDoc';
import { loadCompany } from '../../purchase';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import usePagedList from '../../hooks/usePagedList';
import useDebounce from '../../hooks/useDebounce';
import useLayout from '../../hooks/useLayout';
import PageToolbar from '../../components/PageToolbar';
import PdfButton from '../../components/PdfButton';
import Badge from '../../components/Badge';
import DataTable, { CellMain, CellSub } from '../../components/ui/DataTable';
import StatusFilter from '../../components/purchase/StatusFilter';
import PurchaseOrderFormModal from '../../components/purchase/PurchaseOrderFormModal';
import { statusOf } from '../../purchase';
import { COLORS, colorFor, money } from '../../theme';
import PoSendModal, { useSentPos } from '../../components/purchase/PoSendModal';

const GROUPS = [
  { value: '', label: 'All' }, { value: 'PENDING_APPROVAL', label: 'Pending approval' },
  { value: 'APPROVED,ISSUED,PARTIALLY_RECEIVED', label: 'Awaiting delivery' }, { value: 'COMPLETED', label: 'Completed' },
  { value: 'CLOSED', label: 'Closed' }, { value: 'REJECTED,CANCELLED', label: 'Rejected / cancelled' },
];
const initial = (t = '') => t.trim().charAt(0).toUpperCase();
const isLive = (it) => !['PENDING_APPROVAL', 'REJECTED', 'CANCELLED'].includes(it.status);

export default function PurchaseOrderListScreen({ navigation }) {
  const { can } = useAuth();
  const { toast } = useUi();
  const { contentWidth } = useLayout();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [sendPo, setSendPo] = useState(null);
  
  
  const [sentIds, reloadSent] = useSentPos();
  const canSend = (it) => ['APPROVED', 'ISSUED', 'PARTIALLY_RECEIVED', 'COMPLETED'].includes(it.status)
    && (sentIds.includes(it.id) || can('purchase_order', 'edit'));
  const openSend = async (it) => {
    try { setSendPo((await api.get(`/purchase/orders/${it.id}`)).data.data); } catch (x) { toast(errMsg(x)); }
  };
  const sendBtn = (it) => (canSend(it) ? (
    <SmallBtn key="send" inRow color={COLORS.info} onPress={() => openSend(it)}
      icon={sentIds.includes(it.id) ? 'eye-outline' : 'send'}
      label={sentIds.includes(it.id) ? 'View' : 'Send'} />
  ) : null);
    const dSearch = useDebounce(search, 400);
  const list = usePagedList('/purchase/orders', { search: dSearch || undefined, status: status || undefined });

  const first = useRef(true);
  useFocusEffect(useCallback(() => {
    if (first.current) { first.current = false; return; }
    list.silentReload();
  }, [list.silentReload]));

  const statusBadge = (it) => { const st = statusOf('po', it.status); return <Badge tone={st.tone} text={st.label} />; };
  const payBadge = (it) => { if (!isLive(it)) return null; const p = statusOf('payment', it.payment_status); return <Badge tone={p.tone} text={p.label} />; };
  const srcBadge = (it) => <Badge tone="grey" dot={false} text={it.source === 'QUOTATION' ? 'Quotation' : 'Direct'} />;
  const dates = (it) => `${it.po_date}${it.delivery_date ? ` · delivery ${it.delivery_date}` : ''}`;
  const owed = (it) => (isLive(it) ? money(it.outstanding) : '');

const print = (it) => Linking.openURL(`${API_URL}/purchase-docs/po-pdf/${it.id}?copy=both&token=${encodeURIComponent(getToken() || '')}`);
const printBtn = (it) => (Platform.OS === 'web'
  ? <SmallBtn key="print" inRow icon="printer-outline" label="Print" color={COLORS.textSoft} onPress={() => print(it)} />
  : null);

  const columns = [
    { key: 'po_number', title: 'PO', flex: 1.9, render: (it) => <CellMain letter={initial(it.vendor_name)} color={colorFor(it.vendor_name)} title={it.po_number} sub={it.vendor_name} /> },
    { key: 'po_date', title: 'Date', flex: 1.1, render: (it) => <CellSub text={it.po_date} sub={it.delivery_date ? `Delivery ${it.delivery_date}` : ''} /> },
    { key: 'indent_no', title: 'Indent', flex: 1, optional: true, render: (it) => <CellSub text={it.indent_no} sub={it.source === 'QUOTATION' ? 'From quotation' : 'Direct'} /> },
    { key: 'total_amount', title: 'Amount', flex: 1, align: 'right', mono: true, strong: true, sort: (it) => Number(it.total_amount), render: (it) => money(it.total_amount) },
    { key: 'outstanding', title: 'Outstanding', flex: 1, align: 'right', mono: true, sort: (it) => Number(it.outstanding || 0), render: owed,
      color: (it) => (it.outstanding > 0 ? COLORS.danger : COLORS.ok) },
    { key: 'status', title: 'Status', flex: 1.5, render: (it) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{statusBadge(it)}{payBadge(it)}{sendBtn(it)}</View>},
    ...(Platform.OS === 'web' ? [{ key: 'act', title: '', width: 150, sort: false, render: printBtn }] : []),
  ];

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <PageToolbar actions={<PdfButton type="purchase" />} icon="cart-outline" title="Purchase Orders" desc="From a selected quotation or directly from an indent"
        search={search} onSearch={setSearch} placeholder="Search PO no / vendor / indent"
        addLabel="New PO" onAdd={can('purchase_order', 'create') ? () => setShowForm(true) : null}>
        <StatusFilter groups={GROUPS} summary={list.summary} value={status} onChange={setStatus} />
      </PageToolbar>

      <DataTable columns={columns.filter((c) => !(c.optional && contentWidth < 1000))} data={list.items} noun="purchase order" total={list.total}
        loading={list.loading} error={list.error} onRetry={list.reload}
        refreshing={list.refreshing} onRefresh={list.refresh} onEndReached={list.loadMore} loadingMore={list.loadingMore} hasMore={list.hasMore}
        onRowPress={(it) => navigation.navigate('PurchaseOrderDetail', { id: it.id })} dimRow={(it) => ['CANCELLED', 'REJECTED'].includes(it.status)}
        emptyIcon="cart-outline" emptyTitle="No purchase orders" emptyMessage="Create a PO from an approved indent."
        card={(it) => ({
          letter: initial(it.vendor_name), color: colorFor(it.vendor_name), title: it.po_number, subtitle: it.vendor_name,
          right: money(it.total_amount), rightSub: isLive(it) ? `Due ${money(it.outstanding)}` : undefined,
          meta: [{ icon: 'calendar-blank-outline', text: dates(it) }, { icon: 'clipboard-text-outline', text: `Indent ${it.indent_no}` }],
          badges: [statusBadge(it), payBadge(it), srcBadge(it), sendBtn(it), printBtn(it)],
        })} />

<PoSendModal visible={!!sendPo} po={sendPo} sent={sentIds.includes(sendPo?.id)} onDismiss={() => setSendPo(null)} onSaved={() => { setSendPo(null); reloadSent(); toast('Proof saved'); }} />
      <PurchaseOrderFormModal visible={showForm} onDismiss={() => setShowForm(false)}
        onSaved={(po) => { setShowForm(false); list.reload(); toast(`PO ${po.po_number} created, waiting for approval`); navigation.navigate('PurchaseOrderDetail', { id: po.id }); }} />
    </View>
  );
}
