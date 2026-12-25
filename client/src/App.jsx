import { useEffect, useRef, useState } from "react";
import { CalendarDays, Menu, Radio, Target, Trophy, X } from "lucide-react";
import {
  authenticateChatUser,
  createChatWebSocketUrl,
  fetchChatHistory,
  postChatMessage,
} from "./lib/chatApi.js";
const match = { india: 186, wickets: 4, australia: 204, balls: 111, limit: 120, probability: 62, partnership: 13, partnershipBalls: 5 };
const target = match.australia + 1;
const needed = target - match.india;
const ballsLeft = match.limit - match.balls;
const overs = `${Math.floor(match.balls / 6)}.${match.balls % 6}`;
const crr = (match.india / match.balls * 6).toFixed(1);
const rrr = (needed / ballsLeft * 6).toFixed(2);
const icons = {
  pitch: "M8 3h8v18H8zM6 7h12M6 17h12",
  arrow: "M4 12h15m-6-6 6 6-6 6",
  down: "m6 9 6 6 6-6",
  pin: "M20 10c0 5-8 11-8 11s-8-6-8-11a8 8 0 1 1 16 0ZM12 10h.01",
  signal: "M5 19v-4m5 4v-7m5 7V9m5 10V5",
  review: "M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M8 8h8M8.5 8v8M12 8v8m3.5-8v8",
  ranks: "M3 20h18M4 20v-7h5v7m0 0V5h6v15m0 0v-9h5v9",
  broadcast: "M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zM5.5 10v1a6.5 6.5 0 0 0 13 0v-1M12 17.5V21m-3 0h6",
  chart: "M3 3v18h18M7 15l4-5 4 3 5-7",
  list: "M3 4h18v16H3zM3 9h18M3 14.5h18M14 9v11",
  scoreboard: "M3 5h18v12H3zM7 17v4m10-4v4M7 10h3m4 0h3m-10 3h3m4 0h3",
  lock: "M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3",
  close: "m6 6 12 12M18 6 6 18",
  check: "m5 12 4 4L19 6",
  stands: "M3 20h18M3 17h14v-4h4M7 13h10M3 9h9m4 1V3l5 2.5-5 2.5"
};
function Icon({ name, size = 18, className = "" }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`}><path d={icons[name]} /></svg>;
}
function Logo() {
  return <span className="flex items-center gap-2 sm:gap-2.5">
    <span className="grid size-7 shrink-0 place-items-center text-lime sm:size-8">
      <svg aria-hidden="true" viewBox="0 0 32 32" className="size-full" fill="none"><path d="M6 21a11 11 0 1 1 5 6M4 28l6-6m-8 2 5-5M8 30l5-5" stroke="currentColor" strokeWidth="2.25" /><path d="m12 9 11 12m-8-14 11 12" stroke="currentColor" strokeWidth="1.5" /></svg>
    </span>
    <span className="font-display text-[22px] leading-none font-extrabold whitespace-nowrap italic min-[360px]:text-[24px] min-[380px]:text-[29px]">KRIKBUZZ <span className="text-lime">LIVE</span></span>
  </span>;
}
function Flag({ country, size = "large" }) {
  const india = country === "IND";
  return <span className={`grid shrink-0 place-items-center overflow-hidden rounded-full border bg-[#101c30] ${size === "large" ? "size-10 border-white/35 sm:size-13" : "size-6 border-white/25"}`} aria-hidden="true">
    <svg className="size-full" viewBox="0 0 60 60">
      {india ? <><path fill="#ff993d" d="M0 0h60v20H0z" /><path fill="#fff" d="M0 20h60v20H0z" /><path fill="#15934b" d="M0 40h60v20H0z" /><circle cx="30" cy="30" r="7.2" stroke="#192b81" strokeWidth="1.5" fill="none" /><path d="M23 30h14m-7-7v14m-5-12 10 10m0-10L25 35" stroke="#192b81" strokeWidth=".9" /></> : <><path fill="#152757" d="M0 0h60v60H0z" /><path d="m2 5 27 19m0-19L2 24" stroke="#fff" strokeWidth="5" /><path d="m2 5 27 19m0-19L2 24" stroke="#e34c64" strokeWidth="1.8" /><path d="M16 3v24M1 15h30" stroke="#fff" strokeWidth="8" /><path d="M16 3v24M1 15h30" stroke="#e34c64" strokeWidth="4" />{[[17, 40, 4.2], [44, 14, 3], [50, 31, 3], [35, 34, 3], [44, 47, 3]].map(([x, y, r]) => <path key={x + y} fill="#fff" d={`M${x} ${y - r}l${r * 0.33} ${r * 0.66} ${r * 0.72} ${r * 0.12} -${r * 0.52} ${r * 0.5} ${r * 0.12} ${r * 0.75} -${r * 0.65} -${r * 0.35} -${r * 0.65} ${r * 0.35} ${r * 0.12} -${r * 0.75} -${r * 0.52} -${r * 0.5} ${r * 0.72} -${r * 0.12}Z`} />)}</>}
    </svg>
  </span>;
}
const card = "rounded-sm border border-line bg-panel";
const caps = "text-xs font-bold tracking-[0.14em] uppercase";
const frame = "mx-auto w-full max-w-[1560px] px-4 sm:px-9 xl:px-15";
function LiveDot() {
  return <span aria-hidden="true" className="relative flex size-2 shrink-0"><span className="absolute inline-flex size-full animate-ping rounded-full bg-current opacity-55" /><span className="relative inline-flex size-2 rounded-full bg-current" /></span>;
}
function CardTitle({ icon, children, aside }) {
  return <div className="flex min-h-7 flex-wrap items-center justify-between gap-x-2 gap-y-1.5"><h2 className="flex min-w-0 items-center gap-2.5 font-display text-[20px] leading-none font-bold tracking-[.025em] uppercase sm:text-[23px]"><Icon name={icon} className="text-muted" />{children}</h2>{aside}</div>;
}
const commentary = [
  { ball: "18.3", run: "6", title: "Six into the night.", text: `A massive strike over long-on. India brings the equation down to ${needed} from ${ballsLeft}.`, by: "Starc to Hardik", seconds: 19 },
  { ball: "18.2", run: "4", title: "Four through cover.", text: "A touch too full from Starc. Hardik threads it between cover and mid-off.", by: "Starc to Hardik", seconds: 48 },
  { ball: "18.1", run: "1", title: "One to start the over.", text: "Surya works the ball to deep midwicket and gets Hardik on strike.", by: "Starc to Suryakumar", seconds: 78 },
  { ball: "17.6", run: "2", title: "Sharp running for two.", text: "Hardik finds the gap at deep cover and makes it back comfortably.", by: "Hazlewood to Hardik", seconds: 130 },
  { ball: "17.5", run: "0", title: "Beaten outside off.", text: "Hazlewood takes the pace off and finds a little grip.", by: "Hazlewood to Hardik", seconds: 161 },
  { ball: "17.4", run: "W", title: "Dube falls at deep square.", text: "A shorter ball draws the pull, and the catch is taken on the rope.", by: "Hazlewood to Dube", seconds: 205 }
];
const lastSix = [...commentary].reverse();
const snapshotTime = Date.now();
const batting = [
  ["Rohit Sharma", 38, 25, 4, 2],
  ["Shubman Gill", 24, 18, 3, 0],
  ["Virat Kohli", 39, 25, 4, 1],
  ["Shivam Dube", 42, 22, 2, 3],
  ["Suryakumar Yadav*", 26, 17, 2, 1],
  ["Hardik Pandya*", 12, 4, 1, 1]
];
const bowling = [["Mitchell Starc", "3.3", 0, 39, 1, "11.14"], ["Josh Hazlewood", "4.0", 0, 35, 1, "8.75"], ["Pat Cummins", "4.0", 0, 38, 1, "9.50"], ["Adam Zampa", "4.0", 0, 37, 1, "9.25"], ["Glenn Maxwell", "3.0", 0, 37, 0, "12.33"]];
const fans = [
  { name: "CoverDriveKing", initials: "CK", points: "2,480", color: "bg-raised text-gold" },
  { name: "YorkerQueen", initials: "YQ", points: "2,310", color: "bg-raised text-steel" },
  { name: "CricketNerd", initials: "CN", points: "2,185", color: "bg-raised text-ink" }
];
const insight = "India\u2019s acceleration through the middle overs has changed the equation. Australia needs a wicket before the next over.";
const suggestedQuestion = "Why is India ahead in this chase?";
function answer(q) {
  if (/strike rate|fastest/i.test(q)) {
    const [name, runs, faced] = batting.reduce((best, next) => next[1] / next[2] > best[1] / best[2] ? next : best);
    return `${name.replace("*", "")} leads the India scorecard with a strike rate of ${(runs / faced * 100).toFixed(2)}: ${runs} runs off ${faced} balls.`;
  }
  if (/required|run rate|rrr/i.test(q)) return `India\u2019s required rate is ${rrr} runs per over, compared with a current rate of ${crr}.`;
  if (/how many|target|balls|need/i.test(q)) return `India needs ${needed} runs from ${ballsLeft} balls to reach the target of ${target}, with ${10 - match.wickets} wickets in hand.`;
  if (/who.*win|probability|ahead|chance|insight/i.test(q)) return `India has a ${match.probability}% win probability in this snapshot. ${insight} The unbeaten pair has put on ${match.partnership} off ${match.partnershipBalls} balls.`;
  return `I can explain this match snapshot: the chase, the required rate, win probability, or the batting scorecard. India is ${match.india}/${match.wickets} after ${overs} overs.`;
}
function Hero({ feed }) {
  const [photo, setPhoto] = useState("/krikbuzz-night-broadcast.png");
  const live = feed === "Live" || feed === "Empty commentary";
  return <section id="live" aria-label="Live match broadcast" className="relative isolate overflow-hidden bg-[#101910]">
    {photo && <img src={photo} alt="" fetchPriority="high" onError={() => setPhoto(photo === "/krikbuzz-stadium.png" ? null : "/krikbuzz-stadium.png")} className="absolute inset-0 -z-20 size-full object-cover object-[64%_center] md:object-[center_58%]" />}
    <div className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,#090b0af0_0%,#090b0ac0_65%,#090b0a80_100%),linear-gradient(0deg,#090b0ae6_0%,transparent_70%)] md:bg-[linear-gradient(90deg,#090b0ae8_0%,#090b0a8c_45%,#090b0a12_80%),linear-gradient(0deg,#090b0ad9_0%,transparent_65%)]" />
    <div className={`${frame} flex min-h-[403px] flex-col justify-between pb-5 pt-7 sm:min-h-[466px] sm:pb-7 sm:pt-9`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className={`${caps} flex items-center gap-2 border border-lime/55 bg-night/70 px-2.5 py-1.5 text-lime`}>{live ? <><LiveDot /> Live</> : "Demo feed"}</span>
        <span className={`${caps} text-ink`}>T20 World Cup <span className="mx-1 text-muted">/</span> Super 8</span>
      </div>
      {feed === "Loading" ? <p className="flex flex-1 items-center gap-3 text-ink" role="status"><LiveDot /> Loading scoreboard…</p> : <div className="mt-6 flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
          <div className="min-w-0">
            {!live && <p role="status" className="mb-2 text-gold">{feed === "Disconnected" ? "Feed disconnected. Showing the last score." : "Reconnecting to the demo feed\u2026"}</p>}
            <h1 className="flex flex-wrap items-center gap-x-3 gap-y-1 font-display text-[clamp(2rem,4.4vw,4.35rem)] leading-[.94] font-bold uppercase"><span>India</span><span className="font-editorial text-[.48em] font-medium lowercase italic text-lime">vs</span><span>Australia</span></h1>
            <div className="mt-3 flex flex-wrap items-end gap-x-4 gap-y-2 sm:gap-x-7">
              <div className="flex items-center gap-2 self-start pt-2 sm:pt-5"><Flag country="IND" size="small" /><span className={`${caps} text-ink`}>IND</span></div>
              <p className="font-display text-[clamp(4.75rem,18vw,13.75rem)] leading-[.78] font-extrabold tracking-[-.03em] text-lime tabular-nums sm:text-[clamp(6rem,16vw,13.75rem)] sm:leading-[.73]">{match.india}<span className="text-[.69em] tracking-[-.025em] text-ink">/{match.wickets}</span></p>
            </div>
            <dl className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3 sm:gap-7">
              <div className="flex items-baseline gap-2"><dt className={`${caps} order-last text-muted`}>Overs</dt><dd className="font-display text-[28px] leading-none font-bold sm:text-[34px]">{overs}</dd></div>
              <div className="flex items-baseline gap-2 border-l border-white/35 pl-5 sm:pl-7"><dt className={`${caps} text-muted`}>Target</dt><dd className="font-display text-[28px] leading-none font-bold sm:text-[34px]">{target}</dd></div>
            </dl>
          </div>
          <div className="w-fit max-w-full border-l-2 border-lime bg-night/80 py-2 pr-3 pl-3 lg:border-r-2 lg:border-l-0 lg:pr-4 lg:pl-5 lg:text-right">
            <p className="flex flex-wrap items-center gap-2 font-semibold lg:justify-end"><Flag country="AUS" size="small" /> AUS <span className="font-display text-[25px] leading-none lg:text-3xl">{match.australia}/7</span></p>
            <p className="mt-1 hidden text-sm text-muted lg:block">Melbourne Cricket Ground</p>
          </div>
        </div>}
    </div>
    {feed !== "Loading" && <div className="bg-lime text-night"><div className={`${frame} flex min-h-[58px] items-center justify-between gap-4 py-2 sm:min-h-[63px]`}><p className="font-display text-[clamp(1.4rem,3vw,2.35rem)] leading-[1.1] font-extrabold tracking-[.035em] uppercase sm:leading-none">India needs {needed} runs from {ballsLeft} balls</p><span className={`${caps} hidden shrink-0 items-center gap-3 sm:flex`}><span className="h-px w-9 bg-night/55" /> Second innings</span></div></div>}
  </section>;
}
function CurrentOver() {
  return <section className="border-b border-line bg-panel" aria-labelledby="deliveries-heading">
    <div className={`${frame} grid items-center gap-4 py-4 md:grid-cols-[minmax(178px,0.75fr)_2fr] lg:grid-cols-[minmax(228px,0.8fr)_2fr_auto] lg:gap-7`}>
      <div className="min-w-0"><p className={`${caps} text-muted`}>The chase / 01</p><h2 id="deliveries-heading" className="mt-1 font-display text-2xl leading-none font-bold uppercase lg:text-3xl">The last six deliveries</h2></div>
      <ol className="grid min-w-0 grid-cols-6 divide-x divide-line">{lastSix.map(({ ball, run }, i) => <li key={ball} aria-label={`${ball}: ${run === "W" ? "wicket" : `${run} runs`}${i === 5 ? ", latest delivery" : ""}`} className="flex min-w-0 flex-col items-center gap-1.5 px-0.5 sm:flex-row sm:justify-center sm:gap-1.5 lg:gap-3">
        <span className={`font-display text-lg font-semibold tabular-nums lg:text-xl ${i === 5 ? "text-lime" : "text-muted"}`}>{ball}</span>
        <span className={`grid size-8 shrink-0 place-items-center rounded-full border font-display text-xl leading-none font-bold sm:size-9 ${run === "6" ? "border-lime bg-lime text-night" : run === "4" ? "border-lime text-lime" : run === "W" ? "border-live/75 bg-live/10 text-live" : "border-line text-ink"}`}>{run}</span>
      </li>)}</ol>
      <span className={`${caps} hidden whitespace-nowrap border-l border-line pl-5 text-lime lg:block`}>Latest: six</span>
    </div>
  </section>;
}
function Commentary({ empty }) {
  const [expanded, setExpanded] = useState(false);
  return <section aria-labelledby="commentary-heading">
    <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2"><h2 id="commentary-heading" className="font-display text-[clamp(2.25rem,4vw,3.5rem)] leading-none font-extrabold uppercase">Live ball-by-ball</h2><span className={`${caps} flex items-center gap-2 text-muted`}><span className="size-1.5 bg-lime" /> Commentary feed</span></div>
    {empty ? <p className="border-t border-line py-8 text-muted" role="status">No commentary yet. Ball-by-ball updates will appear here.</p> : <>
      <div id="commentary-entries" className="divide-y divide-line border-y border-line">
        {commentary.slice(0, expanded ? commentary.length : 3).map((entry, i) => {
    const time = new Date(snapshotTime - entry.seconds * 1e3);
    return <article key={entry.ball} className={`grid grid-cols-[3.1rem_minmax(0,1fr)] items-start gap-3 py-4 sm:grid-cols-[5.1rem_minmax(0,1fr)] sm:gap-5 ${i === 0 ? "border-l-2 border-lime bg-panel pr-3 pl-3 sm:pr-5 sm:pl-4" : "pr-3 pl-3 sm:pr-0 sm:pl-4"}`}>
            <div><p className={`font-display text-[29px] leading-none font-bold tabular-nums sm:text-[38px] ${i === 0 ? "text-lime" : "text-ink"}`}>{entry.ball}</p><time dateTime={time.toISOString()} className="mt-2 block text-xs text-muted">{time.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })}</time></div>
            <div className="min-w-0"><p className={`${caps} break-words ${i === 0 ? "text-lime" : "text-muted"}`}>{entry.run === "6" ? "Six runs" : entry.run === "4" ? "Four runs" : entry.run === "W" ? "Wicket" : entry.run === "1" ? "Single" : `${entry.run} runs`} <span className="text-muted">/ {entry.by}</span></p><h3 className={`mt-2 break-words ${i === 0 ? "font-editorial text-[clamp(1.8rem,4vw,3.3rem)] leading-none font-medium italic" : "text-base font-bold"}`}>{entry.title}</h3><p className="mt-1.5 break-words text-sm leading-relaxed text-muted">{entry.text}</p></div>
          </article>;
  })}
      </div>
      <button onClick={() => setExpanded(!expanded)} aria-expanded={expanded} aria-controls="commentary-entries" className="mt-2 flex min-h-11 items-center gap-2 font-semibold text-ink hover:text-lime">{expanded ? "Show fewer deliveries" : "Full commentary"} <Icon name={expanded ? "down" : "arrow"} size={16} className={expanded ? "rotate-180" : ""} /></button>
    </>}
  </section>;
}
function MatchPulse({ open }) {
  return <section aria-labelledby="pulse-heading">
    <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2"><h2 id="pulse-heading" className="font-display text-[clamp(2.25rem,4vw,3.5rem)] leading-none font-extrabold uppercase">Match pulse</h2><span className={`${caps} text-muted`}>Chase data</span></div>
    <dl className="divide-y divide-line border-y border-line">
      {[["Current run rate", crr], ["Required run rate", rrr], ["Partnership", `${match.partnership} (${match.partnershipBalls})`]].map(([label, value], i) => <div className="flex items-center justify-between gap-2 py-2.5" key={label}><dt className="min-w-0 text-muted">{label}</dt><dd className={`shrink-0 font-display text-3xl leading-none font-bold tabular-nums ${i === 1 ? "text-gold" : ""}`}>{value}</dd></div>)}
    </dl>
    <div className="mt-5">
      <div className="flex flex-wrap items-baseline justify-between gap-1"><h3 className={`${caps} text-ink`}>Win probability</h3><span className="text-sm text-muted">Model estimate</span></div>
      <div className="my-3 flex flex-wrap justify-between gap-2">
        {[["IND", match.probability, "text-lime"], ["AUS", 100 - match.probability, "text-steel"]].map(([team, pct, tone], i) => <div className={`flex items-baseline gap-2 ${i ? "flex-row-reverse" : ""}`} key={team}><span className={`${caps} text-muted`}>{team}</span><strong className={`font-display text-[44px] leading-none font-bold ${tone}`}>{pct}%</strong></div>)}
      </div>
      <div className="flex h-3 gap-0.5" role="img" aria-label={`Win probability: India ${match.probability}%, Australia ${100 - match.probability}%`}><div className="bg-lime" style={{ flex: match.probability }} /><div className="bg-[repeating-linear-gradient(135deg,#a8bcb4,#a8bcb4_3px,#596b61_3px,#596b61_5px)]" style={{ flex: 100 - match.probability }} /></div>
    </div>
    <button className="mt-3 flex min-h-11 items-center gap-2 font-semibold hover:text-lime" onClick={open}>Explore run progression <Icon name="arrow" size={16} /></button>
  </section>;
}
function Insight() {
  const [question, setQuestion] = useState("");
  const [activeQuestion, setActiveQuestion] = useState("");
  const [reply, setReply] = useState("");
  const [thinking, setThinking] = useState(false);
  useEffect(() => {
    if (!activeQuestion || !thinking) return;
    const id = window.setTimeout(() => {
      setReply(answer(activeQuestion));
      setThinking(false);
    }, 550);
    return () => window.clearTimeout(id);
  }, [activeQuestion, thinking]);
  function ask(text) {
    if (!text.trim() || thinking) return;
    setActiveQuestion(text.trim());
    setQuestion("");
    setThinking(true);
  }
  return <section id="intelligence" aria-labelledby="insight-heading" className="border-y border-line bg-[#151c10]">
    <div className={`${frame} grid gap-6 py-8 sm:py-12 lg:grid-cols-[0.85fr_1.15fr] lg:items-center lg:gap-14`}>
      <div className="min-w-0">
        <span className={`${caps} flex items-center gap-2 text-lime`}><Icon name="review" size={17} /> Match intelligence</span>
        <h2 id="insight-heading" className="mt-4 font-display text-[clamp(2.8rem,6vw,6.25rem)] leading-[.83] font-extrabold uppercase">The match,<br /><span className="font-editorial text-[.9em] font-medium lowercase italic text-lime">decoded.</span></h2>
      </div>
      <div className="min-w-0">
        <p className="font-editorial text-[clamp(1.6rem,3vw,2.55rem)] leading-[1.1]">{insight}</p>
        <form onSubmit={(e) => {
    e.preventDefault();
    ask(question);
  }} className="mt-5 grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 border-b border-lime/50">
          <label className={`${caps} col-span-2 text-lime`} htmlFor="ask-match">Ask the Match</label>
          <input id="ask-match" placeholder="What changed the chase?" value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={240} className="min-h-12 min-w-0 bg-transparent placeholder:text-muted" />
          <button aria-label="Submit match question" className="grid size-12 place-items-center text-lime enabled:hover:text-ink disabled:text-muted" disabled={thinking || !question.trim()}><Icon name="arrow" size={22} /></button>
        </form>
        <button type="button" onClick={() => ask(suggestedQuestion)} disabled={thinking} className="min-h-11 py-2 text-left text-sm text-muted enabled:hover:text-lime">Try: {suggestedQuestion}</button>
        <div aria-live="polite">{thinking ? <p className="mt-2 text-lime">Reading the match…</p> : reply && <div className="mt-2 border-l border-lime pl-3"><p className={`${caps} break-words text-lime`}>{activeQuestion}</p><p className="mt-1 break-words text-sm leading-relaxed">{reply}</p></div>}</div>
      </div>
    </div>
  </section>;
}
function Prediction({ pick, setPick, submitted, submit, locked }) {
  return <section id="predictions" className={`${frame} grid gap-5 py-8 sm:py-12 lg:grid-cols-[0.8fr_1.2fr] lg:items-start lg:gap-12`} aria-labelledby="prediction-heading">
    <div className="min-w-0">
      <p className={`${caps} text-lime`}>Fan predictions / Over 20</p>
      <h2 id="prediction-heading" className="mt-2 font-display text-[clamp(2.75rem,5vw,5.5rem)] leading-[.86] font-extrabold uppercase">Call the next over.</h2>
      <p className="mt-3 text-base text-muted">How many runs will India score next over?</p>
    </div>
    <div className="min-w-0">
      <div className="grid grid-cols-3 border-y border-line" role="group" aria-label="Run range">
        {["0\u20135", "6\u201310", "11+"].map((range, i) => {
    const selected = range === (submitted || pick);
    return <button type="button" key={range} aria-pressed={selected} disabled={!!submitted || locked} onClick={() => setPick(range)} className={`flex min-h-18 flex-col items-center justify-center border-t-2 px-1 py-2 transition-colors ${i ? "border-l border-l-line" : ""} ${selected ? "border-t-lime bg-lime text-night" : "border-t-transparent enabled:hover:border-t-lime enabled:hover:text-lime"}`}><span className="font-display text-[clamp(2.1rem,4.2vw,4rem)] leading-none font-bold">{range}</span><span className="text-sm font-medium">runs</span></button>;
  })}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <p className="text-sm text-muted" aria-live="polite">{submitted ? `${submitted} runs \xB7 saved for this session` : locked ? "The prediction window has closed." : "Locks when over 20 starts."}</p>
        <button type="button" disabled={!pick || !!submitted || locked} onClick={submit} className="flex min-h-11 w-full items-center justify-center gap-2 border border-line px-3 font-bold text-lime enabled:hover:border-lime disabled:text-muted min-[430px]:w-auto">{submitted ? <><Icon name="check" size={16} /> Submitted</> : locked ? <><Icon name="lock" size={16} /> Locked</> : <>Submit prediction <Icon name="arrow" size={16} /></>}</button>
      </div>
    </div>
  </section>;
}
function Leaderboard({ open, full = false }) {
  return <section className={full ? "" : `${card} p-4 sm:px-5`}>
    <CardTitle icon="ranks" aside={<span className={`${caps} shrink-0 whitespace-nowrap text-muted`}>Match ranks</span>}>Fan Leaderboard</CardTitle>
    <ol className="mt-2 divide-y divide-line">{fans.map((fan, i) => <li key={fan.name} className="flex min-h-11 items-center gap-2.5 py-1.5"><span className={`w-5 shrink-0 font-display text-xl font-bold ${i === 0 ? "text-gold" : "text-muted"}`}>0{i + 1}</span><span aria-hidden="true" className={`grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold ${fan.color}`}>{fan.initials}</span><strong className="min-w-0 flex-1 break-words text-sm">{fan.name}</strong><span className="shrink-0 whitespace-nowrap text-sm font-semibold text-muted">{fan.points} pts</span></li>)}</ol>
    {open && <button className="flex min-h-11 items-center gap-2 font-semibold text-lime hover:text-ink" onClick={open}>View leaderboard <Icon name="arrow" size={16} /></button>}
  </section>;
}
function ScoreTable({ heads, rows }) {
  return <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[380px] table-fixed border-collapse text-center text-sm sm:min-w-0"><thead><tr className="border-y border-line bg-raised text-muted">{heads.map((head, i) => <th className={i === 0 ? "w-[36%] px-2 py-2 text-left font-semibold sm:w-[38%]" : "whitespace-nowrap px-1 py-2 font-semibold"} key={head} scope="col">{head}</th>)}</tr></thead><tbody className="divide-y divide-line">{rows.map(([name, ...figures]) => <tr key={name}><th scope="row" className="break-words px-2 py-2.5 text-left font-semibold">{name}</th>{figures.map((figure, i) => <td key={i} className={`whitespace-nowrap px-1 tabular-nums ${i === 0 ? "font-bold text-ink" : "text-muted"}`}>{figure}</td>)}</tr>)}</tbody></table></div>;
}
function Scorecard() {
  return <div className="space-y-4"><section className={`${card} p-4 sm:p-5`}><CardTitle icon="list" aside={<Flag country="IND" size="small" />}>India Batting</CardTitle><ScoreTable heads={["Batter", "R", "B", "4s", "6s", "SR"]} rows={batting.map(([n, r, b, f, s]) => [n, r, b, f, s, (r / b * 100).toFixed(0)])} /><p className="mt-3 text-muted">Extras: 5 · Total: {match.india}/{match.wickets} ({overs} ov) · * Not out</p></section>
  <section className={`${card} p-4 sm:p-5`}><CardTitle icon="list" aside={<Flag country="AUS" size="small" />}>Australia Bowling</CardTitle><ScoreTable heads={["Bowler", "O", "M", "R", "W", "Econ"]} rows={bowling.map((row) => [...row])} /></section></div>;
}
const progression = [[0, 0], [3, 27], [6, 49], [9, 76], [12, 108], [15, 136], [16, 148], [17, 162], [18, 175], [18.5, match.india]];
const firstInnings = [[0, 0], [3, 28], [6, 63], [9, 86], [12, 113], [15, 148], [18, 179], [20, match.australia]];
const plot = (points) => points.map(([x, y]) => `${49 + x * 21.5},${168 - y * 0.68}`).join(" ");
function Stats() {
  return <div className="space-y-4"><section className={`${card} p-4 sm:p-5`}>
    <CardTitle icon="chart">Run Progression</CardTitle><p className="mt-1 text-muted">Cumulative runs by over</p>
    <svg viewBox="0 0 510 194" className="mt-3 h-auto w-full" role="img" aria-label={`India ${match.india} after ${overs} overs, Australia ${match.australia} after 20 overs`}>
      {[0, 50, 100, 150, 200].map((n) => <g key={n}><path d={`M49 ${168 - n * 0.68}H479`} className="stroke-line" /><text x="45" y={172 - n * 0.68} textAnchor="end" className="fill-muted text-[24px] sm:text-[17px]">{n}</text></g>)}
      {[0, 5, 10, 15, 20].map((n) => <text key={n} x={49 + n * 21.5} y="191" textAnchor="middle" className="fill-muted text-[24px] sm:text-[17px]">{n}</text>)}
      <polyline points={plot(firstInnings)} className="stroke-steel" strokeWidth="3" strokeDasharray="5 4" fill="none" strokeLinejoin="round" /><polyline points={plot(progression)} className="stroke-gold" strokeWidth="3" fill="none" strokeLinejoin="round" /><circle cx={49 + 18.5 * 21.5} cy={168 - match.india * 0.68} r="5" className="fill-gold" />
    </svg>
    <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2 font-semibold"><span className="flex items-center gap-2"><span className="w-5 border-t-2 border-gold" /> India</span><span className="flex items-center gap-2"><span className="w-5 border-t-2 border-dashed border-steel" /> Australia</span></div>
  </section><section className={`${card} p-4 sm:p-5`}><CardTitle icon="pitch">Chase Monitor</CardTitle><dl className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3 sm:text-center">{[["Current run rate", crr], ["Required run rate", rrr], ["Partnership", `${match.partnership} (${match.partnershipBalls})`]].map(([k, v]) => <div key={k} className="flex items-center justify-between gap-3 rounded-sm border border-line px-3 py-2 sm:block sm:p-2"><dt className="text-muted">{k}</dt><dd className="shrink-0 font-display text-3xl font-bold text-ink tabular-nums">{v}</dd></div>)}</dl><p className="mt-3 text-muted">Hardik Pandya and Suryakumar Yadav are batting.</p></section></div>;
}
const normalizeChatMessage = (message) => ({
  ...message,
  id: String(message.id ?? message._id),
  at: new Date(message.createdAt),
});
const mergeChatMessages = (current, incoming) => {
  const messagesById = new Map(current.map((message) => [message.id, message]));
  for (const message of incoming) messagesById.set(message.id, normalizeChatMessage(message));
  return [...messagesById.values()].sort((a, b) =>
    a.at.valueOf() - b.at.valueOf() || a.id.localeCompare(b.id)
  ).slice(-50);
};

function FanChat({ matchId, session, onSessionChange }) {
  const [text, setText] = useState("");
  const [messages, setMessages] = useState([]);
  const socketRef = useRef(null);
  const [cycleId, setCycleId] = useState(null);
  const cycleRef = useRef(null);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [connection, setConnection] = useState("connecting");
  const [chatError, setChatError] = useState("");
  const [sending, setSending] = useState(false);
  const [authMode, setAuthMode] = useState("login");
  const [authName, setAuthName] = useState("");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState("");

  useEffect(() => {
    let disposed = false;
    let socket;
    let reconnectTimer;
    let reconnectAttempt = 0;

    const loadHistory = async (requestedCycle) => {
      try {
        const result = await fetchChatHistory(matchId, requestedCycle ?? undefined);
        if (disposed) return;
        if (cycleRef.current !== null && cycleRef.current !== result.cycleId) return;
        cycleRef.current = result.cycleId;
        setCycleId(result.cycleId);
        setMessages((current) => mergeChatMessages(current, result.messages));
        setChatError("");
      } catch (error) {
        if (!disposed) setChatError(error.message || "Unable to load chat history");
      } finally {
        if (!disposed) setHistoryLoading(false);
      }
    };

    const connect = () => {
      if (disposed) return;
      setConnection("connecting");
      socket = new WebSocket(createChatWebSocketUrl(matchId, cycleRef.current));
      socketRef.current = socket;
      socket.onopen = () => { if (!disposed) setConnection("connected"); };
      socket.onmessage = (event) => {
        let payload;
        try { payload = JSON.parse(event.data); } catch { return; }
        if (payload.type === "connected") {
          if (cycleRef.current !== null && cycleRef.current !== payload.cycleId) setMessages([]);
          cycleRef.current = payload.cycleId;
          setCycleId(payload.cycleId);
          reconnectAttempt = 0;
          void loadHistory(payload.cycleId);
        } else if (payload.type === "chat" && payload.message) {
          if (cycleRef.current === null || cycleRef.current === payload.cycleId) {
            cycleRef.current = payload.cycleId;
            setCycleId(payload.cycleId);
            setMessages((current) => mergeChatMessages(current, [payload.message]));
          }
        } else if (payload.type === "ball" && cycleRef.current !== null
          && Number(payload.ball?.cycleId) > Number(cycleRef.current)) {
          const nextCycle = Number(payload.ball.cycleId);
          cycleRef.current = nextCycle;
          setCycleId(nextCycle);
          setMessages([]);
          setHistoryLoading(true);
          void loadHistory(nextCycle);
          socket.close();
        } else if (payload.type === "error") {
          setChatError(payload.message || "Chat connection failed");
        }
      };
      socket.onclose = () => {
        if (disposed) return;
        if (socketRef.current === socket) socketRef.current = null;
        setConnection("disconnected");
        const delay = Math.min(1000 * 2 ** reconnectAttempt, 10_000);
        reconnectAttempt += 1;
        reconnectTimer = window.setTimeout(connect, delay);
      };
      socket.onerror = () => socket.close();
    };

    connect();
    void loadHistory();
    return () => {
      disposed = true;
      window.clearTimeout(reconnectTimer);
      socketRef.current = null;
      socket?.close();
    };
  }, [matchId]);

  async function authenticate(e) {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError("");
    try {
      const credentials = { email: authEmail, password: authPassword };
      if (authMode === "signup") credentials.name = authName;
      const result = await authenticateChatUser(authMode, credentials);
      onSessionChange({ token: result.token, user: result.user });
      setAuthPassword("");
    } catch (error) {
      setAuthError(error.message || "Unable to authenticate");
    } finally {
      setAuthBusy(false);
    }
  }
  async function send(e) {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || !session || sending) return;
    setSending(true);
    setChatError("");
    try {
      const result = await postChatMessage(matchId, trimmed, session.token);
      if (cycleRef.current !== null && cycleRef.current !== result.chat.cycleId) {
        cycleRef.current = result.chat.cycleId;
        setCycleId(result.chat.cycleId);
        setMessages(mergeChatMessages([], [result.chat]));
        socketRef.current?.close();
      } else {
        setMessages((current) => mergeChatMessages(current, [result.chat]));
      }
      setText("");
    } catch (error) {
      setChatError(error.message || "Unable to send chat message");
    } finally {
      setSending(false);
    }
  }

  const connectionLabel = connection === "connected" ? "Live" : connection === "connecting" ? "Connecting" : "Reconnecting";
  return <section className={`${card} p-4 sm:p-5`}>
    <CardTitle icon="stands" aside={<span className={`text-sm font-semibold ${connection === "connected" ? "text-lime" : "text-muted"}`} aria-live="polite">{connectionLabel}{cycleId ? ` · Cycle ${cycleId}` : ""}</span>}>Fan Chat</CardTitle>
    <p className="mt-2 text-muted">Messages are shared with fans watching this match cycle.</p>
    {chatError && <p className="mt-3 rounded-sm border border-live/50 bg-live/10 px-3 py-2 text-sm text-ink" role="alert">{chatError}</p>}
    <div className="my-3 max-h-[45dvh] space-y-3 overflow-y-auto overscroll-contain border-y border-line py-3 sm:max-h-72" role="log" aria-label="Fan messages" aria-live="polite">
      {historyLoading ? <p className="py-3 text-muted" role="status">Loading chat history…</p> : messages.length ? messages.map((message) => <article className="flex items-start gap-2.5" key={message.id}>
        <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-raised text-xs font-bold text-lime">{message.userName.slice(0, 2).toUpperCase()}</span>
        <div className="min-w-0 flex-1"><p className="flex flex-wrap items-baseline gap-x-2"><strong className="break-words">{message.userName}</strong><time className="text-sm text-muted" dateTime={message.at.toISOString()}>{message.at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</time></p><p className="mt-0.5 break-words text-muted">{message.text}</p></div>
      </article>) : <p className="py-3 text-muted">No messages yet. Start the discussion.</p>}
    </div>
    {session ? <>
      <div className="mb-2 flex items-center justify-between gap-3 text-sm text-muted"><span>Signed in as <strong className="text-ink">{session.user.name}</strong></span><button type="button" onClick={() => onSessionChange(null)} className="min-h-9 font-semibold hover:text-lime">Sign out</button></div>
      <form className="flex gap-2" onSubmit={send}><input aria-label="Fan chat message" value={text} onChange={(e) => setText(e.target.value)} placeholder="Join the discussion…" maxLength={500} className="min-h-11 min-w-0 flex-1 rounded-sm border border-line bg-night px-3 placeholder:text-muted" /><button aria-label="Send message" disabled={!text.trim() || sending} className="min-h-11 shrink-0 rounded-sm border border-line bg-ink px-3 font-semibold text-night enabled:hover:bg-gold disabled:bg-raised disabled:text-muted">{sending ? "Sending" : "Send"}</button></form>
    </> : <form className="space-y-2" onSubmit={authenticate}>
      <div className="flex gap-3 text-sm"><button type="button" onClick={() => { setAuthMode("login"); setAuthError(""); }} className={`min-h-9 font-semibold ${authMode === "login" ? "text-lime" : "text-muted"}`}>Sign in</button><button type="button" onClick={() => { setAuthMode("signup"); setAuthError(""); }} className={`min-h-9 font-semibold ${authMode === "signup" ? "text-lime" : "text-muted"}`}>Create account</button></div>
      {authMode === "signup" && <input aria-label="Name" autoComplete="name" required value={authName} onChange={(e) => setAuthName(e.target.value)} placeholder="Name" className="min-h-11 w-full rounded-sm border border-line bg-night px-3" />}
      <input aria-label="Email" type="email" autoComplete="email" required value={authEmail} onChange={(e) => setAuthEmail(e.target.value)} placeholder="Email" className="min-h-11 w-full rounded-sm border border-line bg-night px-3" />
      <input aria-label="Password" type="password" autoComplete={authMode === "signup" ? "new-password" : "current-password"} minLength={authMode === "signup" ? 8 : undefined} required value={authPassword} onChange={(e) => setAuthPassword(e.target.value)} placeholder="Password" className="min-h-11 w-full rounded-sm border border-line bg-night px-3" />
      {authError && <p className="text-sm text-live" role="alert">{authError}</p>}
      <button disabled={authBusy} className="min-h-11 w-full rounded-sm bg-ink px-3 font-semibold text-night disabled:opacity-60">{authBusy ? "Please wait…" : authMode === "signup" ? "Create account to chat" : "Sign in to chat"}</button>
    </form>}
  </section>;
}
function App() {
  const [feed, setFeed] = useState("Live");
  const [pick, setPick] = useState("");
  const [submitted, setSubmitted] = useState("");
  const [locked, setLocked] = useState(false);
  const [chatSession, setChatSession] = useState(null);
  const [modal, setModal] = useState("matches");
  const dialog = useRef(null);
  const closeButton = useRef(null);
  const openingButton = useRef(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef(null);
  useEffect(() => {
    if (dialog.current?.open) closeButton.current?.focus();
  }, [modal]);
  useEffect(() => {
    if (feed !== "Reconnecting") return;
    const id = window.setTimeout(() => setFeed("Live"), 3500);
    return () => window.clearTimeout(id);
  }, [feed]);
  useEffect(() => {
    if (!menuOpen) return;
    function onKeyDown(e) {
      if (e.key === "Escape") {
        setMenuOpen(false);
        menuButton.current?.focus();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);
  function open(next) {
    if (!dialog.current?.open) {
      openingButton.current = document.activeElement;
      dialog.current?.showModal();
    }
    setModal(next);
  }
  const navItem = "flex min-h-11 w-full items-center gap-2.5 whitespace-nowrap border-l-2 border-transparent px-3 text-sm font-semibold tracking-[.045em] uppercase text-muted transition-colors hover:bg-raised/40 hover:text-lime md:w-auto md:justify-center md:gap-1.5 md:border-b-2 md:border-l-0 md:px-0.5 md:hover:bg-transparent lg:min-h-16";
  const modalTitles = { matches: "Match centre", scorecard: "Full scorecard", leaderboard: "Leaderboard", stats: "Match statistics", chat: "The stands" };
  return <>
    <header id="top" className="relative z-10 border-b border-line bg-night">
      <div className={`${frame} grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 sm:gap-x-3 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]`}>
        <a href="#top" aria-label="Krikbuzz Live homepage" className="flex min-h-13 w-fit max-w-full items-center"><Logo /></a>
        <nav id="mobile-nav" aria-label="Main navigation" className={`${menuOpen ? "flex" : "hidden"} col-span-2 row-start-2 flex-col border-t border-line py-2 md:col-span-2 md:flex md:flex-row md:flex-wrap md:items-center md:justify-center md:gap-x-8 md:py-0 lg:col-span-1 lg:row-start-1 lg:gap-x-5 lg:border-t-0 xl:gap-x-9`}>
          <a className={`${navItem} border-l-lime bg-panel/60 text-lime md:border-b-lime md:border-l-transparent md:bg-transparent`} href="#live" aria-current="page" onClick={() => setMenuOpen(false)}><Radio size={16} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />Live</a>
          <button type="button" className={navItem} onClick={() => { open("matches"); setMenuOpen(false); }}><CalendarDays size={16} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />Matches</button>
          <a className={navItem} href="#predictions" onClick={() => setMenuOpen(false)}><Target size={16} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />Predictions</a>
          <button type="button" className={navItem} onClick={() => { open("leaderboard"); setMenuOpen(false); }}><Trophy size={16} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />Leaderboard</button>
        </nav>
        <div className="col-start-2 row-start-1 flex items-center justify-end gap-1.5 justify-self-end lg:col-start-3">
        <details className="relative" onToggle={(e) => { if (e.currentTarget.open) setMenuOpen(false); }}>
          <summary aria-label="Profile and demo settings" className="flex min-h-11 min-w-11 cursor-pointer list-none items-center justify-end gap-1 sm:gap-1.5"><span className="grid size-8 place-items-center rounded-full border border-line bg-raised text-xs font-bold">JD</span><Icon name="down" size={14} className="text-muted" /></summary>
          <div className={`${card} absolute right-0 z-20 w-56 max-w-[calc(100vw-2rem)] p-3 shadow-xl`}>
            <strong>Jamie D.</strong><p className="mt-1 text-muted">Match centre demo</p>
            <button className="mt-2 min-h-11 w-full border-t border-line text-left hover:text-lime" onClick={(e) => {
    setLocked((l) => !l);
    e.currentTarget.closest("details")?.removeAttribute("open");
  }}>{locked ? "Unlock predictions" : "Lock predictions"}</button>
            <label className="block border-t border-line pt-2 text-muted">Feed state<select value={feed} onChange={(e) => {
    setFeed(e.target.value);
    e.currentTarget.closest("details")?.removeAttribute("open");
  }} className="mt-1 min-h-11 w-full border border-line bg-night px-2 text-ink">{["Live", "Loading", "Disconnected", "Reconnecting", "Empty commentary"].map((s) => <option key={s}>{s}</option>)}</select></label>
          </div>
        </details>
        <button ref={menuButton} type="button" aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"} aria-expanded={menuOpen} aria-controls="mobile-nav" onClick={(e) => { e.currentTarget.closest("header")?.querySelector("details")?.removeAttribute("open"); setMenuOpen((o) => !o); }} className={`grid size-11 shrink-0 place-items-center border transition-colors hover:text-lime md:hidden ${menuOpen ? "border-lime/60 bg-raised text-lime" : "border-line bg-raised/60 text-ink"}`}>{menuOpen ? <X size={20} strokeWidth={1.75} aria-hidden="true" /> : <Menu size={20} strokeWidth={1.75} aria-hidden="true" />}</button>
        </div>
      </div>
    </header>
    <main>
      <Hero feed={feed} />
      <CurrentOver />
      <div className={`${frame} grid gap-7 py-7 sm:py-10 lg:grid-cols-[minmax(0,1.88fr)_minmax(288px,1fr)] lg:gap-0`}>
        <div className="min-w-0 lg:pr-8 xl:pr-12"><Commentary empty={feed === "Empty commentary"} /></div>
        <aside className="min-w-0 border-t border-line pt-6 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-8 xl:pl-12"><MatchPulse open={() => open("stats")} /></aside>
      </div>
      <Insight />
      <Prediction pick={pick} setPick={setPick} submitted={submitted} submit={() => {
    if (pick && !locked) setSubmitted(pick);
  }} locked={locked} />
    </main>
    <footer className="border-t border-line bg-panel">
      <div className={`${frame} flex flex-wrap items-center justify-between gap-x-8 gap-y-3 py-6`}>
        <div className="min-w-0"><Logo /><p className={`${caps} mt-2 text-muted`}>Every ball. Every insight. Every fan.</p></div>
        <div className="flex flex-wrap gap-x-5 gap-y-1">
          <button className="min-h-11 font-semibold text-muted hover:text-lime" onClick={() => open("scorecard")}>Scorecard</button>
          <button className="min-h-11 font-semibold text-muted hover:text-lime min-[381px]:hidden" onClick={() => open("leaderboard")}>Leaderboard</button>
          <button className="min-h-11 font-semibold text-muted hover:text-lime" onClick={() => open("chat")}>Fan chat</button>
          <a href="#intelligence" className="flex min-h-11 items-center font-semibold text-muted hover:text-lime">Ask the Match</a>
        </div>
      </div>
      <div className={`${frame} border-t border-line py-3 text-sm text-muted`}>Demo match · simulated data and match analysis</div>
    </footer>
    <dialog ref={dialog} aria-labelledby="dialog-title" onClose={() => openingButton.current?.focus()} className={`${card} fixed inset-0 m-auto max-h-[85dvh] w-[min(94vw,610px)] overflow-y-auto overscroll-contain p-3 text-ink backdrop:bg-night/80 sm:p-6`}>
      <div className="mb-4 flex items-center justify-between gap-3 border-b border-line pb-3"><h2 id="dialog-title" className="min-w-0 break-words font-display text-3xl leading-none font-bold uppercase sm:text-4xl">{modalTitles[modal]}</h2><button ref={closeButton} aria-label="Close dialog" autoFocus onClick={() => dialog.current?.close()} className="grid size-11 shrink-0 place-items-center border border-line text-muted hover:text-lime"><Icon name="close" /></button></div>
      {modal === "matches" && <section aria-label="Featured match">
        <p className={`${caps} text-lime`}>Featured match / T20 World Cup</p>
        <h3 className="mt-2 font-display text-3xl font-bold uppercase">India vs Australia</h3>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2.5 border-y border-line py-3 text-muted"><span className="flex items-center gap-2"><Flag country="IND" size="small" /> IND {match.india}/{match.wickets} · {overs} ov</span><span className="flex items-center gap-2"><Flag country="AUS" size="small" /> AUS {match.australia}/7 · 20 ov</span></div>
        <div className="mt-2 flex flex-wrap gap-x-5">
          <button onClick={() => open("scorecard")} className="min-h-11 font-semibold text-lime">View full scorecard</button>
          <button onClick={() => open("stats")} className="min-h-11 font-semibold text-muted hover:text-lime">Match statistics</button>
        </div>
      </section>}
      {modal === "scorecard" && <Scorecard />}
      {modal === "stats" && <Stats />}
      {modal === "leaderboard" && <Leaderboard full />}
      {modal === "chat" && <FanChat matchId="demo" session={chatSession} onSessionChange={setChatSession} />}
    </dialog>
  </>;
}
var App_default = App;
export {
  App_default as default
};
