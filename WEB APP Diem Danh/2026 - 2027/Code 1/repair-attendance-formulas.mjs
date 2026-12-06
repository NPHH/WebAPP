import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const {initAuth}=await import(pathToFileURL('C:/Users/OneBee/AppData/Roaming/npm/node_modules/@google/clasp/build/src/auth/auth.js'));
const {credentials}=await initAuth({userKey:'default'});
const req=async(url,method='GET',data,params)=>(await credentials.request({url,method,data,params})).data;
const list=async(parent,name)=> (await req('https://www.googleapis.com/drive/v3/files','GET',undefined,{q:`'${parent}' in parents and trashed=false`+(name?` and name='${name}'`:''),fields:'files(id,name,mimeType)',pageSize:1000})).files;
const folders=await list('1EOALbxDCANzPrj8jENYqF2blTSoFVDSl','02-DiemDanh');
if(folders.length!==1)throw Error('Attendance folder ambiguous');
const files=(await list(folders[0].id)).filter(f=>f.mimeType==='application/vnd.google-apps.spreadsheet');
const report=[];
await fs.mkdir('../DiemDanh',{recursive:true});
for(const f of files){
 const url='https://sheets.googleapis.com/v4/spreadsheets/'+f.id;
 const meta=await req(url,'GET',undefined,{fields:'properties(locale),sheets(properties(title))'});
 const ranges=meta.sheets.map(s=>s.properties.title).filter(t=>/^T([1-9]|1[0-2])$/.test(t)).map(t=>`'${t}'!A9:D`);
 if(!ranges.length)continue;
 const data=await req(url+'/values:batchGet','GET',undefined,{ranges,valueRenderOption:'FORMULA'});
 await fs.writeFile('AttendanceFormulaBackup-'+f.id+'.json',JSON.stringify(data,null,2));
 const edits=[];
 for(const range of data.valueRanges){for(let r=0;r<(range.values||[]).length;r++)for(let c=0;c<4;c++){
 const old=range.values[r][c];if(typeof old!=='string'||!old.startsWith('=')||!old.includes('IMPORTRANGE('))continue;
 let quoted=false,value='';for(let i=0;i<old.length;i++){const ch=old[i];if(ch==='"'){if(quoted&&old[i+1]==='"'){value+='""';i++;continue;}quoted=!quoted;}value+=ch===','&&!quoted?';':ch;}
 if(value!==old)edits.push({range:range.range.split('!')[0]+'!'+String.fromCharCode(65+c)+(r+9),values:[[value]]});
 }}
 if(edits.length)await req(url+'/values:batchUpdate','POST',{valueInputOption:'USER_ENTERED',data:edits});
 const check=await req(url+'/values:batchGet','GET',undefined,{ranges,valueRenderOption:'FORMATTED_VALUE'});
 const errors=[];for(const r of check.valueRanges)for(const row of r.values||[])for(const v of row)if(typeof v==='string'&&v.startsWith('#'))errors.push(v);
 const x=await credentials.request({url:'https://www.googleapis.com/drive/v3/files/'+f.id+'/export',params:{mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'},responseType:'arraybuffer'});
 await fs.writeFile(path.join('../DiemDanh',f.name.replace(/[<>:"/\\|?*]/g,'_')+'.xlsx'),Buffer.from(x.data));
 report.push({id:f.id,name:f.name,locale:meta.properties.locale,corrected:edits.length,errors:[...new Set(errors)]});console.log(JSON.stringify(report.at(-1)));
}
await fs.writeFile('../HuongDan/ATTENDANCE_FORMULA_REPAIR.json',JSON.stringify(report,null,2));
console.log('DONE: repaired formulas and exported PC copies');
