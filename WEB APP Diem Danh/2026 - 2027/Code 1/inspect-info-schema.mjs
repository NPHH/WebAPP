import fs from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const {initAuth}=await import(pathToFileURL('C:/Users/OneBee/AppData/Roaming/npm/node_modules/@google/clasp/build/src/auth/auth.js'));
const {credentials}=await initAuth({userKey:'default'});
try {
const meta=(await credentials.request({url:'https://www.googleapis.com/drive/v3/files/13gP_bHOIGDKe9XoZRvmZhexHtHjUO812OiNHpBYss_c',params:{fields:'id,name,parents'}})).data;
if (!meta.parents.includes('1EOALbxDCANzPrj8jENYqF2blTSoFVDSl')) throw Error('INFO outside root');
const data=(await credentials.request({url:'https://www.googleapis.com/drive/v3/files/'+meta.id+'/export',params:{mimeType:'text/csv'},responseType:'text'})).data;
await fs.writeFile('Code/InfoSchemaSnapshot.csv',data);console.log(data);
} catch(e) {console.error(e.message);process.exitCode=1;}
