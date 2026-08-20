import { seedDefaultSettings } from '../../src/lib/settings.js';
import { isDirectRun, runSeedCli } from './run-cli.js';

export async function seedProductionSettings() {
  await seedDefaultSettings();
  console.log('Settings: missing keys filled from defaults (existing values kept)');
}

if (isDirectRun(import.meta.url)) {
  await runSeedCli('settings', seedProductionSettings);
}
