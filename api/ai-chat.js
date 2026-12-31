const ALLOWED_ORIGINS = new Set([
  "https://institutionalea.com",
  "https://www.institutionalea.com",
  "https://api.institutionalea.com",
]);

const WINDOW_MS = 60_000;
const MAX_REQUESTS = 30;
const rateBuckets = new Map();

function json(res, status, payload) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}

function originAllowed(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    return parsed.protocol === "https:" && ALLOWED_ORIGINS.has(parsed.origin);
  } catch {
    return false;
  }
}

function getBearer(req) {
  const value = String(req.headers.authorization || "");
  const match = value.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : "";
}

async function readJson(response) {
  const text = await response.text();
  if (text.length > 64_000) throw new Error("Upstream response too large");
  try { return text ? JSON.parse(text) : null; } catch { throw new Error("Invalid upstream response"); }
}

async function verifyAccess(token) {
  const supabaseUrl = String(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "").replace(/\/+$/, "");
  const supabaseKey = process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY || "";
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(supabaseUrl) || !supabaseKey) {
    return { error: "SERVER_CONFIGURATION_ERROR" };
  }

  const headers = { apikey: supabaseKey, Authorization: "Bearer " + token, Accept: "application/json" };
  const userResponse = await fetch(supabaseUrl + "/auth/v1/user", { headers, cache: "no-store", redirect: "error" });
  const user = await readJson(userResponse);
  if (!userResponse.ok || !user?.id) return { error: "INVALID_SESSION" };

  const accessResponse = await fetch(supabaseUrl + "/rest/v1/rpc/get_iea_access", {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: "{}",
    cache: "no-store",
    redirect: "error",
  });
  const access = await readJson(accessResponse);
  if (!accessResponse.ok || !access || typeof access !== "object") return { error: "ENTITLEMENT_VERIFICATION_UNAVAILABLE" };
  if (access.authenticated !== true || !["trialing", "active"].includes(String(access.status || "").toLowerCase())) {
    return { error: "ACTIVE_ENTITLEMENT_REQUIRED" };
  }
  return { user };
}

const TOPICS = [
  { keys: ["position size", "position sizing", "lot size", "calculate lots", "how many lots"], answer: "### Position sizing\n\nA common estimate is: **Lots = (Equity × Risk %) ÷ (Stop distance in pips × pip value per lot).** First define the stop from the setup, then size the position to the amount you are prepared to lose if it is hit. Pip value varies by instrument, account currency and broker contract specifications, so verify it in MT5 before placing an order.\n\nExample: $5,000 equity × 1% risk = $50 risk budget. If the stop is 25 pips and pip value is $10 per standard lot, estimated size is 0.20 lots." },
  { keys: ["risk management", "risk per trade", "stop loss", "drawdown", "risk reward", "risk-to-reward"], answer: "### Risk management\n\nKeep risk predefined and modest, always set an invalidation/stop level before entry, avoid widening stops to rescue losing trades, and monitor combined exposure across correlated instruments. A strategy's expectancy depends on both win rate and average win/loss—not win rate alone. Backtest and forward-test on demo before considering live use." },
  { keys: ["pip", "pips", "pip value"], answer: "A pip is the standard quoted price increment: usually 0.0001 for most major FX pairs and 0.01 for JPY pairs. Pip value depends on pair, lot size, exchange rate and account currency. XAUUSD contract specifications differ between brokers; use the MT5 symbol specification rather than assuming a universal gold pip value." },
  { keys: ["leverage", "margin", "free margin", "margin call"], answer: "Leverage controls the notional exposure available relative to margin; it does not reduce the economic risk of a position. Used margin is collateral, free margin is equity minus used margin, and margin level is equity divided by used margin × 100. Avoid sizing positions from available leverage alone." },
  { keys: ["london session", "new york session", "asian session", "trading sessions", "best time to trade"], answer: "Forex activity typically increases during the London and New York sessions and their overlap. Session times shift with daylight-saving changes. Match instruments to their most liquid sessions and check your own broker's server time and spreads." },
  { keys: ["order block", "smc", "smart money", "ict", "liquidity sweep", "fair value gap", "fvg", "bos", "choch"], answer: "SMC/ICT frameworks describe price-action concepts such as liquidity pools/sweeps, order blocks, fair value gaps (imbalances), Break of Structure (BOS) and Change of Character (CHoCH). Treat these as analytical frameworks, not proof of institutional orders or guaranteed reversal/continuation signals. Confirm context on higher timeframes and define invalidation." },
  { keys: ["spread", "slippage", "commission", "swap"], answer: "Spread is the bid/ask difference, commission is a broker fee, slippage is the difference between requested and filled price, and swap/rollover is the financing adjustment for holding positions overnight. These costs matter especially for scalping; compare expected trade range with total execution costs." },
  { keys: ["backtest", "forward test", "demo account", "strategy testing"], answer: "Write objective entry, exit, risk and filter rules; test across different market regimes; include spread, commission and slippage; evaluate a sufficiently large sample; and reserve out-of-sample data. Forward-test on a demo account before any live deployment. Avoid optimizing only for historical results." },
  { keys: ["institutional ea", "institutional-ea", "dashboard", "platform", "engine", "mt5", "metatrader", "bridge", "pairing", "connect account"], answer: "### Institutional EA platform\n\nInstitutional EA connects an authenticated dashboard to a MetaTrader 5 account through a paired bridge and the platform's account-isolated VPS runtime. Keep broker/server and account pairing details accurate, use the dashboard's account-specific connection status, and never share passwords or API keys in chat. If MT5 shows disconnected or candles are missing, check terminal connectivity, the selected account, broker server, symbol availability and the bridge status before troubleshooting the engine.\n\nThe web dashboard is read-only for sensitive VPS service controls while the safety review is in force. This assistant cannot start/stop services, place orders, close trades or change execution mode." },
  { keys: ["demo mode", "live trading", "live mode", "execution mode"], answer: "Institutional EA's current safety posture is DEMO-first. Live trading must remain disabled unless the platform's separate safety review and explicit release process have been completed. Do not treat an AI response as authorization to enable live execution." },
  { keys: ["xauusd", "gold"], answer: "XAUUSD is gold quoted in US dollars. Its volatility, contract size, tick size, tick value and trading hours vary by broker. Check the symbol specification in MT5, use a stop based on market structure/volatility, and calculate risk from the broker's actual contract data. News and session transitions can widen spreads." },
  { keys: ["btc", "bitcoin", "crypto"], answer: "BTCUSD/crypto CFD trading has instrument-specific contract sizes, trading hours, spreads and volatility. Verify the exact broker symbol specification and consider gaps, weekend liquidity and rapid price changes when assessing risk." },
];

function knowledgeAnswer(question) {
  const q = question.toLowerCase();
  const match = TOPICS.map(topic => ({ topic, score: topic.keys.reduce((n, key) => n + (q.includes(key) ? key.length : 0), 0) }))
    .filter(item => item.score > 0).sort((a, b) => b.score - a.score)[0];
  if (match) return match.topic.answer + "\n\n*Educational information only—not financial advice. Trading involves risk.*";
  if (/^(hi|hello|hey|good morning|good afternoon|good evening)[!. ]*$/i.test(question.trim())) {
    return "Hello! I’m the Institutional EA AI assistant. Ask me about forex concepts, risk management, MT5 connectivity, account pairing, the dashboard, or the platform’s demo-first safeguards.";
  }
  return "I can help with forex education and Institutional EA platform guidance. I don't have verified live market prices or your private MT5 trade history in this chat. Try asking about position sizing, SMC/ICT, XAUUSD, trading sessions, MT5 pairing, bridge status, or dashboard features.";
}

async function askConfiguredModel(question) {
  const system = "You are Institutional EA's professional forex education and platform support assistant. Explain forex, MT5, risk, execution concepts and Institutional EA dashboard workflows. Do not claim guaranteed profits, fabricate prices/news/account data, or present personalized trade calls as certainty. Never instruct users to bypass safety controls, expose secrets, or enable live trading. Institutional EA is DEMO-first and the assistant cannot execute trades or control services. If data is unavailable, say so. Keep answers clear and practical. End with a brief educational-risk reminder where relevant.";
  const timeout = AbortSignal.timeout(18_000);

  if (process.env.OPENAI_API_KEY) {
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: "Bearer " + process.env.OPENAI_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || "gpt-4o-mini",
        temperature: 0.25,
        max_tokens: 700,
        messages: [{ role: "system", content: system }, { role: "user", content: question }],
      }),
      signal: timeout,
      cache: "no-store",
    });
    const data = await readJson(response);
    if (!response.ok) throw new Error("AI provider request failed");
    const answer = data?.choices?.[0]?.message?.content;
    if (typeof answer !== "string" || !answer.trim()) throw new Error("AI provider returned no answer");
    return answer.trim().slice(0, 8000);
  }

  if (process.env.GEMINI_API_KEY) {
    const model = process.env.GEMINI_MODEL || "gemini-2.0-flash";
    const endpoint = "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent";
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "x-goog-api-key": process.env.GEMINI_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: question }] }],
        generationConfig: { temperature: 0.25, maxOutputTokens: 700 },
      }),
      signal: timeout,
      cache: "no-store",
    });
    const data = await readJson(response);
    if (!response.ok) throw new Error("AI provider request failed");
    const answer = data?.candidates?.[0]?.content?.parts?.map(part => part.text || "").join("");
    if (typeof answer !== "string" || !answer.trim()) throw new Error("AI provider returned no answer");
    return answer.trim().slice(0, 8000);
  }

  return null;
}

export default async function handler(req, res) {
  if (!originAllowed(req)) return json(res, 403, { error: "ORIGIN_NOT_ALLOWED" });
  const origin = req.headers.origin;
  if (origin) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
  res.setHeader("Access-Control-Max-Age", "600");
  if (req.method === "OPTIONS") { res.statusCode = 204; return res.end(); }
  if (req.method !== "POST") return json(res, 405, { error: "METHOD_NOT_ALLOWED" });

  const token = getBearer(req);
  if (!token) return json(res, 401, { error: "AUTHENTICATION_REQUIRED" });
  let access;
  try { access = await verifyAccess(token); } catch { return json(res, 503, { error: "AUTHENTICATION_SERVICE_UNAVAILABLE" }); }
  if (access.error) {
    const status = access.error === "INVALID_SESSION" ? 401 : access.error === "ACTIVE_ENTITLEMENT_REQUIRED" ? 403 : 503;
    return json(res, status, { error: access.error });
  }

  let body = req.body;
  try {
    if (typeof body === "string") body = JSON.parse(body);
    if (Buffer.isBuffer(body)) body = JSON.parse(body.toString("utf8"));
  } catch { return json(res, 400, { error: "INVALID_JSON_BODY" }); }
  if (!body || typeof body !== "object" || Array.isArray(body)) body = {};
  if (Buffer.byteLength(JSON.stringify(body), "utf8") > 16_384) return json(res, 413, { error: "REQUEST_TOO_LARGE" });
  const question = typeof body.question === "string" ? body.question.trim() : "";
  if (!question) return json(res, 400, { error: "QUESTION_REQUIRED" });
  if (question.length > 4000) return json(res, 413, { error: "QUESTION_TOO_LONG" });

  const now = Date.now();
  const bucketKey = String(access.user.id);
  const bucket = rateBuckets.get(bucketKey);
  if (!bucket || now - bucket.startedAt >= WINDOW_MS) rateBuckets.set(bucketKey, { startedAt: now, count: 1 });
  else if (bucket.count >= MAX_REQUESTS) return json(res, 429, { error: "RATE_LIMITED", retryAfterSeconds: Math.ceil((WINDOW_MS - (now - bucket.startedAt)) / 1000) });
  else bucket.count += 1;

  try {
    const answer = await askConfiguredModel(question) || knowledgeAnswer(question);
    return json(res, 200, { answer, provider: process.env.OPENAI_API_KEY ? "openai" : process.env.GEMINI_API_KEY ? "gemini" : "knowledge-base" });
  } catch {
    return json(res, 200, { answer: knowledgeAnswer(question), provider: "knowledge-base", degraded: true });
  }
}
