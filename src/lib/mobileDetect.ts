// Phones and tablets can't play the games (they need a keyboard plus a
// mouse or trackpad). Laptops and desktops pass.
export function isMobileDevice(): boolean {
  const userAgent = navigator.userAgent.toLowerCase()
  const isMobileUA =
    /android|webos|iphone|ipad|ipod|blackberry|iemobile|opera mini/i.test(
      userAgent,
    )
  const isTouchDevice = "ontouchstart" in window || navigator.maxTouchPoints > 0
  const isSmallScreen = window.innerWidth < 1024 // Less than desktop breakpoint

  return isMobileUA || (isTouchDevice && isSmallScreen)
}
