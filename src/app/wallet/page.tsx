// src/app/wallet/page.tsx
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import ConsumerShell from "@/app/components/ConsumerShell";
import { PhysicalWorkspaceChrome } from "@/app/components/ConsumerDesktopRail";
import OyiConversationWorkspace from "@/app/components/OyiConversationWorkspace";
import WalletServiceWorkflows from "./WalletServiceWorkflows";
import { LayoutDashboard, ArrowLeftRight, Receipt, Zap, FileText, ChartNoAxesCombined, ChevronRight } from "lucide-react";
import useAuth from "@/hooks/useAuth";
import useActiveContext from "@/hooks/useActiveContext";
import { walletService, type WalletDTO, type WalletReceipt, type WalletLedgerEntry } from "@/services/walletService";
import { servicesService, type ServicePayment, type HomeServiceRegistry } from "@/services/servicesService";

function formatMoney(amount: number, currency = "NGN") {
  try {
    return new Intl.NumberFormat("en-NG", {
      style: "currency",
      currency: currency || "NGN",
      maximumFractionDigits: 2,
    }).format(Number(amount || 0));
  } catch {
    return `${currency || "NGN"} ${Number(amount || 0).toFixed(2)}`;
  }
}

function safeNum(v: any) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

const SECTIONS = [{key:"overview",label:"Overview",Icon:LayoutDashboard},{key:"transactions",label:"Transactions",Icon:ArrowLeftRight},{key:"bills",label:"Bills & Dues",Icon:Receipt},{key:"utilities",label:"Utilities",Icon:Zap},{key:"receipts",label:"Receipts",Icon:FileText},{key:"insights",label:"Insights",Icon:ChartNoAxesCombined}] as const;
type View = typeof SECTIONS[number]["key"];
export default function WalletPage() {
  const [ledger,setLedger]=useState<WalletLedgerEntry[]>([]);
  const [ledgerError,setLedgerError]=useState<string|null>(null);
  const [ledgerLoading,setLedgerLoading]=useState(false);
  const [ledgerMore,setLedgerMore]=useState(false);
  const [selectedLedger,setSelectedLedger]=useState<WalletLedgerEntry|null>(null);
  const [checkingReference,setCheckingReference]=useState<string|null>(null);
  const [paymentNotice,setPaymentNotice]=useState<string|null>(null);
  const [showAttempts,setShowAttempts]=useState(false);
  const [view,setView]=useState<View>("overview");
  useEffect(()=>{const section=new URLSearchParams(window.location.search).get("section");if(SECTIONS.some(item=>item.key===section))setView(section as View);},[]);
  const [registry,setRegistry]=useState<HomeServiceRegistry|null>(null);
  const [,setRegistryError]=useState<string|null>(null);
  const [historyError,setHistoryError]=useState<string|null>(null);
  const [historyLoading,setHistoryLoading]=useState(false);
  const [query,setQuery]=useState("");
  const [direction,setDirection]=useState("all");
  const [receiptError,setReceiptError]=useState<string|null>(null);
  const [receiptLoading,setReceiptLoading]=useState(false);
  const receiptRequest=useRef(0);
  const [askTarget,setAskTarget]=useState<string|null>(null);
  const [selectedServiceId,setSelectedServiceId]=useState<string|null>(null);
  const { user } = useAuth();
  const activeContext = useActiveContext();
  const contextReady = activeContext.ready;
  const requestContextKey = contextReady ? activeContext.contextKey : null;
  const contextKeyRef = useRef<string | null>(requestContextKey);
  contextKeyRef.current = requestContextKey;
  const email = useMemo(() => user?.email || "", [user?.email]);
  const scope = useMemo(
    () => ({ estate_id: activeContext.estate_id || null, home_id: activeContext.home_id || null }),
    [activeContext.estate_id, activeContext.home_id],
  );

  const [wallet, setWallet] = useState<WalletDTO | null>(null);
  const [loading, setLoading] = useState(false);
  const [funding, setFunding] = useState(false);
  const [fundError, setFundError] = useState<string|null>(null);
  const fundingRequest = useRef(false);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const [amount, setAmount] = useState<string>("");
  useEffect(()=>{setAmount("");setFundError(null);},[activeContext.contextKey]);
  const [servicePayments, setServicePayments] = useState<ServicePayment[]>([]);
  const [selectedPayment, setSelectedPayment] = useState<ServicePayment | null>(null);
  const [selectedReceipt, setSelectedReceipt] = useState<WalletReceipt | null>(null);

  async function load() {
    if (!contextReady || !activeContext.home_id) {
      setWallet(null);
      setServicePayments([]);
      setLoading(activeContext.loading || activeContext.switching);
      return;
    }
    const contextKey = activeContext.contextKey;
    setLoading(true);
    try {
      const res: any = await walletService.getWallet(scope);
      if (contextKey !== contextKeyRef.current) return;
      if (res?.error) {
        setErr(String(res.error));
        setWallet(null);
        return;
      }
      if (res?.home_id !== scope.home_id) {
        setWallet(null);
        setErr("Wallet home context could not be verified.");
        return;
      }
      setWallet(res || null);
    } catch (e: any) {
      if (contextKey !== contextKeyRef.current) return;
      setErr(e?.message || "Failed to load wallet");
      setWallet(null);
    } finally {
      if(contextKey===contextKeyRef.current)setLoading(false);
    }
  }

  useEffect(() => {
    contextKeyRef.current = requestContextKey;
    setLedgerLoading(false);
    setHistoryLoading(false);
    setWallet(null);
    setServicePayments([]);
    setRegistry(null);
    setRegistryError(null);
    setHistoryError(null);
    setAskTarget(null);setSelectedServiceId(null);
    setLedger([]);setLedgerMore(false);setLedgerError(null);setSelectedLedger(null);setCheckingReference(null);setPaymentNotice(null);setShowAttempts(false);
    setSelectedPayment(null);
    setSelectedReceipt(null);
    receiptRequest.current++;
    setReceiptLoading(false);setReceiptError(null);setDirection("all");setQuery("");
    setErr(null);
    setInfo(null);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contextReady, activeContext.contextKey]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const transactionId = String(new URLSearchParams(window.location.search).get("transactionId") || "").trim();
    if (!transactionId || !servicePayments.length) return;
    const found = servicePayments.find((payment) => String(payment.id) === transactionId || String(payment.reference || "") === transactionId);
    if (found) setSelectedPayment(found);
  }, [servicePayments]);

  useEffect(() => {
    if (typeof window === "undefined" || !contextReady || !scope.home_id) return;
    const receiptReference = String(new URLSearchParams(window.location.search).get("receipt") || "").trim();
    if (!receiptReference) return;
    let alive = true;
    const contextKey = activeContext.contextKey;
    void walletService.getFundingReceipt(receiptReference, scope).then((response: any) => {
      if (!alive) return;
      if (contextKey !== contextKeyRef.current) return;
      if (response?.receipt) {
        setSelectedReceipt(response.receipt);
      } else if (response?.error) {
        setErr(String(response.error));
      }
    });
    return () => {
      alive = false;
    };
  }, [activeContext.contextKey, scope, contextReady]);

  useEffect(() => {
    (async () => {
      if (!contextReady || !activeContext.home_id) {
        setServicePayments([]);
        return;
      }
      const contextKey = activeContext.contextKey;
      setHistoryLoading(true);
      setHistoryError(null);
      setRegistryError(null);
      const [rows,services] = await Promise.all([servicesService.history({ estate_id: activeContext.estate_id || undefined, home_id: activeContext.home_id || undefined, limit: 100 }),servicesService.homeRegistry(scope)]);
      if (contextKey !== contextKeyRef.current) return;
      setServicePayments(Array.isArray(rows) ? rows : []);
      setHistoryError(Array.isArray(rows)?null:String((rows as any)?.error||"Service activity unavailable"));
      if((services as any)?.error||services?.home_id!==scope.home_id){setRegistry(null);setRegistryError(String((services as any)?.error||"Home service information unavailable"));}else setRegistry(services);
      setHistoryLoading(false);
    })();
  }, [contextReady, activeContext.contextKey, activeContext.estate_id, activeContext.home_id, scope]);

  async function loadLedger(append=false){
    if(!contextReady||!scope.home_id||!user?.id)return;
    const key=contextKeyRef.current;
    setLedgerLoading(true);setLedgerError(null);
    const result=await walletService.history(scope,append?ledger.length:0,50);
    if(key!==contextKeyRef.current)return;
    setLedgerLoading(false);
    if(result.error){setLedgerError(result.error);return;}
    setLedger(old=>append?[...old,...result.transactions.filter(row=>!old.some(existing=>existing.id===row.id))]:result.transactions);
    setLedgerMore(result.has_more);
  }
  useEffect(()=>{void loadLedger();},[contextReady,activeContext.contextKey,user?.id]);

  async function fund() {
    if (fundingRequest.current) return;
    setFundError(null);
    setInfo(null);

    const n = safeNum(amount);
	    if (!email) return setFundError("No email found for this account.");
	    if (!contextReady || !activeContext.home_id) return setFundError("Select a home before funding this wallet.");
    if (!n || n < 100) return setFundError("Enter an amount of at least ₦100.");

    const key = contextKeyRef.current;
    fundingRequest.current = true;
    setFunding(true);
    try {
      const callbackUrl =
        typeof window !== "undefined"
          ? `${window.location.origin}/wallet/payment/return`
          : undefined;

      const res: any = await walletService.initPayment({
	        amount: n,
	        email,
	        callback_url: callbackUrl,
	        estate_id: activeContext.estate_id || null,
	        home_id: activeContext.home_id || null,
	      });

      if (key !== contextKeyRef.current) return;
      if (res?.error) {
        const text = String(res.error || "");
        if (text.toLowerCase().includes("disabled")) {
          setFundError("Wallet funding is temporarily unavailable.");
        } else {
          setFundError(text);
        }
        return;
      }

      const url =
        res?.data?.authorization_url ||
        res?.authorization_url ||
        res?.data?.data?.authorization_url;

      if (!url) {
        setFundError(
          "Checkout could not be opened. Check Transactions before retrying."
        );
        return;
      }

      window.location.href = String(url);
    } catch (e: any) {
      if (key === contextKeyRef.current) setFundError(e?.message || "Failed to start funding");
    } finally {
      fundingRequest.current = false;
      setFunding(false);
    }
  }

  const currency = wallet?.currency || "NGN";
  const balance = safeNum(wallet?.balance);
  const balanceKnown = Boolean(wallet);

  const quickAmounts = [1000, 5000, 10000, 20000];
  const settled = (status:string) => ["completed","success","paid","confirmed"].includes(status.toLowerCase());
  const isFundingAttempt=(p:WalletLedgerEntry)=>p.direction==="credit"&&/fund|top.?up/i.test(p.type)&&!settled(p.status);
  const isClosedAttempt=(p:WalletLedgerEntry)=>["abandoned","cancelled","failed"].includes(p.status.toLowerCase());
  const activityLedger=ledger.filter(p=>!isFundingAttempt(p));
  const attempts=ledger.filter(isFundingAttempt);
  const openAttempts=attempts.filter(p=>!isClosedAttempt(p));
  const visibleLedger=activityLedger.filter(p=>(direction==="all"||p.direction===direction)&&[p.description,p.reference,p.status,p.direction].join(" ").toLowerCase().includes(query.toLowerCase()));
  const fundingRows=ledger.filter(p=>p.direction==="credit"&&/fund|top.?up/i.test(p.type)&&settled(p.status)&&p.reference);
  const settledPayments=servicePayments.filter(p=>settled(p.status));
  const ledgerTotals=ledger.filter(p=>settled(p.status)).reduce<Record<string,{credit:number;debit:number}>>((acc,p)=>{
    const unit=p.currency||"NGN";
    const total=acc[unit]||{credit:0,debit:0};
    if(p.direction==="credit"||p.direction==="debit")total[p.direction]+=Math.abs(safeNum(p.amount));
    acc[unit]=total;return acc;
  },{});
  async function checkPayment(entry:WalletLedgerEntry){
    if(checkingReference||!entry.reference||!contextReady||!scope.home_id)return;
    const key=contextKeyRef.current;
    setCheckingReference(entry.reference);setPaymentNotice(null);
    const result=await walletService.getFundingStatus(entry.reference,{...scope,reconcile:true});
    if(key!==contextKeyRef.current)return;
    setCheckingReference(null);
    setPaymentNotice(result.error||result.summary||"Payment status checked.");
    if(result.status)setSelectedLedger(old=>old?.id===entry.id?{...old,status:result.status!}:old);
    await Promise.all([load(),loadLedger()]);
  }
  async function openReceipt(reference:string){
    if(!reference||!contextReady||!scope.home_id)return;
    const key=contextKeyRef.current,request=++receiptRequest.current;
    setReceiptLoading(true);setReceiptError(null);setSelectedReceipt(null);
    const result=await walletService.getFundingReceipt(reference,scope);
    if(key!==contextKeyRef.current||request!==receiptRequest.current)return;
    setReceiptLoading(false);
    if(result.receipt)setSelectedReceipt(result.receipt);
    else setReceiptError(result.error||"Verified receipt unavailable");
  }


  const nav=(mobile=false)=><nav aria-label="Wallet sections" className={mobile?"oyi-mobile-module-tabs lg:hidden":undefined}>{SECTIONS.map(({key,label,Icon})=><button key={key} type="button" aria-current={view===key?"page":undefined} onClick={()=>{setView(key);setAskTarget(null);setSelectedServiceId(null);setSelectedPayment(null);setSelectedLedger(null);setQuery("");}} className={mobile?"oyi-mobile-module-tab":"oyi-security-section-link flex items-center gap-2"}><Icon size={16}/>{label}</button>)}</nav>;
  const sectionClass="rounded-[24px] border border-[var(--ois-line-100)] bg-[var(--ois-wash-35)] p-4";
  return (
    <PhysicalWorkspaceChrome view="Wallet" switchDisabled={funding||Boolean(amount)||Boolean(checkingReference)} sidebar={nav()}>
    <div className="oyi-security-shell"><ConsumerShell title="Wallet" hideStrip>
      <div className="oyi-living-page mx-auto w-full max-w-[860px] xl:max-w-[1100px] space-y-4 pb-24">
      {nav(true)}
      <header className="hidden lg:block"><h1 className="text-[25px] font-semibold tracking-tight">{SECTIONS.find(x=>x.key===view)?.label}</h1><p className="mt-1 text-xs text-[color:var(--ois-ink-550)]">{({overview:"Your balance and recent financial activity.",transactions:"Track funding and payment activity.",bills:"Manage estate charges and obligations.",utilities:"Manage your home’s essential services.",receipts:"Find verified payment evidence.",insights:"Understand your recorded financial activity."})[view]}</p></header>
      {view==="overview"?<>
      <section className="rounded-[26px] border border-[var(--ois-line-100)] bg-[var(--ois-wash-35)] p-5">
        <div className="text-[11px] uppercase tracking-[0.18em] text-[color:var(--ois-ink-400)]">Available balance</div>
        <div className="mt-1.5 text-[34px] font-semibold tracking-[-0.04em] text-[color:var(--ois-foreground)]">
          {loading ? (
            <span className="text-[color:var(--ois-ink-350)]">Loading…</span>
          ) : err ? (
            <span className="text-[19px] font-medium text-red-200">Balance unavailable</span>
          ) : balanceKnown ? (
            formatMoney(balance, currency)
          ) : (
            <span className="text-[color:var(--ois-ink-350)]">—</span>
          )}
        </div>

        <div id="wallet-mobile-funding" className="oyi-wallet-mobile-funding">
          <form aria-label="Fund wallet" onSubmit={e=>{e.preventDefault();void fund();}}>
            <div className="oyi-wallet-funding-presets" role="group" aria-label="Quick amounts">
              {quickAmounts.map(q=><button key={q} type="button" aria-pressed={safeNum(amount)===q} disabled={funding}
                onClick={()=>{setAmount(String(q));setFundError(null);}}>₦{q.toLocaleString("en-NG")}</button>)}
            </div>
            <div className="oyi-wallet-funding-entry">
              <label htmlFor="wallet-mobile-amount" className="oyi-visually-hidden">Funding amount in naira</label>
              <span aria-hidden="true">₦</span>
              <input id="wallet-mobile-amount" value={amount} placeholder="Amount" inputMode="decimal" disabled={funding}
                onChange={e=>{setAmount(e.target.value);setFundError(null);}}/>
              <button type="submit" disabled={funding || !amount.trim()}>{funding?"Starting…":"Fund"}</button>
            </div>
            {fundError ? <p role="alert" className="oyi-wallet-fund-error">{fundError}</p> : null}
          </form>
        </div>
        <div className="oyi-wallet-overview-summary mt-4 grid gap-3 sm:grid-cols-2">
          <button type="button" onClick={()=>setView("bills")} className="oyi-wallet-summary-row rounded-xl border border-[var(--ois-line-100)] p-3 text-left"><span className="oyi-wallet-summary-label block text-xs text-[color:var(--ois-ink-500)]">Estate obligations</span><span className="oyi-wallet-summary-value mt-1 block text-lg">{registry?.estate_fees?.enabled&&registry.estate_fees.outstanding!=null?formatMoney(registry.estate_fees.outstanding,currency):"Not reported"}</span><ChevronRight aria-hidden="true" className="oyi-wallet-summary-chevron" size={15}/></button>
          <button type="button" onClick={()=>setView("transactions")} className="oyi-wallet-summary-row rounded-xl border border-[var(--ois-line-100)] p-3 text-left"><span className="oyi-wallet-summary-label block text-xs text-[color:var(--ois-ink-500)]">Wallet activity</span><span className="oyi-wallet-summary-value mt-1 block text-lg">{ledgerError?"Unavailable":ledgerLoading?"Loading…":activityLedger.length+(ledgerMore?"+":"")+" loaded"}</span><ChevronRight aria-hidden="true" className="oyi-wallet-summary-chevron" size={15}/></button>
        </div>
      </section>

      {info && (
        <div className="rounded-2xl border border-cyan-500/20 bg-cyan-500/10 px-4 py-3 text-sm text-cyan-100">
          {info}
        </div>
      )}

      {err && (
        <div className="rounded-2xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-200">
          {err}
        </div>
      )}

      <section className="oyi-wallet-desktop-funding rounded-[24px] border border-[var(--ois-line-100)] bg-[var(--ois-wash-35)] p-4">
        <div>
          <div className="text-sm font-medium text-[color:var(--ois-foreground)]">Fund wallet</div>
          <div className="mt-1 text-xs text-[color:var(--ois-ink-400)]">
            Payments run securely through Paystack.
          </div>

          {/* Quick picks */}
          <div className="mt-4 flex flex-wrap gap-2">
            {quickAmounts.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => setAmount(String(q))}
                className="rounded-full px-3 py-2 text-xs bg-[var(--ois-wash-50)] border border-[var(--ois-line-100)] text-[color:var(--ois-ink-800)] hover:bg-[var(--ois-wash-100)] transition"
              >
                ₦{q.toLocaleString("en-NG")}
              </button>
            ))}
          </div>

          {/* Input + action */}
          <div className="mt-3 flex items-center gap-2 rounded-[18px] border border-[var(--ois-line-100)] bg-black/[0.16] px-3 py-2.5">
            <div className="text-xs text-[color:var(--ois-ink-400)] pl-1">₦</div>

            <input
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              inputMode="numeric"
              placeholder="Amount"
              className="flex-1 bg-transparent outline-none text-sm text-[color:var(--ois-foreground)] placeholder-[var(--ois-ink-300)]"
            />

            <button
              onClick={fund}
              disabled={funding || !amount}
              type="button"
              className="rounded-xl px-4 py-2 text-sm font-medium
                         bg-white text-black hover:opacity-90
                         disabled:opacity-30 disabled:cursor-not-allowed transition"
            >
              {funding ? "Starting…" : "Fund"}
            </button>
          </div>

          {fundError ? <p role="alert" className="oyi-wallet-fund-error mt-2 text-xs">{fundError}</p> : null}
          <div className="mt-3 text-[11px] text-[color:var(--ois-ink-350)]">
            Balance updates after secure provider confirmation and return to the wallet flow.
          </div>
        </div>
      </section>

      </>:null}
      {view==="overview"||view==="transactions"?<section className={sectionClass+(view==="overview"?" oyi-wallet-overview-activity":"")}>
        <div className="flex items-center justify-between gap-3"><div><h2 className="text-sm font-medium">Wallet activity</h2><p className="text-xs text-[color:var(--ois-ink-450)]">Recorded financial activity. Unfinished funding is managed separately.</p></div><button onClick={()=>void loadLedger()} disabled={ledgerLoading} className="text-xs text-sky-200">Refresh</button></div>
        {view==="transactions"?<input aria-label="Search wallet transactions" placeholder="Search loaded transactions" value={query} onChange={e=>setQuery(e.target.value)} className="mt-3 w-full rounded-xl border border-[var(--ois-line-100)] bg-black/20 p-2 text-sm"/>:null}
        {view==="transactions"?<div className="mt-3 flex flex-wrap gap-2">{["all","credit","debit"].map(d=><button key={d} type="button" aria-pressed={direction===d} onClick={()=>setDirection(d)} className={"rounded-full border border-[var(--ois-line-100)] px-3 py-2 text-xs "+(direction===d?"bg-sky-900/50 text-sky-200":"text-[color:var(--ois-ink-600)]")}>{d==="all"?"All":d==="credit"?"Credits":"Debits"}</button>)}</div>:null}
        {ledgerError?<p role="alert" className="mt-3 text-xs text-red-200">{ledgerError}</p>:ledgerLoading&&!ledger.length?<p className="mt-3 text-xs text-[color:var(--ois-ink-500)]">Loading wallet activity…</p>:activityLedger.length?<div className="mt-3 space-y-2">{(view==="overview"?activityLedger.slice(0,5):visibleLedger).map(p=><button type="button" key={p.id} onClick={()=>{setSelectedLedger(p);setPaymentNotice(null);setAskTarget(p.id);}} className="oyi-presence-row flex w-full items-center justify-between gap-3 rounded-[16px] px-3 py-3 text-left"><span className="min-w-0"><b className="block truncate text-xs font-medium">{p.description}</b><small className="text-[color:var(--ois-ink-450)]">{p.created_at?new Date(p.created_at).toLocaleDateString():"Date unavailable"} · {p.status}</small></span><span className={!settled(p.status)?"text-[color:var(--ois-ink-550)]":p.direction==="credit"?"text-emerald-300":"text-white"}>{settled(p.status)?(p.direction==="credit"?"+":p.direction==="debit"?"−":""):""}{formatMoney(p.amount,p.currency)}</span></button>)}</div>:<p className="mt-3 text-xs text-[color:var(--ois-ink-500)]">No wallet transactions reported.</p>}
        {view==="transactions"&&!ledgerError&&!ledgerLoading&&activityLedger.length>0&&!visibleLedger.length?<p className="mt-3 text-xs text-[color:var(--ois-ink-500)]">No matching loaded transactions.</p>:null}
        {view==="transactions"&&ledgerMore&&!ledgerError?<button disabled={ledgerLoading} onClick={()=>void loadLedger(true)} className="mt-3 rounded-xl border border-[var(--ois-line-100)] px-3 py-2 text-xs">{ledgerLoading?"Loading…":"Load more"}</button>:null}
        {attempts.length?<div className="mt-4 border-t border-[var(--ois-line-100)] pt-3"><button type="button" aria-expanded={showAttempts} onClick={()=>{setShowAttempts(v=>!v);if(showAttempts&&selectedLedger&&isFundingAttempt(selectedLedger)){setSelectedLedger(null);setAskTarget(null);}}} className="flex w-full items-center justify-between rounded-xl border border-[var(--ois-line-100)] px-3 py-2 text-left text-xs"><span>Funding attempts{openAttempts.length?` · ${openAttempts.length} awaiting confirmation`:""}</span><span className="text-sky-200">{showAttempts?"Hide":"View history"}</span></button>{showAttempts?<div className="mt-2 space-y-2"><p className="text-xs text-[color:var(--ois-ink-500)]">These attempts are not wallet credits. Closed attempts are retained for payment reconciliation only.</p>{attempts.map(p=><button key={p.id} type="button" onClick={()=>{setSelectedLedger(p);setPaymentNotice(null);setAskTarget(null);}} className="flex w-full items-center justify-between gap-2 rounded-xl border border-[var(--ois-line-100)] p-3 text-left text-xs"><span><span className="block">Wallet funding</span><span className="text-[color:var(--ois-ink-500)]">{p.status} · {p.created_at?new Date(p.created_at).toLocaleDateString():"Date unavailable"}</span></span><span className="text-[color:var(--ois-ink-600)]">{formatMoney(p.amount,p.currency)}</span></button>)}</div>:null}</div>:null}
        {selectedLedger?<div className="mt-3 rounded-xl border border-sky-300/20 p-3 text-xs space-y-2"><div className="flex justify-between"><b>{selectedLedger.description}</b><button onClick={()=>{setSelectedLedger(null);setAskTarget(null);}}>Close</button></div><p>{formatMoney(selectedLedger.amount,selectedLedger.currency)} · {selectedLedger.status}</p><p className="break-all text-[color:var(--ois-ink-550)]">Reference: {selectedLedger.reference||"Not reported"}</p>{selectedLedger.direction==="credit"&&/fund|top.?up/i.test(selectedLedger.type)?<div className="space-y-2">{settled(selectedLedger.status)?<button type="button" onClick={()=>void openReceipt(selectedLedger.reference)} disabled={receiptLoading} className="rounded-lg border border-[var(--ois-line-100)] px-3 py-2 text-sky-200">View verified receipt</button>:<><p className="text-[color:var(--ois-ink-550)]">{isClosedAttempt(selectedLedger)?"This attempt is closed and is not included in your wallet balance. You can start a new payment if you still wish to fund your wallet.":"Payment is not confirmed. Check its status before attempting another payment."}</p><button type="button" disabled={Boolean(checkingReference)} onClick={()=>void checkPayment(selectedLedger)} className="rounded-lg border border-sky-300/20 px-3 py-2 text-sky-200">{checkingReference?"Checking…":"Check payment status"}</button>{isClosedAttempt(selectedLedger)?<div className="flex flex-wrap gap-2"><button type="button" disabled={Boolean(checkingReference)} onClick={()=>{setSelectedLedger(null);setAskTarget(null);setShowAttempts(false);setPaymentNotice(null);}} className="rounded-lg border border-[var(--ois-line-100)] px-3 py-2">Dismiss attempt</button><button type="button" disabled={Boolean(checkingReference)} onClick={()=>{setAmount(String(selectedLedger.amount));setFundError(null);setSelectedLedger(null);setAskTarget(null);setShowAttempts(false);setView("overview");setInfo("Amount selected. Confirm Fund to start a new secure checkout.");}} className="rounded-lg border border-sky-300/20 px-3 py-2 text-sky-200">Start new payment</button></div>:null}</>}</div>:null}{paymentNotice?<p role="status" className="text-[color:var(--ois-ink-700)]">{paymentNotice}</p>:null}{askTarget?<p className="text-sky-200">Selected for Oyi</p>:null}</div>:null}
      </section>:null}
      {view==="utilities"||view==="bills"?<WalletServiceWorkflows key={view} section={view} selectedAccountId={selectedServiceId} onSelect={id=>{setSelectedServiceId(id);setAskTarget(null);}}/>:null}
      {view==="receipts"?<section className={sectionClass}>
        <h2 className="text-sm font-medium">Payment evidence</h2>
        <p className="mt-1 text-xs text-[color:var(--ois-ink-500)]">Select a recorded payment to inspect its details or retrieve a verified funding receipt.</p>
        <h3 className="mt-4 text-xs font-medium text-[color:var(--ois-ink-700)]">Wallet funding</h3>
        {ledgerError?<p className="mt-2 text-xs text-red-200">{ledgerError}</p>:ledgerLoading?<p className="mt-2 text-xs text-[color:var(--ois-ink-500)]">Loading funding records…</p>:fundingRows.length?fundingRows.map(p=><button key={p.id} type="button" disabled={receiptLoading} onClick={()=>void openReceipt(p.reference)} className="oyi-presence-row mt-2 flex w-full justify-between rounded-xl p-3 text-left text-sm"><span>{p.description}</span><span>{formatMoney(p.amount,p.currency)}</span></button>):<p className="mt-2 text-xs text-[color:var(--ois-ink-500)]">No eligible funding records in the loaded ledger.</p>}
        {ledgerMore?<button type="button" disabled={ledgerLoading} onClick={()=>void loadLedger(true)} className="mt-2 text-xs text-sky-200">Load more ledger records</button>:null}
        <h3 className="mt-4 text-xs font-medium text-[color:var(--ois-ink-700)]">Service payments</h3>
        {historyError?<p className="mt-2 text-xs text-red-200">{historyError}</p>:historyLoading?<p className="mt-2 text-xs text-[color:var(--ois-ink-500)]">Loading service payments…</p>:settledPayments.length?settledPayments.map(p=><button key={p.id} onClick={()=>setSelectedPayment(p)} className="oyi-presence-row mt-2 w-full rounded-xl px-3 py-2 text-left text-xs">{p.service_title||p.service_key} · {formatMoney(p.amount,currency)}</button>):<p className="mt-2 text-xs text-[color:var(--ois-ink-500)]">No completed service payments reported.</p>}
        <form className="mt-4 flex gap-2" onSubmit={e=>{e.preventDefault();void openReceipt(query.trim());}}><input aria-label="Funding reference" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Funding reference" className="min-w-0 flex-1 rounded-xl border border-[var(--ois-line-100)] bg-black/20 p-2 text-xs"/><button disabled={receiptLoading||!query.trim()} className="rounded-xl border border-[var(--ois-line-100)] px-3 text-xs">{receiptLoading?"Retrieving…":"Find receipt"}</button></form>
        {receiptError?<p role="alert" className="mt-2 text-xs text-red-200">{receiptError}</p>:null}
      </section>:null}
      {view==="insights"?<section className={sectionClass}>
        <h2 className="text-sm font-medium">Recorded wallet activity</h2><p className="mt-1 text-xs text-[color:var(--ois-ink-500)]">Settled entries in the loaded ledger, grouped by currency. Not a complete monthly statement.</p>
        {ledgerError?<p className="mt-3 text-xs text-red-200">{ledgerError}</p>:ledgerLoading?<p className="mt-3 text-xs text-[color:var(--ois-ink-500)]">Loading records…</p>:Object.keys(ledgerTotals).length?Object.entries(ledgerTotals).map(([unit,total])=><div key={unit} className="mt-3 grid grid-cols-2 gap-3"><div className="rounded-xl border border-[var(--ois-line-100)] p-3"><p className="text-xs text-[color:var(--ois-ink-500)]">Recorded credits</p><p className="mt-1 text-lg text-emerald-300">{formatMoney(total.credit,unit)}</p></div><div className="rounded-xl border border-[var(--ois-line-100)] p-3"><p className="text-xs text-[color:var(--ois-ink-500)]">Recorded debits</p><p className="mt-1 text-lg">{formatMoney(total.debit,unit)}</p></div></div>):<p className="mt-3 text-xs text-[color:var(--ois-ink-500)]">No settled ledger records loaded.</p>}
        {ledgerMore?<button type="button" disabled={ledgerLoading} onClick={()=>void loadLedger(true)} className="mt-3 text-xs text-sky-200">Load more records</button>:null}
        <h3 className="mt-5 text-sm font-medium">Service expenditure</h3><p className="mt-1 text-xs text-[color:var(--ois-ink-500)]">Up to 100 returned service payments, shown separately to avoid double-counting ledger debits.</p>
        {historyError?<p className="mt-2 text-xs text-red-200">{historyError}</p>:historyLoading?<p className="mt-2 text-xs text-[color:var(--ois-ink-500)]">Loading records…</p>:settledPayments.length?Object.entries(settledPayments.reduce<Record<string,number>>((totals,p)=>{const key=p.service_title||p.service_key;totals[key]=(totals[key]||0)+safeNum(p.amount);return totals;},{})).map(([label,total])=><div key={label} className="mt-2 flex justify-between rounded-xl border border-[var(--ois-line-100)] p-3 text-sm"><span>{label}</span><span>{formatMoney(total,currency)}</span></div>):<p className="mt-2 text-xs text-[color:var(--ois-ink-500)]">No completed service payments reported.</p>}
        <p className="mt-3 text-xs text-[color:var(--ois-ink-450)]">Ask Oyi for authorized financial explanations.</p>
      </section>:null}
      {selectedPayment ? (
        <div className="fixed inset-0 z-[125]">
          <button type="button" aria-label="Close transaction details" className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setSelectedPayment(null)} />
          <section className="absolute inset-x-4 bottom-[calc(16px+var(--sab))] mx-auto max-w-xl rounded-[26px] border border-[var(--ois-line-100)] bg-zinc-950 p-4 shadow-[0_24px_80px_rgba(0,0,0,0.55)]">
            <div className="text-[10px] uppercase tracking-[0.22em] text-sky-100/54">Wallet transaction</div>
            <h2 className="mt-1 text-lg font-semibold tracking-[-0.04em] text-[color:var(--ois-foreground)]">{selectedPayment.service_title || selectedPayment.service_key.replaceAll("_", " ")}</h2>
            <div className="mt-2 text-2xl font-semibold text-cyan-100">{formatMoney(selectedPayment.amount, currency)}</div>
            <div className="mt-3 rounded-2xl border border-[var(--ois-line-100)] bg-[var(--ois-wash-35)] p-3 text-xs text-[color:var(--ois-ink-580)]">
              <div>Reference: <span className="text-[color:var(--ois-ink-820)]">{selectedPayment.reference || "—"}</span></div>
              <div className="mt-1">Status: <span className="capitalize text-[color:var(--ois-ink-820)]">{selectedPayment.status || "recorded"}</span></div>
              <div className="mt-1">Date: <span className="text-[color:var(--ois-ink-820)]">{selectedPayment.created_at ? new Date(selectedPayment.created_at).toLocaleString() : "—"}</span></div>
            </div>
            <button type="button" onClick={()=>{setAskTarget(selectedPayment.id);setSelectedPayment(null);}} className="mt-3 w-full rounded-xl border border-sky-300/20 py-2 text-sm text-sky-200">Ask Oyi about this payment</button>
            <button type="button" onClick={() => setSelectedPayment(null)} className="mt-4 h-11 w-full rounded-full bg-white text-sm font-semibold text-black">Close</button>
          </section>
        </div>
      ) : null}
      {selectedReceipt ? (
        <div className="fixed inset-0 z-[126]">
          <button type="button" aria-label="Close receipt" className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setSelectedReceipt(null)} />
          <section className="absolute inset-x-4 bottom-[calc(16px+var(--sab))] mx-auto max-w-xl rounded-[26px] border border-[var(--ois-line-100)] bg-zinc-950 p-4 shadow-[0_24px_80px_rgba(0,0,0,0.55)]">
            <div className="text-[10px] uppercase tracking-[0.22em] text-sky-100/54">Wallet receipt</div>
            <h2 className="mt-1 text-lg font-semibold tracking-[-0.04em] text-[color:var(--ois-foreground)]">Funding confirmed</h2>
            <div className="mt-2 text-2xl font-semibold text-cyan-100">
              {formatMoney(Number(selectedReceipt.credited_amount || selectedReceipt.amount || 0), selectedReceipt.currency || currency)}
            </div>
            <div className="mt-3 rounded-2xl border border-[var(--ois-line-100)] bg-[var(--ois-wash-35)] p-3 text-xs text-[color:var(--ois-ink-580)]">
              <div>Reference: <span className="text-[color:var(--ois-ink-820)]">{selectedReceipt.transaction_reference || "—"}</span></div>
              <div className="mt-1">Provider ref: <span className="text-[color:var(--ois-ink-820)]">{selectedReceipt.provider_reference || "—"}</span></div>
              <div className="mt-1">Method: <span className="capitalize text-[color:var(--ois-ink-820)]">{selectedReceipt.payment_method || "card"}</span></div>
              <div className="mt-1">Paid at: <span className="text-[color:var(--ois-ink-820)]">{selectedReceipt.paid_at ? new Date(selectedReceipt.paid_at).toLocaleString() : "—"}</span></div>
            </div>
            <button type="button" onClick={() => setSelectedReceipt(null)} className="mt-4 h-11 w-full rounded-full bg-white text-sm font-semibold text-black">Close</button>
          </section>
        </div>
      ) : null}
      </div>
    </ConsumerShell>
    {contextReady&&scope.home_id?<OyiConversationWorkspace key={activeContext.contextKey+":"+view+":"+(askTarget||selectedServiceId||"all")} embedded embeddedModule="wallet" selectedTransactionId={askTarget} selectedServiceId={view==="utilities"||view==="bills"?selectedServiceId:null}/>:null}</div>
    </PhysicalWorkspaceChrome>
  );
}
