import fs from 'node:fs/promises';import path from 'node:path';import vm from 'node:vm';import {pathToFileURL} from 'node:url';
const base='C:/Users/OneBee/AppData/Roaming/npm/node_modules/@google/clasp/build/src/';
const {initAuth}=await import(pathToFileURL(base+'auth/auth.js'));const {initClaspInstance}=await import(pathToFileURL(base+'core/clasp.js'));const auth=await initAuth({userKey:'default'});const clasp=await initClaspInstance({credentials:auth.credentials,configFile:path.resolve('.clasp.json')});
const names=['Code.gs','Grades.gs','Statistics.gs','WebApp.gs'];new vm.Script((await fs.readFile('java.html','utf8')).replace(/^[\s\S]*?<script[^>]*>/,'').replace(/<\/script>[\s\S]*$/,''));new vm.Script(await fs.readFile('WebApp.gs','utf8'));
const remote=await clasp.files.fetchRemote();await fs.writeFile('ResetFolderRemoteBackup.json',JSON.stringify(remote,null,2));for(const f of remote){const p=path.resolve(f.localPath);if(!p.startsWith(path.resolve('RemoteSnapshot')+path.sep))throw Error('Path');await fs.writeFile(p,f.source||'');}
for(const name of names)await fs.copyFile(name,'RemoteSnapshot/'+name.replace('.gs','.js'));await clasp.files.push();const checked=await clasp.files.fetchRemote();for(const name of names)if(checked.find(f=>f.remotePath.toLowerCase()===name.replace(/\.(html|gs)$/, '').toLowerCase())?.source!==await fs.readFile(name,'utf8'))throw Error('Readback '+name);console.log('PASS syntax and remote readback');


console.log(JSON.stringify(await clasp.project.deploy('Sync renamed statistics and grades folders','AKfycbz2uw-LTbM_8HOsjFEy4mABGrIPEDmZ4eW4-taza190XImx30enhaoueT-V1iikRnf6')));
