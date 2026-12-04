// Writes a detailed AI learning path (Beginner → Intermediate → Expert, with stage
// deliverables and videos) for every Spring field that doesn't have one yet.
//   npm run spring:build              fields not yet detailed
//   npm run spring:build -- --force   every field again
//   npm run spring:build -- cinematography acting   just these
// Uses the AI keys in .env (Gemini, Groq…). Learners' lesson progress on a rebuilt field resets.
try {
  process.loadEnvFile(require('path').join(__dirname, '..', '.env'));
} catch {
  /* no .env: environment variables only */
}
const db = require('../server/db');
const ai = require('../server/ai');
const { buildPath } = require('../server/routes/spring');

(async () => {
  if (!ai.providers().length) {
    console.log('No AI provider is set up. Add GEMINI_API_KEY (or another key) to .env first.');
    process.exit(1);
  }
  const force = process.argv.includes('--force');
  const only = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const fields = db
    .prepare('SELECT * FROM spring_fields ORDER BY id')
    .all()
    .filter((f) => (only.length ? only.includes(f.slug) : force || !f.detailed));
  if (!fields.length) return console.log('Every field already has a detailed path. Use --force to write them again.');
  console.log(`Writing ${fields.length} path${fields.length === 1 ? '' : 's'} with ${ai.status().label}…`);
  for (const f of fields) {
    process.stdout.write(`  ${f.name}… `);
    const r = await buildPath(f.id, { upgrade: true, onWait: (s) => process.stdout.write(`(waiting ${s}s for the free tier) `) });
    const n = db.prepare('SELECT COUNT(*) c FROM spring_lessons WHERE field_id = ? AND user_id IS NULL').get(f.id).c;
    console.log(r === 'ai' ? `done, ${n} lessons` : r);
  }
  process.exit(0);
})();
