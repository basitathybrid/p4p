// The home page's slider pictures, in order (files in src/assets/home). `focus` keeps the character
// in view when the wide picture is cropped to fit the card.
export const HOME_PICTURES = [
  { name: 'Royal Queen', file: 'queen.jpg', focus: 'center' },
  { name: 'Golden Dragon', file: 'dragon.jpg', focus: 'center' },
  { name: 'Lucky Panda', file: 'panda.jpg', focus: 'center' },
  { name: 'Tiger King', file: 'tiger-king.jpg', focus: '45% 40%' },
  { name: 'Phoenix', file: 'phoenix.jpg', focus: '50% 40%' },
  { name: 'Zeus', file: 'zeus.jpg', focus: '35% 40%' },
]

// On the sign-up and sign-in pages.
export const AUTH_PICTURES = ['phoenix.jpg', 'queen.jpg', 'zeus.jpg']

// Runs in index.html, before the app's own code has arrived: picks the picture to start with and
// asks for the three that will show, so they do not wait for the code. Home.jsx starts with the same one.
export function earlyPicturesScript(urls) {
  const all = HOME_PICTURES.map(({ file }) => urls[file])
  const auth = AUTH_PICTURES.map((file) => urls[file])
  return `(function(){var a=${JSON.stringify(all)},t=location.pathname.toLowerCase().replace(/\\/+$/,''),p;`
    + `if(t===''||t==='/home'||t==='/freeplaykingz'){var s=Math.floor(Math.random()*a.length),n=a.length;window.p4pHomeStart=s;p=[a[s],a[(s+n-1)%n],a[(s+1)%n]]}`
    + `else if(t==='/signup'||t==='/login'||t==='/join'||t==='/join/gameroom')p=${JSON.stringify(auth)};else return;`
    + `p.concat('/images/p4p-logo.png').forEach(function(u){var l=document.createElement('link');l.rel='preload';l.as='image';l.href=u;document.head.appendChild(l)})})()`
}
