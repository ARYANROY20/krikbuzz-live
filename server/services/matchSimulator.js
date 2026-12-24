import { processBall } from "./ballEngine.js";
import {
  broadcastBall,
  broadcastInningsTransition,
  broadcastMatchComplete,
} from "./websocket.js";
import { evaluateCompletedOver } from "./predictionService.js";

const teamPlayers = {
  India: [
    "Rohit Sharma",
    "Virat Kohli",
    "Shubman Gill",
    "KL Rahul",
    "Suryakumar Yadav",
    "Hardik Pandya",
  ],
  Australia: [
    "Mitchell Starc",
    "Pat Cummins",
    "Josh Hazlewood",
    "Adam Zampa",
    "Glenn Maxwell",
    "Travis Head",
  ],
};

const defaultBatters = teamPlayers.India;
const defaultBowlers = teamPlayers.Australia;

const outcomes = [
  { runs: 0, probability: 30 },
  { runs: 1, probability: 25 },
  { runs: 2, probability: 10 },
  { runs: 3, probability: 2 },
  { runs: 4, probability: 18 },
  { runs: 6, probability: 10 },
  { extras: 1, extraType: "wide", probability: 3 },
  { extras: 1, extraType: "no-ball", probability: 1 },
  { runs: 0, isWicket: true, wicketType: "bowled", probability: 1 },
];

const getRandomItem = (items) => {
  return items[Math.floor(Math.random() * items.length)];
};

// Select an outcome using its probability.
const getRandomOutcome = () => {
  const random = Math.random() * 100;
  let cumulativeProbability = 0;

  for (const outcome of outcomes) {
    cumulativeProbability += outcome.probability;

    if (random < cumulativeProbability) {
      return outcome;
    }
  }

  return outcomes[0];
};

const generateDelivery = (activeBattingTeam, activeBowlingTeam) => {
  const batterList = teamPlayers[activeBattingTeam] || defaultBatters;
  const bowlerList = teamPlayers[activeBowlingTeam] || defaultBowlers;

  return {
    batter: getRandomItem(batterList),
    bowler: getRandomItem(bowlerList),
    ...getRandomOutcome(),
  };
};

// Start the automatic demo match simulator.
export const startMatchSimulator = (matchId = "demo", intervalMs = 2500) => {
  console.log(`Starting simulator for match: ${matchId}`);

  let stopped = false;
  let timeout;
  let currentBattingTeam = "India";
  let currentBowlingTeam = "Australia";

  const runNextBall = async () => {
    if (stopped) return;

    try {
      const delivery = generateDelivery(
        currentBattingTeam,
        currentBowlingTeam,
      );

      const result = await processBall(matchId, delivery);

      // Broadcast the delivery immediately (including the final ball of an
      // innings or match) so prediction evaluation never delays live updates.
      broadcastBall(matchId, result.ball);

      // Evaluate predictions when the sixth legal delivery completes an over.
      // Always pass the ball's own innings/over in case the match just moved
      // to the next innings.
      if (result.ball.ball === 6 && result.scoreboard.legalBalls % 6 === 0) {
        evaluateCompletedOver({
          matchId,
          innings: result.ball.innings,
          over: result.ball.over,
        }).catch((error) => {
          console.error("Prediction evaluation error:", error.message);
        });
      }

      const targetInfo =
        result.scoreboard.target !== null
          ? ` | Target ${result.scoreboard.target}`
          : "";

      console.log(
        `Inn ${result.ball.innings} | Ball ${result.ball.seq} | ` +
          `${result.ball.totalRuns} runs | ` +
          `${result.scoreboard.runs}/${result.scoreboard.wickets} | ` +
          `${result.scoreboard.overs} overs${targetInfo}`,
      );

      if (result.inningsTransition) {
        broadcastInningsTransition(matchId, result.inningsTransition);
        currentBattingTeam = result.inningsTransition.currentInnings.battingTeam;
        currentBowlingTeam = result.inningsTransition.currentInnings.bowlingTeam;

        console.log(
          `Innings ${result.inningsTransition.fromInnings} completed ` +
            `(${result.inningsTransition.completionReason}) -> ` +
            `Starting Innings ${result.inningsTransition.toInnings}` +
            (result.inningsTransition.target !== null
              ? ` | Target: ${result.inningsTransition.target}`
              : ""),
        );
      }

      if (result.matchCompleted || result.matchState.status !== "live") {
        broadcastMatchComplete(matchId, {
          seq: result.ball.seq,
          status: result.matchState.status,
          winner: result.matchState.winner,
          result: result.matchState.result,
          target: result.matchState.target,
          completionReason: result.scoreboard.completionReason,
          innings: result.matchState.innings,
        });

        stopped = true;
        console.log(
          `Match completed for ${matchId}` +
            (result.matchState.result ? `: ${result.matchState.result}` : ""),
        );
        return;
      }

      // Sync team lists with the currently active innings in case the simulator
      // attached to an already-in-progress second innings.
      const activeInningsState = result.matchState.innings?.find(
        (item) => item.inningsNumber === result.matchState.currentInnings,
      );

      if (activeInningsState) {
        currentBattingTeam = activeInningsState.battingTeam;
        currentBowlingTeam = activeInningsState.bowlingTeam;
      }
    } catch (error) {
      console.error("Simulator error:", error.message);

      // Stop if the match is no longer available, live, or accepting deliveries.
      if (
        error.message === "Match not found" ||
        error.message === "Match is not live" ||
        error.message === "Innings is already complete"
      ) {
        stopped = true;
        return;
      }
    }

    if (!stopped) {
      timeout = setTimeout(runNextBall, intervalMs);
    }
  };

  runNextBall();

  // Return a function to stop the simulator.
  return () => {
    stopped = true;
    clearTimeout(timeout);
    console.log(`Stopped simulator for match: ${matchId}`);
  };
};
