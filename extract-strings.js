const fs = require('fs');
const b = fs.readFileSync(process.argv[2]);
const out = new Set();
for (const start of [0, 1]) {
  let cur = '';
  for (let i = start; i < b.length - 1; i += 2) {
    const c = b.readUInt16LE(i);
    if ((c >= 32 && c < 127) || c === 0xe9 || c === 0xe8 || c === 0xe0) cur += String.fromCharCode(c);
    else { if (cur.length >= 5) out.add(cur); cur = ''; }
  }
}
fs.writeFileSync('lis-strings.txt', [...out].join('\n'));
console.log('ok', out.size);
