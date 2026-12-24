import express from 'express';
import dotenv from 'dotenv';
import cors from 'cors';

import connectDB from './config/db.js';
import authRoutes from './routes/authRoutes.js';

import matchRoutes from './routes/matchRoutes.js';
import { startMatchSimulator } from './services/matchSimulator.js';

import { createServer } from 'node:http';
import { initializeWebSocket } from './services/websocket.js';

dotenv.config();

const app = express();

const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors({
    origin: process.env.CLIENT_URL
}));

app.use(express.json());

// Health check API
app.get('/api/health', (req, res) => {
    res.status(200).json({
        status: 'ok'
    });
});

// Authentication routes
app.use('/api/auth', authRoutes);

// Match routes
app.use('/api/matches', matchRoutes);

// Start server after database connection
const startServer = async () => {
  try {
    await connectDB();

    // Create a shared HTTP server for Express and WebSocket.
    const httpServer = createServer(app);

    // Initialize WebSocket on the HTTP server.
    initializeWebSocket(httpServer);

    // Start listening for HTTP and WebSocket connections.
    httpServer.listen(PORT, () => {
      console.log(`Server running on port ${PORT}`);
      const setting = process.env.DEMO_SIMULATOR_ENABLED?.toLowerCase();
      const enabled = setting === "true" || (setting !== "false" && process.env.NODE_ENV === "production");
      if (enabled) {
        startMatchSimulator("demo");
      } else {
        console.log("Demo simulator is disabled (set DEMO_SIMULATOR_ENABLED=true to enable). ");
      }
    });

  } catch (error) {
    console.error(`Server startup failed: ${error.message}`);
    process.exit(1);
  }
};

startServer();
