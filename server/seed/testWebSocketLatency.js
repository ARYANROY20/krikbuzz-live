import WebSocket from "ws";

const ws = new WebSocket(
  "ws://localhost:5000/ws?matchId=demo&since=999999"
);

const latencies = [];

ws.on("open", () => {
  console.log("Connected. Waiting for 10 live deliveries...");
});

ws.on("message", (data) => {
  const message = JSON.parse(data.toString());

  if (message.type !== "ball") return;

  const generatedAt = new Date(message.ball.createdAt).getTime();
  const receivedAt = Date.now();

  const latency = receivedAt - generatedAt;

  latencies.push(latency);

  console.log(
    `Seq: ${message.seq} | Latency: ${latency} ms`
  );

  if (latencies.length === 10) {
    const average =
      latencies.reduce((sum, value) => sum + value, 0) /
      latencies.length;

    console.log("\n--- Latency Results ---");
    console.log(`Average: ${average.toFixed(2)} ms`);
    console.log(`Maximum: ${Math.max(...latencies)} ms`);
    console.log(`Minimum: ${Math.min(...latencies)} ms`);

    ws.close();
  }
});

ws.on("error", (error) => {
  console.error("WebSocket error:", error);
});

ws.on("close", (code, reason) => {
  console.log("Connection closed:", code, reason.toString());
});