import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import usePagedList from '../../hooks/usePagedList';
import useDebounce from '../../hooks/useDebounce';
import PageToolbar from '../../components/PageToolbar';
import VendorFormModal from '../../components/VendorFormModal';
import Badge from '../../components/Badge';
import DataTable, { CellMain } from '../../components/ui/DataTable';
import { COLORS, colorFor } from '../../theme';

export const STATUS_STYLE = {
  ACTIVE: { color: COLORS.ok, bg: COLORS.okBg },
  INACTIVE: { color: COLORS.grey, bg: COLORS.greyBg },
  BLOCKED: { color: COLORS.danger, bg: COLORS.dangerBg },
};
const TONE = { ACTIVE: 'ok', INACTIVE: 'grey', BLOCKED: 'danger' };
const initial = (t = '') => t.trim().charAt(0).toUpperCase();
const cap = (t = '') => t.charAt(0) + t.slice(1).toLowerCase();

export default function VendorListScreen({ navigation, route }) {
  const { can } = useAuth();
  const { toast } = useUi();
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const dSearch = useDebounce(search, 400);
  const list = usePagedList('/vendors', { search: dSearch || undefined });

  useEffect(() => {
    if (route.params?.openAdd) { setShowForm(true); navigation.setParams({ openAdd: undefined }); }
  }, [route.params?.openAdd]); // eslint-disable-line

  const first = useRef(true);
  useFocusEffect(useCallback(() => {
    if (first.current) { first.current = false; return; }
    list.silentReload();
  }, [list.silentReload]));

  const statusBadge = (it) => <Badge key="s" tone={TONE[it.status] || 'grey'} text={cap(it.status || '')} />;
  const columns = [
    { key: 'vendor_name', title: 'Vendor', flex: 2, render: (it) => <CellMain letter={initial(it.vendor_name)} color={colorFor(it.vendor_name)} title={it.vendor_name} sub={it.vendor_code} /> },
    { key: 'contact_person', title: 'Contact person', flex: 1.3 },
    { key: 'mobile', title: 'Mobile', flex: 1, mono: true },
    { key: 'city', title: 'City', flex: 1 },
    { key: 'status', title: 'Status', flex: 0.8, render: statusBadge },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <PageToolbar icon="store" title="Vendors" desc={`${list.total} vendor${list.total === 1 ? '' : 's'} you buy from`} search={search} onSearch={setSearch}
        placeholder="Search name / code / mobile" addLabel="Add Vendor" onAdd={can('vendor', 'create') ? () => setShowForm(true) : null} />

      <DataTable columns={columns} data={list.items} noun="vendor" total={list.total}
        loading={list.loading} error={list.error} onRetry={list.reload}
        refreshing={list.refreshing} onRefresh={list.refresh} onEndReached={list.loadMore} loadingMore={list.loadingMore} hasMore={list.hasMore}
        onRowPress={(it) => navigation.navigate('VendorDetail', { id: it.id })} dimRow={(it) => it.status !== 'ACTIVE'}
        emptyIcon="store-outline" emptyTitle="No vendors found" emptyMessage={search ? 'Try another name, code or mobile.' : 'Add the suppliers you buy from.'}
        card={(it) => ({
          letter: initial(it.vendor_name), color: colorFor(it.vendor_name), title: it.vendor_name, subtitle: it.vendor_code,
          right: statusBadge(it),
          meta: [it.contact_person && { icon: 'account-outline', text: it.contact_person }, it.mobile && { icon: 'phone-outline', text: it.mobile },
            it.city && { icon: 'map-marker-outline', text: it.city }],
        })} />

      <VendorFormModal visible={showForm} onDismiss={() => setShowForm(false)}
        onSaved={() => { setShowForm(false); list.reload(); toast('Vendor added'); }} />
    </View>
  );
}
