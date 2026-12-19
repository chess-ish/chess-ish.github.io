import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import type { Lobby } from './lobbyStore.ts';

/** Opens a game that starts while this page is open, for example after an accepted invitation. */
export function useOpenNewGame(lobby: Lobby | null): void {
  const navigate = useNavigate();
  const known = useRef<ReadonlySet<string> | null>(null);
  useEffect(() => {
    if (!lobby) return;
    const started = known.current && lobby.games.find((g) => !known.current?.has(g.id));
    known.current = new Set(lobby.games.map((g) => g.id));
    if (started) void navigate(`/game/${started.id}`);
  }, [lobby, navigate]);
}
