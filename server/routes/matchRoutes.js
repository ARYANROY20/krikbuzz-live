
import express from 'express';

import { getMatches } from '../controllers/matchController.js';
import { getBalls } from '../controllers/ballController.js';
import { getChatHistory, postChatMessage } from '../controllers/chatController.js';

import {
  createPrediction,
  fetchLeaderboard,
} from '../controllers/predictionController.js';

import { protect } from '../middleware/authMiddleware.js';

const router = express.Router();

// Match APIs
router.get('/', getMatches);
router.get('/:id/balls', getBalls);
router.get('/:id/chat', getChatHistory);
router.post('/:id/chat', protect, postChatMessage);

// Prediction APIs
router.post('/:id/predictions', protect, createPrediction);
router.get('/:id/leaderboard', fetchLeaderboard);

export default router;
