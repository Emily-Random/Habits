import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import "./App.css";
import { playBreakStartSound } from "./sounds";
import {
  formatSnoozeDuration,
  loadStats,
  recordBreak,
  recordSkipBreak,
  recordSnooze,
  type HabitsStats,
} from "./stats";

// Duration constants for the two alternating timer phases
const TWENTY_MINUTES_SECONDS = 20*60;
const TWENTY_SECONDS = 20;

// Minimum time into a break before skip is allowed
const SKIP_BREAK_DELAY_SECONDS = 5;

const BREAK_SNOOZE_OPTIONS = [
  { label: "Snooze break for 1 min", seconds: 60 },
  { label: "Snooze break for 5 min", seconds: 5 * 60 },
  { label: "Snooze break for 15 min", seconds: 15 * 60 },
] as const;

// Show the break warning popup during the final minute of the long phase
const BREAK_WARNING_SECONDS = 60;

type Phase = "long" | "short";

interface TimerUpdate {
  remainingSeconds: number;
  phase: Phase;
}

const LONG_PHASE_SNOOZE_OPTIONS = [
  { label: "Snooze for 1 min", seconds: 60 },
  { label: "Snooze for 5 min", seconds: 5 * 60 },
  { label: "Snooze for 15 min", seconds: 15 * 60 },
] as const;

type TimerAction =
  | { type: "startBreak" }
  | { type: "snoozeLong"; seconds: number }
  | { type: "restart" };

type AppTab = "timer" | "stats";

// Format seconds as "X min Y seconds" for display
function formatTime(totalSeconds: number) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes} min ${seconds} seconds`;
}

function CustomSnoozeButton({
  buttonClassName,
  compact,
  variant,
  onSnooze,
}: {
  buttonClassName: string;
  compact?: boolean;
  variant: "long" | "break";
  onSnooze: (seconds: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [minutes, setMinutes] = useState("");

  const apply = () => {
    const parsed = Number.parseInt(minutes, 10);
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    onSnooze(parsed * 60);
    setMinutes("");
    setOpen(false);
  };

  const cancel = () => {
    setMinutes("");
    setOpen(false);
  };

  if (!open) {
    return (
      <button
        type="button"
        className={buttonClassName}
        onClick={() => setOpen(true)}
      >
        Custom Snooze
      </button>
    );
  }

  return (
    <div
      className={`custom-snooze custom-snooze--${variant}${compact ? " custom-snooze--compact" : ""}`}
    >
      <label className="custom-snooze-field">
        <span className="custom-snooze-field-label">Minutes</span>
        <input
          type="number"
          min={1}
          step={1}
          className="custom-snooze-input"
          value={minutes}
          onChange={(e) => setMinutes(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") apply();
            if (e.key === "Escape") cancel();
          }}
          autoFocus
        />
      </label>
      <div className="custom-snooze-buttons">
        <button
          type="button"
          className={`custom-snooze-apply custom-snooze-apply--${variant}`}
          onClick={apply}
        >
          Apply
        </button>
        <button
          type="button"
          className={`custom-snooze-cancel custom-snooze-cancel--${variant}`}
          onClick={cancel}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

function SettingsGearButton() {
  return (
    <button
      type="button"
      className="app-settings-button"
      onClick={() => void invoke("open_settings_window_command")}
      aria-label="Open settings"
    >
      <svg
        className="app-settings-icon"
        viewBox="0 0 24 24"
        width={18}
        height={18}
        aria-hidden
      >
        <path
          fill="currentColor"
          d="M12 15.5A3.5 3.5 0 0 1 8.5 12 3.5 3.5 0 0 1 12 8.5a3.5 3.5 0 0 1 3.5 3.5 3.5 3.5 0 0 1-3.5 3.5m7.43-2.53c.04-.32.07-.64.07-.97 0-.33-.03-.66-.07-.98l2.11-1.65c.19-.15.24-.42.12-.64l-2-3.46c-.12-.22-.39-.3-.61-.22l-2.49 1c-.52-.4-1.08-.73-1.69-.98l-.38-2.65A.506.506 0 0 0 14 2h-4c-.25 0-.46.18-.5.42l-.38 2.65c-.61.25-1.17.59-1.69.98l-2.49-1c-.23-.09-.49 0-.61.22l-2 3.46c-.13.22-.07.49.12.64l2.11 1.65c-.04.32-.07.65-.07.98 0 .33.03.66.07.98l-2.11 1.65c-.19.15-.24.42-.12.64l2 3.46c.12.22.39.3.61.22l2.49-1c.52.4 1.08.73 1.69.98l.38 2.65c.04.24.25.42.5.42h4c.25 0 .46-.18.5-.42l.38-2.65c.61-.25 1.17-.59 1.69-.98l2.49 1c.23.09.49 0 .61-.22l2-3.46c.12-.22.07-.49-.12-.64l-2.11-1.65Z"
        />
      </svg>
    </button>
  );
}

function WindowTabBar({
  activeTab,
  onTabChange,
}: {
  activeTab: AppTab;
  onTabChange: (tab: AppTab) => void;
}) {
  const tabs: { id: AppTab; label: string }[] = [
    { id: "timer", label: "Timer" },
    { id: "stats", label: "Stats" },
  ];

  return (
    <nav className="app-tab-bar" role="tablist" aria-label="Sections">
      {tabs.map(({ id, label }) => (
        <button
          key={id}
          type="button"
          role="tab"
          id={`tab-${id}`}
          aria-selected={activeTab === id}
          aria-controls={`tabpanel-${id}`}
          className={`app-tab${activeTab === id ? " app-tab--active" : ""}`}
          onClick={() => onTabChange(id)}
        >
          {label}
        </button>
      ))}
    </nav>
  );
}

function WindowShell({
  compact,
  activeTab,
  onTabChange,
  children,
}: {
  compact: boolean;
  activeTab: AppTab;
  onTabChange: (tab: AppTab) => void;
  children: ReactNode;
}) {
  return (
    <main
      className={`app-shell warm-surface${compact ? " app-shell--tray" : ""}`}
    >
      <div className="app-shell-header">
        <WindowTabBar activeTab={activeTab} onTabChange={onTabChange} />
        <SettingsGearButton />
      </div>
      <div
        className="app-shell-content"
        role="tabpanel"
        id={`tabpanel-${activeTab}`}
        aria-labelledby={`tab-${activeTab}`}
      >
        {children}
      </div>
    </main>
  );
}

function StatsPanel({
  breaks,
  skips,
  snoozes,
  snoozeSeconds,
}: HabitsStats) {
  return (
    <div className="stats-panel">
      <dl className="stats-list">
        <div className="stats-row">
          <dt className="stats-label">Breaks taken</dt>
          <dd className="stats-value">{breaks}</dd>
        </div>
        <div className="stats-row">
          <dt className="stats-label">Breaks skipped</dt>
          <dd className="stats-value">{skips}</dd>
        </div>
        <div className="stats-row">
          <dt className="stats-label">Times snoozed</dt>
          <dd className="stats-value">{snoozes}</dd>
        </div>
        <div className="stats-row">
          <dt className="stats-label">Total snooze time</dt>
          <dd className="stats-value stats-value--duration">
            {formatSnoozeDuration(snoozeSeconds)}
          </dd>
        </div>
      </dl>
    </div>
  );
}

function LongPhaseActions({
  compact,
  onAction,
}: {
  compact: boolean;
  onAction: (action: TimerAction) => void;
}) {
  return (
    <div className={`long-phase-actions${compact ? " long-phase-actions--tray" : ""}`}>
      <button
        type="button"
        className="long-phase-action-button"
        onClick={() => onAction({ type: "startBreak" })}
      >
        Start break immediately
      </button>
      {LONG_PHASE_SNOOZE_OPTIONS.map(({ label, seconds }) => (
        <button
          key={seconds}
          type="button"
          className="long-phase-action-button"
          onClick={() => onAction({ type: "snoozeLong", seconds })}
        >
          {label}
        </button>
      ))}
      <CustomSnoozeButton
        buttonClassName="long-phase-action-button"
        compact={compact}
        variant="long"
        onSnooze={(seconds) => onAction({ type: "snoozeLong", seconds })}
      />
      <button
        type="button"
        className="long-phase-action-button"
        onClick={() => onAction({ type: "restart" })}
      >
        Restart
      </button>
    </div>
  );
}

function App() {
  const [windowLabel] = useState(() => getCurrentWindow().label);
  const isMainWindow = windowLabel === "main";
  const isTrayPopup = windowLabel === "tray-popup";
  const isBreakWarning = windowLabel === "break-warning";
  const isSettingsWindow = windowLabel === "settings";

  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(
    isMainWindow ? TWENTY_MINUTES_SECONDS : null,
  );
  const [phase, setPhase] = useState<Phase>("long");
  const [breakElapsedSeconds, setBreakElapsedSeconds] = useState(0);
  const [activeTab, setActiveTab] = useState<AppTab>("timer");
  const [stats, setStats] = useState<HabitsStats>(() => loadStats());

  // Mutate the running timer from action buttons
  const timerControlRef = useRef({
    startBreakImmediately: () => {},
    snoozeLongPhase: (_seconds: number) => {},
    snoozeBreak: (_seconds: number) => {},
    skipBreak: () => {},
    restartTimer: () => {},
  });

  const handleTimerAction = (action: TimerAction) => {
    if (isMainWindow) {
      if (action.type === "startBreak") {
        playBreakStartSound();
        timerControlRef.current.startBreakImmediately();
      } else if (action.type === "snoozeLong") {
        timerControlRef.current.snoozeLongPhase(action.seconds);
      } else {
        timerControlRef.current.restartTimer();
      }
      return;
    }
    void emit("timer-action", action);
  };

  // Keeps the latest timer values for immediate sync when the tray popup opens
  const timerRef = useRef<TimerUpdate>({
    remainingSeconds: TWENTY_MINUTES_SECONDS,
    phase: "long",
  });

  // Stays true after the user closes the break warning until the next long phase
  const breakWarningDismissedRef = useRef(false);

  // Break warning window listens for countdown updates from the main window
  useEffect(() => {
    if (!isBreakWarning) return;

    let cancelled = false;
    let unlisten: (() => void) | undefined;

    listen<number>("break-warning-update", (event) => {
      setRemainingSeconds(event.payload);
    }).then((fn) => {
      if (cancelled) fn();
      else {
        unlisten = fn;
        void emit("break-warning-ready");
      }
    });

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [isBreakWarning]);

  const publishStats = (next: HabitsStats) => {
    setStats(next);
    void emit("stats-update", next);
  };

  // Tray popup mirrors stats from the main window
  useEffect(() => {
    if (!isTrayPopup) return;

    let cancelled = false;
    let unlisten: (() => void) | undefined;

    listen<HabitsStats>("stats-update", (event) => {
      setStats(event.payload);
    }).then((fn) => {
      if (cancelled) fn();
      else {
        unlisten = fn;
        void emit("stats-request");
      }
    });

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [isTrayPopup]);

  // Main window pushes stats when the tray popup asks
  useEffect(() => {
    if (!isMainWindow) return;

    let cancelled = false;
    let unlisten: (() => void) | undefined;

    listen("stats-request", () => {
      void emit("stats-update", loadStats());
    }).then((fn) => {
      if (cancelled) fn();
      else unlisten = fn;
    });

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [isMainWindow]);

  // Tray popup mirrors the main window timer via broadcast events
  useEffect(() => {
    if (!isTrayPopup) return;

    let cancelled = false;
    let unlisten: (() => void) | undefined;

    listen<TimerUpdate>("timer-update", (event) => {
      setRemainingSeconds(event.payload.remainingSeconds);
      setPhase(event.payload.phase);
    }).then((fn) => {
      if (cancelled) fn();
      else {
        unlisten = fn;
        void emit("tray-popup-ready");
      }
    });

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [isTrayPopup]);

  // Main window runs the countdown and broadcasts state to the tray popup
  useEffect(() => {
    if (!isMainWindow) return;

    let remaining = TWENTY_MINUTES_SECONDS;
    let currentPhase: Phase = "long";
    let breakElapsed = 0;

    const broadcast = () => {
      const payload = {
        remainingSeconds: remaining,
        phase: currentPhase,
      };
      timerRef.current = payload;
      void emit("timer-update", payload);
    };

    timerControlRef.current = {
      startBreakImmediately: () => {
        if (currentPhase !== "long") return;
        currentPhase = "short";
        remaining = TWENTY_SECONDS;
        breakElapsed = 0;
        publishStats(recordBreak());
        setPhase("short");
        setBreakElapsedSeconds(0);
        setRemainingSeconds(remaining);
        broadcast();
      },
      snoozeLongPhase: (seconds: number) => {
        if (currentPhase !== "long") return;
        remaining += seconds;
        publishStats(recordSnooze(seconds));
        setRemainingSeconds(remaining);
        broadcast();
      },
      snoozeBreak: (seconds: number) => {
        if (currentPhase !== "short") return;
        currentPhase = "long";
        remaining = seconds;
        breakElapsed = 0;
        publishStats(recordSnooze(seconds));
        setPhase("long");
        setBreakElapsedSeconds(0);
        setRemainingSeconds(remaining);
        broadcast();
      },
      skipBreak: () => {
        if (currentPhase !== "short" || breakElapsed < SKIP_BREAK_DELAY_SECONDS) {
          return;
        }
        currentPhase = "long";
        remaining = TWENTY_MINUTES_SECONDS;
        breakElapsed = 0;
        publishStats(recordSkipBreak());
        setPhase("long");
        setBreakElapsedSeconds(0);
        setRemainingSeconds(remaining);
        broadcast();
      },
      restartTimer: () => {
        currentPhase = "long";
        remaining = TWENTY_MINUTES_SECONDS;
        breakElapsed = 0;
        setPhase("long");
        setBreakElapsedSeconds(0);
        setRemainingSeconds(remaining);
        broadcast();
      },
    };

    broadcast();

    const intervalId = window.setInterval(() => {
      if (remaining <= 0) {
        if (currentPhase === "long") {
          currentPhase = "short";
          remaining = TWENTY_SECONDS;
          breakElapsed = 0;
          playBreakStartSound();
          publishStats(recordBreak());
          setBreakElapsedSeconds(0);
        } else {
          currentPhase = "long";
          remaining = TWENTY_MINUTES_SECONDS;
          breakElapsed = 0;
          setBreakElapsedSeconds(0);
        }
        setPhase(currentPhase);
      } else {
        remaining -= 1;
        if (currentPhase === "short") {
          breakElapsed += 1;
          setBreakElapsedSeconds(breakElapsed);
        }
      }

      setRemainingSeconds(remaining);
      broadcast();
    }, 1000);

    return () => window.clearInterval(intervalId);
  }, [isMainWindow]);

  // Push the current timer to freshly opened secondary windows once they are listening
  useEffect(() => {
    if (!isMainWindow) return;

    let cancelled = false;
    const unlisteners: (() => void)[] = [];

    const pushTimer = () => {
      void emit("timer-update", timerRef.current);
    };

    const pushBreakWarning = () => {
      const { remainingSeconds: remaining, phase: currentPhase } = timerRef.current;
      if (
        currentPhase === "long" &&
        remaining <= BREAK_WARNING_SECONDS &&
        remaining > 0
      ) {
        void emit("break-warning-update", remaining);
      }
    };

    Promise.all([
      listen("tray-popup-opened", pushTimer),
      listen("tray-popup-ready", pushTimer),
      listen("break-warning-ready", pushBreakWarning),
      listen<TimerAction>("timer-action", (event) => {
        const action = event.payload;
        if (action.type === "startBreak") {
          playBreakStartSound();
          timerControlRef.current.startBreakImmediately();
        } else if (action.type === "snoozeLong") {
          timerControlRef.current.snoozeLongPhase(action.seconds);
        } else {
          timerControlRef.current.restartTimer();
        }
      }),
    ]).then((fns) => {
      if (cancelled) fns.forEach((fn) => fn());
      else unlisteners.push(...fns);
    });

    return () => {
      cancelled = true;
      unlisteners.forEach((fn) => fn());
    };
  }, [isMainWindow]);

  // Reset break warning dismissal at the start of each long phase
  useEffect(() => {
    if (!isMainWindow || remainingSeconds === null) return;

    if (phase === "long" && remainingSeconds > BREAK_WARNING_SECONDS) {
      breakWarningDismissedRef.current = false;
    }
  }, [phase, remainingSeconds, isMainWindow]);

  // Keep the break warning dismissed after the user closes it manually
  useEffect(() => {
    if (!isMainWindow) return;

    let cancelled = false;
    let unlisten: (() => void) | undefined;

    listen("break-warning-dismissed", () => {
      breakWarningDismissedRef.current = true;
      void invoke("sync_break_warning_command", {
        visible: false,
        remainingSeconds: 0,
      });
    }).then((fn) => {
      if (cancelled) fn();
      else unlisten = fn;
    });

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [isMainWindow]);

  // Show or hide the top-center break warning during the last minute of the long phase
  useEffect(() => {
    if (!isMainWindow || remainingSeconds === null) return;

    const showWarning =
      phase === "long" &&
      remainingSeconds <= BREAK_WARNING_SECONDS &&
      remainingSeconds > 0 &&
      !breakWarningDismissedRef.current;

    void invoke("sync_break_warning_command", {
      visible: showWarning,
      remainingSeconds,
    });
  }, [phase, remainingSeconds, isMainWindow]);

  // Main window: fullscreen during break; normal window during long phase
  useEffect(() => {
    if (!isMainWindow) return;

    const appWindow = getCurrentWindow();

    void appWindow.setFullscreen(phase === "short");
    void invoke("set_long_phase_active", { active: phase === "long" });
  }, [phase, isMainWindow]);

  // Settings window — opened from the gear button on main or tray
  if (isSettingsWindow) {
    return <main className="settings-window warm-surface" />;
  }

  // Top-center break warning popup — separate from the menu bar window
  if (isBreakWarning) {
    const closeBreakWarning = () => {
      void emit("break-warning-dismissed");
      void getCurrentWindow().close();
    };

    return (
      <main className="break-warning-container">
        <button
          type="button"
          className="break-warning-close"
          onClick={closeBreakWarning}
          aria-label="Close"
        >
          ×
        </button>
        <p className="break-warning-text">
          {remainingSeconds !== null
            ? `${formatTime(remainingSeconds)} until break!`
            : ""}
        </p>
      </main>
    );
  }

  // Menu bar popup — smaller mirror of the main window during the long phase
  if (isTrayPopup) {
    return (
      <WindowShell
        compact
        activeTab={activeTab}
        onTabChange={setActiveTab}
      >
        {activeTab === "timer" ? (
          <div className="timer-tab timer-tab--tray">
            <p className="timer-display timer-display--tray">
              {remainingSeconds !== null ? formatTime(remainingSeconds) : ""}
            </p>
            {phase === "long" && (
              <LongPhaseActions compact onAction={handleTimerAction} />
            )}
          </div>
        ) : (
          <StatsPanel {...stats} />
        )}
      </WindowShell>
    );
  }

  return (
    <>
      {/* Dock window — visible only during the long phase */}
      {phase === "long" && (
        <WindowShell
          compact={false}
          activeTab={activeTab}
          onTabChange={setActiveTab}
        >
          {activeTab === "timer" ? (
            <div className="timer-tab">
              <p className="timer-display">
                {formatTime(remainingSeconds ?? 0)}
              </p>
              <LongPhaseActions compact={false} onAction={handleTimerAction} />
            </div>
          ) : (
            <StatsPanel {...stats} />
          )}
        </WindowShell>
      )}

      {/* Full-screen overlay portaled to body so it covers the entire window/monitor */}
      {phase === "short" &&
        createPortal(
          <div className="short-phase-overlay" aria-live="polite">
            <div className="break-overlay-content">
              <p className="timer-display timer-display--overlay">
                {formatTime(remainingSeconds ?? 0)}
              </p>
              <div className="break-actions">
                {BREAK_SNOOZE_OPTIONS.map(({ label, seconds }) => (
                  <button
                    key={seconds}
                    type="button"
                    className="break-action-button"
                    onClick={() => timerControlRef.current.snoozeBreak(seconds)}
                  >
                    {label}
                  </button>
                ))}
                <CustomSnoozeButton
                  buttonClassName="break-action-button"
                  variant="break"
                  onSnooze={(seconds) =>
                    timerControlRef.current.snoozeBreak(seconds)
                  }
                />
                <button
                  type="button"
                  className="break-action-button break-action-button--skip"
                  disabled={breakElapsedSeconds < SKIP_BREAK_DELAY_SECONDS}
                  onClick={() => timerControlRef.current.skipBreak()}
                >
                  Skip break
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

export default App;
