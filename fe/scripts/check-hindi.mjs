/** Lists texts given to tr() that have no Hindi, or whose Hindi lost a {value}. Run: npm run i18n:check */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import hi from '../src/i18n/hi.ts';

const src = join(import.meta.dirname, '../src');
const texts = new Set();
for (const name of readdirSync(src, { recursive: true }).filter((f) => /\.tsx?$/.test(f))) {
  const file = ts.createSourceFile(name, readFileSync(join(src, name), 'utf8'), ts.ScriptTarget.Latest, true);
  (function visit(node) {
    if (ts.isCallExpression(node) && node.expression.getText() === 'tr' && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0])) {
      texts.add(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  })(file);
}

const values = (text) => (text.match(/(?<!\{)\{\w+\}(?!\})/g) ?? []).sort().join();
const missing = [...texts].filter((t) => !hi[t]);
const wrong = Object.keys(hi).filter((t) => values(t) !== values(hi[t]));
const unused = Object.keys(hi).filter((t) => !texts.has(t) && /[A-Z ]/.test(t)); // lower-case words are statuses from the server
for (const [title, list] of Object.entries({ 'No Hindi': missing, 'Different {values}': wrong, 'Not used': unused })) {
  if (list.length) console.log(`${title} (${list.length}):\n${list.map((t) => `  ${JSON.stringify(t)}`).join('\n')}`);
}
if (missing.length || wrong.length) process.exit(1);
console.log(`${texts.size} texts, all in Hindi`);
