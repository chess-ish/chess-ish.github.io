import { useEffect, useState } from 'react';

interface Result<T> {
  readonly key: string;
  readonly value?: T;
  readonly failed?: boolean;
}

/**
 * Loads a value for a key, such as an id from the address. `load` must be the same
 * function every time. Answers for an earlier key are dropped.
 */
export function useLoaded<T>(load: (key: string) => Promise<T>, key: string) {
  const [result, setResult] = useState<Result<T> | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let stopped = false;
    load(key).then(
      (value) => { if (!stopped) setResult({ key, value }); },
      () => { if (!stopped) setResult({ key, failed: true }); },
    );
    return () => { stopped = true; };
  }, [load, key, attempt]);
  const current = result?.key === key ? result : null;
  return {
    value: current?.value,
    failed: current?.failed === true,
    retry: () => {
      setResult(null);
      setAttempt(attempt + 1);
    },
  };
}
