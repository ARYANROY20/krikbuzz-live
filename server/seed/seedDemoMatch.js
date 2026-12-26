import dotenv from "dotenv";
import mongoose from "mongoose";

import connectDB from "../config/db.js";
import Match from "../models/Match.js";
import {
  buildDemoMatchDocument,
  createMatchIfNotExists,
  parseDemoMatchArgs,
} from "./demoMatchConfig.js";

dotenv.config();

// Usage:
//   node seed/seedDemoMatch.js
//   node seed/seedDemoMatch.js demo-t20 T20 20
//   node seed/seedDemoMatch.js demo-odi ODI 50
//   node seed/seedDemoMatch.js demo-test TEST
//   node seed/seedDemoMatch.js ca-vs-cb-t20-2026-12-27 T20 20 CA CA CB CB

const seedDemoMatch = async (args) => {
  let config;
  try {
    config = parseDemoMatchArgs(args);
  } catch (error) {
    console.error("Demo match seeding failed:", error.message);
    process.exitCode = 1;
    return;
  }

  try {
    await connectDB();
    const result = await createMatchIfNotExists(Match, buildDemoMatchDocument(config));
    if (!result.created) {
      console.log(
        `Match "${config.matchId}" already exists (status: ${result.match.status}). Skipping without modifying existing data.`,
      );
      console.log(
        "Choose a different matchId to create a separate clean match.",
      );
      return;
    }

    const { match: created } = result;
    console.log(
      `Created clean match "${created.matchId}" (${created.format}, maxOvers: ${created.maxOvers}, innings: ${created.innings.length}).`,
    );
  } catch (error) {
    console.error("Demo match seeding failed:", error.message);
    process.exitCode = 1;
  } finally {
    await mongoose.connection.close();
  }
};

seedDemoMatch(process.argv.slice(2));
