import dotenv from "dotenv";
import mongoose from "mongoose";

import connectDB from "../config/db.js";
import Match from "../models/Match.js";
import {
  buildInitialInnings,
  getFormatConfig,
} from "../services/matchHelpers.js";

dotenv.config();

// Usage:
//   node seed/seedDemoMatch.js
//   node seed/seedDemoMatch.js demo-t20 T20 20
//   node seed/seedDemoMatch.js demo-odi ODI 50
//   node seed/seedDemoMatch.js demo-test TEST
const [, , matchIdArg, formatArg, maxOversArg] = process.argv;
const matchId = matchIdArg || "demo";
const format = (formatArg || "T20").toUpperCase();

const seedDemoMatch = async () => {
  try {
    if (!["T20", "ODI", "TEST"].includes(format)) {
      throw new Error("Invalid format. Use T20, ODI, or TEST.");
    }

    const formatConfig = getFormatConfig(format);
    let maxOvers = formatConfig.maxOvers;

    if (maxOversArg !== undefined) {
      if (maxOversArg === "null" && format === "TEST") {
        maxOvers = null;
      } else {
        const parsed = Number(maxOversArg);

        if (!Number.isInteger(parsed) || parsed < 1) {
          throw new Error("maxOvers must be a positive integer.");
        }

        maxOvers = parsed;
      }
    }

    await connectDB();

    const existingMatch = await Match.findOne({ matchId });

    if (existingMatch) {
      console.log(
        `Match "${matchId}" already exists (status: ${existingMatch.status}). Skipping without modifying existing data.`,
      );
      console.log(
        "To create a separate clean match, run: node seed/seedDemoMatch.js demo-t20 T20 20",
      );
      return;
    }

    const teamA = { name: "India", shortName: "IND" };
    const teamB = { name: "Australia", shortName: "AUS" };

    const created = await Match.create({
      matchId,
      format,
      maxOvers,
      teamA,
      teamB,
      status: "live",
      currentInnings: 1,
      innings: buildInitialInnings({
        format,
        teamAName: teamA.name,
        teamBName: teamB.name,
      }),
      target: null,
      winner: null,
      result: null,
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      lastSeq: 0,
      predictionVersion: 0,
    });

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

seedDemoMatch();
