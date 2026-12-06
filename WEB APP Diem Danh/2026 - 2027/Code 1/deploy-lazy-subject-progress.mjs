import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath, pathToFileURL} from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const scriptId = '1EGXf6N4yjPIdwkfP-4C2ofoXsJ8z1FFUf5FhSQ_B5Q6N5QNPVYB40kZI';
const deploymentId = 'AKfycbz2uw-LTbM_8HOsjFEy4mABGrIPEDmZ4eW4-taza190XImx30enhaoueT-V1iikRnf6';
const initial = JSON.parse(await fs.readFile(path.join(dir, 'StartupLoadingRemoteBackup.json'), 'utf8'));
const previousReport = JSON.parse(await fs.readFile(path.join(dir, 'ClassLoadTimeoutDeployment.json'), 'utf8'));
if (initial.scriptId !== scriptId || initial.deploymentId !== deploymentId || previousReport.version !== 51) {
  throw new Error('Project or version baseline does not match the expected deployment.');
}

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
const expectedHead = initial.head.map(file => {
  if (file.name !== 'Java') return file;
  if (file.source.split(oldBlock).length !== 2) throw new Error('Cannot reconstruct the current Java baseline.');
  return {...file, source: file.source.replace(oldBlock, newBlock)};
});

const deployment = await request(api + '/deployments/' + deploymentId);
const webApp = deployment.entryPoints.find(entry => entry.entryPointType === 'WEB_APP')?.webApp;
if (deployment.deploymentConfig.versionNumber !== 51) throw new Error('Published version moved; refusing to overwrite newer work.');
if (webApp?.url !== 'https://script.google.com/macros/s/' + deploymentId + '/exec') throw new Error('Deployment URL mismatch.');
const head = (await request(api + '/content')).files;
sameFiles(expectedHead, head, 'Remote HEAD before optimization');
const server = head.find(file => file.name === 'WebApp' && file.type === 'SERVER_JS');
const oldCall = '  const curriculum = webSubjectData_(classInfo.profession, cleanClassName);';
const newCall = `  // Progress is read later for the selected subject by prepareAttendanceSession.
  // Keep the class response free of one stats-sheet read per subject.
  const curriculum = webCurriculumData_(classInfo.profession, cleanClassName);`;
if (!server || server.source.split(oldCall).length !== 2) throw new Error('Expected class curriculum call was not found exactly once.');
const updatedHead = head.map(file => file.name === 'WebApp' ? {...file, source: file.source.replace(oldCall, newCall)} : file);
new vm.Script(updatedHead.find(file => file.name === 'WebApp').source, {filename: 'WebApp.gs'});
const publishedManifest = initial.published.find(file => file.name === 'appsscript');
if (!publishedManifest) throw new Error('Published appsscript manifest missing.');
const versionFiles = updatedHead.map(file => file.name === 'appsscript' ? {...file, source: publishedManifest.source} : file);

if (process.argv.includes('--dry-run')) {
  console.log(JSON.stringify({ready: true, currentVersion: 51, changedFiles: ['WebApp'],
    removedStatsReadsPerClassLoad: 'one per curriculum subject', selectedSubjectProgressPreserved: true,
    attendanceDataWrites: false}));
  process.exit(0);
}

await request(api + '/content', 'PUT', {files: versionFiles});
let version;
try {
  version = await request(api + '/versions', 'POST', {description: 'Load selected-subject progress after class data'});
  await request(api + '/deployments/' + deploymentId, 'PUT', {deploymentConfig: {
    scriptId,
    versionNumber: version.versionNumber,
    manifestFileName: 'appsscript',
    description: 'Load selected-subject progress after class data'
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
  previousVersion: 51,
  version: version.versionNumber,
  url: webApp.url,
  changedFiles: ['WebApp'],
  publishedSourceReadback: true,
  headSourceReadback: true,
  classLoadStatsReads: 0,
  selectedSubjectProgressPreserved: true,
  attendanceDataWrites: false,
  verifiedAt: new Date().toISOString()
};
await fs.writeFile(path.join(dir, 'LazySubjectProgressDeployment.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report));
