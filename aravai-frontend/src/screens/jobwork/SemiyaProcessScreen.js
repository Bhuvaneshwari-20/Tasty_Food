import React from 'react';
import JobWorkHubScreen from './JobWorkHubScreen';

// Sidebar > Packing & Job Work > Semiya Process: the existing Semiya workflow (SemiyaTabs.js), opened directly.
export default function SemiyaProcessScreen() {
  return <JobWorkHubScreen only="semiya" />;
}
