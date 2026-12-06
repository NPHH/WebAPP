import {pathToFileURL} from 'node:url';
const {initAuth}=await import(pathToFileURL('C:/Users/OneBee/AppData/Roaming/npm/node_modules/@google/clasp/build/src/auth/auth.js'));
const {credentials}=await initAuth({userKey:'default'});
const result=await credentials.request({url:'https://www.googleapis.com/drive/v3/files/1W05lzUD4OrMG1xdomZzwD0lOiFA1-laOC_0ytZ2Y9xQ',params:{fields:'id,name,parents,capabilities(canDownload,canEdit),ownedByMe,isAppAuthorized'}});
console.log(JSON.stringify(result.data));
