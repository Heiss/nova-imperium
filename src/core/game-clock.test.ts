import { describe, expect, it } from 'vitest';
import {
  advance,
  formatDuration,
  gameNow,
  MAX_ADVANCE,
  parseDuration,
  pause,
  resume,
  RUNNING,
} from './game-clock.ts';

describe('game clock (#654)', () => {
  it('runs like the wall clock until it is moved', () => {
    expect(gameNow(RUNNING, 5000)).toBe(5000);
  });

  it('stands still while paused and goes on from the pause on resume', () => {
    const paused = pause(RUNNING, 1000);
    expect(gameNow(paused, 1000)).toBe(1000);
    expect(gameNow(paused, 9000)).toBe(1000);
    const running = resume(paused, 9000);
    expect(gameNow(running, 9000)).toBe(1000);
    expect(gameNow(running, 12_000)).toBe(4000);
  });

  it('keeps an earlier skew over a pause and a resume', () => {
    const ahead = advance(RUNNING, 60_000);
    const paused = pause(ahead, 1000);
    expect(gameNow(paused, 50_000)).toBe(61_000);
    expect(gameNow(resume(paused, 50_000), 51_000)).toBe(62_000);
  });

  it('pauses and resumes twice without changing anything', () => {
    const paused = pause(RUNNING, 1000);
    expect(pause(paused, 7000)).toBe(paused);
    expect(resume(RUNNING, 7000)).toBe(RUNNING);
  });

  it('advances a running and a paused clock, never back', () => {
    expect(gameNow(advance(RUNNING, 3_600_000), 1000)).toBe(3_601_000);
    const paused = advance(pause(RUNNING, 1000), 500);
    expect(gameNow(paused, 99_999)).toBe(1500);
  });

  it('reads durations', () => {
    expect(parseDuration('90s')).toBe(90_000);
    expect(parseDuration('15m')).toBe(900_000);
    expect(parseDuration('3h')).toBe(10_800_000);
    expect(parseDuration('2d')).toBe(172_800_000);
    expect(parseDuration(' 1h30M ')).toBe(5_400_000);
    expect(parseDuration('365d')).toBe(MAX_ADVANCE);
  });

  it('refuses what is not a duration', () => {
    for (const wrong of [
      '',
      '0s',
      '-3h',
      '3',
      'h',
      '3x',
      '1.5h',
      '3 h',
      '366d',
    ])
      expect(parseDuration(wrong)).toBeNull();
  });

  it('writes durations for people', () => {
    expect(formatDuration(0)).toBe('0s');
    expect(formatDuration(93_784_000)).toBe('1d 2h 3m 4s');
    expect(formatDuration(-3_600_000)).toBe('1h');
  });
});
