import React, { useEffect, useMemo, useState } from 'react';
import { View, Pressable, Keyboard, Platform, ScrollView, Modal, StyleSheet, useWindowDimensions, TextInput } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../AuthContext';
import { useUi } from '../ui';
import { MENU, GROUPS, HIDDEN_FROM_MENU, whereIs } from '../menu';
import { ICON } from '../icons';
import { COLORS, FONT } from '../theme';

// Shortcuts in order of daily use; the first three the person may open fill the bar, everything else is in "More".
const PREFERRED = ['sales_order', 'batching', 'indent', 'stock', 'packing', 'material', 'purchase_order', 'customer', 'sales_invoice', 'roasting', 'grinding', 'blending'];
const SHORT = { material: 'Materials', stock: 'Stock', sales_order: 'Orders', purchase_order: 'POs', sales_invoice: 'Invoices', customer: 'Customers', vendor: 'Vendors' };

// Bottom navigation for phones / tablets (the sidebar takes over from 900px up): Home + 3 shortcuts + More (app launcher).
export default function MobileTabBar({ navRef, current }) {
  const { user, can, logout } = useAuth();
  const { toast } = useUi();
  const [tab, setTab] = useState(() => (navRef.isReady() ? navRef.getCurrentRoute()?.params?.tab : undefined));   // which page of a shared screen is open
  useEffect(() => {
    const read = () => setTab(navRef.isReady() ? navRef.getCurrentRoute()?.params?.tab : undefined);
    read();
    return navRef.addListener ? navRef.addListener('state', read) : undefined;
  }, [navRef, current]);
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [kb, setKb] = useState(false);
  const [more, setMore] = useState(false);
  const [q, setQ] = useState('');

  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setKb(true));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKb(false));
    return () => { show.remove(); hide.remove(); };
  }, []);

  const ready = useMemo(() => MENU.filter((m) => m.screen && !HIDDEN_FROM_MENU.includes(m.module) && can(m.module, 'view')), [user]); // eslint-disable-line react-hooks/exhaustive-deps
  const shortcuts = useMemo(() => {
    const picks = PREFERRED.map((k) => ready.find((m) => m.module === k)).filter(Boolean);
    ready.forEach((m) => { if (!picks.includes(m)) picks.push(m); });
    return picks.slice(0, 3);
  }, [ready]);
  const groups = useMemo(() => GROUPS.map((g) => ({ ...g, items: g.modules.map((m) => MENU.find((x) => x.module === m)).filter((m) => m && !HIDDEN_FROM_MENU.includes(m.module) && can(m.module, 'view')) }))
    .filter((g) => g.items.length), [user]); // eslint-disable-line react-hooks/exhaustive-deps

  const activeModule = whereIs(current, tab).item?.module;
  const tabs = [
    { key: 'home', label: 'Home', icon: 'home-variant-outline', iconOn: 'home-variant', screen: 'Home', on: current === 'Home' },
    ...shortcuts.map((m) => ({ key: m.module, label: SHORT[m.module] || m.label.replace(' Master', ''), icon: ICON[m.module], screen: m.screen, params: m.params, on: activeModule === m.module })),
  ];
  const inTabs = tabs.some((t) => t.on);

  // reset = clean tab behaviour (no piling up of screens when tapping tabs repeatedly)
  const go = (screen, params) => {
    if (!navRef.isReady()) return;
    const at = navRef.getCurrentRoute();
    if (at?.name !== screen || (params?.tab && at?.params?.tab !== params.tab)) navRef.reset({ index: 0, routes: [{ name: screen, params }] });
  };
  const openFromSheet = (item) => {
    if (!item.screen) return toast(`${item.label} will be available in an upcoming phase`);
    setMore(false); setQ(''); go(item.screen, item.params);
  };
  const needle = q.trim().toLowerCase();
  const shown = needle ? groups.map((g) => ({ ...g, items: g.items.filter((i) => i.label.toLowerCase().includes(needle)) })).filter((g) => g.items.length) : groups;

  if (kb) return null;
  const Tab = ({ on, icon, label, onPress }) => (
    <Pressable style={s.tab} onPress={onPress} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected: on }}>
      <View style={[s.iconWrap, on && s.iconWrapOn]}><MCI name={icon} size={22} color={on ? COLORS.primary : COLORS.grey} /></View>
      <Text style={[s.label, on && s.labelOn]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );

  return (
    <>
      <View style={[s.bar, { paddingBottom: Math.max(insets.bottom, 8) }]}>
        {tabs.map((t) => <Tab key={t.key} on={t.on} icon={t.on && t.iconOn ? t.iconOn : t.icon} label={t.label} onPress={() => go(t.screen, t.params)} />)}
        <Tab on={!inTabs || more} icon="view-grid-outline" label="More" onPress={() => setMore(true)} />
      </View>

      <Modal visible={more} transparent animationType="slide" onRequestClose={() => setMore(false)} statusBarTranslucent>
        <View style={s.overlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setMore(false)} accessibilityLabel="Close menu" />
          <View style={[s.sheet, { maxHeight: height * 0.9, paddingBottom: Math.max(insets.bottom, 12) }]}>
            <View style={s.grab} />
            <View style={s.sheetHead}>
              <View style={s.avatar}><Text style={s.avatarText}>{(user.full_name || '?').charAt(0).toUpperCase()}</Text></View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.name} numberOfLines={1}>{user.full_name}</Text>
                <Text style={s.role} numberOfLines={1}>{user.role_name}</Text>
              </View>
              <Pressable onPress={() => setMore(false)} style={s.close} accessibilityLabel="Close"><MCI name="close" size={20} color={COLORS.textSoft} /></Pressable>
            </View>
            <View style={s.search}>
              <MCI name="magnify" size={19} color={COLORS.grey} />
              <TextInput value={q} onChangeText={setQ} placeholder="Search screens" placeholderTextColor={COLORS.greyLight} style={s.searchInput} />
            </View>
            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 8 }} keyboardShouldPersistTaps="handled">
              {shown.map((g) => (
                <View key={g.title} style={{ marginTop: 16 }}>
                  <Text style={s.groupTitle}>{g.title}</Text>
                  <View style={s.grid}>
                    {g.items.map((it) => {
                      const on = activeModule === it.module;
                      return (
                        <Pressable key={it.module} style={s.cell} onPress={() => openFromSheet(it)} accessibilityRole="button" accessibilityLabel={it.label}>
                          {({ pressed }) => (
                            <>
                              <View style={[s.tile, { backgroundColor: `${g.color}14` }, on && { backgroundColor: g.color }, pressed && { transform: [{ scale: 0.94 }] }]}>
                                <MCI name={ICON[it.module]} size={25} color={on ? '#fff' : g.color} />
                              </View>
                              <Text style={[s.cellText, on && { color: g.color, fontWeight: '800' }]} numberOfLines={2}>{it.label}</Text>
                            </>
                          )}
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ))}
              <Pressable style={s.logout} onPress={() => { setMore(false); logout(); }}>
                <MCI name="logout" size={18} color={COLORS.danger} />
                <Text style={s.logoutText}>Log out</Text>
              </Pressable>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}

const s = StyleSheet.create({
  bar: { flexDirection: 'row', backgroundColor: '#fff', paddingTop: 6, borderTopWidth: 1, borderTopColor: COLORS.border },
  tab: { flex: 1, minWidth: 0, alignItems: 'center', justifyContent: 'center', minHeight: 54, paddingHorizontal: 2 },
  iconWrap: { width: 56, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  iconWrapOn: { backgroundColor: COLORS.primarySoft },
  label: { fontSize: 11, fontWeight: '600', color: COLORS.grey, marginTop: 3, maxWidth: '100%' },
  labelOn: { color: COLORS.primary, fontWeight: '800' },
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(23,17,14,0.55)' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 26, borderTopRightRadius: 26, width: '100%', maxWidth: 720, alignSelf: 'center', paddingTop: 10 },
  grab: { width: 40, height: 5, borderRadius: 3, backgroundColor: COLORS.border, alignSelf: 'center', marginBottom: 10 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingBottom: 12 },
  avatar: { width: 44, height: 44, borderRadius: 14, backgroundColor: COLORS.ink2, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  avatarText: { color: COLORS.accent, fontWeight: '900', fontSize: 18 },
  name: { fontFamily: FONT.display, fontWeight: '800', color: COLORS.text, fontSize: 16 },
  role: { color: COLORS.grey, fontSize: 12.5, fontWeight: '500', marginTop: 1 },
  close: { width: 38, height: 38, borderRadius: 19, backgroundColor: COLORS.greyBg, alignItems: 'center', justifyContent: 'center' },
  search: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 16, height: 44, borderRadius: 12, backgroundColor: COLORS.greyBg, paddingHorizontal: 12 },
  searchInput: { flex: 1, marginLeft: 8, fontSize: 15, color: COLORS.text, outlineStyle: 'none', minWidth: 0, fontFamily: FONT.body },
  groupTitle: { fontSize: 11.5, fontWeight: '700', color: COLORS.grey, letterSpacing: 1, textTransform: 'uppercase', marginBottom: 6, marginLeft: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: '25%', alignItems: 'center', paddingVertical: 8, paddingHorizontal: 2 },
  tile: { width: 56, height: 56, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  cellText: { marginTop: 7, fontSize: 11.5, fontWeight: '600', color: COLORS.text, textAlign: 'center', lineHeight: 14 },
  logout: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', height: 48, borderRadius: 14, backgroundColor: COLORS.dangerBg, marginTop: 20 },
  logoutText: { color: COLORS.danger, fontWeight: '700', marginLeft: 8 },
});
