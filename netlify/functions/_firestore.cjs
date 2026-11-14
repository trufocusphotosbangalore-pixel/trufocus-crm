const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');

const FIREBASE_PROJECT_ID =
  process.env.VITE_FIREBASE_PROJECT_ID ||
  process.env.FIREBASE_PROJECT_ID ||
  'trufocus-crm';

const LOCAL_FALLBACK_FILE = path.join(os.tmpdir(), 'trufocus_crm_cloud_store_v1.json');

function readLocalFallbackStore() {
  try {
    if (fs.existsSync(LOCAL_FALLBACK_FILE)) {
      return JSON.parse(fs.readFileSync(LOCAL_FALLBACK_FILE, 'utf8'));
    }
  } catch {}
  return {};
}

function writeLocalFallbackStore(storeObj) {
  try {
    fs.writeFileSync(LOCAL_FALLBACK_FILE, JSON.stringify(storeObj, null, 2), 'utf8');
  } catch {}
}

let blobsModule = null;
function getNetlifyBlobsStore() {
  try {
    if (!blobsModule) {
      blobsModule = require('@netlify/blobs');
    }
    if (blobsModule && typeof blobsModule.getStore === 'function') {
      return blobsModule.getStore({
        name: 'trufocus-crm-db',
        consistency: 'strong',
      });
    }
  } catch {}
  return null;
}

async function readFromBlobsOrLocal(collectionName, docId) {
  const key = `${collectionName}/${docId}`;
  const store = getNetlifyBlobsStore();
  if (store) {
    try {
      const val = await store.get(key, { type: 'json', consistency: 'strong' });
      if (val !== null && val !== undefined) {
        return val.data !== undefined ? val.data : val;
      }
    } catch {}
  }
  const localStore = readLocalFallbackStore();
  const entry = localStore[collectionName]?.[docId];
  if (entry !== undefined) {
    return entry.data !== undefined ? entry.data : entry;
  }
  return null;
}

async function writeToBlobsOrLocal(collectionName, docId, recordData) {
  const key = `${collectionName}/${docId}`;
  const envelope = {
    id: docId,
    data: recordData,
    updated_at: new Date().toISOString(),
  };
  let wroteBlobs = false;
  const store = getNetlifyBlobsStore();
  if (store) {
    try {
      await store.setJSON(key, envelope);
      wroteBlobs = true;
    } catch {}
  }
  const localStore = readLocalFallbackStore();
  if (!localStore[collectionName]) localStore[collectionName] = {};
  localStore[collectionName][docId] = envelope;
  writeLocalFallbackStore(localStore);
  return wroteBlobs || true;
}

async function listFromBlobsOrLocal(collectionName) {
  const resultsMap = new Map();
  const store = getNetlifyBlobsStore();
  if (store) {
    try {
      const { blobs } = await store.list({ prefix: `${collectionName}/` });
      if (Array.isArray(blobs)) {
        await Promise.all(
          blobs.map(async (b) => {
            try {
              const docId = b.key.slice(`${collectionName}/`.length);
              const val = await store.get(b.key, { type: 'json', consistency: 'strong' });
              if (val) {
                const unwrapped =
                  val.data !== undefined && val.data !== null && typeof val.data === 'object' && !Array.isArray(val.data)
                    ? { id: docId || val.id, ...val.data }
                    : { id: docId || val.id, ...val };
                resultsMap.set(docId, unwrapped);
              }
            } catch {}
          })
        );
      }
    } catch {}
  }
  const localStore = readLocalFallbackStore();
  const colMap = localStore[collectionName] || {};
  for (const [docId, val] of Object.entries(colMap)) {
    if (!resultsMap.has(docId) && val) {
      const unwrapped =
        val.data !== undefined && val.data !== null && typeof val.data === 'object' && !Array.isArray(val.data)
          ? { id: docId || val.id, ...val.data }
          : { id: docId || val.id, ...val };
      resultsMap.set(docId, unwrapped);
    }
  }
  return Array.from(resultsMap.values());
}

async function deleteFromBlobsOrLocal(collectionName, docId) {
  const key = `${collectionName}/${docId}`;
  const store = getNetlifyBlobsStore();
  if (store) {
    try {
      await store.delete(key);
    } catch {}
  }
  const localStore = readLocalFallbackStore();
  if (localStore[collectionName]) {
    delete localStore[collectionName][docId];
    writeLocalFallbackStore(localStore);
  }
  return true;
}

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
  // 1. Check primary Netlify Blobs / Local store first
  const blobVal = await readFromBlobsOrLocal(collectionName, docId);
  if (blobVal !== null && blobVal !== undefined) {
    return blobVal;
  }
  // 2. Fallback to Firestore REST API
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/${encodeURIComponent(
      collectionName
    )}/${encodeURIComponent(docId)}`;
    const res = await httpsJsonRequest(url, 'GET');
    if (res.statusCode === 200 && res.json?.fields) {
      const parsed = fromFirestoreDocument(res.json);
      const data = parsed?.data !== undefined ? parsed.data : parsed;
      if (data) {
        await writeToBlobsOrLocal(collectionName, docId, data);
      }
      return data;
    }
  } catch {}
  return null;
}

async function writeCloudDoc(collectionName, docId, recordData) {
  // 1. Always persist to Netlify Blobs + Local store (immune to Firestore 429 quota limits)
  await writeToBlobsOrLocal(collectionName, docId, recordData);

  // 2. Best-effort sync to Firestore REST API
  try {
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
    await httpsJsonRequest(url, 'PATCH', fsDoc);
  } catch {}
  return true;
}

async function listCloudDocs(collectionName, pageSize = 300) {
  const mergedMap = new Map();

  // 1. Load from Netlify Blobs / Local store
  const blobItems = await listFromBlobsOrLocal(collectionName);
  for (const item of blobItems) {
    if (item && item.id) {
      mergedMap.set(item.id, item);
    }
  }

  // 2. Also merge from Firestore REST if within quota
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/${encodeURIComponent(
      collectionName
    )}?pageSize=${pageSize}`;
    const res = await httpsJsonRequest(url, 'GET');
    if (res.statusCode === 200 && Array.isArray(res.json?.documents)) {
      for (const docJson of res.json.documents) {
        const docId = docJson.name ? docJson.name.split('/').pop() : undefined;
        const parsed = fromFirestoreDocument(docJson);
        if (!parsed) continue;
        const unwrapped =
          parsed.data !== undefined && parsed.data !== null && typeof parsed.data === 'object' && !Array.isArray(parsed.data)
            ? { id: docId || parsed.id, ...parsed.data }
            : { id: docId || parsed.id, ...parsed };
        const key = unwrapped.id || docId;
        if (key && !mergedMap.has(key)) {
          mergedMap.set(key, unwrapped);
        }
      }
    }
  } catch {}

  return Array.from(mergedMap.values());
}

async function deleteCloudDoc(collectionName, docId) {
  await deleteFromBlobsOrLocal(collectionName, docId);
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/${encodeURIComponent(
      collectionName
    )}/${encodeURIComponent(docId)}`;
    await httpsJsonRequest(url, 'DELETE');
  } catch {}
  return true;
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
