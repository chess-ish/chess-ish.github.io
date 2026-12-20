import { applyMove, createGame, parseSquare } from '@chess-ish/engine';
import type { GameEvent, GameState, MoveResult } from '@chess-ish/engine';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../src/app/routes.tsx';
import { useSettings } from '../src/features/settings/settingsStore.ts';
import { Board } from '../src/game/board/Board.tsx';
import { firstShown, nextShown } from '../src/game/board/change.ts';
import { cuesFor, playSounds, useMoveSounds } from '../src/game/sound.ts';

const sq = parseSquare;
const first = { int: () => 0 };

/** The results of the moves, one by one. */
function play(moves: string): MoveResult[] {
  let state = createGame({ sentinelSquare: sq('d4') });
  return moves.split(' ').map((m) => {
    const result = applyMove(state, { from: sq(m.slice(0, 2)), to: sq(m.slice(2)) }, first);
    state = result.state;
    return result;
  });
}
const sounds = (events: readonly GameEvent[]) => cuesFor(events).map((c) => c.sound);
const FIVE = 'a2a3 a7a6 b2b3 b7b6 c2c3';

/** Stands in for Web Audio and counts what is started. */
let started = 0;
let volumes: number[] = [];
class FakeAudio {
  state = 'running'; currentTime = 0; sampleRate = 100; destination = {};
  node = () => {
    const param = {
      set value(v: number) { volumes.push(v); },
      setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {},
    };
    const node = {
      gain: param, frequency: { ...param }, connect: (next: unknown) => next, start: () => { started++; }, stop() {},
    };
    return node;
  };
  createGain = this.node; createOscillator = this.node; createBiquadFilter = this.node; createBufferSource = this.node;
  createBuffer = () => ({ getChannelData: () => new Float32Array(10) });
}

beforeEach(() => {
  started = 0;
  volumes = [];
  vi.stubGlobal('AudioContext', FakeAudio);
  useSettings.setState(useSettings.getInitialState());
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('sounds of a move', () => {
  it('tells quiet moves, captures and turns apart', () => {
    expect(sounds(play('a2a3')[0]!.events)).toEqual(['move']);
    expect(sounds(play('e2e4 d7d5 e4d5')[2]!.events)).toEqual(['capture']);
    expect(sounds(play(FIVE)[4]!.events)).toEqual(['move', 'turn']);
  });
  it('plays the waking Sentinel once, and later only its ice', () => {
    const [woken] = play('d4d5');
    expect(sounds(woken!.events)).toContain('sentinel');
    expect(sounds(woken!.events)).not.toContain('freeze');
    expect(sounds([{ type: 'freezeChanged', frozen: ['x'], thawed: [] } as unknown as GameEvent])).toEqual(['move', 'freeze']);
    expect(sounds([{ type: 'freezeChanged', frozen: [], thawed: ['x'] } as unknown as GameEvent])).toEqual(['move']);
  });
  it('plays the end instead of the check', () => {
    const check = { type: 'check' } as unknown as GameEvent;
    const ended = { type: 'ended' } as unknown as GameEvent;
    expect(sounds([check])).toEqual(['move', 'check']);
    expect(sounds([check, ended])).toEqual(['move', 'end']);
  });
  it('the disabling is heard after the board has turned', () => {
    const cues = cuesFor([{ type: 'rotated' }, { type: 'disabled' }] as unknown as GameEvent[]);
    const at = (name: string) => cues.find((c) => c.sound === name)!.after;
    expect(at('disable')).toBeGreaterThan(at('turn') + 0.9);
  });
});

describe('playing sounds', () => {
  it('follows the settings', () => {
    const cue = [{ sound: 'check', after: 0 }] as const;
    useSettings.setState({ sound: false });
    playSounds(cue);
    useSettings.setState({ sound: true, volume: 0 });
    playSounds(cue);
    expect(started).toBe(0);
    useSettings.setState({ volume: 0.3 });
    playSounds(cue);
    expect(started).toBeGreaterThan(0);
    expect(volumes).toContain(0.3);
  });
  it('is heard for new moves and endings only', () => {
    const { rerender } = renderHook(
      ({ ply, over }) => useMoveSounds(ply, [{ type: 'moved' }] as unknown as GameEvent[], over), { initialProps: { ply: 7, over: false } },
    );
    expect(started).toBe(0);
    const heard = (ply: number, over: boolean) => {
      started = 0;
      rerender({ ply, over });
      return started > 0;
    };
    expect(heard(8, false)).toBe(true);
    expect(heard(8, false)).toBe(false);
    expect(heard(8, true)).toBe(true);
    expect(heard(8, true)).toBe(false);
    expect(heard(0, false)).toBe(false);
    expect(heard(5, false)).toBe(false);
  });
  it('can be switched off and set in the settings', () => {
    render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/settings'] })} />);
    fireEvent.change(screen.getByRole('slider', { name: 'Volume' }), { target: { value: '25' } });
    expect(useSettings.getState().volume).toBe(0.25);
    expect(started).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Sounds' }));
    expect(useSettings.getState().sound).toBe(false);
    expect(screen.queryByRole('slider')).toBeNull();
  });
});

describe('what the board animates', () => {
  const steps = play(FIVE);
  const four = steps[3]!.state;
  const five = steps[4]!.state;

  it('turns when the view follows the player across the exchange, with every figure starting from its old place', () => {
    const shown = nextShown(firstShown(four, false), five, true);
    expect(shown.turned).toBe(true);
    expect(shown.from.get('sentinel')).toBe(sq('d4'));
    expect(shown.from.get('A-pawn-c')).toBe(sq('c2'));
  });
  it('does not turn when the view stays, or on other moves', () => {
    expect(nextShown(firstShown(four, false), five, false).turned).toBe(false);
    expect(nextShown(firstShown(steps[2]!.state, false), four, false).turned).toBe(false);
  });
  it('does not turn when moves are skipped or taken back', () => {
    expect(nextShown(firstShown(steps[2]!.state, false), five, true).turned).toBe(false);
    expect(nextShown(firstShown(five, true), four, false).turned).toBe(false);
  });
  it('shows the captured piece where it stood, also when the board turns', () => {
    const quiet = play('e2e4 d7d5 e4d5');
    expect(nextShown(firstShown(quiet[1]!.state, false), quiet[2]!.state, false).captured)
      .toMatchObject({ square: sq('d5'), piece: { owner: 'B', type: 'pawn' } });
    const turning = play('e2e4 d7d5 a2a3 a7a6 e4d5');
    expect(nextShown(firstShown(turning[3]!.state, false), turning[4]!.state, true))
      .toMatchObject({ turned: true, captured: { square: sq('d5') } });
    expect(nextShown(firstShown(four, false), five, false).captured).toBeNull();
  });

  describe('in the browser', () => {
    const board = (state: GameState, flipped = false) => (
      <Board
        state={state} flipped={flipped} interactive lastMove={[]} showLegalMoves showCoordinates
        onMove={() => {}} onMessage={() => {}}
      />
    );
    const animate = vi.fn(() => ({ finished: new Promise(() => {}) }));
    beforeEach(() => {
      animate.mockClear();
      Object.assign(Element.prototype, { animate });
    });
    afterEach(() => { delete (Element.prototype as Partial<Element>).animate; });

    it('moves the board and blocks clicks while it turns', () => {
      const { rerender } = render(board(four));
      rerender(board(five, true));
      expect(animate).toHaveBeenCalled();
      expect(screen.getByRole('grid').style.pointerEvents).toBe('none');
    });
    it('stays still for people who prefer less motion', () => {
      vi.stubGlobal('matchMedia', () => ({ matches: true }));
      const { rerender } = render(board(four));
      rerender(board(five, true));
      expect(animate).not.toHaveBeenCalled();
      expect(screen.getByRole('grid').style.pointerEvents).toBe('');
    });
  });
});

describe('coordinates', () => {
  const shown = (flipped: boolean, showCoordinates = true) => {
    const { container, unmount } = render(
      <Board
        state={createGame({ sentinelSquare: sq('d4') })} flipped={flipped} interactive lastMove={[]} showLegalMoves
        showCoordinates={showCoordinates} onMove={() => {}} onMessage={() => {}}
      />,
    );
    const text = [...container.querySelectorAll('[class*=coordinates] span')].map((e) => e.textContent).join('');
    unmount();
    return text;
  };
  it('follow the view, and can be hidden', () => {
    expect(shown(false)).toBe('8a7b6c5d4e3f2g1h');
    expect(shown(true)).toBe('1h2g3f4e5d6c7b8a');
    expect(shown(false, false)).toBe('');
  });
});

describe('fallen figures', () => {
  const fallen = (state: GameState) => {
    render(
      <Board
        state={state} flipped={false} interactive={false} lastMove={[]} showLegalMoves showCoordinates
        onMove={() => {}} onMessage={() => {}}
      />,
    );
    return [...document.querySelectorAll('[data-fallen]')].map((e) => e.closest('[data-figure]')!.getAttribute('data-figure'));
  };
  const mated = play('f2f3 e7e6 g2g4 d8h4').at(-1)!.state;

  it('the king falls when its player has lost', () => {
    expect(fallen(mated)).toEqual(['A-king-e']);
  });
  it('no king falls in a draw or during the game', () => {
    expect(fallen({ ...mated, outcome: { winner: null, reason: 'agreement' } as unknown as GameState['outcome'] })).toEqual([]);
    expect(fallen(play('f2f3 e7e6 g2g4')[2]!.state)).toEqual([]);
  });
  it('a disabled piece lies down', () => {
    const { state } = play(`${FIVE} d2d3 c7c6 e2e3 d7d6 f2f3`).at(-1)!;
    expect(fallen(state)).toEqual([state.disabled!.pieceId]);
  });
});

describe('the example game on the menu', () => {
  const open = () => render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/'] })} />);
  const places = () => [...document.querySelectorAll<HTMLElement>('[data-figure]')].map((e) => e.style.transform).join();

  it('plays by itself to the end, starts again and can be paused', () => {
    vi.useFakeTimers();
    open();
    const seen = new Set<string>();
    for (let i = 0; i < 30; i++) {
      seen.add(places());
      act(() => { vi.advanceTimersByTime(3_300); });
    }
    expect(seen.size).toBeGreaterThan(20);
    fireEvent.click(screen.getByRole('button', { name: 'Pause the example game' }));
    const paused = places();
    act(() => { vi.advanceTimersByTime(10_000); });
    expect(places()).toBe(paused);
  });
  it('stands still for people who prefer less motion, until they start it', () => {
    vi.useFakeTimers();
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    open();
    const before = places();
    act(() => { vi.advanceTimersByTime(10_000); });
    expect(places()).toBe(before);
    fireEvent.click(screen.getByRole('button', { name: 'Play the example game' }));
    act(() => { vi.advanceTimersByTime(3_300); });
    expect(places()).not.toBe(before);
  });
  it('is out of reach for the keyboard and screen readers', () => {
    open();
    expect(screen.queryByRole('grid')).toBeNull();
    expect(document.querySelector('[role=grid]')!.closest('[inert]')).not.toBeNull();
  });
});
