import React from 'react';
import { View } from 'react-native';
import { Text, Button } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import FadeIn from './FadeIn';
import { COLORS, FONT } from '../theme';

const isIconName = (x) => typeof x === 'string' && /^[a-z0-9-]+$/.test(x);

// Used for both "no data" and "error" states. Pass onRetry to show a Retry button.
// icon: a MaterialCommunityIcons name (old screens pass an emoji: it is replaced by a neutral icon).
export default function EmptyView({ icon, title, message, error, onRetry, action, onAction }) {
  const tone = error ? COLORS.danger : COLORS.primary;
  const name = error ? 'alert-circle-outline' : isIconName(icon) ? icon : 'tray-remove';
  return (
    <FadeIn style={{ alignItems: 'center', paddingHorizontal: 28, paddingVertical: 48 }}>
      <View style={{ width: 84, height: 84, borderRadius: 26, backgroundColor: `${tone}0D`, borderWidth: 1, borderColor: `${tone}26`, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-6deg' }] }}>
        <View style={{ transform: [{ rotate: '6deg' }] }}><MCI name={name} size={36} color={tone} /></View>
      </View>
      <Text style={{ fontFamily: FONT.display, marginTop: 20, textAlign: 'center', fontSize: 18, fontWeight: '800', color: COLORS.text, letterSpacing: -0.2 }}>
        {error ? 'Something went wrong' : (title || 'Nothing here yet')}
      </Text>
      {!!(error || message) && (
        <Text style={{ marginTop: 6, textAlign: 'center', fontSize: 14, lineHeight: 21, color: COLORS.grey, maxWidth: 380 }}>{error || message}</Text>
      )}
      {onRetry && <Button mode="contained" style={{ marginTop: 18, borderRadius: 10 }} buttonColor={COLORS.primary} icon="refresh" onPress={onRetry}>Try again</Button>}
      {!onRetry && action && onAction && <Button mode="contained" style={{ marginTop: 18, borderRadius: 10 }} buttonColor={COLORS.primary} icon="plus" onPress={onAction}>{action}</Button>}
    </FadeIn>
  );
}
