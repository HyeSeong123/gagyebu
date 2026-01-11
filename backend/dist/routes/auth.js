"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const knex_1 = __importDefault(require("../db/knex"));
const bcrypt_1 = __importDefault(require("bcrypt"));
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const router = express_1.default.Router();
router.post('/register', async (req, res) => {
    const { user_id, password, full_name } = req.body;
    if (!user_id || !password)
        return res.status(400).json({ error: 'user_id and password required' });
    try {
        const existing = await (0, knex_1.default)('users').where({ user_id }).first();
        if (existing)
            return res.status(400).json({ error: 'user_id already in use' });
        const hash = await bcrypt_1.default.hash(password, 10);
        const [id] = await (0, knex_1.default)('users').insert({ user_id, password: hash, full_name });
        return res.json({ id });
    }
    catch (err) {
        console.error(err);
        return res.status(500).json({ error: 'server error' });
    }
});
router.post('/login', async (req, res) => {
    const { user_id, password } = req.body;
    if (!user_id || !password)
        return res.status(400).json({ error: 'user_id and password required' });
    try {
        const user = await (0, knex_1.default)('users').where({ user_id }).first();
        if (!user)
            return res.status(400).json({ error: 'invalid credentials' });
        const ok = await bcrypt_1.default.compare(password, user.password);
        if (!ok)
            return res.status(400).json({ error: 'invalid credentials' });
        const secret = process.env.JWT_SECRET || 'dev_jwt_secret_change_me';
        const token = jsonwebtoken_1.default.sign({ userId: user.id }, secret, { expiresIn: '7d' });
        return res.json({ token, user: { id: user.id, user_id: user.user_id, full_name: user.full_name } });
    }
    catch (err) {
        console.error(err);
        return res.status(500).json({ error: 'server error' });
    }
});
exports.default = router;
