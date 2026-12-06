import fs from 'node:fs/promises';import path from 'node:path';import vm from 'node:vm';import assert from 'node:assert/strict';import {pathToFileURL} from 'node:url';
const base='C:/Users/OneBee/AppData/Roaming/npm/node_modules/@google/clasp/build/src/';
const {initAuth}=await import(pathToFileURL(base+'auth/auth.js'));const {initClaspInstance}=await import(pathToFileURL(base+'core/clasp.js'));const auth=await initAuth({userKey:'default'});const clasp=await initClaspInstance({credentials:auth.credentials,configFile:path.resolve('.clasp.json')});
console.log(JSON.stringify(await clasp.project.listDeployments()));
