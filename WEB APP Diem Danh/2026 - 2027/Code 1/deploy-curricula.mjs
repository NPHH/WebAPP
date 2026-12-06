import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const base='C:/Users/OneBee/AppData/Roaming/npm/node_modules/@google/clasp/build/src/';
const {initAuth}=await import(pathToFileURL(base+'auth/auth.js'));
const {initClaspInstance}=await import(pathToFileURL(base+'core/clasp.js'));
const auth=await initAuth({userKey:'default'});
const clasp=await initClaspInstance({credentials:auth.credentials,configFile:path.resolve('.clasp.json')});
const remote=await clasp.files.fetchRemote();
await fs.writeFile('CurriculaRemoteBackup.json',JSON.stringify(remote,null,2),'utf8');
for(const f of remote){
 const target=path.resolve(f.localPath);
 if(!target.startsWith(path.resolve('RemoteSnapshot')+path.sep)) throw Error('Unsafe staging path');
 await fs.writeFile(target,f.source??'','utf8');
}
for(const [name,local] of [['Code','Code.gs'],['ResetSecurity','ResetSecurity.gs']]){
 const f=remote.find(f=>f.remotePath===name);
 if(!f)throw Error('Missing remote file '+name);
 await fs.writeFile(path.resolve(f.localPath),await fs.readFile(local,'utf8'),'utf8');
}
const pushed=await clasp.files.push();
console.log('Pushed files: '+pushed.files.map(f=>f.remotePath).join(', '));
const verified=await clasp.files.fetchRemote();
for(const f of verified){
 const expected=await fs.readFile(path.resolve(f.localPath),'utf8');
 if(expected!==(f.source??''))throw Error('Verification mismatch: '+f.remotePath);
}
await fs.appendFile('../HuongDan/BAN_GIAO.md','\n- RESET 02: Đã đẩy mã lên Apps Script và đọc lại toàn bộ tệp để đối chiếu thành công. Sao lưu trước khi đẩy: Code/CurriculaRemoteBackup.json. Chưa chạy RESET dữ liệu.\n','utf8');
console.log('VERIFIED: all remote sources match local staging; no RESET executed.');
