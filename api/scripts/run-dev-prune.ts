import '../src/config/load-env.js';
import { stdin, stdout } from 'node:process';
import { prisma } from '../src/lib/prisma.js';
import {
  assertDevMode,
  assertPrunePassword,
  formatPruneCliError,
  runPrune,
  type PruneTarget,
} from '../src/lib/dev-prune.js';

function promptHidden(question: string): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!stdin.isTTY) {
      reject(new Error('Enter the prune password interactively (stdin is not a TTY).'));
      return;
    }
    stdout.write(question);
    const wasRaw = stdin.isRaw;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    let value = '';
    const cleanup = () => {
      stdin.removeListener('data', onData);
      stdin.setRawMode(wasRaw ?? false);
      stdin.pause();
    };
    const onData = (char: string) => {
      if (char === '\n' || char === '\r' || char === '\u0004') {
        cleanup();
        stdout.write('\n');
        resolve(value);
        return;
      }
      if (char === '\u0003') {
        cleanup();
        stdout.write('\n');
        process.exit(1);
      }
      if (char === '\u0008' || char === '\u007f') {
        value = value.slice(0, -1);
        return;
      }
      if (char.length === 1 && char >= ' ') value += char;
    };
    stdin.on('data', onData);
  });
}

export async function runPruneCli(target: PruneTarget) {
  try {
    assertDevMode();
    const password = await promptHidden('Prune password: ');
    assertPrunePassword(password);
    const result = await runPrune(target);
    console.log(JSON.stringify(result, null, 2));
  } catch (err) {
    console.error(formatPruneCliError(err));
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}
