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

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), earlyPictures],
})
