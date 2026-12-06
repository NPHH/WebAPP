import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {fileURLToPath, pathToFileURL} from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const scriptId = '1EGXf6N4yjPIdwkfP-4C2ofoXsJ8z1FFUf5FhSQ_B5Q6N5QNPVYB40kZI';
const deploymentId = 'AKfycbz2uw-LTbM_8HOsjFEy4mABGrIPEDmZ4eW4-taza190XImx30enhaoueT-V1iikRnf6';
const claspPackage = 'C:/Users/OneBee/AppData/Roaming/npm/node_modules/@google/clasp/';
const sources = new Map([
  ['Index', path.join(dir, 'Index.html')],
  ['CSS', path.join(dir, 'CSS.html')],
  ['Java', path.join(dir, 'Java.html')],
  ['WebApp', path.join(dir, 'WebApp.gs')],
  ['Statistics', path.join(dir, 'Statistics.gs')]
]);

const {initAuth} = await import(pathToFileURL(claspPackage + 'build/src/auth/auth.js'));
const {initClaspInstance} = await import(pathToFileURL(claspPackage + 'build/src/core/clasp.js'));
const {google} = await import(pathToFileURL(claspPackage + 'node_modules/googleapis/build/src/index.js'));
const auth = await initAuth({userKey:'default'});
const clasp = await initClaspInstance({credentials:auth.credentials, configFile:path.join(dir, '.clasp.json')});
assert.equal(clasp.options.project.scriptId, scriptId, 'Unexpected Apps Script project');

const localSources = new Map();
for (const [remotePath, localPath] of sources) localSources.set(remotePath, await fs.readFile(localPath, 'utf8'));
const clientScripts = [...localSources.get('Java').matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)];
assert.ok(clientScripts.length >= 2, 'Java.html script blocks are missing');
clientScripts.forEach(match => new vm.Script(match[1]));
new vm.Script(localSources.get('WebApp'));
new vm.Script(localSources.get('Statistics'));
assert.match(localSources.get('Index'), /id="otherSubjectInput"[^>]*maxlength="100"/);
assert.match(localSources.get('Java'), /function statisticsPrintHtml\(data\)/);
assert.match(localSources.get('Java'), /printWindow\.print\(\)/);
assert.match(localSources.get('Statistics'), /profession:webInfoClass_\(className\)\.profession/);

const remote = await clasp.files.fetchRemote();
const byRemotePath = new Map(remote.map(file => [file.remotePath, file]));
for (const [remotePath] of sources) assert.ok(byRemotePath.has(remotePath), 'Missing remote file ' + remotePath);

const backup = path.join(dir, 'StatisticsPrintRemoteBackup.json');
await fs.writeFile(backup, JSON.stringify(remote, null, 2) + '\n');
for (const file of remote) {
  const target = path.resolve(dir, file.localPath);
  const snapshotRoot = path.resolve(dir, 'RemoteSnapshot') + path.sep;
  assert.ok(target.startsWith(snapshotRoot), 'Snapshot path outside RemoteSnapshot');
  if (sources.has(file.remotePath)) {
    const baseline = await fs.readFile(target, 'utf8');
    assert.equal(file.source || '', baseline, 'Remote baseline changed for ' + file.remotePath);
  }
  await fs.writeFile(target, file.source || '');
}
for (const [remotePath, source] of localSources) {
  const target = path.resolve(dir, byRemotePath.get(remotePath).localPath);
  await fs.writeFile(target, source);
}

await clasp.files.push();
const readback = await clasp.files.fetchRemote();
for (const [remotePath, source] of localSources) {
  assert.equal(readback.find(file => file.remotePath === remotePath)?.source || '', source, 'Remote readback ' + remotePath);
}

const script = google.script({version:'v1', auth:auth.credentials});
const deployed = await clasp.project.deploy('Print statistics report with browser page setup', deploymentId);
const verified = (await script.projects.deployments.get({scriptId, deploymentId})).data;
assert.equal(verified.deploymentConfig.versionNumber, deployed.deploymentConfig.versionNumber);
const entry = verified.entryPoints.find(item => item.entryPointType === 'WEB_APP');
assert.equal(entry.webApp.entryPointConfig.access, 'MYSELF');
assert.equal(entry.webApp.entryPointConfig.executeAs, 'USER_DEPLOYING');
const versionFiles = (await script.projects.getContent({scriptId, versionNumber:verified.deploymentConfig.versionNumber})).data.files;
for (const [remotePath, source] of localSources) {
  const remoteFile = byRemotePath.get(remotePath);
  const versionFile = versionFiles.find(file => file.name === remotePath && file.type === remoteFile.type);
  assert.equal(versionFile?.source || '', source, 'Deployed version readback ' + remotePath);
}

const report = {
  deployed:true,
  version:verified.deploymentConfig.versionNumber,
  scriptId,
  deploymentId,
  url:entry.webApp.url,
  access:'MYSELF',
  executeAs:'USER_DEPLOYING',
  readback:'PASS remote source and deployed version',
  changedFiles:[...sources.keys()],
  attendanceDataWrites:false,
  verifiedAt:new Date().toISOString()
};
await fs.writeFile(path.join(dir, 'StatisticsPrintDeployment.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report));
