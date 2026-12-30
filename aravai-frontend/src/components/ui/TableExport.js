// Columns / Excel / PDF pills shown above every DataTable (web). Excel / PDF hold exactly what the table shows
// (search, filters and sort applied; every page of a long list), with the columns the user ticked in "Columns".
// The ticked columns are remembered on this computer. Excel = real .xlsx, PDF = print dialog -> "Save as PDF".
import React, { useContext, useEffect, useMemo, useState } from 'react';
import { Platform, View, Pressable, Modal, ScrollView, StyleSheet } from 'react-native';
import { Text, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { NavigationRouteContext } from '@react-navigation/native';
import api, { errMsg } from '../../api';
import { pagedSource } from '../../exportData';
import { downloadXlsx } from '../../xlsx';
import { printSheets } from '../../registerPrint';
import { storage } from '../../storage';
import { whereIs } from '../../menu';
import { useUi } from '../../ui';
import { COLORS, FONT } from '../../theme';

const isPrim = (v) => typeof v === 'string' || typeof v === 'number';

// the text of a cell: a plain value, or the words inside a cell made of components (CellMain, CellSub, Badge, Text ...)
export function nodeText(n) {
  if (n === null || n === undefined || typeof n === 'boolean') return '';
  if (isPrim(n)) return String(n);
  if (Array.isArray(n)) return n.map(nodeText).filter(Boolean).join(n.every(isPrim) ? '' : ' '); // {'₹'}{amount} stays together
  if (React.isValidElement(n)) {
    const p = n.props || {};
    const own = ['title', 'text', 'label', 'sub'].map((k) => p[k]).filter(isPrim).map(String);
    return [...own, nodeText(p.children)].filter(Boolean).join(' · ');
  }
  return '';
}

// A column may say `exportText: (item) => string` (or `export: false` to stay out of the files).
export function cellText(col, item, i) {
  try {
    if (col.exportText) return String(col.exportText(item, i) ?? '');
    const v = col.render ? col.render(item, i) : item[col.key];
    let t = nodeText(v);
    if (!t && col.render && isPrim(item[col.key])) t = String(item[col.key]); // a status badge etc.: use the field itself
    return t.trim() === '—' ? '' : t.trim();
  } catch (e) { return ''; }
}

const excelValue = (v) => (typeof v === 'string' && /^-?(0|[1-9]\d{0,11})(\.\d+)?$/.test(v) ? Number(v) : v);
const cap = (s) => String(s || '').charAt(0).toUpperCase() + String(s || '').slice(1);

// a long list loads 20 rows at a time: the file needs all of them
async function fetchAll(src) {
  const out = []; let page = 1; let pages = 1;
  do {
    const d = (await api.get(src.path, { params: { ...src.params, page, limit: 100 } })).data.data;
    out.push(...d.items); pages = d.total_pages || 1; page += 1;
  } while (page <= pages && page <= 300);
  return out;
}

export default function TableExport({ columns, rows, source, hasMore, noun, plural, exportTitle }) {
  const { toast } = useUi();
  const route = useContext(NavigationRouteContext);
  const defs = useMemo(() => columns.filter((c) => c.title && c.export !== false), [columns]);
  const [hidden, setHidden] = useState([]);
  const [picker, setPicker] = useState(false);
  const [busy, setBusy] = useState('');
  const store = `export.cols.${route?.name || 'page'}.${noun}`;

  useEffect(() => {
    let gone = false;
    Promise.resolve(storage.get(store)).then((raw) => { if (!gone && raw) setHidden(JSON.parse(raw)); }).catch(() => undefined);
    return () => { gone = true; };
  }, [store]);
  const saveHidden = (next) => { setHidden(next); Promise.resolve(storage.set(store, JSON.stringify(next))).catch(() => undefined); };
  const toggle = (t) => saveHidden(hidden.includes(t) ? hidden.filter((x) => x !== t) : [...hidden, t]);

  if (Platform.OS !== 'web' || !defs.length) return null;

  const menu = route ? whereIs(route.name, route.params?.tab).item?.label : '';
  const title = exportTitle || (menu && menu.toLowerCase() !== plural.toLowerCase() ? `${menu} - ${cap(plural)}` : menu || cap(plural));
  const shownCount = defs.filter((c) => !hidden.includes(c.title)).length;

  const run = async (kind) => {
    const keep = defs.filter((c) => !hidden.includes(c.title));
    if (!keep.length) { toast('Choose at least one column.'); return; }
    setBusy(kind);
    try {
      const src = hasMore ? pagedSource(source) : null;
      const all = src ? await fetchAll(src) : rows;
      if (!all.length) { toast(`No ${plural} to download.`); return; }
      const table = all.map((it, i) => keep.map((c) => cellText(c, it, i)));
      const used = keep.map((_, ci) => table.some((r) => r[ci] !== ''));
      const sheet = {
        name: title,
        head: keep.filter((_, i) => used[i]).map((c) => c.title),
        rows: table.map((r) => r.filter((_, i) => used[i]).map((v) => (kind === 'xlsx' ? excelValue(v) : v))),
      };
      const file = `${title} ${new Date().toISOString().slice(0, 10)}`;
      if (kind === 'xlsx') downloadXlsx(file, [sheet]); else printSheets(file, title, [sheet]);
      if (hasMore && !src) toast(`Only the ${all.length} rows loaded on the screen are in the file. Scroll to load more first.`);
    } catch (e) { toast(errMsg(e)); }
    setBusy('');
  };

  const pill = (icon, label, onPress, loading) => (
    <Pressable onPress={onPress} disabled={!!busy} accessibilityRole="button" accessibilityLabel={label}
      style={({ hovered, pressed }) => [s.pill, hovered && s.pillHover, pressed && { opacity: 0.8 }]}>
      {loading ? <ActivityIndicator size={14} color={COLORS.primary} /> : <MCI name={icon} size={16} color={COLORS.primary} />}
      <Text style={s.pillText}>{label}</Text>
    </Pressable>
  );

  return (
    <View style={s.bar}>
      {pill('table-column', shownCount < defs.length ? `Columns ${shownCount}/${defs.length}` : 'Columns', () => setPicker(true))}
      {pill('file-excel-outline', 'Excel', () => run('xlsx'), busy === 'xlsx')}
      {pill('file-pdf-box', 'PDF', () => run('pdf'), busy === 'pdf')}

      <Modal visible={picker} transparent animationType="fade" onRequestClose={() => setPicker(false)}>
        <Pressable style={s.backdrop} onPress={() => setPicker(false)}>
          <Pressable style={s.sheet} onPress={() => {}}>
            <View style={s.sheetHead}>
              <Text style={s.sheetTitle}>Columns</Text>
              <Pressable onPress={() => saveHidden([])} hitSlop={8}><Text style={s.link}>Select all</Text></Pressable>
              <Pressable onPress={() => setPicker(false)} hitSlop={8} accessibilityLabel="Close" style={{ marginLeft: 14 }}>
                <MCI name="close" size={20} color={COLORS.text} />
              </Pressable>
            </View>
            <Text style={s.hint}>Tick the columns for the Excel and the PDF · {shownCount} of {defs.length} chosen</Text>
            <ScrollView style={{ maxHeight: 420 }}>
              {defs.map((c) => {
                const on = !hidden.includes(c.title);
                return (
                  <Pressable key={c.key} onPress={() => toggle(c.title)} accessibilityRole="checkbox" accessibilityState={{ checked: on }} style={s.pRow}>
                    <MCI name={on ? 'checkbox-marked' : 'checkbox-blank-outline'} size={21} color={on ? COLORS.primary : COLORS.greyLight} />
                    <Text style={[s.pText, !on && { color: COLORS.grey }]}>{c.title}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
            <Pressable onPress={() => setPicker(false)} style={s.done}><Text style={s.doneText}>Done</Text></Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'wrap', marginBottom: 10 },
  // rounded chip look, like the filter chips
  pill: { flexDirection: 'row', alignItems: 'center', height: 34, paddingHorizontal: 14, marginLeft: 8, borderRadius: 999, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface },
  pillHover: { backgroundColor: COLORS.primarySoft, borderColor: COLORS.primary100 },
  pillText: { marginLeft: 6, fontSize: 13, fontWeight: '600', color: COLORS.text },
  backdrop: { flex: 1, backgroundColor: 'rgba(23,17,14,0.5)', alignItems: 'center', justifyContent: 'center', padding: 16 },
  sheet: { width: '100%', maxWidth: 420, backgroundColor: '#fff', borderRadius: 16, padding: 16 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', marginBottom: 4 },
  sheetTitle: { flex: 1, fontFamily: FONT.display, fontSize: 17, fontWeight: '800', color: COLORS.text },
  link: { color: COLORS.primary, fontWeight: '700', fontSize: 13 },
  hint: { fontSize: 12, color: COLORS.grey, marginBottom: 8 },
  pRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  pText: { marginLeft: 10, fontSize: 14, color: COLORS.text },
  done: { marginTop: 14, height: 42, borderRadius: 10, backgroundColor: COLORS.primary, alignItems: 'center', justifyContent: 'center' },
  doneText: { color: '#fff', fontWeight: '800' },
});
