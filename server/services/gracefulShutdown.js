const closeWebSocketServer = (websocketServer) => new Promise((resolve) => {
  if (!websocketServer) return resolve();
  for (const socket of websocketServer.clients) socket.close(1001, "Server shutting down");
  websocketServer.close(() => resolve());
});

const closeHttpServer = (httpServer) => new Promise((resolve) => {
  if (!httpServer?.listening) return resolve();
  httpServer.close(() => resolve());
});

export const createGracefulShutdown = ({
  httpServer,
  websocketServer,
  stopSimulator,
  disconnectDatabase,
  logger = console,
}) => {
  let shutdownPromise;
  return (signal) => {
    if (shutdownPromise) return shutdownPromise;
    shutdownPromise = (async () => {
      logger.info?.(`Received ${signal}; shutting down gracefully.`);
      try { await stopSimulator?.(); } catch (error) {
        logger.error?.("Simulator shutdown failed:", error?.name ?? "Error");
      }
      try { await closeWebSocketServer(websocketServer); } catch (error) {
        logger.error?.("WebSocket shutdown failed:", error?.name ?? "Error");
      }
      try { await closeHttpServer(httpServer); } catch (error) {
        logger.error?.("HTTP shutdown failed:", error?.name ?? "Error");
      }
      try { await disconnectDatabase?.(); } catch (error) {
        logger.error?.("Database shutdown failed:", error?.name ?? "Error");
      }
    })();
    return shutdownPromise;
  };
};
