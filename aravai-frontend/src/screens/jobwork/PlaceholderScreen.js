import React from 'react';
import { View } from 'react-native';
import { Text } from 'react-native-paper';
import { COLORS } from '../../theme';

export default function PlaceholderScreen({ route }) {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.bg }}>
      <Text style={{ fontSize: 18, fontWeight: '800', color: COLORS.text }}>{route.name}</Text>
      <Text style={{ color: COLORS.grey, marginTop: 6 }}>This screen is coming next</Text>
    </View>
  );
}