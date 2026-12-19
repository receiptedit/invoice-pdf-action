'use strict';

// ReceiptEdit Invoice PDF action. No dependencies: runs on the node24 runtime with built-in fetch.
// API reference: https://receiptedit.com/api/v1/openapi.json

const fs = require('node:fs');
const path = require('node:path');

const KEY_HELP = 'Get a free API key at https://receiptedit.com/account/developer and pass it with api-key: ${{ secrets.RECEIPTEDIT_API_KEY }}.';
const EXTENSIONS = { 'application/pdf': 'pdf', 'image/png': 'png', 'application/xml': 'xml', 'text/xml': 'xml' };

function input(name) {
  return (process.env[`INPUT_${name.replace(/ /g, '_').toUpperCase()}`] || '').trim();
}

function setOutput(name, value) {
  const text = value === undefined || value === null ? '' : String(value);
  const file = process.env.GITHUB_OUTPUT;
  if (file) {
    const delimiter = `receiptedit_${Math.random().toString(36).slice(2)}`;
    fs.appendFileSync(file, `${name}<<${delimiter}\n${text}\n${delimiter}\n`);
  } else {
    console.log(`${name}=${text}`);
  }
}

function fail(message) {
  console.log(`::error::${message.replace(/\r?\n/g, ' ')}`);
  process.exitCode = 1;
}

function workspacePath(p) {
  return path.resolve(process.env.GITHUB_WORKSPACE || process.cwd(), p);
}

function readPayload() {
  const inline = input('payload');
  const file = input('payload-file');
  if (inline && file) throw new Error('Set payload or payload-file, not both.');
  if (!inline && !file) throw new Error('Set payload (a JSON string) or payload-file (a path to a JSON file).');
  const text = inline || fs.readFileSync(workspacePath(file), 'utf8');
  let body;
  try {
    body = JSON.parse(text);
  } catch (err) {
    throw new Error(`The payload is not valid JSON: ${err.message}`);
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('The payload must be a JSON object.');
  return body;
}

async function call(url, options) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, options);
    if ((res.status === 429 || res.status === 503) && attempt < 3) {
      const wait = Math.min(Number(res.headers.get('retry-after')) || 5, 60);
      console.log(`The API answered ${res.status}. Trying again in ${wait} s.`);
      await new Promise(resolve => setTimeout(resolve, wait * 1000));
      continue;
    }
    return res;
  }
}

async function apiError(res) {
  let detail = '';
  try {
    const data = await res.json();
    const e = data.error || {};
    detail = [e.code, e.message, e.field ? `(field: ${e.field})` : ''].filter(Boolean).join(' ');
    if (Array.isArray(e.details) && e.details.length) {
      detail += ' ' + e.details.slice(0, 5).map(d => d.message || d.rule || JSON.stringify(d)).join('; ');
    }
  } catch {
    detail = res.statusText;
  }
  let message = `ReceiptEdit API error ${res.status}: ${detail}`;
  if (res.status === 401) message += ` ${KEY_HELP}`;
  return new Error(message);
}

async function main() {
  const type = (input('type') || 'invoice').toLowerCase();
  if (type !== 'invoice' && type !== 'receipt') throw new Error('type must be "invoice" or "receipt".');
  const endpoint = type === 'invoice' ? 'invoices' : 'receipts';
  const base = (input('api-url') || 'https://receiptedit.com').replace(/\/+$/, '');
  const dryRun = input('dry-run').toLowerCase() === 'true';
  const apiKey = input('api-key');
  if (apiKey) console.log(`::add-mask::${apiKey}`);
  const body = readPayload();
  const headers = { 'Content-Type': 'application/json', 'User-Agent': 'receiptedit-invoice-pdf-action/1.0' };

  if (dryRun) {
    const res = await call(`${base}/api/v1/${endpoint}/totals`, { method: 'POST', headers, body: JSON.stringify(body) });
    if (!res.ok) throw await apiError(res);
    const data = await res.json();
    const totals = data.totals || {};
    console.log(`Dry run: the ${type} payload is valid. Total ${totals.total} ${data.currency || ''}`.trim());
    setOutput('file', '');
    setOutput('document-id', '');
    setOutput('total', totals.total);
    setOutput('currency', data.currency);
    setOutput('remaining', '');
    setOutput('download-url', '');
    return;
  }

  if (!apiKey) throw new Error(`api-key is required to make a file. ${KEY_HELP} To only check the payload, set dry-run: true.`);
  headers.Authorization = `Bearer ${apiKey}`;
  const idempotencyKey = input('idempotency-key');
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;

  const res = await call(`${base}/api/v1/${endpoint}`, { method: 'POST', headers, body: JSON.stringify(body) });
  if (!res.ok) throw await apiError(res);

  const contentType = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  let documentId = res.headers.get('x-receiptedit-document-id') || '';
  let total = res.headers.get('x-receiptedit-total') || '';
  let remaining = res.headers.get('x-ratelimit-remaining-month') || '';
  let downloadUrl = '';
  let bytes;
  let ext = EXTENSIONS[contentType];

  if (contentType === 'application/json') {
    // output: "link" answers with JSON; fetch the file from the 24 hour link.
    const data = await res.json();
    documentId = data.document_id || documentId;
    total = data.totals && data.totals.total !== undefined ? data.totals.total : total;
    remaining = data.remaining !== undefined ? data.remaining : remaining;
    downloadUrl = data.download_url || '';
    if (!downloadUrl) throw new Error('The API answered without a download link.');
    const file = await fetch(downloadUrl);
    if (!file.ok) throw new Error(`Could not download the file (${file.status}).`);
    bytes = Buffer.from(await file.arrayBuffer());
    ext = data.format || (data.file_name || '').split('.').pop() || 'pdf';
  } else {
    bytes = Buffer.from(await res.arrayBuffer());
  }

  const outputPath = workspacePath(input('output-path') || `receiptedit-${type}.${ext || body.format || 'pdf'}`);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, bytes);

  console.log(`Saved ${type} ${documentId} to ${outputPath} (${bytes.length} bytes). Total ${total}. Documents left this month: ${remaining}.`);
  setOutput('file', outputPath);
  setOutput('document-id', documentId);
  setOutput('total', total);
  setOutput('currency', body.currency || 'USD');
  setOutput('remaining', remaining);
  setOutput('download-url', downloadUrl);
}

main().catch(err => fail(err && err.message ? err.message : String(err)));
