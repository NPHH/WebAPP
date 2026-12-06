import fs from 'node:fs/promises';import path from 'node:path';import vm from 'node:vm';import assert from 'node:assert/strict';import {pathToFileURL} from 'node:url';
const base='C:/Users/OneBee/AppData/Roaming/npm/node_modules/@google/clasp/build/src/';const {initAuth}=await import(pathToFileURL(base+'auth/auth.js'));const {initClaspInstance}=await import(pathToFileURL(base+'core/clasp.js'));const auth=await initAuth({userKey:'default'});const clasp=await initClaspInstance({credentials:auth.credentials,configFile:path.resolve('.clasp.json')});
const remote=await clasp.files.fetchRemote();await fs.writeFile('CurriculaByClassRemoteBackup.json',JSON.stringify(remote,null,2));
const names=['Code','Grades','Statistics','WebApp','ResetSecurity'];const sources={};for(const name of names){const f=remote.find(f=>f.remotePath===name);assert(f,'Missing '+name);const local=await fs.readFile(name+'.gs','utf8');assert.equal(local.replace(/\r\n/g,'\n'),f.source.replace(/\r\n/g,'\n'),'Local/remote drift: '+name);sources[name]=f.source.replace(/\r\n/g,'\n');}
function replace(name,old,next){assert(sources[name].includes(old),'Missing target '+name+': '+old.slice(0,100));sources[name]=sources[name].replace(old,next);}
const helpers=`function curriculaReadPairs_(values) {
  const headers = (values[0] || []).map(function(value) { return String(value).trim(); });
  const columns = ['ID_LOP', 'ID_NGHE'].map(function(name) {
    const index = headers.indexOf(name);
    if (index < 0 || headers.lastIndexOf(name) !== index) throw new Error('Thiếu hoặc trùng cột ' + name + '.');
    return index;
  });
  const seen = Object.create(null), pairs = [];
  values.slice(1).forEach(function(row, offset) {
    const classId = String(row[columns[0]] == null ? '' : row[columns[0]]).trim();
    const profession = String(row[columns[1]] == null ? '' : row[columns[1]]).trim();
    if (!classId && !profession) return;
    if (!classId || !profession) throw new Error('INFO dòng ' + (offset + 2) + ' thiếu ID_LOP hoặc ID_NGHE; không xóa dữ liệu.');
    if (profession.length > 100 || /[\\\\\\/\\?\\*\\[\\]:]/.test(profession)) throw new Error('ID_NGHE không hợp lệ để đặt tên sheet: ' + profession);
    const key = JSON.stringify([classId, profession]);
    if (seen[key]) return;
    seen[key] = true;
    pairs.push({ID_LOP: classId, ID_NGHE: profession});
  });
  if (!pairs.length) throw new Error('INFO chưa có lớp/nghề; không xóa dữ liệu.');
  return pairs;
}

function curriculaFileFor_(folder, classId, profession) {
  const name = classId + ' – ' + profession;
  const exact = folder.getFilesByName(name);
  if (exact.hasNext()) {
    const file = exact.next();
    if (exact.hasNext()) throw new Error('Trùng chương trình đào tạo: ' + name);
    if (file.getMimeType() !== MimeType.GOOGLE_SHEETS) throw new Error('Chương trình phải là Google Trang tính: ' + name);
    return file;
  }
  // Compatibility with existing profession-wide files until RESET/02 is run.
  const files = folder.getFiles(), matches = [];
  const normalize = function(value) { return String(value).normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/[^a-z0-9]/g, ''); };
  const wanted = normalize(profession);
  while (files.hasNext()) {
    const file = files.next();
    if (file.getMimeType() === MimeType.GOOGLE_SHEETS && normalize(file.getName().replace(/^CTDT/i, '')) === wanted) matches.push(file);
  }
  if (matches.length !== 1) throw new Error('Không tìm thấy duy nhất chương trình đào tạo ' + name + '. Hãy kiểm tra RESET/02.');
  return matches[0];
}

`;
replace('Code','function resetCurriculaStart_() {',helpers+'function resetCurriculaStart_() {');
replace('Code','tạo lại CTDT theo từng ID_NGHE duy nhất trong INFO?','tạo lại chương trình theo từng cặp ID_LOP – ID_NGHE trong INFO?');
replace('Code','const ids = curriculaReadIds_(infoSheet.getDataRange().getDisplayValues());','const values = infoSheet.getDataRange().getDisplayValues();\n  const ids = curriculaReadIds_(values);\n  const pairs = curriculaReadPairs_(values);');
replace('Code','total: ids.length, completed: 0, nextIndex: 0, curriculaIds: ids,','total: pairs.length, completed: 0, nextIndex: 0, classes: pairs, curriculaIds: ids,');
replace('Code',"' nghề duy nhất. Đang tạo lại chương trình đào tạo.'","' nghề duy nhất, ' + pairs.length + ' cặp lớp/nghề. Đang tạo lại chương trình đào tạo.'");
replace('Code',"  const id = state.curriculaIds[state.nextIndex];\n  const file = DriveApp.getFileById(state.templateId).makeCopy('CTDT – ' + id, DriveApp.getFolderById(state.destinationId));","  const item = (state.classes || [])[state.nextIndex];\n  const id = item ? item.ID_NGHE : state.curriculaIds[state.nextIndex];\n  const name = item ? item.ID_LOP + ' – ' + id : 'CTDT – ' + id;\n  const file = DriveApp.getFileById(state.templateId).makeCopy(name, DriveApp.getFolderById(state.destinationId));");
replace('ResetSecurity','tạo CTDT – ID_NGHE và đặt tên sheet theo mỗi mã nghề duy nhất trong INFO.','tạo một tệp ID_LOP – ID_NGHE cho mỗi cặp lớp/nghề trong INFO (bỏ cặp trùng), tên sheet là ID_NGHE.');
for(const name of ['Grades','Statistics']){
 const start=sources[name].indexOf(name==='Grades'?'  const books = {}, files = curricula.getFiles();':'  const books = Object.create(null), files = curricula.getFiles();');
 const end=sources[name].indexOf('  classes.forEach(function(item) {',start);assert(start>=0&&end>start);
 sources[name]=sources[name].slice(0,start)+`  const books = Object.create(null);
  classes.forEach(function(item) {
    books[item.ID_LOP] = curriculaFileFor_(curricula, item.ID_LOP, item.ID_NGHE).getId();
  });
`+sources[name].slice(end);
 sources[name]=sources[name].replaceAll('books[item.ID_NGHE]','books[item.ID_LOP]').replaceAll('state.curriculaBooks[item.ID_NGHE]','(state.curriculaBooks[item.ID_LOP] || state.curriculaBooks[item.ID_NGHE])');
 if(name==='Grades')replace('Grades',"  Object.keys(books).forEach(function(name) { gradesSubjects_(SpreadsheetApp.openById(books[name]).getSheetByName(name), true); });","  classes.forEach(function(item) { gradesSubjects_(SpreadsheetApp.openById(books[item.ID_LOP]).getSheetByName(item.ID_NGHE), true); });");
}
const webStart=sources.WebApp.indexOf('function webCurriculumSheet_(profession) {'),webEnd=sources.WebApp.indexOf('\nfunction webClassFile_',webStart);assert(webStart>=0&&webEnd>webStart);
sources.WebApp=sources.WebApp.slice(0,webStart)+`function webCurriculumSheet_(profession, className) {
  const root = DriveApp.getFolderById(WEB_APP_ROOT_ID_);
  const folder = classListUnique_(root.getFoldersByName('06-ChuongTrinhDaoTao'), '06-ChuongTrinhDaoTao');
  const file = curriculaFileFor_(folder, className, profession);
  return webSheetByName_(SpreadsheetApp.openById(file.getId()), profession);
}
`+sources.WebApp.slice(webEnd);
replace('WebApp','const sheet = webCurriculumSheet_(profession);','const sheet = webCurriculumSheet_(profession, className);');replace('WebApp','webCurriculumSheet_(value);','webCurriculumSheet_(value, className);');
for(const name of names)new vm.Script(sources[name]);
// Exercise real parsing, selection and copying functions against isolated Drive mocks.
const ctx={};vm.createContext(ctx);vm.runInContext(sources.Code,ctx);
const rows=[['ID_LOP','ID_NGHE'],['L01','CNTT'],['L02','CNTT'],['L01','CNTT'],['L03','DIEN'],['','']];const pairs=ctx.curriculaReadPairs_(rows);assert.equal(pairs.length,3);assert.equal(ctx.curriculaReadIds_(rows).length,2);assert.throws(()=>ctx.curriculaReadPairs_([rows[0],['L01','']]),/thiếu/);assert.throws(()=>ctx.curriculaReadPairs_([rows[0],['L01','A\/B']]),/không hợp lệ/);assert.throws(()=>ctx.curriculaReadPairs_([['ID_NGHE'],['A']]),/ID_LOP/);
const iter=a=>{let i=0;return {hasNext:()=>i<a.length,next:()=>a[i++]};};const file=(name,id)=>({getName:()=>name,getId:()=>id,getMimeType:()=> 'sheet'});let files=[file('L01 – CNTT','one'),file('L02 – CNTT','two'),file('CTDT – CNTT','old')];const folder={getFiles:()=>iter(files),getFilesByName:n=>iter(files.filter(f=>f.getName()===n))};ctx.MimeType={GOOGLE_SHEETS:'sheet'};assert.equal(ctx.curriculaFileFor_(folder,'L01','CNTT').getId(),'one');assert.equal(ctx.curriculaFileFor_(folder,'L02','CNTT').getId(),'two');files.push(file('L01 – CNTT','duplicate'));assert.throws(()=>ctx.curriculaFileFor_(folder,'L01','CNTT'),/Trùng/);files=files.filter(f=>f.getId()==='two');assert.throws(()=>ctx.curriculaFileFor_(folder,'L01','CNTT'),/Không tìm/);files=[file('CTDT – CNTT','old')];assert.equal(ctx.curriculaFileFor_(folder,'L01','CNTT').getId(),'old');
const copied=[],sheets=[];ctx.DriveApp={getFolderById:()=>folder,getFileById:()=>({makeCopy:name=>{copied.push(name);return {getId:()=>name};}})};ctx.SpreadsheetApp={openById:()=>({getSheets:()=>[{setName:name=>sheets.push(name)}]}),flush:()=>{}};ctx.resetOperationWrite_=()=>{};const state={classes:pairs,nextIndex:0,total:pairs.length,createdFileIds:[],templateId:'template',destinationId:'dest'};while(state.nextIndex<state.total)ctx.resetCurriculaCreateOne_(state);assert.deepEqual(copied,['L01 – CNTT','L02 – CNTT','L03 – DIEN']);assert.deepEqual(sheets,['CNTT','CNTT','DIEN']);assert.equal(state.completed,3);
console.log('PASS: syntax; unique professions and class/profession pairs; missing/invalid input; exact class lookup; duplicate detection; legacy fallback; copy filenames, sheet names and progress. No live RESET.');
for(const f of remote){const target=path.resolve(f.localPath);assert(target.startsWith(path.resolve('RemoteSnapshot')+path.sep));await fs.writeFile(target,sources[f.remotePath]??f.source??'');}
for(const name of names)await fs.writeFile(name+'.gs',sources[name]);
await clasp.files.push();const verified=await clasp.files.fetchRemote();for(const name of names)assert.equal(verified.find(f=>f.remotePath===name).source,sources[name],'Remote mismatch '+name);
const id='AKfycbz2uw-LTbM_8HOsjFEy4mABGrIPEDmZ4eW4-taza190XImx30enhaoueT-V1iikRnf6';const deployed=await clasp.project.deploy('RESET02 per class-profession files; class-specific curriculum readers',id);await fs.writeFile('CurriculaByClassDeployment.json',JSON.stringify(deployed,null,2));console.log(JSON.stringify({remoteCodeVerified:true,deployment:deployed}));
await fs.appendFile('../HuongDan/BAN_GIAO.md','\n- RESET/02: Tạo tệp ID_LOP – ID_NGHE theo cặp duy nhất, sheet ID_NGHE; đếm nghề duy nhất riêng. Sửa WebApp, RESET/04 và RESET/05 đọc theo lớp, giữ tương thích tệp CTDT cũ. Kiểm thử mô phỏng đạt, mã remote đọc lại khớp; triển khai phiên bản '+deployed.deploymentConfig.versionNumber+'. Không chạy RESET dữ liệu. Sao lưu: Code/CurriculaByClassRemoteBackup.json.\n');
