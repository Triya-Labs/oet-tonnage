// The report fonts for unit tests, inlined by Vite (no Node file APIs in the web tsconfig).
import boldUri from '../pdf/fonts/Inter-Bold.ttf?inline';
import regularUri from '../pdf/fonts/Inter-Regular.ttf?inline';
import type { PdfFonts } from '../pdf/pdf';

function bytes(dataUri: string): Uint8Array {
  const b64 = dataUri.slice(dataUri.indexOf(',') + 1);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

export const TEST_FONTS: PdfFonts = { regular: bytes(regularUri), bold: bytes(boldUri) };
