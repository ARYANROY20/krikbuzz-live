
import express from 'express';
import { getMatches } from '../controllers/matchController.js';

const router = express.Router();

// GET /api/matches
router.get('/', getMatches);

export default router;
