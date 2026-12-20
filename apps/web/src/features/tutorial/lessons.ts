import {
  applyMove, createGame, frozenSquares, legalMoves, parseSquare, squareName,
} from '@chess-ish/engine';
import { fromFen } from '@chess-ish/engine/fen';
import type { GameState, Move, MoveResult, RandomSource } from '@chess-ish/engine';

/** One shown position and the move that led to it. */
export interface Position extends Pick<MoveResult, 'state' | 'events'> {
  readonly move: Move | null;
}

interface Task {
  /** Whether a legal move is the one being practised. */
  readonly goal: (result: MoveResult, move: Move) => boolean;
  readonly hint: string;
  /** Said once the move has been made. */
  readonly done: string;
  /** A move that reaches the goal, for "Show me". */
  readonly solution: string;
  /** The opponent's answer, played by itself. */
  readonly reply?: string;
}

export interface Step {
  readonly text: string;
  readonly start: GameState;
  /** The learner has to move. */
  readonly task?: Task;
  /** Or moves to watch. */
  readonly demo?: readonly string[];
}

export interface Lesson {
  readonly id: string;
  readonly title: string;
  readonly summary: string;
  /** Keeps the learner's pieces at the bottom, whatever the settings say. */
  readonly followPieces: boolean;
  readonly steps: readonly Step[];
}

/** In a real game the choice is random. Here it must be the same every time. */
const CHOICE: RandomSource = { int: () => 1 };

/** "e2e4", or "a7a8" for a promotion to a queen. */
export function parseMove(state: GameState, text: string): Move {
  const from = parseSquare(text.slice(0, 2));
  const to = parseSquare(text.slice(2));
  const move = legalMoves(state, from).find((m) => m.to === to);
  if (!move) throw new Error(`${text} is not possible in this lesson`);
  return move;
}

export const advance = (state: GameState, move: Move): Position => ({ ...applyMove(state, move, CHOICE), move });

const after = (state: GameState, ...moves: readonly string[]): GameState =>
  moves.reduce((s, text) => advance(s, parseMove(s, text)).state, state);

const isMove = (text: string) => (_: MoveResult, { from, to }: Move): boolean =>
  squareName(from) + squareName(to) === text;
const captures = ({ events }: MoveResult): boolean => events.some((e) => e.type === 'captured');
const movesSentinel = ({ events }: MoveResult): boolean =>
  events.some((e) => e.type === 'moved' && e.piece === 'sentinel');
const movesOwnPiece = (result: MoveResult): boolean => !movesSentinel(result);
const mates = ({ state }: MoveResult): boolean => state.outcome?.reason === 'checkmate';
const freezes = (...squares: readonly string[]) => ({ state }: MoveResult): boolean => {
  const frozen = frozenSquares(state).map(squareName);
  return squares.every((s) => frozen.includes(s));
};

/** A short real game that two lessons share. The learner starts as White. */
const opening = after(createGame({ sentinelSquare: parseSquare('d5') }), 'e2e4', 'e7e5', 'g1f3', 'b8c6');
const turned = after(opening, 'f1c4');
const beforeDisable = after(turned, 'b1c3', 'd7d6', 'd2d3');
const disabled = after(beforeDisable, 'g8f6', 'h2h3');

export const LESSONS: readonly Lesson[] = [
  {
    id: 'chess', title: 'Chess basics', followPieces: true,
    summary: 'How the pieces move, check, checkmate and castling.',
    steps: [
      {
        text: 'You play White, at the bottom. A pawn moves one square forward, or two from its starting square. Move the pawn on e2 to e4: tap it, then tap the square, or drag it there.',
        start: fromFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq'),
        task: { goal: isMove('e2e4'), solution: 'e2e4', hint: 'Move the pawn from e2 to e4.', done: 'A good first move. It opens lines for your queen and bishop.' },
      },
      {
        text: 'Pawns go straight, but they capture diagonally. Capture the black pawn.',
        start: fromFen('4k3/8/8/3p4/4P3/8/8/4K3 w'),
        task: { goal: captures, solution: 'e4d5', hint: 'Your pawn captures one square diagonally forward.', done: 'Captured. You take a piece by moving onto its square.' },
      },
      {
        text: 'The rook moves any distance in straight lines. Capture the pawn with it.',
        start: fromFen('4k3/8/8/8/R5p1/8/8/4K3 w'),
        task: { goal: captures, solution: 'a4g4', hint: 'Slide the rook along the row to g4.', done: 'Right. A rook cannot jump: the first piece in its way stops it.' },
      },
      {
        text: 'The bishop moves any distance diagonally. The queen moves like a rook and a bishop together. Capture the pawn with your bishop.',
        start: fromFen('4k3/7p/8/8/8/3B4/8/4K3 w'),
        task: { goal: captures, solution: 'd3h7', hint: 'Follow the diagonal from d3 to h7.', done: 'Right. A bishop always stays on squares of one colour.' },
      },
      {
        text: 'The knight moves in an L: two squares one way and one to the side. It is the only piece that jumps over others. Capture the pawn on d5.',
        start: fromFen('4k3/8/8/3p4/3PP3/3PN3/8/4K3 w'),
        task: { goal: (r, m) => captures(r) && m.from === parseSquare('e3'), solution: 'e3d5', hint: 'Use the knight, not a pawn: two squares up, one to the left.', done: 'It jumped straight over your pawns.' },
      },
      {
        text: 'A pawn that reaches the far side becomes another piece, usually a queen. Promote your pawn.',
        start: fromFen('8/P6k/8/8/8/8/8/K7 w'),
        task: { goal: (_, m) => m.promotion !== undefined, solution: 'a7a8', hint: 'Move the pawn to a8 and choose a piece.', done: 'Promoted. Even a single pawn can decide a game.' },
      },
      {
        text: 'Castling moves king and rook together: the king goes two squares towards the rook. Neither may have moved before, and the king may not pass an attacked square. Castle now.',
        start: fromFen('4k3/pppp4/8/8/8/8/5PPP/4K2R w K'),
        task: { goal: isMove('e1g1'), solution: 'e1g1', hint: 'Move the king from e1 to g1. The rook follows by itself.', done: 'Your king is safer now, and the rook has joined the game.' },
      },
      {
        text: 'The black rook attacks your king. This is check, and you must end it: move the king away, capture the attacker, or block its line. Find a way out.',
        start: fromFen('4r1k1/8/8/8/8/8/3P1P2/B3K3 w'),
        task: { goal: () => true, solution: 'e1d1', hint: 'Move the king off the e-file.', done: 'The check is over. Moves that leave your king in check are not allowed.' },
      },
      {
        text: 'If there is no way out of check, it is checkmate and the game is won. Give checkmate in one move.',
        start: fromFen('6k1/5ppp/8/8/8/8/5PPP/R5K1 w'),
        task: { goal: mates, solution: 'a1a8', hint: 'The black king is shut in by its own pawns. Attack the back row.', done: 'Checkmate! The king is attacked and cannot escape.' },
      },
      {
        text: 'If a player is not in check but has no legal move, it is stalemate: a draw. Watch how a careless queen move throws away a win.',
        start: fromFen('7k/8/8/8/8/8/5Q2/K7 w'),
        demo: ['f2f7'],
      },
    ],
  },
  {
    id: 'rotation', title: 'Exchanging sides', followPieces: true,
    summary: 'What happens after every fifth move.',
    steps: [
      {
        text: 'In chess-ish the players exchange sides after every fifth move, counting the moves of both players. Four moves have been played. Make the fifth: move your bishop from f1 to c4, and watch the board.',
        start: opening,
        task: { goal: isMove('f1c4'), solution: 'f1c4', hint: 'Move the bishop from f1 to c4.', done: 'Nothing on the board moved, but you and your opponent swapped armies. You now command Black, and the board turned so that your new pieces are at the bottom.' },
      },
      {
        text: 'The players still take turns, so it is your opponent’s move, with the white army that has just moved. White moves twice in a row here. Watch.',
        start: turned,
        demo: ['b1c3'],
      },
      {
        text: 'Your turn, with the black pieces. Move any of them.',
        start: after(turned, 'b1c3'),
        task: { goal: movesOwnPiece, solution: 'd7d6', hint: 'Choose one of the black pieces, now at the bottom.', done: 'Exactly. Five moves later the sides are exchanged again, and you get the white army back.' },
      },
      {
        text: 'One rule comes with it: on the move just before an exchange you may not give check unless it is checkmate, because the same army moves again straight after and could take the king. Try to check the black king with your rook, then make another move.',
        start: fromFen('4k3/8/8/8/8/8/8/R5K1 w', { ply: 4 }),
        task: { goal: movesOwnPiece, solution: 'a1a7', hint: 'Any move that does not attack the king, such as the rook from a1 to a7.', done: 'Now the sides are exchanged: the rook belongs to your opponent, and the black king is yours.' },
      },
      {
        text: 'During a game a counter shows when the next exchange comes. Your own pieces stay at the bottom, so the board turns at every exchange. If you would rather keep White at the bottom, switch “Keep my pieces at the bottom” off in the settings.',
        start: turned,
      },
    ],
  },
  {
    id: 'disabling', title: 'Disabled pieces', followPieces: true,
    summary: 'The random event after every tenth move.',
    steps: [
      {
        text: 'After every tenth move one random piece is disabled. Eight moves have been played here, and you command Black since the exchange. Move your knight from g8 to f6, then see what your opponent’s move, the tenth, sets off.',
        start: beforeDisable,
        task: { goal: isMove('g8f6'), solution: 'g8f6', reply: 'h2h3', hint: 'Move the knight from g8 to f6.', done: 'The sides were exchanged again, so you have White back, and one of your pieces is now disabled. The badge on it counts the remaining moves.' },
      },
      {
        text: 'It is your bishop on c1. Try to move it: it refuses. Make any other move with your own pieces and wait for the answer.',
        start: disabled,
        task: { goal: movesOwnPiece, solution: 'a2a3', reply: 'h7h6', hint: 'Move one of your own pieces this time, not the Sentinel.', done: 'Two moves have passed, and your bishop can move again. It cost you one turn with that piece.' },
      },
      {
        text: 'The player concerned alternates: you after move 10, your opponent after move 20, and so on. A disabled piece can still be captured. Your opponent’s knight is disabled, so take it.',
        start: fromFen('4k3/8/8/3n4/4P3/8/8/4K3 w', { ply: 20, disabled: { pieceId: 'Bn@d5', movesLeft: 2 } }),
        task: { goal: captures, solution: 'e4d5', hint: 'Capture the knight with your pawn.', done: 'It had no chance to escape.' },
      },
      {
        text: 'The king and the Sentinel are never disabled, and the event never decides a game: a piece is spared if losing it could mean checkmate or stalemate. During a game a counter shows when the next event comes and whom it affects.',
        start: turned,
      },
    ],
  },
  {
    id: 'sentinel', title: 'The Sentinel', followPieces: true,
    summary: 'The neutral piece that both players may move.',
    steps: [
      {
        text: 'The green piece is the Sentinel. It belongs to nobody, and either player may move it instead of one of their own pieces. It moves like a rook. It sleeps until its first move. Wake it up.',
        start: createGame({ sentinelSquare: parseSquare('d5') }),
        task: { goal: movesSentinel, solution: 'd5a5', hint: 'Tap the Sentinel on d5, then any marked square.', done: 'The Sentinel is awake and stays awake for the rest of the game.' },
      },
      {
        text: 'The Sentinel cannot capture and cannot be captured, so it makes a perfect wall. The black pawn is about to become a queen. Stop it with the Sentinel.',
        start: fromFen('4k3/8/8/8/8/4K3/p7/7S w'),
        task: { goal: isMove('h1a1'), solution: 'h1a1', hint: 'Put the Sentinel on a1, right in front of the pawn.', done: 'The pawn can go no further. Nothing can pass the Sentinel.' },
      },
      {
        text: 'One rule limits it: a Sentinel move may never put a king in check. Here it stands between your rook and the black king. Try moving it sideways, then find a square where it may go.',
        start: fromFen('4k3/8/8/4S3/8/8/8/K3R3 w'),
        task: { goal: movesSentinel, solution: 'e5e4', hint: 'It has to stay between the rook and the king.', done: 'On the same line it still covers the king, so this is allowed.' },
      },
    ],
  },
  {
    id: 'freezing', title: 'Frozen pieces', followPieces: true,
    summary: 'What the Sentinel sees cannot move.',
    steps: [
      {
        text: 'Once awake, the Sentinel looks along its row and its column. The first piece it sees in each direction is frozen and cannot move. Here it freezes the rook on a4. Find the square from which it freezes the rook and the queen.',
        start: fromFen('4k3/8/3q4/8/r6S/8/8/6K1 w'),
        task: { goal: freezes('a4', 'd6'), solution: 'h4d4', hint: 'It must stand in the rook’s row and the queen’s column.', done: 'Both are frozen. It can hold up to four pieces at once.' },
      },
      {
        text: 'A frozen piece cannot run away, but it can be captured. Take the queen.',
        start: fromFen('4k3/8/3q4/8/r2S4/8/7B/6K1 w'),
        task: { goal: captures, solution: 'h2d6', hint: 'Your bishop on h2 reaches d6.', done: 'A free queen. Freeze first, then capture.' },
      },
      {
        text: 'The Sentinel freezes your pieces too. Your rook on d1 is frozen: try to move it. It only freezes the first piece it sees, so free the rook by putting your knight in front of it.',
        start: fromFen('4k3/8/8/8/3S4/8/8/1N1R2K1 w'),
        task: { goal: isMove('b1d2'), solution: 'b1d2', hint: 'Move the knight from b1 to d2.', done: 'The knight is frozen instead, and the rook is free again.' },
      },
    ],
  },
  {
    id: 'kings', title: 'Kings and check', followPieces: true,
    summary: 'Where the Sentinel and the kings meet.',
    steps: [
      {
        text: 'You are in check from the rook on e8. The Sentinel may be used as a shield. Block the check with it.',
        start: fromFen('4r1k1/8/8/8/S7/8/3P1P2/3QKB2 w'),
        task: { goal: movesSentinel, solution: 'a4e4', hint: 'Slide the Sentinel to e4, between the rook and your king.', done: 'Blocked. It now freezes the rook, and your king as well: kings can be frozen too.' },
      },
      {
        text: 'Freezing an attacker does not end a check. This rook is frozen, but it still attacks your king. Get out of check.',
        start: fromFen('4r2S/k7/8/8/8/8/8/4K3 w'),
        task: { goal: movesOwnPiece, solution: 'e1d1', hint: 'Move the king off the e-file.', done: 'Right. Frozen and disabled pieces cannot move, but they still attack and protect.' },
      },
      {
        text: 'A frozen king cannot step out of check. The black king on h8 is frozen by the Sentinel. Finish the game with your knight.',
        start: fromFen('7k/8/3N4/7S/8/8/8/K7 w'),
        task: { goal: mates, solution: 'd6f7', hint: 'From f7 the knight attacks h8.', done: 'Checkmate, with a single knight. Keep your own king out of the Sentinel’s sight.' },
      },
      {
        text: 'That is all you need. Two last details: the Sentinel itself never gives check, and if it is the only thing that can move, the game goes on and you have to move it.',
        start: fromFen('7k/8/8/8/3S4/8/8/K7 w'),
      },
    ],
  },
];
