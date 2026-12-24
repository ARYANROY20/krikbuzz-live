import dotenv from "dotenv";
import mongoose from "mongoose";

import connectDB from "../config/db.js";
import { getFormatConfig } from "../services/matchHelpers.js";

dotenv.config();

// Non-destructive, idempotent migration for legacy Match documents created
// before `format`, `maxOvers`, and `innings` existed.
//
// Usage:
//   node seed/migrateMatchesToInnings.js
//   node seed/migrateMatchesToInnings.js --apply
//
// Preserves all historical balls, predictions, sequences, and match totals
// verbatim (including legacy demo wicket counts > 10).
const applyMigration = process.argv.includes("--apply");
const dryRun = !applyMigration;

const buildLegacyInnings = (doc, format) => {
  const { maxInnings } = getFormatConfig(format);
  const currentInnings = doc.currentInnings ?? 1;
  const teamAName = doc.teamA?.name ?? "Team A";
  const teamBName = doc.teamB?.name ?? "Team B";

  const innings = [];

  for (let i = 1; i <= maxInnings; i += 1) {
    const teamABats = i % 2 === 1;
    const battingTeam = teamABats ? teamAName : teamBName;
    const bowlingTeam = teamABats ? teamBName : teamAName;

    if (i === currentInnings) {
      const completionReason =
        doc.status === "completed" && (doc.wickets ?? 0) >= 10
          ? "all_out"
          : null;

      innings.push({
        inningsNumber: i,
        battingTeam,
        bowlingTeam,
        runs: doc.runs ?? 0,
        wickets: doc.wickets ?? 0,
        legalBalls: doc.legalBalls ?? 0,
        target: doc.target ?? null,
        status: doc.status ?? "upcoming",
        completionReason,
      });
    } else if (i < currentInnings) {
      innings.push({
        inningsNumber: i,
        battingTeam,
        bowlingTeam,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        target: null,
        status: "completed",
        completionReason: null,
      });
    } else {
      innings.push({
        inningsNumber: i,
        battingTeam,
        bowlingTeam,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        target: null,
        status: "upcoming",
        completionReason: null,
      });
    }
  }

  return innings;
};

const migrateMatches = async () => {
  try {
    await connectDB();

    const collection = mongoose.connection.db.collection("matches");
    const docs = await collection.find({}).toArray();

    console.log(
      `Inspecting ${docs.length} match document(s)${dryRun ? " [DRY RUN]" : ""}...`,
    );

    let updatedCount = 0;

    for (const doc of docs) {
      const updates = {};
      const format = doc.format || "T20";

      if (!doc.format) {
        updates.format = format;
      }

      if (doc.maxOvers === undefined) {
        updates.maxOvers = getFormatConfig(format).maxOvers;
      }

      if (!Array.isArray(doc.innings) || doc.innings.length === 0) {
        updates.innings = buildLegacyInnings(doc, format);
      }

      if (doc.target === undefined) {
        updates.target = null;
      }

      if (doc.winner === undefined) {
        updates.winner = null;
      }

      if (doc.result === undefined) {
        updates.result = null;
      }

      if (Object.keys(updates).length === 0) {
        console.log(`- ${doc.matchId}: already up to date.`);
        continue;
      }

      console.log(`- ${doc.matchId}: ${dryRun ? "would set" : "setting"}`, updates);

      if (!dryRun) {
        await collection.updateOne({ _id: doc._id }, { $set: updates });
      }

      updatedCount += 1;
    }

    console.log(
      `Done. ${updatedCount} document(s) ${dryRun ? "would be updated" : "updated"}. No balls, predictions, or sequences were modified.`,
    );
  } catch (error) {
    console.error("Migration failed:", error.message);
    process.exitCode = 1;
  } finally {
    await mongoose.connection.close();
  }
};

migrateMatches();
