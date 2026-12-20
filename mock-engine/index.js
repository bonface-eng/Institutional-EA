// Mock Engine Server for VPS Gateway testing
// Replicates the endpoints the gateway proxies to 127.0.0.1:8765
// No real MT5 interaction — completely in-memory for safe testing

var http = require("http");

var engineState = {
  status: "STOPPED", // STOPPED | STARTING | RUNNING | PAUSED | ERROR
  uptime: 0,
  memoryMb: 0,
};

var metrics = {
  positionsCount: 0,
  openPositions: 0,
  pendingOrders: 0,
  dailyPnl: 0,
  balance: 10000,
  equity: 10000,
};

// Simulated positions and orders
var positions = [];
var pendingOrders = [];

// ---- Helper: send JSON response ----
function sendJson(res, data, statusCode) {
  statusCode = statusCode || 200;
  res.writeHead(statusCode, {"Content-Type": "application/json"});
  res.end(JSON.stringify(data));
}

// ---- Helper: SSE response setup ----
function setupSse(res) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no", // disable nginx buffering
  });
  res.write(": connected\n\n");
}

// ---- Mock engine commands ----
function handleStatus(req, res) {
  sendJson(res, {
    status: engineState.status,
    uptime: engineState.uptime,
    memoryMb: engineState.memoryMb,
    tradingEnabled: true, // gateway controls this
  });
}

function handleMetrics(req, res) {
  sendJson(res, {
    ...metrics,
    tradingEnabled: true,
  });
}

function handlePositions(req, res) {
  sendJson(res, {
    positions: positions,
    total: positions.length,
  });
}

function handlePendingOrders(req, res) {
  sendJson(res, {
    orders: pendingOrders,
    total: pendingOrders.length,
  });
}

function handleCloseAll(req, res) {
  // Confirm flag already checked by gateway
  var closed = [];
  var failed = [];

  for (var i = 0; i < positions.length; i++) {
    // Simulate close
    closed.push(positions[i].ticket);
  }

  engineState.status = "STOPPED";
  metrics.positionsCount = 0;
  metrics.openPositions = 0;
  positions = [];

  sendJson(res, {
    success: true,
    closed_count: closed.length,
    failed_count: failed.length,
    closed_tickets: closed,
    message: "Liquidated " + closed.length + " open positions",
  });
}

function handleEmergencyKillSwitch(req, res) {
  // Always works regardless of TRADING_ENABLED
  engineState.status = "STOPPED";
  metrics = {
    positionsCount: 0,
    openPositions: 0,
    pendingOrders: 0,
    dailyPnl: 0,
    balance: 10000,
    equity: 10000,
  };

  positions = [];
  pendingOrders = [];

  sendJson(res, {
    success: true,
    message: "Emergency kill switch activated — all trading stopped",
  });
}

// ---- SSE event stream ----
function handleEvents(req, res) {
  setupSse(res);

  var intervalId = setInterval(function() {
    // Send heartbeat/engine state event every ~25 seconds (matching gateway)
    var now = Date.now();
    res.write("event: engine_state\n");
    res.write("data: " + JSON.stringify({
      type: "engine_state",
      status: engineState.status,
      timestamp: now,
      trading: engineState.status === "RUNNING",
    }) + "\n\n";

    // Also send snapshot with current metrics
    res.write("event: snapshot\n");
    res.write("data: " + JSON.stringify({
      type: "snapshot",
      account: metrics,
      positions: positions,
      timestamp: now,
    }) + "\n\n");
  }, 25000);

  // Send a position update every 15 seconds if there are positions
  var posInterval = setInterval(function() {
    if (positions.length > 0) {
      res.write("event: mt5_sync\n");
      var posData = positions.map(function(p) {
        return {
          ticket: p.ticket,
          symbol: p.symbol,
          type: p.orderType,
          volume: p.volume,
          sl: p.sl,
          tp: p.tp,
          profit: p.profit,
        };
      });
      res.write("data: " + JSON.stringify({
        type: "mt5_sync",
        positions: posData,
        timestamp: Date.now(),
      }) + "\n\n");
    }
  }, 15000);

  // Handle cleanup on client disconnect
  req.on("close", function() {
    clearInterval(intervalId);
    clearInterval(posInterval);
    res.end();
  });

  // Handle errors
  req.on("error", function(e) {
    clearInterval(intervalId);
    clearInterval(posInterval);
    res.end();
  });
}

// ---- Route handler ----
var server = http.createServer(function(req, res) {
  var url = req.url || "/";
  var method = req.method || "GET";

  // Security headers
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");

  // Route based on path
  if (url === "/api/status" && method === "GET") {
    handleStatus(req, res);
  } else if (url === "/api/metrics" && method === "GET") {
    handleMetrics(req, res);
  } else if (url === "/api/positions" && method === "GET") {
    handlePositions(req, res);
  } else if (url === "/api/pending-orders" && method === "GET") {
    handlePendingOrders(req, res);
  } else if (url === "/api/trade/close-all" && method === "POST") {
    // Gateway already validates confirm flag + TRADING_ENABLED
    handleCloseAll(req, res);
  } else if (url === "/api/trade/emergency-kill-switch" && method === "POST") {
    handleEmergencyKillSwitch(req, res);
  } else if (url === "/api/events" && method === "GET") {
    handleEvents(req, res);
  } else {
    // 404 for any unlisted path — strict allowlist enforcement
    res.writeHead(404,{"Content-Type": "application/json"});
    res.end(JSON.stringify({error: "Not found"}));
  }
}

// ---- Start server on 127.0.0.1:9876 (different port for mock) ----
var MockEnginePort = 9876;
var MockEngineHost = "127.0.0.1";

server.listen(MockEnginePort, MockEngineHost, function() {
  console.log("Mock Engine running at http://" + MockEngineHost + ":" + MockEnginePort);
  console.log(" Routes: /api/status, /api/metrics, /api/positions, /api/pending-orders");
  console.log(" /api/trade/close-all (POST), /api/trade/emergency-kill-switch (POST)");
  console.log(" /api/events (SSE stream)");
  console.log(" All other paths -> 404 (allowlist enforcement)");
});