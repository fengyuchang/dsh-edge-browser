// Post-build adapter for the pinned .12 build or a fresh pinned source build.
// All substitutions are single-match assertions. No network or profile access.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import vm from 'node:vm';

export function adapt(root,output,version){
const base=path.join(output,'packages/browser-skill-dsh-plugin');
const ext=path.join(output,'extension');
const read=file=>fs.readFileSync(file,'utf8');
const pk=path.join(base,'package.json');
const pkg=JSON.parse(read(pk));
assert.equal(pkg.name,'@wxg-prc-cpg/browser-skill-dsh-plugin');
const manifest=JSON.parse(read(path.join(ext,'manifest.json')));
assert.equal(manifest.background.service_worker,'background.js');
assert(!manifest.web_accessible_resources);
assert.equal(manifest.version,'0.4.2');
assert(!fs.existsSync(path.join(ext,'dsh-edge-pair-v1.json')),'Build in a clean directory, not a paired extension');
assert.equal(version,'0.4.2-dsh.13');
assert(['0.4.2-dsh.12',version].includes(pkg.version));
const update=text=>text.replaceAll('0.4.2-dsh.12',version);
const sub=(s,from,to)=>{
  assert.equal(s.split(from).length,2,'Missing or repeated code anchor: '+from);
  return s.replace(from,()=>to);
};
manifest.version_name=version;
pkg.version=version;
for(const peer of Object.keys(pkg.peerDependencies)){
  if(peer.startsWith('@deepseek-ai/dsh-')&&!pkg.peerDependencies[peer].includes('0.3.0-rc.2')) pkg.peerDependencies[peer]+=' || 0.3.0-rc.2';
}
if(!pkg.peerDependencies.react.includes('^19.'))pkg.peerDependencies.react+=' || ^19.0.0';
pkg.dshEdgeAdaptation={target:'0.3.0-rc.2',localPairing:1};
const src=path.join(base,'lib/index.mjs');
let s=update(read(src));
s=sub(s,'function registerAnnotationRoutes(ctx, registry, createUserMessage) {\n\tconst server = ctx.get("webServer");','function registerAnnotationRoutes(ctx, registry, createUserMessage, server = ctx.get("webServer")) {');
s=sub(s,'function registerTaskCleanupRoutes(ctx, deps) {','function registerTaskCleanupRoutes(ctx, deps, server = ctx.get("webServer")) {');
s=sub(s,'const dispose = ctx.get("webServer").register({','const dispose = server.register({');
s=sub(s,'const annotations = registerAnnotationRoutes(injected, registry, createUserMessage);',
        'const bridge = edgeRoutes(injected.get("webServer"));\n\t\tconst annotations = registerAnnotationRoutes(injected, registry, createUserMessage, bridge);');
s=sub(s,'const cleanup = registerTaskCleanupRoutes(injected, deps);','const cleanup = registerTaskCleanupRoutes(injected, deps, bridge);\n\t\tbridge.listen();');
s=sub(s,'\n\t\t\tcleanup();\n\t\t\tannotations();','\n\t\t\tbridge.close();\n\t\t\tcleanup();\n\t\t\tannotations();');
s=sub(s,'return () => disposeAll(disposers);\n}\n//#endregion\n//#region src/skill-content.generated.ts','console.info("[DSH Edge] registered tools: " + definitions.map(d => d.name).join(","));\n\treturn () => disposeAll(disposers);\n}\n//#endregion\n//#region src/skill-content.generated.ts');
s='import {edgeRoutes} from "./edge-bridge.mjs";\n'+s;
let client=read(path.join(base,'lib/client.cjs'));
client=sub(client,'guide: [{\n','guide: [{\n\t\t\t\t\t\t\tid: OBSERVATION_TAB_KIND,\n');
client=sub(client,'const timer = setInterval(update, 2e3);','const timer = setInterval(update, 2e4);');
new vm.Script(client);
let bg=update(read(path.join(ext,'background.js')));
const endpoint='http://127.0.0.1:3080/bsk-observation/';
bg=sub(bg,endpoint+'annotations','/bsk-observation/annotations');
bg=sub(bg,'fetch(ln+e,{','dshPairedFetch(ln+e,{');
bg=sub(bg,'fetch('+String.fromCharCode(96)+endpoint+'task-cleanup', 'dshPairedFetch('+String.fromCharCode(96)+'/bsk-observation/task-cleanup');
assert(!bg.includes(endpoint));
bg="importScripts('dsh-edge-transport.js');\n"+bg;
new vm.Script(bg);

const legacyFile=path.join(ext,'dsh-annotations.js');
if(fs.existsSync(legacyFile)){
  const legacy=read(legacyFile);
  if(legacy.includes(endpoint)){
    const edited=sub(sub(legacy,endpoint+'annotations','/bsk-observation/annotations'),
      'fetch(DSH_ANNOTATION_HOST + path, {','dshPairedFetch(DSH_ANNOTATION_HOST + path, {');
    new vm.Script(edited);
    fs.writeFileSync(legacyFile,edited);
  } else assert(legacy.includes('dshPairedFetch('),'Unexpected legacy source');
}
fs.writeFileSync(src,s);
fs.writeFileSync(path.join(base,'lib/client.cjs'),client);
fs.writeFileSync(pk,JSON.stringify(pkg,null,2)+'\n');
fs.copyFileSync(path.join(root,'harness/edge-bridge.mjs'),path.join(base,'lib/edge-bridge.mjs'));
fs.copyFileSync(path.join(root,'source/extension/dsh-edge-transport.js'),path.join(ext,'dsh-edge-transport.js'));
fs.writeFileSync(path.join(ext,'background.js'),bg);
fs.writeFileSync(path.join(ext,'manifest.json'),JSON.stringify(manifest)+'\n');
}
