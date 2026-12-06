/* eslint-disable @next/next/no-img-element */
'use client';

import React, { useEffect, useRef, useState, FormEvent } from 'react';
import Blobs from './Blobs';
import Globe from './Globe';
import GooeyLoader from './GooeyLoader';
import { useTheme } from './theme';
import Image from 'next/image';
import logo from './assets/logo.svg';
import { Session } from 'next-auth';
import { signIn } from 'next-auth/react';
import { useMemories, useDeleteMemory, useCreateMemory } from './hooks/useMemories';
import { BingResults, Result } from "./types";
import { useChat } from "ai/react";
import Markdown from "react-markdown";
import DOMPurify from "dompurify";
import {
  Credenza,
  CredenzaBody,
  CredenzaClose,
  CredenzaContent,
  CredenzaDescription,
  CredenzaFooter,
  CredenzaHeader,
  CredenzaTitle,
} from "@/components/ui/credenza";
import { useSearchParams, useRouter } from "next/navigation";
import WebReferences from "@/components/web-references";
import WeatherCard from "./WeatherCard";
import type { WeatherResult } from "@/lib/weather";
import CurrencyCard from "./CurrencyCard";
import type { CurrencyResult } from "@/lib/currency";
import AirQualityCard from "./AirQualityCard";
import type { AirQualityResult } from "@/lib/air-quality";
import StoreCard from "./StoreCard";
import type { StoreResult } from "@/lib/store";
import ShoppingCard from "./ShoppingCard";
import type { ShoppingResult } from "@/lib/shopping";
import { isApiResult } from "@/lib/api-source";
// (The "Orion" header wordmark is plain text again — reverted
// 2026-12-01 ~22:30 CST to the original font-black styling from
// production. The Comfortaa / Montserrat Alternates / traced-SVG
// wordmark attempts are all gone. The new three-bar icon stays.)

// Replaces the old "Generating..." line. Each step shows ONCE, for the
// real stage it names — never on a loop (Justin's request 2026-11-30):
// 0 = searching the web, 1 = writing the answer. The "Checking what I
// remember" step was removed 2026-12-02 with the per-search memory
// lookup (Justin's decision). The steps are editable in the admin center
// (/admin); this fetches them once and falls back to the built-in list
// if that fails.
const DEFAULT_THINKING_STEPS = [
  "Searching the web for the best sources",
  "Writing your answer",
];

function ThinkingSteps({ stage = 0 }: { stage?: number }) {
  const [steps, setSteps] = useState<string[]>(DEFAULT_THINKING_STEPS);
  useEffect(() => {
    fetch("/api/admin/public-settings")
      .then((r) =>
        r.ok ? (r.json() as Promise<{ thinkingSteps?: unknown } | null>) : null,
      )
      .then((data) => {
        if (Array.isArray(data?.thinkingSteps) && data.thinkingSteps.length > 0) {
          setSteps(data.thinkingSteps.map(String));
        }
      })
      .catch(() => {});
  }, []);
  const label =
    steps[Math.min(Math.max(stage, 0), steps.length - 1)] ??
    DEFAULT_THINKING_STEPS[0];
  return (
    <div className="flex items-center gap-3 text-lg text-muted-foreground">
      <span className="flex gap-1.5">
        <span className="w-2 h-2 rounded-full bg-[#22D3EE] animate-thinking-dot" />
        <span className="w-2 h-2 rounded-full bg-[#22D3EE] animate-thinking-dot [animation-delay:200ms]" />
        <span className="w-2 h-2 rounded-full bg-[#22D3EE] animate-thinking-dot [animation-delay:400ms]" />
      </span>
      <span>{label}…</span>
    </div>
  );
}

// A citation rendered as a plain number (Justin's 2026-12-05 request —
// "remove favicons"): the [n] marker is just the number, inline in
// the sentence. Tapping it opens the verify card for that source.
// (It used to be the source's favicon — an 18px icon, stacked with a
// small offset for multi-source claims. The favicon is gone; the
// number and the tap-to-verify stay.)
function CitationNumber({
  num,
  source,
  onOpen,
}: {
  num: number;
  source: Result;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      title={source.title}
      aria-label={`Source ${num}: ${source.title}`}
      className="align-middle text-[11px] font-semibold text-cyan-600 dark:text-cyan-400 leading-none mx-px"
    >
      [{num}]
    </button>
  );
}

// One citation group: a number for every source backing a single
// claim. Each number is its own button, opening that source's verify
// card.
function CitationNumbers({
  pairs,
  onOpen,
}: {
  pairs: { n: number; src: Result }[];
  onOpen: (source: Result) => void;
}) {
  return (
    <span className="inline-flex items-center align-middle whitespace-nowrap mx-0.5">
      {pairs.map(({ n, src }) => (
        <CitationNumber
          key={src.url}
          num={n}
          source={src}
          onOpen={() => onOpen(src)}
        />
      ))}
    </span>
  );
}

// How many DIFFERENT sources an answer cites (Justin's 2026-12-02
// rule: when an entire answer shares a single source, show no
// citations at all — only cite when the answer draws on multiple
// sources). Counts distinct valid source numbers in the [n] markers.
// (The markers used to be favicons; they're plain numbers now —
// Justin 2026-12-05 — but the rule itself is unchanged.)
// API sources never count (Justin's 2026-12-04 correction): the model
// may use API data, but an API is never shown as a source, so a
// citation that points only at APIs is invisible to the user and must
// not make the answer look multi-sourced.
function countDistinctCitedSources(content: string, sources: Result[]): number {
  const seen = new Set<number>();
  CITATION_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = CITATION_RE.exec(content)) !== null) {
    for (const s of m[1].split(",")) {
      const n = parseInt(s.trim(), 10);
      if (n >= 1 && n <= sources.length && !isApiResult(sources[n - 1])) {
        seen.add(n);
      }
    }
  }
  return seen.size;
}

// Citation markers in the answer: [1], [1, 2]. A bare number that
// isn't a source (a year like [2024]) is left as plain text.
const CITATION_RE = /\[(\d+(?:\s*,\s*\d+)*)\]/g;

function ChatPage({ user }: { user: Session | null }) {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';
  // The device's IANA timezone (from the browser — it follows the
  // user's location). Sent with every search so the store card reads
  // "today" and "open now" in the user's zone, not a hardcoded one
  // (Justin's 2026-12-04 request).
  const deviceTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [searchResultsData, setSearchResultsData] =
    useState<BingResults | null>(null);
  // Weather result (Justin's 2026-12-03 request, intent router part 1):
  // a weather question comes back as structured data for the weather
  // card, not as search results — a separate state so the two views
  // never mix. Only one of searchResultsData / weatherData is ever set.
  const [weatherData, setWeatherData] = useState<WeatherResult | null>(null);
  // Currency result (Justin's 2026-12-04 request, intent router part
  // 2): a currency question comes back as structured data for the
  // currency card, not as search results — same separate-state
  // pattern as weather. Only one of searchResultsData / weatherData /
  // currencyData is ever set.
  const [currencyData, setCurrencyData] = useState<CurrencyResult | null>(null);
  // Air-quality result (Justin's 2026-12-04 request, intent router
  // part 3): an air-quality question comes back as structured data
  // for the air-quality card, not as search results — same
  // separate-state pattern. Only one of searchResultsData /
  // weatherData / currencyData / airQualityData is ever set.
  const [airQualityData, setAirQualityData] = useState<AirQualityResult | null>(null);
  // Store result (Justin's 2026-12-04 request): a store search comes
  // back as structured data for the store card, not as search results
  // — same separate-state pattern. Only one of searchResultsData /
  // weatherData / currencyData / airQualityData / storeData is ever set.
  const [storeData, setStoreData] = useState<StoreResult | null>(null);
  // Shopping result (Justin's 2026-12-06 request, intent router part
  // 4): a shopping question comes back as structured data for the
  // shopping card, not as search results — same separate-state
  // pattern. Only one of searchResultsData / weatherData /
  // currencyData / airQualityData / storeData / shoppingData is ever set.
  const [shoppingData, setShoppingData] = useState<ShoppingResult | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  // The source whose verify card is open (Justin's 2026-12-02 request):
  // tapping a source chip shows the source plus the exact passage
  // that backs the claim. Null = card closed.
  const [verifySource, setVerifySource] = useState<Result | null>(null);
  // The question the current search is for (one-call pipeline): the
  // route sends the sources back tagged with the query, so a late
  // response from an earlier search can't overwrite a newer one.
  // Cleared on Home / back-button navigation.
  const activeSearchQuery = useRef<string | null>(null);

  // Voice search, recent searches, copy/share (Justin's 2026-11-30
  // requests): the mic uses the Web Speech API (Chrome on Android);
  // recent searches live in localStorage, newest first, capped at 6.
  // They are shown in the History panel from the hamburger menu
  // (Justin's 2026-12-01 request) — NOT as a popup under the search
  // bar, which is gone.
  const [voiceSupported, setVoiceSupported] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    setVoiceSupported(
      typeof window !== "undefined" &&
        !!(
          (window as any).SpeechRecognition ||
          (window as any).webkitSpeechRecognition
        ),
    );
    try {
      const saved = JSON.parse(
        localStorage.getItem("orion-recent-searches") ?? "[]",
      );
      if (Array.isArray(saved)) {
        setRecentSearches(
          saved.filter((q) => typeof q === "string").slice(0, 6),
        );
      }
    } catch {
      // corrupted entry — start fresh
    }
    try {
      const savedSize = localStorage.getItem("orion-text-size");
      // Old values were the words small/medium/large — map them to the
      // matching number so an earlier choice carries over.
      if (savedSize === "small") setTextSize(14);
      else if (savedSize === "medium") setTextSize(16);
      else if (savedSize === "large") setTextSize(18);
      else if (savedSize) {
        const n = parseInt(savedSize, 10);
        if (Number.isFinite(n) && n >= 8 && n <= 28) setTextSize(n);
      }
    } catch {
      // storage unavailable — keep the default size
    }
  }, []);

  const searchParams = useSearchParams();
  const router = useRouter();
  const initialQuery = searchParams.get("q") ?? "";

  const {
    messages,
    input,
    handleInputChange,
    handleSubmit,
    append,
    setInput,
    setMessages,
    stop,
    isLoading: isChatLoading,
    error: chatError,
    // Data-protocol stream (Justin's 2026-12-02 one-call change): the
    // route now runs the search itself and sends the sources back as a
    // data part, so useChat runs on the default data protocol (no
    // streamProtocol "text") and `data` carries the sources. The
    // useEffect below picks them up.
    data: chatData,
  } = useChat();

  // Sources arrive as a data part on the chat stream (one-call
  // pipeline): when the route's fresh search finishes, it sends
  // {type: "sources", query, results}. Pick up the latest one that
  // matches the search still running, show the results view and stop
  // the "Searching the web..." state — the answer message itself
  // arrives through useChat right after. A follow-up reuses the
  // results already on screen, so the route sends no sources then
  // and this does nothing.
  // A weather question arrives the same way, as {type: "weather",
  // query, data} — the weather card renders instead of the sources
  // view (Justin's 2026-12-03 request, intent router part 1).
  // A currency question arrives the same way, as {type: "currency",
  // query, data} — the currency card renders instead of the sources
  // view (Justin's 2026-12-04 request, intent router part 2).
  // An air-quality question arrives the same way, as
  // {type: "airquality", query, data} — the air-quality card renders
  // instead of the sources view (Justin's 2026-12-04 request, intent
  // router part 3).
  // A shopping question arrives the same way, as
  // {type: "shopping", query, data} — the shopping card renders
  // instead of the sources view (Justin's 2026-12-06 request, intent
  // router part 4).
  useEffect(() => {
    if (!Array.isArray(chatData) || chatData.length === 0) return;
    for (let i = chatData.length - 1; i >= 0; i--) {
      const entry = chatData[i] as any;
      if (
        entry &&
        entry.type === "sources" &&
        entry.results &&
        entry.query === activeSearchQuery.current
      ) {
        setSearchResultsData(entry.results);
        setIsSearching(false);
        return;
      }
      if (
        entry &&
        entry.type === "weather" &&
        entry.data &&
        entry.query === activeSearchQuery.current
      ) {
        setWeatherData(entry.data as WeatherResult);
        setIsSearching(false);
        return;
      }
      if (
        entry &&
        entry.type === "currency" &&
        entry.data &&
        entry.query === activeSearchQuery.current
      ) {
        setCurrencyData(entry.data as CurrencyResult);
        setIsSearching(false);
        return;
      }
      if (
        entry &&
        entry.type === "airquality" &&
        entry.data &&
        entry.query === activeSearchQuery.current
      ) {
        setAirQualityData(entry.data as AirQualityResult);
        setIsSearching(false);
        return;
      }
      if (
        entry &&
        entry.type === "store" &&
        entry.data &&
        entry.query === activeSearchQuery.current
      ) {
        setStoreData(entry.data as StoreResult);
        setIsSearching(false);
        return;
      }
      if (
        entry &&
        entry.type === "shopping" &&
        entry.data &&
        entry.query === activeSearchQuery.current
      ) {
        setShoppingData(entry.data as ShoppingResult);
        setIsSearching(false);
        return;
      }
    }
  }, [chatData]);

  // If the chat call itself errors (search failed on the server, or all
  // models are down), don't leave the home page stuck on "Searching
  // the web..." — the error banner shows instead.
  useEffect(() => {
    if (chatError) setIsSearching(false);
  }, [chatError]);

  // Citation numbers in the answer (Justin's 2026-12-02 request, as
  // plain numbers since 2026-12-05 — "remove favicons", so the marker
  // is just [n], not the source's icon): the model cites claims as
  // [1] / [1, 2] and the Markdown renderer turns each marker into a
  // number (one per source for [1, 2]). The walker recurses into
  // nested elements (bold, links) but never touches code — an array
  // index like arr[1] inside a code block stays code. A marker whose
  // number isn't a source is left as plain text. Two variants,
  // memoized so the component identity is stable across renders:
  // "show" renders the numbers, "hide" drops the markers entirely —
  // used when the whole answer shares a single source, where per-line
  // citations are just noise.
  const getMarkdownComponents = React.useMemo(() => {
    const sources = searchResultsData?.web.results ?? [];
    const make = (showCitations: boolean) => {
      const renderText = (text: string, keyBase: string): React.ReactNode[] => {
        const out: React.ReactNode[] = [];
        let last = 0;
        let k = 0;
        CITATION_RE.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = CITATION_RE.exec(text)) !== null) {
          if (m.index > last) out.push(text.slice(last, m.index));
          const nums = m[1].split(",").map((s) => parseInt(s.trim(), 10));
          const pairs = nums
            .map((n) => ({ n, src: sources[n - 1] }))
            .filter((p): p is { n: number; src: Result } => !!p.src);
          // API sources are never shown (Justin's 2026-12-04
          // correction): the model may cite them, but a number for
          // one would reveal which API the data came from. So drop
          // API sources from the marker — if every cited source is
          // an API, the whole marker disappears (the claim stays,
          // the citation doesn't); if some are real pages, only
          // those get numbers.
          const visiblePairs = pairs.filter((p) => !isApiResult(p.src));
          if (pairs.length === nums.length && visiblePairs.length > 0) {
            if (showCitations) {
              out.push(
                <CitationNumbers
                  key={`${keyBase}-cite-${k++}`}
                  pairs={visiblePairs}
                  onOpen={(src) => setVerifySource(src)}
                />,
              );
            }
            // Single-source answer: the marker is dropped, not shown.
          } else if (pairs.length === nums.length && pairs.length > 0) {
            // Every cited source is an API — the marker is dropped
            // entirely, so no API is ever revealed as a source.
          } else {
            out.push(m[0]);
          }
          last = m.index + m[0].length;
        }
        if (last < text.length) out.push(text.slice(last));
        return out;
      };
      const walk = (children: React.ReactNode, keyBase: string): React.ReactNode => {
        return React.Children.map(children, (child, i) => {
          if (typeof child === "string") return renderText(child, `${keyBase}-${i}`);
          if (React.isValidElement(child)) {
            const el = child as React.ReactElement<any>;
            if (el.type === "code" || el.type === "pre") return child;
            if (el.props?.children) {
              return React.cloneElement(el, {
                ...el.props,
                children: walk(el.props.children, `${keyBase}-${i}`),
              } as any);
            }
          }
          return child;
        });
      };
      const P = ({ children, ...props }: any) => (
        <p {...props}>{walk(children, "p")}</p>
      );
      const LI = ({ children, ...props }: any) => (
        <li {...props}>{walk(children, "li")}</li>
      );
      return { p: P, li: LI };
    };
    const show = make(true);
    const hide = make(false);
    return (showCitations: boolean) => (showCitations ? show : hide);
  }, [searchResultsData]);

  // Scroll-to-uncollapse for the sources (Justin's 2026-12-02 request,
  // re-collapse on scroll-up 2026-12-06): the sources start collapsed
  // at the bottom, and when the user scrolls to the bottom of the
  // answer they expand with a smooth height animation. Scrolling back
  // up collapses them again — but only when the scroll opened them.
  // A manual tap to open or close takes over: the sources stay as the
  // user left them and the scroll no longer opens or closes them for
  // this search. On mobile the answer scrolls inside its own
  // container; on desktop the page itself scrolls.
  const maybeAutoExpandSources = () => {
    if (sourcesManualRef.current) return;
    if (sourcesAutoOpenedRef.current) return;
    sourcesAutoOpenedRef.current = true;
    setSourcesOpen(true);
  };
  const maybeAutoCollapseSources = () => {
    if (!sourcesAutoOpenedRef.current) return;
    sourcesAutoOpenedRef.current = false;
    setSourcesOpen(false);
  };
  const handleAnswerScroll = () => {
    const el = answerScrollRef.current;
    if (!el || sourcesManualRef.current) return;
    // Only when the answer actually scrolls (a short answer that fits
    // has nothing to scroll to); near the bottom, within 48px.
    if (el.scrollHeight <= el.clientHeight) return;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 48) {
      maybeAutoExpandSources();
    } else {
      maybeAutoCollapseSources();
    }
  };
  useEffect(() => {
    const onWindowScroll = () => {
      if (sourcesManualRef.current) return;
      // Mobile uses the answer container's own scroll (above); the
      // page itself doesn't scroll there.
      if (window.innerWidth < 768) return;
      const el = sourcesRef.current;
      if (!el) return;
      if (el.getBoundingClientRect().top <= window.innerHeight - 100) {
        maybeAutoExpandSources();
      } else {
        maybeAutoCollapseSources();
      }
    };
    window.addEventListener("scroll", onWindowScroll, { passive: true });
    return () => window.removeEventListener("scroll", onWindowScroll);
  }, []);

  const [customUserMemory, setCustomUserMemory] = useState<string | null>(null);
  const [isMemoriesModalOpen, setIsMemoriesModalOpen] = useState(false);
  // Search history (Justin's 2026-12-01 request): recent searches live
  // in a History panel opened from the hamburger menu — NOT as a popup
  // under the search bar. Same localStorage list (newest first, cap 6).
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [showMemoryDisclaimer, setShowMemoryDisclaimer] = useState(false);
  const [showDeletionDisclaimer, setShowDeletionDisclaimer] = useState(false);

  // Header menu + location. The menu replaces the old "Saved memories" and
  // theme buttons in the header; the memories modal is opened from it.
  const [menuOpen, setMenuOpen] = useState(false);
  // Sources area is collapsible (Justin's 2026-11-30 request). Open by
  // default so nothing changes until he taps the "Sources" header.
  // Sources start collapsed (Justin's 2026-12-02 request): the results
  // page shows just the "Sources (N)" bar at the bottom, and it
  // uncollapses when the user scrolls to the bottom of the answer.
  const [sourcesOpen, setSourcesOpen] = useState(false);
  // True once the user toggled the sources by hand this search — the
  // scroll handler must not open or close them after that. True only
  // while the sources are open because the scroll auto-expanded them,
  // so a scroll back up can close them again.
  const sourcesManualRef = useRef(false);
  const sourcesAutoOpenedRef = useRef(false);
  // The scrollable answer container (mobile app shell) and the sources
  // section, for the scroll-to-uncollapse detection.
  const answerScrollRef = useRef<HTMLDivElement | null>(null);
  const sourcesRef = useRef<HTMLDivElement | null>(null);
  // Text size for the answer (Justin's 2026-12-01 request): a number from
  // 8 to 28 (px), picked in a dropdown in the menu and saved on the
  // device. 16 is the default (the old "medium").
  const [textSize, setTextSize] = useState<number>(16);
  const setAndSaveTextSize = (size: number) => {
    const clamped = Math.min(28, Math.max(8, Math.round(size) || 16));
    setTextSize(clamped);
    try {
      localStorage.setItem("orion-text-size", String(clamped));
    } catch {
      // storage unavailable — the choice just doesn't persist
    }
  };
  const [locationOverride, setLocationOverride] = useState<string | null>(null);
  const [locationInput, setLocationInput] = useState("");
  // Device GPS coordinates for the current location (Justin's
  // 2026-12-03 request, intent router part 1): stored alongside the
  // label when the location is GPS-derived, so the weather router can
  // fetch for the exact spot without geocoding the label. Null for a
  // manually typed location (the server geocodes the label instead).
  const [locationCoords, setLocationCoords] = useState<{
    lat: number;
    lon: number;
  } | null>(null);
  // Ref mirror of locationCoords for the geolocation watcher (the
  // watcher callback is registered once and must see the latest spot).
  const locationCoordsRef = useRef<{ lat: number; lon: number } | null>(null);
  // Ref mirror of locationPrecise for the same reason: a pending
  // reverse-geocode must not apply after the user typed a manual
  // location (the manual choice always wins).
  const locationPreciseRef = useRef(false);
  // Last reverse-geocode / position-check timestamps (refs so the
  // watcher and the focus re-check share them without re-rendering).
  const lastReverseAtRef = useRef(0);
  const lastLocationCheckAtRef = useRef(0);
  // Precise location: set only from the device geolocation prompt (Auto in
  // the triangle menu). While false, the location is approximate (a typed
  // place) and the triangle button shows beside "Near …".
  const [locationPrecise, setLocationPrecise] = useState(false);
  const [showLocationMenu, setShowLocationMenu] = useState(false);
  const [locationMenuMode, setLocationMenuMode] = useState<"manual" | null>(null);
  const [preciseManualInput, setPreciseManualInput] = useState("");
  const [locationStatus, setLocationStatus] = useState<string | null>(null);
  // PWA install (Justin's 2026-11-30 request): one button per page — the
  // header button shows only on the results page, the home-page button
  // only on the home page. Each shows only while the browser offers an
  // install prompt and the app is not installed yet; once installed it
  // goes away (the prompt never fires for an installed app, and the
  // appinstalled event plus the standalone check hide it too).
  const [installPrompt, setInstallPrompt] = useState<any | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  useEffect(() => {
    if (
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as any).standalone === true
    ) {
      setIsInstalled(true);
      return;
    }
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    const onInstalled = () => {
      setIsInstalled(true);
      setInstallPrompt(null);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);
  const promptInstall = async () => {
    if (!installPrompt) return;
    const choice = await installPrompt.prompt();
    if (choice?.outcome === "accepted") setIsInstalled(true);
    setInstallPrompt(null);
  };
  // Follow-up questions about the current topic (Justin's 2026-11-30
  // request): a button at the bottom-right of the answer area opens a
  // composer; sending appends to the same chat, with the same sources.
  const [followUpInput, setFollowUpInput] = useState("");
  const [showFollowUp, setShowFollowUp] = useState(false);
  // The location is only ever the user's own choice: a device-detected
  // spot (Auto) or a typed place (Manual). There is no provider/IP
  // location anywhere in the app (Justin's 2026-12-01 request).
  const effectiveLocation = locationOverride;
  const searchInputRef = useRef<HTMLTextAreaElement | null>(null);

  // Detected location + the user's manual override. Detection is
  // DEVICE-ONLY (Justin's 2026-12-01 request): the location comes from
  // the device geolocation prompt (Auto) or a typed place — never from
  // the provider's IP geolocation. So there is no automatic IP-based
  // "detected" location.
  useEffect(() => {
    try {
      const saved = localStorage.getItem("opensearch-location");
      if (saved) {
        setLocationOverride(saved);
        setLocationInput(saved);
      }
      if (localStorage.getItem("opensearch-location-precise") === "1") {
        setLocationPrecise(true);
        locationPreciseRef.current = true;
      }
      // Stored GPS coordinates (only ever written for a GPS-derived
      // location — a manual location removes the key).
      const savedCoords = localStorage.getItem("opensearch-location-coords");
      if (savedCoords) {
        try {
          const parsed = JSON.parse(savedCoords) as { lat?: unknown; lon?: unknown };
          if (
            typeof parsed.lat === "number" &&
            typeof parsed.lon === "number" &&
            Number.isFinite(parsed.lat) &&
            Number.isFinite(parsed.lon)
          ) {
            setLocationCoords({ lat: parsed.lat, lon: parsed.lon });
            locationCoordsRef.current = { lat: parsed.lat, lon: parsed.lon };
          }
        } catch {
          // Corrupted entry — the weather router geocodes the label.
        }
      }
      const checkedAt = Number(localStorage.getItem("opensearch-location-checked-at") ?? "0");
      if (Number.isFinite(checkedAt)) lastLocationCheckAtRef.current = checkedAt;
    } catch {
      // Ignore storage failures.
    }
  }, []);

  // Auto-grow the search box: one line tall until the text wraps.
  useEffect(() => {
    const el = searchInputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 160) + "px";
  }, [input]);

  const saveLocation = () => {
    const value = locationInput.trim();
    if (value) {
      try {
        // A typed place is approximate, never precise — and it has no
        // GPS coordinates, so the stored ones go too (the server
        // geocodes the label when it needs coordinates).
        localStorage.setItem("opensearch-location", value);
        localStorage.removeItem("opensearch-location-precise");
        localStorage.removeItem("opensearch-location-coords");
      } catch {
        // Ignore storage failures.
      }
      setLocationOverride(value);
      setLocationPrecise(false);
      locationPreciseRef.current = false;
      setLocationCoords(null);
      locationCoordsRef.current = null;
    }
    setMenuOpen(false);
  };

  // Precise location, Auto: asks the browser for the device position
  // (optional permission — denying it just keeps the approximate location)
  // and reverse-geocodes it to a "City, State, Country" label.
  const handleAutoLocation = () => {
    setLocationStatus(null);
    if (!("geolocation" in navigator)) {
      setLocationStatus("This browser does not support precise location.");
      return;
    }
    setLocationStatus("Getting your precise location…");
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const r = await fetch(
            `/api/location/reverse?lat=${pos.coords.latitude}&lon=${pos.coords.longitude}`,
          );
          if (!r.ok) throw new Error("lookup failed");
          const data = (await r.json()) as { location?: string };
          if (!data.location) throw new Error("no label");
          try {
            localStorage.setItem("opensearch-location", data.location);
            localStorage.setItem("opensearch-location-precise", "1");
            // Coordinates go with the label (Justin's 2026-12-03
            // request, intent router part 1): the weather router
            // fetches for this exact spot.
            localStorage.setItem(
              "opensearch-location-coords",
              JSON.stringify({ lat: pos.coords.latitude, lon: pos.coords.longitude }),
            );
            localStorage.setItem(
              "opensearch-location-checked-at",
              String(Date.now()),
            );
          } catch {
            // Ignore storage failures.
          }
          lastLocationCheckAtRef.current = Date.now();
          setLocationOverride(data.location);
          setLocationPrecise(true);
          locationPreciseRef.current = true;
          setLocationCoords({ lat: pos.coords.latitude, lon: pos.coords.longitude });
          locationCoordsRef.current = { lat: pos.coords.latitude, lon: pos.coords.longitude };
          setShowLocationMenu(false);
          setLocationMenuMode(null);
          setLocationStatus(null);
        } catch {
          setLocationStatus(
            "Could not look up that spot — the approximate location is still being used.",
          );
        }
      },
      (err) => {
        setLocationStatus(
          err.code === 1
            ? "Location access denied — the approximate location is still being used."
            : "Could not get your precise location — try again.",
        );
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  };

  // Precise location, Manual: type a place. A typed place is approximate,
  // so the triangle stays so Auto is still one tap away.
  const savePreciseManual = () => {
    const value = preciseManualInput.trim();
    if (!value) return;
    try {
      localStorage.setItem("opensearch-location", value);
      localStorage.removeItem("opensearch-location-precise");
      localStorage.removeItem("opensearch-location-coords");
    } catch {
      // Ignore storage failures.
    }
    setLocationOverride(value);
    setLocationPrecise(false);
    locationPreciseRef.current = false;
    setLocationCoords(null);
    locationCoordsRef.current = null;
    setPreciseManualInput("");
    setLocationMenuMode(null);
    setShowLocationMenu(false);
    setLocationStatus(null);
  };

  // Location auto-update (Justin's 2026-12-03 request, part 2): the GPS
  // location was detected once and never refreshed, so the app kept
  // showing the old spot until the user tapped Auto again. Now a
  // GPS-derived location follows the device: the position is watched,
  // and only a real move re-resolves the label — so it stays current
  // without spamming the (rate-limited) reverse-geocode lookup.
  // A manually typed location is NEVER auto-updated: the user's own
  // choice always wins, and the watcher only runs while the location
  // is GPS-derived.
  const LOCATION_MOVE_THRESHOLD_M = 500;
  const LOCATION_MIN_REVERSE_GAP_MS = 60_000;
  const LOCATION_STALE_CHECK_MS = 15 * 60_000;

  const haversineM = (
    a: { lat: number; lon: number },
    b: { lat: number; lon: number },
  ): number => {
    const rad = (d: number) => (d * Math.PI) / 180;
    const dLat = rad(b.lat - a.lat);
    const dLon = rad(b.lon - a.lon);
    const h =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
    return 2 * 6371000 * Math.asin(Math.sqrt(h));
  };

  // Reverse-geocode one position and store it as the GPS location.
  // Guarded twice: at most one lookup per minute, and never applied
  // after the user switched to a manual location.
  const applyGpsLocation = async (lat: number, lon: number) => {
    const now = Date.now();
    if (now - lastReverseAtRef.current < LOCATION_MIN_REVERSE_GAP_MS) return;
    lastReverseAtRef.current = now;
    try {
      const r = await fetch(`/api/location/reverse?lat=${lat}&lon=${lon}`);
      if (!r.ok) return;
      const data = (await r.json()) as { location?: string };
      if (!data.location) return;
      // The user may have typed a manual location while this lookup
      // was in flight — the manual choice wins, so drop the result.
      if (!locationPreciseRef.current) return;
      // Same label as before (a move inside the same city): still
      // update the coordinates, but don't churn the label.
      try {
        localStorage.setItem("opensearch-location", data.location);
        localStorage.setItem("opensearch-location-precise", "1");
        localStorage.setItem(
          "opensearch-location-coords",
          JSON.stringify({ lat, lon }),
        );
        localStorage.setItem(
          "opensearch-location-checked-at",
          String(Date.now()),
        );
      } catch {
        // Ignore storage failures.
      }
      setLocationOverride(data.location);
      setLocationCoords({ lat, lon });
      locationCoordsRef.current = { lat, lon };
    } catch {
      // Lookup failed — keep the old location; the next move retries.
    }
  };

  // Watch the device position while the location is GPS-derived.
  // Low accuracy is enough for a "City, State" label and is kinder
  // to the battery than the high-accuracy one-shot Auto above.
  useEffect(() => {
    if (!locationPrecise) return;
    if (!("geolocation" in navigator)) return;
    const onPosition = (pos: GeolocationPosition) => {
      lastLocationCheckAtRef.current = Date.now();
      try {
        localStorage.setItem(
          "opensearch-location-checked-at",
          String(Date.now()),
        );
      } catch {
        // Ignore storage failures.
      }
      const next = { lat: pos.coords.latitude, lon: pos.coords.longitude };
      const prev = locationCoordsRef.current;
      // Small movements (GPS jitter, walking around the house) don't
      // re-resolve — only a real move does.
      if (prev && haversineM(prev, next) < LOCATION_MOVE_THRESHOLD_M) return;
      void applyGpsLocation(next.lat, next.lon);
    };
    const watchId = navigator.geolocation.watchPosition(onPosition, () => {}, {
      enableHighAccuracy: false,
      timeout: 10000,
      maximumAge: 60000,
    });
    return () => navigator.geolocation.clearWatch(watchId);
    // The watcher only runs while the location is GPS-derived; the
    // helpers it calls read refs, not state, so they stay current.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locationPrecise]);

  // Re-check on open / focus: the watcher pauses while the app is
  // backgrounded, so a return after a while (or a fresh session with a
  // stale stored spot) takes one fresh position and re-resolves only
  // if the device actually moved. Skipped when the last check was
  // recent — the watcher already covers the app while it's open.
  useEffect(() => {
    if (!locationPrecise) return;
    const recheck = () => {
      if (!locationPreciseRef.current) return;
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastLocationCheckAtRef.current < LOCATION_STALE_CHECK_MS) return;
      if (!("geolocation" in navigator)) return;
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          lastLocationCheckAtRef.current = Date.now();
          try {
            localStorage.setItem(
              "opensearch-location-checked-at",
              String(Date.now()),
            );
          } catch {
            // Ignore storage failures.
          }
          const next = { lat: pos.coords.latitude, lon: pos.coords.longitude };
          const prev = locationCoordsRef.current;
          if (prev && haversineM(prev, next) < LOCATION_MOVE_THRESHOLD_M) return;
          void applyGpsLocation(next.lat, next.lon);
        },
        () => {},
        { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
      );
    };
    window.addEventListener("focus", recheck);
    document.addEventListener("visibilitychange", recheck);
    // One check when the effect starts (a fresh session with a stale
    // stored spot), unless the watcher already checked recently.
    recheck();
    return () => {
      window.removeEventListener("focus", recheck);
      document.removeEventListener("visibilitychange", recheck);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locationPrecise]);

  // Follow-up: append the question to the same chat, with the same search
  // results as context, so the model answers about the current topic.
  const submitFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = followUpInput.trim();
    if (!q || !searchResultsData || isChatLoading) return;
    setFollowUpInput("");
    await append(
      { role: "user", content: q },
      {
        body: {
          data: searchResultsData,
          input: q,
          location:
            searchResultsData.location ?? effectiveLocation ?? undefined,
          coords: locationCoords ?? undefined,
          timezone: deviceTimezone,
        },
      },
    );
  };

  // React Query hooks
  const { data: userMemories = [], refetch: refetchMemories, isLoading: isLoadingMemories } = useMemories(user);
  const deleteMemoryMutation = useDeleteMemory(user);
  const createMemoryMutation = useCreateMemory(user);

  // Handling Memory Submit
  const handleMemorySubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!customUserMemory) return;

    createMemoryMutation.mutate(customUserMemory, {
      onSuccess: () => {
        setCustomUserMemory(null);
        setShowDeletionDisclaimer(false); // Hide deletion disclaimer if showing
        setShowMemoryDisclaimer(true);
        // Hide disclaimer after 10 seconds
        setTimeout(() => {
          setShowMemoryDisclaimer(false);
        }, 10000);
      },
      onError: (error) => {
        console.error('Error creating memory:', error);
      }
    });
  };

  const handleDeleteMemory = (memoryId: string) => {
    deleteMemoryMutation.mutate(memoryId, {
      onSuccess: () => {
        setShowMemoryDisclaimer(false); // Hide add disclaimer if showing
        setShowDeletionDisclaimer(true);
        // Hide disclaimer after 10 seconds
        setTimeout(() => {
          setShowDeletionDisclaimer(false);
        }, 10000);
      }
    });
  };

  const fetchSearch = async (
    query: string,
    e?: React.FormEvent<HTMLElement> | React.KeyboardEvent<HTMLTextAreaElement>
  ) => {
    e?.preventDefault();
    e?.type === "keydown" && e.stopPropagation();

    setIsSearching(true);
    activeSearchQuery.current = query;
    // A new search starts with the sources collapsed and the
    // auto-expand armed again.
    sourcesManualRef.current = false;
    sourcesAutoOpenedRef.current = false;
    setSourcesOpen(false);
    // A new search is a new topic: clear the previous conversation so
    // the answer on screen always belongs to the sources on screen.
    // (Otherwise a chip in an old answer would resolve against the new
    // search's sources.) Home / back already cleared it; this covers a
    // new search started from the results page via History.
    setMessages([]);
    // Clear the old results too, so the stale answer is gone before
    // the new search runs. The results screen shows immediately
    // (Justin's 2026-12-04 request — switch screens the moment the
    // user presses search, and show the blue gooey loader on the 2nd
    // screen while it runs), and the new result replaces the loader
    // when it lands via the chatData effect. Follow-ups do not go
    // through here (submitFollowUp appends directly), so they keep
    // their results. A weather card is cleared the same way — the new
    // result (weather or normal) replaces it. A currency card is
    // cleared the same way too. An air-quality card is cleared the
    // same way too. A store card is cleared the same way too. A
    // shopping card is cleared the same way too.
    setSearchResultsData(null);
    setWeatherData(null);
    setCurrencyData(null);
    setAirQualityData(null);
    setStoreData(null);
    setShoppingData(null);

    try {
      // One-call pipeline (Justin's 2026-12-02 request): the search now
      // runs inside /api/chat — the client just sends the question and
      // the route returns the sources (as a data part) plus the answer.
      // No separate search call anymore. The sources land via the
      // chatData effect above, which flips the results view on and
      // clears isSearching. Without that, isSearching would stay true
      // forever and going back to the homepage would show a stuck
      // "Searching the web..." (Justin's 2026-11-30 report).
      // Remember this search for the History panel (newest first,
      // deduped, capped at 6).
      setRecentSearches((prev) => {
        const next = [
          query,
          ...prev.filter((q) => q.toLowerCase() !== query.toLowerCase()),
        ].slice(0, 6);
        try {
          localStorage.setItem("orion-recent-searches", JSON.stringify(next));
        } catch {
          // storage full or blocked — the chips just don't persist
        }
        return next;
      });

      // Put the query in the URL so the phone's back button has somewhere
      // to go back to: back pops this entry and the popstate handler below
      // clears the results, landing on the homepage. Skip it when the URL
      // already carries this query (a fresh load or a reload).
      if (searchParams.get("q") !== query) {
        router.push(`?q=${encodeURIComponent(query)}`, { scroll: false });
      }

      if (!e) {
        append({
          role: "user",
          content: query,
        }, {
          body: {
            input: query,
            location: effectiveLocation ?? undefined,
            coords: locationCoords ?? undefined,
            timezone: deviceTimezone,
          }
        })
      }

      handleSubmit(e, { body: { input: query, location: effectiveLocation ?? undefined, coords: locationCoords ?? undefined, timezone: deviceTimezone } });
    } catch (error) {
      console.error('Search error:', error);
      setIsSearching(false);
    }

    return searchResultsData;
  };

  const initialRender = useRef(true);
  const searchSeq = useRef(0);

  // Phone back button (Justin's 2026-11-30 request): going back pops the
  // ?q= entry the search pushed, so the URL loses its query — clear the
  // results and the chat and show the homepage. pushState (router.push)
  // does not fire popstate, so a search never clears itself this way.
  // Also cancel anything still running (the web search / the chat stream)
  // and reset the searching flag, or the homepage comes back showing a
  // stuck "Searching the web..." for a search that is no longer there.
  useEffect(() => {
    const onPopState = () => {
      const params = new URLSearchParams(window.location.search);
      if (!params.get("q")) {
        searchSeq.current++;
        activeSearchQuery.current = null;
        setIsSearching(false);
        stop();
        setSearchResultsData(null);
        setWeatherData(null);
        setMessages([]);
        setInput("");
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const goHome = () => {
    searchSeq.current++;
    activeSearchQuery.current = null;
    setIsSearching(false);
    stop();
    setSearchResultsData(null);
    setWeatherData(null);
    setMessages([]);
    setInput("");
    router.push("/", { scroll: false });
  };

  // Voice search (Justin's 2026-11-30 request): speak a question and it
  // is transcribed into the search box and run. Web Speech API, which
  // Chrome on Android supports; the mic button only renders when the
  // browser has it.
  const startVoiceSearch = () => {
    const SR =
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition;
    if (!SR) return;
    const rec = new SR();
    rec.lang = "en-US";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    setIsListening(true);
    rec.onresult = (e: any) => {
      const text: string = e.results?.[0]?.[0]?.transcript ?? "";
      setIsListening(false);
      if (text.trim()) {
        setInput(text.trim());
        fetchSearch(text.trim());
      }
    };
    rec.onerror = () => setIsListening(false);
    rec.onend = () => setIsListening(false);
    try {
      rec.start();
    } catch {
      setIsListening(false);
    }
  };

  // The latest assistant message, for the copy/share buttons.
  const latestAnswer =
    [...messages].reverse().find((m) => m.role === "assistant")?.content ??
    "";

  const copyAnswer = async () => {
    if (!latestAnswer) return;
    try {
      await navigator.clipboard.writeText(latestAnswer);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard blocked — nothing to show
    }
  };

  const shareAnswer = async () => {
    if (!latestAnswer) return;
    if ((navigator as any).share) {
      try {
        await (navigator as any).share({ title: "Orion", text: latestAnswer });
      } catch {
        // user dismissed the share sheet
      }
    } else {
      copyAnswer();
    }
  };

  useEffect(() => {
    if (initialRender.current) {
      initialRender.current = false;
      if (initialQuery) {
        setInput(initialQuery);
        fetchSearch(initialQuery);
      }
    }
  }, [initialQuery]);

  // Loading spinner component
  const LoadingSpinner = () => (
    <svg
      className="animate-spin h-5 w-5"
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
    >
      <circle
        className="opacity-25"
        cx="12"
        cy="12"
        r="10"
        stroke="currentColor"
        strokeWidth="4"
      />
      <path
        className="opacity-75"
        fill="currentColor"
        d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
      />
    </svg>
  );

  return (
    <div className="relative h-[100dvh] overflow-x-clip no-scrollbar">
      <div className="absolute flex max-h-screen h-full overflow-hidden items-center justify-center w-full -z-10 blur-xl">
        {/* Once the answer loads, the blobs glide to the screen edges and
            stay there as a glow, leaving a clear middle to read against. */}
        <Blobs dark={isDark} settled={!!(searchResultsData || weatherData || currencyData || airQualityData || storeData || shoppingData || isSearching)} />
      </div>
      <main className="min-h-screen flex flex-col items-center p-8 md:pt-16 md:px-16 max-md:min-h-0 max-md:h-full max-md:overflow-hidden max-md:px-4 max-md:pt-1 max-md:pb-0">
        <div className="sticky top-0 z-20 max-w-5xl w-full items-center justify-between text-sm lg:flex py-2">
          <div className="flex gap-4 w-full flex-row items-center justify-between">
            {
              searchResultsData ? (
                <button
                  onClick={goHome}
                  aria-label="Home"
                  title="Home"
                  className="p-2 text-foreground"
                >
                  <svg
                    width="32"
                    height="32"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    aria-hidden="true"
                  >
                    <path d="M12 3l9 8h-3v9h-4v-6h-4v6H6v-9H3l9-8z" />
                  </svg>
                </button>
              ) : (
                <div className="flex flex-col gap-4 justify-center">
                  <a
                    className="pointer-events-none flex items-center gap-2 lg:pointer-events-auto text-lg"
                    href="/"
                  >
                    <div className='-mt-1 pr-1'>
                      <Image
                        src={logo}
                        alt="Orion Logo"
                        width={43}
                        height={60}
                        priority
                      />
                    </div>
                    <div className='space-y-0.5 '>
                      <h1 className='text-4xl font-black leading-none whitespace-nowrap'>Orion</h1>
                      <h1 className='text-base ml-0.5 tracking-widest font-light font-sans leading-none text-muted-foreground'>by Daybreak Digital</h1>
                    </div>
                  </a>

                </div>
              )
            }


            <div className='flex gap-4 items-center'>
              {user?.user && (
                <Credenza open={isMemoriesModalOpen} onOpenChange={(open) => {
                  setIsMemoriesModalOpen(open);
                  if (!open) {
                    setShowMemoryDisclaimer(false);
                    setShowDeletionDisclaimer(false);
                  }
                }}>
                  <CredenzaContent>
                    <CredenzaHeader>
                      <CredenzaTitle className="text-lg font-bold">
                        Your Memories
                      </CredenzaTitle>
                      <CredenzaDescription>
                        Memories collected from your searches and custom notes
                      </CredenzaDescription>
                    </CredenzaHeader>
                    <CredenzaBody>
                      <ul className="list-disc max-h-96 overflow-y-auto flex flex-col gap-2">
                        {showMemoryDisclaimer && (
                          <div className="bg-blue-50 border border-blue-200 rounded-md p-3 mb-2 text-sm text-blue-700">
                            <p className="flex items-center gap-2">
                              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-5 h-5">
                                <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a.75.75 0 000 1.5h.253a.25.25 0 01.244.304l-.459 2.066A1.75 1.75 0 0010.747 15H11a.75.75 0 000-1.5h-.253a.25.25 0 01-.244-.304l.459-2.066A1.75 1.75 0 009.253 9H9z" clipRule="evenodd" />
                              </svg>
                              Memories may take up to a minute to be fully processed.
                            </p>
                          </div>
                        )}
                        {showDeletionDisclaimer && (
                          <div className="bg-yellow-50 border border-yellow-200 rounded-md p-3 mb-2 text-sm text-yellow-700">
                            <p className="flex items-center gap-2">
                              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-5 h-5">
                                <path fillRule="evenodd" d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495zM10 5a.75.75 0 01.75.75v3.5a.75.75 0 01-1.5 0v-3.5A.75.75 0 0110 5zm0 9a1 1 0 100-2 1 1 0 000 2z" clipRule="evenodd" />
                              </svg>
                              Deletions may take up to 30 seconds to process.
                            </p>
                          </div>
                        )}
                        {isLoadingMemories ? (
                          <div className="flex items-center justify-center py-8">
                            <LoadingSpinner />
                            <span className="ml-2">Loading memories...</span>
                          </div>
                        ) : userMemories?.length === 0 ? (
                          <li className="text-center py-4">
                            Nothing here... Yet! Just start browsing and asking
                            questions. I&apos;ll remember it.
                          </li>
                        ) : (
                          userMemories?.map((memory) => (
                            <li
                              key={memory.id}
                              className="text-sm border rounded-md p-2 flex gap-2 justify-between"
                            >
                              <span>{memory.memory}</span>
                              <button
                                onClick={() => handleDeleteMemory(memory.id)}
                                disabled={deleteMemoryMutation.isPending}
                                className={deleteMemoryMutation.isPending ? 'opacity-50' : ''}
                              >
                                <svg
                                  xmlns="http://www.w3.org/2000/svg"
                                  viewBox="0 0 20 20"
                                  fill="currentColor"
                                  className="size-5"
                                >
                                  <path
                                    fillRule="evenodd"
                                    d="M8.75 1A2.75 2.75 0 0 0 6 3.75v.443c-.795.077-1.584.176-2.365.298a.75.75 0 1 0 .23 1.482l.149-.022.841 10.518A2.75 2.75 0 0 0 7.596 19h4.807a2.75 2.75 0 0 0 2.742-2.53l.841-10.52.149.023a.75.75 0 0 0 .23-1.482A41.03 41.03 0 0 0 14 4.193V3.75A2.75 2.75 0 0 0 11.25 1h-2.5ZM10 4c.84 0 1.673.025 2.5.075V3.75c0-.69-.56-1.25-1.25-1.25h-2.5c-.69 0-1.25.56-1.25 1.25v.325C8.327 4.025 9.16 4 10 4ZM8.58 7.72a.75.75 0 0 0-1.5.06l.3 7.5a.75.75 0 1 0 1.5-.06l-.3-7.5Zm4.34.06a.75.75 0 1 0-1.5-.06l-.3 7.5a.75.75 0 1 0 1.5.06l.3-7.5Z"
                                    clipRule="evenodd"
                                  />
                                </svg>
                              </button>
                            </li>
                          ))
                        )}
                        <form
                          onSubmit={handleMemorySubmit}
                          className="flex justify-between items-center gap-2"
                        >
                          <input
                            value={customUserMemory ?? ''}
                            onChange={(e) => setCustomUserMemory(e.target.value)}
                            className="rounded-md border p-2 w-full"
                            placeholder="Type something here to add it to memory"
                            disabled={createMemoryMutation.isPending}
                          />
                          <button
                            className="p-2 rounded-md bg-black text-white dark:bg-white dark:text-black disabled:opacity-50"
                            type="submit"
                            disabled={createMemoryMutation.isPending}
                          >
                            {createMemoryMutation.isPending ? 'Adding...' : 'Add'}
                          </button>
                        </form>
                      </ul>
                    </CredenzaBody>
                  </CredenzaContent>
                </Credenza>
              )}
              {/* History panel (Justin's 2026-12-01 request): recent
                  searches, opened from the hamburger menu. Tap a row to
                  run that search again. */}
              <Credenza open={isHistoryOpen} onOpenChange={setIsHistoryOpen}>
                <CredenzaContent>
                  <CredenzaHeader>
                    <CredenzaTitle className="text-lg font-bold">
                      History
                    </CredenzaTitle>
                    <CredenzaDescription>
                      Your recent searches — tap one to run it again
                    </CredenzaDescription>
                  </CredenzaHeader>
                  <CredenzaBody>
                    {recentSearches.length === 0 ? (
                      <p className="text-center py-4 text-sm text-muted-foreground">
                        No recent searches yet.
                      </p>
                    ) : (
                      <ul className="max-h-96 overflow-y-auto flex flex-col">
                        {recentSearches.map((q) => (
                          <li key={q}>
                            <button
                              type="button"
                              onClick={() => {
                                setIsHistoryOpen(false);
                                setInput(q);
                                fetchSearch(q);
                              }}
                              className="w-full text-left px-2 py-2.5 text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-md truncate"
                            >
                              {q}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </CredenzaBody>
                </CredenzaContent>
              </Credenza>
              {/* Verify card (Justin's 2026-12-02 request): tapping a
                  source chip in the answer opens the source plus the
                  exact passage that backs the claim — the tap-to-verify
                  behavior, on a chip. */}
              <Credenza
                open={!!verifySource}
                onOpenChange={(open) => {
                  if (!open) setVerifySource(null);
                }}
              >
                <CredenzaContent>
                  <CredenzaHeader>
                    <CredenzaTitle className="text-lg font-bold">
                      Source
                    </CredenzaTitle>
                    <CredenzaDescription>
                      The passage below is what this source says — tap the
                      link to open the full page
                    </CredenzaDescription>
                  </CredenzaHeader>
                  <CredenzaBody>
                    {verifySource && (
                      <div className="flex flex-col gap-3">
                        <div className="flex gap-2 items-start">
                          <div className="flex flex-col gap-0.5 min-w-0">
                            <a
                              href={verifySource.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-semibold text-base leading-snug hover:underline break-words"
                            >
                              {verifySource.title}
                            </a>
                            <span className="text-sm text-muted-foreground truncate">
                              {(() => {
                                try {
                                  return new URL(verifySource.url).hostname.replace(
                                    /^www\./,
                                    "",
                                  );
                                } catch {
                                  return verifySource.profile?.name ?? "";
                                }
                              })()}
                            </span>
                          </div>
                        </div>
                        <p className="text-sm font-semibold">
                          What the source says:
                        </p>
                        <blockquote
                          className="text-sm border-l-2 border-cyan-500 pl-3"
                          dangerouslySetInnerHTML={{
                            __html: DOMPurify.sanitize(
                              verifySource.description ?? "",
                            ),
                          }}
                        />
                        <a
                          href={verifySource.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="rounded-md bg-black text-white dark:bg-white dark:text-black px-3 py-2 text-sm text-center"
                        >
                          Open source
                        </a>
                      </div>
                    )}
                  </CredenzaBody>
                </CredenzaContent>
              </Credenza>
              {/* Install button, results page only (the home page has its
                  own, under the search box — one per page). Only while the
                  browser offers an install prompt and the app is not
                  installed yet; once installed it goes away. */}
              {installPrompt && !isInstalled && (searchResultsData || weatherData || currencyData || airQualityData || storeData || shoppingData) && (
                <button
                  type="button"
                  onClick={promptInstall}
                  className="flex items-center gap-1.5 rounded-full border border-neutral-300 dark:border-neutral-700 px-3 py-1.5 text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="7 10 12 15 17 10" />
                    <line x1="12" y1="15" x2="12" y2="3" />
                  </svg>
                  Install app
                </button>
              )}
              {/* Hamburger menu (replaces the old "Saved memories" and
                  theme buttons in the header). No link to /admin anywhere. */}
              <div className="relative">
                <button
                  onClick={() => setMenuOpen((o) => !o)}
                  aria-label="Menu"
                  title="Menu"
                  className="flex items-center p-2"
                >
                  <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="size-8">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" />
                  </svg>
                </button>
                {menuOpen && (
                  <>
                    <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} />
                    <div className="absolute right-0 top-full mt-2 z-50 w-72 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 shadow-lg overflow-hidden">
                      {user?.user && (
                        <button
                          onClick={() => {
                            refetchMemories();
                            setIsMemoriesModalOpen(true);
                            setMenuOpen(false);
                          }}
                          className="w-full text-left px-4 py-3 text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800"
                        >
                          Saved memories
                        </button>
                      )}
                      {/* History (Justin's 2026-12-01 request): recent
                          searches live here, not as a popup under the
                          search bar. Tap a row to run that search again. */}
                      <button
                        onClick={() => {
                          setIsHistoryOpen(true);
                          setMenuOpen(false);
                        }}
                        className="w-full text-left px-4 py-3 text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800"
                      >
                        History
                      </button>
                      <button
                        onClick={() => {
                          toggleTheme();
                          setMenuOpen(false);
                        }}
                        className="w-full text-left px-4 py-3 text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800"
                      >
                        {isDark ? 'Switch to light mode' : 'Switch to dark mode'}
                      </button>
                      {/* Text size for the answer (Justin's 2026-12-01
                          request): a dropdown with numbers 8–28, saved on
                          the device. The menu stays open so he can try a
                          size and see it apply. */}
                      <div className="border-t border-neutral-200 dark:border-neutral-800 px-4 py-3 flex flex-col gap-2">
                        <label
                          htmlFor="orion-text-size"
                          className="text-xs font-semibold text-muted-foreground"
                        >
                          Text size
                        </label>
                        <select
                          id="orion-text-size"
                          value={textSize}
                          onChange={(e) =>
                            setAndSaveTextSize(parseInt(e.target.value, 10))
                          }
                          className="rounded-md border border-neutral-300 dark:border-neutral-700 bg-transparent p-2 text-sm w-24"
                        >
                          {Array.from({ length: 21 }, (_, i) => 8 + i).map(
                            (n) => (
                              <option key={n} value={n}>
                                {n}
                              </option>
                            ),
                          )}
                        </select>
                      </div>
                      <div className="border-t border-neutral-200 dark:border-neutral-800 px-4 py-3 flex flex-col gap-2">
                        <p className="text-xs font-semibold text-muted-foreground">
                          Location{effectiveLocation ? `: ${effectiveLocation}` : ''}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Searches are tailored to where you are.
                        </p>
                        <input
                          value={locationInput}
                          onChange={(e) => setLocationInput(e.target.value)}
                          placeholder={'City, State'}
                          className="rounded-md border border-neutral-300 dark:border-neutral-700 bg-transparent p-2 text-sm w-full"
                        />
                        <div className="flex gap-2">
                          <button onClick={saveLocation} className="rounded-md bg-black text-white dark:bg-white dark:text-black px-3 py-1.5 text-sm">
                            Save
                          </button>
                          {/* Detect location = device geolocation only
                              (Justin's 2026-12-01 request — never the
                              provider/IP location). Runs the same device
                              detection as Auto in the triangle menu. */}
                          <button
                            onClick={() => {
                              handleAutoLocation();
                              setMenuOpen(false);
                            }}
                            className="rounded-md border border-neutral-300 dark:border-neutral-700 px-3 py-1.5 text-sm"
                          >
                            Use detected
                          </button>
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>


          </div>
        </div>
        {/* Results start at the top (the old justify-center left a large
            empty space above them on tall screens); the home view stays
            centered. */}
        {/* On mobile the results view is an app shell: the answer scrolls
            and the sources stay pinned to the bottom. Desktop keeps the
            normal page scroll with sources below the answer. */}
        <div className={`h-full flex-grow flex flex-col items-center w-full max-md:flex-1 max-md:min-h-0 ${(searchResultsData || weatherData || currencyData || airQualityData || storeData || shoppingData || isSearching) ? 'justify-start' : 'justify-center'}`}>
          {searchResultsData ? (
            <div className="flex flex-col gap-4 items-start max-w-3xl w-full mt-2 max-md:flex-1 max-md:min-h-0">
              <div
                ref={answerScrollRef}
                onScroll={handleAnswerScroll}
                className="flex flex-col gap-4 w-full max-md:flex-1 max-md:min-h-0 max-md:overflow-y-auto max-md:pr-1"
              >
              {messages.length === 0 ? (
                <div className="flex gap-4 font-bold text-2xl">
                  <Image
                    src={logo}
                    alt="Orion"
                    width={23}
                    height={32}
                    className="shrink-0 mt-1"
                  />
                  <span>{searchResultsData.query?.original}</span>
                </div>
              ) : (
                messages.map((message, i) => (
                  <div key={`message-${i}`} className="w-full max-w-3xl flex flex-col gap-2">
                    {message.role === 'user' ? (
                      <div className="flex gap-4 font-bold text-2xl">
                        {/* The query carries the Orion mark, not the
                            signed-in Google account's profile picture
                            (Justin's 2026-11-30 request). */}
                        <Image
                          src={logo}
                          alt="Orion"
                          width={23}
                          height={32}
                          className="shrink-0 mt-1"
                        />
                        <span>{message.content}</span>
                      </div>
                    ) : (
                      <div>
                        <div
                          className="prose dark:prose-invert"
                          style={{ fontSize: textSize }}
                          key={message.id}
                        >
                          <Markdown
                            components={getMarkdownComponents(
                              countDistinctCitedSources(
                                message.content,
                                searchResultsData?.web.results ?? [],
                              ) >= 2,
                            )}
                          >
                            {message.content}
                          </Markdown>
                        </div>

                      </div>
                    )}
                  </div>
                ))
              )}

              {searchResultsData.location && (
                <p className="text-base font-medium text-neutral-700 dark:text-neutral-200">
                  Results near {searchResultsData.location}
                </p>
              )}

              {messages.length > 0 && messages[messages.length - 1].role === 'user' && isChatLoading && (
                <div className="w-full max-w-3xl">
                  <ThinkingSteps stage={1} />
                </div>
              )}

              {messages.length > 0 && messages[messages.length - 1].role === 'assistant' && isChatLoading && (
                <div className="w-full max-w-3xl">
                  <ThinkingSteps stage={1} />
                </div>
              )}

              {chatError && (
                <div className="w-full max-w-3xl rounded-xl border border-red-300 bg-red-50 dark:bg-red-950 dark:border-red-800 p-4 text-sm">
                  The answer didn&apos;t come through — the AI service is busy right now.
                  Your source links are below; try the search again in a moment.
                  {/* Retry: re-runs the same search (Justin's 2026-11-30
                      request) instead of leaving a dead end. */}
                  <div className="mt-3">
                    <button
                      type="button"
                      onClick={() => {
                        const q = searchResultsData.query?.original;
                        if (q) fetchSearch(q);
                      }}
                      className="rounded-full bg-black text-white dark:bg-white dark:text-black px-4 py-2 text-sm"
                    >
                      Try again
                    </button>
                  </div>
                </div>
              )}

              {/* Follow-up composer + action row (Justin's 2026-12-02
                  request): in normal flow below the answer, NOT sticky —
                  the sticky bar floated over the answer text while
                  scrolling (his screenshot), so the buttons now sit
                  under the answer and never cover it. */}
              <div className="flex flex-col items-end gap-2">
                {showFollowUp && (
                  <form
                    onSubmit={submitFollowUp}
                    className="w-full max-w-md flex gap-2 items-end"
                  >
                    <textarea
                      value={followUpInput}
                      onChange={(e) => setFollowUpInput(e.target.value)}
                      rows={1}
                      placeholder="Ask a follow-up…"
                      className="rounded-xl border border-blue-500/50 dark:border-cyan-400/50 p-3 bg-white bg-opacity-80 dark:bg-neutral-900 dark:bg-opacity-90 backdrop-blur-xl text-sm w-full resize-none"
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) submitFollowUp(e);
                      }}
                    />
                    <button
                      type="submit"
                      disabled={isChatLoading || !followUpInput.trim()}
                      className="rounded-lg bg-black text-white dark:bg-white dark:text-black px-3 py-2 text-sm disabled:opacity-50 shrink-0"
                    >
                      Send
                    </button>
                  </form>
                )}
                {/* One action row (Justin's 2026-12-01 request, suggestion
                    #4): Follow up, Copy, Share and New search in a single
                    row instead of stacked. New search (#2) goes back to a
                    fresh search in one tap. */}
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowFollowUp((v) => !v)}
                    className="rounded-full bg-black text-white dark:bg-white dark:text-black px-4 py-2 text-sm shadow-lg flex items-center gap-2"
                  >
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="currentColor"
                      aria-hidden="true"
                    >
                      <path d="M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2z" />
                    </svg>
                    Follow up
                  </button>
                  {/* Copy / share the answer (Justin's 2026-11-30 request):
                      copy puts the answer text on the clipboard, share opens
                      the system share sheet (falls back to copy where the
                      share sheet is unavailable). */}
                  {latestAnswer && !isChatLoading && (
                    <>
                      <button
                        type="button"
                        onClick={copyAnswer}
                        title={copied ? "Copied" : "Copy answer"}
                        aria-label={copied ? "Copied" : "Copy answer"}
                        className="rounded-full bg-white/70 dark:bg-white/10 border border-neutral-300 dark:border-neutral-600 p-2.5 shadow flex items-center justify-center"
                      >
                        {copied ? (
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <polyline points="20 6 9 17 4 12" />
                          </svg>
                        ) : (
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                          </svg>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={shareAnswer}
                        title="Share answer"
                        aria-label="Share answer"
                        className="rounded-full bg-white/70 dark:bg-white/10 border border-neutral-300 dark:border-neutral-600 p-2.5 shadow flex items-center justify-center"
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <circle cx="18" cy="5" r="3" />
                          <circle cx="6" cy="12" r="3" />
                          <circle cx="18" cy="19" r="3" />
                          <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
                          <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
                        </svg>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={goHome}
                    title="New search"
                    aria-label="New search"
                    className="rounded-full bg-white/70 dark:bg-white/10 border border-neutral-300 dark:border-neutral-600 p-2.5 shadow flex items-center justify-center"
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <circle cx="11" cy="11" r="8" />
                      <line x1="21" y1="21" x2="16.65" y2="16.65" />
                    </svg>
                  </button>
                </div>
              </div>

              </div>
              {/* Sources: pinned to the bottom on mobile (the answer scrolls
                  above them); below the answer on desktop. A failed chat
                  once wiped the whole page blank because they lived inside
                  the messages — they stay outside them. */}
              <div ref={sourcesRef} className="w-full max-w-3xl max-md:shrink-0 max-md:pb-4">
                <button
                  type="button"
                  onClick={() => {
                    // A manual toggle takes over for this search: the
                    // scroll no longer opens or closes the sources,
                    // so they stay exactly as the user left them.
                    sourcesManualRef.current = true;
                    sourcesAutoOpenedRef.current = false;
                    setSourcesOpen((o) => !o);
                  }}
                  aria-expanded={sourcesOpen}
                  className="flex items-center gap-2 text-sm font-semibold text-muted-foreground mb-2"
                >
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    className={`transition-transform ${sourcesOpen ? "rotate-180" : ""}`}
                  >
                    <polyline points="6 9 12 15 18 9" />
                  </svg>
                  Sources
                  {/* The count is the sources the user can actually see:
                      API results are never listed (Justin's 2026-12-04
                      correction), so they don't count toward the total. */}
                  {searchResultsData.web?.results?.length
                    ? ` (${searchResultsData.web.results.filter((r) => !isApiResult(r)).length})`
                    : ""}
                </button>
                {/* Smooth uncollapse (Justin's 2026-12-02 request): the
                    content stays mounted and the grid row animates from
                    0fr to 1fr, so scrolling to the bottom of the answer
                    opens the sources in one smooth motion instead of
                    popping them in. */}
                <div
                  className={`grid transition-all duration-500 ease-in-out ${
                    sourcesOpen
                      ? "grid-rows-[1fr] opacity-100"
                      : "grid-rows-[0fr] opacity-0"
                  }`}
                >
                  <div className="overflow-hidden min-h-0">
                    <WebReferences searchResults={searchResultsData} />
                  </div>
                </div>
              </div>
            </div>
          ) : currencyData ? (
            // Currency view (Justin's 2026-12-04 request, intent router
            // part 2): a currency question renders the structured card,
            // not the normal answer + sources. No follow-up composer
            // here (follow-ups need search results) and no copy/share
            // (there is no answer text) — just the card and New search.
            // No title or Orion logo either — the card itself is the
            // first thing on screen, same as the weather view.
            <div className="flex flex-col gap-4 items-start max-w-3xl w-full mt-2 max-md:flex-1 max-md:min-h-0">
              <div
                ref={answerScrollRef}
                className="flex flex-col gap-4 w-full max-md:flex-1 max-md:min-h-0 max-md:overflow-y-auto max-md:pr-1"
              >
                <CurrencyCard data={currencyData} />
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2 w-full">
                <button
                  type="button"
                  onClick={goHome}
                  title="New search"
                  aria-label="New search"
                  className="rounded-full bg-white/70 dark:bg-white/10 border border-neutral-300 dark:border-neutral-600 p-2.5 shadow flex items-center justify-center"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="11" cy="11" r="8" />
                    <line x1="21" y1="21" x2="16.65" y2="16.65" />
                  </svg>
                </button>
              </div>
            </div>
          ) : airQualityData ? (
            // Air-quality view (Justin's 2026-12-04 request, intent
            // router part 3): an air-quality question renders the
            // structured card, not the normal answer + sources. No
            // follow-up composer here (follow-ups need search results)
            // and no copy/share (there is no answer text) — just the
            // card and New search. No title or Orion logo either — the
            // card itself is the first thing on screen, same as the
            // weather and currency views.
            <div className="flex flex-col gap-4 items-start max-w-3xl w-full mt-2 max-md:flex-1 max-md:min-h-0">
              <div
                ref={answerScrollRef}
                className="flex flex-col gap-4 w-full max-md:flex-1 max-md:min-h-0 max-md:overflow-y-auto max-md:pr-1"
              >
                <AirQualityCard data={airQualityData} />
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2 w-full">
                <button
                  type="button"
                  onClick={goHome}
                  title="New search"
                  aria-label="New search"
                  className="rounded-full bg-white/70 dark:bg-white/10 border border-neutral-300 dark:border-neutral-600 p-2.5 shadow flex items-center justify-center"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="11" cy="11" r="8" />
                    <line x1="21" y1="21" x2="16.65" y2="16.65" />
                  </svg>
                </button>
              </div>
            </div>
          ) : storeData ? (
            // Store view (Justin's 2026-12-04 request): a store search
            // renders the Google-style store card, not the normal
            // answer + sources. No follow-up composer here (follow-ups
            // need search results) and no copy/share (there is no
            // answer text) — just the card and New search. No title or
            // Orion logo either — the card itself is the first thing
            // on screen, same as the weather and currency views.
            <div className="flex flex-col gap-4 items-start max-w-3xl w-full mt-2 max-md:flex-1 max-md:min-h-0">
              <div
                ref={answerScrollRef}
                className="flex flex-col gap-4 w-full max-md:flex-1 max-md:min-h-0 max-md:overflow-y-auto max-md:pr-1"
              >
                <StoreCard data={storeData} />
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2 w-full">
                <button
                  type="button"
                  onClick={goHome}
                  title="New search"
                  aria-label="New search"
                  className="rounded-full bg-white/70 dark:bg-white/10 border border-neutral-300 dark:border-neutral-600 p-2.5 shadow flex items-center justify-center"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="11" cy="11" r="8" />
                    <line x1="21" y1="21" x2="16.65" y2="16.65" />
                  </svg>
                </button>
              </div>
            </div>
          ) : shoppingData ? (
            // Shopping view (Justin's 2026-12-06 request, intent
            // router part 4): a shopping question renders the
            // product grid, not the normal answer + sources. No
            // follow-up composer here (follow-ups need search results)
            // and no copy/share (there is no answer text) — just the
            // card and New search. No title or Orion logo either —
            // the card itself is the first thing on screen, same as
            // the weather and currency views.
            <div className="flex flex-col gap-4 items-start max-w-3xl w-full mt-2 max-md:flex-1 max-md:min-h-0">
              <div
                ref={answerScrollRef}
                className="flex flex-col gap-4 w-full max-md:flex-1 max-md:min-h-0 max-md:overflow-y-auto max-md:pr-1"
              >
                <ShoppingCard data={shoppingData} />
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2 w-full">
                <button
                  type="button"
                  onClick={goHome}
                  title="New search"
                  aria-label="New search"
                  className="rounded-full bg-white/70 dark:bg-white/10 border border-neutral-300 dark:border-neutral-600 p-2.5 shadow flex items-center justify-center"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="11" cy="11" r="8" />
                    <line x1="21" y1="21" x2="16.65" y2="16.65" />
                  </svg>
                </button>
              </div>
            </div>
          ) : weatherData ? (
            // Weather view (Justin's 2026-12-03 request, intent router
            // part 1): a weather question renders the structured card,
            // not the normal answer + sources. No follow-up composer
            // here (follow-ups need search results) and no copy/share
            // (there is no answer text) — just the card and New search.
            <div className="flex flex-col gap-4 items-start max-w-3xl w-full mt-2 max-md:flex-1 max-md:min-h-0">
              <div
                ref={answerScrollRef}
                className="flex flex-col gap-4 w-full max-md:flex-1 max-md:min-h-0 max-md:overflow-y-auto max-md:pr-1"
              >
                {/* Weather view: no "Weather" title or Orion logo
                    (Justin's 2026-12-03 request) — the card itself is
                    the first thing on screen. */}
                <WeatherCard data={weatherData} />
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2 w-full">
                <button
                  type="button"
                  onClick={goHome}
                  title="New search"
                  aria-label="New search"
                  className="rounded-full bg-white/70 dark:bg-white/10 border border-neutral-300 dark:border-neutral-600 p-2.5 shadow flex items-center justify-center"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="11" cy="11" r="8" />
                    <line x1="21" y1="21" x2="16.65" y2="16.65" />
                  </svg>
                </button>
              </div>
            </div>
          ) : isSearching ? (
            // Loading view (Justin's 2026-12-04 request): the search
            // switches to the results screen immediately, and the blue
            // gooey loader shows on the 2nd screen while the search
            // runs — not on the home screen under the search bar.
            <div className="flex flex-1 flex-col items-center justify-center w-full py-16">
              <GooeyLoader />
            </div>
          ) : (
            <div className="flex flex-col gap-4 w-full items-center justify-center -mt-40">
              <Globe dark={isDark} />
              {user && user.user ? (
                <form
                  id="search-form"
                  onSubmit={async (e) => {
                    await fetchSearch(input, e);
                  }}
                  className="flex relative gap-2 max-w-xl w-full"
                >
                  <textarea
                    ref={searchInputRef}
                    value={input}
                    onChange={handleInputChange}
                    name="query"
                    rows={1}
                    placeholder="What would you like to know?"
                    className={`rounded-xl font-sans max-w-xl w-full border border-blue-500/50 dark:border-cyan-400/50 p-4 pr-24 bg-white/80 dark:bg-neutral-900/80 dark:text-white placeholder-neutral-600 dark:placeholder-neutral-300 backdrop-blur-xl min-h-[52px] resize-none overflow-y-auto no-scrollbar ${isSearching ? 'opacity-50 cursor-not-allowed' : ''
                      }`}
                    disabled={isSearching}
                    //   keydown listener to submit form on enter
                    onKeyDown={async (e) => {
                      if (e.key === 'Enter' && !e.shiftKey && !isSearching) {
                        await fetchSearch(input, e);
                      }
                    }}
                  />

                  {/* Voice search: mic sits left of the send button.
                      Only renders when the browser supports speech
                      recognition; while listening it turns red and pulses. */}
                  {voiceSupported && (
                    <button
                      type="button"
                      onClick={startVoiceSearch}
                      aria-label={isListening ? "Listening…" : "Search by voice"}
                      title={isListening ? "Listening…" : "Search by voice"}
                      disabled={isSearching}
                      className={`absolute top-1/2 -translate-y-1/2 right-14 rounded-lg p-2 disabled:opacity-50 disabled:cursor-not-allowed ${isListening
                        ? "bg-red-500 text-white animate-pulse"
                        : "text-neutral-600 dark:text-neutral-300"
                        }`}
                    >
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        fill="none"
                        viewBox="0 0 24 24"
                        strokeWidth={1.5}
                        stroke="currentColor"
                        className="size-6"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M12 18.75a6 6 0 0 0 6-6v-1.5m-6 7.5a6 6 0 0 1-6-6v-1.5m6 7.5v3.75m-3.75 0h7.5M12 15.75a3 3 0 0 0 3-3V4.5a3 3 0 1 0-6 0v8.25a3 3 0 0 0 3 3Z"
                        />
                      </svg>
                    </button>
                  )}

                  <button
                    type="submit"
                    className="absolute top-1/2 -translate-y-1/2 right-3 rounded-lg bg-black text-white dark:bg-white dark:text-black p-2 disabled:opacity-50 disabled:cursor-not-allowed"
                    disabled={isSearching}
                  >
                    {isSearching ? (
                      <LoadingSpinner />
                    ) : (
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        fill="none"
                        viewBox="0 0 24 24"
                        strokeWidth={1.5}
                        stroke="currentColor"
                        className="size-6"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="m8.25 4.5 7.5 7.5-7.5 7.5"
                        />
                      </svg>
                    )}
                  </button>
                </form>
              ) : (
                <button
                  onClick={() => signIn('google')}
                  className="px-4 py-2 rounded-full bg-black text-white dark:bg-white dark:text-black flex gap-2 justify-between items-center"
                >
                  <img
                    src={'./google.png'}
                    width={20}
                    height={20}
                    alt="google logo"
                  />
                  <p className="text-center mt-1">Sign in with Google</p>
                </button>
              )}
              {/* Location info is pinned to the very bottom of the home
                  page (Justin's 2026-12-01 request, reaffirmed
                  2026-12-01 ~22:30 CST: it must stay at the bottom of
                  the SCREEN without scrolling). It is fixed to the
                  viewport, not absolute against the page wrapper, so
                  it never scrolls away. The menu opens upward from it.
                  Home view only — it is not rendered with results. */}
              {user && user.user && effectiveLocation && (
                <div className="fixed bottom-4 left-0 right-0 z-10 flex justify-center pointer-events-none">
                  <div className="relative pointer-events-auto">
                  <div className="flex items-center gap-2">
                    <p className="text-base font-medium text-neutral-700 dark:text-neutral-200">
                      Near {effectiveLocation}
                    </p>
                    {/* The triangle shows only while the location is
                        approximate — once it is precise there is nothing
                        left to pinpoint. */}
                    {!locationPrecise && (
                      <button
                        type="button"
                        onClick={() => {
                          setLocationStatus(null);
                          setLocationMenuMode(null);
                          setShowLocationMenu((v) => !v);
                        }}
                        aria-label="Use precise location"
                        title="Use precise location"
                        className="text-neutral-600 dark:text-neutral-300 hover:text-foreground p-0.5"
                      >
                        <svg
                          width="14"
                          height="14"
                          viewBox="0 0 24 24"
                          fill="currentColor"
                          aria-hidden="true"
                        >
                          <path d="M12 2 4.5 20.29l.71.71L12 18l6.79 3 .71-.71L12 2z" />
                        </svg>
                      </button>
                    )}
                  </div>
                  {showLocationMenu && !locationPrecise && (
                    <>
                      <button
                        aria-hidden="true"
                        tabIndex={-1}
                        onClick={() => setShowLocationMenu(false)}
                        className="fixed inset-0 z-20 cursor-default"
                      />
                      <div className="absolute left-0 bottom-full mb-2 z-30 w-64 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 shadow-lg p-3 flex flex-col gap-2">
                        <p className="text-xs font-semibold">
                          Precise location
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Your current location is approximate. Permission is
                          optional — saying no just keeps the approximate one.
                        </p>
                        <button
                          type="button"
                          onClick={handleAutoLocation}
                          className="rounded-md bg-black text-white dark:bg-white dark:text-black px-3 py-2 text-sm text-left"
                        >
                          Auto — use my device location
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setLocationMenuMode((m) =>
                              m === "manual" ? null : "manual",
                            )
                          }
                          className="rounded-md border border-neutral-300 dark:border-neutral-700 px-3 py-2 text-sm text-left"
                        >
                          Manual — type a place
                        </button>
                        {locationMenuMode === "manual" && (
                          <div className="flex flex-col gap-2">
                            <input
                              value={preciseManualInput}
                              onChange={(e) =>
                                setPreciseManualInput(e.target.value)
                              }
                              onKeyDown={(e) => {
                                if (e.key === "Enter") savePreciseManual();
                              }}
                              placeholder="City, State or ZIP"
                              className="rounded-md border border-neutral-300 dark:border-neutral-700 bg-transparent p-2 text-sm w-full"
                            />
                            <button
                              type="button"
                              onClick={savePreciseManual}
                              className="rounded-md bg-black text-white dark:bg-white dark:text-black px-3 py-1.5 text-sm"
                            >
                              Save
                            </button>
                          </div>
                        )}
                        {locationStatus && (
                          <p className="text-xs text-muted-foreground">
                            {locationStatus}
                          </p>
                        )}
                      </div>
                    </>
                  )}
                  </div>
                </div>
              )}
            </div>
          )}</div>
      </main>
    </div>
  );
}

export default ChatPage;
