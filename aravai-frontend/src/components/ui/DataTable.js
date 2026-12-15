import React, { useMemo, useState } from 'react';
import { View, FlatList, Pressable, RefreshControl, StyleSheet } from 'react-native';
import { Text, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import useLayout from '../../hooks/useLayout';
import LoadingView from '../LoadingView';
import EmptyView from '../EmptyView';
import FadeIn from '../FadeIn';
import TableExport from './TableExport';
import { COLORS, FONT, SHADOW } from '../../theme';

// ================================================================================================
// One list, two faces:
//   desktop / wide  -> real table: sticky header, sortable columns, hover rows, footer with count
//   phone / narrow  -> app-style cards built from `card(item)` (or from the columns when no card is given)
//
// columns: [{ key, title, flex = 1, width, align: 'left'|'right'|'center', render(item, i) -> string|number|node,
//             sort: (item) => value | false, strong: true (bold text) , mono: true (tabular numbers),
//             optional: true (hidden when the table is narrower than 1000px) | hideBelow: px }]
// card(item) -> { icon, letter, color, title, subtitle, right, rightSub, meta: [string | {icon, text}], badges: [node], dim }
// ================================================================================================

const isPrimitive = (v) => typeof v === 'string' || typeof v === 'number';
const cellValue = (col, item, i) => (col.render ? col.render(item, i) : item[col.key]);

function Cell({ col, item, i }) {
  const v = cellValue(col, item, i);
  const style = [s.cell, col.width ? { width: col.width, flexGrow: 0, flexShrink: 0 } : { flex: col.flex || 1 }, col.align === 'right' && s.right, col.align === 'center' && s.center];
  if (v === null || v === undefined || v === '') return <View style={style}><Text style={s.dash}>—</Text></View>;
  return (
    <View style={style}>
      {isPrimitive(v)
        ? <Text style={[s.td, col.strong && s.tdStrong, col.mono && s.mono, col.align === 'right' && { textAlign: 'right' }, col.color && { color: col.color(item) }]} numberOfLines={col.lines || 2}>{v}</Text>
        : v}
    </View>
  );
}

function Row({ columns, item, i, onPress, dim }) {
  const inner = (hovered) => (
    <View style={[s.row, hovered && s.rowHover, dim && { opacity: 0.55 }]}>
      {columns.map((c) => <Cell key={c.key} col={c} item={item} i={i} />)}
      {!!onPress && <View style={s.chev}><MCI name="chevron-right" size={18} color={hovered ? COLORS.primary : COLORS.greyLight} /></View>}
    </View>
  );
  if (!onPress) return inner(false);
  return (
    <Pressable onPress={() => onPress(item)} accessibilityRole="button">
      {({ hovered }) => inner(hovered)}
    </Pressable>
  );
}

// ---------- phone card ----------
export function ListCard({ spec, onPress, index = 0 }) {
  const { icon, letter, color = COLORS.primary, title, subtitle, right, rightSub, meta = [], badges = [], dim } = spec;
  const body = (pressed) => (
    <View style={[s.card, SHADOW.sm, dim && { opacity: 0.6 }, pressed && { transform: [{ scale: 0.985 }], backgroundColor: COLORS.surface2 }]}>
      <View style={s.cardTop}>
        {(!!icon || !!letter) && (
          <View style={[s.tile, { backgroundColor: `${color}12`, borderColor: `${color}24` }]}>
            {letter ? <Text style={[s.letter, { color }]}>{letter}</Text> : <MCI name={icon} size={21} color={color} />}
          </View>
        )}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.cTitle} numberOfLines={2}>{title}</Text>
          {!!subtitle && <Text style={s.cSub} numberOfLines={2}>{subtitle}</Text>}
        </View>
        {(right !== undefined && right !== null && right !== '') && (
          <View style={{ alignItems: 'flex-end', marginLeft: 10, maxWidth: '45%' }}>
            {isPrimitive(right) ? <Text style={s.cRight} numberOfLines={1}>{right}</Text> : right}
            {!!rightSub && <Text style={s.cRightSub} numberOfLines={1}>{rightSub}</Text>}
          </View>
        )}
      </View>
      {meta.filter(Boolean).length > 0 && (
        <View style={s.meta}>
          {meta.filter(Boolean).map((m, k) => {
            const o = typeof m === 'object' && !React.isValidElement(m) ? m : { text: m };
            if (React.isValidElement(m)) return <View key={k} style={{ marginTop: 4 }}>{m}</View>;
            return (
              <View key={k} style={s.metaLine}>
                {!!o.icon && <MCI name={o.icon} size={14} color={COLORS.greyLight} style={{ marginRight: 6 }} />}
                <Text style={[s.metaText, o.color && { color: o.color }]} numberOfLines={o.lines || 1}>{o.text}</Text>
              </View>
            );
          })}
        </View>
      )}
      {badges.filter(Boolean).length > 0 && <View style={s.badges}>{badges.filter(Boolean).map((b, k) => <View key={k} style={{ marginRight: 6, marginTop: 6 }}>{b}</View>)}</View>}
    </View>
  );
  return (
    <FadeIn delay={Math.min(index, 8) * 30} from={10}>
      {onPress ? <Pressable onPress={onPress}>{({ pressed }) => body(pressed)}</Pressable> : body(false)}
    </FadeIn>
  );
}

// card made from the columns when the screen gives none: first column = title, second = subtitle, rest = "Label: value"
const autoCard = (columns, item) => {
  const [a, b, ...rest] = columns;
  const text = (c) => { const v = cellValue(c, item); return isPrimitive(v) ? String(v) : null; };
  return {
    title: text(a) || '', subtitle: b ? text(b) : '',
    meta: rest.map((c) => { const v = text(c); return v ? `${c.title}: ${v}` : null; }).filter(Boolean),
    badges: rest.map((c) => { const v = cellValue(c, item); return v && !isPrimitive(v) ? v : null; }).filter(Boolean),
  };
};

export default function DataTable({
  columns, data, keyExtractor = (i) => String(i.id), onRowPress, dimRow, card,
  loading, error, onRetry, emptyIcon, emptyTitle = 'Nothing here yet', emptyMessage, emptyAction, onEmptyAction,
  refreshing, onRefresh, onEndReached, loadingMore, hasMore, total, noun = 'record', nounPlural, breakpoint = 760, header, footer,
  exportable = true, exportTitle,
}) {
  const { width, pad, isWide, contentWidth } = useLayout();
  const asTable = (isWide ? contentWidth : width) >= breakpoint;
  const [sort, setSort] = useState(null); // { key, dir }

  const rows = useMemo(() => {
    if (!sort) return data;
    const col = columns.find((c) => c.key === sort.key);
    if (!col) return data;
    const val = (it) => { const v = col.sort ? col.sort(it) : (isPrimitive(it[col.key]) ? it[col.key] : cellValue(col, it)); return typeof v === 'string' && v !== '' && !Number.isNaN(Number(v)) ? Number(v) : v; };
    return [...data].sort((x, y) => {
      const a = val(x); const b = val(y);
      if (a === b) return 0;
      if (a === null || a === undefined) return 1;
      if (b === null || b === undefined) return -1;
      return (a > b ? 1 : -1) * (sort.dir === 'asc' ? 1 : -1);
    });
  }, [data, sort, columns]);

  const exportCols = columns; // every column, before narrow screens drop the optional ones

  if (loading) return <LoadingView />;
  if (error && !data.length) return <EmptyView error={error} onRetry={onRetry} />;

  const empty = <EmptyView icon={emptyIcon} title={emptyTitle} message={emptyMessage} action={emptyAction} onAction={onEmptyAction} />;
  const refresh = onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} colors={[COLORS.primary]} /> : undefined;
  const more = loadingMore ? <ActivityIndicator style={{ margin: 16 }} color={COLORS.primary} /> : null;

  const many = nounPlural || (/(s|x|ch|sh)$/i.test(noun) ? `${noun}es` : /[^aeiou]y$/i.test(noun) ? `${noun.slice(0, -1)}ies` : `${noun}s`);
  // Columns / Excel / PDF of the rows on the screen (web)
  const bar = exportable
    ? <TableExport columns={exportCols} rows={rows} source={data} hasMore={!!hasMore} noun={noun} plural={many} exportTitle={exportTitle} />
    : null;

  if (!asTable) {
    return (
      <FlatList data={rows} keyExtractor={keyExtractor}
        contentContainerStyle={{ paddingHorizontal: pad, paddingTop: 8, paddingBottom: 130 }}
        ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
        refreshControl={refresh} onEndReached={onEndReached} onEndReachedThreshold={0.4}
        ListHeaderComponent={<>{header}{bar}</>} ListEmptyComponent={empty}
        ListFooterComponent={<>{more}{footer}</>}
        renderItem={({ item, index }) => (
          <ListCard index={index} spec={{ dim: dimRow ? dimRow(item) : false, ...(card ? card(item) : autoCard(columns, item)) }}
            onPress={onRowPress ? () => onRowPress(item) : undefined} />
        )} />
    );
  }

  // narrow tables drop secondary columns: `optional: true` (below 1000px) or `hideBelow: <px>`
  const tableW = isWide ? contentWidth : width;
  columns = columns.filter((c) => !(c.optional && tableW < 1000) && !(c.hideBelow && tableW < c.hideBelow)); // eslint-disable-line no-param-reassign

  const toggleSort = (c) => {
    if (c.sort === false) return;
    setSort((cur) => (cur?.key !== c.key ? { key: c.key, dir: 'asc' } : cur.dir === 'asc' ? { key: c.key, dir: 'desc' } : null));
  };
  const shown = rows.length;

  return (
    <View style={{ flex: 1, paddingHorizontal: pad, paddingTop: 14, paddingBottom: pad }}>
      {header}
      {bar}
      <FadeIn from={8} style={[s.table, SHADOW.sm]}>
        <View style={s.head}>
          {columns.map((c) => {
            const on = sort?.key === c.key;
            return (
              <Pressable key={c.key} onPress={() => toggleSort(c)} disabled={c.sort === false}
                style={[s.th, c.width ? { width: c.width, flexGrow: 0, flexShrink: 0 } : { flex: c.flex || 1 }, c.align === 'right' && s.right, c.align === 'center' && s.center]}>
                {({ hovered }) => (
                  <View style={[s.thInner, c.align === 'right' && { justifyContent: 'flex-end' }, c.align === 'center' && { justifyContent: 'center' }]}>
                    <Text style={[s.thText, (on || hovered) && c.sort !== false && { color: COLORS.text }]} numberOfLines={1}>{c.title}</Text>
                    {c.sort !== false && (on || hovered) && (
                      <MCI name={on ? (sort.dir === 'asc' ? 'arrow-up' : 'arrow-down') : 'swap-vertical'} size={13} color={on ? COLORS.primary : COLORS.greyLight} style={{ marginLeft: 4 }} />
                    )}
                  </View>
                )}
              </Pressable>
            );
          })}
          {!!onRowPress && <View style={s.chev} />}
        </View>
        <FlatList data={rows} keyExtractor={keyExtractor} style={{ flex: 1 }}
          refreshControl={refresh} onEndReached={onEndReached} onEndReachedThreshold={0.5}
          ListEmptyComponent={empty} ListFooterComponent={more}
          renderItem={({ item, index }) => <Row columns={columns} item={item} i={index} onPress={onRowPress} dim={dimRow ? dimRow(item) : false} />} />
        <View style={s.foot}>
          <Text style={s.footText}>
            {total !== undefined && total !== null ? `Showing ${shown} of ${total} ${total === 1 ? noun : many}` : `${shown} ${shown === 1 ? noun : many}`}
          </Text>
          <View style={{ flex: 1 }} />
          {footer}
          {!!hasMore && !!onEndReached && (
            <Pressable onPress={onEndReached} style={({ hovered }) => [s.moreBtn, hovered && { backgroundColor: COLORS.greyBg }]}>
              <Text style={s.moreText}>Load more</Text><MCI name="chevron-down" size={16} color={COLORS.textSoft} />
            </Pressable>
          )}
        </View>
      </FadeIn>
    </View>
  );
}

// small helpers for cells
export const CellMain = ({ title, sub, icon, color = COLORS.primary, letter }) => {
  const { isWide, contentWidth } = useLayout();
  const roomy = isWide && contentWidth >= 900;   // narrow tables: no icon tile, the number / name gets the room
  return (
  <View style={{ flexDirection: 'row', alignItems: 'center', minWidth: 0 }}>
    {roomy && (!!icon || !!letter) && (
      <View style={[s.cellTile, { backgroundColor: `${color}12`, borderColor: `${color}24` }]}>
        {letter ? <Text style={{ fontWeight: '800', color, fontSize: 13.5 }}>{letter}</Text> : <MCI name={icon} size={17} color={color} />}
      </View>
    )}
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={s.tdStrong} numberOfLines={1}>{title}</Text>
      {!!sub && <Text style={s.tdSub} numberOfLines={1}>{sub}</Text>}
    </View>
  </View>
  );
};
export const CellSub = ({ text, sub, align }) => (
  <View style={{ minWidth: 0, alignItems: align === 'right' ? 'flex-end' : 'flex-start' }}>
    <Text style={[s.td, align === 'right' && { textAlign: 'right' }]} numberOfLines={1}>{text}</Text>
    {!!sub && <Text style={[s.tdSub, align === 'right' && { textAlign: 'right' }]} numberOfLines={1}>{sub}</Text>}
  </View>
);

const s = StyleSheet.create({
  table: { flex: 1, backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: COLORS.border, overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'center', minHeight: 42, paddingHorizontal: 12, backgroundColor: COLORS.surface2, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  th: { paddingHorizontal: 8, paddingVertical: 10 },
  thInner: { flexDirection: 'row', alignItems: 'center' },
  thText: { fontSize: 11.5, fontWeight: '700', color: COLORS.grey, letterSpacing: 0.5, textTransform: 'uppercase' },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 58, paddingHorizontal: 12, borderBottomWidth: 1, borderBottomColor: COLORS.line, backgroundColor: '#fff' },
  rowHover: { backgroundColor: '#FBF8F4' },
  cell: { paddingHorizontal: 8, paddingVertical: 9, justifyContent: 'center', minWidth: 0 },
  right: { alignItems: 'flex-end' },
  center: { alignItems: 'center' },
  td: { fontSize: 13.5, color: COLORS.textSoft, fontWeight: '500' },
  tdStrong: { fontSize: 13.5, color: COLORS.text, fontWeight: '700' },
  tdSub: { fontSize: 12, color: COLORS.grey, fontWeight: '500', marginTop: 2 },
  mono: { fontVariant: ['tabular-nums'] },
  dash: { color: COLORS.greyLight },
  chev: { width: 26, alignItems: 'center' },
  cellTile: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginRight: 11, borderWidth: 1 },
  foot: { flexDirection: 'row', alignItems: 'center', minHeight: 46, paddingHorizontal: 18, borderTopWidth: 1, borderTopColor: COLORS.line, backgroundColor: COLORS.surface2 },
  footText: { fontSize: 12.5, color: COLORS.grey, fontWeight: '500' },
  moreBtn: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, height: 32, borderRadius: 8, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#fff', marginLeft: 10 },
  moreText: { fontSize: 13, fontWeight: '600', color: COLORS.textSoft, marginRight: 4 },
  // card
  card: { backgroundColor: '#fff', borderRadius: 16, padding: 14, borderWidth: 1, borderColor: COLORS.border },
  cardTop: { flexDirection: 'row', alignItems: 'flex-start' },
  tile: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginRight: 12, borderWidth: 1 },
  letter: { fontFamily: FONT.display, fontSize: 17, fontWeight: '800' },
  cTitle: { fontSize: 15.5, fontWeight: '700', color: COLORS.text, letterSpacing: -0.1 },
  cSub: { fontSize: 13, color: COLORS.grey, fontWeight: '500', marginTop: 2 },
  cRight: { fontSize: 15, fontWeight: '800', color: COLORS.text, fontVariant: ['tabular-nums'] },
  cRightSub: { fontSize: 11.5, color: COLORS.grey, fontWeight: '500', marginTop: 2 },
  meta: { marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: COLORS.line },
  metaLine: { flexDirection: 'row', alignItems: 'center', marginTop: 3 },
  metaText: { flex: 1, fontSize: 13, color: COLORS.textSoft, fontWeight: '500' },
  badges: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 4 },
});
