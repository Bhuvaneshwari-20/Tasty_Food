// Production > Moisture Test: moisture of the raw material after Batching (POST_BATCH stage), separate from Pre Sensory Process.
// Only materials with the Post-Batch Moisture flag ON appear here (server side). Filtering / Roasting is blocked until it is PASS and approved.
import React from 'react';
import { View, StyleSheet } from 'react-native';
import PageToolbar from '../../components/PageToolbar';
import { COLORS } from '../../theme';
import SamplePanel from './SamplePanel';

export default function MoistureTestScreen() {
  return (
    <View style={s.wrap}>
      <PageToolbar icon="water-percent" title="Moisture Test" desc="Post-batch moisture of the raw material. Approve it before Filtering / Roasting. Purchase moisture is under Purchase > Raw Material Lab Test" />
      <SamplePanel fixedStage="POST_BATCH" />
    </View>
  );
}

const s = StyleSheet.create({ wrap: { flex: 1, backgroundColor: COLORS.bg } });