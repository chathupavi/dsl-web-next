"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import CampaignSmsPanel from "./campaign-sms-panel";

/* =========================================================
   DELUXE | PROMOTIONS & LOYALTY
   UI replacement only — existing admin API contract retained.
========================================================= */
const API = "/admin/api/promotions";
const DAY = 86400000;
const nowLocal = (offset = 0) => new Date(Date.now() + offset + 19800000).toISOString().slice(0, 16);
const defaults = () => ({
  title: "6th Order Reward", description: "Place five qualifying orders and receive a Basic Cleaning value credit on a subsequent order.",
  audience: "orders", orderCountMode: "completed", days: 60, threshold: 5, reward: "credit", value: 1000,
  frequency: "once", startsAt: nowLocal(), endsAt: nowLocal(30 * DAY),
  rewardServiceId: "", historyServiceId: "", requiredServiceId: "", targets: "", code: "",
  minBill: 0, maxDiscount: 0, maxUses: 0, visibility: "public",
});
const OPTIONS = {
  audience: { all: "Everyone", orders: "Order count", spend: "Historical spending", serviceHistory: "Historical service usage", new: "No completed orders", returning: "Returning customers", inactive: "Inactive customers", targeted: "Selected mobile numbers" },
  orderCountMode: { completed: "Completed & delivered orders only", submitted: "All valid submitted orders" },
  reward: { credit: "Service-value credit on bill", fixed: "Fixed discount on bill", percent: "Percentage off bill", freeService: "One selected service free", servicePercent: "Percentage off selected service", serviceFixed: "Fixed discount on selected service" },
  frequency: { once: "Once per customer", repeat: "Earn again after redemption", unlimited: "Unlimited redemptions" },
  visibility: { public: "Public", eligible: "Eligible customers only", staff: "Staff only" },
};
const PRESETS = [
  { name: "Loyalty", icon: "gift", detail: "Reward repeat orders", values: {} },
  { name: "Seasonal", icon: "sparkles", detail: "Discount for everyone", values: { title: "Seasonal Special", description: "Enjoy 20% off your next order.", audience: "all", reward: "percent", value: 20, frequency: "unlimited" } },
  { name: "Welcome", icon: "user", detail: "First-time customers", values: { title: "Welcome Reward", description: "Get LKR 500 off your first order.", audience: "new", reward: "fixed", value: 500 } },
  { name: "Win-back", icon: "refresh", detail: "Bring customers back", values: { title: "We Miss You", description: "Return and enjoy 25% off.", audience: "inactive", threshold: 60, reward: "percent", value: 25 } },
];
const TONES = {
  cyan: { bg: "bg-[#EAF7FA]", text: "text-[#0094B6]", chip: "bg-[#EAF7FA] text-[#087C99]", glow: "after:bg-[#0094B6]/[0.06]" },
  green: { bg: "bg-[#EFF8E6]", text: "text-[#527D23]", chip: "bg-[#EFF8E6] text-[#527D23]", glow: "after:bg-[#7CB82F]/10" },
  amber: { bg: "bg-[#FFF6DC]", text: "text-[#966410]", chip: "bg-[#FFF6DC] text-[#966410]", glow: "after:bg-[#E4A83B]/10" },
  navy: { bg: "bg-[#EEF3F6]", text: "text-[#1C3B57]", chip: "bg-[#EEF3F6] text-[#1C3B57]", glow: "after:bg-[#1C3B57]/[0.07]" },
  red: { bg: "bg-[#FDF2F2]", text: "text-[#A74A4A]", chip: "bg-[#FDF2F2] text-[#A74A4A]", glow: "after:bg-[#A74A4A]/10" },
};
const PANEL = "min-w-0 rounded-[22px] border border-[#E5ECEF] bg-white/95 shadow-[0_14px_40px_rgba(28,59,87,0.065)]";
const INPUT = "w-full min-w-0 rounded-xl border border-[#E0E9ED] bg-[#FAFDFD] px-3.5 py-2.5 text-[13px] font-medium text-[#1C3B57] outline-none transition placeholder:text-[#94A2AA] focus:border-[#0094B6] focus:bg-white focus:ring-2 focus:ring-[#0094B6]/10 disabled:opacity-50";
const PRIMARY = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-gradient-to-br from-[#0094B6] to-[#087A97] px-4 py-2.5 text-[12px] font-extrabold text-white shadow-[0_7px_18px_rgba(0,148,182,0.18)] transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-[#0094B6]";
const SECONDARY = "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-[#E0E9ED] bg-white px-3.5 py-2 text-[12px] font-bold text-[#607681] transition hover:border-[#BBDDE5] hover:bg-[#F2F8FA] hover:text-[#0094B6] disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-[#0094B6]";
const fmt = v => Number(v || 0).toLocaleString("en-LK", { style: "currency", currency: "LKR", maximumFractionDigits: 2 });
const count = v => Number(v || 0).toLocaleString("en-LK");
const num = v => Math.max(0, Number(v) || 0);
const isServiceReward = p => ["freeService", "servicePercent", "serviceFixed"].includes(p.reward);
const isPercent = p => ["percent", "servicePercent"].includes(p.reward);
const dateLabel = v => {
  const d = new Date(v);
  return v && Number.isFinite(d.getTime()) ? d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Colombo" }) : "—";
};
function deletionTimeLeft(c,now){
  const v=c.createdAt, seconds=v?.seconds??v?._seconds, nanos=v?.nanoseconds??v?._nanoseconds??0;
  const created=typeof v==='number'?v:typeof v==='string'?Date.parse(v):Number.isFinite(seconds)?seconds*1000+nanos/1e6:NaN;
  return Number.isFinite(created)&&created<=now&&!c.deletedAt&&!c.smsArchivedAt&&c.status!=='deleted'?Math.max(0,86400000-(now-created)):0;
}
function canDeleteCampaign(c,now){return deletionTimeLeft(c,now)>0;
}
function deletionLabel(c,now){const minutes=Math.ceil(deletionTimeLeft(c,now)/60000);return `${Math.floor(minutes/60)}h ${minutes%60}m left`;
}
function campaignStatus(c, now) {
  if(c.deletedAt||c.status==='deleted')return "Deleted";
  if (c.endsAt <= now) return "Expired";
  if (c.status === "paused") return "Paused";
  if (c.startsAt > now) return "Scheduled";
  if (Number(c.maxUses) > 0 && Number(c.redemptions || 0) >= Number(c.maxUses)) return "Limit reached";
  return c.status === "active" ? "Active" : (c.status || "Unknown");
}
const STATUS_TONE = { Active: "green", Scheduled: "amber", Paused: "red", Expired: "navy", "Limit reached": "amber" };

/* =========================================================
   ICONS — same outline system as Orders & Intake
========================================================= */
function Icon({ name, className = "h-5 w-5" }) {
  const paths = {
    gift: <><rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v9h14v-9M12 8v13M12 8H7.5A2.5 2.5 0 1 1 10 5.5L12 8Zm0 0h4.5A2.5 2.5 0 1 0 14 5.5L12 8Z"/></>,
    layers: <><path d="m12 3 9 5-9 5-9-5 9-5ZM3 12l9 5 9-5M3 16l9 5 9-5"/></>,
    radio: <><circle cx="12" cy="12" r="2"/><path d="M16 8a5.7 5.7 0 0 1 0 8M8 16a5.7 5.7 0 0 1 0-8M19 5a10 10 0 0 1 0 14M5 19A10 10 0 0 1 5 5"/></>,
    calendar: <><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4M17 3v4M3 10h18M8 15h3M14 15h2"/></>,
    users: <><circle cx="9" cy="8" r="3"/><path d="M3 20v-2a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v2M16 5a3 3 0 0 1 0 6M17 14a4 4 0 0 1 4 4v2"/></>,
    user: <><circle cx="12" cy="8" r="3"/><path d="M5 21v-3a7 7 0 0 1 14 0v3"/></>,
    refresh: <><path d="M20 8a8 8 0 1 0 0 8M20 3v5h-5"/></>,
    sparkles: <><path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3ZM20 2v4M18 4h4"/></>,
    chart: <><path d="M3 3v18h18M7 15l4-5 4 3 5-7M16 6h4v4"/></>,
    check: <><circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/></>,
    wallet: <><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 10h18M7 15h4"/></>,
    arrow: <><path d="M4 12h15m-6-6 6 6-6 6"/></>,
    search: <><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></>,
    pause: <><path d="M9 5v14M15 5v14"/></>,
    play: <><path d="m8 5 12 7-12 7V5Z"/></>,
    info: <><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7h.01"/></>,
    alert: <><path d="m12 3 10 18H2L12 3ZM12 9v5M12 17h.01"/></>,
    chevron: <><path d="m9 18 6-6-6-6"/></>,
    download: <><path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/></>,
    close: <><path d="m6 6 12 12M18 6 6 18"/></>,
  };
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>{paths[name] || paths.gift}</svg>;
}
function Kpi({ label, value, icon, tone = "cyan", hint }) {
  const c = TONES[tone];
  return <div className={`relative min-w-0 overflow-hidden rounded-[22px] border border-[#E5ECEF] bg-gradient-to-br from-white to-[#FAFDFD] p-[18px] shadow-[0_12px_35px_rgba(28,59,87,0.065)] after:absolute after:-right-11 after:-top-12 after:h-[120px] after:w-[120px] after:rounded-full ${c.glow}`}>
    <div className={`relative z-10 grid h-10 w-10 place-items-center rounded-xl ${c.bg} ${c.text}`}><Icon name={icon}/></div>
    <div className="relative z-10 mt-3 text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#7A8C96]">{label}</div>
    <div className="relative z-10 mt-1 break-words text-[28px] font-extrabold leading-tight tracking-[-0.045em] text-[#1C3B57] tabular-nums">{value}</div>
    <div className="relative z-10 mt-2 text-[11px] leading-4 text-[#6D7E8A]">{hint}</div>
  </div>;
}
function SectionHeading({ n, title, subtitle }) {
  return <div className="mb-4 flex items-start gap-3">
    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#EAF7FA] text-[12px] font-extrabold text-[#0094B6]">{n}</span>
    <div><h3 className="text-[15px] font-extrabold tracking-[-0.02em] text-[#1C3B57]">{title}</h3><p className="mt-0.5 text-[11px] leading-5 text-[#6D7E8A]">{subtitle}</p></div>
  </div>;
}
function Field({ name, label, p, set, type = "text", hint, placeholder, min = 0, max, step = "any", choices, wide = false }) {
  const opts = choices || OPTIONS[name];
  return <label className={`flex min-w-0 flex-col gap-1.5 ${wide ? "sm:col-span-2" : ""}`}>
    <span className="text-[12px] font-bold text-[#1C3B57]">{label}</span>
    {opts ? <select className={INPUT} value={p[name]} onChange={e => set(name, e.target.value)}>{Object.entries(opts).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
      : type === "textarea" ? <textarea rows={3} className={`${INPUT} resize-y`} value={p[name]} placeholder={placeholder} onChange={e => set(name, e.target.value)}/>
      : <input className={INPUT} type={type} value={p[name]} placeholder={placeholder} min={type === "number" ? min : undefined} max={max} step={type === "number" ? step : undefined} onChange={e => set(name, e.target.value)}/>}
    {hint && <span className="text-[11px] leading-4 text-[#7B8D97]">{hint}</span>}
  </label>;
}
// Use exactly the same catalogue shape as ServicesClientView.
function catalogueGroups(categories) {
  return (Array.isArray(categories) ? categories : []).map(cat => ({
    id: String(cat.id ?? ''),
    name: cat.name || cat.id || 'Services',
    services: (Array.isArray(cat.services) ? cat.services : [])
      .filter(service => service && typeof service.id === 'string' && service.id.trim())
      .map(service => {
        const price = Number(service.price);
        const discount = Math.max(0, Math.min(100, Number(service.discount) || 0));
        return { id: service.id, name: service.name || 'Unnamed service',
          price: Number.isFinite(price) && price >= 0 ? Math.round(price * (1 - discount / 100) * 100) / 100 : null };
      }).sort((a,b) => a.name.localeCompare(b.name))
  })).filter(cat => cat.services.length);
}
function ServiceField({ name, label, value, onChange, groups, optional = false, hint, disabled = false }) {
  const known = groups.some(cat => cat.services.some(s => s.id === value));
  return <label className="flex min-w-0 flex-col gap-1.5 sm:col-span-2">
    <span className="text-[12px] font-bold text-[#1C3B57]">{label}</span>
    <select name={name} className={INPUT} value={value || ''} disabled={disabled || !groups.length} onChange={e => onChange(e.target.value)}>
      <option value="">{name === 'creditReference' ? 'Enter amount manually / select reference' : optional ? 'Any service — No restriction' : 'Select a service'}</option>
      {value && !known && <option value={value} disabled>Unavailable service ({value})</option>}
      {groups.map((cat,i) => <optgroup key={`${cat.id}-${i}`} label={cat.name}>
        {cat.services.map((service,j) => <option key={`${service.id}-${j}`} value={service.id}>{service.name}{service.price !== null ? ` — ${fmt(service.price)}` : ''}</option>)}
      </optgroup>)}
    </select>
    {!groups.length && <span className="text-[11px] text-[#A74A4A]">No service catalogue received. Check the promotions page data loader.</span>}
    {hint && <span className="text-[11px] leading-4 text-[#7B8D97]">{hint}</span>}
  </label>;
}

function Empty({ icon, title, text }) {
  return <div className="flex flex-col items-center px-5 py-10 text-center"><div className="mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-[#EAF7FA] text-[#0094B6]"><Icon name={icon} className="h-6 w-6"/></div><h3 className="text-[14px] font-extrabold text-[#1C3B57]">{title}</h3><p className="mt-1 max-w-[380px] text-[12px] leading-5 text-[#6D7E8A]">{text}</p></div>;
}
function Chip({ status }) {
  return <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[10px] font-extrabold ${TONES[STATUS_TONE[status] || "navy"].chip}`}><span className="h-1.5 w-1.5 rounded-full bg-current"/>{status}</span>;
}
function Search({ value, onChange, placeholder }) {
  return <label className="relative block min-w-0"><span className="sr-only">{placeholder}</span><Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7B8D97]"/><input value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} className={`${INPUT} !pl-9`}/></label>;
}
function rewardTitle(p) {
  if (p.reward === "freeService") return "One free service";
  if (isPercent(p)) return `${num(p.value)}% OFF`;
  return `${fmt(p.value)} OFF`;
}
function audienceTitle(p) {
  const period = num(p.days) ? `in the last ${p.days} days` : "across lifetime history";
  switch(p.audience) {
    case "orders": return `${count(p.threshold)} or more ${p.orderCountMode === "submitted" ? "valid submitted" : "completed or delivered"} orders ${period}`;
    case "spend": return `${fmt(p.threshold)} historical spend ${period}`;
    case "serviceHistory": return `${count(p.threshold)} matching service uses ${period}`;
    case "new": return "Customers with no completed orders";
    case "returning": return `Returning customers ${period}`;
    case "inactive": return `Inactive for at least ${p.threshold} days`;
    case "targeted": return "Selected mobile numbers";
    default: return "Available to all customers";
  }
}
function previewDiscount(p, bill, serviceAmount) {
  const b = num(bill), service = Math.min(b, num(serviceAmount));
  if (b < num(p.minBill)) return 0;
  let d = 0;
  if (p.reward === "freeService") d = service;
  else if (p.reward === "servicePercent") d = service * Math.min(100, num(p.value)) / 100;
  else if (p.reward === "serviceFixed") d = Math.min(service, num(p.value));
  else if (p.reward === "percent") d = b * Math.min(100, num(p.value)) / 100;
  else d = num(p.value);
  return Math.round(Math.min(b, d, num(p.maxDiscount) || Infinity) * 100) / 100;
}
function costCap(p, result) {
  if (!result) return null;
  const n = Math.min(result.eligibleCustomers || 0, num(p.maxUses) || Infinity);
  if (["credit", "fixed", "serviceFixed"].includes(p.reward)) return n * Math.min(num(p.value), num(p.maxDiscount) || Infinity);
  return num(p.maxDiscount) ? n * num(p.maxDiscount) : null;
}
async function request(body) {
  const r = await fetch(API, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store" } : { cache: "no-store" });
  let data;
  try { data = await r.json(); } catch { throw new Error(`Unexpected server response (${r.status}). Check your session and API route.`); }
  if (!r.ok) throw new Error(data.error || `Request failed (${r.status}).`);
  return data;
}

/* =========================================================
   MAIN PAGE
========================================================= */
export default function PromotionsView({ initialCategories = [] }) {
  const groups = useMemo(() => catalogueGroups(initialCategories), [initialCategories]);
  const serviceMap = useMemo(() => {
    const map = new Map();
    for (const group of groups) for (const service of group.services) {
      if (map.has(service.id)) map.set(service.id, null); // Ambiguous IDs cannot be safely used.
      else map.set(service.id, service);
    }
    return map;
  }, [groups]);
  const [creditReference, setCreditReference] = useState('');
  const [p, setP] = useState(defaults);
  const [result, setResult] = useState(null);
  const [campaigns, setCampaigns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [preset, setPreset] = useState("Loyalty");
  const [tab, setTab] = useState("builder");
  const [smsAfterActivation, setSmsAfterActivation] = useState(false);
  const [smsCampaign, setSmsCampaign] = useState(null);
  const [smsDraft, setSmsDraft] = useState(null);
  const [smsTemplate, setSmsTemplate] = useState("");
  const [smsMessage,setSmsMessage]=useState(null);
  const [statusFilter, setStatusFilter] = useState("All");
  const [campaignQuery, setCampaignQuery] = useState("");
  const [customerQuery, setCustomerQuery] = useState("");
  const [page, setPage] = useState(1);
  const [bill, setBill] = useState("2500");
  const [serviceAmount, setServiceAmount] = useState("1000");
  const [now, setNow] = useState(() => Date.now());
  const lock = useRef(false);
  const simulationRef = useRef(null);

  async function refresh() {
    setLoading(true); setLoadError("");
    try { const d = await request(); setCampaigns(Array.isArray(d.campaigns) ? d.campaigns.filter(c=>!c.deletedAt&&c.status!=='deleted') : []); }
    catch (e) { setLoadError(e.message); }
    finally { setLoading(false); setNow(Date.now()); }
  }
  useEffect(() => { refresh(); const timer = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(timer); }, []);
  function set(k, v) {
    if (lock.current) return;
    if (k === 'reward' || k === 'value') setCreditReference('');
    if (k === 'rewardServiceId') {
      const service = serviceMap.get(v);
      if (service?.price != null) setServiceAmount(String(service.price));
    }
    setP(prev => {
      const next = { ...prev, [k]: v };
      if (k === "audience") {
        if (next.frequency === "repeat" && v !== "orders") next.frequency = "once";
        if (next.frequency === "unlimited" && !["all", "targeted"].includes(v)) next.frequency = "once";
        if (v === "inactive") next.threshold = 60;
        if (v === "orders" || v === "serviceHistory") next.threshold = 5;
        if (v === "spend") next.threshold = 10000;
      }
      if (k === "reward" && ["percent", "servicePercent"].includes(v) && (num(next.value) > 100 || num(next.value) === 0)) next.value = 20;
      return next;
    });
    setSmsMessage(null); setPreset(""); setResult(null); setNotice(""); setError("");
  }
  function applyPreset(x) {
    if (lock.current) return;
    setCreditReference(''); setSmsTemplate(""); setSmsMessage(null); setP({ ...defaults(), ...x.values }); setPreset(x.name); setResult(null); setError(""); setNotice("");
  }
  async function deleteCampaign(c){
    if(lock.current||!window.confirm(`Delete “${c.title}”? Available only within 24 hours. Customer activity may require archiving instead.`))return;
    lock.current=true;setBusy('delete');setError('');setNotice('');
    try{
      const call=async action=>{const r=await fetch('/admin/api/promotions/sms',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,campaignId:c.id,confirmDelete:true})});return {r,d:await r.json()};};
      let {r,d}=await call('deleteCampaign');
      if(!r.ok&&d.code==='ARCHIVE_REQUIRED'){
        if(!window.confirm('This campaign has customer activity. Archive it instead? Existing reward conditions remain in effect; new campaign SMS will be blocked.'))return;
        ({r,d}=await call('archiveCampaign'));
      }
      if(!r.ok)throw Error(d.error||'Unable to remove campaign');
      setNotice(d.archived?'Campaign archived. Customer rewards and history retained.':'Campaign deleted. Audit history retained.');await refresh();
    }catch(e){setError(e.message);}finally{lock.current=false;setBusy('');}
  }
  async function action(kind, id) {
    if (lock.current || (kind === "activate" && !result)) return;
    if (kind === "activate" && !window.confirm(`Publish “${p.title}”? The campaign will follow the configured start and end dates.`)) return;
    lock.current = true; setBusy(kind); setError(""); setNotice("");
    if (kind === "simulate") setResult(null);
    try {
      let payload = { action: kind, id };
      if (["simulate", "activate"].includes(kind)) {
        if (!p.startsAt || !p.endsAt) throw new Error("Choose a campaign start and end date.");
        const checkService = (id, label, required) => {
          if (!id && !required) return;
          if (!id || !serviceMap.get(id)) throw new Error(`Choose a valid, uniquely identified ${label} from the service catalogue.`);
        };
        if (p.audience === 'serviceHistory') checkService(p.historyServiceId, 'historical service', true);
        if (isServiceReward(p)) checkService(p.rewardServiceId, 'reward service', true);
        checkService(p.requiredServiceId, 'required purchased service', false);
        payload.promotion = {
          ...p,
          historyServiceId: p.audience === 'serviceHistory' ? p.historyServiceId : '',
          rewardServiceId: isServiceReward(p) ? p.rewardServiceId : '',
          days: ["all", "new", "targeted", "inactive"].includes(p.audience) ? 0 : p.days,
          threshold: ["orders", "spend", "serviceHistory", "inactive"].includes(p.audience) ? p.threshold : 0,
          value: p.reward === "freeService" ? 0 : p.value,
          startsAt: p.startsAt + ":00+05:30",
          endsAt: p.endsAt + ":00+05:30",
        };
        if (!(Date.parse(payload.promotion.endsAt) > Date.parse(payload.promotion.startsAt))) throw new Error("End date must be after start date.");
      }
      const d = await request(payload);
      if (kind === "simulate") {
        setResult(d); setPage(1); setCustomerQuery("");
        requestAnimationFrame(() => simulationRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
      } else {
        if (kind === "activate") { setNotice("Campaign published successfully."); setResult(null); setTab("registry"); if (smsAfterActivation && d.id) setSmsCampaign({id:d.id,title:p.title,audience:p.audience,initialTemplate:smsTemplate,initialMessage:smsMessage}); setSmsAfterActivation(false); setSmsTemplate(""); setSmsMessage(null); }
        else setNotice(kind === "pause" ? "Campaign paused." : "Campaign resumed.");
        await refresh();
      }
    } catch (e) { setError(e.message); }
    finally { lock.current = false; setBusy(""); }
  }
  const enriched = useMemo(() => campaigns.filter(c=>!c.deletedAt&&c.status!=='deleted').map(c => ({ ...c, displayStatus: campaignStatus(c, now) })), [campaigns, now]);
  const active = enriched.filter(c => c.displayStatus === "Active").length;
  const scheduled = enriched.filter(c => c.displayStatus === "Scheduled").length;
  const redemptions = enriched.reduce((sum,c) => sum + num(c.redemptions), 0);
  const filteredCampaigns = enriched.filter(c => (statusFilter === "Archived" ? !!c.smsArchivedAt : !c.smsArchivedAt && (statusFilter === "All" || c.displayStatus === statusFilter)) && `${c.title || ""} ${c.description || ""} ${c.code || ""}`.toLowerCase().includes(campaignQuery.trim().toLowerCase()));
  const filteredCustomers = useMemo(() => (result?.rows || []).filter(r => `${r.name || ""} ${r.mobile || ""}`.toLowerCase().includes(customerQuery.trim().toLowerCase())), [result, customerQuery]);
  const pageSize = 10;
  const pages = Math.max(1, Math.ceil(filteredCustomers.length / pageSize));
  const currentPage = Math.min(page, pages);
  const reach = result?.knownCustomers ? Math.min(100, 100 * result.eligibleCustomers / result.knownCustomers) : 0;
  const cap = costCap(p, result);
  const cut = previewDiscount(p, bill, serviceAmount);
  const field = (name, label, extra = {}) => <Field key={name} name={name} label={label} p={p} set={set} {...extra}/>;
  const serviceField = (name, label, extra = {}) => <ServiceField key={name} name={name} label={label} value={p[name]} onChange={v => set(name, v)} groups={groups} {...extra}/>;
  function selectCreditReference(id) {
    if (lock.current) return;
    if (!id) { setCreditReference(''); return; }
    const service = serviceMap.get(id);
    if (!service || service.price == null || service.price <= 0) {
      setError('Select a uniquely identified service with a positive catalogue price.'); return;
    }
    set('value', service.price);
    setCreditReference(id);
  }
  const frequencyChoices = Object.fromEntries(Object.entries(OPTIONS.frequency).filter(([k]) => k === "once" || (k === "repeat" && p.audience === "orders") || (k === "unlimited" && ["all", "targeted"].includes(p.audience))));
  const disabled = !!busy;

  return <main className="min-w-0 space-y-[18px] text-[#1C3B57]">
    {/* HEADER */}
    <header className="flex items-end justify-between gap-5 max-lg:flex-col max-lg:items-start">
      <div className="max-w-[760px]">
        <div className="mb-2 flex flex-wrap items-center gap-2.5"><p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#0094B6]">Customer growth & retention</p><span className="inline-flex items-center gap-1.5 rounded-full border border-[#7CB82F]/20 bg-[#7CB82F]/10 px-2.5 py-1 text-[9px] font-extrabold uppercase tracking-[0.08em] text-[#557C2D]"><span className="h-1.5 w-1.5 rounded-full bg-[#7CB82F]"/>Campaign studio</span></div>
        <h1 className="text-[clamp(32px,3.2vw,46px)] font-extrabold leading-[1.05] tracking-[-0.05em] text-[#1C3B57]">Promotions & Loyalty</h1>
        <p className="mt-3 text-[13px] leading-6 text-[#6D7E8A]">Build personalized rewards, measure customer eligibility and launch campaigns with confidence.</p>
      </div>
      <button type="button" disabled={disabled || loading} onClick={refresh} className={SECONDARY}><Icon name="refresh" className={`h-4 w-4 ${loading ? "animate-spin" : ""}`}/>Refresh campaigns</button>
    </header>

    {/* KPI CARDS — latest API batch, not entire database */}
    <section aria-label="Campaign overview" className="grid grid-cols-4 gap-3.5 max-xl:grid-cols-2 max-[480px]:grid-cols-1">
      <Kpi label="Campaigns" value={loading || loadError ? "—" : count(campaigns.length)} icon="layers" hint="Latest campaign records"/>
      <Kpi label="Active campaigns" value={loading || loadError ? "—" : count(active)} icon="radio" tone="green" hint="Currently available"/>
      <Kpi label="Scheduled" value={loading || loadError ? "—" : count(scheduled)} icon="calendar" tone="amber" hint="Upcoming launches"/>
      <Kpi label="Rewards redeemed" value={loading || loadError ? "—" : count(redemptions)} icon="gift" tone="navy" hint="Across loaded campaigns"/>
    </section>
    {loadError && <div role="alert" className="flex items-center gap-2 rounded-xl border border-[#F1D9D9] bg-[#FDF2F2] p-3 text-[12px] text-[#A74A4A]"><Icon name="alert" className="h-4 w-4 shrink-0"/>{loadError}</div>}
    {error && <div role="alert" className="flex items-center gap-2 rounded-xl border border-[#F1D9D9] bg-[#FDF2F2] p-3 text-[12px] text-[#A74A4A]"><Icon name="alert" className="h-4 w-4 shrink-0"/><span className="flex-1">{error}</span><button type="button" aria-label="Dismiss error" onClick={() => setError("")}><Icon name="close" className="h-4 w-4"/></button></div>}
    {notice && <div role="status" className="flex items-center gap-2 rounded-xl border border-[#DDEBD0] bg-[#EFF8E6] p-3 text-[12px] font-bold text-[#527D23]"><Icon name="check" className="h-4 w-4"/>{notice}</div>}

    {/* WORKSPACE SWITCHER */}
    <div className={`${PANEL} flex flex-wrap items-center justify-between gap-3 p-3`}>
      <div className="flex flex-wrap gap-1 rounded-2xl border border-[#E5ECEF] bg-[#FAFDFD] p-1.5">
        {[{id:"builder",label:"Campaign builder",icon:"gift"},{id:"registry",label:"Campaign registry",icon:"layers"}].map(t => <button key={t.id} type="button" aria-pressed={tab === t.id} disabled={disabled} onClick={() => setTab(t.id)} className={`inline-flex items-center gap-2 rounded-xl px-3 py-2 text-[12px] font-extrabold transition disabled:opacity-50 ${tab === t.id ? "bg-gradient-to-br from-[#0094B6] to-[#087A97] text-white shadow-[0_4px_12px_rgba(0,148,182,0.22)]" : "text-[#6D7E8A] hover:bg-white hover:text-[#1C3B57]"}`}><Icon name={t.icon} className="h-4 w-4"/>{t.label}</button>)}
      </div>
      <span className="px-2 text-[11px] font-medium text-[#7B8D97]">{tab === "builder" ? "Configure → Simulate → Publish" : "Monitor and manage published campaigns"}</span>
    </div>

    {smsCampaign && <CampaignSmsPanel key={smsCampaign.id} campaign={smsCampaign} initialTemplate={smsCampaign.initialTemplate} initialMessage={smsCampaign.initialMessage} onClose={()=>setSmsCampaign(null)}/>}
    {smsDraft && <CampaignSmsPanel key="draft-sms" draft={smsDraft} initialTemplate={smsTemplate} initialMessage={smsMessage} onTemplateChange={setSmsTemplate} onMessageChange={setSmsMessage} onClose={()=>setSmsDraft(null)}/>}
    {tab === "builder" && <>
      <section className={`${PANEL} flex flex-wrap items-center gap-4 p-4`}><div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#EAF7FA] text-[#087A97]"><Icon name="sparkles"/></div><div className="min-w-[180px] flex-1"><h3 className="text-sm font-extrabold">Campaign SMS Studio</h3><p className="mt-1 text-xs text-[#607681]">Generate creative message styles using the current campaign settings.</p><label className="mt-3 flex items-start gap-2 text-xs font-bold"><input type="checkbox" checked={smsAfterActivation} disabled={disabled} onChange={e=>setSmsAfterActivation(e.target.checked)} className="accent-[#087A97]"/>Open SMS Studio after activation</label></div><button type="button" className={SECONDARY} disabled={disabled} onClick={()=>setSmsDraft({ ...p, historyServiceId:p.audience==='serviceHistory'?p.historyServiceId:'', rewardServiceId:isServiceReward(p)?p.rewardServiceId:'', days:['all','new','targeted','inactive'].includes(p.audience)?0:p.days, threshold:['orders','spend','serviceHistory','inactive'].includes(p.audience)?p.threshold:0, value:p.reward==='freeService'?0:p.value, startsAt:p.startsAt+':00+05:30',endsAt:p.endsAt+':00+05:30' })}><Icon name="sparkles" className="h-4 w-4"/>Preview SMS templates</button></section>
      {/* QUICK START */}
      <section className={`${PANEL} p-4 sm:p-5`}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><div><div className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#0094B6]">Quick start</div><h2 className="mt-1 text-[17px] font-extrabold tracking-[-0.025em]">Campaign templates</h2></div><span className="text-[11px] text-[#6D7E8A]">Choose a starting point, then customize.</span></div>
        <div className="grid grid-cols-4 gap-2.5 max-xl:grid-cols-2 max-[480px]:grid-cols-1">{PRESETS.map(x => <button key={x.name} type="button" disabled={disabled} onClick={() => applyPreset(x)} aria-pressed={preset === x.name} className={`flex min-w-0 items-center gap-3 rounded-xl border p-3 text-left transition disabled:opacity-50 ${preset === x.name ? "border-[#0094B6] bg-[#F0FAFC] ring-1 ring-[#0094B6]/15" : "border-[#E5ECEF] bg-[#FAFDFD] hover:border-[#BBDDE5] hover:bg-[#F2F8FA]"}`}><div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#EAF7FA] text-[#0094B6]"><Icon name={x.icon} className="h-4 w-4"/></div><div className="min-w-0 flex-1"><div className="text-[12px] font-extrabold">{x.name}</div><div className="text-[10px] leading-4 text-[#6D7E8A]">{x.detail}</div></div>{preset === x.name && <Icon name="check" className="h-4 w-4 shrink-0 text-[#0094B6]"/>}</button>)}</div>
      </section>

      {/* BUILDER + LIVE PREVIEW */}
      <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(300px,1fr)]">
        <section className={PANEL}>
          <div className="flex items-start justify-between gap-3 border-b border-[#E8EEF0] px-5 py-4"><div><div className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#0094B6]">Offer configuration</div><h2 className="mt-1 text-[18px] font-extrabold tracking-[-0.025em]">Design your campaign</h2><p className="mt-1 text-[11px] leading-5 text-[#6D7E8A]">Define the audience, reward and campaign rules.</p></div><button type="button" className={SECONDARY} disabled={disabled} onClick={() => applyPreset(PRESETS[0])}><Icon name="refresh" className="h-3.5 w-3.5"/>Reset</button></div>
          <fieldset disabled={disabled} className="min-w-0 border-0 p-0">
            <div className="border-b border-[#E8EEF0] p-5"><SectionHeading n="01" title="Campaign identity" subtitle="How the promotion appears to your customers."/><div className="grid gap-3.5 sm:grid-cols-2">{field("title", "Campaign title", { wide: true, placeholder: "e.g. 6th Order Reward" })}{field("description", "Customer message", { type: "textarea", wide: true, placeholder: "Explain the offer in customer-friendly language." })}{field("visibility", "Campaign visibility", { wide: true })}</div></div>
            <div className="border-b border-[#E8EEF0] p-5"><SectionHeading n="02" title="Customer eligibility" subtitle="Decide who qualifies using customer order history or audience rules."/><div className="grid gap-3.5 sm:grid-cols-2">
              {field("audience", "Target audience", { wide: true })}
              {p.audience === "orders" && field("orderCountMode", "Order qualification", { wide: true, hint: p.orderCountMode === "submitted" ? "Pending, Ongoing, Completed and Delivered. Uses order creation date. Rejected and cancelled orders are excluded." : "Completed and Delivered only. Uses completion date or creation-date fallback." })}
              {!['all','new','targeted','inactive'].includes(p.audience) && field("days", "Lookback period (days)", { type: "number", step: 1, hint: "0 = lifetime history" })}
              {['orders','spend','serviceHistory','inactive'].includes(p.audience) && field("threshold", { orders: "Minimum qualifying orders", spend: "Minimum historical spend (LKR)", serviceHistory: "Minimum service uses", inactive: "Minimum inactive days" }[p.audience], { type: "number", min: 1, step: p.audience === "spend" ? "any" : 1 })}
              {p.audience === "serviceHistory" && serviceField("historyServiceId", "Qualifying historical service", { hint: "Count previous purchases of this service." })}
              {p.audience === "targeted" && field("targets", "Target mobile numbers", { type: "textarea", wide: true, placeholder: "Separate mobile numbers with commas or new lines.", hint: "Maximum 1,000 normalized numbers." })}
              <div className="rounded-xl border border-[#D9EEF3] bg-[#F2FAFC] p-3 sm:col-span-2"><div className="flex items-start gap-2"><Icon name="users" className="mt-0.5 h-4 w-4 shrink-0 text-[#0094B6]"/><div><div className="text-[11px] font-extrabold text-[#087C99]">Eligibility rule</div><p className="mt-1 text-[12px] leading-5 text-[#526D7C]">{audienceTitle(p)}</p></div></div></div>
            </div></div>
            <div className="border-b border-[#E8EEF0] p-5"><SectionHeading n="03" title="Reward configuration" subtitle="Choose the discount mechanism and how customers can redeem it."/><div className="grid gap-3.5 sm:grid-cols-2">
              {field("reward", "Reward type", { wide: true })}
              {p.reward === "credit" && <div className="sm:col-span-2"><ServiceField name="creditReference" label="Reference service for credit (optional)" value={creditReference} onChange={selectCreditReference} groups={groups} hint="Copies the current discounted catalogue price into the reward amount. This is not a purchase restriction; you can also enter an amount manually."/><button type="button" className="mt-2 text-[11px] font-bold text-[#0094B6]" onClick={() => setCreditReference('')} disabled={!creditReference}>Clear reference</button></div>}
              {p.reward !== "freeService" && field("value", isPercent(p) ? "Discount percentage (%)" : "Reward amount (LKR)", { type: "number", min: 0.01, max: isPercent(p) ? 100 : undefined })}
              {isServiceReward(p) && serviceField("rewardServiceId", "Reward service", { hint: "Discount applies only to the selected service." })}
              {field("frequency", "Redemption frequency", { choices: frequencyChoices, hint: p.frequency === "repeat" ? "Customers earn again after redemption." : undefined })}
              {serviceField("requiredServiceId", "Required purchased service (optional)", { optional: true, hint: "Choose a service only if it must be included in the current order." })}
              {field("code", "Promo code", { wide: true, placeholder: "e.g. DELUXE20", hint: "Leave blank for no code requirement." })}
            </div></div>
            <div className="p-5"><SectionHeading n="04" title="Validity & restrictions" subtitle="Control timing, discount exposure and redemption limits."/><div className="grid gap-3.5 sm:grid-cols-2">
              {field("startsAt", "Campaign starts", { type: "datetime-local", hint: "Sri Lanka time (UTC+05:30)" })}
              {field("endsAt", "Campaign expires", { type: "datetime-local", hint: "Sri Lanka time (UTC+05:30)" })}
              {field("minBill", "Minimum bill (LKR)", { type: "number", hint: "0 = no minimum" })}
              {field("maxDiscount", "Maximum discount (LKR)", { type: "number", hint: "0 = no extra cap" })}
              {field("maxUses", "Total redemption limit", { type: "number", step: 1, hint: "0 = unlimited", wide: true })}
            </div></div>
          </fieldset>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-b-[22px] border-t border-[#E8EEF0] bg-[#FAFCFC] p-4 sm:px-5"><p className="max-w-[320px] text-[11px] leading-5 text-[#6D7E8A]">{result ? "Simulation complete. Review the audience below before publishing." : "Run a simulation to unlock campaign activation."}</p><button type="button" disabled={disabled} onClick={() => action("simulate")} className={PRIMARY}><Icon name={busy === "simulate" ? "refresh" : "chart"} className={`h-4 w-4 ${busy === "simulate" ? "animate-spin" : ""}`}/>{busy === "simulate" ? "Analyzing orders…" : "Run simulation"}</button></div>
        </section>

        {/* RIGHT COLUMN — live preview and bill calculator */}
        <aside className="min-w-0 space-y-4 xl:sticky xl:top-4">
          <section className={`${PANEL} overflow-hidden`}>
            <div className="border-b border-[#E8EEF0] p-4"><div className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#0094B6]">Live preview</div><h2 className="mt-1 text-[17px] font-extrabold">Customer offer card</h2><p className="mt-1 text-[11px] text-[#6D7E8A]">Illustrative customer-facing presentation</p></div>
            <div className="p-4"><div className="relative overflow-hidden rounded-[18px] bg-gradient-to-br from-[#1C3B57] to-[#143247] p-5 text-white shadow-[0_14px_32px_rgba(28,59,87,0.17)]"><div aria-hidden="true" className="absolute -right-14 -top-14 h-44 w-44 rounded-full border-[24px] border-white/5"/><div className="relative"><div className="flex items-center justify-between gap-2"><div className="grid h-11 w-11 place-items-center rounded-xl bg-white/10 text-[#8DD9E7]"><Icon name="gift" className="h-6 w-6"/></div><span className="rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[9px] font-extrabold uppercase tracking-wide text-[#C7E7EF]">{p.audience === "all" ? "Special offer" : "Customer reward"}</span></div><div className="mt-5 break-words text-[clamp(23px,2.3vw,34px)] font-extrabold leading-tight tracking-[-0.045em]">{rewardTitle(p)}</div><h3 className="mt-2 break-words text-[16px] font-bold">{p.title || "Campaign title"}</h3><p className="mt-2 whitespace-pre-wrap break-words text-[12px] leading-5 text-[#D1E0E8]">{p.description || "Your campaign message will appear here."}</p><div className="mt-4 border-t border-white/15 pt-3 text-[11px] leading-5 text-[#B9D0DD]">{audienceTitle(p)}{p.code && <div className="mt-1 break-all font-bold text-[#A9E4EE]">Code: {p.code.toUpperCase()}</div>}</div></div></div>
            <div className="mt-4 grid grid-cols-2 gap-2.5"><div className="rounded-xl bg-[#F2F7F9] p-3"><div className="text-[10px] font-bold uppercase tracking-wide text-[#7A8C96]">Starts</div><div className="mt-1 text-[12px] font-extrabold">{dateLabel(p.startsAt + ":00+05:30")}</div></div><div className="rounded-xl bg-[#F2F7F9] p-3"><div className="text-[10px] font-bold uppercase tracking-wide text-[#7A8C96]">Expires</div><div className="mt-1 text-[12px] font-extrabold">{dateLabel(p.endsAt + ":00+05:30")}</div></div></div></div>
          </section>
          <section className={`${PANEL} p-4`}><div className="flex items-center gap-2.5"><div className="grid h-9 w-9 place-items-center rounded-xl bg-[#EAF7FA] text-[#0094B6]"><Icon name="wallet" className="h-4 w-4"/></div><div><h2 className="text-[15px] font-extrabold">Bill impact preview</h2><p className="text-[10px] text-[#6D7E8A]">Illustrative calculation only</p></div></div>
            <label className="mt-4 block text-[12px] font-bold">Example order total (LKR)<input className={`${INPUT} mt-1.5`} type="number" min="0" step="any" value={bill} onChange={e => setBill(e.target.value)}/></label>
            {isServiceReward(p) && <label className="mt-3 block text-[12px] font-bold">{p.reward === "freeService" ? "One matching service price (LKR)" : "Total matching service price (LKR)"}<input className={`${INPUT} mt-1.5`} type="number" min="0" step="any" value={serviceAmount} onChange={e => setServiceAmount(e.target.value)}/></label>}
            <div className="mt-4 space-y-3 rounded-xl border border-[#E5ECEF] bg-[#FAFDFD] p-3.5"><div className="flex items-center justify-between gap-2 text-[12px]"><span className="text-[#6D7E8A]">Order total</span><b className="tabular-nums">{fmt(num(bill))}</b></div><div className="flex items-center justify-between gap-2 text-[12px]"><span className="text-[#6D7E8A]">Promotion discount</span><b className="text-[#527D23] tabular-nums">− {fmt(cut)}</b></div><div className="flex flex-wrap items-end justify-between gap-2 border-t border-dashed border-[#DCE6EA] pt-3"><span className="text-[10px] font-extrabold uppercase tracking-wide text-[#6D7E8A]">Final payable</span><span className="text-[24px] font-extrabold tracking-[-0.04em] text-[#1C3B57] tabular-nums">{fmt(Math.max(0, num(bill) - cut))}</span></div></div>
            <p className="mt-3 text-[10px] leading-5 text-[#6D7E8A]">Assumes an eligible customer, matching required services and a valid promo code where applicable. Final billing is validated by the server.</p>
          </section>
          <section className={`${PANEL} p-4`}><div className="mb-3 flex items-center justify-between gap-2"><h2 className="text-[15px] font-extrabold">Launch readiness</h2><span className={`rounded-full px-2 py-1 text-[10px] font-extrabold ${result ? TONES.green.chip : TONES.amber.chip}`}>{result ? "Simulated" : "Not simulated"}</span></div><div className="space-y-2.5">{[{t:"Campaign details entered",ok:!!p.title.trim()},{t:"Valid start and end dates",ok:Date.parse(p.endsAt+":00+05:30")>Date.parse(p.startsAt+":00+05:30")},{t:"Audience simulation completed",ok:!!result}].map(x => <div key={x.t} className="flex items-center gap-2 text-[12px] text-[#607681]"><Icon name={x.ok ? "check" : "info"} className={`h-4 w-4 shrink-0 ${x.ok ? "text-[#6FA62C]" : "text-[#94A2AA]"}`}/>{x.t}</div>)}</div><button type="button" disabled={disabled} onClick={() => action("simulate")} className={`${SECONDARY} mt-4 w-full`}><Icon name={busy === "simulate" ? "refresh" : "chart"} className={`h-4 w-4 ${busy === "simulate" ? "animate-spin" : ""}`}/>{busy === "simulate" ? "Analyzing…" : result ? "Run simulation again" : "Run audience simulation"}</button><button type="button" disabled={disabled || !result} onClick={() => action("activate")} className={`${PRIMARY} mt-2 w-full`}><Icon name="radio" className="h-4 w-4"/>{busy === "activate" ? "Publishing…" : "Activate campaign"}</button><p className="mt-2 text-[10px] leading-4 text-[#7B8D97]">Publishing uses your configured validity dates. Simulation is required after each rule change.</p></section>
        </aside>
      </div>

      {/* SIMULATION PANEL */}
      <section ref={simulationRef} className={`${PANEL} scroll-mt-5 overflow-hidden`}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E8EEF0] px-5 py-4"><div><div className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#0094B6]">Audience intelligence</div><h2 className="mt-1 text-[18px] font-extrabold tracking-[-0.025em]">Simulation results</h2><p className="mt-1 text-[11px] text-[#6D7E8A]">Historical eligibility and indicative campaign exposure.</p></div>{result && <span className="rounded-full bg-[#EFF8E6] px-3 py-1.5 text-[10px] font-extrabold text-[#527D23]">Simulation complete</span>}</div>
        {!result ? <Empty icon="chart" title={busy === "simulate" ? "Analyzing order history…" : "No simulation yet"} text="Configure your campaign and run the simulator to see eligible customers and potential discount exposure."/> : <div className="space-y-4 p-4 sm:p-5">
          <div className="grid grid-cols-4 gap-3 max-xl:grid-cols-2 max-[480px]:grid-cols-1"><Kpi label="Known customers" value={count(result.knownCustomers)} icon="users" hint="Unique normalized mobile numbers"/><Kpi label="Eligible customers" value={count(result.eligibleCustomers)} icon="check" tone="green" hint="Matching historical audience"/><Kpi label="Audience reach" value={result.knownCustomers ? `${reach.toFixed(1)}%` : "—"} icon="chart" hint="Share of known customers"/><Kpi label="One-use cost cap" value={cap == null ? "Variable" : fmt(cap)} icon="wallet" tone="amber" hint="Known audience only"/></div>
          <div className="rounded-xl border border-[#E5ECEF] bg-[#FAFDFD] p-4"><div className="mb-2 flex items-center justify-between gap-2 text-[12px] font-bold"><span>Known audience coverage</span><span className="text-[#0094B6]">{count(result.eligibleCustomers)} / {count(result.knownCustomers)}</span></div><div role="progressbar" aria-label="Audience reach" aria-valuenow={reach} aria-valuemin={0} aria-valuemax={100} className="h-2 overflow-hidden rounded-full bg-[#EDF2F3]"><div className="h-full rounded-full bg-gradient-to-r from-[#0094B6] to-[#6CB3C4] transition-all" style={{width:`${reach}%`}}/></div><p className="mt-2 text-[11px] leading-5 text-[#6D7E8A]">The cost cap assumes one redemption per eligible known customer, subject to the global limit. It excludes future entrants and repeat usage. Current-bill conditions and promo codes are validated at checkout. {p.audience === "all" ? "This offer can also be available to future customers; the simulator cannot count them in advance." : "Eligibility may change after this simulation."}</p></div>
          <div className="rounded-xl border border-[#E5ECEF] bg-white p-3.5"><div className="mb-2 flex items-center gap-2 text-[12px] font-extrabold"><Icon name="info" className="h-4 w-4 text-[#0094B6]"/>Data quality & calculation scope</div><div className="grid grid-cols-3 gap-2 max-sm:grid-cols-1">{[["Invalid mobile rows",result.invalidMobileOrders],["Creation-date proxies",result.proxyDateOrders],["Missing dates",result.unknownDates]].map(([t,v]) => <div key={t} className="rounded-lg bg-[#F5F8FA] p-2.5"><div className="text-[10px] text-[#6D7E8A]">{t}</div><div className="mt-1 text-[18px] font-extrabold tabular-nums">{count(v)}</div></div>)}</div><p className="mt-2 text-[11px] leading-5 text-[#6D7E8A]">{p.audience === "orders" && p.orderCountMode === "submitted" ? "Submitted mode uses the order creation date and counts Pending, Ongoing, Completed and Delivered. Rejected and cancelled orders are excluded." : "Completed and Delivered orders count. When completedAt is absent, the engine uses creation date as a proxy."} {p.audience === "orders" ? "Qualifying orders reflect the selected lookback period. Historical spend is the lifetime completed/delivered total." : "Historical columns show lifetime totals."}</p></div>
          <div className="overflow-hidden rounded-xl border border-[#E5ECEF]"><div className="flex flex-wrap items-center justify-between gap-3 p-3.5"><div><h3 className="text-[14px] font-extrabold">Eligible customer directory</h3><p className="mt-1 text-[11px] text-[#6D7E8A]">{count(filteredCustomers.length)} matching displayed records{result.truncated ? " · First 500 returned by API" : ""}</p></div><div className="w-full sm:w-[240px]"><Search value={customerQuery} onChange={v => {setCustomerQuery(v);setPage(1);}} placeholder="Search name or mobile…"/></div></div><div className="overflow-x-auto"><table className="w-full min-w-[640px] text-left text-[12px]"><thead className="border-y border-[#E5ECEF] bg-[#F6FAFB] text-[10px] font-extrabold uppercase tracking-wide text-[#6D7E8A]"><tr>{["Customer","Mobile number",p.audience === "orders" ? `Qualifying orders (${num(p.days) ? p.days + " days" : "lifetime"})` : "Completed orders","Lifetime historical spend",p.audience === "orders" && p.orderCountMode === "submitted" ? "Last qualifying submission" : "Last completion / proxy"].map(t => <th scope="col" key={t} className="whitespace-nowrap px-4 py-3">{t}</th>)}</tr></thead><tbody className="divide-y divide-[#E8EEF0]">{filteredCustomers.slice((currentPage-1)*pageSize,currentPage*pageSize).map(r => <tr key={r.mobile} className="hover:bg-[#FAFDFD]"><td className="px-4 py-3 font-bold">{r.name || "Unnamed customer"}</td><td className="whitespace-nowrap px-4 py-3 font-medium text-[#607681]">{r.mobile}</td><td className="px-4 py-3 font-bold tabular-nums">{p.audience === "orders" ? (r.qualifyingOrders == null ? "—" : count(r.qualifyingOrders)) : count(r.completed)}</td><td className="whitespace-nowrap px-4 py-3 tabular-nums">{fmt(r.spend)}</td><td className="whitespace-nowrap px-4 py-3 text-[#607681]">{dateLabel(r.lastOrder)}</td></tr>)}</tbody></table>{!filteredCustomers.length && <Empty icon="users" title="No matching customers" text="No eligible customer records match the current search."/>}</div><div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E5ECEF] bg-[#FAFCFC] p-3"><span className="text-[11px] text-[#6D7E8A]">Page {currentPage} of {pages}</span><div className="flex gap-2"><button type="button" className={SECONDARY} disabled={currentPage <= 1} onClick={() => setPage(currentPage-1)}>Previous</button><button type="button" className={SECONDARY} disabled={currentPage >= pages} onClick={() => setPage(currentPage+1)}>Next</button></div></div></div>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5ECEF] bg-[#FAFDFD] p-4"><div><div className="text-[13px] font-extrabold">Ready to publish?</div><p className="mt-1 text-[11px] text-[#6D7E8A]">The server will re-run the simulation on activation.</p></div><button type="button" className={PRIMARY} disabled={disabled} onClick={() => action("activate")}><Icon name="radio" className="h-4 w-4"/>{busy === "activate" ? "Publishing…" : "Activate campaign"}</button></div>
        </div>}
      </section>
    </>}

    {/* CAMPAIGN REGISTRY */}
    {tab === "registry" && <section className={`${PANEL} overflow-hidden`}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E8EEF0] px-5 py-4"><div><div className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#0094B6]">Campaign operations</div><h2 className="mt-1 text-[18px] font-extrabold tracking-[-0.025em]">Campaign registry</h2><p className="mt-1 text-[11px] text-[#6D7E8A]">Latest {count(campaigns.length)} campaigns (API returns up to 100).</p></div><button type="button" className={PRIMARY} disabled={disabled} onClick={() => {applyPreset(PRESETS[0]);setTab("builder");}}><Icon name="gift" className="h-4 w-4"/>New campaign</button></div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E8EEF0] p-4"><div className="flex flex-wrap gap-1 rounded-xl border border-[#E5ECEF] bg-[#FAFDFD] p-1.5">{["All","Active","Scheduled","Paused","Expired","Limit reached","Archived"].map(t => <button key={t} type="button" aria-pressed={statusFilter===t} onClick={() => setStatusFilter(t)} className={`rounded-lg px-3 py-1.5 text-[11px] font-extrabold transition ${statusFilter===t ? "bg-[#0094B6] text-white" : "text-[#6D7E8A] hover:bg-white"}`}>{t}</button>)}</div><div className="w-full sm:w-[240px]"><Search value={campaignQuery} onChange={setCampaignQuery} placeholder="Search campaigns…"/></div></div>
      <div className="overflow-x-auto"><table className="w-full min-w-[780px] text-left text-[12px]"><thead className="border-b border-[#E5ECEF] bg-[#F6FAFB] text-[10px] font-extrabold uppercase tracking-wide text-[#6D7E8A]"><tr>{["Campaign","Reward","Validity","Status","Redemptions","Action"].map(t => <th scope="col" key={t} className="px-4 py-3">{t}</th>)}</tr></thead><tbody className="divide-y divide-[#E8EEF0]">{filteredCampaigns.map(c => <tr key={c.id} className="hover:bg-[#FAFDFD]"><td className="max-w-[250px] px-4 py-4"><div className="flex items-center gap-2.5"><div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#EAF7FA] text-[#0094B6]"><Icon name="gift" className="h-4 w-4"/></div><div className="min-w-0"><button type="button" disabled={disabled||!!c.smsArchivedAt||c.displayStatus!=="Active"||c.visibility==="staff"} onClick={()=>setSmsCampaign(c)} className="break-words text-left font-extrabold enabled:hover:text-[#087A97] enabled:hover:underline disabled:cursor-default">{c.title}</button><div className="mt-1 text-[10px] leading-4 text-[#6D7E8A]">{OPTIONS.audience[c.audience] || c.audience}{c.audience === "orders" ? ` · ${c.orderCountMode === "submitted" ? "Submitted" : "Completed"}` : ""}</div></div></div></td><td className="px-4 py-4 font-bold">{rewardTitle(c)}</td><td className="whitespace-nowrap px-4 py-4 text-[#607681]"><div>{dateLabel(c.startsAt)}</div><div className="mt-1 text-[10px]">to {dateLabel(c.endsAt)}</div></td><td className="px-4 py-4"><Chip status={c.displayStatus}/></td><td className="px-4 py-4"><div className="font-extrabold tabular-nums">{count(c.redemptions)}{num(c.maxUses)>0 ? ` / ${count(c.maxUses)}` : ""}</div>{num(c.maxUses)>0 && <div className="mt-2 h-1.5 w-20 overflow-hidden rounded-full bg-[#EDF2F3]"><div className="h-full rounded-full bg-[#0094B6]" style={{width:`${Math.min(100,num(c.redemptions)/num(c.maxUses)*100)}%`}}/></div>}</td><td className="px-4 py-4"><button type="button" disabled={disabled || c.endsAt <= now} onClick={() => action(c.status === "paused" ? "resume" : "pause",c.id)} className={SECONDARY}><Icon name={c.status === "paused" ? "play" : "pause"} className="h-3.5 w-3.5"/>{c.status === "paused" ? "Resume" : "Pause"}</button><button type="button" className={`${SECONDARY} ml-1 mt-1`} disabled={disabled||!!c.smsArchivedAt} onClick={()=>setSmsCampaign(c)}>SMS Studio</button>{canDeleteCampaign(c,now)?<button type="button" disabled={disabled} onClick={()=>deleteCampaign(c)} className={`${SECONDARY} ml-1 mt-1 !border-red-200 !text-red-700`}>Delete · {deletionLabel(c,now)}</button>:<div className="mt-1 text-[10px] text-slate-500">{c.smsArchivedAt?"Archived · rewards retained":"Deletion unavailable"}</div>}</td></tr>)}</tbody></table>{!filteredCampaigns.length && <Empty icon="layers" title={loading ? "Loading campaigns…" : loadError ? "Campaigns unavailable" : "No campaigns found"} text={loadError ? "Refresh the campaign list to try again." : "Create a campaign or adjust your search filters."}/>}</div>
      <div className="border-t border-[#E8EEF0] bg-[#FAFCFC] px-5 py-3 text-[11px] text-[#6D7E8A]">Showing {count(filteredCampaigns.length)} of {count(campaigns.length)} loaded campaigns. Status reflects the validity period and redemption limit.</div>
    </section>}
  </main>;
}
