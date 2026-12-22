
import dotenv from "dotenv";
import mongoose from "mongoose";

import connectDB from "../config/db.js";
import Match from "../models/Match.js";
import Ball from "../models/Ball.js";
import { processBall } from "../services/ballEngine.js";

dotenv.config();

const testBallEngine = async () => {
  try {
    await connectDB();

    // Reset the demo match for a clean test.
    await Ball.deleteMany({ matchId: "demo" });

    await Match.updateOne(
      { matchId: "demo" },
      {
        $set: {
          runs: 0,
          wickets: 0,
          legalBalls: 0,
          lastSeq: 0,
          status: "live",
        },
      }
    );

    const deliveries = [
      { batter: "Rohit Sharma", bowler: "Mitchell Starc", runs: 1 },
      { batter: "Virat Kohli", bowler: "Mitchell Starc", runs: 0 },
      { batter: "Rohit Sharma", bowler: "Mitchell Starc", extras: 1, extraType: "wide" },
      { batter: "Rohit Sharma", bowler: "Mitchell Starc", extras: 1, extraType: "no-ball" },
      { batter: "Rohit Sharma", bowler: "Mitchell Starc", runs: 4 },
      { batter: "Virat Kohli", bowler: "Mitchell Starc", runs: 2 },
      { batter: "Virat Kohli", bowler: "Mitchell Starc", extras: 1, extraType: "bye" },
      { batter: "Virat Kohli", bowler: "Mitchell Starc", runs: 1 },
    ];

    for (const delivery of deliveries) {
      const result = await processBall("demo", delivery);

      console.log(
        `Seq ${result.ball.seq} | ${result.ball.extraType || "normal"} | Score: ${result.scoreboard.runs}/${result.scoreboard.wickets} | Overs: ${result.scoreboard.overs}`
      );
    }

    const finalMatch = await Match.findOne({ matchId: "demo" });

    console.log("\nFinal scoreboard:");
    console.log({
      runs: finalMatch.runs,
      wickets: finalMatch.wickets,
      legalBalls: finalMatch.legalBalls,
      lastSeq: finalMatch.lastSeq,
    });
  } catch (error) {
    console.error("Ball engine test failed:", error);
  } finally {
    await mongoose.connection.close();
  }
};

testBallEngine();
