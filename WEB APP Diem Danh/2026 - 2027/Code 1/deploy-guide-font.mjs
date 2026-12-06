import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath,pathToFileURL} from 'node:url';
const dir=path.dirname(fileURLToPath(import.meta.url));
const scriptId='1EGXf6N4yjPIdwkfP-4C2ofoXsJ8z1FFUf5FhSQ_B5Q6N5QNPVYB40kZI';
const deploymentId='AKfycbz2uw-LTbM_8HOsjFEy4mABGrIPEDmZ4eW4-taza190XImx30enhaoueT-V1iikRnf6';
const {initAuth}=await import(pathToFileURL('C:/Users/OneBee/AppData/Roaming/npm/node_modules/@google/clasp/build/src/auth/auth.js'));
const {credentials}=await initAuth({userKey:'default'});
const api='https://script.googleapis.com/v1/projects/'+scriptId;
const req=async(url,method='GET',data)=>(await credentials.request({url,method,data})).data;
const before=await req(api+'/deployments/'+deploymentId);
const config=before.entryPoints.find(e=>e.entryPointType==='WEB_APP').webApp.entryPointConfig;
assert.equal(config.access,'ANYONE_ANONYMOUS');assert.equal(config.executeAs,'USER_DEPLOYING');
const head=(await req(api+'/content')).files;
const published=(await req(api+'/content?versionNumber='+before.deploymentConfig.versionNumber)).files;
assert.equal(head.length,published.length);
for(const f of head) {
  const version=published.find(x=>x.name===f.name&&x.type===f.type);assert(version);
  if(f.name==='appsscript') {
    const h=JSON.parse(f.source),v=JSON.parse(version.source);v.webapp=h.webapp;assert.deepEqual(h,v);
  } else assert.equal(f.source||'',version.source||'','HEAD/deployed drift '+f.name);
}
await fs.writeFile(path.join(dir,'GuideFontRemoteBackup.json'),JSON.stringify({deployment:before,head,published},null,2)+'\n');
const css=await fs.readFile(path.join(dir,'CSS.html'),'utf8');
assert(css.includes('#settingsGuidePanel *{font-family:Arial,sans-serif;font-size:12pt;}'));
const oldCss=head.find(f=>f.name==='CSS').source;
assert.equal(css.replace(/\r\n/g,'\n').replace('  #settingsGuidePanel,\n  #settingsGuidePanel *{font-family:Arial,sans-serif;font-size:12pt;}\n',''),oldCss.replace(/\r\n/g,'\n'),'Unexpected CSS changes');
const headFiles=head.map(f=>({...f,source:f.name==='CSS'?css:(f.source||'')}));
const versionFiles=headFiles.map(f=>({...f,source:f.name==='appsscript'?published.find(x=>x.name==='appsscript').source:f.source}));
let deployed;
try {
  await req(api+'/content','PUT',{files:versionFiles});
  const version=await req(api+'/versions','POST',{description:'Usage guide: Arial font, 12pt'});
  deployed=await req(api+'/deployments/'+deploymentId,'PUT',{deploymentConfig:{scriptId,versionNumber:version.versionNumber,manifestFileName:'appsscript',description:'Usage guide: Arial font, 12pt'}});
} finally {await req(api+'/content','PUT',{files:headFiles});}
const verified=await req(api+'/deployments/'+deploymentId);
assert.equal(verified.deploymentConfig.versionNumber,deployed.deploymentConfig.versionNumber);
assert.deepEqual(verified.entryPoints.find(e=>e.entryPointType==='WEB_APP').webApp.entryPointConfig,config);
const checkedHead=(await req(api+'/content')).files;
const checkedVersion=(await req(api+'/content?versionNumber='+verified.deploymentConfig.versionNumber)).files;
for(const [expected,actual] of [[headFiles,checkedHead],[versionFiles,checkedVersion]]) {
  assert.equal(expected.length,actual.length);
  for(const f of expected)assert.equal(actual.find(x=>x.name===f.name&&x.type===f.type)?.source||'',f.source,'Readback '+f.name);
}
for(const f of checkedHead)await fs.writeFile(path.join(dir,'RemoteSnapshot',f.name+(f.type==='SERVER_JS'?'.js':f.type==='HTML'?'.html':'.json')),f.source||'');
const report={deployed:true,scriptId,deploymentId,previousVersion:before.deploymentConfig.versionNumber,version:verified.deploymentConfig.versionNumber,...config,changedFiles:['CSS'],fontFamily:'Arial',fontSize:'12pt',allSourceReadback:true,dataWrites:false,verifiedAt:new Date().toISOString()};
await fs.writeFile(path.join(dir,'GuideFontDeployment.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
