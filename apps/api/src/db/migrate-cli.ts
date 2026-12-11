import { createPostgresDb } from './client.js';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
const database = createPostgresDb(url);
await database.migrate();
await database.close();
console.log('Migrations applied');
