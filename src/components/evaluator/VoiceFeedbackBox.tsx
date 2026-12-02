"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Mic, MicOff } from "lucide-react";

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface VoiceFeedbackBoxProps {
  value: string;
  onChange: (nextValue: string) => void;
  disabled?: boolean;
}

const emptySubscribe = () => () => {};

function hasBrowserSpeechApi(): boolean {
  const win = window as unknown as {
    SpeechRecognition?: unknown;
    webkitSpeechRecognition?: unknown;
  };
  return Boolean(win.SpeechRecognition || win.webkitSpeechRecognition);
}

/**
 * Feedback textarea with English-only Web Speech API live dictation, Turn Off Mic control, and typing fallback.
 */
export function VoiceFeedbackBox({
  value,
  onChange,
  disabled = false,
}: VoiceFeedbackBoxProps) {
  const speechSupported = useSyncExternalStore(
    emptySubscribe,
    hasBrowserSpeechApi,
    () => false
  );
  const [listening, setListening] = useState(false);
  const [interimText, setInterimText] = useState("");
  const [speechStatus, setSpeechStatus] = useState<string | null>(null);
  const [speechError, setSpeechError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const latestValueRef = useRef(value);
  const sessionBaseRef = useRef("");
  const sessionTranscriptRef = useRef("");
  const wantListeningRef = useRef(false);
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    latestValueRef.current = value;
  }, [value]);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const stopMicCleanly = () => {
    wantListeningRef.current = false;
    setListening(false);
    setInterimText("");
    setSpeechStatus(null);
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore stop errors if already stopped
    }
  };

  useEffect(() => {
    if (disabled && listening) {
      wantListeningRef.current = false;
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore
      }
    }
  }, [disabled, listening]);

  useEffect(() => {
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };

    const RecognitionCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!RecognitionCtor) return;

    const recognition = new RecognitionCtor();
    recognition.lang = "en-US";
    recognition.continuous = true;
    recognition.interimResults = true;

    recognition.onresult = (event) => {
      let finalPart = "";
      let interimPart = "";

      for (let i = 0; i < event.results.length; i += 1) {
        const result = event.results[i];
        const piece = result[0]?.transcript ?? "";
        if (result.isFinal) {
          finalPart += piece;
        } else {
          interimPart += piece;
        }
      }

      const combinedSession = `${finalPart} ${interimPart}`.replace(/\s+/g, " ").trim();
      sessionTranscriptRef.current = combinedSession;
      setInterimText(interimPart.trim());

      const base = sessionBaseRef.current.trim();
      const nextText = [base, combinedSession].filter(Boolean).join(" ");
      latestValueRef.current = nextText;
      onChangeRef.current(nextText);
    };

    recognition.onerror = (event) => {
      if (event.error === "no-speech") {
        setSpeechError(
          "No voice detected yet — check your microphone input or speak closer, then click Turn Off Mic when done."
        );
        return;
      }

      wantListeningRef.current = false;
      setListening(false);
      setInterimText("");
      setSpeechStatus(null);

      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        setSpeechError(
          "Microphone permission was blocked. Allow mic access in your browser address bar, or type feedback manually."
        );
      } else if (event.error === "network") {
        setSpeechError(
          "Browser speech service could not connect (common in some browsers like Brave/offline mode). Try Google Chrome or Microsoft Edge, or type below."
        );
      } else if (event.error === "audio-capture") {
        setSpeechError(
          "No working microphone was found on this device. Please type feedback below."
        );
      } else {
        setSpeechError(`Voice dictation stopped (${event.error}). Typing still works.`);
      }
    };

    recognition.onend = () => {
      if (wantListeningRef.current) {
        // Lock in everything captured so far before Chrome auto-restarts continuous mode
        sessionBaseRef.current = latestValueRef.current.trim();
        sessionTranscriptRef.current = "";
        try {
          recognition.start();
          return;
        } catch {
          wantListeningRef.current = false;
        }
      }
      setListening(false);
      setInterimText("");
      setSpeechStatus(null);
    };

    recognitionRef.current = recognition;

    return () => {
      wantListeningRef.current = false;
      try {
        recognition.stop();
      } catch {
        // Ignore cleanup errors
      }
    };
  }, []);

  const handleStartMic = () => {
    if (disabled) return;
    setSpeechError(null);
    const recognition = recognitionRef.current;
    if (!recognition) return;

    sessionBaseRef.current = latestValueRef.current.trim();
    sessionTranscriptRef.current = "";
    wantListeningRef.current = true;

    try {
      recognition.start();
      setListening(true);
      setSpeechStatus("Mic is ON — speak in English. Words appear directly in the box below.");
    } catch {
      wantListeningRef.current = false;
      setListening(false);
      setSpeechError("Could not start microphone. Please try again or type manually.");
    }
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label
          htmlFor="evaluator-feedback"
          className="text-sm font-semibold text-slate-900 dark:text-white"
        >
          Written / Spoken Feedback (English)
        </label>

        {!disabled && (
          speechSupported ? (
            listening ? (
              <button
                type="button"
                onClick={stopMicCleanly}
                className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-red-700"
              >
                <MicOff className="h-4 w-4" />
                Turn Off Mic (Done)
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStartMic}
                className="inline-flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
              >
                <Mic className="h-4 w-4" />
                Start Mic (English)
              </button>
            )
          ) : (
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Voice dictation requires Chrome or Edge — type below
            </span>
          )
        )}
      </div>

      {listening && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-200">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 animate-ping rounded-full bg-red-600" />
            <span>
              {speechStatus}
              {interimText ? ` (hearing: "${interimText}")` : ""}
            </span>
          </div>
          <button
            type="button"
            onClick={stopMicCleanly}
            className="rounded-lg bg-red-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-800"
          >
            Off Mic
          </button>
        </div>
      )}

      {speechError && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
          {speechError}
        </p>
      )}

      <textarea
        id="evaluator-feedback"
        rows={5}
        disabled={disabled}
        value={value}
        onChange={(e) => {
          if (listening) {
            // If user edits manually while mic is on, reset base cleanly
            sessionBaseRef.current = e.target.value;
          }
          onChange(e.target.value);
        }}
        placeholder={
          disabled
            ? "Evaluation submitted — feedback is locked."
            : "Click 'Start Mic (English)' and speak, or type your feedback here..."
        }
        className="w-full rounded-xl border border-slate-300 bg-white p-3.5 text-sm leading-relaxed text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-600 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:disabled:bg-slate-900 dark:disabled:text-slate-400"
      />
    </div>
  );
}
