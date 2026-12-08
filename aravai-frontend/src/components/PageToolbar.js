import React, { useState } from 'react';
import { View, TextInput, Pressable, StyleSheet } from 'react-native';
import { Text, Portal } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Container from './Container';
import { useAnyModalOpen } from './modalStack';
import useLayout from '../hooks/useLayout';
import { COLORS, FONT, SHADOW } from '../theme';

// Top block of every list screen.
//   desktop : [icon] Title / description ............ [search] [+ Add]   then children (KPIs, filters)
//   phone   : (title is in the app bar) search field, children; "Add" becomes a floating button
// Same props as before, so every screen keeps working.
export default function PageToolbar({ icon, title, count, noun, subtitle, desc, search, onSearch, placeholder = 'Search', addLabel, onAdd, children, actions }) {
  const { isWide: wideLayout, isPhone, pad, contentWidth } = useLayout();
  // search + add sit next to the title only when there is room; otherwise they get their own row
  const isWide = wideLayout && contentWidth >= 1150;
  const [focus, setFocus] = useState(false);
  const sub = desc || subtitle || (count !== undefined && noun ? `${count} ${count === 1 ? noun : `${noun}s`}` : '');

  const searchBox = !!onSearch && (
    <View style={[s.search, focus && s.searchOn, isWide ? { width: 300 } : { flex: 1 }, isPhone && s.searchPhone]}>
      <MCI name="magnify" size={18} color={focus ? COLORS.primary : COLORS.greyLight} />
      <TextInput value={search} onChangeText={onSearch} placeholder={placeholder} placeholderTextColor={COLORS.greyLight}
        autoCapitalize="none" autoCorrect={false} onFocus={() => setFocus(true)} onBlur={() => setFocus(false)} style={[s.input, { fontFamily: FONT.body }]} />
      {!!search && <Pressable onPress={() => onSearch('')} hitSlop={10}><MCI name="close-circle" size={16} color={COLORS.greyLight} /></Pressable>}
    </View>
  );

  const addBtn = !!onAdd && !isPhone && (
    <Pressable onPress={onAdd} accessibilityRole="button" accessibilityLabel={addLabel}
      style={({ pressed, hovered }) => [s.add, SHADOW.sm, hovered && { backgroundColor: COLORS.primaryDark }, pressed && { transform: [{ scale: 0.98 }] }, !!onSearch && { marginLeft: 10 }]}>
      <MCI name="plus" size={18} color="#fff" />
      <Text style={s.addText}>{addLabel || 'Add'}</Text>
    </Pressable>
  );

  return (
    <Container>
      <View style={[s.wrap, { paddingHorizontal: pad }, isPhone && { paddingTop: 10 }]}>
        {!isPhone && (
          <View style={s.head}>
            {!!icon && <View style={s.icon}><MCI name={icon} size={22} color={COLORS.primary} /></View>}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.title} numberOfLines={1}>{title}</Text>
              {!!sub && <Text style={s.sub} numberOfLines={2}>{sub}</Text>}
            </View>
            {isWide && <View style={s.right}>{actions}{searchBox}{addBtn}</View>}
          </View>
        )}
        {!isWide && (!!onSearch || (!!onAdd && !isPhone) || !!actions) && (
          <View style={[s.row, isPhone && { marginTop: 0 }]}>{searchBox}{actions}{addBtn}</View>
        )}
        {children}
      </View>
      {!!onAdd && isPhone && <Fab label={addLabel} onPress={onAdd} />}
    </Container>
  );
}

// Floating "add" button on phones (only while this screen is on top), above the bottom tab bar.
export function Fab({ label, onPress, icon = 'plus' }) {
  const focused = useIsFocused();
  const insets = useSafeAreaInsets();
  const modal = useAnyModalOpen();
  if (!focused || modal) return null;
  return (
    <Portal>
      <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
        style={({ pressed }) => [s.fab, SHADOW.lg, { bottom: 76 + Math.max(insets.bottom, 8) }, pressed && { transform: [{ scale: 0.95 }] }]}>
        <MCI name={icon} size={22} color="#fff" />
        <Text style={s.fabText} numberOfLines={1}>{label || 'Add'}</Text>
      </Pressable>
    </Portal>
  );
}

const s = StyleSheet.create({
  wrap: { paddingTop: 22, paddingBottom: 4 },
  head: { flexDirection: 'row', alignItems: 'center' },
  icon: { width: 46, height: 46, borderRadius: 14, backgroundColor: COLORS.primarySoft, borderWidth: 1, borderColor: COLORS.primary100, alignItems: 'center', justifyContent: 'center', marginRight: 14 },
  title: { fontFamily: FONT.display, fontSize: 24, fontWeight: '800', color: COLORS.text, letterSpacing: -0.5 },
  sub: { color: COLORS.grey, fontSize: 13.5, fontWeight: '500', marginTop: 2 },
  right: { flexDirection: 'row', alignItems: 'center', marginLeft: 16 },
  row: { flexDirection: 'row', alignItems: 'center', marginTop: 14 },
  search: { flexDirection: 'row', alignItems: 'center', height: 40, backgroundColor: '#fff', borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, paddingHorizontal: 11 },
  searchPhone: { height: 44, borderRadius: 12, backgroundColor: '#fff' },
  searchOn: { borderColor: COLORS.primary, ...(SHADOW.sm) },
  input: { flex: 1, marginLeft: 8, fontSize: 14, color: COLORS.text, outlineStyle: 'none', minWidth: 0 },
  add: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', height: 40, borderRadius: 10, paddingHorizontal: 16, backgroundColor: COLORS.primary },
  addText: { color: '#fff', fontWeight: '700', marginLeft: 6, fontSize: 14 },
  fab: { position: 'absolute', right: 18, height: 54, borderRadius: 18, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.primary, maxWidth: 260 },
  fabText: { color: '#fff', fontWeight: '800', fontSize: 15, marginLeft: 8 },
});
