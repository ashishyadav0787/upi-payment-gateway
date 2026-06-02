const express    = require('express');
const { body }   = require('express-validator');
const router     = express.Router();
const ctrl       = require('../controllers/merchantController');
const { authenticate } = require('../middleware/auth');

router.post('/register', [
  body('businessName').trim().notEmpty().withMessage('Business name is required'),
  body('ownerName').trim().notEmpty().withMessage('Owner name is required'),
  body('email').isEmail().normalizeEmail().withMessage('Valid email is required'),
  body('phone').notEmpty().withMessage('Phone number is required'),
  body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters'),
], ctrl.register);

router.post('/login', [
  body('email').isEmail().normalizeEmail(),
  body('password').notEmpty(),
], ctrl.login);

router.get('/profile', authenticate, ctrl.getProfile);
router.post('/kyc',    authenticate, ctrl.submitKYC);
router.get('/qr',      authenticate, ctrl.generateQR);

module.exports = router;
