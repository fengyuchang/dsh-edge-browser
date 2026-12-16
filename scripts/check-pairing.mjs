import { strict as assert } from 'node:assert';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { edgeRoutes } from '../packages/browser-skill-dsh-plugin/lib/edge-bridge.mjs';
const read = f => fs.readFileSync(new URL('../'+f,import.meta.url),'utf8');
const manifest = JSON.parse(read('extension/manifest.json'));
const version = JSON.parse(read('package.json')).version;
assert.equal(manifest.version_name,version);
assert.equal(JSON.parse(read('packages/browser-skill-dsh-plugin/package.json')).version,version);
assert(!manifest.web_accessible_resources);
const worker=read('extension/background.js');
assert.equal(worker.match(/dshPairedFetch\(/g)?.length,2);
assert(!worker.includes('127.0.0.1:3080/bsk-observation/'));
assert(worker.startsWith("importScripts('dsh-edge-transport.js');"));
const paths=['/bsk-observation/annotations/context','/bsk-observation/annotations/submit','/bsk-observation/task-cleanup'];
const listener=net.createServer();
listener.listen(0,'127.0.0.1');await once(listener,'listening');
const port=listener.address().port;
await new Promise(resolve=>listener.close(resolve));
const home=fs.mkdtempSync(path.join(os.tmpdir(),'edge-pair-test-'));
const previous=process.env.DSH_HOME;
const file=path.join(home,'dsh-edge-pair-v1.json');
const pair={port,secret:randomBytes(32).toString('hex')};
const bridge=edgeRoutes({register(){return ()=>{};}});
let calls=0,request;
try {
  process.env.DSH_HOME=home;
  fs.writeFileSync(file,JSON.stringify(pair),{flag:'wx',mode:0o600});
  for (const route of paths) bridge.register({kind:'exact',path:route,async handler(req,res){
    for await(const chunk of req) assert.deepEqual(JSON.parse(chunk.toString()),{test:true});
    calls++;res.writeHead(200);res.end(JSON.stringify({path:route}));
  }});
  bridge.listen();
  await new Promise(resolve=>setTimeout(resolve,60));
  const sandbox=vm.createContext({Response,crypto:globalThis.crypto,TextEncoder,atob,btoa,chrome:{runtime:{id:'a'.repeat(32),getURL:name=>'extension://'+name}},
    fetch:async (url,init)=>{
      if(url==='extension://dsh-edge-pair-v1.json')return Response.json(pair);
      assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');
      assert(!init.body.includes('test'));request=[url,init];return fetch(url,init);
    }});
  const call=vm.runInContext(read('extension/dsh-edge-transport.js')+'\ndshPairedFetch',sandbox);
  for(const target of paths){
    const result=await call(target,{method:'POST',body:JSON.stringify({test:true})});
    assert.equal(result.status,200);assert.deepEqual(await result.json(),{path:target});
  }
  assert.equal((await fetch(...request)).status,403);
  assert.equal((await fetch(request[0],{method:'POST',body:'{}'})).status,403);
  await assert.rejects(call('/other',{method:'POST',body:'{}'}));
  assert.equal(calls,3);
  console.log('PASS: three paired routes, encrypted responses, replay rejection and no anonymous or out-of-scope delivery');
}finally{
  bridge.close();if(previous===undefined)delete process.env.DSH_HOME;else process.env.DSH_HOME=previous;
  fs.rmSync(file,{force:true});fs.rmdirSync(home);
}
