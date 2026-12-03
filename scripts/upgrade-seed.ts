// Writes the database of the last release with the players of the upgrade
// compare (src/test/upgrade-state/, #653), for the Compose job to put into the
// volume of the old image:
//   node scripts/upgrade-seed.ts <folder> [<release tag>]
// <folder>/nova.sqlite is the database, <folder>/volume.json says which
// release and schema it has and who is in it. Without a tag it takes the last.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { seedVolume } from '../src/test/upgrade-state/volume.ts';

async function main(): Promise<number> {
  const [folder, version] = process.argv.slice(2);
  if (!folder) {
    console.error(
      'Usage: node scripts/upgrade-seed.ts <folder> [<release tag>]',
    );
    return 2;
  }
  const volume = await seedVolume(process.cwd(), folder, version, Date.now());
  writeFileSync(
    path.join(folder, 'volume.json'),
    `${JSON.stringify(volume, null, 2)}\n`,
  );
  console.log(
    `${volume.release}: schema ${volume.schema}, ${volume.players.length} players in ${folder}`,
  );
  return 0;
}

if (import.meta.main) {
  try {
    process.exitCode = await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
