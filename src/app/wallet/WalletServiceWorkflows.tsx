"use client";

import { type Ref, useCallback, useEffect, useMemo, useRef, useState } from "react";
import useActiveContext from "@/hooks/useActiveContext";
import { getSocket } from "@/services/socket";
import { servicesService, type ElectricityQuote, type HomeServiceRegistry, type ServiceAccount, type ServiceConfig, type ServiceKey, type ServicePayment } from "@/services/servicesService";
import { FiChevronRight, FiCreditCard, FiDroplet, FiTool, FiWifi, FiZap, FiBatteryCharging } from "react-icons/fi";

const SERVICE_CARDS: Array<{
  key: string;
  title: string;
  subtitle: string;
  icon: any;
  domain: "Electricity" | "Water" | "Internet" | "Gas" | "Generator" | "Solar / Battery" | "Estate Fees";
  cta: string;
  transactionType?: string;
  serviceKeys: ServiceKey[];
}> = [
  { key: "electricity", title: "Electricity", subtitle: "", icon: FiZap, domain: "Electricity", cta: "Buy Electricity", transactionType: "electricity_purchase", serviceKeys: ["utility_token"] },
  { key: "water", title: "Water", subtitle: "", icon: FiDroplet, domain: "Water", cta: "Buy Water", transactionType: "issue_report", serviceKeys: ["water_service"] },
  { key: "internet", title: "Internet", subtitle: "", icon: FiWifi, domain: "Internet", cta: "Renew Plan", transactionType: "internet_renewal", serviceKeys: ["internet_service"] },
  { key: "gas", title: "Gas", subtitle: "", icon: FiTool, domain: "Gas", cta: "Buy Gas", transactionType: "gas_order", serviceKeys: ["gas_service"] },
  { key: "generator", title: "Generator", subtitle: "", icon: FiZap, domain: "Generator", cta: "View generator", serviceKeys: ["generator_recovery"] },
  { key: "solar_battery", title: "Solar / Battery", subtitle: "", icon: FiBatteryCharging, domain: "Solar / Battery", cta: "View energy", serviceKeys: ["solar_battery_service"] },
  { key: "estate_fees", title: "Service Fees", subtitle: "", icon: FiCreditCard, domain: "Estate Fees", cta: "View Bills", transactionType: "estate_fee", serviceKeys: ["service_charge", "other_facility_fees"] },
];

const DOMAIN_FILTERS = ["All", "Electricity", "Water", "Internet", "Gas", "Generator", "Solar / Battery", "Estate Fees"] as const;
const FILTER_LABELS: Record<(typeof DOMAIN_FILTERS)[number], string> = {
  All: "All",
  Electricity: "Electricity",
  Water: "Water",
  Internet: "Internet",
  Gas: "Gas",
  Generator: "Generator",
  "Solar / Battery": "Solar / Battery",
  "Estate Fees": "Fees",
};

function toNaira(amount?: number | null) {
  if (amount == null || !Number.isFinite(Number(amount))) return "Awaiting source";
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 2 }).format(Number(amount));
}

function dateText(value?: string | null) {
  if (!value) return "No recent activity";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "No recent activity"
    : date.toLocaleString([], { month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function toneFor(value?: string | null) {
  const text = String(value || "").toLowerCase();
  if (/ready|active|available|stable|online/.test(text)) return "text-emerald-200 border-emerald-300/20 bg-emerald-400/10";
  if (/issue|failed|warning|blocked|degraded|setup/.test(text)) return "text-amber-200 border-amber-300/20 bg-amber-400/10";
  if (/unsupported|offline|unavailable/.test(text)) return "text-rose-200 border-rose-300/20 bg-rose-400/10";
  return "text-[color:var(--ois-ink-780)] border-[var(--ois-line-100)] bg-[var(--ois-wash-60)]";
}

function registryEntryFor(serviceKey: ServiceKey, registry: HomeServiceRegistry | null) {
  if (!registry) return null;
  if (serviceKey === "utility_token") return registry.electricity;
  if (serviceKey === "water_service") return registry.water;
  if (serviceKey === "gas_service") return registry.gas;
  if (serviceKey === "internet_service" || serviceKey === "fiber_internet") return registry.internet;
  if (serviceKey === "generator_recovery") return registry.generator_recovery;
  if (serviceKey === "solar_battery_service") return registry.solar_battery;
  if (serviceKey === "service_charge") return registry.estate_fees;
  if (serviceKey === "other_facility_fees") return registry.facility_services;
  return null;
}

function compositeRegistryEntry(serviceKeys: ServiceKey[], registry: HomeServiceRegistry | null) {
  return serviceKeys.map((key) => registryEntryFor(key, registry)).find(Boolean) || null;
}

function accountMapFor(accounts: ServiceAccount[]) {
  return new Map(accounts.map((account) => [account.service_key, account]));
}

function fullIdentifier(value?: string | null) {
  return String(value || "").trim();
}

function looksLikeInternalId(value?: string | null) {
  const text = String(value || "").trim();
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(text);
}

// Consumer must never show a permanently dead button with no explanation
// (Facility <-> Consumer Utilities acceptance, Part E). These map the
// backend's honest, machine-readable unavailable_reason onto the exact
// vocabulary asked for: Setup required / Provider unavailable / Coming
// soon -- never a fabricated "Buy" action for a type with no execution
// path.
const UNAVAILABLE_REASON_LABELS: Record<string, string> = {
  service_disabled: "Unavailable",
  setup_required: "Setup required",
  tariff_not_configured: "Setup required",
  meter_not_linked: "Setup required",
  resident_purchases_disabled: "Unavailable",
  provider_not_configured: "Provider unavailable",
  provider_not_integrated: "Provider unavailable",
  amount_below_minimum: "Enter a valid amount",
  amount_above_maximum: "Enter a valid amount",
};

function pricingRateText(pricing: any): string {
  if (!pricing) return "";
  if (pricing.pricing_type === "subscription") {
    const plan = pricing.plans?.[0];
    return plan ? `From ${toNaira(Number(plan.rate_amount))}/${plan.billing_frequency || "cycle"}` : "";
  }
  if (pricing.rate_amount == null) return "";
  const unit = pricing.unit_name ? `/${pricing.unit_name}` : pricing.billing_frequency ? `/${pricing.billing_frequency}` : "";
  return `${toNaira(Number(pricing.rate_amount))}${unit}`;
}

function residentState(entry: any, account?: ServiceAccount | null) {
  const provisioned = String(entry?.provisioning_status || "").toLowerCase() === "provisioned" || Boolean(account?.linked || entry?.linked || account?.identifier || account?.meter_number || account?.account_number || entry?.meter_id || entry?.account_id);
  const available = String(entry?.transaction_availability || "").toLowerCase();
  const provider = String(entry?.provider_status || "").toLowerCase();
  if (!provisioned) return { label: "Not connected", tone: "text-[color:var(--ois-ink-620)] border-[var(--ois-line-100)] bg-[var(--ois-wash-50)]" };
  if (available === "available") return { label: "Active", tone: "text-emerald-200 border-emerald-300/20 bg-emerald-400/10" };
  if (provider === "unavailable" || available === "temporarily_unavailable") return { label: "Connected", tone: "text-sky-200 border-sky-300/20 bg-sky-400/10" };
  return { label: "Connected", tone: "text-sky-200 border-sky-300/20 bg-sky-400/10" };
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-[var(--ois-line-80)] bg-[var(--ois-wash-30)] px-3 py-2.5">
      <div className="text-[10px] uppercase tracking-[0.18em] text-[color:var(--ois-ink-360)]">{label}</div>
      <div className="mt-1 text-[13px] text-[color:var(--ois-ink-860)]">{value || "Awaiting setup"}</div>
    </div>
  );
}

function frontDetailsFor(item: (typeof SERVICE_CARDS)[number], account?: ServiceAccount | null, registry?: HomeServiceRegistry | null, latestPayment?: ServicePayment | null) {
  const entry = compositeRegistryEntry(item.serviceKeys, registry || null) as any;
  const identifier = account?.identifier || account?.meter_number || account?.account_number || entry?.meter_id || entry?.account_id || null;
  const state = residentState(entry, account);
  const safeIdentifier = looksLikeInternalId(identifier) ? "" : fullIdentifier(identifier);
  const latestUnits = latestPayment?.computed_units != null
    ? ` · ${Number(latestPayment.computed_units).toLocaleString(undefined, { maximumFractionDigits: 2 })} ${latestPayment.unit_name || "kWh"}`
    : "";
  const latest = latestPayment ? `Last purchase: ${toNaira(latestPayment.amount)}${latestUnits}` : "";

  const rateText = pricingRateText(entry?.pricing);

  if (item.key === "electricity") {
    return {
      primary: safeIdentifier || "Meter not connected",
      secondary: latest || rateText,
      status: state.label,
      tone: state.tone,
    };
  }

  if (item.key === "water") {
    return {
      primary: safeIdentifier ? `Meter ${safeIdentifier}` : "Managed by your facility",
      secondary: rateText,
      status: state.label,
      tone: state.tone,
    };
  }

  if (item.key === "internet") {
    return {
      primary: account?.plan || entry?.plan || safeIdentifier || "Home internet",
      secondary: rateText,
      status: state.label,
      tone: state.tone,
    };
  }

  if (item.key === "gas") {
    return {
      primary: safeIdentifier ? `Account ${safeIdentifier}` : "Account not connected",
      secondary: rateText,
      status: state.label,
      tone: state.tone,
    };
  }

  if (item.key === "generator" || item.key === "solar_battery") return {primary: safeIdentifier || "Account not linked", secondary: rateText, status: state.label, tone: state.tone};
  return {
    primary: registry?.estate_fees?.outstanding == null ? "Outstanding not reported" : registry.estate_fees.outstanding ? `Outstanding ${toNaira(Number(registry.estate_fees.outstanding || 0))}` : "No balance due",
    secondary: latestPayment ? `Last activity ${dateText(latestPayment.created_at)}` : rateText,
    status: state.label,
    tone: state.tone,
  };
}

function GroupedServiceCard({
  item,
  account,
  registry,
  latestPayment,
  busy,
  onAction,
  onSelect,
  selectedAccountId,
  actionRef,
}: {
  item: (typeof SERVICE_CARDS)[number];
  account?: ServiceAccount | null;
  registry: HomeServiceRegistry | null;
  latestPayment?: ServicePayment | null;
  busy?: boolean;
  onAction: () => void;
  onSelect: (id: string | null) => void;
  selectedAccountId: string | null;
  actionRef?: Ref<HTMLButtonElement>;
}) {
  const Icon = item.icon;
  const front = frontDetailsFor(item, account, registry, latestPayment);
  const entry = compositeRegistryEntry(item.serviceKeys, registry || null) as any;
  const state = residentState(entry, account);
  const provisioned = state.label !== "Not connected";
  // Electricity (vending) and Service Charge (a straight wallet debit,
  // no external provider needed) are the two service types with a real
  // Consumer-side execution path today. This list reflects actual
  // frontend capability -- it is deliberately combined with the
  // backend's own transaction_availability signal below, not used
  // instead of it, so neither side can claim an action is ready on its
  // own.
  const hasImplementedAction = item.key === "electricity" || item.key === "estate_fees";
  const canTransact = hasImplementedAction && state.label === "Active";
  const actionEnabled = canTransact;
  const unavailableReason = entry?.unavailable_reason ? UNAVAILABLE_REASON_LABELS[entry.unavailable_reason] : null;
  // One authoritative status, resolved the same way regardless of whether
  // it lands in the pill or explains a tap — a resident must never see
  // "Connected" and "Setup required" presented as if they were two
  // different facts about the same card.
  const statusLabel = actionEnabled
    ? "Connected"
    : hasImplementedAction && unavailableReason
      ? unavailableReason
      : !provisioned
        ? "Not connected"
        : hasImplementedAction
          ? "Unavailable"
          : "Coming soon";
  const reasonDetails: Record<string,string> = {
    service_disabled: "Your facility has disabled this service.",
    setup_required: "Your facility must complete the payment configuration.",
    tariff_not_configured: "Your facility has not configured a tariff.",
    meter_not_linked: "A valid meter must be linked before purchasing.",
    resident_purchases_disabled: "Your facility has not enabled resident purchases.",
    provider_not_configured: "Your facility must configure a payment provider.",
    provider_not_integrated: "The payment provider is not integrated.",
  };
  const explanation = hasImplementedAction
    ? (reasonDetails[String(entry?.unavailable_reason || "")] || `${item.title}: ${statusLabel.toLowerCase()}. Contact your facility for payment availability.`)
    : `${item.title} payments are not available in Consumer yet.`;

  const [expanded,setExpanded]=useState(false);
  const isFees=item.key==="estate_fees";
  const [detailTab,setDetailTab]=useState<"account"|"usage"|"history">("account");
  return (
    <article className="min-w-0 rounded-[20px] border border-[var(--ois-line-100)] bg-[var(--ois-wash-35)] p-4">
      <div className="flex items-start gap-3">
        <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-sky-400/10 text-sky-200"><Icon className="h-5 w-5"/></div>
        <div className="min-w-0 flex-1"><h2 className="text-sm font-semibold">{item.title}</h2><p className="mt-1 break-words text-xs text-[color:var(--ois-ink-550)]">{entry?.provider || "Provider not reported"}</p></div>
        <span className={`rounded-full border px-2 py-1 text-[10px] ${toneFor(entry?.status)}`}>{String(entry?.status || "Not reported").replaceAll("_"," ")}</span>
      </div>
      {!isFees?<p className="mt-3 break-all text-xs text-[color:var(--ois-ink-750)]">{front.primary}</p>:null}
      <div className="mt-3 grid grid-cols-2 gap-2 border-t border-[var(--ois-line-100)] pt-3">
        <div><p className="text-[11px] text-[color:var(--ois-ink-450)]">{isFees?"Outstanding":"Account balance"}</p><p className="mt-1 text-sm">{(isFees?entry?.outstanding:entry?.balance)==null?"Not reported":toNaira(isFees?entry.outstanding:entry.balance)}</p></div>
        <div><p className="text-[11px] text-[color:var(--ois-ink-450)]">Last payment</p><p className="mt-1 text-sm">{entry?.last_payment_at?dateText(entry.last_payment_at):"Not reported"}</p></div>
      </div>
      <p className="mt-3 text-xs text-[color:var(--ois-ink-600)]">Payments: <span className={actionEnabled?"text-emerald-200":"text-amber-100/80"}>{actionEnabled?"Available":statusLabel}</span></p>
      <button type="button" onClick={()=>{setExpanded(!expanded);if(!expanded)onSelect(account?.id||null);else if(selectedAccountId===account?.id)onSelect(null);}} aria-expanded={expanded} className="mt-3 flex w-full items-center justify-between rounded-xl border border-sky-300/15 bg-sky-400/5 px-3 py-2 text-xs text-sky-200">{expanded?"Hide details":`View ${item.title.toLowerCase()}`}<FiChevronRight className={expanded?"rotate-90":""}/></button>
      {expanded?<div className="mt-3 space-y-3 border-t border-[var(--ois-line-100)] pt-3">
        {account?.id?<button type="button" onClick={()=>onSelect(account.id)} aria-pressed={selectedAccountId===account.id} className="text-xs text-sky-200">{selectedAccountId===account.id?"Selected for Oyi":"Ask Oyi about this service"}</button>:null}
        <div className="flex flex-wrap gap-2">{(["account","usage","history"] as const).filter(tab=>!isFees||tab!=="usage").map(tab=><button key={tab} type="button" onClick={()=>setDetailTab(tab)} className={`rounded-full px-3 py-1 text-xs capitalize ${detailTab===tab?"bg-sky-400/15 text-sky-200":"text-[color:var(--ois-ink-550)]"}`}>{tab}</button>)}</div>
        {detailTab==="account"?<><Field label="Account" value={front.primary}/><Field label="Tariff / plan" value={pricingRateText(entry?.pricing)||entry?.plan||"Not reported"}/>{isFees?<Field label="Due date" value={entry?.due_date||"Not reported"}/>:null}<p className="text-xs text-[color:var(--ois-ink-550)]">{actionEnabled?"Payment workflow available.":explanation}</p><button ref={actionRef} disabled={busy||!actionEnabled} type="button" onClick={onAction} className="w-full rounded-xl bg-white px-3 py-2 text-sm font-medium text-black disabled:bg-[var(--ois-wash-50)] disabled:text-[color:var(--ois-ink-400)]">{item.cta}</button></>:detailTab==="usage"?<p className="text-xs text-[color:var(--ois-ink-550)]">No verified consumption readings are available in this view.</p>:<p className="text-xs text-[color:var(--ois-ink-550)]">{latestPayment?`Latest recorded activity: ${toNaira(latestPayment.amount)} · ${dateText(latestPayment.created_at)} · ${latestPayment.status}`:"No service activity recorded."}</p>}
      </div>:null}
    </article>
  );

}

export default function WalletServiceWorkflows({ section, onSelect, selectedAccountId }: { section: "utilities" | "bills"; onSelect:(id:string|null)=>void; selectedAccountId:string|null }) {
  const activeContext = useActiveContext();
  const { estate_id: estateId } = activeContext;
  const contextReady = activeContext.ready;
  const [registry, setRegistry] = useState<HomeServiceRegistry | null>(null);
  const [accounts, setAccounts] = useState<ServiceAccount[]>([]);
  const [history, setHistory] = useState<ServicePayment[]>([]);
  const [configs, setConfigs] = useState<Partial<Record<ServiceKey, ServiceConfig>>>({});
  const [busyKey] = useState<string | null>(null);
  const [activeFilter, setActiveFilter] = useState<(typeof DOMAIN_FILTERS)[number]>("All");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [inlineNotice, setInlineNotice] = useState<string | null>(null);
  const [purchaseOpen, setPurchaseOpen] = useState(false);
  const [purchaseAmount, setPurchaseAmount] = useState("");
  const [purchaseQuote, setPurchaseQuote] = useState<ElectricityQuote | null>(null);
  const [purchaseResult, setPurchaseResult] = useState<any>(null);
  const [purchaseStep, setPurchaseStep] = useState<"amount" | "review" | "processing" | "success" | "reconciliation">("amount");
  const [purchaseError, setPurchaseError] = useState<string | null>(null);
  const [feeDialogOpen, setFeeDialogOpen] = useState(false);
  const [feeAmount, setFeeAmount] = useState("");
  const [feeBusy, setFeeBusy] = useState(false);
  const [feeError, setFeeError] = useState<string | null>(null);
  const requestSeqRef = useRef(0);
  const unresolvedElectricityRef = useRef(new Map<string, string>());
  const confirmingElectricityRef = useRef(new Set<string>());
  const amountInputRef = useRef<HTMLInputElement | null>(null);
  const electricityActionRef = useRef<HTMLButtonElement | null>(null);
  const feeAmountInputRef = useRef<HTMLInputElement | null>(null);
  const feeActionRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    requestSeqRef.current += 1;
    setRegistry(null);
    setAccounts([]);
    setHistory([]);
    setConfigs({});
    setMessage(null);
    setError(null);
    setErrorCode(null);
    setInlineNotice(null);
    setPurchaseOpen(false);
    setPurchaseAmount("");
    setPurchaseQuote(null);
    setPurchaseResult(null);
    setPurchaseStep("amount");
    setPurchaseError(null);
    setFeeDialogOpen(false);
    setFeeAmount("");
    setFeeBusy(false);
    setFeeError(null);
  }, [activeContext.contextKey]);

  useEffect(() => {
    if (typeof document === "undefined" || !(purchaseOpen || feeDialogOpen)) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [purchaseOpen, feeDialogOpen]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!contextReady || !estateId) return;
      const requestSeq = requestSeqRef.current;
      const [registryResult, accountsResult, historyRows, configResult] = await Promise.all([
        servicesService.homeRegistry({ estate_id: estateId, home_id: activeContext.home_id || undefined }),
        servicesService.myAccounts({ estate_id: estateId, home_id: activeContext.home_id || undefined }),
        servicesService.history({ estate_id: estateId || undefined, home_id: activeContext.home_id || undefined, limit: 40 }),
        servicesService.configs({ estate_id: estateId }),
      ]);
      if (cancelled || requestSeq !== requestSeqRef.current) return;
      const primaryErrors = [
        (registryResult as any)?.error,
        (accountsResult as any)?.error,
      ].filter(Boolean);
      const secondaryErrors = [(historyRows as any)?.error, (configResult as any)?.error].filter(Boolean);
      if (!registryResult?.error) setRegistry(registryResult as HomeServiceRegistry);
      if (!accountsResult?.error) setAccounts(accountsResult.accounts || []);
      setHistory(Array.isArray(historyRows) ? historyRows : []);
      if (!(configResult as any)?.error) {
        const nextConfigs = Object.fromEntries((configResult.configs || []).map((config: ServiceConfig) => [config.service_key, config])) as Partial<Record<ServiceKey, ServiceConfig>>;
        setConfigs(nextConfigs);
      }
      if (primaryErrors.length) {
        setError("Service account workflows are temporarily unavailable. Try again.");
        setErrorCode(String((registryResult as any)?.code || (accountsResult as any)?.code || "service_load_failed"));
      } else {
        setError(null);
        setErrorCode(secondaryErrors.length ? String((historyRows as any)?.code || (configResult as any)?.code || "secondary_service_data_unavailable") : null);
        setInlineNotice(secondaryErrors.length ? "Some recent activity could not be loaded. Your service cards are still available." : null);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [contextReady, estateId, activeContext.home_id, activeContext.contextKey]);

  useEffect(() => {
    if (!contextReady || !estateId || !activeContext.home_id) return;
    const socket = getSocket();
    if (!socket) return;
    const refresh = () => {
      const requestSeq = requestSeqRef.current;
      void servicesService.homeRegistry({ estate_id: estateId, home_id: activeContext.home_id || undefined }).then((result: any) => {
        if (requestSeq !== requestSeqRef.current) return;
	        if (!result?.error) setRegistry(result as HomeServiceRegistry);
	        else setError(String(result.error));
	      });
      void servicesService.myAccounts({ estate_id: estateId, home_id: activeContext.home_id || undefined }).then((result: any) => {
        if (requestSeq !== requestSeqRef.current) return;
	        if (!result?.error) setAccounts(result.accounts || []);
	        else setError(String(result.error));
	      });
      void servicesService.history({ estate_id: estateId || undefined, home_id: activeContext.home_id || undefined, limit: 40 }).then((rows: any) => {
        if (requestSeq !== requestSeqRef.current) return;
	        if (Array.isArray(rows)) {
	          setHistory(rows);
	          setInlineNotice(null);
	        } else if (rows?.error) {
	          setInlineNotice("Recent service activity could not be refreshed.");
	        }
	      });
    };
    socket.emit("subscribe:estate", estateId);
    socket.emit("subscribe:home", activeContext.home_id);
    ["service.updated", "service.transaction.initiated", "service.transaction.failed", "service.issue.reported", "wallet.service_payment.updated", "home.service_registry.updated"].forEach((event) => socket.on(event, refresh));
    return () => ["service.updated", "service.transaction.initiated", "service.transaction.failed", "service.issue.reported", "wallet.service_payment.updated", "home.service_registry.updated"].forEach((event) => socket.off(event, refresh));
  }, [contextReady, estateId, activeContext.home_id, activeContext.contextKey]);

  const accountMap = useMemo(() => accountMapFor(accounts), [accounts]);
  const accountForCard = useCallback((item: (typeof SERVICE_CARDS)[number]) => {
    return item.serviceKeys.map((key) => accountMap.get(key) || null).find(Boolean) || null;
  }, [accountMap]);
  const latestByKey = useMemo(() => {
    const map = new Map<ServiceKey, ServicePayment>();
    for (const row of history) {
      if (!map.has(row.service_key)) map.set(row.service_key, row);
    }
    return map;
  }, [history]);
  const latestPaymentForCard = useCallback((item: (typeof SERVICE_CARDS)[number]) => {
    return item.serviceKeys.map((key) => latestByKey.get(key) || null).find(Boolean) || null;
  }, [latestByKey]);

  const isProvisioned = useCallback((item: (typeof SERVICE_CARDS)[number]) => {
    const account = accountForCard(item);
    const entry = compositeRegistryEntry(item.serviceKeys, registry) as any;
    return Boolean(account?.linked || account?.identifier || account?.meter_number || account?.account_number || entry?.linked || entry?.meter_id || entry?.account_id);
  }, [accountForCard, registry]);

  const sectionCards = SERVICE_CARDS.filter(item => section === "bills" ? item.key === "estate_fees" : item.key !== "estate_fees");
  const serviceSummary = `${sectionCards.length} ${sectionCards.length===1?"service":"services"} · ${sectionCards.filter((item) => isProvisioned(item)).length} linked`;

  const groupedSections = useMemo(() => {
    return DOMAIN_FILTERS.filter((item) => item !== "All")
      .filter((domain) => section === "bills" ? domain === "Estate Fees" : domain !== "Estate Fees")
      .filter((domain) => section === "bills" || activeFilter === "All" || activeFilter === domain)
      .map((domain) => ({
        title: domain,
        cards: SERVICE_CARDS.filter((item) => item.domain === domain),
      }));
  }, [activeFilter, section]);

  async function handleCardAction(item: (typeof SERVICE_CARDS)[number]) {
    if (item.key === "electricity") {
      const unresolved = unresolvedElectricityRef.current.get(activeContext.contextKey);
      if (unresolved) {
        setPurchaseError(unresolved);
        setPurchaseStep("reconciliation");
        setPurchaseOpen(true);
        return;
      }
      const configAmount = configs.utility_token?.suggested_amount;
      setPurchaseAmount(configAmount ? String(configAmount) : "");
      setPurchaseQuote(null);
      setPurchaseResult(null);
      setPurchaseError(null);
      setPurchaseStep("amount");
      setPurchaseOpen(true);
      window.setTimeout(() => amountInputRef.current?.focus({ preventScroll: true }), 120);
      return;
    }
    if (item.key === "estate_fees") {
      const outstanding = Number(registry?.estate_fees?.outstanding || 0);
      const rate = registry?.estate_fees?.pricing && registry.estate_fees.pricing.pricing_type !== "subscription" ? Number(registry.estate_fees.pricing.rate_amount || 0) : 0;
      setFeeAmount(outstanding > 0 ? String(outstanding) : rate > 0 ? String(rate) : "");
      setFeeError(null);
        setFeeDialogOpen(true);
      window.setTimeout(() => feeAmountInputRef.current?.focus({ preventScroll: true }), 120);
      return;
    }
    setMessage(`${item.title} is managed by your facility for now.`);
  }

  function closeFeeDialog() {
    setFeeDialogOpen(false);
    window.setTimeout(() => feeActionRef.current?.focus({ preventScroll: true }), 80);
  }

  async function payServiceCharge() {
    const account = accountForCard(SERVICE_CARDS.find((item) => item.key === "estate_fees")!);
    const amount = Number(feeAmount);
    setFeeError(null);
    if (!Number.isFinite(amount) || amount < 100) {
      setFeeError("Enter an amount of at least ₦100.");
      return;
    }
    const accountRef = account?.identifier || account?.account_number || registry?.estate_fees?.account_id || activeContext.home_id || "";
    if (!accountRef) {
      setFeeError("This home's service charge account is not linked yet.");
      return;
    }
    setFeeBusy(true);
    const result: any = await servicesService.pay({
      service_key: "service_charge",
      amount,
      account_ref: String(accountRef),
      idempotency_key: `${activeContext.contextKey}:service_charge:${amount}:${Date.now()}`,
    });
    setFeeBusy(false);
    if (result?.error) {
      setFeeError(result.error || "This payment could not be completed. Your wallet has not been charged.");
      return;
    }
    setMessage(result?.idempotent ? "This payment was already recorded." : "Service charge payment completed.");
    setFeeDialogOpen(false);
    void servicesService.history({ estate_id: estateId || undefined, home_id: activeContext.home_id || undefined, limit: 40 }).then((rows: any) => {
      if (Array.isArray(rows)) setHistory(rows);
    });
    const requestSeq = requestSeqRef.current;
    void servicesService.homeRegistry({ estate_id: estateId || undefined, home_id: activeContext.home_id || undefined }).then((result: any) => {
      if (requestSeq !== requestSeqRef.current) return;
      if (!result?.error) setRegistry(result as HomeServiceRegistry);
    });
  }

  function closePurchaseDialog() {
    setPurchaseOpen(false);
    window.setTimeout(() => electricityActionRef.current?.focus({ preventScroll: true }), 80);
  }

  async function reviewElectricityPurchase() {
    const account = accountForCard(SERVICE_CARDS[0]);
    const amount = Number(purchaseAmount);
    setPurchaseError(null);
    if (!Number.isFinite(amount) || amount <= 0) {
      setPurchaseError("Enter an amount to buy electricity.");
      return;
    }
    setPurchaseStep("processing");
    const result: any = await servicesService.quoteElectricityPurchase({
      amount,
      meter_id: account?.meter_number || account?.identifier || undefined,
      account_ref: account?.account_number || account?.identifier || undefined,
      estate_id: estateId || undefined,
      home_id: activeContext.home_id || undefined,
    });
    if (result?.error || !result?.quote) {
      setPurchaseError(result?.error || "Electricity purchase is temporarily unavailable.");
      setPurchaseStep("amount");
      return;
    }
    setPurchaseQuote(result.quote);
    setPurchaseStep("review");
  }

  const electricityConfig = configs.utility_token;
  const quickAmounts = useMemo(() => {
    const suggested = Number(electricityConfig?.suggested_amount || 0);
    const values = [suggested, 1000, 2000, 5000, 10000].filter((value) => Number.isFinite(value) && value > 0);
    return Array.from(new Set(values)).slice(0, 4);
  }, [electricityConfig?.suggested_amount]);

  const electricityPricingPlan = useMemo(
    () => electricityConfig?.pricing_plans?.find((plan) => plan.pricing_type !== "subscription") || null,
    [electricityConfig?.pricing_plans]
  );
  const estimatedUnits = useMemo(() => {
    const amount = Number(purchaseAmount);
    const tariff = Number(electricityPricingPlan?.rate_amount ?? electricityConfig?.unit_cost ?? 0);
    if (!Number.isFinite(amount) || amount <= 0 || !Number.isFinite(tariff) || tariff <= 0) return null;
    return amount / tariff;
  }, [purchaseAmount, electricityPricingPlan, electricityConfig?.unit_cost]);

  async function confirmElectricityPurchase() {
    const scopeKey = activeContext.contextKey;
    if (!purchaseQuote || confirmingElectricityRef.current.has(scopeKey) || unresolvedElectricityRef.current.has(scopeKey)) return;
    const requestSeq = requestSeqRef.current;
    confirmingElectricityRef.current.add(scopeKey);
    setPurchaseError(null);
    setPurchaseStep("processing");
    try {
      const result: any = await servicesService.confirmElectricityPurchase({
        amount: Number(purchaseQuote.amount),
        meter_id: purchaseQuote.meter?.meter_id || undefined,
        account_ref: purchaseQuote.meter?.account_ref || undefined,
        estate_id: estateId || undefined,
        home_id: activeContext.home_id || undefined,
        idempotency_key: `${scopeKey}:electricity:${purchaseQuote.quote_id}`,
      });
      if (result?.ok !== true || !result?.receipt) {
        const detail = result?.error || "We couldn’t verify your electricity receipt. Check wallet activity or contact support before retrying.";
        const requiresReconciliation = result?.wallet_charged !== false;
        if (requiresReconciliation) unresolvedElectricityRef.current.set(scopeKey, detail);
        if (requestSeq !== requestSeqRef.current) return;
        setPurchaseError(detail);
        setPurchaseStep(requiresReconciliation ? "reconciliation" : "review");
        return;
      }
      if (requestSeq !== requestSeqRef.current) return;
      setPurchaseResult(result);
      setPurchaseStep("success");
      setMessage(result.message || "Electricity purchase completed.");
      void servicesService.history({ estate_id: estateId || undefined, home_id: activeContext.home_id || undefined, limit: 40 }).then((rows: any) => {
        if (requestSeq === requestSeqRef.current && Array.isArray(rows)) setHistory(rows);
      });
    } finally {
      confirmingElectricityRef.current.delete(scopeKey);
    }
  }

  return (
    <>
      <div className="space-y-3 pb-8">
        {error ? (
          <div className="rounded-2xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-200">
            <div>{error}</div>
            {errorCode ? <div className="mt-1 text-[11px] text-red-100/65">Support code: {errorCode}</div> : null}
          </div>
        ) : null}
        {message ? <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-100">{message}</div> : null}
        {inlineNotice && !error ? <div className="rounded-2xl border border-[var(--ois-line-100)] bg-[var(--ois-wash-40)] px-4 py-3 text-xs text-[color:var(--ois-ink-620)]">{inlineNotice}</div> : null}
        <div className="px-0.5 text-[12px] font-medium text-[color:var(--ois-ink-460)]">{serviceSummary}</div>

        <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {(section === "bills" ? [] : DOMAIN_FILTERS.filter(filter => filter !== "Estate Fees")).map((filter) => (
            <button
              key={filter}
              type="button"
              onClick={() => setActiveFilter(filter)}
              className={`rounded-full border px-3 py-1.5 text-[11px] font-medium transition ${activeFilter === filter ? "border-[var(--ois-line-180)] bg-[var(--ois-wash-90)] text-white" : "border-[var(--ois-line-80)] bg-[var(--ois-wash-30)] text-[color:var(--ois-ink-600)]"}`}
            >
              {FILTER_LABELS[filter]}
            </button>
          ))}
        </div>

        {error && !registry && !accounts.length ? (
          <section className="rounded-[24px] border border-[var(--ois-line-100)] bg-[var(--ois-wash-30)] p-4 text-sm text-[color:var(--ois-ink-600)]">
            I could not load this home’s provisioned services. Your meter and account details were not treated as missing; they are temporarily unavailable.
          </section>
        ) : <div className={`grid items-start gap-3 ${section==="bills"?"grid-cols-1":"sm:grid-cols-2"}`}>
              {groupedSections.flatMap(section=>section.cards).filter(item=>{const entry=registryEntryFor(item.serviceKeys[0],registry);return entry?.enabled!==false;}).map((item) => (
                <GroupedServiceCard
                  key={item.key}
                  item={item}
                  account={accountForCard(item)}
                  registry={registry}
                  latestPayment={latestPaymentForCard(item)}
                  busy={busyKey === item.key}
                  onAction={() => void handleCardAction(item)}
                  onSelect={onSelect}
                  selectedAccountId={selectedAccountId}
                  actionRef={item.key === "electricity" ? electricityActionRef : item.key === "estate_fees" ? feeActionRef : undefined}
                />
              ))}
            </div>}

        <section className="rounded-[20px] border border-[var(--ois-line-75)] bg-[var(--ois-wash-26)] p-3.5">
          <div className="text-[11px] uppercase tracking-[0.18em] text-[color:var(--ois-ink-360)]">Recent service activity</div>
          <div className="mt-2.5 space-y-2">
            {history.filter(payment => section === "bills" ? ["service_charge","other_facility_fees"].includes(payment.service_key) : !["service_charge","other_facility_fees"].includes(payment.service_key)).slice(0, 8).map((payment) => (
              <div key={payment.id} className="rounded-2xl border border-[var(--ois-line-80)] bg-black/20 px-3 py-2">
                <div className="text-[13px] text-[color:var(--ois-ink-860)]">{payment.service_title || payment.service_key.replace(/_/g, " ")}</div>
                <div className="mt-1 text-[12px] text-[color:var(--ois-ink-480)]">{payment.reference} • {toNaira(payment.amount)} • {dateText(payment.created_at)}</div>
              </div>
            ))}
            {!history.some(payment => section === "bills" ? ["service_charge","other_facility_fees"].includes(payment.service_key) : !["service_charge","other_facility_fees"].includes(payment.service_key)) ? <div className="rounded-2xl border border-dashed border-[var(--ois-line-100)] px-3 py-3 text-sm text-[color:var(--ois-ink-450)]">No service activity has been recorded for this home yet.</div> : null}
          </div>
        </section>
      </div>
      {purchaseOpen ? (
        <div className="fixed inset-0 z-[160] grid place-items-center overflow-y-auto bg-black/55 px-4 py-[calc(12px+var(--sat))] pb-[calc(84px+var(--sab)+var(--kb,0px))] backdrop-blur-sm">
          <button type="button" className="absolute inset-0 z-0" aria-label="Close electricity purchase" onClick={closePurchaseDialog} />
          <section role="dialog" aria-modal="true" aria-labelledby="electricity-purchase-title" className="relative z-10 w-full max-w-[420px] max-h-[min(620px,calc(100dvh-108px-var(--sat)-var(--sab)-var(--kb,0px)))] overflow-y-auto rounded-[26px] border border-[var(--ois-line-100)] bg-[#07111d] p-4 shadow-[0_24px_80px_rgba(0,0,0,0.55)]">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] uppercase tracking-[0.18em] text-[color:var(--ois-ink-380)]">Electricity</div>
                <h2 id="electricity-purchase-title" className="mt-1 text-lg font-semibold text-[color:var(--ois-foreground)]">Buy Electricity</h2>
                <p className="mt-1 text-sm text-[color:var(--ois-ink-540)]">
                  {(() => {
                    const meter = purchaseQuote?.meter?.meter_id
                      ? fullIdentifier(purchaseQuote.meter.meter_id)
                      : frontDetailsFor(SERVICE_CARDS[0], accountForCard(SERVICE_CARDS[0]), registry, latestPaymentForCard(SERVICE_CARDS[0])).primary;
                    return meter === "Meter not connected" ? meter : `Meter ${meter}`;
                  })()}
                </p>
              </div>
              <button type="button" onClick={closePurchaseDialog} className="rounded-full border border-[var(--ois-line-100)] px-3 py-1.5 text-xs text-[color:var(--ois-ink-620)]">Close</button>
            </div>

            {purchaseError ? <div className="mt-4 rounded-2xl border border-red-500/20 bg-red-500/10 px-3 py-2 text-sm text-red-100">{purchaseError}</div> : null}

            {purchaseStep === "amount" ? (
              <div className="mt-4 space-y-3">
                <label className="block">
                  <span className="text-xs uppercase tracking-[0.16em] text-[color:var(--ois-ink-360)]">Amount</span>
                  <input
                    ref={amountInputRef}
                    inputMode="decimal"
                    value={purchaseAmount}
                    onChange={(event) => setPurchaseAmount(event.target.value)}
                    placeholder="₦0"
                    className="mt-2 h-12 w-full rounded-2xl border border-[var(--ois-line-100)] bg-[var(--ois-wash-40)] px-4 text-base text-[color:var(--ois-foreground)] outline-none"
                  />
                </label>
                {quickAmounts.length ? (
                  <div>
                    <div className="mb-2 text-xs uppercase tracking-[0.16em] text-[color:var(--ois-ink-360)]">Quick amounts</div>
                    <div className="grid grid-cols-4 gap-2">
                      {quickAmounts.map((amount) => (
                        <button
                          key={amount}
                          type="button"
                          onClick={() => setPurchaseAmount(String(amount))}
                          className="rounded-full border border-[var(--ois-line-100)] bg-[var(--ois-wash-40)] px-2 py-2 text-[11px] font-medium text-[color:var(--ois-ink-720)]"
                        >
                          {toNaira(amount).replace(".00", "")}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
                <div className="rounded-2xl border border-[var(--ois-line-80)] bg-[var(--ois-wash-30)] px-3 py-2 text-xs text-[color:var(--ois-ink-580)]">
                  <div>Tariff: {electricityConfig?.unit_cost ? `${toNaira(Number(electricityConfig.unit_cost))}/${electricityConfig.unit_name || "kWh"}` : "Awaiting tariff"}</div>
                  <div className="mt-1">Estimated units: {estimatedUnits != null ? `${estimatedUnits.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${electricityConfig?.unit_name || "kWh"}` : "Enter an amount"}</div>
                </div>
                <button type="button" onClick={() => void reviewElectricityPurchase()} className="h-12 w-full rounded-full bg-white text-sm font-semibold text-black">
                  Continue
                </button>
              </div>
            ) : null}

            {purchaseStep === "processing" ? (
              <div className="mt-4 rounded-2xl border border-[var(--ois-line-100)] bg-[var(--ois-wash-40)] px-4 py-5 text-sm text-[color:var(--ois-ink-680)]">
                Checking this meter and wallet…
              </div>
            ) : null}

            {purchaseStep === "review" && purchaseQuote ? (
              <div className="mt-4 space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Amount" value={toNaira(purchaseQuote.amount)} />
                  <Field label="Units" value={purchaseQuote.units != null ? `${purchaseQuote.units} ${purchaseQuote.unit_name || "kWh"}` : "Awaiting tariff"} />
                  <Field label="Fee" value={toNaira(purchaseQuote.fee)} />
                  <Field label="Tax" value={toNaira(purchaseQuote.tax)} />
                  <Field label="Wallet after" value={toNaira(purchaseQuote.wallet?.balance_after)} />
                  <Field label="Tariff" value={purchaseQuote.tariff?.rate ? `${toNaira(Number(purchaseQuote.tariff.rate))}/${purchaseQuote.unit_name || "kWh"}` : "Awaiting tariff"} />
                </div>
                {!purchaseQuote.purchase_available ? (
                  <div className="rounded-2xl border border-amber-300/20 bg-amber-400/10 px-3 py-2 text-sm text-amber-100">
                    Electricity purchase is not available yet. Your wallet will not be charged.
                  </div>
                ) : purchaseQuote.fulfilment?.test_mode ? (
                  <div className="rounded-2xl border border-sky-300/20 bg-sky-400/10 px-3 py-2 text-sm text-sky-100">
                    Test vending mode is enabled. Any token generated here is not valid for a live meter.
                  </div>
                ) : null}
                <button
                  type="button"
                  disabled={!purchaseQuote.purchase_available || !purchaseQuote.wallet?.sufficient}
                  onClick={() => void confirmElectricityPurchase()}
                  className="h-12 w-full rounded-full bg-white text-sm font-semibold text-black disabled:opacity-45"
                >
                  Confirm Purchase
                </button>
              </div>
            ) : null}

            {purchaseStep === "success" ? (
              <div className="mt-4 space-y-3">
                <div className="rounded-2xl border border-emerald-300/20 bg-emerald-400/10 px-4 py-3 text-sm text-emerald-100">
                  {purchaseResult?.message || "Electricity purchase completed."}
                </div>
                {purchaseResult?.receipt?.token_code ? (
                  <div className="rounded-2xl border border-[var(--ois-line-100)] bg-black/20 p-3">
                    <div className="text-[10px] uppercase tracking-[0.18em] text-[color:var(--ois-ink-360)]">{purchaseResult.receipt.test_mode ? "Test token" : "Token"}</div>
                    <div className="mt-1 font-mono text-lg font-semibold tracking-[0.18em] text-[color:var(--ois-foreground)]">{purchaseResult.receipt.token_code}</div>
                    {purchaseResult.receipt.test_mode ? <div className="mt-2 text-xs text-amber-100/72">This is a test token and will not vend a live meter.</div> : null}
                  </div>
                ) : null}
                <button type="button" onClick={closePurchaseDialog} className="h-11 w-full rounded-full border border-[var(--ois-line-100)] bg-[var(--ois-wash-50)] text-sm font-semibold text-[color:var(--ois-ink-780)]">
                  Done
                </button>
              </div>
            ) : null}
          </section>
        </div>
      ) : null}
      {feeDialogOpen ? (
        <div className="fixed inset-0 z-[160] grid place-items-center overflow-y-auto bg-black/55 px-4 py-[calc(12px+var(--sat))] pb-[calc(84px+var(--sab)+var(--kb,0px))] backdrop-blur-sm">
          <button type="button" className="absolute inset-0 z-0" aria-label="Close service charge payment" onClick={closeFeeDialog} />
          <section role="dialog" aria-modal="true" aria-labelledby="service-charge-payment-title" className="relative z-10 w-full max-w-[420px] overflow-y-auto rounded-[26px] border border-[var(--ois-line-100)] bg-[#07111d] p-4 shadow-[0_24px_80px_rgba(0,0,0,0.55)]">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] uppercase tracking-[0.18em] text-[color:var(--ois-ink-380)]">Estate Fees</div>
                <h2 id="service-charge-payment-title" className="mt-1 text-lg font-semibold text-[color:var(--ois-foreground)]">Pay Service Charge</h2>
                {registry?.estate_fees?.outstanding ? (
                  <p className="mt-1 text-sm text-[color:var(--ois-ink-540)]">Outstanding {toNaira(Number(registry.estate_fees.outstanding))}</p>
                ) : null}
              </div>
              <button type="button" onClick={closeFeeDialog} className="rounded-full border border-[var(--ois-line-100)] px-3 py-1.5 text-xs text-[color:var(--ois-ink-620)]">Close</button>
            </div>

            {feeError ? <div className="mt-4 rounded-2xl border border-red-500/20 bg-red-500/10 px-3 py-2 text-sm text-red-100">{feeError}</div> : null}

            <div className="mt-4 space-y-3">
              <label className="block">
                <span className="text-xs uppercase tracking-[0.16em] text-[color:var(--ois-ink-360)]">Amount</span>
                <input
                  ref={feeAmountInputRef}
                  inputMode="decimal"
                  value={feeAmount}
                  onChange={(event) => setFeeAmount(event.target.value.replace(/[^0-9.]/g, ""))}
                  placeholder="0.00"
                  className="mt-2 w-full rounded-2xl border border-[var(--ois-line-100)] bg-[var(--ois-wash-40)] px-4 py-3 text-lg font-semibold text-[color:var(--ois-foreground)] outline-none focus:border-[var(--ois-line-250)]"
                />
              </label>
              <button
                type="button"
                disabled={feeBusy || !feeAmount}
                onClick={() => void payServiceCharge()}
                className="h-11 w-full rounded-full bg-white text-sm font-semibold text-black transition disabled:bg-[var(--ois-wash-80)] disabled:text-[color:var(--ois-ink-420)]"
              >
                {feeBusy ? "Processing..." : "Confirm Payment"}
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </>
  );
}
