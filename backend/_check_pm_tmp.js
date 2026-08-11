const db = require('./config/db');
(async () => {
  const tables = ['packaging_materials', 'packaging_material_logs', 'packaging_material_imports'];
  for (const t of tables) {
    const exists = await db.query(`SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = $1)`, [t]);
    console.log(t, 'exists:', exists.rows[0].exists);
    if (exists.rows[0].exists) {
      const cols = await db.query(`SELECT column_name, data_type FROM information_schema.columns WHERE table_name = $1 ORDER BY ordinal_position`, [t]);
      cols.rows.forEach(r => console.log('  ', r.column_name, r.data_type));
    }
  }
  process.exit(0);
})();
