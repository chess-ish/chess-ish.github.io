import { PieceIcon } from '../../game/board/PieceIcon.tsx';
import type { Avatar } from './accountStore.ts';

/** A player's chosen figure. */
export const AvatarIcon = ({ avatar }: { readonly avatar: Avatar }) => (
  <PieceIcon occupant={avatar === 'sentinel' ? avatar : { id: avatar, type: avatar, owner: 'A', color: 'white' }} />
);
