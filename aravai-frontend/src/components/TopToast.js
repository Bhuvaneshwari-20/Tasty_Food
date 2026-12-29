import React, { useContext, useEffect, useRef, useState } from 'react';
import { Animated, Platform, Pressable, View, useWindowDimensions } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { isErrMsg } from '../api';
import { COLORS, SHADOW } from '../theme';

const TONE = {
  ok: { icon: 'check-circle', color: COLORS.ok, bg: COLORS.okBg },
  error: { icon: 'alert-circle', color: COLORS.danger, bg: COLORS.dangerBg },
  info: { icon: 'information', color: COLORS.info, bg: COLORS.infoBg },
};
const DONE = /\b(saved|added|updated|deleted|created|completed|started|approved|activated|deactivated|cancelled|paid|kept|given|recorded|moved|changed|put back|marked)\b/i;
const toneOf = (msg) => (isErrMsg(msg) ? 'error' : DONE.test(msg) ? 'ok' : 'info');   // server error = red, finished work = green, the rest = blue
const WEB = Platform.OS === 'web';
// where the toast ends on screen (0 = no toast), so other popups can sit below it
let bottom = 0;
const listeners = new Set();
const tell = (v) => { bottom = v; listeners.forEach((f) => f(v)); };
export function useToastBottom() {
  const [n, setN] = useState(bottom);
  useEffect(() => { listeners.add(setN); setN(bottom); return () => { listeners.delete(setN); }; }, []);
  return n;
}
// Message card at the top right (full width on a phone). Slides in, closes by itself or with the X.
export default function TopToast({ msg, onDismiss }) {
  const { width } = useWindowDimensions();
  const insets = useContext(SafeAreaInsetsContext);
  const phone = width < 600;
  const anim = useRef(new Animated.Value(0)).current;
  const close = useRef(onDismiss);
  close.current = onDismiss;
  const [hover, setHover] = useState(false);
  const tone = msg ? toneOf(msg) : 'info';

  useEffect(() => {
    if (!msg) return;
    anim.setValue(0);
    Animated.timing(anim, { toValue: 1, duration: 200, useNativeDriver: !WEB }).start();
  }, [msg]);
  // stays longer for an error, and while the mouse is on it
  useEffect(() => {
    if (!msg || hover) return undefined;
    const t = setTimeout(() => close.current(), tone === 'error' ? 7000 : 4000);
    return () => clearTimeout(t);
  }, [msg, hover]);

  const visible = !!msg;
  useEffect(() => (visible ? () => tell(0) : undefined), [visible]);
  const top = ((insets && insets.top) || 0) + (phone ? 10 : 76);

  if (!msg) return null;
  const c = TONE[tone];
  const from = phone ? { translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [-24, 0] }) }
    : { translateX: anim.interpolate({ inputRange: [0, 1], outputRange: [40, 0] }) };
  return (
        <Animated.View accessibilityRole="alert" accessibilityLiveRegion="polite"
      onLayout={(e) => tell(top + e.nativeEvent.layout.height)}
        style={[{ position: WEB ? 'fixed' : 'absolute', zIndex: 9999, top, right: phone ? 12 : 24,
        backgroundColor: COLORS.surface, borderRadius: 14, borderWidth: 1, borderColor: COLORS.border, opacity: anim, transform: [from] },
      phone ? { left: 12 } : { width: 380 }, SHADOW.lg]}>
      <Pressable onHoverIn={() => setHover(true)} onHoverOut={() => setHover(false)} style={{ flexDirection: 'row', alignItems: 'center', padding: 12 }}>
        <View style={{ width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: c.bg }}>
          <MCI name={c.icon} size={20} color={c.color} />
        </View>
        <Text style={{ flex: 1, marginHorizontal: 12, fontSize: 14, lineHeight: 20, fontWeight: '600', color: COLORS.text }}>{msg}</Text>
        <Pressable onPress={onDismiss} accessibilityRole="button" accessibilityLabel="Close message" hitSlop={8}
          style={{ width: 32, height: 32, borderRadius: 8, alignItems: 'center', justifyContent: 'center' }}>
          <MCI name="close" size={18} color={COLORS.grey} />
        </Pressable>
      </Pressable>
    </Animated.View>
  );
}