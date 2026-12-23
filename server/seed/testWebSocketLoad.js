
import WebSocket from "ws";

const TOTAL_CLIENTS = 50;
const MATCH_ID = "demo";

const clients = [];
const receivedSequences = Array.from(
  { length: TOTAL_CLIENTS },
  () => new Set()
);

let connectedClients = 0;
let connectedCount = 0;

const connectClient = (index) => {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(
      `ws://127.0.0.1:5000/ws?matchId=${MATCH_ID}&since=999999`
    );

    clients[index] = ws;

    ws.on("open", () => {
      connectedCount++;
      resolve();
    });

    ws.on("message", (data) => {
      const message = JSON.parse(data.toString());

      if (message.type === "connected") {
        connectedClients++;
        console.log(
          `Client ${index + 1} connected (${connectedClients}/${TOTAL_CLIENTS})`
        );
      }

      if (message.type === "ball") {
        receivedSequences[index].add(message.seq);
      }
    });

    ws.on("error", reject);
  });
};

const runTest = async () => {
  console.log(`Starting ${TOTAL_CLIENTS} WebSocket clients...`);

  try {
    await Promise.all(
      Array.from(
        { length: TOTAL_CLIENTS },
        (_, index) => connectClient(index)
      )
    );

    console.log("\nAll clients opened their connections.");

    await new Promise((resolve) => setTimeout(resolve, 20000));

    const allSequences = new Set(
      receivedSequences.flatMap((set) => [...set])
    );

    console.log("\n--- Load Test Results ---");
    console.log(`Clients connected: ${connectedCount}/${TOTAL_CLIENTS}`);
    console.log(`Unique live deliveries: ${allSequences.size}`);

    for (const seq of [...allSequences].sort((a, b) => a - b)) {
      const receivedBy = receivedSequences.filter(
        (set) => set.has(seq)
      ).length;

      console.log(
        `Seq ${seq}: received by ${receivedBy}/${TOTAL_CLIENTS} clients`
      );
    }
  } catch (error) {
    console.error("Load test failed:", error);
  } finally {
    clients.forEach((ws) => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.close();
      }
    });

    console.log("\nAll test connections closed.");
  }
};

runTest();
