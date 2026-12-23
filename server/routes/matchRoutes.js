import express from 'express';
import { getMatches } from '../controllers/matchController.js';
import { getBalls } from '../controllers/ballController.js';

const router = express.Router();

// Get all matches.
router.get('/', getMatches);

// Get ball-by-ball history.
router.get('/:id/balls', getBalls);

export default router;