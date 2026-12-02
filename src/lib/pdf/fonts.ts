/**
 * PDF fonts. Archivo is the brand face (DESIGN.md); react-pdf needs static
 * files, so the weights come from `@fontsource/archivo` (normal width only:
 * react-pdf cannot set the width axis). Its Latin file has no ₱ glyph, so
 * the Latin Extended file is registered as a fallback family, and Geist
 * covers anything else (arrows). Imported once by every PDF module.
 */
import "server-only";
import path from "node:path";
import { Font } from "@react-pdf/renderer";

const ARCHIVO_DIR = path.join(process.cwd(), "node_modules", "@fontsource", "archivo", "files");
const GEIST_DIR = path.join(process.cwd(), "node_modules", "geist", "dist", "fonts", "geist-sans");

const WEIGHTS = [400, 500, 600, 700, 800] as const;
const ITALIC_WEIGHTS = [400, 700] as const;

/** Font stack for every PDF text: react-pdf falls back per glyph. */
export const PDF_FONT = ["Archivo", "ArchivoExt", "Geist"];

let registered = false;

export function registerPdfFonts() {
  if (registered) return;
  registered = true;
  Font.register({
    family: "Archivo",
    fonts: [
      ...WEIGHTS.map((w) => ({ src: path.join(ARCHIVO_DIR, `archivo-latin-${w}-normal.woff`), fontWeight: w })),
      // Italics for the VRA form labels.
      ...ITALIC_WEIGHTS.map((w) => ({ src: path.join(ARCHIVO_DIR, `archivo-latin-${w}-italic.woff`), fontWeight: w, fontStyle: "italic" as const })),
    ],
  });
  Font.register({
    family: "ArchivoExt",
    fonts: [
      ...WEIGHTS.map((w) => ({ src: path.join(ARCHIVO_DIR, `archivo-latin-ext-${w}-normal.woff`), fontWeight: w })),
      // Italics for the VRA form labels.
      ...ITALIC_WEIGHTS.map((w) => ({ src: path.join(ARCHIVO_DIR, `archivo-latin-ext-${w}-italic.woff`), fontWeight: w, fontStyle: "italic" as const })),
    ],
  });
  Font.register({
    family: "Geist",
    fonts: [
      { src: path.join(GEIST_DIR, "Geist-Regular.ttf"), fontWeight: 400 },
      { src: path.join(GEIST_DIR, "Geist-Medium.ttf"), fontWeight: 500 },
      { src: path.join(GEIST_DIR, "Geist-SemiBold.ttf"), fontWeight: 600 },
      { src: path.join(GEIST_DIR, "Geist-Bold.ttf"), fontWeight: 700 },
      { src: path.join(GEIST_DIR, "Geist-Black.ttf"), fontWeight: 800 },
      // Upright faces stand in for italic glyphs Archivo lacks (fallback only).
      { src: path.join(GEIST_DIR, "Geist-Regular.ttf"), fontWeight: 400, fontStyle: "italic" },
      { src: path.join(GEIST_DIR, "Geist-Bold.ttf"), fontWeight: 700, fontStyle: "italic" },
    ],
  });
  // Never split words with hyphens (names, plate numbers).
  Font.registerHyphenationCallback((word) => [word]);
}
