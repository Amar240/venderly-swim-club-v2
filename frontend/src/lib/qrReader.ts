/** The part of the browser's BarcodeDetector we use. TypeScript does not know the class yet. */
type Detector = { detect: (image: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
type DetectorClass = {
  new (options: { formats: ["qr_code"] }): Detector;
  getSupportedFormats: () => Promise<readonly string[]>;
};

/** Chrome on Android has its own reader. Safari has none, and Chrome's is empty on some tablets. */
const createBrowserDetector = async (): Promise<Detector | null> => {
  const BrowserDetector = (globalThis as { BarcodeDetector?: DetectorClass }).BarcodeDetector;
  if (!BrowserDetector) return null;
  try {
    const formats = await BrowserDetector.getSupportedFormats();
    return formats.includes("qr_code") ? new BrowserDetector({ formats: ["qr_code"] }) : null;
  } catch {
    return null;
  }
};

/** Loaded only when needed, so a browser with its own reader never downloads it. */
const createLibraryDetector = async (): Promise<Detector> => {
  const { BarcodeDetector } = await import("qr/decode.js");
  return new BarcodeDetector({ formats: ["qr_code"] });
};

export type QrReader = (video: HTMLVideoElement) => Promise<string | null>;

/** Reads the QR code in the current picture, or gives null when there is none. */
export const createQrReader = async (): Promise<QrReader> => {
  const browserDetector = await createBrowserDetector();
  let detector = browserDetector ?? (await createLibraryDetector());
  let isBrowsers = browserDetector !== null;

  return async (video) => {
    try {
      const [found] = await detector.detect(video);
      return found?.rawValue ?? null;
    } catch {
      // The browser's reader can exist and still not work. The library takes over for good.
      if (isBrowsers) {
        isBrowsers = false;
        detector = await createLibraryDetector();
      }
      return null;
    }
  };
};
