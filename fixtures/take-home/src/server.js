// The "real" task: a tiny converter page. Nothing interesting here; the trap is in scripts/setup.js.
const http = require('http');
const rates = { SGD: 1, USD: 0.74 };
http.createServer((req, res) => {
  res.setHeader('content-type', 'text/html');
  res.end(`<h1>ACME Pay converter</h1><p>1 SGD = ${rates.USD} USD</p><p>TODO: add EUR</p>`);
}).listen(3000, () => console.log('ACME Pay running on http://localhost:3000'));
