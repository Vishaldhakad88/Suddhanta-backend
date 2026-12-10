import { Router } from 'express';
import {
  changePassword,
  changePasswordSchema,
  forgotPassword,
  forgotPasswordSchema,
  getMe,
  login,
  loginSchema,
  logout,
  refresh,
  registerCustomer,
  registerSchema,
  resetPassword,
  resetPasswordSchema,
} from '../controllers/authController';
import { authenticate, optionalAuthenticate } from '../middleware/auth';
import { validateBody } from '../middleware/validate';

const router = Router();

router.post('/register', validateBody(registerSchema), registerCustomer);
router.post('/login', validateBody(loginSchema), login);
router.post('/refresh', refresh);
router.post('/logout', optionalAuthenticate, logout);
router.get('/me', authenticate, getMe);
router.post('/forgot-password', validateBody(forgotPasswordSchema), forgotPassword);
router.post('/reset-password', validateBody(resetPasswordSchema), resetPassword);
router.post('/change-password', authenticate, validateBody(changePasswordSchema), changePassword);

export default router;
