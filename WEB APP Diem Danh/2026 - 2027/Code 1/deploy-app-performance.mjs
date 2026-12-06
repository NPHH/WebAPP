import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {fileURLToPath, pathToFileURL} from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const scriptId = '1EGXf6N4yjPIdwkfP-4C2ofoXsJ8z1FFUf5FhSQ_B5Q6N5QNPVYB40kZI';
const deploymentId = 'AKfycbz2uw-LTbM_8HOsjFEy4mABGrIPEDmZ4eW4-taza190XImx30enhaoueT-V1iikRnf6';
const rootId = '1EOALbxDCANzPrj8jENYqF2blTSoFVDSl';
const base = 'C:/Users/OneBee/AppData/Roaming/npm/node_modules/@google/clasp/';

try {
  const {initAuth} = await import(pathToFileURL(base+'build/src/auth/auth.js'));
  const {initClaspInstance} = await import(pathToFileURL(base+'build/src/core/clasp.js'));
  const {google} = await import(pathToFileURL(base+'node_modules/googleapis/build/src/index.js'));
  const auth = await initAuth({userKey:'default'});
  const clasp = await initClaspInstance({credentials:auth.credentials,configFile:path.join(dir,'.clasp.json')});
  assert.equal(clasp.options.project.scriptId,scriptId);
  const script = google.script({version:'v1',auth:auth.credentials});
  const drive = google.drive({version:'v3',auth:auth.credentials});
  const remote = await clasp.files.fetchRemote();
  const manifest = JSON.parse(remote.find(f=>f.remotePath==='appsscript').source);
  assert.equal(manifest.webapp.access,'MYSELF');
  assert.equal(manifest.webapp.executeAs,'USER_DEPLOYING');
  const current = (await script.projects.deployments.get({scriptId,deploymentId})).data;
  const entry = current.entryPoints.find(e=>e.entryPointType==='WEB_APP');
  assert.equal(entry.webApp.entryPointConfig.access,'MYSELF');
  assert.equal(entry.webApp.entryPointConfig.executeAs,'USER_DEPLOYING');
  const folders = (await drive.files.list({q:`'${rootId}' in parents and trashed=false and mimeType='application/vnd.google-apps.folder'`,fields:'files(id,name,parents)',pageSize:1000})).data.files;
  for (const name of ['01-DanhSach','02-ChuongTrinhDaoTao','03-DiemDanh','04-ThongKe']) {
    assert.equal(folders.filter(f=>f.name===name).length,1,'Missing/duplicate folder '+name);
  }
  if (!process.argv.includes('--deploy')) {
    console.log(JSON.stringify({project:scriptId,version:current.deploymentConfig.versionNumber,access:entry.webApp.entryPointConfig,folders:folders.map(f=>f.name),remoteFiles:remote.length,dataWrites:false}));
  } else {
    const baseline = JSON.parse(await fs.readFile(path.join(dir,'AppPerformanceRemoteBackup.json'),'utf8'));
    assert.equal(remote.length,baseline.length,'Remote file list changed; review before deployment');
    for (const file of remote) {
      const saved = baseline.find(f=>f.remotePath===file.remotePath && f.type===file.type);
      assert(saved,'New remote file '+file.remotePath);
      assert.equal(file.source||'',saved.source||'','Remote changed since backup: '+file.remotePath);
    }
    const changed = new Map();
    for (const [name, local] of [['WebApp','WebApp.gs'],['Java','java.html'],['Grades','Grades.gs'],['Code','Code.gs'],['Index','Index.html']]) {
      const source = await fs.readFile(path.join(dir,local),'utf8');
      if (local.endsWith('.gs')) new vm.Script(source);
      else for (const match of source.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) new vm.Script(match[1]);
      changed.set(name,source);
    }
    const files = remote.map(f=>({name:f.remotePath,type:f.type,source:changed.has(f.remotePath)?changed.get(f.remotePath):(f.source||'')}));
    await script.projects.updateContent({scriptId,requestBody:{files}});
    const readback = await clasp.files.fetchRemote();
    assert.equal(readback.length,files.length);
    for (const f of files) assert.equal(readback.find(x=>x.remotePath===f.name && x.type===f.type)?.source||'',f.source,'Remote readback '+f.name);
    const deployed = await clasp.project.deploy('Optimize class loading, metadata cache, combined absence stats and UI requests',deploymentId);
    const verified = (await script.projects.deployments.get({scriptId,deploymentId})).data;
    assert.equal(verified.deploymentConfig.versionNumber,deployed.deploymentConfig.versionNumber);
    assert.equal(verified.entryPoints.find(e=>e.entryPointType==='WEB_APP').webApp.entryPointConfig.access,'MYSELF');
    const version = (await script.projects.getContent({scriptId,versionNumber:verified.deploymentConfig.versionNumber})).data.files;
    for (const f of files) assert.equal(version.find(x=>x.name===f.name && x.type===f.type)?.source||'',f.source,'Deployed version '+f.name);
    for (const f of readback) {
      const target = path.resolve(f.localPath);
      assert(target.startsWith(path.join(dir,'RemoteSnapshot')+path.sep),'Snapshot path outside project');
      await fs.writeFile(target,f.source||'');
    }
    const report = {deployed:true,version:verified.deploymentConfig.versionNumber,scriptId,deploymentId,url:entry.webApp.url,access:'MYSELF',readback:'PASS all sources and deployed version',changedFiles:[...changed.keys()],attendanceDataWrites:false,verifiedAt:new Date().toISOString()};
    await fs.writeFile(path.join(dir,'AppPerformanceDeployment.json'),JSON.stringify(report,null,2)+'\n');
    console.log(JSON.stringify(report));
  }
} catch(error) {
  console.error(error.message);
  process.exitCode=1;
}
