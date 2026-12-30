// Lab Testing & QC list. Path: same folder as your current LabTestListScreen.js (imports use ../../). The popup now lives in components/LabTestModal.js
import React, { useEffect, useState } from 'react';
import { View, StyleSheet, Platform } from 'react-native';
import { Text, Button } from 'react-native-paper';
import LabExcelPreview from '../../components/lab/LabExcelPreview';
import usePagedList from '../../hooks/usePagedList';
import useDebounce from '../../hooks/useDebounce';
import PageToolbar from '../../components/PageToolbar';
import FilterChips from '../../components/FilterChips';
import Badge from '../../components/Badge';
import LabTestModal, { RESULT_TONE, label, qcLabel, subOf } from '../../components/LabTestModal';
import RawTestsByIndent from '../../components/lab/RawTestsByIndent';
import DataTable, { CellMain } from '../../components/ui/DataTable';
import { COLORS, fmt } from '../../theme';

const APPROVAL_TONE = { PENDING: 'warn', WAITING_APPROVAL: 'info', APPROVED: 'ok', REJECTED: 'danger' };

export default function LabTestListScreen({ fixedStage, route } = {}) { // fixedStage = 'RAW_MATERIAL' when opened from Purchase > Raw Material Lab Test
  const [stage, setStage] = useState(fixedStage || 'FINISHED_PRODUCT');
  const [result, setResult] = useState('ALL');
  const [approval, setApproval] = useState('ALL'); // Quality Engineer: "Waiting for approval" = the approval queue of this screen
  const [search, setSearch] = useState('');
  const dSearch = useDebounce(search, 400);
  const [openId, setOpenId] = useState(null);
  const [excelOpen, setExcelOpen] = useState(false);
  const [view, setView] = useState('INDENT'); // Raw Material Lab Test: INDENT = one block per indent with a card per material, LIST = the table (Excel / PDF)

  const raw = stage === 'RAW_MATERIAL';
  const byIndent = !!fixedStage && view === 'INDENT';
  const list = usePagedList('/lab-tests', {
    stage,
    by_indent: byIndent ? 1 : undefined,
    result: result === 'ALL' ? undefined : result,
    approval: raw && approval !== 'ALL' ? approval : undefined,
    search: dSearch || undefined,
  });

  const linked = route && route.params && route.params.test_id;
  useEffect(() => { if (linked) setOpenId(Number(linked)); }, [linked]);

  const columns = [
    { key: 'test_no', title: 'Test', flex: 1.6, render: (t) => <CellMain title={t.test_no} sub={subOf(t)} icon="flask-outline" color="#C2410C" /> },
    ...(fixedStage ? [
      { key: 'po_date', title: 'PO date', flex: 0.9, render: (t) => t.po_date || '-' },
      { key: 'vendor_name', title: 'Vendor', flex: 1.3, render: (t) => t.vendor_name || '-' },
      { key: 'po_ordered_qty', title: 'Ordered', flex: 0.8, align: 'right', mono: true, render: (t) => (t.po_ordered_qty == null ? '-' : fmt(t.po_ordered_qty)) },
    ] : []),
    { key: 'attempt_no', title: 'Attempt', flex: 0.6, align: 'right', mono: true },
    { key: 'tested_qty', title: 'Qty', flex: 0.8, align: 'right', mono: true, render: (t) => (t.tested_qty == null ? '-' : fmt(t.tested_qty)) },
    { key: 'result', title: 'Lab result', flex: 1, render: (t) => <Badge tone={RESULT_TONE[t.result]} text={label(t.result)} /> },
    {
      key: 'qc',
      title: 'Approval',
      flex: 1.2,
      render: (t) => (raw && t.submit_state != null
        ? <Badge tone={APPROVAL_TONE[t.approval_status]} text={t.approval_text || '-'} />
        : <Text style={s.sub}>{qcLabel(t) || '-'}</Text>),
    },
  ];

  return (
    <View style={s.wrap}>
      {/* a raw material test opens as a full page; the list stays loaded behind it (same scroll, same filters) */}
      <View style={[{ flex: 1 }, raw && !!openId && { display: 'none' }]}>
        <PageToolbar
          icon="flask-outline"
          title={fixedStage ? 'Raw Material Lab Test' : 'Lab Testing & QC'}
          desc={fixedStage ? 'Test raw material against the PO before GRN' : 'Test results, retests and QC approval'}
          search={search}
          onSearch={setSearch}
          placeholder={fixedStage ? 'Search indent / PO / material / test' : 'Search test / batch / product / PO / material'}
          actions={
            raw && Platform.OS === 'web' ? (
              <Button mode="outlined" icon="upload" onPress={() => setExcelOpen(true)}>
                Upload Excel
              </Button>
            ) : undefined
          }
        >
          {!fixedStage && (
            <FilterChips
              options={[
                { value: 'FINISHED_PRODUCT', label: 'Finished products' },
                { value: 'RAW_MATERIAL', label: 'Raw materials (purchase)' },
              ]}
              value={stage}
              onChange={setStage}
              style={{ marginTop: 12 }}
            />
          )}
          {!!fixedStage && (
            <FilterChips
              value={view}
              onChange={setView}
              options={[{ value: 'INDENT', label: 'Indent wise' }, { value: 'LIST', label: 'List (Excel / PDF)' }]}
              style={{ marginTop: 8 }}
            />
          )}
          <FilterChips
            options={['ALL', 'PENDING', 'PASS', 'FAIL', 'HOLD', 'RETEST_REQUIRED'].map((v) => ({ value: v, label: v === 'ALL' ? 'All' : label(v) }))}
            value={result}
            onChange={setResult}
          />
          {raw && (
            <FilterChips
              value={approval}
              onChange={setApproval}
              options={[
                { value: 'ALL', label: 'Any approval' },
                { value: 'WAITING', label: 'Waiting for approval', count: list.summary && list.summary.waiting_approval ? list.summary.waiting_approval : undefined },
                { value: 'DRAFT', label: 'Not submitted' },
                { value: 'DECIDED', label: 'Approved / rejected' },
              ]}
            />
          )}
        </PageToolbar>

        {byIndent ? (
          <RawTestsByIndent list={list} filtered={result !== 'ALL' || approval !== 'ALL' || !!search} onOpen={setOpenId} />
        ) : (
          <DataTable
            columns={columns}
            data={list.items}
            noun="lab test"
            total={list.total}
            keyExtractor={(t) => String(t.id)}
            loading={list.loading}
            error={list.error}
            onRetry={list.reload}
            refreshing={list.refreshing}
            onRefresh={list.refresh}
            onEndReached={list.loadMore}
            loadingMore={list.loadingMore}
            hasMore={list.hasMore}
            onRowPress={(t) => setOpenId(t.id)}
            emptyIcon="flask-outline"
            emptyTitle="No lab tests"
            emptyMessage={fixedStage ? 'A test is created automatically when raw material is received (GRN).' : 'A test request is created automatically when Blending is completed.'}
            card={(t) => ({
              icon: 'flask-outline',
              color: '#C2410C',
              title: t.test_no,
              subtitle: subOf(t),
              right: label(t.result),
              rightSub: raw && t.submit_state != null ? t.approval_text : qcLabel(t),
              meta: [{ icon: 'repeat', text: `Attempt ${t.attempt_no}` }],
            })}
          />
        )}
      </View>

      <LabTestModal page={raw} id={openId} onDismiss={() => setOpenId(null)} onChanged={list.refresh} />
      <LabExcelPreview visible={excelOpen} onDismiss={() => setExcelOpen(false)} onDone={list.refresh} />
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: COLORS.bg },
  sub: { fontSize: 12.5, fontWeight: '500', color: COLORS.grey },
});