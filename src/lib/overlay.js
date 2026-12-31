/**
 * A tiny global count of open modals/pads.
 *
 * The barcode listener and the F-key bus are both window-level, so without this
 * a cashier typing "1500" into the number pad would have those digits swallowed
 * by the scanner buffer, and F1 would settle a cash sale behind an open dialog.
 */
let count = 0
export const pushOverlay = () => { count += 1 }
export const popOverlay = () => { count = Math.max(0, count - 1) }
export const overlayOpen = () => count > 0
