import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.resolve(__dirname, '../dist');

let secretsFound = 0;
const forbiddenTerms = [
  'AdminOwner@2026',
  'photo123',
  'sales123',
  'edit123',
  'Password@123',
  'ghp_',
  'service_role',
  'DATABASE_URL',
  'JWT_SECRET',
  'postgresql://',
];

function scanDir(dir) {
  if (!fs.existsSync(dir)) return;
  const files = fs.readdirSync(dir);
  for (const file of files) {
    const full = path.join(dir, file);
    if (fs.statSync(full).isDirectory()) {
      scanDir(full);
    } else if (file.endsWith('.js') || file.endsWith('.html') || file.endsWith('.css')) {
      const content = fs.readFileSync(full, 'utf8');
      for (const term of forbiddenTerms) {
        if (content.includes(term)) {
          console.error(`[SECRET SCAN FAILURE] Forbidden term "${term}" found in ${full}`);
          secretsFound++;
        }
      }
    }
  }
}

scanDir(distDir);
if (secretsFound === 0) {
  console.log('✅ BUNDLE SCAN VERIFIED: 0 secrets found in dist/');
  process.exit(0);
} else {
  console.error(`❌ BUNDLE SCAN FAILED: ${secretsFound} secrets detected.`);
  process.exit(1);
}
