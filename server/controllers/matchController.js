import Match from '../models/Match.js';

// Get all matches
export const getMatches = async (req, res) => {
    try {
        const matches = await Match.find()
            .sort({ createdAt: -1 })
            .lean();

        // Calculate scoreboard statistics.
        const updatedMatches = matches.map((match) => {
            const overs = `${Math.floor(match.legalBalls / 6)}.${match.legalBalls % 6}`;

            const runRate = match.legalBalls > 0
                ? Number((match.runs / (match.legalBalls / 6)).toFixed(2))
                : 0;

            return {
                ...match,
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