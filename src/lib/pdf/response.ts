import "server-only";
import { NextResponse } from "next/server";

/**
 * PDF response; never cached, never indexed. `inline` opens it in the
 * browser's viewer (View / Print) instead of downloading it.
 */
export function pdfResponse(buf: Buffer, fileName: string, robots = "noindex", inline = false) {
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${fileName}"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": robots,
    },
  });
}

/** `?inline=1` → open in the browser. */
export function wantsInline(req: Request): boolean {
  return new URL(req.url).searchParams.get("inline") === "1";
}
