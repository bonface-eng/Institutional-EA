// Test script to verify gateway startup with proper env vars
// Run: node test-start.js (env vars should be set in the environment)

const env = {
  passwordHash: process.env.GATEWAY_PASSWORD_HASH || "",
  totpSecret: process.env.GATEWAY_TOTP_SECRET || "",
  traderEmails: (process.env.GATEWAY_TRADER_EMAILS || "")
    .split(",")
    .map((e) => e.trim())
    .filter((e) => e.length > 0),
  tradingEnabled: process.env.TRADING_ENABLED === "true",
  bindIp: process.env.GATEWAY_BIND_IP || "127.0.0.1",
  port: parseInt(process.env.GATEWAY_PORT || "8765", 10),
  originAllowlist: (process.env.GATEWAY_ORIGIN_ALLOWLIST || "")
    .split(",")
    .map((o) => o.trim())
    .filter((o) => o.length > 0),
  rateLimit: parseInt(process.env.GATEWAY_RATE_LIMIT || "10", 10),
  lockoutDuration: parseInt(process.env.GATEWAY_LOCKOUT_DURATION || "300", 10),
  nodeEnv: process.env.NODE_ENV || "development",
};

// Validate required environment variables at startup
const REQUIRED_ENV_VARS = [
  "GATEWAY_PASSWORD_HASH",
  "GATEWAY_TOTP_SECRET",
  "GATEWAY_ORIGIN_ALLOWLIST",
];

let hasError = false;

for (const varName of REQUIRED_ENV_VARS) {
  if (!process.env[varName]) {
    console.error(`FATAL: Environment variable ${varName} is not set!`);
    hasError = true;
  }
  if (process.env[varName].includes("YOUR_DOMAIN") || process.env[varName].includes("yourdomain.com")) {
    console.error(`FATAL: Environment variable ${varName} contains placeholder value. Replace with actual domain before starting.`);
    hasError = true;
  }
}

// Validate origin allowlist contains at least one valid origin
const validOrigins = env.originAllowlist.filter(
  (o) => o !== "" && !o.includes("127.0.0.1:8765") && !o.includes("localhost")
);
if (validOrigins.length === 0 && env.nodeEnv === "production") {
  console.error(
    "FATAL: No valid production origins in GATEWAY_ORIGIN_ALLOWLIST. " +
      "Add your production domain (e.g., https://api.institutional-ea.yourdomain.com)"
  );
  hasError = true;
}

if (hasError) {
  process.exit(1);
} else {
  console.log("✅ Environment validation passed");
  console.log(`  - Password hash: ${env.passwordHash ? "set" : "missing"}`);
  console.log(`  - TOTP secret: ${env.totpSecret ? "set" : "missing"}`);
  console.log(`  - Trader emails: ${env.traderEmails.length} configured`);
  console.log(`  - Trading enabled: ${env.tradingEnabled}`);
  console.log(`  - Origin allowlist: ${env.originAllowlist.length} origins`);
  console.log(`  - Node environment: ${env.nodeEnv}`);
}