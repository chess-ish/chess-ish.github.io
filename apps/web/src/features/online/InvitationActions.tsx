import { useNavigate } from 'react-router';
import controls from '../../styles/controls.module.css';
import { acceptInvitation, declineInvitation } from './lobbyStore.ts';
import { useAction } from './useAction.ts';

export function InvitationActions({ id, player }: { readonly id: string; readonly player: string }) {
  const navigate = useNavigate();
  const { busy, error, run } = useAction();
  return (
    <span className={controls.row}>
      {error && <span role="alert">{error}</span>}
      <button
        type="button" className={controls.primary} disabled={busy} aria-label={`Accept ${player}'s invitation`}
        onClick={run(async () => { await navigate(`/game/${await acceptInvitation(id)}`); })}
      >
        Accept
      </button>
      <button
        type="button" className={controls.button} disabled={busy} aria-label={`Decline ${player}'s invitation`}
        onClick={run(() => declineInvitation(id))}
      >
        Decline
      </button>
    </span>
  );
}
