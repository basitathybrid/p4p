import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { AUTH_PICTURES, earlyPicturesScript, HOME_PICTURES } from './data/homePictures.js'

const urls = Object.fromEntries(HOME_PICTURES.map(({ file }) => [file, `/x/${file}`]))

function run(pathname) {
  const asked = []
  const window = {}
  const document = { createElement: () => ({}), head: { appendChild: (link) => asked.push(link.href) } }
  new Function('window', 'document', 'location', earlyPicturesScript(urls))(window, document, { pathname })
  return { asked, start: window.p4pHomeStart }
}

test('every picture is there, and the early script asks for the ones the page will show', () => {
  for (const { file } of HOME_PICTURES) assert.ok(existsSync(new URL(`./assets/home/${file}`, import.meta.url)), file)
  for (const path of ['/', '/FreeplayKingz', '/home/']) {
    const { asked, start } = run(path)
    const count = HOME_PICTURES.length
    const expected = [start, (start + count - 1) % count, (start + 1) % count].map((index) => `/x/${HOME_PICTURES[index].file}`)
    assert.deepEqual(asked, [...expected, '/images/p4p-logo.png'])
  }
  assert.deepEqual(run('/signup').asked.slice(0, 3), AUTH_PICTURES.map((file) => `/x/${file}`))
  assert.deepEqual(run('/customer'), { asked: [], start: undefined })
})
