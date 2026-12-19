import { useState } from 'react';
import { errorText } from './api.ts';

/** Runs a request to the server from a button: one at a time, with its error as text. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = (action: () => Promise<unknown>) => () => {
    setBusy(true);
    setError(null);
    action().catch((e: unknown) => setError(errorText(e))).finally(() => setBusy(false));
  };
  return { busy, error, run };
}
