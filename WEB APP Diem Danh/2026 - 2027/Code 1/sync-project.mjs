import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const base = 'C:/Users/OneBee/AppData/Roaming/npm/node_modules/@google/clasp/build/src/';
const {initAuth} = await import(pathToFileURL(base + 'auth/auth.js'));
const {initClaspInstance} = await import(pathToFileURL(base + 'core/clasp.js'));
const auth = await initAuth({userKey:'default'});
const clasp = await initClaspInstance({credentials:auth.credentials,configFile:path.resolve('.clasp.json')});
const files = await clasp.files.fetchRemote();
const stage = path.resolve('RemoteSnapshot');
for (const file of files) {
  const target = path.resolve(file.localPath);
  if (!target.startsWith(stage + path.sep)) throw new Error('File outside staging');
  await fs.writeFile(target, file.source ?? '', 'utf8');
}
console.log(JSON.stringify(files.map(f => ({name:f.remotePath,type:f.type,characters:(f.source??'').length}))));
