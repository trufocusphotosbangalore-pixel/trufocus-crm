const https = require('https');

const FIREBASE_PROJECT_ID =
  process.env.VITE_FIREBASE_PROJECT_ID ||
  process.env.FIREBASE_PROJECT_ID ||
  'trufocus-crm';

function httpsJsonRequest(urlStr, method = 'GET', bodyObj = null, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlStr);
    const payloadStr = bodyObj ? JSON.stringify(bodyObj) : null;
    const headers = {
      Accept: 'application/json',
      ...extraHeaders,
    };
    if (payloadStr) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(payloadStr);
    }

    const req = https.request(
      {
        hostname: parsed.hostname,
        port: parsed.port || 443,
        path: parsed.pathname + parsed.search,
        method,
        headers,
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          let json = null;
          try {
            json = JSON.parse(raw);
          } catch {}
          resolve({ statusCode: res.statusCode, body: raw, json });
        });
      }
    );

    req.on('error', (err) => reject(err));
    if (payloadStr) req.write(payloadStr);
    req.end();
  });
}

function toFirestoreValue(val) {
  if (val === null || val === undefined) {
    return { nullValue: null };
  }
  if (typeof val === 'boolean') {
    return { booleanValue: val };
  }
  if (typeof val === 'number') {
    if (Number.isInteger(val)) {
      return { integerValue: String(val) };
    }
    return { doubleValue: val };
  }
  if (typeof val === 'string') {
    return { stringValue: val };
  }
  if (Array.isArray(val)) {
    return {
      arrayValue: {
        values: val.map((item) => toFirestoreValue(item)),
      },
    };
  }
  if (typeof val === 'object') {
    const fields = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) {
        fields[k] = toFirestoreValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function fromFirestoreValue(fsVal) {
  if (!fsVal || typeof fsVal !== 'object') return null;
  if ('nullValue' in fsVal) return null;
  if ('booleanValue' in fsVal) return Boolean(fsVal.booleanValue);
  if ('integerValue' in fsVal) return Number(fsVal.integerValue);
  if ('doubleValue' in fsVal) return Number(fsVal.doubleValue);
  if ('timestampValue' in fsVal) return String(fsVal.timestampValue);
  if ('stringValue' in fsVal) return String(fsVal.stringValue);
  if ('arrayValue' in fsVal) {
    const values = fsVal.arrayValue?.values;
    return Array.isArray(values) ? values.map(fromFirestoreValue) : [];
  }
  if ('mapValue' in fsVal) {
    const fields = fsVal.mapValue?.fields || {};
    const out = {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = fromFirestoreValue(v);
    }
    return out;
  }
  return null;
}

function fromFirestoreDocument(docJson) {
  if (!docJson || !docJson.fields) return null;
  const out = {};
  for (const [k, v] of Object.entries(docJson.fields)) {
    out[k] = fromFirestoreValue(v);
  }
  return out;
}

async function readCloudDoc(collectionName, docId = 'main') {
  const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/${encodeURIComponent(
    collectionName
  )}/${encodeURIComponent(docId)}`;
  const res = await httpsJsonRequest(url, 'GET');
  if (res.statusCode !== 200 || !res.json?.fields) return null;
  const parsed = fromFirestoreDocument(res.json);
  return parsed?.data !== undefined ? parsed.data : parsed;
}

async function writeCloudDoc(collectionName, docId, recordData) {
  const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/${encodeURIComponent(
    collectionName
  )}/${encodeURIComponent(docId)}`;
  const envelope = {
    id: docId,
    data: recordData,
    updated_at: new Date().toISOString(),
  };
  const fsDoc = {
    fields: {
      id: toFirestoreValue(envelope.id),
      data: toFirestoreValue(envelope.data),
      updated_at: toFirestoreValue(envelope.updated_at),
    },
  };
  const res = await httpsJsonRequest(url, 'PATCH', fsDoc);
  return res.statusCode === 200;
}

async function listCloudDocs(collectionName, pageSize = 300) {
  const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/${encodeURIComponent(
    collectionName
  )}?pageSize=${pageSize}`;
  const res = await httpsJsonRequest(url, 'GET');
  if (res.statusCode !== 200 || !Array.isArray(res.json?.documents)) return [];
  const results = [];
  for (const docJson of res.json.documents) {
    const docId = docJson.name ? docJson.name.split('/').pop() : undefined;
    const parsed = fromFirestoreDocument(docJson);
    if (!parsed) continue;
    const unwrapped =
      parsed.data !== undefined && parsed.data !== null && typeof parsed.data === 'object' && !Array.isArray(parsed.data)
        ? { id: docId || parsed.id, ...parsed.data }
        : { id: docId || parsed.id, ...parsed };
    results.push(unwrapped);
  }
  return results;
}

async function deleteCloudDoc(collectionName, docId) {
  const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/${encodeURIComponent(
    collectionName
  )}/${encodeURIComponent(docId)}`;
  const res = await httpsJsonRequest(url, 'DELETE');
  return res.statusCode === 200 || res.statusCode === 404;
}

module.exports = {
  FIREBASE_PROJECT_ID,
  httpsJsonRequest,
  toFirestoreValue,
  fromFirestoreValue,
  fromFirestoreDocument,
  readCloudDoc,
  writeCloudDoc,
  listCloudDocs,
  deleteCloudDoc,
};


