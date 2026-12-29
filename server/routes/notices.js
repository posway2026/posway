import { Router } from 'express';
import { readData } from '../db/store.js';
import { authRequired, roleRequired } from '../middleware/auth.js';
import { listNotices } from '../lib/notices.js';

// Bildirishnomalar tarixi — faqat do'kon egasiga (ichida mijoz va pul ma'lumoti bor).
const router = Router();
router.get('/', authRequired, roleRequired('admin'), (req, res) => res.json(listNotices(readData())));
export default router;
