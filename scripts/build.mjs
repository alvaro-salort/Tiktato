import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const srcDir = path.join(rootDir, 'src');
const distAppDir = path.join(rootDir, 'dist-app');

const strict =
  process.argv.includes('--strict') ||
  (!process.argv.includes('--allow-missing') && process.env.BUILD_ALLOW_MISSING !== '1');

const NODE_EXTERNALS = ['electron', 'electron-updater', 'piratetok-live-js', 'ws'];

const built = [];
const missing = [];

function rel(filePath) {
  return path.relative(rootDir, filePath).replaceAll('\\', '/');
}

function listTsFiles(dir, { exclude = [] } = {}) {
  if (!fs.existsSync(dir)) return [];
  const excluded = new Set(exclude);
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isFile() &&
        entry.name.endsWith('.ts') &&
        !entry.name.endsWith('.d.ts') &&
        !excluded.has(entry.name)
    )
    .map((entry) => path.join(dir, entry.name))
    .sort();
}

async function buildBundle({ label, entry, outfile, options }) {
  if (!fs.existsSync(entry)) {
    missing.push(label || rel(entry));
    return;
  }
  fs.mkdirSync(path.dirname(outfile), { recursive: true });
  await esbuild.build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    logLevel: 'silent',
    ...options
  });
  built.push(rel(outfile));
}

function copyFile({ label, candidates, dest }) {
  const source = candidates.find((candidate) => fs.existsSync(candidate));
  if (!source) {
    missing.push(label || rel(candidates[0]));
    return;
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(source, dest);
  built.push(rel(dest));
}

function copyDir({ label, candidates, dest }) {
  const source = candidates.find((candidate) => fs.existsSync(candidate));
  if (!source) {
    missing.push(label || rel(candidates[0]));
    return;
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(source, dest, { recursive: true });
  built.push(`${rel(dest)}/`);
}

async function main() {
  fs.rmSync(distAppDir, { recursive: true, force: true });
  fs.mkdirSync(distAppDir, { recursive: true });

  const tasks = [];

  // 1. Electron main entry
  tasks.push(
    buildBundle({
      label: 'src/main/index.ts',
      entry: path.join(srcDir, 'main', 'index.ts'),
      outfile: path.join(distAppDir, 'main', 'index.cjs'),
      options: {
        format: 'cjs',
        platform: 'node',
        target: 'node22',
        external: NODE_EXTERNALS
      }
    })
  );

  // 2. Preload scripts
  for (const name of ['main', 'studio']) {
    tasks.push(
      buildBundle({
        label: `src/preload/${name}.ts`,
        entry: path.join(srcDir, 'preload', `${name}.ts`),
        outfile: path.join(distAppDir, 'preload', `${name}.cjs`),
        options: {
          format: 'cjs',
          platform: 'node',
          target: 'node22',
          external: ['electron']
        }
      })
    );
  }

  // 3. Testable Node CJS modules in dist-app/lib/*.cjs for src/main/*.ts (except index.ts) and src/shared/*.ts
  const mainLibEntries = listTsFiles(path.join(srcDir, 'main'), { exclude: ['index.ts'] });
  const sharedLibEntries = listTsFiles(path.join(srcDir, 'shared'));
  if (mainLibEntries.length === 0) {
    missing.push('src/main/*.ts (lib modules)');
  }
  if (sharedLibEntries.length === 0) {
    missing.push('src/shared/*.ts (lib modules)');
  }
  for (const entry of [...mainLibEntries, ...sharedLibEntries]) {
    const base = path.basename(entry, '.ts');
    tasks.push(
      buildBundle({
        label: rel(entry),
        entry,
        outfile: path.join(distAppDir, 'lib', `${base}.cjs`),
        options: {
          format: 'cjs',
          platform: 'node',
          target: 'node22',
          external: NODE_EXTERNALS
        }
      })
    );
  }

  // Pure Jar physics & renderer helper modules for direct unit testing
  tasks.push(
    buildBundle({
      label: 'src/overlay/jar-logic.ts',
      entry: path.join(srcDir, 'overlay', 'jar-logic.ts'),
      outfile: path.join(distAppDir, 'lib', 'jar-logic.cjs'),
      options: {
        format: 'cjs',
        platform: 'node',
        target: 'node22',
        external: NODE_EXTERNALS
      }
    }),
    buildBundle({
      label: 'src/renderer/lib/helpers.ts',
      entry: path.join(srcDir, 'renderer', 'lib', 'helpers.ts'),
      outfile: path.join(distAppDir, 'lib', 'renderer-helpers.cjs'),
      options: {
        format: 'cjs',
        platform: 'node',
        target: 'node22',
        external: NODE_EXTERNALS
      }
    })
  );

  // 4. Shared browser ESM modules
  for (const name of ['audio-engine', 'tts-engine', 'utils']) {
    tasks.push(
      buildBundle({
        label: `src/shared/${name}.ts`,
        entry: path.join(srcDir, 'shared', `${name}.ts`),
        outfile: path.join(distAppDir, 'shared', `${name}.js`),
        options: {
          format: 'esm',
          platform: 'browser',
          target: 'es2022'
        }
      })
    );
  }

  // 5. Renderer bundles & static assets
  tasks.push(
    buildBundle({
      label: 'src/renderer/theme-init.ts',
      entry: path.join(srcDir, 'renderer', 'theme-init.ts'),
      outfile: path.join(distAppDir, 'renderer', 'theme-init.js'),
      options: {
        format: 'iife',
        platform: 'browser',
        target: 'es2022'
      }
    })
  );
  tasks.push(
    buildBundle({
      label: 'src/renderer/app.tsx',
      entry: path.join(srcDir, 'renderer', 'app.tsx'),
      outfile: path.join(distAppDir, 'renderer', 'app.js'),
      options: {
        format: 'esm',
        platform: 'browser',
        target: 'es2022',
        jsx: 'automatic',
        jsxImportSource: 'preact'
      }
    })
  );

  // 6. Overlay bundles
  for (const name of ['overlay', 'jar']) {
    tasks.push(
      buildBundle({
        label: `src/overlay/${name}.ts`,
        entry: path.join(srcDir, 'overlay', `${name}.ts`),
        outfile: path.join(distAppDir, 'overlay', `${name}.js`),
        options: {
          format: 'esm',
          platform: 'browser',
          target: 'es2022'
        }
      })
    );
  }

  await Promise.all(tasks);

  // Mark dist-app/shared as ESM so Node test imports work cleanly alongside browser ESM
  const sharedOutDir = path.join(distAppDir, 'shared');
  if (fs.existsSync(sharedOutDir)) {
    fs.writeFileSync(
      path.join(sharedOutDir, 'package.json'),
      `${JSON.stringify({ type: 'module' }, null, 2)}\n`,
      'utf8'
    );
  }

  // Static renderer files & assets
  copyFile({
    label: 'src/renderer/index.html',
    candidates: [path.join(srcDir, 'renderer', 'index.html')],
    dest: path.join(distAppDir, 'renderer', 'index.html')
  });
  copyFile({
    label: 'src/renderer/styles.css',
    candidates: [path.join(srcDir, 'renderer', 'styles.css')],
    dest: path.join(distAppDir, 'renderer', 'styles.css')
  });
  copyDir({
    label: 'src/renderer/assets',
    candidates: [path.join(srcDir, 'renderer', 'assets')],
    dest: path.join(distAppDir, 'renderer', 'assets')
  });

  // Static overlay files & assets
  for (const file of ['index.html', 'overlay.css', 'jar.html', 'jar.css']) {
    copyFile({
      label: `src/overlay/${file}`,
      candidates: [path.join(srcDir, 'overlay', file)],
      dest: path.join(distAppDir, 'overlay', file)
    });
  }
  copyFile({
    label: 'src/overlay/matter.min.js',
    candidates: [path.join(srcDir, 'overlay', 'matter.min.js')],
    dest: path.join(distAppDir, 'overlay', 'matter.min.js')
  });
  copyDir({
    label: 'src/overlay/assets',
    candidates: [path.join(srcDir, 'overlay', 'assets')],
    dest: path.join(distAppDir, 'overlay', 'assets')
  });

  if (strict && missing.length > 0) {
    console.error(`[build] Strict mode failed. Missing targets (${missing.length}):`);
    for (const item of missing) {
      console.error(`  - ${item}`);
    }
    process.exit(1);
  }

  const suffix = missing.length > 0 ? ` (${missing.length} pending targets skipped)` : '';
  console.log(`[build] Built ${built.length} targets into dist-app/${suffix}`);
}

main().catch((error) => {
  console.error('[build] Failed:', error);
  process.exit(1);
});
