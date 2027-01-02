// The emojis that move in the chat, in the order of the picture assets/emojis/stills.png (12 in a row).
export const MOVING = '🔥 😂 🤣 😍 😎 😭 🥳 🎉 👍 👏 🙏 💪 🍀 💸 🤑 💎 🎰 🎲 👑 🐉 🏆 ⭐ ❤️ 💯 😊 😅 😁 😉 😘 🥰 🤩 😇 🤗 🤔 😱 🤯 😡 😴 🥺 😢 🤠 🤖 💀 👀 🤞 👌 ✌️ 👋 🙌 🤝 🫡 👎 🚀 ✨ ⚡ 🎯 🎁 🎈 🎂 🎊 🍻 ☕ 🌹 💋 💔 🦁'.split(' ')

// Skin colours and the "show as a picture" mark do not matter for which picture is shown.
const plain = (emoji) => emoji.replace(/\uFE0F|\p{Emoji_Modifier}/gu, '')
const PLACES = new Map(MOVING.map((emoji, index) => [plain(emoji), index]))
export const movingPlace = (emoji) => PLACES.get(plain(emoji)) ?? -1
export const movingFile = (place) => [...plain(MOVING[place])].map((sign) => sign.codePointAt(0).toString(16)).join('_')

const MOST_BIG = 3
const SIGN = '[\\p{Emoji_Presentation}\\p{Extended_Pictographic}](?:\\uFE0F|\\p{Emoji_Modifier})*'
const EMOJIS = new RegExp(`\\p{Regional_Indicator}{2}|${SIGN}(?:\\u200D${SIGN})*`, 'gu')

// The emojis of a message that is nothing but one to three emojis; those are shown big. Otherwise null.
export function bigEmojis(text) {
  const bare = String(text || '').replace(/\s+/g, '')
  if (!bare || bare.length > 60) return null
  const found = bare.match(EMOJIS)
  return found && found.length <= MOST_BIG && found.join('') === bare ? found : null
}

// The text with an emoji put in where the writer stands, and where the writer stands after it.
export function withEmoji(text, emoji, from = text.length, to = from) {
  return { text: text.slice(0, from) + emoji + text.slice(to), at: from + emoji.length }
}
