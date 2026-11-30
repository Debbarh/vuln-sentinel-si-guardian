import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const run = (command, args) => execFileSync(command, args, {
  encoding: 'utf8', timeout: 180000, stdio: ['pipe', 'pipe', 'pipe'],
});
const plist = file => JSON.parse(run('/usr/bin/plutil', ['-convert', 'json', '-o', '-', file]));
const sha = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

// Checks integrity, not Developer ID trust or Apple notarization. Never clear
// quarantine, re-sign an installed app, or change Gatekeeper settings here.
export function verifyMacBundle(app, { version, bundleId, manifest } = {}) {
  if (process.platform !== 'darwin') throw Error('macOS verification requires macOS');
  const seal = path.join(app, 'Contents/_CodeSignature/CodeResources');
  if (!fs.existsSync(seal)) throw Error('Missing macOS bundle resource seal');
  run('/usr/bin/codesign', ['--verify', '--deep', '--strict', '--verbose=2', app]);
  const info = plist(path.join(app, 'Contents/Info.plist'));
  if (version && info.CFBundleShortVersionString !== version) throw Error('macOS bundle version differs');
  if (bundleId && info.CFBundleIdentifier !== bundleId) throw Error('macOS bundle identifier differs');
  if (typeof info.CFBundleExecutable !== 'string' || path.basename(info.CFBundleExecutable) !== info.CFBundleExecutable) throw Error('Invalid macOS executable');
  const executable = path.join(app, 'Contents/MacOS', info.CFBundleExecutable);
  const resources = path.join(app, 'Contents/Resources');
  if (manifest) for (const [name, pin] of Object.entries(manifest.files)) {
    if (!name || path.isAbsolute(name) || name.includes('\\') || name.split('/').some(p => !p || p === '.' || p === '..') || !/^[a-f0-9]{64}$/.test(pin)) throw Error('Invalid runtime manifest path');
    const file = path.join(resources, 'network-runtime', name);
    if (!fs.lstatSync(file).isFile() || fs.lstatSync(file).isSymbolicLink() || sha(file) !== pin) throw Error('Signing changed pinned network runtime: ' + name);
  }
  const asar = path.join(resources, 'app.asar');
  return {
    bundleId: info.CFBundleIdentifier, version: info.CFBundleShortVersionString,
    executableSha256: sha(executable), asarSha256: fs.existsSync(asar) ? sha(asar) : null,
    resourceSealSha256: sha(seal), resourceSealVerified: true, deepStrictSignatureVerified: true,
    appleTrustVerified: false,
  };
}

function onlyApp(directory) {
  const apps = fs.readdirSync(directory).filter(name => name.endsWith('.app'));
  if (apps.length !== 1) throw Error('Expected one macOS application');
  return path.join(directory, apps[0]);
}

export function verifyMacInstaller(file, expected, options) {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'cyber-skill-package-verify-'));
  let mounted = false;
  try {
    let app;
    if (file.endsWith('.zip')) {
      const extracted = path.join(temporary, 'zip');
      run('/usr/bin/ditto', ['-x', '-k', file, extracted]);
      app = onlyApp(extracted);
    } else if (file.endsWith('.dmg')) {
      run('/usr/bin/hdiutil', ['verify', file]);
      const mountpoint = path.join(temporary, 'volume');
      fs.mkdirSync(mountpoint);
      run('/usr/bin/hdiutil', ['attach', '-readonly', '-nobrowse', '-noautoopen', '-mountpoint', mountpoint, file]);
      mounted = mountpoint;
      app = onlyApp(mountpoint);
    } else throw Error('Unsupported macOS installer');
    const proof = verifyMacBundle(app, options);
    for (const key of ['bundleId', 'version', 'executableSha256', 'asarSha256', 'resourceSealSha256']) {
      if (proof[key] !== expected[key]) throw Error('Distributed macOS application differs: ' + key);
    }
    return { ...proof, artifact: path.basename(file), extractedOrMountedVerified: true };
  } finally {
    if (mounted) run('/usr/bin/hdiutil', ['detach', mounted]);
    fs.rmSync(temporary, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) throw Error('Pass the path of the application to verify');
  console.log(JSON.stringify(verifyMacBundle(path.resolve(process.argv[2])), null, 2));
}
