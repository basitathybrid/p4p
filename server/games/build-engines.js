// node server/games/build-engines.js: makes the engines of the games the server plays again, from the games' own files.
// miniGames.test.js checks that they are up to date.
const fs = require('node:fs');
const path = require('node:path');

const ENGINES = { stellaEngine: 'stellas-magic-rose', candyEngine: 'candy-cartel', ringEngine: 'ring-queenz' };
const enginePath = (engine) => path.join(__dirname, `${engine}.js`);

function build(engine) {
  const game = ENGINES[engine];
  const names = [];
  const body = ['rules.js', 'run.js'].map((file) => fs.readFileSync(path.join(__dirname, '../../client/public/play', game, file), 'utf8')
    .replace(/^import .*\n/gm, '')
    .replace(/^export (const|function) (.*)$/gm, (line, kind, rest) => {
      if (kind === 'function') names.push(rest.split('(')[0]);
      else names.push(...[...rest.matchAll(/(?:^|, )([A-Za-z_]+)=/g)].map(([, name]) => name));
      return `${kind} ${rest}`;
    })).join('');
  return `// Made by build-engines.js from client/public/play/${game}/rules.js and run.js. Do not change it here.\n'use strict';\n${body}module.exports = { ${names.join(', ')} };\n`;
}
if (require.main === module) for (const engine of Object.keys(ENGINES)) fs.writeFileSync(enginePath(engine), build(engine));
module.exports = { ENGINES, build, enginePath };
