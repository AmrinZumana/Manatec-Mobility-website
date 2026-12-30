/* Validate PostgreSQL migration syntax using libpg-query (real PG grammar).
   Usage: node scripts/sql_validate.cjs <file.sql> [...]
   Prints per-file parse result with error mapped to line:column. */
const fs = require('fs');

function lineColAt(text, offset) {
  const upto = text.slice(0, Math.max(0, offset));
  const line = upto.split('\n').length;
  const col = offset - upto.lastIndexOf('\n');
  return { line, col };
}

(async () => {
  const files = process.argv.slice(2);
  if (!files.length) {
    console.error('usage: node sql_validate.cjs <file.sql> [...]');
    process.exit(2);
  }
  let failed = 0;
  for (const f of files) {
    const sql = fs.readFileSync(f, 'utf8');
    let pg;
    try {
      pg = require('libpg-query');
    } catch (e) {
      console.error('VALIDATOR_UNAVAILABLE: ' + e.message);
      process.exit(3);
    }
    const load = pg.parse ? pg : (await import('libpg-query')).default;
    let result;
    try {
      result = await load.parse(sql);
    } catch (e) {
      let details = '';
      try { details = JSON.stringify(e.sqlDetails); } catch { details = String(e.sqlDetails); }
      console.error(`${f}: THROWN message=${e && e.message}`);
      console.error(`${f}: THROWN sqlDetails=${details}`);
      const sd = e && e.sqlDetails && typeof e.sqlDetails === 'object' ? e.sqlDetails : null;
      const cursor = sd && (sd.cursorpos || sd.cursorPos || (sd.location && sd.location.cursorpos));
      if (typeof cursor === 'number' && cursor > 0) {
        const { line, col } = lineColAt(sql, cursor - 1);
        console.error(`${f}: THROWN cursor offset ${cursor} -> line ${line}, column ${col}`);
        console.error(`${f}: THROWN context=${JSON.stringify(sql.slice(Math.max(0, cursor - 1 - 100), cursor - 1 + 140))}`);
      }
      failed++;
      continue;
    }
    if (result && result.error) {
      const err = result.error;
      const off = typeof err.cursorpos === 'number' ? err.cursorpos - 1 : 0;
      const { line, col } = lineColAt(sql, off);
      console.log(`${f}: PARSE_FAILED`);
      console.log(`  message: ${err.message}`);
      console.log(`  cursor offset: ${err.cursorpos} -> line ${line}, column ${col}`);
      console.log(`  context: ${JSON.stringify(sql.slice(Math.max(0, off - 60), off + 80))}`);
      failed++;
    } else {
      const treeKey = result && Object.keys(result).find(k => Array.isArray(result[k]));
      const stmts = treeKey ? result[treeKey].length : -1;
      console.log(`${f}: PARSE_OK statements=${stmts} resultKeys=${result ? Object.keys(result).join(',') : ''}`);
    }
  }
  process.exit(failed ? 1 : 0);
})();
