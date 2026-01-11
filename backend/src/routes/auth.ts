import express from 'express';
import db from '../db/knex';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';

const router = express.Router();

// Register
router.post('/register', async (req, res) => {
  const { user_id, password, full_name } = req.body;
  if (!user_id || !password) return res.status(400).json({ error: 'user_id and password required' });

  try {
    const existing = await db('users').where({ user_id }).first();
    if (existing) return res.status(400).json({ error: 'user_id already in use' });

    const hash = await bcrypt.hash(password, 10);
    const [id] = await db('users').insert({ user_id, password: hash, full_name });
    return res.json({ id });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'server error' });
  }
});

// Login
router.post('/login', async (req, res) => {
  const { user_id, password } = req.body;
  if (!user_id || !password) return res.status(400).json({ error: 'user_id and password required' });

  try {
    const user = await db('users').where({ user_id }).first();
    if (!user) return res.status(400).json({ error: 'invalid credentials' });

    const ok = await bcrypt.compare(password, user.password);
    if (!ok) return res.status(400).json({ error: 'invalid credentials' });

    const secret = process.env.JWT_SECRET || 'dev_jwt_secret_change_me';
    const token = jwt.sign({ userId: user.id }, secret, { expiresIn: '7d' });

    return res.json({ token, user: { id: user.id, user_id: user.user_id, full_name: user.full_name } });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'server error' });
  }
});

export default router;