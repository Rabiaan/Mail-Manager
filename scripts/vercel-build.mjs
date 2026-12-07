import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { build } from 'esbuild';

const root = process.cwd();
const outputDir = path.join(root, '.vercel', 'output');
const functionsDir = path.join(outputDir, 'functions');
const staticDir = path.join(outputDir, 'static');

fs.rmSync(outputDir, { recursive: true, force: true });
fs.mkdirSync(staticDir, { recursive: true });

const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');
execFileSync(process.execPath, [viteBin, 'build'], {
  cwd: root,
  stdio: 'inherit',
});

fs.cpSync(path.join(root, 'dist'), staticDir, { recursive: true });

async function buildFunction(name, entryPoint) {
  const functionDir = path.join(functionsDir, `${name}.func`);
  fs.mkdirSync(functionDir, { recursive: true });

  await build({
    entryPoints: [entryPoint],
    outfile: path.join(functionDir, 'index.cjs'),
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'cjs',
    sourcemap: false,
    minify: false,
    external: ['pg-native'],
    logLevel: 'info',
  });

  fs.writeFileSync(
    path.join(functionDir, '.vc-config.json'),
    JSON.stringify(
      {
        runtime: 'nodejs22.x',
        handler: 'index.cjs',
        maxDuration: 60,
        launcherType: 'Nodejs',
      },
      null,
      2,
    ),
  );
}

await buildFunction(
  'api/router',
  path.join(root, 'src', 'server', 'vercel', 'router.ts'),
);
await buildFunction(
  'api/cron/worker',
  path.join(root, 'src', 'server', 'vercel', 'cron-worker.ts'),
);

fs.writeFileSync(
  path.join(outputDir, 'config.json'),
  JSON.stringify(
    {
      version: 3,
      routes: [
        { src: '^/api/cron/worker$', dest: '/api/cron/worker' },
        { src: '^/api(/.*)?$', dest: '/api/router' },
        { handle: 'filesystem' },
        { src: '^/(.*)$', dest: '/index.html' },
      ],
    },
    null,
    2,
  ),
);
