import { resolve } from 'node:path';
try { process.loadEnvFile('.env'); } catch(error) { if(error.code!=='ENOENT')throw error; }
process.env.KINOKIT_DATA_DIR ||= resolve('.kinokit-server-data');
process.env.HOST ||= '127.0.0.1';
await import('./index.mjs');
