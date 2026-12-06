import fs from 'node:fs/promises';import path from 'node:path';import vm from 'node:vm';import assert from 'node:assert/strict';import {pathToFileURL} from 'node:url';
const base='C:/Users/OneBee/AppData/Roaming/npm/node_modules/@google/clasp/build/src/';
const {initAuth}=await import(pathToFileURL(base+'auth/auth.js'));const {initClaspInstance}=await import(pathToFileURL(base+'core/clasp.js'));const auth=await initAuth({userKey:'default'});const clasp=await initClaspInstance({credentials:auth.credentials,configFile:path.resolve('.clasp.json')});
const remote=await clasp.files.fetchRemote();await fs.writeFile('SubjectLabelsRemoteBackup.json',JSON.stringify(remote,null,2));
let html=remote.find(f=>f.remotePath==='Index').source;let js=remote.find(f=>f.remotePath==='Java').source;
assert(html.includes('id="subjectInfoType"'));assert(js.includes("setText('subjectInfoType', info.MH_MD || '—');"));
html=html.replace('<div class="section-head">\r\n          Thông tin môn học','<div class="section-head" id="subjectInfoHeading">\r\n          Thông tin môn học').replace('<div class="section-head">\n          Thông tin môn học','<div class="section-head" id="subjectInfoHeading">\n          Thông tin môn học').replace('<span class="k">Tên môn học</span>','<span class="k" id="subjectInfoNameLabel">Tên môn học</span>').replace(/^.*<div class="info-row"><span class="k">Môn học\/Mô đun<\/span>.*\r?\n/m,'');
assert(html.includes('id="subjectInfoHeading"'));assert(!html.includes('id="subjectInfoType"'));
const helper=`function updateSubjectInfoLabels(type) {
  const normalized = normalizeSubjectText(type).replace(/[^a-z0-9]/g, '');
  const isModule = normalized === 'md' || normalized === 'modun' || normalized === 'module';
  setText('subjectInfoHeading', isModule ? 'Thông tin mô đun' : 'Thông tin môn học');
  setText('subjectInfoNameLabel', isModule ? 'Tên mô đun' : 'Tên môn học');
}

`;
js=js.replace('function clearSubjectInfo() {',helper+'function clearSubjectInfo() {').replace("  setText('subjectInfoType', '—');","  updateSubjectInfoLabels('');").replace("  setText('subjectInfoType', info.MH_MD || '—');","  updateSubjectInfoLabels(info.MH_MD);");
new vm.Script(js.replace(/^[\s\S]*?<script[^>]*>/,'').replace(/<\/script>[\s\S]*$/,''));
const values={};const test={normalizeSubjectText:v=>String(v||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d'),setText:(k,v)=>values[k]=v};vm.createContext(test);vm.runInContext(helper,test);for(const type of ['MĐ','MD','Mô đun','Module']){test.updateSubjectInfoLabels(type);assert.equal(values.subjectInfoNameLabel,'Tên mô đun');assert.equal(values.subjectInfoHeading,'Thông tin mô đun');}for(const type of ['MH','Môn học','']){test.updateSubjectInfoLabels(type);assert.equal(values.subjectInfoNameLabel,'Tên môn học');}
for(const f of remote){const dest=path.resolve(f.localPath);assert(dest.startsWith(path.resolve('RemoteSnapshot')+path.sep));await fs.writeFile(dest,f.source||'');}
await fs.writeFile('Index.html',html);await fs.writeFile('Java.html',js);await fs.writeFile('RemoteSnapshot/Index.html',html);await fs.writeFile('RemoteSnapshot/Java.html',js);
await clasp.files.push();const checked=await clasp.files.fetchRemote();assert.equal(checked.find(f=>f.remotePath==='Index').source,html);assert.equal(checked.find(f=>f.remotePath==='Java').source,js);
const id='AKfycbz2uw-LTbM_8HOsjFEy4mABGrIPEDmZ4eW4-taza190XImx30enhaoueT-V1iikRnf6';const deployed=await clasp.project.deploy('Dynamic subject/module labels; same-account PC Android iOS access',id);const deployments=await clasp.project.listDeployments();const verified=deployments.results.find(d=>d.deploymentId===id);assert.equal(verified.deploymentConfig.versionNumber,deployed.deploymentConfig.versionNumber);assert.equal(verified.entryPoints.find(e=>e.webApp).webApp.entryPointConfig.access,'MYSELF');
await fs.writeFile('SubjectLabelsDeployment.json',JSON.stringify(verified,null,2));console.log(JSON.stringify({tests:'PASS syntax and module/subject label variants; remote code readback matched',deployment:verified}));
