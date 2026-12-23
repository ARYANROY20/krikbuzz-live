import { processBall } from "./ballEngine.js";
import { broadcastBall } from "./websocket.js";

const batters = [
  "Rohit Sharma",
  "Virat Kohli",
  "Shubman Gill",
  "KL Rahul",
  "Hardik Pandya",
];

const bowlers = [
  "Mitchell Starc",
  "Pat Cummins",
  "Josh Hazlewood",
  "Adam Zampa",
];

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

const generateDelivery = () => {
  return {
    batter: getRandomItem(batters),
    bowler: getRandomItem(bowlers),
    ...getRandomOutcome(),
  };
};

// Start the automatic demo match.
export const startMatchSimulator = (matchId = "demo") => {
  console.log(`Starting simulator for match: ${matchId}`);

  let stopped = false;
  let timeout;

  const runNextBall = async () => {
    if (stopped) return;

    try {
      const delivery = generateDelivery();

      const result = await processBall(matchId, delivery);

      // Broadcast the saved delivery to connected fans.
      broadcastBall(matchId, result.ball);

      console.log(
        `Ball ${result.ball.seq} | ${result.ball.totalRuns} runs | ` +
        `${result.scoreboard.runs}/${result.scoreboard.wickets} | ` +
        `${result.scoreboard.overs} overs`
      );
    } catch (error) {
      console.error("Simulator error:", error.message);

      // Stop if the match is no longer available or live.
      if (
        error.message === "Match not found" ||
        error.message === "Match is not live"
      ) {
        stopped = true;
        return;
      }
    }

    if (!stopped) {
      timeout = setTimeout(runNextBall, 2500);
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