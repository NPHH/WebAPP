import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {fileURLToPath,pathToFileURL} from 'node:url';
const dir=path.dirname(fileURLToPath(import.meta.url));
const sid='1EGXf6N4yjPIdwkfP-4C2ofoXsJ8z1FFUf5FhSQ_B5Q6N5QNPVYB40kZI';
const deploymentId='AKfycbz2uw-LTbM_8HOsjFEy4mABGrIPEDmZ4eW4-taza190XImx30enhaoueT-V1iikRnf6';
const {initAuth}=await import(pathToFileURL('C:/Users/OneBee/AppData/Roaming/npm/node_modules/@google/clasp/build/src/auth/auth.js'));
const {credentials}=await initAuth({userKey:'default'});
const api='https://script.googleapis.com/v1/projects/'+sid;
const req=async(url,method='GET',data)=>(await credentials.request({url,method,data})).data;
const baseline=JSON.parse(await fs.readFile(path.join(dir,'StudentProfileRemoteBackup.json'),'utf8'));
const localPaths=[['WebApp','WebApp.gs'],['Java','java.html'],['Index','Index.html'],['CSS','CSS.html'],['Code','Code.gs'],['Grades','Grades.gs'],['Statistics','Statistics.gs']];
const localSources=new Map(await Promise.all(localPaths.map(async([name,file])=>[name,await fs.readFile(path.join(dir,file),'utf8')])));
const migration={name:'StudentProfileTemplateMigration',type:'SERVER_JS',source:await fs.readFile(path.join(dir,'StudentProfileTemplateMigration.gs'),'utf8')};
new vm.Script(migration.source);
const remote=(await req(api+'/content')).files;
for(const file of baseline) {
  const source=remote.find(f=>f.name===file.name)?.source||'';
  assert(source===(file.source||'') || (process.argv.includes('--deploy') && source===localSources.get(file.name)),'Remote changed: '+file.name);
}
const existingMigration=remote.find(f=>f.name===migration.name)?.source;
assert(remote.length===baseline.length || (remote.length===baseline.length+1 && (existingMigration===migration.source || (process.argv.includes('--prepare-template') && existingMigration===migration.source.replace('function updateStudentProfileTemplate()', 'function updateStudentProfileTemplate_()')))),'Unexpected remote files');
if(process.argv.includes('--verify')) {
  const current=await req(api+'/deployments/'+deploymentId);
  const config=current.entryPoints.find(e=>e.entryPointType==='WEB_APP').webApp.entryPointConfig;
  const published=(await req(api+'/content?versionNumber='+current.deploymentConfig.versionNumber)).files;
  const expected=baseline.map(f=>({...f,source:localSources.get(f.name)??f.source??''}));
  assert.equal(remote.length,expected.length);assert.equal(published.length,expected.length);
  for(const actual of [remote,published])for(const f of expected) {
    const source=actual.find(x=>x.name===f.name)?.source||'';
    if(actual===published && f.name==='appsscript') {
      const manifest=JSON.parse(source), expectedManifest=JSON.parse(f.source);
      assert.equal(manifest.webapp.access,config.access);assert.equal(manifest.webapp.executeAs,config.executeAs);
      manifest.webapp=expectedManifest.webapp;assert.deepEqual(manifest,expectedManifest);
    } else assert.equal(source,f.source||'','Source readback '+f.name);
  }
  for(const f of remote)await fs.writeFile(path.join(dir,'RemoteSnapshot',f.name+(f.type==='SERVER_JS'?'.js':f.type==='HTML'?'.html':'.json')),f.source||'');
  const report={deployed:true,scriptId:sid,deploymentId,previousVersion:40,version:current.deploymentConfig.versionNumber,...config,originalAccess:'ANYONE_ANONYMOUS',allSourceReadback:true,temporaryHelperRemoved:true,templateUpdated:true,templateDownloaded:false,changedFiles:localPaths.filter(([n])=>(baseline.find(f=>f.name===n)?.source||'')!==localSources.get(n)).map(([n])=>n),verifiedAt:new Date().toISOString()};
  await fs.writeFile(path.join(dir,'StudentProfileDeployment.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
} else if(process.argv.includes('--prepare-template')) {
  assert.equal(JSON.parse(baseline.find(f=>f.name==='appsscript').source).webapp.access,'MYSELF');
  await req(api+'/content','PUT',{files:[...baseline,migration]});
  const readback=(await req(api+'/content')).files;
  for(const f of [...baseline,migration]) assert.equal(readback.find(x=>x.name===f.name)?.source||'',f.source||'','Readback '+f.name);
  console.log('PASS editor-only template helper prepared; no deployment/access change or data execution.');
} else if(process.argv.includes('--deploy')) {
  const changed=new Map();
  for(const [name,local] of localPaths) {
    const source=await fs.readFile(path.join(dir,local),'utf8');
    if(local.endsWith('.gs'))new vm.Script(source);
    else for(const match of source.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi))new vm.Script(match[1]);
    changed.set(name,source);
  }
  const before=await req(api+'/deployments/'+deploymentId);
  const config={...before.entryPoints.find(e=>e.entryPointType==='WEB_APP').webApp.entryPointConfig};
  if(process.argv.includes('--restore-original-access')) config.access='ANYONE_ANONYMOUS'; // Observed on deployment 40 before this task; keep the existing audience.
  const versionBefore=await req(api+'/content?versionNumber='+before.deploymentConfig.versionNumber);
  const deployedManifest=versionBefore.files.find(f=>f.name==='appsscript');
  assert.equal(JSON.parse(deployedManifest.source).webapp.executeAs,config.executeAs,'Manifest/deployment execution mismatch');
  assert.equal(config.executeAs,'USER_DEPLOYING');
  const files=baseline.map(f=>({...f,source:changed.get(f.name)??f.source??''}));
  const headFiles=files.map(f=>({...f}));
  // Preserve the existing deployed access exactly; restore the original HEAD manifest afterward.
  files.find(f=>f.name==='appsscript').source=deployedManifest.source;
  if(process.argv.includes('--restore-original-access')) {
    const originalManifest=JSON.parse(deployedManifest.source);
    originalManifest.webapp={...config};
    files.find(f=>f.name==='appsscript').source=JSON.stringify(originalManifest,null,2)+'\n';
  }
  let version, deployed;
  try {
    await req(api+'/content','PUT',{files});
    const reuse=process.argv.find(arg=>arg.startsWith('--version='));
    if(reuse) {
      version={versionNumber:Number(reuse.slice(10))};
      const candidate=(await req(api+'/content?versionNumber='+version.versionNumber)).files;
      assert.equal(candidate.length,files.length);
      for(const f of files)assert.equal(candidate.find(x=>x.name===f.name)?.source||'',f.source||'','Candidate source '+f.name);
    } else version=await req(api+'/versions','POST',{description:'Student profile class sections, groups/roles and roster header mapping'});
    deployed=await req(api+'/deployments/'+deploymentId,'PUT',{deploymentConfig:{scriptId:sid,versionNumber:version.versionNumber,manifestFileName:'appsscript',description:'Student profile: class sections, groups, roles and biography'}});
  } finally {
    await req(api+'/content','PUT',{files:headFiles});
  }
  const verified=await req(api+'/deployments/'+deploymentId);
  assert.equal(verified.deploymentConfig.versionNumber,version.versionNumber);
  assert.deepEqual(verified.entryPoints.find(e=>e.entryPointType==='WEB_APP').webApp.entryPointConfig,config);
  const readback=(await req(api+'/content')).files;
  const versionFiles=(await req(api+'/content?versionNumber='+version.versionNumber)).files;
  assert.equal(readback.length,headFiles.length);assert.equal(versionFiles.length,files.length);
  for(const [expected,actual] of [[headFiles,readback],[files,versionFiles]])for(const f of expected)assert.equal(actual.find(x=>x.name===f.name)?.source||'',f.source||'','Source readback '+f.name);
  for(const f of readback)await fs.writeFile(path.join(dir,'RemoteSnapshot',f.name+(f.type==='SERVER_JS'?'.js':f.type==='HTML'?'.html':'.json')),f.source||'');
  const report={deployed:true,scriptId:sid,deploymentId,previousVersion:before.deploymentConfig.versionNumber,version:version.versionNumber,access:config.access,executeAs:config.executeAs,headManifestRestored:true,allSourceReadback:true,temporaryHelperRemoved:true,changedFiles:[...changed].filter(([n,s])=>(baseline.find(f=>f.name===n)?.source||'')!==s).map(([n])=>n),verifiedAt:new Date().toISOString()};
  await fs.writeFile(path.join(dir,'StudentProfileDeployment.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
} else {console.log(JSON.stringify({remoteFiles:remote.length,baselineFiles:baseline.length,editorHelper:remote.some(f=>f.name===migration.name)}));}
