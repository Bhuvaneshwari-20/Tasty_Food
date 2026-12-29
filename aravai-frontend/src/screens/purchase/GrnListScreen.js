import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Text, Button } from 'react-native-paper';
import { useFocusEffect } from '@react-navigation/native';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import usePagedList from '../../hooks/usePagedList';
import useDebounce from '../../hooks/useDebounce';
import useLayout from '../../hooks/useLayout';
import PageToolbar from '../../components/PageToolbar';
import Badge from '../../components/Badge';
import ModalShell from '../../components/ModalShell';
import { ViewLines } from '../../components/ViewParts';
import { ErrorBox } from '../../components/FormBits';
import DataTable, { CellMain, CellSub } from '../../components/ui/DataTable';
import StatusFilter from '../../components/purchase/StatusFilter';
import LinesTable from '../../components/purchase/LinesTable';
import { TotalsBox, Segmented, SmallBtn } from '../../components/purchase/FormParts';
import GrnFormModal from '../../components/purchase/GrnFormModal';
import ReasonDialog from '../../components/purchase/ReasonDialog';
import GrnQcDialog, { RAW_QC } from '../../components/lab/GrnQcDialog';
import { statusOf, qtyText, typeLabel, QC, loadCompany, downloadXlsx, grnSheet } from '../../purchase';
import { printGrn } from '../../printDoc';
import { COLORS, VIEW, colorFor, money } from '../../theme';
import DocList from '../../components/DocList';

const GROUPS = [{ value: '', label: 'All' }, { value: 'POSTED', label: 'Posted' }, { value: 'CANCELLED', label: 'Cancelled' }];
const initial = (t = '') => t.trim().charAt(0).toUpperCase();

function GrnViewModal({ visible, id, onDismiss, onCancel, onOpenPo, onQc }) {
  const { can, user } = useAuth();
  const { toast } = useUi();
  const [g, setG] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!visible || !id) return;
    setG(null); setErr('');
    api.get(`/purchase/grns/${id}`).then((r) => setG(r.data.data)).catch((x) => setErr(errMsg(x)));
  }, [visible, id]);
  const st = g ? statusOf('posted', g.status) : null;
  return (
    <ModalShell visible={visible} onDismiss={onDismiss} icon="truck-check-outline" color={VIEW.main} maxWidth={VIEW.xl}
      title={g ? `${g.grn_no} · ${g.vendor_name}` : 'GRN'} subtitle={g ? `PO ${g.po_number} · ${typeLabel(g.indent_type)}` : ''}
      footer={g ? (
        <View style={{ flexDirection: 'row' }}>

          <Button mode="outlined" onPress={() => downloadXlsx(`${g.grn_no}.xlsx`, 'GRN', grnSheet(g), [5, 36, 8, 12, 12, 12, 12, 14, 16])} textColor={COLORS.textSoft} style={{ borderRadius: 10, borderColor: COLORS.border, marginRight: 8 }}>Excel</Button>
<Button mode="outlined" onPress={async () => { if (!printGrn(g, await loadCompany())) toast('Printing works in the web app'); }} textColor={COLORS.textSoft} style={{ borderRadius: 10, borderColor: COLORS.border, marginRight: 8 }}>PDF</Button>
          <Button mode="outlined" onPress={() => onOpenPo(g)} textColor={COLORS.textSoft} style={{ borderRadius: 10, borderColor: COLORS.border, marginRight: 8 }}>Open PO</Button>
          {g.status === 'POSTED' && can('grn', 'edit') && <Button mode="outlined" onPress={() => onCancel(g)} textColor={COLORS.danger} style={{ borderRadius: 10, borderColor: COLORS.danger }}>Cancel GRN</Button>}
        </View>
      ) : null}>
      <View>
        <ErrorBox text={err} />
        {!!g && (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
              <Badge tone={st.tone} text={st.label} />
              {g.status === 'POSTED' && !!QC[g.qc_status] && <Badge tone={QC[g.qc_status].tone} text={QC[g.qc_status].label} style={{ marginLeft: 6 }} />}
              <Text style={{ marginLeft: 10, color: COLORS.grey, fontWeight: '600', fontSize: 12.5 }}>
                {[g.grn_date, g.invoice_no && `Invoice ${g.invoice_no}${g.invoice_date ? ` (${g.invoice_date})` : ''}`, g.challan_no && `DC ${g.challan_no}`, g.vehicle_no].filter(Boolean).join(' · ')}
              </Text>
            </View>
            <LinesTable rows={g.lines} columns={[
              { key: 'material_description', label: 'Item', flex: 2.4, width: 160, bold: true },
              { key: 'ordered_qty', label: 'Ordered', flex: 1, width: 90, align: 'right', render: (l) => qtyText(l.ordered_qty, l.unit) },
              { key: 'received_qty', label: 'Received', flex: 1, width: 85, align: 'right', render: (l) => qtyText(l.received_qty) },
              { key: 'accepted_qty', label: 'Accepted', flex: 1, width: 85, align: 'right', render: (l) => qtyText(l.accepted_qty), color: () => COLORS.ok },
                          ...(g.lines.some((l) => Number(l.cover_pcs) > 0) ? [{
                key: 'cover_pcs', label: 'No. of covers', flex: 1, width: 95, align: 'right', bold: true,
                render: (l) => (Number(l.cover_pcs) > 0 ? `${Number(l.cover_pcs).toLocaleString('en-IN')} pcs` : '-'),
              }] : []),
              { key: 'rejected_qty', label: 'Rejected', flex: 1, width: 85, align: 'right', render: (l) => qtyText(l.rejected_qty), color: (l) => (l.rejected_qty > 0 ? COLORS.danger : COLORS.text) },
              { key: 'rate', label: 'PO rate', flex: 1, width: 90, align: 'right', render: (l) => money(l.rate) },
              { key: 'unit_cost', label: 'GRN unit cost', flex: 1.1, width: 100, align: 'right', render: (l) => money(l.unit_cost) },
              { key: 'stocked', label: 'Stock inward', flex: 1.3, width: 120, render: (l) => (l.stocked ? `Added @ ${money(l.unit_cost)}` : '-') },
              { key: 'raw_qc_status', label: 'Lab / final QC', flex: 1.6, width: 150, render: (l) => (!l.lab_test_id ? '-' : (
                <View>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: COLORS.textSoft }}>{l.lab_test_no || `Test ${l.lab_test_id}`}</Text>
                  <Badge tone={RAW_QC[l.raw_qc_status]?.tone || 'grey'} text={RAW_QC[l.raw_qc_status]?.label || l.raw_qc_status} />
                  {l.raw_qc_status === 'PENDING' && g.status === 'POSTED' && (can('qc', 'approve') || user.role_name === 'Super Admin') && <SmallBtn inRow icon="check-decagram-outline" label="Final QC" color={COLORS.ok} onPress={() => onQc(g, l)} />}
                </View>
              )) },

              { key: 'line_value', label: 'Purchase value', flex: 1.2, width: 100, align: 'right', bold: true, render: (l) => money(l.line_value) },
            ]} />
            <TotalsBox rows={[{ label: 'GRN value (accepted goods)', value: g.grn_value, grand: true }]} />
            <DocList type="grn_invoice" id={g.id} title="Invoice" />
{g.lines.map((l) => <DocList key={l.id} type="grn_item" id={l.id} title={`Image: ${l.material_description}`} />)}
            <ViewLines rows={[['Remarks', g.remarks], ['Received by', g.created_by_name], ['Cancelled', g.cancelled_by_name && `${g.cancelled_by_name}: ${g.cancel_reason}`]]} />
          </>
        )}
      </View>
    </ModalShell>
  );
}

const QC_GROUPS = [{ value: '', label: 'Any QC' }, { value: 'QC_ACCEPTED', label: QC.ACCEPTED.label }, { value: 'QC_PARTIAL', label: QC.PARTIAL.label }, { value: 'QC_REJECTED', label: QC.REJECTED.label }];
const TABS = [{ value: 'grn', label: 'Receipts', icon: 'truck-check-outline' }, { value: 'await', label: 'Awaiting goods', icon: 'clock-outline' }];
const today = () => new Date().toISOString().slice(0, 10);

export default function GrnListScreen({ navigation }) {
  const { can } = useAuth();
  const { toast } = useUi();
  const { contentWidth } = useLayout();
  const [tab, setTab] = useState('grn');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [qc, setQc] = useState('');
  const [modal, setModal] = useState(null);
  const [totals, setTotals] = useState(null);
  const dSearch = useDebounce(search, 400);
  const params = { search: dSearch || undefined, status: status || undefined, qc: qc ? qc.replace('QC_', '') : undefined };
  const list = usePagedList('/purchase/grns', params);
  const pos = usePagedList('/purchase/orders', { receivable: 'true', search: dSearch || undefined });
  const key = JSON.stringify(params);
  useEffect(() => { // quantities of the current filter (list API "totals")
    let live = true;
    api.get('/purchase/grns', { params: { ...params, limit: 1 } }).then((r) => { if (live) setTotals(r.data.data.totals); }).catch(() => {});
    return () => { live = false; };
  }, [key, list.items]); // eslint-disable-line react-hooks/exhaustive-deps

  const first = useRef(true);
  useFocusEffect(useCallback(() => {
    if (first.current) { first.current = false; return; }
    list.silentReload(); pos.silentReload();
  }, [list.silentReload, pos.silentReload]));

  const close = () => setModal(null);
  const done = (msg) => { close(); list.reload(); pos.reload(); if (msg) toast(msg); };

  const statusBadge = (it) => { const st = statusOf('posted', it.status); return <Badge tone={st.tone} text={st.label} />; };
  const rawQcBadge = (it) => (Number(it.raw_qc_pending) > 0 && it.status === 'POSTED' ? <Badge key="rq" tone="info" text="Final QC pending" /> : null);
  const qcBadge = (it) => { const x = QC[it.qc_status]; return x && it.status === 'POSTED' ? <Badge key="qc" tone={x.tone} text={x.label} /> : null; };
  const docs = (it) => [it.invoice_no && `Invoice ${it.invoice_no}`, it.challan_no && `DC ${it.challan_no}`].filter(Boolean).join(' · ');
  const items = (it) => `${it.item_count} item${it.item_count > 1 ? 's' : ''}`;
  const qtyLine = (it) => `Rec ${qtyText(it.received_qty)} · acc ${qtyText(it.accepted_qty)}${it.rejected_qty > 0 ? ` · rej ${qtyText(it.rejected_qty)}` : ''}`;
  const columns = [
    { key: 'grn_no', title: 'GRN', flex: 1.6, render: (it) => <CellMain letter={initial(it.vendor_name)} color={colorFor(it.vendor_name)} title={it.grn_no} sub={it.vendor_name} /> },
    { key: 'grn_date', title: 'Date', flex: 0.9 },
    { key: 'po_number', title: 'PO', flex: 1.1, render: (it) => <CellSub text={it.po_number} sub={typeLabel(it.indent_type)} /> },
    { key: 'invoice_no', title: 'Invoice / DC', flex: 1.2, optional: true, render: (it) => docs(it) },
    { key: 'received_qty', title: 'Received', flex: 0.8, align: 'right', mono: true, render: (it) => qtyText(it.received_qty) },
    { key: 'accepted_qty', title: 'Accepted', flex: 0.8, align: 'right', mono: true, render: (it) => qtyText(it.accepted_qty), color: () => COLORS.ok },
    { key: 'rejected_qty', title: 'Rejected', flex: 0.8, align: 'right', mono: true, render: (it) => qtyText(it.rejected_qty), color: (it) => (it.rejected_qty > 0 ? COLORS.danger : COLORS.textSoft) },
    { key: 'grn_value', title: 'Value', flex: 1, align: 'right', sort: (it) => Number(it.grn_value), render: (it) => <CellSub align="right" text={money(it.grn_value)} sub={items(it)} /> },
   { key: 'status', title: 'Status / QC', flex: 1.2, render: (it) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{statusBadge(it)}{qcBadge(it)}{rawQcBadge(it)}</View> },
  ];

  // Awaiting goods: approved POs not fully received
  const receiveBtn = (it) => (can('grn', 'create') ? <SmallBtn key="rcv" inRow icon="truck-check-outline" label="Receive" color={COLORS.green} onPress={() => setModal({ kind: 'form', poId: it.id })} /> : null);
  const late = (it) => !!it.delivery_date && it.delivery_date < today();
  const poColumns = [
    { key: 'po_number', title: 'PO', flex: 1.6, render: (it) => <CellMain letter={initial(it.vendor_name)} color={colorFor(it.vendor_name)} title={it.po_number} sub={it.vendor_name} /> },
    { key: 'po_date', title: 'PO date', flex: 0.9 },
    { key: 'delivery_date', title: 'Expected', flex: 1, render: (it) => <CellSub text={it.delivery_date || '-'} sub={late(it) ? 'Overdue' : ''} /> },
    { key: 'indent_no', title: 'Indent', flex: 1, optional: true, render: (it) => <CellSub text={it.indent_no} sub={`${it.item_count} item${it.item_count > 1 ? 's' : ''}`} /> },
    { key: 'total_amount', title: 'Amount', flex: 1, align: 'right', mono: true, render: (it) => money(it.total_amount) },
    { key: 'status', title: 'Status', flex: 1.1, render: (it) => { const st = statusOf('po', it.status); return <Badge tone={st.tone} text={st.label} />; } },
    { key: 'act', title: '', width: 110, sort: false, render: receiveBtn },
  ];

  const qcSummary = list.summary ? Object.fromEntries(Object.entries(list.summary).filter(([k]) => k.startsWith('QC_'))) : null;

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
     <PageToolbar icon="truck-check-outline" title="Goods Receipt (GRN)" desc="What actually arrived against each PO, with the quality check result. Accepted raw material goes into stock (Turmeric / Chilli / Pepper after lab test PASS and final QC)."
        search={search} onSearch={setSearch} placeholder={tab === 'grn' ? 'Search GRN / PO / invoice / vendor' : 'Search PO / vendor / indent'}
        addLabel="Receive Goods" onAdd={can('grn', 'create') ? () => setModal({ kind: 'form' }) : null}>
        <View style={{ marginTop: 12 }}>
          <Segmented options={TABS.map((x) => ({ ...x, label: x.value === 'await' && pos.total ? `${x.label} (${pos.total})` : x.label }))} value={tab} onChange={setTab} />
        </View>
        {tab === 'grn' && (
          <>
            <StatusFilter groups={GROUPS} summary={list.summary} value={status} onChange={setStatus} exclude={['QC_ACCEPTED', 'QC_PARTIAL', 'QC_REJECTED']} />
            <StatusFilter groups={QC_GROUPS} summary={qcSummary} value={qc} onChange={setQc} />
            {!!totals && (
              <Text style={{ color: COLORS.grey, fontSize: 12.5, fontWeight: '600', marginTop: 6 }}>
                {`Posted GRNs in this view: received ${qtyText(totals.received_qty)} · accepted ${qtyText(totals.accepted_qty)} · rejected ${qtyText(totals.rejected_qty)} (all units) · accepted value ${money(totals.accepted_value)}`}
              </Text>
            )}
          </>
        )}
      </PageToolbar>

      {tab === 'grn' ? (
        <DataTable columns={columns.filter((c) => !(c.optional && contentWidth < 1000))} data={list.items} noun="GRN" total={list.total}
          loading={list.loading} error={list.error} onRetry={list.reload}
          refreshing={list.refreshing} onRefresh={list.refresh} onEndReached={list.loadMore} loadingMore={list.loadingMore} hasMore={list.hasMore}
          onRowPress={(it) => setModal({ kind: 'view', id: it.id })} dimRow={(it) => it.status !== 'POSTED'}
          emptyIcon="truck-check-outline" emptyTitle="No goods received yet" emptyMessage="Record a GRN when the vendor delivers against an approved PO."
          card={(it) => ({
            letter: initial(it.vendor_name), color: colorFor(it.vendor_name), title: it.grn_no, subtitle: it.vendor_name,
            right: money(it.grn_value), rightSub: items(it),
            meta: [{ icon: 'calendar-blank-outline', text: `${it.grn_date} · PO ${it.po_number}` }, docs(it) && { icon: 'file-document-outline', text: docs(it) },
              { icon: 'scale-balance', text: qtyLine(it), color: it.rejected_qty > 0 ? COLORS.danger : undefined }],
            badges: [statusBadge(it), qcBadge(it),rawQcBadge(it),  <Badge key="t" tone="grey" dot={false} text={typeLabel(it.indent_type)} />],
          })} />
      ) : (
        <DataTable columns={poColumns.filter((c) => !(c.optional && contentWidth < 1000))} data={pos.items} noun="purchase order" total={pos.total}
          loading={pos.loading} error={pos.error} onRetry={pos.reload}
          refreshing={pos.refreshing} onRefresh={pos.refresh} onEndReached={pos.loadMore} loadingMore={pos.loadingMore} hasMore={pos.hasMore}
          onRowPress={(it) => navigation.navigate('PurchaseOrderDetail', { id: it.id })}
          emptyIcon="clock-outline" emptyTitle="Nothing awaited" emptyMessage="Approved purchase orders that are not fully received show here."
          card={(it) => ({
            letter: initial(it.vendor_name), color: colorFor(it.vendor_name), title: it.po_number, subtitle: it.vendor_name,
            right: money(it.total_amount),
            meta: [{ icon: 'calendar-blank-outline', text: `PO ${it.po_date}${it.delivery_date ? ` · expected ${it.delivery_date}` : ''}`, color: late(it) ? COLORS.danger : undefined },
              { icon: 'clipboard-text-outline', text: `Indent ${it.indent_no}` }],
            badges: [(() => { const st = statusOf('po', it.status); return <Badge key="s" tone={st.tone} text={st.label} />; })(), late(it) && <Badge key="l" tone="danger" text="Overdue" />, receiveBtn(it)],
          })} />
      )}
  <GrnViewModal visible={modal?.kind === 'view'} id={modal?.id} onDismiss={close}
        onOpenPo={(g) => { close(); navigation.navigate('PurchaseOrderDetail', { id: g.po_id }); }}
        onCancel={(g) => setModal({ kind: 'reason', grn: g })}
        onQc={(g, l) => setModal({ kind: 'qc', grn: g, line: l })} />
      <GrnQcDialog visible={modal?.kind === 'qc'} grn={modal?.grn} line={modal?.line} onDismiss={close} onDone={(m) => done(m)} />
      <GrnFormModal visible={modal?.kind === 'form'} poId={modal?.poId} onDismiss={close}
        onSaved={(g) => done(g.low_stock_alerts?.length ? g.low_stock_alerts[0] : `${g.grn_no} saved${g.stock_updated ? ', stock updated' : ''}${g.qc_pending ? ', tested material waits for final QC' : ''}`)} />
      <ReasonDialog visible={modal?.kind === 'reason'} title={`Cancel ${modal?.grn?.grn_no || 'GRN'}?`}
        message="The accepted quantity is taken back out of Material Stock. Not possible when that stock was already used." required label="Reason"
        confirmText="Cancel GRN" color={COLORS.danger} icon="cancel" onDismiss={close}
        onConfirm={async (t) => { await api.patch(`/purchase/grns/${modal.grn.id}/cancel`, { reason: t }); done('GRN cancelled'); }} />

    </View>
  );
}
