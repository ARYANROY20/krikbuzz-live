import {
  answerMatchQuestion,
  AskMatchNotFoundError,
  AskMatchUnavailableError,
} from "../services/askMatchService.js";

const MAX_QUESTION_LENGTH = 500;
const MAX_MATCH_ID_LENGTH = 120;

export const createAskMatchController = ({ answer = answerMatchQuestion } = {}) => async (req, res) => {
  const matchId = req.params?.id;
  if (
    typeof matchId !== "string" ||
    !matchId.trim() ||
    matchId.length > MAX_MATCH_ID_LENGTH ||
    /[\u0000-\u001f\u007f]/.test(matchId)
  ) {
    return res.status(400).json({ message: "Invalid match ID" });
  }

  const rawQuestion = req.body?.question;
  if (typeof rawQuestion !== "string") {
    return res.status(400).json({ message: "Question must be a string" });
  }
  const question = rawQuestion.trim();
  if (!question) return res.status(400).json({ message: "Question is required" });
  if (question.length > MAX_QUESTION_LENGTH) {
    return res.status(400).json({ message: `Question must be ${MAX_QUESTION_LENGTH} characters or fewer` });
  }

  try {
    const answerText = await answer(matchId, question);
    return res.status(200).json({ answer: answerText });
  } catch (error) {
    if (error instanceof AskMatchNotFoundError || error?.name === "AskMatchNotFoundError") {
      return res.status(404).json({ message: "Match not found" });
    }
    if (error instanceof AskMatchUnavailableError || error?.name === "AskMatchUnavailableError") {
      return res.status(503).json({ message: "Match answers are temporarily unavailable" });
    }
    console.error("Ask match error:", error?.name ?? "Error");
    return res.status(500).json({ message: "Server error while answering match question" });
  }
};

export const askMatch = createAskMatchController();
