import React, { useCallback, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import usePagedList from '../../hooks/usePagedList';
import useDebounce from '../../hooks/useDebounce';
import useLayout from '../../hooks/useLayout';
import PageToolbar from '../../components/PageToolbar';
import Badge from '../../components/Badge';
import FilterChips from '../../components/FilterChips';
import FormRow from '../../components/FormRow';
import DateField from '../../components/DateField';
import DataTable, { CellMain, CellSub } from '../../components/ui/DataTable';
import StallReturnModal from '../../components/stall/StallReturnModal';
import { DATE_PRESETS, rangeFor, ymdOnly, n } from '../../stall';
import { COLORS, colorFor, money, fmt } from '../../theme';

const initial = (t = '') => t.trim().charAt(0).toUpperCase();
const stallText = (r) => [r.stall_no, r.company_name, r.stall_name].filter(Boolean).join(' · ');
const prodText = (r) => (r.products || []).map((p) => `${p.product_name}${p.packing_size_label ? ` ${p.packing_size_label}` : ''} × ${fmt(p.qty)}`).join(', ');

// Stall Return: packets brought back from a stall into Finished Goods (SRT-...). Each row opens its stall.
// "New Stall Return" opens the return form (choose the stall, enter the packets). Not the customer Sales Return (credit note).
export default function StallReturnListScreen({ navigation }) {
  const { can } = useAuth();
  const { toast } = useUi();
  const { contentWidth } = useLayout();
  const [showForm, setShowForm] = useState(false);
  const [search, setSearch] = useState('');
  const [preset, setPreset] = useState('');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const dSearch = useDebounce(search, 400);
  const range = useMemo(() => rangeFor(preset, custom), [preset, custom]);
  const list = usePagedList('/stalls/returns/list', { search: dSearch || undefined, from: range.from, to: range.to });

  const first = useRef(true);
  useFocusEffect(useCallback(() => {
    if (first.current) { first.current = false; return; }
    list.silentReload();
  }, [list.silentReload]));

  const badge = (r) => (r.status === 'CANCELLED' ? <Badge tone="danger" text="Cancelled" /> : <Badge tone="ok" text="Posted" />);

  const columns = [
    { key: 'return_no', title: 'Return', flex: 1.7, render: (r) => <CellMain letter={initial(r.stall_name)} color={colorFor(r.stall_name)} title={r.return_no} sub={stallText(r)} /> },
    { key: 'return_date', title: 'Date', flex: 0.9, sort: (r) => String(r.return_date), render: (r) => <CellSub text={ymdOnly(r.return_date)} sub={r.created_by_name} /> },
    { key: 'products', title: 'Products returned', flex: 2, optional: true, render: (r) => <CellSub text={prodText(r)} sub={r.remarks} /> },
    { key: 'total_return_qty', title: 'Packets', flex: 0.7, align: 'right', mono: true, strong: true, sort: (r) => n(r.total_return_qty), render: (r) => fmt(r.total_return_qty) },
    { key: 'sales_amount', title: 'Stall sales', flex: 1, align: 'right', mono: true, optional: true, render: (r) => money(r.sales_amount) },
    { key: 'paid_amount', title: 'Paid', flex: 1, align: 'right', mono: true, optional: true, render: (r) => money(r.paid_amount) },
    { key: 'balance_amount', title: 'Balance', flex: 1, align: 'right', mono: true, strong: true, sort: (r) => n(r.balance_amount), render: (r) => money(r.balance_amount) },
    { key: 'status', title: 'Status', flex: 0.8, render: badge },
  ];

  const desc = list.total ? `${fmt(list.total)} stall return${list.total === 1 ? '' : 's'}` : 'Unsold packets brought back from stalls into Finished Goods';

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <PageToolbar icon="keyboard-return" title="Stall Return" desc={desc} search={search} onSearch={setSearch} placeholder="Search return no / stall / company"
        addLabel="New Stall Return" onAdd={can('stall', 'edit') ? () => setShowForm(true) : null}>
        <FilterChips value={preset} onChange={setPreset} options={DATE_PRESETS} style={{ marginTop: 12 }} />
        {preset === 'custom' && (
          <FormRow>
            <DateField label="From" value={custom.from} onChangeText={(v) => setCustom((p) => ({ ...p, from: v }))} />
            <DateField label="To" value={custom.to} onChangeText={(v) => setCustom((p) => ({ ...p, to: v }))} min={custom.from || undefined} />
          </FormRow>
        )}
      </PageToolbar>
      <DataTable columns={columns.filter((c) => !(c.optional && contentWidth < 1000))} data={list.items} noun="stall return" total={list.total}
        loading={list.loading} error={list.error} onRetry={list.reload}
        refreshing={list.refreshing} onRefresh={list.refresh} onEndReached={list.loadMore} loadingMore={list.loadingMore} hasMore={list.hasMore}
        onRowPress={(r) => navigation.navigate('StallDetail', { id: r.stall_id })} dimRow={(r) => r.status === 'CANCELLED'}
        emptyIcon="keyboard-return" emptyTitle={search || preset ? 'No stall returns match' : 'No stall returns yet'}
        emptyMessage={search || preset ? 'Try another search or clear the filters.' : 'Use New Stall Return to put unsold packets back into Finished Goods.'}
        card={(r) => ({
          letter: initial(r.stall_name), color: colorFor(r.stall_name), title: r.return_no, subtitle: stallText(r),
          right: `${fmt(r.total_return_qty)} pkt`, rightSub: ymdOnly(r.return_date),
          meta: [
            { icon: 'package-variant-closed', text: prodText(r) },
            { icon: 'cash-multiple', text: `Sales ${money(r.sales_amount)} · Paid ${money(r.paid_amount)} · Balance ${money(r.balance_amount)}` },
          ],
          badges: [badge(r)],
        })} />

      <StallReturnModal visible={showForm} onDismiss={() => setShowForm(false)}
        onSaved={(r, x) => { setShowForm(false); list.reload(); toast(`${r.return_no} saved · ${fmt(x.packets)} packets back in Finished Goods${r.payment ? ` · ${money(r.payment.amount)} received` : ''}`); }} />
    </View>
  );
}