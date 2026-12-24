
import express from 'express';

import { getMatches } from '../controllers/matchController.js';
import { getBalls } from '../controllers/ballController.js';

import {
  createPrediction,
  fetchLeaderboard,
} from '../controllers/predictionController.js';

import { protect } from '../middleware/authMiddleware.js';

const router = express.Router();

// Match APIs
router.get('/', getMatches);
router.get('/:id/balls', getBalls);

// Prediction APIs
router.post('/:id/predictions', protect, createPrediction);
router.get('/:id/leaderboard', fetchLeaderboard);

export default router;
