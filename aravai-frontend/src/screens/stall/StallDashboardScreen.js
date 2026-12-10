import React from 'react';
import { StallListView } from './StallListScreen';

// KPI cards (stalls, issued / sold / returned packets, sales amount, pending returns) + the searchable stall list.
export default function StallDashboardScreen({ navigation }) {
  return <StallListView navigation={navigation} dashboard />;
}
