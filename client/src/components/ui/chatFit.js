import { useEffect, useLayoutEffect } from 'react'

// The on-screen keyboard covers the page instead of shrinking it, so a chat fixed to the whole
// screen loses its top bar and most of its messages. While the keyboard is open the chat gets the
// class "is-typing" and the size and place of what is still visible (--chat-top, --chat-height).
//
// iPhones and iPads close the keyboard when the paperclip opens their photo/file menu, but leave
// that menu where the finger was. So the message box waits there too ("is-picking", with
// --chat-gap for the keyboard's empty place) until a file is chosen or the menu is closed.
const IS_APPLE_TOUCH = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)

export function useKeyboardFit(ref, active = true) {
  useEffect(() => {
    const view = window.visualViewport
    const chat = ref.current
    if (!active || !view || !chat) return undefined
    let picking = false
    const fit = () => {
      if (picking) {
        chat.style.setProperty('--chat-top', `${Math.max(0, view.offsetTop)}px`)
        return
      }
      const covered = document.documentElement.clientHeight - view.height
      // Zooming in with two fingers also makes the visible part smaller; that is not a keyboard.
      const typing = covered > 120 && Math.abs(view.scale - 1) < 0.05
      chat.classList.toggle('is-typing', typing)
      chat.classList.toggle('is-tight', typing && view.height < 300)
      if (!typing) return
      chat.style.setProperty('--chat-top', `${Math.max(0, view.offsetTop)}px`)
      chat.style.setProperty('--chat-height', `${view.height}px`)
    }
    const isFileBox = (event) => event.target.type === 'file'
    const hold = (event) => {
      if (!IS_APPLE_TOUCH || !isFileBox(event) || !chat.classList.contains('is-typing')) return
      picking = true
      chat.style.setProperty('--chat-gap', `${Math.max(0, document.documentElement.clientHeight - view.height)}px`)
      chat.classList.add('is-picking')
    }
    const release = () => {
      if (!picking) return
      picking = false
      chat.classList.remove('is-picking')
      fit()
    }
    const fileDone = (event) => { if (isFileBox(event)) release() }
    fit()
    chat.addEventListener('click', hold)
    chat.addEventListener('change', fileDone)
    // "cancel" does not bubble; older iPhones do not send it, there the next touch does it.
    chat.addEventListener('cancel', fileDone, true)
    document.addEventListener('pointerdown', release, true)
    view.addEventListener('resize', fit)
    view.addEventListener('scroll', fit)
    return () => {
      view.removeEventListener('resize', fit)
      view.removeEventListener('scroll', fit)
      chat.removeEventListener('click', hold)
      chat.removeEventListener('change', fileDone)
      chat.removeEventListener('cancel', fileDone, true)
      document.removeEventListener('pointerdown', release, true)
      chat.classList.remove('is-typing', 'is-tight', 'is-picking')
    }
  }, [ref, active])
}

// The message box is one line and grows with the text, up to its max-height.
// `after` runs once it has its new height; `shown` changes when the box is drawn anew.
export function useGrowingBox(ref, text, after, shown) {
  useLayoutEffect(() => {
    const box = ref.current
    if (!box) return
    box.style.height = 'auto'
    if (text) box.style.height = `${box.scrollHeight + box.offsetHeight - box.clientHeight}px`
    after()
  }, [ref, text, after, shown])
}
