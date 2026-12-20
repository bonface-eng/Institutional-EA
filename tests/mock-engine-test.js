// Mock Engine Integration Test
// Tests the VPS gateway against the mock engine at http://127.0.0.1:9876
// 
// Run: cd C:\Users\Gackstone_Baraka\Downloads\BM\ Institutional\ EA && node tests\mock-engine-test.js
//
// Note: The gateway runs at 127.0.0.1:8765, the mock engine at 127.0.0.1:9876.
// This test script verifies gateway <-> mock engine integration.

var http = require("http");
var gatewayPort = 8765;
var mockEnginePort = 9876;

// Start mock engine in a child process
function startMockEngine() {
  var child = require("child_process").fork(__dirname + "/mock-engine.js", [], {
    silent: true
  });
  child.on("message", function(msg) {
    if (msg === "ready") {
      console.log("Mock engine fork ready");
    }
  });
  return child;
}

// Actually, let's just start it as a separate process
console.log("Mock Engine Integration Tests");
console.log("=============================");
console.log("");

// Test 1: Mock engine status
function testStatus() {
  return new Promise(function(resolve) {
    var options = {
      hostname: "127.0.0.1",
      port: mockEnginePort,
      path: "/api/status",
      method: "GET"
    };

    var req = http.request(options, function(res) {
      var data = "";

      res.on("data", function(chunk) {
        data += chunk;
      });

      res.on("end", function() {
        try {
          var parsed = JSON.parse(data);
          console.log("Test 1 - Mock Status: OK");
          console.log("  Status:", parsed.status);
          console.log("  Trading enabled:", parsed.tradingEnabled);
          resolve(parsed.status === "STOPPED");
        } catch (e) {
          console.log("Test 1 - Mock Status: FAIL - parse error");
          console.log("  Raw:", data.substring(0, 200));
          resolve(false);
        }
      });
    });

    req.on("error", function(e) {
      console.log("Test 1 - Mock Status: FAIL - connection error");
      console.log("  Error:", e.message);
      resolve(false);
    });

    req.end();
  });
}

// Test 2: Mock metrics
function testMetrics() {
  return new Promise(function(resolve) {
    var options = {
      hostname: "127.0.0.1",
      port: mockEnginePort,
      path: "/api/metrics",
      method: "GET"
    };

    var req = http.request(options, function(res) {
      var data = "";

      res.on("data", function(chunk) {
        data += chunk;
      });

      res.on("end", function() {
        try {
          var parsed = JSON.parse(data);
          console.log("Test 2 - Mock Metrics: OK");
          console.log("  Positions count:", parsed.positionsCount);
          console.log("  Balance:", parsed.balance);
          console.log("  Equity:", parsed.equity);
          resolve(true);
        } catch (e) {
          console.log("Test 2 - Mock Metrics: FAIL - parse error");
          resolve(false);
        }
      });
    });

    req.on("error", function(e) {
      console.log("Test 2 - Mock Metrics: FAIL - connection error");
      resolve(false);
    });

    req.end();
  });
}

// Test 3: Mock positions
function testPositions() {
  return new Promise(function(resolve) {
    // Add a test position first
    positions = [{ticket: 12345, symbol: "XAUUSD", orderType: "BUY", volume: 0.1, sl: 1800, tp: 1850, profit: 0}];

    var options = {
      hostname: "127.0.0.1",
      port: mockEnginePort,
      path: "/api/positions",
      method: "GET"
    };

    var req = http.request(options, function(res) {
      var data = "";

      res.on("data", function(chunk) {
        data += chunk;
      });

      res.on("end", function() {
        try {
          var parsed = JSON.parse(data);
          console.log("Test 3 - Mock Positions: OK");
          console.log("  Positions count:", parsed.total);
          console.log("  First position symbol:", parsed.positions[0] ? parsed.positions[0].symbol : "none");
          resolve(true);
        } catch (e) {
          console.log("Test 3 - Mock Positions: FAIL - parse error");
          resolve(false);
        }
      });
    });

    req.on("error", function(e) {
      console.log("Test 3 - Mock Positions: FAIL - connection error");
      resolve(false);
    });

    req.end();
  });
}

// Test 4: Mock emergency kill switch
function testEmergencyKill() {
  return new Promise(function(resolve) {
    var options = {
      hostname: "127.0.0.1",
      port: mockEnginePort,
      path: "/api/trade/emergency-kill-switch",
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      }
    };

    var data = JSON.stringify({});

    var req = http.request(options, function(res) {
      var data = "";

      res.on("data", function(chunk) {
        data += chunk;
      });

      res.on("end", function() {
        try {
          var parsed = JSON.parse(data);
          console.log("Test 4 - Mock Emergency Kill: OK");
          console.log("  Message:", parsed.message);
          resolve(parsed.success === true);
        } catch (e) {
          console.log("Test 4 - Mock Emergency Kill: FAIL - parse error");
          resolve(false);
        }
      });
    });

    req.on("error", function(e) {
      console.log("Test 4 - Mock Emergency Kill: FAIL - connection error");
      resolve(false);
    });

    req.write(data);
    req.end();
  });
}

// Run all tests
function runTests() {
  console.log("Running mock engine integration tests...\n");

  testStatus().then(function(s) {
    testMetrics().then(function(s) {
      testPositions().then(function(s) {
        testEmergencyKill().then(function(s) {
          console.log("\n=== All tests complete ===");
          // Shutdown mock engine would happen on process exit
        });
      });
    });
  });
}

runTests();