// Run with node -r ts-node/register test/ping.cjs
const assert = require('node:assert/strict');
const http = require('node:http');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const db = require('../lib/db');
const handler = require('../api/ping').default;

async function test() {
  const pending = [];
  globalThis[Symbol.for('@vercel/request-context')] = {
    get: () => ({waitUntil: promise => pending.push(promise)})
  };
  let primary = 0;
  db.getSQL = () => async () => ({rows: [{id: String(++primary), stamp: new Date().toISOString()}]});
  const send = globalThis.fetch;
  const writes = [];
  let unblock;
  const slow = new Promise(resolve => { unblock = resolve; });
  globalThis.fetch = async (_, options) => {
    writes.push(JSON.parse(options.body));
    await slow;
    return Response.json({result: '1-0'});
  };
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    req.body = body && JSON.parse(body);
    res.status = code => { res.statusCode = code; return res; };
    res.json = value => res.end(JSON.stringify(value));
    await handler(req, res);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port + '/api/ping';
  async function post(payload) {
    const response = await send(url, {
      method: 'POST', headers: {'Content-Type':'application/json'},
      body: JSON.stringify(payload), signal: AbortSignal.timeout(1000)
    });
    assert.equal(response.status, 200);
    assert.equal(await response.text(), '{"ok":true}');
  }
  try {
    const payload = {mod_id:'warpalicious.ProceduralRoads', mod_version:'2.0.0', instance_id:randomUUID()};
    assert.equal((await send(url)).status, 405);
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    await post(payload);
    assert.equal(primary, 1);
    assert.equal(writes.length, 0);
    process.env.UPSTASH_REDIS_REST_URL = 'https://store.invalid';
    process.env.UPSTASH_REDIS_REST_TOKEN = randomUUID();
    await post({});
    await post({...payload, mod_version:'x'.repeat(21)});
    await post(payload);
    await post({...payload, mod_id:'warpalicious.More_World_Locations_AIO'});
    assert.equal(writes.length, 2);
    assert.deepEqual(writes[0].slice(0,4), ['XADD','pings','*','event']);
    const event = JSON.parse(writes[0][4]);
    assert.equal(event[0], '2');
    assert.deepEqual(event.slice(2), Object.values(payload));
    unblock();
    globalThis.fetch = async () => { throw new Error(); };
    await post(payload);
    await Promise.all(pending);
    assert.equal(pending.length, 4);
    console.log('HTTP contract, validation, slow and failed buffer passed');
  } finally {
    server.close();
  }
}
test().catch(error => {console.error(error.name); process.exitCode = 1;});
