import express from 'express';
import { createUser, listUsers } from '../controllers/userController.js';
import { authenticate, authorizeRoles } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { createUserSchema } from '../validators/userValidators.js';

const router = express.Router();

router.use(authenticate);

router.post('/', authorizeRoles('admin'), validateBody(createUserSchema), createUser);
router.get('/', authorizeRoles('admin', 'organizer'), listUsers);

export default router;
