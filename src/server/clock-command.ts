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
import type { Ctx } from './game/context.ts';

interface Output {
  out: (line: string) => void;
  err: (line: string) => void;
}

const iso = (ms: number): string => new Date(ms).toISOString();

function status(ctx: Ctx, o: Output): void {
  const state = ctx.admin.clock();
  const wall = ctx.wall();
  const game = gameNow(state, wall);
  o.out(`Game clock: ${state.frozen === null ? 'running' : 'paused'}`);
  o.out(`Game time: ${iso(game)}`);
  o.out(`Wall time: ${iso(wall)}`);
  if (game !== wall)
    o.out(
      `The game time is ${formatDuration(game - wall)} ${game > wall ? 'ahead of' : 'behind'} the wall time.`,
    );
}

function setPaused(ctx: Ctx, sub: 'pause' | 'resume', o: Output): number {
  const wasPaused = ctx.admin.clock().frozen !== null;
  if (wasPaused === (sub === 'pause'))
    o.out(`The game clock is already ${wasPaused ? 'paused' : 'running'}.`);
  else
    audited(
      ctx,
      {
        category: 'admin.write',
        action: sub === 'pause' ? 'clockPause' : 'clockResume',
        detail: { source: 'operator' },
      },
      () => {
        const state = ctx.admin.clock();
        const wall = ctx.wall();
        ctx.admin.saveClock(
          sub === 'pause' ? pause(state, wall) : resume(state, wall),
        );
      },
    );
  status(ctx, o);
  return 0;
}

function moveForward(ctx: Ctx, cfg: Config, text: string, o: Output): number {
  if (cfg.instance === 'production') {
    o.err(
      'The game time cannot be moved forward in production. Start the instance with NOVA_INSTANCE=demo or test.',
    );
    return 1;
  }
  const ms = parseDuration(text);
  if (ms === null) {
    o.err(
      `"${text}" is not a duration: use seconds, minutes, hours or days, e.g. 90s, 15m, 3h, 2d or 1h30m (at most one year).`,
    );
    return 1;
  }
  audited(
    ctx,
    {
      category: 'admin.write',
      action: 'clockAdvance',
      detail: { source: 'operator', ms },
    },
    () => ctx.admin.saveClock(advance(ctx.admin.clock(), ms)),
  );
  o.out(`The game time moved forward by ${formatDuration(ms)}.`);
  status(ctx, o);
  return 0;
}

/** The exit code, or 2 for a command it does not know. */
export function clockCommand(
  ctx: Ctx,
  cfg: Config,
  args: readonly string[],
  o: Output,
): number {
  const [sub, arg] = args;
  if (sub === 'status' && args.length === 1) {
    status(ctx, o);
    return 0;
  }
  if ((sub === 'pause' || sub === 'resume') && args.length === 1)
    return setPaused(ctx, sub, o);
  if (sub === 'advance' && args.length === 2)
    return moveForward(ctx, cfg, arg!, o);
  o.err('Usage: nova clock pause|resume|status|advance <duration>');
  return 2;
}
