import React, { useRef, useState } from 'react';
import { View, Image } from 'react-native';
import { Text, Button, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import FormField from './FormField';
import { COLORS } from '../theme';
import { num } from '../productionUtils';
import { readScaleWeight, photoStatus } from '../ocrScale';

// How the photo check is shown under the photo
const NOTE = {
  busy: { icon: null, color: COLORS.grey, text: 'Reading the scale from the photo...' },
  match: { icon: 'check-circle', color: COLORS.ok, text: (s) => `Photo reads ${s}: matches the typed weight` },
  mismatch: { icon: 'alert-circle', color: COLORS.danger, text: (s) => `Photo reads ${s}, but you typed a different weight. Check the weight or retake the photo` },
  unread: { icon: 'help-circle-outline', color: COLORS.warn, text: () => 'Could not read the scale in the photo. Retake it with the display sharp and filling the frame' },
  failed: { icon: 'help-circle-outline', color: COLORS.warn, text: () => 'Photo reader could not start (no internet?). The photo is saved but not checked' },
  unavailable: { icon: 'information-outline', color: COLORS.grey, text: () => 'Photo check works in the browser version. The photo is saved as a record' },
};

// One bag: its own weight + a live camera photo of the weighing scale.
// The photo is read (free OCR, browser only) and compared with the typed weight.
export default function BagWeightCard({ no, bag, open, onOpen, onClose, onChange }) {
  const cam = useRef(null);
  const [perm, ask] = useCameraPermissions();
  const [ready, setReady] = useState(false);
  const [msg, setMsg] = useState('');

  const start = async () => {
    setMsg(''); setReady(false);
    const p = perm?.granted ? perm : await ask();
    if (p.granted) onOpen(); else setMsg('Allow camera access to take the photo');
  };

  const snap = async () => {
    try {
      const p = await cam.current.takePictureAsync({ quality: 0.4, base64: true });
      const raw = p.base64 || p.uri;
      const photo = raw.startsWith('data:') ? raw : `data:image/jpeg;base64,${raw}`;
      onChange({ photo, ocr: null, reads: null, shown: '' });
      onClose();
        } catch (e) { setMsg('Could not take the photo. Try again'); }
  };

  const chk = photoStatus(bag, num(bag.weight));
  const note = bag.photo ? { icon: 'image-check-outline', color: COLORS.grey, text: 'Photo saved. It is checked against the typed weight when you submit' } : null;
  return (
    <View style={{ borderWidth: 1, borderColor: chk.status === 'mismatch' ? COLORS.danger : COLORS.border, borderRadius: 12, padding: 12, marginBottom: 10 }}>
      <FormField label={`Bundled bag ${no} weight (kg) *`} numeric value={bag.weight} onChangeText={(t) => onChange({ weight: t })} />
      {open ? (
        <View>
          <CameraView ref={cam} facing="back" onCameraReady={() => setReady(true)} style={{ height: 240, marginBottom: 8 }} />
          <Button mode="contained" icon="camera" disabled={!ready} onPress={snap} buttonColor={COLORS.primary}>Capture</Button>
          <Button onPress={onClose} textColor={COLORS.text}>Close camera</Button>
        </View>
      ) : (
        <View>
          {!!bag.photo && <Image source={{ uri: bag.photo }} style={{ height: 160, marginBottom: 8 }} resizeMode="contain" />}
          {!!note && (
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
              {note.icon ? <MCI name={note.icon} size={16} color={note.color} /> : <ActivityIndicator size={14} color={note.color} />}
              <Text style={{ marginLeft: 6, flex: 1, fontSize: 12.5, fontWeight: '700', color: note.color }}>
                {typeof note.text === 'function' ? note.text(chk.shown || 'a different number') : note.text}
              </Text>
            </View>
          )}
          <Button mode="outlined" icon="camera" onPress={start} textColor={COLORS.text}>{bag.photo ? 'Retake photo' : 'Take photo'}</Button>
        </View>
      )}
      {!!msg && <Text style={{ color: COLORS.danger, marginTop: 4 }}>{msg}</Text>}
    </View>
  );
}