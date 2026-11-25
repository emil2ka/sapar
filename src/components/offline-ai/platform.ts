/** Where the app runs. The website never loads Capacitor: the Android WebView injects it before the page. */
export type Platform = "android-app" | "ios-app" | "iphone-web" | "web";

export async function detectPlatform(): Promise<Platform> {
  if (typeof window === "undefined") return "web";
  if ("Capacitor" in window) {
    const { Capacitor } = await import("@capacitor/core");
    if (Capacitor.isNativePlatform()) return Capacitor.getPlatform() === "ios" ? "ios-app" : "android-app";
  }
  return isAppleMobile(navigator.userAgent, navigator.maxTouchPoints) ? "iphone-web" : "web";
}

export function isNativePlatform(platform: Platform): boolean {
  return platform === "android-app" || platform === "ios-app";
}

/** iPadOS calls itself a Mac, but a Mac has no touch screen. */
export function isAppleMobile(userAgent: string, touchPoints: number): boolean {
  return /iPhone|iPad|iPod/.test(userAgent) || (userAgent.includes("Macintosh") && touchPoints > 1);
}
