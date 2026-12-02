import { describe, expect, it } from "vitest";
import { addYearsToKey } from "@/lib/time";
import { EXPECTED_RATE_CARD_V1 } from "@/lib/pricing";
import { priceQuote } from "@/lib/quotes/engine";
import { WD1_FORM } from "@/lib/quotes/fixtures";
import { quoteFormSchema } from "@/lib/quotes/schema";
import type { QuoteDoc } from "@/lib/quotes/document";
import { escapeHtml, quotationEmailContent } from "./quotation-email";

describe("quotation email", () => {
  it("escapes HTML in names and messages", () => {
    expect(escapeHtml(`<b>"Ana" & 'Ben'</b>`)).toBe("&lt;b&gt;&quot;Ana&quot; &amp; &#39;Ben&#39;&lt;/b&gt;");
  });
});

describe("quotation email total", () => {
  function wdDoc(extra: Record<string, unknown>): QuoteDoc {
    const form = quoteFormSchema.parse({ ...WD1_FORM, ...extra });
    const priced = priceQuote(form, { card: EXPECTED_RATE_CARD_V1, holidays: [], client: null, vehicle: null });
    return {
      number: "QTN-2026-001",
      kind: "formal",
      service: form.service,
      status: "issued",
      issuedAt: priced.startAt,
      validUntil: null,
      startAt: priced.startAt,
      endAt: priced.endAt,
      business: { name: "Test Cars", address: "Test City", mobile: "", landline: "", email: "" },
      consultantName: null,
      clientName: "Test Client",
      clientFbName: null,
      vehicleLabel: "Test car",
      bodyLabel: "Compact",
      categoryLabel: null,
      form,
      result: priced.result,
    };
  }

  it("With Driver: grand total, or the amount payable when 2% is withheld", () => {
    expect(quotationEmailContent(wdDoc({}), { message: "", shareUrl: null }).text).toContain("Total: ₱7,100.00");
    const wht = quotationEmailContent(wdDoc({ withholdingTax: true }), { message: "", shareUrl: null }).text;
    expect(wht).toContain("Amount payable: ₱6,958.00");
    expect(wht).not.toContain("₱7,100.00");
  });
});

describe("addYearsToKey (card expiry)", () => {
  it("keeps the day; 29 Feb becomes 28 Feb", () => {
    expect(addYearsToKey("2026-11-13", 1)).toBe("2027-11-13");
    expect(addYearsToKey("2028-02-29", 1)).toBe("2029-02-28");
    expect(addYearsToKey("2027-02-28", 1)).toBe("2028-02-28");
  });
});
