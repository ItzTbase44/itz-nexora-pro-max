import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { formatBytes, formatDuration, qualityLabel } from "./format";
import "./style.css";

type MediaType = "photo" | "video" | "audio" | "document";
interface MediaItem {
  id: string;
  title: string;
  media_type: MediaType;
  content_type: string;
  byte_size: number;
  duration_seconds: number | null;
  width: number | null;
  height: number | null;
  created_at: string;
  streamUrl: string;
  thumbnailUrl: string | null;
  progress_seconds: number | null;
  is_favorite: number;
}
interface MediaResponse {
  items: MediaItem[];
  nextCursor: string | null;
}
interface TelegramWebApp {
  initData: string;
  ready(): void;
  expand(): void;
  colorScheme?: "light" | "dark";
}

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebApp };
  }
}

const API_ORIGIN = import.meta.env.VITE_API_ORIGIN ?? "";
const categories = ["All", "Videos", "Photos", "Audio"] as const;
type Category = (typeof categories)[number];
const destinations = ["Home", "Explore", "Search", "Favorites", "History", "Profile"] as const;
type Destination = (typeof destinations)[number];

function App() {
  const webApp = window.Telegram?.WebApp;
  const [items, setItems] = useState<MediaItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [category, setCategory] = useState<Category>("All");
  const [destination, setDestination] = useState<Destination>("Home");
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [lightMode, setLightMode] = useState(webApp?.colorScheme === "light");
  const [reloadKey, setReloadKey] = useState(0);
  const [selected, setSelected] = useState<MediaItem | null>(null);
  const [reportReason, setReportReason] = useState("unsafe");
  const [reporting, setReporting] = useState(false);
  const [reportSent, setReportSent] = useState(false);
  const [reportError, setReportError] = useState("");
  const [sessionReady, setSessionReady] = useState(false);
  const progressSentAt = useRef(0);

  function endpoint(path: string): string {
    return new URL(path, API_ORIGIN || window.location.origin).toString();
  }

  async function loadPage(next?: string, view = destination): Promise<MediaResponse> {
    const path = view === "Favorites" ? "/api/favorites" : view === "History" ? "/api/history" : "/api/media";
    const url = new URL(path, API_ORIGIN || window.location.origin);
    if (next) url.searchParams.set("cursor", next);
    if (category !== "All") url.searchParams.set("type", category.toLowerCase().replace(/s$/, ""));
    if (view === "Search" && query.trim()) url.searchParams.set("q", query.trim().slice(0, 100));
    const response = await fetch(url, {
      credentials: "include",
    });
    if (!response.ok) throw new Error(response.status === 401
      ? "Open this library from the Nexora Telegram bot."
      : response.status === 403
        ? "No approved media library is connected to this account yet."
        : "The library could not be loaded.");
    if (!response.headers.get("content-type")?.includes("application/json")) {
      throw new Error("Media API is not configured at this origin.");
    }
    return response.json() as Promise<MediaResponse>;
  }

  useEffect(() => {
    webApp?.ready();
    webApp?.expand();
    let active = true;
    const initData = webApp?.initData;
    if (!initData) {
      setError("Open this library from the Nexora Telegram bot.");
      setLoading(false);
      return () => { active = false; };
    }
    void fetch(endpoint("/api/session"), {
      method: "POST",
      headers: { authorization: `tma ${initData}` },
      credentials: "include",
    }).then(async (response) => {
      if (!response.ok) throw new Error(response.status === 401
        ? "Telegram session could not be verified."
        : "No approved media library is connected to this account yet.");
    }).then(() => {
      if (active) setSessionReady(true);
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : "The library could not be loaded.");
    });
    return () => { active = false; };
  }, [webApp]);

  useEffect(() => {
    if (!sessionReady) return;
    let active = true;
    setLoading(true);
    setError("");
    void loadPage().then((page) => {
      if (!active) return;
      setItems(page.items);
      setCursor(page.nextCursor);
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : "The library could not be loaded.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [sessionReady, destination, category, query, reloadKey]);

  const visibleItems = useMemo(() => items.filter((item) => {
    const matchesCategory = category === "All" ||
      (category === "Videos" && item.media_type === "video") ||
      (category === "Photos" && item.media_type === "photo") ||
      (category === "Audio" && item.media_type === "audio");
    return matchesCategory && item.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
  }), [category, items, query]);

  async function loadMore() {
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await loadPage(cursor);
      setItems((current) => [...current, ...page.items]);
      setCursor(page.nextCursor);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load more media.");
    } finally {
      setLoadingMore(false);
    }
  }

  async function toggleFavorite(item: MediaItem) {
    const favorite = !item.is_favorite;
    const response = await fetch(endpoint(`/api/media/${encodeURIComponent(item.id)}/favorite`), {
      method: favorite ? "PUT" : "DELETE",
      credentials: "include",
    });
    if (!response.ok) {
      setError("Could not update this favorite. Your access may have expired.");
      return;
    }
    setItems((current) => current.map((entry) => entry.id === item.id ? { ...entry, is_favorite: favorite ? 1 : 0 } : entry));
  }

  async function reportMedia(item: MediaItem) {
    setReporting(true);
    setReportError("");
    try {
      const response = await fetch(endpoint(`/api/media/${encodeURIComponent(item.id)}/report`), {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ reason: reportReason }),
      });
      if (!response.ok) throw new Error("Could not submit this report. Your access may have expired.");
      setReportSent(true);
    } catch (reason) {
      setReportError(reason instanceof Error ? reason.message : "Could not submit this report.");
    } finally {
      setReporting(false);
    }
  }

  async function saveProgress(item: MediaItem, progressSeconds: number) {
    const now = Date.now();
    if (now - progressSentAt.current < 15_000 && progressSeconds < 3) return;
    if (now - progressSentAt.current < 15_000) return;
    progressSentAt.current = now;
    await fetch(endpoint(`/api/media/${encodeURIComponent(item.id)}/progress`), {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ progressSeconds: Math.floor(progressSeconds) }),
    });
  }

  async function signOut() {
    await fetch(endpoint("/api/session"), { method: "DELETE", credentials: "include" });
    setSelected(null);
    setItems([]);
    setError("Session ended. Reopen this Mini App from the bot.");
  }

  const heading = destination === "Search" ? "Find a story" : destination === "Explore" ? "Explore" : "Recently added";
  return (
    <main className={lightMode ? "app light" : "app"}>
      <header className="topbar">
        <a className="brand" href="#" onClick={(event) => { event.preventDefault(); setDestination("Home"); setNotice(""); }}>
          <span className="brand-mark">N</span><span>NEXORA <small>LIBRARY</small></span>
        </a>
        <button className="icon-button" aria-label="Toggle light or dark mode" onClick={() => setLightMode((value) => !value)}>
          {lightMode ? "☾" : "☼"}
        </button>
      </header>
      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow"><span className="live-dot" /> YOUR PRIVATE COLLECTION</p>
          <h1>Stories worth<br /><em>coming back to.</em></h1>
          <p className="hero-caption">A considered home for the media your communities choose to share.</p>
        </div>
        <div className="hero-orbit" aria-hidden="true"><div className="orbit-core">N</div><i /><b /></div>
      </section>
      <div className="section-heading">
        <div><p className="eyebrow">THE LIBRARY</p><h2>{heading}</h2></div>
        <button className="refresh" aria-label="Refresh library" onClick={() => setReloadKey((value) => value + 1)}>↻</button>
      </div>
      <div className="library-tools">
        <div className="filters" role="group" aria-label="Filter media category">
          {categories.map((name) => <button key={name} className={category === name ? "filter active" : "filter"} onClick={() => setCategory(name)}>{name}</button>)}
        </div>
        <label className="searchbox"><span aria-hidden="true">⌕</span><input value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Search media titles" placeholder="Search your library" /></label>
      </div>
      {error && <div className="notice" role="alert"><span>{error}</span><button onClick={() => setReloadKey((value) => value + 1)}>Retry</button></div>}
      {notice && <div className="notice" role="status">{notice}</div>}
      {error ? null : loading ? <div className="media-grid" aria-label="Loading media">{[0, 1, 2, 3].map((key) => <div className="skeleton-card" key={key}><div /><span /><span /></div>)}</div> :
        visibleItems.length === 0 ? <div className="empty-state"><div className="empty-icon">✦</div><h3>{items.length ? "No matches found" : "Your next favorite starts here"}</h3><p>{items.length ? "Try another title or category." : "Approved media from connected communities will appear here. Nothing is shown until it is authorized and available."}</p></div> :
          <div className="media-grid">
            {visibleItems.map((item, index) => <article className="media-card" key={item.id}>
              <button className="card-open" aria-label={`Play ${item.title}`} onClick={() => {
                setSelected(item);
                setReportSent(false);
                setReportReason("unsafe");
                setReportError("");
              }}>
                <div className={`card-art art-${index % 4}`}>
                  {item.thumbnailUrl && <img className="card-thumbnail" src={endpoint(item.thumbnailUrl)} alt="" loading="lazy" />}
                  <span className="art-label">{item.media_type.toUpperCase()}</span>
                  {item.media_type === "video" && <span className="play-indicator" aria-hidden="true">▶</span>}
                  {item.duration_seconds !== null && <span className="duration">{formatDuration(item.duration_seconds)}</span>}
                </div>
                <div className="card-details"><div><h3>{item.title}</h3><p>{qualityLabel(item)} <span>·</span> {formatBytes(item.byte_size)}</p></div><span className="card-arrow" aria-hidden="true">↗</span></div>
              </button>
              <button className={item.is_favorite ? "favorite-button active" : "favorite-button"} aria-label={item.is_favorite ? `Remove ${item.title} from favorites` : `Add ${item.title} to favorites`} onClick={() => void toggleFavorite(item)}>{item.is_favorite ? "♥" : "♡"}</button>
            </article>)}
          </div>}
      {!loading && cursor && <button className="load-more" disabled={loadingMore} onClick={() => void loadMore()}>{loadingMore ? "Loading…" : "Load more"}</button>}
      <nav className="bottom-nav" aria-label="Library navigation">
        {destinations.map((name, index) => <button key={name} className={destination === name ? "nav-item selected" : "nav-item"} onClick={() => {
          setDestination(name);
          setNotice(name === "Profile" ? "Profile settings are not available in this release." : "");
          if (name === "Search") document.querySelector<HTMLInputElement>(".searchbox input")?.focus();
          if (name === "Favorites" || name === "History" || name === "Home" || name === "Explore") {
            setReloadKey((value) => value + 1);
          }
        }}><span aria-hidden="true">{["⌂", "◈", "⌕", "♡", "◷", "◉"][index]}</span>{name}</button>)}
      </nav>
      {selected && <div className="player-backdrop" role="presentation" onClick={() => setSelected(null)}>
        <section className="player-panel" role="dialog" aria-modal="true" aria-labelledby="player-title" onClick={(event) => event.stopPropagation()}>
          <button className="player-close" aria-label="Close media details" onClick={() => setSelected(null)}>×</button>
          <p className="eyebrow">YOUR PRIVATE LIBRARY</p>
          <h2 id="player-title">{selected.title}</h2>
          {selected.media_type === "video" ?
            <video
              className="video-player"
              src={endpoint(selected.streamUrl)}
              controls
              playsInline
              preload="metadata"
              onLoadedMetadata={(event) => {
                if (selected.progress_seconds && selected.progress_seconds > 0) event.currentTarget.currentTime = selected.progress_seconds;
              }}
              onTimeUpdate={(event) => void saveProgress(selected, event.currentTarget.currentTime)}
            /> :
            selected.media_type === "audio" ?
              <audio className="audio-player" src={endpoint(selected.streamUrl)} controls preload="metadata"
                onTimeUpdate={(event) => void saveProgress(selected, event.currentTarget.currentTime)} /> :
              selected.media_type === "photo" ?
                <img className="detail-photo" src={endpoint(selected.streamUrl)} alt={selected.title} /> :
                <p className="player-loading">Preview is not available for this document type.</p>}
          <p className="player-meta">{selected.media_type.toUpperCase()} <span>·</span> {formatBytes(selected.byte_size)} <span>·</span> {qualityLabel(selected)}</p>
          <div className="media-report">
            {reportSent ? <p role="status">Report received for review. Thank you.</p> : <>
              {reportError && <p className="report-error" role="alert">{reportError}</p>}
              <label htmlFor="report-reason">Report this media
                <select id="report-reason" value={reportReason} onChange={(event) => setReportReason(event.target.value)}>
                  <option value="unsafe">Unsafe or exploitative</option>
                  <option value="copyright">Rights or redistribution concern</option>
                  <option value="privacy">Privacy or consent concern</option>
                  <option value="incorrect">Incorrect media information</option>
                </select>
              </label>
              <button className="report-button" disabled={reporting} onClick={() => void reportMedia(selected)}>
                {reporting ? "Submitting…" : "Submit report"}
              </button>
            </>}
          </div>
          <button className="sign-out" onClick={() => void signOut()}>End library session</button>
        </section>
      </div>}
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<React.StrictMode><App /></React.StrictMode>);
