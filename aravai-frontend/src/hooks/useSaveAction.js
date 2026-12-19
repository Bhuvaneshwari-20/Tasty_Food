import { useCallback, useRef, useState } from 'react';
import { errMsg } from '../api';

// One save behaviour for every lab form / popup:
//   * a second press while saving does nothing (no duplicate records)
//   * success: the caller's onDone runs (close the popup, refresh the list) only AFTER the server confirmed the save
//   * failure: nothing closes, the typed values stay, the server's own message is shown
// const { run, busy, error, setError } = useSaveAction();
// run(() => api.put(...), { success: 'Saved', onDone: () => { onSaved(); onDismiss(); } })
export default function useSaveAction(toast) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const run = useCallback(async (fn, { success, onDone } = {}) => {
    if (lock.current) return null;
    lock.current = true; setBusy(true); setError('');
    try {
      const r = await fn();
      if (success && toast) toast(success);
      if (onDone) await onDone(r);
      return r;
    } catch (e) {
      const m = errMsg(e);
      setError(m);
      if (toast) toast(m);
      return null;
    } finally {
      lock.current = false; setBusy(false);
    }
  }, [toast]);
  return { run, busy, error, setError };
}
