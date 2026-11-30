import{createRequire}from'node:module';import{createHash}from'node:crypto';import{fileURLToPath}from'node:url';import path from'node:path';import fs from'node:fs';
import {verifyMacBundle,verifyMacInstaller} from './mac-package-integrity.mjs';
const root=fileURLToPath(new URL('../../',import.meta.url)),desktop=path.join(root,'tools/inventory-desktop'),release=path.join(desktop,'release'),require=createRequire(path.join(desktop,'package.json'));
const{getCurrentFuseWire,FuseV1Options}=require('@electron/fuses'),asar=require('@electron/asar');
const expected={RunAsNode:48,EnableCookieEncryption:49,EnableNodeOptionsEnvironmentVariable:48,EnableNodeCliInspectArguments:48,EnableEmbeddedAsarIntegrityValidation:49,OnlyLoadAppFromAsar:49};
const folders=fs.readdirSync(release,{withFileTypes:true}).filter(e=>e.isDirectory()).map(e=>path.join(release,e.name));let archive,binary;
for(const folder of folders){const mac=fs.readdirSync(folder).find(n=>n.endsWith('.app'));if(mac){binary=path.join(folder,mac);archive=path.join(binary,'Contents/Resources/app.asar');break;}const candidate=path.join(folder,'resources/app.asar');if(fs.existsSync(candidate)){archive=candidate;const names=fs.readdirSync(folder);binary=process.platform==='win32'?path.join(folder,names.find(n=>n.endsWith('.exe'))):path.join(folder,'cyber-skill-inventory-desktop');break;}}
if(!archive||!binary)throw Error('Packaged application not found');const wire=await getCurrentFuseWire(binary);for(const[name,value]of Object.entries(expected))if(wire[FuseV1Options[name]]!==value)throw Error('Unexpected fuse '+name);
const entries=asar.listPackage(archive).map(name=>name.replaceAll('\\','/'));if(entries.some(n=>/\/(?:qa|fixtures|node_modules)\//.test(n)||/\/(?:\.env|collector\.enc|identity\.pem)$/.test(n)))throw Error('Unwanted file in distributed package');
function*walk(dir){for(const entry of fs.readdirSync(dir,{withFileTypes:true})){const file=path.join(dir,entry.name);if(entry.isDirectory())yield*walk(file);else yield file;}}
let verified=0;for(const file of walk(path.join(desktop,'build'))){const relative=path.relative(desktop,file).split(path.sep).join('/'),actual=asar.extractFile(archive,path.normalize(relative));if(!actual.equals(fs.readFileSync(file)))throw Error('Packaged source differs: '+relative);verified++;}
const code=asar.extractFile(archive,path.join('build','runtime.cjs')).toString();if(/CS_DESKTOP_QA_|QA-PASSWORD|SNMP-AUTH-SECRET|NOT-A-REAL-KEY/.test(code))throw Error('Fixture data in runtime');
const resources=path.dirname(archive);for(const name of['electron-LICENSE.txt','LICENSES.chromium.html'])if(!fs.existsSync(path.join(resources,'licenses',name)))throw Error('Missing Electron licence');
async function hash(file){const h=createHash('sha256');for await(const chunk of fs.createReadStream(file))h.update(chunk);return h.digest('hex');}
const version=JSON.parse(fs.readFileSync(path.join(desktop,'package.json'),'utf8')).version,osName=({darwin:'mac',win32:'win',linux:'linux'})[process.platform];
const artifacts={};for(const name of fs.readdirSync(release))if(name.startsWith('Cyber-Skill-Collector-'+version+'-'+osName+'-')&&/\.(?:dmg|zip|exe|AppImage|deb)$/.test(name))artifacts[name]=await hash(path.join(release,name));const required=({darwin:['.dmg','.zip'],win32:['.exe'],linux:['.AppImage','.deb']})[process.platform];if(!required||required.some(ext=>!Object.keys(artifacts).some(name=>name.endsWith(ext))))throw Error('Missing current-version installer artifact');
const native=JSON.parse(fs.readFileSync(path.join(root,'.codex/artifacts/cyber-skill/desktop-client/native-qa.json'),'utf8'));if(!native.passed||!native.realOsEncryption||!native.encryptedRestartPassed||!native.reassociationPassed||!native.recoveryExportPassed||native.runtime.platform!==process.platform)throw Error('Native qualification missing');
const currentHashes=Object.fromEntries([...walk(path.join(desktop,'build'))].map(file=>[path.relative(desktop,file).split(path.sep).join('/'),createHash('sha256').update(fs.readFileSync(file)).digest('hex')]));if(!native.buildHashes||Object.keys(native.buildHashes).length!==Object.keys(currentHashes).length||Object.entries(currentHashes).some(([name,sha])=>native.buildHashes[name]!==sha))throw Error('Native checks belong to a different build');
const glpi=JSON.parse(fs.readFileSync(path.join(root,'.codex/artifacts/cyber-skill/desktop-client/glpi-qa.json'),'utf8'));
if(!glpi.passed||!glpi.generatedReportValidated||!glpi.signedFixtureTransmission||!glpi.reviewRequired||glpi.platform!==process.platform||glpi.arch!==process.arch)throw Error('Real GLPI generation qualification missing');
for(const file of ['src/glpi-local.mjs','src/glpi-runner.pl','src/engine.mjs','shared/client.mjs'])if(glpi.sourceHashes?.[file]!==createHash('sha256').update(fs.readFileSync(path.join(desktop,file))).digest('hex'))throw Error('GLPI qualification belongs to different sources');
const snmp=JSON.parse(fs.readFileSync(path.join(root,'.codex/artifacts/cyber-skill/desktop-client/snmp-qa.json'),'utf8'));
const manifestBytes=fs.readFileSync(path.join(desktop,'network-runtime-manifest.json')),networkManifest=JSON.parse(manifestBytes);
if(!snmp.passed||!snmp.snmpV3AuthPriv||!snmp.signedNetworkTransmission||snmp.platform!==process.platform||snmp.arch!==process.arch||snmp.runtimeManifestSha256!==createHash('sha256').update(manifestBytes).digest('hex'))throw Error('SNMP wire qualification missing');
for(const[file,pin]of Object.entries(snmp.sourceHashes))if(createHash('sha256').update(fs.readFileSync(path.join(desktop,file))).digest('hex')!==pin)throw Error('SNMP qualification source drift');
for(const[file,pin]of Object.entries(networkManifest.files)){
 if(!file||path.isAbsolute(file)||file.includes('\\')||file.split('/').some(p=>!p||p==='..'||p==='.')||!/^[a-f0-9]{64}$/.test(pin))throw Error('Invalid network resource path');
 const actual=path.join(resources,'network-runtime',file);if(!fs.lstatSync(actual).isFile()||fs.lstatSync(actual).isSymbolicLink()||await hash(actual)!==pin)throw Error('Network resource differs: '+file);
}
let macIntegrity;
if(process.platform==='darwin'){
 const options={version,bundleId:'com.cyber-skill.inventory.collector',manifest:networkManifest};
 const bundle=verifyMacBundle(binary,options);
 const installers=Object.keys(artifacts).map(name=>verifyMacInstaller(path.join(release,name),bundle,options));
 macIntegrity={bundle,installers,developerIdSigned:false,notarized:false};
}
const proof={macIntegrity,channel:'preview',version:JSON.parse(fs.readFileSync(path.join(desktop,'package.json'),'utf8')).version,sourceCommit:process.env.GITHUB_SHA??null,qualifiedRuntime:native.runtime,nativeChecks:native.checks,packagedFilesVerified:verified,productionFusesVerified:true,qaExcluded:true,thirdPartyLicencesIncluded:true,notarized:false,localGenerationQualified:true,glpiVersion:glpi.glpi,automaticCollection:true,networkDiscoveryQualified:true,reassociationQualified:true,recoveryExportQualified:true,snmpRuntimeManifestSha256:snmp.runtimeManifestSha256,actualCustomerRequests:0,fixtureNetworkOnly:true,artifacts};fs.writeFileSync(path.join(release,'qualification.json'),JSON.stringify(proof,null,2)+'\n');fs.writeFileSync(path.join(release,'SHA256SUMS'),Object.entries(artifacts).map(([name,sha])=>sha+'  '+name).join('\n')+'\n');console.log(JSON.stringify(proof));
