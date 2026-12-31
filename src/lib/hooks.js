import { useEffect, useRef } from 'react'
import { overlayOpen } from './overlay'

const FN_KEYS = new Set(['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F8', 'F9'])

/**
 * Global function-key bus. Browsers assign F1/F3 their own meanings, so the
 * handler always preventDefault()s a key it owns.
 */
export function useHotkeys(map, enabled = true) {
  const ref = useRef(map)
  ref.current = map
  useEffect(() => {
    if (!enabled) return
    const onKey = (e) => {
      if (overlayOpen()) return          // a dialog owns the keyboard
      const fn = ref.current[e.key]
      if (!fn) return
      if (FN_KEYS.has(e.key)) e.preventDefault()
      fn(e)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [enabled])
}

/**
 * USB HID barcode scanners type their payload as keystrokes and finish with
 * Enter. Human typing is far slower, so a burst of <50ms gaps ending in Enter
 * is a scan, wherever focus happens to be.
 */
export function useBarcodeScanner(onScan, { minLength = 4, maxGapMs = 50 } = {}) {
  const buf = useRef('')
  const last = useRef(0)
  const cb = useRef(onScan)
  cb.current = onScan

  useEffect(() => {
    const onKey = (e) => {
      if (e.ctrlKey || e.altKey || e.metaKey) return
      if (overlayOpen()) { buf.current = ''; return }
      const now = performance.now()
      const gap = now - last.current
      last.current = now

      if (e.key === 'Enter') {
        const code = buf.current
        buf.current = ''
        if (code.length >= minLength) {
          e.preventDefault()
          cb.current(code)
        }
        return
      }
      if (e.key.length !== 1) return
      if (gap > maxGapMs) buf.current = ''     // human pause: start over
      buf.current += e.key
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [minLength, maxGapMs])
}

/** Fire a print job against a hidden, print-only DOM node. */
export function printNow() {
  window.print()
}
