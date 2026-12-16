'use strict';
// Classic MV3 worker only. No content script, web-accessible resource or DSH login cookie.
const dshPairedFetch = (() => {
  const paths = new Set(['/bsk-observation/annotations/context','/bsk-observation/annotations/submit','/bsk-observation/task-cleanup']);
  const enc=new TextEncoder();
  const hex = bytes => Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
  function encode(bytes) {
    let s='';
    for(let i=0;i<bytes.length;i+=16384) s+=String.fromCharCode(...bytes.subarray(i,i+16384));
    return btoa(s);
  }
  async function load() {
    const file = await fetch(chrome.runtime.getURL('dsh-edge-pair-v1.json'),{credentials:'omit',redirect:'error',cache:'no-store'});
    if(!file.ok) throw Error('未找到 Edge 本机配对文件。');
    const {secret,port}=await file.json();
    if(!Number.isInteger(port)||port<1024||port>65535||typeof secret!=='string'||!/^[a-f0-9]{64}$/.test(secret)) throw Error('Edge 本机配对文件无效。');
    const bytes=Uint8Array.from(secret.match(/../g),v=>parseInt(v,16));
    const key=await crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['encrypt','decrypt']);
    bytes.fill(0);
    return {key,port};
  }
  let pairing;
  return async function(path,init) {
    if(!paths.has(path)||init.method!=='POST'||typeof init.body!=='string') throw Error('不支持的 DSH 操作。');
    const {port,key}=await (pairing ??= load().catch(error=>{pairing=undefined;throw error;}));
    const id=chrome.runtime.id;
    if(!/^[a-p]{32}$/.test(id)) throw Error('请在 Edge 扩展中使用此功能。');
    const iv=crypto.getRandomValues(new Uint8Array(12)),nonce=hex(iv),ts=String(Date.now());
    const context=['dsh-edge-v1',id,path,ts,nonce].join('|');
    const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode('request|'+context)},key,enc.encode(init.body));
    const response=await fetch('http://127.0.0.1:'+port+path,{
      method:'POST',headers:{'content-type':'application/json','x-dsh-browser-extension':id,'x-dsh-pair-iv':nonce,'x-dsh-pair-time':ts},
      body:JSON.stringify(encode(new Uint8Array(encrypted))),redirect:'error',credentials:'omit',cache:'no-store',signal:init.signal
    }).catch(e=>{if(init.signal?.aborted) throw e;throw Error('未连接到本机 DSH，请从启动器打开 0.3 实例。');});
    if(response.headers.get('content-type')!=='application/octet-stream') throw Error('Edge 与 DSH 配对失败，请检查本机配对文件并重新加载扩展。');
    const data=new Uint8Array(await response.arrayBuffer());
    if(data.length<28||data.length>131072) throw Error('未收到有效的 DSH 回执。');
    const clear=await crypto.subtle.decrypt({name:'AES-GCM',iv:data.subarray(0,12),additionalData:enc.encode('response|'+context+'|'+response.status)},key,data.subarray(12));
    return new Response(clear,{status:response.status,headers:{'content-type':'application/json'}});
  };
})();
