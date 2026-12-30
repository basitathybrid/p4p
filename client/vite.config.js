import { basename } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { earlyPicturesScript, HOME_PICTURES } from './src/data/homePictures.js'

// Puts the script that asks for the home page's pictures early into index.html.
const earlyPictures = {
  name: 'early-pictures',
  transformIndexHtml: {
    order: 'post',
    handler(html, { bundle }) {
      const urls = Object.fromEntries(HOME_PICTURES.map(({ file }) => {
        if (!bundle) return [file, `/src/assets/home/${file}`]
        const built = Object.values(bundle).find((item) => item.type === 'asset' && item.originalFileNames?.some((name) => name.includes('assets/home/') && basename(name) === file))
        if (!built) throw new Error(`Home picture ${file} is missing from the build.`)
        return [file, `/${built.fileName}`]
      }))
      return [{ tag: 'script', children: earlyPicturesScript(urls), injectTo: 'head-prepend' }]
    },
  },
}

// Moves the app's stylesheet from the head to the end of the page, so the dark background of
// index.html is painted at once. The app itself (a module) still waits for the styles.
const darkFirst = {
  name: 'dark-first',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler(html) {
      const styles = html.match(/<link rel="stylesheet"[^>]*href="\/assets\/[^>]*>/g)
      if (!styles) throw new Error('The stylesheet of the build was not found in index.html.')
      const rest = styles.reduce((page, tag) => page.replace(tag, ''), html)
      return rest.replace('</body>', () => `  ${styles.join('\n    ')}\n  </body>`)
    },
  },
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), earlyPictures, darkFirst],
})
