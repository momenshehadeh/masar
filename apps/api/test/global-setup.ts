import { Client } from 'pg';
import { migrate } from '../src/db/migrate';

export default async function setup() {
  const url = process.env.TEST_OWNER_DATABASE_URL ?? 'postgres://masar_owner:masar_owner@localhost:5432/masar_test';
  const c = new Client({ connectionString: url });
  await c.connect();
  await c.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await c.end();
  await migrate(url, 'masar_app', false);
}
