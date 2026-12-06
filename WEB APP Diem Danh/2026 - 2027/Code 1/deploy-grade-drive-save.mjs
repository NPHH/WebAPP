import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {fileURLToPath, pathToFileURL} from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const scriptId = '1EGXf6N4yjPIdwkfP-4C2ofoXsJ8z1FFUf5FhSQ_B5Q6N5QNPVYB40kZI';
const deploymentId = 'AKfycbz2uw-LTbM_8HOsjFEy4mABGrIPEDmZ4eW4-taza190XImx30enhaoueT-V1iikRnf6';
const claspRoot = 'C:/Users/OneBee/AppData/Roaming/npm/node_modules/@google/clasp/';
const {initAuth} = await import(pathToFileURL(claspRoot + 'build/src/auth/auth.js'));
const {initClaspInstance} = await import(pathToFileURL(claspRoot + 'build/src/core/clasp.js'));
const {google} = await import(pathToFileURL(claspRoot + 'node_modules/googleapis/build/src/index.js'));
const auth = await initAuth({userKey:'default'});
const clasp = await initClaspInstance({credentials:auth.credentials,configFile:path.join(dir,'.clasp.json')});
assert.equal(clasp.options.project.scriptId, scriptId, 'Unexpected Apps Script project');
const local = new Map([
  ['Index', {path:path.join(dir,'Index.html'), type:'HTML'}],
  ['Grades', {path:path.join(dir,'Grades.gs'), type:'SERVER_JS'}]
]);
const sources = new Map();
for (const [name, item] of local) {
  const source = await fs.readFile(item.path,'utf8');
  if (name === 'Grades') new vm.Script(source, {filename:item.path});
  sources.set(name, source);
}
const remote = await clasp.files.fetchRemote();
for (const [name, item] of local) {
  const target = remote.find(file => file.remotePath === name && file.type === item.type);
  assert.ok(target, 'Missing remote file '+name);
}
await fs.writeFile(path.join(dir,'GradesSaveRemoteBackup.json'), JSON.stringify(remote,null,2)+'\n');
const script = google.script({version:'v1',auth:auth.credentials});
const updatedFiles = remote.map(file => ({
  name:file.remotePath,
  type:file.type,
  source:sources.has(file.remotePath) ? sources.get(file.remotePath) : (file.source || '')
}));
await script.projects.updateContent({scriptId,requestBody:{files:updatedFiles}});
const readback = await clasp.files.fetchRemote();
for (const [name, source] of sources) assert.equal(readback.find(file => file.remotePath === name)?.source || '',source,'Remote source readback '+name);
for (const [name, item] of local) {
  const snapshot = path.join(dir,'RemoteSnapshot',name+(item.type === 'HTML' ? '.html' : '.js'));
  await fs.writeFile(snapshot,sources.get(name),'utf8');
}
const deployed = await clasp.project.deploy('Save grade marks and signatures to existing class sheets',deploymentId);
const deployment = (await script.projects.deployments.get({scriptId,deploymentId})).data;
assert.equal(deployment.deploymentConfig.versionNumber,deployed.deploymentConfig.versionNumber);
const entry = deployment.entryPoints.find(item => item.entryPointType === 'WEB_APP');
assert.ok(entry?.webApp?.url,'Missing web app entry point');
const versionFiles = (await script.projects.getContent({scriptId,versionNumber:deployment.deploymentConfig.versionNumber})).data.files;
for (const [name,item] of local) {
  const versionFile = versionFiles.find(file => file.name === name && file.type === item.type);
  assert.equal(versionFile?.source || '',sources.get(name),'Deployed version readback '+name);
}
const report = {
  deployed:true,
  version:deployment.deploymentConfig.versionNumber,
  scriptId,
  deploymentId,
  url:entry.webApp.url,
  changedFiles:[...local.keys()],
  writesOnSave:'scores D:L and the two signature name cells only',
  readback:'PASS remote source and deployed version',
  verifiedAt:new Date().toISOString()
};
await fs.writeFile(path.join(dir,'GradesSaveDeployment.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report));
