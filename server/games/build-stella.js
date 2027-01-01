// node server/games/build-stella.js: makes stellaEngine.js from the game's own files. miniGames.test.js checks that it is up to date.
const fs = require('node:fs');
const path = require('node:path');

const folder = path.join(__dirname, '../../client/public/play/stellas-magic-rose');
function build() {
  const names = [];
  const body = ['rules.js', 'run.js'].map((file) => fs.readFileSync(path.join(folder, file), 'utf8')
    .replace(/^import .*\n/gm, '')
    .replace(/^export (const|function) (.*)$/gm, (line, kind, rest) => {
      if (kind === 'function') names.push(rest.split('(')[0]);
      else names.push(...[...rest.matchAll(/(?:^|, )([A-Za-z_]+)=/g)].map(([, name]) => name));
      return `${kind} ${rest}`;
    })).join('');
  return `// Made by build-stella.js from client/public/play/stellas-magic-rose/rules.js and run.js. Do not change it here.\n'use strict';\n${body}module.exports = { ${names.join(', ')} };\n`;
}
if (require.main === module) fs.writeFileSync(path.join(__dirname, 'stellaEngine.js'), build());
module.exports = { build };
