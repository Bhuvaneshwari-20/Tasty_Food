
// Production > Pre Sensory Process. List of plans with their lab status; "New plan" creates one.
// Register this screen in your navigator / Production menu with permission module 'prebatch' (view).
import React, { useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { Button } from 'react-native-paper';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import usePagedList from '../../hooks/usePagedList';
import useDebounce from '../../hooks/useDebounce';
import PageToolbar from '../../components/PageToolbar';
import PdfButton from '../../components/PdfButton';
import FilterChips from '../../components/FilterChips';
import Badge from '../../components/Badge';
import PreBatchPlanModal from '../../components/PreBatchPlanModal';
import PreBatchDetailModal from '../../components/PreBatchDetailModal';
import { PLAN_TEXT, PLAN_TONE } from '../../components/LabStateBadge';
import DataTable, { CellMain } from '../../components/ui/DataTable';
import { COLORS } from '../../theme';

const STATUS_TONE = { OPEN: 'warn', USED: 'ok', CANCELLED: 'danger' };
const dt = (x) => (x ? String(x).replace('T', ' ').slice(0, 16) : '-');

export default function PreBatchScreen() {
  const { can } = useAuth();
  const { toast } = useUi();
  const [status, setStatus] = useState('OPEN');
  const [search, setSearch] = useState('');
  const dSearch = useDebounce(search, 400);
  const [openId, setOpenId] = useState(null);
  const [newOpen, setNewOpen] = useState(false);
  const list = usePagedList('/prebatch', { status: status === 'ALL' ? undefined : status, search: dSearch || undefined });

  const labBadge = (p) => (p.status === 'OPEN' ? <Badge tone={PLAN_TONE[p.lab_state] || 'warn'} text={PLAN_TEXT[p.lab_state] || p.lab_state} /> : <Badge tone={STATUS_TONE[p.status]} text={p.status} />);
  const columns = [
    { key: 'plan_no', title: 'Plan', flex: 1.4, render: (p) => <CellMain title={p.plan_no} sub={p.product_name} icon="flask-outline" color="#C2410C" /> },
    { key: 'recipe_no', title: 'Recipe', flex: 0.9, render: (p) => `${p.recipe_no || '-'}${p.version_no ? ` v${p.version_no}` : ''}` },
    { key: 'lab', title: 'Lab status', flex: 1.8, render: labBadge },
    { key: 'batch_no', title: 'Batch', flex: 0.9, render: (p) => p.batch_no || '-' },
    { key: 'created_at', title: 'Created', flex: 1.1, render: (p) => `${dt(p.created_at)} · ${p.created_by_name}` },
  ];

  return (
    <View style={s.wrap}>
      <PageToolbar actions={<PdfButton type="prebatch" />} icon="flask-outline" title="Pre Sensory Process" desc="Sample check of the raw materials must be approved before Batching starts"
        search={search} onSearch={setSearch} placeholder="Search plan / product">
        <FilterChips options={['OPEN', 'USED', 'CANCELLED', 'ALL'].map((v) => ({ value: v, label: v === 'ALL' ? 'All' : v.charAt(0) + v.slice(1).toLowerCase() }))} value={status} onChange={setStatus} style={{ marginTop: 12 }} />
      </PageToolbar>
      {can('prebatch', 'create') && (
        <View style={s.bar}>
          <Button mode="contained" icon="plus" buttonColor={COLORS.primary} onPress={() => setNewOpen(true)}>New Pre Sensory Plan</Button>
        </View>
      )}
      <DataTable columns={columns} data={list.items} noun="pre sensory plan" total={list.total} keyExtractor={(p) => String(p.id)}
        loading={list.loading} error={list.error} onRetry={list.reload}
        refreshing={list.refreshing} onRefresh={list.refresh} onEndReached={list.loadMore} loadingMore={list.loadingMore} hasMore={list.hasMore}
        onRowPress={(p) => setOpenId(p.id)}
        emptyIcon="flask-outline" emptyTitle="No pre sensory plans" emptyMessage="Create a plan, get every raw material approved by the lab, then start Batching."
        card={(p) => ({ icon: 'flask-outline', color: '#C2410C', title: p.plan_no, subtitle: p.product_name,
          right: p.status === 'OPEN' ? (PLAN_TEXT[p.lab_state] || p.lab_state) : p.status, rightSub: p.batch_no || '', meta: [{ icon: 'account-outline', text: p.created_by_name }] })} />
      <PreBatchPlanModal visible={newOpen} onDismiss={() => setNewOpen(false)}
        onSaved={(p) => { setNewOpen(false); list.refresh(); toast(`Plan ${p.plan_no} created - pre sensory process requested`); setOpenId(p.id); }} />
      <PreBatchDetailModal id={openId} onDismiss={() => setOpenId(null)} onChanged={list.refresh} />
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: COLORS.bg },
  bar: { flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: 16, paddingVertical: 8 },
});