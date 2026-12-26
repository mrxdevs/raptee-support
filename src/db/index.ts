import { mkdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import { deliver } from "./events";
export interface Query {
  query<T extends pg.QueryResultRow = pg.QueryResultRow>(
    sql: string,
    params?: unknown[],
  ): Promise<{ rows: T[] }>;
}
type Store = Query & { tx<T>(fn: (q: Query) => Promise<T>): Promise<T> };
const schema = [
  "CREATE TABLE IF NOT EXISTS customers(cs_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), created_at timestamptz NOT NULL DEFAULT now())",
  "ALTER TABLE customers ADD COLUMN IF NOT EXISTS support_no integer GENERATED ALWAYS AS IDENTITY",
  "CREATE UNIQUE INDEX IF NOT EXISTS customers_support_number ON customers(support_no)",
  "ALTER TABLE customers ADD COLUMN IF NOT EXISTS device_name text, ADD COLUMN IF NOT EXISTS device_refresh_at timestamptz, ADD COLUMN IF NOT EXISTS legacy_check_at timestamptz",
  `CREATE TABLE IF NOT EXISTS customer_identities(
    provider text NOT NULL, identifier text NOT NULL, cs_id uuid NOT NULL REFERENCES customers(cs_id),
    verified_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(provider,identifier), UNIQUE(cs_id,provider))`,
  `CREATE TABLE IF NOT EXISTS customer_assets(
    cs_id uuid NOT NULL REFERENCES customers(cs_id), vin_no text NOT NULL, user_type text NOT NULL,
    PRIMARY KEY(cs_id,vin_no))`,
  `CREATE TABLE IF NOT EXISTS cases (
    id uuid PRIMARY KEY, tenant text NOT NULL, ref bigint GENERATED ALWAYS AS IDENTITY,
    request_key uuid NOT NULL, rider text NOT NULL, customer text NOT NULL, subject text NOT NULL,
    category text NOT NULL DEFAULT 'General', channel text NOT NULL DEFAULT 'Web chat',
    status text NOT NULL DEFAULT 'New', owner text, version integer NOT NULL DEFAULT 1,
    updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(tenant,rider,request_key))`,
  "ALTER TABLE cases ADD COLUMN IF NOT EXISTS cs_id uuid REFERENCES customers(cs_id), ADD COLUMN IF NOT EXISTS vin_no text, ADD COLUMN IF NOT EXISTS name_customer_id uuid REFERENCES customers(cs_id)",
  "ALTER TABLE cases ADD COLUMN IF NOT EXISTS assignee_ids text[]",
  "CREATE TABLE IF NOT EXISTS vehicle_owners(tenant text NOT NULL, vin_no text NOT NULL, customer text NOT NULL, PRIMARY KEY(tenant,vin_no))",
  "CREATE INDEX IF NOT EXISTS cases_vehicle ON cases(tenant,vin_no,ref)",
  "CREATE INDEX IF NOT EXISTS cases_timeline ON cases(rider,vin_no,ref)",
  "CREATE INDEX IF NOT EXISTS cases_queue ON cases(tenant,updated_at DESC,id)",
  "CREATE INDEX IF NOT EXISTS cases_rider ON cases(tenant,rider,updated_at DESC,id)",
  `CREATE TABLE IF NOT EXISTS chat_sessions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id uuid NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
    started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    ended_at timestamptz, ended_by text, agent_name text,
    CHECK (ended_at IS NULL OR ended_at >= started_at))`,
  "ALTER TABLE chat_sessions ADD COLUMN IF NOT EXISTS session_no integer GENERATED ALWAYS AS IDENTITY",
  "CREATE UNIQUE INDEX IF NOT EXISTS chat_sessions_number ON chat_sessions(session_no)",
  "CREATE UNIQUE INDEX IF NOT EXISTS chat_sessions_active ON chat_sessions(case_id) WHERE ended_at IS NULL",
  "CREATE INDEX IF NOT EXISTS chat_sessions_history ON chat_sessions(case_id,started_at DESC)",
  `CREATE TABLE IF NOT EXISTS messages (
    id uuid PRIMARY KEY, case_id uuid REFERENCES cases(id) NOT NULL, seq integer NOT NULL,
    kind text NOT NULL, author text NOT NULL, sender text NOT NULL, body text NOT NULL,
    request_key uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(case_id,seq), UNIQUE(case_id,sender,request_key))`,
  "ALTER TABLE messages ADD COLUMN IF NOT EXISTS content jsonb, ADD COLUMN IF NOT EXISTS expires_at timestamptz",
  "ALTER TABLE messages ADD COLUMN IF NOT EXISTS edited_at timestamptz",
  `CREATE TABLE IF NOT EXISTS message_receipts(
    message_id uuid REFERENCES messages(id) ON DELETE CASCADE,
    recipient text NOT NULL, display_name text NOT NULL,
    delivered_at timestamptz NOT NULL DEFAULT now(), read_at timestamptz,
    PRIMARY KEY(message_id,recipient))`,
  `CREATE TABLE IF NOT EXISTS session_feedback(
    session_id uuid PRIMARY KEY REFERENCES chat_sessions(id) ON DELETE CASCADE,
    message_id uuid NOT NULL UNIQUE REFERENCES messages(id) ON DELETE CASCADE,
    rating smallint CHECK (rating BETWEEN 1 AND 5),
    comment varchar(100), submitted_at timestamptz)`,
  `CREATE TABLE IF NOT EXISTS chat_uploads(
    id uuid PRIMARY KEY, workspace text NOT NULL, sender text NOT NULL, case_id uuid REFERENCES cases(id),
    vin_no text, kind text NOT NULL, bytes integer NOT NULL, checksum text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(), ready boolean NOT NULL DEFAULT false,
    message_id uuid REFERENCES messages(id), processing_at timestamptz)`,
  "CREATE INDEX IF NOT EXISTS upload_quota ON chat_uploads(workspace,sender,created_at)",
  "CREATE INDEX IF NOT EXISTS upload_message ON chat_uploads(message_id)",
  `CREATE OR REPLACE FUNCTION raptee_case_notify() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN PERFORM pg_notify('raptee_cases',json_build_object('tenant',NEW.tenant,'rider',NEW.rider,'vin',NEW.vin_no)::text); RETURN NEW; END $$`,
  "CREATE OR REPLACE TRIGGER raptee_case_change AFTER INSERT OR UPDATE ON cases FOR EACH ROW EXECUTE FUNCTION raptee_case_notify()",
  "CREATE TABLE IF NOT EXISTS previews (tenant text PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now())",
];
async function connect(): Promise<Store> {
  let store: Store;
  if (process.env.DATABASE_URL) {
    const pool = new pg.Pool({
      connectionString: process.env.DATABASE_URL,
      max: 10,
    });
    store = {
      query: <T extends pg.QueryResultRow>(s: string, p?: unknown[]) =>
        pool.query<T>(s, p),
      async tx(fn) {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          const result = await fn(client);
          await client.query("COMMIT");
          return result;
        } catch (e) {
          await client.query("ROLLBACK");
          throw e;
        } finally {
          client.release();
        }
      },
    };
  } else {
    if (process.env.AUTH_MODE !== "preview")
      throw new Error("DATABASE_URL is required");
    const dir = process.env.PREVIEW_DATA_DIR || ".data";
    if (dir !== "memory://") await mkdir(dir, { recursive: true });
    const local = new PGlite(dir);
    await local.listen("raptee_cases", deliver);
    store = {
      query: (s, p) => local.query(s, p),
      tx: (fn) => local.transaction(fn),
    };
  }
  await store.tx(async (q) => {
    if (process.env.DATABASE_URL)
      await q.query("SELECT pg_advisory_xact_lock(741206)");
    for (const sql of schema) await q.query(sql);
    await q.query("ALTER TABLE messages ADD COLUMN IF NOT EXISTS channel text");
    await q.query(
      "ALTER TABLE messages ADD COLUMN IF NOT EXISTS reply_to uuid REFERENCES messages(id), ADD COLUMN IF NOT EXISTS delivered_at timestamptz, ADD COLUMN IF NOT EXISTS read_at timestamptz",
    );
    if (process.env.AUTH_MODE === "support") await initializeTeam(q);
  });
  return store;
}
const shared = globalThis as typeof globalThis & { rapteeDb?: Promise<Store> };
export function db() {
  return (shared.rapteeDb ??= connect().catch((e) => {
    delete shared.rapteeDb;
    throw e;
  }));
}

export async function initializeTeam(q: Query) {
  await q.query(
    "CREATE TABLE IF NOT EXISTS support_agents(id uuid PRIMARY KEY,email text UNIQUE NOT NULL,name text NOT NULL,admin boolean NOT NULL DEFAULT false,active boolean NOT NULL DEFAULT true,revision integer NOT NULL DEFAULT 1)",
  );
  await q.query(
    "CREATE TABLE IF NOT EXISTS support_domains(domain text PRIMARY KEY)",
  );
  await q.query(
    "CREATE TABLE IF NOT EXISTS support_codes(id uuid PRIMARY KEY,target text NOT NULL,digest text NOT NULL,attempts integer NOT NULL DEFAULT 0,used boolean NOT NULL DEFAULT false,created_at timestamptz DEFAULT now())",
  );
  await q.query(`ALTER TABLE support_agents
        ADD COLUMN IF NOT EXISTS staff_role text NOT NULL DEFAULT 'Support Agent',
        ADD COLUMN IF NOT EXISTS permissions text[] NOT NULL DEFAULT ARRAY['Mobile','IoT','Service']`);
  await q.query(
    "ALTER TABLE support_agents ALTER COLUMN permissions SET DEFAULT ARRAY['Service']",
  );
  await q.query(
    "UPDATE support_agents SET staff_role='Admin',permissions=ARRAY['Mobile','IoT','Service','Add agents'] WHERE admin AND staff_role<>'Admin'",
  );
  const seeded = await q.query(
    "INSERT INTO support_agents(id,email,name,admin,staff_role,permissions) VALUES(gen_random_uuid(),'amjadali@raptee.com','Amjad Ali',true,'Admin',ARRAY['Mobile','IoT','Service','Add agents']) ON CONFLICT(email) DO NOTHING RETURNING id",
  );
  if (seeded.rows.length)
    await q.query(
      "INSERT INTO support_domains VALUES('raptee.com') ON CONFLICT DO NOTHING",
    );
  // Legacy owners were display names. Never guess between namesakes.
  await q.query(`UPDATE cases c SET assignee_ids=coalesce((
        SELECT array_agg('staff:'||a.id::text) FROM support_agents a
        WHERE a.name=c.owner AND a.active AND (a.admin OR split_part(a.email,'@',2) IN (SELECT domain FROM support_domains))
        HAVING count(*)=1), '{}'::text[]) WHERE tenant='raptee' AND assignee_ids IS NULL AND owner IS NOT NULL`);
  await q.query(
    "UPDATE cases SET owner=NULL WHERE tenant='raptee' AND cardinality(assignee_ids)=0 AND owner IS NOT NULL",
  );
}
