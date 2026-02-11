import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import authRouter from './routes/auth';
import transactionsRouter from './routes/transactions';
import categoriesRouter from './routes/categories';
import menusRouter from './routes/menus';
import householdMembersRouter from './routes/householdMembers';
import openbankingRouter from './routes/openbanking';

dotenv.config();

const app = express();
app.use(cors({ origin: 'http://localhost:5173' }));
app.use(express.json());

app.use('/api/auth', authRouter);
app.use('/api/transactions', transactionsRouter);
app.use('/api/categories', categoriesRouter);
app.use('/api/menus', menusRouter);
app.use('/api/household-members', householdMembersRouter);
app.use('/api/openbanking', openbankingRouter);

app.get('/', (req, res) => res.send({ ok: true }));

export default app;
