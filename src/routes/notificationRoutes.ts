import { Router } from 'express';
import {
  listMyNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../controllers/notificationController';
import { authenticate, enforceLocationScope } from '../middleware/auth';

const router = Router();
router.use(authenticate, enforceLocationScope);

router.get('/', listMyNotifications);
router.patch('/:id/read', markNotificationRead);
router.patch('/read-all', markAllNotificationsRead);

export default router;
