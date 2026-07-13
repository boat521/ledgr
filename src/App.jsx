import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";

// ===========================================================================
// Ledgr AI · AI subscription audit — v4 redesign
//
// THE MODEL — no quality ratings, no levels, no dots.
// For each job you cover, YOU pick your go-to tool. Everything else that can
// do that job is backup. A tool is cancellable when it's nobody's go-to.
// Ledgr proposes sensible defaults (specialists over bundled extras), but
// every call is yours — so the advice never depends on a quality claim.
//
// Storage: window.storage key "ledgr:v3" — schema unchanged from previous
// version, so existing audits load as-is. v2/v1 shapes are migrated.
// ===========================================================================

const KEYS = ["ledgr:v3", "ledgr:v2", "ledgr:v1"];
const SKIP = "__skip__";

// Hero treatment: "dark" inverts the summary band so the two numbers that
// matter read first; "light" keeps the whole page on paper. Flip and reload.
const BAND = "dark"; // "dark" | "light"
const store = (typeof window !== "undefined" && window.storage) || null;

const JOBS = {
  assistant: { label: "General assistant", short: "Assistant", color: "#6355C7" },
  coding:    { label: "Coding",            short: "Coding",    color: "#2277B8" },
  search:    { label: "Search & research", short: "Search",    color: "#0E8F84" },
  image:     { label: "Image generation",  short: "Images",    color: "#BC4A89" },
  video:     { label: "Video generation",  short: "Video",     color: "#C56A26" },
  voice:     { label: "Voice & speech",    short: "Voice",     color: "#12805F" },
  music:     { label: "Music generation",  short: "Music",     color: "#529433" },
  writing:   { label: "Writing & editing", short: "Writing",   color: "#9E7716" },
  slides:    { label: "Slides & decks",    short: "Slides",    color: "#8050BA" },
  notes:     { label: "Notes & docs",      short: "Notes",     color: "#626E7D" },
};
const JOB_ORDER = Object.keys(JOBS);

// `main` = jobs the tool is built for. `extra` = jobs it also does, bundled.
// A factual description of what the product IS, not a ranking of quality.
const LIBRARY = [
  { name: "ChatGPT Plus",   price: 20,  annual: null, main: ["assistant"],           extra: ["writing", "coding", "image", "search"] },
  { name: "ChatGPT Pro",    price: 200, annual: null, main: ["assistant"],           extra: ["writing", "coding", "image", "search"] },
  { name: "Claude Pro",     price: 20,  annual: 200,  main: ["assistant", "coding"], extra: ["writing"] },
  { name: "Claude Max",     price: 100, annual: null, main: ["assistant", "coding"], extra: ["writing"] },
  { name: "Google AI Pro",  price: 20,  annual: null, main: ["assistant"],           extra: ["search", "writing", "coding", "image"] },
  { name: "Poe",            price: 20,  annual: 200,  main: ["assistant"],           extra: ["coding", "image"] },
  { name: "Perplexity Pro", price: 20,  annual: 200,  main: ["search"],              extra: ["assistant", "writing"] },
  { name: "GitHub Copilot", price: 10,  annual: 100,  main: ["coding"],              extra: [] },
  { name: "Cursor Pro",     price: 20,  annual: 192,  main: ["coding"],              extra: [] },
  { name: "Midjourney",     price: 30,  annual: 288,  main: ["image"],               extra: [] },
  { name: "Leonardo AI",    price: 12,  annual: 120,  main: ["image"],               extra: [] },
  { name: "Ideogram",       price: 8,   annual: 84,   main: ["image"],               extra: [] },
  { name: "Runway",         price: 15,  annual: 144,  main: ["video"],               extra: ["image"] },
  { name: "Synthesia",      price: 29,  annual: 264,  main: ["video"],               extra: [] },
  { name: "HeyGen",         price: 29,  annual: 288,  main: ["video"],               extra: [] },
  { name: "Descript",       price: 24,  annual: 144,  main: ["video", "voice"],      extra: [] },
  { name: "ElevenLabs",     price: 22,  annual: 220,  main: ["voice"],               extra: [] },
  { name: "Suno",           price: 10,  annual: 96,   main: ["music"],               extra: [] },
  { name: "Jasper",         price: 49,  annual: 468,  main: ["writing"],             extra: [] },
  { name: "Grammarly",      price: 12,  annual: 144,  main: ["writing"],             extra: [] },
  { name: "Notion AI",      price: 10,  annual: 96,   main: ["notes"],               extra: ["writing"] },
  { name: "Gamma",          price: 10,  annual: 96,   main: ["slides"],              extra: [] },
];
const libByName = (n) => LIBRARY.find((l) => l.name === n);
const POPULAR = ["ChatGPT Plus", "Claude Pro", "Cursor Pro", "Perplexity Pro", "Midjourney", "GitHub Copilot"];
const SAMPLE = ["ChatGPT Plus", "Claude Pro", "GitHub Copilot", "Midjourney", "Perplexity Pro"];

const USAGE = [
  { key: "daily",  label: "Daily",  w: 3 },
  { key: "weekly", label: "Weekly", w: 2 },
  { key: "rarely", label: "Rarely", w: 1 },
  { key: "never",  label: "Never",  w: 0 },
];
const uw = (k) => USAGE.find((u) => u.key === k)?.w ?? 2;

// --------------------------------------------------------------------------
// Utilities
// --------------------------------------------------------------------------
const money = (n) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: Math.abs(n % 1) < 0.005 ? 0 : 2 });
const mo = (s) => (s.cycle === "yearly" ? s.price / 12 : s.price);
const allJobs = (s) => [...(s.main || []), ...(s.extra || [])];
const isMain = (s, j) => (s.main || []).includes(j);
const listWords = (a) =>
  a.length <= 1 ? a[0] || "" : a.length === 2 ? `${a[0]} and ${a[1]}` : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`;

// Pure helpers over the goTo map — explicit args so memo deps stay honest.
const jobsFor = (goTo, id) => Object.entries(goTo).filter(([, v]) => v === id).map(([j]) => j);
const isGoTo = (goTo, id) => Object.values(goTo).some((v) => v === id);

let idc = 1;
const newId = () => `s_${Date.now()}_${idc++}`;

function normalize(s) {
  const base = { ...s, id: s.id || newId(), usage: s.usage || "weekly", cycle: s.cycle === "yearly" ? "yearly" : "monthly" };
  const fresh = libByName(s.name);
  if (fresh) return { ...base, annual: fresh.annual, main: [...fresh.main], extra: [...fresh.extra] };
  if (Array.isArray(s.main)) return { ...base, extra: s.extra || [] };
  // migrate older shapes (jobs/caps scored 1–3)
  const src = s.jobs || s.caps || {};
  const main = [], extra = [];
  Object.entries(src).forEach(([j, v]) => (Number(v) >= 3 ? main : extra).push(j === "audio" ? "voice" : j));
  if (!main.length && extra.length) main.push(extra.shift());
  if (!main.length) main.push("assistant");
  return { ...base, main, extra };
}
const fromLib = (name, usage = "weekly") => {
  const t = libByName(name);
  return { name: t.name, price: t.price, cycle: "monthly", annual: t.annual, main: [...t.main], extra: [...t.extra], usage, id: newId() };
};

// --------------------------------------------------------------------------
// Animated number
// --------------------------------------------------------------------------
function useCountUp(target, ms = 420) {
  const [v, setV] = useState(target);
  const cur = useRef(target);
  useEffect(() => { cur.current = v; });
  useEffect(() => {
    const a = cur.current, b = target;
    if (a === b) return;
    const start = performance.now();
    let raf;
    const tick = (t) => {
      const p = Math.min(1, (t - start) / ms), e = 1 - Math.pow(1 - p, 3);
      setV(a + (b - a) * e);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}
const Counted = ({ value, per = "", className = "amt" }) => {
  const v = useCountUp(value);
  return <span className={className}>{money(v)}{per && <em>{per}</em>}</span>;
};

// Editable / static price
function Amt({ value, per = "/mo", onEdit, tone }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const ref = useRef(null);
  useEffect(() => { if (editing && ref.current) ref.current.select(); }, [editing]);
  const commit = () => { const v = parseFloat(draft); if (!isNaN(v) && v >= 0) onEdit(v); setEditing(false); };
  if (editing) return (
    <span className="amt editing"><span className="cur">$</span>
      <input ref={ref} type="number" min="0" step="0.01" value={draft} aria-label="Price"
        onChange={(e) => setDraft(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === "Enter") commit(); if (e.key === "Escape") setEditing(false); }} />
    </span>
  );
  if (onEdit) return (
    <button className="amt edit" title="Edit price" onClick={() => { setDraft(String(Number(value.toFixed(2)))); setEditing(true); }}>
      {money(value)}<em>{per}</em>
    </button>
  );
  return <span className={`amt ${tone || ""}`}>{money(value)}<em>{per}</em></span>;
}

// --------------------------------------------------------------------------
// Layout atoms
// --------------------------------------------------------------------------
const Row = ({ label, children, strong, thin, indent }) => (
  <div className={`row ${strong ? "strong" : ""} ${thin ? "thin" : ""} ${indent ? "ind" : ""}`}>
    <span className="row-l">{label}</span><span className="row-d" /><span className="row-v">{children}</span>
  </div>
);
const Head = ({ n, title, meta }) => (
  <div className="head">
    {n && <span className="hn">{n}</span>}<span className="ht">{title}</span><span className="hr" />
    {meta && <span className="hm">{meta}</span>}
  </div>
);

// ===========================================================================
// Top bar
// ===========================================================================
function TopBar({ showActions, persistent, onExport, onPrint, clearArmed, onClear }) {
  return (
    <header className="topbar">
      <div className="topbar-in">
        <div className="logo">
          <span className="glyph" aria-hidden="true" />
          <span className="wm">Ledgr<span className="ai">AI</span></span>
        </div>
        <div className="top-r">
          {showActions && (
            <nav className="top-acts" aria-label="Audit actions">
              <button className="link" onClick={onExport}>export</button>
              <span className="tsep" aria-hidden="true" />
              <button className="link" onClick={onPrint}>print</button>
              <span className="tsep" aria-hidden="true" />
              <button className={`link ${clearArmed ? "danger" : ""}`} onClick={onClear}>
                {clearArmed ? "confirm clear?" : "clear"}
              </button>
            </nav>
          )}
          <span className="pill">{persistent ? "Private · saved on this device" : "Private · this session only"}</span>
        </div>
      </div>
    </header>
  );
}

// ===========================================================================
// Statement band — the one place the audit speaks in a raised voice
// ===========================================================================
function Hero({ totalMo, savingsMo, annualTotal, comp, planCount }) {
  const clean = savingsMo <= 0;
  return (
    <section className={`band band-${BAND}`} style={{ "--i": 0 }}>
      <div className="band-stats">
        <div className="bstat">
          <span className="bstat-l">Monthly spend</span>
          <Counted value={totalMo} className="bstat-big" />
          <span className="bstat-s">{money(totalMo * 12)} per year</span>
        </div>
        <div className="bdiv" aria-hidden="true" />
        <div className="bstat">
          <span className="bstat-l">Potential savings</span>
          {clean
            ? <span className="bstat-big clean">$0 · clean ✓</span>
            : <Counted value={savingsMo * 12} per="/yr" className="bstat-big marker" />}
          <span className="bstat-s">
            {clean
              ? "every tool is your go-to for something"
              : `cancel ${planCount} ${planCount === 1 ? "tool" : "tools"}${annualTotal > 0 ? ` · +${money(annualTotal)}/yr on annual billing` : ""}`}
          </span>
        </div>
      </div>
      {comp.length > 0 && (
        <div className="band-alloc">
          <div className="band-meter" role="img" aria-label="Spend by category">
            {comp.map(({ job, amt }) => (
              <span key={job} style={{ flexGrow: amt, background: JOBS[job].color }} title={`${JOBS[job].label} — ${money(amt)}/mo`} />
            ))}
          </div>
          <div className="band-legend">
            {comp.map(({ job, amt }) => (
              <span key={job} className="leg" title={JOBS[job].label}>
                <i style={{ background: JOBS[job].color }} aria-hidden="true" />{JOBS[job].short}<b>{money(amt)}</b>
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

// ===========================================================================
// 01 · Go-to picker
// ===========================================================================
function JobPicker({ jobMap, goTo, onPick }) {
  const activeJobs = Object.values(goTo).filter(Boolean).length;
  return (
    <section className="card lift" style={{ "--i": 1 }}>
      <Head n="01" title="Your go-to tools" meta={`${activeJobs} ${activeJobs === 1 ? "job" : "jobs"} you actually do`} />
      <p className="hint">For each job, which tool do you actually reach for? Everything else is backup — and backup is what you can cancel. If you never do a job, say so.</p>
      <div className="jobs">
        {Object.entries(jobMap).map(([job, can]) => {
          const chosenId = goTo[job];
          const off = chosenId == null;
          const others = can.filter((s) => s.id !== chosenId);
          return (
            <div key={job} className={`job ${off ? "off" : ""}`}>
              <div className="job-l"><i style={{ background: off ? "var(--dot-off)" : JOBS[job].color }} aria-hidden="true" />{JOBS[job].label}</div>
              <div className="job-d" aria-hidden="true" />
              <div className="job-r">
                <select className={`sel goto ${off ? "off" : ""}`} value={off ? SKIP : chosenId}
                  onChange={(e) => onPick(job, e.target.value)}
                  style={off ? undefined : { borderColor: `${JOBS[job].color}66`, color: JOBS[job].color }}
                  aria-label={`Go-to tool for ${JOBS[job].label}`}>
                  {can.map((s) => <option key={s.id} value={s.id}>{s.name}{isMain(s, job) ? "" : " (bundled)"}</option>)}
                  <option value={SKIP}>— I don't do this —</option>
                </select>
                {!off && others.length > 0 && <span className="job-else">also: {others.map((s) => s.name).join(", ")}</span>}
                {off && <span className="job-else warn">{can.length} {can.length === 1 ? "tool" : "tools"} paying for it anyway</span>}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

// ===========================================================================
// 02 · Cut plan + simulator
// ===========================================================================
function CutPlan({ plan, savingsMo, subs, cutSet, sim, onToggleSim, onResetSim, totalMo, after, saved, onCancelled }) {
  return (
    <section className="card lift" style={{ "--i": 2 }}>
      <Head n="02" title="Cut plan" meta={plan.length ? `${plan.length} to cancel · +${money(savingsMo * 12)}/yr` : "nothing to cut"} />
      {plan.length === 0 ? (
        <p className="ok">✓ Nothing to cut — every tool is your go-to for something.</p>
      ) : (
        <ol className="steps">
          {plan.map((p, i) => (
            <li key={p.tool.id} className={p.kind}>
              <span className="sn" aria-hidden="true">{i + 1}</span>
              <div className="sbody">
                <Row thin label={<b>Cancel {p.tool.name}</b>}><span className="save">+{money(p.save * 12)}/yr</span></Row>
                <p className="swhy">
                  {p.kind === "idle"
                    ? <>You said you use it "{p.tool.usage}" — even though it's your go-to for {listWords(p.jobs.map((j) => JOBS[j].label.toLowerCase()))}. Cancel it only if you're done with that.</>
                    : p.by.length
                      ? <>It isn't your go-to for anything. You reach for <b>{listWords(p.by)}</b> instead.</>
                      : p.dropped.length
                        ? <>You said you don't do {listWords(p.dropped.map((j) => JOBS[j].label.toLowerCase()))} — so this is paying for nothing.</>
                        : <>It isn't your go-to for anything, so it's doing no work.</>}
                </p>
                <button className="mini done" onClick={() => onCancelled(p.tool.id)}>✓ cancelled it — remove from audit</button>
              </div>
            </li>
          ))}
        </ol>
      )}

      <div className="sim">
        <div className="head sub">
          <span className="ht">Simulate</span><span className="hr" />
          {sim && <button className="link" onClick={onResetSim}>reset to plan</button>}
          <span className="hm sim-fig">
            <s>{money(totalMo)}</s><span className="ar" aria-hidden="true">→</span><b>{money(after)}/mo</b>
          </span>
        </div>
        <div className="simbar" aria-hidden="true"><span style={{ width: `${totalMo > 0 ? (after / totalMo) * 100 : 100}%` }} /></div>
        <div className="toggles">
          {subs.map((s) => {
            const off = cutSet.has(s.id);
            return (
              <button key={s.id} className={`tog ${off ? "cut" : "keep"}`} onClick={() => onToggleSim(s.id)} aria-pressed={!off}
                aria-label={`${off ? "Keep" : "Cut"} ${s.name}`}>
                <span className="tog-n">{s.name}</span><span className="tog-p">{money(mo(s))}</span>
              </button>
            );
          })}
        </div>
        {saved > 0 && <p className="sim-out">Cancelling {cutSet.size} {cutSet.size === 1 ? "tool" : "tools"} saves <b>{money(saved * 12)}/yr</b>.</p>}
      </div>
    </section>
  );
}

// ===========================================================================
// Line items (add bar merged in)
// ===========================================================================
function LineItems({ subs, planById, goTo, totalMo, onAdd, onPatch, onRemove, onSetPrice, onToMonthly }) {
  return (
    <section className="card" style={{ "--i": 3 }}>
      <Head title="Line items" meta={`${subs.length} ${subs.length === 1 ? "tool" : "tools"} · ${money(totalMo)}/mo`} />
      <AddBar onAdd={onAdd} existing={subs} />
      <ul className="items">
        {subs.map((s) => {
          const p = planById.get(s.id);
          const mine = jobsFor(goTo, s.id);
          return (
            <li key={s.id} className={`item ${p ? p.kind : ""}`}>
              <div className="i-top">
                <span className="i-name">
                  {s.name}
                  {s.cycle === "yearly" && <button className="yr" onClick={() => onToMonthly(s)} title="Switch back to monthly billing">yearly</button>}
                  {p && <span className={`fl ${p.kind}`}>{p.kind === "covered" ? "cancel" : "barely used"}</span>}
                </span>
                <span className="i-dots" aria-hidden="true" />
                <select className={`sel use ${uw(s.usage) <= 1 ? "low" : ""}`} value={s.usage}
                  onChange={(e) => onPatch(s.id, { usage: e.target.value })} aria-label={`Usage for ${s.name}`}>
                  {USAGE.map((u) => <option key={u.key} value={u.key}>{u.label}</option>)}
                </select>
                <Amt value={mo(s)} onEdit={(v) => onSetPrice(s.id, v)} />
                <button className="del" onClick={() => onRemove(s.id)} aria-label={`Remove ${s.name}`}>×</button>
              </div>
              <div className="i-role">
                {mine.length > 0
                  ? <>Your go-to for {mine.map((j) => (
                      <span key={j} className="rtag" style={{ color: JOBS[j].color, borderColor: `${JOBS[j].color}40`, background: `${JOBS[j].color}0d` }}>{JOBS[j].short}</span>
                    ))}</>
                  : <span className="rnone">Backup only — not your go-to for anything</span>}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="total"><span>Total</span><span className="row-d" /><Counted value={totalMo} per="/mo" /></div>
    </section>
  );
}

// ===========================================================================
// Add bar — library search + custom entry
// ===========================================================================
function AddBar({ onAdd, existing, autoFocus }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const [usage, setUsage] = useState("weekly");
  const [custom, setCustom] = useState(false);
  const [cPrice, setCPrice] = useState("");
  const [cJob, setCJob] = useState("assistant");
  const have = new Set(existing.map((s) => s.name));
  const matches = LIBRARY.filter((t) => t.name.toLowerCase().includes(q.trim().toLowerCase()) && !have.has(t.name)).slice(0, 6);
  const noMatch = q.trim().length > 1 && matches.length === 0;

  const pick = (t) => {
    onAdd({ name: t.name, price: t.price, cycle: "monthly", annual: t.annual, main: [...t.main], extra: [...t.extra], usage });
    setQ(""); setOpen(false); setCustom(false); setHi(0);
  };
  const addCustom = () => {
    const p = parseFloat(cPrice);
    const name = q.trim();
    if (!name || isNaN(p) || p < 0 || have.has(name)) return;
    onAdd({ name, price: p, cycle: "monthly", main: [cJob], extra: [], usage });
    setQ(""); setCPrice(""); setCustom(false);
  };
  const onKey = (e) => {
    if (!open || !matches.length) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setHi((i) => (i + 1) % matches.length); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setHi((i) => (i - 1 + matches.length) % matches.length); }
    else if (e.key === "Enter") { e.preventDefault(); pick(matches[Math.min(hi, matches.length - 1)]); }
    else if (e.key === "Escape") setOpen(false);
  };

  return (
    <div className="addwrap">
      <div className="addbar">
        <div className="ac">
          <input value={q} placeholder="Add a tool — search the library…" autoFocus={autoFocus}
            onChange={(e) => { setQ(e.target.value); setOpen(true); setCustom(false); setHi(0); }}
            onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
            onKeyDown={onKey} aria-label="Search tools" autoComplete="off" />
          {open && matches.length > 0 && (
            <ul className="aclist" role="listbox">
              {matches.map((t, i) => (
                <li key={t.name}>
                  <button className={i === hi ? "hi" : ""} role="option" aria-selected={i === hi}
                    onMouseEnter={() => setHi(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(t)}>
                    <span>{t.name}</span><span className="cprice">{money(t.price)}/mo</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <select className="sel" value={usage} onChange={(e) => setUsage(e.target.value)} aria-label="How often you use it">
          {USAGE.map((u) => <option key={u.key} value={u.key}>{u.label}</option>)}
        </select>
      </div>
      {noMatch && !custom && <button className="mini wide" onClick={() => setCustom(true)}>add "{q.trim()}" manually</button>}
      {custom && (
        <div className="cform">
          <input type="number" min="0" step="0.01" placeholder="$/mo" value={cPrice} aria-label="Price per month"
            onChange={(e) => setCPrice(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") addCustom(); }} />
          <select className="sel" value={cJob} onChange={(e) => setCJob(e.target.value)} aria-label="What it's for">
            {Object.entries(JOBS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
          <button className="cta" onClick={addCustom} disabled={!cPrice}>Add "{q.trim()}"</button>
        </div>
      )}
    </div>
  );
}

// ===========================================================================
// Side cards
// ===========================================================================
function Alternatives({ swaps, swapBest }) {
  return (
    <section className="card" style={{ "--i": 4 }}>
      <Head title="Cheaper alternatives" meta={`up to +${money(swapBest)}/yr`} />
      <p className="hint">Built for the same job you rely on this for, and cheaper.</p>
      {swaps.map(({ tool, tm, need, alts }) => (
        <div key={tool.id} className="ov">
          <Row thin label={<><b>{tool.name}</b> <span className="tiny">your {listWords(need.map((j) => JOBS[j].short.toLowerCase()))} tool</span></>}>
            <Amt value={tm} tone="dim" />
          </Row>
          {alts.map((a) => (
            <Row key={a.name} thin indent label={<>→ {a.name}</>}>
              <Amt value={a.price} /><span className="save">−{money((tm - a.price) * 12)}/yr</span>
            </Row>
          ))}
        </div>
      ))}
    </section>
  );
}

function AnnualBilling({ annualWins, annualTotal, onApply }) {
  return (
    <section className="card" style={{ "--i": 5 }}>
      <Head title="Annual billing" meta={`+${money(annualTotal)}/yr`} />
      <p className="hint">Same tools, same access — billed yearly.</p>
      {annualWins.map(({ tool, save }) => (
        <Row key={tool.id} thin label={<>{tool.name} <span className="tiny">{money(mo(tool) * 12)} → {money(tool.annual)}</span></>}>
          <span className="save">+{money(save)}/yr</span>
          <button className="mini" onClick={() => onApply(tool)}>apply</button>
        </Row>
      ))}
    </section>
  );
}

// ===========================================================================
// Empty state
// ===========================================================================
function EmptyState({ onAdd, onAddNamed, onSample, existing, dateStr }) {
  return (
    <main className="wrap intro-wrap">
      <section className="intro">
        <p className="kick">AI subscription audit</p>
        <h1>Find the AI subscriptions<br />you <span className="hl"><span className="hl-t">don't need</span></span>.</h1>
        <p className="sub">Add what you pay for, then tell Ledgr which tool you actually reach for. Anything that isn't your go-to for something is money you're burning.</p>
        <div className="hsteps" aria-label="How it works">
          {["Add what you pay for", "Pick your go-to per job", "Cancel the backups"].map((t, i) => (
            <span key={t} className="hstep"><i>{i + 1}</i>{t}</span>
          ))}
        </div>
      </section>
      <div className="card lift" style={{ "--i": 0 }}>
        <Head title="Open audit" meta={dateStr} />
        <p className="hint">Tap the tools you pay for.</p>
        <div className="chips">
          {POPULAR.map((n) => (
            <button key={n} className="chip" onClick={() => onAddNamed(n)}>
              <span className="cplus" aria-hidden="true">+</span>{n}<span className="cprice">{money(libByName(n).price)}</span>
            </button>
          ))}
        </div>
        <div className="divider" aria-hidden="true"><span>or</span></div>
        <AddBar onAdd={onAdd} existing={existing} />
        <div className="foot-acts"><button className="link" onClick={onSample}>load an example stack →</button></div>
      </div>
    </main>
  );
}

const Skeleton = () => (
  <main className="wrap" aria-busy="true" aria-label="Loading your audit">
    <div className="band skel-band"><span className="sh w30" /><span className="sh w55 tall" /><span className="sh w40" /></div>
    <div className="card"><span className="sh w25" /><span className="sh w80" /><span className="sh w70" /><span className="sh w60" /></div>
  </main>
);

// ===========================================================================
// App
// ===========================================================================
export default function App() {
  const [subs, setSubs] = useState([]);
  const [picks, setPicks] = useState({});   // job -> tool id, or SKIP
  const [loaded, setLoaded] = useState(false);
  const [undo, setUndo] = useState(null);
  const [sim, setSim] = useState(null);
  const [clearArmed, setClearArmed] = useState(false);

  // ---- persistence -------------------------------------------------------
  useEffect(() => {
    (async () => {
      try {
        if (!store) return;
        for (const k of KEYS) {
          let r = null;
          try { r = await store.get(k); } catch (e) { continue; }
          if (r && r.value) {
            const d = JSON.parse(r.value);
            const list = Array.isArray(d) ? d : d.subs || [];
            setSubs(list.map(normalize));
            if (!Array.isArray(d) && d.picks) setPicks(d.picks);
            break;
          }
        }
      } catch (e) { /* first run */ } finally { setLoaded(true); }
    })();
  }, []);

  useEffect(() => {
    if (!loaded || !store) return;
    const t = setTimeout(() => { try { store.set(KEYS[0], JSON.stringify({ subs, picks }))?.catch?.(() => {}); } catch (e) {} }, 250);
    return () => clearTimeout(t);
  }, [subs, picks, loaded]);

  useEffect(() => { if (!undo) return; const t = setTimeout(() => setUndo(null), 6500); return () => clearTimeout(t); }, [undo]);
  useEffect(() => { if (!clearArmed) return; const t = setTimeout(() => setClearArmed(false), 3500); return () => clearTimeout(t); }, [clearArmed]);

  // ---- derived model -----------------------------------------------------
  const jobMap = useMemo(() => {
    const m = {};
    JOB_ORDER.forEach((j) => {
      const can = subs.filter((s) => allJobs(s).includes(j));
      if (can.length) m[j] = can;
    });
    return m;
  }, [subs]);

  // Default go-to: prefer a tool built for the job, then the one used most,
  // then the cheapest. Every default is overridable.
  const goTo = useMemo(() => {
    const defaultPick = (job, can) => {
      const built = can.filter((s) => isMain(s, job));
      const pool = built.length ? built : can;
      return [...pool].sort((a, b) => uw(b.usage) - uw(a.usage) || mo(a) - mo(b))[0]?.id;
    };
    const g = {};
    Object.entries(jobMap).forEach(([job, can]) => {
      if (picks[job] === SKIP) { g[job] = null; return; }
      const chosen = picks[job];
      g[job] = can.some((s) => s.id === chosen) ? chosen : defaultPick(job, can);
    });
    return g;
  }, [jobMap, picks]);

  const totalMo = useMemo(() => subs.reduce((a, s) => a + mo(s), 0), [subs]);

  const comp = useMemo(() => {
    const m = {};
    subs.forEach((s) => {
      const j = jobsFor(goTo, s.id)[0] || (s.main || [])[0] || allJobs(s)[0];
      m[j] = (m[j] || 0) + mo(s);
    });
    return Object.entries(m).map(([job, amt]) => ({ job, amt })).sort((a, b) => b.amt - a.amt);
  }, [subs, goTo]);

  const plan = useMemo(() => {
    const out = [];
    subs.forEach((s) => {
      if (!isGoTo(goTo, s.id)) {
        const js = allJobs(s);
        const covered = js.filter((j) => goTo[j]);
        const dropped = js.filter((j) => picks[j] === SKIP);
        const by = [...new Set(covered.map((j) => subs.find((x) => x.id === goTo[j])?.name).filter(Boolean))];
        out.push({ tool: s, kind: "covered", by, jobs: covered, dropped, save: mo(s) });
      } else if (uw(s.usage) <= 1) {
        out.push({ tool: s, kind: "idle", jobs: jobsFor(goTo, s.id), save: mo(s) });
      }
    });
    return out.sort((a, b) => b.save - a.save);
  }, [subs, goTo, picks]);

  const planIds = useMemo(() => new Set(plan.map((p) => p.tool.id)), [plan]);
  const planById = useMemo(() => new Map(plan.map((p) => [p.tool.id, p])), [plan]);
  const savingsMo = useMemo(() => plan.reduce((a, p) => a + p.save, 0), [plan]);

  const annualWins = useMemo(() =>
    subs.filter((s) => s.cycle === "monthly" && s.annual && !planIds.has(s.id) && s.annual < mo(s) * 12)
      .map((s) => ({ tool: s, save: mo(s) * 12 - s.annual })).sort((a, b) => b.save - a.save), [subs, planIds]);
  const annualTotal = useMemo(() => annualWins.reduce((a, x) => a + x.save, 0), [annualWins]);

  const swaps = useMemo(() => {
    const owned = new Set(subs.map((s) => s.name));
    return subs.filter((s) => isGoTo(goTo, s.id)).map((t) => {
      const need = jobsFor(goTo, t.id), tm = mo(t);
      const alts = LIBRARY.filter((l) => !owned.has(l.name) && l.price < tm && need.every((j) => l.main.includes(j)))
        .sort((a, b) => a.price - b.price).slice(0, 2);
      return { tool: t, tm, need, alts };
    }).filter((x) => x.alts.length);
  }, [subs, goTo]);
  const swapBest = useMemo(() => swaps.reduce((a, s) => a + (s.tm - s.alts[0].price) * 12, 0), [swaps]);

  // ---- simulator ---------------------------------------------------------
  const cutSet = sim ?? planIds;
  const after = subs.filter((s) => !cutSet.has(s.id)).reduce((a, s) => a + mo(s), 0);
  const saved = totalMo - after;
  const toggleSim = useCallback((id) => {
    setSim((prev) => {
      const base = prev ?? planIds;
      const n = new Set(base);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  }, [planIds]);
  const goToKey = JSON.stringify(goTo);
  useEffect(() => { setSim(null); }, [subs.length, goToKey]);

  // ---- actions -----------------------------------------------------------
  const add = useCallback((s) => setSubs((p) => [...p, { ...s, id: newId() }]), []);
  const addNamed = useCallback((n) => setSubs((p) => (p.some((x) => x.name === n) ? p : [...p, fromLib(n)])), []);
  const loadSample = useCallback(() => { setPicks({}); setSubs(SAMPLE.map((n, i) => fromLib(n, i === 2 ? "rarely" : "weekly"))); }, []);
  const remove = useCallback((id) => {
    setSubs((p) => {
      const t = p.find((x) => x.id === id);
      if (t) setUndo({ list: p, picks: null, label: t.name });
      return p.filter((s) => s.id !== id);
    });
    // prune any pick pointing at the removed tool so defaults recompute cleanly
    setPicks((pk) => {
      const next = {};
      let changed = false;
      Object.entries(pk).forEach(([j, v]) => { if (v === id) { changed = true; } else next[j] = v; });
      if (changed) setUndo((u) => (u ? { ...u, picks: pk } : u));
      return changed ? next : pk;
    });
  }, []);
  const clearAll = useCallback(() => {
    if (!clearArmed) { setClearArmed(true); return; }
    setClearArmed(false);
    setSubs((p) => { if (p.length) setUndo({ list: p, picks: null, label: "the whole audit" }); return []; });
    setPicks((pk) => { setUndo((u) => (u ? { ...u, picks: pk } : u)); return {}; });
  }, [clearArmed]);
  const patch = useCallback((id, o) => setSubs((p) => p.map((s) => (s.id === id ? { ...s, ...o } : s))), []);
  const setPrice = useCallback((id, v) => setSubs((p) => p.map((s) => (s.id === id ? { ...s, price: s.cycle === "yearly" ? v * 12 : v } : s))), []);
  const toMonthly = useCallback((s) => patch(s.id, { cycle: "monthly", price: libByName(s.name)?.price ?? Number((s.price / 12).toFixed(2)) }), [patch]);
  const applyAnnual = useCallback((tool) => patch(tool.id, { cycle: "yearly", price: tool.annual }), [patch]);
  const restoreUndo = useCallback(() => {
    if (!undo) return;
    setSubs(undo.list);
    if (undo.picks) setPicks(undo.picks);
    setUndo(null);
  }, [undo]);

  const exportTxt = useCallback(() => {
    const pad = (s, n) => String(s).padEnd(n);
    const t = ["LEDGR AI — SUBSCRIPTION AUDIT", new Date().toLocaleDateString("en-US", { dateStyle: "long" }), "",
      "YOUR GO-TO TOOLS",
      ...Object.entries(goTo).map(([j, id]) => `  ${pad(JOBS[j].label, 20)} ${id ? subs.find((s) => s.id === id)?.name : "— not a job you do —"}`), "",
      "LINE ITEMS", ...subs.map((s) => `  ${pad(s.name, 18)}${money(mo(s)).padStart(8)}/mo  ${s.usage}`),
      "", `Monthly total  ${money(totalMo)}`, `Yearly total   ${money(totalMo * 12)}`, `Could save     ${money(savingsMo * 12)}/yr`,
      annualTotal > 0 ? `Annual billing ${money(annualTotal)}/yr` : "", "", "CUT PLAN",
      ...plan.map((p, i) => `${i + 1}. Cancel ${p.tool.name} (+${money(p.save * 12)}/yr)`)].filter(Boolean).join("\n");
    const url = URL.createObjectURL(new Blob([t], { type: "text/plain" }));
    const a = document.createElement("a"); a.href = url; a.download = "ledgr-audit.txt"; a.click(); URL.revokeObjectURL(url);
  }, [goTo, subs, totalMo, savingsMo, annualTotal, plan]);

  const onPick = useCallback((job, val) => setPicks((p) => ({ ...p, [job]: val })), []);

  const empty = loaded && subs.length === 0;
  const dateStr = new Date().toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" }).toUpperCase();

  return (
    <div className="app">
      <style>{CSS}</style>

      <TopBar showActions={loaded && subs.length > 0} persistent={!!store}
        onExport={exportTxt} onPrint={() => window.print()} clearArmed={clearArmed} onClear={clearAll} />

      {!loaded ? (
        <Skeleton />
      ) : empty ? (
        <EmptyState onAdd={add} onAddNamed={addNamed} onSample={loadSample} existing={subs} dateStr={dateStr} />
      ) : (
        <main className="wrap">
          <Hero totalMo={totalMo} savingsMo={savingsMo} annualTotal={annualTotal} comp={comp} planCount={plan.length} />
          <div className="cols">
            <div className="stack">
              <JobPicker jobMap={jobMap} goTo={goTo} onPick={onPick} />
              <CutPlan plan={plan} savingsMo={savingsMo} subs={subs} cutSet={cutSet} sim={sim}
                onToggleSim={toggleSim} onResetSim={() => setSim(null)}
                totalMo={totalMo} after={after} saved={saved} onCancelled={remove} />
            </div>
            <div className="stack">
              <LineItems subs={subs} planById={planById} goTo={goTo} totalMo={totalMo}
                onAdd={add} onPatch={patch} onRemove={remove} onSetPrice={setPrice} onToMonthly={toMonthly} />
              {swaps.length > 0 && <Alternatives swaps={swaps} swapBest={swapBest} />}
              {annualWins.length > 0 && <AnnualBilling annualWins={annualWins} annualTotal={annualTotal} onApply={applyAnnual} />}
            </div>
          </div>
        </main>
      )}

      <div className="undo-live" aria-live="polite">
        {undo && (
          <div className="undo" role="status">
            <span>Removed {undo.label}</span>
            <button onClick={restoreUndo}>Undo</button>
          </div>
        )}
      </div>
      <footer className="foot">Ledgr doesn't rank tool quality — you pick your go-to, we do the math. Prices are typical published rates; click any figure to correct it.</footer>
    </div>
  );
}

// ===========================================================================
// Design system
// ===========================================================================
const CSS = `
@import url('https://fonts.googleapis.com/css2?family=Archivo:wght@700;800&family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500;600&display=swap');

/* ---- tokens ---- */
:root{
  --paper:#F2F1EC;--card:#FFFFFF;--ink:#15171B;--ink-2:#585C64;--ink-3:#6E727A;
  --line:#E6E4DB;--dot-off:#DDDBD1;--edge:rgba(21,23,27,0.08);
  --dark:#17181D;--dark-2:#22242B;--dark-line:rgba(244,243,238,0.12);
  --dark-t1:#F4F3EE;--dark-t2:#A9ADB6;
  --marker:#FFE762;
  --green:#0E7C4A;--green-bg:#E7F3EC;--red:#C2394B;--red-bg:#FBECEE;
  --amber:#8F6400;--amber-bg:#F7EFD9;
  --r-s:7px;--r-m:12px;--r-l:16px;
  --sh-1:0 1px 2px rgba(21,23,27,0.04),0 4px 14px rgba(21,23,27,0.045);
  --sh-2:0 2px 5px rgba(21,23,27,0.05),0 16px 40px rgba(21,23,27,0.09);
  --ease:cubic-bezier(.22,.9,.3,1);
}
body{margin:0;background:var(--paper);}
.app{
  --paper:#F2F1EC;--card:#FFFFFF;--ink:#15171B;--ink-2:#585C64;--ink-3:#6E727A;
  --line:#E6E4DB;--dot-off:#DDDBD1;--edge:rgba(21,23,27,0.08);
  --dark:#17181D;--dark-2:#22242B;--dark-line:rgba(244,243,238,0.12);
  --dark-t1:#F4F3EE;--dark-t2:#A9ADB6;
  --marker:#FFE762;
  --green:#0E7C4A;--green-bg:#E7F3EC;--red:#C2394B;--red-bg:#FBECEE;
  --amber:#8F6400;--amber-bg:#F7EFD9;
  --r-s:7px;--r-m:12px;--r-l:16px;
  --sh-1:0 1px 2px rgba(21,23,27,0.04),0 4px 14px rgba(21,23,27,0.045);
  --sh-2:0 2px 5px rgba(21,23,27,0.05),0 16px 40px rgba(21,23,27,0.09);
  --ease:cubic-bezier(.22,.9,.3,1);
  font-family:'IBM Plex Sans',system-ui,sans-serif;color:var(--ink);background:var(--paper);
  min-height:100vh;font-size:15px;line-height:1.55;padding-bottom:72px;
}
.app *{box-sizing:border-box;}
::selection{background:var(--marker);}
.app button{font-family:inherit;}
.app :is(button,input,select):focus-visible{outline:2px solid var(--ink);outline-offset:2px;border-radius:4px;}
.band :is(button):focus-visible{outline-color:var(--dark-t1);}

/* ---- topbar ---- */
.topbar{position:sticky;top:0;z-index:40;background:rgba(242,241,236,0.86);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);border-bottom:1px solid var(--line);}
.topbar-in{max-width:1180px;margin:0 auto;display:flex;justify-content:space-between;align-items:center;gap:14px;padding:14px clamp(14px,3vw,32px);flex-wrap:wrap;}
.logo{display:flex;align-items:center;gap:10px;}
.glyph{width:26px;height:26px;border-radius:7px;background:var(--ink);position:relative;flex-shrink:0;}
.glyph::before{content:"";position:absolute;left:6px;right:6px;top:8px;height:2px;background:var(--marker);border-radius:1px;}
.glyph::after{content:"";position:absolute;left:6px;right:11px;bottom:8px;height:2px;background:rgba(255,255,255,0.5);border-radius:1px;}
.wm{font-family:'Archivo',sans-serif;font-weight:800;font-size:19px;letter-spacing:-0.025em;}
.wm .ai{font-weight:700;color:var(--ink-2);margin-left:2px;}
.top-r{display:flex;align-items:center;gap:18px;flex-wrap:wrap;}
.top-acts{display:flex;align-items:center;gap:12px;}
.tsep{width:1px;height:12px;background:var(--line);}
.pill{font-family:'IBM Plex Mono',monospace;font-size:10px;letter-spacing:0.09em;text-transform:uppercase;color:var(--ink-2);background:var(--card);border:1px solid var(--edge);border-radius:100px;padding:7px 14px;white-space:nowrap;}

/* ---- shared page shell ---- */
.wrap{max-width:1180px;margin:0 auto;display:flex;flex-direction:column;gap:clamp(14px,1.8vw,20px);padding:clamp(16px,2.4vw,28px) clamp(14px,3vw,32px) 0;}
.intro-wrap{max-width:760px;}
.cols{display:grid;grid-template-columns:1.08fr 0.92fr;gap:clamp(14px,1.8vw,20px);align-items:start;}
.stack{display:flex;flex-direction:column;gap:clamp(14px,1.8vw,20px);min-width:0;}
@media(max-width:940px){.cols{grid-template-columns:1fr;}}

/* ---- statement band (hero) ----
   Theme is scoped to local vars, so .band-dark / .band-light swap cleanly. */
.band{
  background:var(--b-bg);color:var(--b-fg);border:1px solid var(--b-border);border-radius:var(--r-l);
  padding:clamp(22px,2.8vw,32px);box-shadow:var(--sh-2);
  animation:in .5s var(--ease) backwards;animation-delay:calc(var(--i,0)*60ms);
}
.band-dark{
  --b-bg:radial-gradient(130% 160% at 88% -30%,var(--dark-2),var(--dark));
  --b-fg:var(--dark-t1);--b-fg2:var(--dark-t2);--b-line:var(--dark-line);
  --b-border:rgba(255,255,255,0.06);--b-clean:#7FD6A6;
}
.band-light{
  --b-bg:var(--card);
  --b-fg:var(--ink);--b-fg2:var(--ink-2);--b-line:var(--line);
  --b-border:var(--edge);--b-clean:var(--green);
}
.band-stats{display:flex;align-items:stretch;gap:clamp(20px,3.5vw,44px);flex-wrap:wrap;}
.bstat{display:flex;flex-direction:column;gap:6px;min-width:180px;}
.bstat-l{font-family:'IBM Plex Mono',monospace;font-size:10px;font-weight:600;letter-spacing:0.2em;text-transform:uppercase;color:var(--b-fg2);}
.bstat-big{font-family:'IBM Plex Mono',monospace;font-weight:600;font-size:clamp(28px,3.6vw,38px);letter-spacing:-0.01em;font-variant-numeric:tabular-nums;line-height:1.1;color:var(--b-fg);}
.bstat-big em{font-style:normal;font-size:15px;color:var(--b-fg2);margin-left:3px;}
.bstat-big.clean{color:var(--b-clean);font-size:clamp(22px,2.8vw,28px);}
.bstat-s{font-size:13px;color:var(--b-fg2);}
.bdiv{width:1px;background:var(--b-line);align-self:stretch;}
/* savings: yellow type on dark, highlighter swipe on paper */
.band-dark .bstat-big.marker{color:var(--marker);}
.band-light .bstat-big.marker{color:var(--ink);position:relative;display:inline-block;align-self:flex-start;padding:0 .12em;isolation:isolate;}
.band-light .bstat-big.marker::before{content:"";position:absolute;inset:14% -2% 10%;background:var(--marker);border-radius:2px;transform:rotate(-0.7deg);transform-origin:left center;z-index:-1;}
.band-alloc{margin-top:clamp(18px,2.4vw,24px);padding-top:clamp(16px,2vw,20px);border-top:1px solid var(--b-line);}
.band-meter{display:flex;height:8px;gap:3px;margin-bottom:12px;}
.band-meter span{flex-basis:0;min-width:5px;border-radius:3px;transition:flex-grow .45s var(--ease);}
.band-legend{display:flex;flex-wrap:wrap;gap:6px 18px;}
.leg{display:inline-flex;align-items:baseline;gap:7px;font-family:'IBM Plex Mono',monospace;font-size:11px;color:var(--b-fg2);}
.leg i{width:8px;height:8px;border-radius:2px;align-self:center;flex-shrink:0;}
.leg b{font-weight:600;color:var(--b-fg);font-variant-numeric:tabular-nums;}

/* ---- cards ---- */
.card{background:var(--card);border:1px solid var(--edge);border-radius:var(--r-l);padding:clamp(18px,2.1vw,26px);
  box-shadow:var(--sh-1);animation:in .5s var(--ease) backwards;animation-delay:calc(var(--i,0)*60ms);min-width:0;}
.card.lift{box-shadow:var(--sh-2);}
@keyframes in{from{opacity:0;transform:translateY(10px);}to{opacity:1;transform:none;}}

.head{display:flex;align-items:center;gap:11px;padding-bottom:11px;margin-bottom:12px;border-bottom:1.5px solid var(--ink);}
.head.sub{border-bottom:1px solid var(--line);margin-top:22px;}
.hn{font-family:'IBM Plex Mono',monospace;font-size:10px;font-weight:600;color:var(--ink-3);letter-spacing:0.06em;}
.ht{font-family:'IBM Plex Mono',monospace;font-size:10.5px;font-weight:600;letter-spacing:0.18em;text-transform:uppercase;white-space:nowrap;}
.hr{flex:1;height:1px;background:var(--line);min-width:10px;}
.hm{font-family:'IBM Plex Mono',monospace;font-size:9.5px;letter-spacing:0.1em;text-transform:uppercase;color:var(--ink-3);white-space:nowrap;text-align:right;}

.hint{font-size:13px;color:var(--ink-2);margin:0 0 16px;line-height:1.6;}
.ok{color:var(--green);font-weight:500;margin:4px 0;font-size:14px;}
.link{background:none;border:none;font-family:'IBM Plex Mono',monospace;font-size:10.5px;letter-spacing:0.07em;text-transform:uppercase;color:var(--ink-2);cursor:pointer;padding:0;}
.link:hover{color:var(--ink);text-decoration:underline;text-underline-offset:3px;}
.link.danger{color:var(--red);font-weight:600;}
.foot-acts{display:flex;gap:16px;margin-top:16px;padding-top:14px;border-top:1px solid var(--line);}

/* ---- ledger rows ---- */
.row{display:flex;align-items:baseline;gap:10px;padding:8px 0;min-width:0;}
.row.thin{padding:5px 0;}
.row.ind .row-l{padding-left:12px;color:var(--ink-2);}
.row-l{font-size:14px;color:var(--ink-2);min-width:0;}
.row-l b{color:var(--ink);font-weight:600;}
.row-d{flex:1;border-bottom:1.5px dotted var(--dot-off);transform:translateY(-4px);min-width:12px;}
.row-v{display:flex;align-items:baseline;gap:8px;white-space:nowrap;}
.tiny{font-family:'IBM Plex Mono',monospace;font-size:10.5px;color:var(--ink-3);}

.amt{font-family:'IBM Plex Mono',monospace;font-weight:600;font-size:15px;font-variant-numeric:tabular-nums;white-space:nowrap;color:var(--ink);}
.amt em{font-style:normal;font-size:10px;color:var(--ink-3);margin-left:1px;}
.amt.dim{color:var(--ink-2);}
.amt.sm{font-size:13.5px;}
button.amt.edit{background:none;border:none;border-bottom:1px dashed transparent;cursor:pointer;padding:0 0 1px;}
button.amt.edit:hover{border-bottom-color:var(--ink-3);}
.amt.editing{display:inline-flex;align-items:baseline;}
.cur{color:var(--ink-3);font-family:'IBM Plex Mono',monospace;}
.amt.editing input{font-family:'IBM Plex Mono',monospace;font-weight:600;font-size:15px;width:62px;border:none;border-bottom:1.5px solid var(--ink);background:none;text-align:right;padding:0;color:var(--ink);}
.amt.editing input:focus{outline:none;}
.save{font-family:'IBM Plex Mono',monospace;font-size:11px;font-weight:600;color:var(--green);background:var(--green-bg);padding:3px 8px;border-radius:4px;white-space:nowrap;font-variant-numeric:tabular-nums;}

/* ---- selects ---- */
.sel{
  font-family:'IBM Plex Sans',sans-serif;font-size:13px;color:var(--ink);background:var(--card);
  border:1px solid var(--line);border-radius:var(--r-s);padding:8px 30px 8px 11px;cursor:pointer;
  appearance:none;-webkit-appearance:none;
  background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6' viewBox='0 0 10 6' fill='none'%3E%3Cpath d='M1 1l4 4 4-4' stroke='%23585C64' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
  background-repeat:no-repeat;background-position:right 11px center;
  transition:border-color .13s;
}
.sel:hover{border-color:var(--ink-3);}

/* ---- go-to picker ---- */
.jobs{display:flex;flex-direction:column;}
.job{display:flex;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid var(--line);}
.job:last-child{border-bottom:none;padding-bottom:2px;}
.job.off .job-l{color:var(--ink-3);font-weight:500;}
.job-l{display:flex;align-items:center;gap:9px;font-weight:600;font-size:14.5px;white-space:nowrap;}
.job-l i{width:9px;height:9px;border-radius:2px;flex-shrink:0;}
.job-d{flex:1;border-bottom:1.5px dotted var(--dot-off);transform:translateY(-2px);min-width:14px;}
/* fixed rail: every select lands on the same x, "also:" sits under it */
.job-r{display:flex;flex-direction:column;align-items:stretch;gap:4px;width:212px;flex-shrink:0;}
.sel.goto{width:100%;font-weight:600;font-size:13.5px;border-width:1.5px;text-overflow:ellipsis;}
.sel.goto.off{border-color:var(--line);color:var(--ink-3);font-weight:500;font-style:italic;background-color:var(--paper);}
.job-else{font-family:'IBM Plex Mono',monospace;font-size:10.5px;color:var(--ink-3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:right;padding-right:2px;}
.job-else.warn{color:var(--amber);}

/* ---- cut plan ---- */
.steps{list-style:none;margin:0;padding:0;}
.steps li{display:flex;gap:14px;padding:14px 0;border-bottom:1px solid var(--line);}
.steps li:last-child{border-bottom:none;}
.sn{width:26px;height:26px;flex-shrink:0;border-radius:50%;display:flex;align-items:center;justify-content:center;font-family:'IBM Plex Mono',monospace;font-weight:600;font-size:12px;border:1.5px solid;}
.steps li.covered .sn{color:var(--red);border-color:var(--red);background:var(--red-bg);}
.steps li.idle .sn{color:var(--amber);border-color:#CBA032;background:var(--amber-bg);}
.sbody{flex:1;min-width:0;}
.sbody .row{padding:0 0 4px;}
.swhy{margin:0 0 9px;font-size:13px;line-height:1.65;color:var(--ink-2);}
.swhy b{color:var(--ink);font-weight:600;}
.mini.done{color:var(--green);border-color:#BFDECD;}
.mini.done:hover{border-color:var(--green);color:var(--green);background:var(--green-bg);}

/* ---- simulator ---- */
.sim-fig{display:inline-flex;align-items:baseline;gap:7px;font-family:'IBM Plex Mono',monospace;font-size:11px;font-variant-numeric:tabular-nums;text-transform:none;letter-spacing:0;}
.sim-fig s{color:var(--red);}
.sim-fig .ar{color:var(--ink-3);}
.sim-fig b{font-size:14px;color:var(--green);}
.simbar{height:7px;background:var(--red-bg);border-radius:4px;overflow:hidden;margin-bottom:14px;}
.simbar span{display:block;height:100%;background:var(--green);transition:width .4s var(--ease);}
.toggles{display:flex;flex-wrap:wrap;gap:8px;}
.tog{display:inline-flex;align-items:center;gap:9px;font-size:13px;font-weight:500;padding:8px 13px;border-radius:8px;border:1px solid;cursor:pointer;background:var(--card);transition:transform .13s var(--ease),background .13s,border-color .13s,color .13s;}
.tog.keep{color:var(--ink);border-color:#B9D8C8;background:var(--green-bg);}
.tog.cut{color:var(--ink-3);border-color:var(--line);}
.tog:hover{transform:translateY(-1px);}
.tog.cut .tog-n{text-decoration:line-through;text-decoration-color:var(--red);text-decoration-thickness:1.5px;}
.tog-p{font-family:'IBM Plex Mono',monospace;font-size:11.5px;font-weight:600;font-variant-numeric:tabular-nums;opacity:.75;}
.sim-out{margin:14px 0 0;font-size:13px;color:var(--ink-2);}
.sim-out b{color:var(--green);font-family:'IBM Plex Mono',monospace;font-weight:600;}

/* ---- line items ---- */
.items{list-style:none;margin:16px 0 0;padding:0;border-top:1px solid var(--line);}
.item{padding:13px 0;border-bottom:1px solid var(--line);}
.item.covered{box-shadow:inset 3px 0 0 var(--red);padding-left:14px;margin-left:-14px;background:linear-gradient(90deg,var(--red-bg),transparent 60%);}
.item.idle{box-shadow:inset 3px 0 0 #CBA032;padding-left:14px;margin-left:-14px;background:linear-gradient(90deg,var(--amber-bg),transparent 60%);}
.i-top{display:flex;align-items:center;gap:10px;}
.i-name{font-weight:600;font-size:14.5px;display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0;}
.i-dots{flex:1;border-bottom:1.5px dotted var(--dot-off);transform:translateY(-3px);min-width:12px;}
.i-role{margin-top:7px;font-size:12px;color:var(--ink-2);display:flex;align-items:center;gap:6px;flex-wrap:wrap;}
.rtag{font-family:'IBM Plex Mono',monospace;font-size:10px;font-weight:600;padding:2.5px 7px;border-radius:4px;border:1px solid;}
.rnone{color:var(--red);font-weight:500;}
.yr,.fl{font-family:'IBM Plex Mono',monospace;font-size:9px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;padding:2.5px 7px;border-radius:3px;white-space:nowrap;}
.yr{color:var(--ink-2);border:1px solid var(--line);background:none;cursor:pointer;}
.yr:hover{border-color:var(--ink);color:var(--ink);}
.fl.covered{color:var(--red);background:var(--red-bg);border:1px solid #EBC8CE;}
.fl.idle{color:var(--amber);background:var(--amber-bg);border:1px solid #E7D9B4;}
.sel.use{font-family:'IBM Plex Mono',monospace;font-size:10.5px;padding:5px 26px 5px 8px;color:var(--ink-2);background-position:right 8px center;}
.sel.use.low{color:var(--amber);border-color:#D9BE7C;}
.del{border:none;background:none;color:var(--ink-3);font-size:18px;cursor:pointer;line-height:1;padding:2px 6px;border-radius:4px;transition:color .12s,background .12s;}
.del:hover{color:var(--red);background:var(--red-bg);}
.total{display:flex;align-items:baseline;gap:10px;border-top:1.5px solid var(--ink);padding-top:13px;margin-top:2px;}
.total>span:first-child{font-family:'IBM Plex Mono',monospace;font-size:11px;letter-spacing:0.14em;text-transform:uppercase;font-weight:600;}

.ov{padding:11px 0;border-top:1px solid var(--line);}
.ov:first-of-type{border-top:none;padding-top:2px;}
.mini{font-family:'IBM Plex Mono',monospace;font-size:10px;letter-spacing:0.06em;text-transform:uppercase;color:var(--ink-2);background:var(--card);border:1px solid var(--line);border-radius:5px;padding:6px 10px;cursor:pointer;white-space:nowrap;transition:border-color .12s,color .12s,background .12s;}
.mini:hover{border-color:var(--ink);color:var(--ink);}
.mini.wide{align-self:flex-start;}

/* ---- add bar ---- */
.addwrap{display:flex;flex-direction:column;gap:9px;}
.addbar{display:flex;gap:9px;}
.ac{flex:1;min-width:0;position:relative;}
.addbar input,.cform input{font:inherit;font-size:13.5px;padding:10px 12px;border:1px solid var(--line);border-radius:var(--r-s);background:var(--card);color:var(--ink);width:100%;transition:border-color .13s;}
.addbar input:focus,.cform input:focus{outline:none;border-color:var(--ink);}
.addbar input::placeholder,.cform input::placeholder{color:var(--ink-3);}
.aclist{position:absolute;top:calc(100% + 5px);left:0;right:0;z-index:30;margin:0;padding:5px;list-style:none;background:var(--card);border:1px solid var(--line);border-radius:9px;box-shadow:0 10px 28px rgba(21,23,27,0.14);max-height:230px;overflow:auto;animation:pop .16s var(--ease);}
@keyframes pop{from{opacity:0;transform:translateY(-4px);}to{opacity:1;transform:none;}}
.aclist button{display:flex;justify-content:space-between;align-items:baseline;width:100%;gap:10px;background:none;border:none;font-size:13.5px;text-align:left;padding:9px 10px;border-radius:5px;cursor:pointer;color:var(--ink);}
.aclist button:hover,.aclist button.hi{background:var(--paper);}
.cform{display:flex;gap:8px;flex-wrap:wrap;}
.cform input{width:92px;}
.cprice{font-family:'IBM Plex Mono',monospace;font-size:11px;color:var(--ink-3);}
.cta{background:var(--ink);color:#fff;border:none;font-weight:600;font-size:13px;padding:10px 18px;border-radius:var(--r-s);cursor:pointer;transition:transform .13s var(--ease),opacity .13s;}
.cta:hover:not(:disabled){transform:translateY(-1px);}
.cta:disabled{opacity:.3;cursor:not-allowed;}

/* ---- empty state ---- */
.intro{text-align:center;padding:clamp(18px,4vw,40px) 0 26px;}
.kick{font-family:'IBM Plex Mono',monospace;font-size:10.5px;letter-spacing:0.26em;text-transform:uppercase;color:var(--ink-2);margin:0 0 20px;}
.app .intro h1{
  font-family:'Archivo',sans-serif;font-weight:800;font-size:clamp(30px,5.4vw,52px);
  line-height:1.06;letter-spacing:-0.03em;margin:0;
  /* defensive: host stylesheets sometimes fill h1 via background-clip or text-fill */
  color:var(--ink);-webkit-text-fill-color:var(--ink);background:none;text-shadow:none;
}
.sub{margin:22px auto 0;max-width:480px;font-size:15px;line-height:1.65;color:var(--ink-2);}
/* marker: pseudo paints over the box, real text is lifted above it — no negative z-index,
   so it survives any stacking context the host page puts us in */
.hl{position:relative;display:inline-block;padding:0 .16em;white-space:nowrap;}
.hl::before{content:"";position:absolute;inset:12% -1% 8%;background:var(--marker);border-radius:2px;transform:rotate(-0.8deg);transform-origin:left center;animation:sw .55s .15s var(--ease) backwards;}
.hl-t{position:relative;z-index:1;}
@keyframes sw{from{transform:scaleX(0) rotate(-0.8deg);}to{transform:scaleX(1) rotate(-0.8deg);}}
.hsteps{display:flex;justify-content:center;gap:clamp(14px,3vw,28px);flex-wrap:wrap;margin-top:26px;}
.hstep{display:inline-flex;align-items:center;gap:8px;font-family:'IBM Plex Mono',monospace;font-size:11px;letter-spacing:0.04em;color:var(--ink-2);}
.hstep i{font-style:normal;width:18px;height:18px;border-radius:50%;border:1.5px solid var(--ink-3);display:inline-flex;align-items:center;justify-content:center;font-size:9.5px;font-weight:600;color:var(--ink-2);}
.chips{display:flex;flex-wrap:wrap;gap:9px;}
.chip{display:inline-flex;align-items:center;gap:8px;font-size:13.5px;font-weight:500;background:var(--card);border:1px solid var(--line);border-radius:8px;padding:10px 14px;cursor:pointer;color:var(--ink);transition:transform .14s var(--ease),box-shadow .14s,border-color .14s;}
.chip:hover{border-color:var(--ink);box-shadow:0 3px 10px rgba(21,23,27,0.08);transform:translateY(-2px);}
.cplus{color:var(--green);font-weight:700;}
.divider{display:flex;align-items:center;gap:14px;margin:20px 0 16px;color:var(--ink-3);font-family:'IBM Plex Mono',monospace;font-size:10px;letter-spacing:0.14em;text-transform:uppercase;}
.divider::before,.divider::after{content:"";flex:1;height:1px;background:var(--line);}

/* ---- skeleton ---- */
.skel-band{display:flex;flex-direction:column;gap:14px;}
.sh{display:block;height:14px;border-radius:5px;background:linear-gradient(90deg,rgba(21,23,27,.06) 25%,rgba(21,23,27,.11) 50%,rgba(21,23,27,.06) 75%);background-size:200% 100%;animation:shim 1.3s linear infinite;}
.skel-band .sh{background:linear-gradient(90deg,rgba(255,255,255,.07) 25%,rgba(255,255,255,.14) 50%,rgba(255,255,255,.07) 75%);background-size:200% 100%;}
.sh.tall{height:34px;}
.sh.w25{width:25%;}.sh.w30{width:30%;}.sh.w40{width:40%;}.sh.w55{width:55%;}.sh.w60{width:60%;}.sh.w70{width:70%;}.sh.w80{width:80%;}
.card .sh{margin:10px 0;}
@keyframes shim{from{background-position:200% 0;}to{background-position:-200% 0;}}

/* ---- undo toast / footer ---- */
.undo{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:60;display:flex;align-items:center;gap:14px;background:var(--ink);color:#F1F0EA;border-radius:9px;padding:12px 18px;font-size:13.5px;box-shadow:0 10px 30px rgba(21,23,27,0.3);animation:rise .22s var(--ease);}
@keyframes rise{from{opacity:0;transform:translate(-50%,10px);}to{opacity:1;transform:translate(-50%,0);}}
.undo button{background:none;border:none;font-size:13.5px;font-weight:600;color:var(--marker);cursor:pointer;text-decoration:underline;text-underline-offset:3px;}
.foot{max-width:1180px;margin:26px auto 0;padding:0 clamp(14px,3vw,32px);font-family:'IBM Plex Mono',monospace;font-size:9.5px;color:var(--ink-3);text-align:center;line-height:1.9;}

/* ---- responsive ---- */
@media(max-width:560px){
  .topbar-in{padding-top:12px;padding-bottom:12px;}
  .pill{display:none;}
  .band-stats{gap:16px;}
  .bdiv{display:none;}
  .bstat{min-width:calc(50% - 8px);flex:1;}
  .i-top{flex-wrap:wrap;gap:8px 10px;}
  .i-name{flex:1 1 100%;}
  .i-dots{display:none;}
  .i-top .amt{margin-left:auto;}
  .row{flex-wrap:wrap;}
  .tog{flex:1 1 calc(50% - 4px);justify-content:space-between;}
  .job{flex-wrap:wrap;gap:8px;}
  .job-d{display:none;}
  .job-r{width:100%;}
  .hm{font-size:9px;}
}

/* ---- print ---- */
@media print{
  .app{background:#fff;padding:0;}
  .topbar{position:static;background:#fff;backdrop-filter:none;}
  .band{background:#fff !important;color:var(--ink);border:1px solid #ddd;box-shadow:none;}
  .bstat-l,.bstat-s,.leg{color:var(--ink-2);}
  .bstat-big,.leg b{color:var(--ink);}
  .bstat-big.marker{color:var(--ink);background:var(--marker);padding:0 6px;border-radius:3px;}
  .card{box-shadow:none;border-color:#ddd;break-inside:avoid;animation:none;}
  .addwrap,.undo,.del,.tog,.sel.use,.link,.mini,.chips,.sim,.tsep,.top-acts,.foot-acts{display:none !important;}
  .hl::before,.save,.band-meter span,.fl,.sn,.leg i{-webkit-print-color-adjust:exact;print-color-adjust:exact;}
}
@media(prefers-reduced-motion:reduce){
  .app *,.app *::before,.app *::after{animation:none !important;transition:none !important;}
}
`;