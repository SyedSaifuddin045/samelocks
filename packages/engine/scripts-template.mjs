// Turns templates/amplify-client.ts into a string the browser build can carry.
import { readFileSync, writeFileSync } from 'node:fs'
const at = (p) => new URL(p, import.meta.url)
const out = `// Generated from templates/amplify-client.ts by \`npm run template\`. Do not edit.\nexport const clientTemplate = ${JSON.stringify(readFileSync(at('templates/amplify-client.ts'), 'utf8'))}\n`
if (process.argv.includes('--check')) { if (readFileSync(at('src/template.ts'), 'utf8') !== out) { console.error('src/template.ts is out of date. Run: npm run template'); process.exit(1) } } else writeFileSync(at('src/template.ts'), out)
