// Actual installed native IPC/files/TCP; disposable hosted Windows profile only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';

export async function verifyInstalledProxy(page) {
  assert.equal(process.platform, 'win32');
  assert.equal(process.env.GITHUB_REPOSITORY, 'AiW520/tuzi-switch');
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
  const invoke = (command, args = {}) => page.evaluate(async ({command, args}) => {
    try { return {ok:true, value:await window.__TAURI_INTERNALS__.invoke(command, args)}; }
    catch { return {ok:false}; }
  }, {command,args}).then(result => {assert.ok(result.ok, `Native command failed: ${command}`);return result.value;});
  const calls = [];
  const key = 'SYNTHETIC_WINDOWS_PROXY_UPSTREAM';
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', data => body += data);
    req.on('end', () => {
      calls.push({providerKey:req.headers.authorization === `Bearer ${key}` || req.headers['x-api-key'] === key,
        noLocalCredential:!Object.values(req.headers).some(value=>String(value).includes('tuzi-local-v1-'))});
      res.writeHead(200, {'content-type':'application/json'});
      res.end(JSON.stringify({id:'msg_synthetic_windows',type:'message',role:'assistant',model:'claude-synthetic',
        content:[{type:'text',text:'SYNTHETIC_OK'}],stop_reason:'end_turn',usage:{input_tokens:1,output_tokens:1}}));
    });
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const originalConfig = await invoke('get_proxy_config');
  const originalProvider = await invoke('get_current_provider', {app:'claude'});
  const livePath = path.join(process.env.USERPROFILE,'.claude','settings.json');
  const credentialsPath = path.join(process.env.USERPROFILE,'.tuzi-switch','proxy-auth','credentials.json');
  const id = 'SYNTHETIC-INSTALLED-PROXY';
  try {
    await invoke('add_provider', {app:'claude',addToLive:false,provider:{id,name:'Synthetic proxy check',settingsConfig:{env:{
      ANTHROPIC_AUTH_TOKEN:key,ANTHROPIC_BASE_URL:`http://127.0.0.1:${server.address().port}`}}}});
    await invoke('switch_provider', {app:'claude',id});
    const originalLive = JSON.parse(fs.readFileSync(livePath));
    const reserve = http.createServer();
    await new Promise(resolve=>reserve.listen(0,'127.0.0.1',resolve));
    const port = reserve.address().port;
    await new Promise(resolve=>reserve.close(resolve));
    await invoke('update_proxy_config', {config:{...originalConfig,listen_address:'127.0.0.1',listen_port:port}});
    // Node fetch adds Sec-Fetch-Mode, which intentionally identifies a browser
    // request to the proxy. Use ordinary CLI HTTP headers for the success case.
    const request = (token, extra={}) => new Promise((resolve,reject) => {
      const body=JSON.stringify({model:'claude-synthetic',max_tokens:16,messages:[{role:'user',content:'synthetic check'}]});
      const req=http.request(`http://127.0.0.1:${port}/v1/messages`,{method:'POST',
        headers:{'content-type':'application/json','content-length':Buffer.byteLength(body),
          ...(token?{authorization:`Bearer ${token}`} : {}),...extra}},response=>{
          let text='';response.on('data',chunk=>text+=chunk);
          response.on('end',()=>resolve({status:response.statusCode,answer:text.includes('SYNTHETIC_OK')}));
          response.on('error',()=>reject(Error('Synthetic proxy response failed')));
        });
      req.on('error',()=>reject(Error('Synthetic proxy request failed')));
      req.setTimeout(15000,()=>req.destroy());
      req.end(body);
    });
    let previous;
    for (let iteration=0;iteration<3;iteration++) {
      await invoke('set_proxy_takeover_for_app', {appType:'claude',enabled:true});
      const tokens = JSON.parse(fs.readFileSync(credentialsPath)).tokens;
      const token = tokens.claude;
      assert.ok(token.startsWith('tuzi-local-v1-'));
      assert.ok(JSON.stringify(JSON.parse(fs.readFileSync(livePath))).includes(token));
      if (previous) {assert.notEqual(token,previous);assert.equal((await request(previous)).status,401);}
      for (const invalid of [undefined,'PROXY_MANAGED',tokens.codex]) assert.equal((await request(invalid)).status,401);
      assert.equal((await request(token,{origin:'https://synthetic.invalid'})).status,403);
      assert.equal(calls.length,iteration);
      assert.deepEqual(await request(token),{status:200,answer:true});
      assert.ok(calls.every(call=>call.providerKey && call.noLocalCredential));
      previous=token;
      await invoke('set_proxy_takeover_for_app', {appType:'claude',enabled:false});
      assert.deepEqual(JSON.parse(fs.readFileSync(livePath)),originalLive);
    }
    return {scope:'Actual installed native IPC, private writes and synthetic TCP; elevated runner account',
      repeatedTakeover:3,unauthenticatedRejected:true,revokedTokenRejected:true,configurationRestored:true,
      upstreamCalls:calls.length};
  } finally {
    try {
      await invoke('stop_proxy_with_restore');
      await invoke('update_proxy_config',{config:originalConfig});
      if (originalProvider) {
        await invoke('switch_provider',{app:'claude',id:originalProvider});
        await invoke('delete_provider',{app:'claude',id});
      }
    } finally { await new Promise(resolve=>server.close(resolve)); }
  }
}
