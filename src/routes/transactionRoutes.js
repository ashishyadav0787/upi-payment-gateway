const express   = require('express');
const { body }  = require('express-validator');
const router    = express.Router();
const ctrl      = require('../controllers/transactionController');
const { authenticate, requireKYC } = require('../middleware/auth');
const idempotency = require('../middleware/idempotency');

// All transaction routes require auth
router.use(authenticate);

// Credit wallet — no KYC required, but idempotency required
router.post('/credit', idempotency, [
  body('amount').isFloat({ min: 1 }).withMessage('Amount must be at least ₹1'),
  body('remarks').optional().isString().trim(),
], ctrl.credit);

// Transfer — KYC + idempotency required
router.post('/transfer', requireKYC, idempotency, [
  body('receiverUpiId').trim().notEmpty().withMessage('Receiver UPI ID is required'),
  body('amount').isFloat({ min: 1 }).withMessage('Amount must be at least ₹1'),
  body('remarks').optional().isString().trim().isLength({ max: 200 }),
  body('callbackUrl').optional().isURL().withMessage('Invalid callback URL'),
], ctrl.transfer);

// History and status
router.get('/',                      ctrl.getHistory);
router.get('/:transactionId',        ctrl.getStatus);
router.post('/:transactionId/reverse', ctrl.reverse);

module.exports = router;
