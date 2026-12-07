import pg from "pg";
const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
await c.connect();
const r = await c.query(`SELECT id, created_at, (peaks->0 ? 'bar_chart') AS has_bar_chart, (peaks->0 ? 'winding') AS has_winding FROM analysis_results WHERE analysis_type='mca' ORDER BY created_at DESC LIMIT 5`);
console.log(JSON.stringify(r.rows, null, 2));
await c.end();