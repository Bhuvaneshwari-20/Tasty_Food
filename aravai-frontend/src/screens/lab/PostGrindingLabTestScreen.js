// Production > Post Sensory Process: samples taken after Blending (moisture, sieve, bulk density, colour + product tests).
// Same sample list / test popup that used to sit in Lab Testing & QC > "Samples (3 stages)", locked to the POST_BLEND stage.
// After every required test is PASS and approved here, the batch gets its final approval here and moves to Packing.
import React from 'react';
import { View, StyleSheet } from 'react-native';
import PageToolbar from '../../components/PageToolbar';
import { COLORS } from '../../theme';
import SamplePanel from './SamplePanel';

export default function PostGrindingLabTestScreen() {
  return (
    <View style={s.wrap}>
      <PageToolbar icon="flask-outline" title="Post Sensory Process" desc="Take a sample after Blending, test it, give the final approval, then the batch moves to Packing" />
      <SamplePanel fixedStage="POST_BLEND" />
    </View>
  );
}

const s = StyleSheet.create({ wrap: { flex: 1, backgroundColor: COLORS.bg } });