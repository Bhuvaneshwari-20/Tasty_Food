import React, { useEffect, useRef, useState } from 'react';
import { View, ScrollView, Pressable, TextInput, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import useLayout from '../../hooks/useLayout';
import { COLORS } from '../../theme';

// Type to find a product: the list opens below the box and gets shorter while typing. Enter takes the first one.
// products: [{ id, name, grams: [text], codes: text }]
export default function ProductSearch({ products, value, onChange }) {
  const { isPhone } = useLayout();
  const input = useRef(null);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const picked = products.find((p) => p.id === value);
  useEffect(() => { setOpen(false); setQ(''); }, [value]);

  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const list = products.filter((p) => { const t = `${p.name} ${p.codes}`.toLowerCase(); return words.every((w) => t.includes(w)); });
  const close = () => { setOpen(false); setQ(''); if (input.current) input.current.blur(); };
  const pick = (p) => { close(); onChange(p.id); };

  return (
    <View>
      <View style={[s.box, open && s.boxOn]}>
        <MCI name="magnify" size={24} color={open ? COLORS.primary : COLORS.grey} />
        <TextInput ref={input} value={open ? q : picked ? picked.name : ''} onFocus={() => { setQ(''); setOpen(true); }} onChangeText={(t) => { setQ(t); setOpen(true); }}
          onSubmitEditing={() => { if (open && words.length && list.length) pick(list[0]); }} blurOnSubmit={false} onKeyPress={(e) => { if (e.nativeEvent.key === 'Escape') close(); }}
          placeholder={picked ? picked.name : 'Type the product name'} placeholderTextColor={COLORS.grey} accessibilityLabel="Search product" autoCorrect={false} style={s.input} />
        <Pressable onPress={() => (open ? close() : input.current && input.current.focus())} accessibilityRole="button" accessibilityLabel={open ? 'Close the product list' : 'Open the product list'} style={s.end}>
          <MCI name={open ? 'close' : 'chevron-down'} size={22} color={COLORS.grey} />
        </Pressable>
      </View>
      {open && (
        <View style={s.panel}>
          <Text style={s.count}>{words.length ? `${list.length} product${list.length === 1 ? '' : 's'} found` : `All products (${list.length})`}</Text>
          <ScrollView style={{ maxHeight: 340 }} nestedScrollEnabled keyboardShouldPersistTaps="handled" contentContainerStyle={s.tiles}>
            {list.map((p, i) => (
              <Pressable key={p.id} onPress={() => pick(p)} accessibilityRole="button" accessibilityLabel={`Product ${p.name}`}
                style={({ hovered, pressed }) => [s.tile, isPhone && { flexBasis: '100%' }, ((words.length && i === 0) || hovered || pressed) && s.tileOn, p.id === value && s.tilePicked]}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.name} numberOfLines={2}>{p.name}</Text>
                  <Text style={s.sub}>{`${p.grams.length} gram size${p.grams.length === 1 ? '' : 's'}`}</Text>
                </View>
                {p.id === value && <MCI name="check-circle" size={20} color={COLORS.primary} />}
              </Pressable>
            ))}
            {!list.length && <Text style={s.none}>{`No product matches "${q.trim()}"`}</Text>}
          </ScrollView>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  box: { flexDirection: 'row', alignItems: 'center', height: 56, borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 12, backgroundColor: COLORS.surface, paddingLeft: 14 },
  boxOn: { borderColor: COLORS.primary },
  input: { flex: 1, minWidth: 0, height: '100%', marginLeft: 10, fontSize: 17, fontWeight: '700', color: COLORS.text, outlineStyle: 'none' },
  end: { width: 48, height: '100%', alignItems: 'center', justifyContent: 'center' },
  panel: { marginTop: 8, borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, backgroundColor: COLORS.surface, padding: 10 },
  count: { fontSize: 12.5, fontWeight: '700', color: COLORS.grey, marginLeft: 4, marginBottom: 6 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap' },
  tile: { flexGrow: 1, flexBasis: 260, minHeight: 60, margin: 4, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: COLORS.line, borderRadius: 10, backgroundColor: COLORS.surface2, paddingHorizontal: 14, paddingVertical: 10 },
  tileOn: { borderColor: COLORS.primary, backgroundColor: COLORS.primarySoft },
  tilePicked: { borderColor: COLORS.primary },
  name: { fontSize: 15.5, fontWeight: '700', color: COLORS.text },
  sub: { fontSize: 12.5, fontWeight: '600', color: COLORS.grey, marginTop: 2 },
  none: { padding: 20, fontSize: 14, fontWeight: '600', color: COLORS.grey },
});
