const express = require("express");
const cors = require("cors");
require("dotenv").config();
const { TTLCache, DEFAULT_TTL_MS, DEFAULT_CLEANUP_INTERVAL_MS } = require("./cache");

const app = express();

app.use(cors());
app.use(express.json());

const PORT = Number(process.env.PORT) || 5000;
const GITHUB_TOKEN = process.env.GITHUB_TOKEN;
const cache = new TTLCache({
  ttlMs: process.env.CACHE_TTL_MS || DEFAULT_TTL_MS,
  cleanupIntervalMs:
    process.env.CACHE_CLEANUP_INTERVAL_MS || DEFAULT_CLEANUP_INTERVAL_MS,
});

// Backend health check
app.get("/api/health", (req, res) => {
  res.json({
    status: "GitSight backend is running!",
    authenticated: Boolean(GITHUB_TOKEN),
  });
});

// Cache statistics endpoint
app.get("/api/cache/stats", (req, res) => {
  res.json(cache.getStats());
});

// Generic GitHub API proxy with TTL caching
app.use("/api", async (req, res) => {
  try {
    if (!GITHUB_TOKEN) {
      return res.status(500).json({
        error: "GitHub token is not configured on the server.",
      });
    }

    const githubPath = req.originalUrl.replace(/^\/api/, "");
    const cacheKey = req.method === "GET" ? `GET:${githubPath}` : null;

    if (cacheKey) {
      const cached = cache.get(cacheKey);
      if (cached !== undefined) {
        res.set("X-Cache", "HIT");
        return res.status(200).json(cached);
      }
    }

    const response = await fetch(
      `https://api.github.com${githubPath}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${GITHUB_TOKEN}`,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
        },
      }
    );

    const data = await response.json();

    if (!response.ok) {
      return res.status(response.status).json({
        error: data.message || "GitHub API request failed",
      });
    }

    if (cacheKey && response.status === 200) {
      cache.set(cacheKey, data);
      res.set("X-Cache", "MISS");
    }

    res.status(response.status).json(data);

  } catch (error) {
    console.error("GitHub proxy error:", error.message);

    res.status(500).json({
      error: "Unable to communicate with GitHub API.",
    });
  }
});

// Start server
if (require.main === module) {
  const server = app.listen(PORT, () => {
    console.log(`GitSight backend running at http://localhost:${PORT}`);
  });

  const shutdown = () => {
    cache.destroy();
    server.close(() => process.exit(0));
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

module.exports = { app, cache };