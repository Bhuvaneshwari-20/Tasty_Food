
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
import Badge from '../../components/Badge';
import PreBatchPlanModal from '../../components/PreBatchPlanModal';
import PreBatchDetailModal from '../../components/PreBatchDetailModal';   // only for old plans (one combined test per lot)
import PreSensoryPlanPage from '../../components/PreSensoryPlanPage';
import { PLAN_TEXT, PLAN_TONE } from '../../components/LabStateBadge';
import ProcessExcelButtons from '../../components/lab/ProcessExcelButtons';
import DataTable, { CellMain } from '../../components/ui/DataTable';
import { COLORS } from '../../theme';

const STATUS_TONE = { OPEN: 'warn', USED: 'ok', CANCELLED: 'danger' };
const dt = (x) => (x ? String(x).replace('T', ' ').slice(0, 16) : '-');

export default function PreBatchScreen({ navigation }) {
  const { can } = useAuth();
  const { toast } = useUi();
  const [search, setSearch] = useState('');
  const dSearch = useDebounce(search, 400);
  const [openPlan, setOpenPlan] = useState(null);   // { id, notice } of the saved plan that is open on this page
  const [oldId, setOldId] = useState(null);
  const [newOpen, setNewOpen] = useState(false);
  const list = usePagedList('/prebatch', { search: dSearch || undefined });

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
      {/* New Pre Sensory Plan and a saved plan open as a full page; the list stays loaded behind it */}
      <View style={[{ flex: 1 }, (newOpen || !!openPlan) && { display: 'none' }]}>
 <PageToolbar icon="flask-outline" title="Pre Sensory Process" desc="Cooking / sensory check of raw material samples. Must be approved before Batching starts"

        search={search} onSearch={setSearch} placeholder="Search plan / product" />
      <View style={s.bar}>
        <ProcessExcelButtons process="PRE_SENSORY" onDone={list.refresh} />
        {can('prebatch', 'create') && <Button mode="contained" icon="plus" buttonColor={COLORS.primary} onPress={() => setNewOpen(true)}>New Pre Sensory Plan</Button>}
      </View>
      <DataTable columns={columns} data={list.items} noun="pre sensory plan" total={list.total} keyExtractor={(p) => String(p.id)}
        loading={list.loading} error={list.error} onRetry={list.reload}
        refreshing={list.refreshing} onRefresh={list.refresh} onEndReached={list.loadMore} loadingMore={list.loadingMore} hasMore={list.hasMore}
        onRowPress={(p) => (p.lab_mode === 'SPLIT' ? setOpenPlan({ id: p.id }) : setOldId(p.id))}
        emptyIcon="flask-outline" emptyTitle="No pre sensory plans" emptyMessage="Create a plan, get every raw material approved by the lab, then start Batching."
        card={(p) => ({ icon: 'flask-outline', color: '#C2410C', title: p.plan_no, subtitle: p.product_name,
          right: p.status === 'OPEN' ? (PLAN_TEXT[p.lab_state] || p.lab_state) : p.status, rightSub: p.batch_no || '', meta: [{ icon: 'account-outline', text: p.created_by_name }] })} />
      </View>
      <PreBatchPlanModal page visible={newOpen} onDismiss={() => setNewOpen(false)}
        onSaved={(p, notice) => { setNewOpen(false); list.refresh(); toast(`Plan ${p.plan_no} saved`); setOpenPlan({ id: p.id, notice }); }} />
      {!!openPlan && <PreSensoryPlanPage id={openPlan.id} notice={openPlan.notice} onDismiss={() => setOpenPlan(null)} onChanged={list.refresh} />}
      <PreBatchDetailModal id={oldId} onDismiss={() => setOldId(null)} onChanged={list.refresh} navigation={navigation} />
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: COLORS.bg },
  bar: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
});