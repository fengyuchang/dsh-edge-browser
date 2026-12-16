import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {randomBytes,createCipheriv,createDecipheriv} from 'node:crypto';

const allowed = new Set(['/bsk-observation/annotations/context','/bsk-observation/annotations/submit','/bsk-observation/task-cleanup']);
const HOST = '127.0.0.1';
const maxSkew = 30000;

export function edgeRoutes(webServer) {
  const handlers = new Map(), seen = new Map();
  let server;
  function register(route) {
    const remove = webServer.register(route);
    if (route.kind === 'exact' && allowed.has(route.path)) handlers.set(route.path, route.handler);
    return () => { handlers.delete(route.path); return remove(); };
  }
  function close() {
    handlers.clear();
    seen.clear();
    if (server) {
      server.close();
      server.closeAllConnections();
      server = undefined;
    }
  }
  function listen() {
    let config;
    try {
      const dir = process.env.DSH_HOME || join(homedir(),'.dsh');
      config = JSON.parse(readFileSync(join(dir,'dsh-edge-pair-v1.json'),'utf8'));
    } catch (e) {
      if (e.code !== 'ENOENT') console.warn('[DSH Edge] invalid local pairing file');
      return;
    }
    const {port, secret} = config;
    if (!Number.isInteger(port) || port < 1024 || port > 65535 || typeof secret !== 'string' ||
        !/^[a-f0-9]{64}$/.test(secret) || handlers.size !== allowed.size) {
      console.warn('[DSH Edge] local pairing not ready');
      return;
    }
    const key = Buffer.from(secret,'hex');
    server = createServer({maxHeaderSize:4096,requestTimeout:15000,headersTimeout:5000,keepAliveTimeout:3000},async (req,res) => {
      const deny = code => {
        if (res.headersSent || res.destroyed) return;
        res.writeHead(code,{'cache-control':'no-store','connection':'close'});
        res.end();
      };
      try {
        const h = req.headers, path = req.url, id = h['x-dsh-browser-extension'];
        const iv = h['x-dsh-pair-iv'], ts = h['x-dsh-pair-time'];
        if (req.socket.remoteAddress !== HOST || h.host !== HOST+':'+port ||
            req.method !== 'POST' || !allowed.has(path) || !handlers.has(path) ||
            h['content-type'] !== 'application/json' || !/^[a-p]{32}$/.test(id ?? '') ||
            (h.origin !== undefined && h.origin !== 'chrome-extension://'+id) ||
            !/^[a-f0-9]{24}$/.test(iv ?? '') || !/^\d{13}$/.test(ts ?? '') ||
            Math.abs(Date.now()-Number(ts)) > maxSkew || seen.has(iv)) return deny(403);
        const limit = path.endsWith('/submit') ? 8392704 : 90112;
        const size = Number(h['content-length']);
        if (!Number.isSafeInteger(size) || size < 26 || size > limit) return deny(413);
        let n=0;
        const chunks=[];
        for await(const chunk of req) {
          n+=chunk.length;
          if (n>size) return deny(413);
          chunks.push(chunk);
        }
        const envelope=JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (typeof envelope !== 'string') return deny(403);
        const encrypted=Buffer.from(envelope,'base64');
        if (encrypted.length < 18) return deny(403);
        const context=['dsh-edge-v1',id,path,ts,iv].join('|');
        const decipher=createDecipheriv('aes-256-gcm',key,Buffer.from(iv,'hex'));
        decipher.setAAD(Buffer.from('request|'+context));
        decipher.setAuthTag(encrypted.subarray(-16));
        const body=Buffer.concat([decipher.update(encrypted.subarray(0,-16)),decipher.final()]);
        const now=Date.now();
        for (const [nonce, expires] of seen) if (expires < now) seen.delete(nonce);
        if (Math.abs(now-Number(ts))>maxSkew || seen.has(iv) || seen.size>=2048 || !handlers.has(path)) return deny(403);
        seen.set(iv,Number(ts)+maxSkew);
        let status=500, value;
        // Only the three registered plugin handlers share this transport. Keep their own trust,
        // ownership, image validation, receipt challenge, request limits and deduplication.
        await handlers.get(path)({
          headers:h,method:req.method,url:path,socket:req.socket,
          async *[Symbol.asyncIterator]() { yield body; }
        },{writeHead(code){status=code;},end(json){value=json;}});
        if (typeof value !== 'string') return deny(500);
        const responseIV=randomBytes(12);
        const cipher=createCipheriv('aes-256-gcm',key,responseIV);
        cipher.setAAD(Buffer.from('response|'+context+'|'+status));
        const data=Buffer.concat([responseIV,cipher.update(value,'utf8'),cipher.final(),cipher.getAuthTag()]);
        res.writeHead(status,{'content-type':'application/octet-stream','cache-control':'no-store','x-content-type-options':'nosniff'});
        res.end(data);
      } catch {deny(403);}
    });
    server.maxConnections=12;
    server.setTimeout(30000,socket=>socket.destroy());
    server.on('error',e=>console.warn('[DSH Edge] local pairing unavailable:',e.code));
    server.listen({host:HOST,port,exclusive:true},()=>console.info('[DSH Edge] paired endpoint ready on '+HOST+':'+port+'; routes='+handlers.size));
    server.unref();
  }
  return {register,listen,close};
}
