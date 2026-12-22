
import dotenv from 'dotenv';
import mongoose from 'mongoose';

import connectDB from '../config/db.js';
import Match from '../models/Match.js';

dotenv.config();

const seedDemoMatch = async () => {
    try {
        await connectDB();

        const existingMatch = await Match.findOne({
            matchId: 'demo'
        });

        if (existingMatch) {
            console.log('Demo match already exists.');
            return;
        }

        await Match.create({
            matchId: 'demo',

            teamA: {
                name: 'India',
                shortName: 'IND'
            },

            teamB: {
                name: 'Australia',
                shortName: 'AUS'
            },

            status: 'live',
            currentInnings: 1,
            runs: 0,
            wickets: 0,
            legalBalls: 0
        });

        console.log('Demo match created successfully.');
    } catch (error) {
        console.error('Demo match seeding failed:', error);
    } finally {
        await mongoose.connection.close();
    }
};

seedDemoMatch();
