import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {fileURLToPath, pathToFileURL} from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const scriptId = '1EGXf6N4yjPIdwkfP-4C2ofoXsJ8z1FFUf5FhSQ_B5Q6N5QNPVYB40kZI';
const deploymentId = 'AKfycbz2uw-LTbM_8HOsjFEy4mABGrIPEDmZ4eW4-taza190XImx30enhaoueT-V1iikRnf6';
const targets = new Map([
  ['Code', ['Code.gs', 'SERVER_JS']],
  ['Index', ['Index.html', 'HTML']],
  ['Java', ['java.html', 'HTML']],
  ['CSS', ['CSS.html', 'HTML']],
  ['MonthlySync', ['MonthlySync.gs', 'SERVER_JS']]
]);
const reportPath = path.join(dir, 'SettingsDeployment.json');
const report = {deployed:false, codeUpdated:false, dataWrites:false};
let stage = 'local-validation';

try {
  const changed = new Map();
  const serverSources = [];
  for (const filename of (await fs.readdir(dir)).filter(name => name.endsWith('.gs'))) {
    const source = await fs.readFile(path.join(dir, filename), 'utf8');
    new vm.Script(source, {filename});
    serverSources.push(source);
  }
  new vm.Script(serverSources.join('\n'), {filename:'combined-apps-script.gs'});
  for (const [name, [filename, type]] of targets) {
    const source = await fs.readFile(path.join(dir, filename), 'utf8');
    if (type === 'HTML') {
      for (const match of source.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
        new vm.Script(match[1], {filename});
      }
    }
    changed.set(name, {name, type, source});
  }
  const index = changed.get('Index').source;
  const ids = Array.from(index.matchAll(/\bid="([^"]+)"/g), match => match[1]);
  assert.equal(ids.length, new Set(ids).size, 'Duplicate HTML IDs');
  for (const id of ['settingsAvatarPanel','settingsImportPanel','settingsGuidePanel','avatarPhotoInput','importLinksForm']) {
    assert(ids.includes(id), 'Missing settings element: ' + id);
  }
  const baseline = JSON.parse(await fs.readFile(path.join(dir, 'SettingsRemoteBackup.json'), 'utf8'));
  assert(Array.isArray(baseline) && baseline.length > 0, 'Missing pre-edit remote backup');
  report.localSyntax = 'PASS all server files together and inline JavaScript';
  report.changedFiles = Array.from(changed.values()).filter(file => {
    return baseline.find(old => old.remotePath === file.name && old.type === file.type)?.source !== file.source;
  }).map(file => file.name);
  if (!process.argv.includes('--deploy')) {
    console.log(JSON.stringify({...report, localCheck:true}));
  } else {
    stage = 'remote-preflight';
    const base = 'C:/Users/OneBee/AppData/Roaming/npm/node_modules/@google/clasp/';
    const {initAuth} = await import(pathToFileURL(base+'build/src/auth/auth.js'));
    const {initClaspInstance} = await import(pathToFileURL(base+'build/src/core/clasp.js'));
    const {google} = await import(pathToFileURL(base+'node_modules/googleapis/build/src/index.js'));
    const auth = await initAuth({userKey:'default'});
    const clasp = await initClaspInstance({credentials:auth.credentials,configFile:path.join(dir,'.clasp.json')});
    assert.equal(clasp.options.project.scriptId, scriptId, 'Wrong Apps Script project');
    const script = google.script({version:'v1', auth:auth.credentials});
    const remote = await clasp.files.fetchRemote();
    assert.equal(remote.length, baseline.length, 'Remote file list changed since backup; review required');
    for (const file of remote) {
      const saved = baseline.find(old => old.remotePath === file.remotePath && old.type === file.type);
      assert(saved, 'Unexpected remote file: ' + file.remotePath);
      assert.equal(file.source || '', saved.source || '', 'Remote changed since backup: ' + file.remotePath);
    }
    const manifest = JSON.parse(remote.find(file => file.remotePath === 'appsscript').source);
    assert.equal(manifest.webapp.access, 'MYSELF');
    assert.equal(manifest.webapp.executeAs, 'USER_DEPLOYING');
    const before = (await script.projects.deployments.get({scriptId, deploymentId})).data;
    const config = before.entryPoints.find(entry => entry.entryPointType === 'WEB_APP').webApp;
    assert.equal(config.entryPointConfig.access, 'MYSELF');
    assert.equal(config.entryPointConfig.executeAs, 'USER_DEPLOYING');
    report.previousVersion = before.deploymentConfig.versionNumber;
    report.scriptId = scriptId;
    report.deploymentId = deploymentId;
    report.url = config.url;
    const files = remote.map(file => changed.get(file.remotePath) || {
      name:file.remotePath, type:file.type, source:file.source || ''
    });
    for (const file of changed.values()) {
      if (!files.some(existing => existing.name === file.name)) files.push(file);
    }
    stage = 'update-sources';
    await script.projects.updateContent({scriptId, requestBody:{files}});
    report.codeUpdated = true;
    stage = 'verify-sources';
    const readback = await clasp.files.fetchRemote();
    assert.equal(readback.length, files.length);
    for (const file of files) {
      assert.equal(readback.find(item => item.remotePath === file.name && item.type === file.type)?.source || '', file.source, 'Source readback: ' + file.name);
    }
    report.sourceReadback = 'PASS every file, including untouched sources';
    stage = 'deploy-version';
    const deployed = await clasp.project.deploy('Settings: avatar, import links, usage guide, monthly sync and Zalo message composer', deploymentId);
    report.version = deployed.deploymentConfig.versionNumber;
    stage = 'verify-deployed-version';
    const verified = (await script.projects.deployments.get({scriptId, deploymentId})).data;
    assert.equal(verified.deploymentConfig.versionNumber, report.version);
    const verifiedConfig = verified.entryPoints.find(entry => entry.entryPointType === 'WEB_APP').webApp;
    assert.deepEqual(verifiedConfig.entryPointConfig, config.entryPointConfig);
    assert.equal(verifiedConfig.url, config.url);
    const deployedFiles = (await script.projects.getContent({scriptId, versionNumber:report.version})).data.files;
    assert.equal(deployedFiles.length, files.length);
    for (const file of files) {
      assert.equal(deployedFiles.find(item => item.name === file.name && item.type === file.type)?.source || '', file.source, 'Deployed source: ' + file.name);
    }
    for (const file of readback) {
      const target = path.resolve(file.localPath);
      assert(target.startsWith(path.join(dir, 'RemoteSnapshot') + path.sep), 'Snapshot path outside project');
      await fs.writeFile(target, file.source || '', 'utf8');
    }
    report.deployed = true;
    report.deployedReadback = 'PASS every file in published version';
    report.access = 'MYSELF';
    report.verifiedAt = new Date().toISOString();
    await fs.writeFile(reportPath, JSON.stringify(report, null, 2)+'\n');
    console.log(JSON.stringify(report));
  }
} catch (error) {
  report.failedStage = stage;
  report.error = error.message;
  report.verifiedAt = new Date().toISOString();
  if (process.argv.includes('--deploy')) await fs.writeFile(reportPath, JSON.stringify(report, null, 2)+'\n');
  console.error(JSON.stringify(report));
  process.exitCode = 1;
}
