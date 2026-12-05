// `nova clock pause|resume|status|advance <duration>` (#654, owner,
// 2026-12-02). The state is stored in the database, where the server finds it
// at its next request and beat. Every change is audited. Fast-forward is
// refused in production; pause and resume work everywhere.
import {
  advance,
  formatDuration,
  gameNow,
  parseDuration,
  pause,
  resume,
} from '../core/game-clock.ts';
import { audited } from './audit.ts';
import type { Config } from './config.ts';
import type { Output } from './commands.ts';
import type { Ctx } from './game/context.ts';

const isoTime = (millis: number): string => new Date(millis).toISOString();

function status(context: Ctx, output: Output): void {
  const state = context.admin.clock();
  const wall = context.wall();
  const game = gameNow(state, wall);
  output.out(`Game clock: ${state.frozen === null ? 'running' : 'paused'}`);
  output.out(`Game time: ${isoTime(game)}`);
  output.out(`Wall time: ${isoTime(wall)}`);
  if (game !== wall)
    output.out(
      `The game time is ${formatDuration(game - wall)} ${game > wall ? 'ahead of' : 'behind'} the wall time.`,
    );
}

function setPaused(
  context: Ctx,
  verb: 'pause' | 'resume',
  output: Output,
): number {
  const wasPaused = context.admin.clock().frozen !== null;
  if (wasPaused === (verb === 'pause'))
    output.out(
      `The game clock is already ${wasPaused ? 'paused' : 'running'}.`,
    );
  else
    audited(
      context,
      {
        category: 'admin.write',
        action: verb === 'pause' ? 'clockPause' : 'clockResume',
        detail: { source: 'operator' },
      },
      () => {
        const state = context.admin.clock();
        const wall = context.wall();
        context.admin.saveClock(
          verb === 'pause' ? pause(state, wall) : resume(state, wall),
        );
      },
    );
  status(context, output);
  return 0;
}

function moveForward(
  context: Ctx,
  config: Config,
  text: string,
  output: Output,
): number {
  if (config.instance === 'production') {
    output.err(
      'The game time cannot be moved forward in production. Start the instance with NOVA_INSTANCE=demo or test.',
    );
    return 1;
  }
  const millis = parseDuration(text);
  if (millis === null) {
    output.err(
      `"${text}" is not a duration: use seconds, minutes, hours or days, e.g. 90s, 15m, 3h, 2d or 1h30m (at most one year).`,
    );
    return 1;
  }
  audited(
    context,
    {
      category: 'admin.write',
      action: 'clockAdvance',
      detail: { source: 'operator', millis },
    },
    () => context.admin.saveClock(advance(context.admin.clock(), millis)),
  );
  output.out(`The game time moved forward by ${formatDuration(millis)}.`);
  status(context, output);
  return 0;
}

/** The exit code, or 2 for a command it does not know. */
export function clockCommand(
  context: Ctx,
  config: Config,
  args: readonly string[],
  output: Output,
): number {
  const [verb, text] = args;
  if (verb === 'status' && args.length === 1) {
    status(context, output);
    return 0;
  }
  if ((verb === 'pause' || verb === 'resume') && args.length === 1)
    return setPaused(context, verb, output);
  if (verb === 'advance' && args.length === 2)
    return moveForward(context, config, text ?? '', output);
  output.err('Usage: nova clock pause|resume|status|advance <duration>');
  return 2;
}
