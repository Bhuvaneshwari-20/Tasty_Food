import React, { useCallback, useRef, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import usePagedList from '../../hooks/usePagedList';
import useDebounce from '../../hooks/useDebounce';
import useLayout from '../../hooks/useLayout';
import PageToolbar from '../../components/PageToolbar';
import Badge from '../../components/Badge';
import DataTable, { CellMain, CellSub } from '../../components/ui/DataTable';
import StatusFilter from '../../components/purchase/StatusFilter';
import CustomerFormModal from '../../components/sales/CustomerFormModal';
import FilterChips from '../../components/FilterChips';
import { CUSTOMER_TYPES, customerTypeLabel } from '../../sales';
import { COLORS, colorFor, money } from '../../theme';

const GROUPS = [{ value: '', label: 'All' }, { value: 'true', label: 'Active' }, { value: 'false', label: 'Inactive' }];
const initial = (t = '') => t.trim().charAt(0).toUpperCase();
const owes = (it) => Number(it.outstanding) > 0.004;

export default function CustomerListScreen({ navigation }) {
  const { can } = useAuth();
  const { toast } = useUi();
  const { contentWidth } = useLayout();
  const [search, setSearch] = useState('');
  const [active, setActive] = useState('true');
  const [type, setType] = useState('');
  const [showForm, setShowForm] = useState(false);
  const dSearch = useDebounce(search, 400);
  const list = usePagedList('/sales/customers', { search: dSearch || undefined, active: active || undefined, customer_type: type || undefined });

  const first = useRef(true);
  useFocusEffect(useCallback(() => {
    if (first.current) { first.current = false; return; }
    list.silentReload();
  }, [list.silentReload]));

  const place = (it) => [it.city, it.state].filter(Boolean).join(', ');
  const contact = (it) => [it.mobile, it.contact_person].filter(Boolean).join(' · ');
  const taxBadge = (it) => <Badge key="t" tone={it.tax_type === 'INTER' ? 'info' : 'grey'} dot={false} text={it.tax_type === 'INTER' ? 'Other state (IGST)' : 'Same state'} />;
  const typeBadge = (it) => <Badge key="y" tone={it.customer_type === 'CUSTOMER' ? 'grey' : 'accent'} dot={false} text={customerTypeLabel(it.customer_type)} />;
  const overLimit = (it) => it.credit_limit > 0 && it.outstanding > it.credit_limit;

  const columns = [
    { key: 'customer_name', title: 'Customer', flex: 1.8, render: (it) => <CellMain letter={initial(it.customer_name)} color={colorFor(it.customer_name)} title={it.customer_name} sub={it.customer_code} /> },
    { key: 'city', title: 'Place', flex: 1.2, render: (it) => <CellSub text={place(it) || '—'} sub={it.gstin ? `GSTIN ${it.gstin}` : ''} /> },
    { key: 'mobile', title: 'Contact', flex: 1.2, optional: true, render: (it) => <CellSub text={it.mobile || '—'} sub={it.contact_person} /> },
    { key: 'customer_type', title: 'Type · GST', flex: 1.2, render: (it) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{typeBadge(it)}{taxBadge(it)}</View> },
    { key: 'total_sales', title: 'Sales', flex: 1, align: 'right', sort: (it) => Number(it.total_sales), render: (it) => <CellSub align="right" text={money(it.total_sales)} sub={`${it.invoice_count} invoice${it.invoice_count === 1 ? '' : 's'}`} /> },
    { key: 'outstanding', title: 'Outstanding', flex: 1, align: 'right', sort: (it) => Number(it.outstanding), render: (it) => (
      <CellSub align="right" text={money(it.outstanding)} sub={it.credit_limit > 0 ? `${overLimit(it) ? 'Over limit ' : 'Limit '}${money(it.credit_limit)}` : ''} />
    ) },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <PageToolbar icon="account-tie" title="Customers" desc="Who you sell to, with what each one still owes"
        search={search} onSearch={setSearch} placeholder="Search name / code / mobile / city / GSTIN"
        addLabel="New Customer" onAdd={can('customer', 'create') ? () => setShowForm(true) : null}>
        <StatusFilter groups={GROUPS} value={active} onChange={setActive} />
        <FilterChips value={type} onChange={setType} options={[{ value: '', label: 'All types' }, ...CUSTOMER_TYPES.map((t) => ({ ...t, count: list.summary?.[t.value] ?? 0 }))]} />
      </PageToolbar>

      <DataTable columns={columns.filter((c) => !(c.optional && contentWidth < 1000))} data={list.items} noun="customer" total={list.total}
        loading={list.loading} error={list.error} onRetry={list.reload}
        refreshing={list.refreshing} onRefresh={list.refresh} onEndReached={list.loadMore} loadingMore={list.loadingMore} hasMore={list.hasMore}
        onRowPress={(it) => navigation.navigate('CustomerDetail', { id: it.id })} dimRow={(it) => !it.is_active}
        emptyIcon="account-tie" emptyTitle="No customers" emptyMessage="Add the shops / dealers you sell to."
        card={(it) => ({
          letter: initial(it.customer_name), color: colorFor(it.customer_name), title: it.customer_name, subtitle: it.customer_code,
          right: money(it.outstanding), rightSub: owes(it) ? 'to collect' : 'nothing due',
          meta: [place(it) && { icon: 'map-marker-outline', text: place(it) }, contact(it) && { icon: 'phone-outline', text: contact(it) },
            it.gstin && { icon: 'file-certificate-outline', text: `GSTIN ${it.gstin}` },
            { icon: 'receipt-text-outline', text: `Sales ${money(it.total_sales)} · ${it.invoice_count} invoice${it.invoice_count === 1 ? '' : 's'}` },
            it.credit_limit > 0 && { icon: 'speedometer', text: `Credit limit ${money(it.credit_limit)}`, color: overLimit(it) ? COLORS.danger : undefined }],
          badges: [typeBadge(it), taxBadge(it), !it.is_active && <Badge key="a" tone="grey" text="Inactive" />],
        })} />

      <CustomerFormModal visible={showForm} onDismiss={() => setShowForm(false)}
        onSaved={(c) => { setShowForm(false); list.reload(); toast(`${c.customer_name} added (${c.customer_code})`); }} />
    </View>
  );
}
