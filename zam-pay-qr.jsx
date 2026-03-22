import { useState, useEffect, useRef, useCallback } from "react";

// Simple QR Code generator (numeric-mode inspired pattern renderer)
function generateQRMatrix(data, size = 33) {
  const matrix = Array.from({ length: size }, () => Array(size).fill(false));
  // Finder patterns
  const drawFinder = (r, c) => {
    for (let i = -1; i <= 7; i++)
      for (let j = -1; j <= 7; j++) {
        const ri = r + i, ci = c + j;
        if (ri < 0 || ci < 0 || ri >= size || ci >= size) continue;
        if (i === -1 || j === -1 || i === 7 || j === 7) matrix[ri][ci] = false;
        else if (i === 0 || j === 0 || i === 6 || j === 6) matrix[ri][ci] = true;
        else if (i >= 2 && i <= 4 && j >= 2 && j <= 4) matrix[ri][ci] = true;
        else matrix[ri][ci] = false;
      }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);
  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    matrix[6][i] = i % 2 === 0;
    matrix[i][6] = i % 2 === 0;
  }
  // Data encoding (seeded from input string)
  let seed = 0;
  for (let i = 0; i < data.length; i++) seed = ((seed << 5) - seed + data.charCodeAt(i)) | 0;
  const rng = () => { seed = (seed * 16807 + 12345) & 0x7fffffff; return seed; };
  for (let r = 0; r < size; r++)
    for (let c = 0; c < size; c++) {
      if (matrix[r][c]) continue;
      if (r < 9 && c < 9) continue;
      if (r < 9 && c >= size - 8) continue;
      if (r >= size - 8 && c < 9) continue;
      if (r === 6 || c === 6) continue;
      matrix[r][c] = rng() % 3 !== 0;
    }
  return matrix;
}

function QRCode({ data, size = 200, color = "#000", bgColor = "#fff", logo }) {
  const matrix = generateQRMatrix(data);
  const cellSize = size / matrix.length;
  return (
    <div style={{ position: "relative", width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <rect width={size} height={size} fill={bgColor} rx={8} />
        {matrix.map((row, r) =>
          row.map((cell, c) =>
            cell ? (
              <rect
                key={`${r}-${c}`}
                x={c * cellSize}
                y={r * cellSize}
                width={cellSize + 0.5}
                height={cellSize + 0.5}
                fill={color}
                rx={cellSize * 0.15}
              />
            ) : null
          )
        )}
      </svg>
      {logo && (
        <div
          style={{
            position: "absolute",
            top: "50%",
            left: "50%",
            transform: "translate(-50%, -50%)",
            width: size * 0.22,
            height: size * 0.22,
            borderRadius: 12,
            background: bgColor,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            boxShadow: "0 2px 8px rgba(0,0,0,0.1)",
            fontSize: size * 0.09,
            fontWeight: 800,
            color: color,
            border: `2px solid ${bgColor}`,
          }}
        >
          {logo}
        </div>
      )}
    </div>
  );
}

const providers = [
  {
    id: "mtn",
    name: "MTN Mobile Money",
    short: "MTN MoMo",
    color: "#FFCC00",
    accent: "#1A1A1A",
    gradient: "linear-gradient(135deg, #FFCC00 0%, #FFA500 100%)",
    icon: "📱",
    logo: "MTN",
    prefix: "*303#",
    description: "Pay with MTN Mobile Money",
  },
  {
    id: "airtel",
    name: "Airtel Money",
    short: "Airtel Money",
    color: "#ED1C24",
    accent: "#FFFFFF",
    gradient: "linear-gradient(135deg, #ED1C24 0%, #B71C1C 100%)",
    icon: "💳",
    logo: "AIR",
    prefix: "*778#",
    description: "Pay with Airtel Money",
  },
  {
    id: "zamtel",
    name: "Zamtel Kwacha",
    short: "Zamtel Kwacha",
    color: "#00A651",
    accent: "#FFFFFF",
    gradient: "linear-gradient(135deg, #00A651 0%, #007A3D 100%)",
    icon: "🏦",
    logo: "ZMT",
    prefix: "*422#",
    description: "Pay with Zamtel Kwacha",
  },
];

const formatKwacha = (amount) => {
  if (!amount) return "K0.00";
  return `K${parseFloat(amount).toLocaleString("en-ZM", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

// Screens: home, amount, qr, processing, success
export default function ZamPayQR() {
  const [screen, setScreen] = useState("home");
  const [provider, setProvider] = useState(null);
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [phone, setPhone] = useState("");
  const [txId, setTxId] = useState("");
  const [progress, setProgress] = useState(0);
  const [time, setTime] = useState(null);

  const generateTxId = () => {
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    let id = "ZPQ-";
    for (let i = 0; i < 8; i++) id += chars[Math.floor(Math.random() * chars.length)];
    return id;
  };

  const startPayment = () => {
    const id = generateTxId();
    setTxId(id);
    setScreen("qr");
  };

  const simulateProcessing = () => {
    setScreen("processing");
    setProgress(0);
    let p = 0;
    const interval = setInterval(() => {
      p += Math.random() * 15 + 5;
      if (p >= 100) {
        p = 100;
        clearInterval(interval);
        setTimeout(() => {
          setTime(new Date().toLocaleString("en-ZM"));
          setScreen("success");
        }, 400);
      }
      setProgress(Math.min(p, 100));
    }, 300);
  };

  const reset = () => {
    setScreen("home");
    setProvider(null);
    setAmount("");
    setReference("");
    setPhone("");
    setTxId("");
    setProgress(0);
    setTime(null);
  };

  const selectProvider = (p) => {
    setProvider(p);
    setScreen("amount");
  };

  const activeColor = provider?.color || "#6C63FF";
  const activeAccent = provider?.accent || "#fff";

  return (
    <div style={{
      minHeight: "100vh",
      background: screen === "home" ? "linear-gradient(170deg, #0B1120 0%, #1B2838 40%, #0F1923 100%)" : "#F8F9FC",
      fontFamily: "'Segoe UI', 'SF Pro Display', -apple-system, sans-serif",
      transition: "background 0.5s ease",
    }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=JetBrains+Mono:wght@500;700&display=swap');
        * { box-sizing: border-box; margin: 0; padding: 0; font-family: 'Plus Jakarta Sans', sans-serif; }
        @keyframes fadeUp { from { opacity: 0; transform: translateY(24px); } to { opacity: 1; transform: translateY(0); } }
        @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
        @keyframes scaleIn { from { opacity: 0; transform: scale(0.9); } to { opacity: 1; transform: scale(1); } }
        @keyframes pulse { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.05); } }
        @keyframes shimmer { 0% { background-position: -200% 0; } 100% { background-position: 200% 0; } }
        @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
        @keyframes checkDraw { from { stroke-dashoffset: 60; } to { stroke-dashoffset: 0; } }
        @keyframes float { 0%, 100% { transform: translateY(0px); } 50% { transform: translateY(-8px); } }
        @keyframes ripple { 0% { transform: scale(0.8); opacity: 0.5; } 100% { transform: scale(2.5); opacity: 0; } }
        .provider-card { cursor: pointer; transition: all 0.3s cubic-bezier(0.4,0,0.2,1); }
        .provider-card:hover { transform: translateY(-4px) scale(1.02); box-shadow: 0 20px 40px rgba(0,0,0,0.3) !important; }
        .provider-card:active { transform: translateY(-1px) scale(0.99); }
        .btn { cursor: pointer; border: none; transition: all 0.25s ease; font-weight: 700; letter-spacing: 0.02em; }
        .btn:hover { transform: translateY(-2px); filter: brightness(1.1); }
        .btn:active { transform: translateY(0); }
        .input-field { border: 2px solid #E2E8F0; border-radius: 14px; padding: 16px 20px; font-size: 16px; width: 100%;
          transition: all 0.25s ease; background: #fff; outline: none; font-family: 'Plus Jakarta Sans', sans-serif; }
        .input-field:focus { border-color: ${activeColor}; box-shadow: 0 0 0 4px ${activeColor}22; }
        .amount-input { font-family: 'JetBrains Mono', monospace; font-size: 36px; font-weight: 700; text-align: center;
          border: none; border-bottom: 3px solid #E2E8F0; border-radius: 0; padding: 12px; background: transparent; width: 100%; outline: none;
          transition: border-color 0.25s ease; }
        .amount-input:focus { border-bottom-color: ${activeColor}; }
        .amount-input::placeholder { color: #CBD5E0; }
      `}</style>

      <div style={{ maxWidth: 440, margin: "0 auto", padding: "0 20px", minHeight: "100vh", position: "relative" }}>

        {/* ─── HOME SCREEN ─── */}
        {screen === "home" && (
          <div style={{ paddingTop: 60, animation: "fadeIn 0.6s ease" }}>
            {/* Header */}
            <div style={{ textAlign: "center", marginBottom: 48 }}>
              <div style={{
                width: 80, height: 80, borderRadius: 24, margin: "0 auto 20px",
                background: "linear-gradient(135deg, #6C63FF 0%, #3B82F6 50%, #06B6D4 100%)",
                display: "flex", alignItems: "center", justifyContent: "center",
                boxShadow: "0 8px 32px rgba(108,99,255,0.4)",
                animation: "float 3s ease-in-out infinite",
              }}>
                <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round">
                  <rect x="3" y="3" width="7" height="7" rx="1" />
                  <rect x="14" y="3" width="7" height="7" rx="1" />
                  <rect x="3" y="14" width="7" height="7" rx="1" />
                  <circle cx="17.5" cy="17.5" r="3.5" />
                </svg>
              </div>
              <h1 style={{
                fontSize: 32, fontWeight: 800, color: "#fff", letterSpacing: "-0.03em",
                animation: "fadeUp 0.6s ease 0.1s both",
              }}>
                Zam<span style={{ color: "#6C63FF" }}>Pay</span> QR
              </h1>
              <p style={{
                color: "#8896AB", fontSize: 15, marginTop: 8, lineHeight: 1.5,
                animation: "fadeUp 0.6s ease 0.2s both",
              }}>
                Scan. Pay. Done. — Mobile money payments made simple.
              </p>
            </div>

            {/* Zambian flag accent line */}
            <div style={{
              display: "flex", gap: 0, height: 4, borderRadius: 4, overflow: "hidden", marginBottom: 32,
              animation: "fadeUp 0.6s ease 0.25s both",
            }}>
              <div style={{ flex: 1, background: "#00A651" }} />
              <div style={{ flex: 1, background: "#1A1A1A" }} />
              <div style={{ flex: 1, background: "#FF6600" }} />
            </div>

            {/* Provider Cards */}
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              {providers.map((p, i) => (
                <div
                  key={p.id}
                  className="provider-card"
                  onClick={() => selectProvider(p)}
                  style={{
                    background: "linear-gradient(135deg, #1E293B 0%, #1A2332 100%)",
                    borderRadius: 20,
                    padding: "22px 24px",
                    display: "flex",
                    alignItems: "center",
                    gap: 18,
                    border: "1px solid #2A3A4E",
                    boxShadow: "0 4px 16px rgba(0,0,0,0.2)",
                    animation: `fadeUp 0.5s ease ${0.3 + i * 0.1}s both`,
                  }}
                >
                  <div style={{
                    width: 56, height: 56, borderRadius: 16,
                    background: p.gradient,
                    display: "flex", alignItems: "center", justifyContent: "center",
                    flexShrink: 0,
                    boxShadow: `0 4px 20px ${p.color}44`,
                  }}>
                    <span style={{ fontSize: 14, fontWeight: 800, color: p.accent, fontFamily: "'JetBrains Mono'" }}>
                      {p.logo}
                    </span>
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ color: "#fff", fontWeight: 700, fontSize: 16, marginBottom: 3 }}>{p.name}</div>
                    <div style={{ color: "#64748B", fontSize: 13 }}>{p.description}</div>
                  </div>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#475569" strokeWidth="2.5" strokeLinecap="round">
                    <path d="M9 18l6-6-6-6" />
                  </svg>
                </div>
              ))}
            </div>

            {/* Footer */}
            <div style={{
              textAlign: "center", marginTop: 40, paddingBottom: 32,
              animation: "fadeUp 0.5s ease 0.7s both",
            }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6, marginBottom: 8 }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="#00A651" stroke="none">
                  <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 15l-5-5 1.41-1.41L11 14.17l7.59-7.59L20 8l-9 9z" />
                </svg>
                <span style={{ color: "#64748B", fontSize: 13 }}>256-bit encrypted • Secure transactions</span>
              </div>
              <div style={{ color: "#3D4F63", fontSize: 12 }}>Powered by ZamPay QR Gateway v1.0</div>
            </div>
          </div>
        )}

        {/* ─── AMOUNT SCREEN ─── */}
        {screen === "amount" && provider && (
          <div style={{ paddingTop: 24, animation: "fadeIn 0.4s ease" }}>
            {/* Top Bar */}
            <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 36 }}>
              <div
                onClick={() => { setScreen("home"); setProvider(null); }}
                style={{ cursor: "pointer", width: 40, height: 40, borderRadius: 12, background: "#F1F5F9",
                  display: "flex", alignItems: "center", justifyContent: "center" }}
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#475569" strokeWidth="2.5" strokeLinecap="round">
                  <path d="M15 18l-6-6 6-6" />
                </svg>
              </div>
              <div style={{
                display: "flex", alignItems: "center", gap: 10, flex: 1,
              }}>
                <div style={{
                  width: 36, height: 36, borderRadius: 10, background: provider.gradient,
                  display: "flex", alignItems: "center", justifyContent: "center",
                  fontSize: 10, fontWeight: 800, color: provider.accent, fontFamily: "'JetBrains Mono'"
                }}>
                  {provider.logo}
                </div>
                <span style={{ fontWeight: 700, fontSize: 16, color: "#1E293B" }}>{provider.short}</span>
              </div>
            </div>

            {/* Amount Entry */}
            <div style={{ textAlign: "center", marginBottom: 32 }}>
              <div style={{ color: "#94A3B8", fontSize: 14, fontWeight: 600, marginBottom: 20, textTransform: "uppercase", letterSpacing: "0.1em" }}>
                Enter Amount
              </div>
              <div style={{ display: "flex", alignItems: "baseline", justifyContent: "center", gap: 4 }}>
                <span style={{ fontSize: 28, fontWeight: 800, color: "#94A3B8", fontFamily: "'JetBrains Mono'" }}>K</span>
                <input
                  className="amount-input"
                  type="number"
                  placeholder="0.00"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  autoFocus
                  style={{ maxWidth: 260, color: "#1E293B" }}
                />
              </div>
              <div style={{ color: "#94A3B8", fontSize: 13, marginTop: 8 }}>Zambian Kwacha (ZMW)</div>
            </div>

            {/* Quick Amounts */}
            <div style={{ display: "flex", gap: 10, justifyContent: "center", marginBottom: 32, flexWrap: "wrap" }}>
              {[50, 100, 250, 500, 1000].map((v) => (
                <div
                  key={v}
                  onClick={() => setAmount(String(v))}
                  style={{
                    padding: "10px 20px", borderRadius: 12, cursor: "pointer",
                    background: amount === String(v) ? provider.color : "#F1F5F9",
                    color: amount === String(v) ? provider.accent : "#475569",
                    fontWeight: 700, fontSize: 14,
                    transition: "all 0.2s ease",
                    fontFamily: "'JetBrains Mono'",
                  }}
                >
                  K{v}
                </div>
              ))}
            </div>

            {/* Reference & Phone */}
            <div style={{ display: "flex", flexDirection: "column", gap: 14, marginBottom: 32 }}>
              <div>
                <label style={{ display: "block", fontSize: 13, fontWeight: 600, color: "#64748B", marginBottom: 6 }}>
                  Payment Reference
                </label>
                <input
                  className="input-field"
                  placeholder="e.g. Invoice #001, School Fees"
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                />
              </div>
              <div>
                <label style={{ display: "block", fontSize: 13, fontWeight: 600, color: "#64748B", marginBottom: 6 }}>
                  Phone Number (Optional)
                </label>
                <input
                  className="input-field"
                  placeholder="e.g. 097XXXXXXX"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </div>
            </div>

            {/* Generate QR Button */}
            <button
              className="btn"
              onClick={startPayment}
              disabled={!amount || parseFloat(amount) <= 0}
              style={{
                width: "100%", padding: "18px", borderRadius: 16, fontSize: 16,
                background: (!amount || parseFloat(amount) <= 0) ? "#E2E8F0" : provider.gradient,
                color: (!amount || parseFloat(amount) <= 0) ? "#94A3B8" : provider.accent,
                boxShadow: (!amount || parseFloat(amount) <= 0) ? "none" : `0 8px 24px ${provider.color}44`,
              }}
            >
              Generate QR Code →
            </button>

            <div style={{ textAlign: "center", marginTop: 16, color: "#94A3B8", fontSize: 12 }}>
              🔒 Your payment details are encrypted end-to-end
            </div>
          </div>
        )}

        {/* ─── QR CODE SCREEN ─── */}
        {screen === "qr" && provider && (
          <div style={{ paddingTop: 24, animation: "scaleIn 0.4s ease" }}>
            {/* Top Bar */}
            <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 28 }}>
              <div
                onClick={() => setScreen("amount")}
                style={{ cursor: "pointer", width: 40, height: 40, borderRadius: 12, background: "#F1F5F9",
                  display: "flex", alignItems: "center", justifyContent: "center" }}
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#475569" strokeWidth="2.5" strokeLinecap="round">
                  <path d="M15 18l-6-6 6-6" />
                </svg>
              </div>
              <span style={{ fontWeight: 700, fontSize: 16, color: "#1E293B", flex: 1 }}>Scan to Pay</span>
              <div style={{
                padding: "6px 12px", borderRadius: 8, background: `${provider.color}18`,
                color: provider.color === "#FFCC00" ? "#B8860B" : provider.color,
                fontSize: 12, fontWeight: 700,
              }}>
                {provider.short}
              </div>
            </div>

            {/* QR Card */}
            <div style={{
              background: "#fff", borderRadius: 28, padding: 32,
              boxShadow: "0 8px 40px rgba(0,0,0,0.08), 0 1px 3px rgba(0,0,0,0.05)",
              textAlign: "center",
              border: `2px solid ${provider.color}22`,
            }}>
              {/* Amount Display */}
              <div style={{
                fontSize: 40, fontWeight: 800, color: "#0F172A", marginBottom: 4,
                fontFamily: "'JetBrains Mono'",
              }}>
                {formatKwacha(amount)}
              </div>
              {reference && (
                <div style={{ color: "#64748B", fontSize: 14, marginBottom: 4 }}>
                  {reference}
                </div>
              )}
              <div style={{ color: "#94A3B8", fontSize: 12, marginBottom: 28, fontFamily: "'JetBrains Mono'" }}>
                TX: {txId}
              </div>

              {/* QR Code with animated border */}
              <div style={{ position: "relative", display: "inline-block" }}>
                <div style={{
                  position: "absolute", inset: -8, borderRadius: 20,
                  border: `3px solid ${provider.color}33`,
                  animation: "pulse 2s ease-in-out infinite",
                }} />
                <div style={{ borderRadius: 16, overflow: "hidden", background: "#fff", padding: 8 }}>
                  <QRCode
                    data={`zampay://${provider.id}/${amount}/${txId}/${reference || "none"}`}
                    size={220}
                    color={provider.color === "#FFCC00" ? "#B8860B" : provider.color}
                    logo={provider.logo}
                  />
                </div>
              </div>

              {/* Instructions */}
              <div style={{ marginTop: 24, padding: "16px 20px", background: "#F8FAFC", borderRadius: 14 }}>
                <div style={{ fontSize: 13, color: "#64748B", lineHeight: 1.7 }}>
                  <strong style={{ color: "#334155" }}>How to pay:</strong><br />
                  1. Open your <strong>{provider.short}</strong> app<br />
                  2. Tap <em>Scan QR</em> or dial <span style={{ fontFamily: "'JetBrains Mono'", color: provider.color === "#FFCC00" ? "#B8860B" : provider.color, fontWeight: 700 }}>{provider.prefix}</span><br />
                  3. Scan this code & confirm
                </div>
              </div>
            </div>

            {/* Action Buttons */}
            <div style={{ display: "flex", gap: 12, marginTop: 20 }}>
              <button
                className="btn"
                onClick={simulateProcessing}
                style={{
                  flex: 1, padding: "16px", borderRadius: 14, fontSize: 15,
                  background: provider.gradient, color: provider.accent,
                  boxShadow: `0 4px 16px ${provider.color}44`,
                }}
              >
                ✓ Confirm Payment
              </button>
              <button
                className="btn"
                onClick={() => setScreen("amount")}
                style={{
                  padding: "16px 20px", borderRadius: 14, fontSize: 15,
                  background: "#F1F5F9", color: "#64748B",
                }}
              >
                Edit
              </button>
            </div>

            <div style={{ textAlign: "center", marginTop: 20, paddingBottom: 32 }}>
              <div style={{ color: "#94A3B8", fontSize: 12 }}>QR code expires in 15 minutes</div>
            </div>
          </div>
        )}

        {/* ─── PROCESSING SCREEN ─── */}
        {screen === "processing" && provider && (
          <div style={{
            paddingTop: 120, textAlign: "center",
            animation: "fadeIn 0.4s ease",
          }}>
            {/* Spinner */}
            <div style={{ position: "relative", width: 100, height: 100, margin: "0 auto 32px" }}>
              {/* Ripple */}
              <div style={{
                position: "absolute", inset: 0, borderRadius: "50%",
                border: `3px solid ${provider.color}33`,
                animation: "ripple 1.5s ease-out infinite",
              }} />
              <div style={{
                width: 100, height: 100, borderRadius: "50%",
                border: `4px solid #E2E8F0`,
                borderTopColor: provider.color,
                animation: "spin 0.8s linear infinite",
              }} />
              <div style={{
                position: "absolute", inset: 16,
                borderRadius: "50%", background: provider.gradient,
                display: "flex", alignItems: "center", justifyContent: "center",
                fontSize: 12, fontWeight: 800, color: provider.accent,
                fontFamily: "'JetBrains Mono'",
              }}>
                {Math.round(progress)}%
              </div>
            </div>

            <h2 style={{ fontSize: 22, fontWeight: 800, color: "#1E293B", marginBottom: 8 }}>
              Processing Payment
            </h2>
            <p style={{ color: "#64748B", fontSize: 14, marginBottom: 32 }}>
              Verifying with {provider.name}...
            </p>

            {/* Progress Bar */}
            <div style={{
              height: 6, background: "#E2E8F0", borderRadius: 3, overflow: "hidden",
              maxWidth: 280, margin: "0 auto",
            }}>
              <div style={{
                height: "100%", borderRadius: 3,
                background: provider.gradient,
                width: `${progress}%`,
                transition: "width 0.3s ease",
              }} />
            </div>

            <div style={{ color: "#94A3B8", fontSize: 12, marginTop: 16, fontFamily: "'JetBrains Mono'" }}>
              {txId}
            </div>
          </div>
        )}

        {/* ─── SUCCESS SCREEN ─── */}
        {screen === "success" && provider && (
          <div style={{
            paddingTop: 80, textAlign: "center",
            animation: "fadeIn 0.5s ease",
          }}>
            {/* Success Check */}
            <div style={{
              width: 96, height: 96, borderRadius: "50%", margin: "0 auto 28px",
              background: "linear-gradient(135deg, #10B981 0%, #059669 100%)",
              display: "flex", alignItems: "center", justifyContent: "center",
              boxShadow: "0 8px 32px rgba(16,185,129,0.35)",
              animation: "scaleIn 0.5s cubic-bezier(0.34,1.56,0.64,1)",
            }}>
              <svg width="48" height="48" viewBox="0 0 48 48" fill="none">
                <path
                  d="M14 25L21 32L34 18"
                  stroke="white" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"
                  strokeDasharray="60" strokeDashoffset="0"
                  style={{ animation: "checkDraw 0.6s ease 0.3s both" }}
                />
              </svg>
            </div>

            <h2 style={{
              fontSize: 26, fontWeight: 800, color: "#0F172A", marginBottom: 6,
              animation: "fadeUp 0.5s ease 0.2s both",
            }}>
              Payment Successful!
            </h2>
            <p style={{
              color: "#64748B", fontSize: 14, marginBottom: 32,
              animation: "fadeUp 0.5s ease 0.3s both",
            }}>
              Your transaction has been completed
            </p>

            {/* Receipt Card */}
            <div style={{
              background: "#fff", borderRadius: 24, padding: 28,
              boxShadow: "0 4px 24px rgba(0,0,0,0.06)",
              textAlign: "left", marginBottom: 24,
              animation: "fadeUp 0.5s ease 0.4s both",
            }}>
              <div style={{
                display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20,
              }}>
                <span style={{ color: "#94A3B8", fontSize: 13, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.08em" }}>Receipt</span>
                <div style={{
                  padding: "4px 12px", borderRadius: 8, fontSize: 12, fontWeight: 700,
                  background: "#ECFDF5", color: "#059669",
                }}>
                  Completed
                </div>
              </div>

              {[
                ["Amount", formatKwacha(amount)],
                ["Provider", provider.name],
                ["Reference", reference || "—"],
                ["Phone", phone || "—"],
                ["Transaction ID", txId],
                ["Date & Time", time],
              ].map(([label, val], i) => (
                <div
                  key={label}
                  style={{
                    display: "flex", justifyContent: "space-between", alignItems: "center",
                    padding: "12px 0",
                    borderBottom: i < 5 ? "1px solid #F1F5F9" : "none",
                  }}
                >
                  <span style={{ color: "#94A3B8", fontSize: 13 }}>{label}</span>
                  <span style={{
                    color: i === 0 ? "#0F172A" : "#475569",
                    fontSize: i === 0 ? 18 : 14,
                    fontWeight: i === 0 ? 800 : 600,
                    fontFamily: i === 0 || i === 4 ? "'JetBrains Mono'" : "inherit",
                  }}>
                    {val}
                  </span>
                </div>
              ))}
            </div>

            {/* Actions */}
            <div style={{ display: "flex", gap: 12, animation: "fadeUp 0.5s ease 0.5s both" }}>
              <button
                className="btn"
                onClick={reset}
                style={{
                  flex: 1, padding: "16px", borderRadius: 14, fontSize: 15,
                  background: "linear-gradient(135deg, #6C63FF 0%, #3B82F6 100%)",
                  color: "#fff",
                  boxShadow: "0 4px 16px rgba(108,99,255,0.3)",
                }}
              >
                New Payment
              </button>
              <button
                className="btn"
                onClick={() => alert("Receipt download feature — integrate with your backend!")}
                style={{
                  padding: "16px 20px", borderRadius: 14, fontSize: 15,
                  background: "#F1F5F9", color: "#475569",
                }}
              >
                📄 Receipt
              </button>
            </div>

            <div style={{ textAlign: "center", marginTop: 28, paddingBottom: 32, color: "#94A3B8", fontSize: 12 }}>
              Thank you for using ZamPay QR 🇿🇲
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
