import React, { useEffect, useRef } from 'react';
import { Animated, View } from 'react-native';
import useLayout from '../hooks/useLayout';
import { COLORS } from '../theme';

// Shimmering skeleton: table rows on desktop, cards on phones
export default function LoadingView({ rows = 7 }) {
  const { isWide, pad } = useLayout();
  const a = useRef(new Animated.Value(0.5)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(a, { toValue: 1, duration: 700, useNativeDriver: true }),
      Animated.timing(a, { toValue: 0.5, duration: 700, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, []); // eslint-disable-line
  const bone = { backgroundColor: '#ECE7E1', borderRadius: 6 };

  if (isWide) {
    return (
      <View style={{ flex: 1, paddingHorizontal: pad, paddingTop: 14 }}>
        <Animated.View style={{ opacity: a, backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: COLORS.border, overflow: 'hidden' }}>
          <View style={{ height: 44, backgroundColor: COLORS.surface2, borderBottomWidth: 1, borderBottomColor: COLORS.line }} />
          {Array.from({ length: rows }, (_, i) => (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'center', height: 58, paddingHorizontal: 18, borderBottomWidth: 1, borderBottomColor: COLORS.line }}>
              <View style={[bone, { width: 34, height: 34, borderRadius: 10, marginRight: 14 }]} />
              <View style={[bone, { height: 12, width: '18%', marginRight: '6%' }]} />
              <View style={[bone, { height: 12, width: '22%', marginRight: '6%', opacity: 0.7 }]} />
              <View style={[bone, { height: 12, width: '12%', marginRight: '8%', opacity: 0.6 }]} />
              <View style={[bone, { height: 20, width: 70, borderRadius: 7 }]} />
            </View>
          ))}
        </Animated.View>
      </View>
    );
  }
  return (
    <View style={{ flex: 1, paddingTop: 10 }}>
      {Array.from({ length: rows }, (_, i) => (
        <Animated.View key={i} style={{ opacity: a, flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderWidth: 1, borderColor: COLORS.border,
          borderRadius: 16, padding: 14, marginHorizontal: 14, marginVertical: 5, height: 84 }}>
          <View style={[bone, { width: 44, height: 44, borderRadius: 13, marginRight: 12 }]} />
          <View style={{ flex: 1 }}>
            <View style={[bone, { height: 13, width: '55%' }]} />
            <View style={[bone, { height: 10, width: '35%', marginTop: 10, opacity: 0.6 }]} />
          </View>
          <View style={[bone, { width: 58, height: 20, borderRadius: 7 }]} />
        </Animated.View>
      ))}
    </View>
  );
}
