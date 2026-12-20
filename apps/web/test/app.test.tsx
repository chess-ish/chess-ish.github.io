import { createGame, parseSquare } from '@chess-ish/engine';
import type { GameState, Move } from '@chess-ish/engine';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../src/app/routes.tsx';
import { useLocalGame } from '../src/features/local-game/localGameStore.ts';
import { useSettings } from '../src/features/settings/settingsStore.ts';
import { Board } from '../src/game/board/Board.tsx';

const sq = parseSquare;

function open(path: string) {
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />);
  return userEvent.setup();
}

const square = (name: string): HTMLElement =>
  screen.getByRole('button', { name: new RegExp(`^${name},`) });

async function play(user: ReturnType<typeof userEvent.setup>, moves: string) {
  for (const move of moves.split(' ')) {
    await user.click(square(move.slice(0, 2)));
    await user.click(square(move.slice(2, 4)));
  }
}

beforeEach(() => {
  const sentinelSquare = sq('d4');
  useLocalGame.setState({
    game: {
      state: createGame({ sentinelSquare }), record: { sentinelSquare, moves: [] }, history: [], ending: null,
    },
  });
  useSettings.setState(useSettings.getInitialState());
});

describe('pages', () => {
  it('menu leads to a new game', async () => {
    useLocalGame.setState({ game: null });
    const user = open('/');
    await user.click(screen.getByRole('link', { name: 'Two players, one device' }));
    await user.click(screen.getByRole('button', { name: 'Start game' }));
    expect(screen.getByRole('grid', { name: 'Chessboard' })).toBeTruthy();
    expect(screen.getByText('Player 1 to move (white)')).toBeTruthy();
  });
  it('unknown addresses get a way back', () => {
    open('/nowhere');
    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to the menu' })).toBeTruthy();
  });
  it('settings change and are saved', async () => {
    const user = open('/settings');
    expect(useSettings.getState().followPieces).toBe(true);
    await user.click(screen.getByRole('checkbox', { name: 'Keep my pieces at the bottom' }));
    expect(useSettings.getState().followPieces).toBe(false);
    expect(localStorage.getItem('chess-ish.settings')).toContain('"followPieces":false');
  });
  it('keep pieces at the bottom for everyone who saved settings before the exchange of armies', async () => {
    const saved = (version: number) => JSON.stringify({ state: { followPieces: false, sound: false }, version });
    localStorage.setItem('chess-ish.settings', saved(1));
    await useSettings.persist.rehydrate();
    expect(useSettings.getState()).toMatchObject({ followPieces: true, sound: false });
    // A choice made since then is kept.
    localStorage.setItem('chess-ish.settings', saved(2));
    await useSettings.persist.rehydrate();
    expect(useSettings.getState()).toMatchObject({ followPieces: false, sound: false });
  });
});

describe('playing', () => {
  it('a whole game to checkmate, then a new one', async () => {
    const user = open('/play/local');
    await play(user, 'f2f3 e7e5 g2g4 d8h4');
    expect(screen.getByText('Player 2 wins. Checkmate.')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Move history' })).getByText('Qh4#')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Resign' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'New game' }));
    expect(screen.getByText('No moves yet.')).toBeTruthy();
  });
  it('exchanges sides after the fifth move and says so', async () => {
    const user = open('/play/local');
    await play(user, 'g1f3 g8f6 b1c3 b8c6 a2a3');
    expect(screen.getByText(/The players exchanged sides/).textContent).toContain('Player 2 now commands White');
    expect(square('e1').getAttribute('aria-label')).toBe('e1, white king');
    expect(screen.getByText('Player 2 to move (white)')).toBeTruthy();
  });
  it('refuses a check just before an exchange', async () => {
    const user = open('/play/local');
    await play(user, 'e2e4 d7d6 a2a3 a7a6');
    await user.click(square('f1'));
    await user.click(square('b5'));
    expect(screen.getByText(/No check on the move before the sides are exchanged/)).toBeTruthy();
  });
  it('the view follows the player if the setting is on', async () => {
    useSettings.setState({ followPieces: true });
    const user = open('/play/local');
    const bars = () => screen.getAllByRole('region', { name: /^Player/ }).map((e) => e.getAttribute('aria-label'));
    expect(bars()).toEqual(['Player 2', 'Player 1']);
    await play(user, 'g1f3 g8f6 b1c3 b8c6 a2a3');
    expect(bars()).toEqual(['Player 2', 'Player 1']);
    useSettings.setState({ followPieces: false });
    await screen.findByText('Player 2 to move (white)');
    await vi.waitFor(() => expect(bars()).toEqual(['Player 1', 'Player 2']));
  });
  it('a disabled piece is announced, marked and refused', async () => {
    const user = open('/play/local');
    await play(user, 'g1f3 g8f6 b1c3 b8c6 a2a3 d2d3 d7d6 e2e3 e7e6 h2h3');
    expect(screen.getByText(/is disabled for two moves/)).toBeTruthy();
    const piece = screen.getByRole('button', { name: /disabled, 2 moves left/ });
    await user.click(piece);
    expect(screen.getByText(/That piece is disabled for now/)).toBeTruthy();
  });
  it('the Sentinel wakes up and freezes', async () => {
    const user = open('/play/local');
    expect(screen.getByText('asleep until someone moves it')).toBeTruthy();
    await play(user, 'd4d5');
    expect(screen.getByText(/The Sentinel is awake/)).toBeTruthy();
    await user.click(square('d7'));
    expect(screen.getByText('That piece is frozen: the Sentinel can see it.')).toBeTruthy();
    expect(screen.getByText('Player 2 to move (black)')).toBeTruthy();
  });
  it('resigning asks first', async () => {
    const user = open('/play/local');
    await user.click(screen.getByRole('button', { name: 'Resign' }));
    await user.click(screen.getByRole('button', { name: 'Keep playing' }));
    expect(useLocalGame.getState().game!.state.outcome).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Resign' }));
    await user.click(screen.getByRole('button', { name: 'Resign' }));
    expect(screen.getByText('Player 2 wins. Resignation.')).toBeTruthy();
  });
  it('works with the keyboard alone', async () => {
    const user = open('/play/local');
    square('e2').focus();
    await user.keyboard('{Enter}{ArrowUp}{ArrowUp}{Enter}');
    expect(square('e4').getAttribute('aria-label')).toBe('e4, white pawn');
    square('e7').focus();
    await user.keyboard('{Enter}{Escape}');
    expect(screen.queryByRole('button', { name: /legal move/ })).toBeNull();
  });
});

describe('dragging', () => {
  it('moves a piece and does not swallow the next key press', async () => {
    const user = open('/play/local');
    const board = screen.getByRole('grid');
    board.getBoundingClientRect = () => new DOMRect(0, 0, 800, 800);
    board.setPointerCapture = () => {};
    const centre = (name: string) => ({
      clientX: (name.charCodeAt(0) - 97) * 100 + 50, clientY: (8 - Number(name[1])) * 100 + 50,
      button: 0, isPrimary: true, pointerId: 1,
    });
    const drag = (from: string, to: string) => {
      fireEvent.pointerDown(square(from), centre(from));
      fireEvent.pointerMove(board, centre(to));
      fireEvent.pointerUp(board, centre(to));
      fireEvent.click(board); // what browsers send after a captured drag
    };
    drag('e2', 'e3');
    expect(square('e3').getAttribute('aria-label')).toBe('e3, white pawn');
    drag('e7', 'e2'); // refused: the piece goes back
    expect(square('e7').getAttribute('aria-label')).toBe('e7, black pawn');
    await new Promise((resolve) => { setTimeout(resolve); });
    square('e7').focus();
    await user.keyboard('{Enter}');
    expect(screen.getAllByRole('button', { name: /legal move/ })).toHaveLength(2);
  });
});

describe('promotion', () => {
  /** A's pawn on b7 with b8 empty. */
  function promotionState(): GameState {
    const start = createGame({ sentinelSquare: sq('d4') });
    const board = [...start.board];
    board[sq('b7')] = board[sq('b2')]!;
    board[sq('b2')] = null;
    board[sq('b8')] = null;
    return { ...start, board };
  }
  function show(onMove: (move: Move) => void) {
    render(
      <Board
        state={promotionState()} flipped={false} interactive lastMove={[]} showLegalMoves showCoordinates
        onMove={onMove} onMessage={() => {}}
      />,
    );
    return userEvent.setup();
  }
  it('asks for a piece before moving', async () => {
    const onMove = vi.fn<(move: Move) => void>();
    const user = show(onMove);
    await user.click(square('b7'));
    await user.click(square('b8'));
    expect(onMove).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'knight' }));
    expect(onMove).toHaveBeenCalledWith({ from: sq('b7'), to: sq('b8'), promotion: 'knight' });
  });
  it('can be cancelled', async () => {
    const onMove = vi.fn<(move: Move) => void>();
    const user = show(onMove);
    await user.click(square('b7'));
    await user.click(square('b8'));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onMove).not.toHaveBeenCalled();
  });
});
