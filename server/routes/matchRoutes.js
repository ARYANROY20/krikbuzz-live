
import express from 'express';

import { getMatches } from '../controllers/matchController.js';
import { getBalls } from '../controllers/ballController.js';
import { getCommentaryHistory } from '../controllers/commentaryController.js';
import { askMatch } from '../controllers/askMatchController.js';
import { getChatHistory, postChatMessage } from '../controllers/chatController.js';
import { startSimulator } from '../controllers/simulatorController.js';
import { askRateLimiter } from '../services/askRateLimiter.js';

import {
  createPrediction,
  fetchLeaderboard,
  getMyPrediction,
} from '../controllers/predictionController.js';

import { adminOnly, protect } from '../middleware/authMiddleware.js';

const router = express.Router();

// Match APIs
router.get('/', getMatches);
router.get('/:id/balls', getBalls);
router.post('/:id/simulate', protect, adminOnly, startSimulator);
router.get('/:id/commentary', getCommentaryHistory);
router.post('/:id/ask', askRateLimiter, askMatch);
router.get('/:id/chat', getChatHistory);
router.post('/:id/chat', protect, postChatMessage);

// Prediction APIs
router.post('/:id/predictions', protect, createPrediction);
router.get('/:id/predictions/me', protect, getMyPrediction);
router.get('/:id/leaderboard', fetchLeaderboard);

export default router;
