import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, Menu, Radio, Target, Trophy, X } from "lucide-react";
import {
  askMatchQuestion,
  authenticateChatUser,
  createChatWebSocketUrl,
  createMatchWebSocketUrl,
  fetchMatches,
  fetchCommentaryHistory,
  fetchChatHistory,
  fetchLeaderboard,
  fetchMyPrediction,
  getApiConfigurationError,
  postChatMessage,
  submitPrediction,
} from "./lib/chatApi.js";
import { mergeCommentaryEntries } from "./lib/commentary.js";
import { appendBallEvents, buildMatchView, emptyBallState, getFeedConnectionLabel, getMatchStatusLabel, loadLiveMatch, replayMissedBalls, selectMatchId } from "./lib/liveMatch.js";
import { createPredictionSubmitter, getLeaderboardState, getPredictionAccess, getPredictionContext, readLeaderboard } from "./lib/predictions.js";
import { getChaseWinProbability } from "./lib/winProbability.js";
import { getUserInitials, readSession, writeSession } from "./lib/session.js";
const PREFERRED_DEMO_MATCH_ID = "demo";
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
const card = "rounded-sm border border-line bg-panel";
const caps = "text-xs font-bold tracking-[0.14em] uppercase";
const frame = "mx-auto w-full max-w-[1560px] px-4 sm:px-9 xl:px-15";
function LiveDot() {
  return <span aria-hidden="true" className="relative flex size-2 shrink-0"><span className="absolute inline-flex size-full animate-ping rounded-full bg-current opacity-55" /><span className="relative inline-flex size-2 rounded-full bg-current" /></span>;
}
function CardTitle({ icon, children, aside }) {
  return <div className="flex min-h-7 flex-wrap items-center justify-between gap-x-2 gap-y-1.5"><h2 className="flex min-w-0 items-center gap-2.5 font-display text-[20px] leading-none font-bold tracking-[.025em] uppercase sm:text-[23px]"><Icon name={icon} className="text-muted" />{children}</h2>{aside}</div>;
}
const suggestedQuestion = "Who scored the most runs in this innings?";
const postPredictionOnce = createPredictionSubmitter(submitPrediction);
function Hero({ feed, matchView, loading, error }) {
  const [photo, setPhoto] = useState("/krikbuzz-night-broadcast.png");
  const connected = feed === "connected";
  const connectionLabel = getFeedConnectionLabel(feed);
  const matchStatusLabel = getMatchStatusLabel(matchView?.status);
  const current = matchView?.currentInnings;
  const primaryTeam = matchView?.teamScores.find((team) => team.name === current?.battingTeam) ?? matchView?.teamScores[0];
  const opposingTeam = matchView?.teamScores.find((team) => team.name !== primaryTeam?.name);
  const needed = matchView?.target ? Math.max(0, matchView.target - (current?.runs ?? 0)) : null;
  const maxBalls = Number.isInteger(matchView?.maxOvers) ? matchView.maxOvers * 6 : null;
  const ballsLeft = maxBalls === null || !current ? null : Math.max(0, maxBalls - current.legalBalls);
  return <section id="live" aria-label="Live match broadcast" className="relative isolate overflow-hidden bg-[#101910]">
    {photo && <img src={photo} alt="" fetchPriority="high" onError={() => setPhoto(photo === "/krikbuzz-stadium.png" ? null : "/krikbuzz-stadium.png")} className="absolute inset-0 -z-20 size-full object-cover object-[64%_center] md:object-[center_58%]" />}
    <div className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,#090b0af0_0%,#090b0ac0_65%,#090b0a80_100%),linear-gradient(0deg,#090b0ae6_0%,transparent_70%)] md:bg-[linear-gradient(90deg,#090b0ae8_0%,#090b0a8c_45%,#090b0a12_80%),linear-gradient(0deg,#090b0ad9_0%,transparent_65%)]" />
    <div className={`${frame} flex min-h-[403px] flex-col justify-between pb-5 pt-7 sm:min-h-[466px] sm:pb-7 sm:pt-9`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {matchView && <span className={`${caps} flex items-center gap-2 border ${matchView.status === "live" ? "border-lime/55 text-lime" : "border-gold/55 text-gold"} bg-night/70 px-2.5 py-1.5`} role="status" aria-label={`Match status: ${matchStatusLabel}`}>{matchView.status === "live" && <LiveDot />}{matchStatusLabel}</span>}
        <span className={`${caps} border ${connected ? "border-lime/55 text-lime" : "border-gold/55 text-gold"} bg-night/70 px-2.5 py-1.5`} role="status" aria-label={`WebSocket: ${connectionLabel}`}>Feed {connectionLabel}</span>
      </div>
      {loading ? <p className="mt-8 text-ink" role="status">Loading match scoreboard…</p> : error ? <p className="mt-8 text-live" role="alert">{error}</p> : !matchView ? <p className="mt-8 text-muted" role="status">No match data is available.</p> : <div className="mt-6 flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
          <div className="min-w-0">
            {!connected && <p role="status" className="mb-2 text-gold">{connectionLabel === "Connecting" ? "Connecting to the live feed\u2026" : "Feed disconnected. Showing the last score."}</p>}
            <h1 className="flex flex-wrap items-center gap-x-3 gap-y-1 font-display text-[clamp(2rem,4.4vw,4.35rem)] leading-[.94] font-bold uppercase"><span>{primaryTeam?.name}</span><span className="font-editorial text-[.48em] font-medium lowercase italic text-lime">vs</span><span>{opposingTeam?.name}</span></h1>
            <div className="mt-3 flex flex-wrap items-end gap-x-4 gap-y-2 sm:gap-x-7">
              <div className="flex items-center gap-2 self-start pt-2 sm:pt-5"><span className={`${caps} text-ink`}>{primaryTeam?.shortName}</span></div>
              <p className="font-display text-[clamp(4.75rem,18vw,13.75rem)] leading-[.78] font-extrabold tracking-[-.03em] text-lime tabular-nums sm:text-[clamp(6rem,16vw,13.75rem)] sm:leading-[.73]">{primaryTeam?.score.runs ?? 0}<span className="text-[.69em] tracking-[-.025em] text-ink">/{primaryTeam?.score.wickets ?? 0}</span></p>
            </div>
            <dl className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3 sm:gap-7">
              <div className="flex items-baseline gap-2"><dt className={`${caps} order-last text-muted`}>Overs</dt><dd className="font-display text-[28px] leading-none font-bold sm:text-[34px]">{current?.overs ?? "0.0"}</dd></div>
              {matchView.target !== null && <div className="flex items-baseline gap-2 border-l border-white/35 pl-5 sm:pl-7"><dt className={`${caps} text-muted`}>Target</dt><dd className="font-display text-[28px] leading-none font-bold sm:text-[34px]">{matchView.target}</dd></div>}
              <div className="flex items-baseline gap-2 border-l border-white/35 pl-5 sm:pl-7"><dt className={`${caps} text-muted`}>Run rate</dt><dd className="font-display text-[28px] leading-none font-bold sm:text-[34px]">{(current?.runRate ?? 0).toFixed(2)}</dd></div>
            </dl>
          </div>
          <div className="w-fit max-w-full border-l-2 border-lime bg-night/80 py-2 pr-3 pl-3 lg:border-r-2 lg:border-l-0 lg:pr-4 lg:pl-5 lg:text-right">
            <p className="flex flex-wrap items-center gap-2 font-semibold lg:justify-end">{opposingTeam?.shortName} <span className="font-display text-[25px] leading-none lg:text-3xl">{opposingTeam?.score.runs ?? 0}/{opposingTeam?.score.wickets ?? 0}</span></p>
            {opposingTeam && <p className="mt-1 text-sm text-muted">{opposingTeam.score.overs} overs · RR {opposingTeam.score.runRate.toFixed(2)}</p>}
          </div>
        </div>}
    </div>
    {matchView && needed !== null && <div className="bg-lime text-night"><div className={`${frame} flex min-h-[58px] items-center justify-between gap-4 py-2 sm:min-h-[63px]`}><p className="font-display text-[clamp(1.4rem,3vw,2.35rem)] leading-[1.1] font-extrabold tracking-[.035em] uppercase sm:leading-none">{primaryTeam?.name} needs {needed} runs{ballsLeft === null ? " to reach the target" : ` from ${ballsLeft} balls`}</p><span className={`${caps} hidden shrink-0 items-center gap-3 sm:flex`}><span className="h-px w-9 bg-night/55" /> Innings {current?.inningsNumber}</span></div></div>}
  </section>;
}
function CurrentOver({ matchView, loading, error }) {
  const deliveries = matchView?.latestBalls ?? [];
  return <section className="border-b border-line bg-panel" aria-labelledby="deliveries-heading">
    <div className={`${frame} grid items-center gap-4 py-4 md:grid-cols-[minmax(178px,0.75fr)_2fr] lg:grid-cols-[minmax(228px,0.8fr)_2fr_auto] lg:gap-7`}>
      <div className="min-w-0"><p className={`${caps} text-muted`}>{matchView?.currentInnings ? `Innings ${matchView.currentInnings.inningsNumber}` : "Ball feed"}</p><h2 id="deliveries-heading" className="mt-1 font-display text-2xl leading-none font-bold uppercase">Last six deliveries</h2></div>
      {loading ? <p className="col-span-2 text-muted" role="status">Loading ball feed…</p> : error ? <p className="col-span-2 text-live" role="alert">{error}</p> : deliveries.length === 0 ? <p className="col-span-2 text-muted" role="status">No deliveries recorded for this innings yet.</p> : <ol className="grid min-w-0 grid-cols-6 divide-x divide-line">{deliveries.map(({ seq, label, outcome }, i) => <li key={seq} aria-label={`${label}: ${outcome === "W" ? "wicket" : `${outcome} runs`}${i === deliveries.length - 1 ? ", latest delivery" : ""}`} className="flex min-w-0 flex-col items-center gap-1.5 px-0.5 sm:flex-row sm:justify-center sm:gap-1.5 lg:gap-3">
        <span className={`font-display text-lg font-semibold tabular-nums lg:text-xl ${i === deliveries.length - 1 ? "text-lime" : "text-muted"}`}>{label}</span>
        <span className={`grid size-8 shrink-0 place-items-center rounded-full border font-display text-xl leading-none font-bold sm:size-9 ${outcome === "6" ? "border-lime bg-lime text-night" : outcome === "4" ? "border-lime text-lime" : outcome === "W" ? "border-live/75 bg-live/10 text-live" : "border-line text-ink"}`}>{outcome}</span>
      </li>)}</ol>}
      {deliveries.length > 0 && <span className={`${caps} hidden whitespace-nowrap border-l border-line pl-5 text-lime lg:block`}>Seq {deliveries.at(-1).seq}</span>}
    </div>
  </section>;
}
function Commentary({ matchId, onConnectionChange }) {
  const [expanded, setExpanded] = useState(false);
  const [entries, setEntries] = useState([]);
  const [cycleId, setCycleId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [connection, setConnection] = useState("connecting");
  const [error, setError] = useState("");
  const cycleRef = useRef(null);
  const lastSeqRef = useRef(Number.MAX_SAFE_INTEGER);

  useEffect(() => {
    if (!matchId) return undefined;
    let disposed = false;
    let socket;
    let reconnectTimer;
    let reconnectAttempt = 0;
    let historyRequest = 0;
    cycleRef.current = null;
    const updateConnection = (value) => {
      setConnection(value);
      onConnectionChange?.(value);
    };

    const loadHistory = async (requestedCycle) => {
      const requestNumber = ++historyRequest;
      try {
        const result = await fetchCommentaryHistory(matchId, requestedCycle);
        if (disposed || requestNumber !== historyRequest) return;
        if (cycleRef.current !== null && cycleRef.current !== result.cycleId) return;
        cycleRef.current = result.cycleId;
        setCycleId(result.cycleId);
        setEntries((current) => mergeCommentaryEntries(
          current.filter((entry) => entry.matchId === matchId && entry.cycleId === result.cycleId),
          result.commentary ?? [],
        ));
        setError("");
        if (Number.isSafeInteger(result.lastSeq) && result.lastSeq >= 0) lastSeqRef.current = result.lastSeq;
        return result;
      } catch (requestError) {
        if (!disposed && requestNumber === historyRequest) {
          setError(requestError.message || "Unable to load match commentary.");
        }
        return null;
      } finally {
        if (!disposed && requestNumber === historyRequest) setLoading(false);
      }
    };

    const connect = () => {
      if (disposed) return;
      const configurationError = getApiConfigurationError();
      if (configurationError) {
        updateConnection("disconnected");
        setError(configurationError);
        setLoading(false);
        return;
      }
      updateConnection(reconnectAttempt === 0 ? "connecting" : "reconnecting");
      socket = new WebSocket(createMatchWebSocketUrl(matchId, undefined, lastSeqRef.current));
      socket.onopen = () => { if (!disposed) updateConnection("connected"); };
      socket.onmessage = (event) => {
        if (disposed) return;
        let payload;
        try { payload = JSON.parse(event.data); } catch { return; }
        if (payload.type === "connected" && payload.matchId === matchId && Number.isSafeInteger(payload.cycleId)) {
          if (Number.isSafeInteger(payload.lastSeq) && payload.lastSeq >= 0) lastSeqRef.current = payload.lastSeq;
          if (cycleRef.current !== payload.cycleId) {
            cycleRef.current = payload.cycleId;
            setCycleId(payload.cycleId);
            setEntries([]);
          }
          reconnectAttempt = 0;
          void loadHistory(payload.cycleId);
        } else if (payload.type === "ball" && payload.ball?.matchId === matchId && Number.isSafeInteger(payload.seq)) {
          lastSeqRef.current = Math.max(lastSeqRef.current, payload.seq);
          if (
            Number.isSafeInteger(payload.ball.cycleId) &&
            cycleRef.current !== null &&
            cycleRef.current !== payload.ball.cycleId
          ) {
            cycleRef.current = payload.ball.cycleId;
            setCycleId(payload.ball.cycleId);
            setEntries([]);
          }
        } else if (
          payload.type === "commentary" &&
          payload.matchId === matchId &&
          payload.cycleId === cycleRef.current &&
          payload.commentary
        ) {
          const incoming = {
            matchId: payload.matchId,
            cycleId: payload.cycleId,
            seq: payload.seq,
            text: payload.commentary.text,
            createdAt: payload.commentary.createdAt,
          };
          setEntries((current) => mergeCommentaryEntries(current, [incoming]));
          setError("");
        }
      };
      socket.onerror = () => { if (!disposed) updateConnection("reconnecting"); };
      socket.onclose = () => {
        if (disposed) return;
        updateConnection("reconnecting");
        const delay = Math.min(500 * (2 ** Math.min(reconnectAttempt, 4)), 8_000);
        reconnectAttempt += 1;
        reconnectTimer = window.setTimeout(connect, delay);
      };
    };

    void loadHistory().then(() => {
      if (!disposed) connect();
    });
    return () => {
      disposed = true;
      window.clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, [matchId, onConnectionChange]);

  const visibleEntries = expanded ? [...entries].reverse() : entries.slice(-3).reverse();
  if (!matchId) return <section aria-labelledby="commentary-heading"><h2 id="commentary-heading" className="font-display text-[clamp(2.25rem,4vw,3.5rem)] leading-none font-extrabold uppercase">Live ball-by-ball</h2><p className="border-t border-line py-5 text-muted" role="status">Select a match to view commentary.</p></section>;
  return <section aria-labelledby="commentary-heading">
    <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2"><h2 id="commentary-heading" className="font-display text-[clamp(2.25rem,4vw,3.5rem)] leading-none font-extrabold uppercase">Live ball-by-ball</h2><span className={`${caps} flex items-center gap-2 text-muted`}><span aria-hidden="true" className={`size-1.5 ${connection === "connected" ? "bg-lime" : "bg-gold"}`} /> AI commentary: {connection === "connected" ? "connected" : connection === "connecting" ? "connecting" : "reconnecting"}{cycleId ? ` / Cycle ${cycleId}` : ""}</span></div>
    {loading && entries.length === 0 && <p className="border-t border-line py-5 text-muted" role="status">Loading commentary history…</p>}
    {error && <p className="border-t border-line py-4 text-live" role="alert">{error}</p>}
    {!loading && entries.length === 0 && !error && <p className="border-t border-line py-8 text-muted" role="status">No AI commentary yet. New delivery notes will appear here.</p>}
    {entries.length > 0 && <>
      <div id="commentary-entries" className="divide-y divide-line border-y border-line">
        {visibleEntries.map((entry, index) => {
          const createdAt = new Date(entry.createdAt);
          const validDate = Number.isFinite(createdAt.valueOf());
          return <article key={`${entry.matchId}:${entry.cycleId}:${entry.seq}`} className={`grid grid-cols-[4rem_minmax(0,1fr)] items-start gap-3 py-4 sm:grid-cols-[5.1rem_minmax(0,1fr)] sm:gap-5 ${index === 0 ? "border-l-2 border-lime bg-panel pr-3 pl-3 sm:pr-5 sm:pl-4" : "pr-3 pl-3 sm:pr-0 sm:pl-4"}`}>
            <div><p className="font-display text-[22px] leading-none font-bold tabular-nums text-lime sm:text-[28px]">#{entry.seq}</p>{validDate && <time dateTime={createdAt.toISOString()} className="mt-2 block text-xs text-muted">{createdAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })}</time>}</div>
            <p className="min-w-0 break-words text-sm leading-relaxed text-ink sm:text-base">{entry.text}</p>
          </article>;
        })}
      </div>
      {entries.length > 3 && <button onClick={() => setExpanded(!expanded)} aria-expanded={expanded} aria-controls="commentary-entries" className="mt-2 flex min-h-11 items-center gap-2 font-semibold text-ink hover:text-lime">{expanded ? "Show latest three" : "Full commentary"} <Icon name={expanded ? "down" : "arrow"} size={16} className={expanded ? "rotate-180" : ""} /></button>}
    </>}
  </section>;
}
function WinProbability({ matchView }) {
  const current = matchView?.currentInnings;
  if (!current || current.inningsNumber !== 2 || !matchView.target || !matchView.maxOvers) {
    return <p className="mt-4 text-sm text-muted">Win estimate appears during the chase.</p>;
  }
  const chasing = getChaseWinProbability({
    needed: matchView.target - current.runs,
    ballsLeft: matchView.maxOvers * 6 - current.legalBalls,
    wickets: current.wickets,
  });
  const defending = 100 - chasing;
  return <div className="mt-4">
    <p className={`${caps} text-muted`}>Win probability (estimate)</p>
    <div className="mt-2 flex justify-between gap-3 text-sm font-semibold"><span className="text-lime">{current.battingTeam} {chasing}%</span><span className="text-gold">{current.bowlingTeam} {defending}%</span></div>
    <div role="img" aria-label={`${current.battingTeam} ${chasing} percent, ${current.bowlingTeam} ${defending} percent`} className="mt-2 flex h-3 overflow-hidden rounded-full bg-raised">
      <span className="bg-lime transition-all duration-700" style={{ width: `${chasing}%` }} />
      <span className="bg-gold transition-all duration-700" style={{ width: `${defending}%` }} />
    </div>
    <p className="mt-2 text-xs text-muted">Based on runs needed, balls left and wickets.</p>
  </div>;
}
function MatchPulse({ open, matchView }) {
  const current = matchView?.currentInnings;
  const ballsLeft = matchView?.maxOvers ? Math.max(0, matchView.maxOvers * 6 - (current?.legalBalls ?? 0)) : null;
  const needed = matchView?.target ? Math.max(0, matchView.target - (current?.runs ?? 0)) : null;
  const requiredRate = needed !== null && ballsLeft > 0 ? (needed * 6 / ballsLeft).toFixed(2) : "—";
  const values = [current ? current.runRate.toFixed(2) : "—", requiredRate, matchView?.target ?? "Not set"];
  return <section aria-labelledby="pulse-heading">
    <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2"><h2 id="pulse-heading" className="font-display text-[clamp(2.25rem,4vw,3.5rem)] leading-none font-extrabold uppercase">Match pulse</h2><span className={`${caps} text-muted`}>Chase data</span></div>
    <dl className="divide-y divide-line border-y border-line">
      {["Current run rate", "Required run rate", "Target"].map((label, i) => <div className="flex items-center justify-between gap-2 py-2.5" key={label}><dt className="min-w-0 text-muted">{label}</dt><dd className={`shrink-0 font-display text-3xl leading-none font-bold tabular-nums ${i === 1 ? "text-gold" : ""}`}>{values[i]}</dd></div>)}
    </dl>
    <p className="mt-4 text-sm text-muted">Current partnership: {matchView?.partnership ? `${matchView.partnership.runs} runs off ${matchView.partnership.balls} balls` : "—"}</p>
    <WinProbability matchView={matchView} />
    <button className="mt-3 flex min-h-11 items-center gap-2 font-semibold hover:text-lime" onClick={open}>Explore run progression <Icon name="arrow" size={16} /></button>
  </section>;
}function Insight({ matchId }) {
  const [question, setQuestion] = useState("");
  const [reply, setReply] = useState(null);
  const [answerError, setAnswerError] = useState("");
  const [thinking, setThinking] = useState(false);
  const requestId = useRef(0);
  const pending = useRef(false);
  const currentMatchId = useRef(matchId);
  useEffect(() => {
    currentMatchId.current = matchId;
  }, [matchId]);

  async function ask(text) {
    const normalized = text.trim();
    if (!normalized || pending.current) return;
    pending.current = true;
    const activeRequest = ++requestId.current;
    const requestedMatchId = matchId;
    setReply(null);
    setAnswerError("");
    setQuestion("");
    setThinking(true);
    try {
      const result = await askMatchQuestion(requestedMatchId, normalized);
      if (activeRequest === requestId.current && currentMatchId.current === requestedMatchId) {
        setReply({ matchId: requestedMatchId, question: normalized, answer: result.answer });
      }
    } catch (error) {
      if (activeRequest === requestId.current && currentMatchId.current === requestedMatchId) {
        setAnswerError(error.message || "Unable to get an answer. Please try again.");
      }
    } finally {
      pending.current = false;
      if (activeRequest === requestId.current) setThinking(false);
    }
  }
  return <section id="intelligence" aria-labelledby="insight-heading" className="border-y border-line bg-[#151c10]">
    <div className={`${frame} grid gap-6 py-8 sm:py-12 lg:grid-cols-[0.85fr_1.15fr] lg:items-center lg:gap-14`}>
      <div className="min-w-0">
        <span className={`${caps} flex items-center gap-2 text-lime`}><Icon name="review" size={17} /> Match intelligence</span>
        <h2 id="insight-heading" className="mt-4 font-display text-[clamp(2.8rem,6vw,6.25rem)] leading-[.83] font-extrabold uppercase">The match,<br /><span className="font-editorial text-[.9em] font-medium lowercase italic text-lime">decoded.</span></h2>
      </div>
      <div className="min-w-0">
        <p className="font-editorial text-[clamp(1.6rem,3vw,2.55rem)] leading-[1.1]">Ask about the persisted scorecard, deliveries, or innings.</p>
        <form onSubmit={(e) => {
    e.preventDefault();
    ask(question);
  }} className="mt-5 grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 border-b border-lime/50">
          <label className={`${caps} col-span-2 text-lime`} htmlFor="ask-match">Ask the Match</label>
          <input id="ask-match" placeholder="Who scored the most runs?" value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={500} className="min-h-12 min-w-0 bg-transparent placeholder:text-muted" />
          <button aria-label="Submit match question" className="grid size-12 place-items-center text-lime enabled:hover:text-ink disabled:text-muted" disabled={thinking || !question.trim()}><Icon name="arrow" size={22} /></button>
        </form>
        <button type="button" onClick={() => ask(suggestedQuestion)} disabled={thinking} className="min-h-11 py-2 text-left text-sm text-muted enabled:hover:text-lime">Try: {suggestedQuestion}</button>
        <div aria-live="polite">
          {thinking && <p className="mt-2 text-lime" role="status">Checking the stored match data…</p>}
          {answerError && <p className="mt-2 text-live" role="alert">{answerError}</p>}
          {reply?.matchId === matchId && <div className="mt-2 border-l border-lime pl-3"><p className={`${caps} break-words text-lime`}>{reply.question}</p><p className="mt-1 break-words text-sm leading-relaxed">{reply.answer}</p></div>}
        </div>
      </div>
    </div>
  </section>;
}
function Prediction({ matchView, session, onLogin }) {
  const currentInnings = matchView?.currentInnings;
  const inningsNumber = currentInnings?.inningsNumber;
  const legalBalls = currentInnings?.legalBalls;
  const wickets = currentInnings?.wickets;
  const inningsStatus = currentInnings?.status;
  const matchId = matchView?.matchId;
  const cycleId = matchView?.cycleId;
  const matchStatus = matchView?.status;
  const maxOvers = matchView?.maxOvers;
  const context = useMemo(() => getPredictionContext({
    matchId,
    cycleId,
    status: matchStatus,
    maxOvers,
    currentInnings: inningsNumber === undefined ? null : { inningsNumber, legalBalls, wickets, status: inningsStatus },
  }), [
    matchId, cycleId, matchStatus, maxOvers, inningsNumber, legalBalls, wickets, inningsStatus,
  ]);
  const [pick, setPick] = useState("");
  const [saved, setSaved] = useState(null);
  const [lookup, setLookup] = useState({ key: "", loading: false, error: "" });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    if (!context || !session?.token) {
      return () => { active = false; };
    }
    fetchMyPrediction(context.matchId, context, session.token).then((result) => {
      if (!active) return;
      setSaved(result.prediction ?? null);
      setPick(result.prediction?.bucket ?? "");
      setLookup({ key: context.key, error: "" });
    }).catch((requestError) => {
      if (!active) return;
      setLookup({ key: context.key, error: requestError.message || "Unable to load your prediction." });
    });
    return () => { active = false; };
  }, [context, session?.token]);
  const loadingSaved = Boolean(context && session?.token && lookup.key !== context.key);
  const locked = !context || context.locked;
  const access = getPredictionAccess(session, context);
  const submit = async () => {
    if (!pick || !context || locked || !session?.token || pending || saved) return;
    setPending(true);
    setError("");
    try {
      const result = await postPredictionOnce(context, pick, session.token);
      if (result?.duplicate) return;
      setSaved(result.prediction ?? { bucket: pick });
    } catch (requestError) {
      if (requestError.status === 409) {
        const message = /locked|started/i.test(requestError.message)
          ? "That over has started. Predictions are locked."
          : "A prediction already exists or this over is no longer eligible.";
        setError(message);
        if (!/locked|started/i.test(requestError.message)) {
          try {
            const latest = await fetchMyPrediction(context.matchId, context, session.token);
            setSaved(latest.prediction ?? null);
            setPick(latest.prediction?.bucket ?? pick);
          } catch { /* Keep the server rejection visible. */ }
        }
      } else setError(requestError.message || "Unable to submit prediction. Please try again.");
    } finally { setPending(false); }
  };
  const submitted = saved?.bucket;
  return <section id="predictions" className={`${frame} grid gap-5 py-8 sm:py-12 lg:grid-cols-[0.8fr_1.2fr] lg:items-start lg:gap-12`} aria-labelledby="prediction-heading">
    <div className="min-w-0">
      <p className={`${caps} text-lime`}>Fan predictions / {context ? `Innings ${context.innings} · Over ${context.over + 1}` : "Unavailable"}</p>
      <h2 id="prediction-heading" className="mt-2 font-display text-[clamp(2.75rem,5vw,5.5rem)] leading-[.86] font-extrabold uppercase">Call the next over.</h2>
      <p className="mt-3 text-base text-muted">How many runs will {matchView?.currentInnings?.battingTeam ?? "the batting side"} score next over?</p>
    </div>
    <div className="min-w-0">
      {access === "login-required" && <p className="mb-3 text-sm text-gold" role="status">Sign in to save a prediction to your account. <button type="button" onClick={onLogin} className="min-h-11 font-semibold underline underline-offset-4">Sign in</button></p>}
      {!context && <p className="mb-3 text-sm text-muted" role="status">Prediction details are unavailable until match data loads.</p>}
      {loadingSaved && <p className="mb-3 text-sm text-muted" role="status">Loading your saved prediction…</p>}
      {lookup.error && <p className="mb-3 text-sm text-live" role="alert">{lookup.error}</p>}
      <div className="grid grid-cols-3 border-y border-line" role="group" aria-label="Run range">
        {[{ value: "0-5", label: "0–5" }, { value: "6-10", label: "6–10" }, { value: "11+", label: "11+" }].map(({ value, label }, i) => {
    const selected = value === (submitted || pick);
    return <button type="button" key={value} aria-pressed={selected} disabled={Boolean(submitted) || locked || pending || loadingSaved || !session?.token} onClick={() => setPick(value)} className={`flex min-h-18 flex-col items-center justify-center border-t-2 px-1 py-2 transition-colors ${i ? "border-l border-l-line" : ""} ${selected ? "border-t-lime bg-lime text-night" : "border-t-transparent enabled:hover:border-t-lime enabled:hover:text-lime"}`}><span className="font-display text-[clamp(2.1rem,4.2vw,4rem)] leading-none font-bold">{label}</span><span className="text-sm font-medium">runs</span></button>;
  })}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <p className="text-sm text-muted" aria-live="polite">{submitted ? `${submitted} runs · saved to your account` : locked ? "This over is locked or the innings is not active." : "Prediction locks when the over starts."}</p>
        <button type="button" disabled={!pick || Boolean(submitted) || locked || pending || loadingSaved || !session?.token} onClick={submit} className="flex min-h-11 w-full items-center justify-center gap-2 border border-line px-3 font-bold text-lime enabled:hover:border-lime disabled:text-muted min-[430px]:w-auto">{pending ? "Submitting…" : submitted ? <><Icon name="check" size={16} /> Submitted</> : locked ? <><Icon name="lock" size={16} /> Locked</> : <>Submit prediction <Icon name="arrow" size={16} /></>}</button>
      </div>
      {error && <p className="mt-2 text-sm text-live" role="alert">{error}</p>}
    </div>
  </section>;
}
function Leaderboard({ matchId, refreshKey = 0, open, full = false }) {
  const [state, setState] = useState({ key: "", loading: true, error: "", rows: [] });
  const [retry, setRetry] = useState(0);
  const requestKey = `${matchId}:${refreshKey}:${retry}`;
  useEffect(() => {
    if (!matchId) return undefined;
    let active = true;
    let timer;
    const load = async () => {
      try {
        const rows = await readLeaderboard(matchId, fetchLeaderboard);
        if (active) setState({ key: requestKey, loading: false, error: "", rows });
      } catch (error) {
        if (active) setState({ key: requestKey, loading: false, error: error.message || "Unable to load leaderboard.", rows: [] });
      }
    };
    timer = window.setTimeout(load, refreshKey ? 400 : 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [matchId, refreshKey, retry, requestKey]);
  const loading = state.key !== requestKey || state.loading;
  const viewState = getLeaderboardState({ loading, error: state.error, rows: state.rows });
  if (!matchId) return <section className={full ? "" : `${card} p-4 sm:px-5`}><CardTitle icon="ranks" aside={<span className={`${caps} shrink-0 whitespace-nowrap text-muted`}>Match ranks</span>}>Fan Leaderboard</CardTitle><p role="status" className="py-4 text-muted">Select a match to view the leaderboard.</p></section>;
  return <section className={full ? "" : `${card} p-4 sm:px-5`}>
    <CardTitle icon="ranks" aside={<span className={`${caps} shrink-0 whitespace-nowrap text-muted`}>Match ranks</span>}>Fan Leaderboard</CardTitle>
    {viewState === "loading" ? <p role="status" className="py-4 text-muted">Loading leaderboard…</p> : viewState === "error" ? <div className="py-3"><p role="alert" className="text-live">{state.error}</p><button type="button" className="mt-2 min-h-11 font-semibold text-lime" onClick={() => setRetry((value) => value + 1)}>Retry</button></div> : viewState === "empty" ? <p role="status" className="py-4 text-muted">No evaluated predictions yet.</p> : <ol className="mt-2 divide-y divide-line">{state.rows.map((fan) => <li key={fan.userId ?? fan.name} className="flex flex-wrap min-h-11 items-center gap-x-2.5 gap-y-1 py-2"><span className="w-7 shrink-0 font-display text-xl font-bold text-muted">#{fan.rank}</span><strong className="min-w-0 flex-1 break-words text-sm">{fan.name}</strong><span className="shrink-0 whitespace-nowrap text-sm font-semibold text-lime">{fan.totalPoints} pts</span><span className="basis-full pl-9 text-xs text-muted">Exact {fan.exactPredictions ?? 0} · Adjacent {fan.adjacentPredictions ?? 0} · Predictions {fan.predictionsCount ?? 0}</span></li>)}</ol>}
    {open && <button className="flex min-h-11 items-center gap-2 font-semibold text-lime hover:text-ink" onClick={open}>View leaderboard <Icon name="arrow" size={16} /></button>}
  </section>;
}
function ScoreTable({ heads, rows }) {
  return <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[380px] table-fixed border-collapse text-center text-sm sm:min-w-0"><thead><tr className="border-y border-line bg-raised text-muted">{heads.map((head, i) => <th className={i === 0 ? "w-[36%] px-2 py-2 text-left font-semibold sm:w-[38%]" : "whitespace-nowrap px-1 py-2 font-semibold"} key={head} scope="col">{head}</th>)}</tr></thead><tbody className="divide-y divide-line">{rows.map(([name, ...figures]) => <tr key={name}><th scope="row" className="break-words px-2 py-2.5 text-left font-semibold">{name}</th>{figures.map((figure, i) => <td key={i} className={`whitespace-nowrap px-1 tabular-nums ${i === 0 ? "font-bold text-ink" : "text-muted"}`}>{figure}</td>)}</tr>)}</tbody></table></div>;
}
function Scorecard({ matchView, loading, error }) {
  if (loading) return <p className="py-8 text-muted" role="status">Loading innings scorecard…</p>;
  if (error) return <p className="py-8 text-live" role="alert">{error}</p>;
  if (!matchView) return <p className="py-8 text-muted" role="status">No match scorecard is available.</p>;
  if (matchView.innings.length === 0) return <p className="py-8 text-muted" role="status">No innings have been recorded for this match.</p>;
  return <div className="space-y-4">{matchView.innings.map((innings) => <section key={innings.inningsNumber} className={`${card} p-4 sm:p-5`}>
    <CardTitle icon="list" aside={<span className={`${caps} text-muted`}>{innings.overs} overs · RR {innings.runRate.toFixed(2)}</span>}>{innings.battingTeam} Batting</CardTitle>
    {innings.batters.length ? <ScoreTable heads={["Batter", "R", "B", "4s", "6s", "SR"]} rows={innings.batters.map((batter) => [batter.name, batter.runs, batter.balls, batter.fours, batter.sixes, batter.strikeRate.toFixed(1)])} /> : <p className="py-5 text-muted" role="status">No batter figures recorded for this innings.</p>}
    <p className="mt-3 text-muted">{innings.extras ? <>Extras: {innings.extras.total} (Wd {innings.extras.wide}, Nb {innings.extras.noBall}, B {innings.extras.bye}, Lb {innings.extras.legBye})</> : "Extras: not available from ball history"} · Total: {innings.runs}/{innings.wickets} ({innings.overs} ov)</p>
    <h3 className={`${caps} mt-5 text-muted`}>{innings.bowlingTeam} Bowling</h3>
    {innings.bowlers.length ? <ScoreTable heads={["Bowler", "O", "M", "R", "W", "Econ"]} rows={innings.bowlers.map((bowler) => [bowler.name, bowler.overs, bowler.maidens, bowler.runs, bowler.wickets, bowler.economy.toFixed(2)])} /> : <p className="py-4 text-muted" role="status">No bowling figures recorded for this innings.</p>}
    {innings.summaryStatus === "completed" && Array.isArray(innings.summaryHighlights) && <section className="mt-5 border-t border-line pt-4" aria-label={`Innings ${innings.inningsNumber} summary`}><h3 className={`${caps} text-muted`}>Innings highlights</h3><ol className="mt-2 list-inside list-decimal space-y-1.5 text-sm">{innings.summaryHighlights.slice(0, 3).map((highlight, index) => <li key={`${innings.inningsNumber}:${index}`}>{highlight}</li>)}</ol></section>}
  </section>)}</div>;
}
function Stats({ matchView }) {
  if (!matchView) return <p className="py-8 text-muted" role="status">No match statistics are available.</p>;
  const allPoints = matchView.innings.flatMap((innings) => innings.progression ?? []);
  const maxOver = Math.max(20, ...allPoints.map((point) => point.over));
  const maxRuns = Math.max(50, ...allPoints.map((point) => point.runs));
  const plot = (points) => points.map(({ over, runs }) => `${49 + over * (430 / maxOver)},${168 - runs * (140 / maxRuns)}`).join(" ");
  const hasDeliveries = matchView.innings.some((innings) => innings.progression?.length > 1);
  return <div className="space-y-4"><section className={`${card} p-4 sm:p-5`}>
    <CardTitle icon="chart">Run Progression</CardTitle><p className="mt-1 text-muted">Cumulative runs by over</p>
    {!hasDeliveries ? <p className="py-8 text-muted" role="status">No delivery progression has been recorded.</p> : <svg viewBox="0 0 510 194" className="mt-3 h-auto w-full" role="img" aria-label={`Run progression for ${matchView.teamA.name} and ${matchView.teamB.name}`}>
      {[0, 1, 2, 3].map((step) => { const value = Math.round(maxRuns * step / 3); return <g key={step}><path d={`M49 ${168 - value * (140 / maxRuns)}H479`} className="stroke-line" /><text x="45" y={172 - value * (140 / maxRuns)} textAnchor="end" className="fill-muted text-[24px] sm:text-[17px]">{value}</text></g>; })}
      {[0, 5, 10, 15, 20].map((over) => <text key={over} x={49 + over * (430 / maxOver)} y="191" textAnchor="middle" className="fill-muted text-[24px] sm:text-[17px]">{over}</text>)}
      {matchView.innings.map((innings, index) => <polyline key={innings.inningsNumber} points={plot(innings.progression ?? [])} className={index % 2 ? "stroke-steel" : "stroke-gold"} strokeWidth="3" fill="none" strokeLinejoin="round" />)}
    </svg>}
    <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2 font-semibold">{matchView.innings.map((innings, index) => <span className="flex items-center gap-2" key={innings.inningsNumber}><span className={`w-5 border-t-2 ${index % 2 ? "border-steel" : "border-gold"}`} /> {innings.battingTeam}</span>)}</div>
  </section><section className={`${card} p-4 sm:p-5`}><CardTitle icon="pitch">Chase Monitor</CardTitle><dl className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3 sm:text-center">{[["Current run rate", matchView.currentInnings?.runRate.toFixed(2) ?? "—"], ["Required run rate", matchView.target && matchView.maxOvers ? ((Math.max(0, matchView.target - matchView.currentInnings.runs) * 6) / Math.max(1, matchView.maxOvers * 6 - matchView.currentInnings.legalBalls)).toFixed(2) : "—"], ["Target", matchView.target ?? "Not set"]].map(([label, value]) => <div key={label} className="flex items-center justify-between gap-3 rounded-sm border border-line px-3 py-2 sm:block sm:p-2"><dt className="text-muted">{label}</dt><dd className="shrink-0 font-display text-3xl font-bold text-ink tabular-nums">{value}</dd></div>)}</dl></section></div>;
}const normalizeChatMessage = (message) => ({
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

function FanChat({ matchId, lastSeq = 0, session, onSessionChange }) {
  const [text, setText] = useState("");
  const [messages, setMessages] = useState([]);
  const socketRef = useRef(null);
  const [cycleId, setCycleId] = useState(null);
  const cycleRef = useRef(null);
  const lastSeqRef = useRef(Number.isSafeInteger(lastSeq) && lastSeq >= 0 ? lastSeq : 0);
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
    if (Number.isSafeInteger(lastSeq) && lastSeq > lastSeqRef.current) lastSeqRef.current = lastSeq;
  }, [lastSeq]);

  useEffect(() => {
    if (!matchId) return undefined;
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
      const configurationError = getApiConfigurationError();
      if (configurationError) {
        setConnection("disconnected");
        setChatError(configurationError);
        setHistoryLoading(false);
        return;
      }
      setConnection("connecting");
      socket = new WebSocket(createChatWebSocketUrl(matchId, cycleRef.current, lastSeqRef.current));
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
          && Number.isSafeInteger(payload.seq)) {
          lastSeqRef.current = Math.max(lastSeqRef.current, payload.seq);
          if (Number(payload.ball?.cycleId) <= Number(cycleRef.current)) return;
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
  if (!matchId) return <section className={`${card} p-4 sm:p-5`}><CardTitle icon="stands">Fan Chat</CardTitle><p className="mt-3 text-muted" role="status">Select a match to join chat.</p></section>;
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
  const [matches, setMatches] = useState([]);
  const [selectedMatchId, setSelectedMatchId] = useState(null);
  const [matchesState, setMatchesState] = useState({ loading: true, error: "" });
  const { loading: matchesLoading, error: matchesError } = matchesState;
  const [retryMatches, setRetryMatches] = useState(0);
  const [liveState, setLiveState] = useState({ ...emptyBallState(null), loading: true, connection: "connecting", error: "" });
  const selectedMatch = matches.find((item) => item.matchId === selectedMatchId) ?? null;
  const matchView = useMemo(() => buildMatchView(selectedMatch, liveState.balls), [selectedMatch, liveState.balls]);
  const liveLoading = Boolean(selectedMatchId) && (liveState.matchId !== selectedMatchId || liveState.loading);
  const liveConnection = matchesLoading ? "connecting" : !selectedMatchId ? "disconnected" : liveState.matchId === selectedMatchId ? liveState.connection : "connecting";
  const [chatSession, setChatSession] = useState(() => readSession());
  useEffect(() => { writeSession(chatSession); }, [chatSession]);
  useEffect(() => {
    const expireSession = () => setChatSession(null);
    window.addEventListener("krikbuzz:session-expired", expireSession);
    return () => window.removeEventListener("krikbuzz:session-expired", expireSession);
  }, []);
  const [leaderboardRefreshVersion, setLeaderboardRefreshVersion] = useState(0);
  const [modal, setModal] = useState("matches");
  const dialog = useRef(null);
  const closeButton = useRef(null);
  const openingButton = useRef(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef(null);
  useEffect(() => {
    let disposed = false;
    fetchMatches().then((result) => {
      if (disposed) return;
      const available = Array.isArray(result.matches) ? result.matches : [];
      setMatches(available);
      setSelectedMatchId((current) => selectMatchId(available, current, PREFERRED_DEMO_MATCH_ID));
      if (!disposed) setMatchesState({ loading: false, error: "" });
    }).catch((error) => {
      if (!disposed) setMatchesState({ loading: false, error: error.message || "Unable to load matches." });
    });
    return () => { disposed = true; };
  }, [retryMatches]);

  useEffect(() => {
    if (matchesLoading || matchesError) return undefined;
    if (!selectedMatchId) return undefined;
    let disposed = false;
    let socket;
    let reconnectTimer;
    let reconnectAttempt = 0;
    let currentState = emptyBallState(selectedMatchId);
    let syncPromise = null;
    const pendingBalls = new Map();
    let connection = "connecting";
    let knownCycleId = 1;
    let feedError = "";
    const publish = (patch = {}) => {
      if (Object.hasOwn(patch, "error")) feedError = patch.error;
      if (!disposed) setLiveState({ ...currentState, loading: false, connection, error: feedError, ...patch });
    };
    const drain = () => {
      while (pendingBalls.has(currentState.lastSeq + 1)) {
        const ball = pendingBalls.get(currentState.lastSeq + 1);
        pendingBalls.delete(ball.seq);
        currentState = appendBallEvents(currentState, [ball]);
      }
      publish();
    };
    const recoverMissedBalls = () => {
      if (syncPromise) return syncPromise;
      syncPromise = replayMissedBalls(selectedMatchId, currentState)
        .then((result) => { if (!disposed) { currentState = appendBallEvents(currentState, result.balls); drain(); } })
        .catch((error) => {
          if (!disposed) {
            feedError = error.message || "Unable to replay missed deliveries.";
            publish();
          }
        })
        .finally(() => { syncPromise = null; });
      return syncPromise;
    };
    const ingest = (balls) => {
      for (const ball of balls) {
        if (ball?.matchId === selectedMatchId && Number.isSafeInteger(ball.seq) && ball.seq > currentState.lastSeq) pendingBalls.set(ball.seq, ball);
      }
      drain();
      if (pendingBalls.size && Math.min(...pendingBalls.keys()) > currentState.lastSeq + 1) void recoverMissedBalls();
    };
    const connect = () => {
      if (disposed) return;
      const configurationError = getApiConfigurationError();
      if (configurationError) {
        connection = "disconnected";
        feedError = configurationError;
        publish();
        return;
      }
      connection = reconnectAttempt === 0 ? "connecting" : "reconnecting";
      publish();
      socket = new WebSocket(createMatchWebSocketUrl(selectedMatchId, undefined, currentState.lastSeq));
      socket.onmessage = (event) => {
        if (disposed) return;
        let payload;
        try { payload = JSON.parse(event.data); } catch { return; }
        if (payload.type === "ball" && payload.ball?.matchId === selectedMatchId) {
          const previousSeq = currentState.lastSeq;
          ingest([payload.ball]);
          if (currentState.lastSeq > previousSeq && payload.ball.ball === 6 && !["wide", "no-ball"].includes(payload.ball.extraType)) {
            setLeaderboardRefreshVersion((value) => value + 1);
          }
          if (Number.isSafeInteger(payload.ball.cycleId) && payload.ball.cycleId !== knownCycleId) {
            knownCycleId = payload.ball.cycleId;
            void fetchMatches().then((result) => {
              if (!disposed && Array.isArray(result.matches)) {
                setMatches(result.matches);
                setSelectedMatchId((current) => selectMatchId(result.matches, current, PREFERRED_DEMO_MATCH_ID));
              }
            }).catch(() => {});
          }
        }
        if (payload.type === "innings_transition" || payload.type === "match_completed") {
          void fetchMatches().then((result) => {
            if (!disposed && Array.isArray(result.matches)) {
              setMatches(result.matches);
              setSelectedMatchId((current) => selectMatchId(result.matches, current, PREFERRED_DEMO_MATCH_ID));
            }
          }).catch(() => {});
        }
        if (payload.type === "connected" && payload.matchId === selectedMatchId) {
          connection = "connected";
          reconnectAttempt = 0;
          feedError = "";
          if (Number.isSafeInteger(payload.cycleId)) knownCycleId = payload.cycleId;
          publish();
          void fetchMatches().then((result) => {
            if (!disposed && Array.isArray(result.matches)) {
              setMatches(result.matches);
              setSelectedMatchId((current) => selectMatchId(result.matches, current, PREFERRED_DEMO_MATCH_ID));
            }
          }).catch(() => {});
          if (Number.isSafeInteger(payload.lastSeq) && payload.lastSeq > currentState.lastSeq) void recoverMissedBalls();
        }
        if (payload.type === "error") {
          connection = "reconnecting";
          publish({ error: payload.message || "Match feed connection failed." });
        }
      };
      socket.onerror = () => { if (!disposed) { connection = "reconnecting"; publish(); } };
      socket.onclose = () => {
        if (disposed) return;
        connection = "disconnected";
        publish();
        const delay = Math.min(500 * 2 ** Math.min(reconnectAttempt, 4), 8000);
        reconnectAttempt += 1;
        reconnectTimer = window.setTimeout(connect, delay);
      };
    };

    loadLiveMatch(selectedMatchId).then((loaded) => {
      if (disposed) return;
      if (Array.isArray(loaded.matches)) {
        setMatches(loaded.matches);
        setSelectedMatchId((current) => selectMatchId(loaded.matches, current, PREFERRED_DEMO_MATCH_ID));
      }
      if (!loaded.match) {
        feedError = "Match not found.";
        setLiveState({ ...currentState, loading: false, connection: "disconnected", error: "Match not found." });
        return;
      }
      currentState = loaded.ballState;
      feedError = "";
      publish();
      connect();
    }).catch((error) => {
      if (disposed) return;
      connection = "reconnecting";
      feedError = error.message || "Unable to load persisted deliveries.";
      setLiveState({ ...currentState, loading: false, connection, error: feedError });
      connect();
    });
    return () => {
      disposed = true;
      window.clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, [matchesLoading, matchesError, selectedMatchId, retryMatches]);
  useEffect(() => {
    if (dialog.current?.open) closeButton.current?.focus();
  }, [modal]);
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
          <summary aria-label="Profile and demo settings" className="flex min-h-11 min-w-11 cursor-pointer list-none items-center justify-end gap-1 sm:gap-1.5"><span className="grid size-8 place-items-center rounded-full border border-line bg-raised text-xs font-bold">{getUserInitials(chatSession?.user?.name)}</span><Icon name="down" size={14} className="text-muted" /></summary>
          <div className={`${card} absolute right-0 z-20 w-56 max-w-[calc(100vw-2rem)] p-3 shadow-xl`}>
            <strong>{chatSession?.user?.name ?? "Guest"}</strong><p className="mt-1 text-muted">Match centre demo</p>
          <button className="mt-2 min-h-11 w-full border-t border-line text-left hover:text-lime" onClick={(e) => {
    open("chat");
    e.currentTarget.closest("details")?.removeAttribute("open");
  }}>{chatSession?.token ? `Signed in as ${chatSession.user?.name ?? "fan"}` : "Sign in or create account"}</button>
          </div>
        </details>
        <button ref={menuButton} type="button" aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"} aria-expanded={menuOpen} aria-controls="mobile-nav" onClick={(e) => { e.currentTarget.closest("header")?.querySelector("details")?.removeAttribute("open"); setMenuOpen((o) => !o); }} className={`grid size-11 shrink-0 place-items-center border transition-colors hover:text-lime md:hidden ${menuOpen ? "border-lime/60 bg-raised text-lime" : "border-line bg-raised/60 text-ink"}`}>{menuOpen ? <X size={20} strokeWidth={1.75} aria-hidden="true" /> : <Menu size={20} strokeWidth={1.75} aria-hidden="true" />}</button>
        </div>
      </div>
    </header>
    <main>
      <Hero feed={liveConnection} matchView={matchView} loading={matchesLoading || (!matchesError && liveLoading)} error={matchesError || liveState.error} />
      <CurrentOver matchView={matchView} loading={matchesLoading || (!matchesError && liveLoading)} error={matchesError || liveState.error} />
      <div className={`${frame} grid gap-7 py-7 sm:py-10 lg:grid-cols-[minmax(0,1.88fr)_minmax(288px,1fr)] lg:gap-0`}>
        <div className="min-w-0 lg:pr-8 xl:pr-12"><Commentary key={selectedMatchId} matchId={selectedMatchId} /></div>
        <aside className="min-w-0 border-t border-line pt-6 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-8 xl:pl-12"><MatchPulse open={() => open("stats")} matchView={matchView} /></aside>
      </div>
      <Insight matchId={selectedMatchId} />
      <Prediction key={`${selectedMatchId}:${matchView?.cycleId ?? 1}:${matchView?.currentInnings?.inningsNumber ?? 0}:${Math.floor((matchView?.currentInnings?.legalBalls ?? 0) / 6) + ((matchView?.currentInnings?.legalBalls ?? 0) % 6 === 0 ? 0 : 1)}:${chatSession?.user?._id ?? "guest"}`} matchView={matchView} session={chatSession} onLogin={() => open("chat")} />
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
      <div className={`${frame} border-t border-line py-3 text-sm text-muted`}>Scores and delivery records are loaded from the match service.</div>
    </footer>
    <dialog ref={dialog} aria-labelledby="dialog-title" onClose={() => openingButton.current?.focus()} className={`${card} fixed inset-0 m-auto max-h-[85dvh] w-[min(94vw,610px)] overflow-y-auto overscroll-contain p-3 text-ink backdrop:bg-night/80 sm:p-6`}>
      <div className="mb-4 flex items-center justify-between gap-3 border-b border-line pb-3"><h2 id="dialog-title" className="min-w-0 break-words font-display text-3xl leading-none font-bold uppercase sm:text-4xl">{modalTitles[modal]}</h2><button ref={closeButton} aria-label="Close dialog" autoFocus onClick={() => dialog.current?.close()} className="grid size-11 shrink-0 place-items-center border border-line text-muted hover:text-lime"><Icon name="close" /></button></div>
      {modal === "matches" && <section aria-label="Available matches">
        {matchesLoading ? <p role="status" className="py-6 text-muted">Loading matches…</p> : matchesError ? <div className="py-4"><p role="alert" className="text-live">{matchesError}</p><button className="mt-3 min-h-11 font-semibold text-lime" onClick={() => { setMatchesState({ loading: true, error: "" }); setRetryMatches((value) => value + 1); }}>Retry</button></div> : matches.length === 0 ? <p role="status" className="py-6 text-muted">No matches are available.</p> : <ul className="divide-y divide-line">{matches.map((match) => {
          const view = buildMatchView(match, liveState.balls);
          const first = view?.teamScores[0];
          const second = view?.teamScores[1];
          return <li key={match.matchId}><button type="button" aria-current={match.matchId === selectedMatchId ? "true" : undefined} onClick={() => { setSelectedMatchId(match.matchId); dialog.current?.close(); }} className="flex min-h-16 w-full flex-wrap items-center justify-between gap-2 py-3 text-left hover:text-lime">
            <span className="min-w-0"><strong className="block break-words">{match.teamA?.name ?? "Team A"} vs {match.teamB?.name ?? "Team B"}</strong><span className="text-sm text-muted">{match.format ?? "Match"} · {match.status}</span></span>
            <span className="shrink-0 text-right text-sm tabular-nums">{first?.score.runs ?? 0}/{first?.score.wickets ?? 0} · {second?.score.runs ?? 0}/{second?.score.wickets ?? 0}</span>
          </button></li>;
        })}</ul>}
      </section>}
      {modal === "scorecard" && <Scorecard matchView={matchView} loading={matchesLoading || (!matchesError && liveLoading)} error={matchesError || liveState.error} />}
      {modal === "stats" && <Stats matchView={matchView} />}
      {modal === "leaderboard" && <Leaderboard matchId={selectedMatchId} refreshKey={leaderboardRefreshVersion} full />}
      {modal === "chat" && <FanChat matchId={selectedMatchId} lastSeq={Math.max(liveState.lastSeq, selectedMatch?.lastSeq ?? 0)} session={chatSession} onSessionChange={setChatSession} />}
    </dialog>
  </>;
}
var App_default = App;
export {
  App_default as default
};
