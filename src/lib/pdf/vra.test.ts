import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildVraDoc } from "@/lib/vra/document";
import { vraInput } from "@/lib/vra/fixtures";
import { renderVraPdf } from "./vra";

/** Set PDF_OUT=<dir> to keep the files for a visual check. */
function keep(name: string, buf: Buffer) {
  const dir = process.env.PDF_OUT;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, name), buf);
}

const isPdf = (b: Buffer) => b.subarray(0, 5).toString() === "%PDF-";

describe("VRA PDF", { timeout: 30_000 }, () => {
  it("returned Self-Drive booking", async () => {
    const buf = await renderVraPdf(buildVraDoc(vraInput()));
    keep("vra-returned.pdf", buf);
    expect(isPdf(buf)).toBe(true);
  });

  it("before release: blank lines to fill in, With Driver", async () => {
    const blank = { at: null, odometerKm: null, fuelEighths: null, inspector: null, delivery: false, notes: null };
    const base = vraInput();
    const buf = await renderVraPdf(
      buildVraDoc({
        ...base,
        booking: { ...base.booking, service: "with_driver", driverName: "Ramon Driver", driverPhone: "+639170000001" },
        release: blank,
        return: blank,
        charges: base.charges.slice(0, 2),
        payments: base.payments.slice(0, 1),
      }),
    );
    keep("vra-blank-wd.pdf", buf);
    expect(isPdf(buf)).toBe(true);
  });
});
