import { useEffect, useRef, useState } from "preact/hooks";

const OTHER_APPS = [
  { name: "xpns", desc: "expenses", url: "https://xpns.pages.dev" },
  { name: "jrnl", desc: "journal", url: "https://jrnal.pages.dev" },
] as const;

export function Header(props: {
  showAppSwitcher: boolean;
  statsOpen: boolean;
  onStats: () => void;
  onGear: () => void;
  onShare: () => void;
  onTasks: () => void;
}) {
  const [appsOpen, setAppsOpen] = useState(false);
  const hdrRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!props.showAppSwitcher && appsOpen) {
      setAppsOpen(false);
    }
  }, [props.showAppSwitcher, appsOpen]);

  useEffect(() => {
    if (!appsOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (hdrRef.current && !hdrRef.current.contains(e.target as Node)) {
        setAppsOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAppsOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [appsOpen]);

  return (
    <header class="hdr" ref={hdrRef}>
      <div class="hdr-in">
        <div class="logo-wrap">
          <a href="./" class="logo">
            caln
          </a>
          {props.showAppSwitcher && (
            <button
              type="button"
              class={`logo-dd-btn${appsOpen ? " on" : ""}`}
              aria-expanded={appsOpen}
              aria-label="Switch app"
              title="Switch app"
              onClick={() => setAppsOpen((v) => !v)}
            >
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2.4"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </button>
          )}
        </div>
        <div class="hdr-actions">
          <button
            type="button"
            class={`icon-btn${props.statsOpen ? " on" : ""}`}
            aria-expanded={props.statsOpen}
            aria-label="Statistics"
            title="View statistics"
            onClick={props.onStats}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <line x1="18" y1="20" x2="18" y2="10" />
              <line x1="12" y1="20" x2="12" y2="4" />
              <line x1="6" y1="20" x2="6" y2="14" />
            </svg>
          </button>
          <button
            type="button"
            class="icon-btn"
            aria-label="Tasks"
            title="Tasks"
            onClick={props.onTasks}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <polyline points="9 11 12 14 22 4" />
              <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
            </svg>
          </button>
          <button
            type="button"
            class="icon-btn"
            aria-label="Share"
            onClick={props.onShare}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
              <polyline points="16 6 12 2 8 6" />
              <line x1="12" y1="2" x2="12" y2="15" />
            </svg>
          </button>
          <button
            type="button"
            class="icon-btn"
            aria-label="Settings"
            onClick={props.onGear}
          >
            <svg
              width="19"
              height="19"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.7"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
          </button>
        </div>
      </div>
      {props.showAppSwitcher && (
        <nav
          class={`hdr-apps${appsOpen ? " open" : ""}`}
          aria-label="Other apps"
          aria-hidden={!appsOpen}
        >
          <div class="hdr-apps-wrap">
            <div class="hdr-apps-in">
              {OTHER_APPS.map((app) => (
                <a
                  key={app.name}
                  href={app.url}
                  class="hdr-app-link"
                  target="_blank"
                  rel="noopener noreferrer"
                  tabIndex={appsOpen ? 0 : -1}
                  onClick={() => setAppsOpen(false)}
                >
                  <span class="hdr-app-name">{app.name}</span>
                  <span class="hdr-app-desc">{app.desc}</span>
                  <span class="hdr-app-ext" aria-hidden="true">
                    ↗
                  </span>
                </a>
              ))}
            </div>
          </div>
        </nav>
      )}
    </header>
  );
}
