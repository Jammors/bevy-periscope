import { useEffect, useState } from 'react'

let context: CanvasRenderingContext2D | null | undefined
const cache = new Map<string, number>()

/**
 * How wide `text` draws in `font`, a CSS font such as `13px "Geist Variable"`, in pixels.
 * Counting characters is too rough for proportional fonts, where capitals are much wider than
 * lowercase. Widths are only kept once the page's fonts have loaded, since a fallback font
 * measures differently.
 */
export function textWidth(text: string, font: string) {
  const key = `${font}\n${text}`
  const known = cache.get(key)
  if (known !== undefined) return known
  context ??= document.createElement('canvas').getContext('2d')
  if (!context) return text.length * 8
  context.font = font
  const width = context.measureText(text).width
  if (document.fonts.status === 'loaded') cache.set(key, width)
  return width
}

/** Re-renders once the page's fonts have loaded, so widths measured before then are redone. */
export function useFontsLoaded() {
  const [loaded, setLoaded] = useState(() => document.fonts.status === 'loaded')
  useEffect(() => {
    if (loaded) return
    let live = true
    void document.fonts.ready.then(() => live && setLoaded(true))
    return () => {
      live = false
    }
  }, [loaded])
  return loaded
}
