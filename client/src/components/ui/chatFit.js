import { useEffect, useLayoutEffect } from 'react'

// The on-screen keyboard covers the page instead of shrinking it, so a chat fixed to the whole
// screen loses its top bar and most of its messages. While the keyboard is open the chat gets the
// class "is-typing" and the size and place of what is still visible (--chat-top, --chat-height).
export function useKeyboardFit(ref, active = true) {
  useEffect(() => {
    const view = window.visualViewport
    const chat = ref.current
    if (!active || !view || !chat) return undefined
    const fit = () => {
      const covered = document.documentElement.clientHeight - view.height
      // Zooming in with two fingers also makes the visible part smaller; that is not a keyboard.
      const typing = covered > 120 && Math.abs(view.scale - 1) < 0.05
      chat.classList.toggle('is-typing', typing)
      chat.classList.toggle('is-tight', typing && view.height < 300)
      if (!typing) return
      chat.style.setProperty('--chat-top', `${Math.max(0, view.offsetTop)}px`)
      chat.style.setProperty('--chat-height', `${view.height}px`)
    }
    fit()
    view.addEventListener('resize', fit)
    view.addEventListener('scroll', fit)
    return () => {
      view.removeEventListener('resize', fit)
      view.removeEventListener('scroll', fit)
      chat.classList.remove('is-typing', 'is-tight')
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
