
import Match from '../models/Match.js';

// Get all matches
export const getMatches = async (req, res) => {
    try {
        const matches = await Match.find()
            .sort({ createdAt: -1 });

        return res.status(200).json({
            count: matches.length,
            matches
        });
    } catch (error) {
        console.error('Get matches error:', error);

        return res.status(500).json({
            message: 'Server error while fetching matches'
        });
    }
};
