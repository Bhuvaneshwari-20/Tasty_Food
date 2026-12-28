// "Excel Template" + "Upload Excel" of one lab page (Pre Sensory / Post Sensory / Moisture Test). Shown on the web app to people who may enter that test.
import React, { useState } from 'react';
import { View, Platform } from 'react-native';
import ExcelBar from './ExcelBar';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import { errMsg } from '../../api';
import LabExcelPreview from './LabExcelPreview';
import { downloadProcessTemplate } from './processExcel';

const RIGHTS = {
  PRE_SENSORY: ['lab_pre_cooking', 'lab_pre_moisture'],
  POST_SENSORY: ['lab_post_sensory', 'lab_post_sensory_moisture', 'lab_after_blend'],
  MOISTURE: ['lab_post_batch_moisture'],
};

// refId = the plan / sample open in the popup: its template holds only that one
export default function ProcessExcelButtons({ process, refId, onDone, style }) {
  const { can } = useAuth();
  const { toast } = useUi();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  if (Platform.OS !== 'web' || !RIGHTS[process].some((m) => can(m, 'create'))) return null;
  const download = async () => {
    setBusy(true);
    try { await downloadProcessTemplate(process, refId); } catch (e) { toast(errMsg(e)); }
    setBusy(false);
  };
  return (
    <View style={style}>
      <ExcelBar onTemplate={download} busy={busy} onUpload={() => setOpen(true)} />
      <LabExcelPreview visible={open} process={process} onDismiss={() => setOpen(false)} onDone={onDone} />
    </View>
  );
}
