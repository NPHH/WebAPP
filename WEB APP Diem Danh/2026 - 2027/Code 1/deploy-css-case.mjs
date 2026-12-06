import fs from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';import {pathToFileURL} from 'node:url';
const base='C:/Users/OneBee/AppData/Roaming/npm/node_modules/@google/clasp/build/src/';
const {initAuth}=await import(pathToFileURL(base+'auth/auth.js'));const {initClaspInstance}=await import(pathToFileURL(base+'core/clasp.js'));const auth=await initAuth({userKey:'default'});const clasp=await initClaspInstance({credentials:auth.credentials,configFile:path.resolve('.clasp.json')});
const remote=await clasp.files.fetchRemote();await fs.writeFile('CssCaseRemoteBackup.json',JSON.stringify(remote,null,2));
const sheets=remote.filter(f=>f.type==='HTML'&&f.remotePath.toLowerCase()==='css');assert.equal(sheets.length,1);const css=sheets[0];console.log('Existing stylesheet name: '+css.remotePath);
const index=remote.find(f=>f.remotePath==='Index');assert(index);index.source=index.source.replace(/include_\(['"](?:css|CCS)['"]\)/g,"include_('CSS')").replace(/CCS\.html/g,'CSS.html').replace(/Tạo CCS /g,'Tạo CSS ').replace(/ghép CCS /g,'ghép CSS ');
const oldPath=path.resolve(css.localPath);css.remotePath='CSS';css.localPath=path.join('RemoteSnapshot','CSS.html');
for(const f of remote){const dest=path.resolve(f.localPath);assert(dest.startsWith(path.resolve('RemoteSnapshot')+path.sep));await fs.writeFile(dest,f.source||'');}
// On Windows the directory preserves the old casing unless renamed through a temporary name.
const temp=path.resolve('RemoteSnapshot/stylesheet-case.tmp');await fs.rename(oldPath,temp);await fs.rename(temp,path.resolve('RemoteSnapshot/CSS.html'));
const local=path.resolve('css.html');try{await fs.rename(local,path.resolve('stylesheet-case.tmp'));await fs.rename(path.resolve('stylesheet-case.tmp'),path.resolve('CSS.html'));}catch(e){if(e.code!=='ENOENT')throw e;}
await fs.writeFile('CSS.html',css.source);await fs.writeFile('Index.html',index.source);
await clasp.files.push();const checked=await clasp.files.fetchRemote();assert(checked.some(f=>f.remotePath==='CSS'&&f.source===css.source));for(const f of checked.filter(f=>f.type==='HTML')){for(const match of (f.source||'').matchAll(/include_\(['"]([^'"]+)['"]\)/g)){assert(checked.some(other=>other.type==='HTML'&&other.remotePath===match[1]),'Missing HTML '+match[1]);}}
const id='AKfycbz2uw-LTbM_8HOsjFEy4mABGrIPEDmZ4eW4-taza190XImx30enhaoueT-V1iikRnf6';const deployment=await clasp.project.deploy('Fix exact CSS HTML filename and verify template includes',id);await fs.writeFile('CssCaseDeployment.json',JSON.stringify(deployment,null,2));console.log(JSON.stringify({verifiedIncludes:true,deployment}));
