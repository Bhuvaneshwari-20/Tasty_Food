import React, { useCallback, useRef, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import usePagedList from '../../hooks/usePagedList';
import useDebounce from '../../hooks/useDebounce';
import PageToolbar from '../../components/PageToolbar';
import Badge from '../../components/Badge';
import DataTable, { CellMain, CellSub } from '../../components/ui/DataTable';
import StatusFilter from '../../components/purchase/StatusFilter';
import IndentFormModal from '../../components/purchase/IndentFormModal';
import { INDENT_TYPES, typeLabel, statusOf } from '../../purchase';
import { COLORS } from '../../theme';

const GROUPS = [
  { value: '', label: 'All' },
  { value: 'PENDING', label: 'Pending approval' },
  { value: 'APPROVED,QUOTATION_RECEIVED,PARTIALLY_ORDERED', label: 'To order' },
  { value: 'PO_CREATED', label: 'Fully ordered' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: 'REEDIT', label: 'Re-edit requested' },
  { value: 'CLOSED,CANCELLED', label: 'Closed / cancelled' },
];
const TYPE_COLOR = { RAW_MATERIAL: '#A8670A', MACHINE: '#4A5568', OTHER: '#6D4FA3' };
const plural = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;

export default function IndentListScreen({ navigation }) {
  const { can } = useAuth();
  const { toast } = useUi();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [showForm, setShowForm] = useState(false);
  const dSearch = useDebounce(search, 400);
  const list = usePagedList('/purchase/indents', { search: dSearch || undefined, status: status || undefined });

  const first = useRef(true);
  useFocusEffect(useCallback(() => {
    if (first.current) { first.current = false; return; }
    list.silentReload();
  }, [list.silentReload]));

  const typeOf = (it) => INDENT_TYPES.find((x) => x.value === it.indent_type);
  const extra = (it) => [
    it.quotation_count > 0 && <Badge key="q" tone="info" dot={false} text={plural(it.quotation_count, 'quotation')} />,
    it.po_count > 0 && <Badge key="p" tone="green" dot={false} text={plural(it.po_count, 'PO')} />,
    it.re_edit_status === 1 && <Badge key="r" tone="accent" text="Re-edit requested" />,
    it.re_edit_status === 2 && <Badge key="r" tone="info" text="Re-edit allowed" />,
  ].filter(Boolean);
  const statusBadge = (it) => { const st = statusOf('indent', it.status); return <Badge tone={st.tone} text={st.label} />; };

  const columns = [
    { key: 'indent_no', title: 'Indent', flex: 1.4, render: (it) => <CellMain title={it.indent_no} sub={`${typeLabel(it.indent_type)} · ${it.department}`} icon={typeOf(it)?.icon} color={TYPE_COLOR[it.indent_type]} /> },
    { key: 'items_text', title: 'Items', flex: 2, lines: 2 },
    { key: 'indent_date', title: 'Date', flex: 1, render: (it) => <CellSub text={it.indent_date} sub={it.requester_name} /> },
    { key: 'requested_by_name', title: 'Raised by', flex: 1 },
    { key: 'status', title: 'Status', flex: 1.5, render: (it) => (
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{statusBadge(it)}{extra(it)}</View>
    ) },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <PageToolbar icon="clipboard-text-outline" title="Indents" desc="Purchase requirements: raw material, company machine and other items"
        search={search} onSearch={setSearch} placeholder="Search indent no / department / item"
        addLabel="New Indent" onAdd={can('indent', 'create') ? () => setShowForm(true) : null}>
        <StatusFilter groups={GROUPS} summary={list.summary} value={status} onChange={setStatus} exclude={['REEDIT']} />
      </PageToolbar>

      <DataTable columns={columns} data={list.items} noun="indent" total={list.total}
        loading={list.loading} error={list.error} onRetry={list.reload}
        refreshing={list.refreshing} onRefresh={list.refresh} onEndReached={list.loadMore} loadingMore={list.loadingMore} hasMore={list.hasMore}
        onRowPress={(it) => navigation.navigate('IndentDetail', { id: it.id })} dimRow={(it) => ['CANCELLED', 'CLOSED'].includes(it.status)}
        emptyIcon="clipboard-text-outline" emptyTitle="No indents" emptyMessage={can('indent', 'create') ? 'Raise an indent when material, a machine or any other item is required.' : ''}
        card={(it) => ({
          icon: typeOf(it)?.icon, color: TYPE_COLOR[it.indent_type], title: it.indent_no, subtitle: `${typeLabel(it.indent_type)} · ${it.department}`,
          right: statusBadge(it),
          meta: [{ icon: 'format-list-bulleted', text: it.items_text, lines: 2 }, { icon: 'calendar-blank-outline', text: `${it.indent_date}${it.requester_name ? ` · ${it.requester_name}` : ''}` },
            { icon: 'account-outline', text: `Raised by ${it.requested_by_name}` }],
          badges: extra(it),
        })} />

      <IndentFormModal visible={showForm} onDismiss={() => setShowForm(false)}
        onSaved={(d) => { setShowForm(false); list.reload(); toast(`Indent ${d.indent_no} saved, waiting for approval`); navigation.navigate('IndentDetail', { id: d.id }); }} />
    </View>
  );
}
