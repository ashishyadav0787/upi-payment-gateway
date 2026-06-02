const jwt      = require('jsonwebtoken');
const QRCode   = require('qrcode');
const { validationResult } = require('express-validator');
const Merchant = require('../models/Merchant');
const logger   = require('../utils/logger');

// ── Helpers ───────────────────────────────────────────────────────────────────

const generateMerchantId = () => 'MER' + Date.now().toString(36).toUpperCase();

const signToken = (id) =>
  jwt.sign({ id }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  });

// ── Controllers ───────────────────────────────────────────────────────────────

/**
 * POST /api/merchants/register
 * Onboard a new merchant and return JWT.
 */
exports.register = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, errors: errors.array() });
    }

    const { businessName, ownerName, email, phone, password, category } = req.body;

    const merchant = await Merchant.create({
      merchantId: generateMerchantId(),
      businessName,
      ownerName,
      email,
      phone,
      password,
      category: category || 'RETAIL',
    });

    const token = signToken(merchant._id);
    logger.info(`Merchant registered: ${merchant.merchantId} (${merchant.email})`);

    res.status(201).json({
      success: true,
      message: 'Merchant registered successfully',
      data: {
        merchantId:   merchant.merchantId,
        upiId:        merchant.upiId,
        kycStatus:    merchant.kycStatus,
        walletBalance: merchant.walletBalance,
        token,
      },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/merchants/login
 */
exports.login = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, errors: errors.array() });
    }

    const { email, password } = req.body;

    const merchant = await Merchant.findOne({ email }).select('+password');
    if (!merchant || !(await merchant.comparePassword(password))) {
      return res.status(401).json({ success: false, message: 'Invalid email or password' });
    }

    if (!merchant.isActive) {
      return res.status(403).json({ success: false, message: 'Account is deactivated' });
    }

    const token = signToken(merchant._id);

    res.json({
      success: true,
      message: 'Login successful',
      data: {
        merchantId:    merchant.merchantId,
        businessName:  merchant.businessName,
        upiId:         merchant.upiId,
        kycStatus:     merchant.kycStatus,
        walletBalance: merchant.walletBalance,
        token,
      },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/merchants/profile
 */
exports.getProfile = (req, res) => {
  const m = req.merchant;
  res.json({
    success: true,
    data: {
      merchantId:    m.merchantId,
      businessName:  m.businessName,
      ownerName:     m.ownerName,
      email:         m.email,
      phone:         m.phone,
      upiId:         m.upiId,
      kycStatus:     m.kycStatus,
      category:      m.category,
      walletBalance: m.walletBalance,
      gstin:         m.gstin,
      panNumber:     m.panNumber,
      createdAt:     m.createdAt,
    },
  });
};

/**
 * POST /api/merchants/kyc
 * Submit KYC — auto-verifies in this simulator.
 */
exports.submitKYC = async (req, res, next) => {
  try {
    const { gstin, panNumber } = req.body;

    if (!gstin || !panNumber) {
      return res.status(400).json({ success: false, message: 'GSTIN and PAN are required' });
    }

    const panRegex = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;
    if (!panRegex.test(panNumber.toUpperCase())) {
      return res.status(400).json({ success: false, message: 'Invalid PAN format (e.g. ABCDE1234F)' });
    }

    req.merchant.gstin     = gstin.toUpperCase();
    req.merchant.panNumber = panNumber.toUpperCase();
    req.merchant.kycStatus = 'VERIFIED';
    await req.merchant.save();

    logger.info(`KYC verified: ${req.merchant.merchantId}`);

    res.json({
      success: true,
      message: 'KYC verified successfully. You can now initiate transfers.',
      data: { kycStatus: 'VERIFIED' },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/merchants/qr?amount=500&remarks=Order123
 * Generate a UPI QR code (standard UPI deep-link format).
 */
exports.generateQR = async (req, res, next) => {
  try {
    const { amount, remarks } = req.query;
    const m = req.merchant;

    // Standard UPI payment URL format
    let upiString = `upi://pay?pa=${m.upiId}&pn=${encodeURIComponent(m.businessName)}&cu=INR`;
    if (amount)  upiString += `&am=${amount}`;
    if (remarks) upiString += `&tn=${encodeURIComponent(remarks)}`;

    const qrDataUrl = await QRCode.toDataURL(upiString, {
      width:  300,
      margin: 2,
      color:  { dark: '#000000', light: '#FFFFFF' },
    });

    logger.info(`QR generated for: ${m.upiId}`);

    res.json({
      success: true,
      data: {
        upiId:        m.upiId,
        businessName: m.businessName,
        amount:       amount  || null,
        remarks:      remarks || null,
        upiString,
        qrCode: qrDataUrl,   // base64 PNG — use directly in <img src="..." />
      },
    });
  } catch (err) {
    next(err);
  }
};
