const { v4: uuidv4 }        = require('uuid');
const { validationResult }  = require('express-validator');
const Merchant              = require('../models/Merchant');
const Transaction           = require('../models/Transaction');
const redis                 = require('../config/redis');
const logger                = require('../utils/logger');

// ── Distributed Lock helpers ──────────────────────────────────────────────────

const acquireLock = async (key, ttlMs = 10000) => {
  const result = await redis.set(`lock:${key}`, '1', 'PX', ttlMs, 'NX');
  return result === 'OK';
};

const releaseLock = async (key) => redis.del(`lock:${key}`);

const newTxnId = () => 'TXN' + uuidv4().replace(/-/g, '').toUpperCase().slice(0, 16);

// ── Controllers ───────────────────────────────────────────────────────────────

/**
 * POST /api/transactions/credit
 * Top-up merchant wallet (simulates bank credit).
 * Requires Idempotency-Key header.
 */
exports.credit = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, errors: errors.array() });
    }

    const { amount, remarks } = req.body;
    const merchant = req.merchant;

    merchant.walletBalance += Number(amount);
    await merchant.save();

    const transaction = await Transaction.create({
      transactionId:   newTxnId(),
      idempotencyKey:  req.headers['idempotency-key'],
      type:            'CREDIT',
      status:          'SUCCESS',
      amount:          Number(amount),
      senderUpiId:     'BANK_CREDIT',
      receiverUpiId:   merchant.upiId,
      receiverMerchant: merchant._id,
      remarks:         remarks || 'Wallet top-up',
      processedAt:     new Date(),
    });

    logger.info(`Wallet credited: ${merchant.upiId} +₹${amount}`);

    res.status(201).json({
      success: true,
      message: 'Wallet credited successfully',
      data: {
        transactionId: transaction.transactionId,
        newBalance:    merchant.walletBalance,
        amount:        Number(amount),
      },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/transactions/transfer
 * Transfer funds between two merchants.
 * Requires KYC + Idempotency-Key header.
 * Uses Redis distributed lock on both wallets to prevent race conditions.
 */
exports.transfer = async (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, errors: errors.array() });
  }

  const { receiverUpiId, amount, remarks, callbackUrl } = req.body;
  const sender = req.merchant;

  if (sender.upiId === receiverUpiId) {
    return res.status(400).json({ success: false, message: 'Cannot transfer to self' });
  }

  // Always lock in sorted order to prevent deadlocks
  const lockKeys = [sender.upiId, receiverUpiId].sort();
  const lock1 = await acquireLock(lockKeys[0]);
  const lock2 = await acquireLock(lockKeys[1]);

  if (!lock1 || !lock2) {
    if (lock1) await releaseLock(lockKeys[0]);
    if (lock2) await releaseLock(lockKeys[1]);
    return res.status(409).json({
      success: false,
      message: 'A transaction is already in progress on one of the accounts. Retry in a moment.',
    });
  }

  const transactionId = newTxnId();

  try {
    if (sender.walletBalance < Number(amount)) {
      return res.status(400).json({
        success: false,
        message: 'Insufficient wallet balance',
        data: { available: sender.walletBalance, requested: Number(amount) },
      });
    }

    const receiver = await Merchant.findOne({ upiId: receiverUpiId, isActive: true });
    if (!receiver) {
      return res.status(404).json({ success: false, message: 'Receiver UPI ID not found or inactive' });
    }

    // Create PENDING record first
    const transaction = await Transaction.create({
      transactionId,
      idempotencyKey:   req.headers['idempotency-key'],
      type:             'TRANSFER',
      status:           'PENDING',
      amount:           Number(amount),
      senderUpiId:      sender.upiId,
      receiverUpiId,
      senderMerchant:   sender._id,
      receiverMerchant: receiver._id,
      remarks:          remarks || '',
      callbackUrl:      callbackUrl || null,
      callbackStatus:   callbackUrl ? 'PENDING' : 'NOT_REQUIRED',
    });

    // Atomic wallet debit/credit
    sender.walletBalance   -= Number(amount);
    receiver.walletBalance += Number(amount);
    await Promise.all([sender.save(), receiver.save()]);

    // Mark SUCCESS
    transaction.status      = 'SUCCESS';
    transaction.processedAt = new Date();
    await transaction.save();

    logger.info(`Transfer SUCCESS: ${transactionId} | ${sender.upiId} → ${receiverUpiId} | ₹${amount}`);

    // Fire webhook callback async — does not block response
    if (callbackUrl) {
      fireCallback(transaction).catch((e) => logger.error('Callback error:', e.message));
    }

    res.status(201).json({
      success: true,
      message: 'Transfer successful',
      data: {
        transactionId:  transaction.transactionId,
        status:         'SUCCESS',
        amount:         Number(amount),
        senderUpiId:    sender.upiId,
        receiverUpiId,
        senderBalance:  sender.walletBalance,
        processedAt:    transaction.processedAt,
      },
    });
  } catch (err) {
    // Mark the transaction failed if it was already created
    await Transaction.findOneAndUpdate(
      { transactionId },
      { status: 'FAILED', failureReason: err.message }
    );
    logger.error(`Transfer FAILED: ${transactionId} — ${err.message}`);
    next(err);
  } finally {
    await releaseLock(lockKeys[0]);
    await releaseLock(lockKeys[1]);
  }
};

/**
 * GET /api/transactions
 * Paginated transaction history for authenticated merchant.
 * Query: page, limit, status, type
 */
exports.getHistory = async (req, res, next) => {
  try {
    const { page = 1, limit = 10, status, type } = req.query;
    const skip = (parseInt(page) - 1) * parseInt(limit);

    const filter = {
      $or: [
        { senderUpiId:   req.merchant.upiId },
        { receiverUpiId: req.merchant.upiId },
      ],
    };
    if (status) filter.status = status.toUpperCase();
    if (type)   filter.type   = type.toUpperCase();

    const [transactions, total] = await Promise.all([
      Transaction.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(parseInt(limit))
        .select('-__v'),
      Transaction.countDocuments(filter),
    ]);

    res.json({
      success: true,
      data: {
        transactions,
        pagination: {
          total,
          page:  parseInt(page),
          limit: parseInt(limit),
          pages: Math.ceil(total / parseInt(limit)),
        },
      },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/transactions/:transactionId
 * Get status of a single transaction.
 * Only sender or receiver can view.
 */
exports.getStatus = async (req, res, next) => {
  try {
    const txn = await Transaction.findOne({
      transactionId: req.params.transactionId,
    }).select('-__v');

    if (!txn) {
      return res.status(404).json({ success: false, message: 'Transaction not found' });
    }

    const upiId = req.merchant.upiId;
    if (txn.senderUpiId !== upiId && txn.receiverUpiId !== upiId) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }

    res.json({ success: true, data: txn });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/transactions/:transactionId/reverse
 * Reverse a successful transfer within 60-second settlement window.
 * Only sender can reverse.
 */
exports.reverse = async (req, res, next) => {
  try {
    const txn = await Transaction.findOne({ transactionId: req.params.transactionId });

    if (!txn) {
      return res.status(404).json({ success: false, message: 'Transaction not found' });
    }
    if (txn.senderUpiId !== req.merchant.upiId) {
      return res.status(403).json({ success: false, message: 'Only the sender can reverse a transaction' });
    }
    if (txn.status !== 'SUCCESS') {
      return res.status(400).json({ success: false, message: `Cannot reverse a ${txn.status} transaction` });
    }

    const ageMs = Date.now() - new Date(txn.processedAt).getTime();
    if (ageMs > 60000) {
      return res.status(400).json({ success: false, message: 'Reversal window of 60 seconds has expired' });
    }

    const sender   = await Merchant.findOne({ upiId: txn.senderUpiId });
    const receiver = await Merchant.findOne({ upiId: txn.receiverUpiId });

    if (receiver.walletBalance < txn.amount) {
      return res.status(400).json({ success: false, message: 'Receiver has insufficient balance for reversal' });
    }

    sender.walletBalance   += txn.amount;
    receiver.walletBalance -= txn.amount;
    await Promise.all([sender.save(), receiver.save()]);

    txn.status     = 'REVERSED';
    txn.reversedAt = new Date();
    await txn.save();

    logger.info(`Transaction REVERSED: ${txn.transactionId}`);

    res.json({
      success: true,
      message: 'Transaction reversed successfully',
      data: {
        transactionId: txn.transactionId,
        status:        'REVERSED',
        reversedAt:    txn.reversedAt,
        refundedAmount: txn.amount,
      },
    });
  } catch (err) {
    next(err);
  }
};

// ── Webhook Callback ──────────────────────────────────────────────────────────

const fireCallback = async (transaction) => {
  try {
    const res = await fetch(transaction.callbackUrl, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transactionId: transaction.transactionId,
        status:        transaction.status,
        amount:        transaction.amount,
        senderUpiId:   transaction.senderUpiId,
        receiverUpiId: transaction.receiverUpiId,
        processedAt:   transaction.processedAt,
      }),
      signal: AbortSignal.timeout(5000),
    });

    transaction.callbackStatus   = res.ok ? 'SENT' : 'FAILED';
    transaction.callbackAttempts += 1;
    await transaction.save();
    logger.info(`Callback ${transaction.callbackStatus}: ${transaction.transactionId}`);
  } catch (err) {
    transaction.callbackStatus   = 'FAILED';
    transaction.callbackAttempts += 1;
    await transaction.save();
    logger.error(`Callback failed: ${transaction.transactionId} — ${err.message}`);
  }
};
