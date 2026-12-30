import React from 'react';
import { View, ScrollView, Pressable, StyleSheet, KeyboardAvoidingView, Platform } from 'react-native';
import { Text, Portal, Button } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import useLayout, { SIDEBAR_W } from '../hooks/useLayout';
import { useModalOpenTracker } from './modalStack';
import { COLORS, FONT, SHADOW } from '../theme';

// Prevent plain strings from being rendered directly inside View.
const renderSafeContent = (node) => React.Children.map(node, (child) => {
  if (typeof child === 'string' || typeof child === 'number') {
    if (String(child).trim() === '') return child;
    return <Text>{String(child)}</Text>;
  }
  if (!React.isValidElement(child)) return child;
  if (child.type === Text || child.type === Button) return child;   // a Button colours its own label
  if (child.props?.children !== undefined) return React.cloneElement(child, { children: renderSafeContent(child.props.children) });
  return child;
});

// Shared popup. Desktop = centred dialog, phone = bottom sheet with grab handle.
// page = no popup: the same form fills the screen it is on (with a back arrow), e.g. when it is opened from another menu.
// `color` tints the header icon tile (same props as before, so existing forms keep working).
export default function ModalShell({ visible, onDismiss, title, subtitle, icon = 'package-variant', color = COLORS.primary,
  maxWidth = 600, centerInContent, busy, footer, noPad, page, children }) {
  const { isPhone, isWide, pad } = useLayout();
  const insets = useSafeAreaInsets();
  useModalOpenTracker(visible && !page);
  if (!visible) return null;
  const tint = color === COLORS.primaryDark ? COLORS.primary : color;

  if (page) {
    return (
      <KeyboardAvoidingView style={{ flex: 1, backgroundColor: COLORS.bg, padding: isPhone ? 0 : pad }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[s.pageCard, isPhone && { borderWidth: 0, borderRadius: 0 }]}>
          <View style={[s.head, { borderBottomWidth: 1, borderBottomColor: COLORS.line, marginBottom: 10 }]}>
            <Pressable onPress={onDismiss} disabled={busy} accessibilityRole="button" accessibilityLabel="Back" hitSlop={8}
              style={({ hovered }) => [s.close, { marginLeft: -8, marginRight: 8 }, hovered && { backgroundColor: COLORS.greyBg }]}>
              <MCI name="arrow-left" size={22} color={COLORS.text} />
            </Pressable>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.headTitle} numberOfLines={1}>{title}</Text>
              {!!subtitle && <Text style={s.headSub} numberOfLines={2}>{subtitle}</Text>}
            </View>
          </View>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={noPad ? null : s.body} keyboardShouldPersistTaps="handled">{renderSafeContent(children)}</ScrollView>
          {!!footer && <View style={s.foot}>{renderSafeContent(footer)}</View>}
        </View>
      </KeyboardAvoidingView>
    );
  }

  return (
    <Portal>
      <KeyboardAvoidingView style={[s.overlay, isPhone && s.overlayPhone, centerInContent && isWide && { paddingLeft: 16 + SIDEBAR_W * 0.5 }]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={s.backdrop} onPress={busy ? undefined : onDismiss} accessibilityLabel="Close" />

        <View style={[s.card, SHADOW.lg, { maxWidth }, isPhone && s.cardPhone]}>
          {isPhone && <View style={s.grab}><View style={s.grabBar} /></View>}

          <View style={[s.head, isPhone && { paddingTop: 8 }]}>
            <View style={[s.headIcon, { backgroundColor: `${tint}12`, borderColor: `${tint}26` }]}>
              <MCI name={icon} size={20} color={tint} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.headTitle} numberOfLines={1}>{title}</Text>
              {!!subtitle && <Text style={s.headSub} numberOfLines={2}>{subtitle}</Text>}
            </View>
            <Pressable onPress={onDismiss} disabled={busy} accessibilityLabel="Close" hitSlop={8}
              style={({ hovered }) => [s.close, hovered && { backgroundColor: COLORS.greyBg }]}>
              <MCI name="close" size={20} color={COLORS.grey} />
            </Pressable>
          </View>

          <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={noPad ? null : s.body} keyboardShouldPersistTaps="handled">
            {renderSafeContent(children)}
          </ScrollView>

          {!!footer && (
            <View style={[s.foot, isPhone && { paddingBottom: 14 + insets.bottom }]}>
              {renderSafeContent(footer)}
            </View>
          )}
        </View>
      </KeyboardAvoidingView>
    </Portal>
  );
}

const s = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', padding: 20 },
  overlayPhone: { justifyContent: 'flex-end', padding: 0 },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(23,17,14,0.5)' },
  card: { width: '100%', maxHeight: '90%', backgroundColor: '#fff', borderRadius: 18, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(0,0,0,0.04)' },
  pageCard: { flex: 1, backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: COLORS.border, overflow: 'hidden' },
  cardPhone: { maxWidth: '100%', maxHeight: '94%', borderBottomLeftRadius: 0, borderBottomRightRadius: 0, borderTopLeftRadius: 26, borderTopRightRadius: 26 },
  grab: { alignItems: 'center', paddingTop: 10 },
  grabBar: { width: 40, height: 5, borderRadius: 3, backgroundColor: COLORS.border },
  head: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 22, paddingTop: 18, paddingBottom: 14 },
  headIcon: { width: 40, height: 40, borderRadius: 11, alignItems: 'center', justifyContent: 'center', marginRight: 12, borderWidth: 1 },
  headTitle: { fontFamily: FONT.display, color: COLORS.text, fontSize: 18, fontWeight: '800', letterSpacing: -0.3 },
  headSub: { color: COLORS.grey, fontSize: 13, fontWeight: '500', marginTop: 1 },
  close: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginLeft: 8 },
  body: { paddingHorizontal: 22, paddingTop: 6, paddingBottom: 12 },
  foot: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', paddingVertical: 14, paddingHorizontal: 22, borderTopWidth: 1, borderTopColor: COLORS.line, backgroundColor: COLORS.surface2 },
});
