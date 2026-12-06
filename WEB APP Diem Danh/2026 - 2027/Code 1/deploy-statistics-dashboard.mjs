import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {fileURLToPath, pathToFileURL} from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const scriptId = '1EGXf6N4yjPIdwkfP-4C2ofoXsJ8z1FFUf5FhSQ_B5Q6N5QNPVYB40kZI';
const deploymentId = 'AKfycbz2uw-LTbM_8HOsjFEy4mABGrIPEDmZ4eW4-taza190XImx30enhaoueT-V1iikRnf6';
const backupPath = path.join(dir, 'StatisticsDashboardRemoteBackup.json');
const reportPath = path.join(dir, 'StatisticsDashboardDeployment.json');
const targets = new Map([['Statistics', 'Statistics.gs'], ['Index', 'Index.html'], ['Java', 'java.html'], ['CSS', 'css.html']]);
const {initAuth} = await import(pathToFileURL('C:/Users/OneBee/AppData/Roaming/npm/node_modules/@google/clasp/build/src/auth/auth.js'));
const {credentials} = await initAuth({userKey: 'default'});
const api = 'https://script.googleapis.com/v1/projects/' + scriptId;
const req = async (url, method = 'GET', data) => (await credentials.request({url, method, data})).data;
const sameFiles = (expected, actual, label) => {
  assert.equal(actual.length, expected.length, label + ': file count');
  for (const file of expected) {
    const match = actual.find(item => item.name === file.name && item.type === file.type);
    assert(match, label + ': missing ' + file.name);
    assert.equal(match.source || '', file.source || '', label + ': ' + file.name);
  }
};
try {
const deployment = await req(api + '/deployments/' + deploymentId);
const config = deployment.entryPoints.find(entry => entry.entryPointType === 'WEB_APP').webApp.entryPointConfig;
const head = (await req(api + '/content')).files;
const published = (await req(api + '/content?versionNumber=' + deployment.deploymentConfig.versionNumber)).files;
assert.equal(config.executeAs, 'USER_DEPLOYING');
assert.equal(config.access, 'ANYONE_ANONYMOUS');
const headManifest = head.find(file => file.name === 'appsscript');
const publishedManifest = published.find(file => file.name === 'appsscript');
assert(headManifest && publishedManifest);
assert.deepEqual(JSON.parse(publishedManifest.source).webapp, config);
sameFiles(head.map(file => file.name === 'appsscript' ? {...file, source: publishedManifest.source} : file), published, 'HEAD/published');

if (process.argv.includes('--prepare')) {
  await fs.writeFile(backupPath, JSON.stringify({scriptId, deploymentId, deployment, head, published, savedAt: new Date().toISOString()}, null, 2) + '\n');
  console.log(JSON.stringify({prepared: true, version: deployment.deploymentConfig.versionNumber, files: head.map(file => file.name), ...config, dataWrites: false}));
} else if (process.argv.includes('--deploy') || process.argv.includes('--verify')) {
  const shouldDeploy = process.argv.includes('--deploy');
  const baseline = JSON.parse(await fs.readFile(backupPath, 'utf8'));
  assert.equal(baseline.scriptId, scriptId);
  assert.equal(baseline.deploymentId, deploymentId);
  assert.deepEqual(config, baseline.deployment.entryPoints.find(entry => entry.entryPointType === 'WEB_APP').webApp.entryPointConfig);
  if (shouldDeploy) {
    assert.equal(deployment.deploymentConfig.versionNumber, baseline.deployment.deploymentConfig.versionNumber, 'Published version changed since prepare');
    sameFiles(baseline.head, head, 'Remote changed since prepare');
  }
  const changed = new Map();
  for (const [name, filename] of targets) {
    const source = await fs.readFile(path.join(dir, filename), 'utf8');
    if (filename.endsWith('.gs')) new vm.Script(source, {filename});
    for (const block of source.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) new vm.Script(block[1], {filename});
    changed.set(name, source);
  }
  const headFiles = baseline.head.map(file => ({...file, source: changed.get(file.name) ?? file.source}));
  new vm.Script(headFiles.filter(file => file.type === 'SERVER_JS').map(file => file.source).join('\n'));
  const originalPublishedManifest = baseline.published.find(file => file.name === 'appsscript');
  const manifest = JSON.parse(originalPublishedManifest.source);
  manifest.dependencies = manifest.dependencies || {};
  manifest.dependencies.enabledAdvancedServices = manifest.dependencies.enabledAdvancedServices || [];
  if (!manifest.dependencies.enabledAdvancedServices.some(service => service.userSymbol === 'Drive' && service.serviceId === 'drive')) {
    manifest.dependencies.enabledAdvancedServices.push({userSymbol:'Drive', serviceId:'drive', version:'v3'});
  }
  const versionManifest = {...originalPublishedManifest, source:JSON.stringify(manifest, null, 2)};
  const versionFiles = headFiles.map(file => file.name === 'appsscript' ? versionManifest : file);
  const description = 'Statistics dashboard and workbook export';
  let version = {versionNumber: deployment.deploymentConfig.versionNumber};
  if (shouldDeploy) try {
    await req(api + '/content', 'PUT', {files: versionFiles});
    version = await req(api + '/versions', 'POST', {description});
    await req(api + '/deployments/' + deploymentId, 'PUT', {deploymentConfig: {scriptId, versionNumber: version.versionNumber, manifestFileName: 'appsscript', description}});
  } finally {
    await req(api + '/content', 'PUT', {files: headFiles});
  }
  const verified = await req(api + '/deployments/' + deploymentId);
  assert.equal(verified.deploymentConfig.versionNumber, version.versionNumber);
  assert.deepEqual(verified.entryPoints.find(entry => entry.entryPointType === 'WEB_APP').webApp.entryPointConfig, config);
  const checkedHead = (await req(api + '/content')).files;
  const checkedVersion = (await req(api + '/content?versionNumber=' + version.versionNumber)).files;
  sameFiles(headFiles, checkedHead, 'HEAD readback');
  sameFiles(versionFiles, checkedVersion, 'Published readback');
  for (const file of checkedHead) {
    await fs.writeFile(path.join(dir, 'RemoteSnapshot', file.name + (file.type === 'SERVER_JS' ? '.js' : file.type === 'HTML' ? '.html' : '.json')), file.source || '');
  }
  const report = {deployed: true, scriptId, deploymentId, previousVersion: baseline.deployment.deploymentConfig.versionNumber, version: version.versionNumber, ...config,
    changedFiles: versionFiles.filter(file => file.source !== baseline.published.find(old => old.name === file.name)?.source).map(file => file.name),
    allSourceReadback: true, headManifestRestored: true, dataWrites: false, verifiedAt: new Date().toISOString()};
  await fs.writeFile(reportPath, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report));
} else {
  throw new Error('Use --prepare for a remote backup, --deploy after local checks, or --verify to finish readback without deploying again.');
}
} catch (error) {
  console.error(JSON.stringify({deploymentVerified: false, dataWrites: false, error: error.message}));
  process.exitCode = 1;
}

