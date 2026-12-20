import type { GameEvent } from '@chess-ish/engine';
import { useEffect, useRef } from 'react';
import { useSettings } from '../features/settings/settingsStore.ts';

/**
 * Sounds are computed, not recorded: wood for pieces, glass for the Sentinel.
 * Nothing has to be downloaded, and no one else's recordings are used.
 */
export type Sound = 'move' | 'capture' | 'turn' | 'disable' | 'sentinel' | 'freeze' | 'check' | 'end';

interface Cue {
  readonly sound: Sound;
  /** Seconds after the move, in step with the animation. */
  readonly after: number;
}

/** What a move sounds like. The sides are exchanged before a piece can be disabled. */
export function cuesFor(events: readonly GameEvent[]): readonly Cue[] {
  const has = (type: GameEvent['type']): boolean => events.some((e) => e.type === type);
  const cues: Cue[] = [{ sound: has('captured') ? 'capture' : 'move', after: 0 }];
  const froze = events.some((e) => e.type === 'freezeChanged' && e.frozen.length > 0);
  if (has('sentinelActivated')) cues.push({ sound: 'sentinel', after: 0.12 });
  else if (froze) cues.push({ sound: 'freeze', after: 0.15 });
  if (has('rotated')) cues.push({ sound: 'turn', after: 0.35 });
  if (has('disabled')) cues.push({ sound: 'disable', after: 1.5 });
  if (has('ended')) cues.push({ sound: 'end', after: 0.35 });
  else if (has('check')) cues.push({ sound: 'check', after: 0.18 });
  return cues;
}

let context: AudioContext | null = null;
let noise: AudioBuffer | null = null;

function audio(): AudioContext | null {
  if (typeof AudioContext === 'undefined') return null;
  context ??= new AudioContext();
  // Browsers keep sound off until the page has been touched.
  if (context.state === 'suspended') void context.resume().catch(() => {});
  return context;
}

function hiss(ctx: AudioContext): AudioBufferSourceNode {
  if (!noise) {
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const samples = noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  }
  const source = ctx.createBufferSource();
  source.buffer = noise;
  return source;
}

/** A volume that rises at once and dies away. */
function fading(ctx: AudioContext, out: AudioNode, at: number, level: number, length: number): GainNode {
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(level, at + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  gain.connect(out);
  return gain;
}

function tone(
  ctx: AudioContext, out: AudioNode, at: number, pitch: number, level: number, length: number,
  type: OscillatorType = 'sine', endPitch = pitch,
): void {
  const source = ctx.createOscillator();
  source.type = type;
  source.frequency.setValueAtTime(pitch, at);
  source.frequency.exponentialRampToValueAtTime(endPitch, at + length);
  source.connect(fading(ctx, out, at, level, length));
  source.start(at);
  source.stop(at + length);
}

/** A wooden piece set down on a wooden board. */
function knock(ctx: AudioContext, out: AudioNode, at: number, pitch: number, level: number): void {
  tone(ctx, out, at, pitch, level, 0.11, 'sine', pitch * 0.55);
  const click = hiss(ctx);
  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = pitch * 7;
  click.connect(band).connect(fading(ctx, out, at, level * 0.8, 0.035));
  click.start(at, 0, 0.05);
}

/** The board sliding round on the table, and settling. */
function rumble(ctx: AudioContext, out: AudioNode, at: number): void {
  const length = 0.95;
  const source = hiss(ctx);
  const low = ctx.createBiquadFilter();
  low.type = 'lowpass';
  low.frequency.setValueAtTime(140, at);
  low.frequency.linearRampToValueAtTime(620, at + length / 2);
  low.frequency.linearRampToValueAtTime(140, at + length);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.linearRampToValueAtTime(0.35, at + length / 2);
  gain.gain.linearRampToValueAtTime(0.0001, at + length);
  source.connect(low).connect(gain).connect(out);
  source.start(at, 0, length);
  knock(ctx, out, at + length, 150, 0.5);
}

const PLAYERS: Readonly<Record<Sound, (ctx: AudioContext, out: AudioNode, at: number) => void>> = {
  move: (c, o, t) => knock(c, o, t, 230, 0.6),
  capture: (c, o, t) => { knock(c, o, t, 310, 0.45); knock(c, o, t + 0.055, 190, 0.7); },
  turn: rumble,
  disable: (c, o, t) => [0, 0.1, 0.17, 0.21].forEach((d, i) => knock(c, o, t + d, 340 - i * 35, 0.5 - i * 0.1)),
  sentinel: (c, o, t) => [523, 784, 1175].forEach((p, i) => tone(c, o, t + i * 0.09, p, 0.16, 1.1)),
  freeze: (c, o, t) => [1760, 2349].forEach((p, i) => tone(c, o, t + i * 0.05, p, 0.08, 0.5)),
  check: (c, o, t) => { tone(c, o, t, 587, 0.16, 0.16, 'triangle'); tone(c, o, t + 0.13, 440, 0.18, 0.32, 'triangle'); },
  end: (c, o, t) => [294, 440, 587, 740].forEach((p, i) => tone(c, o, t + i * 0.12, p, 0.15, 1.2, 'triangle')),
};

export function playSounds(cues: readonly Cue[]): void {
  const { sound, volume } = useSettings.getState();
  if (!sound || volume === 0) return;
  const ctx = audio();
  if (!ctx) return;
  const out = ctx.createGain();
  out.gain.value = volume;
  out.connect(ctx.destination);
  for (const cue of cues) PLAYERS[cue.sound](ctx, out, ctx.currentTime + 0.01 + cue.after);
}

/** Plays the sounds of each new move, but none for moves that were already there. */
export function useMoveSounds(ply: number, events: readonly GameEvent[], over: boolean): void {
  const heard = useRef({ ply, over });
  useEffect(() => {
    const before = heard.current;
    heard.current = { ply, over };
    if (ply === before.ply + 1 && events.length > 0) playSounds(cuesFor(events));
    // A resignation, a draw or a lost clock ends the game without a move.
    else if (ply === before.ply && over && !before.over) playSounds([{ sound: 'end', after: 0 }]);
  }, [ply, over, events]);
}
