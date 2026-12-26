// The built address of each picture in src/assets/home, by file name.
const files = import.meta.glob('./assets/home/*.jpg', { eager: true, import: 'default' })

export const pictureUrl = (file) => files[`./assets/home/${file}`]
