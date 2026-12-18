'use strict';
// Claude Code Stop hook (asyncRewake) for Dynamic Island.
// After Claude finishes, waits in the background for a reply typed into the island.
// Exit 2 = wake Claude with that reply; exit 0 = nothing to send (island closed, timed out, or you replied in the terminal).
const http = require('node:http');
let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => { input += c; });
process.stdin.on('end', () => {
  let sid = '';
  try { sid = String(JSON.parse(input).session_id || ''); } catch {}
  if (!sid) process.exit(0);
  const body = JSON.stringify({ session_id: sid });
  const req = http.request({ host: '127.0.0.1', port: 47830, path: '/island-wait', method: 'POST',
    headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), 'x-island-token': process.argv[2] || '' } }, (res) => {
    let out = '';
    res.setEncoding('utf8');
    res.on('data', (c) => { out += c; });
    res.on('end', () => {
      let text = '';
      try { text = String(JSON.parse(out).reply || '').trim(); } catch {}
      if (!text) process.exit(0);
      process.stderr.write('The user replied from the Dynamic Island: ' + text + '\n');
      process.exit(2);
    });
  });
  req.on('error', () => process.exit(0));
  req.end(body);
});
