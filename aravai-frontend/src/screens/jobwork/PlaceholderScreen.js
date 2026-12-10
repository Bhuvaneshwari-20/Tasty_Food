import React from 'react';
import { View } from 'react-native';
import { Text } from 'react-native-paper';
import { COLORS } from '../../theme';
import SealPrintListScreen from './SealPrintListScreen';

// App.js registers every Packing & Job Work screen with this component. Screens that are finished are opened from here by route name,
// so App.js does not need to change; the rest still show "coming next".
const READY = { SealPrintList: SealPrintListScreen };

export default function PlaceholderScreen(props) {
  const { route } = props;
  const Ready = READY[route.name];
  if (Ready) return <Ready {...props} />;
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.bg }}>
      <Text style={{ fontSize: 18, fontWeight: '800', color: COLORS.text }}>{route.name}</Text>
      <Text style={{ color: COLORS.grey, marginTop: 6 }}>This screen is coming next</Text>
    </View>
  );
}
