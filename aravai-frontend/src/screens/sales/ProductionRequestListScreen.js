import React, { useCallback, useRef, useState } from 'react';
import { View, ScrollView } from 'react-native';
import { Text } from 'react-native-paper';
import { useFocusEffect } from '@react-navigation/native';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import usePagedList from '../../hooks/usePagedList';
import useDebounce from '../../hooks/useDebounce';
import useLayout from '../../hooks/useLayout';
import PageToolbar from '../../components/PageToolbar';
import Badge from '../../components/Badge';
import DataTable, { CellMain, CellSub } from '../../components/ui/DataTable';
import StatCard from '../../components/StatCard';
import FilterChips from '../../components/FilterChips';
import ProductionRequestFormModal from '../../components/sales/ProductionRequestFormModal';
import { salesStatusOf, kgText } from '../../sales';
import { COLORS, colorFor } from '../../theme';

const GROUPS = [{ value: 'ACTIVE', label: 'Open' }, { value: '', label: 'All' }, { value: 'CANCELLED', label: 'Cancelled' }];
// KPI tiles = stage filters (In production = has a running batch, even when more is still to be batched)
const TILES = [
  { stage: 'READY', label: 'Ready', icon: 'check-circle-outline', color: COLORS.ok },
  { stage: 'WAITING_MATERIAL', label: 'Waiting material', icon: 'truck-fast-outline', color: COLORS.warn },
  { stage: 'SHORT', label: 'Short', icon: 'cart-arrow-down', color: COLORS.danger },
  { stage: 'RUNNING', label: 'In production', icon: 'pot-steam-outline', color: COLORS.primary },
  { stage: 'COMPLETED', label: 'Completed', icon: 'package-variant-closed-check', color: COLORS.green },
];
const initial = (t = '') => t.trim().charAt(0).toUpperCase();
const isShort = (it) => it.stage === 'SHORT' || it.stage === 'WAITING_MATERIAL';

export default function ProductionRequestListScreen({ navigation }) {
  const { can } = useAuth();
  const { toast } = useUi();
  const { contentWidth, isPhone } = useLayout();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ACTIVE');
  const [stage, setStage] = useState('');
  const [showForm, setShowForm] = useState(false);
  const dSearch = useDebounce(search, 400);
  const list = usePagedList('/sales/production', { search: dSearch || undefined, status: stage ? undefined : (status || undefined), stage: stage || undefined });
  const sum = list.summary;

  const first = useRef(true);
  useFocusEffect(useCallback(() => {
    if (first.current) { first.current = false; return; }
    list.silentReload();
  }, [list.silentReload]));

  const stageBadge = (it) => { const st = salesStatusOf('stage', it.stage); return <Badge key="s" tone={st.tone} text={st.label} />; };
  const forWhom = (it) => (it.order_no ? `Order ${it.order_no} · ${it.customer_name}` : 'For stock');
  const when = (it) => `${it.request_date}${it.required_by ? ` · needed by ${it.required_by}` : ''}`;

  const columns = [
    { key: 'request_no', title: 'Request', flex: 1.6, render: (it) => <CellMain letter={initial(it.product_name)} color={colorFor(it.product_name)} title={it.request_no} sub={it.product_name} /> },
    { key: 'order_no', title: 'For', flex: 1.5, render: (it) => (it.order_no ? <CellSub text={`Order ${it.order_no}`} sub={it.customer_name} /> : <Badge tone="accent" dot={false} text="For stock" />) },
    { key: 'request_date', title: 'Date', flex: 1, render: (it) => <CellSub text={it.request_date} sub={it.required_by ? `Needed ${it.required_by}` : ''} /> },
    { key: 'planned_kg', title: 'To make', flex: 0.9, align: 'right', sort: (it) => Number(it.planned_kg),
      render: (it) => <CellSub align="right" text={kgText(it.planned_kg)} sub={it.to_produce_kg > 0 && it.batch_count ? `${kgText(it.to_produce_kg)} left` : it.packed_packets ? `${it.packed_packets} pkt packed` : ''} /> },
    { key: 'batch_count', title: 'Batches', flex: 0.9, optional: true, render: (it) => (it.batch_count ? <CellSub text={`${it.batch_count} batch${it.batch_count === 1 ? '' : 'es'}`} sub={`${it.batched_percent}% batched`} /> : '') },
    { key: 'stage', title: 'Stage', flex: 1.6, render: (it) => (
      <View style={{ minWidth: 0 }}>
        {stageBadge(it)}
        {isShort(it) && !!it.short_text && <Text style={{ fontSize: 12, color: COLORS.danger, fontWeight: '500', marginTop: 4 }} numberOfLines={2}>Short: {it.short_text}</Text>}
      </View>
    ) },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <PageToolbar icon="pot-steam-outline" title="Product Preparation" desc="Production requests for orders short of stock, or for stock"
        search={search} onSearch={setSearch} placeholder="Search request / product / order"
        addLabel="Make for Stock" onAdd={can('production_request', 'create') ? () => setShowForm(true) : null}>
        <ScrollView horizontal={isPhone} showsHorizontalScrollIndicator={false} contentContainerStyle={!isPhone && { flex: 1 }} style={{ marginTop: isPhone ? 10 : 18, flexGrow: 0 }}>
          <View style={{ flexDirection: 'row', flex: isPhone ? undefined : 1 }}>
            {TILES.map((t, i) => (
              <View key={t.stage} style={[isPhone ? { width: 150 } : { flex: 1 }, i > 0 && { marginLeft: 12 }]}>
                <StatCard compact={isPhone} icon={t.icon} color={t.color} label={t.label} value={sum ? String(sum[t.stage] || 0) : '–'}
                  active={stage === t.stage} onPress={() => setStage(stage === t.stage ? '' : t.stage)} />
              </View>
            ))}
          </View>
        </ScrollView>
        {!stage && <FilterChips value={status} onChange={setStatus} style={{ marginTop: 8 }}
          options={GROUPS.map((g) => ({ ...g, count: sum ? (g.value === 'ACTIVE' ? sum.ACTIVE : g.value ? sum[g.value] : undefined) : undefined }))} />}
        {!!stage && <FilterChips value={stage} onChange={setStage} style={{ marginTop: 8 }} options={[{ value: '', label: 'Show all' }, { value: stage, label: TILES.find((t) => t.stage === stage)?.label || stage }]} />}
      </PageToolbar>

      <DataTable columns={columns.filter((c) => !(c.optional && contentWidth < 1000))} data={list.items} noun="request" total={list.total}
        loading={list.loading} error={list.error} onRetry={list.reload}
        refreshing={list.refreshing} onRefresh={list.refresh} onEndReached={list.loadMore} loadingMore={list.loadingMore} hasMore={list.hasMore}
        onRowPress={(it) => navigation.navigate('ProductionRequestDetail', { id: it.id })} dimRow={(it) => it.stage === 'CANCELLED'}
        emptyIcon="pot-steam-outline" emptyTitle="No production requests" emptyMessage="Start production from a sales order that is short of stock."
        card={(it) => ({
          letter: initial(it.product_name), color: colorFor(it.product_name), title: it.request_no, subtitle: it.product_name,
          right: kgText(it.planned_kg), rightSub: it.batch_count ? `${it.batch_count} batch · ${kgText(it.to_produce_kg)} left` : 'to make',
          meta: [{ icon: 'receipt-text-outline', text: forWhom(it) },
            isShort(it) ? { icon: 'alert-circle-outline', color: COLORS.danger, text: `Short: ${it.short_text}`, lines: 2 } : { icon: 'calendar-blank-outline', text: when(it) }],
          badges: [stageBadge(it)],
        })} />

      <ProductionRequestFormModal visible={showForm} onDismiss={() => setShowForm(false)}
        onSaved={(l) => { setShowForm(false); list.reload(); toast(`${l[0].request_no} created`); navigation.navigate('ProductionRequestDetail', { id: l[0].id }); }} />
    </View>
  );
}
