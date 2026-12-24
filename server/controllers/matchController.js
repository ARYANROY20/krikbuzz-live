import Match from '../models/Match.js';
import {
    calculateRunRate,
    formatOvers,
} from '../services/matchHelpers.js';

// Get all matches
export const getMatches = async (req, res) => {
    try {
        const matches = await Match.find()
            .sort({ createdAt: -1 })
            .lean();

        // Calculate scoreboard statistics for both top-level legacy fields and innings array.
        const updatedMatches = matches.map((match) => {
            const overs = formatOvers(match.legalBalls);
            const runRate = calculateRunRate(match.runs, match.legalBalls);

            const innings = Array.isArray(match.innings)
                ? match.innings.map((item) => ({
                    ...item,
                    overs: formatOvers(item.legalBalls),
                    runRate: calculateRunRate(item.runs, item.legalBalls),
                }))
                : [];

            return {
                ...match,
                format: match.format ?? 'T20',
                maxOvers: match.maxOvers ?? (match.format === 'TEST' ? null : match.format === 'ODI' ? 50 : 20),
                target: match.target ?? null,
                winner: match.winner ?? null,
                result: match.result ?? null,
                innings,
                overs,
                runRate
            };
        });

        return res.status(200).json({
            count: updatedMatches.length,
            matches: updatedMatches
        });

    } catch (error) {
        console.error('Get matches error:', error);

        return res.status(500).json({
            message: 'Server error while fetching matches'
        });
    }
};