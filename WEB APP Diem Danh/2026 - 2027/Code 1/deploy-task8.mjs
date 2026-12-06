import fs from 'node:fs/promises';import path from 'node:path';import vm from 'node:vm';import assert from 'node:assert/strict';import {pathToFileURL} from 'node:url';
const code=await fs.readFile('Code.gs','utf8'), grades=await fs.readFile('Grades.gs','utf8');new vm.Script(code);new vm.Script(grades);
const ctx={};vm.createContext(ctx);vm.runInContext(code+'\n'+grades,ctx);assert.equal(ctx.gradesInitials_('Điện công nghiệp'),'ĐCN');
let written;const sheet={getName:()=> 'Nghề',getParent:()=>({getId:()=> 'curriculum'}),getDataRange:()=>({getValues:()=>[['STT','Môn Học','ID_MH','MH-MD','','','Lý thuyết','Thực hành'],[1,'Điện công nghiệp','','Mô đun','','',30,60]]}),getRange:()=>({setValues:v=>written=v})};const subjects=ctx.gradesSubjects_(sheet,true);assert.equal(subjects[0].theory,30);assert.equal(subjects[0].practice,60);assert.equal(written[0][0],'ĐCN');console.log('PASS syntax and subject mapping tests');
const splitSource = grades.match(/students\.map\(function\(name\) \{([\s\S]*?)\}\)/);
assert.ok(splitSource, 'Missing roster writer');const splitName = vm.runInContext('(function(name){' + splitSource[1] + '})',ctx);
for (const [name,expected] of [['Nguyễn Thái Duy',['Nguyễn Thái','Duy']],['  Trần   Văn An  ',['Trần Văn','An']],['Duy',['','Duy']]]) assert.deepEqual(Array.from(splitName(name)),expected);
assert.ok(grades.includes('const students = gradesRoster_(DriveApp.getFolderById(state.rosterFolderId), item.ID_LOP);'));
console.log('PASS surname/given-name mapping; creation reads current class roster');
for (const count of [1, 25, 40, 99, 100]) {
  const deletions=[];ctx.gradesTrimStudentRows_({deleteRows:(start,length)=>deletions.push([start,length])},count);
  assert.deepEqual(deletions,count===100?[]:[[13+count,100-count]]);
  if(count<100) assert.equal(deletions[0][0]+deletions[0][1]-1,112);
}
for(const count of [0,101,-1,1.5])assert.throws(()=>ctx.gradesTrimStudentRows_({},count));
console.log('PASS 100-row template: trim 1/25/40/99 students, retain 100, preserve rows 113 onward');

const base='C:/Users/OneBee/AppData/Roaming/npm/node_modules/@google/clasp/build/src/';const {initAuth}=await import(pathToFileURL(base+'auth/auth.js'));const {initClaspInstance}=await import(pathToFileURL(base+'core/clasp.js'));const auth=await initAuth({userKey:'default'});const clasp=await initClaspInstance({credentials:auth.credentials,configFile:path.resolve('.clasp.json')});const remote=await clasp.files.fetchRemote();await fs.writeFile('Task8RemoteBackup.json',JSON.stringify(remote,null,2));for(const f of remote){const p=path.resolve(f.localPath);if(!p.startsWith(path.resolve('RemoteSnapshot')+path.sep))throw Error('Unsafe path');await fs.writeFile(p,f.source??'','utf8');}await fs.writeFile('RemoteSnapshot/Code.js',code);await fs.writeFile('RemoteSnapshot/Grades.js',grades);await clasp.files.push();const checked=await clasp.files.fetchRemote();for(const [name,source] of [['Code',code],['Grades',grades]])if(checked.find(f=>f.remotePath===name)?.source!==source)throw Error('Mismatch '+name);console.log('PASS remote readback Code and Grades; no data RESET executed');
