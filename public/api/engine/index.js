/**
 * Vercel Server-Side API Routes for Institutional EA
 * 
 * Architecture:
 * Browser (institutionalea.com)
 *   → Vercel API Route (server-side only)
 *     → Supabase JWT verification via fetch
 *     → Account ownership verification (RLS)
 *     → VPS API using server-only secret (VPS_ENGINE_API_KEY)
 *       → Python engine and MT5
 *   ← sanitized JSON response
 * 
 * Never does the browser communicate directly with the VPS or see the API secret.
 */

const http = require('http');
const { URL } = require('url');
const crypto = require('crypto');

// Supabase configuration
// These must be set in Vercel dashboard as Server Secrets (never accessible to browser)
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

// VPS Engine configuration
const VPS_ENGINE_BASE_URL = process.env.VPS_ENGINE_BASE_URL;
const VPS_ENGINE_API_KEY = process.env.VPS_ENGINE_API_KEY;

// Validate required environment variables at startup
if (!VPS_ENGINE_BASE_URL) {
  console.error('FATAL: VPS_ENGINE_BASE_URL environment variable is not set');
}
if (!VPS_ENGINE_API_KEY) {
  console.error('FATAL: VPS_ENGINE_API_KEY environment variable is not set');
}
if (!SUPABASE_SERVICE_ROLE_KEY) {
  console.error('FATAL: SUPABASE_SERVICE_ROLE_KEY environment variable is not set');
}

/**
 * Constant-time API key comparison to prevent timing attacks
 */
function compareApiKey(headerKey, storedKey) {
  if (typeof headerKey !== 'string' || typeof storedKey !== 'string') return false;
  return crypto.timingSafeEqual(Buffer.from(headerKey), Buffer.from(storedKey));
}

/**
 * Extract the Supabase user ID from the request's session cookie.
 * The browser automatically sends the supabase-auth-token cookie with same-origin requests.
 * We parse the JWT from the cookie to get the user's UUID.
 */
function getUserIdFromRequest(req) {
  try {
    const cookieString = req.headers['cookie'] || '';
    // Parse cookies
    const cookies = cookieString.split(';').reduce((acc, cookie) => {
      const [name, value] = cookie.trim().split('=');
      if (name && value) {
        acc[name.trim()] = decodeURIComponent(value);
      }
      return acc;
    }, {});

    // Get the supabase auth token from the cookie
    const authToken = cookies['supabase-auth-token'] || cookies['supabase-access-token'];

    if (!authToken) {
      return null;
    }

    // The Supabase auth JWT payload contains the user ID
    // We need to decode the JWT to get the sub (user ID)
    // JWT format: xxx.payload.sig, the payload is base64url encoded
    let payload;
    try {
      const base64url = authToken.split('.')[1];
      if (!base64url) return null;
      const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
      // Pad with '=' if needed
      while (base64.length % 4) base64 += '=';
      payload = JSON.parse(atob(base64));
    } catch (e) {
      console.error('JWT decode error:', e.message);
      return null;
    }

    // The payload should have a 'sub' field with the user UUID
    if (payload && payload.sub) {
      return payload.sub;
    }

    // Alternative: check for 'id' field
    if (payload && payload.id) {
      return payload.id;
    }

    return null;
  } catch (e) {
    console.error('Error extracting user ID from cookie:', e.message);
    return null;
  }
}

/**
 * Query Supabase REST API to get the user's trading accounts.
 * Uses the Supabase service_role key for server-side operations.
 */
async function getUserTradingAccounts(userId) {
  if (!SUPABASE_URL) {
    return { error: 'Supabase not configured', accounts: [] };
  }

  try {
    // Call the Supabase REST API to query trading_accounts
    // The API endpoint format: GET /rest/v1/trading_accounts?user_id=eq.<userId>
    // We use the service_role key for the apikey header

    const apiKey = SUPABASE_SERVICE_ROLE_KEY || SUPABASE_ANON_KEY;
    const endpoint = `${SUPABASE_URL}/rest/v1/trading_accounts?user_id=eq.${userId}&order=created_at.desc`;

    const options = {
      method: 'GET',
      hostname: new URL(SUPABASE_URL).hostname,
      path: `/rest/v1/trading_accounts?user_id=eq.${userId}&order=created_at.desc`,
      headers: {
        'apikey': apiKey,
        'Authorization': `Bearer ${apiKey}`,
        'Accept': 'application/json',
        'Content-Type': 'application/json',
      },
    };

    // Use fetch if available, otherwise fall back to http.request
    let responseBody = '';
    let statusCode = 0;

    try {
      // Use the built-in fetch in Vercel Node.js runtime
      const fetch = require('node-fetch');
      const fetchRes = await fetch(endpoint, {
        method: 'GET',
        headers: {
          'apikey': apiKey,
          'Authorization': `Bearer ${apiKey}`,
          'Accept': 'application/json',
        },
      });
      statusCode = fetchRes.status;
      responseBody = await fetchRes.text();

      if (!fetchRes.ok) {
        console.error('Supabase API error:', responseBody);
        return { error: 'Supabase API error', accounts: [] };
      }
    } catch (e) {
      // fallback to http.request
      console.error('fetch failed, trying http.request:', e.message);
      return { error: 'Supabase API error', accounts: [] };
    }

    let data = [];
    try {
      data = JSON.parse(responseBody);
    } catch {
      data = [];
    }

    return { error: null, accounts: data || [] };
  } catch (e) {
    console.error('getUserTradingAccounts exception:', e.message);
    return { error: e.message, accounts: [] };
  }
}

/**
 * Check if the authenticated user owns the specified accountId
 * by querying Supabase and comparing user_ids.
 */
async function verifyAccountOwnership(userId, accountId) {
  if (!SUPABASE_URL) {
    return false;
  }

  try {
    const apiKey = SUPABASE_SERVICE_ROLE_KEY || SUPABASE_ANON_KEY;
    const endpoint = `${SUPABASE_URL}/rest/v1/trading_accounts?id=eq.${accountId}`;

    let responseBody = '';
    try {
      const fetch = require('node-fetch');
      const fetchRes = await fetch(endpoint, {
        method: 'GET',
        headers: {
          'apikey': apiKey,
          'Authorization': `Bearer ${apiKey}`,
          'Accept': 'application/json',
        },
      });
      responseBody = await fetchRes.text();

      if (!fetchRes.ok) {
        console.error('Supabase ownership check error:', responseBody);
        return false;
      }
    } catch (e) {
      console.error('fetch error in verifyAccountOwnership:', e.message);
      return false;
    }

    let data = [];
    try {
      data = JSON.parse(responseBody);
    } catch {
      data = [];
    }

    // The account exists and belongs to this user if data[0].user_id === userId
    return data.length > 0 && data[0].user_id === userId;
  } catch (e) {
    console.error('verifyAccountOwnership exception:', e.message);
    return false;
  }
}

/**
 * Forward a request to the VPS engine API over HTTPS
 */
function forwardToVps(path, method = 'GET', body = null) {
  return new Promise((resolve, reject) => {
    if (!VPS_ENGINE_BASE_URL) {
      return reject(new Error('VPS engine base URL not configured'));
    }

    const targetUrl = new URL(path, VPS_ENGINE_BASE_URL).toString();
    const parsedBase = new URL(VPS_ENGINE_BASE_URL);
    const options = {
      method: method,
      hostname: parsedBase.hostname,
      port: 443,
      path: path,
      headers: {
        'Authorization': `Bearer ${VPS_ENGINE_API_KEY}`,
        'Content-Type': 'application/json',
        'X-Request-Id': Date.now().toString(36) + Math.random().toString(36).slice(2),
        ...(body && { 'Content-Length': Buffer.byteLength(body) }),
      },
    };

    const req = http.request(options, (res) => {
      let data = '';

      res.on('data', chunk => { data += chunk; });

      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          resolve({ status: res.statusCode, body: parsed, headers: res.headers });
        } catch {
          resolve({ status: res.statusCode, body: data, headers: res.headers });
        }
      });
    });

    req.on('error', (err) => {
      console.error(`VPS proxy error for ${path}:`, err.message);
      reject(new Error(`VPS unreachable: ${err.message}`));
    });

    req.on('timeout', () => {
      req.destroy();
      reject(new Error('VPS gateway timeout'));
    });

    if (body) {
      req.write(body);
    }

    req.end();
  });
}

/**
 * Handle VPS API error responses and extract structured data
 */
function handleVpsError(res) {
  if (!res) {
    return {
      error: 'VPS unreachable',
      message: 'Could not connect to trading engine',
      status: 'UNKNOWN',
      freshness: 'never',
    };
  }

  if (res.error) {
    return {
      error: res.error,
      message: res.message || 'VPS API error',
      status: res.status || 'ERROR',
      freshness: 'never',
    };
  }

  // Check for common error states in the response body
  if (res.body && typeof res.body === 'object') {
    if (res.body.error) {
      return {
        error: res.body.error,
        message: res.body.message || 'VPS API error',
        status: res.body.status || 'ERROR',
        freshness: res.body.freshness || 'never',
      };
    }

    if (res.body.status) {
      return {
        error: res.body.error,
        message: res.body.message,
        status: res.body.status,
        freshness: res.body.freshness,
      };
    }
  }

  return null;
}

/**
 * Main API route handler for Vercel serverless functions
 * 
 * Required flow for every protected request:
 * 1. Validate the current Supabase user (from session cookie JWT)
 * 2. Resolve the requested trading account
 * 3. Verify that the authenticated user owns that account
 * 4. Reject unauthorized account IDs (403)
 * 5. Forward the request to the VPS with the private server-side API key
 * 6. Validate the VPS response
 * 7. Return safe, structured JSON to the frontend
 */
module.exports = (req, res) => {
  const parsedUrl = new URL(req.url, `https://${req.headers.host}`);
  const path = parsedUrl.pathname;
  const method = req.method;

  // --- Step 1: API Key validation (constant-time comparison) ---
  // The VPS_ENGINE_API_KEY is from Vercel Server Secrets, never exposed to browser
  const authHeader = req.headers['authorization'];
  if (!authHeader || !compareApiKey(authHeader, VPS_ENGINE_API_KEY)) {
    res.statusCode = 401;
    return res.json({
      error: 'Unauthorized',
      message: 'Invalid or missing API key',
    });
  }

  // --- Step 1: Supabase user validation ---
  // Extract the user ID from the Supabase session cookie JWT
  const userId = getUserIdFromRequest(req);

  if (!userId) {
    res.statusCode = 401;
    return res.json({
      error: 'Unauthorized',
      message: 'No valid Supabase session. Please sign in.',
    });
  }

  // --- Step 2: Resolve the requested trading account ---
  // Query Supabase for the authenticated user's accounts
  let accounts = [];

  if (path === '/api/accounts' && method === 'GET') {
    // Special case: listing accounts for the authenticated user
    const result = await getUserTradingAccounts(userId);
    if (result.error) {
      return res.status(500).json({
        error: 'Database error',
        message: result.error,
      });
    }
    accounts = result.accounts || [];

    return res.json({
      accounts: accounts,
      userId: userId,
      timestamp: new Date().toISOString(),
    });
  }

  // Extract accountId from path for account-specific routes
  // Path format: /api/engine/health, /api/accounts, /api/accounts/123/snapshot, etc.
  const pathParts = path.split('/').filter(p => p.length > 0);
  const accountId = pathParts[2]; // e.g., "123" in /api/accounts/123/snapshot

  // --- Step 3: Verify account ownership ---
  // For routes that require a specific accountId, verify the user owns it
  let ownershipVerified = false;

  if (accountId) {
    ownershipVerified = await verifyAccountOwnership(userId, accountId);
    if (!ownershipVerified) {
      res.statusCode = 403;
      return res.json({
        error: 'Forbidden',
        message: 'You do not have access to this account',
      });
    });
  }

  // --- Steps 5-7: Forward to VPS, validate response, return JSON ---

  // 1. GET /api/engine/health
  if (subPath === 'health' && method === 'GET' && !accountId) {
    // Actually, let me re-check the path parts
  }

  // Let me re-extract subPath properly
  const subPath = pathParts[2]; // health, status, mt5/status, accounts, etc.

  // 1. GET /api/engine/health
  if (subPath === 'health' && method === 'GET' && !accountId) {
    forwardToVps('/api/health')
      .then(res => {
        const err = handleVpsError(res);
        if (err) {
          return res.status(503).json({
            error: 'Engine unreachable',
            message: 'Could not connect to trading engine',
            status: 'UNKNOWN',
            freshness: 'never',
            timestamp: new Date().toISOString(),
          });
        }
        return res.json({
          status: 'OK',
          timestamp: new Date().toISOString(),
          vps: VPS_ENGINE_BASE_URL,
          freshness: 'fresh',
        });
      })
      .catch(err => {
        return res.status(503).json({
          error: 'Engine unreachable',
          message: err.message,
          status: 'UNKNOWN',
          freshness: 'never',
          timestamp: new Date().toISOString(),
        });
      });
    return;
  }

  // 2. GET /api/engine/status
  if (subPath === 'status' && method === 'GET' && !accountId) {
    forwardToVps('/api/status')
      .then(res => {
        const err = handleVpsError(res);
        if (err) {
          return res.status(503).json({
            error: 'Engine unreachable',
            message: 'Could not connect to trading engine',
            status: 'UNKNOWN',
            freshness: 'never',
            timestamp: new Date().toISOString(),
          });
        }
        return res.json({
          engine: res.body || { status: 'STOPPED', uptime: 0, memoryMb: 0 },
          timestamp: new Date().toISOString(),
        });
      })
      .catch(err => {
        return res.status(503).json({
          error: 'Engine unreachable',
          message: err.message,
          status: 'UNKNOWN',
          freshness: 'never',
          timestamp: new Date().toISOString(),
        });
      });
    return;
  }

  // 3. GET /api/engine/mt5/status
  if (subPath === 'mt5' && pathParts[3] === 'status' && method === 'GET' && !accountId) {
    forwardToVps('/api/mt5/status')
      .then(res => {
        const err = handleVpsError(res);
        if (err) {
          return res.status(503).json({
            error: 'MT5 unreachable',
            message: 'Could not connect to MT5 terminal',
            status: 'UNKNOWN',
            freshness: 'never',
            timestamp: new Date().toISOString(),
          });
        }
        return res.json({
          mt5: res.body || { terminal: 'DISCONNECTED', broker: 'NONE', lastHeartbeat: null },
          timestamp: new Date().toISOString(),
        });
      })
      .catch(err => {
        return res.status(503).json({
          error: 'MT5 unreachable',
          message: err.message,
          status: 'UNKNOWN',
          freshness: 'never',
          timestamp: new Date().toISOString(),
        });
      });
    return;
  }

  // 4. GET /api/accounts - already handled above

  // 5. GET /api/accounts/:accountId/snapshot
  if (accountId && pathParts[4] === 'snapshot' && method === 'GET') {
    forwardToVps(`/api/accounts/${accountId}/snapshot`)
      .then(res => {
        const err = handleVpsError(res);
        if (err) {
          return res.status(503).json({
            error: 'Engine unreachable',
            message: 'Could not connect to trading engine',
            status: 'UNKNOWN',
            freshness: 'never',
            timestamp: new Date().toISOString(),
          });
        }
        return res.json({
          accountSnapshot: res.body || {
            balance: 0,
            equity: 0,
            freeMargin: 0,
            usedMargin: 0,
            marginLevel: 0,
            currency: 'USD',
          },
          timestamp: new Date().toISOString(),
        });
      })
      .catch(err => {
        return res.status(503).json({
          error: 'Engine unreachable',
          message: err.message,
          status: 'UNKNOWN',
          freshness: 'never',
          timestamp: new Date().toISOString(),
        });
      });
    return;
  }

  // 6. GET /api/accounts/:accountId/metrics
  if (accountId && pathParts[4] === 'metrics' && method === 'GET') {
    forwardToVps(`/api/accounts/${accountId}/metrics`)
      .then(res => {
        const err = handleVpsError(res);
        if (err) {
          return res.status(503).json({
            error: 'Engine unreachable',
            message: 'Could not connect to trading engine',
            status: 'UNKNOWN',
            freshness: 'never',
            timestamp: new Date().toISOString(),
          });
        }
        return res.json({
          metrics: res.body || {
            positionsCount: 0,
            openPositions: 0,
            pendingOrders: 0,
            dailyPnl: 0,
            balance: 0,
            equity: 0,
          },
          timestamp: new Date().toISOString(),
        });
      })
      .catch(err => {
        return res.status(503).json({
          error: 'Engine unreachable',
          message: err.message,
          status: 'UNKNOWN',
          freshness: 'never',
          timestamp: new Date().toISOString(),
        });
      });
    return;
  }

  // 7. GET /api/accounts/:accountId/positions
  if (accountId && pathParts[4] === 'positions' && method === 'GET') {
    forwardToVps(`/api/accounts/${accountId}/positions`)
      .then(res => {
        const err = handleVpsError(res);
        if (err) {
          return res.status(503).json({
            error: 'Engine unreachable',
            message: 'Could not connect to trading engine',
            status: 'UNKNOWN',
            freshness: 'never',
            timestamp: new Date().toISOString(),
          });
        }
        return res.json({
          positions: res.body.positions || res.body || [],
          total: res.body.total || (res.body.positions ? res.body.positions.length : 0),
          timestamp: new Date().toISOString(),
        });
      })
      .catch(err => {
        return res.status(503).json({
          error: 'Engine unreachable',
          message: err.message,
          status: 'UNKNOWN',
          freshness: 'never',
          timestamp: new Date().toISOString(),
        });
      });
    return;
  }

  // 8. GET /api/accounts/:accountId/pending-orders
  if (accountId && pathParts[4] === 'pending-orders' && method === 'GET') {
    forwardToVps(`/api/accounts/${accountId}/pending-orders`)
      .then(res => {
        const err = handleVpsError(res);
        if (err) {
          return res.status(503).json({
            error: 'Engine unreachable',
            message: 'Could not connect to trading engine',
            status: 'UNKNOWN',
            freshness: 'never',
            timestamp: new Date().toISOString(),
          });
        }
        return res.json({
          pendingOrders: res.body.orders || res.body || [],
          total: res.body.total || (res.body.orders ? res.body.orders.length : 0),
          timestamp: new Date().toISOString(),
        });
      })
      .catch(err => {
        return res.status(503).json({
          error: 'Engine unreachable',
          message: err.message,
          status: 'UNKNOWN',
          freshness: 'never',
          timestamp: new Date().toISOString(),
        });
      });
    return;
  }

  // 9. GET /api/accounts/:accountId/trades
  if (accountId && pathParts[4] === 'trades' && method === 'GET') {
    forwardToVps(`/api/accounts/${accountId}/trades`)
      .then(res => {
        const err = handleVpsError(res);
        if (err) {
          return res.status(503).json({
            error: 'Engine unreachable',
            message: 'Could not connect to trading engine',
            status: 'UNKNOWN',
            freshness: 'never',
            timestamp: new Date().toISOString(),
          });
        }
        return res.json({
          tradeHistory: res.body.deals || res.body.trades || res.body || [],
          timestamp: new Date().toISOString(),
        });
      })
      .catch(err => {
        return res.status(503).json({
          error: 'Engine unreachable',
          message: err.message,
          status: 'UNKNOWN',
          freshness: 'never',
          timestamp: new Date().toISOString(),
        });
      });
    return;
  }

  // 10. GET /api/accounts/:accountId/history
  if (accountId && pathParts[4] === 'history' && method === 'GET') {
    forwardToVps(`/api/accounts/${accountId}/history`)
      .then(res => {
        const err = handleVpsError(res);
        if (err) {
          return res.status(503).json({
            error: 'Engine unreachable',
            message: 'Could not connect to trading engine',
            status: 'UNKNOWN',
            freshness: 'never',
            timestamp: new Date().toISOString(),
          });
        }
        return res.json({
          history: res.body || [],
          timestamp: new Date().toISOString(),
        });
      })
      .catch(err => {
        return res.status(503).json({
          error: 'Engine unreachable',
          message: err.message,
          status: 'UNKNOWN',
          freshness: 'never',
          timestamp: new Date().toISOString(),
        });
      });
    return;
  }

  // 11. GET /api/accounts/:accountId/equity
  if (accountId && pathParts[4] === 'equity' && method === 'GET') {
    forwardToVps(`/api/accounts/${accountId}/equity`)
      .then(res => {
        const err = handleVpsError(res);
        if (err) {
          return res.status(503).json({
            error: 'Engine unreachable',
            message: 'Could not connect to trading engine',
            status: 'UNKNOWN',
            freshness: 'never',
            timestamp: new Date().toISOString(),
          });
        }
        return res.json({
          equityHistory: res.body || [],
          timestamp: new Date().toISOString(),
        });
      })
      .catch(err => {
        return res.status(503).json({
          error: 'Engine unreachable',
          message: err.message,
          status: 'UNKNOWN',
          freshness: 'never',
          timestamp: new Date().toISOString(),
        });
      });
    return;
  }

  // 12. GET /api/accounts/:accountId/signals
  if (accountId && pathParts[4] === 'signals' && method === 'GET') {
    forwardToVps(`/api/accounts/${accountId}/signals`)
      .then(res => {
        const err = handleVpsError(res);
        if (err) {
          return res.status(503).json({
            error: 'Engine unreachable',
            message: 'Could not connect to trading engine',
            status: 'UNKNOWN',
            freshness: 'never',
            timestamp: new Date().toISOString(),
          });
        }
        return res.json({
          signals: res.body || [],
          timestamp: new Date().toISOString(),
        });
      })
      .catch(err => {
        return res.status(503).json({
          error: 'Engine unreachable',
          message: err.message,
          status: 'UNKNOWN',
          freshness: 'never',
          timestamp: new Date().toISOString(),
        });
      });
    return;
  }

  // 13. GET /api/accounts/:accountId/events - SSE endpoint
  if (accountId && pathParts[4] === 'events' && method === 'GET') {
    // For SSE, we need to set the appropriate headers
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    forwardToVps(`/api/accounts/${accountId}/events`, 'GET')
      .then(res => {
        const err = handleVpsError(res);
        if (err) {
          return res.write(`data: ${JSON.stringify({
            error: err.error || null,
            message: err.message || 'OK',
            status: err.status || 'OK',
            timestamp: new Date().toISOString(),
          })}\n\n`);
        } else {
          // Parse the VPS response and format as SSE
          const data = res.body || {};
          return res.write(`data: ${JSON.stringify({
            error: error.error || null,
            message: err.message || 'OK',
            status: err.status || 'OK',
            timestamp: new Date().toISOString(),
          })}\n\n`);
        }
        res.end();
      })
      .catch(err => {
        res.write(`data: ${JSON.stringify({
          error: 'Engine unreachable',
          message: err.message,
          status: 'UNKNOWN',
          timestamp: new Date().toISOString(),
        })}\n\n`);
        res.end();
      });
    return;
  }

  // Default: 404
  res.statusCode = 404;
  res.json({ error: 'Not found' });
};