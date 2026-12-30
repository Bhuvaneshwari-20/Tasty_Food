// Production > Moisture Test: moisture of the raw materials after Batching, one row per batch. Same page as Pre Sensory Process:
// a list, "New Moisture Test", and a batch opens as a full page (MoistureBatchPage).
// Only materials whose recipe has the Post-Batch Moisture Test appear here (server side). Filtering / Roasting is blocked until it is PASS and approved.
import React, { useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { Button } from 'react-native-paper';
import { useAuth } from '../../AuthContext';
import usePagedList from '../../hooks/usePagedList';
import useDebounce from '../../hooks/useDebounce';
import PageToolbar from '../../components/PageToolbar';
import Badge from '../../components/Badge';
import DataTable, { CellMain } from '../../components/ui/DataTable';
import ProcessExcelButtons from '../../components/lab/ProcessExcelButtons';
import MoistureBatchPage from '../../components/lab/MoistureBatchPage';
import { COLORS } from '../../theme';

// status of the whole batch, from its materials
export const batchState = (b) => {
  const has = (...k) => b.materials.some((m) => k.includes(m.state));
  if (b.approved === b.total) return ['ok', 'Approved'];
  if (has('FAILED', 'REJECTED')) return ['danger', 'Failed, retest needed'];
  if (b.materials.every((m) => m.state === 'NOT_COLLECTED')) return ['grey', 'Sample not taken'];
  if (b.materials.every((m) => ['APPROVED', 'WAITING_APPROVAL'].includes(m.state))) return ['info', 'Waiting for approval'];
  return ['warn', 'Moisture test pending'];
};

export default function MoistureTestScreen() {
  const { can } = useAuth();
  const [search, setSearch] = useState('');
  const dSearch = useDebounce(search, 400);
  const [open, setOpen] = useState(null);   // { id } of the open batch, { id: null } = New Moisture Test
  const list = usePagedList('/lab-samples/moisture-batches', { search: dSearch || undefined });

  const columns = [
    { key: 'batch_no', title: 'Batch', flex: 1.4, render: (b) => <CellMain title={b.batch_no} sub={b.product_name} icon="water-percent" color="#C2410C" /> },
    { key: 'recipe_no', title: 'Recipe', flex: 0.9, render: (b) => `${b.recipe_no || '-'}${b.version_no ? ` v${b.version_no}` : ''}` },
    { key: 'lab', title: 'Lab status', flex: 1.3, render: (b) => { const [tone, text] = batchState(b); return <Badge tone={tone} text={text} />; } },
    { key: 'approved', title: 'Raw materials', flex: 1.1, render: (b) => `${b.approved} of ${b.total} approved` },
    { key: 'created_at', title: 'Created', flex: 1.1, render: (b) => [b.created_at, b.created_by_name].filter(Boolean).join(' · ') },
  ];

  return (
    <View style={s.wrap}>
      {/* the open batch fills the page; the list stays loaded behind it */}
      <View style={[{ flex: 1 }, !!open && { display: 'none' }]}>
        <PageToolbar icon="water-percent" title="Moisture Test" desc="Moisture of the raw materials after Batching. Must be approved before Filtering / Roasting"
          search={search} onSearch={setSearch} placeholder="Search batch / product" />
        <View style={s.bar}>
          <ProcessExcelButtons process="MOISTURE" onDone={list.refresh} />
          {can('lab_test', 'create') && <Button mode="contained" icon="plus" buttonColor={COLORS.primary} onPress={() => setOpen({ id: null })}>New Moisture Test</Button>}
        </View>
        <DataTable columns={columns} data={list.items} noun="batch" total={list.total} keyExtractor={(b) => String(b.batch_id)}
          loading={list.loading} error={list.error} onRetry={list.reload}
          refreshing={list.refreshing} onRefresh={list.refresh} onEndReached={list.loadMore} loadingMore={list.loadingMore} hasMore={list.hasMore}
          onRowPress={(b) => setOpen({ id: b.batch_id })}
          emptyIcon="water-percent" emptyTitle="No batches" emptyMessage="A batch comes here after Batching when its recipe has the Moisture Test ticked."
          card={(b) => ({ icon: 'water-percent', color: '#C2410C', title: b.batch_no, subtitle: b.product_name, right: batchState(b)[1], rightSub: `${b.approved} of ${b.total} approved`,
            meta: [{ icon: 'account-outline', text: b.created_by_name || '-' }] })} />
      </View>
      {!!open && <MoistureBatchPage id={open.id} onDismiss={() => { setOpen(null); list.refresh(); }} onChanged={list.refresh} />}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: COLORS.bg },
  bar: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
});
