/**
 * Fail fast when the API port is already in use (avoids nodemon EADDRINUSE crash loops).
 */
import net from 'node:net';
import { execSync } from 'node:child_process';

const port = Number(process.env.PORT ?? 3001);

function portInUse() {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', (err) => {
      resolve(err.code === 'EADDRINUSE');
    });
    server.once('listening', () => {
      server.close();
      resolve(false);
    });
    server.listen(port, '0.0.0.0');
  });
}

function owningPidsWindows() {
  try {
    const out = execSync(
      `powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique"`,
      { encoding: 'utf8' },
    );
    return out
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => /^\d+$/.test(line));
  } catch {
    return [];
  }
}

async function main() {
  if (!(await portInUse())) {
    return;
  }

  const pids = owningPidsWindows();
  console.error(
    `\nPort ${port} is already in use — only one API (legacy or DISHA) can run at a time.\n`,
  );
  if (pids.length > 0) {
    console.error(`Listening process ID(s): ${pids.join(', ')}`);
    console.error(`\nTo free the port (PowerShell):\n  Stop-Process -Id ${pids[0]} -Force\n`);
  } else {
    console.error(`Check listeners:\n  Get-NetTCPConnection -LocalPort ${port} -State Listen\n`);
  }
  console.error('Stop the other API terminal, then retry.\n');
  process.exit(1);
}

main();
