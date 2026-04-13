import {
  useState, useRef, useCallback, useEffect,
  CSSProperties, FC, ReactNode,
} from "react";
import { invoke } from "@tauri-apps/api/tauri";
import { appWindow } from "@tauri-apps/api/window";

// ─── Types ────────────────────────────────────────────────────────────────────

type PaddingMode = "OAEP_SHA256" | "OAEP_SHA1" | "PKCS1V15";
type AppTab      = "decrypt" | "encrypt";

interface DecryptRequest {
  encryptedJson:  string;
  privateKeyPem:  string;
  padding:        PaddingMode;
}
interface DecryptResult {
  success: boolean;
  data:    string;
  raw:     string;
}
interface EncryptRequest {
  payloadJson:   string;
  publicKeyPem:  string;
  padding:       PaddingMode;
}
interface EncryptResult {
  success:  boolean;
  envelope: string;
}

interface WinBtnProps {
  onClick:     () => void;
  label:       string;
  hoverBg?:    string;
  hoverColor?: string;
  children:    ReactNode;
}
interface BtnProps {
  ghost?:    boolean;
  onClick?:  (e: React.MouseEvent) => void;
  style?:    CSSProperties;
  children:  ReactNode;
  disabled?: boolean;
}
interface BadgeProps  { children: ReactNode; style?: CSSProperties; }
interface ErrBoxProps { children: ReactNode; style?: CSSProperties; }

// ─── JSON syntax highlight ────────────────────────────────────────────────────

function highlightJson(str: string): string {
  return str
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(
      /("(\\u[a-zA-Z0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+-]?\d+)?)/g,
      (m) => {
        let cls = "json-num";
        if (/^"/.test(m))       cls = /:$/.test(m) ? "json-key" : "json-str";
        else if (/true|false/.test(m)) cls = "json-bool";
        else if (/null/.test(m))       cls = "json-null";
        return `<span class="${cls}">${m}</span>`;
      }
    );
}

// ─── Icons ────────────────────────────────────────────────────────────────────

const Icon = {
  Lock: () => (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>
    </svg>
  ),
  Unlock: () => (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/>
    </svg>
  ),
  ShieldLock: () => (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
      <rect width="6" height="5" x="9" y="11" rx="1"/>
      <path d="M12 11V9a2 2 0 0 1 2-2"/>
    </svg>
  ),
  File: () => (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>
    </svg>
  ),
  Copy: () => (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>
    </svg>
  ),
  Check: () => (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="20 6 9 17 4 12"/>
    </svg>
  ),
  Trash: () => (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>
    </svg>
  ),
  Format: () => (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 10H3"/><path d="M21 6H3"/><path d="M21 14H3"/><path d="M21 18H3"/>
    </svg>
  ),
  Chevron: ({ open }: { open: boolean }) => (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      style={{ transform: open ? "rotate(180deg)" : "rotate(0deg)", transition: "0.2s" }}>
      <polyline points="6 9 12 15 18 9"/>
    </svg>
  ),
};

// ─── Mini components ──────────────────────────────────────────────────────────

const Label: FC<{ children: ReactNode }> = ({ children }) => (
  <div style={{ fontSize: 11, fontWeight: 500, color: "var(--t2)", marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.07em", fontFamily: "var(--mono)" }}>
    {children}
  </div>
);

const Hr: FC = () => <div style={{ height: 1, background: "var(--border)", margin: "2px 0" }} />;

const Badge: FC<BadgeProps> = ({ children, style }) => (
  <span style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "2px 8px", borderRadius: 20, fontSize: 10, background: "rgba(0,212,170,0.08)", color: "var(--accent)", border: "1px solid rgba(0,212,170,0.18)", fontFamily: "var(--mono)", ...style }}>
    {children}
  </span>
);

const ErrBox: FC<ErrBoxProps> = ({ children, style }) => (
  <div style={{ padding: "10px 12px", borderRadius: "var(--r)", background: "rgba(255,77,109,0.08)", border: "1px solid rgba(255,77,109,0.22)", color: "var(--accent-err)", fontFamily: "var(--mono)", fontSize: 12, lineHeight: 1.65, animation: "fadeIn 0.2s ease", ...style }}>
    {children}
  </div>
);

const Btn: FC<BtnProps> = ({ ghost, onClick, style, children, disabled }) => (
  <button className={ghost ? "btn-ghost" : ""} onClick={onClick} disabled={disabled}
    style={{ background: "none", border: "none", cursor: disabled ? "not-allowed" : "pointer", color: "var(--t2)", display: "inline-flex", alignItems: "center", gap: 5, padding: "4px 8px", borderRadius: "var(--r)", fontSize: 11, fontFamily: "var(--mono)", transition: "all var(--tr)", ...style }}>
    {children}
  </button>
);

const Spinner: FC = () => (
  <span style={{ width: 14, height: 14, border: "2px solid rgba(10,12,15,0.3)", borderTop: "2px solid #0a0c0f", borderRadius: "50%", animation: "spin 0.7s linear infinite", display: "inline-block" }} />
);

const Pill: FC<{ color: string; bg: string; border: string; children: ReactNode }> = ({ color, bg, border, children }) => (
  <span data-tauri-drag-region style={{ padding: "1px 8px", borderRadius: 20, fontSize: 10, background: bg, color, border: `1px solid ${border}`, fontFamily: "var(--mono)", letterSpacing: "0.04em" }}>
    {children}
  </span>
);

// ─── Key file picker (reused for both public & private) ───────────────────────

interface KeyPickerProps {
  label:         string;
  keyPem:        string;
  setKeyPem:     (v: string) => void;
  fileName:      string;
  setFileName:   (v: string) => void;
  placeholder:   string;
}

const KeyPicker: FC<KeyPickerProps> = ({ label, keyPem, setKeyPem, fileName, setFileName, placeholder }) => {
  const fileRef                     = useRef<HTMLInputElement>(null);
  const [showPaste, setShowPaste]   = useState(false);
  const hasKey                      = keyPem.trim().length > 0;

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = (ev) => { setKeyPem((ev.target?.result as string) ?? ""); setShowPaste(false); };
    reader.readAsText(file);
  };

  const clear = () => {
    setKeyPem(""); setFileName(""); setShowPaste(false);
    if (fileRef.current) fileRef.current.value = "";
  };

  return (
    <div>
      <Label>{label}</Label>
      <div className="key-area"
        style={{ border: "1px dashed var(--border-act)", borderRadius: "var(--r)", padding: "10px 12px", cursor: "pointer", background: "var(--bg-input)", display: "flex", alignItems: "center", gap: 8 }}
        onClick={() => fileRef.current?.click()}>
        <Icon.File />
        {fileName
          ? <span style={{ fontFamily: "var(--mono)", fontSize: 12, color: "var(--accent)", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>📄 {fileName}</span>
          : <span style={{ fontFamily: "var(--mono)", fontSize: 12, color: "var(--t3)", flex: 1 }}>Click to select .pem / .key file…</span>
        }
        {hasKey && <Btn ghost onClick={(e) => { e.stopPropagation(); clear(); }}><Icon.Trash /></Btn>}
      </div>
      <input type="file" ref={fileRef} style={{ display: "none" }} accept=".pem,.key,.txt,.pub" onChange={handleFile} />

      <Btn ghost style={{ marginTop: 7, fontSize: 11 }} onClick={() => setShowPaste(v => !v)}>
        <Icon.Chevron open={showPaste} /> {showPaste ? "Hide" : "Or paste"} PEM content
      </Btn>

      {showPaste && (
        <textarea
          style={{ width: "100%", minHeight: 100, marginTop: 8, background: "var(--bg-input)", color: "var(--t1)", border: "1px solid var(--border)", borderRadius: "var(--r)", padding: "10px 12px", fontFamily: "var(--mono)", fontSize: 11, lineHeight: 1.6, resize: "vertical", outline: "none" }}
          placeholder={placeholder}
          value={keyPem}
          onChange={(e) => { setKeyPem(e.target.value); setFileName(""); }}
          spellCheck={false}
        />
      )}
      {hasKey && !showPaste && <Badge style={{ marginTop: 8, display: "inline-flex" }}><Icon.Check /> Key loaded</Badge>}
    </div>
  );
};

// ─── Padding selector (shared) ────────────────────────────────────────────────

const PaddingSelect: FC<{ value: PaddingMode; onChange: (v: PaddingMode) => void }> = ({ value, onChange }) => (
  <div>
    <Label>RSA Padding Mode</Label>
    <select
      style={{ width: "100%", background: "var(--bg-input)", color: "var(--t1)", border: "1px solid var(--border)", borderRadius: "var(--r)", padding: "8px 10px", fontFamily: "var(--mono)", fontSize: 12, cursor: "pointer" }}
      value={value}
      onChange={(e) => onChange(e.target.value as PaddingMode)}
    >
      <option value="OAEP_SHA256">OAEP-SHA256 — Go crypto/rsa EncryptOAEP (recommended)</option>
      <option value="OAEP_SHA1">OAEP-SHA1   — Java JCE OAEPWithSHA-1AndMGF1Padding</option>
      <option value="PKCS1V15">PKCS1 v1.5  — Legacy Node.js / OpenSSL</option>
    </select>
  </div>
);

// ─── Output panel (shared) ────────────────────────────────────────────────────

interface OutputPanelProps {
  title:        string;
  icon:         ReactNode;
  result:       string | null;
  error:        string;
  emptyTitle:   string;
  emptyHint:    string;
  legendLines:  Array<{ key: string; desc: string }>;
}

const OutputPanel: FC<OutputPanelProps> = ({ title, icon, result, error, emptyTitle, emptyHint, legendLines }) => {
  const [copied, setCopied] = useState(false);

  const copy = () => {
    if (!result) return;
    navigator.clipboard.writeText(result).then(() => {
      setCopied(true); setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", background: "var(--bg-panel)", overflow: "hidden" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "9px 14px", borderBottom: "1px solid var(--border)", background: "var(--bg-card)", flexShrink: 0 }}>
        <span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, fontWeight: 500, color: "var(--t2)", textTransform: "uppercase", letterSpacing: "0.08em", fontFamily: "var(--mono)" }}>
          {icon} {title}
        </span>
        {result && (
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <Badge><Icon.Check /> Success</Badge>
            <Btn ghost onClick={copy}>
              {copied ? <><Icon.Check /> Copied!</> : <><Icon.Copy /> Copy</>}
            </Btn>
          </div>
        )}
      </div>

      <div style={{ flex: 1, padding: 14, display: "flex", flexDirection: "column", gap: 12, overflow: "auto" }}>
        {error && (
          <ErrBox><strong>⚠ Error</strong><br /><span style={{ opacity: 0.9 }}>{error}</span></ErrBox>
        )}

        {result ? (
          <div style={{ flex: 1, overflow: "auto", padding: 12, background: "var(--bg-input)", borderRadius: "var(--r)", border: "1px solid var(--border)", animation: "fadeIn 0.2s ease" }}>
            <pre style={{ fontFamily: "var(--mono)", fontSize: 12, lineHeight: 1.75, color: "var(--t1)", margin: 0, whiteSpace: "pre-wrap", wordBreak: "break-all" }}
              dangerouslySetInnerHTML={{ __html: highlightJson(result) }} />
          </div>
        ) : !error ? (
          <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 12, color: "var(--t3)", fontFamily: "var(--mono)", fontSize: 12, padding: "40px 20px", textAlign: "center" }}>
            <svg width="52" height="52" viewBox="0 0 24 24" fill="none" stroke="var(--border-act)" strokeWidth="0.9">
              <rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>
              <circle cx="12" cy="16" r="1.5" fill="var(--border-act)"/>
            </svg>
            <div style={{ color: "var(--t2)", fontSize: 13 }}>{emptyTitle}</div>
            <div style={{ fontSize: 11, maxWidth: 260, lineHeight: 1.8, color: "var(--t3)" }}>{emptyHint}</div>
          </div>
        ) : null}

        {!result && (
          <div style={{ padding: 14, borderRadius: "var(--r)", border: "1px solid var(--border)", background: "var(--bg-card)", fontFamily: "var(--mono)", fontSize: 11, lineHeight: 2, color: "var(--t2)" }}>
            <div style={{ color: "var(--accent)", marginBottom: 8, fontWeight: 600 }}>// flow</div>
            {legendLines.map(({ key, desc }) => (
              <div key={key}><span style={{ color: "#7dd3fc" }}>{key}</span>{desc}</div>
            ))}
            <div style={{ marginTop: 8, color: "var(--t3)", fontSize: 10 }}>All crypto runs in Rust locally. Zero network.</div>
          </div>
        )}
      </div>
    </div>
  );
};

// ─── Window control button ────────────────────────────────────────────────────

const WinBtn: FC<WinBtnProps> = ({ onClick, label, hoverBg = "#1a2030", hoverColor, children }) => {
  const [hov, setHov] = useState(false);
  return (
    <button aria-label={label} onClick={onClick}
      onMouseEnter={() => setHov(true)} onMouseLeave={() => setHov(false)}
      style={{ width: 46, height: 42, display: "flex", alignItems: "center", justifyContent: "center", background: hov ? hoverBg : "transparent", border: "none", cursor: "pointer", color: hov && hoverColor ? hoverColor : "#8896a8", transition: "background 0.15s, color 0.15s" }}>
      {children}
    </button>
  );
};

// ─── Title bar ────────────────────────────────────────────────────────────────

const TitleBar: FC = () => {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    invoke<boolean>("is_maximized").then(setMaximized).catch(() => {});
    let unlisten: (() => void) | null = null;
    appWindow.onResized(() => {
      invoke<boolean>("is_maximized").then(setMaximized).catch(() => {});
    }).then((fn) => { unlisten = fn; });
    return () => { unlisten?.(); };
  }, []);

  return (
    <div data-tauri-drag-region style={{ height: 42, display: "flex", alignItems: "center", justifyContent: "space-between", background: "#080a0d", borderBottom: "1px solid #1a2030", flexShrink: 0, userSelect: "none", paddingLeft: 16 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }} data-tauri-drag-region>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#00d4aa" strokeWidth="1.8" data-tauri-drag-region>
          <rect x="3" y="11" width="18" height="11" rx="2"/>
          <path d="M7 11V7a5 5 0 0 1 10 0v4"/>
          <circle cx="12" cy="16" r="1" fill="#00d4aa"/>
        </svg>
        <span data-tauri-drag-region style={{ fontFamily: "var(--mono)", fontSize: 12, fontWeight: 600, color: "#00d4aa", letterSpacing: "0.1em" }}>
          PAYLOAD DECRYPTOR
        </span>
        <Pill color="#00d4aa" bg="rgba(0,212,170,0.08)" border="rgba(0,212,170,0.18)">RSA + AES-256-GCM</Pill>
        <Pill color="#f7c948"  bg="rgba(247,201,72,0.07)" border="rgba(247,201,72,0.18)">🔒 Offline</Pill>
      </div>
      <div style={{ display: "flex" }}>
        <WinBtn onClick={() => invoke("minimize_window")} label="Minimize">
          <svg width="11" height="2" viewBox="0 0 11 2"><rect width="11" height="1.5" fill="currentColor" rx="0.75"/></svg>
        </WinBtn>
        <WinBtn onClick={() => invoke("maximize_window").then(() => invoke<boolean>("is_maximized").then(setMaximized))} label="Maximize">
          {maximized
            ? <svg width="11" height="11" viewBox="0 0 11 11" fill="none" stroke="currentColor" strokeWidth="1.2"><rect x="2.5" y="0.5" width="8" height="8" rx="0.5"/><path d="M0.5 2.5v8a.5.5 0 0 0 .5.5h8"/></svg>
            : <svg width="11" height="11" viewBox="0 0 11 11" fill="none" stroke="currentColor" strokeWidth="1.2"><rect x="0.5" y="0.5" width="10" height="10" rx="0.5"/></svg>
          }
        </WinBtn>
        <WinBtn onClick={() => invoke("close_window")} label="Close" hoverBg="#ff4d6d" hoverColor="#fff">
          <svg width="11" height="11" viewBox="0 0 11 11" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
            <line x1="1" y1="1" x2="10" y2="10"/><line x1="10" y1="1" x2="1" y2="10"/>
          </svg>
        </WinBtn>
      </div>
    </div>
  );
};

// ─── Tab bar ──────────────────────────────────────────────────────────────────

const TabBar: FC<{ active: AppTab; onChange: (t: AppTab) => void }> = ({ active, onChange }) => (
  <div style={{ display: "flex", borderBottom: "1px solid var(--border)", background: "var(--bg-card)", flexShrink: 0 }}>
    {(["decrypt", "encrypt"] as AppTab[]).map((tab) => {
      const isActive = active === tab;
      return (
        <button key={tab} onClick={() => onChange(tab)}
          style={{
            padding: "10px 22px", border: "none", cursor: "pointer",
            background: "transparent",
            color: isActive ? "var(--accent)" : "var(--t3)",
            fontFamily: "var(--mono)", fontSize: 12, fontWeight: isActive ? 600 : 400,
            letterSpacing: "0.07em", textTransform: "uppercase",
            borderBottom: isActive ? "2px solid var(--accent)" : "2px solid transparent",
            marginBottom: -1,
            transition: "all 0.15s",
            display: "flex", alignItems: "center", gap: 7,
          }}>
          {tab === "decrypt" ? <Icon.Unlock /> : <Icon.ShieldLock />}
          {tab}
        </button>
      );
    })}
  </div>
);

// ─── Decrypt panel ────────────────────────────────────────────────────────────

const DecryptPanel: FC = () => {
  const [jsonInput, setJsonInput]   = useState("");
  const [keyPem, setKeyPem]         = useState("");
  const [fileName, setFileName]     = useState("");
  const [padding, setPadding]       = useState<PaddingMode>("OAEP_SHA256");
  const [result, setResult]         = useState<DecryptResult | null>(null);
  const [error, setError]           = useState("");
  const [loading, setLoading]       = useState(false);
  const [jsonError, setJsonError]   = useState("");

  const ENVELOPE_KEYS = ["key", "payload", "iv", "tag"] as const;

  const formatJson = useCallback(() => {
    try { setJsonInput(JSON.stringify(JSON.parse(jsonInput), null, 2)); setJsonError(""); }
    catch (e) { setJsonError("Invalid JSON — " + (e as Error).message); }
  }, [jsonInput]);

  const validateEnvelope = useCallback((): string | null => {
    try {
      const p = JSON.parse(jsonInput) as Record<string, unknown>;
      const missing = ENVELOPE_KEYS.filter(k => !p[k]);
      return missing.length ? `Missing fields: ${missing.join(", ")}` : null;
    } catch { return "Not valid JSON"; }
  }, [jsonInput]);

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => setJsonInput((ev.target?.result as string) ?? "");
    reader.readAsText(file);
  };

  const run = async () => {
    setError(""); setResult(null); setJsonError("");
    const envErr = validateEnvelope();
    if (envErr) { setError("Envelope error: " + envErr); return; }
    if (!keyPem.trim()) { setError("Please load a private key."); return; }
    setLoading(true);
    try {
      const res = await invoke<DecryptResult>("decrypt_payload", {
        req: { encryptedJson: jsonInput, privateKeyPem: keyPem, padding } satisfies DecryptRequest,
      });
      setResult(res);
    } catch (err) { setError(String(err)); }
    finally { setLoading(false); }
  };

  const hasInput   = jsonInput.trim().length > 0;
  const envelopeOk = hasInput && validateEnvelope() === null;
  const canRun     = hasInput && keyPem.trim().length > 0 && !loading;

  return (
    <div style={{ flex: 1, display: "grid", gridTemplateColumns: "1fr 1fr", overflow: "hidden" }}>
      {/* Input */}
      <div style={{ display: "flex", flexDirection: "column", borderRight: "1px solid var(--border)", background: "var(--bg-panel)", overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "9px 14px", borderBottom: "1px solid var(--border)", background: "var(--bg-card)", flexShrink: 0 }}>
          <span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, fontWeight: 500, color: "var(--t2)", textTransform: "uppercase", letterSpacing: "0.08em", fontFamily: "var(--mono)" }}>
            <Icon.Lock /> Encrypted Input
          </span>
          <div style={{ display: "flex", gap: 4 }}>
            {hasInput && <>
              <Btn ghost onClick={formatJson}><Icon.Format /> Format</Btn>
              <Btn ghost onClick={() => { setJsonInput(""); setJsonError(""); setResult(null); setError(""); }}>
                <Icon.Trash /> Clear
              </Btn>
            </>}
          </div>
        </div>

        <div style={{ flex: 1, padding: 14, display: "flex", flexDirection: "column", gap: 12, overflow: "auto" }}>
          <div style={{ display: "flex", flexDirection: "column", minHeight: 180 }}>
            <Label>Encrypted Envelope JSON</Label>
            <textarea
              style={{ flex: 1, minHeight: 180, background: "var(--bg-input)", color: "var(--t1)", border: "1px solid var(--border)", borderRadius: "var(--r)", padding: "10px 12px", fontFamily: "var(--mono)", fontSize: 12, lineHeight: 1.65, resize: "vertical", outline: "none" }}
              placeholder={'{\n  "key": "...",\n  "payload": "...",\n  "iv": "...",\n  "tag": "..."\n}'}
              value={jsonInput}
              onChange={e => { setJsonInput(e.target.value); setJsonError(""); setResult(null); }}
              spellCheck={false}
              onDrop={onDrop}
              onDragOver={e => e.preventDefault()}
            />
            {jsonError && <ErrBox style={{ marginTop: 6 }}>{jsonError}</ErrBox>}
            {envelopeOk && (
              <div style={{ display: "flex", gap: 5, marginTop: 6, flexWrap: "wrap" }}>
                {ENVELOPE_KEYS.map(k => <Badge key={k}><Icon.Check /> {k}</Badge>)}
              </div>
            )}
          </div>

          <Hr />

          <KeyPicker
            label="RSA Private Key"
            keyPem={keyPem} setKeyPem={setKeyPem}
            fileName={fileName} setFileName={setFileName}
            placeholder={"-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA...\n-----END RSA PRIVATE KEY-----"}
          />

          <Hr />
          <PaddingSelect value={padding} onChange={setPadding} />

          <button className="btn-pri" disabled={!canRun} onClick={run}
            style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: "10px 20px", borderRadius: "var(--r)", background: "var(--accent)", color: "#0a0c0f", border: "none", cursor: "pointer", fontFamily: "var(--mono)", fontSize: 13, fontWeight: 600, letterSpacing: "0.04em", width: "100%" }}>
            {loading ? <><Spinner /> Decrypting…</> : <><Icon.Unlock /> Decrypt Payload</>}
          </button>
        </div>
      </div>

      {/* Output */}
      <OutputPanel
        title="Decrypted Output" icon={<Icon.Unlock />}
        result={result?.data ?? null} error={error}
        emptyTitle="Decrypted payload will appear here"
        emptyHint={"Paste the encrypted envelope →\nload your RSA private key → click Decrypt"}
        legendLines={[
          { key: "key",     desc: "     → RSA decrypt      → AES-256 session key" },
          { key: "iv",      desc: "      → 12-byte nonce    → GCM nonce" },
          { key: "tag",     desc: "     → 16-byte tag      → GCM auth verify" },
          { key: "payload", desc: "  → AES-256-GCM dec  → JSON plaintext" },
        ]}
      />
    </div>
  );
};

// ─── Encrypt panel ────────────────────────────────────────────────────────────

const EncryptPanel: FC = () => {
  const [jsonInput, setJsonInput]   = useState("");
  const [keyPem, setKeyPem]         = useState("");
  const [fileName, setFileName]     = useState("");
  const [padding, setPadding]       = useState<PaddingMode>("OAEP_SHA256");
  const [result, setResult]         = useState<EncryptResult | null>(null);
  const [error, setError]           = useState("");
  const [loading, setLoading]       = useState(false);
  const [jsonError, setJsonError]   = useState("");

  const formatJson = useCallback(() => {
    try { setJsonInput(JSON.stringify(JSON.parse(jsonInput), null, 2)); setJsonError(""); }
    catch (e) { setJsonError("Invalid JSON — " + (e as Error).message); }
  }, [jsonInput]);

  const validateJson = useCallback((): string | null => {
    if (!jsonInput.trim()) return "Payload is empty";
    try { JSON.parse(jsonInput); return null; }
    catch (e) { return "Invalid JSON: " + (e as Error).message; }
  }, [jsonInput]);

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => setJsonInput((ev.target?.result as string) ?? "");
    reader.readAsText(file);
  };

  const run = async () => {
    setError(""); setResult(null); setJsonError("");
    const jsonErr = validateJson();
    if (jsonErr) { setJsonError(jsonErr); return; }
    if (!keyPem.trim()) { setError("Please load a public key."); return; }
    setLoading(true);
    try {
      const res = await invoke<EncryptResult>("encrypt_payload", {
        req: { payloadJson: jsonInput, publicKeyPem: keyPem, padding } satisfies EncryptRequest,
      });
      setResult(res);
    } catch (err) { setError(String(err)); }
    finally { setLoading(false); }
  };

  const hasInput = jsonInput.trim().length > 0;
  const isValid  = hasInput && validateJson() === null;
  const canRun   = isValid && keyPem.trim().length > 0 && !loading;

  return (
    <div style={{ flex: 1, display: "grid", gridTemplateColumns: "1fr 1fr", overflow: "hidden" }}>
      {/* Input */}
      <div style={{ display: "flex", flexDirection: "column", borderRight: "1px solid var(--border)", background: "var(--bg-panel)", overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "9px 14px", borderBottom: "1px solid var(--border)", background: "var(--bg-card)", flexShrink: 0 }}>
          <span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, fontWeight: 500, color: "var(--t2)", textTransform: "uppercase", letterSpacing: "0.08em", fontFamily: "var(--mono)" }}>
            <Icon.ShieldLock /> Plaintext Input
          </span>
          <div style={{ display: "flex", gap: 4 }}>
            {hasInput && <>
              <Btn ghost onClick={formatJson}><Icon.Format /> Format</Btn>
              <Btn ghost onClick={() => { setJsonInput(""); setJsonError(""); setResult(null); setError(""); }}>
                <Icon.Trash /> Clear
              </Btn>
            </>}
          </div>
        </div>

        <div style={{ flex: 1, padding: 14, display: "flex", flexDirection: "column", gap: 12, overflow: "auto" }}>
          <div style={{ display: "flex", flexDirection: "column", minHeight: 180 }}>
            <Label>Request Payload JSON</Label>
            <textarea
              style={{ flex: 1, minHeight: 180, background: "var(--bg-input)", color: "var(--t1)", border: "1px solid var(--border)", borderRadius: "var(--r)", padding: "10px 12px", fontFamily: "var(--mono)", fontSize: 12, lineHeight: 1.65, resize: "vertical", outline: "none" }}
              placeholder={'{\n  "userId": "abc123",\n  "action": "transfer",\n  "amount": 100\n}'}
              value={jsonInput}
              onChange={e => { setJsonInput(e.target.value); setJsonError(""); setResult(null); }}
              spellCheck={false}
              onDrop={onDrop}
              onDragOver={e => e.preventDefault()}
            />
            {jsonError && <ErrBox style={{ marginTop: 6 }}>{jsonError}</ErrBox>}
            {isValid && (
              <Badge style={{ marginTop: 6, display: "inline-flex" }}><Icon.Check /> Valid JSON</Badge>
            )}
          </div>

          <Hr />

          <KeyPicker
            label="RSA Public Key"
            keyPem={keyPem} setKeyPem={setKeyPem}
            fileName={fileName} setFileName={setFileName}
            placeholder={"-----BEGIN PUBLIC KEY-----\nMIIBIjANBgkqhkiG9w0BAQEFAAOC...\n-----END PUBLIC KEY-----"}
          />

          <Hr />
          <PaddingSelect value={padding} onChange={setPadding} />

          {/* Note about non-determinism */}
          <div style={{ fontSize: 11, color: "var(--t3)", fontFamily: "var(--mono)", lineHeight: 1.7, padding: "8px 10px", borderRadius: "var(--r)", border: "1px solid var(--border)", background: "var(--bg-card)" }}>
            <span style={{ color: "var(--accent-warn)" }}>ℹ</span> Each encryption produces a different ciphertext — a fresh random AES key and IV are generated every time. This is correct cryptographic behaviour.
          </div>

          <button className="btn-pri" disabled={!canRun} onClick={run}
            style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: "10px 20px", borderRadius: "var(--r)", background: "#6366f1", color: "#fff", border: "none", cursor: "pointer", fontFamily: "var(--mono)", fontSize: 13, fontWeight: 600, letterSpacing: "0.04em", width: "100%" }}>
            {loading ? <><Spinner /> Encrypting…</> : <><Icon.ShieldLock /> Encrypt Payload</>}
          </button>
        </div>
      </div>

      {/* Output */}
      <OutputPanel
        title="Encrypted Envelope" icon={<Icon.ShieldLock />}
        result={result?.envelope ?? null} error={error}
        emptyTitle="Encrypted envelope will appear here"
        emptyHint={"Paste your JSON payload →\nload your RSA public key → click Encrypt"}
        legendLines={[
          { key: "payload",  desc: "  → AES-256-GCM enc  → ciphertext" },
          { key: "key",      desc: "     → RSA encrypt      → encrypted AES key" },
          { key: "iv",       desc: "      → random 12 bytes  → GCM nonce" },
          { key: "tag",      desc: "     → random 16 bytes  → GCM auth tag" },
        ]}
      />
    </div>
  );
};

// ─── Root App ─────────────────────────────────────────────────────────────────

const App: FC = () => {
  const [tab, setTab] = useState<AppTab>("decrypt");

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@300;400;500;600&family=IBM+Plex+Sans:wght@300;400;500;600&display=swap');
        *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
        :root {
          --bg-base:    #0a0c0f; --bg-panel:  #0f1318; --bg-card:   #141820;
          --bg-input:   #0d1117; --bg-hover:  #1a2030;
          --border:     #1e2535; --border-act:#2d3f5a;
          --accent:     #00d4aa; --accent-dim:#00a882; --accent-err:#ff4d6d; --accent-warn:#f7c948;
          --t1: #e2e8f0; --t2: #8896a8; --t3: #4a5568;
          --mono: 'JetBrains Mono', monospace; --sans: 'IBM Plex Sans', sans-serif;
          --r: 6px; --tr: 0.16s ease;
        }
        html, body, #root { height: 100%; background: var(--bg-base); color: var(--t1); font-family: var(--sans); font-size: 14px; -webkit-font-smoothing: antialiased; overflow: hidden; }
        ::-webkit-scrollbar { width: 5px; height: 5px; }
        ::-webkit-scrollbar-track { background: transparent; }
        ::-webkit-scrollbar-thumb { background: var(--border-act); border-radius: 3px; }
        textarea, select { transition: border-color var(--tr); }
        textarea:focus, select:focus { outline: none; border-color: var(--accent) !important; }
        textarea:hover,  select:hover { border-color: var(--border-act) !important; }
        .key-area:hover { border-color: var(--accent) !important; background: var(--bg-hover) !important; }
        .btn-pri { transition: all var(--tr); }
        .btn-pri:hover:not(:disabled) { filter: brightness(1.1); transform: translateY(-1px); box-shadow: 0 4px 18px rgba(0,212,170,0.25); }
        .btn-pri:active:not(:disabled) { transform: translateY(0); }
        .btn-pri:disabled { opacity: 0.38; cursor: not-allowed; }
        .btn-ghost { transition: all var(--tr); }
        .btn-ghost:hover { color: var(--t1) !important; background: var(--bg-hover) !important; }
        .json-key { color: #7dd3fc; } .json-str { color: #86efac; }
        .json-num { color: #fbbf24; } .json-bool { color: #c084fc; } .json-null { color: #f87171; }
        @keyframes fadeIn { from { opacity:0; transform:translateY(5px); } to { opacity:1; transform:translateY(0); } }
        @keyframes spin   { to { transform: rotate(360deg); } }
      `}</style>

      <div style={{ display: "flex", flexDirection: "column", height: "100vh", background: "var(--bg-base)", overflow: "hidden" }}>
        <TitleBar />
        <TabBar active={tab} onChange={setTab} />
        <div style={{ flex: 1, display: "flex", overflow: "hidden" }}>
          <div style={{ flex: 1, display: tab === "decrypt" ? "flex" : "none", overflow: "hidden" }}><DecryptPanel /></div><div style={{ flex: 1, display: tab === "encrypt" ? "flex" : "none", overflow: "hidden" }}><EncryptPanel /></div>
        </div>
      </div>
    </>
  );
};

export default App;