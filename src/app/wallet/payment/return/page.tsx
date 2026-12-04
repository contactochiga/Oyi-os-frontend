"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import ConsumerShell from "@/app/components/ConsumerShell";
import { PhysicalWorkspaceChrome } from "@/app/components/ConsumerDesktopRail";
import { LayoutDashboard, ArrowLeftRight, Receipt, Zap, FileText, ChartNoAxesCombined, CheckCircle2, Clock3, AlertCircle } from "lucide-react";
import useActiveContext from "@/hooks/useActiveContext";
import { walletService, type WalletFundingStatusResponse } from "@/services/walletService";

function formatMoney(amount?: number, currency = "NGN") {
  const safeAmount = Number(amount || 0);
  try {
    return new Intl.NumberFormat("en-NG", {
      style: "currency",
      currency: currency || "NGN",
      maximumFractionDigits: 2,
    }).format(safeAmount);
  } catch {
    return `${currency || "NGN"} ${safeAmount.toFixed(2)}`;
  }
}

export default function WalletPaymentReturnPage() {
  const activeContext = useActiveContext();
  const [result, setResult] = useState<WalletFundingStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reference = useMemo(() => {
    if (typeof window === "undefined") return "";
    const params = new URLSearchParams(window.location.search);
    return String(params.get("reference") || params.get("trxref") || "").trim();
  }, []);

  useEffect(() => {
    if (!reference) {
      setLoading(false);
      setError("Payment reference is missing.");
      return;
    }

    if (!activeContext.ready || !activeContext.home_id) return;
    setLoading(true);setError(null);setResult(null);
    let cancelled = false;
    let timer: number | undefined;
    let attempts = 0;

    const poll = async () => {
      if (cancelled) return;
      const shouldReconcile = attempts > 0;
      const response = await walletService.getFundingStatus(reference, { reconcile: shouldReconcile, estate_id: activeContext.estate_id, home_id: activeContext.home_id });
      if (cancelled) return;
      if (response?.error) {
        setError(String(response.error));
        setResult(null);
        setLoading(false);
        return;
      }

      setResult(response);
      const isPending = response?.state === "pending";
      if (isPending && attempts < 4) {
        attempts += 1;
        timer = window.setTimeout(poll, 2500);
        return;
      }

      setLoading(false);
    };

    void poll();
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [reference, activeContext.ready, activeContext.contextKey, activeContext.estate_id, activeContext.home_id]);

  const currency = result?.transaction?.currency || result?.receipt?.currency || "NGN";
  const amount = result?.receipt?.credited_amount ?? result?.transaction?.amount ?? result?.receipt?.amount ?? 0;
  const title = result?.title || (loading ? "Confirming your payment" : "Payment status");
  const subtitle =
    result?.summary ||
    (loading
      ? "We are checking the latest wallet confirmation."
      : error || "Review your latest wallet funding status.");

  const canViewReceipt = !loading && !error && result?.state === "success" && Boolean(result?.receipt || result?.transaction?.receipt_available);
  const sections = [{key:"overview",label:"Overview",Icon:LayoutDashboard},{key:"transactions",label:"Transactions",Icon:ArrowLeftRight},{key:"bills",label:"Bills & Dues",Icon:Receipt},{key:"utilities",label:"Utilities",Icon:Zap},{key:"receipts",label:"Receipts",Icon:FileText},{key:"insights",label:"Insights",Icon:ChartNoAxesCombined}];
  const sidebar = <nav aria-label="Wallet sections">{sections.map(({key,label,Icon})=><Link key={key} href={`/wallet?section=${key}`} className="oyi-security-section-link flex items-center gap-2"><Icon size={16}/>{label}</Link>)}</nav>;
  const StatusIcon = !loading && result?.state==="success" && !error ? CheckCircle2 : error || result?.state==="failed" ? AlertCircle : Clock3;

  return (
    <PhysicalWorkspaceChrome view="Wallet" switchDisabled={loading} sidebar={sidebar}>
    <div className="oyi-security-shell"><ConsumerShell title="Wallet" hideStrip>
      <div className="oyi-living-page mx-auto w-full max-w-[860px] xl:max-w-[1100px] space-y-4 pb-24">
        <Link href="/wallet" className="inline-block text-xs text-sky-200">← Back to Wallet</Link>
        <section className="rounded-[24px] border border-white/10 bg-white/[0.035] p-4">
          <div className="flex items-center gap-3"><StatusIcon className={!loading && result?.state==="success" && !error?"text-emerald-300":"text-sky-200"} size={28}/><h1 className="text-xl font-semibold text-white">{title}</h1></div>
          <div className="mt-1 text-xs text-white/45">{subtitle}</div>

          <div className="mt-4 rounded-[18px] border border-white/10 bg-black/[0.16] p-4">
            {loading ? (
              <div className="text-sm text-white/70">Confirming your payment…</div>
            ) : error ? (
              <div className="text-sm text-red-200">{error}</div>
            ) : (
              <>
                <div className="text-2xl font-semibold text-white">{formatMoney(amount, currency)}</div>
                <div className="mt-2 text-xs text-white/45">Reference: {reference}</div>
                <div className="mt-1 text-xs text-white/45">
                  Status: <span className="capitalize text-white/80">{result?.status || result?.state || "pending"}</span>
                </div>
              </>
            )}
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            {canViewReceipt ? (
              <Link href={`/wallet?section=receipts&receipt=${encodeURIComponent(reference)}`} className="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm text-white/85">
                View receipt
              </Link>
            ) : null}
            <Link href="/wallet" className="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm text-white/85">
              View wallet
            </Link>
            <Link href="/" className="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm text-white/85">
              Return home
            </Link>
          </div>
        </section>
      </div>
    </ConsumerShell></div>
    </PhysicalWorkspaceChrome>
  );
}
