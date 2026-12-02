// The report fonts for unit tests, inlined by Vite (no Node file APIs in the web tsconfig).
import monoBoldUri from '../pdf/fonts/PlexMono-SemiBold.ttf?inline';
import monoUri from '../pdf/fonts/PlexMono-Regular.ttf?inline';
import sansBoldUri from '../pdf/fonts/PlexSans-SemiBold.ttf?inline';
import sansUri from '../pdf/fonts/PlexSans-Regular.ttf?inline';
import type { PdfFonts } from '../pdf/pdf';

function bytes(dataUri: string): Uint8Array {
  const b64 = dataUri.slice(dataUri.indexOf(',') + 1);
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

export const TEST_FONTS: PdfFonts = {
  sans: bytes(sansUri),
  sansBold: bytes(sansBoldUri),
  mono: bytes(monoUri),
  monoBold: bytes(monoBoldUri),
};
