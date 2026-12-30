import React, { useState } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../AuthContext';
import useLayout from '../../hooks/useLayout';
import { whereIs } from '../../menu';
import { NotificationBell } from '../NotificationCenter';
import { COLORS, FONT, SHADOW } from '../../theme';

const initials = (name = '') => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';

// Top bar of every screen (native-stack `header`).
//   desktop : back · breadcrumb (Group / Page) · bell · user menu
//   phone   : app bar  - back chevron · title · bell
export default function AppHeader({ navigation, route, options, back }) {
  const { isWide } = useLayout();
  const insets = useSafeAreaInsets();
  const { user, logout } = useAuth();
  const [menu, setMenu] = useState(false);
  const { group, item } = whereIs(route.name, route.params?.tab);
  // renamed pages take their name from menu.js
  const renamed = ['PreBatchList', 'PostGrindingLabTestList'].includes(route.name);
  const title = ((renamed || item?.sub) && item?.label) || options.title || route.name;
  const canBack = !!back || navigation.canGoBack();
  const goBack = () => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Home'));

  if (!isWide) {
    return (
      <View style={[s.mBar, { paddingTop: insets.top }]}>
        <View style={s.mRow}>
          {canBack ? (
            <Pressable onPress={goBack} hitSlop={10} accessibilityLabel="Back" style={({ pressed }) => [s.mBack, pressed && { backgroundColor: COLORS.greyBg }]}>
              <MCI name="chevron-left" size={28} color={COLORS.text} />
            </Pressable>
          ) : <View style={{ width: 8 }} />}
          <View style={{ flex: 1, minWidth: 0 }}>
            {!!group && <Text style={s.mKicker} numberOfLines={1}>{group.title}</Text>}
            <Text style={s.mTitle} numberOfLines={1}>{title}</Text>
          </View>
          <NotificationBell />
        </View>
      </View>
    );
  }

  return (
    <View style={s.bar}>
      {canBack && (
        <Pressable onPress={goBack} accessibilityLabel="Back" style={({ hovered }) => [s.back, hovered && { backgroundColor: COLORS.greyBg, borderColor: COLORS.border }]}>
          <MCI name="arrow-left" size={18} color={COLORS.textSoft} />
        </Pressable>
      )}
      <View style={s.crumbs}>
        <Pressable onPress={() => navigation.navigate('Home')}><MCI name="home-outline" size={16} color={COLORS.greyLight} /></Pressable>
        {!!group && (<><MCI name="chevron-right" size={16} color={COLORS.greyLight} /><Text style={s.crumb}>{group.title}</Text></>)}
        {!!item && route.name !== item.screen && item.label !== title && (
          <>
            <MCI name="chevron-right" size={16} color={COLORS.greyLight} />
            <Pressable onPress={() => item.screen && navigation.navigate(item.screen, item.params)}>
              {({ hovered }) => <Text style={[s.crumb, hovered && { color: COLORS.primary }]}>{item.label}</Text>}
            </Pressable>
          </>
        )}
        <MCI name="chevron-right" size={16} color={COLORS.greyLight} />
        <Text style={s.crumbOn} numberOfLines={1}>{title}</Text>
      </View>

      <View style={{ flex: 1 }} />
      <NotificationBell />
      <View style={s.sep} />
      <View>
        <Pressable onPress={() => setMenu((m) => !m)} style={({ hovered }) => [s.user, hovered && { backgroundColor: COLORS.greyBg }]}>
          <View style={s.avatar}><Text style={s.avatarText}>{initials(user.full_name)}</Text></View>
          <View style={{ marginLeft: 10, maxWidth: 170 }}>
            <Text style={s.userName} numberOfLines={1}>{user.full_name}</Text>
            <Text style={s.userRole} numberOfLines={1}>{user.role_name}</Text>
          </View>
          <MCI name={menu ? 'chevron-up' : 'chevron-down'} size={18} color={COLORS.grey} style={{ marginLeft: 8 }} />
        </Pressable>
        {menu && (
          <View style={[s.menu, SHADOW.lg]}>
            <View style={s.menuHead}>
              <Text style={s.userName}>{user.full_name}</Text>
              <Text style={s.userRole}>@{user.username} · {user.role_name}</Text>
            </View>
            <Pressable onPress={() => { setMenu(false); navigation.navigate('Home'); }} style={({ hovered }) => [s.menuItem, hovered && { backgroundColor: COLORS.surface2 }]}>
              <MCI name="view-dashboard-outline" size={18} color={COLORS.textSoft} /><Text style={s.menuText}>Dashboard</Text>
            </Pressable>
            <Pressable onPress={() => { setMenu(false); logout(); }} style={({ hovered }) => [s.menuItem, hovered && { backgroundColor: COLORS.dangerBg }]}>
              <MCI name="logout" size={18} color={COLORS.danger} /><Text style={[s.menuText, { color: COLORS.danger }]}>Log out</Text>
            </Pressable>
          </View>
        )}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  // desktop
  bar: { height: 64, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 24, backgroundColor: 'rgba(255,255,255,0.92)', borderBottomWidth: 1, borderBottomColor: COLORS.border, zIndex: 20 },
  back: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'transparent', marginRight: 12 },
  crumbs: { flexDirection: 'row', alignItems: 'center', minWidth: 0, flexShrink: 1 },
  crumb: { fontSize: 13.5, fontWeight: '600', color: COLORS.grey, marginHorizontal: 4 },
  crumbOn: { fontSize: 14, fontWeight: '700', color: COLORS.text, marginLeft: 4, flexShrink: 1 },
  sep: { width: 1, height: 28, backgroundColor: COLORS.border, marginHorizontal: 14 },
  user: { flexDirection: 'row', alignItems: 'center', paddingVertical: 5, paddingLeft: 5, paddingRight: 10, borderRadius: 12 },
  avatar: { width: 36, height: 36, borderRadius: 10, backgroundColor: COLORS.ink2, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: COLORS.accent, fontWeight: '800', fontSize: 13.5, letterSpacing: 0.5 },
  userName: { fontSize: 13.5, fontWeight: '700', color: COLORS.text },
  userRole: { fontSize: 12, fontWeight: '500', color: COLORS.grey, marginTop: 1 },
  menu: { position: 'absolute', top: 52, right: 0, width: 250, backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: COLORS.border, paddingVertical: 6, zIndex: 50 },
  menuHead: { paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: COLORS.line, marginBottom: 4 },
  menuItem: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 10, marginHorizontal: 6, borderRadius: 8 },
  menuText: { marginLeft: 10, fontSize: 14, fontWeight: '600', color: COLORS.textSoft },
  // phone
  mBar: { backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: COLORS.line },
  mRow: { height: 58, flexDirection: 'row', alignItems: 'center', paddingRight: 10 },
  mBack: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', marginLeft: 2 },
  mKicker: { fontSize: 11, fontWeight: '700', color: COLORS.primary, letterSpacing: 0.6, textTransform: 'uppercase' },
  mTitle: { fontFamily: FONT.display, fontSize: 19, fontWeight: '800', color: COLORS.text, letterSpacing: -0.3 },
});
