// A Sondenschiff that arrives at its free position starts to stand there
// (#747, okf/features/auspex-probe-ship.md; owner, 2026-12-04): its state is
// 'hold' for the run time that was set at the launch (`hold`), the probes and
// the Promethium are used up with the hours (src/core/sonar.ts) and written to
// the fleet when it leaves (src/server/game/holding.ts, `endHold`). A second
// ship at the same position, one that arrived first, sends this one home.
import { SONAR_REPORT, sonarTitle } from '../../../core/sonar-texts.ts';
import type { Fleet } from '../../../core/types.ts';
import { type Ctx, addReport, coords } from '../../../server/game/context.ts';
import { turnBack } from '../../../server/game/missions.ts';
import { stationedAt } from '../../../server/game/sonar.ts';

export function onArrive(game: Ctx, ship: Fleet): void {
  if (stationedAt(game, ship.to, ship.id)) {
    addReport(
      game,
      ship.owner,
      {
        time: ship.arr,
        type: 'info',
        title: sonarTitle('taken', coords(ship.toC)),
        participants: [],
        text: SONAR_REPORT.taken,
      },
      { topic: 'fleet' },
    );
    return turnBack(game, ship);
  }
  ship.state = 'hold';
  game.fleets.save(ship);
  addReport(
    game,
    ship.owner,
    {
      time: ship.arr,
      type: 'info',
      title: sonarTitle('stands', coords(ship.toC)),
      participants: [],
      text: SONAR_REPORT.stands,
    },
    { topic: 'fleet' },
  );
}
