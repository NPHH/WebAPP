import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath, pathToFileURL} from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const scriptId = '1EGXf6N4yjPIdwkfP-4C2ofoXsJ8z1FFUf5FhSQ_B5Q6N5QNPVYB40kZI';
const deploymentId = 'AKfycbz2uw-LTbM_8HOsjFEy4mABGrIPEDmZ4eW4-taza190XImx30enhaoueT-V1iikRnf6';
const backup = JSON.parse(await fs.readFile(path.join(dir, 'StartupLoadingRemoteBackup.json'), 'utf8'));
if (backup.scriptId !== scriptId || backup.deploymentId !== deploymentId) throw new Error('Backup belongs to another Apps Script project.');

const claspBase = 'C:/Users/OneBee/AppData/Roaming/npm/node_modules/@google/clasp/build/src/';
const {initAuth} = await import(pathToFileURL(claspBase + 'auth/auth.js'));
const {credentials} = await initAuth({userKey: 'default'});
const api = 'https://script.googleapis.com/v1/projects/' + scriptId;
const request = async (url, method = 'GET', data) => (await credentials.request({url, method, data})).data;
const sameFiles = (expected, actual, label) => {
  if (actual.length !== expected.length) throw new Error(label + ': file count changed.');
  for (const file of expected) {
    const other = actual.find(item => item.name === file.name && item.type === file.type);
    if (!other || (other.source || '') !== (file.source || '')) throw new Error(label + ': source changed for ' + file.name + '.');
  }
};

const deployment = await request(api + '/deployments/' + deploymentId);
const deployedEntry = deployment.entryPoints.find(entry => entry.entryPointType === 'WEB_APP');
if (deployment.deploymentConfig.versionNumber !== backup.deployment.deploymentConfig.versionNumber) throw new Error('Published version moved since backup; refusing to overwrite newer work.');
if (!deployedEntry || deployedEntry.webApp.url !== 'https://script.google.com/macros/s/' + deploymentId + '/exec') throw new Error('Deployment URL mismatch.');
const head = (await request(api + '/content')).files;
sameFiles(backup.head, head, 'Remote HEAD');
const oldJava = head.find(file => file.name === 'Java' && file.type === 'HTML');
if (!oldJava) throw new Error('Java.html is missing from the remote project.');

const oldBlock = `  const finish = function(kind, value) {
    classDataRequests.delete(className);
    callbacks.forEach(function(callback) { callback[kind](value); });
  };
  google.script.run
    .withSuccessHandler(function(data) { finish('success', data); })
    .withFailureHandler(function(error) { finish('failure', error); })
    .getClassData(className, document.getElementById('attendanceDate').value);`;
const newBlock = `  let settled = false;
  let timeout = null;
  const finish = function(kind, value) {
    if (settled) return;
    settled = true;
    clearTimeout(timeout);
    classDataRequests.delete(className);
    callbacks.forEach(function(callback) { callback[kind](value); });
  };
  timeout = setTimeout(function() {
    finish('failure', new Error('Kết nối phản hồi chậm. Vui lòng chọn lại lớp để thử tải lại.'));
  }, 90000);
  google.script.run
    .withSuccessHandler(function(data) { finish('success', data); })
    .withFailureHandler(function(error) { finish('failure', error); })
    .getClassData(className, document.getElementById('attendanceDate').value);`;
if (oldJava.source.split(oldBlock).length !== 2) throw new Error('Expected class data request block was not found exactly once.');
const javaSource = oldJava.source.replace(oldBlock, newBlock);
for (const match of javaSource.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) new vm.Script(match[1], {filename: 'Java.html'});

const updatedHead = head.map(file => file.name === 'Java' ? {...file, source: javaSource} : file);
const publishedManifest = backup.published.find(file => file.name === 'appsscript');
if (!publishedManifest) throw new Error('Published appsscript manifest is missing from backup.');
const versionFiles = updatedHead.map(file => file.name === 'appsscript' ? {...file, source: publishedManifest.source} : file);

if (process.argv.includes('--dry-run')) {
  console.log(JSON.stringify({ready: true, projectMatches: true, remoteBaselineMatches: true,
    currentVersion: deployment.deploymentConfig.versionNumber, changedFiles: ['Java'],
    classLoadTimeoutMs: 90000, attendanceDataWrites: false}));
  process.exit(0);
}

await request(api + '/content', 'PUT', {files: versionFiles});
let version;
try {
  version = await request(api + '/versions', 'POST', {description: 'Add timeout recovery for slow class loading'});
  await request(api + '/deployments/' + deploymentId, 'PUT', {deploymentConfig: {
    scriptId,
    versionNumber: version.versionNumber,
    manifestFileName: 'appsscript',
    description: 'Add timeout recovery for slow class loading'
  }});
} finally {
  await request(api + '/content', 'PUT', {files: updatedHead});
}

const checkedDeployment = await request(api + '/deployments/' + deploymentId);
const checkedHead = (await request(api + '/content')).files;
const checkedVersion = (await request(api + '/content?versionNumber=' + version.versionNumber)).files;
if (checkedDeployment.deploymentConfig.versionNumber !== version.versionNumber) throw new Error('Deployment version readback failed.');
sameFiles(updatedHead, checkedHead, 'HEAD readback');
sameFiles(versionFiles, checkedVersion, 'Published version readback');
const report = {
  deployed: true,
  scriptId,
  deploymentId,
  previousVersion: deployment.deploymentConfig.versionNumber,
  version: version.versionNumber,
  url: deployedEntry.webApp.url,
  access: deployedEntry.webApp.entryPointConfig.access,
  executeAs: deployedEntry.webApp.entryPointConfig.executeAs,
  changedFiles: ['Java'],
  publishedSourceReadback: true,
  headSourceReadback: true,
  attendanceDataWrites: false,
  verifiedAt: new Date().toISOString()
};
await fs.writeFile(path.join(dir, 'ClassLoadTimeoutDeployment.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report));
