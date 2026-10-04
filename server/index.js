/**
 * TRUFOCUS STUDIO ERP — FASTIFY BACKEND API SERVER (PHASE 2B)
 * Module: server/index.js
 * 
 * Target Architecture:
 * React -> Fastify API -> Authentication Middleware -> Tenant Context -> PostgreSQL -> RLS
 */

import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { buildApp } from './app.js';
import db from './db/client.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load .env file
const envPath = path.resolve(__dirname, '../.env');
if (fs.existsSync(envPath)) {
  const envConfig = fs.readFileSync(envPath, 'utf-8');
  envConfig.split('\n').forEach((line) => {
    const [key, ...valueParts] = line.split('=');
    if (key && valueParts.length > 0) {
      process.env[key.trim()] = valueParts.join('=').trim();
    }
  });
}

const PORT = parseInt(process.env.PORT || '3001', 10);
const HOST = process.env.HOST || '0.0.0.0';

export async function startServer() {
  await db.initialize();
  const app = buildApp();

  try {
    const address = await app.listen({ port: PORT, host: HOST });
    console.log(`[Fastify] Trufocus Studio ERP backend listening on ${address}`);
    return app;
  } catch (err) {
    console.error('[Fastify] Error starting backend server:', err);
    process.exit(1);
  }
}

// Auto-start if executed directly
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  startServer();
}

export default startServer;
