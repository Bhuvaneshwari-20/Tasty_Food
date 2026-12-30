import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, ScrollView, Pressable, StyleSheet, Image, TextInput } from 'react-native';
import { Text } from 'react-native-paper';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { useAuth } from '../AuthContext';
import { useUi } from '../ui';
import { MENU, GROUPS, HIDDEN_FROM_MENU, whereIs } from '../menu';
import { ICON } from '../icons';
import { SIDEBAR_W } from '../hooks/useLayout';
import { COLORS, FONT, GRADIENT_INK } from '../theme';

const LOGO = require('../../assets/chilli-logo.png');
const SAFFRON = COLORS.accent;

// Desktop navigation: warm-ink panel, brand, quick filter, collapsible groups (the one holding the open page
// always stays open), saffron marker on the active page, user card at the bottom.
export default function Sidebar({ navRef, current }) {
  const { user, can, logout } = useAuth();
  const { toast } = useUi();
  const [tab, setTab] = useState(() => (navRef.isReady() ? navRef.getCurrentRoute()?.params?.tab : undefined));   // which page of a shared screen is open
  useEffect(() => {
    const read = () => setTab(navRef.isReady() ? navRef.getCurrentRoute()?.params?.tab : undefined);
    read();
    return navRef.addListener ? navRef.addListener('state', read) : undefined;
  }, [navRef, current]);
  const [q, setQ] = useState('');
  const [closed, setClosed] = useState({});
  const active = whereIs(current, tab);
  const scrollRef = useRef(null);
  const groupY = useRef({});
  const viewH = useRef(0);
  // keep the open page in view: when its group sits below the fold, scroll the menu to it
  useEffect(() => {
    const t = setTimeout(() => {
      const y = groupY.current[active.group?.title];
      if (y === undefined || !scrollRef.current) return;
      if (y > viewH.current - 120) scrollRef.current.scrollTo({ y: Math.max(y - 60, 0), animated: true });
    }, 50);
    return () => clearTimeout(t);
  }, [active.group?.title]);

  const groups = useMemo(() => GROUPS
    .map((g) => ({ ...g, items: g.modules.map((m) => MENU.find((x) => x.module === m)).filter((m) => m && !HIDDEN_FROM_MENU.includes(m.module) && can(m.module, 'view')) }))
    .filter((g) => g.items.length), [user]); // eslint-disable-line react-hooks/exhaustive-deps

  const needle = q.trim().toLowerCase();
  const shown = needle
    ? groups.map((g) => ({ ...g, items: g.items.filter((i) => i.label.toLowerCase().includes(needle) || g.title.toLowerCase().includes(needle)) })).filter((g) => g.items.length)
    : groups;

  const go = (item) => {
    if (!item.screen) return toast(`${item.label} will be available in an upcoming phase`);
    if (navRef.isReady()) navRef.navigate(item.screen, item.params);
    setQ('');
  };
  const homeOn = current === 'Home';

  return (
    <LinearGradient colors={GRADIENT_INK} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={s.wrap}>
      {/* saffron glow behind the brand */}
      <View pointerEvents="none" style={s.glow} />

      <View style={s.brand}>
        <LinearGradient colors={['#F4B740', '#D8461B']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.logo}>
          <Image source={LOGO} style={{ width: 26, height: 26 }} resizeMode="contain" />
        </LinearGradient>
        <View style={{ flex: 1 }}>
          <Text style={s.brandName}>Aravai Masala</Text>
          <Text style={s.brandSub}>Manufacturing Suite</Text>
        </View>
      </View>

      <View style={s.search}>
        <MCI name="magnify" size={17} color={COLORS.inkMute} />
        <TextInput value={q} onChangeText={setQ} placeholder="Jump to…" placeholderTextColor={COLORS.inkMute} style={s.searchInput}
          onSubmitEditing={() => { const first = shown[0]?.items[0]; if (first) go(first); }} />
        {!!q && <Pressable onPress={() => setQ('')} hitSlop={8}><MCI name="close" size={15} color={COLORS.inkMute} /></Pressable>}
      </View>

      <ScrollView ref={scrollRef} onLayout={(e) => { viewH.current = e.nativeEvent.layout.height; }}
        style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 16 }} showsVerticalScrollIndicator={false}>
        {!needle && (
          <Pressable onPress={() => navRef.isReady() && navRef.navigate('Home')} style={({ hovered }) => [s.row, hovered && !homeOn && s.rowHover, homeOn && s.rowOn]}>
            {homeOn && <View style={s.marker} />}
            <MCI name="view-dashboard-outline" size={19} color={homeOn ? SAFFRON : COLORS.inkMute} />
            <Text style={[s.rowText, homeOn && s.rowTextOn]}>Dashboard</Text>
          </Pressable>
        )}

        {shown.map((g) => {
          const hasActive = active.group?.title === g.title;
          const open = !!needle || hasActive || !closed[g.title];
          return (
            <View key={g.title} style={{ marginTop: 14 }} onLayout={(e) => { groupY.current[g.title] = e.nativeEvent.layout.y; }}>
              <Pressable onPress={() => !hasActive && setClosed((c) => ({ ...c, [g.title]: !c[g.title] }))} style={({ hovered }) => [s.groupHead, hovered && { opacity: 1 }]}>
                <Text style={s.groupTitle}>{g.title}</Text>
                <View style={{ flex: 1 }} />
                {!needle && !hasActive && <MCI name={open ? 'chevron-down' : 'chevron-right'} size={15} color={COLORS.inkMute} />}
              </Pressable>
              {open && g.items.map((item) => {
                const on = active.item?.module === item.module;
                return (
                  <Pressable key={item.module} onPress={() => go(item)} accessibilityRole="link" accessibilityState={{ selected: on }}
                    style={({ hovered }) => [s.row, hovered && !on && s.rowHover, on && s.rowOn]}>
                    {on && <View style={s.marker} />}
                    <MCI name={ICON[item.module]} size={19} color={on ? SAFFRON : COLORS.inkMute} />
                    <Text style={[s.rowText, on && s.rowTextOn]} numberOfLines={1}>{item.label}</Text>
                    {!item.screen && <View style={s.soon}><Text style={s.soonText}>SOON</Text></View>}
                  </Pressable>
                );
              })}
            </View>
          );
        })}
        {!!needle && !shown.length && <Text style={s.none}>No screen matches “{q}”</Text>}
      </ScrollView>

      <View style={s.footer}>
        <View style={s.avatar}><Text style={s.avatarText}>{(user.full_name || '?').trim().charAt(0).toUpperCase()}</Text></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.name} numberOfLines={1}>{user.full_name}</Text>
          <Text style={s.role} numberOfLines={1}>{user.role_name}</Text>
        </View>
        <Pressable onPress={logout} accessibilityLabel="Log out" style={({ hovered }) => [s.logout, hovered && { backgroundColor: 'rgba(255,255,255,0.12)' }]}>
          <MCI name="logout" size={17} color={COLORS.inkText} />
        </Pressable>
      </View>
    </LinearGradient>
  );
}

const s = StyleSheet.create({
  wrap: { width: SIDEBAR_W, overflow: 'hidden', borderRightWidth: 1, borderRightColor: '#000' },
  glow: { position: 'absolute', top: -120, left: -60, width: 260, height: 260, borderRadius: 130, backgroundColor: 'rgba(233,162,31,0.10)' },
  brand: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingTop: 20, paddingBottom: 16 },
  logo: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  brandName: { fontFamily: FONT.display, color: '#fff', fontWeight: '800', fontSize: 16, letterSpacing: -0.2 },
  brandSub: { color: COLORS.inkMute, fontSize: 11.5, fontWeight: '600', marginTop: 1 },
  search: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 14, marginBottom: 8, height: 38, borderRadius: 10, paddingHorizontal: 11,
    backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  searchInput: { flex: 1, marginLeft: 8, color: '#fff', fontSize: 13.5, outlineStyle: 'none', minWidth: 0, fontFamily: FONT.body },
  groupHead: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 6, opacity: 0.9 },
  groupTitle: { color: COLORS.inkMute, fontSize: 11, fontWeight: '700', letterSpacing: 1.1, textTransform: 'uppercase' },
  row: { flexDirection: 'row', alignItems: 'center', height: 38, paddingHorizontal: 12, borderRadius: 9, marginBottom: 1 },
  rowHover: { backgroundColor: 'rgba(255,255,255,0.05)' },
  rowOn: { backgroundColor: 'rgba(233,162,31,0.12)' },
  marker: { position: 'absolute', left: -12, top: 9, bottom: 9, width: 3, borderTopRightRadius: 3, borderBottomRightRadius: 3, backgroundColor: SAFFRON },
  rowText: { flex: 1, marginLeft: 12, color: COLORS.inkText, fontSize: 13.5, fontWeight: '500' },
  rowTextOn: { color: '#fff', fontWeight: '700' },
  soon: { backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1 },
  soonText: { fontSize: 9, color: COLORS.inkMute, fontWeight: '800', letterSpacing: 0.7 },
  none: { color: COLORS.inkMute, fontSize: 13, textAlign: 'center', marginTop: 20 },
  footer: { flexDirection: 'row', alignItems: 'center', margin: 12, padding: 10, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  avatar: { width: 36, height: 36, borderRadius: 10, backgroundColor: SAFFRON, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  avatarText: { color: COLORS.ink, fontWeight: '900', fontSize: 15 },
  name: { fontWeight: '700', color: '#fff', fontSize: 13.5 },
  role: { color: COLORS.inkMute, fontSize: 11.5, fontWeight: '500', marginTop: 1 },
  logout: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginLeft: 6 },
});
