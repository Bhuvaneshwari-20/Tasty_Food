import React, { useMemo, useState } from 'react';
import { View, ScrollView, Pressable, RefreshControl, StyleSheet } from 'react-native';
import { Text, ActivityIndicator, Button } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import Badge from '../Badge';
import EmptyView from '../EmptyView';
import useLayout from '../../hooks/useLayout';
import { RESULT_TONE, label } from '../LabTestModal';
import { COLORS, fmt } from '../../theme';

const APPROVAL_TONE = { PENDING: 'warn', WAITING_APPROVAL: 'info', APPROVED: 'ok', REJECTED: 'danger' };
const TONE_COLOR = { ok: COLORS.ok, danger: COLORS.danger, warn: COLORS.warn };
const dmy = (t) => String(t || '').split('-').reverse().join('-');
const isDone = (t) => t.result === 'PASS';

// Purchase > Raw Material Lab Test, indent wise: one block per indent, inside it one card per material (= its lab test). Tap a card to open the test.
// list = usePagedList of /lab-tests?by_indent=1 (the tests of an indent come together). filtered = a filter or search is on, so "2 / 5 passed" would be wrong: the count shown is just the tests found
export default function RawTestsByIndent({ list, filtered, onOpen }) {
  const { pad } = useLayout();
  const [fold, setFold] = useState({});   // indent -> true / false, once tapped. Not tapped: open while a material still has to pass
  const groups = useMemo(() => {
    const m = new Map();
    list.items.forEach((t) => { const k = t.indent_id || `test-${t.id}`; if (!m.has(k)) m.set(k, { key: k, head: t, tests: [] }); m.get(k).tests.push(t); });
    return [...m.values()];
  }, [list.items]);

  if (list.loading && !list.items.length) return <ActivityIndicator color={COLORS.primary} style={{ margin: 40 }} />;
  if (list.error && !list.items.length) return <EmptyView error={list.error} onRetry={list.reload} />;
  return (
    <ScrollView contentContainerStyle={{ padding: pad, paddingTop: 10, paddingBottom: 60 }} refreshControl={<RefreshControl refreshing={!!list.refreshing} onRefresh={list.refresh} />}>
      {!groups.length && <EmptyView icon="flask-outline" title={filtered ? 'No matching lab tests' : 'No lab tests'} message={filtered ? 'Change the filter or the search.' : 'A test is created automatically when a raw material Purchase Order is approved.'} />}
      {groups.map(({ key, head, tests }) => {
        const done = tests.filter(isDone).length;
        const open = fold[key] === undefined ? (filtered || done < tests.length || key === groups[0].key) : !fold[key];
        const name = head.indent_no || 'No indent';
        return (
          <View key={key} style={s.block}>
            <Pressable onPress={() => setFold((p) => ({ ...p, [key]: open }))} accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={`${open ? 'Hide' : 'Show'} the materials of ${name}`}
              style={({ hovered }) => [s.head, hovered && { backgroundColor: COLORS.greyBg }]}>
              <View style={s.icon}><MCI name="clipboard-text-outline" size={22} color={COLORS.primary} /></View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.title} numberOfLines={1}>{name}</Text>
                <Text style={s.sub} numberOfLines={1}>{tests.map((t) => t.material_name || t.material_description || '-').join(', ')}</Text>
                {!filtered && (
                  <View style={s.track}>
                    {tests.map((t) => <View key={t.id} style={[s.seg, { backgroundColor: TONE_COLOR[RESULT_TONE[t.result]] || COLORS.border }]} />)}
                  </View>
                )}
              </View>
              <View style={s.right}>
                <Text style={[s.count, { color: filtered ? COLORS.text : done === tests.length ? COLORS.ok : COLORS.warn }]}>{filtered ? tests.length : `${done} / ${tests.length}`}</Text>
                <Text style={s.sub}>{filtered ? 'found' : 'passed'}</Text>
              </View>
              <MCI name={open ? 'chevron-up' : 'chevron-down'} size={24} color={COLORS.grey} />
            </Pressable>
            {open && (
              <View style={s.cards}>
                {tests.map((t) => {
                  const color = TONE_COLOR[RESULT_TONE[t.result]] || COLORS.grey;
                  const qty = t.po_ordered_qty === null || t.po_ordered_qty === undefined ? t.tested_qty : t.po_ordered_qty;
                  return (
                    <Pressable key={t.id} onPress={() => onOpen(t.id)} accessibilityRole="button" accessibilityLabel={`Open the test of ${t.material_name || t.test_no}`}
                      style={({ hovered, pressed }) => [s.row, (hovered || pressed) && { backgroundColor: COLORS.primarySoft }]}>
                      <View style={[s.dot, { backgroundColor: color }]} />
                      <View style={s.main}>
                        <Text style={s.mat} numberOfLines={2}>{t.material_name || t.material_description || '-'}</Text>
                        <Text style={s.sub}>{`${t.test_no}${t.attempt_no > 1 ? `, attempt ${t.attempt_no}` : ''}`}</Text>
                      </View>
                      <View style={s.fact}><Text style={s.factL}>Ordered</Text><Text style={s.factV}>{qty === null || qty === undefined ? '-' : `${fmt(qty)} ${t.po_unit || ''}`}</Text></View>
                      <View style={s.fact}><Text style={s.factL}>PO date</Text><Text style={s.factV}>{dmy(t.po_date) || '-'}</Text></View>
                      <View style={s.badges}>
                        <Badge tone={RESULT_TONE[t.result]} text={label(t.result)} />
                        {t.submit_state !== null && t.submit_state !== undefined && !!t.approval_text
                          ? <Badge tone={APPROVAL_TONE[t.approval_status]} text={t.approval_text} /> : null}
                      </View>
                      <MCI name="chevron-right" size={20} color={COLORS.primary} />
                    </Pressable>
                  );
                })}
              </View>
            )}
          </View>
        );
      })}
      {list.hasMore && <Button mode="outlined" onPress={list.loadMore} loading={list.loadingMore} textColor={COLORS.primary} style={{ alignSelf: 'center', borderRadius: 10 }}>Load more</Button>}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  block: { backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: 16, marginBottom: 14, overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'center', padding: 14, backgroundColor: COLORS.surface2 },
  icon: { width: 44, height: 44, borderRadius: 12, marginRight: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.primarySoft },
  title: { fontSize: 16.5, fontWeight: '800', color: COLORS.text },
  sub: { fontSize: 12.5, fontWeight: '600', color: COLORS.grey, marginTop: 1 },
  right: { alignItems: 'flex-end', marginHorizontal: 12 },
  count: { fontSize: 17, fontWeight: '800', fontVariant: ['tabular-nums'] },
  track: { flexDirection: 'row', gap: 3, marginTop: 8, maxWidth: 260 },
  seg: { flex: 1, height: 5, borderRadius: 3 },
  cards: { borderTopWidth: 1, borderTopColor: COLORS.line },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  dot: { width: 10, height: 10, borderRadius: 5 },
  main: { flexGrow: 1, flexBasis: 180 },
  mat: { fontSize: 15.5, fontWeight: '800', color: COLORS.text },
  fact: { width: 110 },
  factL: { fontSize: 11.5, fontWeight: '600', color: COLORS.grey },
  factV: { fontSize: 14, fontWeight: '800', color: COLORS.text, marginTop: 1 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, minWidth: 190, justifyContent: 'flex-end' },
});