import { useState } from "react";
import { IntervalToggle, PriceComparisonLine, PricingCards } from "@/components/marketing/Pricing";
import { useDocumentTitle } from "@/lib/hooks";
import type { BillingInterval } from "@/lib/api";
import { FAQ, Faq } from "./faq";

export default function PricingPage() {
  useDocumentTitle("Pricing");
  const [interval, setInterval] = useState<BillingInterval>("month");
  return (
    <div className="wrap py-2xl">
      <p className="eyebrow">Pricing · USD</p>
      <h1 className="mt-sm max-w-[44rem] text-[clamp(40px,7vw,84px)] leading-[0.95] font-semibold tracking-[-0.045em]">Priced in steps, not cliffs.</h1>
      <div className="mt-xl">
        <IntervalToggle value={interval} onChange={setInterval} />
      </div>
      <div className="mt-lg">
        <PricingCards interval={interval} />
      </div>
      <div className="mt-xl">
        <PriceComparisonLine />
      </div>
      <h2 className="mt-2xl text-[28px] font-semibold tracking-[-0.02em]">Questions</h2>
      <Faq items={FAQ} className="mt-lg" />
    </div>
  );
}
