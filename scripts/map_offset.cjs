const fs = require('fs');
const f = process.argv[2];
const cursor = Number(process.argv[3]);
const buf = fs.readFileSync(f);
const text = buf.toString('utf8');
// Convert byte offset (1-based) to char index safely (file is ASCII in the SQL region)
const off = cursor - 1;
const pre = text.slice(0, off);
const line = pre.split('\n').length;
const lastNl = pre.lastIndexOf('\n');
const col = off - lastNl;
console.log(`offset=${cursor} line=${line} column=${col}`);
console.log('--- statement context (from ~400 chars before) ---');
console.log(text.slice(Math.max(0, off - 400), off + 200));
console.log('--- caret line ---');
console.log(text.split('\n')[line - 1]);
console.log(' '.repeat(col - 1) + '^');
