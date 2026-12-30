import express from 'express';
import dotenv from 'dotenv';
import cors from 'cors';

import connectDB from './config/db.js';
import authRoutes from './routes/authRoutes.js';

import matchRoutes from './routes/matchRoutes.js';
import { startMatchSimulator, stopMatchSimulator } from './services/matchSimulator.js';
import { commentaryWorker } from './services/commentaryService.js';

import { createServer } from 'node:http';
import mongoose from 'mongoose';
import { initializeWebSocket } from './services/websocket.js';
import { createGracefulShutdown } from './services/gracefulShutdown.js';
import { createHealthHandler } from './controllers/healthController.js';
import { recoverAllPendingPredictionSettlements } from './services/predictionService.js';
import {
  createCorsOptions,
  shouldStartDemoSimulator,
  validateProductionEnvironment,
} from './config/productionSafety.js';

dotenv.config();

validateProductionEnvironment(process.env);

const app = express();

const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors(createCorsOptions(process.env)));

app.use(express.json());

// Health check API
app.get('/api/health', createHealthHandler(() => mongoose.connection.readyState));

// Authentication routes
app.use('/api/auth', authRoutes);

// Match routes
app.use('/api/matches', matchRoutes);

// Start server after database connection
const startServer = async () => {
  try {
    await connectDB();
    await recoverAllPendingPredictionSettlements();

    // Create a shared HTTP server for Express and WebSocket.
    const httpServer = createServer(app);

    // Initialize WebSocket on the HTTP server.
    const websocketServer = initializeWebSocket(httpServer);

    // Start background commentary worker to recover pending/expired jobs.
    commentaryWorker.start();

    // Start listening for HTTP and WebSocket connections.
    httpServer.listen(PORT, () => {
      console.log(`Server running on port ${PORT}`);
      if (shouldStartDemoSimulator(process.env)) {
        startMatchSimulator("demo");
      } else {
        console.log("Demo simulator is disabled (set DEMO_SIMULATOR_ENABLED=true to enable). ");
      }

      const shutdown = createGracefulShutdown({
        httpServer,
        websocketServer,
        stopSimulator: async () => {
          await stopMatchSimulator("demo");
          await commentaryWorker.stop();
        },
        disconnectDatabase: () => mongoose.disconnect(),
      });
      process.once("SIGTERM", () => { void shutdown("SIGTERM"); });
      process.once("SIGINT", () => { void shutdown("SIGINT"); });
    });

  } catch (error) {
    console.error(`Server startup failed: ${error.message}`);
    process.exit(1);
  }
};

startServer();
