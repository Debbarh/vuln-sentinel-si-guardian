import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { verifyMacBundle, verifyMacInstaller } from './mac-package-integrity.mjs';

test('macOS seals, artifact contents and pinned runtime survive distribution', { skip: process.platform !== 'darwin' }, () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'cyber-skill-sign-test-'));
  const app = path.join(temporary, 'Fixture.app');
  const resources = path.join(app, 'Contents/Resources');
  const run = (command, args) => execFileSync(command, args, { stdio: 'pipe', timeout: 180000 });
  const sign = () => run('/usr/bin/codesign', ['--force', '--sign', '-', app]);
  try {
    fs.mkdirSync(path.join(app, 'Contents/MacOS'), { recursive: true });
    fs.mkdirSync(path.join(resources, 'network-runtime'), { recursive: true });
    fs.copyFileSync('/usr/bin/true', path.join(app, 'Contents/MacOS/fixture'));
    fs.writeFileSync(path.join(app, 'Contents/Info.plist'), '<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>com.cyber-skill.integrity-fixture</string><key>CFBundleExecutable</key><string>fixture</string><key>CFBundlePackageType</key><string>APPL</string><key>CFBundleShortVersionString</key><string>1.0.0</string></dict></plist>');
    fs.writeFileSync(path.join(resources, 'app.asar'), 'synthetic packaging fixture, never executed');
    const runtime = path.join(resources, 'network-runtime/pinned.txt');
    fs.writeFileSync(runtime, 'pinned-runtime');
    const options = { version: '1.0.0', bundleId: 'com.cyber-skill.integrity-fixture', manifest: { files: { 'pinned.txt': createHash('sha256').update('pinned-runtime').digest('hex') } } };
    assert.throws(() => verifyMacBundle(app, options), /resource seal/);
    sign();
    const expected = verifyMacBundle(app, options);
    assert.equal(expected.deepStrictSignatureVerified, true);
    assert.equal(expected.appleTrustVerified, false);
    assert.throws(() => verifyMacBundle(app, { ...options, version: '2.0.0' }), /version differs/);
    assert.throws(() => verifyMacBundle(app, { ...options, bundleId: 'wrong.id' }), /identifier differs/);
    const zip = path.join(temporary, 'fixture.zip');
    run('/usr/bin/ditto', ['-c', '-k', '--keepParent', app, zip]);
    assert.equal(verifyMacInstaller(zip, expected, options).extractedOrMountedVerified, true);
    assert.throws(() => verifyMacInstaller(zip, { ...expected, asarSha256: 'wrong' }, options), /application differs/);
    const imageSource = path.join(temporary, 'image-source');
    fs.mkdirSync(imageSource);
    run('/usr/bin/ditto', [app, path.join(imageSource, 'Fixture.app')]);
    const dmg = path.join(temporary, 'fixture.dmg');
    run('/usr/bin/hdiutil', ['create', '-srcfolder', imageSource, '-format', 'UDZO', '-volname', 'CS integrity fixture', dmg]);
    assert.equal(verifyMacInstaller(dmg, expected, options).extractedOrMountedVerified, true);
    fs.appendFileSync(path.join(resources, 'app.asar'), 'tamper');
    assert.throws(() => verifyMacBundle(app, options));
    sign();
    fs.writeFileSync(runtime, 'changed-runtime');
    sign();
    assert.throws(() => verifyMacBundle(app, options), /pinned network runtime/);
    assert.throws(() => verifyMacBundle(app, { ...options, manifest: { files: { '../bad': 'a'.repeat(64) } } }), /Invalid runtime manifest path/);
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
});
