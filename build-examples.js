// Embed fixtures in a classic script so the walkthrough also works from file://.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const examples = {};
for (const type of ['registry','graph']) {
  examples[type] = ['before','after'].map(side => JSON.parse(
    fs.readFileSync(path.join(__dirname, 'examples', type + '-' + side + '.json'), 'utf8')
  ));
}
const data = 'globalThis.TempoExamples = ' + JSON.stringify(examples) + ';\n';
const dest = path.join(__dirname,'examples.js');
if (process.argv.includes('--check')) {
  if (fs.readFileSync(dest,'utf8').trim() !== data.trim()) throw Error('Run node build-examples.js');
} else {
  fs.writeFileSync(dest,data);
}
