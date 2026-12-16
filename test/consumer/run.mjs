import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import lock from '../../package-lock.json' with { type: 'json' };

// Keep the app outside the repository so it can only load the packed library.
const temp = mkdtempSync(join(tmpdir(), 'mailgun-consumer-'));
const npm = process.env.npm_execpath;
const pkg = lock.packages[''];
const archive = `mindik-mailgun-nestjs-${pkg.version}.tgz`;

function testConsumer(nest, reflectMetadata) {
  const cwd = join(temp, `nest-${nest}`);
  mkdirSync(cwd);
  console.log(`Testing ${archive} with NestJS ${nest}`);

  const dependencies = {
    [pkg.name]: `file:../${archive}`,
    '@nestjs/common': nest,
    '@nestjs/core': nest,
    'reflect-metadata': reflectMetadata,
    rxjs: lock.packages['node_modules/rxjs'].version,
  };
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({ private: true, dependencies }));
  copyFileSync(join(import.meta.dirname, 'main.mjs'), join(cwd, 'main.mjs'));

  const options = { cwd, stdio: 'inherit' };
  execFileSync(
    process.execPath,
    [npm, 'install', '--ignore-scripts', '--strict-peer-deps', '--no-audit', '--no-fund'],
    options,
  );
  execFileSync(process.execPath, ['main.mjs'], options);

  const root = join(cwd, 'node_modules', pkg.name);
  assert.deepEqual(readdirSync(root).sort(), ['LICENSE', 'README.md', 'dist', 'package.json']);
  const files = readdirSync(join(root, 'dist'));
  assert.ok(files.includes('index.d.ts'));
  for (const file of files) {
    assert.match(file, /\.(js|d\.ts)$/);
    assert.doesNotMatch(file, /\.(spec|test)\./);
  }
}

try {
  execFileSync(process.execPath, [npm, 'pack', '--pack-destination', temp], { stdio: 'inherit' });

  // Nest 8 and 9 require reflect-metadata 0.1.x.
  testConsumer('8.4.7', '0.1.14');
  testConsumer('9.4.3', '0.1.14');
  testConsumer(
    lock.packages['node_modules/@nestjs/core'].version,
    lock.packages['node_modules/reflect-metadata'].version,
  );

  if (process.env.NPM_PACK_DESTINATION) {
    copyFileSync(join(temp, archive), join(process.env.NPM_PACK_DESTINATION, archive));
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}
