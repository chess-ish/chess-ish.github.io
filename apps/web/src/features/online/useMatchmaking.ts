import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { errorText, RefusedError, rpc } from './api.ts';

const POLL = 3_000;

/** Waits in the queue while `since` is set, and opens the game once there is one. */
export function useMatchmaking() {
  const navigate = useNavigate();
  const [since, setSince] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (since === null) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function ask(): Promise<void> {
      try {
        const game = await rpc<string | null>('find_match');
        if (!active) return;
        setError(null);
        if (game) {
          active = false;
          void navigate(`/game/${game}`);
          return;
        }
      } catch (e) {
        if (!active) return;
        setError(errorText(e));
        if (e instanceof RefusedError) {
          setSince(null);
          return;
        }
      }
      timer = setTimeout(() => void ask(), POLL);
    }
    void ask();
    return () => {
      clearTimeout(timer);
      if (!active) return;
      active = false;
      // If a game was found in this very moment, the player is taken to it or sees it in the banner.
      void rpc('leave_queue').catch(() => null);
    };
  }, [since, navigate]);

  return {
    since, error,
    search: () => { setError(null); setSince(Date.now()); },
    cancel: () => setSince(null),
  };
}
