export const getHealthPayload = (connectionState, connectedState = 1) => {
  const connected = connectionState === connectedState;
  return {
    status: connected ? "ok" : "unavailable",
    database: connected ? "connected" : "disconnected",
  };
};

export const createHealthHandler = (getConnectionState) => (req, res) => {
  const payload = getHealthPayload(getConnectionState());
  return res.status(payload.status === "ok" ? 200 : 503).json(payload);
};
